-- Allow Vaani visit engine to mark leads after a missed site visit.
alter table public.leads drop constraint if exists leads_stage_check;

alter table public.leads add constraint leads_stage_check check (
  stage = any (
    array[
      'new'::text,
      'contacted'::text,
      'qualified'::text,
      'follow_up'::text,
      'interested'::text,
      'site_visit_booked'::text,
      'site_visit_completed'::text,
      'site_visit_no_show'::text,
      'negotiation'::text,
      'won'::text,
      'lost'::text,
      'dnd'::text
    ]
  )
);
