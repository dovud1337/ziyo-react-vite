-- Catalog rows obey the parent course's visibility. Enrolled students keep archived purchases.
create policy enrolled_archives on public.courses for select to authenticated using (
  status = 'archived' and exists (
    select 1 from public.enrollments e where e.user_id = (select auth.uid()) and e.course_id = courses.id
  )
);

alter policy "sections are publicly readable" on public.sections using (
  exists (select 1 from public.courses c where c.id = sections.course_id)
);
alter policy "lessons are publicly readable" on public.lessons using (
  exists (select 1 from public.courses c where c.id = lessons.course_id)
);
alter policy "reviews are publicly readable" on public.reviews using (
  exists (select 1 from public.courses c where c.id = reviews.course_id)
);
alter policy "questions are publicly readable" on public.qna_questions using (
  exists (select 1 from public.courses c where c.id = qna_questions.course_id)
);
alter policy "replies are publicly readable" on public.qna_replies using (
  exists (select 1 from public.qna_questions q where q.id = qna_replies.question_id)
);

create view noor_private.course_summaries with (security_invoker = true) as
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
  order by s.position, le.position, le.id limit 1) pv on true;
grant select on noor_private.course_summaries to anon, authenticated;

create or replace view public.course_cards with (security_invoker = true) as
select * from noor_private.course_summaries where status = 'published';
create view public.enrolled_course_cards with (security_invoker = true) as
select c.* from noor_private.course_summaries c join public.enrollments e on e.course_id = c.id
where e.user_id = (select auth.uid()) and c.status in ('published', 'archived');
revoke all on public.enrolled_course_cards from public, anon, authenticated;
grant select on public.enrolled_course_cards to authenticated;

-- Preserve historical records. Only scores graded by the database can unlock new completions.
alter table public.quiz_attempts add column verified boolean not null default false;
revoke insert, update on public.quiz_attempts from authenticated;
alter table public.completed_lessons add column completed_at timestamptz;
alter table public.completed_lessons alter column completed_at set default now();
revoke insert on public.completed_lessons from authenticated;
grant insert (user_id, course_id, lesson_id) on public.completed_lessons to authenticated;

alter table public.lessons add column assignment text not null default '' check (length(assignment) <= 10000);
drop function public.lesson_material(bigint);
drop function noor_private.lesson_material(bigint);

create function noor_private.lesson_material(p_lesson bigint)
returns table(content text, video_url text, resources jsonb, quiz jsonb, assignment text)
language sql stable security definer set search_path = '' as $$
  select l.content, l.video_url, l.resources,
    case when l.quiz is not null then jsonb_build_object('questions', (
      select jsonb_agg(q.value - 'correctIndex' order by q.ordinality)
      from jsonb_array_elements(l.quiz->'questions') with ordinality q
    )) end, l.assignment
  from public.lessons l join public.courses c on c.id = l.course_id
  where l.id = p_lesson and (
    (l.is_preview and c.status = 'published') or c.teacher_id = (select auth.uid())
    or (c.status in ('published', 'archived') and exists (
      select 1 from public.enrollments e where e.course_id = c.id and e.user_id = (select auth.uid())
    ))
  )
$$;

create function public.lesson_material(p_lesson bigint)
returns table(content text, video_url text, resources jsonb, quiz jsonb, assignment text)
language sql stable security invoker set search_path = '' as $$ select * from noor_private.lesson_material(p_lesson) $$;
revoke all on function public.lesson_material(bigint), noor_private.lesson_material(bigint) from public;
grant execute on function public.lesson_material(bigint), noor_private.lesson_material(bigint) to anon, authenticated;

