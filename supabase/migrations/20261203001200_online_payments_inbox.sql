-- Phase 2, part 4: Razorpay payment links (FR-PAY-04) and the two-way
-- WhatsApp inbox (FR-NTF-08). Both stay switched off in Settings until the
-- accounts exist; the Edge Functions do the talking to Razorpay and Meta.

-- The price engine without the staff check, so a member can see what their
-- own renewal costs. public.price_quote stays the staff entry point.
do $$
declare
  v_def text := pg_get_functiondef('public.price_quote(uuid, uuid, date, text, bigint, boolean)'::regprocedure);
begin
  v_def := replace(v_def, 'FUNCTION public.price_quote(', 'FUNCTION app.quote_core(');
  if position('perform app.require(''sales.create'');' in v_def) = 0 then
    raise exception 'price_quote changed; update this migration';
  end if;
  v_def := replace(v_def, 'perform app.require(''sales.create'');', '');
  execute v_def;
end $$;

-- ---------------------------------------------------------------------------
-- Payment links
-- ---------------------------------------------------------------------------
create table public.payment_links (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id),
  purpose text not null check (purpose in ('dues', 'renewal')),
  invoice_id uuid references public.invoices(id),       -- dues: the invoice being paid; renewal: filled when paid
  plan_id uuid references public.plans(id),
  amount_paise bigint not null check (amount_paise >= 100),
  description text not null,
  provider text not null default 'razorpay',
  provider_link_id text unique,
  short_url text,
  status text not null default 'draft' check (status in ('draft', 'created', 'paid', 'expired', 'cancelled', 'failed')),
  expires_at timestamptz,
  provider_payment_id text unique,
  paid_paise bigint,
  fee_paise bigint,
  paid_at timestamptz,
  error text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index payment_links_member on public.payment_links (member_id, created_at desc);

create or replace function public.prepare_payment_link(p_invoice uuid default null, p_plan uuid default null, p_member uuid default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_cfg jsonb := coalesce(app.setting('online_payments'), '{}');
  v_member uuid;
  v_inv public.invoices;
  v_q jsonb;
  v_m public.members;
  v_amount bigint;
  v_desc text;
  v_id uuid;
begin
  if not coalesce((v_cfg ->> 'enabled')::boolean, false) then
    raise exception 'Online payments are switched off in Settings';
  end if;
  if app.can('payments.create') then
    v_member := p_member;
  else
    v_member := app.my_member_id();
    if v_member is null or (p_member is not null and p_member <> v_member) then
      raise exception 'Permission denied: payments.create' using errcode = '42501';
    end if;
    if p_plan is not null and not coalesce((v_cfg ->> 'members_can_renew')::boolean, true) then
      raise exception 'Please renew at the front desk';
    end if;
  end if;

  if p_invoice is not null then
    select * into v_inv from public.invoices where id = p_invoice;
    if v_inv.id is null or (v_member is not null and v_inv.member_id <> v_member) then raise exception 'Invoice not found'; end if;
    if v_inv.status not in ('issued', 'partial') then raise exception 'Nothing is due on this invoice'; end if;
    v_member := v_inv.member_id;
    v_amount := v_inv.total_paise - v_inv.paid_paise;
    v_desc := 'Balance for invoice ' || v_inv.number;
  elsif p_plan is not null then
    if v_member is null then raise exception 'Choose a member first'; end if;
    v_q := app.quote_core(v_member, p_plan, null, null, 0, null);
    v_amount := (v_q ->> 'total_paise')::bigint;
    v_desc := (v_q ->> 'plan_name') || ' from ' || to_char((v_q ->> 'start_date')::date, 'DD-MM-YYYY');
  else
    raise exception 'Choose an invoice or a plan';
  end if;
  if v_amount < 100 then raise exception 'Nothing to pay'; end if;
  select * into v_m from public.members where id = v_member;

  insert into public.payment_links (member_id, purpose, invoice_id, plan_id, amount_paise, description, expires_at)
  values (v_member, case when p_invoice is not null then 'dues' else 'renewal' end, p_invoice,
          case when p_invoice is null then p_plan end, v_amount, v_desc,
          now() + make_interval(days => coalesce((v_cfg ->> 'link_expiry_days')::int, 7)))
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'amount_paise', v_amount, 'description', v_desc,
    'member', jsonb_build_object('name', v_m.name, 'phone', v_m.phone, 'email', v_m.email, 'code', v_m.code),
    'expires_at', now() + make_interval(days => coalesce((v_cfg ->> 'link_expiry_days')::int, 7)),
    'quote', v_q);
end $$;

