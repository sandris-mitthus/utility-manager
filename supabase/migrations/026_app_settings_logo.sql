-- Optional brand logo stored on the settings singleton. Served as the favicon and page mark.

alter table public.app_settings
  add column if not exists logo_mime text not null default '';

alter table public.app_settings
  add column if not exists logo_data text not null default '';
