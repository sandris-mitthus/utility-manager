-- Landing-page logo height in pixels. The admin bar keeps its own compact size.

alter table public.app_settings
  add column if not exists logo_height_px integer not null default 83;
