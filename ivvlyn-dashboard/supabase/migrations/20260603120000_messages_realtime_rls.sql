-- Enable live inbox updates for n8n `messages` rows (Vaani / lead WhatsApp log).
-- Browser clients use authenticated JWT; service role (n8n) is unchanged.

drop policy if exists messages_select_tenant on public.messages;

create policy messages_select_tenant
  on public.messages for select to authenticated
  using (
    public.ivv_current_is_admin()
    or exists (
      select 1
      from public.leads l
      where l.id = messages.lead_id
        and l.client_id = public.ivv_current_client_id()
    )
  );

-- Realtime: dashboard subscribes to INSERT on messages (RLS-scoped per tenant).
alter publication supabase_realtime add table public.messages;
