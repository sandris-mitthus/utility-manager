-- Outbound reading reminders: one email per contract number, sent in paced batches.

alter table public.contact_settings
  add column if not exists reading_reminder_enabled boolean not null default false;

alter table public.contact_settings
  add column if not exists reading_reminder_batch_size smallint not null default 10;

alter table public.contact_settings
  add column if not exists reading_reminder_interval_minutes smallint not null default 1;

alter table public.contact_settings
  add column if not exists reading_reminder_last_run_at timestamptz;

alter table public.contact_settings
  add column if not exists reading_reminder_last_error text not null default '';

alter table public.contact_settings
  add column if not exists reading_reminder_lock_token text not null default '';

alter table public.contact_settings
  drop constraint if exists contact_settings_reading_reminder_batch_size_check;

alter table public.contact_settings
  add constraint contact_settings_reading_reminder_batch_size_check
  check (reading_reminder_batch_size between 1 and 30);

alter table public.contact_settings
  drop constraint if exists contact_settings_reading_reminder_interval_minutes_check;

alter table public.contact_settings
  add constraint contact_settings_reading_reminder_interval_minutes_check
  check (reading_reminder_interval_minutes between 1 and 1440);

create table if not exists public.reading_reminder_sends (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete cascade,
  month text not null,
  status text not null,
  error text not null default '',
  attempts smallint not null default 0,
  sent_at timestamptz not null default now(),
  constraint reading_reminder_sends_month_check check (month ~ '^\d{4}-\d{2}$'),
  constraint reading_reminder_sends_status_check check (status in ('sent', 'failed')),
  constraint reading_reminder_sends_attempts_check check (attempts between 0 and 10),
  constraint reading_reminder_sends_client_month_unique unique (client_id, month)
);

create index if not exists reading_reminder_sends_month_status_idx
  on public.reading_reminder_sends (month, status);

alter table public.reading_reminder_sends enable row level security;

drop policy if exists "reading_reminder_sends deny client access" on public.reading_reminder_sends;
create policy "reading_reminder_sends deny client access"
on public.reading_reminder_sends
as restrictive
for all
to anon, authenticated
using (false)
with check (false);

-- Same client email can appear on several contract numbers. Each row is its own email.
create or replace function public.reading_reminder_snapshot(p_month text, p_limit integer)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with eligible as (
    select
      c.id,
      c.client_number,
      coalesce(s.attempts, 0)::integer as attempts
    from public.clients c
    left join public.reading_reminder_sends s
      on s.client_id = c.id
     and s.month = p_month
    where p_month ~ '^\d{4}-\d{2}$'
      and char_length(btrim(c.email)) between 5 and 320
      and btrim(c.email) ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
      and coalesce(s.status, '') <> 'sent'
      and coalesce(s.attempts, 0) < 3
      and exists (
        select 1
        from public.meters m
        where m.client_id = c.id
          and not exists (
            select 1
            from public.readings_submissions rs
            where rs.client_id = c.id
              and rs.month = p_month
              and (
                (
                  pg_catalog.jsonb_typeof(rs.readings) = 'object'
                  and pg_catalog.jsonb_exists(rs.readings, 'values')
                  and pg_catalog.jsonb_typeof(rs.readings -> 'values') = 'object'
                  and pg_catalog.jsonb_exists(rs.readings -> 'values', m.id::text)
                )
                or (
                  pg_catalog.jsonb_typeof(rs.readings) = 'object'
                  and not pg_catalog.jsonb_exists(rs.readings, 'values')
                  and pg_catalog.jsonb_exists(rs.readings, m.id::text)
                )
              )
          )
      )
  )
  select pg_catalog.jsonb_build_object(
    'sentCount', (
      select count(*)::integer
      from public.reading_reminder_sends s
      where s.month = p_month
        and s.status = 'sent'
    ),
    'stoppedCount', (
      select count(*)::integer
      from public.reading_reminder_sends s
      where s.month = p_month
        and s.status = 'failed'
        and s.attempts >= 3
    ),
    'pendingCount', (select count(*)::integer from eligible),
    'candidates', coalesce(
      (
        select pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object('clientId', picked.id, 'attempts', picked.attempts)
          order by picked.client_number, picked.id
        )
        from (
          select e.id, e.client_number, e.attempts
          from eligible e
          order by e.client_number, e.id
          limit least(greatest(coalesce(p_limit, 0), 0), 30)
        ) picked
      ),
      '[]'::jsonb
    )
  );
$$;

revoke all on function public.reading_reminder_snapshot(text, integer) from public;
revoke all on function public.reading_reminder_snapshot(text, integer) from anon, authenticated;
grant execute on function public.reading_reminder_snapshot(text, integer) to service_role;
