-- SAMPLE DATA for local development and the staging project only.
-- Every price, discount, partner share and salary here is a placeholder until
-- Bala confirms the real figures. Never load this into production.

select setseed(0.42);

-- Plans and prices --------------------------------------------------------------
insert into public.plans (id, name, kind, category, duration_months, duration_days, admission_fee_paise,
  freeze_max_days, freeze_max_times, slot_start, slot_end, pt_sessions, sort, description) values
('00000000-0000-4000-a000-000000000001', 'Gym 1 month', 'membership', 'gym', 1, null, 50000, 0, 0, null, null, null, 10, 'Full gym floor access'),
('00000000-0000-4000-a000-000000000002', 'Gym 3 months', 'membership', 'gym', 3, null, 50000, 10, 1, null, null, null, 20, 'Full gym floor access'),
('00000000-0000-4000-a000-000000000003', 'Gym 6 months', 'membership', 'gym', 6, null, 50000, 15, 1, null, null, null, 30, 'Full gym floor access'),
('00000000-0000-4000-a000-000000000004', 'Gym 12 months', 'membership', 'gym', 12, null, 0, 30, 2, null, null, null, 40, 'Full gym floor access, admission waived'),
('00000000-0000-4000-a000-000000000005', 'Gym + Cardio 1 month', 'membership', 'combo', 1, null, 50000, 0, 0, null, null, null, 50, 'Gym floor and cardio zone'),
('00000000-0000-4000-a000-000000000006', 'Morning saver 1 month', 'membership', 'gym', 1, null, 50000, 0, 0, '05:00', '11:00', null, 60, 'Entry 5 am to 11 am only'),
('00000000-0000-4000-a000-000000000007', 'PT 12 sessions', 'pt', 'pt', null, 30, 0, 0, 0, null, null, 12, 70, '12 personal training sessions within 30 days'),
('00000000-0000-4000-a000-000000000008', 'Locker 1 month', 'addon', 'addon', 1, null, 0, 0, 0, null, null, null, 80, 'Personal locker');

insert into public.plan_prices (plan_id, price_paise, effective_from) values
('00000000-0000-4000-a000-000000000001', 120000, '2026-01-01'),
('00000000-0000-4000-a000-000000000002', 330000, '2026-01-01'),
('00000000-0000-4000-a000-000000000003', 600000, '2026-01-01'),
('00000000-0000-4000-a000-000000000004', 1080000, '2026-01-01'),
('00000000-0000-4000-a000-000000000005', 160000, '2026-01-01'),
('00000000-0000-4000-a000-000000000006', 99900, '2026-01-01'),
('00000000-0000-4000-a000-000000000007', 600000, '2026-01-01'),
('00000000-0000-4000-a000-000000000008', 20000, '2026-01-01'),
-- A scheduled price rise, to show versioned prices (FR-PRC-03)
('00000000-0000-4000-a000-000000000001', 130000, '2027-01-01');

-- Discount rules and a coupon -----------------------------------------------------
insert into public.discount_rules (id, name, kind, value, applies_to, member_categories, customer_type,
  early_renewal_days, requires_coupon, stackable, priority, valid_to, max_cap_paise, notes) values
('00000000-0000-4000-b000-000000000001', 'Student 10%', 'percent', 10, array['plan'], array['student'], 'any', null, false, false, 50, null, null, 'Valid college ID needed'),
('00000000-0000-4000-b000-000000000002', 'Women 5%', 'percent', 5, array['plan'], array['women'], 'any', null, false, false, 60, null, null, null),
('00000000-0000-4000-b000-000000000003', 'Couple 5%', 'percent', 5, array['plan'], array['couple'], 'any', null, false, false, 60, null, null, null),
('00000000-0000-4000-b000-000000000004', 'Early renewal ₹200 off', 'flat', 200, array['plan'], null, 'renewal', 7, false, true, 90, null, null, 'Renew up to 7 days before expiry'),
('00000000-0000-4000-b000-000000000005', 'New Year 15%', 'percent', 15, array['plan', 'admission'], null, 'any', null, true, false, 10, '2027-01-31', 150000, 'Coupon NEWYEAR27');
insert into public.coupons (code, rule_id, usage_limit) values ('NEWYEAR27', '00000000-0000-4000-b000-000000000005', 100);

