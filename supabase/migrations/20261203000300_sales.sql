-- Sales: subscriptions, invoices, payments, pricing engine, renewals,
-- freezes, cancellations, member status and check-in.
-- Money tables are written only through the security-definer functions below,
-- which check permissions and keep every sale in one transaction.

create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null check (kind in ('cash', 'bank', 'upi')),
  active boolean not null default true
);
insert into public.accounts (name, kind) values ('Cash drawer', 'cash'), ('Bank account', 'bank'), ('UPI', 'upi');

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null default app.default_branch() references public.branches(id),
  number text not null unique,
  member_id uuid not null references public.members(id),
  issued_on date not null default app.today(),
  subtotal_paise bigint not null,
  discount_paise bigint not null default 0,
  taxable_paise bigint not null,
  tax_paise bigint not null default 0,
  round_off_paise bigint not null default 0,
  total_paise bigint not null check (total_paise >= 0),
  paid_paise bigint not null default 0,
  status text not null default 'issued' check (status in ('issued', 'partial', 'paid', 'cancelled')),
  tax_snapshot jsonb not null default '{}'::jsonb,
  sold_by uuid references public.staff(id),
  notes text,
  idempotency_key text unique,
  cancelled_at timestamptz,
  cancel_reason text,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  check (paid_paise >= 0 and paid_paise <= total_paise)
);
create index invoices_member on public.invoices (member_id, issued_on desc);
create index invoices_issued on public.invoices (issued_on);

-- An issued invoice never changes its amounts; corrections are new documents.
create or replace function app.invoice_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (new.number, new.member_id, new.issued_on, new.subtotal_paise, new.discount_paise, new.taxable_paise,
      new.tax_paise, new.round_off_paise, new.total_paise)
     is distinct from
     (old.number, old.member_id, old.issued_on, old.subtotal_paise, old.discount_paise, old.taxable_paise,
      old.tax_paise, old.round_off_paise, old.total_paise) then
    raise exception 'An issued invoice cannot be changed';
  end if;
  return new;
end $$;
create trigger invoices_immutable before update on public.invoices for each row execute function app.invoice_immutable();
create trigger audit_invoices after insert or update or delete on public.invoices for each row execute function app.audit();

create table public.invoice_lines (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  kind text not null check (kind in ('plan', 'admission', 'addon', 'pt', 'other')),
  plan_id uuid references public.plans(id),
  description text not null,
  quantity int not null default 1,
  unit_paise bigint not null,
  discount_paise bigint not null default 0,
  amount_paise bigint not null
);
create index invoice_lines_invoice on public.invoice_lines (invoice_id);

create table public.applied_discounts (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  member_id uuid not null references public.members(id),
  rule_id uuid references public.discount_rules(id),
  rule_snapshot jsonb,
  name text not null,
  coupon_code text,
  amount_paise bigint not null,
  manual boolean not null default false,
  approved_by uuid references public.staff(id),
  created_at timestamptz not null default now()
);
create index applied_discounts_rule on public.applied_discounts (rule_id, member_id);

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null default app.default_branch() references public.branches(id),
  member_id uuid not null references public.members(id),
  plan_id uuid not null references public.plans(id),
  invoice_id uuid references public.invoices(id),
  start_date date not null,
  end_date date not null,
  original_end_date date not null,
  price_paise bigint not null,
  trainer_id uuid references public.staff(id),
  sessions_total int,
  status text not null default 'active' check (status in ('active', 'cancelled')),
  cancelled_at timestamptz,
  cancel_reason text,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  check (end_date >= start_date)
);
create index subscriptions_member on public.subscriptions (member_id, end_date desc);
create index subscriptions_end on public.subscriptions (end_date) where status = 'active';
create trigger audit_subscriptions after insert or update or delete on public.subscriptions for each row execute function app.audit();

