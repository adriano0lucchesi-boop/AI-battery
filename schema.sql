-- Run this once in Supabase Dashboard → SQL Editor.
-- Customer-owned app data is accessible only to its authenticated owner.
create table if not exists public.user_app_data (
  user_id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- Billing data is readable by the owner, but writable only by trusted server code.
create table if not exists public.user_billing (
  user_id uuid primary key references auth.users (id) on delete cascade,
  trial_started_at timestamptz not null default now(),
  status text not null default 'trialing'
    check (status in ('trialing','active','past_due','on_hold','cancelled','expired','failed')),
  subscription_id text,
  customer_id text,
  last_event_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.user_app_data enable row level security;
alter table public.user_billing enable row level security;

revoke all on public.user_app_data from anon, authenticated;
revoke all on public.user_billing from anon, authenticated;
grant select, insert, update on public.user_app_data to authenticated;
grant select on public.user_billing to authenticated;

-- Users may always read their own saved dashboard, including after a trial ends.
drop policy if exists "Users can read their own app data" on public.user_app_data;
create policy "Users can read their own app data"
  on public.user_app_data for select to authenticated
  using ((select auth.uid()) = user_id);

-- Writes require an unexpired 7-day trial or a subscription confirmed by Dodo webhook.
drop policy if exists "Users can create their own app data during trial or subscription" on public.user_app_data;
create policy "Users can create their own app data during trial or subscription"
  on public.user_app_data for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.user_billing b
      where b.user_id = (select auth.uid())
        and (b.status in ('active','past_due') or b.trial_started_at > now() - interval '7 days')
    )
  );

drop policy if exists "Users can update their own app data during trial or subscription" on public.user_app_data;
create policy "Users can update their own app data during trial or subscription"
  on public.user_app_data for update to authenticated
  using (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.user_billing b
      where b.user_id = (select auth.uid())
        and (b.status in ('active','past_due') or b.trial_started_at > now() - interval '7 days')
    )
  )
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.user_billing b
      where b.user_id = (select auth.uid())
        and (b.status in ('active','past_due') or b.trial_started_at > now() - interval '7 days')
    )
  );

-- The client can read only its own billing state. No client-side insert/update/delete policies.
drop policy if exists "Users can read their own billing status" on public.user_billing;
create policy "Users can read their own billing status"
  on public.user_billing for select to authenticated
  using ((select auth.uid()) = user_id);


-- Provider connection secrets are encrypted by server code and are never readable by clients.
create table if not exists public.provider_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null check (provider in ('deepseek')),
  encrypted_secret text not null,
  secret_iv text not null,
  secret_tag text not null,
  status text not null default 'connected' check (status in ('connected','invalid')),
  last_error_code text,
  last_checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, provider)
);

create table if not exists public.provider_metrics (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null check (provider in ('deepseek')),
  metric_type text not null check (metric_type in ('api_balance')),
  amount numeric(20,8) not null,
  currency text not null check (currency in ('USD','CNY')),
  is_available boolean not null default false,
  checked_at timestamptz not null default now()
);

create index if not exists provider_metrics_owner_provider_time_idx
  on public.provider_metrics (user_id, provider, checked_at desc);

alter table public.provider_connections enable row level security;
alter table public.provider_metrics enable row level security;

-- Intentionally no client policies: provider credentials and snapshots are accessed only
-- through authenticated serverless functions using the Supabase service-role key.
revoke all on public.provider_connections from anon, authenticated;
revoke all on public.provider_metrics from anon, authenticated;
grant all on public.provider_connections to service_role;
grant all on public.provider_metrics to service_role;
