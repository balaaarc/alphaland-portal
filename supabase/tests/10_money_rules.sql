-- Pricing, settlement and payroll calculations, checked against the worked
-- examples in the SRS (sections 4.2 and 4.3). Runs as the trusted database
-- user, so permissions are not in play here (see 20_security.sql).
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

begin;

-- A fresh member for pricing tests
insert into public.members (id, name, phone, category, gender)
values ('10000000-0000-4000-a000-000000000001', 'Test Student', '9111111111', 'student', 'male'),
       ('10000000-0000-4000-a000-000000000002', 'Test General', '9111111112', 'general', 'male');

-- 1. New general member, Gym 1 month: price 1,200 + admission 500
select pg_temp.eq('new member total', (public.price_quote('10000000-0000-4000-a000-000000000002',
  '00000000-0000-4000-a000-000000000001') ->> 'total_paise')::bigint, 170000::bigint);

-- 2. Student 10% applies to the plan only: 1,080 + 500
select pg_temp.eq('student discount', (public.price_quote('10000000-0000-4000-a000-000000000001',
  '00000000-0000-4000-a000-000000000001') ->> 'total_paise')::bigint, 158000::bigint);

-- 3. Coupon (priority 10, not stackable) beats the student rule: 15% of 1,700 = 255
select pg_temp.eq('coupon discount', (public.price_quote('10000000-0000-4000-a000-000000000001',
  '00000000-0000-4000-a000-000000000001', null, 'newyear27') ->> 'discount_paise')::bigint, 25500::bigint);

-- 4. Wrong coupon is refused at sale time
do $$ begin
  perform public.sell_subscription('10000000-0000-4000-a000-000000000002', '00000000-0000-4000-a000-000000000001',
    null, 'BOGUS');
  raise exception 'FAIL bogus coupon accepted';
exception when others then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise notice 'ok  bogus coupon refused';
end $$;

-- 5. GST inclusive 18%: 1,700 total splits into 1,440.68 taxable + 259.32 tax
update public.settings set value = value || '{"gst_enabled": true, "inclusive": true, "rate_percent": 18}' where key = 'tax';
select pg_temp.eq('gst inclusive tax', (public.price_quote('10000000-0000-4000-a000-000000000002',
  '00000000-0000-4000-a000-000000000001') ->> 'tax_paise')::bigint, 25932::bigint);
-- Exclusive: 1,700 + 18% = 2,006
update public.settings set value = value || '{"inclusive": false}' where key = 'tax';
select pg_temp.eq('gst exclusive total', (public.price_quote('10000000-0000-4000-a000-000000000002',
  '00000000-0000-4000-a000-000000000001') ->> 'total_paise')::bigint, 200600::bigint);
update public.settings set value = value || '{"gst_enabled": false}' where key = 'tax';

-- 6. A sale, then an early renewal: starts the day after expiry, ₹200 off, no admission
select public.sell_subscription('10000000-0000-4000-a000-000000000002', '00000000-0000-4000-a000-000000000001',
  app.today() - 25, null, 0, null, null, '[{"mode":"cash","amount_paise":170000}]'::jsonb) as sale1 \gset
select pg_temp.eq('first sale paid', (select status from public.invoices where id = (:'sale1'::jsonb ->> 'invoice_id')::uuid), 'paid');
select pg_temp.eq('receipt message queued', public.queue_event_message('10000000-0000-4000-a000-000000000002', 'receipt',
  (:'sale1'::jsonb ->> 'invoice_id')::uuid), true);
select pg_temp.eq('receipt shows rupees', (select body like '%₹1700 for invoice%' from public.notifications
  where member_id = '10000000-0000-4000-a000-000000000002' and event = 'receipt'), true);
select pg_temp.eq('member is expiring', (select status from public.member_overview where id = '10000000-0000-4000-a000-000000000002'), 'expiring');
select public.price_quote('10000000-0000-4000-a000-000000000002', '00000000-0000-4000-a000-000000000001') as q \gset
select pg_temp.eq('renewal start date', (:'q'::jsonb ->> 'start_date')::date, ((:'sale1'::jsonb ->> 'end_date')::date + 1));
select pg_temp.eq('renewal total with early discount', (:'q'::jsonb ->> 'total_paise')::bigint, 100000::bigint);

