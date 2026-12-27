-- ==============================================================================
-- LUCID Least-Privilege PostgreSQL Roles & Grants Reference (SRS §9.3, T05, Audit H-10/H-11)
-- Thực thi có kiểm soát qua backend/src/db/setupRoles.js (mật khẩu đọc từ env cục bộ,
-- tuyệt đối không lưu mật khẩu thật trong Git).
-- ==============================================================================

-- 1. Thu hồi quyền CREATE & EXECUTE mặc định của PUBLIC trên schema public
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;
REVOKE EXECUTE ON ALL PROCEDURES IN SCHEMA public FROM PUBLIC;
-- PG17 applies default ACLs of the creating role, never those inherited via
-- membership. A schema REVOKE can only undo a schema GRANT, not the built-in
-- global PUBLIC grant. Cover both scopes, before transferring ownership.
DO $defaults$
DECLARE
  creator name;
  target_role name;
BEGIN
  FOR creator IN
    SELECT DISTINCT rolname FROM pg_catalog.pg_roles r
    WHERE rolname IN (current_user, 'lucid_owner')
       OR EXISTS (SELECT FROM pg_catalog.pg_proc p
                  WHERE p.pronamespace = 'public'::regnamespace AND p.proowner = r.oid
                    AND NOT EXISTS (SELECT FROM pg_catalog.pg_depend d
                                    WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e'))
  LOOP
    EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I REVOKE EXECUTE ON ROUTINES FROM PUBLIC', creator);
    EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE EXECUTE ON ROUTINES FROM PUBLIC', creator);
    FOR target_role IN SELECT rolname FROM pg_catalog.pg_roles
      WHERE rolname IN ('anon', 'authenticated', 'lucid_app', 'lucid_vercel', 'lucid_report_reader')
    LOOP
      EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE EXECUTE ON ROUTINES FROM %I', creator, target_role);
    END LOOP;
  END LOOP;
END;
$defaults$;


-- 2. Vai trò chủ sở hữu schema (lucid_owner — dùng chạy migration DDL)
GRANT USAGE, CREATE ON SCHEMA public TO lucid_owner;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO lucid_owner;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO lucid_owner;
GRANT ALL PRIVILEGES ON ALL ROUTINES IN SCHEMA public TO lucid_owner;

-- Chuyển quyền sở hữu thực sự các đối tượng schema public sang lucid_owner (nếu caller có quyền)
-- và thiết lập ALTER DEFAULT PRIVILEGES cho cả current_user lẫn lucid_owner
DO $$
DECLARE
  rec RECORD;
BEGIN
  IF pg_has_role(current_user, 'lucid_owner', 'MEMBER') THEN
    FOR rec IN
      SELECT tablename FROM pg_tables WHERE schemaname = 'public'
    LOOP
      EXECUTE format('ALTER TABLE public.%I OWNER TO lucid_owner;', rec.tablename);
    END LOOP;

    FOR rec IN
      SELECT viewname FROM pg_views WHERE schemaname = 'public'
    LOOP
      EXECUTE format('ALTER VIEW public.%I OWNER TO lucid_owner;', rec.viewname);
    END LOOP;

    FOR rec IN
      SELECT p.proname, p.prokind, pg_get_function_identity_arguments(p.oid) AS args
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
    LOOP
      IF rec.prokind = 'p' THEN
        EXECUTE format('ALTER PROCEDURE public.%I(%s) OWNER TO lucid_owner;', rec.proname, rec.args);
      ELSE
        EXECUTE format('ALTER FUNCTION public.%I(%s) OWNER TO lucid_owner;', rec.proname, rec.args);
      END IF;
    END LOOP;

  END IF;
END;
$$;

-- 3. Vai trò ứng dụng Express (lucid_app): KHÔNG có quyền DDL/owner
REVOKE ALL ON SCHEMA public FROM lucid_app;
GRANT USAGE ON SCHEMA public TO lucid_app;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM lucid_app;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM lucid_app;
REVOKE ALL ON ALL ROUTINES IN SCHEMA public FROM lucid_app;

-- Quyền đọc/ghi tối thiểu cho dữ liệu nghiệp vụ
GRANT SELECT, INSERT, UPDATE ON
  users, user_roles, addresses,
  categories, brands, products, colors, sizes, product_variants, product_images, wishlists,
  suppliers, inventory,
  stock_receipts, stock_receipt_items, stock_issues, stock_issue_items, stock_checks, stock_check_items,
  carts, cart_items, orders, order_items, payments,
  promotions, promotion_products, vouchers, promotion_gifts, promotion_usages, user_saved_vouchers,
  returns, return_items, reviews
TO lucid_app;

-- Bảng danh mục tĩnh (roles): chỉ đọc
GRANT SELECT ON roles TO lucid_app;

-- Bảng sổ cái & lịch sử bất biến: chỉ đọc và thêm mới (cấm UPDATE / DELETE / TRUNCATE)
GRANT SELECT, INSERT ON
  stock_movements, order_status_history, return_status_history, refunds
TO lucid_app;

-- Cấm hoàn toàn truy cập bảng schema_migrations từ tài khoản ứng dụng
DO $$
BEGIN
  IF to_regclass('public.schema_migrations') IS NOT NULL THEN
    REVOKE ALL ON TABLE public.schema_migrations FROM lucid_app;
    REVOKE ALL ON TABLE public.schema_migrations FROM lucid_report_reader;
  END IF;
END;
$$;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO lucid_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO lucid_app;
GRANT EXECUTE ON ALL PROCEDURES IN SCHEMA public TO lucid_app;

-- Chỉ cấp DELETE trên các bảng tạm / cấu hình nháp được phép xóa
GRANT DELETE ON
  user_roles, addresses, product_images, wishlists, user_saved_vouchers,
  carts, cart_items, promotion_products, promotion_gifts,
  stock_receipt_items, stock_issue_items, stock_check_items
TO lucid_app;

-- 4. Vai trò đọc báo cáo (lucid_report_reader): CHỈ ĐỌC, cấm mọi DML, cấm EXECUTE routine & cấm đọc cột nhạy cảm của users
REVOKE ALL ON SCHEMA public FROM lucid_report_reader;
GRANT USAGE ON SCHEMA public TO lucid_report_reader;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM lucid_report_reader;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM lucid_report_reader;
REVOKE ALL ON ALL ROUTINES IN SCHEMA public FROM lucid_report_reader;

GRANT SELECT ON
  roles, user_roles,
  categories, brands, products, colors, sizes, product_variants, product_images,
  suppliers, inventory, stock_receipts, stock_receipt_items,
  stock_issues, stock_issue_items, stock_movements, stock_checks, stock_check_items,
  orders, order_items, order_status_history, payments,
  promotions, promotion_products, vouchers, promotion_gifts, promotion_usages, user_saved_vouchers,
  returns, return_items, refunds, reviews, return_status_history
TO lucid_report_reader;

-- Đặc biệt cấm đọc toàn bảng users (password_hash, token_version, phone); chỉ cấp cột định danh báo cáo cho security_invoker views
REVOKE ALL ON TABLE users FROM lucid_report_reader;
GRANT SELECT (user_id, full_name, email, status) ON TABLE users TO lucid_report_reader;

-- Cấp SELECT (chỉ đọc) trên các Views báo cáo cho lucid_app và lucid_report_reader
DO $$
DECLARE
  v TEXT;
  views_list TEXT[] := ARRAY[
    'vw_product_catalog', 'vw_inventory_summary', 'vw_low_stock', 'vw_order_details',
    'vw_daily_revenue', 'vw_monthly_revenue', 'vw_monthly_profit',
    'vw_best_selling_products', 'vw_customer_statistics', 'vw_promotion_performance',
    'vw_membership_tier_summary', 'vw_pending_orders_summary'
  ];
BEGIN
  FOREACH v IN ARRAY views_list LOOP
    IF EXISTS (SELECT 1 FROM pg_views WHERE schemaname = 'public' AND viewname = v) THEN
      EXECUTE format('REVOKE ALL ON %I FROM lucid_app, lucid_report_reader;', v);
      EXECUTE format('GRANT SELECT ON %I TO lucid_app, lucid_report_reader;', v);
    END IF;
  END LOOP;
END;
$$;

-- Membership has narrower access than the application-wide routine defaults above.
DO $$
DECLARE
  provenance_table TEXT;
BEGIN
  IF to_regprocedure('public.fn_configure_membership_grants()') IS NOT NULL THEN
    PERFORM public.fn_configure_membership_grants();
  END IF;
  IF to_regclass('public.storage_cleanup_jobs') IS NOT NULL THEN
    GRANT SELECT, INSERT, UPDATE ON public.storage_cleanup_jobs TO lucid_app;
    GRANT USAGE ON SEQUENCE public.storage_cleanup_jobs_cleanup_id_seq TO lucid_app;
  END IF;
  IF to_regclass('public.product_provenance') IS NOT NULL THEN
    GRANT SELECT ON public.catalog_sources, public.product_provenance, public.image_provenance TO lucid_app;
    REVOKE ALL ON SEQUENCE public.catalog_sources_source_id_seq FROM lucid_app, lucid_report_reader;
  END IF;
  IF to_regclass('public.recommended_products') IS NOT NULL THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.recommended_products TO lucid_app;
    GRANT SELECT ON public.recommended_products TO lucid_report_reader;
  END IF;
  IF to_regclass('public.flash_sales') IS NOT NULL THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.flash_sales TO lucid_app;
    GRANT USAGE, SELECT ON SEQUENCE public.flash_sales_flash_sale_id_seq TO lucid_app;
    GRANT SELECT ON public.flash_sales TO lucid_report_reader;
  END IF;
  IF to_regclass('public.hero_banners') IS NOT NULL THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.hero_banners TO lucid_app;
    GRANT USAGE, SELECT ON SEQUENCE public.hero_banners_banner_id_seq TO lucid_app;
    GRANT SELECT ON public.hero_banners TO lucid_report_reader;
  END IF;
  IF to_regclass('public.refresh_sessions') IS NOT NULL THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.refresh_sessions TO lucid_app;
    REVOKE ALL ON public.refresh_sessions FROM PUBLIC, lucid_report_reader;
  END IF;
  FOREACH provenance_table IN ARRAY ARRAY[
    'public.fn_enforce_cart_sku_growth()',
    'public.fn_enforce_cart_reactivation_limit()',
    'public.fn_enforce_order_value_limit()',
    'public.fn_enforce_pending_order_limit()',
    'public.fn_validate_recommended_product()',
    'public.fn_cleanup_inactive_recommended_product()',
    'public.fn_enforce_hero_banners_max_10()',
    'public.fn_membership_financial_identity()',
    'public.fn_membership_payment_identity()',
    'public.fn_membership_refund_identity()',
    'public.fn_purge_variant_internal(bigint,bigint,text)',
    'public.fn_purge_product_internal(bigint,bigint,text)',
    'public.fn_sku_purge_blocker(bigint)',
    'public.fn_lifecycle_sku_safe(bigint)',
    'public.fn_snapshot_stock_receipt_supplier()',
    'public.fn_snapshot_stock_item_catalog()',
    'public.fn_snapshot_stock_movement_catalog()',
    'public.fn_snapshot_promotion_usage()',
    'public.fn_snapshot_return_exchange()'
  ]
  LOOP
    IF to_regprocedure(provenance_table) IS NOT NULL THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, lucid_app, lucid_report_reader', provenance_table);
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lucid_vercel') THEN
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM lucid_vercel', provenance_table);
      END IF;
    END IF;
  END LOOP;
END;
$$;

-- 5. Declarative RLS and protected grants, identical to migration 035.
DO $$
DECLARE
  tbl TEXT;
  r_name TEXT;
  app_all_tables CONSTANT TEXT[] := ARRAY[
    'addresses', 'brands', 'cart_items', 'carts', 'catalog_sources',
    'categories', 'colors', 'image_provenance', 'inventory', 'order_items',
    'order_status_history', 'orders', 'payments', 'product_images',
    'product_provenance', 'product_variants', 'products', 'promotion_gifts',
    'promotion_products', 'promotion_usages', 'promotions', 'refunds',
    'return_items', 'return_status_history', 'returns', 'reviews', 'roles',
    'sizes', 'stock_check_items', 'stock_checks', 'stock_issue_items',
    'stock_issues', 'stock_movements', 'stock_receipt_items', 'stock_receipts',
    'storage_cleanup_jobs', 'suppliers', 'user_roles', 'users', 'vouchers',
    'wishlists'
  ];
  report_read_tables CONSTANT TEXT[] := ARRAY[
    'brands', 'categories', 'colors', 'inventory', 'order_items',
    'order_status_history', 'orders', 'payments', 'product_images',
    'product_variants', 'products', 'promotion_gifts', 'promotion_products',
    'promotion_usages', 'promotions', 'refunds', 'return_items',
    'return_status_history', 'returns', 'reviews', 'roles', 'sizes',
    'stock_check_items', 'stock_checks', 'stock_issue_items', 'stock_issues',
    'stock_movements', 'stock_receipt_items', 'stock_receipts', 'suppliers',
    'user_roles', 'user_saved_vouchers', 'users', 'vouchers'
  ];
  report_denied_tables CONSTANT TEXT[] := ARRAY[
    'addresses', 'cart_items', 'carts', 'catalog_sources',
    'image_provenance', 'product_provenance', 'schema_migrations',
    'storage_cleanup_jobs', 'wishlists'
  ];
  provenance_tables CONSTANT TEXT[] := ARRAY[
    'catalog_sources', 'product_provenance', 'image_provenance'
  ];
  desired RECORD;
  has_report BOOLEAN := EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'lucid_report_reader');
BEGIN
  -- Ensure RLS is enabled on every base table in schema public (including schema_migrations).
  FOR tbl IN
    SELECT c.relname
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
  END LOOP;

  -- Never expose schema_migrations to runtime, reporting, or Data API roles.
  IF to_regclass('public.schema_migrations') IS NOT NULL THEN
    REVOKE ALL ON TABLE public.schema_migrations FROM PUBLIC;
    DROP POLICY IF EXISTS lucid_app_access ON public.schema_migrations;
    DROP POLICY IF EXISTS lucid_report_read ON public.schema_migrations;
    FOR r_name IN
      SELECT rolname FROM pg_catalog.pg_roles
      WHERE rolname IN ('anon', 'authenticated', 'lucid_app', 'lucid_vercel', 'lucid_report_reader')
    LOOP
      EXECUTE format('REVOKE ALL ON TABLE public.schema_migrations FROM %I', r_name);
    END LOOP;
  END IF;

  -- Provenance tables remain read-only for runtime roles and optional for catalog acceptance (LUCID-01).
  FOREACH tbl IN ARRAY provenance_tables LOOP
    IF to_regclass(format('public.%I', tbl)) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS lucid_app_catalog_read ON public.%I', tbl);
      FOR r_name IN
        SELECT rolname FROM pg_catalog.pg_roles
        WHERE rolname IN ('anon', 'authenticated', 'lucid_report_reader')
      LOOP
        EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I', tbl, r_name);
      END LOOP;
      FOR r_name IN
        SELECT rolname FROM pg_catalog.pg_roles
        WHERE rolname IN ('lucid_app', 'lucid_vercel')
      LOOP
        EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON TABLE public.%I FROM %I', tbl, r_name);
        EXECUTE format('GRANT SELECT ON TABLE public.%I TO %I', tbl, r_name);
      END LOOP;
    END IF;
  END LOOP;

  -- Remove dead lucid_report_read policies on tables with zero SELECT grant for lucid_report_reader.
  FOREACH tbl IN ARRAY report_denied_tables LOOP
    IF to_regclass(format('public.%I', tbl)) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS lucid_report_read ON public.%I', tbl);
    END IF;
  END LOOP;


  IF has_report THEN
    GRANT SELECT ON TABLE public.roles, public.user_roles, public.user_saved_vouchers TO lucid_report_reader;
    REVOKE ALL ON TABLE public.users FROM lucid_report_reader;
    GRANT SELECT (user_id, full_name, email, status) ON TABLE public.users TO lucid_report_reader;
  END IF;

  -- Historic default grants also covered views and protected ledgers.
  FOR r_name IN SELECT rolname FROM pg_catalog.pg_roles WHERE rolname IN ('lucid_app', 'lucid_vercel')
  LOOP
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE ON public.roles FROM %I', r_name);
    EXECUTE format('REVOKE UPDATE, DELETE ON public.stock_movements, public.order_status_history,
                   public.return_status_history, public.refunds FROM %I', r_name);
    FOR tbl IN SELECT viewname FROM pg_catalog.pg_views
               WHERE schemaname = 'public' AND left(viewname, 3) = 'vw_'
    LOOP
      EXECUTE format('REVOKE INSERT, UPDATE, DELETE ON public.%I FROM %I', tbl, r_name);
    END LOOP;
  END LOOP;

  DROP POLICY IF EXISTS lucid_app_access ON public.user_saved_vouchers;
  -- Repair only LUCID-managed names. Keep other deployment policies intact.
  FOR desired IN
    WITH special(tbl_name, suffix) AS (
      VALUES ('recommended_products','recommended'), ('flash_sales','flash_sales'), ('hero_banners','hero_banners')
    ), expected(tbl_name, pol, grantee, command) AS (
      SELECT unnest(app_all_tables), 'lucid_app_access', 'lucid_app', 'ALL'
      UNION ALL SELECT unnest(report_read_tables), 'lucid_report_read', 'lucid_report_reader', 'SELECT'
      UNION ALL SELECT 'user_saved_vouchers','lucid_app_all_user_saved_vouchers','lucid_app','ALL'
      UNION ALL SELECT tbl_name, 'lucid_app_' || suffix || '_all', 'lucid_app', 'ALL' FROM special
      UNION ALL SELECT tbl_name, 'lucid_report_reader_' || suffix || '_select', 'lucid_report_reader', 'SELECT' FROM special
      UNION ALL SELECT tbl_name, 'lucid_vercel_' || suffix || '_all', 'lucid_vercel', 'ALL' FROM special
      UNION ALL SELECT unnest(ARRAY['membership_tiers','customer_memberships','membership_history']),
                       role_name || '_membership_read', role_name, 'SELECT'
                FROM (VALUES ('lucid_app'),('lucid_report_reader')) AS membership(role_name)
    )
    SELECT e.* FROM expected e JOIN pg_catalog.pg_roles r ON r.rolname = e.grantee
    WHERE NOT EXISTS (
      SELECT FROM pg_catalog.pg_policies p
      WHERE p.schemaname = 'public' AND p.tablename = e.tbl_name AND p.policyname = e.pol
        AND p.roles = ARRAY[e.grantee::name] AND p.cmd = e.command AND p.permissive = 'PERMISSIVE'
        AND p.qual = 'true' AND p.with_check IS NOT DISTINCT FROM CASE WHEN e.command = 'ALL' THEN 'true' END
    )
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', desired.pol, desired.tbl_name);
    EXECUTE format('CREATE POLICY %I ON public.%I AS PERMISSIVE FOR %s TO %I USING (true)%s',
                   desired.pol, desired.tbl_name, desired.command, desired.grantee,
                   CASE WHEN desired.command = 'ALL' THEN ' WITH CHECK (true)' ELSE '' END);
  END LOOP;
  IF to_regclass('public.refresh_sessions') IS NOT NULL THEN
    REVOKE ALL ON TABLE public.refresh_sessions FROM PUBLIC;
    DROP POLICY IF EXISTS lucid_report_read ON public.refresh_sessions;
    FOR r_name IN
      SELECT rolname FROM pg_catalog.pg_roles
      WHERE rolname IN ('anon', 'authenticated', 'service_role', 'lucid_report_reader')
    LOOP
      EXECUTE format('REVOKE ALL ON TABLE public.refresh_sessions FROM %I', r_name);
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'lucid_app') THEN
      GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.refresh_sessions TO lucid_app;
      DROP POLICY IF EXISTS lucid_app_access ON public.refresh_sessions;
      CREATE POLICY lucid_app_access ON public.refresh_sessions
        AS PERMISSIVE FOR ALL TO lucid_app USING (true) WITH CHECK (true);
    END IF;
  END IF;

  -- v1.3.0: ensure fn_vi_search_norm is readable by report reader too & extensions schema usage
  IF to_regprocedure('public.fn_vi_search_norm(text)') IS NOT NULL AND has_report THEN
    GRANT EXECUTE ON FUNCTION public.fn_vi_search_norm(text) TO lucid_report_reader;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = 'extensions') THEN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'lucid_app') THEN
      GRANT USAGE ON SCHEMA extensions TO lucid_app;
    END IF;
    IF has_report THEN
      GRANT USAGE ON SCHEMA extensions TO lucid_report_reader;
    END IF;
  END IF;
