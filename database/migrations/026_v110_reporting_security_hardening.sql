-- ==============================================================================
-- Migration 026: v1.1.0 Reporting Views, Query Optimization Indexes,
--                Order Value Update Guard & Least-Privilege API Role Hardening
-- Closes audit findings:
--   - BUG-H01: Add vw_membership_tier_summary & vw_pending_orders_summary,
--              align vw_customer_statistics with fn_membership_spending and
--              add tier_code/tier_name/pending_order_count, and align
--              vw_best_selling_products collected_at filter.
--   - BUG-H02: Revoke residual table/view/sequence/routine grants from Supabase
--              API roles (anon, authenticated) and narrow internal trigger
--              routine execution privileges.
--   - BUG-M02: Extend trg_order_value_limit to BEFORE INSERT OR UPDATE OF
--              user_id, total_amount, status and guard NULL p_total.
--   - V110-24: Add partial index on completed orders by customer and composite
--              primary-image lookup index on product_images.
-- Safe on both fresh (001-014 + 020-025) and restored Supabase databases.
-- ==============================================================================

-- 1. BUG-M02: Guard NULL p_total and protect PENDING orders on UPDATE too
CREATE OR REPLACE FUNCTION public.fn_assert_order_value_limit(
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

  IF p_total IS NULL OR p_total > order_limit THEN
    RAISE EXCEPTION USING MESSAGE = 'ORDER_VALUE_LIMIT_EXCEEDED::' || CASE WHEN p_is_replacement
      THEN 'Tiền COD phải trả cho đơn thay thế vượt hạn mức của hạng thành viên hiện tại.'
      ELSE 'Hạng thành viên hiện tại của bạn không cho phép đặt đơn hàng vượt quá hạn mức quy định. Vui lòng điều chỉnh giỏ hàng.'
    END, DETAIL = json_build_object(
      'totalAmount', CASE WHEN p_total IS NULL THEN NULL ELSE round(p_total, 2)::TEXT END,
      'orderValueLimit', order_limit::TEXT
    )::TEXT;
  END IF;
  RETURN p_total;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_enforce_order_value_limit()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF (TG_OP = 'INSERT' AND NEW.status = 'PENDING')
     OR (TG_OP = 'UPDATE' AND (
       NEW.status = 'PENDING'
       OR NEW.total_amount IS DISTINCT FROM OLD.total_amount
       OR NEW.user_id IS DISTINCT FROM OLD.user_id
     )) THEN
    PERFORM public.fn_assert_order_value_limit(
      NEW.user_id,
      NEW.total_amount,
      NEW.replacement_for_order_id IS NOT NULL
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_order_value_limit ON public.orders;
CREATE TRIGGER trg_order_value_limit
  BEFORE INSERT OR UPDATE OF user_id, total_amount, status ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_enforce_order_value_limit();

-- 2. V110-24: Targeted indexes verified by EXPLAIN ANALYZE on 5,000+ rows
CREATE INDEX IF NOT EXISTS idx_orders_completed_customer
  ON public.orders (user_id)
  WHERE status = 'COMPLETED';

CREATE INDEX IF NOT EXISTS idx_product_images_product_primary_order
  ON public.product_images (product_id, is_primary DESC, sort_order ASC, image_id ASC)
  INCLUDE (image_url);

-- 3. BUG-H01: Align existing views & add v1.1.0 membership + pending-order views
CREATE OR REPLACE VIEW public.vw_best_selling_products AS
WITH returned_by_oi AS (
  SELECT ri.order_item_id,
         COALESCE(SUM(ri.accepted_qty), 0)::INTEGER AS returned_qty
  FROM public.return_items ri
  JOIN public.returns r ON r.return_id = ri.return_id
  WHERE r.status IN ('INSPECTED', 'RESOLVED')
  GROUP BY ri.order_item_id
)
SELECT pv.product_id,
       p.name AS product_name,
       p.slug AS product_slug,
       oi.variant_id,
       pv.sku,
       COALESCE(SUM(CASE WHEN NOT oi.is_gift THEN GREATEST(0, oi.quantity - COALESCE(rb.returned_qty, 0)) ELSE 0 END), 0)::INTEGER AS net_sold_qty,
       COALESCE(SUM(CASE WHEN oi.is_gift THEN oi.quantity ELSE 0 END), 0)::INTEGER AS gift_qty,
       ROUND(COALESCE(SUM(CASE WHEN NOT oi.is_gift THEN
         CASE WHEN COALESCE(rb.returned_qty, 0) >= oi.quantity THEN 0
              ELSE oi.line_total * (oi.quantity - COALESCE(rb.returned_qty, 0))::NUMERIC / oi.quantity::NUMERIC END
       ELSE 0 END), 0), 2)::NUMERIC(15,2) AS net_sales_amount
FROM public.order_items oi
JOIN public.orders o ON o.order_id = oi.order_id
JOIN public.payments pay ON pay.order_id = o.order_id
JOIN public.product_variants pv ON pv.variant_id = oi.variant_id
JOIN public.products p ON p.product_id = pv.product_id
LEFT JOIN returned_by_oi rb ON rb.order_item_id = oi.order_item_id
WHERE o.status IN ('DELIVERED', 'COMPLETED')
  AND pay.status IN ('COLLECTED', 'PARTIALLY_REFUNDED', 'REFUNDED')
  AND pay.collected_at IS NOT NULL
GROUP BY pv.product_id, p.name, p.slug, oi.variant_id, pv.sku
ORDER BY net_sold_qty DESC, net_sales_amount DESC;

ALTER VIEW public.vw_best_selling_products SET (security_invoker = true);

-- Align vw_customer_statistics with fn_membership_spending & append membership/pending columns
CREATE OR REPLACE VIEW public.vw_customer_statistics AS
WITH eligible_payments AS (
  SELECT o.user_id,
         o.order_id,
         o.created_at,
         p.payment_id,
         GREATEST(0, (o.subtotal - o.discount_amount) - o.exchange_credit_amount) AS merchandise
  FROM public.orders o
  JOIN public.payments p ON p.order_id = o.order_id
  WHERE o.status = 'COMPLETED'
    AND p.method = 'COD'
    AND p.collected_at IS NOT NULL
    AND p.status IN ('COLLECTED', 'PARTIALLY_REFUNDED', 'REFUNDED')
),
cust_orders AS (
  SELECT ep.user_id,
         COUNT(ep.order_id)::INTEGER AS completed_order_count,
         COALESCE(SUM(ep.merchandise), 0)::NUMERIC(15,2) AS gross_spend,
         MAX(ep.created_at) AS last_order_at
  FROM eligible_payments ep
  GROUP BY ep.user_id
),
cust_refunds AS (
  SELECT ep.user_id,
         COALESCE(SUM(rf.merchandise_amount), 0)::NUMERIC(15,2) AS refunded_amount
  FROM public.refunds rf
  JOIN eligible_payments ep ON ep.payment_id = rf.payment_id
  WHERE rf.status = 'COMPLETED'
  GROUP BY ep.user_id
),
cust_pending AS (
  SELECT o.user_id,
         COUNT(*)::INTEGER AS pending_order_count
  FROM public.orders o
  WHERE o.status = 'PENDING'
  GROUP BY o.user_id
)
SELECT u.user_id,
       u.full_name,
       u.email,
       u.status,
       COALESCE(co.completed_order_count, 0)::INTEGER AS completed_order_count,
       ROUND(GREATEST(0, COALESCE(co.gross_spend, 0.00) - COALESCE(cr.refunded_amount, 0.00)), 2)::NUMERIC(15,2) AS net_spend,
       co.last_order_at,
       COALESCE(mt.code, member_tier.code) AS tier_code,
       COALESCE(mt.name, member_tier.name) AS tier_name,
       COALESCE(cp.pending_order_count, 0)::INTEGER AS pending_order_count
FROM public.users u
JOIN public.user_roles ur ON ur.user_id = u.user_id
JOIN public.roles r ON r.role_id = ur.role_id AND r.role_code = 'CUSTOMER'
CROSS JOIN (SELECT code, name FROM public.membership_tiers WHERE code = 'MEMBER') member_tier
LEFT JOIN public.customer_memberships cm ON cm.user_id = u.user_id
LEFT JOIN public.membership_tiers mt ON mt.tier_id = cm.tier_id
LEFT JOIN cust_orders co ON co.user_id = u.user_id
LEFT JOIN cust_refunds cr ON cr.user_id = u.user_id
LEFT JOIN cust_pending cp ON cp.user_id = u.user_id
ORDER BY net_spend DESC, u.user_id ASC;

ALTER VIEW public.vw_customer_statistics SET (security_invoker = true);

-- View #11: Membership tier distribution & spending summary
CREATE OR REPLACE VIEW public.vw_membership_tier_summary AS
SELECT mt.tier_id,
       mt.code AS tier_code,
       mt.name AS tier_name,
       mt.minimum_spend,
       mt.cart_sku_limit,
       mt.order_value_limit,
       mt.pending_order_limit,
       COUNT(cs.user_id)::INTEGER AS customer_count,
       COALESCE(SUM(cs.completed_order_count), 0)::INTEGER AS completed_order_count,
       COALESCE(SUM(cs.net_spend), 0.00)::NUMERIC(15,2) AS total_net_spend,
       ROUND(COALESCE(AVG(cs.net_spend), 0.00), 2)::NUMERIC(15,2) AS avg_net_spend,
       COALESCE(SUM(cs.pending_order_count), 0)::INTEGER AS total_pending_orders
FROM public.membership_tiers mt
LEFT JOIN public.vw_customer_statistics cs ON cs.tier_code = mt.code
GROUP BY mt.tier_id, mt.code, mt.name, mt.minimum_spend, mt.cart_sku_limit, mt.order_value_limit, mt.pending_order_limit
ORDER BY mt.tier_id ASC;

ALTER VIEW public.vw_membership_tier_summary SET (security_invoker = true);

-- View #12: Pending order queue capacity & backlog by customer
CREATE OR REPLACE VIEW public.vw_pending_orders_summary AS
WITH pending_agg AS (
  SELECT o.user_id,
         COUNT(*)::INTEGER AS pending_order_count,
         COALESCE(SUM(o.total_amount), 0.00)::NUMERIC(15,2) AS total_pending_amount,
         MIN(o.created_at) AS oldest_pending_at,
         MAX(o.created_at) AS latest_pending_at
  FROM public.orders o
  WHERE o.status = 'PENDING'
  GROUP BY o.user_id
)
SELECT u.user_id,
       u.full_name,
       u.email,
       COALESCE(mt.code, member_tier.code) AS tier_code,
       COALESCE(mt.name, member_tier.name) AS tier_name,
       pa.pending_order_count,
       COALESCE(mt.pending_order_limit, member_tier.pending_order_limit) AS pending_order_limit,
       GREATEST(0, COALESCE(mt.pending_order_limit, member_tier.pending_order_limit) - pa.pending_order_count)::INTEGER AS remaining_slots,
       (pa.pending_order_count >= COALESCE(mt.pending_order_limit, member_tier.pending_order_limit)) AS is_at_limit,
       pa.total_pending_amount,
       pa.oldest_pending_at,
       pa.latest_pending_at
FROM pending_agg pa
JOIN public.users u ON u.user_id = pa.user_id
CROSS JOIN (SELECT code, name, pending_order_limit FROM public.membership_tiers WHERE code = 'MEMBER') member_tier
LEFT JOIN public.customer_memberships cm ON cm.user_id = pa.user_id
LEFT JOIN public.membership_tiers mt ON mt.tier_id = cm.tier_id
ORDER BY pa.pending_order_count DESC, pa.oldest_pending_at ASC, u.user_id ASC;

ALTER VIEW public.vw_pending_orders_summary SET (security_invoker = true);

-- 4. BUG-H02: Harden API role privileges & internal trigger functions
DO $$
DECLARE
  api_role TEXT;
  v_name TEXT;
  internal_fn TEXT;
  v110_views TEXT[] := ARRAY[
    'vw_customer_statistics', 'vw_best_selling_products',
    'vw_membership_tier_summary', 'vw_pending_orders_summary'
  ];
  internal_fns TEXT[] := ARRAY[
    'public.fn_enforce_cart_sku_growth()',
    'public.fn_enforce_cart_reactivation_limit()',
    'public.fn_enforce_order_value_limit()',
    'public.fn_enforce_pending_order_limit()'
  ];
BEGIN
  -- Revoke ALL public table/view/sequence/routine privileges from Supabase PostgREST API roles
  -- (LUCID backend connects via dedicated lucid_app / lucid_vercel roles, never via anon/authenticated).
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', api_role);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', api_role);
      EXECUTE format('REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM %I', api_role);
      EXECUTE format('REVOKE EXECUTE ON ALL PROCEDURES IN SCHEMA public FROM %I', api_role);
      BEGIN
        EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I', api_role);
        EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I', api_role);
        EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM %I', api_role);
      EXCEPTION WHEN insufficient_privilege THEN
        NULL;
      END;
    END IF;
  END LOOP;

  BEGIN
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  -- Narrow 021/022 helper & trigger functions across all non-owner roles
  FOREACH internal_fn IN ARRAY internal_fns LOOP
    IF to_regprocedure(internal_fn) IS NOT NULL THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', internal_fn);
      FOR api_role IN SELECT rolname FROM pg_roles
        WHERE rolname IN ('anon', 'authenticated', 'service_role', 'lucid_app', 'lucid_vercel', 'lucid_report_reader')
      LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM %I', internal_fn, api_role);
      END LOOP;
    END IF;
  END LOOP;

  FOR api_role IN SELECT rolname FROM pg_roles
    WHERE rolname IN ('anon', 'authenticated', 'service_role', 'lucid_report_reader')
  LOOP
    EXECUTE format(
      'REVOKE EXECUTE ON FUNCTION public.fn_cart_sku_limit(BIGINT), public.fn_assert_order_value_limit(BIGINT, NUMERIC, BOOLEAN) FROM %I',
      api_role
    );
  END LOOP;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lucid_app') THEN
    GRANT EXECUTE ON FUNCTION public.fn_cart_sku_limit(BIGINT),
      public.fn_assert_order_value_limit(BIGINT, NUMERIC, BOOLEAN) TO lucid_app;
  END IF;

  -- Grant SELECT on new & updated reporting views strictly to lucid_app and lucid_report_reader
  FOREACH v_name IN ARRAY v110_views LOOP
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC', v_name);
    FOR api_role IN SELECT rolname FROM pg_roles
      WHERE rolname IN ('anon', 'authenticated', 'service_role', 'lucid_app', 'lucid_report_reader')
    LOOP
      EXECUTE format('REVOKE ALL ON public.%I FROM %I', v_name, api_role);
    END LOOP;
    FOR api_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('lucid_app', 'lucid_report_reader') LOOP
      EXECUTE format('GRANT SELECT ON public.%I TO %I', v_name, api_role);
    END LOOP;
  END LOOP;
END;
$$;