create table public.subscription_freezes (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references public.subscriptions(id) on delete cascade,
  from_date date not null,
  days int not null check (days > 0),
  reason text,
  fee_paise bigint not null default 0,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
create trigger audit_freezes after insert or update or delete on public.subscription_freezes for each row execute function app.audit();

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null default app.default_branch() references public.branches(id),
  receipt_number text not null unique default app.next_number('receipt'),
  invoice_id uuid not null references public.invoices(id),
  member_id uuid not null references public.members(id),
  paid_on date not null default app.today(),
  amount_paise bigint not null check (amount_paise > 0),
  mode text not null,
  account_id uuid references public.accounts(id),
  reference text,
  collected_by uuid references public.staff(id),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
create index payments_paid_on on public.payments (paid_on);
create index payments_member on public.payments (member_id);
create trigger audit_payments after insert or update or delete on public.payments for each row execute function app.audit();

create table public.day_closes (
  id uuid primary key default gen_random_uuid(),
  close_date date not null default app.today(),
  collector uuid not null references public.staff(id),
  system_cash_paise bigint not null,
  counted_cash_paise bigint not null,
  variance_paise bigint generated always as (counted_cash_paise - system_cash_paise) stored,
  notes text,
  created_at timestamptz not null default now(),
  unique (close_date, collector)
);

create table public.attendance (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null default app.default_branch() references public.branches(id),
  member_id uuid not null references public.members(id),
  checked_in_at timestamptz not null default now(),
  checked_out_at timestamptz,
  method text not null default 'manual' check (method in ('qr', 'manual', 'app')),
  overridden boolean not null default false,
  by_staff uuid references public.staff(id)
);
create index attendance_member on public.attendance (member_id, checked_in_at desc);
create index attendance_time on public.attendance (checked_in_at);

-- ---------------------------------------------------------------------------
-- Member status, computed from subscriptions (never typed by hand)
-- ---------------------------------------------------------------------------
create or replace function app.member_paid_until(p_member uuid) returns date
language sql stable security definer set search_path = '' as $$
  select max(s.end_date) from public.subscriptions s join public.plans p on p.id = s.plan_id
  where s.member_id = p_member and s.status = 'active' and p.kind = 'membership'
$$;

create view public.member_overview with (security_invoker = true) as
select m.*,
  cur.id as current_subscription_id,
  cur.plan_id as current_plan_id,
  cur.plan_name as current_plan_name,
  cur.start_date as current_start_date,
  paid.until as paid_until,
  case
    when m.flag is not null then m.flag
    when cur.id is not null and fr.id is not null then 'frozen'
    when cur.id is not null and paid.until - app.today() <= coalesce((app.setting('membership') ->> 'expiring_days')::int, 7) then 'expiring'
    when cur.id is not null then 'active'
    when paid.until >= app.today() then 'upcoming'
    when paid.until is not null then 'expired'
    else 'enquiry'
  end as status,
  coalesce(dues.due_paise, 0)::bigint as due_paise,
  lv.last_visit
from public.members m
left join lateral (
  select s.id, s.plan_id, s.start_date, p.name as plan_name
  from public.subscriptions s join public.plans p on p.id = s.plan_id
  where s.member_id = m.id and s.status = 'active' and p.kind = 'membership'
    and app.today() between s.start_date and s.end_date
  order by s.end_date desc limit 1
) cur on true
left join lateral (
  select max(s.end_date) as until
  from public.subscriptions s join public.plans p on p.id = s.plan_id
  where s.member_id = m.id and s.status = 'active' and p.kind = 'membership'
) paid on true
left join lateral (
  select f.id from public.subscription_freezes f
  where f.subscription_id = cur.id and app.today() between f.from_date and f.from_date + f.days - 1
  limit 1
) fr on true
left join lateral (
  select sum(i.total_paise - i.paid_paise) as due_paise
  from public.invoices i where i.member_id = m.id and i.status in ('issued', 'partial')
) dues on true
left join lateral (
  select max(a.checked_in_at) as last_visit from public.attendance a where a.member_id = m.id
) lv on true
where m.deleted_at is null;