-- Partners (sample shares from the SRS example) -------------------------------------
insert into public.stakeholders (id, name, phone) values
('00000000-0000-4000-c000-000000000001', 'Partner A (sample)', '9000000101'),
('00000000-0000-4000-c000-000000000002', 'Partner B (sample)', '9000000102'),
('00000000-0000-4000-c000-000000000003', 'Partner C (sample)', '9000000103');
insert into public.stakeholder_shares (stakeholder_id, share_percent, effective_from) values
('00000000-0000-4000-c000-000000000001', 50, '2026-01-01'),
('00000000-0000-4000-c000-000000000002', 30, '2026-01-01'),
('00000000-0000-4000-c000-000000000003', 20, '2026-01-01');

-- Staff (logins are linked later with the invite flow) ---------------------------
insert into public.staff (id, role, name, phone, joined_on) values
('00000000-0000-4000-d000-000000000001', 'manager', 'Priya (sample manager)', '9000000201', '2026-01-01'),
('00000000-0000-4000-d000-000000000002', 'front_desk', 'Ravi (sample front desk)', '9000000202', '2026-01-01'),
('00000000-0000-4000-d000-000000000003', 'trainer', 'Karthik (sample trainer)', '9000000203', '2026-01-01');
insert into public.salary_structures (staff_id, fixed_paise, working_days, pt_session_paise, pt_sale_percent, plan_sale_percent) values
('00000000-0000-4000-d000-000000000001', 2500000, 26, 0, 0, 0),
('00000000-0000-4000-d000-000000000002', 1200000, 26, 0, 0, 1),
('00000000-0000-4000-d000-000000000003', 1500000, 26, 15000, 10, 0);

-- Members with a spread of statuses ----------------------------------------------
do $$
declare
  v_names text[] := array['Arun Kumar','Divya Ramesh','Senthil Murugan','Lakshmi Narayanan','Vignesh Babu','Priyanka Selvam',
    'Mohammed Irfan','Kavitha Raj','Suresh Pandian','Anitha Joseph','Rahul Dev','Meena Sundar','Prakash Velu','Sangeetha Mani',
    'Dinesh Kannan','Nithya Shree','Karthikeyan S','Revathi Bala','Ajith Kumar','Gayathri Devi','Bharath Raj','Swathi Krishnan',
    'Manoj Prabhu','Deepa Lakshmi','Saravanan T','Harini Venkat','Gokul Nath','Janani Subbu','Vijay Anand','Keerthana R'];
  v_cats text[] := array['general','general','student','general','women','general','couple','general','senior','general'];
  i int;
  v_member uuid;
  v_plan uuid;
  v_start date;
  v_res jsonb;
  v_gender text;
  v_pay bigint;
  v_today date := app.today();
