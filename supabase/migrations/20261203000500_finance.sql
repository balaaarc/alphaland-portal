-- Finance: expenses, partners (stakeholders), shares, drawings and the
-- monthly settlement (FR-FIN, FR-STK).

create table public.stakeholders (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text,
  email text,
  user_id uuid unique references auth.users(id) on delete set null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create trigger audit_stakeholders after insert or update or delete on public.stakeholders for each row execute function app.audit();

create table public.stakeholder_shares (
  id uuid primary key default gen_random_uuid(),
  stakeholder_id uuid not null references public.stakeholders(id),
  share_percent numeric(6,3) not null check (share_percent > 0 and share_percent <= 100),
  effective_from date not null,
  effective_to date,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  check (effective_to is null or effective_to >= effective_from)
);
create trigger audit_stakeholder_shares after insert or update or delete on public.stakeholder_shares for each row execute function app.audit();

create table public.capital_entries (
  id uuid primary key default gen_random_uuid(),
  stakeholder_id uuid not null references public.stakeholders(id),
  entry_on date not null default app.today(),
  kind text not null check (kind in ('contribution', 'drawing')),
  amount_paise bigint not null check (amount_paise > 0),
  notes text,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
create trigger audit_capital_entries after insert or update or delete on public.capital_entries for each row execute function app.audit();

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null default app.default_branch() references public.branches(id),
  spent_on date not null default app.today(),
  category text not null,
  amount_paise bigint not null check (amount_paise > 0),
  gst_input_paise bigint not null default 0,
  vendor text,
  description text,
  mode text,
  account_id uuid references public.accounts(id),
  paid_by_stakeholder uuid references public.stakeholders(id),   -- null = paid from the gym's money
  is_capital boolean not null default false,
  depreciation_months int check (depreciation_months > 0),
  bill_path text,
  status text not null default 'approved' check (status in ('pending', 'approved', 'rejected')),
  approved_by uuid references public.staff(id),
  source text,                -- 'payroll', 'recurring' or null
  source_id uuid,
  custom jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
create index expenses_spent_on on public.expenses (spent_on);
create trigger expenses_updated before update on public.expenses for each row execute function app.touch_updated_at();
create trigger audit_expenses after insert or update or delete on public.expenses for each row execute function app.audit();

-- Large expenses wait for a partner's approval (FR-FIN-05).
create or replace function app.expense_approval() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_limit bigint := coalesce((app.setting('finance') ->> 'expense_approval_above_paise')::bigint, 1000000);
begin
  if tg_op = 'INSERT' then
    if new.source is null and new.amount_paise > v_limit and not app.has_perm('expenses.approve')
       and not app.is_trusted() then
      new.status := 'pending';
      new.approved_by := null;
    elsif new.status = 'approved' then
      new.approved_by := coalesce(new.approved_by, app.staff_id());
    end if;
  elsif new.status is distinct from old.status and new.status in ('approved', 'rejected') then
    if not app.has_perm('expenses.approve') and not app.is_trusted() then
      raise exception 'Only a partner or the owner can approve expenses' using errcode = '42501';
    end if;
    new.approved_by := app.staff_id();
  elsif old.status = 'approved' and new.amount_paise > v_limit and new.amount_paise <> old.amount_paise
        and not app.has_perm('expenses.approve') then
    new.status := 'pending';
  end if;
  return new;
end $$;
create trigger expenses_approval before insert or update on public.expenses for each row execute function app.expense_approval();

create table public.recurring_expenses (
  id uuid primary key default gen_random_uuid(),
  category text not null,
  amount_paise bigint not null check (amount_paise > 0),
  vendor text,
  description text,
  day_of_month int not null default 1 check (day_of_month between 1 and 28),
  paid_by_stakeholder uuid references public.stakeholders(id),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Draft this month's recurring expenses for confirmation (FR-FIN-03).
create or replace function public.generate_recurring_expenses(p_month date default null) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_month date := date_trunc('month', coalesce(p_month, app.today()))::date;
  v_n int;
begin
  if auth.uid() is not null then perform app.require('expenses.write'); end if;
  insert into public.expenses (spent_on, category, amount_paise, vendor, description, paid_by_stakeholder, status, source, source_id)
  select v_month + (r.day_of_month - 1), r.category, r.amount_paise, r.vendor, r.description, r.paid_by_stakeholder,
         'pending', 'recurring', r.id
  from public.recurring_expenses r
  where r.active and not exists (
    select 1 from public.expenses e where e.source = 'recurring' and e.source_id = r.id
      and date_trunc('month', e.spent_on) = v_month);
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- Replace the partner shares from a date; the new shares must total 100%.
-- p_shares: [{"stakeholder_id": "...", "share_percent": 50}, ...]
create or replace function public.set_stakeholder_shares(p_effective_from date, p_shares jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_total numeric;
begin
  perform app.require('stakeholders.write');
  select coalesce(sum((s ->> 'share_percent')::numeric), 0) into v_total from jsonb_array_elements(p_shares) s;
  if v_total <> 100 then
    raise exception 'Partner shares must total exactly 100 percent (they total % percent)', v_total;
  end if;
  if exists (select 1 from public.settlements where period_end >= p_effective_from and status = 'approved') then
    raise exception 'A settlement is already approved for this period; choose a later date';
  end if;
  delete from public.stakeholder_shares where effective_from >= p_effective_from;
  update public.stakeholder_shares set effective_to = p_effective_from - 1
  where effective_to is null or effective_to >= p_effective_from;
  insert into public.stakeholder_shares (stakeholder_id, share_percent, effective_from)
  select (s ->> 'stakeholder_id')::uuid, (s ->> 'share_percent')::numeric, p_effective_from
  from jsonb_array_elements(p_shares) s
  where (s ->> 'share_percent')::numeric > 0;
end $$;

-- ---------------------------------------------------------------------------
-- Settlements (FR-STK-04/05)
-- ---------------------------------------------------------------------------
create table public.settlements (
  id uuid primary key default gen_random_uuid(),
  period_start date not null unique,
  period_end date not null,
  revenue_paise bigint not null,
  expenses_paise bigint not null,
  net_profit_paise bigint not null,
  breakdown jsonb not null default '{}'::jsonb,
  status text not null default 'draft' check (status in ('draft', 'approved')),
  approved_by uuid references public.staff(id),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);

create table public.settlement_lines (
  id uuid primary key default gen_random_uuid(),
  settlement_id uuid not null references public.settlements(id) on delete cascade,
  stakeholder_id uuid not null references public.stakeholders(id),
  share_percent numeric(6,3) not null,
  profit_share_paise bigint not null,
  paid_personally_paise bigint not null,
  drawings_paise bigint not null,
  adjustment_paise bigint not null default 0,
  payable_paise bigint not null,
  unique (settlement_id, stakeholder_id)
);

create or replace function app.settlement_locked() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_status text;
begin
  if tg_table_name = 'settlements' then
    if old.status = 'approved' then raise exception 'An approved settlement is locked; add an adjustment next month'; end if;
  else
    select status into v_status from public.settlements where id = coalesce(old.settlement_id, new.settlement_id);
    if v_status = 'approved' then raise exception 'An approved settlement is locked; add an adjustment next month'; end if;
  end if;
  return coalesce(new, old);
end $$;
create trigger settlements_locked before update or delete on public.settlements
for each row execute function app.settlement_locked();
create trigger settlement_lines_locked before insert or update or delete on public.settlement_lines
for each row execute function app.settlement_locked();
create trigger audit_settlements after insert or update or delete on public.settlements for each row execute function app.audit();

-- Expense that counts against profit in a month: running costs in full,
-- capital items spread over their depreciation months (FR-FIN-04).
create or replace function app.month_expense_paise(p_start date, p_end date) returns table (category text, amount_paise bigint)
language sql stable security definer set search_path = '' as $$
  select e.category, sum(
    case
      when e.is_capital and e.depreciation_months is not null then
        case when date_trunc('month', p_start) >= date_trunc('month', e.spent_on)
              and date_trunc('month', p_start) < date_trunc('month', e.spent_on) + make_interval(months => e.depreciation_months)
             then round(e.amount_paise::numeric / e.depreciation_months)::bigint else 0 end
      when e.spent_on between p_start and p_end then e.amount_paise
      else 0
    end)::bigint
  from public.expenses e
  where e.status = 'approved'
    and (e.spent_on between p_start and p_end
         or (e.is_capital and e.depreciation_months is not null and e.spent_on <= p_end))
  group by e.category
$$;

create or replace function public.run_settlement(p_month date) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_start date := date_trunc('month', p_month)::date;
  v_end date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
  v_rev bigint;
  v_exp bigint;
  v_net bigint;
  v_id uuid;
  v_total_share numeric;
  v_by_mode jsonb;
  v_by_cat jsonb;
  v_prev_adj jsonb;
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
  select coalesce(sum(amount_paise), 0) into v_exp from app.month_expense_paise(v_start, v_end);
  v_net := v_rev - v_exp;
  select coalesce(jsonb_object_agg(mode, amt), '{}') into v_by_mode
  from (select mode, sum(amount_paise) amt from public.payments where paid_on between v_start and v_end group by mode) t;
  select coalesce(jsonb_object_agg(category, amount_paise), '{}') into v_by_cat
  from app.month_expense_paise(v_start, v_end) where amount_paise <> 0;

  delete from public.settlements where period_start = v_start;
  insert into public.settlements (period_start, period_end, revenue_paise, expenses_paise, net_profit_paise, breakdown)
  values (v_start, v_end, v_rev, v_exp, v_net, jsonb_build_object('revenue_by_mode', v_by_mode, 'expenses_by_category', v_by_cat))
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

create or replace function public.approve_settlement(p_settlement uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require('stakeholders.write');
  if app.staff_role() <> 'owner' then
    raise exception 'Only the owner can approve a settlement' using errcode = '42501';
  end if;
  update public.settlements set status = 'approved', approved_by = app.staff_id(), approved_at = now()
  where id = p_settlement and status = 'draft';
  if not found then raise exception 'Draft settlement not found'; end if;
end $$;
