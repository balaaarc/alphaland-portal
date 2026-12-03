-- Row Level Security: every table is closed by default and opened only by the
-- rules below. Money tables have no write rules at all; they change only
-- through the checked functions in earlier migrations.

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

grant select on public.member_overview, public.plan_catalogue to authenticated;
revoke all on public.member_overview, public.plan_catalogue from anon;
grant usage on all sequences in schema public to authenticated;

-- Functions: nothing is callable by anonymous visitors except the health check.
revoke execute on all functions in schema public from public, anon;
revoke execute on all functions in schema app from public, anon;
grant execute on all functions in schema public to authenticated, service_role;
grant execute on all functions in schema app to authenticated, service_role;
revoke execute on function app.bootstrap_owner(text, text) from authenticated;
grant execute on function public.health() to anon;

-- Function calls are wrapped in (select …) so Postgres evaluates them once per
-- query instead of once per row. Policy names say who can do what.

-- Settings and configuration ---------------------------------------------
create policy "staff read settings" on public.settings for select using ((select app.is_staff()));
create policy "settings.write changes settings" on public.settings for all
  using ((select app.has_perm('settings.write'))) with check ((select app.has_perm('settings.write')));
create policy "settings.write reads history" on public.settings_history for select using ((select app.has_perm('settings.write')));

create policy "staff read branches" on public.branches for select using ((select app.is_staff()));
create policy "settings.write edits branches" on public.branches for all using ((select app.has_perm('settings.write'))) with check ((select app.has_perm('settings.write')));

create policy "staff read permissions" on public.permissions for select using ((select app.is_staff()));
create policy "staff read roles" on public.roles for select using ((select app.is_staff()));
create policy "roles.write edits roles" on public.roles for all using ((select app.has_perm('roles.write'))) with check ((select app.has_perm('roles.write')));
create policy "staff read role permissions" on public.role_permissions for select using ((select app.is_staff()));
create policy "roles.write edits role permissions" on public.role_permissions for all
  using ((select app.has_perm('roles.write'))) with check ((select app.has_perm('roles.write')) and role <> 'owner');

create policy "staff read lookups" on public.lookups for select using ((select app.is_staff()));
create policy "settings.write edits lookups" on public.lookups for all using ((select app.has_perm('settings.write'))) with check ((select app.has_perm('settings.write')));
create policy "staff read custom fields" on public.custom_fields for select using ((select app.is_staff()));
create policy "settings.write edits custom fields" on public.custom_fields for all using ((select app.has_perm('settings.write'))) with check ((select app.has_perm('settings.write')));
create policy "staff read accounts" on public.accounts for select using ((select app.is_staff()));
create policy "settings.write edits accounts" on public.accounts for all using ((select app.has_perm('settings.write'))) with check ((select app.has_perm('settings.write')));
create policy "staff read templates" on public.message_templates for select using ((select app.is_staff()));
create policy "settings.write edits templates" on public.message_templates for all using ((select app.has_perm('settings.write'))) with check ((select app.has_perm('settings.write')));
create policy "audit.read reads audit log" on public.audit_log for select using ((select app.has_perm('audit.read')));

-- Staff --------------------------------------------------------------------
create policy "staff.read or self reads staff" on public.staff for select
  using ((select app.has_perm('staff.read')) or user_id = (select auth.uid()) or ((select app.is_staff()) and active and deleted_at is null));
create policy "staff.write adds staff" on public.staff for insert with check ((select app.has_perm('staff.write')) and role <> 'owner');
create policy "staff.write edits staff" on public.staff for update
  using ((select app.has_perm('staff.write'))) with check ((select app.has_perm('staff.write')) and (role <> 'owner' or (select app.staff_role()) = 'owner'));

-- Members (staff with members.read; a member reads only their own) ----------
create policy "members.read or self reads members" on public.members for select
  using ((select app.has_perm('members.read')) or user_id = (select auth.uid()));
create policy "members.write adds members" on public.members for insert with check ((select app.has_perm('members.write')));
create policy "members.write edits members" on public.members for update
  using ((select app.has_perm('members.write'))) with check ((select app.has_perm('members.write')));

create policy "read member notes" on public.member_notes for select using ((select app.has_perm('members.read')));
create policy "write member notes" on public.member_notes for insert with check ((select app.has_perm('members.write')));
create policy "read measurements" on public.measurements for select
  using ((select app.has_perm('members.read')) or member_id in (select id from public.members where user_id = (select auth.uid())));
