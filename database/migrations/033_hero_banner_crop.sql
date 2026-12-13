-- ==============================================================================
-- Migration 033: Non-Destructive Hero Cover Banner Alignment & Cropping
-- Preserves the full original uploaded hero image (`original_image_url`) and
-- normalized crop coordinates (`crop_config`) on `public.hero_banners` so Admin
-- can crop on upload and re-align/re-crop existing hero banners anytime without
-- re-uploading.
-- ==============================================================================

ALTER TABLE public.hero_banners
  ADD COLUMN IF NOT EXISTS original_image_url TEXT,
  ADD COLUMN IF NOT EXISTS crop_config JSONB;

UPDATE public.hero_banners
SET original_image_url = image_url
WHERE original_image_url IS NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_hero_banners_crop_valid' AND conrelid = 'public.hero_banners'::regclass
  ) THEN
    ALTER TABLE public.hero_banners
      ADD CONSTRAINT chk_hero_banners_crop_valid CHECK (
        crop_config IS NULL OR (
          jsonb_typeof(crop_config) = 'object'
          AND crop_config ?& ARRAY['x', 'y', 'width', 'height']
          AND (crop_config->>'x')::numeric >= 0
          AND (crop_config->>'y')::numeric >= 0
          AND (crop_config->>'width')::numeric > 0
          AND (crop_config->>'height')::numeric > 0
          AND ((crop_config->>'x')::numeric + (crop_config->>'width')::numeric) <= 1.001
          AND ((crop_config->>'y')::numeric + (crop_config->>'height')::numeric) <= 1.001
        )
      );
  END IF;
END;
$$;
