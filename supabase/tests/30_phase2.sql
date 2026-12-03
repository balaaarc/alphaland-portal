-- Phase 2: refunds, import, offline and self check-in, leads, classes, shop,
-- equipment, feedback, payment links and the WhatsApp inbox.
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

create or replace function pg_temp.login(p_user uuid, p_aal text default 'aal2') returns void
language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text, false)
$$;
grant execute on all functions in schema pg_temp to authenticated, anon;

begin;
insert into public.members (id, name, phone, category, gender)
values ('50000000-0000-4000-a000-000000000001', 'Refund Test', '9222222201', 'general', 'female'),
       ('50000000-0000-4000-a000-000000000002', 'Class Test', '9222222202', 'general', 'male');

-- Refunds ----------------------------------------------------------------------------
create temp table t (k text primary key, v jsonb);
grant all on t to authenticated;
insert into t select 'sale', public.sell_subscription('50000000-0000-4000-a000-000000000001',
  '00000000-0000-4000-a000-000000000001', null, null, 0, null, null, '[{"mode":"cash","amount_paise":170000}]');
select public.run_settlement(app.today());
insert into t select 'rev_before', to_jsonb((select revenue_paise from public.settlements where period_start = date_trunc('month', app.today())));
do $$ begin
  perform public.refund_invoice((select (v ->> 'invoice_id')::uuid from t where k = 'sale'), 200000, 'cash', 'too much');
  raise exception 'FAIL refund above paid';
