-- Run after supabase-calendar-colors-apple.sql. Existing links keep their token.
begin;

alter table public.calendar_subscriptions
  add column if not exists include_private boolean not null default false;

create or replace function public.calendar_subscription_privacy(include_private_events boolean default null)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  current_setting_value boolean;
begin
  if owner_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if include_private_events is null then
    select include_private into current_setting_value
    from public.calendar_subscriptions where user_id = owner_id;
  else
    update public.calendar_subscriptions
    set include_private = include_private_events
    where user_id = owner_id
    returning include_private into current_setting_value;
  end if;
  return current_setting_value;
end;
$$;
revoke all on function public.calendar_subscription_privacy(boolean) from public, anon, authenticated;
grant execute on function public.calendar_subscription_privacy(boolean) to authenticated;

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
    where plan.user_id = subscription.user_id and (plan.is_private is false or subscription.include_private)
  ), '[]'::jsonb)
  from public.calendar_subscriptions subscription
  where subscription.token = feed_token;
$$;
revoke all on function public.read_calendar_subscription(text) from public, anon, authenticated;
grant execute on function public.read_calendar_subscription(text) to anon;

commit;
