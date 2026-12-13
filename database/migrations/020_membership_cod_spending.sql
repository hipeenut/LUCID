-- T04: shared destination for fresh 001–014 databases and the reviewed 015–018 schema.
DO $$
DECLARE
  present INTEGER;
BEGIN
  SELECT count(*) INTO present
  FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname IN ('membership_tiers', 'customer_memberships', 'membership_history');
  IF present NOT IN (0, 3) THEN
    RAISE EXCEPTION 'Unreviewed partial membership schema';
  END IF;
  IF present = 3 AND EXISTS (
    SELECT 1
    FROM (VALUES
      ('membership_tiers', 'cart_sku_limit,code,minimum_spend,name,order_value_limit,pending_order_limit,tier_id'),
      ('customer_memberships', 'tier_id,updated_at,user_id'),
      ('membership_history', 'actor_id,created_at,history_id,new_tier_id,old_tier_id,reason,spending,user_id')
    ) AS expected(table_name, columns)
    WHERE expected.columns IS DISTINCT FROM (
      SELECT string_agg(a.attname::text, ',' ORDER BY a.attname)
      FROM pg_catalog.pg_attribute a
      WHERE a.attrelid = to_regclass('public.' || expected.table_name) AND a.attnum > 0 AND NOT a.attisdropped
    )
  ) THEN
    RAISE EXCEPTION 'Unreviewed membership table layout';
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.membership_tiers (
  tier_id SMALLINT PRIMARY KEY CHECK (tier_id BETWEEN 1 AND 4),
  code VARCHAR(20) NOT NULL UNIQUE,
  name VARCHAR(50) NOT NULL,
  minimum_spend NUMERIC(15,2) NOT NULL UNIQUE DEFERRABLE INITIALLY IMMEDIATE CHECK (minimum_spend >= 0),
  cart_sku_limit INTEGER NOT NULL,
  order_value_limit NUMERIC(15,2) NOT NULL,
  pending_order_limit INTEGER NOT NULL DEFAULT 5 CHECK (pending_order_limit = 5),
  CHECK (tier_id <> 1 OR minimum_spend = 0)
);

