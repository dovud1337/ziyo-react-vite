-- Commercial platform features: rich course metadata, drafts, lesson resources/quizzes/notes,
-- resume learning, 1-click free enrollment, instructor analytics, and admin moderation/audit log.

alter table public.courses
  add column language text not null default 'ru' check (language in ('ru', 'tg', 'en')),
  add column duration_minutes int not null default 0 check (duration_minutes >= 0),
  add column requirements text not null default '',
  add column outcomes text not null default '',
  add column status text not null default 'published' check (status in ('draft', 'published', 'archived'));

alter table public.profiles
  add column bio text not null default '',
  add column is_blocked boolean not null default false;

grant update (name, bio) on public.profiles to authenticated;

alter table public.lessons
  add column resources jsonb not null default '[]'::jsonb,
  add column quiz jsonb;

alter table public.enrollments
  add column last_lesson_id bigint;
alter table public.enrollments
  add foreign key (last_lesson_id, course_id)
  references public.lessons(id, course_id) on delete set null (last_lesson_id);

-- Drafts and archived courses are visible only to their author and admins.
drop policy if exists "courses are publicly readable" on public.courses;
create policy courses_read on public.courses for select to anon, authenticated using (
  status = 'published'
  or teacher_id = (select auth.uid())
  or (auth.jwt()->'app_metadata'->>'role') = 'admin'
);

-- Aggregate enrollment counts safely without exposing student identities.
create function noor_private.course_enrollment_counts()
returns table(course_id bigint, student_count bigint)
language sql stable security definer set search_path = '' as $$
  select e.course_id, count(*)::bigint from public.enrollments e group by e.course_id
$$;
revoke all on function noor_private.course_enrollment_counts() from public;
grant execute on function noor_private.course_enrollment_counts() to anon, authenticated;

create or replace view public.course_cards with (security_invoker = true) as
select c.id, c.teacher_id, c.teacher_name, c.title, c.category, c.level, c.price, c.discount_price,
  c.tone, c.created_at, coalesce(l.lesson_count, 0) as lesson_count,
  coalesce(r.review_count, 0) as review_count, r.avg_rating, pv.preview_video_url as first_video_url,
  c.language, c.duration_minutes, c.status, coalesce(sc.student_count, 0) as student_count
from public.courses c
left join (select course_id, count(id) as lesson_count from public.lessons group by course_id) l on l.course_id = c.id
left join (select course_id, count(*) as review_count, round(avg(rating), 1) as avg_rating
  from public.reviews group by course_id) r on r.course_id = c.id
left join noor_private.course_enrollment_counts() sc on sc.course_id = c.id
left join lateral (select le.preview_video_url from public.sections s join public.lessons le on le.section_id = s.id
  where s.course_id = c.id and le.type = 'video' and le.preview_video_url is not null
  order by s.position, le.position, le.id limit 1) pv on true
where c.status = 'published';

-- Student notes and quiz attempts, constrained to enrolled courses and real lessons.
create table public.lesson_notes (
  user_id uuid not null references public.profiles(id) on delete cascade,
  course_id bigint not null,
  lesson_id bigint not null,
  content text not null default '',
  updated_at timestamptz not null default now(),
  primary key (user_id, lesson_id),
  foreign key (user_id, course_id) references public.enrollments(user_id, course_id) on delete cascade,
  foreign key (lesson_id, course_id) references public.lessons(id, course_id) on delete cascade
);
create index on public.lesson_notes(course_id);
create index on public.lesson_notes(lesson_id, course_id);

create table public.quiz_attempts (
  user_id uuid not null references public.profiles(id) on delete cascade,
  course_id bigint not null,
  lesson_id bigint not null,
  score int not null check (score >= 0),
  total int not null check (total > 0 and score <= total),
  passed boolean not null default false,
  submitted_at timestamptz not null default now(),
  primary key (user_id, lesson_id),
  foreign key (user_id, course_id) references public.enrollments(user_id, course_id) on delete cascade,
  foreign key (lesson_id, course_id) references public.lessons(id, course_id) on delete cascade
);
create index on public.quiz_attempts(course_id);
create index on public.quiz_attempts(lesson_id, course_id);

-- User complaints and admin audit log.
create table public.reports (
  id bigint generated always as identity primary key,
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  target_type text not null check (target_type in ('course', 'review', 'user')),
  target_id text not null,
  reason text not null check (nullif(btrim(reason), '') is not null),
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  created_at timestamptz not null default now()
);
create index on public.reports(reporter_id);
create index on public.reports(status, created_at desc);

