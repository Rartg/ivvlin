-- Prevent duplicate inbound rows when Interakt webhook + workflow both log the same message.
-- Keep earliest row per (lead_id, provider_message_id).

delete from public.messages m
using public.messages m2
where m.lead_id = m2.lead_id
  and m.provider_message_id is not null
  and m.provider_message_id <> ''
  and m.provider_message_id = m2.provider_message_id
  and m.created_at > m2.created_at;

create unique index if not exists messages_lead_provider_uidx
  on public.messages (lead_id, provider_message_id)
  where provider_message_id is not null and provider_message_id <> '';
