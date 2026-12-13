-- ==============================================================================
-- Migration 030: Expand Curated Suggestions to 15 Slots + Strict Cart Total-Item Cap
-- 1. Expands `recommended_products` (Gợi ý cho bạn) from 6 to 15 curated slots
--    (managed by ADMIN or PROMOTION_STAFF).
-- 2. Fixes strict cart limit enforcement so BOTH total quantity SUM(quantity) AND
--    distinct SKU count are capped at the customer's tier limit (30/40/50/60)
--    IMMEDIATELY upon adding/increasing cart items — preventing users from ever
--    adding > 30/40/50/60 items into the cart before checkout.
-- ==============================================================================

DO $$
DECLARE
  c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.recommended_products'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%slot%'
  LOOP
    EXECUTE format('ALTER TABLE public.recommended_products DROP CONSTRAINT %I', c_name);
  END LOOP;
END;
$$;

ALTER TABLE public.recommended_products
  ADD CONSTRAINT chk_recommended_products_slot CHECK (slot BETWEEN 1 AND 15);

-- Strict cart item & SKU growth guard: blocks immediately when cart reaches or would exceed tier limit
CREATE OR REPLACE FUNCTION public.fn_enforce_cart_sku_growth() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  cart_owner BIGINT;
  cart_status TEXT;
  v_limit INTEGER;
  v_sku_count INTEGER;
  v_total_qty INTEGER;
  v_new_sku_count INTEGER;
  v_new_total_qty INTEGER;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.cart_id, NEW.variant_id) = (OLD.cart_id, OLD.variant_id)
     AND NEW.quantity <= OLD.quantity THEN
    RETURN NEW;
  END IF;

  -- Serialize growth on this cart. Writing the row also detects stale snapshots
  -- at Repeatable Read, where a row lock alone cannot refresh the cart count.
  UPDATE public.carts SET updated_at = statement_timestamp()
    WHERE cart_id = NEW.cart_id RETURNING user_id, status INTO cart_owner, cart_status;
  IF cart_status IS DISTINCT FROM 'ACTIVE' THEN RETURN NEW; END IF;

  -- Coordinate with membership projection lock in 020.
  PERFORM 1 FROM public.users WHERE user_id = cart_owner FOR SHARE;

  v_limit := public.fn_cart_sku_limit(cart_owner);
  SELECT COUNT(*)::INTEGER, COALESCE(SUM(quantity), 0)::INTEGER
    INTO v_sku_count, v_total_qty
    FROM public.cart_items
    WHERE cart_id = NEW.cart_id;

  IF TG_OP = 'INSERT' THEN
    v_new_sku_count := v_sku_count + 1;
    v_new_total_qty := v_total_qty + NEW.quantity;
  ELSIF OLD.cart_id = NEW.cart_id THEN
    v_new_sku_count := v_sku_count;
    v_new_total_qty := v_total_qty - OLD.quantity + NEW.quantity;
  ELSE
    v_new_sku_count := v_sku_count + 1;
    v_new_total_qty := v_total_qty + NEW.quantity;
  END IF;

  IF (
    v_limit IS NULL
    OR v_sku_count >= v_limit
    OR v_total_qty >= v_limit
    OR v_new_sku_count > v_limit
    OR v_new_total_qty > v_limit
  ) THEN
    RAISE EXCEPTION 'CART_SKU_LIMIT_REACHED::Giỏ hàng đã đạt hoặc vượt giới hạn tối đa % sản phẩm của hạng thành viên hiện tại. Vui lòng giảm số lượng hoặc xóa bớt sản phẩm trước khi thêm.', v_limit;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_enforce_cart_reactivation_limit() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_limit INTEGER;
  v_sku_count INTEGER;
  v_total_qty INTEGER;
BEGIN
  PERFORM 1 FROM public.users WHERE user_id = NEW.user_id FOR SHARE;
  v_limit := public.fn_cart_sku_limit(NEW.user_id);
  SELECT COUNT(*)::INTEGER, COALESCE(SUM(quantity), 0)::INTEGER
    INTO v_sku_count, v_total_qty
    FROM public.cart_items
    WHERE cart_id = NEW.cart_id;
  IF (v_limit IS NULL OR v_sku_count > v_limit OR v_total_qty > v_limit) THEN
    RAISE EXCEPTION 'CART_SKU_LIMIT_EXCEEDED::Giỏ hàng vượt giới hạn tối đa % sản phẩm của hạng thành viên hiện tại. Vui lòng xóa bớt sản phẩm.', v_limit;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.fn_enforce_cart_sku_growth(),
  public.fn_enforce_cart_reactivation_limit() FROM PUBLIC;
DO $$
DECLARE
  api_role TEXT;
BEGIN
  FOR api_role IN SELECT rolname FROM pg_roles
    WHERE rolname IN ('anon', 'authenticated', 'service_role', 'lucid_app', 'lucid_vercel', 'lucid_report_reader')
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.fn_enforce_cart_sku_growth() FROM %I', api_role);
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.fn_enforce_cart_reactivation_limit() FROM %I', api_role);
  END LOOP;
END;
$$;
