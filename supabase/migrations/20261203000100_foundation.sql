-- AlphaLand portal: foundation
-- Helpers, branches, settings, roles and permissions, staff, audit log,
-- configurable lists, custom fields and number series.
-- Money is always stored as whole paise (bigint). Dates are IST.

create schema if not exists app;
grant usage on schema app to anon, authenticated, service_role;

-- Today's date in the gym's time zone.
create or replace function app.today() returns date
language sql stable set search_path = '' as $$
  select (now() at time zone 'Asia/Kolkata')::date
$$;

create or replace function app.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Branches (one at launch; every operational table carries branch_id)
-- ---------------------------------------------------------------------------
create table public.branches (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  address text,
  created_at timestamptz not null default now()
);
insert into public.branches (name, address)
values ('AlphaLand Unisex Gym', 'No 17 & 18, Sri Kadhirvel Swamy Nagar, Sokkanathanpet, Pondicherry 605009');

create or replace function app.default_branch() returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.branches order by created_at, id limit 1
$$;

-- ---------------------------------------------------------------------------
-- Settings (key/value, versioned through settings_history)
-- ---------------------------------------------------------------------------
create table public.settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);

create table public.settings_history (
  id bigint generated always as identity primary key,
  key text not null,
  old_value jsonb,
  new_value jsonb,
  changed_at timestamptz not null default now(),
  changed_by uuid default auth.uid()
);

create or replace function app.settings_versioning() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  insert into public.settings_history (key, old_value, new_value)
  values (new.key, case when tg_op = 'UPDATE' then old.value end, new.value);
  return new;
end $$;

create trigger settings_versioning before insert or update on public.settings
for each row execute function app.settings_versioning();

