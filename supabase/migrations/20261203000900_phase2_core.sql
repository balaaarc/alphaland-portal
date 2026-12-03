-- Phase 2, part 1: new permissions and settings, refunds and credit notes,
-- check-in with a recorded time (offline desk and member self check-in),
-- and bulk member import.

-- ---------------------------------------------------------------------------
-- Permissions and settings for phase 2
-- ---------------------------------------------------------------------------
insert into public.permissions (key, description, requires_mfa) values
('members.import', 'Import members from a spreadsheet', true),
('leads.read', 'See enquiries and follow-ups', false),
('leads.write', 'Add enquiries, log follow-ups, convert to members', false),
('classes.write', 'Edit the class timetable', false),
('shop.sell', 'Sell shop products', false),
('shop.manage', 'Edit products, buy stock and see margins', false),
('equipment.write', 'Edit the equipment register', false),
('feedback.manage', 'Handle member feedback and complaints', false),
('inbox.reply', 'Read and reply in the WhatsApp inbox', false)
on conflict (key) do nothing;

insert into public.role_permissions (role, permission)
select 'manager', unnest(array['members.import','leads.read','leads.write','classes.write','shop.sell','shop.manage',
  'equipment.write','feedback.manage','inbox.reply'])
union all
select 'front_desk', unnest(array['leads.read','leads.write','shop.sell','inbox.reply'])
union all
select 'trainer', unnest(array['leads.read'])
union all
select 'accountant', unnest(array['shop.manage'])
on conflict do nothing;

update public.settings set value = value || jsonb_build_object('credit_note', 'CN/{FY}/{SEQ:4}')
where key = 'numbering';

insert into public.settings (key, value) values
('retention', jsonb_build_object('winback_days', 60, 'inactive_days', 14)),
('classes', jsonb_build_object('booking_days_ahead', 7, 'cancel_hours_before', 2, 'members_can_book', true)),
('shop', jsonb_build_object('allow_negative_stock', false, 'default_gst_percent', 18)),
('checkin', jsonb_build_object(
  'offline_max_days', 3,
  'self_checkin', false,          -- members scan the gym's QR in the member page
  'gym_qr_token', replace(gen_random_uuid()::text, '-', ''),
  'latitude', null, 'longitude', null, 'radius_m', 150)),
('online_payments', jsonb_build_object(
  'enabled', false,               -- switch on after a Razorpay account is ready
  'provider', 'razorpay',
  'fee_as_expense', true,
  'link_expiry_days', 7,
  'members_can_renew', true)),
('whatsapp_api', jsonb_build_object(
  'enabled', false,               -- switch on after the WhatsApp Business API number is ready
  'phone_number_id', null,
  'business_number', null))
on conflict (key) do nothing;

update public.settings set value = value || jsonb_build_object('leads', true, 'equipment', true, 'feedback', true)
where key = 'features';

insert into public.lookups (list, value, label, sort) values
('expense_category', 'shop_stock', 'Shop stock', 11),
('product_category', 'supplements', 'Supplements', 1), ('product_category', 'drinks', 'Drinks and shakes', 2),
('product_category', 'merchandise', 'Merchandise', 3), ('product_category', 'accessories', 'Accessories', 4),
('equipment_category', 'cardio', 'Cardio', 1), ('equipment_category', 'strength', 'Strength machine', 2),
('equipment_category', 'free_weights', 'Free weights', 3), ('equipment_category', 'other', 'Other', 99),
('feedback_category', 'equipment', 'Equipment', 1), ('feedback_category', 'cleanliness', 'Cleanliness', 2),
('feedback_category', 'staff', 'Staff and trainers', 3), ('feedback_category', 'timing', 'Timings and crowd', 4),
('feedback_category', 'other', 'Other', 99),
('lead_lost_reason', 'price', 'Price too high', 1), ('lead_lost_reason', 'distance', 'Too far', 2),
('lead_lost_reason', 'joined_other', 'Joined another gym', 3), ('lead_lost_reason', 'no_response', 'No response', 4),
('lead_lost_reason', 'other', 'Other', 99),
('refund_reason', 'cancelled', 'Membership cancelled', 1), ('refund_reason', 'overcharged', 'Charged too much', 2),
('refund_reason', 'medical', 'Medical', 3), ('refund_reason', 'other', 'Other', 99)
on conflict do nothing;

