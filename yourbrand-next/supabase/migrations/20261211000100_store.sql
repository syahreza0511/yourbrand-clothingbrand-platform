-- The public RPCs below are the only storefront database entry points.
create schema if not exists store_private;
revoke all on schema store_private from public, anon, authenticated;

create table store_private.products (
  id text primary key,
  name text not null,
  name_en text not null,
  category text not null,
  collection text not null,
  description text not null,
  description_en text not null,
  fit text not null,
  material text not null,
  price integer not null check (price > 0),
  photo integer not null,
  colors jsonb not null,
  size_guide jsonb not null
);

create table store_private.skus (
  id text primary key,
  product_id text not null references store_private.products(id),
  color text not null,
  size text not null,
  photo integer not null,
  stock integer not null check (stock >= 0),
  unique (product_id, color, size)
);

create table store_private.carts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  version bigint not null default 0
);

create table store_private.cart_items (
  user_id uuid not null references store_private.carts(user_id) on delete cascade,
  sku_id text not null references store_private.skus(id),
  quantity integer not null check (quantity between 1 and 99),
  primary key (user_id, sku_id)
);

create table store_private.quotes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  cart_version bigint not null,
  address text not null,
  lines jsonb not null,
  subtotal bigint not null,
  shipping integer not null,
  expires_at timestamptz not null
);

create table store_private.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  quote_id uuid not null unique references store_private.quotes(id),
  idempotency_key text not null,
  address text not null,
  lines jsonb not null,
  subtotal bigint not null,
  shipping integer not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  payment_status text check (payment_status in ('pending', 'failed', 'succeeded')),
  payment_attempt_id uuid,
  paid_at timestamptz,
  tracking_number text check (tracking_number is null or char_length(btrim(tracking_number)) between 1 and 80),
  unique (user_id, idempotency_key),
  check ((paid_at is not null) = (payment_status is not distinct from 'succeeded')),
  check ((payment_status is null) = (payment_attempt_id is null)),
  check (tracking_number is null or paid_at is not null)
);

create index orders_user_recent on store_private.orders (user_id, created_at desc);
create index orders_active on store_private.orders (expires_at) where paid_at is null;

create table store_private.order_items (
  order_id uuid not null references store_private.orders(id),
  sku_id text not null references store_private.skus(id),
  quantity integer not null check (quantity between 1 and 99),
  primary key (order_id, sku_id)
);

create index order_items_sku on store_private.order_items (sku_id);

create table store_private.payment_requests (
  order_id uuid not null references store_private.orders(id),
  idempotency_key text not null,
  outcome text not null,
  requested_attempt_id uuid,
  primary key (order_id, idempotency_key)
);

alter table store_private.products enable row level security;
alter table store_private.skus enable row level security;
alter table store_private.carts enable row level security;
alter table store_private.cart_items enable row level security;
alter table store_private.quotes enable row level security;
alter table store_private.orders enable row level security;
alter table store_private.order_items enable row level security;
alter table store_private.payment_requests enable row level security;

create function store_private.customer() returns uuid
language plpgsql stable set search_path = '' as $$
declare
  customer_id uuid := auth.uid();
begin
  if customer_id is null then raise exception 'AUTH_REQUIRED'; end if;
  return customer_id;
end;
$$;

create function store_private.cart_lock(customer_id uuid) returns void
language sql set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('yourbrand.cart.' || customer_id::text, 0));
$$;

-- Expired unpaid orders stop holding stock. A payment still being checked
-- keeps its reservation until a terminal result arrives.
create view store_private.inventory as
with held as (
  select li.sku_id, sum(li.quantity) as quantity
  from store_private.order_items li
  join store_private.orders o on o.id = li.order_id
  where o.paid_at is null and (o.expires_at > statement_timestamp() or o.payment_status = 'pending')
  group by li.sku_id
)
select s.id, s.product_id, s.color, s.size, s.photo,
       greatest(0, s.stock - coalesce(held.quantity, 0)) as available
from store_private.skus s
left join held on held.sku_id = s.id;