create or replace function app.setting(p_key text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select value from public.settings where key = p_key
$$;

insert into public.settings (key, value) values
('business', jsonb_build_object(
  'name', 'AlphaLand Unisex Gym',
  'address', 'No 17 & 18, Sri Kadhirvel Swamy Nagar, Sokkanathanpet, Pondicherry 605009',
  'phone', '', 'email', '', 'gstin', '',
  'logo_url', '/logo-mark.png',
  'primary_color', '#FFC400', 'background_color', '#0B0B0B',
  'invoice_footer', 'Thank you for training with AlphaLand.',
  'working_hours', '05:00-22:00', 'upi_id', '', 'whatsapp_number', '')),
('tax', jsonb_build_object(
  'gst_enabled', false, 'rate_percent', 18, 'inclusive', true,
  'sac', '999723', 'round_to_rupee', true)),
('membership', jsonb_build_object(
  'expiring_days', 7,
  'renewal_start', 'after_expiry',   -- or 'today'
  'grace_days_for_dues', 7,
  'block_checkin_on_dues', true,
  'average_visit_minutes', 90)),
('numbering', jsonb_build_object(
  'member', 'ALG-{SEQ:4}',
  'invoice', 'INV/{FY}/{SEQ:5}',
  'receipt', 'RCT/{FY}/{SEQ:5}')),
('reminders', jsonb_build_object(
  'renewal_days_before', jsonb_build_array(7, 3, 1),
  'expired_days_after', jsonb_build_array(1, 7),
  'dues_every_days', 3,
  'birthday', true,
  'quiet_start', '21:00', 'quiet_end', '07:00')),
('finance', jsonb_build_object(
  'expense_approval_above_paise', 1000000)),
('payroll', jsonb_build_object('round_to_rupee', true)),
('security', jsonb_build_object('require_mfa', true)),
('features', jsonb_build_object(
  'pt', true, 'lockers', false, 'shop', false, 'classes', false, 'gst', false));

-- ---------------------------------------------------------------------------
-- Roles, permissions and staff
-- ---------------------------------------------------------------------------
create table public.permissions (
  key text primary key,
  description text not null,
  requires_mfa boolean not null default false
);

create table public.roles (
  key text primary key,
  name text not null,
  discount_max_percent numeric(5,2) not null default 0,
  discount_max_paise bigint not null default 0,
  is_system boolean not null default false
);

create table public.role_permissions (
  role text not null references public.roles(key) on update cascade on delete cascade,
  permission text not null references public.permissions(key) on update cascade on delete cascade,
  primary key (role, permission)
);

insert into public.permissions (key, description, requires_mfa) values
('members.read', 'See members, their plans and history', false),
('members.write', 'Add and edit members, freeze plans', false),
('members.export', 'Export member data', true),
('plans.write', 'Edit plans, prices, discounts and coupons', true),
('sales.create', 'Sell and renew plans', false),
('sales.cancel', 'Cancel plans and issue refunds', true),
('discount.override', 'Give discounts above the role limit', false),
('payments.create', 'Collect payments', false),
('payments.read', 'See invoices, payments and collection totals', false),
('attendance.read', 'See member check-ins', false),
('attendance.write', 'Check members in', false),
('attendance.override', 'Let a member in despite a block', false),
('expenses.read', 'See expenses', false),
('expenses.write', 'Add and edit expenses', false),
('expenses.approve', 'Approve large expenses', true),
('finance.read', 'See profit, settlements and partner statements', true),
('stakeholders.write', 'Edit partners, shares and settlements', true),
('staff.read', 'See staff and their attendance', false),
('staff.write', 'Add and edit staff', true),
('staff_attendance.write', 'Mark staff attendance', false),
('pt.write', 'Log personal training sessions', false),
('payroll.read', 'See salaries and payslips', true),
('payroll.write', 'Run and approve payroll', true),
('messages.send', 'Send reminders and messages', false),
('reports.read', 'See reports with totals', false),
('settings.write', 'Change settings, lists and templates', true),
('roles.write', 'Change roles and permissions', true),
('audit.read', 'See the audit log', true);

insert into public.roles (key, name, discount_max_percent, discount_max_paise, is_system) values
('owner', 'Owner', 100, 100000000, true),
('partner', 'Partner', 0, 0, true),
('manager', 'Manager', 20, 200000, true),
('front_desk', 'Front desk', 5, 20000, true),
('trainer', 'Trainer', 0, 0, true),
('accountant', 'Accountant', 0, 0, true);

insert into public.role_permissions (role, permission)
select 'partner', unnest(array['finance.read','reports.read','expenses.read','expenses.approve','payments.read'])
union all
select 'manager', unnest(array['members.read','members.write','members.export','plans.write','sales.create','sales.cancel',
  'discount.override','payments.create','payments.read','attendance.read','attendance.write','attendance.override',
  'expenses.read','expenses.write','staff.read','staff_attendance.write','pt.write','messages.send','reports.read'])
union all
select 'front_desk', unnest(array['members.read','members.write','sales.create','payments.create','attendance.read',
  'attendance.write','messages.send','staff_attendance.write'])
union all
select 'trainer', unnest(array['members.read','attendance.read','pt.write'])
union all
select 'accountant', unnest(array['payments.read','expenses.read','expenses.write','reports.read']);

create table public.staff (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null default app.default_branch() references public.branches(id),
  user_id uuid unique references auth.users(id) on delete set null,
  role text not null references public.roles(key) on update cascade,
  name text not null,
  phone text,
  email text,
  joined_on date not null default app.today(),
  shift text,
  payout_upi text,
  payout_bank jsonb,
  id_proof text,
  active boolean not null default true,
  custom jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  deleted_at timestamptz
);
create trigger staff_updated before update on public.staff for each row execute function app.touch_updated_at();

-- The signed-in user's staff record (null for members and strangers).
create or replace function app.staff_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.staff
  where user_id = auth.uid() and active and deleted_at is null
$$;

create or replace function app.staff_role() returns text
language sql stable security definer set search_path = '' as $$
  select role from public.staff
  where user_id = auth.uid() and active and deleted_at is null
$$;

-- True when the login finished two-step verification, or MFA is switched off.
create or replace function app.mfa_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
      or not coalesce((select (value ->> 'require_mfa')::boolean from public.settings where key = 'security'), true)
$$;

create or replace function app.has_perm(p_perm text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.staff s
    join public.permissions pm on pm.key = p_perm
    where s.user_id = auth.uid() and s.active and s.deleted_at is null
      and (s.role = 'owner'
           or exists (select 1 from public.role_permissions rp where rp.role = s.role and rp.permission = p_perm))
      and (not pm.requires_mfa or app.mfa_ok())
  )
$$;

-- Server-side callers with no user: the SQL editor, pg_cron, migrations,
-- seeds and Edge Functions using the service_role key. Browser requests
-- always arrive through PostgREST's "authenticator" login with a user token.
create or replace function app.is_trusted() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'role', '') = 'service_role'
      or (auth.uid() is null and coalesce(auth.jwt() ->> 'role', '') = ''
          and session_user not in ('authenticator', 'anon', 'authenticated'))
$$;

create or replace function app.require(p_perm text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.has_perm(p_perm) and not app.is_trusted() then
    raise exception 'Permission denied: %', p_perm using errcode = '42501';
  end if;
end $$;

create or replace function app.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select app.staff_id() is not null
$$;

-- ---------------------------------------------------------------------------
-- Audit log (append-only)
-- ---------------------------------------------------------------------------
create table public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid default auth.uid(),
  table_name text not null,
  op text not null,
  row_id text,
  old_row jsonb,
  new_row jsonb
);
create index audit_log_table_row on public.audit_log (table_name, row_id);
create index audit_log_at on public.audit_log (at desc);

create or replace function app.audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end;
  v_new jsonb := case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end;
begin
  if tg_op = 'UPDATE' and v_old = v_new then
    return new;
  end if;
  insert into public.audit_log (table_name, op, row_id, old_row, new_row)
  values (tg_table_name, tg_op, coalesce(v_new ->> 'id', v_old ->> 'id', v_new ->> 'key', v_old ->> 'key'), v_old, v_new);
  return coalesce(new, old);
end $$;

create or replace function app.block_audit_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'The audit log cannot be changed';
end $$;
create trigger audit_log_append_only before update or delete on public.audit_log
for each row execute function app.block_audit_change();

