-- Reuse provenance rows present in restored Supabase databases.
CREATE TABLE IF NOT EXISTS public.catalog_sources (
  source_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  website_url TEXT NOT NULL UNIQUE CHECK (website_url ~ '^https://'),
  terms_url TEXT NOT NULL CHECK (terms_url ~ '^https://'),
  rights_status VARCHAR(20) NOT NULL DEFAULT 'NEEDS_REVIEW'
    CHECK (rights_status IN ('VERIFIED', 'NEEDS_REVIEW', 'REJECTED')),
  rights_evidence TEXT,
  checked_at TIMESTAMPTZ,
  CHECK (rights_status <> 'VERIFIED' OR (NULLIF(TRIM(rights_evidence), '') IS NOT NULL AND checked_at IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS public.product_provenance (
  product_id BIGINT PRIMARY KEY REFERENCES public.products(product_id) ON DELETE CASCADE,
  source_id BIGINT NOT NULL REFERENCES public.catalog_sources(source_id) ON DELETE RESTRICT,
  source_product_id TEXT NOT NULL CHECK (LENGTH(TRIM(source_product_id)) > 0),
  source_product_url TEXT NOT NULL UNIQUE CHECK (source_product_url ~ '^https://'),
  model TEXT,
  collected_at TIMESTAMPTZ NOT NULL,
  reference_price NUMERIC(15, 2) CHECK (reference_price >= 0),
  reference_currency VARCHAR(3) CHECK (reference_currency ~ '^[A-Z]{3}$'),
  verification_status VARCHAR(20) NOT NULL DEFAULT 'NEEDS_REVIEW'
    CHECK (verification_status IN ('VERIFIED', 'NEEDS_REVIEW', 'REJECTED')),
  verification_evidence TEXT,
  UNIQUE (source_id, source_product_id),
  CHECK (verification_status <> 'VERIFIED' OR NULLIF(TRIM(verification_evidence), '') IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS public.image_provenance (
  image_id BIGINT PRIMARY KEY REFERENCES public.product_images(image_id) ON DELETE CASCADE,
  original_image_url TEXT NOT NULL CHECK (original_image_url ~ '^https://'),
  source_product_url TEXT NOT NULL CHECK (source_product_url ~ '^https://'),
  r2_object_key TEXT NOT NULL UNIQUE,
  sha256 CHAR(64) NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  perceptual_hash VARCHAR(64),
  mime_type VARCHAR(20) NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  width INTEGER NOT NULL CHECK (width > 0 AND width <= 8192),
  height INTEGER NOT NULL CHECK (height > 0 AND height <= 8192),
  verification_status VARCHAR(20) NOT NULL DEFAULT 'NEEDS_REVIEW'
    CHECK (verification_status IN ('VERIFIED', 'NEEDS_REVIEW', 'REJECTED')),
  rights_status VARCHAR(20) NOT NULL DEFAULT 'NEEDS_REVIEW'
    CHECK (rights_status IN ('VERIFIED', 'NEEDS_REVIEW', 'REJECTED')),
  verification_evidence TEXT,
  rights_evidence TEXT,
  uploaded_at TIMESTAMPTZ NOT NULL,
  CHECK (width::bigint * height <= 16000000),
  CHECK (verification_status <> 'VERIFIED' OR NULLIF(TRIM(verification_evidence), '') IS NOT NULL),
  CHECK (rights_status <> 'VERIFIED' OR NULLIF(TRIM(rights_evidence), '') IS NOT NULL)
);

ALTER TABLE public.image_provenance DROP CONSTRAINT IF EXISTS image_provenance_r2_object_key_check;
ALTER TABLE public.image_provenance
  ADD CONSTRAINT image_provenance_supported_key CHECK (
    r2_object_key ~ '^products/[a-f0-9-]{36}[.](jpg|png|webp)$'
    OR r2_object_key ~ '^([a-z0-9][a-z0-9_-]{0,63}/)*products/[1-9][0-9]*/[a-f0-9]{64}[.](jpg|png|webp)$'
  ),
  ADD COLUMN processed_sha256 CHAR(64) CHECK (processed_sha256 ~ '^[a-f0-9]{64}$'),
  ADD COLUMN source_image_locator TEXT,
  ADD COLUMN attribution TEXT,
  ADD COLUMN transformations TEXT;
CREATE INDEX IF NOT EXISTS idx_image_provenance_sha256 ON public.image_provenance (sha256);

ALTER TABLE public.product_provenance
  ADD COLUMN source_record TEXT,
  ADD COLUMN source_attributes JSONB CHECK (jsonb_typeof(source_attributes) = 'object'),
  ADD COLUMN reference_price_band TEXT,
  ADD COLUMN attribution TEXT;

ALTER TABLE public.products DROP CONSTRAINT products_gender_check;
ALTER TABLE public.products
  ADD CONSTRAINT products_gender_check CHECK (gender IN ('MEN', 'WOMEN', 'UNISEX', 'UNKNOWN')),
  ADD COLUMN catalog_price_basis VARCHAR(20) CHECK (catalog_price_basis IN ('SIMULATED_VND', 'VERIFIED_VND'));

ALTER TABLE public.catalog_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_provenance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.image_provenance ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.catalog_sources, public.product_provenance, public.image_provenance FROM PUBLIC;
REVOKE ALL ON SEQUENCE public.catalog_sources_source_id_seq FROM PUBLIC;

DO $$
DECLARE
  role_name TEXT;
  table_name TEXT;
BEGIN
  FOR role_name IN SELECT rolname FROM pg_roles
      WHERE rolname IN ('anon', 'authenticated', 'service_role', 'lucid_vercel', 'lucid_report_reader', 'lucid_app')
  LOOP
    EXECUTE format('REVOKE ALL ON public.catalog_sources, public.product_provenance, public.image_provenance FROM %I', role_name);
    EXECUTE format('REVOKE ALL ON SEQUENCE public.catalog_sources_source_id_seq FROM %I', role_name);
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lucid_app') THEN
    GRANT SELECT ON public.catalog_sources, public.product_provenance, public.image_provenance TO lucid_app;
    FOREACH table_name IN ARRAY ARRAY['catalog_sources', 'product_provenance', 'image_provenance']
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS lucid_app_catalog_read ON public.%I', table_name);
      EXECUTE format('CREATE POLICY lucid_app_catalog_read ON public.%I FOR SELECT TO lucid_app USING (true)', table_name);
    END LOOP;
  END IF;
END;
$$;
