-- Run in Supabase SQL Editor after supabase-calendar-plans.sql.
begin;

alter table public.calendar_plans
  add column if not exists is_private boolean not null default false,
  add column if not exists color text
    check (color in ('blue', 'green', 'orange', 'purple', 'red', 'teal'));

create table if not exists public.calendar_subscriptions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  token text not null unique
);
alter table public.calendar_subscriptions enable row level security;
revoke all on public.calendar_subscriptions from public, anon, authenticated;

create or replace function public.manage_calendar_subscription(operation text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  current_token text;
begin
  if owner_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  case operation
    when 'get' then
      select token into current_token from public.calendar_subscriptions where user_id = owner_id;
    when 'create' then
      insert into public.calendar_subscriptions as subscription (user_id, token)
      values (owner_id, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
      on conflict (user_id) do update set token = subscription.token
      returning token into current_token;
    when 'revoke' then
      delete from public.calendar_subscriptions where user_id = owner_id;
    else
      raise exception 'Unsupported operation' using errcode = '22023';
  end case;
  return current_token;
end;
$$;
revoke all on function public.manage_calendar_subscription(text) from public, anon, authenticated;
grant execute on function public.manage_calendar_subscription(text) to authenticated;

create or replace function public.read_calendar_subscription(feed_token text)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', plan.id,
        'title', coalesce(nullif(btrim(orders.nazov), ''), nullif(btrim(plan.title), ''), 'Pracovna uloha'),
        'date', to_char(plan.plan_date, 'YYYYMMDD'),
        'start', to_char(((plan.plan_date + plan.start_time) at time zone 'Europe/Bratislava') at time zone 'UTC', 'YYYYMMDD"T"HH24MISS"Z"'),
        'end', case when plan.end_time > plan.start_time
          then to_char(((plan.plan_date + plan.end_time) at time zone 'Europe/Bratislava') at time zone 'UTC', 'YYYYMMDD"T"HH24MISS"Z"')
        end,
        'stamp', to_char(plan.created_at at time zone 'UTC', 'YYYYMMDD"T"HH24MISS"Z"')
      ) order by plan.plan_date, plan.start_time, plan.id
    )
    from public.calendar_plans plan
    left join public.orders on orders.id = plan.order_id and orders.user_id = subscription.user_id
    where plan.user_id = subscription.user_id and plan.is_private is false
  ), '[]'::jsonb)
  from public.calendar_subscriptions subscription
  where subscription.token = feed_token;
$$;
revoke all on function public.read_calendar_subscription(text) from public, anon, authenticated;
grant execute on function public.read_calendar_subscription(text) to anon;

commit;