create policy "write measurements" on public.measurements for all
  using ((select app.has_perm('members.write')) or (select app.has_perm('pt.write')))
  with check ((select app.has_perm('members.write')) or (select app.has_perm('pt.write')));

-- Catalogue ------------------------------------------------------------------
create policy "signed-in users read plans" on public.plans for select using ((select auth.uid()) is not null);
create policy "plans.write edits plans" on public.plans for all using ((select app.has_perm('plans.write'))) with check ((select app.has_perm('plans.write')));
create policy "signed-in users read prices" on public.plan_prices for select using ((select auth.uid()) is not null);
create policy "plans.write edits prices" on public.plan_prices for all
  using ((select app.has_perm('plans.write')) and effective_from > (select app.today()))
  with check ((select app.has_perm('plans.write')) and effective_from >= (select app.today()));
create policy "sales staff read discount rules" on public.discount_rules for select
  using ((select app.has_perm('sales.create')) or (select app.has_perm('plans.write')));
create policy "plans.write edits discount rules" on public.discount_rules for all
  using ((select app.has_perm('plans.write'))) with check ((select app.has_perm('plans.write')));
create policy "plans.write reads coupons" on public.coupons for select using ((select app.has_perm('plans.write')));
create policy "plans.write edits coupons" on public.coupons for all using ((select app.has_perm('plans.write'))) with check ((select app.has_perm('plans.write')));

-- Sales and money (read-only through tables) ------------------------------------
create policy "read invoices" on public.invoices for select
  using ((select app.has_perm('payments.read')) or (select app.has_perm('payments.create'))
         or member_id in (select id from public.members where user_id = (select auth.uid())));
create policy "read invoice lines" on public.invoice_lines for select
  using (invoice_id in (select id from public.invoices));
create policy "read applied discounts" on public.applied_discounts for select
  using ((select app.has_perm('payments.read')) or (select app.has_perm('payments.create')));
create policy "read payments" on public.payments for select
  using ((select app.has_perm('payments.read')) or (select app.has_perm('payments.create'))
         or member_id in (select id from public.members where user_id = (select auth.uid())));
create policy "read subscriptions" on public.subscriptions for select
  using ((select app.has_perm('members.read')) or member_id in (select id from public.members where user_id = (select auth.uid())));
create policy "read freezes" on public.subscription_freezes for select
  using (subscription_id in (select id from public.subscriptions));
create policy "read day closes" on public.day_closes for select using ((select app.has_perm('payments.read')) or collector = (select app.staff_id()));
create policy "close own day" on public.day_closes for insert
  with check ((select app.has_perm('payments.create')) and collector = (select app.staff_id()));

create policy "read attendance" on public.attendance for select
  using ((select app.has_perm('attendance.read')) or member_id in (select id from public.members where user_id = (select auth.uid())));
create policy "check out" on public.attendance for update
  using ((select app.has_perm('attendance.write'))) with check ((select app.has_perm('attendance.write')));

-- Finance ----------------------------------------------------------------------
create policy "expenses.read reads expenses" on public.expenses for select using ((select app.has_perm('expenses.read')));
create policy "expenses.write adds expenses" on public.expenses for insert
  with check ((select app.has_perm('expenses.write')) and source is null);
create policy "expenses.write edits expenses" on public.expenses for update
  using (((select app.has_perm('expenses.write')) or (select app.has_perm('expenses.approve'))) and coalesce(source, '') <> 'payroll')
  with check ((select app.has_perm('expenses.write')) or (select app.has_perm('expenses.approve')));
create policy "expenses.write deletes pending" on public.expenses for delete
  using ((select app.has_perm('expenses.write')) and status <> 'approved');
create policy "expenses.read reads recurring" on public.recurring_expenses for select using ((select app.has_perm('expenses.read')));
create policy "expenses.write edits recurring" on public.recurring_expenses for all
  using ((select app.has_perm('expenses.write'))) with check ((select app.has_perm('expenses.write')));

create policy "finance.read reads stakeholders" on public.stakeholders for select
  using ((select app.has_perm('finance.read')) or (select app.has_perm('expenses.read')) or user_id = (select auth.uid()));
create policy "stakeholders.write edits stakeholders" on public.stakeholders for all
  using ((select app.has_perm('stakeholders.write'))) with check ((select app.has_perm('stakeholders.write')));
