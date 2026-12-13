CREATE FUNCTION public.fn_assert_order_value_limit(
  p_user_id BIGINT, p_total NUMERIC, p_is_replacement BOOLEAN DEFAULT FALSE
) RETURNS NUMERIC LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  order_limit NUMERIC(15,2);
BEGIN
  SELECT coalesce(tier.order_value_limit, member.order_value_limit) INTO STRICT order_limit
  FROM public.membership_tiers member
  LEFT JOIN public.customer_memberships cm ON cm.user_id = p_user_id
  LEFT JOIN public.membership_tiers tier ON tier.tier_id = cm.tier_id
  WHERE member.code = 'MEMBER';

  IF p_total > order_limit THEN
    RAISE EXCEPTION USING MESSAGE = 'ORDER_VALUE_LIMIT_EXCEEDED::' || CASE WHEN p_is_replacement
      THEN 'Tiền COD phải trả cho đơn thay thế vượt hạn mức của hạng thành viên hiện tại.'
      ELSE 'Hạng thành viên hiện tại của bạn không cho phép đặt đơn hàng vượt quá hạn mức quy định. Vui lòng điều chỉnh giỏ hàng.'
    END, DETAIL = json_build_object('totalAmount', round(p_total, 2)::TEXT, 'orderValueLimit', order_limit::TEXT)::TEXT;
  END IF;
  RETURN p_total;
END;
$$;

CREATE FUNCTION public.fn_enforce_order_value_limit() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  -- Same row lock as membership re-projection and both booking paths.
  PERFORM 1 FROM public.users WHERE user_id = NEW.user_id FOR NO KEY UPDATE;
  PERFORM public.fn_assert_order_value_limit(NEW.user_id, NEW.total_amount, NEW.replacement_for_order_id IS NOT NULL);
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_order_value_limit
  BEFORE INSERT ON public.orders
  FOR EACH ROW WHEN (NEW.status = 'PENDING')
  EXECUTE FUNCTION public.fn_enforce_order_value_limit();

-- Preserve the existing pending-count guard on restored databases until T07.
-- Amount validation now uses the same function on both migration paths.
DO $migration$
BEGIN
  IF to_regprocedure('public.fn_order_membership_guard()') IS NOT NULL THEN
    EXECUTE $legacy$
      CREATE OR REPLACE FUNCTION public.fn_order_membership_guard() RETURNS TRIGGER
      LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $body$
      DECLARE
        pending_limit INTEGER;
      BEGIN
        IF NEW.status <> 'PENDING' OR (TG_OP = 'UPDATE' AND OLD.status = 'PENDING') THEN RETURN NEW; END IF;

        PERFORM 1 FROM public.users WHERE user_id = NEW.user_id FOR NO KEY UPDATE;
        SELECT coalesce(tier.pending_order_limit, member.pending_order_limit) INTO STRICT pending_limit
        FROM public.membership_tiers member
        LEFT JOIN public.customer_memberships cm ON cm.user_id = NEW.user_id
        LEFT JOIN public.membership_tiers tier ON tier.tier_id = cm.tier_id
        WHERE member.code = 'MEMBER';

        IF (SELECT count(*) FROM public.orders
            WHERE user_id = NEW.user_id AND status = 'PENDING' AND order_id <> NEW.order_id) >= pending_limit THEN
          RAISE EXCEPTION 'PENDING_ORDER_LIMIT_EXCEEDED::Bạn đang có 5 đơn hàng chờ xác nhận. Vui lòng chờ nhân viên xác nhận đơn hàng hiện tại trước khi đặt thêm.';
        END IF;
        RETURN NEW;
      END;
      $body$;
    $legacy$;
  END IF;
END;
$migration$;

REVOKE EXECUTE ON FUNCTION public.fn_assert_order_value_limit(BIGINT, NUMERIC, BOOLEAN),
  public.fn_enforce_order_value_limit() FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lucid_app') THEN
    GRANT EXECUTE ON FUNCTION public.fn_assert_order_value_limit(BIGINT, NUMERIC, BOOLEAN) TO lucid_app;
  END IF;
END;
$$;