-- 7. Idempotency: the same key twice makes one invoice
select public.sell_subscription('10000000-0000-4000-a000-000000000001', '00000000-0000-4000-a000-000000000008',
  null, null, 0, null, null, '[]', null, 'key-1') ->> 'invoice_id' as inv1 \gset
select pg_temp.eq('idempotent sale', public.sell_subscription('10000000-0000-4000-a000-000000000001',
  '00000000-0000-4000-a000-000000000008', null, null, 0, null, null, '[]', null, 'key-1') ->> 'invoice_id', :'inv1');

-- 8. Part payment, then overpayment is refused
select public.record_payment(:'inv1'::uuid, 10000, 'cash');
select pg_temp.eq('partial status', (select status from public.invoices where id = :'inv1'::uuid), 'partial');
do $$ begin
  perform public.record_payment((select id from public.invoices where idempotency_key = 'key-1'), 99999, 'cash');
  raise exception 'FAIL overpayment accepted';
exception when others then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise notice 'ok  overpayment refused';
end $$;

-- 9. Issued invoices cannot be edited
do $$ begin
  update public.invoices set total_paise = 1 where idempotency_key = 'key-1';
  raise exception 'FAIL invoice edited';
exception when others then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise notice 'ok  invoice locked';
end $$;

-- 10. Freeze moves the end date and respects the plan allowance
select public.sell_subscription('10000000-0000-4000-a000-000000000001', '00000000-0000-4000-a000-000000000002',
  app.today() + 60, null, 0, null) ->> 'subscription_id' as sub3 \gset
select pg_temp.eq('freeze extends end', public.freeze_subscription(:'sub3'::uuid, app.today() + 70, 7, 'travel'),
  (select original_end_date + 7 from public.subscriptions where id = :'sub3'::uuid));
do $$ begin
  perform public.freeze_subscription((select id from public.subscriptions where plan_id = '00000000-0000-4000-a000-000000000002'
    and member_id = '10000000-0000-4000-a000-000000000001'), app.today() + 80, 3);
  raise exception 'FAIL second freeze allowed';
exception when others then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise notice 'ok  freeze allowance enforced';
end $$;

-- 11. Check-in: expired member refused, active member admitted
select pg_temp.eq('enquiry refused', (public.check_in(null, '10000000-0000-4000-a000-000000000001') ->> 'ok')::boolean, false);
select pg_temp.eq('active admitted', (public.check_in(null, '10000000-0000-4000-a000-000000000002') ->> 'ok')::boolean, true);
select pg_temp.eq('repeat scan is not a second visit', (public.check_in(null, '10000000-0000-4000-a000-000000000002') ->> 'already')::boolean, true);

rollback;

-- ---------------------------------------------------------------------------
-- SRS 4.2 settlement example, in an empty month (May 2030):
-- revenue 4,00,000; expenses 2,20,000 (B paid 25,000 electricity); A drew 20,000
-- ---------------------------------------------------------------------------
begin;
set local session_replication_role = replica;   -- insert a month of money directly
insert into public.invoices (id, number, member_id, issued_on, subtotal_paise, taxable_paise, total_paise, paid_paise, status)
select '20000000-0000-4000-a000-000000000001', 'TEST-1', id, '2030-05-02', 40000000, 40000000, 40000000, 40000000, 'paid'
from public.members limit 1;
set local session_replication_role = origin;
insert into public.invoice_lines (invoice_id, kind, description, unit_paise, amount_paise)
values ('20000000-0000-4000-a000-000000000001', 'plan', 'Month of sales', 40000000, 40000000);
insert into public.payments (invoice_id, member_id, paid_on, amount_paise, mode)
select id, member_id, '2030-05-02', 40000000, 'cash' from public.invoices where id = '20000000-0000-4000-a000-000000000001';
insert into public.expenses (spent_on, category, amount_paise, paid_by_stakeholder) values
('2030-05-05', 'rent', 15000000, null),
('2030-05-06', 'electricity', 2500000, '00000000-0000-4000-c000-000000000002'),
('2030-05-07', 'other', 4500000, null);
insert into public.capital_entries (stakeholder_id, entry_on, kind, amount_paise)
values ('00000000-0000-4000-c000-000000000001', '2030-05-20', 'drawing', 2000000);

