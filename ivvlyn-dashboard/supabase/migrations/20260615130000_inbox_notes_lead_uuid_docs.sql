-- Document production inbox_notes.lead_id = leads.id (uuid), not text lead_id.
-- App resolves L-790876 → leads.id before insert/select.

comment on column public.inbox_notes.lead_id is
  'FK to leads.id (uuid). Use business lead_id (text) only in app layer via resolveLeadRef().';

-- inbox_status convention: open | pinned | resolved
comment on column public.leads.inbox_status is
  'Team inbox: open (default), pinned (starred), resolved (thread closed).';
