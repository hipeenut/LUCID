-- ==============================================================================
-- Migration 027: Curated Recommended Products Showcase (6 Admin-Selected Slots)
-- - 3NF table `recommended_products`: slot 1..6 PK, unique active product_id FK
-- - Enforces active product/category/brand at DB level & auto-removes on deactivate
-- - RLS + least-privilege grants (zero grants for anon / authenticated / PUBLIC)
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.recommended_products (
  slot SMALLINT PRIMARY KEY CHECK (slot BETWEEN 1 AND 6),
  product_id BIGINT NOT NULL UNIQUE REFERENCES public.products(product_id) ON DELETE CASCADE,
  updated_by BIGINT REFERENCES public.users(user_id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE OR REPLACE FUNCTION public.fn_validate_recommended_product()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.products p
    JOIN public.categories c ON c.category_id = p.category_id
    JOIN public.brands b ON b.brand_id = p.brand_id
    WHERE p.product_id = NEW.product_id
      AND p.status = 'ACTIVE'
      AND c.status = 'ACTIVE'
      AND b.status = 'ACTIVE'
  ) THEN
    RAISE EXCEPTION USING
      MESSAGE = 'RECOMMENDED_PRODUCT_INACTIVE::Chỉ có thể chọn sản phẩm đang kinh doanh (ACTIVE) thuộc danh mục và thương hiệu đang hoạt động để đề xuất.',
      DETAIL = json_build_object('productId', NEW.product_id::TEXT, 'slot', NEW.slot)::TEXT;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_recommended_product ON public.recommended_products;
CREATE TRIGGER trg_validate_recommended_product
  BEFORE INSERT OR UPDATE OF product_id ON public.recommended_products
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_validate_recommended_product();

CREATE OR REPLACE FUNCTION public.fn_cleanup_inactive_recommended_product()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.status <> 'ACTIVE' THEN
    DELETE FROM public.recommended_products WHERE product_id = NEW.product_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_cleanup_inactive_recommended_product ON public.products;
CREATE TRIGGER trg_cleanup_inactive_recommended_product
  AFTER UPDATE OF status ON public.products
  FOR EACH ROW
  WHEN (OLD.status = 'ACTIVE' AND NEW.status <> 'ACTIVE')
  EXECUTE FUNCTION public.fn_cleanup_inactive_recommended_product();

ALTER TABLE public.recommended_products ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.recommended_products FROM PUBLIC;

DO $$
DECLARE
  api_role TEXT;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.recommended_products FROM %I', api_role);
    END IF;
  END LOOP;

  REVOKE EXECUTE ON FUNCTION public.fn_validate_recommended_product() FROM PUBLIC;
  REVOKE EXECUTE ON FUNCTION public.fn_cleanup_inactive_recommended_product() FROM PUBLIC;
  FOR api_role IN SELECT rolname FROM pg_roles
    WHERE rolname IN ('anon', 'authenticated', 'service_role', 'lucid_app', 'lucid_vercel', 'lucid_report_reader')
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.fn_validate_recommended_product() FROM %I', api_role);
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.fn_cleanup_inactive_recommended_product() FROM %I', api_role);
  END LOOP;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lucid_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.recommended_products TO lucid_app;
    DROP POLICY IF EXISTS lucid_app_recommended_all ON public.recommended_products;
    CREATE POLICY lucid_app_recommended_all ON public.recommended_products
      FOR ALL TO lucid_app USING (true) WITH CHECK (true);
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lucid_vercel') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.recommended_products TO lucid_vercel;
    DROP POLICY IF EXISTS lucid_vercel_recommended_all ON public.recommended_products;
    CREATE POLICY lucid_vercel_recommended_all ON public.recommended_products
      FOR ALL TO lucid_vercel USING (true) WITH CHECK (true);
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lucid_report_reader') THEN
    GRANT SELECT ON TABLE public.recommended_products TO lucid_report_reader;
    DROP POLICY IF EXISTS lucid_report_reader_recommended_select ON public.recommended_products;
    CREATE POLICY lucid_report_reader_recommended_select ON public.recommended_products
      FOR SELECT TO lucid_report_reader USING (true);
  END IF;
END;
$$;
