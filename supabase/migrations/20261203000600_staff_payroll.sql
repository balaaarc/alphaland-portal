-- Staff attendance, PT sessions, salary structures, advances and payroll (FR-HR, FR-PT).

create table public.salary_structures (
  staff_id uuid primary key references public.staff(id) on delete cascade,
  fixed_paise bigint not null default 0,
  working_days int not null default 26 check (working_days > 0),
  pt_session_paise bigint not null default 0,
  pt_sale_percent numeric(5,2) not null default 0,
  plan_sale_percent numeric(5,2) not null default 0,
  lates_per_half_day int not null default 3 check (lates_per_half_day > 0),
  updated_at timestamptz not null default now()
);
create trigger salary_structures_updated before update on public.salary_structures for each row execute function app.touch_updated_at();
create trigger audit_salary_structures after insert or update or delete on public.salary_structures for each row execute function app.audit();

create table public.staff_attendance (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff(id) on delete cascade,
  work_date date not null default app.today(),
  status text not null default 'present'
    check (status in ('present', 'absent_paid', 'absent_unpaid', 'leave', 'weekly_off', 'holiday', 'half_day')),
  check_in_at timestamptz,
  check_out_at timestamptz,
  late boolean not null default false,
  notes text,
  created_by uuid default auth.uid(),
  unique (staff_id, work_date)
);

create table public.pt_sessions (
  id uuid primary key default gen_random_uuid(),
  trainer_id uuid not null references public.staff(id),
  member_id uuid not null references public.members(id),
  subscription_id uuid references public.subscriptions(id),
  session_at timestamptz not null default now(),
  notes text,
  created_by uuid default auth.uid()
);
create index pt_sessions_trainer on public.pt_sessions (trainer_id, session_at);

create table public.salary_advances (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff(id),
  given_on date not null default app.today(),
  amount_paise bigint not null check (amount_paise > 0),
  monthly_recovery_paise bigint not null check (monthly_recovery_paise > 0),
  recovered_paise bigint not null default 0,
  notes text,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  check (recovered_paise <= amount_paise)
);
create trigger audit_salary_advances after insert or update or delete on public.salary_advances for each row execute function app.audit();

create table public.payroll_adjustments (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff(id),
  month date not null check (month = date_trunc('month', month)::date),
  kind text not null check (kind in ('incentive', 'allowance', 'overtime', 'deduction')),
  amount_paise bigint not null check (amount_paise > 0),
  reason text not null,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);

