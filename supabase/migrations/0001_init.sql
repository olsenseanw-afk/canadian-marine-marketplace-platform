-- Ebb: core schema. All amounts are integer cents, CAD.
-- The app server is the only thing that talks to these tables. Row level security is on
-- with no policies, so Supabase's public API can read and write nothing.

create table public.profiles (
  id uuid primary key references auth.users(id) on delete restrict,
  email text not null,
  display_name text not null default '',
  kind text not null default 'individual' check (kind in ('individual','dealer')),
  business_name text,
  gst_number text,
  phone text,
  line1 text, line2 text, city text, province text, postal_code text,
  stripe_account_id text unique,
  payouts_ready boolean not null default false,
  stripe_customer_id text unique,
  balance_owed_cents int not null default 0 check (balance_owed_cents >= 0),
  is_admin boolean not null default false,
  suspended_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.listings (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.profiles(id),
  status text not null default 'draft' check (status in ('draft','active','sold','ended','removed')),
  title text not null check (length(title) between 3 and 120),
  description text not null default '' check (length(description) <= 5000),
  category text not null,
  condition text not null check (condition in ('new','like_new','used','for_parts')),
  brand text, part_number text, fits text,
  sku text,
  serial_number text,                              -- never shown publicly
  photos text[] not null default '{}' check (cardinality(photos) <= 10),
  format text not null default 'fixed' check (format in ('fixed','auction')),
  price_cents int not null check (price_cents between 2000 and 1500000),  -- fixed price, or the current bid
  start_cents int,                                 -- auctions: the opening bid
  offers_ok boolean not null default true,
  days int check (days in (3,7,10)),               -- auctions only; a fixed price stays up until it sells
  bids int not null default 0,
  ending_told_at timestamptz,
  starts_at timestamptz, ends_at timestamptz,
  quantity int not null default 1 check (quantity between 1 and 999),
  stock int not null default 1 check (stock >= 0 and stock <= quantity),
  ships boolean not null default true,
  pickup boolean not null default true,
  weight_g int, length_cm int, width_cm int, height_cm int,
  returns_ok boolean not null default false,
  lat real, lng real, city text, province text,
  search tsvector generated always as (
    setweight(to_tsvector('english', coalesce(title,'') || ' ' || coalesce(brand,'') || ' ' || coalesce(part_number,'')), 'A') ||
    setweight(to_tsvector('english', coalesce(fits,'') || ' ' || coalesce(description,'')), 'B')) stored,
  created_at timestamptz not null default now(),
  check (ships or pickup),
  check (format = 'fixed' or (days is not null and start_cents is not null and quantity = 1)),
  check (status <> 'active' or (starts_at is not null and (format = 'fixed' or ends_at is not null)))
);
create index on public.listings using gin (search);
create index on public.listings (status, ends_at);
create index on public.listings (seller_id, status);
create unique index one_live_serial on public.listings (category, upper(serial_number))
  where status = 'active' and serial_number is not null;

create table public.offers (                       -- an offer on a fixed price, or a bidder's secret maximum
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id),
  buyer_id uuid not null references public.profiles(id),
  kind text not null default 'offer' check (kind in ('offer','bid')),
  price_cents int not null check (price_cents >= 100),
  counter_cents int,
  expires_at timestamptz,                          -- offers: when the other side must answer by
  ranked_at timestamptz not null default now(),    -- bids: the earlier of two equal maximums wins
  fulfilment text not null check (fulfilment in ('ship','pickup')),
  address jsonb,
  shipping_cents int not null default 0,
  shipping_service text,
  max_total_cents int not null,                    -- the buyer agreed to at most this
  payment_method_id text, setup_ref text,
  status text not null default 'needs_card'
    check (status in ('needs_card','waiting','countered','won','lost','declined','expired','cancelled','payment_failed')),
  created_at timestamptz not null default now()
);
create unique index one_live_offer on public.offers (listing_id, buyer_id) where status in ('needs_card','waiting','countered');
create index on public.offers (listing_id, price_cents desc, ranked_at) where status = 'waiting';

create table public.watches (
  profile_id uuid not null references public.profiles(id), listing_id uuid not null references public.listings(id),
  at timestamptz not null default now(), primary key (profile_id, listing_id)
);
create index on public.watches (listing_id);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  number bigint generated always as identity (start with 10001) unique,
  listing_id uuid not null references public.listings(id),
  offer_id uuid unique references public.offers(id),
  buyer_id uuid not null references public.profiles(id),
  seller_id uuid not null references public.profiles(id),
  status text not null default 'pending_payment' check (status in
    ('pending_payment','paid','shipped','delivered','problem','completed','cancelled','refunded')),
  item jsonb not null,                             -- what the listing said at purchase
  quantity int not null check (quantity > 0),
  item_cents int not null, shipping_cents int not null default 0,
  gst_cents int not null default 0, pst_cents int not null default 0,
  total_cents int not null, fee_cents int not null,
  refunded_cents int not null default 0,
  seller_paid_cents int not null default 0,
  fulfilment text not null check (fulfilment in ('ship','pickup')),
  address jsonb,
  shipping_service text,
  checkout_ref text, checkout_url text, payment_ref text unique, charge_ref text,
  charge_attempted_at timestamptz,
  hold_expires_at timestamptz,
  paid_at timestamptz, act_by timestamptz,         -- ship by, or pick up by
  label_url text, label_ref text, label_started_at timestamptz, label_cents int, carrier text, tracking_number text, tracking_url text,
  shipped_at timestamptz, delivered_at timestamptz, inspect_by timestamptz, completed_at timestamptz,
  pickup_code text, pickup_attempts int not null default 0, pickup_at timestamptz, no_shows int not null default 0,
  cancel_reason text,
  chargeback_ref text, chargeback_status text check (chargeback_status in ('open','won','lost')),
  reminded_at timestamptz,
  created_at timestamptz not null default now(),
  check (total_cents = item_cents + shipping_cents + gst_cents + pst_cents),
  check (refunded_cents between 0 and total_cents),
  check (buyer_id <> seller_id)
);
create unique index one_open_hold on public.orders (listing_id, buyer_id) where status = 'pending_payment' and offer_id is null;
create index on public.orders (status);
create index on public.orders (buyer_id, created_at desc);
create index on public.orders (seller_id, created_at desc);
create index on public.orders (tracking_number);