exception when others then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise notice 'ok  refund cannot exceed what was paid';
end $$;
insert into t select 'refund', public.refund_invoice((select (v ->> 'invoice_id')::uuid from t where k = 'sale'), 50000, 'cash', 'Membership cancelled', true);
select pg_temp.eq('credit note numbered', (select v ->> 'number' from t where k = 'refund') like 'CN/%', true);
select pg_temp.eq('plan cancelled with refund', (select status from public.subscriptions where id = (select (v ->> 'subscription_id')::uuid from t where k = 'sale')), 'cancelled');
select pg_temp.eq('invoice cancelled with refund', (select status from public.invoices where id = (select (v ->> 'invoice_id')::uuid from t where k = 'sale')), 'cancelled');
select public.run_settlement(app.today());
select pg_temp.eq('settlement revenue net of refund',
  (select revenue_paise from public.settlements where period_start = date_trunc('month', app.today())),
  (select (v #>> '{}')::bigint - 50000 from t where k = 'rev_before'));
select pg_temp.eq('P&L shows the refund', (public.profit_and_loss(date_trunc('month', app.today())::date, app.today()) -> 'revenue' ->> 'refunds')::bigint, -50000::bigint);

-- Import ---------------------------------------------------------------------------
insert into t select 'dry', public.import_members('[
  {"name":"Imported One","phone":"+91 98765 00001","plan":"Gym 1 month","start_date":"2026-11-01","end_date":"2027-01-10","amount_paid":"1200"},
  {"name":"","phone":"9876500002"},
  {"name":"Bad Phone","phone":"12345"},
  {"name":"Owes Money","phone":"9876500004","balance_due":"300","gender":"F"},
  {"name":"No Such Plan","phone":"9876500005","plan":"Platinum","end_date":"2027-01-10"}
]'::jsonb, true);
select pg_temp.eq('dry run finds 3 errors', jsonb_array_length((select v -> 'errors' from t where k = 'dry')), 3);
select pg_temp.eq('dry run saves nothing', (select count(*) from public.members where phone like '98765000%'), 0::bigint);
insert into t select 'real', public.import_members('[
  {"name":"Imported One","phone":"+91 98765 00001","plan":"Gym 1 month","start_date":"2026-11-01","end_date":"2027-01-10","amount_paid":"1200"},
  {"name":"Owes Money","phone":"9876500004","balance_due":"300","gender":"F"}
]'::jsonb, false);
select pg_temp.eq('import saves members', (select count(*) from public.members where phone like '98765000%'), 2::bigint);
select pg_temp.eq('imported plan end date', (select paid_until from public.member_overview where phone = '9876500001'), '2027-01-10'::date);
select pg_temp.eq('imported plan has no invoice', (select count(*) from public.invoices i join public.members m on m.id = i.member_id where m.phone = '9876500001'), 0::bigint);
select pg_temp.eq('opening balance becomes dues', (select due_paise from public.member_overview where phone = '9876500004'), 30000::bigint);
select pg_temp.eq('duplicate phone refused on import', jsonb_array_length(public.import_members('[{"name":"Again","phone":"9876500004"}]', true) -> 'errors'), 1);

-- Offline check-in ---------------------------------------------------------------------
-- Imported One has a plan; a scan from 2 hours ago syncs with its own time.
select pg_temp.eq('offline check-in syncs', (public.check_in(null, (select id from public.members where phone = '9876500001'), 'offline', false,
  now() - interval '2 hours') ->> 'ok')::boolean, true);
select pg_temp.eq('offline check-in keeps scan time', (select checked_in_at < now() - interval '119 minutes'
  from public.attendance a join public.members m on m.id = a.member_id where m.phone = '9876500001' order by checked_in_at desc limit 1), true);
select pg_temp.eq('same scan synced twice is not doubled', (public.check_in(null, (select id from public.members where phone = '9876500001'), 'offline', false,
  now() - interval '2 hours') ->> 'already')::boolean, true);
do $$ begin
  perform public.check_in(null, (select id from public.members where phone = '9876500001'), 'offline', false, now() - interval '10 days');
  raise exception 'FAIL very old offline check-in accepted';
exception when others then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise notice 'ok  offline check-in older than the limit refused';
end $$;
select pg_temp.eq('offline check-in for a day with no plan refused',
  (public.check_in(null, '50000000-0000-4000-a000-000000000002', 'offline', false, now() - interval '1 day') ->> 'ok')::boolean, false);

-- Leads ---------------------------------------------------------------------------------
insert into public.leads (id, name, phone, source, interested_plan_id)
values ('51000000-0000-4000-a000-000000000001', 'Walk In', '9333333301', 'walk_in', '00000000-0000-4000-a000-000000000001');
select public.log_followup('51000000-0000-4000-a000-000000000001', 'Called, coming Saturday', null, app.today() + 2);
select pg_temp.eq('follow-up moves lead to contacted', (select status from public.leads where id = '51000000-0000-4000-a000-000000000001'), 'contacted');
select pg_temp.eq('trial ends after 3 days', public.start_trial('51000000-0000-4000-a000-000000000001'), app.today() + 2);
insert into t select 'member', to_jsonb(public.convert_lead('51000000-0000-4000-a000-000000000001'));
select pg_temp.eq('converted lead is a member', (select name from public.members where id = (select (v #>> '{}')::uuid from t where k = 'member')), 'Walk In');
select pg_temp.eq('converting twice gives the same member', public.convert_lead('51000000-0000-4000-a000-000000000001'), (select (v #>> '{}')::uuid from t where k = 'member'));
select pg_temp.eq('conversion report counts the win', (select won from public.lead_conversion_report(app.today() - 1, app.today()) where source = 'walk_in'), 1::bigint);
select pg_temp.eq('win-back list has expired members', (select count(*) > 0 from public.retention_lists() where list = 'winback'), true);

-- Classes ---------------------------------------------------------------------------------
select public.sell_subscription('50000000-0000-4000-a000-000000000002', '00000000-0000-4000-a000-000000000001',
  null, null, 0, null, null, '[{"mode":"upi","amount_paise":170000}]');
insert into public.classes (id, name, weekday, start_time, capacity)
values ('52000000-0000-4000-a000-000000000001', 'Zumba', extract(isodow from app.today() + 1)::int, '07:00', 1);
insert into t select 'booking', to_jsonb(public.book_class('52000000-0000-4000-a000-000000000001', app.today() + 1, '50000000-0000-4000-a000-000000000002'));
select pg_temp.eq('schedule shows one booked', (select booked from public.class_schedule(app.today() + 1, app.today() + 1)
  where class_id = '52000000-0000-4000-a000-000000000001'), 1);
do $$ begin
  perform public.book_class('52000000-0000-4000-a000-000000000001', app.today() + 1, (select id from public.members where phone = '9876500001'));
  raise exception 'FAIL booked a full class';
exception when others then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise notice 'ok  full class refused (%)', sqlerrm;
end $$;
do $$ begin
  perform public.book_class('52000000-0000-4000-a000-000000000001', app.today() + 2, '50000000-0000-4000-a000-000000000002');
  raise exception 'FAIL booked on the wrong weekday';
exception when others then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise notice 'ok  wrong weekday refused';
end $$;
select public.cancel_booking((select (v #>> '{}')::uuid from t where k = 'booking'));
select pg_temp.eq('cancelled booking frees the spot', (select booked from public.class_schedule(app.today() + 1, app.today() + 1)
  where class_id = '52000000-0000-4000-a000-000000000001'), 0);

-- Shop --------------------------------------------------------------------------------------
insert into public.products (id, name, price_paise, gst_percent) values
('53000000-0000-4000-a000-000000000001', 'Whey 1kg', 250000, 18),
('53000000-0000-4000-a000-000000000002', 'Shaker', 30000, null);
select public.stock_purchase('53000000-0000-4000-a000-000000000001', 10, 180000, 'Supplier');
select public.stock_purchase('53000000-0000-4000-a000-000000000001', 10, 200000, 'Supplier');
select pg_temp.eq('average cost after two purchases', (select cost_paise from public.products where id = '53000000-0000-4000-a000-000000000001'), 190000::bigint);
select pg_temp.eq('stock purchase is an expense', (select sum(amount_paise) from public.expenses where category = 'shop_stock'), 3800000::numeric);
do $$ begin
  update public.products set stock = 999 where id = '53000000-0000-4000-a000-000000000001';
  raise exception 'FAIL stock edited by hand';
exception when others then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise notice 'ok  stock changes only through purchases and sales';
end $$;
do $$ begin
  perform public.sell_products('[{"product_id":"53000000-0000-4000-a000-000000000002","quantity":1}]');
  raise exception 'FAIL sold with no stock';
exception when others then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise notice 'ok  cannot sell what is not in stock';
end $$;
-- GST off (the default): 2 x 2,500 - 200 discount = 4,800
insert into t select 'shop', public.sell_products('[{"product_id":"53000000-0000-4000-a000-000000000001","quantity":2}]',
  null, 'Walk-in', null, 20000, '[{"mode":"cash","amount_paise":480000}]', 'shop-key-1');
select pg_temp.eq('shop sale total', (select (v ->> 'total_paise')::bigint from t where k = 'shop'), 480000::bigint);
select pg_temp.eq('walk-in invoice has no member', (select member_id is null and status = 'paid' from public.invoices where id = (select (v ->> 'invoice_id')::uuid from t where k = 'shop')), true);
select pg_temp.eq('sale takes stock', (select stock from public.products where id = '53000000-0000-4000-a000-000000000001'), 18);
select pg_temp.eq('same sale repeated is not doubled', (public.sell_products('[{"product_id":"53000000-0000-4000-a000-000000000001","quantity":2}]',
  null, 'Walk-in', null, 20000, '[]', 'shop-key-1') ->> 'repeated')::boolean, true);
select pg_temp.eq('margin = revenue - average cost', (select margin_paise from public.shop_report(app.today(), app.today())
  where product_id = '53000000-0000-4000-a000-000000000001'), 480000::bigint - 2 * 190000);
select pg_temp.eq('shop revenue stream in P&L', (public.profit_and_loss(app.today(), app.today()) -> 'revenue' ->> 'shop')::bigint, 480000::bigint);
-- With GST inclusive at 18%: 2,500 holds 381.36 tax
update public.settings set value = value || '{"gst_enabled": true, "inclusive": true}' where key = 'tax';
do $$ begin
  perform public.sell_products('[{"product_id":"53000000-0000-4000-a000-000000000001","quantity":1}]');
  raise exception 'FAIL walk-in left unpaid';
exception when others then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise notice 'ok  walk-in customers pay in full';
end $$;
insert into t select 'shop_gst', public.sell_products('[{"product_id":"53000000-0000-4000-a000-000000000001","quantity":1}]',
  '50000000-0000-4000-a000-000000000002');
select pg_temp.eq('GST inside shop price', (select tax_paise from public.invoices where id = (select (v ->> 'invoice_id')::uuid from t where k = 'shop_gst')), 38136::bigint);
update public.settings set value = value || '{"gst_enabled": false}' where key = 'tax';

-- Equipment ----------------------------------------------------------------------------------
insert into public.equipment (id, name, service_every_days) values ('54000000-0000-4000-a000-000000000001', 'Treadmill 1', 90);
select public.log_equipment('54000000-0000-4000-a000-000000000001', 'breakdown', 'Belt slipping');
select pg_temp.eq('breakdown marks broken', (select status from public.equipment where id = '54000000-0000-4000-a000-000000000001'), 'broken');
select public.log_equipment('54000000-0000-4000-a000-000000000001', 'service', 'Belt replaced', 150000);
select pg_temp.eq('service puts it back to working', (select status = 'working' and last_serviced_on = app.today() from public.equipment where id = '54000000-0000-4000-a000-000000000001'), true);
select pg_temp.eq('service cost is a maintenance expense', (select count(*) from public.expenses where category = 'maintenance' and amount_paise = 150000), 1::bigint);

-- Payment links (server side) --------------------------------------------------------------
do $$ begin
  perform public.prepare_payment_link(null, '00000000-0000-4000-a000-000000000001', '50000000-0000-4000-a000-000000000002');
  raise exception 'FAIL link made while online payments are off';
exception when others then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise notice 'ok  payment links need online payments switched on';
end $$;
update public.settings set value = value || '{"enabled": true}' where key = 'online_payments';
insert into t select 'dues_link', public.prepare_payment_link((select i.id from public.invoices i join public.members m on m.id = i.member_id where m.phone = '9876500004'));
select pg_temp.eq('dues link is for the balance', (select (v ->> 'amount_paise')::bigint from t where k = 'dues_link'), 30000::bigint);
select public.attach_payment_link((select (v ->> 'id')::uuid from t where k = 'dues_link'), 'plink_dues', 'https://rzp.io/x');
select public.settle_payment_link('plink_dues', 'pay_1', 30000, 708);
select public.settle_payment_link('plink_dues', 'pay_1', 30000, 708);
select pg_temp.eq('paid link clears dues once', (select due_paise from public.member_overview where phone = '9876500004'), 0::bigint);
select pg_temp.eq('gateway fee recorded once', (select count(*) from public.expenses where category = 'gateway_fees'), 1::bigint);
insert into t select 'renew_link', public.prepare_payment_link(null, '00000000-0000-4000-a000-000000000001', '50000000-0000-4000-a000-000000000002');
select public.attach_payment_link((select (v ->> 'id')::uuid from t where k = 'renew_link'), 'plink_renew', 'https://rzp.io/y');
select pg_temp.eq('renewal link sells the plan', (public.settle_payment_link('plink_renew', 'pay_2',
  (select (v ->> 'amount_paise')::bigint from t where k = 'renew_link')) ->> 'ok')::boolean, true);
select pg_temp.eq('renewal paid in full', (select status from public.invoices where idempotency_key = 'rzp:pay_2'), 'paid');
select pg_temp.eq('renewal extends the plan', (select count(*) from public.subscriptions where member_id = '50000000-0000-4000-a000-000000000002' and status = 'active'), 2::bigint);

-- WhatsApp inbox (server side) ---------------------------------------------------------------
select public.record_whatsapp_inbound('919876500004', 'wamid.1', 'What time do you open?');
select public.record_whatsapp_inbound('919876500004', 'wamid.1', 'What time do you open?');
select pg_temp.eq('inbound message stored once and matched', (select count(*) from public.whatsapp_messages where member_id is not null), 1::bigint);
insert into public.whatsapp_messages (phone, direction, body, wa_message_id, status) values ('9876500004', 'out', '6 AM', 'wamid.2', 'sent');
select public.record_whatsapp_status('wamid.2', 'read');
select public.record_whatsapp_status('wamid.2', 'delivered');
select pg_temp.eq('status never steps back', (select status from public.whatsapp_messages where wa_message_id = 'wamid.2'), 'read');
select pg_temp.eq('reply window open', (select window_open from public.whatsapp_conversations() where phone = '9876500004'), true);

-- Permissions -------------------------------------------------------------------------------------
insert into auth.users (id, email) values
('60000000-0000-4000-a000-000000000002', 'desk2@test.local'),
('60000000-0000-4000-a000-000000000003', 'trainer2@test.local'),
('60000000-0000-4000-a000-000000000005', 'member2@test.local');
update public.staff set user_id = '60000000-0000-4000-a000-000000000002' where id = '00000000-0000-4000-d000-000000000002';
update public.staff set user_id = '60000000-0000-4000-a000-000000000003' where id = '00000000-0000-4000-d000-000000000003';
update public.members set user_id = '60000000-0000-4000-a000-000000000005' where id = '50000000-0000-4000-a000-000000000002';

set local role authenticated;
select pg_temp.login('60000000-0000-4000-a000-000000000002', 'aal1');
select pg_temp.eq('desk sees leads', (select count(*) > 0 from public.leads), true);
select pg_temp.eq('desk sells in the shop', (select count(*) > 0 from public.products), true);
select pg_temp.eq('desk cannot see stock costs', (select count(*) from public.stock_moves), 0::bigint);
do $$ begin
  perform public.shop_report(app.today(), app.today());
  raise exception 'FAIL desk saw shop margins';
exception when insufficient_privilege then raise notice 'ok  desk cannot see margins';
end $$;
do $$ begin
  perform public.import_members('[]', true);
  raise exception 'FAIL desk imported members';
exception when insufficient_privilege then raise notice 'ok  desk cannot import members';
end $$;
do $$ begin
  perform public.refund_invoice((select id from public.invoices limit 1), 100, 'cash', 'x');
  raise exception 'FAIL desk refunded';
exception when insufficient_privilege then raise notice 'ok  desk cannot refund';
end $$;
do $$ begin
  perform public.settle_payment_link('plink_dues', 'pay_x', 100);
  raise exception 'FAIL browser settled a payment link';
exception when insufficient_privilege then raise notice 'ok  only the server confirms payments';
end $$;
select pg_temp.eq('desk can report a breakdown', public.log_equipment('54000000-0000-4000-a000-000000000001', 'breakdown', 'Display dead') is not null, true);
do $$ begin
  perform public.log_equipment('54000000-0000-4000-a000-000000000001', 'repair', 'Fixed', 5000);
  raise exception 'FAIL desk booked a repair expense';
exception when insufficient_privilege then raise notice 'ok  repair costs need expense permission';
end $$;
reset role;

set local role authenticated;
select pg_temp.login('60000000-0000-4000-a000-000000000003', 'aal1');
select pg_temp.eq('trainer sees no shop', (select count(*) from public.products), 0::bigint);
select pg_temp.eq('trainer sees no inbox', (select count(*) from public.whatsapp_messages), 0::bigint);
reset role;

set local role authenticated;
select pg_temp.login('60000000-0000-4000-a000-000000000005', 'aal1');
select pg_temp.eq('member sees classes', (select count(*) > 0 from public.classes), true);
select pg_temp.eq('member books own class', public.book_class('52000000-0000-4000-a000-000000000001', app.today() + 1) is not null, true);
select pg_temp.eq('member sees own booking in schedule', (select my_booking is not null from public.class_schedule(app.today() + 1, app.today() + 1)
  where class_id = '52000000-0000-4000-a000-000000000001'), true);
do $$ begin
  perform public.book_class('52000000-0000-4000-a000-000000000001', app.today() + 1, '50000000-0000-4000-a000-000000000001');
  raise exception 'FAIL member booked for someone else';
exception when insufficient_privilege then raise notice 'ok  member cannot book for others';
end $$;
insert into public.feedback (message, kind, member_id, status) values ('AC is too cold', 'complaint', null, 'resolved');
select pg_temp.eq('member feedback is theirs and open', (select member_id = '50000000-0000-4000-a000-000000000002' and status = 'open' and source = 'member'
  from public.feedback where message = 'AC is too cold'), true);
select pg_temp.eq('member sees no leads', (select count(*) from public.leads), 0::bigint);
select pg_temp.eq('member sees no walk-in invoices', (select count(*) from public.invoices where member_id is null), 0::bigint);
select pg_temp.eq('member sees own payment links', (select count(*) from public.payment_links), 1::bigint);
select pg_temp.eq('member config has no secrets', public.app_config() -> 'online_payments' ? 'enabled' and not (public.app_config()::text like '%gym_qr_token%'), true);
select pg_temp.eq('self check-in off by default', (public.self_check_in('anything') ->> 'ok')::boolean, false);
reset role;
update public.settings set value = value || '{"self_checkin": true}' where key = 'checkin';
set local role authenticated;
select pg_temp.login('60000000-0000-4000-a000-000000000005', 'aal1');
select pg_temp.eq('self check-in with the wrong code', (public.self_check_in('wrong') ->> 'ok')::boolean, false);
reset role;
insert into t values ('token', to_jsonb((select value ->> 'gym_qr_token' from public.settings where key = 'checkin')));
set local role authenticated;
select pg_temp.login('60000000-0000-4000-a000-000000000005', 'aal1');
select pg_temp.eq('self check-in with the gym code', (public.self_check_in((select v #>> '{}' from t where k = 'token')) ->> 'ok')::boolean, true);
do $$ begin
  perform public.prepare_payment_link(null, '00000000-0000-4000-a000-000000000001', '50000000-0000-4000-a000-000000000001');
  raise exception 'FAIL member made a link for someone else';
exception when insufficient_privilege then raise notice 'ok  member pays only for themselves';
end $$;
select pg_temp.eq('member gets own renewal price', (public.prepare_payment_link(null, '00000000-0000-4000-a000-000000000001') ->> 'amount_paise')::bigint > 0, true);
reset role;

-- A new login claims the member record with the same email, once.
insert into auth.users (id, email) values ('60000000-0000-4000-a000-000000000009', 'claim@test.local');
update public.members set email = 'Claim@Test.local' where id = '50000000-0000-4000-a000-000000000001';
set local role authenticated;
select pg_temp.login('60000000-0000-4000-a000-000000000009', 'aal1');
select pg_temp.eq('login claims member by email', (public.claim_membership() ->> 'member_id')::uuid, '50000000-0000-4000-a000-000000000001'::uuid);
select pg_temp.eq('claimed member sees self', (select count(*) from public.members), 1::bigint);
reset role;

rollback;
