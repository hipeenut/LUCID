CREATE TABLE IF NOT EXISTS public.storage_cleanup_jobs (
  cleanup_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  image_url TEXT NOT NULL UNIQUE,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_attempt_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ
);

-- Existing Supabase installations already have the baseline outbox.
ALTER TABLE public.storage_cleanup_jobs ADD COLUMN next_attempt_at TIMESTAMPTZ;
UPDATE public.storage_cleanup_jobs SET next_attempt_at = created_at + INTERVAL '1 hour';
ALTER TABLE public.storage_cleanup_jobs
  ALTER COLUMN next_attempt_at SET DEFAULT (NOW() + INTERVAL '1 hour'),
  ALTER COLUMN next_attempt_at SET NOT NULL;

DROP INDEX IF EXISTS public.idx_storage_cleanup_pending;
CREATE INDEX idx_storage_cleanup_pending ON public.storage_cleanup_jobs (next_attempt_at, cleanup_id)
  WHERE completed_at IS NULL;
CREATE INDEX idx_product_images_storage_url ON public.product_images USING hash (image_url);

ALTER TABLE public.storage_cleanup_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.storage_cleanup_jobs FROM PUBLIC;
REVOKE ALL ON SEQUENCE public.storage_cleanup_jobs_cleanup_id_seq FROM PUBLIC;
DO $$
DECLARE
  grantee TEXT;
BEGIN
  FOR grantee IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role', 'lucid_vercel', 'lucid_report_reader', 'lucid_app') LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.storage_cleanup_jobs FROM %I', grantee);
    EXECUTE format('REVOKE ALL ON SEQUENCE public.storage_cleanup_jobs_cleanup_id_seq FROM %I', grantee);
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lucid_app') THEN
    DROP POLICY IF EXISTS lucid_app_access ON public.storage_cleanup_jobs;
    CREATE POLICY lucid_app_access ON public.storage_cleanup_jobs TO lucid_app USING (true) WITH CHECK (true);
    GRANT SELECT, INSERT, UPDATE ON public.storage_cleanup_jobs TO lucid_app;
    GRANT USAGE ON SEQUENCE public.storage_cleanup_jobs_cleanup_id_seq TO lucid_app;
  END IF;
END;
$$;
