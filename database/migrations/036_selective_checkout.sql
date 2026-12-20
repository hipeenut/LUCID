-- Retire all membership-based cart limits. Keep the legacy nullable column and
-- routine signature for existing report views and callers, with no effective cap.
DROP TRIGGER IF EXISTS trg_cart_sku_growth ON public.cart_items;
DROP TRIGGER IF EXISTS trg_cart_reactivation_limit ON public.carts;
DROP FUNCTION IF EXISTS public.fn_enforce_cart_sku_growth();
DROP FUNCTION IF EXISTS public.fn_enforce_cart_reactivation_limit();

ALTER TABLE public.membership_tiers
  ALTER COLUMN cart_sku_limit DROP NOT NULL,
  DROP CONSTRAINT IF EXISTS membership_tiers_cart_sku_limit_check;
UPDATE public.membership_tiers SET cart_sku_limit = NULL;
ALTER TABLE public.membership_tiers
  ADD CONSTRAINT membership_tiers_cart_sku_limit_retired CHECK (cart_sku_limit IS NULL);

CREATE OR REPLACE FUNCTION public.fn_cart_sku_limit(p_user_id BIGINT) RETURNS INTEGER
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT NULL::integer;
$$;

CREATE OR REPLACE FUNCTION public.fn_validate_membership_policy() RETURNS VOID
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF (SELECT count(*) FROM public.membership_tiers) <> 4 OR EXISTS (
    SELECT 1 FROM public.membership_tiers lower_tier
    JOIN public.membership_tiers higher_tier ON higher_tier.tier_id = lower_tier.tier_id + 1
    WHERE higher_tier.minimum_spend <= lower_tier.minimum_spend
       OR higher_tier.order_value_limit < lower_tier.order_value_limit
  ) THEN
    RAISE EXCEPTION 'INVALID_MEMBERSHIP_POLICY::Cần đủ bốn hạng, ngưỡng tăng dần và hạn mức không giảm theo hạng.';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_update_membership_policy(
  p_actor_id BIGINT, p_code TEXT, p_minimum NUMERIC, p_cart_limit INTEGER, p_order_limit NUMERIC
) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  customer BIGINT;
  threshold_changed BOOLEAN;
BEGIN
  -- Serialize policy edits and take the actor lock before any customer lock.
  PERFORM pg_advisory_xact_lock(8404, 1);
  PERFORM 1 FROM public.users u WHERE u.user_id = p_actor_id AND u.status = 'ACTIVE' AND EXISTS (
    SELECT 1 FROM public.user_roles ur JOIN public.roles r USING (role_id)
    WHERE ur.user_id = u.user_id AND r.role_code = 'ADMIN'
  ) FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN::Chỉ quản trị viên đang hoạt động được sửa chính sách hạng.'; END IF;

  IF p_minimum IS NULL OR NOT (p_minimum BETWEEN 0 AND 9999999999999.99) OR scale(p_minimum) > 2
     OR p_order_limit IS NULL OR NOT (p_order_limit BETWEEN 0.01 AND 9999999999999.99) OR scale(p_order_limit) > 2
     OR (p_code = 'MEMBER' AND p_minimum <> 0) THEN
    RAISE EXCEPTION 'INVALID_MEMBERSHIP_POLICY::Ngưỡng chi tiêu hoặc hạn mức không hợp lệ.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.membership_tiers WHERE code <> p_code AND minimum_spend = p_minimum) THEN
    RAISE EXCEPTION 'INVALID_MEMBERSHIP_POLICY::Ngưỡng chi tiêu phải khác nhau giữa các hạng.';
  END IF;

  SELECT minimum_spend <> p_minimum INTO threshold_changed FROM public.membership_tiers WHERE code = p_code;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_MEMBERSHIP_POLICY::Hạng thành viên không hợp lệ.'; END IF;

  UPDATE public.membership_tiers
  SET minimum_spend = p_minimum, cart_sku_limit = NULL, order_value_limit = p_order_limit
  WHERE code = p_code AND (minimum_spend, cart_sku_limit, order_value_limit)
                       IS DISTINCT FROM (p_minimum, NULL::integer, p_order_limit);
  PERFORM public.fn_validate_membership_policy();

  IF threshold_changed THEN
    FOR customer IN SELECT user_id FROM public.customer_memberships ORDER BY user_id LOOP
      PERFORM public.fn_sync_membership(customer, 'POLICY_CHANGE', p_actor_id);
    END LOOP;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_initialize_membership(p_reason TEXT) RETURNS VOID
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  customer BIGINT;
BEGIN
  PERFORM pg_advisory_xact_lock(8404, 1);
  INSERT INTO public.membership_tiers (tier_id, code, name, minimum_spend, cart_sku_limit, order_value_limit)
  VALUES (1,'MEMBER','Thành viên',0,NULL,30000000),
         (2,'SILVER','Bạc',10000000,NULL,40000000),
         (3,'GOLD','Vàng',30000000,NULL,50000000),
         (4,'DIAMOND','Kim cương',70000000,NULL,70000000)
  ON CONFLICT (tier_id) DO NOTHING;
  PERFORM public.fn_validate_membership_policy();

  DELETE FROM public.customer_memberships m WHERE NOT EXISTS (
    SELECT 1 FROM public.user_roles ur JOIN public.roles r USING (role_id)
    WHERE ur.user_id = m.user_id AND r.role_code = 'CUSTOMER'
  );
  FOR customer IN
    SELECT ur.user_id FROM public.user_roles ur JOIN public.roles r USING (role_id)
    WHERE r.role_code = 'CUSTOMER' ORDER BY ur.user_id
  LOOP
    PERFORM public.fn_sync_membership(customer, p_reason);
  END LOOP;
END;
$$;


-- Existing order subtotal is the gross merchandise amount before discounts.
-- Preserve the original COD limit for replacement orders and validate new
-- regular orders on gross value, exclusive of shipping and gifts.
CREATE OR REPLACE FUNCTION public.fn_enforce_order_value_limit()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF (TG_OP = 'INSERT' AND NEW.status = 'PENDING')
     OR (TG_OP = 'UPDATE' AND (
       (NEW.status = 'PENDING' AND OLD.status <> 'PENDING')
       OR NEW.subtotal IS DISTINCT FROM OLD.subtotal
       OR NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.replacement_for_order_id IS DISTINCT FROM OLD.replacement_for_order_id
       OR (NEW.replacement_for_order_id IS NOT NULL AND NEW.total_amount IS DISTINCT FROM OLD.total_amount)
     )) THEN
    PERFORM 1 FROM public.users WHERE user_id = NEW.user_id FOR NO KEY UPDATE;
    PERFORM public.fn_assert_order_value_limit(
      NEW.user_id,
      CASE WHEN NEW.replacement_for_order_id IS NULL THEN NEW.subtotal ELSE NEW.total_amount END,
      NEW.replacement_for_order_id IS NOT NULL
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_order_value_limit ON public.orders;
CREATE TRIGGER trg_order_value_limit
  BEFORE INSERT OR UPDATE OF user_id, subtotal, total_amount, status, replacement_for_order_id ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.fn_enforce_order_value_limit();
