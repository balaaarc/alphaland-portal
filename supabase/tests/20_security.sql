-- Row Level Security and permission checks, run as real signed-in roles.
\set QUIET on
\pset tuples_only on

create or replace function pg_temp.eq(p_label text, p_got anyelement, p_want anyelement) returns void
language plpgsql as $$
begin
  if p_got is distinct from p_want then
    raise exception 'FAIL %: got %, want %', p_label, p_got, p_want;
  end if;
  raise notice 'ok  %', p_label;
end $$;

-- Sign in as a test user: sets the JWT claims Supabase would set.
create or replace function pg_temp.login(p_user uuid, p_aal text default 'aal2') returns void
language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text, false)
$$;
grant execute on all functions in schema pg_temp to authenticated, anon;

begin;
insert into auth.users (id, email) values
('30000000-0000-4000-a000-000000000001', 'owner@test.local'),
('30000000-0000-4000-a000-000000000002', 'desk@test.local'),
('30000000-0000-4000-a000-000000000003', 'trainer@test.local'),
('30000000-0000-4000-a000-000000000004', 'partnerb@test.local'),
('30000000-0000-4000-a000-000000000005', 'member1@test.local'),
('30000000-0000-4000-a000-000000000006', 'stranger@test.local');
select app.bootstrap_owner('owner@test.local', 'Test Owner');
update public.staff set user_id = '30000000-0000-4000-a000-000000000002' where id = '00000000-0000-4000-d000-000000000002';
update public.staff set user_id = '30000000-0000-4000-a000-000000000003' where id = '00000000-0000-4000-d000-000000000003';
insert into public.staff (user_id, role, name) values ('30000000-0000-4000-a000-000000000004', 'partner', 'Partner B login');
update public.stakeholders set user_id = '30000000-0000-4000-a000-000000000004' where id = '00000000-0000-4000-c000-000000000002';
update public.members set user_id = '30000000-0000-4000-a000-000000000005' where phone = '9000000001';
select public.run_settlement(app.today());

-- Anonymous visitors see nothing ------------------------------------------------
set local role anon;
select pg_temp.login(null, null);
do $$ begin
  perform count(*) from public.members;
  raise exception 'FAIL anon read members';
exception when insufficient_privilege then raise notice 'ok  anon cannot read members';
end $$;
select pg_temp.eq('anon health check', (public.health() ->> 'ok')::boolean, true);
reset role;

-- Front desk ------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('30000000-0000-4000-a000-000000000002', 'aal1');
select pg_temp.eq('desk sees members', (select count(*) > 20 from public.members), true);
select pg_temp.eq('desk sees no expenses', (select count(*) from public.expenses), 0::bigint);
select pg_temp.eq('desk sees no settlements', (select count(*) from public.settlements), 0::bigint);
select pg_temp.eq('desk sees no payslips', (select count(*) from public.payslips), 0::bigint);
select pg_temp.eq('desk dashboard has no money totals', public.dashboard_stats() ? 'collected_month', false);
select pg_temp.eq('desk can check in', public.check_in(null, (select id from public.member_overview where status = 'active' limit 1)) ? 'ok', true);
-- Manual discount above the 5% / ₹200 limit needs approval
select pg_temp.eq('desk large discount flagged', (public.price_quote((select id from public.members where phone = '9000000003'),
  '00000000-0000-4000-a000-000000000004', null, null, 100000) ->> 'needs_approval')::boolean, true);
do $$ begin
  perform public.sell_subscription((select id from public.members where phone = '9000000003'),
    '00000000-0000-4000-a000-000000000004', null, null, 100000);
  raise exception 'FAIL desk gave a discount above limit';
exception when insufficient_privilege then raise notice 'ok  desk discount above limit refused';
end $$;
do $$ begin
  update public.plans set name = 'hacked' where id = '00000000-0000-4000-a000-000000000001';
  if found then raise exception 'FAIL desk edited a plan'; end if;
  raise notice 'ok  desk cannot edit plans';
