-- Add note titles without changing existing note content.
-- Run this script once in Supabase SQL Editor before deploying the updated notes page.

alter table public.personal_notes
  add column if not exists title text;

