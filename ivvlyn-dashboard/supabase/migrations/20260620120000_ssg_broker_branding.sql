-- Use SSG (Sarthak Singapore Group) in broker-facing copy, not SSP.

UPDATE clients
SET system_prompt = replace(system_prompt, 'Treat them as SSP partner', 'Treat them as SSG partner')
WHERE id = '370d4053-be24-4368-8f8b-68d8d9da4b03'
  AND system_prompt LIKE '%SSP partner%';

UPDATE clients
SET system_prompt = replace(
  system_prompt,
  'FULL catalog of active SSP projects',
  'FULL catalog of active SSG projects'
)
WHERE id = '370d4053-be24-4368-8f8b-68d8d9da4b03'
  AND system_prompt LIKE '%active SSP projects%';
