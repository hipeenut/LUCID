-- ==============================================================================
-- Migration 034: Remove Redundant Permissive RLS Policies on Provenance Tables
-- Resolves Supabase Performance Advisor WARN (0006_multiple_permissive_policies):
-- `lucid_app_access` (FOR ALL TO lucid_app) already covers SELECT alongside DML,
-- making `lucid_app_catalog_read` (FOR SELECT TO lucid_app) redundant on
-- `catalog_sources`, `image_provenance`, and `product_provenance`.
-- ==============================================================================

DROP POLICY IF EXISTS lucid_app_catalog_read ON public.catalog_sources;
DROP POLICY IF EXISTS lucid_app_catalog_read ON public.image_provenance;
DROP POLICY IF EXISTS lucid_app_catalog_read ON public.product_provenance;
