-- Pricing engine and sales functions. These are the only way to write
-- invoices, subscriptions and payments.

-- Round half away from zero to whole paise.
create or replace function app.pct(p_amount bigint, p_percent numeric) returns bigint
language sql immutable set search_path = '' as $$
  select round(p_amount * p_percent / 100.0)::bigint
$$;

-- ---------------------------------------------------------------------------
-- price_quote: the breakdown shown at the counter before saving (FR-PRC-08)
-- ---------------------------------------------------------------------------
create or replace function public.price_quote(
  p_member uuid,
  p_plan uuid,
  p_start date default null,
  p_coupon text default null,
  p_manual_discount_paise bigint default 0,
  p_include_admission boolean default null
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_today date := app.today();
  v_plan public.plans;
  v_member public.members;
  v_role public.roles;
  v_member_cfg jsonb := coalesce(app.setting('membership'), '{}');
  v_tax jsonb := coalesce(app.setting('tax'), '{}');
  v_paid_until date;
  v_is_new boolean;
  v_start date;
  v_end date;
  v_price bigint;
  v_adm bigint := 0;
  v_plan_rem bigint;
  v_adm_rem bigint;
  v_coupon text := nullif(upper(trim(coalesce(p_coupon, ''))), '');
  v_coupon_ok boolean;
  v_rule public.discount_rules;
  v_blocked boolean := false;
  v_applied int := 0;
  v_discounts jsonb := '[]'::jsonb;
  v_on_plan bigint;
  v_on_adm bigint;
  v_cut bigint;
  v_rule_disc_plan bigint := 0;
  v_rule_disc_adm bigint := 0;
  v_manual bigint := greatest(coalesce(p_manual_discount_paise, 0), 0);
  v_manual_plan bigint;
  v_manual_adm bigint;
  v_needs_approval boolean := false;
  v_allowed bigint;
  v_net bigint;
  v_rate numeric;
  v_taxable bigint;
  v_tax_amt bigint;
  v_total bigint;
  v_round bigint := 0;
  v_lines jsonb;
  v_coupon_used boolean := false;
begin
  perform app.require('sales.create');

  select * into v_plan from public.plans where id = p_plan;
  if v_plan.id is null or not v_plan.active then
    raise exception 'Plan not found or archived';
  end if;
  if p_member is not null then
    select * into v_member from public.members where id = p_member and deleted_at is null;
    if v_member.id is null then raise exception 'Member not found'; end if;
    if v_plan.gender is not null and v_member.gender is distinct from v_plan.gender then
      raise exception 'This plan is only for % members', v_plan.gender;
    end if;
  end if;

  v_paid_until := case when p_member is null then null else app.member_paid_until(p_member) end;
  v_is_new := p_member is null or not exists (
    select 1 from public.subscriptions s join public.plans p on p.id = s.plan_id
    where s.member_id = p_member and p.kind = 'membership' and s.status = 'active');

  -- Start date: renewals start the day after the current plan ends (FR-SUB-02).
  v_start := coalesce(p_start,
    case when v_plan.kind = 'membership' and v_paid_until >= v_today
              and coalesce(v_member_cfg ->> 'renewal_start', 'after_expiry') = 'after_expiry'
         then v_paid_until + 1 else v_today end);
  v_end := app.plan_end_date(v_plan, v_start);

  v_price := app.plan_price(v_plan.id, v_start);
  if v_price is null then raise exception 'Plan % has no price for %', v_plan.name, v_start; end if;
  if coalesce(p_include_admission, v_is_new) and v_plan.kind = 'membership' then
    v_adm := v_plan.admission_fee_paise;
  end if;
  v_plan_rem := v_price;
  v_adm_rem := v_adm;

  -- Discount rules, in priority order (FR-PRC-04/05)
  for v_rule in
    select * from public.discount_rules r
    where r.active
      and (r.valid_from is null or r.valid_from <= v_today)
      and (r.valid_to is null or r.valid_to >= v_today)
      and (r.plan_ids is null or v_plan.id = any (r.plan_ids))
      and (r.plan_categories is null or v_plan.category = any (r.plan_categories))
      and (r.member_categories is null or v_member.category = any (r.member_categories))
      and (r.customer_type = 'any' or (r.customer_type = 'new') = v_is_new)
      and (r.early_renewal_days is null or (v_paid_until is not null and v_paid_until >= v_today
           and v_paid_until - v_today <= r.early_renewal_days))
      and (r.min_duration_days is null or (v_end - v_start + 1) >= r.min_duration_days)
      and (r.usage_limit_total is null
           or (select count(*) from public.applied_discounts a where a.rule_id = r.id) < r.usage_limit_total)
      and (r.usage_limit_per_member is null or p_member is null
           or (select count(*) from public.applied_discounts a where a.rule_id = r.id and a.member_id = p_member) < r.usage_limit_per_member)
    order by r.priority, r.created_at
  loop
    v_coupon_ok := false;
    if v_rule.requires_coupon then
      select true into v_coupon_ok from public.coupons c
      where c.rule_id = v_rule.id and c.code = v_coupon and c.active
        and (c.valid_to is null or c.valid_to >= v_today)
        and (c.usage_limit is null or c.used_count < c.usage_limit);
      if not coalesce(v_coupon_ok, false) then continue; end if;
    end if;

    if v_blocked or (v_applied > 0 and not v_rule.stackable) then continue; end if;

    v_on_plan := 0; v_on_adm := 0;
    if 'plan' = any (v_rule.applies_to) then
      v_on_plan := case when v_rule.kind = 'percent' then app.pct(v_plan_rem, v_rule.value)
                        else least(round(v_rule.value * 100)::bigint, v_plan_rem) end;
    end if;
    if 'admission' = any (v_rule.applies_to) then
      v_on_adm := case when v_rule.kind = 'percent' then app.pct(v_adm_rem, v_rule.value)
                       else least(round(v_rule.value * 100)::bigint - v_on_plan, v_adm_rem) end;
      v_on_adm := greatest(v_on_adm, 0);
    end if;
    if v_rule.max_cap_paise is not null and v_on_plan + v_on_adm > v_rule.max_cap_paise then
      v_cut := v_on_plan + v_on_adm - v_rule.max_cap_paise;
      v_on_adm := v_on_adm - least(v_cut, v_on_adm);
      v_on_plan := v_rule.max_cap_paise - v_on_adm;
    end if;
    if v_on_plan + v_on_adm <= 0 then continue; end if;

    v_plan_rem := v_plan_rem - v_on_plan;
    v_adm_rem := v_adm_rem - v_on_adm;
    v_rule_disc_plan := v_rule_disc_plan + v_on_plan;
    v_rule_disc_adm := v_rule_disc_adm + v_on_adm;
    v_applied := v_applied + 1;
    if v_rule.requires_coupon then v_coupon_used := true; end if;
    if not v_rule.stackable then v_blocked := true; end if;
    v_discounts := v_discounts || jsonb_build_object(
      'rule_id', v_rule.id, 'name', v_rule.name,
      'kind', v_rule.kind, 'value', v_rule.value,
      'coupon_code', case when v_rule.requires_coupon then v_coupon end,
      'amount_paise', v_on_plan + v_on_adm);
  end loop;

  -- Manual counter discount, limited per role (FR-PRC-06)
  v_manual := least(v_manual, v_plan_rem + v_adm_rem);
  if v_manual > 0 then
    select r.* into v_role from public.roles r where r.key = app.staff_role();
    v_allowed := greatest(app.pct(v_price + v_adm, coalesce(v_role.discount_max_percent, 0)),
                          coalesce(v_role.discount_max_paise, 0));
    v_needs_approval := v_manual > v_allowed;
  end if;
  v_manual_plan := least(v_manual, v_plan_rem);
  v_manual_adm := v_manual - v_manual_plan;
  v_plan_rem := v_plan_rem - v_manual_plan;
  v_adm_rem := v_adm_rem - v_manual_adm;

  -- Tax (FR-PRC-07)
  v_net := v_plan_rem + v_adm_rem;
  if coalesce((v_tax ->> 'gst_enabled')::boolean, false) then
    v_rate := coalesce((v_tax ->> 'rate_percent')::numeric, 18);
    if coalesce((v_tax ->> 'inclusive')::boolean, true) then
      v_taxable := round(v_net * 100.0 / (100 + v_rate))::bigint;
      v_tax_amt := v_net - v_taxable;
      v_total := v_net;
    else
      v_taxable := v_net;
      v_tax_amt := app.pct(v_net, v_rate);
      v_total := v_net + v_tax_amt;
    end if;
  else
    v_rate := 0; v_taxable := v_net; v_tax_amt := 0; v_total := v_net;
  end if;
  if coalesce((v_tax ->> 'round_to_rupee')::boolean, true) then
    v_round := round(v_total / 100.0)::bigint * 100 - v_total;
    v_total := v_total + v_round;
  end if;

  v_lines := jsonb_build_array(jsonb_build_object(
    'kind', case v_plan.kind when 'membership' then 'plan' when 'pt' then 'pt' else 'addon' end,
    'plan_id', v_plan.id,
    'description', v_plan.name || ' (' || to_char(v_start, 'DD-MM-YYYY') || ' to ' || to_char(v_end, 'DD-MM-YYYY') || ')',
    'unit_paise', v_price,
    'discount_paise', v_rule_disc_plan + v_manual_plan,
    'amount_paise', v_plan_rem));
  if v_adm > 0 then
    v_lines := v_lines || jsonb_build_object(
      'kind', 'admission', 'plan_id', null, 'description', 'Admission fee',
      'unit_paise', v_adm, 'discount_paise', v_rule_disc_adm + v_manual_adm, 'amount_paise', v_adm_rem);
  end if;

  return jsonb_build_object(
    'plan_id', v_plan.id, 'plan_name', v_plan.name, 'plan_kind', v_plan.kind,
    'member_id', p_member, 'is_new', v_is_new,
    'start_date', v_start, 'end_date', v_end,
    'lines', v_lines,
    'discounts', v_discounts,
    'coupon_code', v_coupon, 'coupon_applied', v_coupon_used,
    'manual_discount_paise', v_manual,
    'needs_approval', v_needs_approval,
    'subtotal_paise', v_price + v_adm,
    'discount_paise', v_rule_disc_plan + v_rule_disc_adm + v_manual,
    'taxable_paise', v_taxable,
    'tax_rate', v_rate,
    'tax_paise', v_tax_amt,
    'round_off_paise', v_round,
    'total_paise', v_total);
end $$;

-- ---------------------------------------------------------------------------
-- Payments
-- ---------------------------------------------------------------------------
create or replace function app.add_payment(p_invoice uuid, p_amount bigint, p_mode text, p_reference text, p_account uuid, p_paid_on date)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_inv public.invoices;
  v_id uuid;
  v_account uuid := p_account;
begin
  select * into v_inv from public.invoices where id = p_invoice for update;
  if v_inv.id is null then raise exception 'Invoice not found'; end if;
  if v_inv.status = 'cancelled' then raise exception 'Invoice is cancelled'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Payment amount must be more than zero'; end if;
  if v_inv.paid_paise + p_amount > v_inv.total_paise then
    raise exception 'Payment of % paise is more than the % paise due', p_amount, v_inv.total_paise - v_inv.paid_paise;
  end if;
  if not exists (select 1 from public.lookups where list = 'payment_mode' and value = p_mode and active) then
    raise exception 'Unknown payment mode %', p_mode;
  end if;
  if v_account is null then
    select id into v_account from public.accounts
    where active and kind = case p_mode when 'cash' then 'cash' when 'upi' then 'upi' else 'bank' end
    order by name limit 1;
  end if;
  insert into public.payments (invoice_id, member_id, paid_on, amount_paise, mode, account_id, reference, collected_by)
  values (p_invoice, v_inv.member_id, coalesce(p_paid_on, app.today()), p_amount, p_mode, v_account, p_reference, app.staff_id())
  returning id into v_id;
  update public.invoices
  set paid_paise = paid_paise + p_amount,
      status = case when paid_paise + p_amount >= total_paise then 'paid' else 'partial' end
  where id = p_invoice;
  return v_id;
end $$;

create or replace function public.record_payment(
  p_invoice uuid, p_amount_paise bigint, p_mode text,
  p_reference text default null, p_account uuid default null, p_paid_on date default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require('payments.create');
  if p_paid_on is not null and p_paid_on <> app.today() then
    perform app.require('payments.read');   -- back-dating is for managers and accountants
  end if;
  return app.add_payment(p_invoice, p_amount_paise, p_mode, p_reference, p_account, p_paid_on);
end $$;

-- ---------------------------------------------------------------------------
-- sell_subscription: new joins, renewals, add-ons and PT packs (FR-SUB-01/02)
-- p_payments: [{"mode":"cash","amount_paise":120000,"reference":null}, ...]
-- ---------------------------------------------------------------------------
create or replace function public.sell_subscription(
  p_member uuid,
  p_plan uuid,
  p_start date default null,
  p_coupon text default null,
  p_manual_discount_paise bigint default 0,
  p_include_admission boolean default null,
  p_trainer uuid default null,
  p_payments jsonb default '[]'::jsonb,
  p_notes text default null,
  p_idempotency_key text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_existing public.invoices;
  v_q jsonb;
  v_inv uuid;
  v_sub uuid;
  v_number text;
  v_line jsonb;
  v_d jsonb;
  v_p jsonb;
  v_plan public.plans;
  v_staff uuid := app.staff_id();
begin
  perform app.require('sales.create');
  if p_member is null then raise exception 'Choose a member first'; end if;

  if p_idempotency_key is not null then
    select * into v_existing from public.invoices where idempotency_key = p_idempotency_key;
    if v_existing.id is not null then
      return jsonb_build_object('invoice_id', v_existing.id, 'number', v_existing.number,
        'subscription_id', (select id from public.subscriptions where invoice_id = v_existing.id limit 1),
        'repeated', true);
    end if;
  end if;

  v_q := public.price_quote(p_member, p_plan, p_start, p_coupon, p_manual_discount_paise, p_include_admission);
  if (v_q ->> 'needs_approval')::boolean and not app.has_perm('discount.override') then
    raise exception 'This discount is above your limit and needs a manager''s approval' using errcode = '42501';
  end if;
  if p_coupon is not null and length(trim(p_coupon)) > 0 and not (v_q ->> 'coupon_applied')::boolean then
    raise exception 'Coupon % is not valid for this sale', upper(p_coupon);
  end if;
  select * into v_plan from public.plans where id = p_plan;

  v_number := app.next_number('invoice');
  insert into public.invoices (number, member_id, subtotal_paise, discount_paise, taxable_paise, tax_paise,
    round_off_paise, total_paise, tax_snapshot, sold_by, notes, idempotency_key)
  values (v_number, p_member, (v_q ->> 'subtotal_paise')::bigint, (v_q ->> 'discount_paise')::bigint,
    (v_q ->> 'taxable_paise')::bigint, (v_q ->> 'tax_paise')::bigint, (v_q ->> 'round_off_paise')::bigint,
    (v_q ->> 'total_paise')::bigint,
    coalesce(app.setting('tax'), '{}'::jsonb) || jsonb_build_object('gstin', app.setting('business') ->> 'gstin'),
    v_staff, p_notes, p_idempotency_key)
  returning id into v_inv;

  for v_line in select * from jsonb_array_elements(v_q -> 'lines') loop
    insert into public.invoice_lines (invoice_id, kind, plan_id, description, unit_paise, discount_paise, amount_paise)
    values (v_inv, v_line ->> 'kind', nullif(v_line ->> 'plan_id', '')::uuid, v_line ->> 'description',
      (v_line ->> 'unit_paise')::bigint, (v_line ->> 'discount_paise')::bigint, (v_line ->> 'amount_paise')::bigint);
  end loop;

  for v_d in select * from jsonb_array_elements(v_q -> 'discounts') loop
    insert into public.applied_discounts (invoice_id, member_id, rule_id, rule_snapshot, name, coupon_code, amount_paise)
    values (v_inv, p_member, (v_d ->> 'rule_id')::uuid,
      (select to_jsonb(r) from public.discount_rules r where r.id = (v_d ->> 'rule_id')::uuid),
      v_d ->> 'name', v_d ->> 'coupon_code', (v_d ->> 'amount_paise')::bigint);
    if v_d ->> 'coupon_code' is not null then
      update public.coupons set used_count = used_count + 1
      where code = v_d ->> 'coupon_code' and rule_id = (v_d ->> 'rule_id')::uuid;
    end if;
  end loop;
  if (v_q ->> 'manual_discount_paise')::bigint > 0 then
    insert into public.applied_discounts (invoice_id, member_id, name, amount_paise, manual, approved_by)
    values (v_inv, p_member, 'Counter discount', (v_q ->> 'manual_discount_paise')::bigint, true,
      case when (v_q ->> 'needs_approval')::boolean then v_staff end);
  end if;

  insert into public.subscriptions (member_id, plan_id, invoice_id, start_date, end_date, original_end_date,
    price_paise, trainer_id, sessions_total)
  values (p_member, p_plan, v_inv, (v_q ->> 'start_date')::date, (v_q ->> 'end_date')::date, (v_q ->> 'end_date')::date,
    (v_q -> 'lines' -> 0 ->> 'amount_paise')::bigint, p_trainer, v_plan.pt_sessions)
  returning id into v_sub;

  for v_p in select * from jsonb_array_elements(coalesce(p_payments, '[]'::jsonb)) loop
    if coalesce((v_p ->> 'amount_paise')::bigint, 0) > 0 then
      perform app.require('payments.create');
      perform app.add_payment(v_inv, (v_p ->> 'amount_paise')::bigint, v_p ->> 'mode', v_p ->> 'reference', null, null);
    end if;
  end loop;

  return jsonb_build_object('invoice_id', v_inv, 'number', v_number, 'subscription_id', v_sub,
    'total_paise', (v_q ->> 'total_paise')::bigint, 'start_date', v_q ->> 'start_date', 'end_date', v_q ->> 'end_date');
end $$;

-- ---------------------------------------------------------------------------
-- Freeze (FR-SUB-04) and cancel (FR-SUB-05)
-- ---------------------------------------------------------------------------
create or replace function public.freeze_subscription(p_subscription uuid, p_from date, p_days int, p_reason text default null)
returns date
language plpgsql security definer set search_path = '' as $$
declare
  v_sub public.subscriptions;
  v_plan public.plans;
  v_used_days int;
  v_used_times int;
begin
  perform app.require('members.write');
  select * into v_sub from public.subscriptions where id = p_subscription for update;
  if v_sub.id is null or v_sub.status <> 'active' then raise exception 'Active plan not found'; end if;
  select * into v_plan from public.plans where id = v_sub.plan_id;
  if p_days is null or p_days <= 0 then raise exception 'Freeze days must be more than zero'; end if;
  if p_from < v_sub.start_date or p_from > v_sub.end_date then
    raise exception 'The freeze must start within the plan dates (% to %)', v_sub.start_date, v_sub.end_date;
  end if;
  select coalesce(sum(days), 0), count(*) into v_used_days, v_used_times
  from public.subscription_freezes where subscription_id = p_subscription;
  if v_used_times + 1 > v_plan.freeze_max_times and not app.has_perm('attendance.override') then
    raise exception 'This plan allows % freeze(s) and % already used', v_plan.freeze_max_times, v_used_times;
  end if;
  if v_used_days + p_days > v_plan.freeze_max_days and not app.has_perm('attendance.override') then
    raise exception 'This plan allows % freeze days and % already used', v_plan.freeze_max_days, v_used_days;
  end if;
  if exists (select 1 from public.subscription_freezes f where f.subscription_id = p_subscription
             and daterange(f.from_date, f.from_date + f.days) && daterange(p_from, p_from + p_days)) then
    raise exception 'This freeze overlaps an existing one';
  end if;
  insert into public.subscription_freezes (subscription_id, from_date, days, reason)
  values (p_subscription, p_from, p_days, p_reason);
  update public.subscriptions set end_date = end_date + p_days where id = p_subscription;
  -- Later plans of the same member move with it so there is no overlap.
  update public.subscriptions s set start_date = s.start_date + p_days, end_date = s.end_date + p_days
  from public.plans p
  where p.id = s.plan_id and p.kind = 'membership' and s.member_id = v_sub.member_id
    and s.status = 'active' and s.id <> v_sub.id and s.start_date > v_sub.end_date;
  return v_sub.end_date + p_days;
end $$;

create or replace function public.cancel_subscription(p_subscription uuid, p_reason text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_sub public.subscriptions;
begin
  perform app.require('sales.cancel');
  if coalesce(trim(p_reason), '') = '' then raise exception 'A reason is required'; end if;
  select * into v_sub from public.subscriptions where id = p_subscription for update;
  if v_sub.id is null or v_sub.status <> 'active' then raise exception 'Active plan not found'; end if;
  update public.subscriptions set status = 'cancelled', cancelled_at = now(), cancel_reason = p_reason
  where id = p_subscription;
  -- An unpaid invoice for this plan is cancelled too; paid money is refunded separately.
  update public.invoices set status = 'cancelled', cancelled_at = now(), cancel_reason = p_reason
  where id = v_sub.invoice_id and paid_paise = 0;
end $$;

-- ---------------------------------------------------------------------------
-- Check-in (FR-ATT-01/02)
-- ---------------------------------------------------------------------------
create or replace function public.check_in(
  p_code text default null, p_member uuid default null, p_method text default 'manual', p_override boolean default false
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_m public.member_overview;
  v_plan public.plans;
  v_now time := (now() at time zone 'Asia/Kolkata')::time;
  v_cfg jsonb := coalesce(app.setting('membership'), '{}');
  v_reason text;
  v_last timestamptz;
  v_today_visits int;
  v_overdue bigint;
  v_member jsonb;
begin
  perform app.require('attendance.write');
  select * into v_m from public.member_overview
  where (p_member is not null and id = p_member) or (p_code is not null and upper(code) = upper(trim(p_code)))
  limit 1;
  if v_m.id is null then
    return jsonb_build_object('ok', false, 'reason', 'No member found for this code');
  end if;
  select * into v_plan from public.plans where id = v_m.current_plan_id;
  v_member := jsonb_build_object('id', v_m.id, 'name', v_m.name, 'code', v_m.code, 'status', v_m.status,
    'plan', v_m.current_plan_name, 'paid_until', v_m.paid_until, 'due_paise', v_m.due_paise, 'photo_path', v_m.photo_path);

  select max(checked_in_at) into v_last from public.attendance where member_id = v_m.id;
  if v_last > now() - interval '30 minutes' then
    return jsonb_build_object('ok', true, 'already', true, 'member', v_member);
  end if;

  if v_m.status in ('suspended', 'left') then v_reason := 'Membership is ' || v_m.status;
  elsif v_m.status = 'frozen' then v_reason := 'Plan is frozen today';
  elsif v_m.status = 'upcoming' then v_reason := 'Plan starts later';
  elsif v_m.status not in ('active', 'expiring') then v_reason := 'No active plan (' || v_m.status || ')';
  elsif v_plan.slot_start is not null and not (v_now between v_plan.slot_start and coalesce(v_plan.slot_end, '23:59'::time)) then
    v_reason := 'Plan allows ' || to_char(v_plan.slot_start, 'HH24:MI') || ' to ' || to_char(v_plan.slot_end, 'HH24:MI') || ' only';
  end if;
  if v_reason is null and v_plan.visits_per_day is not null then
    select count(*) into v_today_visits from public.attendance
    where member_id = v_m.id and (checked_in_at at time zone 'Asia/Kolkata')::date = app.today();
    if v_today_visits >= v_plan.visits_per_day then v_reason := 'Daily visit limit reached'; end if;
  end if;
  if v_reason is null and coalesce((v_cfg ->> 'block_checkin_on_dues')::boolean, true) then
    select coalesce(sum(total_paise - paid_paise), 0) into v_overdue from public.invoices
    where member_id = v_m.id and status in ('issued', 'partial')
      and issued_on < app.today() - coalesce((v_cfg ->> 'grace_days_for_dues')::int, 7);
    if v_overdue > 0 then v_reason := 'Dues of ₹' || (v_overdue / 100) || ' are overdue'; end if;
  end if;

  if v_reason is not null and not (p_override and app.has_perm('attendance.override')) then
    return jsonb_build_object('ok', false, 'reason', v_reason, 'member', v_member,
      'can_override', app.has_perm('attendance.override'));
  end if;

  insert into public.attendance (member_id, method, overridden, by_staff)
  values (v_m.id, coalesce(p_method, 'manual'), v_reason is not null, app.staff_id());
  return jsonb_build_object('ok', true, 'member', v_member, 'overridden', v_reason is not null, 'reason', v_reason);
end $$;
