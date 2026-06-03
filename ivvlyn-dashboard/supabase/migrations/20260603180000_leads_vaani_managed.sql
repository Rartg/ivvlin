-- Vaani automation cohort: only leads with vaani_managed=true get AI replies after go-live.
alter table public.leads
  add column if not exists vaani_managed boolean not null default false;

create index if not exists leads_client_vaani_managed_idx
  on public.leads (client_id, vaani_managed)
  where vaani_managed = true;

comment on column public.leads.vaani_managed is
  'When true, inbound WhatsApp is handled by Vaani. Legacy/imported leads stay false.';
