-- Tesa foundations: accounts, roles, price menu, jobs, quotes, payments,
-- problem cases and the activity log. Every table has row level security on.
-- Clients never update jobs directly: every status change goes through a
-- function below, which checks who is asking and writes the activity log.

create extension if not exists pg_cron;

-- ---------------------------------------------------------------- types
create type public.account_kind as enum ('customer', 'technician', 'staff');
create type public.staff_role as enum ('owner', 'operations', 'dispatcher', 'support', 'finance', 'vetting', 'viewer');
create type public.item_kind as enum ('fixed', 'site_visit');
create type public.job_status as enum (
  'awaiting_payment', 'finding', 'assigned', 'on_the_way', 'at_gate', 'inspecting',
  'quote_ready', 'visit_fee_only', 'working', 'check_work', 'released', 'completed',
  'problem', 'refunded', 'cancelled');
create type public.tech_status as enum ('active', 'suspended');
create type public.badge_level as enum ('bronze', 'silver', 'gold');
create type public.app_stage as enum ('applied', 'documents_checked', 'trade_test', 'trained', 'badged', 'rejected');
create type public.quote_status as enum ('waiting', 'approved', 'declined');
create type public.pay_direction as enum ('in', 'refund', 'payout', 'withdrawal');
create type public.pay_status as enum ('pending', 'succeeded', 'failed');
create type public.dispute_status as enum ('open', 'decided');
create type public.channel as enum ('customer_app', 'tesa_pro', 'website', 'portal', 'admin', 'system');

-- ---------------------------------------------------------------- settings
create table public.settings (
  id boolean primary key default true check (id),
  commission numeric not null default 0.15,
  site_visit_fee integer not null default 30000,
  urgent_fee integer not null default 20000,
  cancel_fee integer not null default 10000,
  auto_release_hours integer not null default 48
);
insert into public.settings default values;

-- ---------------------------------------------------------------- people
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  phone text unique,
  kind public.account_kind not null default 'customer',
  created_at timestamptz not null default now()
);

create table public.staff_members (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  role public.staff_role not null,
  active boolean not null default true,
  added_at timestamptz not null default now()
);

create sequence public.tech_code_seq start 101;
create table public.technicians (
  id uuid primary key references public.profiles (id) on delete cascade,
  code text not null unique default ('TS-T-' || lpad(nextval('public.tech_code_seq')::text, 4, '0')),
  trade text not null,
  badge public.badge_level not null default 'bronze',
  zones text[] not null default '{}',
  online boolean not null default false,
  payout_number text,
  rating numeric(2,1),
  jobs_done integer not null default 0,
  balance integer not null default 0,
  police_clearance_expires date,
  status public.tech_status not null default 'active',
  created_at timestamptz not null default now()
);

create table public.applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles (id) on delete set null,
  full_name text not null,
  phone text not null,
  trade text not null,
  years text,
  areas text,
  stage public.app_stage not null default 'applied',
  notes text,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- price menu
create table public.trades (
  id text primary key,
  name text not null,
  tech_trade text not null,          -- which technician trade does this work
  icon text not null,
  sort integer not null default 0
);

create table public.job_items (
  id text primary key,
  trade_id text not null references public.trades (id),
  name text not null,
  kind public.item_kind not null,
  price integer,                      -- fixed jobs
  range_label text,                   -- site visit jobs, e.g. 'UGX 250k–450k'
  duration text,
  pilot boolean not null default false,
  active boolean not null default true,
  sort integer not null default 0,
  check ((kind = 'fixed' and price is not null) or kind = 'site_visit')
);

-- ---------------------------------------------------------------- jobs
create table public.addresses (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles (id) on delete cascade,
  label text,
  plot text, road text, area text not null, landmark text not null,
  lat double precision, lng double precision,
  created_at timestamptz not null default now()
);

create sequence public.job_code_seq start 1001;
create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  code text not null unique default ('TS-' || lpad(nextval('public.job_code_seq')::text, 4, '0')),
  customer_id uuid not null references public.profiles (id),
  item_id text not null references public.job_items (id),
  item_name text not null,
  kind public.item_kind not null,
  trade text not null,
  area text not null, plot text, road text, landmark text not null,
  slot_at timestamptz not null,
  note text,
  urgent boolean not null default false,
  booked_for_name text, booked_for_phone text,
  status public.job_status not null default 'awaiting_payment',
  technician_id uuid references public.technicians (id),
  labour integer not null,            -- fixed price, or site visit fee
  urgent_fee integer not null default 0,
  amount_held integer not null default 0,
  created_via public.channel not null default 'customer_app',
  done_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.jobs (customer_id);
create index on public.jobs (technician_id);
create index on public.jobs (status);

-- The gate code lives apart from the job and has no read policy at all:
-- the customer gets it through job_gate_code(), and the technician has to
-- be told it at the gate.
create table public.job_secrets (
  job_id uuid primary key references public.jobs (id) on delete cascade,
  gate_code text not null default lpad((floor(random() * 10000))::int::text, 4, '0')
);

create table public.quotes (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs (id) on delete cascade,
  kind text not null check (kind in ('quote', 'parts')),
  lines jsonb not null,               -- [{description, cost, type: labour|parts}]
  total integer not null check (total > 0),
  receipt_path text,
  status public.quote_status not null default 'waiting',
  created_at timestamptz not null default now()
);
create index on public.quotes (job_id);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references public.jobs (id),
  technician_id uuid references public.technicians (id),
  direction public.pay_direction not null,
  amount integer not null check (amount > 0),
  provider text not null,             -- mtn, airtel, card, cash_pilot, tesa
  provider_ref text,
  status public.pay_status not null default 'succeeded',
  created_at timestamptz not null default now(),
  unique (provider, provider_ref)
);
create index on public.payments (job_id);
create index on public.payments (technician_id);

