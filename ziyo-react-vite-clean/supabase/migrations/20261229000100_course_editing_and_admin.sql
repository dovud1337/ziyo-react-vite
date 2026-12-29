-- Atomic course editing for course owners and role-guarded admin reads.

create function noor_private.course_for_edit(p_course bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  author uuid := auth.uid();
  result jsonb;
begin
  if author is null then raise exception 'Forbidden' using errcode = '42501'; end if;
  select jsonb_build_object(
    'id', c.id,
    'title', c.title,
    'category', c.category,
    'level', c.level,
    'price', c.price,
    'discountPrice', c.discount_price,
    'description', c.description,
    'sections', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id,
        'title', s.title,
        'lessons', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', l.id,
            'title', l.title,
            'type', l.type,
            'content', l.content,
            'videoUrl', coalesce(l.video_url, ''),
            'isPreview', l.is_preview
          ) order by l.position, l.id)
          from public.lessons l where l.section_id = s.id and l.course_id = c.id
        ), '[]'::jsonb)
      ) order by s.position, s.id)
      from public.sections s where s.course_id = c.id
    ), '[]'::jsonb)
  ) into result
  from public.courses c
  where c.id = p_course and c.teacher_id = author;
  if result is null then raise exception 'Forbidden' using errcode = '42501'; end if;
  return result;
end $$;

create function public.course_for_edit(p_course bigint) returns jsonb
language sql stable security invoker set search_path = ''
as $$ select noor_private.course_for_edit(p_course) $$;

