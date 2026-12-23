-- Paginated admin meter list. Search covers the full registry, including client fields.

create or replace function public.admin_meter_list_page(
  search text,
  page_offset integer,
  page_limit integer
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  normalized text := btrim(coalesce(search, ''));
  pattern text;
  safe_offset integer := greatest(coalesce(page_offset, 0), 0);
  safe_limit integer := least(greatest(coalesce(page_limit, 40), 1), 100);
  result jsonb;
begin
  if safe_offset > 100000 then
    safe_offset := 100000;
  end if;

  if normalized = '' then
    pattern := null;
  else
    pattern := '%' || replace(replace(replace(normalized, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  with matched as (
    select
      m.id,
      m.number,
      m.type,
      m.type_code,
      m.verification_date,
      m.valid_until,
      m.client_id,
      m.location,
      m.address,
      m.previous_reading,
      m.baseline_reading,
      m.reading_registered_on,
      m.reading_period_end,
      m.reading_record_number,
      case
        when c.id is null then null
        else jsonb_build_object(
          'id', c.id,
          'client_number', c.client_number,
          'name', c.name,
          'address', c.address,
          'email', c.email,
          'phone', c.phone,
          'phone_extra', c.phone_extra,
          'extra_code', c.extra_code,
          'public_token', c.public_token
        )
      end as client
    from public.meters m
    left join public.clients c on c.id = m.client_id
    where pattern is null
      or m.number ilike pattern escape '\'
      or coalesce(m.type_code, '') ilike pattern escape '\'
      or coalesce(m.address, '') ilike pattern escape '\'
      or coalesce(m.location, '') ilike pattern escape '\'
      or (
        case m.type
          when 'hot_water' then 'Karstais ūdens'
          when 'cold_water' then 'Aukstais ūdens'
          when 'sewage' then 'Kanalizācija'
          when 'heating' then 'Apkure'
          else ''
        end
        || case
          when coalesce(m.type_code, '') = '' then ''
          else ' (' || m.type_code || ')'
        end
      ) ilike pattern escape '\'
      or coalesce(c.client_number, '') ilike pattern escape '\'
      or coalesce(c.name, '') ilike pattern escape '\'
      or coalesce(c.address, '') ilike pattern escape '\'
  ),
  page as (
    select *
    from matched
    order by number, id
    offset safe_offset
    limit safe_limit
  )
  select jsonb_build_object(
    'total', (select count(*) from matched),
    'rows', coalesce((
      select jsonb_agg(ordered.row_json)
      from (
        select to_jsonb(page) as row_json
        from page
        order by page.number, page.id
      ) ordered
    ), '[]'::jsonb)
  )
  into result;

  return result;
end;
$$;

revoke all on function public.admin_meter_list_page(text, integer, integer) from public;
revoke all on function public.admin_meter_list_page(text, integer, integer) from anon, authenticated;
grant execute on function public.admin_meter_list_page(text, integer, integer) to service_role;
