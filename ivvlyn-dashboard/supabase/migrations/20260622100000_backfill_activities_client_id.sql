-- n8n follow-up engine logged activities without client_id; tenant RLS hid them from inbox.
update public.activities a
set client_id = l.client_id
from public.leads l
where a.lead_id = l.lead_id
  and a.client_id is null
  and l.client_id is not null;
