-- Keep course category names used by existing installations and links.
create table public.course_categories (
  name text primary key check (name <> 'Все' and length(btrim(name)) > 0),
  label_tg text not null check (length(btrim(label_tg)) > 0),
  label_en text not null check (length(btrim(label_en)) > 0)
);
insert into public.course_categories values
  ('Программирование','Барномасозӣ','Programming'), ('Дизайн','Дизайн','Design'),
  ('Маркетинг','Маркетинг','Marketing'), ('Языки','Забонҳо','Languages'), ('AI','AI','AI'),
  ('Бизнес','Бизнес','Business'), ('Аналитика','Таҳлил','Analytics'), ('Контент','Мазмун','Content');
insert into public.course_categories
  select distinct category,category,category from public.courses
  where category not in (select name from public.course_categories)
  on conflict do nothing;
alter table public.courses add foreign key (category) references public.course_categories(name)
  on update cascade on delete restrict;
create index on public.courses(category);
alter table public.course_categories enable row level security;
revoke all on public.course_categories from public, anon, authenticated;
grant select on public.course_categories to anon, authenticated;
grant insert, update, delete on public.course_categories to authenticated;
create policy categories_read on public.course_categories for select using (true);
create policy categories_manage on public.course_categories for all to authenticated
  using (((select auth.jwt())->'app_metadata'->>'role') = 'admin')
  with check (((select auth.jwt())->'app_metadata'->>'role') = 'admin');

create table public.support_messages (
  id bigint generated always as identity primary key,
  name text not null check (length(btrim(name)) between 1 and 120),
  email text not null check (length(email) <= 254 and email ~ '^[^@[:space:]]+@[^@[:space:]]+$'),
  message text not null check (length(btrim(message)) between 1 and 4000),
  created_at timestamptz not null default now()
);
alter table public.support_messages enable row level security;
revoke all on public.support_messages from public, anon, authenticated;
grant insert (name,email,message) on public.support_messages to anon, authenticated;
grant select on public.support_messages to authenticated;
create policy support_create on public.support_messages for insert to anon, authenticated with check (true);
create policy support_admin_read on public.support_messages for select to authenticated
  using (((select auth.jwt())->'app_metadata'->>'role') = 'admin');

create table public.lesson_submissions (
  user_id uuid not null,
  course_id bigint not null,
  lesson_id bigint not null,
  body text not null check (length(btrim(body)) between 1 and 10000),
  updated_at timestamptz not null default now(),
  primary key (user_id,lesson_id),
  foreign key (user_id,course_id) references public.enrollments(user_id,course_id) on delete cascade,
  foreign key (lesson_id,course_id) references public.lessons(id,course_id) on delete cascade
);
create index on public.lesson_submissions(course_id);
alter table public.lesson_submissions enable row level security;
revoke all on public.lesson_submissions from public, anon, authenticated;
grant select, insert (user_id,course_id,lesson_id,body), update (user_id,course_id,lesson_id,body)
  on public.lesson_submissions to authenticated;
create policy submissions_student on public.lesson_submissions for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy submissions_teacher on public.lesson_submissions for select to authenticated
  using (exists (select 1 from public.courses c where c.id = course_id and c.teacher_id = (select auth.uid())));

create function noor_private.validate_submission() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.lessons where id = new.lesson_id and course_id = new.course_id
    and assignment <> '' for share;
  if not found then raise exception 'Assignment unavailable'; end if;
  new.updated_at := now();
  return new;
end $$;
create trigger validate_submission before insert or update on public.lesson_submissions
  for each row execute function noor_private.validate_submission();

create function noor_private.require_submission() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.lessons where id = new.lesson_id and assignment <> '')
    and not exists (select 1 from public.lesson_submissions where lesson_id = new.lesson_id and user_id = new.user_id)
    then raise exception 'Submit the assignment first'; end if;
  return new;
end $$;
create trigger require_submission before insert on public.completed_lessons
  for each row execute function noor_private.require_submission();