begin
  for i in 1 .. array_length(v_names, 1) loop
    v_gender := case when i % 2 = 0 then 'female' else 'male' end;
    insert into public.members (name, phone, email, gender, dob, category, source, whatsapp_opt_in, privacy_accepted_at)
    values (v_names[i], '90000' || lpad(i::text, 5, '0'),
      case when i % 3 = 0 then null else lower(replace(v_names[i], ' ', '.')) || '@example.com' end,
      v_gender, date '1990-01-01' + (i * 211) % 9000,
      case when v_gender = 'female' and i % 4 = 0 then 'women' else v_cats[1 + i % 10] end,
      (array['walk_in','instagram','referral','google'])[1 + i % 4], true, now())
    returning id into v_member;

    continue when i > 27;   -- the last three stay as enquiries
    v_plan := (array['00000000-0000-4000-a000-000000000001','00000000-0000-4000-a000-000000000002',
                     '00000000-0000-4000-a000-000000000003','00000000-0000-4000-a000-000000000004',
                     '00000000-0000-4000-a000-000000000005'])[1 + i % 5]::uuid;
    -- Start dates spread so some are active, some expiring, some expired.
    v_start := v_today - (case 1 + i % 5 when 1 then 25 + i % 10 when 2 then 60 + i * 3 when 3 then 100 + i * 4
                                          when 4 then 200 + i * 5 else 10 + i end);
    v_res := public.sell_subscription(v_member, v_plan, v_start, null, 0, true,
      case when i % 4 = 0 then '00000000-0000-4000-d000-000000000003'::uuid end, '[]'::jsonb);
    -- Most pay in full, a few leave a balance.
    v_pay := (v_res ->> 'total_paise')::bigint - case when i % 7 = 0 then 50000 else 0 end;
    perform public.record_payment((v_res ->> 'invoice_id')::uuid, v_pay, (array['cash','upi','upi','card'])[1 + i % 4]);
    -- Back-date the sample sale to its start date (bypassing the lock, seed only).
    set local session_replication_role = replica;
    update public.invoices set issued_on = least(v_start, v_today) where id = (v_res ->> 'invoice_id')::uuid;
    update public.payments set paid_on = least(v_start, v_today) where invoice_id = (v_res ->> 'invoice_id')::uuid;
    set local session_replication_role = origin;

    if i % 6 = 0 then
      v_res := public.sell_subscription(v_member, '00000000-0000-4000-a000-000000000007', v_today - 5, null, 0, false,
        '00000000-0000-4000-d000-000000000003', '[]'::jsonb);
      perform public.record_payment((v_res ->> 'invoice_id')::uuid, (v_res ->> 'total_paise')::bigint, 'upi');
    end if;
  end loop;

  -- Recent visits
  insert into public.attendance (member_id, checked_in_at, method)
  select m.id, now() - make_interval(days => d, hours => (abs(hashtext(m.id::text || d)) % 10)), 'qr'
  from public.member_overview m cross join generate_series(0, 6) d
  where m.status in ('active', 'expiring') and abs(hashtext(m.id::text || d)) % 3 <> 0;

  -- Trainer PT sessions this month
  insert into public.pt_sessions (trainer_id, member_id, session_at)
  select '00000000-0000-4000-d000-000000000003', m.id, now() - make_interval(days => d)
  from public.member_overview m cross join generate_series(0, 3) d where m.current_plan_id is not null limit 12;
end $$;

-- Expenses ------------------------------------------------------------------------------
insert into public.recurring_expenses (category, amount_paise, vendor, description, day_of_month) values
('rent', 6000000, 'Building owner', 'Monthly rent', 5),
('internet', 99900, 'ISP', 'Broadband', 10);
insert into public.expenses (spent_on, category, amount_paise, vendor, description, mode, paid_by_stakeholder, is_capital, depreciation_months) values
(date_trunc('month', app.today())::date + 4, 'rent', 6000000, 'Building owner', 'Monthly rent', 'bank', null, false, null),
(date_trunc('month', app.today())::date + 7, 'electricity', 2500000, 'TANGEDCO', 'Electricity bill', 'upi', '00000000-0000-4000-c000-000000000002', false, null),
(date_trunc('month', app.today())::date + 1, 'supplies', 350000, 'Local store', 'Cleaning supplies', 'cash', null, false, null),
(date_trunc('month', app.today())::date + 2, 'equipment', 12000000, 'Fitness supplier', 'New treadmill', 'bank', '00000000-0000-4000-c000-000000000001', true, 24);
insert into public.capital_entries (stakeholder_id, entry_on, kind, amount_paise, notes) values
('00000000-0000-4000-c000-000000000001', date_trunc('month', app.today())::date + 9, 'drawing', 2000000, 'Sample drawing');

-- Staff attendance for the trainer this month (2 unpaid absences)
insert into public.staff_attendance (staff_id, work_date, status)
select '00000000-0000-4000-d000-000000000003', d::date, case when extract(day from d) in (3, 4) then 'absent_unpaid' else 'present' end
from generate_series(date_trunc('month', app.today()), app.today(), interval '1 day') d;

select public.queue_daily_reminders();

-- Phase 2 sample data (placeholders): modules on, enquiries, classes, shop,
-- equipment and feedback. Nothing here adds money, so the sample settlement
-- above is unchanged.
update public.settings set value = value || '{"classes": true, "shop": true}' where key = 'features';