create function store_private.cart_lines(customer_id uuid) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'skuId', s.id, 'productId', p.id, 'productName', p.name, 'productNameEn', p.name_en,
    'quantity', ci.quantity, 'price', p.price, 'color', s.color, 'size', s.size,
    'photo', s.photo, 'stock', s.available
  ) order by s.id), '[]'::jsonb)
  from store_private.cart_items ci
  join store_private.inventory s on s.id = ci.sku_id
  join store_private.products p on p.id = s.product_id
  where ci.user_id = customer_id;
$$;

create function store_private.order_view(o store_private.orders) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', o.id, 'reservationId', o.id, 'lines', o.lines, 'address', o.address,
    'subtotal', o.subtotal, 'shipping', o.shipping, 'total', o.subtotal + o.shipping,
    'createdAt', o.created_at, 'expiresAt', o.expires_at, 'currency', 'IDR',
    'status', case
      when o.paid_at is not null then 'paid'
      when o.expires_at <= statement_timestamp() and o.payment_status is distinct from 'pending' then 'expired'
      else 'pending_payment' end,
    'paymentStatus', o.payment_status, 'paymentAttemptId', o.payment_attempt_id,
    'trackingNumber', o.tracking_number,
    'shippingStatus', case when o.tracking_number is null then 'unshipped' else 'shipped' end
  );
$$;

create function public.store_catalog() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'name', p.name, 'nameEn', p.name_en, 'category', p.category,
    'collection', p.collection, 'description', p.description, 'descriptionEn', p.description_en,
    'fit', p.fit, 'material', p.material, 'price', p.price, 'photo', p.photo,
    'colors', p.colors, 'sizeGuide', p.size_guide, 'variants', variants.items
  ) order by p.id), '[]'::jsonb)
  from store_private.products p
  cross join lateral (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id, 'color', s.color, 'size', s.size, 'stock', s.available, 'photo', s.photo
    ) order by s.id), '[]'::jsonb) as items
    from store_private.inventory s
    where s.product_id = p.id
  ) variants;
$$;

create function public.store_cart() returns jsonb
language sql stable security definer set search_path = '' as $$
  select store_private.cart_lines(store_private.customer());
$$;

