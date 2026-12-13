-- ==============================================================================
-- Migration 029: Hero Cover Banners Table (Max 10 Landscape Images, Admin Managed)
-- - 3NF table `hero_banners` storing up to 10 horizontal/landscape cover banners
-- - DB CHECK constraint enforces landscape orientation (width > height)
-- - DB trigger enforces strict max 10 banners with advisory lock serialization
-- - RLS + least-privilege grants
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.hero_banners (
  banner_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  image_url TEXT NOT NULL,
  title VARCHAR(180),
  subtitle VARCHAR(300),
  link_url VARCHAR(255),
  width INTEGER NOT NULL CHECK (width > 0),
  height INTEGER NOT NULL CHECK (height > 0),
  sort_order SMALLINT NOT NULL DEFAULT 1 CHECK (sort_order BETWEEN 1 AND 10),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by BIGINT REFERENCES public.users(user_id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_hero_banners_landscape CHECK (width > height)
);

CREATE INDEX IF NOT EXISTS idx_hero_banners_active_sort
  ON public.hero_banners (is_active, sort_order ASC, banner_id ASC);

DROP TRIGGER IF EXISTS trg_hero_banners_updated_at ON public.hero_banners;
CREATE TRIGGER trg_hero_banners_updated_at
  BEFORE UPDATE ON public.hero_banners
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_set_updated_at();

CREATE OR REPLACE FUNCTION public.fn_enforce_hero_banners_max_10()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(2026121429);
  IF (SELECT COUNT(*) FROM public.hero_banners) >= 10 THEN
    RAISE EXCEPTION 'HERO_BANNERS_LIMIT_REACHED::Chỉ được lưu tối đa 10 ảnh bìa trang chủ. Vui lòng xóa bớt ảnh cũ trước khi tải lên ảnh mới.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_hero_banners_max_10 ON public.hero_banners;
CREATE TRIGGER trg_hero_banners_max_10
  BEFORE INSERT ON public.hero_banners
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_enforce_hero_banners_max_10();

ALTER TABLE public.hero_banners ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.hero_banners FROM PUBLIC;

DO $$
DECLARE
  api_role TEXT;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.hero_banners FROM %I', api_role);
    END IF;
  END LOOP;

  REVOKE EXECUTE ON FUNCTION public.fn_enforce_hero_banners_max_10() FROM PUBLIC;
  FOR api_role IN SELECT rolname FROM pg_roles
    WHERE rolname IN ('anon', 'authenticated', 'service_role', 'lucid_app', 'lucid_vercel', 'lucid_report_reader')
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.fn_enforce_hero_banners_max_10() FROM %I', api_role);
  END LOOP;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lucid_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.hero_banners TO lucid_app;
    GRANT USAGE, SELECT ON SEQUENCE public.hero_banners_banner_id_seq TO lucid_app;
    DROP POLICY IF EXISTS lucid_app_hero_banners_all ON public.hero_banners;
    CREATE POLICY lucid_app_hero_banners_all ON public.hero_banners
      FOR ALL TO lucid_app USING (true) WITH CHECK (true);
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lucid_vercel') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.hero_banners TO lucid_vercel;
    GRANT USAGE, SELECT ON SEQUENCE public.hero_banners_banner_id_seq TO lucid_vercel;
    DROP POLICY IF EXISTS lucid_vercel_hero_banners_all ON public.hero_banners;
    CREATE POLICY lucid_vercel_hero_banners_all ON public.hero_banners
      FOR ALL TO lucid_vercel USING (true) WITH CHECK (true);
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lucid_report_reader') THEN
    GRANT SELECT ON TABLE public.hero_banners TO lucid_report_reader;
    DROP POLICY IF EXISTS lucid_report_reader_hero_banners_select ON public.hero_banners;
    CREATE POLICY lucid_report_reader_hero_banners_select ON public.hero_banners
      FOR SELECT TO lucid_report_reader USING (true);
  END IF;
END;
$$;
