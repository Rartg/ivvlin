-- Profiles RLS stack overflow: compound policy + helpers re-enter RLS unless DEFINER owner bypasses RLS.
-- 1) OWN functions to postgres (bypasses RLS inside the function body on Supabase).
-- 2) Split SELECT policies so "own row" uses only (id = auth.uid()) with no subquery to profiles.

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
  where p.id = auth.uid()
  limit 1;
$$;

alter function public.ivv_current_is_admin() owner to postgres;
alter function public.ivv_current_client_id() owner to postgres;

revoke all on function public.ivv_current_is_admin() from public;
revoke all on function public.ivv_current_client_id() from public;
grant execute on function public.ivv_current_is_admin() to authenticated;
grant execute on function public.ivv_current_client_id() to authenticated;

drop policy if exists profiles_select_tenant on public.profiles;
drop policy if exists profiles_select_self on public.profiles;
drop policy if exists profiles_select_as_admin on public.profiles;
drop policy if exists profiles_select_same_client on public.profiles;

-- Own profile: no helper calls (avoids recursion even if postgres ownership were wrong).
create policy profiles_select_self
  on public.profiles for select to authenticated
  using (id = auth.uid());

create policy profiles_select_as_admin
  on public.profiles for select to authenticated
  using (public.ivv_current_is_admin());

create policy profiles_select_same_client
  on public.profiles for select to authenticated
  using (
    client_id is not null
    and client_id = public.ivv_current_client_id()
  );
