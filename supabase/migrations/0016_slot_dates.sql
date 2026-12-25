-- Chess Private Student Planner — when a regular lesson starts and ends
-- Run this after 0015_venues.sql. Additive; safe to re-run.

-- A regular lesson now has a first and a last week, so changing one that has run (another day,
-- time, length or student) ends it and starts a new one from the week of the change: the weeks
-- already taught keep the lesson as it was. A lesson on date d belongs to the regular lesson when
-- d >= starts_on (if set) and d < ends_on (if set); the app sets both to Mondays. next_slot_id is
-- the regular lesson that took over from an ended one (null when it was just removed).
alter table public.schedule_slots add column if not exists starts_on date;
alter table public.schedule_slots add column if not exists ends_on date;
alter table public.schedule_slots add column if not exists next_slot_id uuid references public.schedule_slots (id) on delete set null;

-- Each coach's own regular lessons, as before (one rule per kind of request).
drop policy if exists "schedule_slots are owned by their user" on public.schedule_slots;
drop policy if exists "schedule_slots: read own" on public.schedule_slots;
drop policy if exists "schedule_slots: add own" on public.schedule_slots;
drop policy if exists "schedule_slots: change own live" on public.schedule_slots;
drop policy if exists "schedule_slots: remove own live" on public.schedule_slots;
drop policy if exists "schedule_slots: change own" on public.schedule_slots;
drop policy if exists "schedule_slots: remove own" on public.schedule_slots;
create policy "schedule_slots: read own" on public.schedule_slots
  for select using (user_id = auth.uid());
create policy "schedule_slots: add own" on public.schedule_slots
  for insert with check (user_id = auth.uid());
create policy "schedule_slots: change own" on public.schedule_slots
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "schedule_slots: remove own" on public.schedule_slots
  for delete using (user_id = auth.uid());

