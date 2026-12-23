-- Public origin for client links, reminder emails, cron URLs and the voice-agent endpoint.

alter table public.app_settings
  add column if not exists public_site_url text not null default 'https://skaititajilimbazusiltums.lv';

update public.app_settings
set public_site_url = 'https://skaititajilimbazusiltums.lv'
where id = 1
  and (public_site_url is null or btrim(public_site_url) = '');