CREATE TABLE IF NOT EXISTS public.customer_memberships (
  user_id BIGINT PRIMARY KEY REFERENCES public.users(user_id) ON DELETE CASCADE,
  tier_id SMALLINT NOT NULL DEFAULT 1 REFERENCES public.membership_tiers(tier_id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.membership_history (
  history_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  old_tier_id SMALLINT REFERENCES public.membership_tiers(tier_id),
  new_tier_id SMALLINT NOT NULL REFERENCES public.membership_tiers(tier_id),
  spending NUMERIC NOT NULL CHECK (spending >= 0),
  actor_id BIGINT REFERENCES public.users(user_id) ON DELETE SET NULL,
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Retire only the old T04 hooks. The old purchase guards remain active until their replacements.
DROP TRIGGER IF EXISTS trg_membership_policy_integrity ON public.membership_tiers;
DROP TRIGGER IF EXISTS trg_membership_order ON public.orders;
DROP TRIGGER IF EXISTS trg_membership_payment ON public.payments;
DROP TRIGGER IF EXISTS trg_membership_refund ON public.refunds;
DROP TRIGGER IF EXISTS trg_membership_new_customer ON public.user_roles;
DROP FUNCTION IF EXISTS public.fn_membership_financial_change();
DROP FUNCTION IF EXISTS public.fn_membership_new_customer();
DROP FUNCTION IF EXISTS public.fn_refresh_membership(BIGINT, TEXT);
DROP FUNCTION IF EXISTS public.fn_membership_policy_integrity();

ALTER TABLE public.membership_history ALTER COLUMN spending TYPE NUMERIC;
ALTER TABLE public.membership_tiers
  DROP CONSTRAINT IF EXISTS membership_tiers_cart_sku_limit_check,
  DROP CONSTRAINT IF EXISTS membership_tiers_order_value_limit_check;
ALTER TABLE public.membership_tiers
  ADD CONSTRAINT membership_tiers_cart_sku_limit_check CHECK (cart_sku_limit > 0),
  ADD CONSTRAINT membership_tiers_order_value_limit_check CHECK (order_value_limit > 0),
  ADD CONSTRAINT membership_tiers_fixed_codes_check CHECK (
    (tier_id, code) IN ((1,'MEMBER'), (2,'SILVER'), (3,'GOLD'), (4,'DIAMOND'))
  );

CREATE INDEX IF NOT EXISTS idx_customer_memberships_tier ON public.customer_memberships(tier_id, user_id);
CREATE INDEX IF NOT EXISTS idx_membership_history_customer ON public.membership_history(user_id, history_id DESC);

CREATE OR REPLACE FUNCTION public.fn_membership_spending(p_user_id BIGINT) RETURNS NUMERIC
LANGUAGE SQL STABLE SET search_path = pg_catalog, pg_temp AS $$
  WITH eligible_payments AS (
    SELECT p.payment_id, greatest(0, o.subtotal - o.discount_amount - o.exchange_credit_amount) AS merchandise
    FROM public.orders o
    JOIN public.payments p USING (order_id)
    WHERE o.user_id = p_user_id AND o.status = 'COMPLETED' AND p.method = 'COD'
      AND p.collected_at IS NOT NULL AND p.status IN ('COLLECTED', 'PARTIALLY_REFUNDED', 'REFUNDED')
  )
  SELECT round(greatest(
    0,
    coalesce((SELECT sum(merchandise) FROM eligible_payments), 0)
    - coalesce((SELECT sum(r.merchandise_amount)
                FROM public.refunds r JOIN eligible_payments p USING (payment_id)
                WHERE r.status = 'COMPLETED'), 0)
  ), 2);
$$;

CREATE FUNCTION public.fn_sync_membership(p_user_id BIGINT, p_reason TEXT, p_actor_id BIGINT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  previous_tier SMALLINT;
  next_tier SMALLINT;
  spend NUMERIC;
BEGIN
  -- All refresh paths serialize on the same customer. Financial hooks are deferred
  -- until the order, payment and refund changes in the transaction are visible.
  PERFORM 1 FROM public.users WHERE user_id = p_user_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN RETURN; END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.user_roles ur JOIN public.roles r USING (role_id)
    WHERE ur.user_id = p_user_id AND r.role_code = 'CUSTOMER'
  ) THEN
    DELETE FROM public.customer_memberships WHERE user_id = p_user_id;
    RETURN;
  END IF;

  spend := public.fn_membership_spending(p_user_id);
  SELECT tier_id INTO STRICT next_tier FROM public.membership_tiers
    WHERE minimum_spend <= spend ORDER BY minimum_spend DESC LIMIT 1;
  SELECT tier_id INTO previous_tier FROM public.customer_memberships WHERE user_id = p_user_id;

  INSERT INTO public.customer_memberships (user_id, tier_id)
  VALUES (p_user_id, next_tier)
  ON CONFLICT (user_id) DO UPDATE SET tier_id = EXCLUDED.tier_id, updated_at = clock_timestamp();
  IF previous_tier IS DISTINCT FROM next_tier THEN
    INSERT INTO public.membership_history (user_id, old_tier_id, new_tier_id, spending, actor_id, reason)
    VALUES (p_user_id, previous_tier, next_tier, spend, p_actor_id, p_reason);
  END IF;
END;
$$;

CREATE FUNCTION public.fn_membership_source_changed() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  old_user BIGINT;
  new_user BIGINT;
  customer BIGINT;
  change_reason TEXT := 'FINANCIAL_CHANGE';
BEGIN
  IF TG_TABLE_NAME = 'user_roles' THEN
    change_reason := 'CUSTOMER_ROLE';
    IF TG_OP <> 'INSERT' AND EXISTS (SELECT 1 FROM public.roles WHERE role_id = OLD.role_id AND role_code = 'CUSTOMER') THEN
      old_user := OLD.user_id;
    END IF;
    IF TG_OP <> 'DELETE' AND EXISTS (SELECT 1 FROM public.roles WHERE role_id = NEW.role_id AND role_code = 'CUSTOMER') THEN
      new_user := NEW.user_id;
    END IF;
  ELSIF TG_TABLE_NAME = 'orders' THEN
    IF TG_OP <> 'INSERT' AND OLD.status = 'COMPLETED' THEN old_user := OLD.user_id; END IF;
    IF TG_OP <> 'DELETE' AND NEW.status = 'COMPLETED' THEN new_user := NEW.user_id; END IF;
  ELSIF TG_TABLE_NAME = 'payments' THEN
    IF TG_OP <> 'INSERT' AND OLD.collected_at IS NOT NULL THEN
      SELECT user_id INTO old_user FROM public.orders WHERE order_id = OLD.order_id;
    END IF;
    IF TG_OP <> 'DELETE' AND NEW.collected_at IS NOT NULL THEN
      SELECT user_id INTO new_user FROM public.orders WHERE order_id = NEW.order_id;
    END IF;
  ELSIF TG_TABLE_NAME = 'refunds' THEN
    IF TG_OP <> 'INSERT' AND OLD.status = 'COMPLETED' THEN
      SELECT o.user_id INTO old_user FROM public.payments p JOIN public.orders o USING (order_id)
      WHERE p.payment_id = OLD.payment_id;
    END IF;
    IF TG_OP <> 'DELETE' AND NEW.status = 'COMPLETED' THEN
      SELECT o.user_id INTO new_user FROM public.payments p JOIN public.orders o USING (order_id)
      WHERE p.payment_id = NEW.payment_id;
    END IF;
  END IF;

  FOR customer IN
    SELECT DISTINCT id FROM unnest(ARRAY[old_user, new_user]) AS u(id) WHERE id IS NOT NULL ORDER BY id
  LOOP
    PERFORM public.fn_sync_membership(customer, change_reason);
  END LOOP;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER trg_membership_order
AFTER INSERT OR UPDATE OF user_id, status, subtotal, direct_discount_amount, voucher_discount_amount, exchange_credit_amount OR DELETE ON public.orders
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.fn_membership_source_changed();
CREATE CONSTRAINT TRIGGER trg_membership_payment
AFTER INSERT OR UPDATE OF order_id, method, status, collected_at OR DELETE ON public.payments
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.fn_membership_source_changed();
CREATE CONSTRAINT TRIGGER trg_membership_refund
AFTER INSERT OR UPDATE OF payment_id, status, merchandise_amount OR DELETE ON public.refunds
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.fn_membership_source_changed();
CREATE CONSTRAINT TRIGGER trg_membership_new_customer
AFTER INSERT OR UPDATE OR DELETE ON public.user_roles
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.fn_membership_source_changed();

CREATE FUNCTION public.fn_validate_membership_policy() RETURNS VOID
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF (SELECT count(*) FROM public.membership_tiers) <> 4 OR EXISTS (
    SELECT 1 FROM public.membership_tiers lower_tier
    JOIN public.membership_tiers higher_tier ON higher_tier.tier_id = lower_tier.tier_id + 1
    WHERE higher_tier.minimum_spend <= lower_tier.minimum_spend
       OR higher_tier.cart_sku_limit < lower_tier.cart_sku_limit
       OR higher_tier.order_value_limit < lower_tier.order_value_limit
  ) THEN
    RAISE EXCEPTION 'INVALID_MEMBERSHIP_POLICY::Cần đủ bốn hạng, ngưỡng tăng dần và hạn mức không giảm theo hạng.';
  END IF;
END;
$$;

CREATE FUNCTION public.fn_update_membership_policy(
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
     OR p_cart_limit IS NULL OR p_cart_limit < 1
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
  SET minimum_spend = p_minimum, cart_sku_limit = p_cart_limit, order_value_limit = p_order_limit
  WHERE code = p_code AND (minimum_spend, cart_sku_limit, order_value_limit)
                       IS DISTINCT FROM (p_minimum, p_cart_limit, p_order_limit);
  PERFORM public.fn_validate_membership_policy();

  IF threshold_changed THEN
    FOR customer IN SELECT user_id FROM public.customer_memberships ORDER BY user_id LOOP
      PERFORM public.fn_sync_membership(customer, 'POLICY_CHANGE', p_actor_id);
    END LOOP;
  END IF;
END;
$$;

CREATE FUNCTION public.fn_initialize_membership(p_reason TEXT) RETURNS VOID
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  customer BIGINT;
BEGIN
  PERFORM pg_advisory_xact_lock(8404, 1);
  INSERT INTO public.membership_tiers (tier_id, code, name, minimum_spend, cart_sku_limit, order_value_limit)
  VALUES (1,'MEMBER','Thành viên',0,30,30000000),
         (2,'SILVER','Bạc',10000000,40,40000000),
         (3,'GOLD','Vàng',30000000,50,50000000),
         (4,'DIAMOND','Kim cương',70000000,60,70000000)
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

-- Reapply these object-specific privileges when setupRoles runs after migrations.
CREATE FUNCTION public.fn_configure_membership_grants() RETURNS VOID
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  grantee TEXT;
  table_name TEXT;
  managed_tables CONSTANT TEXT := 'public.membership_tiers, public.customer_memberships, public.membership_history';
  managed_functions CONSTANT TEXT :=
    'public.fn_membership_spending(BIGINT), public.fn_sync_membership(BIGINT,TEXT,BIGINT), '
    'public.fn_membership_source_changed(), public.fn_validate_membership_policy(), '
    'public.fn_update_membership_policy(BIGINT,TEXT,NUMERIC,INTEGER,NUMERIC), '
    'public.fn_initialize_membership(TEXT), public.fn_configure_membership_grants()';
BEGIN
  EXECUTE format('REVOKE ALL ON TABLE %s FROM PUBLIC', managed_tables);
  EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', managed_functions);
  REVOKE ALL ON SEQUENCE public.membership_history_history_id_seq FROM PUBLIC;

  FOR grantee IN
    SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role', 'lucid_app', 'lucid_vercel', 'lucid_report_reader')
  LOOP
    EXECUTE format('REVOKE ALL ON TABLE %s FROM %I', managed_tables, grantee);
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM %I', managed_functions, grantee);
    EXECUTE format('REVOKE ALL ON SEQUENCE public.membership_history_history_id_seq FROM %I', grantee);
  END LOOP;

  FOREACH table_name IN ARRAY ARRAY['membership_tiers', 'customer_memberships', 'membership_history'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('DROP POLICY IF EXISTS lucid_app_access ON public.%I', table_name);
    EXECUTE format('DROP POLICY IF EXISTS lucid_report_read ON public.%I', table_name);
    FOR grantee IN SELECT rolname FROM pg_roles WHERE rolname IN ('lucid_app', 'lucid_report_reader') LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', grantee || '_membership_read', table_name);
      EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO %I USING (true)',
                     grantee || '_membership_read', table_name, grantee);
      EXECUTE format('GRANT SELECT ON TABLE public.%I TO %I', table_name, grantee);
    END LOOP;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lucid_app') THEN
    GRANT EXECUTE ON FUNCTION public.fn_membership_spending(BIGINT),
      public.fn_update_membership_policy(BIGINT,TEXT,NUMERIC,INTEGER,NUMERIC) TO lucid_app;
  END IF;
END;
$$;

SELECT public.fn_configure_membership_grants();
SELECT public.fn_initialize_membership('MEMBERSHIP_MIGRATION');
