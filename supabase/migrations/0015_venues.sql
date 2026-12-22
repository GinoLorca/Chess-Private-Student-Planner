-- Chess Private Student Planner — places of their own
-- Run this after 0014_teach_and_levels.sql. Additive; safe to re-run.

-- A place with codes that isn't any student's: a café or store bathroom, a
-- library, a school office (e.g. "Chick-fil-A, 8th Ave", bathroom 19-18-07).
-- Laid out like a student's address and codes (student_places), but it
-- belongs to the coach alone and to no student, so it never shows among the
-- students, on a lesson or in invoices.
-- extra_codes: each a label and a code, e.g. {"label": "Side door", "code": "4417#"}.
-- The app makes the id itself, so a place added with no signal can be
-- changed or deleted before it syncs.
create table if not exists venues (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null default '',
  address text not null default '',
  door_code text not null default '',
  bathroom_code text not null default '',
  bathroom_note text not null default '',
  extra_codes jsonb not null default '[]'::jsonb,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table venues enable row level security;

drop policy if exists "venues are owned by their user" on venues;
create policy "venues are owned by their user" on venues
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- For a signed-in coach (row security above keeps each to their own rows).
-- Already the default on Supabase; stated so it holds everywhere.
grant select, insert, update, delete on table venues to authenticated;

-- Ask PostgREST to pick up the new table straight away.
notify pgrst, 'reload schema';