create sequence public.dispute_code_seq start 1;
create table public.disputes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique default ('D-' || lpad(nextval('public.dispute_code_seq')::text, 3, '0')),
  job_id uuid not null references public.jobs (id),
  reason text not null,
  wants text,
  status public.dispute_status not null default 'open',
  decision text,
  decided_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);
create index on public.disputes (job_id);

create table public.ratings (
  job_id uuid primary key references public.jobs (id),
  stars integer not null check (stars between 1 and 5),
  comment text,
  created_at timestamptz not null default now()
);

create table public.activity_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid,
  actor_role text not null,
  channel public.channel not null,
  action text not null,
  job_id uuid references public.jobs (id)
);
create index on public.activity_log (job_id);

-- ---------------------------------------------------------------- helpers
create or replace function public.my_staff_role() returns public.staff_role
language sql stable security definer set search_path = '' as $$
  select role from public.staff_members where user_id = auth.uid() and active
$$;

create or replace function public.is_staff(roles public.staff_role[] default null) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.staff_members
    where user_id = auth.uid() and active
      and (roles is null or role = any (roles) or role = 'owner'))
$$;

create or replace function public.is_technician() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.technicians where id = auth.uid() and status = 'active')
$$;

create or replace function public.log_event(p_job uuid, p_action text, p_channel public.channel, p_role text)
returns void language sql security definer set search_path = '' as $$
  insert into public.activity_log (actor_id, actor_role, channel, action, job_id)
  values (auth.uid(), p_role, p_channel, p_action, p_job)
$$;
revoke execute on function public.log_event from public, anon, authenticated;

-- new sign-ups get a profile
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, phone, full_name)
  values (new.id, new.phone, new.raw_user_meta_data ->> 'full_name')
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
create trigger jobs_touch before update on public.jobs
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------- row level security
alter table public.settings enable row level security;
alter table public.profiles enable row level security;
alter table public.staff_members enable row level security;
alter table public.technicians enable row level security;
alter table public.applications enable row level security;
alter table public.trades enable row level security;
alter table public.job_items enable row level security;
alter table public.addresses enable row level security;
alter table public.jobs enable row level security;
alter table public.quotes enable row level security;
alter table public.job_secrets enable row level security;
alter table public.payments enable row level security;
alter table public.disputes enable row level security;
alter table public.ratings enable row level security;
alter table public.activity_log enable row level security;

-- public reads: the price menu and fees
create policy "menu is public" on public.trades for select using (true);
create policy "menu items are public" on public.job_items for select using (active or (select public.is_staff()));
create policy "settings are public" on public.settings for select using (true);
create policy "owner edits prices" on public.job_items for update to authenticated
  using ((select public.is_staff(array['owner']::public.staff_role[])));
create policy "owner edits settings" on public.settings for update to authenticated
  using ((select public.is_staff(array['owner']::public.staff_role[])));

-- profiles: yourself, staff, and the other party on a shared job (name only is shown in the app)
create policy "read own profile" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.is_staff()));
create policy "update own name" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
-- the kind column can only be changed by the server functions
revoke update on public.profiles from authenticated;
grant update (full_name) on public.profiles to authenticated;

create policy "staff list" on public.staff_members for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_staff()));

create policy "technician reads self, staff read all" on public.technicians for select to authenticated
  using (id = (select auth.uid()) or (select public.is_staff()));

create policy "anyone can apply" on public.applications for insert to anon, authenticated
  with check (stage = 'applied' and (user_id is null or user_id = (select auth.uid())));
create policy "applicant and vetting read" on public.applications for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_staff(array['operations','vetting']::public.staff_role[])));

create policy "own addresses" on public.addresses for all to authenticated
  using (customer_id = (select auth.uid())) with check (customer_id = (select auth.uid()));

create policy "job parties and staff read" on public.jobs for select to authenticated
  using (customer_id = (select auth.uid())
      or technician_id = (select auth.uid())
      or (select public.is_staff()));

create policy "quote parties read" on public.quotes for select to authenticated
  using (exists (select 1 from public.jobs j where j.id = job_id
      and (j.customer_id = (select auth.uid()) or j.technician_id = (select auth.uid())))
    or (select public.is_staff()));

create policy "payments: parties and money staff" on public.payments for select to authenticated
  using (technician_id = (select auth.uid())
    or exists (select 1 from public.jobs j where j.id = job_id and j.customer_id = (select auth.uid()) and direction in ('in','refund'))
    or (select public.is_staff(array['operations','finance']::public.staff_role[])));

create policy "dispute parties read" on public.disputes for select to authenticated
  using (exists (select 1 from public.jobs j where j.id = job_id
      and (j.customer_id = (select auth.uid()) or j.technician_id = (select auth.uid())))
    or (select public.is_staff(array['operations','support','finance']::public.staff_role[])));

create policy "ratings read" on public.ratings for select to authenticated
  using (exists (select 1 from public.jobs j where j.id = job_id
      and (j.customer_id = (select auth.uid()) or j.technician_id = (select auth.uid())))
    or (select public.is_staff()));

create policy "log: job parties and staff" on public.activity_log for select to authenticated
  using ((select public.is_staff())
    or exists (select 1 from public.jobs j where j.id = job_id
      and (j.customer_id = (select auth.uid()) or j.technician_id = (select auth.uid()))));
-- the activity log is never edited or deleted, by anyone
revoke update, delete, truncate on public.activity_log from anon, authenticated, service_role;

-- live updates for the apps
alter publication supabase_realtime add table public.jobs, public.quotes;