insert into public.leads (name, phone, source, interested_plan_id, status, next_follow_up, notes, created_at) values
('Divya Raman', '9500000101', 'instagram', '00000000-0000-4000-a000-000000000005', 'new', app.today(), 'Asked about women''s batch timings', now() - interval '1 day'),
('Suresh Babu', '9500000102', 'walk_in', '00000000-0000-4000-a000-000000000002', 'contacted', app.today(), 'Will come with a friend', now() - interval '4 days'),
('Nisha Paul', '9500000103', 'referral', '00000000-0000-4000-a000-000000000001', 'contacted', app.today() + 2, null, now() - interval '6 days'),
('Arun Kumar', '9500000104', 'google', null, 'lost', null, 'Found it too far', now() - interval '20 days');
update public.leads set lost_reason = 'distance' where phone = '9500000104';
select public.start_trial(id, 3) from public.leads where phone = '9500000103';
insert into public.lead_followups (lead_id, outcome, next_follow_up)
select id, 'Called, interested in 3 months', app.today() from public.leads where phone = '9500000102';

insert into public.classes (name, trainer_id, weekday, start_time, duration_minutes, capacity, room) values
('Zumba', '00000000-0000-4000-d000-000000000003', 1, '07:00', 45, 15, 'Studio'),
('Zumba', '00000000-0000-4000-d000-000000000003', 3, '07:00', 45, 15, 'Studio'),
('Yoga', null, 2, '06:30', 60, 12, 'Studio'),
('Yoga', null, 4, '06:30', 60, 12, 'Studio'),
('HIIT', '00000000-0000-4000-d000-000000000003', 6, '18:00', 40, 10, 'Floor');

insert into public.products (id, name, category, price_paise, gst_percent, reorder_level) values
('00000000-0000-4000-e000-000000000001', 'Whey protein 1 kg', 'supplements', 320000, 18, 3),
('00000000-0000-4000-e000-000000000002', 'Protein shake (single)', 'drinks', 12000, 5, 10),
('00000000-0000-4000-e000-000000000003', 'AlphaLand T-shirt', 'merchandise', 49900, 5, 5),
('00000000-0000-4000-e000-000000000004', 'Shaker bottle', 'accessories', 29900, 18, 5);
-- Opening stock is counted, not bought, so it adds no expense to the sample month.
select public.stock_adjust(id, n, 'Opening stock')
from (values ('00000000-0000-4000-e000-000000000001'::uuid, 8), ('00000000-0000-4000-e000-000000000002'::uuid, 40),
             ('00000000-0000-4000-e000-000000000003'::uuid, 4), ('00000000-0000-4000-e000-000000000004'::uuid, 12)) v(id, n);
do $$ begin
  -- Sample buying prices for the margin report.
  perform set_config('app.stock_change', 'on', true);
  update public.products set cost_paise = v.c from (values ('00000000-0000-4000-e000-000000000001'::uuid, 240000), ('00000000-0000-4000-e000-000000000002'::uuid, 6000),
    ('00000000-0000-4000-e000-000000000003'::uuid, 22000), ('00000000-0000-4000-e000-000000000004'::uuid, 12000)) v(id, c)
  where products.id = v.id;
  perform set_config('app.stock_change', 'off', true);
end $$;

insert into public.equipment (name, category, brand, location, purchased_on, warranty_until, service_every_days, last_serviced_on, status) values
('Treadmill 1', 'cardio', 'Sample brand', 'Cardio area', app.today() - 400, app.today() + 330, 90, app.today() - 85, 'working'),
('Treadmill 2', 'cardio', 'Sample brand', 'Cardio area', app.today() - 20, app.today() + 710, 90, null, 'working'),
('Leg press', 'strength', 'Sample brand', 'Strength area', app.today() - 700, app.today() - 335, 120, app.today() - 60, 'working'),
('Cable crossover', 'strength', 'Sample brand', 'Strength area', app.today() - 500, null, 180, app.today() - 100, 'broken');
insert into public.equipment_logs (equipment_id, kind, description)
select id, 'breakdown', 'Left cable frayed, taped off' from public.equipment where name = 'Cable crossover';

insert into public.feedback (member_id, kind, category, rating, message, status) values
((select id from public.members where phone = '9000000002'), 'complaint', 'cleanliness', 2, 'Changing room was not cleaned in the evening.', 'open'),
((select id from public.members where phone = '9000000005'), 'suggestion', 'timing', null, 'Please open at 5 AM on weekdays.', 'in_progress'),
((select id from public.members where phone = '9000000007'), 'praise', 'staff', 5, 'Karthik is a great trainer!', 'resolved');
