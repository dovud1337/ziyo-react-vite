create table public.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id),
  request_id uuid not null,
  status text not null default 'pending' check (status in ('pending','confirmed')),
  method text not null check (method in ('alif','dc','km','card')),
  coupon text not null default '',
  total numeric not null check (total >= 0),
  currency text not null default 'TJS' check (currency='TJS'),
  created_at timestamptz not null default now(),
  confirmed_at timestamptz,
  payment_reference text unique,
  unique(user_id,request_id)
);
create unique index orders_one_pending on public.orders(user_id) where status='pending';
create table public.order_items (
  order_id uuid not null references public.orders(id),
  course_id bigint not null references public.courses(id),
  title text not null,
  amount numeric not null check(amount >= 0),
  primary key(order_id,course_id)
);
create index on public.order_items(course_id);
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
revoke all on public.orders, public.order_items from public, anon, authenticated;
grant select on public.orders, public.order_items to authenticated;
create policy own_orders on public.orders for select to authenticated using (user_id=(select auth.uid()));
create policy own_order_items on public.order_items for select to authenticated using
  (exists(select 1 from public.orders o where o.id=order_id and o.user_id=(select auth.uid())));

-- Called only by trusted settlement code after verification with the payment provider.
-- A verified provider reference cannot settle two different orders.
create function noor_private.confirm_order(p_order uuid,p_reference text,p_amount numeric,p_currency text)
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
  insert into public.enrollments(user_id,course_id)
    select o.user_id,course_id from public.order_items where order_id=o.id
    on conflict (user_id, course_id) do nothing;
  delete from public.cart_items c using public.order_items i
    where c.user_id=o.user_id and i.order_id=o.id and i.course_id=c.course_id;
  update public.orders set status='confirmed', confirmed_at=now(),payment_reference=p_reference where id=o.id;
end $$;
create function public.confirm_order(p_order uuid,p_reference text,p_amount numeric,p_currency text) returns void
language sql security invoker set search_path = '' as $$ select noor_private.confirm_order(p_order,p_reference,p_amount,p_currency) $$;
revoke all on function noor_private.confirm_order(uuid,text,numeric,text),public.confirm_order(uuid,text,numeric,text)
  from public,anon,authenticated;
grant usage on schema noor_private to service_role;
grant execute on function noor_private.confirm_order(uuid,text,numeric,text),public.confirm_order(uuid,text,numeric,text) to service_role;

create function noor_private.create_order(p_request uuid,p_courses bigint[],p_coupon text,p_method text,p_total numeric)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  buyer uuid := auth.uid(); purchase uuid; existing public.orders; ids bigint[]; amounts numeric[]; titles text[];
  discount numeric; total numeric;
begin
  if buyer is null or p_request is null then raise exception 'Authentication and request ID required'; end if;
  -- Serialize checkouts from this account, including submissions from different tabs.
  perform 1 from public.profiles where id=buyer for no key update;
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
    where ci.user_id=buyer and not exists(select 1 from public.enrollments e where e.user_id=buyer and e.course_id=c.id);
  if ids is null or ids is distinct from array(select unnest(p_courses) order by 1)
    or total is distinct from p_total then raise exception 'Cart changed. Refresh the checkout.'; end if;
  select * into existing from public.orders where user_id=buyer and status='pending' for update;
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
create function public.create_order(p_request uuid,p_courses bigint[],p_coupon text,p_method text,p_total numeric)
returns uuid language sql security invoker set search_path = '' as $$
  select noor_private.create_order(p_request,p_courses,p_coupon,p_method,p_total)
$$;
revoke all on function noor_private.create_order(uuid,bigint[],text,text,numeric),public.create_order(uuid,bigint[],text,text,numeric)
  from public,anon;
grant execute on function noor_private.create_order(uuid,bigint[],text,text,numeric),public.create_order(uuid,bigint[],text,text,numeric)
  to authenticated;

create function noor_private.instructor_sales() returns table(course_id bigint, sale_day date, sales bigint, revenue numeric)
language sql stable security definer set search_path = '' as $$
  select i.course_id,(o.confirmed_at at time zone 'UTC')::date,count(*),sum(i.amount)
  from public.orders o join public.order_items i on i.order_id=o.id join public.courses c on c.id=i.course_id
  where c.teacher_id=(select auth.uid()) and o.status='confirmed' group by 1,2
$$;
create function public.instructor_sales() returns table(course_id bigint,sale_day date,sales bigint,revenue numeric)
language sql stable security invoker set search_path = '' as $$ select * from noor_private.instructor_sales() $$;
create function noor_private.admin_enrollment_count() returns bigint language plpgsql stable security definer set search_path = '' as $$
begin
  if (auth.jwt()->'app_metadata'->>'role') is distinct from 'admin' then raise exception 'Forbidden' using errcode='42501'; end if;
  return (select count(*) from public.enrollments);
end $$;
create function public.admin_enrollment_count() returns bigint language sql stable security invoker set search_path = ''
as $$ select noor_private.admin_enrollment_count() $$;
revoke all on function noor_private.instructor_sales(),public.instructor_sales(),noor_private.admin_enrollment_count(),public.admin_enrollment_count() from public,anon;
grant execute on function noor_private.instructor_sales(),public.instructor_sales(),noor_private.admin_enrollment_count(),public.admin_enrollment_count() to authenticated;
