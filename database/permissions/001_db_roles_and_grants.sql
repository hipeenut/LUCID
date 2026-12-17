-- ==============================================================================
-- LUCID Least-Privilege PostgreSQL Roles & Grants Reference (SRS §9.3, T05, Audit H-10/H-11)
-- Thực thi có kiểm soát qua backend/src/db/setupRoles.js (mật khẩu đọc từ env cục bộ,
-- tuyệt đối không lưu mật khẩu thật trong Git).
-- ==============================================================================

-- 1. Thu hồi quyền CREATE & EXECUTE mặc định của PUBLIC trên schema public
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;
REVOKE EXECUTE ON ALL PROCEDURES IN SCHEMA public FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON ROUTINES FROM PUBLIC;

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

    EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE lucid_owner IN SCHEMA public REVOKE EXECUTE ON ROUTINES FROM PUBLIC';
    EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE lucid_owner IN SCHEMA public GRANT SELECT, INSERT, UPDATE ON TABLES TO lucid_app';
    EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE lucid_owner IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO lucid_app';
    EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE lucid_owner IN SCHEMA public GRANT EXECUTE ON ROUTINES TO lucid_app';
    EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE lucid_owner IN SCHEMA public GRANT SELECT ON TABLES TO lucid_report_reader';
  END IF;
END;
$$;

ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE ON TABLES TO lucid_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO lucid_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON ROUTINES TO lucid_app;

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
    DROP POLICY IF EXISTS lucid_app_access ON public.storage_cleanup_jobs;
    CREATE POLICY lucid_app_access ON public.storage_cleanup_jobs TO lucid_app USING (true) WITH CHECK (true);
    GRANT SELECT, INSERT, UPDATE ON public.storage_cleanup_jobs TO lucid_app;
    GRANT USAGE ON SEQUENCE public.storage_cleanup_jobs_cleanup_id_seq TO lucid_app;
  END IF;
  IF to_regclass('public.product_provenance') IS NOT NULL THEN
    GRANT SELECT ON public.catalog_sources, public.product_provenance, public.image_provenance TO lucid_app;
    REVOKE ALL ON SEQUENCE public.catalog_sources_source_id_seq FROM lucid_app, lucid_report_reader;
    FOREACH provenance_table IN ARRAY ARRAY['catalog_sources', 'product_provenance', 'image_provenance']
    LOOP
      -- Migration 034/035: remove redundant lucid_app_catalog_read; lucid_app_access below provides the single SELECT/RLS policy
      -- while table-level GRANT remains strictly SELECT-only for lucid_app.
      EXECUTE format('DROP POLICY IF EXISTS lucid_app_catalog_read ON public.%I', provenance_table);
      EXECUTE format('DROP POLICY IF EXISTS lucid_report_read ON public.%I', provenance_table);
    END LOOP;
  END IF;
  IF to_regclass('public.recommended_products') IS NOT NULL THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.recommended_products TO lucid_app;
    GRANT SELECT ON public.recommended_products TO lucid_report_reader;
    DROP POLICY IF EXISTS lucid_app_recommended_all ON public.recommended_products;
    CREATE POLICY lucid_app_recommended_all ON public.recommended_products
      FOR ALL TO lucid_app USING (true) WITH CHECK (true);
    DROP POLICY IF EXISTS lucid_report_reader_recommended_select ON public.recommended_products;
    CREATE POLICY lucid_report_reader_recommended_select ON public.recommended_products
      FOR SELECT TO lucid_report_reader USING (true);
  END IF;
  IF to_regclass('public.flash_sales') IS NOT NULL THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.flash_sales TO lucid_app;
    GRANT USAGE, SELECT ON SEQUENCE public.flash_sales_flash_sale_id_seq TO lucid_app;
    GRANT SELECT ON public.flash_sales TO lucid_report_reader;
    DROP POLICY IF EXISTS lucid_app_flash_sales_all ON public.flash_sales;
    CREATE POLICY lucid_app_flash_sales_all ON public.flash_sales
      FOR ALL TO lucid_app USING (true) WITH CHECK (true);
    DROP POLICY IF EXISTS lucid_report_reader_flash_sales_select ON public.flash_sales;
    CREATE POLICY lucid_report_reader_flash_sales_select ON public.flash_sales
      FOR SELECT TO lucid_report_reader USING (true);
  END IF;
  IF to_regclass('public.hero_banners') IS NOT NULL THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.hero_banners TO lucid_app;
    GRANT USAGE, SELECT ON SEQUENCE public.hero_banners_banner_id_seq TO lucid_app;
    GRANT SELECT ON public.hero_banners TO lucid_report_reader;
    DROP POLICY IF EXISTS lucid_app_hero_banners_all ON public.hero_banners;
    CREATE POLICY lucid_app_hero_banners_all ON public.hero_banners
      FOR ALL TO lucid_app USING (true) WITH CHECK (true);
    DROP POLICY IF EXISTS lucid_report_reader_hero_banners_select ON public.hero_banners;
    CREATE POLICY lucid_report_reader_hero_banners_select ON public.hero_banners
      FOR SELECT TO lucid_report_reader USING (true);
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
    'public.fn_membership_refund_identity()'
  ]
  LOOP
    IF to_regprocedure(provenance_table) IS NOT NULL THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, lucid_app, lucid_report_reader', provenance_table);
    END IF;
  END LOOP;
END;
$$;

-- 5. Declarative RLS & Policy Reconciliation (matches Migration 035 / LUCID-07)
-- Ensures running setupRoles either before or after migrations produces identical
-- RLS enablement (49/49 tables) and zero duplicate/dead policies.
DO $$
DECLARE
  tbl TEXT;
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
BEGIN
  FOR tbl IN
    SELECT c.relname
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
  END LOOP;

  IF to_regclass('public.schema_migrations') IS NOT NULL THEN
    DROP POLICY IF EXISTS lucid_app_access ON public.schema_migrations;
    DROP POLICY IF EXISTS lucid_report_read ON public.schema_migrations;
  END IF;

  FOREACH tbl IN ARRAY report_denied_tables LOOP
    IF to_regclass(format('public.%I', tbl)) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS lucid_report_read ON public.%I', tbl);
    END IF;
  END LOOP;

  FOREACH tbl IN ARRAY app_all_tables LOOP
    IF to_regclass(format('public.%I', tbl)) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS lucid_app_access ON public.%I', tbl);
      EXECUTE format('CREATE POLICY lucid_app_access ON public.%I FOR ALL TO lucid_app USING (true) WITH CHECK (true)', tbl);
    END IF;
  END LOOP;

  IF to_regclass('public.user_saved_vouchers') IS NOT NULL THEN
    DROP POLICY IF EXISTS lucid_app_access ON public.user_saved_vouchers;
    DROP POLICY IF EXISTS lucid_app_all_user_saved_vouchers ON public.user_saved_vouchers;
    CREATE POLICY lucid_app_all_user_saved_vouchers ON public.user_saved_vouchers
      FOR ALL TO lucid_app USING (true) WITH CHECK (true);
  END IF;

  FOREACH tbl IN ARRAY report_read_tables LOOP
    IF to_regclass(format('public.%I', tbl)) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS lucid_report_read ON public.%I', tbl);
      EXECUTE format('CREATE POLICY lucid_report_read ON public.%I FOR SELECT TO lucid_report_reader USING (true)', tbl);
    END IF;
  END LOOP;
END;
$$;
