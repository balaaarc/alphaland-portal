-- Message templates, the notification queue, reminder jobs, dashboard and
-- reports, whoami, owner bootstrap and the health check.

create table public.message_templates (
  id uuid primary key default gen_random_uuid(),
  event text not null,
  channel text not null check (channel in ('whatsapp', 'email', 'push')),
  language text not null default 'en',
  subject text,
  body text not null,
  active boolean not null default true,
  updated_at timestamptz not null default now(),
  unique (event, channel, language)
);
create trigger message_templates_updated before update on public.message_templates for each row execute function app.touch_updated_at();
create trigger audit_message_templates after insert or update or delete on public.message_templates for each row execute function app.audit();

insert into public.message_templates (event, channel, subject, body) values
('welcome', 'whatsapp', null, 'Hi {{member_name}}, welcome to {{gym_name}}! Your member code is {{member_code}}. Your {{plan}} plan runs till {{expiry_date}}. See you at the gym!'),
('welcome', 'email', 'Welcome to {{gym_name}}', 'Hi {{member_name}},\n\nWelcome to {{gym_name}}! Your member code is {{member_code}} and your {{plan}} plan runs till {{expiry_date}}.\n\nSee you at the gym!'),
('receipt', 'whatsapp', null, 'Hi {{member_name}}, we received ₹{{amount}} for invoice {{invoice_number}}. Thank you! Balance due: ₹{{due_amount}}.'),
('receipt', 'email', 'Receipt for invoice {{invoice_number}}', 'Hi {{member_name}},\n\nWe received ₹{{amount}} for invoice {{invoice_number}}. Balance due: ₹{{due_amount}}.\n\nThank you,\n{{gym_name}}'),
('renewal_reminder', 'whatsapp', null, 'Hi {{member_name}}, your {{gym_name}} {{plan}} plan ends on {{expiry_date}} ({{days_left}} days left). Renew at the front desk or pay to UPI {{upi_id}} to keep training without a break.'),
('renewal_reminder', 'email', 'Your plan ends on {{expiry_date}}', 'Hi {{member_name}},\n\nYour {{plan}} plan ends on {{expiry_date}} ({{days_left}} days left). Renew at the front desk to keep training without a break.\n\n{{gym_name}}'),
('renewal_reminder', 'push', 'Plan ends {{expiry_date}}', 'Your {{plan}} plan ends in {{days_left}} days. Tap to renew.'),
('expired', 'whatsapp', null, 'Hi {{member_name}}, your {{gym_name}} plan ended on {{expiry_date}}. We miss you! Renew this week and get back on track.'),
('expired', 'email', 'Your plan has ended', 'Hi {{member_name}},\n\nYour plan ended on {{expiry_date}}. Renew this week and get back on track.\n\n{{gym_name}}'),
('expired', 'push', 'Your plan has ended', 'Your plan ended on {{expiry_date}}. Renew to keep training.'),
('dues', 'whatsapp', null, 'Hi {{member_name}}, a balance of ₹{{due_amount}} is pending at {{gym_name}}. Please clear it at the front desk or pay to UPI {{upi_id}}. Thank you!'),
('dues', 'email', 'Pending balance of ₹{{due_amount}}', 'Hi {{member_name}},\n\nA balance of ₹{{due_amount}} is pending. Please clear it at the front desk.\n\n{{gym_name}}'),
('dues', 'push', 'Balance pending', 'A balance of ₹{{due_amount}} is pending at {{gym_name}}.'),
('birthday', 'whatsapp', null, 'Happy birthday {{member_name}}! 🎉 Wishing you a strong year ahead from all of us at {{gym_name}}.'),
('birthday', 'email', 'Happy birthday, {{member_name}}!', 'Happy birthday {{member_name}}! Wishing you a strong year ahead.\n\n{{gym_name}}'),
('birthday', 'push', 'Happy birthday!', 'Wishing you a strong year ahead from {{gym_name}}.');

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  endpoint text not null unique,
  keys jsonb not null,
  user_agent text,
  created_at timestamptz not null default now()
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  member_id uuid references public.members(id) on delete cascade,
  event text not null,
  channel text not null check (channel in ('push', 'email', 'whatsapp_manual', 'whatsapp_api')),
  to_address text,
  subject text,
  body text not null,
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed', 'done', 'skipped')),
  scheduled_for timestamptz not null default now(),
  sent_at timestamptz,
  attempts int not null default 0,
  error text,
  dedupe_key text unique,
  handled_by uuid references public.staff(id),
  created_at timestamptz not null default now()
);
create index notifications_pending on public.notifications (status, scheduled_for);
create index notifications_member on public.notifications (member_id, created_at desc);

