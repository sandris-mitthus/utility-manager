-- Paginated admin client list. Search covers the full registry, including meter addresses.

create or replace function public.admin_client_list_page(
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
      c.id,
      c.client_number,
      c.name,
      c.address,
      c.email,
      c.phone,
      c.phone_extra,
      c.extra_code,
      c.public_token
    from public.clients c
    where pattern is null
      or c.client_number ilike pattern escape '\'
      or coalesce(c.name, '') ilike pattern escape '\'
      or c.address ilike pattern escape '\'
      or coalesce(c.email, '') ilike pattern escape '\'
      or coalesce(c.phone, '') ilike pattern escape '\'
      or coalesce(c.phone_extra, '') ilike pattern escape '\'
      or coalesce(c.extra_code, '') ilike pattern escape '\'
      or exists (
        select 1
        from public.meters m
        where m.client_id = c.id
          and coalesce(m.address, '') ilike pattern escape '\'
      )
  ),
  page as (
    select *
    from matched
    order by client_number, id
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
        order by page.client_number, page.id
      ) ordered
    ), '[]'::jsonb)
  )
  into result;

  return result;
end;
$$;

revoke all on function public.admin_client_list_page(text, integer, integer) from public;
revoke all on function public.admin_client_list_page(text, integer, integer) from anon, authenticated;
grant execute on function public.admin_client_list_page(text, integer, integer) to service_role;
