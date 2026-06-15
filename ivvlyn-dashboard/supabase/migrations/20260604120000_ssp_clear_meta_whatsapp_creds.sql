-- SSP: Vaani sends via Interakt (n8n INTERAKT_API_KEY), not Meta Graph.
-- Keep whatsapp_display_number for CRM reference; clear legacy Meta credentials.
UPDATE public.clients
SET
  whatsapp_phone_id = NULL,
  whatsapp_access_token = NULL
WHERE id = '370d4053-be24-4368-8f8b-68d8d9da4b03';