end $$;
do $$ begin
  perform public.run_payroll(app.today());
  raise exception 'FAIL desk ran payroll';
exception when insufficient_privilege then raise notice 'ok  desk cannot run payroll';
end $$;
do $$ begin
  insert into public.invoices (number, member_id, subtotal_paise, taxable_paise, total_paise)
  values ('X', (select id from public.members limit 1), 1, 1, 1);
  raise exception 'FAIL desk inserted an invoice directly';
exception when insufficient_privilege then raise notice 'ok  invoices only through functions';
end $$;
reset role;

-- Trainer -------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('30000000-0000-4000-a000-000000000003', 'aal1');
select pg_temp.eq('trainer sees no invoices', (select count(*) from public.invoices), 0::bigint);
select pg_temp.eq('trainer sees own payslip structure only', (select count(*) from public.salary_structures), 1::bigint);
reset role;

-- Partner: needs two-step login, then sees only their own settlement line -----------
set local role authenticated;
select pg_temp.login('30000000-0000-4000-a000-000000000004', 'aal1');
select pg_temp.eq('partner without 2FA sees no settlements', (select count(*) from public.settlements), 0::bigint);
select pg_temp.login('30000000-0000-4000-a000-000000000004', 'aal2');
select pg_temp.eq('partner with 2FA sees settlement', (select count(*) from public.settlements), 1::bigint);
select pg_temp.eq('partner sees only own line', (select count(*) from public.settlement_lines), 1::bigint);
select pg_temp.eq('partner sees no member data', (select count(*) from public.members), 0::bigint);
reset role;

-- Member self-service: only their own records -------------------------------------
set local role authenticated;
select pg_temp.login('30000000-0000-4000-a000-000000000005', 'aal1');
select pg_temp.eq('member sees only self', (select count(*) from public.members), 1::bigint);
select pg_temp.eq('member sees only own invoices', (select count(distinct member_id) from public.invoices), 1::bigint);
select pg_temp.eq('member sees only own attendance', (select count(distinct member_id) <= 1 from public.attendance), true);
do $$ begin
  perform public.check_in(null, (select id from public.members limit 1));
  raise exception 'FAIL member checked in';
exception when insufficient_privilege then raise notice 'ok  member cannot use staff functions';
end $$;
reset role;

-- A stranger with a login but no staff or member record ------------------------------
set local role authenticated;
select pg_temp.login('30000000-0000-4000-a000-000000000006', 'aal2');
select pg_temp.eq('stranger sees no members', (select count(*) from public.members), 0::bigint);
select pg_temp.eq('stranger sees no settings', (select count(*) from public.settings), 0::bigint);
select pg_temp.eq('stranger has no permissions', jsonb_array_length(public.whoami() -> 'permissions'), 0);
reset role;

-- Owner: everything with 2FA; finance hidden without it --------------------------------
set local role authenticated;
select pg_temp.login('30000000-0000-4000-a000-000000000001', 'aal1');
select pg_temp.eq('owner without 2FA cannot see finance', (select count(*) from public.settlements), 0::bigint);
select pg_temp.eq('owner without 2FA still runs the desk', (select count(*) > 0 from public.members), true);
select pg_temp.login('30000000-0000-4000-a000-000000000001', 'aal2');
select pg_temp.eq('owner sees all settlement lines', (select count(*) from public.settlement_lines), 3::bigint);
update public.plans set name = 'Gym 1 month' where id = '00000000-0000-4000-a000-000000000001';
select pg_temp.eq('owner dashboard has totals', public.dashboard_stats() ? 'collected_month', true);
reset role;

-- Every change is audited, and the audit log cannot be altered
select pg_temp.eq('audit log records plan edits', (select count(*) > 0 from public.audit_log where table_name = 'plans' and op = 'UPDATE'), true);
do $$ begin
  delete from public.audit_log;
  raise exception 'FAIL audit log deleted';
exception when others then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise notice 'ok  audit log is append-only';
end $$;

rollback;
