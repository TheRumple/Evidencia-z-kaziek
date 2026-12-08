-- Run in Supabase SQL Editor before deploying quote total highlighting.
alter table public.quotes
  add column if not exists total_highlight text not null default 'net'
    check (total_highlight in ('net', 'gross'));