create or replace function app.render(p_text text, p_vars jsonb) returns text
language plpgsql immutable set search_path = '' as $$
declare
  v_out text := p_text;
  v_key text;
begin
  for v_key in select jsonb_object_keys(p_vars) loop
    v_out := replace(v_out, '{{' || v_key || '}}', coalesce(p_vars ->> v_key, ''));
  end loop;
  return replace(v_out, '\n', E'\n');
end $$;

create or replace function app.rupees_text(p numeric) returns text
language sql immutable set search_path = '' as $$
  select case when p % 100 = 0 then to_char(p / 100, 'FM999999990') else to_char(p / 100.0, 'FM999999990.00') end
$$;

-- Template variables for a member.
create or replace function app.member_vars(p_member uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'member_name', split_part(m.name, ' ', 1),
    'member_full_name', m.name,
    'member_code', m.code,
    'plan', coalesce(m.current_plan_name, (select p.name from public.subscriptions s join public.plans p on p.id = s.plan_id
                                           where s.member_id = m.id and s.status = 'active' order by s.end_date desc limit 1), ''),
    'expiry_date', to_char(m.paid_until, 'DD-MM-YYYY'),
    'days_left', greatest(m.paid_until - app.today(), 0),
    'due_amount', app.rupees_text(m.due_paise),
    'gym_name', app.setting('business') ->> 'name',
    'upi_id', app.setting('business') ->> 'upi_id')
  from public.member_overview m where m.id = p_member
$$;

-- Pick the free channel first: push, then email, then a WhatsApp task for the
-- front desk (sent by hand from the gym phone with one tap).
create or replace function app.queue_member_message(p_member uuid, p_event text, p_dedupe text, p_extra jsonb default '{}'::jsonb)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_m public.members;
  v_channel text;
  v_tpl public.message_templates;
  v_vars jsonb;
  v_to text;
  v_n int;
begin
  select * into v_m from public.members where id = p_member and deleted_at is null;
  if v_m.id is null then return false; end if;
  if exists (select 1 from public.push_subscriptions where member_id = p_member) then
    v_channel := 'push';
  elsif v_m.email is not null and v_m.email <> '' then
    v_channel := 'email'; v_to := v_m.email;
  elsif v_m.whatsapp_opt_in then
    v_channel := 'whatsapp_manual'; v_to := v_m.phone;
  else
    return false;
  end if;
  select * into v_tpl from public.message_templates
  where event = p_event and active and language = 'en'
    and channel = case v_channel when 'push' then 'push' when 'email' then 'email' else 'whatsapp' end;
  if v_tpl.id is null then return false; end if;
  v_vars := app.member_vars(p_member) || p_extra;
  insert into public.notifications (member_id, event, channel, to_address, subject, body, dedupe_key)
  values (p_member, p_event, v_channel, v_to, app.render(v_tpl.subject, v_vars), app.render(v_tpl.body, v_vars), p_dedupe)
  on conflict (dedupe_key) do nothing;
  get diagnostics v_n = row_count;
  return v_n > 0;
end $$;