create function public.store_set_cart(p_sku text, p_quantity integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  customer_id uuid := store_private.customer();
  available bigint;
  previous integer;
begin
  if p_quantity is null or p_quantity not between 0 and 99 or p_sku is null then
    raise exception 'INVALID_INPUT';
  end if;
  perform store_private.cart_lock(customer_id);
  select s.available into available from store_private.inventory s where s.id = p_sku;
  if not found then raise exception 'PRODUCT_NOT_FOUND'; end if;

  select ci.quantity into previous
  from store_private.cart_items ci where ci.user_id = customer_id and ci.sku_id = p_sku;
  previous := coalesce(previous, 0);
  if p_quantity = previous then return store_private.cart_lines(customer_id); end if;
  if p_quantity > previous and p_quantity > available then raise exception 'INSUFFICIENT_STOCK'; end if;

  insert into store_private.carts (user_id, version) values (customer_id, 1)
  on conflict (user_id) do update set version = carts.version + 1;

  if p_quantity = 0 then
    delete from store_private.cart_items ci where ci.user_id = customer_id and ci.sku_id = p_sku;
  else
    insert into store_private.cart_items (user_id, sku_id, quantity) values (customer_id, p_sku, p_quantity)
    on conflict (user_id, sku_id) do update set quantity = excluded.quantity;
  end if;
  return store_private.cart_lines(customer_id);
end;
$$;

create function public.store_quote(p_address text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  customer_id uuid := store_private.customer();
  quote store_private.quotes;
  cart_lines jsonb;
begin
  if p_address is null or char_length(btrim(p_address)) not between 1 and 500 then
    raise exception 'INVALID_INPUT';
  end if;
  perform store_private.cart_lock(customer_id);
  cart_lines := store_private.cart_lines(customer_id);
  if jsonb_array_length(cart_lines) = 0 then raise exception 'EMPTY_CART'; end if;

  insert into store_private.quotes (user_id, cart_version, address, lines, subtotal, shipping, expires_at)
  select customer_id, c.version, btrim(p_address), cart_lines,
         (select sum((line->>'price')::bigint * (line->>'quantity')::bigint) from jsonb_array_elements(cart_lines) line),
         10000, statement_timestamp() + interval '10 minutes'
  from store_private.carts c where c.user_id = customer_id
  returning * into quote;

  return jsonb_build_object(
    'id', quote.id, 'address', quote.address, 'lines', quote.lines,
    'subtotal', quote.subtotal, 'shipping', quote.shipping, 'total', quote.subtotal + quote.shipping,
    'expiresAt', quote.expires_at, 'currency', 'IDR'
  );
end;
$$;

create function public.store_checkout(p_quote_id uuid, p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  customer_id uuid := store_private.customer();
  quote store_private.quotes;
  purchase store_private.orders;
begin
  if p_quote_id is null or p_key is null or char_length(p_key) not between 1 and 100 then
    raise exception 'INVALID_INPUT';
  end if;
  perform store_private.cart_lock(customer_id);

  select * into purchase from store_private.orders o where o.user_id = customer_id and o.idempotency_key = p_key;
  if found then
    if purchase.quote_id <> p_quote_id then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
    return store_private.order_view(purchase);
  end if;

  select * into quote from store_private.quotes q where q.user_id = customer_id and q.id = p_quote_id;
  if not found then raise exception 'QUOTE_NOT_FOUND'; end if;
  if quote.expires_at <= clock_timestamp() then raise exception 'QUOTE_EXPIRED'; end if;
  if not exists (select from store_private.carts c where c.user_id = customer_id and c.version = quote.cart_version) then
    raise exception 'CART_CHANGED';
  end if;

  -- Always lock SKUs in the same order across buyers before reading availability.
  perform s.id from store_private.skus s
  join jsonb_to_recordset(quote.lines) line("skuId" text) on s.id = line."skuId"
  order by s.id for update of s;

  if exists (
    select
    from jsonb_to_recordset(quote.lines) line("skuId" text, price integer)
    join store_private.skus s on s.id = line."skuId"
    join store_private.products p on p.id = s.product_id
    where p.price <> line.price
  ) then raise exception 'PRICE_CHANGED'; end if;

  if exists (
    select
    from jsonb_to_recordset(quote.lines) line("skuId" text, quantity integer)
    join store_private.inventory s on s.id = line."skuId"
    where s.available < line.quantity
  ) then raise exception 'INSUFFICIENT_STOCK'; end if;

  insert into store_private.orders (user_id, quote_id, idempotency_key, address, lines, subtotal, shipping, expires_at)
  values (customer_id, quote.id, p_key, quote.address, quote.lines, quote.subtotal, quote.shipping, clock_timestamp() + interval '15 minutes')
  returning * into purchase;
  insert into store_private.order_items (order_id, sku_id, quantity)
  select purchase.id, line."skuId", line.quantity
  from jsonb_to_recordset(quote.lines) line("skuId" text, quantity integer);

  delete from store_private.cart_items ci where ci.user_id = customer_id;
  update store_private.carts c set version = version + 1 where c.user_id = customer_id;
  return store_private.order_view(purchase);
end;
$$;

create function public.store_orders() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  customer_id uuid := store_private.customer();
begin
  return (
    select coalesce(jsonb_agg(store_private.order_view(o) order by o.created_at desc), '[]'::jsonb)
    from store_private.orders o where o.user_id = customer_id
  );
end;
$$;

create function public.store_order(p_order_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  customer_id uuid := store_private.customer();
  purchase store_private.orders;
begin
  select * into purchase from store_private.orders o where o.user_id = customer_id and o.id = p_order_id;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  return store_private.order_view(purchase);
end;
$$;

create function public.store_payment(
  p_order_id uuid, p_status text, p_key text default null, p_attempt_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  customer_id uuid := store_private.customer();
  purchase store_private.orders;
  request store_private.payment_requests;
  attempt_id uuid;
begin
  if p_status is null or p_status not in ('pending', 'failed', 'succeeded')
     or (p_key is not null and char_length(p_key) not between 1 and 100) then
    raise exception 'INVALID_INPUT';
  end if;
  select * into purchase from store_private.orders o
  where o.user_id = customer_id and o.id = p_order_id for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;

  if p_key is not null then
    select * into request from store_private.payment_requests r
    where r.order_id = purchase.id and r.idempotency_key = p_key;
    if found then
      if request.outcome <> p_status or request.requested_attempt_id is distinct from p_attempt_id then
        raise exception 'IDEMPOTENCY_CONFLICT';
      end if;
      return store_private.order_view(purchase);
    end if;
  end if;

  if p_attempt_id is not null and p_attempt_id is distinct from purchase.payment_attempt_id then
    raise exception 'PAYMENT_ATTEMPT_CHANGED';
  end if;
  if purchase.paid_at is not null then
    if p_status <> 'succeeded' then raise exception 'PAYMENT_CLOSED'; end if;
    return store_private.order_view(purchase);
  end if;
  -- A result and a new checkout must agree on whether an expiring hold still exists.
  -- Recheck the deadline only after the shared SKU rows have been locked.
  perform s.id from store_private.skus s
  join store_private.order_items li on li.sku_id = s.id and li.order_id = purchase.id
  order by s.id for update of s;

  if purchase.expires_at <= clock_timestamp() and purchase.payment_status is distinct from 'pending' then
    raise exception 'PAYMENT_CLOSED';
  end if;
  if p_attempt_id is not null and purchase.payment_status <> 'pending' then
    if p_status = purchase.payment_status then return store_private.order_view(purchase); end if;
    raise exception 'PAYMENT_ATTEMPT_CHANGED';
  end if;

  attempt_id := case when purchase.payment_status = 'pending' then purchase.payment_attempt_id else gen_random_uuid() end;

  if p_status = 'succeeded' then
    update store_private.skus s set stock = s.stock - li.quantity
    from store_private.order_items li where li.order_id = purchase.id and li.sku_id = s.id;
  end if;

  update store_private.orders o
  set payment_status = p_status, payment_attempt_id = attempt_id,
      paid_at = case when p_status = 'succeeded' then clock_timestamp() end
  where o.id = purchase.id returning * into purchase;

  if p_key is not null then
    insert into store_private.payment_requests (order_id, idempotency_key, outcome, requested_attempt_id)
    values (purchase.id, p_key, p_status, p_attempt_id);
  end if;
  return store_private.order_view(purchase);
end;
$$;

create function public.store_ship(p_order_id uuid, p_tracking_number text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  purchase store_private.orders;
begin
  perform store_private.customer();
  if auth.jwt()->'app_metadata'->>'role' is distinct from 'admin' then raise exception 'FORBIDDEN'; end if;
  if p_tracking_number is null or char_length(btrim(p_tracking_number)) not between 1 and 80 then
    raise exception 'INVALID_INPUT';
  end if;
  select * into purchase from store_private.orders o where o.id = p_order_id for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if purchase.paid_at is null then raise exception 'PAYMENT_CLOSED'; end if;
  update store_private.orders o set tracking_number = btrim(p_tracking_number)
  where o.id = purchase.id returning * into purchase;
  return store_private.order_view(purchase);
end;
$$;

revoke all on all tables in schema store_private from public, anon, authenticated;
revoke all on all functions in schema store_private from public, anon, authenticated;
revoke all on function public.store_catalog() from public, anon, authenticated;
grant execute on function public.store_catalog() to anon, authenticated;
revoke all on function public.store_cart() from public, anon, authenticated;
revoke all on function public.store_set_cart(text, integer) from public, anon, authenticated;
revoke all on function public.store_quote(text) from public, anon, authenticated;
revoke all on function public.store_checkout(uuid, text) from public, anon, authenticated;
revoke all on function public.store_orders() from public, anon, authenticated;
revoke all on function public.store_order(uuid) from public, anon, authenticated;
revoke all on function public.store_payment(uuid, text, text, uuid) from public, anon, authenticated;
revoke all on function public.store_ship(uuid, text) from public, anon, authenticated;
grant execute on function public.store_cart(), public.store_set_cart(text, integer), public.store_quote(text),
  public.store_checkout(uuid, text), public.store_orders(), public.store_order(uuid),
  public.store_payment(uuid, text, text, uuid), public.store_ship(uuid, text) to authenticated;

notify pgrst, 'reload schema';