END;
$$;

-- v1.2.0: lifecycle audit is append-only through audited routines and triggers.
DO $$
DECLARE r text;
BEGIN
  IF to_regclass('public.data_lifecycle_audit') IS NULL THEN RETURN; END IF;
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('lucid_app','lucid_vercel') LOOP
    EXECUTE format('REVOKE ALL ON public.data_lifecycle_audit FROM %I',r);
    EXECUTE format('GRANT SELECT ON public.data_lifecycle_audit TO %I',r);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.data_lifecycle_audit',r||'_lifecycle_audit_read');
    EXECUTE format('CREATE POLICY %I ON public.data_lifecycle_audit FOR SELECT TO %I USING(true)',r||'_lifecycle_audit_read',r);
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.fn_retire_variants(bigint[],bigint,text) FROM %I',r);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.fn_delete_lifecycle(text,bigint,bigint,text),public.fn_lifecycle_preview(text,bigint[]),public.fn_lifecycle_products(text,bigint[]),public.fn_lifecycle_variants(text,bigint[]) TO %I',r);
  END LOOP;
END $$;

DO $$
DECLARE r text;
BEGIN
  IF to_regclass('public.recycle_bin') IS NULL THEN RETURN; END IF;
  REVOKE ALL ON recycle_bin FROM PUBLIC;
  REVOKE EXECUTE ON FUNCTION fn_recycle(text,bigint,bigint,text,text,boolean),fn_recycle_reason(text,bigint,text),
    fn_guard_archive(),fn_snapshot_order_catalog(),fn_archive_scope(text,bigint),fn_archive_target(text) FROM PUBLIC;
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('lucid_app','lucid_vercel','anon','authenticated','service_role','lucid_report_reader') LOOP
    EXECUTE format('REVOKE ALL ON recycle_bin FROM %I',r);
    EXECUTE format('REVOKE EXECUTE ON FUNCTION fn_recycle(text,bigint,bigint,text,text,boolean),fn_recycle_reason(text,bigint,text),
      fn_guard_archive(),fn_snapshot_order_catalog(),fn_archive_scope(text,bigint),fn_archive_target(text) FROM %I',r);
    IF r IN ('lucid_app','lucid_vercel') THEN
      EXECUTE format('GRANT SELECT ON recycle_bin TO %I',r);
      EXECUTE format('DROP POLICY IF EXISTS %I ON recycle_bin',r||'_recycle_read');
      EXECUTE format('CREATE POLICY %I ON recycle_bin FOR SELECT TO %I USING(true)',r||'_recycle_read',r);
      EXECUTE format('GRANT EXECUTE ON FUNCTION fn_recycle(text,bigint,bigint,text,text,boolean),fn_recycle_reason(text,bigint,text) TO %I',r);
      IF to_regprocedure('public.fn_recycle_purge_impact(text,bigint)') IS NOT NULL THEN
        EXECUTE format('GRANT EXECUTE ON FUNCTION fn_recycle_purge_impact(text,bigint) TO %I',r);
      END IF;
      EXECUTE format('REVOKE DELETE ON products,brands,categories,product_variants,colors,sizes,suppliers,promotions,vouchers,flash_sales,hero_banners FROM %I',r);
    END IF;
  END LOOP;
END $$;