-- Daily job: renewal, expiry, dues and birthday messages (FR-NTF-03).
create or replace function public.queue_daily_reminders(p_date date default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_day date := coalesce(p_date, app.today());
  v_cfg jsonb := coalesce(app.setting('reminders'), '{}');
  v_renew int := 0; v_expired int := 0; v_dues int := 0; v_bday int := 0;
  v_m record;
  v_every int := coalesce((v_cfg ->> 'dues_every_days')::int, 3);
begin
  if auth.uid() is not null then perform app.require('messages.send'); end if;

  for v_m in select id, paid_until from public.member_overview
             where flag is null and paid_until - v_day in (select jsonb_array_elements_text(v_cfg -> 'renewal_days_before')::int) loop
    if app.queue_member_message(v_m.id, 'renewal_reminder', 'renewal:' || v_m.id || ':' || v_m.paid_until || ':' || (v_m.paid_until - v_day)) then
      v_renew := v_renew + 1; end if;
  end loop;

  for v_m in select id, paid_until from public.member_overview
             where flag is null and v_day - paid_until in (select jsonb_array_elements_text(v_cfg -> 'expired_days_after')::int) loop
    if app.queue_member_message(v_m.id, 'expired', 'expired:' || v_m.id || ':' || v_m.paid_until || ':' || (v_day - v_m.paid_until)) then
      v_expired := v_expired + 1; end if;
  end loop;

  if v_every > 0 then
    for v_m in select id from public.member_overview where due_paise > 0 and flag is null loop
      if app.queue_member_message(v_m.id, 'dues', 'dues:' || v_m.id || ':' || (v_day - date '2026-01-01') / v_every) then
        v_dues := v_dues + 1; end if;
    end loop;
  end if;

  if coalesce((v_cfg ->> 'birthday')::boolean, true) then
    for v_m in select id from public.member_overview
               where dob is not null and flag is null and status in ('active', 'expiring', 'frozen')
                 and extract(month from dob) = extract(month from v_day) and extract(day from dob) = extract(day from v_day) loop
      if app.queue_member_message(v_m.id, 'birthday', 'birthday:' || v_m.id || ':' || extract(year from v_day)) then
        v_bday := v_bday + 1; end if;
    end loop;
  end if;

  return jsonb_build_object('renewal', v_renew, 'expired', v_expired, 'dues', v_dues, 'birthday', v_bday);
end $$;

-- Welcome and receipt messages right after a sale or payment.
create or replace function public.queue_event_message(p_member uuid, p_event text, p_invoice uuid default null) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_inv public.invoices;
  v_extra jsonb := '{}'::jsonb;
begin
  perform app.require('messages.send');
  if p_event not in ('welcome', 'receipt') then raise exception 'Unknown event %', p_event; end if;
  if p_invoice is not null then
    select * into v_inv from public.invoices where id = p_invoice;
    v_extra := jsonb_build_object('invoice_number', v_inv.number,
      'amount', app.rupees_text((select coalesce(sum(amount_paise), 0) from public.payments where invoice_id = p_invoice)),
      'due_amount', app.rupees_text(v_inv.total_paise - v_inv.paid_paise));
  end if;
  return app.queue_member_message(p_member, p_event, p_event || ':' || p_member || ':' || coalesce(p_invoice::text, '') || ':' || extract(epoch from now())::bigint, v_extra);
end $$;

create or replace function public.mark_notification(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require('messages.send');
  if p_status not in ('done', 'skipped') then raise exception 'Status must be done or skipped'; end if;
  update public.notifications set status = p_status, sent_at = now(), handled_by = app.staff_id() where id = p_id;
end $$;

-- ---------------------------------------------------------------------------
-- Dashboard and reports
-- ---------------------------------------------------------------------------
create or replace function public.dashboard_stats() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_today date := app.today();
  v_mins int := coalesce((app.setting('membership') ->> 'average_visit_minutes')::int, 90);
  v_out jsonb;
begin
  if not app.is_staff() then raise exception 'Staff only' using errcode = '42501'; end if;
  select jsonb_build_object(
    'active', count(*) filter (where status in ('active', 'expiring', 'frozen')),
    'expiring', count(*) filter (where status = 'expiring'),
    'frozen', count(*) filter (where status = 'frozen'),
    'expired_30d', count(*) filter (where status = 'expired' and paid_until >= v_today - 30),
    'enquiries', count(*) filter (where status = 'enquiry'),
    'birthdays_today', count(*) filter (where extract(month from dob) = extract(month from v_today)
                                          and extract(day from dob) = extract(day from v_today)))
  into v_out from public.member_overview where flag is null;

  v_out := v_out || jsonb_build_object(
    'checkins_today', (select count(*) from public.attendance where (checked_in_at at time zone 'Asia/Kolkata')::date = v_today),
    'in_gym_now', (select count(*) from public.attendance where checked_out_at is null
                     and checked_in_at > now() - make_interval(mins => v_mins)),
    'whatsapp_tasks', (select count(*) from public.notifications where channel = 'whatsapp_manual' and status = 'pending'));

  if app.has_perm('reports.read') or app.has_perm('payments.read') then
    v_out := v_out || jsonb_build_object(
      'collected_today', (select coalesce(sum(amount_paise), 0) from public.payments where paid_on = v_today),
      'collected_month', (select coalesce(sum(amount_paise), 0) from public.payments where paid_on >= date_trunc('month', v_today)),
      'dues_total', (select coalesce(sum(total_paise - paid_paise), 0) from public.invoices where status in ('issued', 'partial')),
      'expenses_month', (select coalesce(sum(amount_paise), 0) from public.expenses
                         where status = 'approved' and spent_on >= date_trunc('month', v_today)));
  end if;
  return v_out;
end $$;

create or replace function public.collections_report(p_from date, p_to date) returns table (
  paid_on date, mode text, collector text, payments bigint, amount_paise bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (app.has_perm('reports.read') or app.has_perm('payments.read')) then
    raise exception 'Permission denied: reports.read' using errcode = '42501';
  end if;
  return query
  select p.paid_on, p.mode, coalesce(s.name, '—'), count(*), sum(p.amount_paise)::bigint
  from public.payments p left join public.staff s on s.id = p.collected_by
  where p.paid_on between p_from and p_to
  group by 1, 2, 3 order by 1 desc, 2, 3;
end $$;

create or replace function public.profit_and_loss(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_rev jsonb; v_exp jsonb; v_rev_total bigint; v_exp_total bigint;
begin
  perform app.require('finance.read');
  select coalesce(jsonb_object_agg(kind, amt), '{}'), coalesce(sum(amt), 0) into v_rev, v_rev_total from (
    select coalesce(l.kind, 'other') as kind,
           sum(round(p.amount_paise::numeric * l.amount_paise / nullif(i.total_paise, 0)))::bigint as amt
    from public.payments p join public.invoices i on i.id = p.invoice_id
    join public.invoice_lines l on l.invoice_id = i.id
    where p.paid_on between p_from and p_to group by 1) t;
  select coalesce(jsonb_object_agg(category, amount_paise), '{}'), coalesce(sum(amount_paise), 0)
  into v_exp, v_exp_total from (
    select e.category, sum(e.amount_paise)::bigint as amount_paise from public.expenses e
    where e.status = 'approved' and e.spent_on between p_from and p_to and not (e.is_capital and e.depreciation_months is not null)
    group by 1) t;
  return jsonb_build_object('from', p_from, 'to', p_to, 'revenue', v_rev, 'revenue_total_paise', v_rev_total,
    'expenses', v_exp, 'expenses_total_paise', v_exp_total, 'net_paise', v_rev_total - v_exp_total);
end $$;

-- ---------------------------------------------------------------------------
-- Who is signed in, and what may they do
-- ---------------------------------------------------------------------------
create or replace function public.whoami() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'user_id', auth.uid(),
    'aal', auth.jwt() ->> 'aal',
    'mfa_required', coalesce((select (value ->> 'require_mfa')::boolean from public.settings where key = 'security'), true)
                    and s.role in ('owner', 'partner', 'manager'),
    'staff', case when s.id is null then null else jsonb_build_object('id', s.id, 'name', s.name, 'role', s.role, 'role_name', r.name) end,
    'member', (select jsonb_build_object('id', m.id, 'name', m.name, 'code', m.code) from public.members m
               where m.user_id = auth.uid() and m.deleted_at is null),
    'stakeholder', (select jsonb_build_object('id', k.id, 'name', k.name) from public.stakeholders k where k.user_id = auth.uid()),
    'permissions', coalesce((select jsonb_agg(p.key order by p.key) from public.permissions p where app.has_perm(p.key)), '[]'::jsonb))
  from (select 1) one
  left join public.staff s on s.user_id = auth.uid() and s.active and s.deleted_at is null
  left join public.roles r on r.key = s.role
$$;

-- Run once in the Supabase SQL editor after the owner signs up.
create or replace function app.bootstrap_owner(p_email text, p_name text default 'Owner') returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid;
  v_id uuid;
begin
  if exists (select 1 from public.staff where role = 'owner' and deleted_at is null) then
    raise exception 'An owner already exists';
  end if;
  select id into v_user from auth.users where lower(email) = lower(p_email);
  if v_user is null then raise exception 'No login found for %; sign up first', p_email; end if;
  insert into public.staff (user_id, role, name, email) values (v_user, 'owner', p_name, p_email) returning id into v_id;
  return v_id;
end $$;
revoke all on function app.bootstrap_owner(text, text) from public, anon, authenticated;

-- Health check for the uptime monitor; a real query keeps the free project awake.
create or replace function public.health() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('ok', true, 'at', now(), 'db', (select count(*) > -1 from public.members))
$$;
