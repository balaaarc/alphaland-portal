-- Phase 2, part 3: shop with stock and margins (FR-OPS-01) and the equipment
-- register with service and breakdown log (FR-OPS-03).

-- ---------------------------------------------------------------------------
-- Shop
-- ---------------------------------------------------------------------------
create table public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  category text not null default 'supplements',
  sku text unique,
  price_paise bigint not null check (price_paise >= 0),      -- selling price (GST inclusive or not, as set in Tax)
  cost_paise bigint not null default 0 check (cost_paise >= 0), -- average purchase cost per unit
  gst_percent numeric(5,2),                                   -- empty = the shop default
  stock int not null default 0,
  reorder_level int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger products_updated before update on public.products for each row execute function app.touch_updated_at();
create trigger audit_products after insert or update or delete on public.products for each row execute function app.audit();

-- Stock and cost change only through the functions below.
create or replace function app.products_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (new.stock, new.cost_paise) is distinct from (old.stock, old.cost_paise)
     and coalesce(current_setting('app.stock_change', true), '') <> 'on' then
    raise exception 'Stock changes only by a purchase, sale or adjustment';
  end if;
  return new;
end $$;
create trigger products_guard before update on public.products for each row execute function app.products_guard();

create table public.stock_moves (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id),
  moved_on date not null default app.today(),
  kind text not null check (kind in ('purchase', 'sale', 'adjust')),
  quantity int not null check (quantity <> 0),         -- + in, - out
  unit_cost_paise bigint not null default 0,
  invoice_id uuid references public.invoices(id),
  expense_id uuid references public.expenses(id),
  note text,
  by_staff uuid references public.staff(id) default app.staff_id(),
  created_at timestamptz not null default now()
);
create index stock_moves_product on public.stock_moves (product_id, moved_on desc);
create index stock_moves_invoice on public.stock_moves (invoice_id);

alter table public.invoice_lines drop constraint invoice_lines_kind_check;
alter table public.invoice_lines add constraint invoice_lines_kind_check check (kind in ('plan', 'admission', 'addon', 'pt', 'shop', 'other'));
alter table public.invoice_lines add column product_id uuid references public.products(id);
alter table public.invoice_lines add column tax_percent numeric(5,2);
alter table public.invoice_lines add column tax_paise bigint;
alter table public.applied_discounts alter column member_id drop not null;

