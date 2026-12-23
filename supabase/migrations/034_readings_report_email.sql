-- Scheduled monthly readings CSV report sent by email.

alter table public.contact_settings
  add column if not exists readings_report_email text not null default '';

alter table public.contact_settings
  add column if not exists readings_report_send_date date;

alter table public.contact_settings
  add column if not exists readings_report_send_time time;

alter table public.contact_settings
  add column if not exists readings_report_last_sent_at timestamptz;

alter table public.contact_settings
  add column if not exists readings_report_last_sent_month text not null default '';

alter table public.contact_settings
  add column if not exists readings_report_last_error text not null default '';

alter table public.contact_settings
  add column if not exists readings_report_sent_schedule text not null default '';

alter table public.contact_settings
  add column if not exists readings_report_lock_token text not null default '';

alter table public.contact_settings
  add column if not exists readings_report_locked_at timestamptz;

alter table public.contact_settings
  drop constraint if exists contact_settings_readings_report_email_check;

alter table public.contact_settings
  add constraint contact_settings_readings_report_email_check
  check (char_length(readings_report_email) <= 320);

alter table public.contact_settings
  drop constraint if exists contact_settings_readings_report_last_sent_month_check;

alter table public.contact_settings
  add constraint contact_settings_readings_report_last_sent_month_check
  check (
    readings_report_last_sent_month = ''
    or readings_report_last_sent_month ~ '^\d{4}-\d{2}$'
  );
