-- Map Meta Lead Ad instant form IDs → SSP projects (one form per campaign/project).
ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS meta_form_ids text[] NOT NULL DEFAULT '{}';

COMMENT ON COLUMN public.projects.meta_form_ids IS
  'Meta instant form IDs (leadgen) tied to this project; used by Vaani ingest.';

-- SSP client: 370d4053-be24-4368-8f8b-68d8d9da4b03
UPDATE public.projects SET meta_form_ids = ARRAY['1690312332388156']
WHERE client_id = '370d4053-be24-4368-8f8b-68d8d9da4b03' AND name = 'singapore-miracle';

UPDATE public.projects SET meta_form_ids = ARRAY['1009602485346155', '1636882207608779']
WHERE client_id = '370d4053-be24-4368-8f8b-68d8d9da4b03' AND name = 'singapore-one-street';

UPDATE public.projects SET meta_form_ids = ARRAY['1681127203135483', '26991139973912878']
WHERE client_id = '370d4053-be24-4368-8f8b-68d8d9da4b03' AND name = 'the-grand-virasat';

UPDATE public.projects SET meta_form_ids = ARRAY['1621185668972803']
WHERE client_id = '370d4053-be24-4368-8f8b-68d8d9da4b03' AND name = 'oracle-city';
