-- Per-meter reading source: web, email, whatsapp, phone.

alter table public.readings_submissions
  add column if not exists sources jsonb not null default '{}'::jsonb;

update public.readings_submissions rs
set sources = coalesce((
  select jsonb_object_agg(meter_id, 'web')
  from jsonb_object_keys(
    case
      when jsonb_typeof(rs.readings) = 'object' and rs.readings ? 'values'
        then rs.readings -> 'values'
      else rs.readings
    end
  ) as meter_id
), '{}'::jsonb)
where rs.sources = '{}'::jsonb;

update public.readings_submissions rs
set sources = coalesce((
  select jsonb_object_agg(meter_id, 'email')
  from jsonb_object_keys(
    case
      when jsonb_typeof(rs.readings) = 'object' and rs.readings ? 'values'
        then rs.readings -> 'values'
      else rs.readings
    end
  ) as meter_id
), '{}'::jsonb)
where exists (
  select 1
  from public.email_inbox_messages e
  where e.submission_client_id = rs.client_id
    and e.submission_month = rs.month
    and e.submission_imported_at is not null
);

update public.readings_submissions rs
set sources = coalesce((
  select jsonb_object_agg(meter_id, 'whatsapp')
  from jsonb_object_keys(
    case
      when jsonb_typeof(rs.readings) = 'object' and rs.readings ? 'values'
        then rs.readings -> 'values'
      else rs.readings
    end
  ) as meter_id
), '{}'::jsonb)
where exists (
  select 1
  from public.whatsapp_inbox_messages w
  where w.submission_client_id = rs.client_id
    and w.submission_month = rs.month
    and w.submission_imported_at is not null
);
