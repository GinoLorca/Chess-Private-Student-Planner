-- Chess Private Student Planner — the coach's Zoom link
-- Run this after 0016_slot_dates.sql. Additive; safe to re-run.

-- The link to join the coach's Zoom meeting, saved once and known on all their
-- devices. It sits in the settings row, which only its owner can read or
-- change (0002). Only the plain link to join gets in (src/lib/zoomLink.ts puts
-- it together): never one that starts the meeting, which carries the host's key.
alter table user_settings add column if not exists zoom_link text;
alter table user_settings drop constraint if exists user_settings_zoom_link_check;
alter table user_settings add constraint user_settings_zoom_link_check
  check (zoom_link ~ '^https://([a-z0-9-]+\.)*zoom\.(us|com)/(j/[0-9]{9,12}|my/[A-Za-z0-9._-]{2,60})(\?pwd=[A-Za-z0-9._~%+=-]{1,200})?$');

-- What a child's page gets for the link of its lesson: the coach's Zoom link,
-- and whether it's the group's lesson. Nothing for any other code, and nothing
-- else of anyone's. A lesson's code is worked out here as the app does it
-- (src/lib/live/room.ts: whose lesson it is, sixteen letters and digits that
-- nobody can guess), so there's nothing to keep in step, and the link of a
-- student who's deleted stops answering.
--
-- "Security definer" is meant: it reads two tables that whoever asks can't.
-- (p_room, not room: a column of that name would win over the argument, and
-- every code would match.)
create or replace function public.lesson_zoom(p_room text)
returns table (link text, for_group boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select s.zoom_link, who.id = 'group'
  from public.user_settings s
  cross join lateral (
    select 'group' as id
    union all
    select st.id::text from public.students st where st.user_id = s.user_id
  ) who
  where s.zoom_link is not null
    and p_room = (
      select string_agg(substr('abcdefghijklmnopqrstuvwxyz0123456789', get_byte(h.hash, i) % 36 + 1, 1), '' order by i)
      from (select sha256(convert_to('live lesson|' || s.user_id || '|' || who.id, 'UTF8')) as hash) h, generate_series(0, 15) i
    )
  limit 1
$$;

-- A child's page has no account: it asks with the app's public key.
revoke all on function public.lesson_zoom(text) from public;
grant execute on function public.lesson_zoom(text) to anon, authenticated;

notify pgrst, 'reload schema';
