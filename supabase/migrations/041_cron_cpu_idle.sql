-- Cheap cron skips: remember an empty consumption-alert queue, and store parse version
-- so outdated inbox rows can be found without reading every parsed JSON payload.

alter table public.contact_settings
  add column if not exists consumption_email_idle boolean not null default false;

alter table public.email_inbox_messages
  add column if not exists parse_version smallint not null default 0;

update public.email_inbox_messages
set parse_version = coalesce((parsed ->> 'parseVersion')::integer, 0)
where parse_version = 0
  and parsed ? 'parseVersion';

create index if not exists email_inbox_messages_parse_version_idx
  on public.email_inbox_messages (parse_version);

create index if not exists email_inbox_messages_pending_import_idx
  on public.email_inbox_messages (fetched_at desc)
  where submission_imported_at is null and forwarded_at is null;
