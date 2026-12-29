-- Existing materials stay private by default. No historical row is deleted.
create schema if not exists noor_private;
revoke all on schema noor_private from public, anon, authenticated;
grant usage on schema noor_private to authenticated;
alter default privileges in schema noor_private revoke execute on functions from public;

alter table public.sections add unique (id, course_id);
alter table public.lessons add column course_id bigint;
update public.lessons l set course_id = s.course_id from public.sections s where s.id = l.section_id;
alter table public.lessons alter column course_id set not null;
alter table public.lessons add foreign key (section_id, course_id) references public.sections(id, course_id) on delete cascade;
-- The composite FK supersedes the legacy FK. Keep a single relationship for PostgREST embedding.
alter table public.lessons drop constraint lessons_section_id_fkey;
alter table public.lessons add unique (id, course_id);
alter table public.lessons add column is_preview boolean not null default false;
alter table public.lessons add column preview_video_url text generated always as
  (case when is_preview then video_url end) stored;

-- Fail the migration atomically if historical progress is inconsistent.
alter table public.completed_lessons add foreign key (user_id, course_id)
  references public.enrollments(user_id, course_id) on delete cascade;
alter table public.completed_lessons add foreign key (lesson_id, course_id)
  references public.lessons(id, course_id) on delete cascade;
alter table public.courses add check (price >= 0 and price < 'Infinity'::numeric
  and price = round(price,2) and discount_price between 0 and price and discount_price = round(discount_price,2));

-- Explicit grants also remove implicit write privileges (including TRUNCATE).
revoke all on public.profiles, public.courses, public.sections, public.lessons,
  public.reviews, public.qna_questions, public.qna_replies, public.course_cards,
  public.cart_items, public.enrollments, public.completed_lessons, public.wishlist_items,
  public.instructor_subscriptions from public, anon, authenticated;
grant select on public.profiles, public.courses, public.sections, public.reviews,
  public.qna_questions, public.qna_replies, public.course_cards to anon, authenticated;
grant select (id, section_id, course_id, title, type, position, is_preview, preview_video_url)
  on public.lessons to anon, authenticated;
grant select on public.enrollments to authenticated;
grant select, insert, delete on public.cart_items, public.completed_lessons,
  public.wishlist_items, public.instructor_subscriptions to authenticated;
grant insert on public.reviews, public.qna_questions, public.qna_replies to authenticated;
grant update (name) on public.profiles to authenticated;

drop policy "users manage their own enrollments" on public.enrollments;
create policy own_enrollments on public.enrollments for select to authenticated
  using (user_id = (select auth.uid()));

-- Remove direct curriculum writes. Publication validates the whole document in one transaction.
do $$
declare p record;
begin
  for p in select * from pg_policies where schemaname='public' and tablename in ('courses','sections','lessons')
    and cmd <> 'SELECT'
  loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;

-- Cache the requesting user's ID once per statement in the remaining owner policies.
do $$
declare p record;
begin
  for p in select * from pg_policies where schemaname='public'
    and tablename in ('cart_items','completed_lessons','wishlist_items','instructor_subscriptions',
                      'profiles','reviews','qna_questions','qna_replies')
    and (coalesce(qual,'') || coalesce(with_check,'')) like '%auth.uid()%'
  loop
    execute format('alter policy %I on public.%I to authenticated %s %s', p.policyname, p.tablename,
      case when p.qual is null then '' else 'using (' || replace(p.qual,'auth.uid()','(select auth.uid())') || ')' end,
      case when p.with_check is null then '' else 'with check (' || replace(p.with_check,'auth.uid()','(select auth.uid())') || ')' end);
  end loop;
end $$;

create or replace view public.course_cards with (security_invoker = true) as
select c.id, c.teacher_id, c.teacher_name, c.title, c.category, c.level, c.price, c.discount_price,
  c.tone, c.created_at, coalesce(l.lesson_count, 0) as lesson_count,
  coalesce(r.review_count,0) as review_count, r.avg_rating, pv.preview_video_url as first_video_url
from public.courses c
left join (select course_id, count(id) as lesson_count from public.lessons group by course_id) l on l.course_id=c.id
left join (select course_id, count(*) as review_count, round(avg(rating),1) as avg_rating
  from public.reviews group by course_id) r on r.course_id=c.id
left join lateral (select le.preview_video_url from public.sections s join public.lessons le on le.section_id=s.id
  where s.course_id=c.id and le.type='video' and le.preview_video_url is not null
  order by s.position, le.position, le.id limit 1) pv on true;

