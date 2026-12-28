-- Batch size and interval for consumption alert emails.

alter table public.contact_settings
  add column if not exists consumption_email_batch_size smallint not null default 20;

alter table public.contact_settings
  add column if not exists consumption_email_interval_minutes smallint not null default 5;

alter table public.contact_settings
  drop constraint if exists contact_settings_consumption_email_batch_size_check;

alter table public.contact_settings
  add constraint contact_settings_consumption_email_batch_size_check
  check (consumption_email_batch_size between 1 and 30);

alter table public.contact_settings
  drop constraint if exists contact_settings_consumption_email_interval_check;

alter table public.contact_settings
  add constraint contact_settings_consumption_email_interval_check
  check (consumption_email_interval_minutes between 1 and 1440);
