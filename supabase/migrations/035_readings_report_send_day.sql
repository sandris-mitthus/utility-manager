-- Recurring monthly readings report: day of month instead of a one-shot calendar date.

alter table public.contact_settings
  add column if not exists readings_report_send_day smallint;

alter table public.contact_settings
  drop constraint if exists contact_settings_readings_report_send_day_check;

alter table public.contact_settings
  add constraint contact_settings_readings_report_send_day_check
  check (
    readings_report_send_day is null
    or readings_report_send_day between 1 and 31
  );

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'contact_settings'
      and column_name = 'readings_report_send_date'
  ) then
    update public.contact_settings
    set readings_report_send_day = extract(day from readings_report_send_date)::smallint
    where readings_report_send_day is null
      and readings_report_send_date is not null;
  end if;
end $$;

alter table public.contact_settings
  drop column if exists readings_report_send_date;
