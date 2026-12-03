-- Phase 2 security: the same closed-by-default rules as phase 1 for every
-- new table and function.

do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

revoke execute on all functions in schema public from public, anon;
revoke execute on all functions in schema app from public, anon;
grant execute on all functions in schema public to authenticated, service_role;
grant execute on all functions in schema app to authenticated, service_role;
grant execute on function public.health() to anon;

-- Refunds ------------------------------------------------------------------------
create policy "read refunds" on public.refunds for select
  using ((select app.has_perm('payments.read')) or (select app.has_perm('payments.create'))
         or member_id = (select app.my_member_id()));

-- A walk-in shop invoice has no member; only staff who handle money see it.
drop policy "read invoices" on public.invoices;
create policy "read invoices" on public.invoices for select
  using ((select app.has_perm('payments.read')) or (select app.has_perm('payments.create'))
         or (member_id is not null and member_id = (select app.my_member_id())));
drop policy "read payments" on public.payments;
create policy "read payments" on public.payments for select
  using ((select app.has_perm('payments.read')) or (select app.has_perm('payments.create'))
         or (member_id is not null and member_id = (select app.my_member_id())));

-- Leads ----------------------------------------------------------------------------
create policy "leads.read reads leads" on public.leads for select using ((select app.has_perm('leads.read')));
create policy "leads.write adds leads" on public.leads for insert with check ((select app.has_perm('leads.write')) and status in ('new', 'contacted'));
create policy "leads.write edits leads" on public.leads for update
  using ((select app.has_perm('leads.write'))) with check ((select app.has_perm('leads.write')));
create policy "leads.read reads follow-ups" on public.lead_followups for select using ((select app.has_perm('leads.read')));

-- Classes ---------------------------------------------------------------------------
create policy "signed-in users read classes" on public.classes for select using ((select auth.uid()) is not null);
create policy "classes.write edits classes" on public.classes for all
  using ((select app.has_perm('classes.write'))) with check ((select app.has_perm('classes.write')));
create policy "read class bookings" on public.class_bookings for select
  using ((select app.has_perm('attendance.read')) or member_id = (select app.my_member_id()));

-- Feedback ----------------------------------------------------------------------------
create policy "read feedback" on public.feedback for select
  using ((select app.has_perm('members.read')) or (select app.has_perm('feedback.manage'))
         or member_id = (select app.my_member_id()));
create policy "add feedback" on public.feedback for insert
  with check ((select app.has_perm('members.write')) or (select app.has_perm('feedback.manage'))
              or (select app.my_member_id()) is not null);
create policy "feedback.manage handles feedback" on public.feedback for update
  using ((select app.has_perm('feedback.manage'))) with check ((select app.has_perm('feedback.manage')));

-- Shop --------------------------------------------------------------------------------
create policy "shop staff read products" on public.products for select
  using ((select app.has_perm('shop.sell')) or (select app.has_perm('shop.manage')));
create policy "shop.manage adds products" on public.products for insert
  with check ((select app.has_perm('shop.manage')) and stock = 0);
create policy "shop.manage edits products" on public.products for update
  using ((select app.has_perm('shop.manage'))) with check ((select app.has_perm('shop.manage')));
create policy "shop.manage reads stock moves" on public.stock_moves for select using ((select app.has_perm('shop.manage')));

-- Equipment -----------------------------------------------------------------------------
create policy "staff read equipment" on public.equipment for select using ((select app.is_staff()));
create policy "equipment.write adds equipment" on public.equipment for insert with check ((select app.has_perm('equipment.write')));
create policy "equipment.write edits equipment" on public.equipment for update
  using ((select app.has_perm('equipment.write'))) with check ((select app.has_perm('equipment.write')));
create policy "staff read equipment log" on public.equipment_logs for select using ((select app.is_staff()));

-- Online payments and inbox ----------------------------------------------------------------
create policy "read payment links" on public.payment_links for select
  using ((select app.has_perm('payments.create')) or (select app.has_perm('payments.read'))
         or member_id = (select app.my_member_id()));
create policy "inbox.reply reads inbox" on public.whatsapp_messages for select using ((select app.has_perm('inbox.reply')));

-- Settings needed by a member's own page come from app_config(); members get
-- the price of their own renewal from prepare_payment_link(), never the
-- discount rules themselves.
revoke execute on function app.quote_core(uuid, uuid, date, text, bigint, boolean) from authenticated;

-- Server-only functions: callable with the service key, not from the browser.
revoke execute on function public.attach_payment_link(uuid, text, text, text) from authenticated;
revoke execute on function public.settle_payment_link(text, text, bigint, bigint, text) from authenticated;
revoke execute on function public.expire_payment_link(text, text) from authenticated;
revoke execute on function public.record_whatsapp_inbound(text, text, text, timestamptz) from authenticated;
revoke execute on function public.record_whatsapp_status(text, text, text) from authenticated;
