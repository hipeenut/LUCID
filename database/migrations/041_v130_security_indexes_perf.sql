-- ==============================================================================
-- Migration 041: v1.3.0 Security Hardening, Refresh Sessions, FK Indexes,
-- Vietnamese Trigram Search & Reporting / Membership Performance Optimization
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Refresh Session Store (Refresh Token Rotation, Reuse Detection & Logout)
-- ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.refresh_sessions (
  session_id UUID PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  family_id UUID NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  replaced_by UUID REFERENCES public.refresh_sessions(session_id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.refresh_sessions ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_refresh_sessions_user_active
  ON public.refresh_sessions(user_id, expires_at DESC)
  WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_refresh_sessions_family
  ON public.refresh_sessions(family_id);
CREATE INDEX IF NOT EXISTS idx_refresh_sessions_replaced_by
  ON public.refresh_sessions(replaced_by);
CREATE INDEX IF NOT EXISTS idx_refresh_sessions_expires_at
  ON public.refresh_sessions(expires_at);

-- ------------------------------------------------------------------------------
-- 2. Defense-in-Depth Hardening for SECURITY DEFINER Routines (Audit S-01)
-- ------------------------------------------------------------------------------

ALTER FUNCTION public.fn_catalog_status_retirement()
  SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.fn_delete_lifecycle(text, bigint, bigint, text)
  SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION public.fn_purge_variant_internal(p_variant_id BIGINT, p_actor BIGINT, p_reason TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_blocker TEXT;
  v_inv RECORD;
  v_meta RECORD;
  v_urls TEXT[];
BEGIN
  IF current_setting('lucid.purge_in_progress', true) IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'FORBIDDEN::Hàm xóa vĩnh viễn nội bộ chỉ được gọi thông qua fn_recycle.';
  END IF;

  SELECT pv.variant_id, pv.sku, p.name AS product_name, b.name AS brand_name
  INTO v_meta
  FROM product_variants pv
  JOIN products p ON p.product_id = pv.product_id
  JOIN brands b ON b.brand_id = p.brand_id
  WHERE pv.variant_id = p_variant_id
  FOR UPDATE OF pv;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('kind', 'variants', 'id', p_variant_id::text, 'action', 'blocked', 'reason', 'Không tìm thấy SKU.');
  END IF;

  SELECT * INTO v_inv FROM inventory WHERE variant_id = p_variant_id FOR UPDATE;
  v_blocker := fn_sku_purge_blocker(p_variant_id);
  IF v_blocker IS NOT NULL THEN
    RAISE EXCEPTION 'BUSINESS_RULE_VIOLATION::%', v_blocker;
  END IF;

  -- Preserve historical brand snapshot on any pre-039 order_items before nulling variant_id
  UPDATE order_items
  SET brand_name_snapshot = COALESCE(brand_name_snapshot, v_meta.brand_name)
  WHERE variant_id = p_variant_id AND brand_name_snapshot IS NULL;

  -- Queue variant-specific images for R2 cleanup (still protected by order_items.image_url_snapshot)
  v_urls := ARRAY(SELECT image_url FROM product_images WHERE variant_id = p_variant_id);
  INSERT INTO storage_cleanup_jobs(image_url)
  SELECT DISTINCT url FROM unnest(v_urls) url WHERE url IS NOT NULL
  ON CONFLICT(image_url) DO UPDATE
    SET completed_at = NULL, next_attempt_at = now(), attempts = 0, last_attempt_at = NULL;

  DELETE FROM product_images WHERE variant_id = p_variant_id;
  DELETE FROM cart_items WHERE variant_id = p_variant_id;
  DELETE FROM promotion_products WHERE variant_id = p_variant_id;
  DELETE FROM promotion_gifts WHERE buy_variant_id = p_variant_id OR gift_variant_id = p_variant_id;

  -- Audited inventory write-off if unused on-hand stock remains (quantity_reserved is guaranteed 0)
  IF v_inv.variant_id IS NOT NULL THEN
    IF v_inv.quantity_on_hand > 0 THEN
      INSERT INTO stock_movements (
        variant_id, sku_snapshot, product_name_snapshot,
        movement_type, delta_on_hand, delta_reserved,
        balance_on_hand_after, balance_reserved_after, unit_cost,
        source_type, actor_id, note
      ) VALUES (
        p_variant_id, v_meta.sku, v_meta.product_name,
        'LIFECYCLE_PURGE', -v_inv.quantity_on_hand, 0,
        0, 0, v_inv.average_cost,
        'LIFECYCLE', p_actor,
        'Xuất hủy tồn kho khi xóa vĩnh viễn từ Thùng rác: ' || p_reason
      );
      UPDATE inventory SET quantity_on_hand = 0 WHERE variant_id = p_variant_id;
    END IF;
    DELETE FROM inventory WHERE variant_id = p_variant_id;
  END IF;

  DELETE FROM recycle_bin WHERE kind = 'variants' AND id = p_variant_id;
  DELETE FROM product_variants WHERE variant_id = p_variant_id;

  INSERT INTO data_lifecycle_audit(actor_id, entity_kind, entity_id, action, reason)
  VALUES (p_actor, 'variants', p_variant_id, 'deleted', p_reason);

  RETURN jsonb_build_object('kind', 'variants', 'id', p_variant_id::text, 'action', 'deleted');
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_purge_product_internal(p_product_id BIGINT, p_actor BIGINT, p_reason TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_rec RECORD;
  v_urls TEXT[];
  v_children JSONB := '[]'::jsonb;
  v_child JSONB;
BEGIN
  IF current_setting('lucid.purge_in_progress', true) IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'FORBIDDEN::Hàm xóa vĩnh viễn nội bộ chỉ được gọi thông qua fn_recycle.';
  END IF;

  PERFORM 1 FROM products WHERE product_id = p_product_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('kind', 'products', 'id', p_product_id::text, 'action', 'blocked', 'reason', 'Không tìm thấy sản phẩm.');
  END IF;

  FOR v_rec IN SELECT variant_id FROM product_variants WHERE product_id = p_product_id ORDER BY variant_id LOOP
    v_child := fn_purge_variant_internal(v_rec.variant_id, p_actor, p_reason);
    v_children := v_children || jsonb_build_array(v_child);
  END LOOP;

  v_urls := ARRAY(SELECT image_url FROM product_images WHERE product_id = p_product_id);
  INSERT INTO storage_cleanup_jobs(image_url)
  SELECT DISTINCT url FROM unnest(v_urls) url WHERE url IS NOT NULL
  ON CONFLICT(image_url) DO UPDATE
    SET completed_at = NULL, next_attempt_at = now(), attempts = 0, last_attempt_at = NULL;

  FOR v_rec IN SELECT flash_sale_id FROM flash_sales WHERE product_id = p_product_id ORDER BY flash_sale_id LOOP
    DELETE FROM recycle_bin WHERE kind = 'flash-sales' AND id = v_rec.flash_sale_id;
    DELETE FROM flash_sales WHERE flash_sale_id = v_rec.flash_sale_id;
    INSERT INTO data_lifecycle_audit(actor_id, entity_kind, entity_id, action, reason)
    VALUES (p_actor, 'flash-sales', v_rec.flash_sale_id, 'deleted', p_reason);
    v_children := v_children || jsonb_build_array(
      jsonb_build_object('kind', 'flash-sales', 'id', v_rec.flash_sale_id::text, 'action', 'deleted')
    );
  END LOOP;

  DELETE FROM wishlists WHERE product_id = p_product_id;
  DELETE FROM recommended_products WHERE product_id = p_product_id;
  DELETE FROM product_provenance WHERE product_id = p_product_id;
  DELETE FROM product_images WHERE product_id = p_product_id;

  DELETE FROM recycle_bin WHERE kind = 'products' AND id = p_product_id;
  DELETE FROM products WHERE product_id = p_product_id;

  INSERT INTO data_lifecycle_audit(actor_id, entity_kind, entity_id, action, reason)
  VALUES (p_actor, 'products', p_product_id, 'deleted', p_reason);

  RETURN jsonb_build_object('kind', 'products', 'id', p_product_id::text, 'action', 'deleted', 'children', v_children);
END;
$$;

-- ------------------------------------------------------------------------------
-- 3. Covering Indexes for All 43 Unindexed Foreign Keys + Hot Reporting Paths
-- ------------------------------------------------------------------------------

-- Hot transactional / catalog / inventory FKs
CREATE INDEX IF NOT EXISTS idx_cart_items_variant_id ON public.cart_items(variant_id);
CREATE INDEX IF NOT EXISTS idx_categories_parent_id ON public.categories(parent_id);
CREATE INDEX IF NOT EXISTS idx_product_images_product_variant ON public.product_images(product_id, variant_id);
CREATE INDEX IF NOT EXISTS idx_product_variants_color_id ON public.product_variants(color_id);
CREATE INDEX IF NOT EXISTS idx_product_variants_size_id ON public.product_variants(size_id);
CREATE INDEX IF NOT EXISTS idx_wishlists_product_id ON public.wishlists(product_id);

CREATE INDEX IF NOT EXISTS idx_stock_movements_order_id ON public.stock_movements(order_id);
CREATE INDEX IF NOT EXISTS idx_stock_movements_return_id ON public.stock_movements(return_id);
CREATE INDEX IF NOT EXISTS idx_stock_movements_actor_id ON public.stock_movements(actor_id);
CREATE INDEX IF NOT EXISTS idx_stock_issue_items_order_item_id ON public.stock_issue_items(order_item_id);
CREATE INDEX IF NOT EXISTS idx_stock_issue_items_variant_id ON public.stock_issue_items(variant_id);
CREATE INDEX IF NOT EXISTS idx_stock_receipt_items_variant_id ON public.stock_receipt_items(variant_id);
CREATE INDEX IF NOT EXISTS idx_stock_check_items_variant_id ON public.stock_check_items(variant_id);

CREATE INDEX IF NOT EXISTS idx_promotion_usages_user_id ON public.promotion_usages(user_id);
CREATE INDEX IF NOT EXISTS idx_promotion_usages_voucher_id ON public.promotion_usages(voucher_id);
CREATE INDEX IF NOT EXISTS idx_promotion_gifts_gift_variant_id ON public.promotion_gifts(gift_variant_id);
CREATE INDEX IF NOT EXISTS idx_order_items_source_promotion_id ON public.order_items(source_promotion_id);
CREATE INDEX IF NOT EXISTS idx_return_items_exchange_variant_id ON public.return_items(exchange_variant_id);

-- Audit / actor / admin reference FKs
CREATE INDEX IF NOT EXISTS idx_data_lifecycle_audit_actor_id ON public.data_lifecycle_audit(actor_id);
CREATE INDEX IF NOT EXISTS idx_flash_sales_created_by ON public.flash_sales(created_by);
CREATE INDEX IF NOT EXISTS idx_hero_banners_created_by ON public.hero_banners(created_by);
CREATE INDEX IF NOT EXISTS idx_membership_history_actor_id ON public.membership_history(actor_id);
CREATE INDEX IF NOT EXISTS idx_membership_history_new_tier_id ON public.membership_history(new_tier_id);
CREATE INDEX IF NOT EXISTS idx_membership_history_old_tier_id ON public.membership_history(old_tier_id);
CREATE INDEX IF NOT EXISTS idx_order_status_history_actor_id ON public.order_status_history(actor_id);
CREATE INDEX IF NOT EXISTS idx_payments_confirmed_by ON public.payments(confirmed_by);
CREATE INDEX IF NOT EXISTS idx_promotions_created_by ON public.promotions(created_by);
CREATE INDEX IF NOT EXISTS idx_recommended_products_updated_by ON public.recommended_products(updated_by);
CREATE INDEX IF NOT EXISTS idx_refunds_processed_by ON public.refunds(processed_by);
CREATE INDEX IF NOT EXISTS idx_return_status_history_actor_id ON public.return_status_history(actor_id);
CREATE INDEX IF NOT EXISTS idx_returns_approved_by ON public.returns(approved_by);
CREATE INDEX IF NOT EXISTS idx_returns_inspected_by ON public.returns(inspected_by);
CREATE INDEX IF NOT EXISTS idx_returns_requested_by ON public.returns(requested_by);
CREATE INDEX IF NOT EXISTS idx_returns_resolved_by ON public.returns(resolved_by);
CREATE INDEX IF NOT EXISTS idx_reviews_moderated_by ON public.reviews(moderated_by);
CREATE INDEX IF NOT EXISTS idx_stock_checks_approved_by ON public.stock_checks(approved_by);
CREATE INDEX IF NOT EXISTS idx_stock_checks_created_by ON public.stock_checks(created_by);
CREATE INDEX IF NOT EXISTS idx_stock_issues_created_by ON public.stock_issues(created_by);
CREATE INDEX IF NOT EXISTS idx_stock_issues_posted_by ON public.stock_issues(posted_by);
CREATE INDEX IF NOT EXISTS idx_stock_receipts_created_by ON public.stock_receipts(created_by);
CREATE INDEX IF NOT EXISTS idx_stock_receipts_posted_by ON public.stock_receipts(posted_by);
CREATE INDEX IF NOT EXISTS idx_user_roles_assigned_by ON public.user_roles(assigned_by);
CREATE INDEX IF NOT EXISTS idx_user_roles_role_id ON public.user_roles(role_id);

-- Partial covering indexes for reporting views & membership spending aggregation
CREATE INDEX IF NOT EXISTS idx_orders_recognized_covering
  ON public.orders(order_id)
  INCLUDE (status, subtotal, discount_amount, exchange_credit_amount, shipping_fee, shipping_discount, user_id)
  WHERE status IN ('DELIVERED', 'COMPLETED');

CREATE INDEX IF NOT EXISTS idx_payments_collected_covering
  ON public.payments(order_id)
  INCLUDE (collected_at, status)
  WHERE collected_at IS NOT NULL AND status IN ('COLLECTED', 'PARTIALLY_REFUNDED', 'REFUNDED');

CREATE INDEX IF NOT EXISTS idx_order_items_order_agg
  ON public.order_items(order_id)
  INCLUDE (order_item_id, variant_id, quantity, unit_cost, line_total, is_gift);

CREATE INDEX IF NOT EXISTS idx_refunds_completed_payment
  ON public.refunds(payment_id)
  INCLUDE (merchandise_amount, shipping_amount, refunded_at)
  WHERE status = 'COMPLETED';

-- ------------------------------------------------------------------------------
-- 4. Vietnamese Accent-Folding Helper & pg_trgm GIN Search Indexes (Audit P-03)
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.fn_vi_search_norm(p_text TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
STRICT
PARALLEL SAFE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT lower(translate(
    p_text,
    'ÁÀẢÃẠĂẮẰẲẴẶÂẤẦẨẪẬĐÉÈẺẼẸÊẾỀỂỄỆÍÌỈĨỊÓÒỎÕỌÔỐỒỔỖỘƠỚỜỞỠỢÚÙỦŨỤƯỨỪỬỮỰÝỲỶỸỴáàảãạăắằẳẵặâấầẩẫậđéèẻẽẹêếềểễệíìỉĩịóòỏõọôốồổỗộơớờởỡợúùủũụưứừửữựýỳỷỹỵ',
    'aaaaaaaaaaaaaaaaadeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyaaaaaaaaaaaaaaaaadeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyy'
  ));
$$;

DO $$
DECLARE
  trgm_schema TEXT;
  tbl_owner NAME;
BEGIN
  SELECT pg_get_userbyid(relowner) INTO tbl_owner FROM pg_class WHERE oid = 'public.products'::regclass;
  IF tbl_owner IS NOT NULL AND current_user <> tbl_owner THEN
    BEGIN
      EXECUTE format('ALTER FUNCTION public.fn_vi_search_norm(text) OWNER TO %I', tbl_owner);
    EXCEPTION WHEN insufficient_privilege THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION public.fn_vi_search_norm(text) TO %I', tbl_owner);
    END;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') THEN
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'extensions') THEN
        CREATE SCHEMA extensions;
        GRANT USAGE ON SCHEMA extensions TO PUBLIC;
      END IF;
      CREATE EXTENSION IF NOT EXISTS pg_trgm SCHEMA extensions;
    EXCEPTION WHEN OTHERS THEN
      -- Continue gracefully if pg_trgm is unavailable in restricted local builds
      NULL;
    END;
  END IF;

  SELECT n.nspname INTO trgm_schema
  FROM pg_opclass oc
  JOIN pg_namespace n ON n.oid = oc.opcnamespace
  WHERE oc.opcname = 'gin_trgm_ops'
  LIMIT 1;

  IF trgm_schema IS NOT NULL AND tbl_owner IS NOT NULL AND current_user <> tbl_owner THEN
    BEGIN
      EXECUTE format('GRANT USAGE ON SCHEMA %I TO %I', trgm_schema, tbl_owner);
    EXCEPTION WHEN insufficient_privilege THEN
      NULL;
    END;
  END IF;

  IF trgm_schema IS NOT NULL THEN
    EXECUTE format(
      'CREATE INDEX IF NOT EXISTS idx_products_name_vi_trgm ON public.products USING gin (public.fn_vi_search_norm(name) %I.gin_trgm_ops)',
      trgm_schema
    );
    EXECUTE format(
      'CREATE INDEX IF NOT EXISTS idx_brands_name_vi_trgm ON public.brands USING gin (public.fn_vi_search_norm(name) %I.gin_trgm_ops)',
      trgm_schema
    );
    EXECUTE format(
      'CREATE INDEX IF NOT EXISTS idx_variants_sku_trgm ON public.product_variants USING gin (lower(sku) %I.gin_trgm_ops)',
      trgm_schema
    );
    EXECUTE format(
      'CREATE INDEX IF NOT EXISTS idx_orders_code_trgm ON public.orders USING gin (lower(order_code) %I.gin_trgm_ops)',
      trgm_schema
    );
    EXECUTE format(
      'CREATE INDEX IF NOT EXISTS idx_users_email_trgm ON public.users USING gin (lower(email) %I.gin_trgm_ops)',
      trgm_schema
    );
  END IF;
END;
$$;

-- ------------------------------------------------------------------------------
-- 5. Optimize vw_monthly_profit (Single-Pass Recognized Orders — 3x Fewer Scans)
-- ------------------------------------------------------------------------------

CREATE OR REPLACE VIEW public.vw_monthly_profit
WITH (security_invoker = true) AS
WITH recognized_orders AS MATERIALIZED (
  SELECT o.order_id,
         TO_CHAR((p.collected_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::DATE, 'YYYY-MM') AS report_month,
         GREATEST(0, (o.subtotal - o.discount_amount) - o.exchange_credit_amount) AS gross_merchandise
  FROM public.orders o
  JOIN public.payments p ON p.order_id = o.order_id
  WHERE o.status IN ('DELIVERED', 'COMPLETED')
    AND p.status IN ('COLLECTED', 'PARTIALLY_REFUNDED', 'REFUNDED')
    AND p.collected_at IS NOT NULL
),
monthly_gross_rev AS (
  SELECT report_month,
         COALESCE(SUM(gross_merchandise), 0)::NUMERIC(15,2) AS gross_merchandise_revenue
  FROM recognized_orders
  GROUP BY report_month
),
monthly_refunds AS (
  SELECT TO_CHAR((rf.refunded_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::DATE, 'YYYY-MM') AS report_month,
         COALESCE(SUM(rf.merchandise_amount), 0)::NUMERIC(15,2) AS merchandise_refunded
  FROM public.refunds rf
  WHERE rf.status = 'COMPLETED'
  GROUP BY TO_CHAR((rf.refunded_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::DATE, 'YYYY-MM')
),
cogs_sold AS (
  SELECT ro.report_month,
         ROUND(COALESCE(SUM(oi.quantity::NUMERIC * COALESCE(oi.unit_cost, 0)), 0), 0)::NUMERIC(15,2) AS gross_cogs
  FROM recognized_orders ro
  JOIN public.order_items oi ON oi.order_id = ro.order_id
  GROUP BY ro.report_month
),
cogs_restocked AS (
  SELECT TO_CHAR((r.inspected_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::DATE, 'YYYY-MM') AS report_month,
         ROUND(COALESCE(SUM(ri.restock_qty::NUMERIC * COALESCE(oi.unit_cost, 0)), 0), 0)::NUMERIC(15,2) AS reversed_cogs
  FROM public.returns r
  JOIN recognized_orders ro ON ro.order_id = r.order_id
  JOIN public.return_items ri ON ri.return_id = r.return_id
  JOIN public.order_items oi ON oi.order_item_id = ri.order_item_id
  WHERE r.status IN ('INSPECTED', 'RESOLVED')
    AND r.inspected_at IS NOT NULL
    AND ri.restock_qty > 0
  GROUP BY TO_CHAR((r.inspected_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::DATE, 'YYYY-MM')
),
all_months AS (
  SELECT report_month FROM monthly_gross_rev
  UNION SELECT report_month FROM monthly_refunds
  UNION SELECT report_month FROM cogs_sold
  UNION SELECT report_month FROM cogs_restocked
)
SELECT m.report_month,
       (COALESCE(mgr.gross_merchandise_revenue, 0.00) - COALESCE(mrf.merchandise_refunded, 0.00))::NUMERIC(15,2) AS net_merchandise_revenue,
       COALESCE(cs.gross_cogs, 0.00)::NUMERIC(15,2) AS gross_cogs,
       COALESCE(cr.reversed_cogs, 0.00)::NUMERIC(15,2) AS reversed_cogs,
       (COALESCE(cs.gross_cogs, 0.00) - COALESCE(cr.reversed_cogs, 0.00))::NUMERIC(15,2) AS net_cogs,
       ((COALESCE(mgr.gross_merchandise_revenue, 0.00) - COALESCE(mrf.merchandise_refunded, 0.00))
         - (COALESCE(cs.gross_cogs, 0.00) - COALESCE(cr.reversed_cogs, 0.00)))::NUMERIC(15,2) AS gross_profit
FROM all_months m
LEFT JOIN monthly_gross_rev mgr ON mgr.report_month = m.report_month
LEFT JOIN monthly_refunds mrf ON mrf.report_month = m.report_month
LEFT JOIN cogs_sold cs ON cs.report_month = m.report_month
LEFT JOIN cogs_restocked cr ON cr.report_month = m.report_month
ORDER BY m.report_month DESC;

-- ------------------------------------------------------------------------------
-- 6. Set-Based fn_update_membership_policy (Eliminate Row-by-Row N+1 Loop)
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.fn_update_membership_policy(
  p_actor_id BIGINT, p_code TEXT, p_minimum NUMERIC, p_cart_limit INTEGER, p_order_limit NUMERIC
) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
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
    -- Lock all customer users in deterministic order once, then recompute tiers set-based
    PERFORM 1
    FROM public.users u
    JOIN public.customer_memberships cm ON cm.user_id = u.user_id
    ORDER BY u.user_id
    FOR NO KEY UPDATE OF u;

    WITH eligible_payments AS (
      SELECT o.user_id,
             p.payment_id,
             GREATEST(0, o.subtotal - o.discount_amount - o.exchange_credit_amount) AS merchandise
      FROM public.orders o
      JOIN public.payments p ON p.order_id = o.order_id
      WHERE o.status = 'COMPLETED'
        AND p.method = 'COD'
        AND p.collected_at IS NOT NULL
        AND p.status IN ('COLLECTED', 'PARTIALLY_REFUNDED', 'REFUNDED')
    ),
    gross_by_user AS (
      SELECT user_id, COALESCE(SUM(merchandise), 0) AS gross_spend
      FROM eligible_payments
      GROUP BY user_id
    ),
    refund_by_user AS (
      SELECT ep.user_id, COALESCE(SUM(rf.merchandise_amount), 0) AS refunded_spend
      FROM public.refunds rf
      JOIN eligible_payments ep ON ep.payment_id = rf.payment_id
      WHERE rf.status = 'COMPLETED'
      GROUP BY ep.user_id
    ),
    computed AS (
      SELECT cm.user_id,
             cm.tier_id AS old_tier_id,
             ROUND(GREATEST(0, COALESCE(g.gross_spend, 0) - COALESCE(r.refunded_spend, 0)), 2) AS spend,
             (
               SELECT mt.tier_id
               FROM public.membership_tiers mt
               WHERE mt.minimum_spend <= ROUND(GREATEST(0, COALESCE(g.gross_spend, 0) - COALESCE(r.refunded_spend, 0)), 2)
               ORDER BY mt.minimum_spend DESC
               LIMIT 1
             ) AS new_tier_id
      FROM public.customer_memberships cm
      LEFT JOIN gross_by_user g ON g.user_id = cm.user_id
      LEFT JOIN refund_by_user r ON r.user_id = cm.user_id
    ),
    updated AS (
      UPDATE public.customer_memberships cm
      SET tier_id = c.new_tier_id, updated_at = clock_timestamp()
      FROM computed c
      WHERE cm.user_id = c.user_id AND cm.tier_id IS DISTINCT FROM c.new_tier_id
      RETURNING c.user_id, c.old_tier_id, c.new_tier_id, c.spend
    )
    INSERT INTO public.membership_history (user_id, old_tier_id, new_tier_id, spending, actor_id, reason)
    SELECT user_id, old_tier_id, new_tier_id, spend, p_actor_id, 'POLICY_CHANGE'
    FROM updated
    ORDER BY user_id;
  END IF;
END;
$$;

-- ------------------------------------------------------------------------------
-- 7. Ownership, RLS Policies & Least-Privilege Grants for Migration 041 Objects
-- ------------------------------------------------------------------------------

DO $$
DECLARE
  owner_role NAME;
  r TEXT;
BEGIN
  SELECT pg_get_userbyid(relowner) INTO owner_role FROM pg_class WHERE oid = 'public.users'::regclass;
  IF owner_role = 'lucid_owner' AND current_user <> owner_role THEN
    ALTER TABLE public.refresh_sessions OWNER TO lucid_owner;
    ALTER FUNCTION public.fn_vi_search_norm(text) OWNER TO lucid_owner;
    ALTER FUNCTION public.fn_purge_variant_internal(bigint, bigint, text) OWNER TO lucid_owner;
    ALTER FUNCTION public.fn_purge_product_internal(bigint, bigint, text) OWNER TO lucid_owner;
    ALTER FUNCTION public.fn_update_membership_policy(bigint, text, numeric, integer, numeric) OWNER TO lucid_owner;
    ALTER VIEW public.vw_monthly_profit OWNER TO lucid_owner;
  END IF;

  REVOKE ALL ON TABLE public.refresh_sessions FROM PUBLIC;
  REVOKE ALL ON FUNCTION
    public.fn_vi_search_norm(text),
    public.fn_purge_variant_internal(bigint, bigint, text),
    public.fn_purge_product_internal(bigint, bigint, text),
    public.fn_sku_purge_blocker(bigint),
    public.fn_lifecycle_sku_safe(bigint)
  FROM PUBLIC;

  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('lucid_app', 'lucid_vercel', 'anon', 'authenticated', 'service_role', 'lucid_report_reader') LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.refresh_sessions FROM %I', r);
    EXECUTE format(
      'REVOKE EXECUTE ON FUNCTION
         public.fn_purge_variant_internal(bigint, bigint, text),
         public.fn_purge_product_internal(bigint, bigint, text),
         public.fn_sku_purge_blocker(bigint),
         public.fn_lifecycle_sku_safe(bigint)
       FROM %I', r
    );
    IF r IN ('lucid_app', 'lucid_vercel') THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.refresh_sessions TO %I', r);
      EXECUTE format('GRANT EXECUTE ON FUNCTION public.fn_vi_search_norm(text) TO %I', r);
      EXECUTE format('GRANT SELECT ON public.vw_monthly_profit TO %I', r);
    ELSIF r = 'lucid_report_reader' THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION public.fn_vi_search_norm(text) TO %I', r);
      EXECUTE format('GRANT SELECT ON public.vw_monthly_profit TO %I', r);
    END IF;
  END LOOP;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lucid_app') THEN
    DROP POLICY IF EXISTS lucid_app_access ON public.refresh_sessions;
    CREATE POLICY lucid_app_access ON public.refresh_sessions
      AS PERMISSIVE FOR ALL TO lucid_app USING (true) WITH CHECK (true);
  END IF;
END;
$$;