-- Called by the payment-link Edge Function with the service key.
create or replace function public.attach_payment_link(p_id uuid, p_provider_link_id text, p_short_url text, p_error text default null)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_trusted() then raise exception 'Server only' using errcode = '42501'; end if;
  update public.payment_links
  set provider_link_id = p_provider_link_id, short_url = p_short_url,
      status = case when p_error is null then 'created' else 'failed' end, error = p_error
  where id = p_id and status = 'draft';
end $$;

-- Called by the Razorpay webhook after its signature is checked. Safe to call
-- twice for the same payment: the second call changes nothing.
create or replace function public.settle_payment_link(
  p_provider_link_id text, p_payment_id text, p_amount_paise bigint, p_fee_paise bigint default 0, p_method text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_link public.payment_links;
  v_inv public.invoices;
  v_pay bigint;
  v_sale jsonb;
  v_invoice uuid;
  v_cfg jsonb := coalesce(app.setting('online_payments'), '{}');
begin
  if not app.is_trusted() then raise exception 'Server only' using errcode = '42501'; end if;
  select * into v_link from public.payment_links where provider_link_id = p_provider_link_id for update;
  if v_link.id is null then raise exception 'Unknown payment link %', p_provider_link_id; end if;
  if v_link.status = 'paid' then
    return jsonb_build_object('ok', true, 'repeated', true, 'invoice_id', v_link.invoice_id);
  end if;

  if v_link.purpose = 'dues' then
    select * into v_inv from public.invoices where id = v_link.invoice_id for update;
    v_pay := least(p_amount_paise, v_inv.total_paise - v_inv.paid_paise);
    if v_pay > 0 then
      perform app.add_payment(v_inv.id, v_pay, 'link', 'Razorpay ' || p_payment_id, null, null);
    end if;
    v_invoice := v_inv.id;
  else
    v_sale := public.sell_subscription(v_link.member_id, v_link.plan_id, null, null, 0, null, null,
      jsonb_build_array(jsonb_build_object('mode', 'link', 'amount_paise',
        least(p_amount_paise, (app.quote_core(v_link.member_id, v_link.plan_id, null, null, 0, null) ->> 'total_paise')::bigint),
        'reference', 'Razorpay ' || p_payment_id)),
      'Paid online', 'rzp:' || p_payment_id);
    v_invoice := (v_sale ->> 'invoice_id')::uuid;
    v_pay := p_amount_paise;
  end if;

  if coalesce(p_fee_paise, 0) > 0 and coalesce((v_cfg ->> 'fee_as_expense')::boolean, true) then
    insert into public.expenses (category, amount_paise, vendor, description, mode, status, source, source_id)
    values ('gateway_fees', p_fee_paise, 'Razorpay', 'Fee on ' || p_payment_id, 'bank', 'approved', 'gateway', v_link.id);
  end if;

  update public.payment_links set status = 'paid', provider_payment_id = p_payment_id, paid_paise = p_amount_paise,
    fee_paise = p_fee_paise, paid_at = now(), invoice_id = v_invoice
  where id = v_link.id;

  perform app.queue_member_message(v_link.member_id, 'receipt', 'receipt:rzp:' || p_payment_id,
    jsonb_build_object('invoice_number', (select number from public.invoices where id = v_invoice),
      'amount', app.rupees_text(p_amount_paise),
      'due_amount', app.rupees_text((select total_paise - paid_paise from public.invoices where id = v_invoice))));
  return jsonb_build_object('ok', true, 'invoice_id', v_invoice);
end $$;

create or replace function public.expire_payment_link(p_provider_link_id text, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_trusted() then raise exception 'Server only' using errcode = '42501'; end if;
  if p_status not in ('expired', 'cancelled') then raise exception 'Unknown status %', p_status; end if;
  update public.payment_links set status = p_status where provider_link_id = p_provider_link_id and status = 'created';
end $$;

-- ---------------------------------------------------------------------------
-- WhatsApp inbox
-- ---------------------------------------------------------------------------
create table public.whatsapp_messages (
  id uuid primary key default gen_random_uuid(),
  phone text not null,                                  -- 10 digits, no country code
  member_id uuid references public.members(id),
  direction text not null check (direction in ('in', 'out')),
  body text not null,
  wa_message_id text unique,
  status text not null default 'received' check (status in ('received', 'sent', 'delivered', 'read', 'failed')),
  error text,
  sent_by uuid references public.staff(id),
  read_by_staff_at timestamptz,
  created_at timestamptz not null default now()
);
create index whatsapp_messages_phone on public.whatsapp_messages (phone, created_at desc);

create or replace function app.phone10(p text) returns text
language sql immutable set search_path = '' as $$
  select right(regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g'), 10)
$$;

create or replace function public.record_whatsapp_inbound(p_from text, p_wa_message_id text, p_body text, p_at timestamptz default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_phone text := app.phone10(p_from);
  v_id uuid;
begin
  if not app.is_trusted() then raise exception 'Server only' using errcode = '42501'; end if;
  insert into public.whatsapp_messages (phone, member_id, direction, body, wa_message_id, status, created_at)
  values (v_phone, (select id from public.members where phone = v_phone and deleted_at is null limit 1),
          'in', coalesce(p_body, ''), p_wa_message_id, 'received', coalesce(p_at, now()))
  on conflict (wa_message_id) do nothing
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.record_whatsapp_status(p_wa_message_id text, p_status text, p_error text default null)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_trusted() then raise exception 'Server only' using errcode = '42501'; end if;
  if p_status not in ('sent', 'delivered', 'read', 'failed') then return; end if;
  -- Statuses can arrive out of order; never step back from read to delivered.
  update public.whatsapp_messages set status = p_status, error = coalesce(p_error, error)
  where wa_message_id = p_wa_message_id and direction = 'out'
    and (p_status = 'failed'
         or array_position(array['sent', 'delivered', 'read'], p_status)
            > coalesce(array_position(array['sent', 'delivered', 'read'], status), 0));
end $$;

-- Staff can reply for free within 24 hours of the member's last message.
create or replace function public.whatsapp_conversations()
returns table (phone text, member_id uuid, name text, last_body text, last_at timestamptz, last_direction text,
               unread int, window_open boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require('inbox.reply');
  return query
  select w.phone, m.id, coalesce(m.name, l.name),
    last.body, last.created_at, last.direction,
    (select count(*)::int from public.whatsapp_messages x where x.phone = w.phone and x.direction = 'in' and x.read_by_staff_at is null),
    coalesce((select max(x.created_at) from public.whatsapp_messages x where x.phone = w.phone and x.direction = 'in') > now() - interval '24 hours', false)
  from (select distinct w0.phone from public.whatsapp_messages w0) w
  cross join lateral (select x.body, x.created_at, x.direction from public.whatsapp_messages x where x.phone = w.phone
                      order by x.created_at desc limit 1) last
  left join public.members m on m.phone = w.phone and m.deleted_at is null
  left join lateral (select l0.name from public.leads l0 where l0.phone = w.phone order by l0.created_at desc limit 1) l on true
  order by last.created_at desc;
end $$;

create or replace function public.mark_whatsapp_read(p_phone text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require('inbox.reply');
  update public.whatsapp_messages set read_by_staff_at = now()
  where phone = app.phone10(p_phone) and direction = 'in' and read_by_staff_at is null;
end $$;

-- Settings a member's own page may see (never secrets or business numbers
-- beyond what is printed on a receipt).
create or replace function public.app_config() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when auth.uid() is null then null else jsonb_build_object(
    'business', (select jsonb_build_object('name', value ->> 'name', 'phone', value ->> 'phone', 'address', value ->> 'address',
                   'upi_id', value ->> 'upi_id', 'logo_url', value ->> 'logo_url') from public.settings where key = 'business'),
    'features', (select value from public.settings where key = 'features'),
    'online_payments', (select jsonb_build_object('enabled', coalesce((value ->> 'enabled')::boolean, false),
                          'members_can_renew', coalesce((value ->> 'members_can_renew')::boolean, true))
                        from public.settings where key = 'online_payments'),
    'self_checkin', (select coalesce((value ->> 'self_checkin')::boolean, false) from public.settings where key = 'checkin'),
    'classes', (select value from public.settings where key = 'classes'),
    'feedback_categories', (select coalesce(jsonb_agg(jsonb_build_object('value', value, 'label', label) order by sort), '[]')
                            from public.lookups where list = 'feedback_category' and active))
  end
$$;

-- A member signs in with a one-time code or link sent to their email; the
-- first time, this links the login to the member record with that email.
create or replace function public.claim_membership() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_email text;
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if app.my_member_id() is not null then
    return jsonb_build_object('linked', true, 'member_id', app.my_member_id());
  end if;
  select lower(email) into v_email from auth.users where id = auth.uid();
  if v_email is null or v_email = '' then return jsonb_build_object('linked', false); end if;
  -- Staff logins are never turned into member logins by email.
  if exists (select 1 from public.staff where user_id = auth.uid()) then return jsonb_build_object('linked', false); end if;
  select id into v_id from public.members
  where lower(email) = v_email and user_id is null and deleted_at is null
  order by created_at limit 1
  for update;
  if v_id is null then return jsonb_build_object('linked', false); end if;
  update public.members set user_id = auth.uid() where id = v_id;
  return jsonb_build_object('linked', true, 'member_id', v_id);
end $$;
