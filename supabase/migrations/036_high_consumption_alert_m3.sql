-- Admin threshold for highlighting inbox emails whose meter consumption is too high.
-- 0 means highlighting is off.

alter table public.contact_settings
  add column if not exists high_consumption_alert_m3 numeric(12, 3) not null default 0;

alter table public.contact_settings
  drop constraint if exists contact_settings_high_consumption_alert_m3_check;

alter table public.contact_settings
  add constraint contact_settings_high_consumption_alert_m3_check
  check (high_consumption_alert_m3 >= 0);