create table public.admin_audit_logs (
  id bigint generated always as identity primary key,
  admin_id uuid not null references public.profiles(id) on delete cascade,
  action text not null,
  target_type text not null,
  target_id text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index on public.admin_audit_logs(admin_id);
create index on public.admin_audit_logs(created_at desc);

alter table public.lesson_notes enable row level security;
alter table public.quiz_attempts enable row level security;
alter table public.reports enable row level security;
alter table public.admin_audit_logs enable row level security;

revoke all on public.lesson_notes, public.quiz_attempts, public.reports, public.admin_audit_logs from public, anon, authenticated;
grant select, insert, update, delete on public.lesson_notes to authenticated;
grant select, insert, update on public.quiz_attempts to authenticated;
grant select, insert on public.reports to authenticated;

create policy own_lesson_notes on public.lesson_notes for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own_quiz_attempts on public.quiz_attempts for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own_reports_select on public.reports for select to authenticated
  using (reporter_id = (select auth.uid()));
create policy own_reports_insert on public.reports for insert to authenticated
  with check (reporter_id = (select auth.uid()));

-- Expand lesson_material to return protected resources and quiz data alongside content and video_url.
drop function public.lesson_material(bigint);
drop function noor_private.lesson_material(bigint);

create function noor_private.lesson_material(p_lesson bigint)
returns table(content text, video_url text, resources jsonb, quiz jsonb)
language sql stable security definer set search_path = '' as $$
  select l.content, l.video_url, l.resources, l.quiz
  from public.lessons l
  join public.courses c on c.id = l.course_id
  where l.id = p_lesson and (
    (l.is_preview and c.status = 'published')
    or c.teacher_id = (select auth.uid())
    or exists (select 1 from public.enrollments e where e.course_id = c.id and e.user_id = (select auth.uid()))
  )
$$;
create function public.lesson_material(p_lesson bigint)
returns table(content text, video_url text, resources jsonb, quiz jsonb)
language sql stable security invoker set search_path = ''
as $$ select * from noor_private.lesson_material(p_lesson) $$;
revoke all on function noor_private.lesson_material(bigint), public.lesson_material(bigint) from public;
grant execute on function noor_private.lesson_material(bigint), public.lesson_material(bigint) to anon, authenticated;

-- Helper validating optional lesson resources and quiz payload.
create function noor_private.normalize_resources(raw jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  item record;
  out_arr jsonb := '[]'::jsonb;
begin
  if raw is null or jsonb_typeof(raw) <> 'array' then return '[]'::jsonb; end if;
  for item in select * from jsonb_array_elements(raw) loop
    if nullif(btrim(item.value->>'title'), '') is not null
      and coalesce(item.value->>'url', '') ~* '^https://[^/[:space:]]+/' then
      out_arr := out_arr || jsonb_build_object(
        'title', btrim(item.value->>'title'),
        'url', btrim(item.value->>'url')
      );
    end if;
  end loop;
  return out_arr;
end $$;

create function noor_private.normalize_quiz(raw jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  q record;
  questions jsonb := '[]'::jsonb;
  opts jsonb;
  idx int;
begin
  if raw is null or jsonb_typeof(raw) <> 'object' or jsonb_typeof(raw->'questions') <> 'array' then
    return null;
  end if;
  for q in select * from jsonb_array_elements(raw->'questions') loop
    opts := q.value->'options';
    if nullif(btrim(q.value->>'prompt'), '') is null
      or jsonb_typeof(opts) <> 'array'
      or jsonb_array_length(opts) < 2 then
      continue;
    end if;
    idx := coalesce((q.value->>'correctIndex')::int, 0);
    if idx < 0 or idx >= jsonb_array_length(opts) then idx := 0; end if;
    questions := questions || jsonb_build_object(
      'prompt', btrim(q.value->>'prompt'),
      'options', opts,
      'correctIndex', idx
    );
  end loop;
  if jsonb_array_length(questions) = 0 then return null; end if;
  return jsonb_build_object('questions', questions);
end $$;

-- Update publish_course, course_for_edit, and update_course with full commercial fields.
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
      insert into public.lessons(course_id, section_id, title, type, content, video_url, position, is_preview, resources, quiz)
      values (
        course, section, btrim(les.value->>'title'), les.value->>'type',
        coalesce(les.value->>'content', ''), nullif(les.value->>'videoUrl', ''),
        les.ordinality - 1, coalesce((les.value->>'isPreview')::boolean, false),
        noor_private.normalize_resources(les.value->'resources'),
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
            'quiz', l.quiz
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

create or replace function noor_private.update_course(p_course bigint, payload jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  author uuid := auth.uid();
  owner uuid;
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
  select teacher_id into owner from public.courses where id = p_course for update;
  if owner is distinct from author then raise exception 'Forbidden' using errcode = '42501'; end if;
  if nullif(btrim(payload->>'title'), '') is null or
    coalesce(jsonb_array_length(payload->'sections'), 0) = 0 then
    raise exception 'Invalid course';
  end if;
  course_status := coalesce(nullif(payload->>'status', ''), 'published');
  if course_status not in ('draft', 'published') then raise exception 'Invalid status'; end if;
  course_lang := coalesce(nullif(payload->>'language', ''), 'ru');
  if course_lang not in ('ru', 'tg', 'en') then raise exception 'Invalid language'; end if;

  update public.courses
  set teacher_name = coalesce((select name from public.profiles where id = author), teacher_name),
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
            quiz = noor_private.normalize_quiz(les.value->'quiz')
        where id = les_id and course_id = p_course;
      else
        insert into public.lessons(course_id, section_id, title, type, content, video_url, position, is_preview, resources, quiz)
        values (
          p_course, sec_id, btrim(les.value->>'title'), les.value->>'type',
          coalesce(les.value->>'content', ''), nullif(les.value->>'videoUrl', ''),
          les.ordinality - 1, coalesce((les.value->>'isPreview')::boolean, false),
          noor_private.normalize_resources(les.value->'resources'),
          noor_private.normalize_quiz(les.value->'quiz')
        )
        returning id into les_id;
      end if;
      kept_lessons := array_append(kept_lessons, les_id);
    end loop;
  end loop;

  delete from public.lessons where course_id = p_course and not (id = any(kept_lessons));
  delete from public.sections where course_id = p_course and not (id = any(kept_sections));
  return p_course;
end $$;

-- 1-click free enrollment for zero-price published courses.
create function noor_private.enroll_free(p_course bigint) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  buyer uuid := auth.uid();
  blocked boolean;
  c public.courses;
  purchase uuid;
begin
  if buyer is null then raise exception 'Authentication required'; end if;
  select is_blocked into blocked from public.profiles where id = buyer;
  if coalesce(blocked, false) then raise exception 'Account blocked' using errcode = '42501'; end if;
  perform 1 from public.profiles where id = buyer for no key update;
  select * into c from public.courses where id = p_course and status = 'published';
  if not found then raise exception 'Course not found'; end if;
  if coalesce(c.discount_price, c.price) <> 0 then raise exception 'Course is not free'; end if;
  if exists (select 1 from public.enrollments where user_id = buyer and course_id = p_course) then
    delete from public.cart_items where user_id = buyer and course_id = p_course;
    return true;
  end if;
  insert into public.orders(user_id, request_id, method, coupon, total)
  values (buyer, gen_random_uuid(), 'card', '', 0)
  returning id into purchase;
  insert into public.order_items(order_id, course_id, title, amount)
  values (purchase, c.id, c.title, 0);
  perform noor_private.confirm_order(purchase, 'free/' || purchase, 0, 'TJS');
  return true;
end $$;
create function public.enroll_free(p_course bigint) returns boolean
language sql security invoker set search_path = '' as $$ select noor_private.enroll_free(p_course) $$;

-- Save last opened lesson on enrollment for seamless resume.
create function noor_private.save_last_lesson(p_course bigint, p_lesson bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  student uuid := auth.uid();
begin
  if student is null then return; end if;
  update public.enrollments
  set last_lesson_id = p_lesson
  where user_id = student and course_id = p_course;
end $$;
create function public.save_last_lesson(p_course bigint, p_lesson bigint) returns void
language sql security invoker set search_path = '' as $$ select noor_private.save_last_lesson(p_course, p_lesson) $$;

-- Real instructor studio views: own courses (including drafts), student progress aggregates, reviews.
create function noor_private.instructor_courses()
returns table(
  id bigint, teacher_id uuid, teacher_name text, title text, category text, level text,
  price numeric, discount_price numeric, tone text, created_at timestamptz,
  lesson_count bigint, review_count bigint, avg_rating numeric, first_video_url text,
  language text, duration_minutes int, status text, student_count bigint
)
language sql stable security definer set search_path = '' as $$
  select c.id, c.teacher_id, c.teacher_name, c.title, c.category, c.level, c.price, c.discount_price,
    c.tone, c.created_at, coalesce(l.lesson_count, 0), coalesce(r.review_count, 0), r.avg_rating,
    pv.preview_video_url, c.language, c.duration_minutes, c.status, coalesce(sc.student_count, 0)
  from public.courses c
  left join (select course_id, count(id) as lesson_count from public.lessons group by course_id) l on l.course_id = c.id
  left join (select course_id, count(*) as review_count, round(avg(rating), 1) as avg_rating
    from public.reviews group by course_id) r on r.course_id = c.id
  left join noor_private.course_enrollment_counts() sc on sc.course_id = c.id
  left join lateral (select le.preview_video_url from public.sections s join public.lessons le on le.section_id = s.id
    where s.course_id = c.id and le.type = 'video' and le.preview_video_url is not null
    order by s.position, le.position, le.id limit 1) pv on true
  where c.teacher_id = (select auth.uid())
  order by c.created_at desc, c.id desc
$$;
create function public.instructor_courses()
returns table(
  id bigint, teacher_id uuid, teacher_name text, title text, category text, level text,
  price numeric, discount_price numeric, tone text, created_at timestamptz,
  lesson_count bigint, review_count bigint, avg_rating numeric, first_video_url text,
  language text, duration_minutes int, status text, student_count bigint
)
language sql stable security invoker set search_path = '' as $$ select * from noor_private.instructor_courses() $$;

create function noor_private.instructor_students()
returns table(course_id bigint, course_title text, student_count bigint, completed_students bigint, avg_progress int)
language sql stable security definer set search_path = '' as $$
  with lesson_totals as (
    select course_id, count(*)::numeric as total_lessons from public.lessons group by course_id
  ),
  per_student as (
    select e.course_id, e.user_id,
      case when coalesce(lt.total_lessons, 0) = 0 then 0
        else least(100, round((count(cl.lesson_id)::numeric / lt.total_lessons) * 100))::int end as pct
    from public.enrollments e
    join public.courses c on c.id = e.course_id
    left join lesson_totals lt on lt.course_id = e.course_id
    left join public.completed_lessons cl on cl.user_id = e.user_id and cl.course_id = e.course_id
    where c.teacher_id = (select auth.uid())
    group by e.course_id, e.user_id, lt.total_lessons
  )
  select c.id, c.title,
    count(ps.user_id)::bigint,
    count(ps.user_id) filter (where ps.pct = 100)::bigint,
    coalesce(round(avg(ps.pct))::int, 0)
  from public.courses c
  left join per_student ps on ps.course_id = c.id
  where c.teacher_id = (select auth.uid())
  group by c.id, c.title
  order by c.id desc
$$;
create function public.instructor_students()
returns table(course_id bigint, course_title text, student_count bigint, completed_students bigint, avg_progress int)
language sql stable security invoker set search_path = '' as $$ select * from noor_private.instructor_students() $$;

create function noor_private.instructor_reviews()
returns table(id bigint, course_id bigint, course_title text, author_name text, rating int, text text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.id, r.course_id, c.title, r.author_name, r.rating, r.text, r.created_at
  from public.reviews r
  join public.courses c on c.id = r.course_id
  where c.teacher_id = (select auth.uid())
  order by r.created_at desc, r.id desc
$$;
create function public.instructor_reviews()
returns table(id bigint, course_id bigint, course_title text, author_name text, rating int, text text, created_at timestamptz)
language sql stable security invoker set search_path = '' as $$ select * from noor_private.instructor_reviews() $$;

-- Admin moderation, user blocking, complaints and audit logging.
drop function public.admin_users();
drop function noor_private.admin_users();

create function noor_private.admin_users()
returns table(id uuid, name text, created_at timestamptz, course_count bigint, enrollment_count bigint, is_blocked boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (auth.jwt()->'app_metadata'->>'role') is distinct from 'admin' then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  return query
    select p.id, p.name, p.created_at,
      coalesce(c.course_count, 0),
      coalesce(e.enrollment_count, 0),
      p.is_blocked
    from public.profiles p
    left join (select teacher_id, count(*) as course_count from public.courses group by teacher_id) c
      on c.teacher_id = p.id
    left join (select user_id, count(*) as enrollment_count from public.enrollments group by user_id) e
      on e.user_id = p.id
    order by p.created_at desc, p.id;
end $$;
create function public.admin_users()
returns table(id uuid, name text, created_at timestamptz, course_count bigint, enrollment_count bigint, is_blocked boolean)
language sql stable security invoker set search_path = '' as $$ select * from noor_private.admin_users() $$;

create function noor_private.admin_courses()
returns table(
  id bigint, title text, teacher_id uuid, teacher_name text, category text, level text,
  language text, price numeric, discount_price numeric, status text,
  lesson_count bigint, student_count bigint, avg_rating numeric, created_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (auth.jwt()->'app_metadata'->>'role') is distinct from 'admin' then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  return query
    select c.id, c.title, c.teacher_id, c.teacher_name, c.category, c.level,
      c.language, c.price, c.discount_price, c.status,
      coalesce(l.lesson_count, 0), coalesce(sc.student_count, 0), r.avg_rating, c.created_at
    from public.courses c
    left join (select course_id, count(*) as lesson_count from public.lessons group by course_id) l on l.course_id = c.id
    left join noor_private.course_enrollment_counts() sc on sc.course_id = c.id
    left join (select course_id, round(avg(rating), 1) as avg_rating from public.reviews group by course_id) r on r.course_id = c.id
    order by c.created_at desc, c.id desc;
end $$;
create function public.admin_courses()
returns table(
  id bigint, title text, teacher_id uuid, teacher_name text, category text, level text,
  language text, price numeric, discount_price numeric, status text,
  lesson_count bigint, student_count bigint, avg_rating numeric, created_at timestamptz
)
language sql stable security invoker set search_path = '' as $$ select * from noor_private.admin_courses() $$;

create function noor_private.admin_reviews()
returns table(id bigint, course_id bigint, course_title text, author_name text, rating int, text text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (auth.jwt()->'app_metadata'->>'role') is distinct from 'admin' then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  return query
    select r.id, r.course_id, c.title, r.author_name, r.rating, r.text, r.created_at
    from public.reviews r
    join public.courses c on c.id = r.course_id
    order by r.created_at desc, r.id desc;
end $$;
create function public.admin_reviews()
returns table(id bigint, course_id bigint, course_title text, author_name text, rating int, text text, created_at timestamptz)
language sql stable security invoker set search_path = '' as $$ select * from noor_private.admin_reviews() $$;

create function noor_private.admin_set_course_status(p_course bigint, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (auth.jwt()->'app_metadata'->>'role') is distinct from 'admin' then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if p_status not in ('draft', 'published', 'archived') then raise exception 'Invalid status'; end if;
  update public.courses set status = p_status where id = p_course;
  if not found then raise exception 'Course not found'; end if;
  insert into public.admin_audit_logs(admin_id, action, target_type, target_id, details)
  values (auth.uid(), 'course.status', 'course', p_course::text, jsonb_build_object('status', p_status));
end $$;
create function public.admin_set_course_status(p_course bigint, p_status text) returns void
language sql security invoker set search_path = '' as $$ select noor_private.admin_set_course_status(p_course, p_status) $$;

create function noor_private.admin_delete_review(p_review bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  rev public.reviews;
begin
  if (auth.jwt()->'app_metadata'->>'role') is distinct from 'admin' then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  delete from public.reviews where id = p_review returning * into rev;
  if not found then raise exception 'Review not found'; end if;
  insert into public.admin_audit_logs(admin_id, action, target_type, target_id, details)
  values (auth.uid(), 'review.delete', 'review', p_review::text, jsonb_build_object('course_id', rev.course_id));
end $$;
create function public.admin_delete_review(p_review bigint) returns void
language sql security invoker set search_path = '' as $$ select noor_private.admin_delete_review(p_review) $$;

create function noor_private.admin_set_user_blocked(p_user uuid, p_blocked boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (auth.jwt()->'app_metadata'->>'role') is distinct from 'admin' then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if p_user = auth.uid() then raise exception 'Cannot block yourself'; end if;
  update public.profiles set is_blocked = p_blocked where id = p_user;
  if not found then raise exception 'User not found'; end if;
  insert into public.admin_audit_logs(admin_id, action, target_type, target_id, details)
  values (auth.uid(), case when p_blocked then 'user.block' else 'user.unblock' end, 'user', p_user::text,
    jsonb_build_object('is_blocked', p_blocked));
end $$;
create function public.admin_set_user_blocked(p_user uuid, p_blocked boolean) returns void
language sql security invoker set search_path = '' as $$ select noor_private.admin_set_user_blocked(p_user, p_blocked) $$;

create function noor_private.admin_reports()
returns table(id bigint, reporter_name text, target_type text, target_id text, reason text, status text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (auth.jwt()->'app_metadata'->>'role') is distinct from 'admin' then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  return query
    select r.id, p.name, r.target_type, r.target_id, r.reason, r.status, r.created_at
    from public.reports r
    join public.profiles p on p.id = r.reporter_id
    order by (r.status = 'open') desc, r.created_at desc, r.id desc;
end $$;
create function public.admin_reports()
returns table(id bigint, reporter_name text, target_type text, target_id text, reason text, status text, created_at timestamptz)
language sql stable security invoker set search_path = '' as $$ select * from noor_private.admin_reports() $$;

create function noor_private.admin_resolve_report(p_report bigint, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (auth.jwt()->'app_metadata'->>'role') is distinct from 'admin' then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if p_status not in ('resolved', 'dismissed') then raise exception 'Invalid status'; end if;
  update public.reports set status = p_status where id = p_report;
  if not found then raise exception 'Report not found'; end if;
  insert into public.admin_audit_logs(admin_id, action, target_type, target_id, details)
  values (auth.uid(), 'report.' || p_status, 'report', p_report::text, jsonb_build_object('status', p_status));
end $$;
create function public.admin_resolve_report(p_report bigint, p_status text) returns void
language sql security invoker set search_path = '' as $$ select noor_private.admin_resolve_report(p_report, p_status) $$;

create function noor_private.admin_audit_logs()
returns table(id bigint, admin_name text, action text, target_type text, target_id text, details jsonb, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (auth.jwt()->'app_metadata'->>'role') is distinct from 'admin' then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  return query
    select a.id, p.name, a.action, a.target_type, a.target_id, a.details, a.created_at
    from public.admin_audit_logs a
    join public.profiles p on p.id = a.admin_id
    order by a.created_at desc, a.id desc
    limit 200;
end $$;
create function public.admin_audit_logs()
returns table(id bigint, admin_name text, action text, target_type text, target_id text, details jsonb, created_at timestamptz)
language sql stable security invoker set search_path = '' as $$ select * from noor_private.admin_audit_logs() $$;

revoke all on function
  noor_private.enroll_free(bigint), public.enroll_free(bigint),
  noor_private.save_last_lesson(bigint, bigint), public.save_last_lesson(bigint, bigint),
  noor_private.instructor_courses(), public.instructor_courses(),
  noor_private.instructor_students(), public.instructor_students(),
  noor_private.instructor_reviews(), public.instructor_reviews(),
  noor_private.admin_users(), public.admin_users(),
  noor_private.admin_courses(), public.admin_courses(),
  noor_private.admin_reviews(), public.admin_reviews(),
  noor_private.admin_set_course_status(bigint, text), public.admin_set_course_status(bigint, text),
  noor_private.admin_delete_review(bigint), public.admin_delete_review(bigint),
  noor_private.admin_set_user_blocked(uuid, boolean), public.admin_set_user_blocked(uuid, boolean),
  noor_private.admin_reports(), public.admin_reports(),
  noor_private.admin_resolve_report(bigint, text), public.admin_resolve_report(bigint, text),
  noor_private.admin_audit_logs(), public.admin_audit_logs()
  from public, anon;

grant execute on function
  noor_private.enroll_free(bigint), public.enroll_free(bigint),
  noor_private.save_last_lesson(bigint, bigint), public.save_last_lesson(bigint, bigint),
  noor_private.instructor_courses(), public.instructor_courses(),
  noor_private.instructor_students(), public.instructor_students(),
  noor_private.instructor_reviews(), public.instructor_reviews(),
  noor_private.admin_users(), public.admin_users(),
  noor_private.admin_courses(), public.admin_courses(),
  noor_private.admin_reviews(), public.admin_reviews(),
  noor_private.admin_set_course_status(bigint, text), public.admin_set_course_status(bigint, text),
  noor_private.admin_delete_review(bigint), public.admin_delete_review(bigint),
  noor_private.admin_set_user_blocked(uuid, boolean), public.admin_set_user_blocked(uuid, boolean),
  noor_private.admin_reports(), public.admin_reports(),
  noor_private.admin_resolve_report(bigint, text), public.admin_resolve_report(bigint, text),
  noor_private.admin_audit_logs(), public.admin_audit_logs()
  to authenticated;
