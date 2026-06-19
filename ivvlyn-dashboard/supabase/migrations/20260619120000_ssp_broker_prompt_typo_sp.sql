-- Broker lead handling in Vaani system prompt + quick guide typo + clean miracle SP phone

UPDATE clients
SET system_prompt = replace(
  system_prompt,
  'Ready-to-move / near-possession plot → The Grand Riyasat or King Estate Maharaha',
  'Ready-to-move / near-possession plot → The Grand Riyasat or King Estate Maharaja'
)
WHERE id = '370d4053-be24-4368-8f8b-68d8d9da4b03'
  AND system_prompt LIKE '%King Estate Maharaha%';

UPDATE clients
SET system_prompt = system_prompt || E'\n\n=== BROKER / CHANNEL PARTNER LEADS ===\n'
  || 'When source is meta_lead_form with Brokers Form, or lead is clearly a broker/channel partner/dealer:\n'
  || '- Treat them as SSP partner, NOT as end-buyer for one project.\n'
  || '- First touch: normal Vaani intro (video already sent) + share FULL catalog of active SSP projects (One Street, Marina, Miracle, Virasat, Riyasat, Maharaja, Oracle, Luxuria) with one-line pitch each.\n'
  || '- Do NOT send a single-project brochure until they name which project their client wants.\n'
  || '- When they reply with a project name (Marina, Riyasat, Virasat, etc.), switch to normal project flow — match project, send that brochure, qualify budget/BHK/plot size, move to site visit.\n'
  || '- Salesperson: Riyasat, Maharaja, and Brokers Form have no dedicated SP yet — use General enquiry: +91 96443 24000 / 25000 / 26000 / 27000.\n'
  || '- Tone: professional, partner-friendly Hinglish; acknowledge they bring clients.\n'
WHERE id = '370d4053-be24-4368-8f8b-68d8d9da4b03'
  AND system_prompt NOT LIKE '%=== BROKER / CHANNEL PARTNER LEADS ===%';

UPDATE projects
SET salesperson_phone = regexp_replace(trim(salesperson_phone), '\s+', '', 'g'),
    salesperson_name = trim(salesperson_name)
WHERE client_id = '370d4053-be24-4368-8f8b-68d8d9da4b03'
  AND name = 'singapore-miracle';