create function noor_private.submit_lesson_quiz(p_lesson bigint, p_answers integer[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  student uuid := auth.uid();
  course bigint;
  questions jsonb;
  total_questions int;
  correct_answers int;
  is_passed boolean;
begin
  select l.course_id, l.quiz->'questions' into course, questions
  from public.lessons l join public.courses c on c.id = l.course_id
  join public.enrollments e on e.course_id = c.id and e.user_id = student
  join public.profiles p on p.id = student and not p.is_blocked
  where l.id = p_lesson and c.status in ('published', 'archived')
  for share of l, e, c, p;
  if not found then raise exception 'Enrollment required' using errcode = '42501'; end if;
  total_questions := jsonb_array_length(questions);
  if coalesce(total_questions, 0) = 0 then raise exception 'No quiz for this lesson'; end if;
  if cardinality(p_answers) is distinct from total_questions or array_ndims(p_answers) <> 1
     or array_lower(p_answers, 1) <> 1 or exists (
       select 1 from jsonb_array_elements(questions) with ordinality q
       where p_answers[q.ordinality] is null or p_answers[q.ordinality] < 0
          or p_answers[q.ordinality] >= jsonb_array_length(q.value->'options')
     ) then raise exception 'Choose one option for every question'; end if;
  select count(*)::int into correct_answers from jsonb_array_elements(questions) with ordinality q
  where (q.value->>'correctIndex')::int = p_answers[q.ordinality];
  is_passed := correct_answers::numeric / total_questions >= 0.6;

  insert into public.quiz_attempts(user_id, course_id, lesson_id, score, total, passed, verified)
  values (student, course, p_lesson, correct_answers, total_questions, is_passed, true)
  on conflict (user_id, lesson_id) do update set score = excluded.score, total = excluded.total,
    passed = excluded.passed, submitted_at = now(), verified = true;
  return jsonb_build_object('score', correct_answers, 'total', total_questions, 'passed', is_passed);
end $$;
create function public.submit_lesson_quiz(p_lesson bigint, p_answers integer[]) returns jsonb
language sql security invoker set search_path = '' as $$ select noor_private.submit_lesson_quiz(p_lesson, p_answers) $$;
revoke all on function public.submit_lesson_quiz(bigint, integer[]), noor_private.submit_lesson_quiz(bigint, integer[]) from public, anon;
grant execute on function public.submit_lesson_quiz(bigint, integer[]), noor_private.submit_lesson_quiz(bigint, integer[]) to authenticated;

-- A newly edited quiz requires a fresh result before the next lesson completion.
create function noor_private.invalidate_quiz_attempts() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.quiz_attempts set verified = false where lesson_id = new.id and verified;
  return new;
end $$;
create trigger changed_lesson_quiz after update of quiz on public.lessons
for each row when (old.quiz is distinct from new.quiz) execute function noor_private.invalidate_quiz_attempts();

create function noor_private.require_quiz_completion() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  has_quiz boolean;
begin
  select l.quiz is not null into has_quiz from public.lessons l
  where l.id = new.lesson_id and l.course_id = new.course_id for share;
  if has_quiz and not exists (
    select 1 from public.quiz_attempts a where a.user_id = new.user_id and a.lesson_id = new.lesson_id
      and a.verified and a.passed
  ) then raise exception 'Pass the quiz before completing the lesson'; end if;
  return new;
end $$;
create trigger lesson_quiz_before_completion before insert on public.completed_lessons
for each row execute function noor_private.require_quiz_completion();

-- Cancellation never grants access. Settlement and cancellation serialize on the same row.
alter table public.orders drop constraint orders_status_check;
alter table public.orders add check (status in ('pending', 'confirmed', 'cancelled'));
drop index public.orders_one_pending;
create unique index orders_one_pending on public.orders(user_id) where status = 'pending' and total > 0;

create function noor_private.cancel_order(p_order uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  is_admin boolean := coalesce(auth.jwt()->'app_metadata'->>'role' = 'admin', false);
  purchase public.orders;
begin
  select * into purchase from public.orders
  where id = p_order and (user_id = actor or is_admin) for update;
  if actor is null or not found then raise exception 'Order unavailable' using errcode = '42501'; end if;
  if purchase.status = 'cancelled' then return; end if;
  if purchase.status <> 'pending' then raise exception 'Only pending orders can be cancelled'; end if;
  update public.orders set status = 'cancelled' where id = purchase.id;
  if is_admin then
    insert into public.admin_audit_logs(admin_id, action, target_type, target_id)
      values (actor, 'order.cancel', 'order', purchase.id::text);
  end if;
end $$;
create function public.cancel_order(p_order uuid) returns void
language sql security invoker set search_path = '' as $$ select noor_private.cancel_order(p_order) $$;
revoke all on function public.cancel_order(uuid), noor_private.cancel_order(uuid) from public, anon;
grant execute on function public.cancel_order(uuid), noor_private.cancel_order(uuid) to authenticated;

create or replace function noor_private.confirm_order(p_order uuid,p_reference text,p_amount numeric,p_currency text)
returns void language plpgsql security definer set search_path = '' as $$
declare o public.orders;
begin
  select * into strict o from public.orders where id=p_order for update;
  if nullif(btrim(p_reference),'') is null or p_amount is distinct from o.total
    or p_currency is distinct from o.currency then raise exception 'Payment mismatch'; end if;
  if o.status='confirmed' then
    if o.payment_reference=p_reference then return; end if;
    raise exception 'Order already settled';
  end if;
  if o.status = 'cancelled' then raise exception 'Order was cancelled'; end if;
  insert into public.enrollments(user_id,course_id)
    select o.user_id,course_id from public.order_items where order_id=o.id
    on conflict (user_id, course_id) do nothing;
  delete from public.cart_items c using public.order_items i
    where c.user_id=o.user_id and i.order_id=o.id and i.course_id=c.course_id;
  update public.orders set status='confirmed', confirmed_at=now(),payment_reference=p_reference where id=o.id;
end $$;

create or replace function noor_private.create_order(p_request uuid,p_courses bigint[],p_coupon text,p_method text,p_total numeric)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  buyer uuid := auth.uid(); purchase uuid; existing public.orders; ids bigint[]; amounts numeric[]; titles text[];
  discount numeric; total numeric;
begin
  if buyer is null or p_request is null then raise exception 'Authentication and request ID required'; end if;
  -- Serialize checkouts from this account, including submissions from different tabs.
  perform 1 from public.profiles where id=buyer and not is_blocked for no key update;
  if not found then raise exception 'Account unavailable' using errcode = '42501'; end if;
  select id into purchase from public.orders where user_id=buyer and request_id=p_request;
  if found then return purchase; end if;
  discount := case p_coupon when '' then 0 when 'SALE10' then .10 when 'SALE20' then .20
    when 'NOOR50' then .50 when 'ZIYO50' then .50 end;
  if discount is null then raise exception 'Unknown coupon'; end if;
  select array_agg(c.id order by c.id), array_agg(c.title order by c.id),
    array_agg(round(coalesce(c.discount_price,c.price)*(1-discount),2) order by c.id),
    sum(round(coalesce(c.discount_price,c.price)*(1-discount),2))
    into ids,titles,amounts,total
    from public.cart_items ci join public.courses c on c.id=ci.course_id
    where ci.user_id=buyer and c.status='published' and not exists(select 1 from public.enrollments e where e.user_id=buyer and e.course_id=c.id);
  if ids is null or ids is distinct from array(select unnest(p_courses) order by 1)
    or total is distinct from p_total then raise exception 'Cart changed. Refresh the checkout.'; end if;
  select * into existing from public.orders where p_total > 0 and user_id=buyer and status='pending' for update;
  if found then
    if existing.total=total and existing.coupon=p_coupon and existing.method=p_method and
      ids=(select array_agg(course_id order by course_id) from public.order_items where order_id=existing.id)
      then return existing.id; end if;
    raise exception 'An order is awaiting confirmation';
  end if;
  insert into public.orders(user_id,request_id,method,coupon,total) values(buyer,p_request,p_method,p_coupon,total)
    returning id into purchase;
  insert into public.order_items(order_id,course_id,title,amount)
    select purchase,* from unnest(ids,titles,amounts);
  if total=0 then perform noor_private.confirm_order(purchase,'free/' || purchase,0,'TJS'); end if;
  return purchase;
end $$;
