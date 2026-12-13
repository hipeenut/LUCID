-- Reuse the matching partial index on restored Supabase databases.
CREATE INDEX IF NOT EXISTS idx_orders_pending_customer ON public.orders (user_id) WHERE status = 'PENDING';

CREATE FUNCTION public.fn_pending_order_capacity(p_user_id BIGINT)
RETURNS TABLE(pending_order_count INTEGER, pending_order_limit INTEGER)
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT (SELECT count(*)::INTEGER FROM public.orders WHERE user_id = p_user_id AND status = 'PENDING'),
         coalesce(tier.pending_order_limit, member.pending_order_limit)
  FROM public.membership_tiers member
  LEFT JOIN public.customer_memberships cm ON cm.user_id = p_user_id
  LEFT JOIN public.membership_tiers tier ON tier.tier_id = cm.tier_id
  WHERE member.code = 'MEMBER';
$$;

CREATE FUNCTION public.fn_assert_pending_order_capacity(p_user_id BIGINT, p_is_replacement BOOLEAN DEFAULT FALSE)
RETURNS VOID LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  pending INTEGER;
  capacity INTEGER;
BEGIN
  SELECT pending_order_count, pending_order_limit INTO STRICT pending, capacity
  FROM public.fn_pending_order_capacity(p_user_id);

  IF pending >= capacity THEN
    RAISE EXCEPTION USING MESSAGE = 'PENDING_ORDER_LIMIT_EXCEEDED::' || CASE WHEN p_is_replacement
      THEN 'Khách hàng đang có 5 đơn chờ xác nhận. Phiếu vẫn ở trạng thái đã kiểm định. Hãy thử tạo đơn thay thế khi có chỗ.'
      ELSE 'Bạn đang có 5 đơn hàng chờ xác nhận. Vui lòng chờ nhân viên xác nhận đơn hàng hiện tại trước khi đặt thêm.'
    END, DETAIL = json_build_object('pendingOrderCount', pending, 'pendingOrderLimit', capacity)::TEXT;
  END IF;
END;
$$;

CREATE FUNCTION public.fn_enforce_pending_order_limit() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.status = 'PENDING' AND OLD.user_id = NEW.user_id THEN RETURN NEW; END IF;

  -- Lock and version the same customer row for every entry into the pending queue.
  -- A real write also detects a stale Repeatable Read snapshot.
  UPDATE public.users SET updated_at = statement_timestamp() WHERE user_id = NEW.user_id;
  PERFORM public.fn_assert_pending_order_capacity(NEW.user_id, NEW.replacement_for_order_id IS NOT NULL);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_order_membership_guard ON public.orders;
DROP FUNCTION IF EXISTS public.fn_order_membership_guard();

CREATE TRIGGER trg_order_pending_limit
  BEFORE INSERT OR UPDATE OF status, user_id ON public.orders
  FOR EACH ROW WHEN (NEW.status = 'PENDING')
  EXECUTE FUNCTION public.fn_enforce_pending_order_limit();

REVOKE EXECUTE ON FUNCTION public.fn_pending_order_capacity(BIGINT),
  public.fn_assert_pending_order_capacity(BIGINT, BOOLEAN), public.fn_enforce_pending_order_limit() FROM PUBLIC;
DO $$
DECLARE
  role_name TEXT;
BEGIN
  -- Supabase can grant routines to API roles through restored default privileges.
  FOR role_name IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role', 'lucid_vercel', 'lucid_report_reader') LOOP
    EXECUTE format(
      'REVOKE EXECUTE ON FUNCTION public.fn_pending_order_capacity(BIGINT), '
      'public.fn_assert_pending_order_capacity(BIGINT, BOOLEAN), public.fn_enforce_pending_order_limit() FROM %I',
      role_name
    );
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lucid_app') THEN
    GRANT EXECUTE ON FUNCTION public.fn_pending_order_capacity(BIGINT),
      public.fn_assert_pending_order_capacity(BIGINT, BOOLEAN) TO lucid_app;
  END IF;
END;
$$;
