-- ==============================================================================
-- Migration 031: Strict Immediate Cart Value Limit Guard
-- 1. Adds `public.fn_cart_value_limit(user_id)` returning the customer's tier
--    maximum cart/order value (30M / 40M / 50M / 70M VND).
-- 2. Extends `fn_enforce_cart_sku_growth()` and `fn_enforce_cart_reactivation_limit()`
--    so BOTH:
--      (a) Quantity / SKU limit (30 / 40 / 50 / 60 items)
--      (b) Cart merchandise value limit (30M / 40M / 50M / 70M VND)
--    block any cart addition or quantity increase IMMEDIATELY inside PostgreSQL
--    (while still permitting quantity reductions, item removals, and cart clearing).
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.fn_cart_value_limit(p_user_id BIGINT) RETURNS NUMERIC(14,2)
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT coalesce(tier.order_value_limit, member.order_value_limit)
  FROM public.membership_tiers member
  LEFT JOIN public.customer_memberships cm ON cm.user_id = p_user_id
  LEFT JOIN public.membership_tiers tier ON tier.tier_id = cm.tier_id
  WHERE member.code = 'MEMBER';
$$;

CREATE OR REPLACE FUNCTION public.fn_enforce_cart_sku_growth() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  cart_owner BIGINT;
  cart_status TEXT;
  v_limit INTEGER;
  v_value_limit NUMERIC(14,2);
  v_sku_count INTEGER;
  v_total_qty INTEGER;
  v_cart_value NUMERIC(14,2);
  v_new_sku_count INTEGER;
  v_new_total_qty INTEGER;
  v_old_line_value NUMERIC(14,2) := 0;
  v_new_line_value NUMERIC(14,2) := 0;
  v_new_cart_value NUMERIC(14,2);
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.cart_id, NEW.variant_id) = (OLD.cart_id, OLD.variant_id)
     AND NEW.quantity <= OLD.quantity THEN
    RETURN NEW;
  END IF;

  -- Serialize growth on this cart. Writing the row also detects stale snapshots
  -- at Repeatable Read, where a row lock alone cannot refresh the cart totals.
  UPDATE public.carts SET updated_at = statement_timestamp()
    WHERE cart_id = NEW.cart_id RETURNING user_id, status INTO cart_owner, cart_status;
  IF cart_status IS DISTINCT FROM 'ACTIVE' THEN RETURN NEW; END IF;

  -- Coordinate with membership projection lock in 020.
  PERFORM 1 FROM public.users WHERE user_id = cart_owner FOR SHARE;

  v_limit := public.fn_cart_sku_limit(cart_owner);
  v_value_limit := public.fn_cart_value_limit(cart_owner);

  SELECT
    COUNT(*)::INTEGER,
    COALESCE(SUM(ci.quantity), 0)::INTEGER,
    COALESCE(SUM(ci.quantity * pv.selling_price), 0)::NUMERIC(14,2)
  INTO v_sku_count, v_total_qty, v_cart_value
  FROM public.cart_items ci
  JOIN public.product_variants pv ON pv.variant_id = ci.variant_id
  WHERE ci.cart_id = NEW.cart_id;

  SELECT COALESCE(pv.selling_price * NEW.quantity, 0)::NUMERIC(14,2)
    INTO v_new_line_value
    FROM public.product_variants pv
    WHERE pv.variant_id = NEW.variant_id;

  IF TG_OP = 'INSERT' THEN
    v_new_sku_count := v_sku_count + 1;
    v_new_total_qty := v_total_qty + NEW.quantity;
    v_new_cart_value := v_cart_value + v_new_line_value;
  ELSIF OLD.cart_id = NEW.cart_id THEN
    SELECT COALESCE(pv.selling_price * OLD.quantity, 0)::NUMERIC(14,2)
      INTO v_old_line_value
      FROM public.product_variants pv
      WHERE pv.variant_id = OLD.variant_id;
    v_new_sku_count := v_sku_count;
    v_new_total_qty := v_total_qty - OLD.quantity + NEW.quantity;
    v_new_cart_value := v_cart_value - v_old_line_value + v_new_line_value;
  ELSE
    v_new_sku_count := v_sku_count + 1;
    v_new_total_qty := v_total_qty + NEW.quantity;
    v_new_cart_value := v_cart_value + v_new_line_value;
  END IF;

  IF (
    v_limit IS NULL
    OR v_sku_count >= v_limit
    OR v_total_qty >= v_limit
    OR v_new_sku_count > v_limit
    OR v_new_total_qty > v_limit
  ) THEN
    RAISE EXCEPTION 'CART_SKU_LIMIT_REACHED::Ngừng thêm sản phẩm: Giỏ hàng đã đạt hoặc vượt giới hạn tối đa % sản phẩm của hạng thành viên hiện tại. Vui lòng giảm số lượng hoặc xóa bớt sản phẩm trong giỏ.', v_limit
      USING DETAIL = json_build_object(
        'totalItems', v_total_qty,
        'skuCount', v_sku_count,
        'skuLimit', v_limit,
        'remainingCapacity', GREATEST(COALESCE(v_limit, 0) - v_total_qty, 0)
      )::text;
  END IF;

  IF (
    v_value_limit IS NULL
    OR v_cart_value >= v_value_limit
    OR v_new_cart_value > v_value_limit
  ) THEN
    RAISE EXCEPTION 'CART_VALUE_LIMIT_REACHED::Ngừng thêm sản phẩm: Giá trị giỏ hàng đã đạt hoặc sẽ vượt giới hạn tối đa % ₫ của hạng thành viên hiện tại. Vui lòng giảm số lượng hoặc xóa bớt sản phẩm trong giỏ.',
      replace(to_char(COALESCE(v_value_limit, 0), 'FM999,999,999,990'), ',', '.')
      USING DETAIL = json_build_object(
        'cartValue', to_char(v_cart_value, 'FM999999999990.00'),
        'nextCartValue', to_char(v_new_cart_value, 'FM999999999990.00'),
        'orderValueLimit', to_char(COALESCE(v_value_limit, 0), 'FM999999999990.00'),
        'remainingValue', to_char(GREATEST(COALESCE(v_value_limit, 0) - v_cart_value, 0), 'FM999999999990.00')
      )::text;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_enforce_cart_reactivation_limit() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_limit INTEGER;
  v_value_limit NUMERIC(14,2);
  v_sku_count INTEGER;
  v_total_qty INTEGER;
  v_cart_value NUMERIC(14,2);