create trigger audit_settings after insert or update or delete on public.settings for each row execute function app.audit();
create trigger audit_roles after insert or update or delete on public.roles for each row execute function app.audit();
create trigger audit_role_permissions after insert or update or delete on public.role_permissions for each row execute function app.audit();
create trigger audit_staff after insert or update or delete on public.staff for each row execute function app.audit();

-- ---------------------------------------------------------------------------
-- Configurable lists and custom fields
-- ---------------------------------------------------------------------------
create table public.lookups (
  list text not null,
  value text not null,
  label text not null,
  sort int not null default 100,
  active boolean not null default true,
  primary key (list, value)
);

insert into public.lookups (list, value, label, sort) values
('payment_mode', 'cash', 'Cash', 1), ('payment_mode', 'upi', 'UPI', 2), ('payment_mode', 'card', 'Card', 3),
('payment_mode', 'bank', 'Bank transfer', 4), ('payment_mode', 'link', 'Payment link', 5),
('expense_category', 'rent', 'Rent', 1), ('expense_category', 'electricity', 'Electricity', 2),
('expense_category', 'salaries', 'Salaries', 3), ('expense_category', 'equipment', 'Equipment', 4),
('expense_category', 'maintenance', 'Maintenance', 5), ('expense_category', 'marketing', 'Marketing', 6),
('expense_category', 'supplies', 'Supplies', 7), ('expense_category', 'gateway_fees', 'Gateway fees', 8),
('expense_category', 'taxes', 'Taxes', 9), ('expense_category', 'internet', 'Internet', 10),
('expense_category', 'other', 'Other', 99),
('member_category', 'general', 'General', 1), ('member_category', 'student', 'Student', 2),
('member_category', 'women', 'Women', 3), ('member_category', 'senior', 'Senior', 4),
('member_category', 'couple', 'Couple', 5), ('member_category', 'family', 'Family', 6),
('member_category', 'corporate', 'Corporate', 7),
('lead_source', 'walk_in', 'Walk-in', 1), ('lead_source', 'phone', 'Phone', 2),
('lead_source', 'instagram', 'Instagram', 3), ('lead_source', 'referral', 'Referral', 4),
('lead_source', 'google', 'Google', 5), ('lead_source', 'other', 'Other', 99),
('plan_category', 'gym', 'Gym', 1), ('plan_category', 'cardio', 'Cardio', 2),
('plan_category', 'crossfit', 'CrossFit', 3), ('plan_category', 'pt', 'Personal training', 4),
('plan_category', 'yoga', 'Yoga', 5), ('plan_category', 'combo', 'Combo', 6), ('plan_category', 'addon', 'Add-on', 7),
('freeze_reason', 'travel', 'Travel', 1), ('freeze_reason', 'medical', 'Medical', 2),
('freeze_reason', 'exams', 'Exams', 3), ('freeze_reason', 'other', 'Other', 99),
('cancel_reason', 'relocated', 'Relocated', 1), ('cancel_reason', 'medical', 'Medical', 2),
('cancel_reason', 'unhappy', 'Not happy with service', 3), ('cancel_reason', 'other', 'Other', 99);

create table public.custom_fields (
  id uuid primary key default gen_random_uuid(),
  entity text not null check (entity in ('member', 'staff', 'expense', 'lead')),
  key text not null,
  label text not null,
  field_type text not null check (field_type in ('text', 'number', 'date', 'select', 'boolean')),
  options jsonb not null default '[]'::jsonb,
  required boolean not null default false,
  show_in_list boolean not null default false,
  sort int not null default 100,
  active boolean not null default true,
  unique (entity, key)
);

-- ---------------------------------------------------------------------------
-- Number series (member codes, invoice numbers), reset per financial year
-- when the format contains {FY}
-- ---------------------------------------------------------------------------
create table public.number_series (
  key text not null,
  period text not null,
  last_value int not null default 0,
  primary key (key, period)
);

create or replace function app.financial_year(p_date date) returns text
language sql immutable set search_path = '' as $$
  select case when extract(month from p_date) >= 4
    then extract(year from p_date)::int || '-' || right((extract(year from p_date)::int + 1)::text, 2)
    else (extract(year from p_date)::int - 1) || '-' || right(extract(year from p_date)::int::text, 2)
  end
$$;

create or replace function app.next_number(p_key text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_fmt text := coalesce(app.setting('numbering') ->> p_key, upper(p_key) || '-{SEQ:5}');
  v_fy text := app.financial_year(app.today());
  v_period text := case when v_fmt like '%{FY}%' then v_fy else 'all' end;
  v_n int;
  v_width text;
begin
  insert into public.number_series (key, period, last_value) values (p_key, v_period, 1)
  on conflict (key, period) do update set last_value = public.number_series.last_value + 1
  returning last_value into v_n;
  v_width := substring(v_fmt from '\{SEQ:(\d+)\}');
  return replace(
    regexp_replace(v_fmt, '\{SEQ(:\d+)?\}', lpad(v_n::text, greatest(coalesce(v_width, '1')::int, length(v_n::text)), '0')),
    '{FY}', v_fy);
end $$;