select public.run_settlement('2030-05-01') as st \gset
select pg_temp.eq('settlement net profit', (select net_profit_paise from public.settlements where id = :'st'::uuid), 18000000::bigint);
select pg_temp.eq('partner A payable', (select payable_paise from public.settlement_lines where settlement_id = :'st'::uuid
  and stakeholder_id = '00000000-0000-4000-c000-000000000001'), 7000000::bigint);
select pg_temp.eq('partner B payable', (select payable_paise from public.settlement_lines where settlement_id = :'st'::uuid
  and stakeholder_id = '00000000-0000-4000-c000-000000000002'), 7900000::bigint);
select pg_temp.eq('partner C payable', (select payable_paise from public.settlement_lines where settlement_id = :'st'::uuid
  and stakeholder_id = '00000000-0000-4000-c000-000000000003'), 3600000::bigint);

select public.approve_settlement(:'st'::uuid);
do $$ begin
  perform public.run_settlement('2030-05-01');
  raise exception 'FAIL approved settlement re-run';
exception when others then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise notice 'ok  approved settlement locked';
end $$;

-- Shares must total 100
do $$ begin
  perform public.set_stakeholder_shares('2030-07-01', '[{"stakeholder_id":"00000000-0000-4000-c000-000000000001","share_percent":60}]');
  raise exception 'FAIL shares not totalling 100 accepted';
exception when others then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise notice 'ok  shares must total 100';
end $$;

-- ---------------------------------------------------------------------------
-- SRS 4.3 payroll example (May 2030): ₹15,000 fixed, 26 days, 2 unpaid
-- absences, 40 sessions at ₹150, 10% of a ₹12,000 pack, ₹500 incentive,
-- ₹2,000 advance recovery = ₹19,546
-- ---------------------------------------------------------------------------
delete from public.salary_structures where staff_id <> '00000000-0000-4000-d000-000000000003';
insert into public.staff_attendance (staff_id, work_date, status) values
('00000000-0000-4000-d000-000000000003', '2030-05-03', 'absent_unpaid'),
('00000000-0000-4000-d000-000000000003', '2030-05-04', 'absent_unpaid');
insert into public.pt_sessions (trainer_id, member_id, session_at)
select '00000000-0000-4000-d000-000000000003', (select id from public.members limit 1), timestamptz '2030-05-10 10:00+05:30' + make_interval(hours => g)
from generate_series(1, 40) g;
set local session_replication_role = replica;
insert into public.invoices (id, number, member_id, issued_on, subtotal_paise, taxable_paise, total_paise, paid_paise, status, sold_by)
select '20000000-0000-4000-a000-000000000002', 'TEST-2', id, '2030-05-12', 1200000, 1200000, 1200000, 1200000, 'paid',
  '00000000-0000-4000-d000-000000000003' from public.members limit 1;
set local session_replication_role = origin;
insert into public.invoice_lines (invoice_id, kind, description, unit_paise, amount_paise)
values ('20000000-0000-4000-a000-000000000002', 'pt', 'PT pack', 1200000, 1200000);
insert into public.payroll_adjustments (staff_id, month, kind, amount_paise, reason)
values ('00000000-0000-4000-d000-000000000003', '2030-05-01', 'incentive', 50000, '10 renewals');
insert into public.salary_advances (staff_id, given_on, amount_paise, monthly_recovery_paise)
values ('00000000-0000-4000-d000-000000000003', '2030-04-15', 600000, 200000);

select public.run_payroll('2030-05-01') as run \gset
select pg_temp.eq('payroll net pay', (select net_paise from public.payslips where run_id = :'run'::uuid
  and staff_id = '00000000-0000-4000-d000-000000000003'), 1954600::bigint);
select public.approve_payroll(:'run'::uuid);
select pg_temp.eq('advance recovered', (select recovered_paise from public.salary_advances
  where staff_id = '00000000-0000-4000-d000-000000000003' and given_on = '2030-04-15'), 200000::bigint);
select pg_temp.eq('salary posted as expense', (select amount_paise from public.expenses where source = 'payroll' and spent_on = '2030-05-31'), 1954600::bigint);

rollback;