-- An ended regular lesson is history: changing or deleting it is refused out loud, so an older
-- copy of the app on another device (which doesn't know of the end) gets an error and undoes
-- what it did alongside, instead of being told it worked. What the database does by itself
-- goes through: deleting a student (or the account) takes their lessons, and deleting the lesson
-- that took over clears next_slot_id.
-- The id an older copy of the app gives the one-off it keeps of a lesson: its stableId(seed), a
-- 128-bit hash of 'keep:<regular lesson id>:<the lesson's own date>' written as a uuid. Each step
-- is a 32-bit multiply, split in 16-bit halves so it stays inside bigint.
create or replace function public.schedule_keep_id(seed text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
declare
  h bigint;
  t bigint;
  i integer;
  hex text := '';
  v text;
begin
  foreach h in array array[2166136261, 16777619, 2654435769, 2246822507]::bigint[] loop
    for i in 1..length(seed) loop
      t := h # ascii(substr(seed, i, 1));
      h := (t * 403 + (((t * 256) & 65535) << 16)) & 4294967295;
    end loop;
    t := h # (h >> 15);
    h := (t * 15469 + (((t * 11291) & 65535) << 16)) & 4294967295;
    t := h # (h >> 13);
    h := ((t * 11577 + (((t * 10618) & 65535) << 16)) & 4294967295) # (h >> 16);
    hex := hex || lpad(to_hex(h), 8, '0');
  end loop;
  v := to_hex(((strpos('0123456789abcdef', substr(hex, 17, 1)) - 1) & 3) | 8);
  return (substr(hex, 1, 8) || '-' || substr(hex, 9, 4) || '-4' || substr(hex, 14, 3) || '-' || v || substr(hex, 18, 3) || '-' || substr(hex, 21, 12))::uuid;
end;
$$;
revoke execute on function public.schedule_keep_id(text) from public, anon;
grant execute on function public.schedule_keep_id(text) to authenticated, service_role;

-- Every id an older copy of the app could give its one-off copy of a lesson of regular lesson
-- p_slot that is taught on p_day, with the lesson's own date: p_day itself, the lesson's weekday
-- within eight weeks of it, and the dates of its lessons moved to p_day, including those that went
-- with it to the regular lessons that took over (on their day of the same week; this one's again).
create or replace function public.schedule_keep_days(p_slot uuid, p_day date)
returns table (on_day date, copy_id uuid)
language sql
stable
security invoker
set search_path = ''
as $$
  with recursive chain as (
    select e.id as slot, e.next_slot_id as next, e.weekday as first_weekday, 0 as depth
    from public.schedule_slots e where e.id = p_slot
    union all
    select n.id, n.next_slot_id, chain.first_weekday, chain.depth + 1
    from chain join public.schedule_slots n on n.id = chain.next
    where chain.depth < 50
  ),
  days as (
    select p_day as day
    union
    select p_day + k
    from generate_series(-56, 56) as k, (select first_weekday from chain where depth = 0) w
    where extract(dow from p_day + k)::integer = w.first_weekday
    union
    select m.original_date
    from chain join public.schedule_changes m on m.slot_id = chain.slot
    where m.kind = 'moved' and m.new_date = p_day and m.original_date is not null
    union
    select (date_trunc('week', m.original_date)::date + (chain.first_weekday + 6) % 7)
    from chain join public.schedule_changes m on m.slot_id = chain.slot
    where m.kind = 'moved' and m.new_date = p_day and m.original_date is not null
  )
  select days.day, public.schedule_keep_id('keep:' || p_slot::text || ':' || to_char(days.day, 'YYYY-MM-DD'))
  from days where days.day is not null
$$;
revoke execute on function public.schedule_keep_days(uuid, date) from public, anon;
grant execute on function public.schedule_keep_days(uuid, date) to authenticated, service_role;

create or replace function public.schedule_slots_keep_ended()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if old.ends_on is not null and pg_trigger_depth() <= 1 then
    raise exception using errcode = 'P0001', message = 'slot_changed_elsewhere',
      detail = format('This regular lesson ended on %s and stays as it was.', old.ends_on);
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists schedule_slots_keep_ended on public.schedule_slots;
create trigger schedule_slots_keep_ended before update or delete on public.schedule_slots
  for each row execute function public.schedule_slots_keep_ended();

-- A regular lesson added with no first week (an older copy of the app, which doesn't know them) on
-- the day and time of one that has ended but still has a lesson ahead starts the week it ends, so
-- that week doesn't get two lessons at once (an older app handing the lesson to someone else).
create or replace function public.schedule_slots_start_after_ended()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_end date;
begin
  if new.starts_on is null then
    select max(e.ends_on) into v_end from public.schedule_slots e
    where e.user_id = new.user_id and e.weekday = new.weekday and e.start_time = new.start_time
      and e.ends_on is not null and e.ends_on > coalesce(new.created_at, now())::date;
    if v_end is not null then
      new.starts_on := v_end;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists schedule_slots_start_after_ended on public.schedule_slots;
create trigger schedule_slots_start_after_ended before insert on public.schedule_slots
  for each row execute function public.schedule_slots_start_after_ended();

-- Change or end a regular lesson from the week starting p_cut, all at once (or not at all). A
-- change made offline can be sent again safely: running it twice does nothing more.
--   p_now: the coach's local date and time when they made the change. A lesson already taught (or
--     moved to before p_cut) stays a lesson of the weeks before, even one pulled forward from later.
--   p_next null: the regular lesson ends. What was set for the weeks from p_cut (cancellations,
--     moves, paid ticks) goes with them.
--   p_next.in_place: the regular lesson hasn't had a lesson yet, so it's changed as it is. If the
--     database knows of one all the same (another device's), it's split like one that has.
--   otherwise: the old one ends at p_cut and p_next (its id made on the device) starts there. For
--     the same student, what's set ahead goes to the new one, on its day of the same week; for
--     another student it goes, as for an ending.
-- An ended regular lesson is never changed again: the same call sent again does nothing, and
-- anything else (decided on another device that hadn't seen the end yet) is refused.
-- Security invoker: row level security applies, so only the coach's own rows are touched.
drop function if exists public.reshape_schedule_slot(uuid, date, jsonb);
create or replace function public.reshape_schedule_slot(p_slot uuid, p_cut date, p_next jsonb default null, p_now timestamp default null)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_old public.schedule_slots%rowtype;
  v_id uuid;
  v_student uuid;
  v_weekday smallint;
  v_start text;
  v_duration integer;
  v_created timestamptz;
  v_split boolean;
  v_target uuid;
  v_iso integer;
  v_to date;
  v_key text;
  v_date date;
  v_end date;
  v_paid boolean := to_regclass('public.lesson_payments') is not null;
  v_pattern text := '^' || p_slot::text || ':\d{4}-\d{2}-\d{2}$';
  v_day date;
  r record;
  v_copy record;
begin
  if p_cut is null or extract(isodow from p_cut) <> 1 then
    raise exception 'reshape_schedule_slot: p_cut must be a Monday, not %', p_cut;
  end if;
  select * into v_old from public.schedule_slots where id = p_slot for update;
  if not found then
    return; -- deleted already
  end if;
  v_id := nullif(p_next ->> 'id', '')::uuid;
  if v_old.ends_on is not null then
    if (p_next is null and v_old.next_slot_id is null) or (v_id is not null and v_id = v_old.next_slot_id) then
      return; -- this very change, sent again
    end if;
    raise exception using errcode = 'P0001', message = 'slot_changed_elsewhere',
      detail = format('This regular lesson was changed on another device; it ended on %s.', v_old.ends_on);
  end if;
  -- Its weekday, as isodow: what's set ahead is moved or ended only on that day.
  v_iso := (v_old.weekday + 6) % 7 + 1;
  -- Where it ends (and the new one starts): the cut, or its own first week if that's later, so a
  -- lesson that hadn't started yet gets no lesson before its start.
  v_end := greatest(p_cut, coalesce(v_old.starts_on, p_cut));

  -- One-off copies of its lessons an older copy of the app made before removing or handing it over
  -- (still on its way, or stopped partway): the lessons are still here, so the copies go, and a
  -- paid tick on one goes to the lesson it copied (if that has none).
  for v_copy in
    select x.id, x.new_date from public.schedule_changes x
    where x.user_id = v_old.user_id and x.student_id = v_old.student_id and x.slot_id is null
      and x.kind = 'extra' and x.new_date is not null and x.note like 'From the regular % lesson'
  loop
    select k.on_day into v_day from public.schedule_keep_days(p_slot, v_copy.new_date) k where k.copy_id = v_copy.id limit 1;
    continue when not found;
    if v_paid then
      v_key := p_slot::text || ':' || to_char(v_day, 'YYYY-MM-DD');
      update public.lesson_payments p set lesson_key = v_key
        where p.user_id = v_old.user_id and p.lesson_key = 'extra:' || v_copy.id::text
          and not exists (select 1 from public.lesson_payments q where q.user_id = v_old.user_id and q.lesson_key = v_key);
      delete from public.lesson_payments p where p.user_id = v_old.user_id and p.lesson_key = 'extra:' || v_copy.id::text;
    end if;
    delete from public.schedule_changes x where x.id = v_copy.id;
  end loop;

  -- A lesson the earlier app kept as it was ('Kept as it was', moved to its own date) is the
  -- regular lesson itself: from the cut it takes the new shape (or goes).
  delete from public.schedule_changes c
    where c.slot_id = p_slot and c.kind = 'moved' and c.note = 'Kept as it was' and c.new_date = c.original_date
      and c.original_date >= p_cut
      and not (p_now is not null and c.new_date + coalesce(c.new_time, v_old.start_time)::time <= p_now);

  if p_next is null then
    -- Paid ticks of lessons that go (paid ahead): the app said so before asking.
    if v_paid then
      delete from public.lesson_payments p
        where p.lesson_key ~ v_pattern and substr(p.lesson_key, 38)::date >= p_cut
          and extract(isodow from substr(p.lesson_key, 38)::date) = v_iso
          and not exists (
            select 1 from public.schedule_changes c
            where c.slot_id = p_slot and c.original_date = substr(p.lesson_key, 38)::date and c.kind = 'moved'
              and c.new_date is not null
              and (c.new_date < p_cut or (p_now is not null and c.new_date + coalesce(c.new_time, v_old.start_time)::time <= p_now)));
    end if;
    delete from public.schedule_changes c
      where c.slot_id = p_slot and c.kind <> 'extra' and c.original_date >= p_cut
        and not (c.kind = 'moved' and c.new_date is not null
          and (c.new_date < p_cut or (p_now is not null and c.new_date + coalesce(c.new_time, v_old.start_time)::time <= p_now)));
    update public.schedule_slots set ends_on = v_end where id = p_slot;
    return;
  end if;

  v_student := (p_next ->> 'student_id')::uuid;
  v_weekday := (p_next ->> 'weekday')::smallint;
  v_start := p_next ->> 'start_time';
  v_duration := (p_next ->> 'duration_min')::integer;
  v_created := coalesce((p_next ->> 'created_at')::timestamptz, now());
  if v_id is null or v_student is null or v_weekday is null or v_start is null or v_duration is null then
    raise exception 'reshape_schedule_slot: p_next needs id, student_id, weekday, start_time and duration_min';
  end if;

  -- Split unless asked to change it as it is and it really has no lesson before the cut.
  v_split := not coalesce((p_next ->> 'in_place')::boolean, false);
  if not v_split and exists (
    select 1 from public.schedule_changes c
    where c.slot_id = p_slot and c.kind <> 'extra'
      and (c.original_date < p_cut
        or (c.kind = 'moved' and c.new_date is not null
          and (c.new_date < p_cut or (p_now is not null and c.new_date + coalesce(c.new_time, v_old.start_time)::time <= p_now))))) then
    v_split := true;
  end if;
  if not v_split and v_paid then
    if exists (select 1 from public.lesson_payments p where p.lesson_key ~ v_pattern and substr(p.lesson_key, 38)::date < p_cut) then
      v_split := true;
    end if;
  end if;
  if v_split and v_id = p_slot then
    raise exception 'reshape_schedule_slot: the new regular lesson needs an id of its own';
  end if;

  if v_split then
    insert into public.schedule_slots (id, user_id, student_id, weekday, start_time, duration_min, starts_on, created_at)
      values (v_id, v_old.user_id, v_student, v_weekday, v_start, v_duration, v_end, v_created)
      on conflict (id) do nothing;
    v_target := v_id;
  else
    update public.schedule_slots
      set student_id = v_student, weekday = v_weekday, start_time = v_start, duration_min = v_duration
      where id = p_slot;
    v_target := p_slot;
  end if;

  if v_student <> v_old.student_id then
    -- Another student's now: the first student's plans and paid ticks for those weeks go with
    -- their lessons, except lessons already taught, which stay theirs.
    if v_paid then
      delete from public.lesson_payments p
        where p.lesson_key ~ v_pattern and substr(p.lesson_key, 38)::date >= p_cut
          and extract(isodow from substr(p.lesson_key, 38)::date) = v_iso
          and not exists (
            select 1 from public.schedule_changes c
            where c.slot_id = p_slot and c.original_date = substr(p.lesson_key, 38)::date and c.kind = 'moved'
              and c.new_date is not null
              and (c.new_date < p_cut or (p_now is not null and c.new_date + coalesce(c.new_time, v_old.start_time)::time <= p_now)));
    end if;
    delete from public.schedule_changes c
      where c.slot_id = p_slot and c.kind <> 'extra' and c.original_date >= p_cut
        and not (c.kind = 'moved' and c.new_date is not null
          and (c.new_date < p_cut or (p_now is not null and c.new_date + coalesce(c.new_time, v_old.start_time)::time <= p_now)));
  elsif v_split or v_weekday <> v_old.weekday then
    -- What's set ahead goes to the new lesson, on its day of the same week. Each date is put on that
    -- week's day, so doing it again lands on the same date. A lesson of these weeks already taught
    -- (pulled forward) goes too, so its week doesn't get a second one, keeping its time and length.
    -- A clash (two changes for one lesson, only in very old data) leaves the second where it was.
    for r in
      select c.id, c.original_date, c.kind, c.new_date, c.new_time from public.schedule_changes c
        where c.slot_id = p_slot and c.kind <> 'extra' and c.original_date >= p_cut
          and extract(isodow from c.original_date) = v_iso
        order by c.original_date, c.created_at, c.id
    loop
      v_to := r.original_date - (extract(isodow from r.original_date)::integer - 1) + ((v_weekday + 6) % 7);
      continue when v_target = p_slot and v_to = r.original_date;
      continue when exists (select 1 from public.schedule_changes c where c.slot_id = v_target and c.original_date = v_to and c.id <> r.id);
      if r.kind = 'moved' and r.new_date is not null
        and (r.new_date < p_cut or (p_now is not null and r.new_date + coalesce(r.new_time, v_old.start_time)::time <= p_now)) then
        update public.schedule_changes c
          set slot_id = v_target, original_date = v_to,
              new_time = coalesce(c.new_time, v_old.start_time), duration_min = coalesce(c.duration_min, v_old.duration_min)
          where c.id = r.id;
      else
        update public.schedule_changes set slot_id = v_target, original_date = v_to where id = r.id;
      end if;
    end loop;
    -- Paid ticks (0011) the same way: "<slot id>:<date>" becomes the new lesson's key. The day a
    -- lesson happened (lesson_date) moves only if it was its regular day, not if it was moved.
    if v_paid then
      for r in
        select p.id, p.user_id, p.lesson_key, p.lesson_date from public.lesson_payments p
          where p.lesson_key ~ v_pattern and substr(p.lesson_key, 38)::date >= p_cut
            and extract(isodow from substr(p.lesson_key, 38)::date) = v_iso
      loop
        v_date := substr(r.lesson_key, 38)::date;
        v_to := v_date - (extract(isodow from v_date)::integer - 1) + ((v_weekday + 6) % 7);
        v_key := v_target::text || ':' || to_char(v_to, 'YYYY-MM-DD');
        continue when v_key = r.lesson_key;
        continue when exists (select 1 from public.lesson_payments p where p.user_id = r.user_id and p.lesson_key = v_key);
        update public.lesson_payments
          set lesson_key = v_key, lesson_date = case when r.lesson_date = v_date then v_to else r.lesson_date end
          where id = r.id;
      end loop;
    end if;
  end if;

  if v_split then
    update public.schedule_slots set ends_on = v_end, next_slot_id = v_id where id = p_slot;
  end if;
end;
$$;

revoke execute on function public.reshape_schedule_slot(uuid, date, jsonb, timestamp) from public, anon;
grant execute on function public.reshape_schedule_slot(uuid, date, jsonb, timestamp) to authenticated;

-- A cancellation, move or paid tick for a lesson of a regular lesson that has ended, sent late (a
-- device offline, or one that hadn't seen the change yet), goes to the regular lesson that took
-- over, on its day of the same week, if it's the same student's. Its own lessons kept from before
-- the end stay where they are.
create or replace function public.schedule_changes_follow_slot()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  s public.schedule_slots%rowtype;
  n public.schedule_slots%rowtype;
  hops integer := 0;
begin
  -- An older copy of the app keeps a regular lesson's unpaid lessons as one-offs before it removes
  -- or hands over the lesson, each with an id from schedule_keep_id. If that lesson has ended here
  -- instead (changed or removed on another device), they're still on it and a copy would count
  -- them twice. Each is known by its id whatever its date or note, so every one is refused (and
  -- those saved before the end went when it ended).
  if tg_op = 'INSERT' and new.kind = 'extra' and new.slot_id is null and new.new_date is not null
     and new.note like 'From the regular % lesson'
     and exists (
       select 1 from public.schedule_slots e
       cross join lateral public.schedule_keep_days(e.id, new.new_date) k
       where e.user_id = new.user_id and e.student_id = new.student_id and e.ends_on is not null
         and k.copy_id = new.id
     ) then
    raise exception using errcode = 'P0001', message = 'slot_changed_elsewhere',
      detail = 'This regular lesson ended on another device; its lessons stay on it.';
  end if;
  if new.slot_id is null or new.original_date is null or new.kind = 'extra' then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.slot_id is not distinct from old.slot_id and new.original_date is not distinct from old.original_date then
    return new;
  end if;
  -- An older copy of the app keeps a lesson as it was by moving it to its own date. For a week
  -- after the end there's nothing to keep (the new lesson is that week's): it isn't saved.
  if new.kind = 'moved' and new.note = 'Kept as it was' and new.new_date = new.original_date then
    select * into s from public.schedule_slots where id = new.slot_id;
    if found and s.ends_on is not null and new.original_date >= s.ends_on then
      return null;
    end if;
  end if;
  loop
    -- Waits for a change to the regular lesson that's under way.
    select * into s from public.schedule_slots where id = new.slot_id for share;
    if not found then
      select * into s from public.schedule_slots where id = new.slot_id;
    end if;
    exit when not found or s.ends_on is null or new.original_date < s.ends_on or s.next_slot_id is null or hops >= 20;
    exit when exists (select 1 from public.schedule_changes c where c.slot_id = s.id and c.original_date = new.original_date);
    select * into n from public.schedule_slots where id = s.next_slot_id;
    exit when not found or n.student_id <> s.student_id;
    new.slot_id := n.id;
    new.original_date := new.original_date - (extract(isodow from new.original_date)::integer - 1) + ((n.weekday + 6) % 7);
    hops := hops + 1;
  end loop;
  return new;
end;
$$;

drop trigger if exists schedule_changes_follow_slot on public.schedule_changes;
create trigger schedule_changes_follow_slot before insert or update on public.schedule_changes
  for each row execute function public.schedule_changes_follow_slot();

create or replace function public.lesson_payments_follow_slot()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  s public.schedule_slots%rowtype;
  n public.schedule_slots%rowtype;
  v_from uuid;
  v_slot uuid;
  v_date date;
  v_to date;
  hops integer := 0;
begin
  if new.lesson_key !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:\d{4}-\d{2}-\d{2}$' then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.lesson_key = old.lesson_key then
    return new;
  end if;
  v_from := substr(new.lesson_key, 1, 36)::uuid;
  v_date := substr(new.lesson_key, 38)::date;
  v_slot := v_from;
  v_to := v_date;
  loop
    select * into s from public.schedule_slots where id = v_slot for share;
    if not found then
      select * into s from public.schedule_slots where id = v_slot;
    end if;
    exit when not found or s.ends_on is null or v_to < s.ends_on or s.next_slot_id is null or hops >= 20;
    exit when exists (select 1 from public.schedule_changes c where c.slot_id = s.id and c.original_date = v_to);
    select * into n from public.schedule_slots where id = s.next_slot_id;
    exit when not found or n.student_id <> s.student_id;
    v_slot := n.id;
    v_to := v_to - (extract(isodow from v_to)::integer - 1) + ((n.weekday + 6) % 7);
    hops := hops + 1;
  end loop;
  if v_slot <> v_from then
    new.lesson_key := v_slot::text || ':' || to_char(v_to, 'YYYY-MM-DD');
    if new.lesson_date = v_date then
      new.lesson_date := v_to;
    end if;
  end if;
  return new;
end;
$$;

-- Only where the paid ticks (0011) are; run this file again after 0011 if it came later.
do $$
begin
  if to_regclass('public.lesson_payments') is not null then
    drop trigger if exists lesson_payments_follow_slot on public.lesson_payments;
    create trigger lesson_payments_follow_slot before insert or update on public.lesson_payments
      for each row execute function public.lesson_payments_follow_slot();
  end if;
end;
$$;

-- Ask PostgREST to pick up the new columns and functions straight away.
notify pgrst, 'reload schema';
