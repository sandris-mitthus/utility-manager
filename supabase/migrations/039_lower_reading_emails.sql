-- Emails to clients whose submitted reading is lower than the previous one.
-- *_since keeps earlier submissions from being emailed when the switch is turned on.

alter table public.contact_settings
  add column if not exists consumption_email_lower_enabled boolean not null default false;

alter table public.contact_settings
  add column if not exists consumption_email_lower_since timestamptz;