create function noor_private.update_course(p_course bigint, payload jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  author uuid := auth.uid();
  owner uuid;
  sec record;
  les record;
  sec_id bigint;
  les_id bigint;
  kept_sections bigint[] := '{}';
  kept_lessons bigint[] := '{}';
begin
  if author is null then raise exception 'Forbidden' using errcode = '42501'; end if;
  select teacher_id into owner from public.courses where id = p_course for update;
  if owner is distinct from author then raise exception 'Forbidden' using errcode = '42501'; end if;
  if nullif(btrim(payload->>'title'), '') is null or
    coalesce(jsonb_array_length(payload->'sections'), 0) = 0 then
    raise exception 'Invalid course';
  end if;

  update public.courses
  set teacher_name = coalesce((select name from public.profiles where id = author), teacher_name),
      title = btrim(payload->>'title'),
      category = payload->>'category',
      level = payload->>'level',
      price = (payload->>'price')::numeric,
      discount_price = (payload->>'discountPrice')::numeric,
      description = coalesce(payload->>'description', '')
  where id = p_course;

  for sec in select * from jsonb_array_elements(payload->'sections') with ordinality loop
    if nullif(btrim(sec.value->>'title'), '') is null or
      coalesce(jsonb_array_length(sec.value->'lessons'), 0) = 0 then
      raise exception 'Invalid section';
    end if;

    sec_id := null;
    if coalesce(sec.value->>'id', '') ~ '^[0-9]+$' then
      select id into sec_id from public.sections
      where id = (sec.value->>'id')::bigint and course_id = p_course;
    end if;

    if sec_id is not null then
      if sec_id = any(kept_sections) then raise exception 'Duplicate section'; end if;
      update public.sections
      set title = btrim(sec.value->>'title'), position = sec.ordinality - 1
      where id = sec_id and course_id = p_course;
    else
      insert into public.sections(course_id, title, position)
      values (p_course, btrim(sec.value->>'title'), sec.ordinality - 1)
      returning id into sec_id;
    end if;
    kept_sections := array_append(kept_sections, sec_id);

    for les in select * from jsonb_array_elements(sec.value->'lessons') with ordinality loop
      if nullif(btrim(les.value->>'title'), '') is null or
        les.value->>'type' not in ('article', 'video') then
        raise exception 'Invalid lesson';
      end if;
      if (les.value->>'type' = 'video' and coalesce(les.value->>'videoUrl', '') !~* '^https://[^/[:space:]]+/')
        or (les.value->>'type' = 'article' and nullif(btrim(les.value->>'content'), '') is null) then
        raise exception 'Lesson material required';
      end if;

      les_id := null;
      if coalesce(les.value->>'id', '') ~ '^[0-9]+$' then
        select id into les_id from public.lessons
        where id = (les.value->>'id')::bigint and course_id = p_course;
      end if;

      if les_id is not null then
        if les_id = any(kept_lessons) then raise exception 'Duplicate lesson'; end if;
        update public.lessons
        set section_id = sec_id,
            title = btrim(les.value->>'title'),
            type = les.value->>'type',
            content = coalesce(les.value->>'content', ''),
            video_url = nullif(les.value->>'videoUrl', ''),
            position = les.ordinality - 1,
            is_preview = coalesce((les.value->>'isPreview')::boolean, false)
        where id = les_id and course_id = p_course;
      else
        insert into public.lessons(course_id, section_id, title, type, content, video_url, position, is_preview)
        values (p_course, sec_id, btrim(les.value->>'title'), les.value->>'type',
          coalesce(les.value->>'content', ''), nullif(les.value->>'videoUrl', ''),
          les.ordinality - 1, coalesce((les.value->>'isPreview')::boolean, false))
        returning id into les_id;
      end if;
      kept_lessons := array_append(kept_lessons, les_id);
    end loop;
  end loop;

  delete from public.lessons where course_id = p_course and not (id = any(kept_lessons));
  delete from public.sections where course_id = p_course and not (id = any(kept_sections));
  return p_course;
end $$;

create function public.update_course(p_course bigint, payload jsonb) returns bigint
language sql security invoker set search_path = ''
as $$ select noor_private.update_course(p_course, payload) $$;

create function noor_private.admin_users()
returns table(id uuid, name text, created_at timestamptz, course_count bigint, enrollment_count bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (auth.jwt()->'app_metadata'->>'role') is distinct from 'admin' then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  return query
    select p.id, p.name, p.created_at,
      coalesce(c.course_count, 0),
      coalesce(e.enrollment_count, 0)
    from public.profiles p
    left join (select teacher_id, count(*) as course_count from public.courses group by teacher_id) c
      on c.teacher_id = p.id
    left join (select user_id, count(*) as enrollment_count from public.enrollments group by user_id) e
      on e.user_id = p.id
    order by p.created_at desc, p.id;
end $$;

create function public.admin_users()
returns table(id uuid, name text, created_at timestamptz, course_count bigint, enrollment_count bigint)
language sql stable security invoker set search_path = ''
as $$ select * from noor_private.admin_users() $$;

create function noor_private.admin_orders()
returns table(
  id uuid, buyer_name text, method text, coupon text, total numeric,
  currency text, status text, item_count bigint, created_at timestamptz, confirmed_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (auth.jwt()->'app_metadata'->>'role') is distinct from 'admin' then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  return query
    select o.id, p.name, o.method, o.coupon, o.total, o.currency, o.status,
      coalesce(i.item_count, 0), o.created_at, o.confirmed_at
    from public.orders o
    join public.profiles p on p.id = o.user_id
    left join (select order_id, count(*) as item_count from public.order_items group by order_id) i
      on i.order_id = o.id
    order by o.created_at desc, o.id;
end $$;

create function public.admin_orders()
returns table(
  id uuid, buyer_name text, method text, coupon text, total numeric,
  currency text, status text, item_count bigint, created_at timestamptz, confirmed_at timestamptz
)
language sql stable security invoker set search_path = ''
as $$ select * from noor_private.admin_orders() $$;

revoke all on function
  noor_private.course_for_edit(bigint), public.course_for_edit(bigint),
  noor_private.update_course(bigint, jsonb), public.update_course(bigint, jsonb),
  noor_private.admin_users(), public.admin_users(),
  noor_private.admin_orders(), public.admin_orders()
  from public, anon;

grant execute on function
  noor_private.course_for_edit(bigint), public.course_for_edit(bigint),
  noor_private.update_course(bigint, jsonb), public.update_course(bigint, jsonb),
  noor_private.admin_users(), public.admin_users(),
  noor_private.admin_orders(), public.admin_orders()
  to authenticated;
