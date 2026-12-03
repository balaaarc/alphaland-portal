-- Phase 2, part 2: enquiries and follow-ups (FR-CRM-01/02/03/05), the class
-- timetable with booking (FR-PT-04) and member feedback (FR-OPS-04).

-- ---------------------------------------------------------------------------
-- Leads
-- ---------------------------------------------------------------------------
update public.settings set value = value || jsonb_build_object('trial_days', 3) where key = 'membership';

create table public.leads (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null default app.default_branch() references public.branches(id),
  name text not null check (length(trim(name)) > 0),
  phone text not null check (phone ~ '^\+?[0-9]{10,13}$'),
  email text,
  gender text check (gender in ('male', 'female', 'other')),
  source text,
  interested_plan_id uuid references public.plans(id),
  status text not null default 'new' check (status in ('new', 'contacted', 'trial', 'won', 'lost')),
  owner_id uuid references public.staff(id) default app.staff_id(),
  next_follow_up date default app.today(),
  trial_start date,
  trial_end date,
  lost_reason text,
  referred_by uuid references public.members(id),
  member_id uuid references public.members(id),
  converted_at timestamptz,
  notes text,
  custom jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  check (trial_end is null or trial_end >= trial_start)
);
create index leads_follow_up on public.leads (next_follow_up) where status not in ('won', 'lost');
create index leads_phone on public.leads (phone);
create trigger leads_updated before update on public.leads for each row execute function app.touch_updated_at();
create trigger audit_leads after insert or update or delete on public.leads for each row execute function app.audit();

create table public.lead_followups (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads(id) on delete cascade,
  done_at timestamptz not null default now(),
  outcome text not null,
  note text,
  next_follow_up date,
  by_staff uuid references public.staff(id) default app.staff_id()
);
create index lead_followups_lead on public.lead_followups (lead_id, done_at desc);

