-- Vaani dedicated WhatsApp: +91 96443 26000 (was 29000 in display field).
-- 26000 is no longer a general-enquiry line; 29000 is listed for general queries in prompts.

UPDATE clients
SET whatsapp_display_number = '919644326000',
    updated_at = now()
WHERE id = '370d4053-be24-4368-8f8b-68d8d9da4b03';

UPDATE clients
SET system_prompt = replace(
  system_prompt,
  'General enquiry: +91 96443 24000 / 25000 / 26000 / 27000',
  'General enquiry: +91 96443 24000 / 25000 / 27000 / 29000'
)
WHERE id = '370d4053-be24-4368-8f8b-68d8d9da4b03'
  AND system_prompt LIKE '%96443 24000 / 25000 / 26000 / 27000%';
