-- Backfill requiredMedium from contentType for rows that still have the
-- migration default (slideshow_video) but were created as other types.
UPDATE "ContentBrief"
SET "requiredMedium" = 'still_image'
WHERE "contentType" = 'single_image' AND "requiredMedium" = 'slideshow_video';

UPDATE "ContentBrief"
SET "requiredMedium" = 'carousel'
WHERE "contentType" = 'carousel' AND "requiredMedium" = 'slideshow_video';

UPDATE "ContentBrief"
SET "requiredMedium" = 'text_only'
WHERE "contentType" = 'text_post' AND "requiredMedium" = 'slideshow_video';
