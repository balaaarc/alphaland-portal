-- STARTER PLANS for production: the sample plans, prices and discount rules only.
-- No members, staff, partners, expenses or other test data.
-- Every price and discount here is a PLACEHOLDER. Change them in the portal under
-- Plans & prices and Discounts before the desk sells anything.
-- Safe to run once on a new production database (SQL Editor, paste and run).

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
('00000000-0000-4000-a000-000000000008', 20000, '2026-01-01');

-- Discount rules -------------------------------------------------------------------
insert into public.discount_rules (id, name, kind, value, applies_to, member_categories, customer_type,
  early_renewal_days, requires_coupon, stackable, priority, valid_to, max_cap_paise, notes) values
('00000000-0000-4000-b000-000000000001', 'Student 10%', 'percent', 10, array['plan'], array['student'], 'any', null, false, false, 50, null, null, 'Valid college ID needed'),
('00000000-0000-4000-b000-000000000002', 'Women 5%', 'percent', 5, array['plan'], array['women'], 'any', null, false, false, 60, null, null, null),
('00000000-0000-4000-b000-000000000003', 'Couple 5%', 'percent', 5, array['plan'], array['couple'], 'any', null, false, false, 60, null, null, null),
('00000000-0000-4000-b000-000000000004', 'Early renewal ₹200 off', 'flat', 200, array['plan'], null, 'renewal', 7, false, true, 90, null, null, 'Renew up to 7 days before expiry');