create or replace function app.move_stock(p_product uuid, p_qty int, p_kind text, p_unit_cost bigint,
  p_invoice uuid, p_expense uuid, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_p public.products;
  v_cost bigint;
begin
  select * into v_p from public.products where id = p_product for update;
  if v_p.id is null then raise exception 'Product not found'; end if;
  if p_qty < 0 and v_p.stock + p_qty < 0
     and not coalesce((app.setting('shop') ->> 'allow_negative_stock')::boolean, false) then
    raise exception 'Only % of % in stock', greatest(v_p.stock, 0), v_p.name;
  end if;
  v_cost := v_p.cost_paise;
  if p_kind = 'purchase' then
    -- Weighted average cost keeps the margin honest when the buying price changes.
    v_cost := case when v_p.stock > 0
      then round((v_p.stock::numeric * v_p.cost_paise + p_qty::numeric * p_unit_cost) / (v_p.stock + p_qty))::bigint
      else p_unit_cost end;
  end if;
  insert into public.stock_moves (product_id, kind, quantity, unit_cost_paise, invoice_id, expense_id, note)
  values (p_product, p_kind, p_qty, case when p_kind = 'purchase' then p_unit_cost else v_p.cost_paise end, p_invoice, p_expense, p_note);
  perform set_config('app.stock_change', 'on', true);
  update public.products set stock = stock + p_qty, cost_paise = v_cost where id = p_product;
  perform set_config('app.stock_change', 'off', true);
end $$;

create or replace function public.stock_purchase(
  p_product uuid, p_quantity int, p_unit_cost_paise bigint,
  p_vendor text default null, p_mode text default 'cash', p_paid_by_stakeholder uuid default null, p_on date default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_exp uuid;
  v_name text;
begin
  perform app.require('shop.manage');
  if p_quantity is null or p_quantity <= 0 then raise exception 'Quantity must be more than zero'; end if;
  if p_unit_cost_paise is null or p_unit_cost_paise < 0 then raise exception 'Enter the cost per unit'; end if;
  select name into v_name from public.products where id = p_product;
  if p_unit_cost_paise > 0 then
    insert into public.expenses (spent_on, category, amount_paise, vendor, description, mode, paid_by_stakeholder)
    values (coalesce(p_on, app.today()), 'shop_stock', p_quantity::bigint * p_unit_cost_paise, p_vendor,
            p_quantity || ' x ' || v_name, p_mode, p_paid_by_stakeholder)
    returning id into v_exp;
  end if;
  perform app.move_stock(p_product, p_quantity, 'purchase', p_unit_cost_paise, null, v_exp, p_vendor);
  return v_exp;
end $$;

create or replace function public.stock_adjust(p_product uuid, p_change int, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require('shop.manage');
  if coalesce(trim(p_reason), '') = '' then raise exception 'Say why the stock changed'; end if;
  if p_change is null or p_change = 0 then raise exception 'Enter how many to add or remove'; end if;
  perform app.move_stock(p_product, p_change, 'adjust', 0, null, null, p_reason);
end $$;

-- Sell products to a member or a walk-in customer.
-- p_items: [{"product_id": "...", "quantity": 2}], p_payments as in sell_subscription.
create or replace function public.sell_products(
  p_items jsonb,
  p_member uuid default null,
  p_customer_name text default null,
  p_customer_phone text default null,
  p_discount_paise bigint default 0,
  p_payments jsonb default '[]'::jsonb,
  p_idempotency_key text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_existing public.invoices;
  v_tax jsonb := coalesce(app.setting('tax'), '{}');
  v_gst boolean := coalesce((v_tax ->> 'gst_enabled')::boolean, false);
  v_inclusive boolean := coalesce((v_tax ->> 'inclusive')::boolean, true);
  v_default_rate numeric := coalesce((app.setting('shop') ->> 'default_gst_percent')::numeric, 18);
  v_role public.roles;
  v_item jsonb;
  v_p public.products;
  v_lines jsonb := '[]'::jsonb;
  v_line jsonb;
  v_subtotal bigint := 0;
  v_disc bigint := greatest(coalesce(p_discount_paise, 0), 0);
  v_disc_left bigint;
  v_n int;
  v_i int := 0;
  v_gross bigint;
  v_line_disc bigint;
  v_net bigint;
  v_rate numeric;
  v_taxable bigint;
  v_tax_amt bigint;
  v_tot_taxable bigint := 0;
  v_tot_tax bigint := 0;
  v_total bigint := 0;
  v_round bigint := 0;
  v_inv uuid;
  v_number text;
  v_pay jsonb;
begin
  perform app.require('shop.sell');
  if p_idempotency_key is not null then
    select * into v_existing from public.invoices where idempotency_key = p_idempotency_key;
    if v_existing.id is not null then
      return jsonb_build_object('invoice_id', v_existing.id, 'number', v_existing.number, 'repeated', true);
    end if;
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Add at least one product'; end if;
  if p_member is null and coalesce(trim(p_customer_name), '') = '' then
    p_customer_name := 'Walk-in customer';
  end if;

  -- Price each line at today's price.
  for v_item in select * from jsonb_array_elements(p_items) loop
    select * into v_p from public.products where id = (v_item ->> 'product_id')::uuid and active;
    if v_p.id is null then raise exception 'Product not found or not for sale'; end if;
    if coalesce((v_item ->> 'quantity')::int, 0) <= 0 then raise exception 'Quantity for % must be more than zero', v_p.name; end if;
    v_lines := v_lines || jsonb_build_object('product_id', v_p.id, 'name', v_p.name, 'quantity', (v_item ->> 'quantity')::int,
      'unit_paise', v_p.price_paise, 'rate', case when v_gst then coalesce(v_p.gst_percent, v_default_rate) else 0 end);
    v_subtotal := v_subtotal + v_p.price_paise * (v_item ->> 'quantity')::int;
  end loop;

  if v_disc > v_subtotal then raise exception 'Discount is more than the bill'; end if;
  if v_disc > 0 and not app.can('discount.override') then
    select r.* into v_role from public.roles r where r.key = app.staff_role();
    if v_disc > least(coalesce(v_role.discount_max_paise, 0), round(v_subtotal * coalesce(v_role.discount_max_percent, 0) / 100.0)) then
      raise exception 'This discount is above your limit and needs a manager''s approval' using errcode = '42501';
    end if;
  end if;

  -- Spread the discount over the lines in proportion; the last line takes the rounding.
  v_n := jsonb_array_length(v_lines);
  v_disc_left := v_disc;
  for v_line in select * from jsonb_array_elements(v_lines) loop
    v_i := v_i + 1;
    v_gross := (v_line ->> 'unit_paise')::bigint * (v_line ->> 'quantity')::int;
    v_line_disc := case when v_i = v_n then v_disc_left
                        else round(v_disc::numeric * v_gross / nullif(v_subtotal, 0))::bigint end;
    v_disc_left := v_disc_left - v_line_disc;
    v_net := v_gross - v_line_disc;
    v_rate := (v_line ->> 'rate')::numeric;
    if v_rate > 0 and v_inclusive then
      v_taxable := round(v_net * 100.0 / (100 + v_rate))::bigint; v_tax_amt := v_net - v_taxable;
    elsif v_rate > 0 then
      v_taxable := v_net; v_tax_amt := app.pct(v_net, v_rate);
    else
      v_taxable := v_net; v_tax_amt := 0;
    end if;
    v_tot_taxable := v_tot_taxable + v_taxable;
    v_tot_tax := v_tot_tax + v_tax_amt;
    v_total := v_total + v_taxable + v_tax_amt;
    v_lines := jsonb_set(v_lines, array[(v_i - 1)::text], v_line || jsonb_build_object(
      'discount_paise', v_line_disc, 'amount_paise', v_net + case when v_inclusive then 0 else v_tax_amt end, 'tax_paise', v_tax_amt));
  end loop;
  if coalesce((v_tax ->> 'round_to_rupee')::boolean, true) then
    v_round := round(v_total / 100.0)::bigint * 100 - v_total;
    v_total := v_total + v_round;
  end if;

  v_number := app.next_number('invoice');
  insert into public.invoices (number, member_id, customer_name, customer_phone, subtotal_paise, discount_paise, taxable_paise,
    tax_paise, round_off_paise, total_paise, tax_snapshot, sold_by, idempotency_key, notes)
  values (v_number, p_member, case when p_member is null then p_customer_name end, case when p_member is null then p_customer_phone end,
    v_subtotal, v_disc, v_tot_taxable, v_tot_tax, v_round, v_total,
    v_tax || jsonb_build_object('gstin', app.setting('business') ->> 'gstin', 'shop', true),
    app.staff_id(), p_idempotency_key, 'Shop sale')
  returning id into v_inv;

  for v_line in select * from jsonb_array_elements(v_lines) loop
    insert into public.invoice_lines (invoice_id, kind, product_id, description, quantity, unit_paise, discount_paise, amount_paise, tax_percent, tax_paise)
    values (v_inv, 'shop', (v_line ->> 'product_id')::uuid, v_line ->> 'name', (v_line ->> 'quantity')::int,
      (v_line ->> 'unit_paise')::bigint, (v_line ->> 'discount_paise')::bigint, (v_line ->> 'amount_paise')::bigint,
      (v_line ->> 'rate')::numeric, (v_line ->> 'tax_paise')::bigint);
    perform app.move_stock((v_line ->> 'product_id')::uuid, -(v_line ->> 'quantity')::int, 'sale', 0, v_inv, null, null);
  end loop;
  if v_disc > 0 then
    insert into public.applied_discounts (invoice_id, member_id, name, amount_paise, manual, approved_by)
    values (v_inv, p_member, 'Counter discount', v_disc, true, app.staff_id());
  end if;

  for v_pay in select * from jsonb_array_elements(coalesce(p_payments, '[]'::jsonb)) loop
    if coalesce((v_pay ->> 'amount_paise')::bigint, 0) > 0 then
      perform app.add_payment(v_inv, (v_pay ->> 'amount_paise')::bigint, v_pay ->> 'mode', v_pay ->> 'reference', null, null);
    end if;
  end loop;
  if p_member is null and (select paid_paise from public.invoices where id = v_inv) < v_total then
    raise exception 'A walk-in customer pays the full ₹% now; choose a member to leave a balance', app.rupees_text(v_total);
  end if;
  return jsonb_build_object('invoice_id', v_inv, 'number', v_number, 'total_paise', v_total);
end $$;

-- Sales, cost and margin per product over a period.
create or replace function public.shop_report(p_from date, p_to date)
returns table (product_id uuid, name text, category text, sold bigint, revenue_paise bigint, cost_paise bigint,
               margin_paise bigint, stock int, stock_value_paise bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require('shop.manage');
  return query
  select p.id, p.name, p.category,
    coalesce(s.sold, 0), coalesce(s.revenue, 0), coalesce(c.cost, 0),
    coalesce(s.revenue, 0) - coalesce(c.cost, 0), p.stock, (greatest(p.stock, 0) * p.cost_paise)::bigint
  from public.products p
  left join lateral (
    -- Revenue before GST: GST collected is not the gym's money.
    select sum(l.quantity)::bigint as sold, sum(l.amount_paise - coalesce(l.tax_paise, 0))::bigint as revenue
    from public.invoice_lines l join public.invoices i on i.id = l.invoice_id
    where l.product_id = p.id and i.status <> 'cancelled' and i.issued_on between p_from and p_to) s on true
  left join lateral (
    select sum(-m.quantity * m.unit_cost_paise)::bigint as cost from public.stock_moves m
    join public.invoices i on i.id = m.invoice_id
    where m.product_id = p.id and m.kind = 'sale' and i.status <> 'cancelled' and m.moved_on between p_from and p_to) c on true
  where p.active or coalesce(s.sold, 0) > 0
  order by 6 desc, 2;
end $$;

-- ---------------------------------------------------------------------------
-- Equipment register
-- ---------------------------------------------------------------------------
create table public.equipment (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null default app.default_branch() references public.branches(id),
  name text not null check (length(trim(name)) > 0),
  category text not null default 'other',
  brand text,
  serial_number text,
  location text,
  purchased_on date,
  cost_paise bigint check (cost_paise >= 0),
  vendor text,
  vendor_phone text,
  warranty_until date,
  service_every_days int check (service_every_days > 0),
  last_serviced_on date,
  status text not null default 'working' check (status in ('working', 'needs_service', 'broken', 'retired')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger equipment_updated before update on public.equipment for each row execute function app.touch_updated_at();
create trigger audit_equipment after insert or update or delete on public.equipment for each row execute function app.audit();

create table public.equipment_logs (
  id uuid primary key default gen_random_uuid(),
  equipment_id uuid not null references public.equipment(id) on delete cascade,
  logged_on date not null default app.today(),
  kind text not null check (kind in ('breakdown', 'service', 'repair', 'note')),
  description text not null,
  cost_paise bigint not null default 0 check (cost_paise >= 0),
  expense_id uuid references public.expenses(id),
  by_staff uuid references public.staff(id) default app.staff_id(),
  created_at timestamptz not null default now()
);
create index equipment_logs_equipment on public.equipment_logs (equipment_id, logged_on desc);

-- Any staff member can report a breakdown; a service or repair puts the
-- machine back to working, and its cost becomes a maintenance expense.
create or replace function public.log_equipment(
  p_equipment uuid, p_kind text, p_description text, p_cost_paise bigint default 0,
  p_mode text default 'cash', p_paid_by_stakeholder uuid default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_e public.equipment;
  v_exp uuid;
  v_id uuid;
begin
  if not app.is_staff() and not app.is_trusted() then raise exception 'Permission denied' using errcode = '42501'; end if;
  if p_kind not in ('breakdown', 'service', 'repair', 'note') then raise exception 'Unknown entry %', p_kind; end if;
  if coalesce(trim(p_description), '') = '' then raise exception 'Describe what happened'; end if;
  select * into v_e from public.equipment where id = p_equipment for update;
  if v_e.id is null then raise exception 'Equipment not found'; end if;
  if coalesce(p_cost_paise, 0) > 0 then
    perform app.require('expenses.write');
    insert into public.expenses (category, amount_paise, vendor, description, mode, paid_by_stakeholder)
    values ('maintenance', p_cost_paise, v_e.vendor, initcap(p_kind) || ': ' || v_e.name || ' – ' || p_description, p_mode, p_paid_by_stakeholder)
    returning id into v_exp;
  end if;
  insert into public.equipment_logs (equipment_id, kind, description, cost_paise, expense_id)
  values (p_equipment, p_kind, p_description, coalesce(p_cost_paise, 0), v_exp)
  returning id into v_id;
  update public.equipment set
    status = case p_kind when 'breakdown' then 'broken' when 'service' then 'working' when 'repair' then 'working' else status end,
    last_serviced_on = case when p_kind = 'service' then app.today() else last_serviced_on end
  where id = p_equipment;
  return v_id;
end $$;
