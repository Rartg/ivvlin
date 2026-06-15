-- Enable realtime for team inbox notes (multi-user note sync in conversation panel).
alter publication supabase_realtime add table public.inbox_notes;