create function public.instructor_submissions()
returns table (user_id uuid, lesson_id bigint, course_title text, lesson_title text,
               student_name text, body text, updated_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  select s.user_id,s.lesson_id,c.title,l.title,p.name,s.body,s.updated_at
  from public.lesson_submissions s join public.courses c on c.id = s.course_id
  join public.lessons l on l.id = s.lesson_id join public.profiles p on p.id = s.user_id
  where c.teacher_id = (select auth.uid()) order by s.updated_at desc
$$;
revoke all on function public.instructor_submissions() from public, anon;
grant execute on function public.instructor_submissions() to authenticated;

create or replace function noor_private.publish_course(payload jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  course bigint; section bigint; sec record; les record;
  author uuid := auth.uid();
  blocked boolean;
  course_status text;
  course_lang text;
begin
  if author is null then raise exception 'Invalid course'; end if;
  select is_blocked into blocked from public.profiles where id = author;
  if coalesce(blocked, false) then raise exception 'Account blocked' using errcode = '42501'; end if;
  if nullif(btrim(payload->>'title'), '') is null or
    coalesce(jsonb_array_length(payload->'sections'), 0) = 0 then raise exception 'Invalid course'; end if;
  course_status := coalesce(nullif(payload->>'status', ''), 'published');
  if course_status not in ('draft', 'published') then raise exception 'Invalid status'; end if;
  course_lang := coalesce(nullif(payload->>'language', ''), 'ru');
  if course_lang not in ('ru', 'tg', 'en') then raise exception 'Invalid language'; end if;

  insert into public.courses(
    teacher_id, teacher_name, title, category, level, price, discount_price, description, tone,
    language, duration_minutes, requirements, outcomes, status
  )
  values (
    author,
    (select name from public.profiles where id = author),
    btrim(payload->>'title'),
    payload->>'category',
    payload->>'level',
    (payload->>'price')::numeric,
    (payload->>'discountPrice')::numeric,
    coalesce(payload->>'description', ''),
    coalesce(payload->>'tone', 'green'),
    course_lang,
    coalesce((payload->>'durationMinutes')::int, 0),
    coalesce(payload->>'requirements', ''),
    coalesce(payload->>'outcomes', ''),
    course_status
  ) returning id into course;

  for sec in select * from jsonb_array_elements(payload->'sections') with ordinality loop
    if nullif(btrim(sec.value->>'title'), '') is null or coalesce(jsonb_array_length(sec.value->'lessons'), 0) = 0
      then raise exception 'Invalid section'; end if;
    insert into public.sections(course_id, title, position)
      values (course, btrim(sec.value->>'title'), sec.ordinality - 1) returning id into section;
    for les in select * from jsonb_array_elements(sec.value->'lessons') with ordinality loop
      if nullif(btrim(les.value->>'title'), '') is null or les.value->>'type' not in ('article', 'video')
        then raise exception 'Invalid lesson'; end if;
      if (les.value->>'type' = 'video' and coalesce(les.value->>'videoUrl', '') !~* '^https://[^/[:space:]]+/')
        or (les.value->>'type' = 'article' and nullif(btrim(les.value->>'content'), '') is null)
        then raise exception 'Lesson material required'; end if;
      insert into public.lessons(course_id, section_id, title, type, content, video_url, position, is_preview, resources, assignment, quiz)
      values (
        course, section, btrim(les.value->>'title'), les.value->>'type',
        coalesce(les.value->>'content', ''), nullif(les.value->>'videoUrl', ''),
        les.ordinality - 1, coalesce((les.value->>'isPreview')::boolean, false),
        noor_private.normalize_resources(les.value->'resources'),
        btrim(coalesce(les.value->>'assignment', '')),
        noor_private.normalize_quiz(les.value->'quiz')
      );
    end loop;
  end loop;
  return course;
end $$;

create or replace function noor_private.course_for_edit(p_course bigint) returns jsonb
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
    'language', c.language,
    'durationMinutes', c.duration_minutes,
    'requirements', c.requirements,
    'outcomes', c.outcomes,
    'status', c.status,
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
            'isPreview', l.is_preview,
            'resources', l.resources,
            'quiz', l.quiz,
            'assignment', l.assignment
          ) order by l.position, l.id)
          from public.lessons l where l.section_id = s.id and l.course_id = c.id
        ), '[]'::jsonb)
      ) order by s.position, s.id)
      from public.sections s where s.course_id = c.id
    ), '[]'::jsonb)
  ) into result
  from public.courses c
  where c.id = p_course and (c.teacher_id = author or auth.jwt()->'app_metadata'->>'role' = 'admin');
  if result is null then raise exception 'Forbidden' using errcode = '42501'; end if;
  return result;