BEGIN
  PERFORM 1 FROM public.users WHERE user_id = NEW.user_id FOR SHARE;
  v_limit := public.fn_cart_sku_limit(NEW.user_id);
  v_value_limit := public.fn_cart_value_limit(NEW.user_id);
  SELECT
    COUNT(*)::INTEGER,
    COALESCE(SUM(ci.quantity), 0)::INTEGER,
    COALESCE(SUM(ci.quantity * pv.selling_price), 0)::NUMERIC(14,2)
  INTO v_sku_count, v_total_qty, v_cart_value
  FROM public.cart_items ci
  JOIN public.product_variants pv ON pv.variant_id = ci.variant_id
  WHERE ci.cart_id = NEW.cart_id;

  IF (v_limit IS NULL OR v_sku_count > v_limit OR v_total_qty > v_limit) THEN
    RAISE EXCEPTION 'CART_SKU_LIMIT_EXCEEDED::Giỏ hàng vượt giới hạn tối đa % sản phẩm của hạng thành viên hiện tại. Vui lòng xóa bớt sản phẩm.', v_limit;
  END IF;
  IF (v_value_limit IS NULL OR v_cart_value > v_value_limit) THEN
    RAISE EXCEPTION 'CART_VALUE_LIMIT_EXCEEDED::Giỏ hàng vượt giới hạn giá trị tối đa % ₫ của hạng thành viên hiện tại. Vui lòng xóa bớt sản phẩm.',
      replace(to_char(COALESCE(v_value_limit, 0), 'FM999,999,999,990'), ',', '.');
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.fn_cart_value_limit(BIGINT),
  public.fn_enforce_cart_sku_growth(),
  public.fn_enforce_cart_reactivation_limit() FROM PUBLIC;

DO $$
DECLARE
  api_role TEXT;
BEGIN
  FOR api_role IN SELECT rolname FROM pg_roles
    WHERE rolname IN ('anon', 'authenticated', 'service_role', 'lucid_report_reader')
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.fn_cart_value_limit(BIGINT) FROM %I', api_role);
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.fn_enforce_cart_sku_growth() FROM %I', api_role);
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.fn_enforce_cart_reactivation_limit() FROM %I', api_role);
  END LOOP;

  FOR api_role IN SELECT rolname FROM pg_roles
    WHERE rolname IN ('lucid_app', 'lucid_vercel')
  LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.fn_cart_value_limit(BIGINT) TO %I', api_role);
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.fn_enforce_cart_sku_growth() FROM %I', api_role);
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.fn_enforce_cart_reactivation_limit() FROM %I', api_role);
  END LOOP;
END;
$$;
