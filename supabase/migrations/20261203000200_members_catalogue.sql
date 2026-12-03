-- Members, catalogue (plans, versioned prices), discount rules and coupons.

create table public.members (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null default app.default_branch() references public.branches(id),
  code text not null unique default app.next_number('member'),
  name text not null check (length(trim(name)) > 0),
  phone text not null check (phone ~ '^\+?[0-9]{10,13}$'),
  email text,
  gender text check (gender in ('male', 'female', 'other')),
  dob date,
  address text,
  emergency_name text,
  emergency_phone text,
  photo_path text,
  id_proof_type text,
  id_proof_number text,
  source text,
  category text not null default 'general',
  blood_group text,
  medical_notes text,
  health_declaration jsonb not null default '{}'::jsonb,
  whatsapp_opt_in boolean not null default true,
  marketing_opt_in boolean not null default false,
  privacy_accepted_at timestamptz,
  waiver_signed_at timestamptz,
  referred_by uuid references public.members(id),
  user_id uuid unique references auth.users(id) on delete set null,
  flag text check (flag in ('suspended', 'left')),
  notes text,
  custom jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  deleted_at timestamptz
);
create unique index members_phone_unique on public.members (phone) where deleted_at is null;
create index members_name_search on public.members using gin (to_tsvector('simple', name));
create index members_name_lower on public.members (lower(name));
create trigger members_updated before update on public.members for each row execute function app.touch_updated_at();
create trigger audit_members after insert or update or delete on public.members for each row execute function app.audit();

create table public.member_notes (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);

create table public.measurements (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  measured_on date not null default app.today(),
  weight_kg numeric(5,2),
  height_cm numeric(5,1),
  body_fat_percent numeric(4,1),
  chest_cm numeric(5,1),
  waist_cm numeric(5,1),
  arms_cm numeric(5,1),
  notes text,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
create index measurements_member on public.measurements (member_id, measured_on desc);

-- ---------------------------------------------------------------------------
-- Plans and versioned prices. A price change affects new sales only.
-- ---------------------------------------------------------------------------
create table public.plans (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null default 'membership' check (kind in ('membership', 'addon', 'pt')),
  category text not null default 'gym',
  duration_days int check (duration_days > 0),
  duration_months int check (duration_months > 0),
  admission_fee_paise bigint not null default 0 check (admission_fee_paise >= 0),
  slot_start time,
  slot_end time,
  visits_per_day int check (visits_per_day > 0),
  gender text check (gender in ('male', 'female')),
  freeze_max_days int not null default 0,
  freeze_max_times int not null default 0,
  pt_sessions int,
  description text,
  active boolean not null default true,
  sort int not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((duration_days is null) <> (duration_months is null))
);
create trigger plans_updated before update on public.plans for each row execute function app.touch_updated_at();
create trigger audit_plans after insert or update or delete on public.plans for each row execute function app.audit();

create table public.plan_prices (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.plans(id) on delete cascade,
  price_paise bigint not null check (price_paise >= 0),
  effective_from date not null default app.today(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (plan_id, effective_from)
);
create trigger audit_plan_prices after insert or update or delete on public.plan_prices for each row execute function app.audit();

create or replace function app.plan_price(p_plan uuid, p_on date) returns bigint
language sql stable security definer set search_path = '' as $$
  select price_paise from public.plan_prices
  where plan_id = p_plan and effective_from <= p_on
  order by effective_from desc limit 1
$$;

create or replace function app.plan_end_date(p_plan public.plans, p_start date) returns date
language sql immutable set search_path = '' as $$
  select case
    when p_plan.duration_months is not null then (p_start + make_interval(months => p_plan.duration_months))::date - 1
    else p_start + p_plan.duration_days - 1
  end
$$;

-- Catalogue with today's price, for the counter and the member app.
create view public.plan_catalogue with (security_invoker = true) as
select p.*, app.plan_price(p.id, app.today()) as price_paise,
  (select min(pp.effective_from) from public.plan_prices pp
     where pp.plan_id = p.id and pp.effective_from > app.today()) as next_price_from,
  (select pp.price_paise from public.plan_prices pp
     where pp.plan_id = p.id and pp.effective_from > app.today()
     order by pp.effective_from limit 1) as next_price_paise
from public.plans p;

-- ---------------------------------------------------------------------------
-- Discount rules and coupons
-- ---------------------------------------------------------------------------
create table public.discount_rules (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null check (kind in ('percent', 'flat')),
  value numeric(12,2) not null check (value > 0),          -- percent, or rupees for flat
  applies_to text[] not null default array['plan'],          -- 'plan', 'admission'
  plan_ids uuid[],
  plan_categories text[],
  member_categories text[],
  customer_type text not null default 'any' check (customer_type in ('any', 'new', 'renewal')),
  early_renewal_days int,
  min_duration_days int,
  valid_from date,
  valid_to date,
  max_cap_paise bigint,
  priority int not null default 100,
  stackable boolean not null default false,
  requires_coupon boolean not null default false,
  usage_limit_total int,
  usage_limit_per_member int,
  active boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (kind <> 'percent' or value <= 100)
);
create trigger discount_rules_updated before update on public.discount_rules for each row execute function app.touch_updated_at();
create trigger audit_discount_rules after insert or update or delete on public.discount_rules for each row execute function app.audit();

create table public.coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code = upper(code)),
  rule_id uuid not null references public.discount_rules(id) on delete cascade,
  usage_limit int,
  used_count int not null default 0,
  valid_to date,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create trigger audit_coupons after insert or update or delete on public.coupons for each row execute function app.audit();
