-- SSP Meta Lead Ads page (from leadgen webhooks page_id 837177003061836)
UPDATE public.clients
SET
  facebook_page_id = '837177003061836',
  facebook_enabled = true
WHERE id = '370d4053-be24-4368-8f8b-68d8d9da4b03'
  AND (facebook_page_id IS NULL OR facebook_page_id = '');
