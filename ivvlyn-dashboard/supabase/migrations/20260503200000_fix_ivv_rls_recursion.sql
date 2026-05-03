-- profiles RLS policies use ivv_current_is_admin() / ivv_current_client_id(), which
-- queried public.profiles as SECURITY INVOKER and re-entered RLS → stack depth exceeded.
-- Run as definer so the helper reads profiles without triggering policy recursion.

create or replace function public.ivv_current_is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.role = 'admin'
  );
$$;

create or replace function public.ivv_current_client_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select p.client_id
  from public.profiles p
  where p.id = auth.uid();
$$;

grant execute on function public.ivv_current_is_admin() to authenticated;
grant execute on function public.ivv_current_client_id() to authenticated;