-- An order can only move along these paths, whatever the application code does.
create function public.check_order_move() returns trigger language plpgsql as $$
begin
  if new.status <> old.status and not (old.status || '>' || new.status) = any (array[
    'pending_payment>paid','pending_payment>cancelled',
    'cancelled>paid',
    'paid>shipped','paid>delivered','paid>completed','paid>refunded','paid>problem',
    'shipped>delivered','shipped>problem','shipped>refunded',
    'delivered>completed','delivered>problem','delivered>refunded',
    'problem>completed','problem>refunded','problem>delivered',
    'completed>refunded']) then
    raise exception 'order cannot go from % to %', old.status, new.status;
  end if;
  return new;
end $$;
create trigger order_moves before update of status on public.orders
  for each row execute function public.check_order_move();

create table public.problems (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders(id),
  reason text not null check (reason in ('not_arrived','damaged','not_as_described','wrong_item','changed_mind')),
  details text not null, photos text[] not null default '{}',
  status text not null default 'waiting_seller' check (status in
    ('waiting_seller','partial_offered','return_approved','return_shipped','return_received','with_us','closed')),
  seller_reply text, seller_photos text[] not null default '{}',
  partial_cents int,
  return_label_url text, return_label_ref text, return_label_cents int, return_carrier text, return_tracking text,
  respond_by timestamptz,
  outcome text, closed_at timestamptz,
  created_at timestamptz not null default now()
);

-- Money leaves only through this queue. A row is written in the same transaction as the decision
-- that caused it, then sent to Stripe with its own id as the idempotency key.
create table public.money_jobs (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id),
  kind text not null check (kind in ('refund','payout','clawback','void_label')),
  reason text not null,
  amount_cents int not null check (amount_cents >= 0),
  payment_ref text,
  status text not null default 'queued' check (status in ('queued','done','failed')),
  attempts int not null default 0, last_error text, provider_ref text,
  next_try_at timestamptz not null default now(),
  created_at timestamptz not null default now(), done_at timestamptz,
  unique (order_id, kind, reason)
);
create index on public.money_jobs (next_try_at) where status = 'queued';

create table public.ledger (                       -- append only
  id bigint generated always as identity primary key,
  order_id uuid references public.orders(id), profile_id uuid references public.profiles(id),
  kind text not null, amount_cents int not null, note text,
  at timestamptz not null default now()
);
create function public.no_change() returns trigger language plpgsql as $$ begin raise exception 'the ledger is append only'; end $$;
create trigger ledger_fixed before update or delete on public.ledger for each row execute function public.no_change();

create table public.questions (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id), asker_id uuid not null references public.profiles(id),
  body text not null check (length(body) between 3 and 1000), answer text check (length(answer) <= 1000),
  answered_at timestamptz, created_at timestamptz not null default now()
);
create index on public.questions (listing_id, created_at);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id), sender_id uuid not null references public.profiles(id),
  body text not null check (length(body) between 1 and 2000), created_at timestamptz not null default now()
);
create index on public.messages (order_id, created_at);

create table public.ratings (
  order_id uuid primary key references public.orders(id),
  seller_id uuid not null references public.profiles(id),
  good boolean not null, comment text check (length(comment) <= 500), created_at timestamptz not null default now()
);
create index on public.ratings (seller_id);

create table public.strikes (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles(id), order_id uuid references public.orders(id),
  reason text not null, at timestamptz not null default now(), unique (profile_id, order_id)
);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id), reporter_id uuid not null references public.profiles(id),
  reason text not null, details text, closed_at timestamptz, created_at timestamptz not null default now(),
  unique (listing_id, reporter_id)
);

create table public.notifications (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles(id),
  title text not null, body text not null default '', href text not null default '/',
  read_at timestamptz, emailed_at timestamptz, email_attempts int not null default 0,
  created_at timestamptz not null default now()
);
create index on public.notifications (profile_id, created_at desc);
create index on public.notifications (created_at) where emailed_at is null;

create table public.webhook_events (id text primary key, at timestamptz not null default now(), done_at timestamptz);
create table public.quotes (                       -- a shipping price we showed, so checkout can trust it
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id), buyer_id uuid not null references public.profiles(id),
  quantity int not null, address jsonb not null, service text not null, cents int not null, days int,
  created_at timestamptz not null default now()
);
create table public.actions_log (profile_id uuid not null, kind text not null, at timestamptz not null default now());
create index on public.actions_log (profile_id, kind, at);

do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on public.%I from anon, authenticated', t);
    end if;
  end loop;
end $$;
