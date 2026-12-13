-- ==============================================================================
-- Migration 032: Brand Banner Images with Non-Destructive Original & Crop Config
-- Enables Admin to optionally attach a banner image to any brand, crop excess
-- margins to fit the banner frame, and always preserve the original uploaded
-- image + normalized crop coordinates for later re-alignment without re-upload.
-- Brands with NULL banner_image_url render a solid black minimalist backdrop.
-- ==============================================================================

ALTER TABLE public.brands
  ADD COLUMN IF NOT EXISTS banner_image_url TEXT,
  ADD COLUMN IF NOT EXISTS banner_original_image_url TEXT,
  ADD COLUMN IF NOT EXISTS banner_crop_config JSONB;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_brands_banner_pair' AND conrelid = 'public.brands'::regclass
  ) THEN
    ALTER TABLE public.brands
      ADD CONSTRAINT chk_brands_banner_pair CHECK (
        (banner_image_url IS NULL AND banner_original_image_url IS NULL AND banner_crop_config IS NULL)
        OR (banner_image_url IS NOT NULL AND banner_original_image_url IS NOT NULL)
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_brands_banner_crop_valid' AND conrelid = 'public.brands'::regclass
  ) THEN
    ALTER TABLE public.brands
      ADD CONSTRAINT chk_brands_banner_crop_valid CHECK (
        banner_crop_config IS NULL OR (
          jsonb_typeof(banner_crop_config) = 'object'
          AND banner_crop_config ?& ARRAY['x', 'y', 'width', 'height']
          AND (banner_crop_config->>'x')::numeric >= 0
          AND (banner_crop_config->>'y')::numeric >= 0
          AND (banner_crop_config->>'width')::numeric > 0
          AND (banner_crop_config->>'height')::numeric > 0
          AND ((banner_crop_config->>'x')::numeric + (banner_crop_config->>'width')::numeric) <= 1.001
          AND ((banner_crop_config->>'y')::numeric + (banner_crop_config->>'height')::numeric) <= 1.001
        )
      );
  END IF;
END;
$$;
