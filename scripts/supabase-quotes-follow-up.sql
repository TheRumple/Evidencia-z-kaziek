-- Run in Supabase SQL Editor after creating public.quotes.
begin;

alter table public.quotes
  add column if not exists sent_at timestamptz;

create or replace function public.track_quote_sent_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status <> 'sent' then
    new.sent_at := null;
  elsif tg_op = 'INSERT' then
    new.sent_at := now();
  elsif old.status is distinct from new.status then
    new.sent_at := now();
  else
    new.sent_at := old.sent_at;
  end if;
  return new;
end;
$$;

drop trigger if exists track_quote_sent_at on public.quotes;
create trigger track_quote_sent_at
before insert or update on public.quotes
for each row execute function public.track_quote_sent_at();

commit;
