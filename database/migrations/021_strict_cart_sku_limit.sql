CREATE FUNCTION public.fn_cart_sku_limit(p_user_id BIGINT) RETURNS INTEGER
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT coalesce(tier.cart_sku_limit, member.cart_sku_limit)
  FROM public.membership_tiers member
  LEFT JOIN public.customer_memberships cm ON cm.user_id = p_user_id
  LEFT JOIN public.membership_tiers tier ON tier.tier_id = cm.tier_id
  WHERE member.code = 'MEMBER';
$$;

CREATE FUNCTION public.fn_enforce_cart_sku_growth() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  cart_owner BIGINT;
  cart_status TEXT;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.cart_id, NEW.variant_id) = (OLD.cart_id, OLD.variant_id)
     AND NEW.quantity <= OLD.quantity THEN
    RETURN NEW;
  END IF;

  -- Serialize growth on this cart. Writing the row also detects stale snapshots
  -- at Repeatable Read, where a row lock alone cannot refresh the SKU count.
  UPDATE public.carts SET updated_at = statement_timestamp()
    WHERE cart_id = NEW.cart_id RETURNING user_id, status INTO cart_owner, cart_status;
  IF cart_status IS DISTINCT FROM 'ACTIVE' THEN RETURN NEW; END IF;

  -- The same customer lock coordinates with the membership projection in 020.
  PERFORM 1 FROM public.users WHERE user_id = cart_owner FOR SHARE;
  IF ((SELECT count(*) FROM public.cart_items WHERE cart_id = NEW.cart_id) < public.fn_cart_sku_limit(cart_owner)) IS NOT TRUE THEN
    RAISE EXCEPTION 'CART_SKU_LIMIT_REACHED::Giỏ hàng đã đạt giới hạn của hạng thành viên hiện tại. Vui lòng xóa bớt sản phẩm trước khi thêm mới.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION public.fn_enforce_cart_reactivation_limit() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  PERFORM 1 FROM public.users WHERE user_id = NEW.user_id FOR SHARE;
  IF ((SELECT count(*) FROM public.cart_items WHERE cart_id = NEW.cart_id) <= public.fn_cart_sku_limit(NEW.user_id)) IS NOT TRUE THEN
    RAISE EXCEPTION 'CART_SKU_LIMIT_EXCEEDED::Giỏ hàng vượt giới hạn SKU của hạng thành viên hiện tại. Vui lòng xóa bớt sản phẩm.';
  END IF;
  RETURN NEW;
END;
$$;

-- The Supabase restore has the previous membership guard. Fresh DBs have neither legacy guard.
DROP TRIGGER IF EXISTS trg_cart_membership_guard ON public.cart_items;
DROP TRIGGER IF EXISTS trg_cart_items_max_sku ON public.cart_items;
DROP FUNCTION IF EXISTS public.fn_cart_membership_guard();
CREATE TRIGGER trg_cart_sku_growth
  BEFORE INSERT OR UPDATE OF cart_id, variant_id, quantity ON public.cart_items
  FOR EACH ROW EXECUTE FUNCTION public.fn_enforce_cart_sku_growth();

CREATE TRIGGER trg_cart_reactivation_limit
  BEFORE UPDATE OF status, user_id ON public.carts
  FOR EACH ROW WHEN (NEW.status = 'ACTIVE' AND (OLD.status <> 'ACTIVE' OR OLD.user_id <> NEW.user_id))
  EXECUTE FUNCTION public.fn_enforce_cart_reactivation_limit();

REVOKE EXECUTE ON FUNCTION public.fn_cart_sku_limit(BIGINT), public.fn_enforce_cart_sku_growth(),
  public.fn_enforce_cart_reactivation_limit() FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lucid_app') THEN
    GRANT EXECUTE ON FUNCTION public.fn_cart_sku_limit(BIGINT) TO lucid_app;
  END IF;
END;
$$;