-- has_perm, or a trusted server-side caller (cron, SQL editor, service key).
create or replace function app.can(p_perm text) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.has_perm(p_perm) or app.is_trusted()
$$;

-- The signed-in member's own record, if any.
create or replace function app.my_member_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.members where user_id = auth.uid() and deleted_at is null limit 1
$$;

-- ---------------------------------------------------------------------------
-- Walk-in shop customers have no member record
-- ---------------------------------------------------------------------------
alter table public.invoices alter column member_id drop not null;
alter table public.payments alter column member_id drop not null;
alter table public.invoices add column customer_name text;
alter table public.invoices add column customer_phone text;

-- ---------------------------------------------------------------------------
-- Refunds and credit notes (FR-PAY-05)
-- ---------------------------------------------------------------------------
alter table public.invoices add column refunded_paise bigint not null default 0;
alter table public.invoices add constraint invoices_refund_le_paid check (refunded_paise >= 0 and refunded_paise <= paid_paise);

create table public.refunds (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null default app.default_branch() references public.branches(id),
  number text not null unique default app.next_number('credit_note'),
  invoice_id uuid not null references public.invoices(id),
  member_id uuid references public.members(id),
  refunded_on date not null default app.today(),
  amount_paise bigint not null check (amount_paise > 0),
  mode text not null,
  account_id uuid references public.accounts(id),
  reference text,
  reason text not null,
  plan_cancelled boolean not null default false,
  by_staff uuid references public.staff(id),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
create index refunds_on on public.refunds (refunded_on);
create index refunds_invoice on public.refunds (invoice_id);
create trigger audit_refunds after insert or update or delete on public.refunds for each row execute function app.audit();

create or replace function public.refund_invoice(
  p_invoice uuid, p_amount_paise bigint, p_mode text, p_reason text,
  p_cancel_plan boolean default false, p_reference text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_inv public.invoices;
  v_id uuid;
  v_number text;
  v_account uuid;
begin
  perform app.require('sales.cancel');
  if coalesce(trim(p_reason), '') = '' then raise exception 'A reason is required'; end if;
  select * into v_inv from public.invoices where id = p_invoice for update;
  if v_inv.id is null then raise exception 'Invoice not found'; end if;
  if p_amount_paise is null or p_amount_paise < 0 then raise exception 'Refund amount cannot be negative'; end if;
  if p_amount_paise > v_inv.paid_paise - v_inv.refunded_paise then
    raise exception 'Only ₹% was paid on this invoice and can be refunded', app.rupees_text(v_inv.paid_paise - v_inv.refunded_paise);
  end if;
  if p_amount_paise = 0 and not p_cancel_plan then raise exception 'Enter the amount to refund'; end if;
  if not exists (select 1 from public.lookups where list = 'payment_mode' and value = p_mode and active) then
    raise exception 'Unknown payment mode %', p_mode;
  end if;

  if p_amount_paise > 0 then
    select id into v_account from public.accounts
    where active and kind = case p_mode when 'cash' then 'cash' when 'upi' then 'upi' else 'bank' end
    order by name limit 1;
    insert into public.refunds (invoice_id, member_id, amount_paise, mode, account_id, reference, reason, plan_cancelled, by_staff)
    values (p_invoice, v_inv.member_id, p_amount_paise, p_mode, v_account, p_reference, p_reason, p_cancel_plan, app.staff_id())
    returning id, number into v_id, v_number;
    update public.invoices set refunded_paise = refunded_paise + p_amount_paise where id = p_invoice;
  end if;

  if p_cancel_plan then
    update public.subscriptions set status = 'cancelled', cancelled_at = now(), cancel_reason = p_reason
    where invoice_id = p_invoice and status = 'active';
    -- Nothing more is owed on a cancelled sale.
    update public.invoices set status = 'cancelled', cancelled_at = now(), cancel_reason = p_reason where id = p_invoice;
  end if;
  return jsonb_build_object('refund_id', v_id, 'number', v_number);
end $$;

-- Settlement and profit count money in minus money refunded.
create or replace function app.refunds_paise(p_start date, p_end date) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(amount_paise), 0)::bigint from public.refunds where refunded_on between p_start and p_end
$$;

create or replace function public.run_settlement(p_month date) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_start date := date_trunc('month', p_month)::date;
  v_end date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
  v_rev bigint;
  v_refunds bigint;
  v_exp bigint;
  v_net bigint;
  v_id uuid;
  v_total_share numeric;
  v_by_mode jsonb;
  v_by_cat jsonb;
begin
  perform app.require('stakeholders.write');
  if exists (select 1 from public.settlements where period_start = v_start and status = 'approved') then
    raise exception 'The settlement for % is already approved', to_char(v_start, 'Mon YYYY');
  end if;
  select coalesce(sum(share_percent), 0) into v_total_share from public.stakeholder_shares
  where effective_from <= v_start and (effective_to is null or effective_to >= v_start);
  if v_total_share <> 100 then
    raise exception 'Partner shares on % total % percent, not 100', v_start, v_total_share;
  end if;

  select coalesce(sum(amount_paise), 0) into v_rev from public.payments where paid_on between v_start and v_end;
  v_refunds := app.refunds_paise(v_start, v_end);
  v_rev := v_rev - v_refunds;
  select coalesce(sum(amount_paise), 0) into v_exp from app.month_expense_paise(v_start, v_end);
  v_net := v_rev - v_exp;
  select coalesce(jsonb_object_agg(mode, amt), '{}') into v_by_mode from (
    select mode, sum(amt) amt from (
      select mode, amount_paise amt from public.payments where paid_on between v_start and v_end
      union all
      select mode, -amount_paise from public.refunds where refunded_on between v_start and v_end) x
    group by mode) t;
  select coalesce(jsonb_object_agg(category, amount_paise), '{}') into v_by_cat
  from app.month_expense_paise(v_start, v_end) where amount_paise <> 0;

  delete from public.settlements where period_start = v_start;
  insert into public.settlements (period_start, period_end, revenue_paise, expenses_paise, net_profit_paise, breakdown)
  values (v_start, v_end, v_rev, v_exp, v_net, jsonb_build_object('revenue_by_mode', v_by_mode,
    'expenses_by_category', v_by_cat, 'refunds_paise', v_refunds))
  returning id into v_id;

  insert into public.settlement_lines (settlement_id, stakeholder_id, share_percent, profit_share_paise,
    paid_personally_paise, drawings_paise, payable_paise)
  select v_id, sh.stakeholder_id, sh.share_percent, ps.profit_share, pp.paid, dr.drawn,
         ps.profit_share + pp.paid - dr.drawn
  from public.stakeholder_shares sh
  cross join lateral (select round(v_net * sh.share_percent / 100.0)::bigint as profit_share) ps
  cross join lateral (
    select coalesce(sum(e.amount_paise), 0)::bigint as paid from public.expenses e
    where e.paid_by_stakeholder = sh.stakeholder_id and e.status = 'approved' and e.spent_on between v_start and v_end) pp
  cross join lateral (
    select coalesce(sum(c.amount_paise), 0)::bigint as drawn from public.capital_entries c
    where c.stakeholder_id = sh.stakeholder_id and c.kind = 'drawing' and c.entry_on between v_start and v_end) dr
  where sh.effective_from <= v_start and (sh.effective_to is null or sh.effective_to >= v_start);

  return v_id;
end $$;

create or replace function public.profit_and_loss(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_rev jsonb; v_exp jsonb; v_rev_total bigint; v_exp_total bigint; v_refunds bigint;
begin
  perform app.require('finance.read');
  select coalesce(jsonb_object_agg(kind, amt), '{}'), coalesce(sum(amt), 0) into v_rev, v_rev_total from (
    select coalesce(l.kind, 'other') as kind,
           sum(round(p.amount_paise::numeric * l.amount_paise / nullif(i.total_paise, 0)))::bigint as amt
    from public.payments p join public.invoices i on i.id = p.invoice_id
    join public.invoice_lines l on l.invoice_id = i.id
    where p.paid_on between p_from and p_to group by 1) t;
  v_refunds := app.refunds_paise(p_from, p_to);
  if v_refunds > 0 then
    v_rev := v_rev || jsonb_build_object('refunds', -v_refunds);
    v_rev_total := v_rev_total - v_refunds;
  end if;
  select coalesce(jsonb_object_agg(category, amount_paise), '{}'), coalesce(sum(amount_paise), 0)
  into v_exp, v_exp_total from (
    select e.category, sum(e.amount_paise)::bigint as amount_paise from public.expenses e
    where e.status = 'approved' and e.spent_on between p_from and p_to and not (e.is_capital and e.depreciation_months is not null)
    group by 1) t;
  return jsonb_build_object('from', p_from, 'to', p_to, 'revenue', v_rev, 'revenue_total_paise', v_rev_total,
    'expenses', v_exp, 'expenses_total_paise', v_exp_total, 'net_paise', v_rev_total - v_exp_total);
end $$;

-- ---------------------------------------------------------------------------
-- Check-in with a recorded time. The desk can check members in while offline
-- and sync later (NFR-REL-04); members can scan the gym's QR (FR-ATT-01, P2).
-- ---------------------------------------------------------------------------
alter table public.attendance add column synced_at timestamptz;
alter table public.attendance drop constraint attendance_method_check;
alter table public.attendance add constraint attendance_method_check check (method in ('qr', 'manual', 'app', 'offline'));

create or replace function app.check_in_core(p_member uuid, p_method text, p_override boolean, p_at timestamptz)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_m public.member_overview;
  v_plan public.plans;
  v_at timestamptz := coalesce(p_at, now());
  v_day date := (v_at at time zone 'Asia/Kolkata')::date;
  v_time time := (v_at at time zone 'Asia/Kolkata')::time;
  v_cfg jsonb := coalesce(app.setting('membership'), '{}');
  v_reason text;
  v_today_visits int;
  v_overdue bigint;
  v_member jsonb;
  v_paid_until date;
  v_frozen boolean;
  v_can_override boolean := app.has_perm('attendance.override');
begin
  select * into v_m from public.member_overview where id = p_member;
  if v_m.id is null then
    return jsonb_build_object('ok', false, 'reason', 'No member found for this code');
  end if;
  v_member := jsonb_build_object('id', v_m.id, 'name', v_m.name, 'code', v_m.code, 'status', v_m.status,
    'plan', v_m.current_plan_name, 'paid_until', v_m.paid_until, 'due_paise', v_m.due_paise, 'photo_path', v_m.photo_path);

  if exists (select 1 from public.attendance where member_id = v_m.id
             and checked_in_at between v_at - interval '30 minutes' and v_at + interval '30 minutes') then
    return jsonb_build_object('ok', true, 'already', true, 'member', v_member);
  end if;

  if p_at is null or v_day = app.today() then
    -- Today: use the live status.
    if v_m.status in ('suspended', 'left') then v_reason := 'Membership is ' || v_m.status;
    elsif v_m.status = 'frozen' then v_reason := 'Plan is frozen today';
    elsif v_m.status = 'upcoming' then v_reason := 'Plan starts later';
    elsif v_m.status not in ('active', 'expiring') then v_reason := 'No active plan (' || v_m.status || ')';
    end if;
    select * into v_plan from public.plans where id = v_m.current_plan_id;
  else
    -- An offline check-in from an earlier day: was a plan running that day?
    select p.* into v_plan from public.subscriptions s join public.plans p on p.id = s.plan_id
    where s.member_id = v_m.id and s.status = 'active' and p.kind = 'membership'
      and v_day between s.start_date and s.end_date
    order by s.end_date desc limit 1;
    select exists (select 1 from public.subscription_freezes f join public.subscriptions s on s.id = f.subscription_id
                   where s.member_id = v_m.id and v_day between f.from_date and f.from_date + f.days - 1) into v_frozen;
    if v_m.flag is not null then v_reason := 'Membership is ' || v_m.flag;
    elsif v_plan.id is null then v_reason := 'No active plan on ' || to_char(v_day, 'DD-MM-YYYY');
    elsif v_frozen then v_reason := 'Plan was frozen on ' || to_char(v_day, 'DD-MM-YYYY');
    end if;
  end if;

  if v_reason is null and v_plan.slot_start is not null
     and not (v_time between v_plan.slot_start and coalesce(v_plan.slot_end, '23:59'::time)) then
    v_reason := 'Plan allows ' || to_char(v_plan.slot_start, 'HH24:MI') || ' to ' || to_char(v_plan.slot_end, 'HH24:MI') || ' only';
  end if;
  if v_reason is null and v_plan.visits_per_day is not null then
    select count(*) into v_today_visits from public.attendance
    where member_id = v_m.id and (checked_in_at at time zone 'Asia/Kolkata')::date = v_day;
    if v_today_visits >= v_plan.visits_per_day then v_reason := 'Daily visit limit reached'; end if;
  end if;
  if v_reason is null and coalesce((v_cfg ->> 'block_checkin_on_dues')::boolean, true) then
    select coalesce(sum(total_paise - paid_paise), 0) into v_overdue from public.invoices
    where member_id = v_m.id and status in ('issued', 'partial')
      and issued_on < v_day - coalesce((v_cfg ->> 'grace_days_for_dues')::int, 7);
    if v_overdue > 0 then v_reason := 'Dues of ₹' || app.rupees_text(v_overdue) || ' are overdue'; end if;
  end if;

  if v_reason is not null and not (p_override and v_can_override) then
    return jsonb_build_object('ok', false, 'reason', v_reason, 'member', v_member, 'can_override', v_can_override);
  end if;

  insert into public.attendance (member_id, checked_in_at, method, overridden, by_staff, synced_at)
  values (v_m.id, v_at, coalesce(p_method, 'manual'), v_reason is not null, app.staff_id(),
          case when p_at is not null then now() end);
  return jsonb_build_object('ok', true, 'member', v_member, 'overridden', v_reason is not null, 'reason', v_reason);
end $$;

drop function public.check_in(text, uuid, text, boolean);
create or replace function public.check_in(
  p_code text default null, p_member uuid default null, p_method text default 'manual',
  p_override boolean default false, p_at timestamptz default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_max int := coalesce((app.setting('checkin') ->> 'offline_max_days')::int, 3);
begin
  perform app.require('attendance.write');
  if p_at is not null and (p_at > now() + interval '5 minutes' or p_at < now() - make_interval(days => v_max)) then
    raise exception 'Check-in time must be within the last % days', v_max;
  end if;
  select id into v_id from public.members
  where deleted_at is null and ((p_member is not null and id = p_member) or (p_code is not null and upper(code) = upper(trim(p_code))))
  limit 1;
  if v_id is null then
    return jsonb_build_object('ok', false, 'reason', 'No member found for this code');
  end if;
  return app.check_in_core(v_id, p_method, p_override, p_at);
end $$;

-- A member checks themselves in by scanning the QR code shown at the gym.
create or replace function public.self_check_in(p_token text, p_lat numeric default null, p_lng numeric default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_cfg jsonb := coalesce(app.setting('checkin'), '{}');
  v_member uuid := app.my_member_id();
  v_dist numeric;
begin
  if v_member is null then raise exception 'Only members can check themselves in' using errcode = '42501'; end if;
  if not coalesce((v_cfg ->> 'self_checkin')::boolean, false) then
    return jsonb_build_object('ok', false, 'reason', 'Self check-in is switched off. Please check in at the front desk.');
  end if;
  if p_token is distinct from v_cfg ->> 'gym_qr_token' then
    return jsonb_build_object('ok', false, 'reason', 'This is not the gym''s check-in code.');
  end if;
  if nullif(v_cfg ->> 'latitude', '') is not null and nullif(v_cfg ->> 'longitude', '') is not null then
    if p_lat is null or p_lng is null then
      return jsonb_build_object('ok', false, 'reason', 'Allow location access so we can see you are at the gym.');
    end if;
    -- Equirectangular distance is accurate to a few metres at this scale.
    v_dist := 6371000 * sqrt(
      power(radians(p_lng - (v_cfg ->> 'longitude')::numeric) * cos(radians(((v_cfg ->> 'latitude')::numeric + p_lat) / 2)), 2)
      + power(radians(p_lat - (v_cfg ->> 'latitude')::numeric), 2));
    if v_dist > coalesce((v_cfg ->> 'radius_m')::numeric, 150) then
      return jsonb_build_object('ok', false, 'reason', 'You seem to be ' || round(v_dist) || ' m from the gym. Check in when you arrive.');
    end if;
  end if;
  return app.check_in_core(v_member, 'app', false, null);
end $$;

-- ---------------------------------------------------------------------------
-- Bulk member import (FR-MEM-09). Rows are JSON objects with the column names
-- below; p_dry_run checks everything and saves nothing.
--   name, phone, email, gender, dob, category, source, notes,
--   plan (plan name), start_date, end_date, amount_paid, balance_due
-- ---------------------------------------------------------------------------
create or replace function public.import_members(p_rows jsonb, p_dry_run boolean default true)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_row jsonb;
  v_i int := 0;
  v_errors jsonb := '[]'::jsonb;
  v_created int := 0;
  v_subs int := 0;
  v_member uuid;
  v_plan public.plans;
  v_phone text;
  v_start date;
  v_end date;
  v_due bigint;
  v_inv uuid;
  v_result jsonb;
  v_detail text;
begin
  perform app.require('members.import');
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'Rows must be a list'; end if;
  if jsonb_array_length(p_rows) > 2000 then raise exception 'Import at most 2000 rows at a time'; end if;

  begin
    for v_row in select * from jsonb_array_elements(p_rows) loop
      v_i := v_i + 1;
      begin
        v_phone := regexp_replace(coalesce(v_row ->> 'phone', ''), '[^0-9+]', '', 'g');
        if v_phone ~ '^\+?91[0-9]{10}$' then v_phone := right(v_phone, 10); end if;
        if coalesce(trim(v_row ->> 'name'), '') = '' then raise exception 'Name is missing'; end if;
        if v_phone !~ '^[0-9]{10}$' then raise exception 'Phone "%" is not a 10 digit number', v_row ->> 'phone'; end if;
        if exists (select 1 from public.members where phone = v_phone and deleted_at is null) then
          raise exception 'Phone % is already a member', v_phone;
        end if;
        insert into public.members (name, phone, email, gender, dob, category, source, notes)
        values (trim(v_row ->> 'name'), v_phone, nullif(trim(v_row ->> 'email'), ''),
          case lower(left(coalesce(v_row ->> 'gender', ''), 1)) when 'm' then 'male' when 'f' then 'female' when 'o' then 'other' end,
          nullif(v_row ->> 'dob', '')::date,
          coalesce((select value from public.lookups where list = 'member_category'
                    and (lower(value) = lower(v_row ->> 'category') or lower(label) = lower(v_row ->> 'category'))), 'general'),
          nullif(v_row ->> 'source', ''), nullif(v_row ->> 'notes', ''))
        returning id into v_member;
        v_created := v_created + 1;

        if coalesce(v_row ->> 'plan', '') <> '' then
          select * into v_plan from public.plans where lower(name) = lower(trim(v_row ->> 'plan')) limit 1;
          if v_plan.id is null then raise exception 'No plan named "%"', v_row ->> 'plan'; end if;
          v_end := nullif(v_row ->> 'end_date', '')::date;
          if v_end is null then raise exception 'End date is missing for the plan'; end if;
          v_start := coalesce(nullif(v_row ->> 'start_date', '')::date,
            case when v_plan.duration_months is not null then (v_end - make_interval(months => v_plan.duration_months))::date + 1
                 else v_end - v_plan.duration_days + 1 end);
          if v_end < v_start then raise exception 'End date is before the start date'; end if;
          -- Money paid before the portal is history, not this month's revenue: no invoice for it.
          insert into public.subscriptions (member_id, plan_id, start_date, end_date, original_end_date, price_paise, sessions_total)
          values (v_member, v_plan.id, v_start, v_end, v_end,
                  coalesce(round(nullif(v_row ->> 'amount_paid', '')::numeric * 100)::bigint, 0), v_plan.pt_sessions);
          v_subs := v_subs + 1;
        end if;

        v_due := coalesce(round(nullif(v_row ->> 'balance_due', '')::numeric * 100)::bigint, 0);
        if v_due < 0 then raise exception 'Balance due cannot be negative'; end if;
        if v_due > 0 then
          insert into public.invoices (number, member_id, subtotal_paise, taxable_paise, total_paise, notes)
          values (app.next_number('invoice'), v_member, v_due, v_due, v_due, 'Opening balance from earlier records')
          returning id into v_inv;
          insert into public.invoice_lines (invoice_id, kind, description, unit_paise, amount_paise)
          values (v_inv, 'other', 'Opening balance', v_due, v_due);
        end if;
      exception when others then
        v_errors := v_errors || jsonb_build_object('row', v_i, 'name', v_row ->> 'name', 'error', sqlerrm);
      end;
    end loop;
    v_result := jsonb_build_object('rows', v_i, 'members', v_created, 'plans', v_subs,
      'errors', v_errors, 'saved', not p_dry_run);
    if p_dry_run then
      raise exception using errcode = 'P0001', message = 'dry-run', detail = v_result::text;
    end if;
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'dry-run' then raise; end if;
    -- Raising undid every row of the dry run, member codes included.
    get stacked diagnostics v_detail = pg_exception_detail;
    v_result := v_detail::jsonb;
  end;
  return v_result;
end $$;