create table public.payroll_runs (
  id uuid primary key default gen_random_uuid(),
  month date not null unique check (month = date_trunc('month', month)::date),
  status text not null default 'draft' check (status in ('draft', 'approved')),
  approved_by uuid references public.staff(id),
  approved_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.payslips (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.payroll_runs(id) on delete cascade,
  staff_id uuid not null references public.staff(id),
  lines jsonb not null,          -- [{label, amount_paise}] negative = deduction
  earnings_paise bigint not null,
  deductions_paise bigint not null,
  net_paise bigint not null,
  advance_recovery jsonb not null default '[]'::jsonb,
  override_reason text,
  unique (run_id, staff_id)
);

create or replace function app.payroll_locked() returns trigger
language plpgsql set search_path = '' as $$
declare v_status text;
begin
  if tg_table_name = 'payroll_runs' then
    if old.status = 'approved' then raise exception 'Approved payroll is locked'; end if;
  else
    select status into v_status from public.payroll_runs where id = coalesce(old.run_id, new.run_id);
    if v_status = 'approved' then raise exception 'Approved payroll is locked'; end if;
  end if;
  return coalesce(new, old);
end $$;
create trigger payroll_runs_locked before update or delete on public.payroll_runs for each row execute function app.payroll_locked();
create trigger payslips_locked before insert or update or delete on public.payslips for each row execute function app.payroll_locked();
create trigger audit_payslips after insert or update or delete on public.payslips for each row execute function app.audit();

create or replace function app.rupee(p bigint, p_round boolean) returns bigint
language sql immutable set search_path = '' as $$
  select case when p_round then round(p / 100.0)::bigint * 100 else p end
$$;

-- Compute one staff member's payslip lines for a month.
create or replace function app.compute_payslip(p_staff uuid, p_month date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_s public.salary_structures;
  v_start date := date_trunc('month', p_month)::date;
  v_end date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
  v_round boolean := coalesce((app.setting('payroll') ->> 'round_to_rupee')::boolean, true);
  v_lines jsonb := '[]'::jsonb;
  v_unpaid numeric;
  v_lates int;
  v_sessions int;
  v_pt_sales bigint;
  v_plan_sales bigint;
  v_amt bigint;
  v_adj record;
  v_adv record;
  v_recovery jsonb := '[]'::jsonb;
  v_earn bigint := 0;
  v_ded bigint := 0;
begin
  select * into v_s from public.salary_structures where staff_id = p_staff;
  if v_s.staff_id is null then return null; end if;

  if v_s.fixed_paise > 0 then
    v_lines := v_lines || jsonb_build_object('label', 'Fixed salary', 'amount_paise', v_s.fixed_paise);
    v_earn := v_earn + v_s.fixed_paise;

    select coalesce(sum(case status when 'absent_unpaid' then 1 when 'half_day' then 0.5 else 0 end), 0),
           count(*) filter (where late)
    into v_unpaid, v_lates
    from public.staff_attendance where staff_id = p_staff and work_date between v_start and v_end;
    v_unpaid := v_unpaid + floor(v_lates::numeric / v_s.lates_per_half_day) * 0.5;
    if v_unpaid > 0 then
      v_amt := app.rupee(round(v_s.fixed_paise * v_unpaid / v_s.working_days)::bigint, v_round);
      v_lines := v_lines || jsonb_build_object('label',
        'Loss of pay (' || trim(to_char(v_unpaid, 'FM990.0')) || ' days)', 'amount_paise', -v_amt);
      v_ded := v_ded + v_amt;
    end if;
  end if;

  if v_s.pt_session_paise > 0 then
    select count(*) into v_sessions from public.pt_sessions
    where trainer_id = p_staff and (session_at at time zone 'Asia/Kolkata')::date between v_start and v_end;
    if v_sessions > 0 then
      v_amt := v_sessions * v_s.pt_session_paise;
      v_lines := v_lines || jsonb_build_object('label', 'PT sessions (' || v_sessions || ')', 'amount_paise', v_amt);
      v_earn := v_earn + v_amt;
    end if;
  end if;

  if v_s.pt_sale_percent > 0 or v_s.plan_sale_percent > 0 then
    select coalesce(sum(l.amount_paise) filter (where l.kind = 'pt'), 0),
           coalesce(sum(l.amount_paise) filter (where l.kind = 'plan'), 0)
    into v_pt_sales, v_plan_sales
    from public.invoice_lines l join public.invoices i on i.id = l.invoice_id
    where i.sold_by = p_staff and i.status <> 'cancelled' and i.issued_on between v_start and v_end;
    if v_s.pt_sale_percent > 0 and v_pt_sales > 0 then
      v_amt := app.rupee(app.pct(v_pt_sales, v_s.pt_sale_percent), v_round);
      v_lines := v_lines || jsonb_build_object('label', 'PT pack commission (' || v_s.pt_sale_percent || '%)', 'amount_paise', v_amt);
      v_earn := v_earn + v_amt;
    end if;
    if v_s.plan_sale_percent > 0 and v_plan_sales > 0 then
      v_amt := app.rupee(app.pct(v_plan_sales, v_s.plan_sale_percent), v_round);
      v_lines := v_lines || jsonb_build_object('label', 'Plan sales commission (' || v_s.plan_sale_percent || '%)', 'amount_paise', v_amt);
      v_earn := v_earn + v_amt;
    end if;
  end if;

  for v_adj in select * from public.payroll_adjustments where staff_id = p_staff and month = v_start order by created_at loop
    if v_adj.kind = 'deduction' then
      v_lines := v_lines || jsonb_build_object('label', 'Deduction: ' || v_adj.reason, 'amount_paise', -v_adj.amount_paise);
      v_ded := v_ded + v_adj.amount_paise;
    else
      v_lines := v_lines || jsonb_build_object('label', initcap(v_adj.kind) || ': ' || v_adj.reason, 'amount_paise', v_adj.amount_paise);
      v_earn := v_earn + v_adj.amount_paise;
    end if;
  end loop;

  for v_adv in select * from public.salary_advances
               where staff_id = p_staff and recovered_paise < amount_paise and given_on <= v_end order by given_on loop
    v_amt := least(v_adv.monthly_recovery_paise, v_adv.amount_paise - v_adv.recovered_paise);
    v_lines := v_lines || jsonb_build_object('label', 'Advance recovery', 'amount_paise', -v_amt);
    v_ded := v_ded + v_amt;
    v_recovery := v_recovery || jsonb_build_object('advance_id', v_adv.id, 'amount_paise', v_amt);
  end loop;

  return jsonb_build_object('lines', v_lines, 'earnings_paise', v_earn, 'deductions_paise', v_ded,
    'net_paise', v_earn - v_ded, 'advance_recovery', v_recovery);
end $$;

create or replace function public.run_payroll(p_month date) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_month date := date_trunc('month', p_month)::date;
  v_run uuid;
  v_staff record;
  v_p jsonb;
begin
  perform app.require('payroll.write');
  select id into v_run from public.payroll_runs where month = v_month;
  if v_run is not null then
    delete from public.payslips where run_id = v_run;   -- refused by trigger when approved
  else
    insert into public.payroll_runs (month) values (v_month) returning id into v_run;
  end if;
  for v_staff in select s.id from public.staff s join public.salary_structures ss on ss.staff_id = s.id
                 where s.deleted_at is null and s.joined_on <= (v_month + interval '1 month - 1 day')::date loop
    v_p := app.compute_payslip(v_staff.id, v_month);
    insert into public.payslips (run_id, staff_id, lines, earnings_paise, deductions_paise, net_paise, advance_recovery)
    values (v_run, v_staff.id, v_p -> 'lines', (v_p ->> 'earnings_paise')::bigint, (v_p ->> 'deductions_paise')::bigint,
      (v_p ->> 'net_paise')::bigint, v_p -> 'advance_recovery');
  end loop;
  return v_run;
end $$;

-- Owner edits a draft payslip: replace lines with a reason (FR-HR-05).
create or replace function public.edit_payslip(p_payslip uuid, p_lines jsonb, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_earn bigint;
  v_ded bigint;
begin
  perform app.require('payroll.write');
  if coalesce(trim(p_reason), '') = '' then raise exception 'A reason is required'; end if;
  select coalesce(sum((l ->> 'amount_paise')::bigint) filter (where (l ->> 'amount_paise')::bigint > 0), 0),
         coalesce(-sum((l ->> 'amount_paise')::bigint) filter (where (l ->> 'amount_paise')::bigint < 0), 0)
  into v_earn, v_ded from jsonb_array_elements(p_lines) l;
  update public.payslips set lines = p_lines, earnings_paise = v_earn, deductions_paise = v_ded,
    net_paise = v_earn - v_ded, override_reason = p_reason
  where id = p_payslip;
end $$;

-- Approve: lock, record advance recoveries and post salaries as expenses.
create or replace function public.approve_payroll(p_run uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_run public.payroll_runs;
  v_slip record;
  v_rec jsonb;
begin
  perform app.require('payroll.write');
  if app.staff_role() <> 'owner' then
    raise exception 'Only the owner can approve payroll' using errcode = '42501';
  end if;
  select * into v_run from public.payroll_runs where id = p_run for update;
  if v_run.id is null or v_run.status <> 'draft' then raise exception 'Draft payroll not found'; end if;
  for v_slip in select p.*, s.name from public.payslips p join public.staff s on s.id = p.staff_id where p.run_id = p_run loop
    for v_rec in select * from jsonb_array_elements(v_slip.advance_recovery) loop
      update public.salary_advances set recovered_paise = recovered_paise + (v_rec ->> 'amount_paise')::bigint
      where id = (v_rec ->> 'advance_id')::uuid;
    end loop;
    if v_slip.net_paise > 0 then
      insert into public.expenses (spent_on, category, amount_paise, description, status, source, source_id)
      values ((v_run.month + interval '1 month - 1 day')::date, 'salaries',
        -- Advances were already paid out as cash earlier, so only the net is a new expense.
        v_slip.net_paise, 'Salary ' || to_char(v_run.month, 'Mon YYYY') || ': ' || v_slip.name, 'approved', 'payroll', v_slip.id);
    end if;
  end loop;
  update public.payroll_runs set status = 'approved', approved_by = app.staff_id(), approved_at = now() where id = p_run;
end $$;
