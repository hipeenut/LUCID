-- ==============================================================================
-- Migration 035: Reconcile PostgreSQL Schema Drift, Financial Identity Immutability
--                & Declarative Least-Privilege RLS Policies (LUCID-07 / v1.1.3)
--
-- Root causes resolved:
-- 1. Production Supabase retained 3 financial-identity immutability functions &
--    triggers from the pre-020 (015–018) membership schema that prevent reparenting
--    orders.user_id, payments.order_id, and refunds.payment_id. Codifying them here
--    idempotently (with hardened search_path = pg_catalog, pg_temp and REVOKED
--    EXECUTE) enforces accounting immutability on fresh databases and eliminates
--    the 44 vs 41 function / 47 vs 44 trigger drift without weakening production.
-- 2. Production Supabase had RLS enabled on all 49/49 public tables (applied outside
--    migrations 001–014), whereas fresh local installs only enabled RLS on 10/49
--    tables (migrations 020, 024, 025, 027, 028, 029). This migration enables RLS
--    on all 49 public base tables and reconciles policies deterministically when
--    lucid_app / lucid_report_reader exist (and database/permissions/001_db_roles_
--    and_grants.sql applies the identical declarative set so running migrate before
--    or after setupRoles converges to the exact same catalog state).
-- 3. Removes the duplicate `lucid_app_catalog_read` policy on provenance tables
--    (which 001_db_roles_and_grants.sql previously recreated after migration 034),
--    revokes lingering DML grants on schema_migrations & provenance tables from
--    runtime roles (keeping SELECT on provenance for lucid_app), and ensures
--    lucid_report_reader has an RLS SELECT policy on `users` (gated strictly by its
--    existing column-level SELECT (user_id, full_name, email, status) grant so
--    password_hash/token_version/phone remain denied while security_invoker views
--    such as vw_customer_statistics continue to return rows).
-- 4. Removes 9 dead RLS policies on tables where the target role holds zero GRANT
--    privileges (schema_migrations for lucid_app/lucid_report_reader; addresses,
--    carts, cart_items, wishlists, catalog_sources, product_provenance,
--    image_provenance for lucid_report_reader) for strict defense-in-depth parity.
-- 5. Deployment-conditional `lucid_vercel_*` policies created by migrations 027–029
--    are intentionally preserved on Supabase environments where `lucid_vercel`
--    exists (+3 policies over fresh local installs without `lucid_vercel`).
-- ==============================================================================

-- ------------------------------------------------------------------------------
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

-- 1. Financial-identity immutability functions & triggers (idempotent)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_membership_financial_identity()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF (TG_TABLE_NAME = 'orders' AND NEW.user_id IS DISTINCT FROM OLD.user_id) THEN
    RAISE EXCEPTION 'FINANCIAL_IDENTITY_IMMUTABLE::Không thể chuyển giao dịch tài chính sang khách hàng khác.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_membership_payment_identity()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.order_id IS DISTINCT FROM OLD.order_id THEN
    RAISE EXCEPTION 'FINANCIAL_IDENTITY_IMMUTABLE::Không thể chuyển thanh toán sang đơn hàng khác.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_membership_refund_identity()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.payment_id IS DISTINCT FROM OLD.payment_id THEN
    RAISE EXCEPTION 'FINANCIAL_IDENTITY_IMMUTABLE::Không thể chuyển hoàn tiền sang thanh toán khác.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_membership_order_identity ON public.orders;
CREATE TRIGGER trg_membership_order_identity
  BEFORE UPDATE OF user_id ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_membership_financial_identity();

DROP TRIGGER IF EXISTS trg_membership_payment_identity ON public.payments;
CREATE TRIGGER trg_membership_payment_identity
  BEFORE UPDATE OF order_id ON public.payments
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_membership_payment_identity();

DROP TRIGGER IF EXISTS trg_membership_refund_identity ON public.refunds;
CREATE TRIGGER trg_membership_refund_identity
  BEFORE UPDATE OF payment_id ON public.refunds
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_membership_refund_identity();

REVOKE EXECUTE ON FUNCTION
  public.fn_membership_financial_identity(),
  public.fn_membership_payment_identity(),
  public.fn_membership_refund_identity()
FROM PUBLIC;

DO $$
DECLARE
  r_name TEXT;
BEGIN
  FOR r_name IN
    SELECT rolname FROM pg_catalog.pg_roles
    WHERE rolname IN ('anon', 'authenticated', 'service_role', 'lucid_app', 'lucid_vercel', 'lucid_report_reader')
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.fn_membership_financial_identity() FROM %I', r_name);
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.fn_membership_payment_identity() FROM %I', r_name);
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.fn_membership_refund_identity() FROM %I', r_name);
  END LOOP;
END;
$$;

-- ------------------------------------------------------------------------------
-- 2. Enable RLS on all public base tables (49/49) and reconcile grants/policies
-- ------------------------------------------------------------------------------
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
END;
$$;