-- Read a single authorized lesson. Never put full text or private URLs in the catalog cache.
create function noor_private.lesson_material(p_lesson bigint)
returns table(content text, video_url text) language sql stable security definer set search_path = '' as $$
  select l.content, l.video_url from public.lessons l join public.courses c on c.id=l.course_id
  where l.id=p_lesson and (l.is_preview or c.teacher_id=(select auth.uid()) or exists
    (select 1 from public.enrollments e where e.course_id=c.id and e.user_id=(select auth.uid())))
$$;
create function public.lesson_material(p_lesson bigint) returns table(content text, video_url text)
language sql stable security invoker set search_path = '' as $$ select * from noor_private.lesson_material(p_lesson) $$;
grant usage on schema noor_private to anon;
revoke all on function noor_private.lesson_material(bigint), public.lesson_material(bigint) from public;
grant execute on function noor_private.lesson_material(bigint), public.lesson_material(bigint) to anon, authenticated;

-- Profile creation also works for signups awaiting email confirmation and OAuth.
create function noor_private.create_profile() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles(id,name) values (new.id,
    coalesce(nullif(btrim(new.raw_user_meta_data->>'name'),''),nullif(split_part(new.email,'@',1),''),'Student'))
    on conflict (id) do nothing;
  return new;
end $$;
create trigger noor_create_profile after insert on auth.users for each row execute function noor_private.create_profile();
insert into public.profiles(id,name)
select id,coalesce(nullif(btrim(raw_user_meta_data->>'name'),''),nullif(split_part(email,'@',1),''),'Student')
from auth.users on conflict (id) do nothing;

create function noor_private.publish_course(payload jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  course bigint; section bigint; sec record; les record;
  author uuid := auth.uid();
begin
  if author is null or nullif(btrim(payload->>'title'),'') is null or
    coalesce(jsonb_array_length(payload->'sections'),0)=0 then raise exception 'Invalid course'; end if;
  insert into public.courses(teacher_id, teacher_name, title, category, level, price, discount_price, description, tone)
    values(author,(select name from public.profiles where id=author),btrim(payload->>'title'),payload->>'category',
      payload->>'level',(payload->>'price')::numeric,(payload->>'discountPrice')::numeric,
      coalesce(payload->>'description',''),coalesce(payload->>'tone','green')) returning id into course;
  for sec in select * from jsonb_array_elements(payload->'sections') with ordinality loop
    if nullif(btrim(sec.value->>'title'),'') is null or coalesce(jsonb_array_length(sec.value->'lessons'),0)=0
      then raise exception 'Invalid section'; end if;
    insert into public.sections(course_id,title,position) values(course,sec.value->>'title',sec.ordinality-1) returning id into section;
    for les in select * from jsonb_array_elements(sec.value->'lessons') with ordinality loop
      if nullif(btrim(les.value->>'title'),'') is null or les.value->>'type' not in ('article','video')
        then raise exception 'Invalid lesson'; end if;
      if (les.value->>'type'='video' and coalesce(les.value->>'videoUrl','') !~* '^https://[^/[:space:]]+/')
        or (les.value->>'type'='article' and nullif(btrim(les.value->>'content'),'') is null)
        then raise exception 'Lesson material required'; end if;
      insert into public.lessons(course_id,section_id,title,type,content,video_url,position,is_preview)
        values(course,section,les.value->>'title',les.value->>'type',coalesce(les.value->>'content',''),
          nullif(les.value->>'videoUrl',''),les.ordinality-1,coalesce((les.value->>'isPreview')::boolean,false));
    end loop;
  end loop;
  return course;
end $$;
create function public.publish_course(payload jsonb) returns bigint language sql security invoker set search_path = ''
as $$ select noor_private.publish_course(payload) $$;
revoke all on function public.publish_course(jsonb), noor_private.publish_course(jsonb) from public, anon;
grant execute on function public.publish_course(jsonb), noor_private.publish_course(jsonb) to authenticated;

create index on public.sections(course_id, position);
create index on public.lessons(section_id, course_id);
create index on public.lessons(course_id);
create index on public.courses(teacher_id);
create index on public.enrollments(course_id);
create index on public.cart_items(course_id);
create index on public.completed_lessons(lesson_id, course_id);
create index on public.completed_lessons(course_id);
create index on public.completed_lessons(user_id, course_id);
create index on public.wishlist_items(course_id);
create index on public.instructor_subscriptions(instructor_id);
create index on public.reviews(course_id);
create index on public.reviews(author_id);
create index on public.qna_questions(course_id);
create index on public.qna_questions(author_id);
create index on public.qna_replies(question_id);
create index on public.qna_replies(author_id);

-- Supabase may provision this DDL event trigger helper. It needs no client RPC grant.
do $$ begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end $$;
