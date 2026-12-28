-- Forward inbox emails without readings (plain text) to a staff address in paced batches.

create table if not exists public.text_forward_settings (
  id smallint primary key default 1,
  forward_email text not null default '',
  batch_size smallint not null default 10,
  interval_minutes smallint not null default 15,
  last_run_at timestamptz,
  last_error text not null default '',
  updated_at timestamptz not null default now(),
  constraint text_forward_settings_singleton_check check (id = 1),
  constraint text_forward_settings_batch_size_check check (batch_size between 1 and 30),
  constraint text_forward_settings_interval_check check (interval_minutes between 1 and 1440)
);

insert into public.text_forward_settings (id) values (1) on conflict (id) do nothing;

alter table public.text_forward_settings enable row level security;

drop policy if exists "text_forward_settings deny client access" on public.text_forward_settings;
create policy "text_forward_settings deny client access"
on public.text_forward_settings
as restrictive
for all
to anon, authenticated
using (false)
with check (false);

alter table public.email_inbox_messages
  add column if not exists forwarded_at timestamptz;

alter table public.email_inbox_messages
  add column if not exists forwarded_to text not null default '';

alter table public.email_inbox_messages
  add column if not exists forward_attempts smallint not null default 0;

alter table public.email_inbox_messages
  add column if not exists forward_error text not null default '';

create index if not exists email_inbox_messages_forwarded_at_idx
  on public.email_inbox_messages (forwarded_at desc nulls last);