create policy "finance.read reads shares" on public.stakeholder_shares for select using ((select app.has_perm('finance.read')));
create policy "read capital entries" on public.capital_entries for select
  using ((select app.has_perm('stakeholders.write'))
         or ((select app.has_perm('finance.read')) and stakeholder_id in (select id from public.stakeholders where user_id = (select auth.uid()))));
create policy "stakeholders.write edits capital" on public.capital_entries for all
  using ((select app.has_perm('stakeholders.write'))) with check ((select app.has_perm('stakeholders.write')));
create policy "finance.read reads settlements" on public.settlements for select using ((select app.has_perm('finance.read')));
-- A partner sees only their own line; the owner sees all (FR-STK-06).
create policy "read settlement lines" on public.settlement_lines for select
  using ((select app.has_perm('stakeholders.write'))
         or ((select app.has_perm('finance.read')) and stakeholder_id in (select id from public.stakeholders where user_id = (select auth.uid()))));

-- Staff, attendance and payroll ----------------------------------------------------
create policy "read salary structures" on public.salary_structures for select
  using ((select app.has_perm('payroll.read')) or (select app.has_perm('payroll.write')) or staff_id = (select app.staff_id()));
create policy "payroll.write edits salary structures" on public.salary_structures for all
  using ((select app.has_perm('payroll.write'))) with check ((select app.has_perm('payroll.write')));
create policy "read staff attendance" on public.staff_attendance for select
  using ((select app.has_perm('staff.read')) or staff_id = (select app.staff_id()));
create policy "mark staff attendance" on public.staff_attendance for insert
  with check ((select app.has_perm('staff_attendance.write')) or (staff_id = (select app.staff_id()) and work_date = (select app.today())));
create policy "edit staff attendance" on public.staff_attendance for update
  using ((select app.has_perm('staff_attendance.write')) and ((select app.has_perm('staff.read')) or work_date = (select app.today())))
  with check ((select app.has_perm('staff_attendance.write')));
create policy "read pt sessions" on public.pt_sessions for select
  using ((select app.has_perm('members.read')) and ((select app.staff_role()) <> 'trainer' or trainer_id = (select app.staff_id()))
         or member_id in (select id from public.members where user_id = (select auth.uid())));
create policy "log pt sessions" on public.pt_sessions for insert
  with check ((select app.has_perm('pt.write')) and (trainer_id = (select app.staff_id()) or (select app.has_perm('staff.read'))));
create policy "read advances" on public.salary_advances for select
  using ((select app.has_perm('payroll.read')) or (select app.has_perm('payroll.write')) or staff_id = (select app.staff_id()));
create policy "payroll.write edits advances" on public.salary_advances for all
  using ((select app.has_perm('payroll.write'))) with check ((select app.has_perm('payroll.write')));
create policy "read adjustments" on public.payroll_adjustments for select
  using ((select app.has_perm('payroll.read')) or (select app.has_perm('payroll.write')) or staff_id = (select app.staff_id()));
create policy "payroll.write edits adjustments" on public.payroll_adjustments for all
  using ((select app.has_perm('payroll.write'))) with check ((select app.has_perm('payroll.write')));
create policy "read payroll runs" on public.payroll_runs for select using ((select app.has_perm('payroll.read')) or (select app.has_perm('payroll.write')));
create policy "read payslips" on public.payslips for select
  using ((select app.has_perm('payroll.read')) or (select app.has_perm('payroll.write'))
         or (staff_id = (select app.staff_id()) and run_id in (select id from public.payroll_runs where status = 'approved')));

-- Messages -------------------------------------------------------------------------
create policy "messages.send reads queue" on public.notifications for select
  using ((select app.has_perm('messages.send')) or member_id in (select id from public.members where user_id = (select auth.uid())));
create policy "member manages own push" on public.push_subscriptions for all
  using (member_id in (select id from public.members where user_id = (select auth.uid())))
  with check (member_id in (select id from public.members where user_id = (select auth.uid())));

-- Scheduled jobs (pg_cron is available on Supabase; skipped where it is not)
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    -- 09:00 IST = 03:30 UTC: queue renewal, expiry, dues and birthday messages
    perform cron.schedule('daily-reminders', '30 3 * * *', 'select public.queue_daily_reminders()');
    -- 1st of the month 06:00 IST: draft recurring expenses for confirmation
    perform cron.schedule('recurring-expenses', '30 0 1 * *', 'select public.generate_recurring_expenses()');
  end if;
end $$;