create or replace function public.log_followup(
  p_lead uuid, p_outcome text, p_note text default null, p_next date default null,
  p_status text default null, p_lost_reason text default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_lead public.leads;
begin
  perform app.require('leads.write');
  select * into v_lead from public.leads where id = p_lead for update;
  if v_lead.id is null then raise exception 'Enquiry not found'; end if;
  if coalesce(trim(p_outcome), '') = '' then raise exception 'Say what happened on the call or visit'; end if;
  if p_status is not null and p_status not in ('new', 'contacted', 'trial', 'lost') then
    raise exception 'Use Convert to make an enquiry a member';
  end if;
  if p_status = 'lost' and coalesce(p_lost_reason, '') = '' then raise exception 'Pick why the enquiry was lost'; end if;
  insert into public.lead_followups (lead_id, outcome, note, next_follow_up)
  values (p_lead, p_outcome, p_note, p_next);
  update public.leads set
    status = coalesce(p_status, case when status = 'new' then 'contacted' else status end),
    next_follow_up = case when coalesce(p_status, '') = 'lost' then null else p_next end,
    lost_reason = case when p_status = 'lost' then p_lost_reason else lost_reason end
  where id = p_lead;
end $$;

create or replace function public.start_trial(p_lead uuid, p_days int default null) returns date
language plpgsql security definer set search_path = '' as $$
declare
  v_days int := coalesce(p_days, (app.setting('membership') ->> 'trial_days')::int, 3);
  v_end date := app.today() + v_days - 1;
begin
  perform app.require('leads.write');
  if v_days < 1 or v_days > 30 then raise exception 'A trial is 1 to 30 days'; end if;
  update public.leads set status = 'trial', trial_start = app.today(), trial_end = v_end,
    next_follow_up = v_end
  where id = p_lead and status not in ('won');
  if not found then raise exception 'Enquiry not found or already a member'; end if;
  insert into public.lead_followups (lead_id, outcome, next_follow_up) values (p_lead, 'Free trial started for ' || v_days || ' days', v_end);
  return v_end;
end $$;

-- One click: the enquiry becomes a member (or is linked to the existing one).
create or replace function public.convert_lead(p_lead uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_lead public.leads;
  v_member uuid;
begin
  perform app.require('leads.write');
  perform app.require('members.write');
  select * into v_lead from public.leads where id = p_lead for update;
  if v_lead.id is null then raise exception 'Enquiry not found'; end if;
  if v_lead.member_id is not null then return v_lead.member_id; end if;
  select id into v_member from public.members where phone = v_lead.phone and deleted_at is null;
  if v_member is null then
    insert into public.members (name, phone, email, gender, source, referred_by, notes, custom)
    values (v_lead.name, v_lead.phone, v_lead.email, v_lead.gender, v_lead.source, v_lead.referred_by, v_lead.notes, v_lead.custom)
    returning id into v_member;
  end if;
  update public.leads set status = 'won', member_id = v_member, converted_at = now(), next_follow_up = null where id = p_lead;
  insert into public.lead_followups (lead_id, outcome) values (p_lead, 'Joined as a member');
  return v_member;
end $$;

-- Conversion by source over a period (FR-OPS-06).
create or replace function public.lead_conversion_report(p_from date, p_to date)
returns table (source text, leads bigint, trials bigint, won bigint, lost bigint, open bigint, conversion_percent numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (app.can('leads.read') and (app.can('reports.read') or app.can('leads.write'))) then
    raise exception 'Permission denied: leads.read' using errcode = '42501';
  end if;
  return query
  select coalesce(l.source, 'unknown'), count(*),
    count(*) filter (where l.trial_start is not null),
    count(*) filter (where l.status = 'won'),
    count(*) filter (where l.status = 'lost'),
    count(*) filter (where l.status not in ('won', 'lost')),
    round(100.0 * count(*) filter (where l.status = 'won') / nullif(count(*), 0), 1)
  from public.leads l
  where (l.created_at at time zone 'Asia/Kolkata')::date between p_from and p_to
  group by 1 order by 2 desc;
end $$;

-- Win-back (expired recently, not renewed) and churn risk (active, not
-- visiting) lists (FR-CRM-05).
create or replace function public.retention_lists()
returns table (list text, member_id uuid, name text, phone text, code text, plan text, paid_until date, last_visit timestamptz, days int)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_cfg jsonb := coalesce(app.setting('retention'), '{}');
  v_winback int := coalesce((v_cfg ->> 'winback_days')::int, 60);
  v_inactive int := coalesce((v_cfg ->> 'inactive_days')::int, 14);
begin
  perform app.require('members.read');
  return query
  select 'winback', m.id, m.name, m.phone, m.code, m.current_plan_name, m.paid_until, m.last_visit, (app.today() - m.paid_until)::int
  from public.member_overview m
  where m.status = 'expired' and m.paid_until >= app.today() - v_winback and m.flag is null
  union all
  select 'inactive', m.id, m.name, m.phone, m.code, m.current_plan_name, m.paid_until, m.last_visit,
    coalesce((app.today() - (m.last_visit at time zone 'Asia/Kolkata')::date), app.today() - m.current_start_date)::int
  from public.member_overview m
  where m.status in ('active', 'expiring')
    and coalesce((m.last_visit at time zone 'Asia/Kolkata')::date, m.current_start_date) <= app.today() - v_inactive
  order by 1, 9 desc;
end $$;

-- ---------------------------------------------------------------------------
-- Class timetable and booking
-- ---------------------------------------------------------------------------
create table public.classes (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null default app.default_branch() references public.branches(id),
  name text not null,
  trainer_id uuid references public.staff(id),
  weekday int not null check (weekday between 1 and 7),   -- 1 = Monday
  start_time time not null,
  duration_minutes int not null default 60 check (duration_minutes between 10 and 240),
  capacity int not null check (capacity > 0),
  room text,
  description text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create trigger audit_classes after insert or update or delete on public.classes for each row execute function app.audit();

create table public.class_bookings (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  class_date date not null,
  member_id uuid not null references public.members(id),
  status text not null default 'booked' check (status in ('booked', 'cancelled', 'attended', 'no_show')),
  booked_at timestamptz not null default now(),
  booked_by uuid default auth.uid(),
  cancelled_at timestamptz
);
create unique index class_bookings_once on public.class_bookings (class_id, class_date, member_id) where status <> 'cancelled';
create index class_bookings_day on public.class_bookings (class_date, class_id);

create or replace function app.class_starts_at(p_class public.classes, p_date date) returns timestamptz
language sql stable set search_path = '' as $$
  select (p_date + p_class.start_time) at time zone 'Asia/Kolkata'
$$;

create or replace function public.book_class(p_class uuid, p_date date, p_member uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_class public.classes;
  v_member uuid;
  v_cfg jsonb := coalesce(app.setting('classes'), '{}');
  v_status text;
  v_taken int;
  v_id uuid;
begin
  if p_member is not null and app.can('attendance.write') then
    v_member := p_member;
  else
    v_member := app.my_member_id();
    if v_member is null or (p_member is not null and p_member <> v_member) then
      raise exception 'Permission denied: attendance.write' using errcode = '42501';
    end if;
    if not coalesce((v_cfg ->> 'members_can_book')::boolean, true) then
      raise exception 'Please book classes at the front desk';
    end if;
  end if;
  -- The lock makes two people booking the last spot at once take turns.
  select * into v_class from public.classes where id = p_class and active for update;
  if v_class.id is null then raise exception 'Class not found'; end if;
  if extract(isodow from p_date) <> v_class.weekday then raise exception 'This class does not run on that day'; end if;
  if app.class_starts_at(v_class, p_date) < now() then raise exception 'This class has already started'; end if;
  if p_date > app.today() + coalesce((v_cfg ->> 'booking_days_ahead')::int, 7) then
    raise exception 'Bookings open % days ahead', coalesce((v_cfg ->> 'booking_days_ahead')::int, 7);
  end if;
  select status into v_status from public.member_overview where id = v_member;
  if v_status is null or v_status not in ('active', 'expiring') then
    raise exception 'An active membership is needed to book a class';
  end if;
  if exists (select 1 from public.class_bookings where class_id = p_class and class_date = p_date
             and member_id = v_member and status <> 'cancelled') then
    raise exception 'Already booked';
  end if;
  select count(*) into v_taken from public.class_bookings where class_id = p_class and class_date = p_date and status <> 'cancelled';
  if v_taken >= v_class.capacity then raise exception 'This class is full'; end if;
  insert into public.class_bookings (class_id, class_date, member_id) values (p_class, p_date, v_member) returning id into v_id;
  perform app.queue_member_message(v_member, 'class_booking', 'class:' || v_id,
    jsonb_build_object('class_name', v_class.name, 'class_date', to_char(p_date, 'DD-MM-YYYY'),
                       'class_time', to_char(v_class.start_time, 'HH12:MI AM')));
  return v_id;
end $$;

create or replace function public.cancel_booking(p_booking uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_b public.class_bookings;
  v_class public.classes;
  v_hours int := coalesce((app.setting('classes') ->> 'cancel_hours_before')::int, 2);
begin
  select * into v_b from public.class_bookings where id = p_booking for update;
  if v_b.id is null or v_b.status <> 'booked' then raise exception 'Booking not found'; end if;
  select * into v_class from public.classes where id = v_b.class_id;
  if not app.can('attendance.write') then
    if v_b.member_id is distinct from app.my_member_id() then
      raise exception 'Permission denied' using errcode = '42501';
    end if;
    if app.class_starts_at(v_class, v_b.class_date) - make_interval(hours => v_hours) < now() then
      raise exception 'Bookings can be cancelled up to % hours before the class', v_hours;
    end if;
  end if;
  update public.class_bookings set status = 'cancelled', cancelled_at = now() where id = p_booking;
end $$;

create or replace function public.mark_booking(p_booking uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require('attendance.write');
  if p_status not in ('attended', 'no_show', 'booked') then raise exception 'Unknown status %', p_status; end if;
  update public.class_bookings set status = p_status where id = p_booking and status <> 'cancelled';
  if not found then raise exception 'Booking not found'; end if;
end $$;

-- Every class running between two dates, with spaces left and the signed-in
-- member's own booking.
create or replace function public.class_schedule(p_from date, p_to date)
returns table (class_id uuid, class_date date, name text, start_time time, duration_minutes int, trainer text,
               room text, capacity int, booked int, my_booking uuid)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_me uuid := app.my_member_id();
begin
  if not app.is_staff() and not app.is_trusted() and v_me is null then raise exception 'Permission denied' using errcode = '42501'; end if;
  if p_to - p_from > 31 then raise exception 'Pick at most a month'; end if;
  return query
  select c.id, d::date, c.name, c.start_time, c.duration_minutes, s.name, c.room, c.capacity,
    (select count(*)::int from public.class_bookings b where b.class_id = c.id and b.class_date = d::date and b.status <> 'cancelled'),
    (select b.id from public.class_bookings b where b.class_id = c.id and b.class_date = d::date and b.status <> 'cancelled'
       and b.member_id = v_me limit 1)
  from generate_series(p_from, p_to, interval '1 day') d
  join public.classes c on c.active and c.weekday = extract(isodow from d)
  left join public.staff s on s.id = c.trainer_id
  order by d, c.start_time;
end $$;

insert into public.message_templates (event, channel, subject, body) values
('class_booking', 'whatsapp', null, 'Hi {{member_name}}, your {{class_name}} class on {{class_date}} at {{class_time}} is booked. See you there! – {{gym_name}}'),
('class_booking', 'email', 'Booked: {{class_name}} on {{class_date}}', 'Hi {{member_name}},\n\nYour {{class_name}} class on {{class_date}} at {{class_time}} is booked.\n\n{{gym_name}}'),
('class_booking', 'push', 'Class booked', '{{class_name}} on {{class_date}} at {{class_time}}.');

-- A booking by the desk shows up in the member's messages; nobody needs a
-- WhatsApp task for it, so it is not queued for the manual WhatsApp channel.
create or replace function app.skip_manual_booking_message() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.event = 'class_booking' and new.channel = 'whatsapp_manual' then
    new.status := 'skipped';
  end if;
  return new;
end $$;
create trigger notifications_skip_booking before insert on public.notifications
for each row execute function app.skip_manual_booking_message();

-- ---------------------------------------------------------------------------
-- Feedback and complaints
-- ---------------------------------------------------------------------------
create table public.feedback (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null default app.default_branch() references public.branches(id),
  member_id uuid references public.members(id),
  name text,
  phone text,
  kind text not null default 'feedback' check (kind in ('feedback', 'complaint', 'suggestion', 'praise')),
  category text,
  rating int check (rating between 1 and 5),
  message text not null check (length(trim(message)) > 0),
  status text not null default 'open' check (status in ('open', 'in_progress', 'resolved', 'closed')),
  assigned_to uuid references public.staff(id),
  resolution text,
  source text not null default 'desk' check (source in ('desk', 'member')),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  resolved_at timestamptz
);
create index feedback_status on public.feedback (status, created_at desc);
create trigger audit_feedback after insert or update or delete on public.feedback for each row execute function app.audit();

create or replace function app.feedback_rules() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' and not app.is_staff() then
    -- A member's own feedback: always theirs, always open.
    new.member_id := app.my_member_id();
    new.source := 'member';
    new.status := 'open';
    new.assigned_to := null;
    new.resolution := null;
  end if;
  if new.status in ('resolved', 'closed') and (tg_op = 'INSERT' or old.status not in ('resolved', 'closed')) then
    new.resolved_at := now();
  end if;
  return new;
end $$;
create trigger feedback_rules before insert or update on public.feedback for each row execute function app.feedback_rules();