end $$;

create or replace function noor_private.update_course(p_course bigint, payload jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  author uuid := auth.uid();
  owner uuid;
  current_status text;
  is_admin boolean := coalesce(auth.jwt()->'app_metadata'->>'role' = 'admin', false);
  blocked boolean;
  course_status text;
  course_lang text;
  sec record;
  les record;
  sec_id bigint;
  les_id bigint;
  kept_sections bigint[] := '{}';
  kept_lessons bigint[] := '{}';
begin
  if author is null then raise exception 'Forbidden' using errcode = '42501'; end if;
  select is_blocked into blocked from public.profiles where id = author;
  if coalesce(blocked, false) then raise exception 'Account blocked' using errcode = '42501'; end if;
  select teacher_id, status into owner, current_status from public.courses where id = p_course for update;
  if not found or (owner is distinct from author and not is_admin) then raise exception 'Forbidden' using errcode = '42501'; end if;
  if nullif(btrim(payload->>'title'), '') is null or
    coalesce(jsonb_array_length(payload->'sections'), 0) = 0 then
    raise exception 'Invalid course';
  end if;
  course_status := coalesce(nullif(payload->>'status', ''), 'published');
  if current_status = 'archived' then
    -- Publishing an archived course again requires the moderation action.
    course_status := 'archived';
  end if;
  if course_status = 'draft' and current_status <> 'draft' and exists (
    select 1 from public.enrollments where course_id = p_course
  ) then raise exception 'A course with enrolled students must remain available'; end if;
  if course_status not in ('draft', 'published', 'archived') or (course_status = 'archived' and current_status <> 'archived') then raise exception 'Invalid status'; end if;
  course_lang := coalesce(nullif(payload->>'language', ''), 'ru');
  if course_lang not in ('ru', 'tg', 'en') then raise exception 'Invalid language'; end if;

  update public.courses
  set teacher_name = coalesce((select name from public.profiles where id = owner), teacher_name),
      title = btrim(payload->>'title'),
      category = payload->>'category',
      level = payload->>'level',
      language = course_lang,
      duration_minutes = coalesce((payload->>'durationMinutes')::int, duration_minutes),
      requirements = coalesce(payload->>'requirements', requirements),
      outcomes = coalesce(payload->>'outcomes', outcomes),
      status = course_status,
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
            is_preview = coalesce((les.value->>'isPreview')::boolean, false),
            resources = noor_private.normalize_resources(les.value->'resources'),
            assignment = case when les.value ? 'assignment' then btrim(coalesce(les.value->>'assignment','')) else assignment end,
            quiz = noor_private.normalize_quiz(les.value->'quiz')
        where id = les_id and course_id = p_course;
      else
        insert into public.lessons(course_id, section_id, title, type, content, video_url, position, is_preview, resources, assignment, quiz)
        values (
          p_course, sec_id, btrim(les.value->>'title'), les.value->>'type',
          coalesce(les.value->>'content', ''), nullif(les.value->>'videoUrl', ''),
          les.ordinality - 1, coalesce((les.value->>'isPreview')::boolean, false),
          noor_private.normalize_resources(les.value->'resources'),
          btrim(coalesce(les.value->>'assignment', '')),
          noor_private.normalize_quiz(les.value->'quiz')
        )
        returning id into les_id;
      end if;
      kept_lessons := array_append(kept_lessons, les_id);
    end loop;
  end loop;

  delete from public.lessons where course_id = p_course and not (id = any(kept_lessons));
  delete from public.sections where course_id = p_course and not (id = any(kept_sections));
  if is_admin and owner <> author then
    insert into public.admin_audit_logs(admin_id,action,target_type,target_id)
      values (author,'course.edit','course',p_course::text);
  end if;
  return p_course;
end $$;
