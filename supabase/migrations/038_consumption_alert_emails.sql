-- Separate consumption thresholds for private and business clients, plus emails to the submitter.
-- 0 means the threshold is off.

do $$
begin
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'contact_settings'
      and column_name = 'high_consumption_alert_business_m3'
  ) then
    alter table public.contact_settings
      add column high_consumption_alert_business_m3 numeric(12, 3) not null default 0;

    -- Until now one threshold covered everyone, so business clients start with the same value.
    update public.contact_settings
    set high_consumption_alert_business_m3 = high_consumption_alert_m3;
  end if;
end
$$;

alter table public.contact_settings
  drop constraint if exists contact_settings_high_consumption_alert_business_m3_check;

alter table public.contact_settings
  add constraint contact_settings_high_consumption_alert_business_m3_check
  check (high_consumption_alert_business_m3 >= 0);

-- The *_since columns keep earlier submissions from being emailed when a switch is turned on.
alter table public.contact_settings
  add column if not exists consumption_email_private_enabled boolean not null default false;

alter table public.contact_settings
  add column if not exists consumption_email_private_since timestamptz;

alter table public.contact_settings
  add column if not exists consumption_email_business_enabled boolean not null default false;

alter table public.contact_settings
  add column if not exists consumption_email_business_since timestamptz;

alter table public.contact_settings
  add column if not exists consumption_email_last_run_at timestamptz;

alter table public.contact_settings
  add column if not exists consumption_email_last_error text not null default '';

create table if not exists public.consumption_alert_sends (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete cascade,
  month text not null,
  readings_key text not null,
  status text not null,
  error text not null default '',
  attempts smallint not null default 0,
  updated_at timestamptz not null default now(),
  constraint consumption_alert_sends_month_check check (month ~ '^\d{4}-\d{2}$'),
  constraint consumption_alert_sends_status_check check (status in ('sending', 'sent', 'failed')),
  constraint consumption_alert_sends_attempts_check check (attempts between 0 and 10),
  constraint consumption_alert_sends_unique unique (client_id, month, readings_key)
);

create index if not exists consumption_alert_sends_month_status_idx
  on public.consumption_alert_sends (month, status);

create index if not exists readings_submissions_submitted_at_idx
  on public.readings_submissions (submitted_at);

alter table public.consumption_alert_sends enable row level security;

drop policy if exists "consumption_alert_sends deny client access" on public.consumption_alert_sends;
create policy "consumption_alert_sends deny client access"
on public.consumption_alert_sends
as restrictive
for all
to anon, authenticated
using (false)
with check (false);
