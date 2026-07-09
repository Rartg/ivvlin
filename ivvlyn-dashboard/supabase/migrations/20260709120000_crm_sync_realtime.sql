-- CRM sync page live refresh: lead inserts/updates plus sync log inserts.
do $$
begin
  if to_regclass('public.leads') is not null
    and not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'leads'
    )
  then
    alter publication supabase_realtime add table public.leads;
  end if;

  if to_regclass('public.sync_logs') is not null
    and not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'sync_logs'
    )
  then
    alter publication supabase_realtime add table public.sync_logs;
  end if;
end $$;
