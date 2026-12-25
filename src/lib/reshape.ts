// ---------------------------------------------------------------------------
// Changing or ending a regular lesson from a given week, without touching the
// weeks before it (supabase/migrations/0016_slot_dates.sql). A regular lesson
// has a first week (starts_on) and a last (ends_on, the Monday after it), so
// a change starts a new one and ends the old one, and the weeks already
// taught keep the lesson as it was: day, time, length and student.
//
// applyReshape is the database function reshape_schedule_slot written again
// for the device: the demo's stand-in database runs it, and so does the
// screen, to show the change at once. Keep the two the same.
// ---------------------------------------------------------------------------

import type { LessonPayment, Reminder, ScheduleChange, ScheduleSlot } from '../types/domain'
import { addDays, inWindow, weekStart } from './schedule'

export { inWindow }

/** The regular lesson as it is to be from the cut week. */
export interface SlotNext {
  /** A new id made on the device, for the new regular lesson if it's split. */
  id: string
  student_id: string
  weekday: number
  start_time: string
  duration_min: number
  /** It hasn't had a lesson yet: change it as it is (the database splits it all the same if it knows of one). */
  in_place?: boolean
  /** When the new regular lesson counts as added (for older copies of the app): the cut, at midnight. */
  created_at?: string
}

/** Change (next) or end (next null) regular lesson `slot` from the week starting `cut`, a Monday. */
export interface ReshapeVars {
  slot: string
  cut: string
  next: SlotNext | null
  /** The coach's local date and time when they made the change ("YYYY-MM-DDTHH:MM"): what was taught by then stays. */
  now?: string | null
  /** Open reminders of what's set ahead, written again for the new day or time: sent once the change has gone through. */
  reminders?: { id: string; patch: Pick<Reminder, 'title' | 'notes' | 'due_at'>; change?: { slot_id: string; original_date: string } }[]
}

export interface ReshapeState {
  slots: ScheduleSlot[]
  changes: ScheduleChange[]
  /** Undefined when the paid marks aren't on hand (not loaded on this device). */
  payments?: LessonPayment[]
}

/** Refused by the database: another device changed (or ended) this regular lesson first. */
export const CHANGED_ELSEWHERE = 'slot_changed_elsewhere'

/** What went wrong with a change to a regular lesson, in words for the coach. */
export function reshapeErrorText(e: unknown): string {
  const msg = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e)
  if (msg.includes(CHANGED_ELSEWHERE)) return 'This regular lesson was changed on another device first, so the week now shows that change. Look it over and try again if need be.'
  if (/reshape_schedule_slot/.test(msg) && /schema cache|could not find|does not exist/i.test(msg))
    return 'The database needs its update for regular lessons first (0016_slot_dates.sql, on the Schedule page).'
  return msg
}

/** The date of the given weekday (0 = Sunday) in the week holding `date`. */
export const onWeekday = (date: string, weekday: number) => addDays(weekStart(date), (weekday + 6) % 7)

/** A regular lesson that has ended (it's history: shown in its weeks, never changed again). */
export const hasEnded = (slot: Pick<ScheduleSlot, 'ends_on'>) => Boolean(slot.ends_on)

/** An ended regular lesson's last lesson on its own day: its day in the week before ends_on. */
export const lastOwn = (slot: Pick<ScheduleSlot, 'ends_on' | 'weekday'>) => addDays(slot.ends_on!, -7 + ((slot.weekday + 6) % 7))

/** Whether `date` falls on the weekday (0 = Sunday). */
const onDay = (date: string, weekday: number) => onWeekday(date, weekday) === date

const KEY_DATE = /^\d{4}-\d{2}-\d{2}$/

/** "YYYY-MM-DDTHH:MM" for the device's local now. */
export function localNow(at = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${at.getFullYear()}-${p(at.getMonth() + 1)}-${p(at.getDate())}T${p(at.getHours())}:${p(at.getMinutes())}`
}

export function applyReshape(state: ReshapeState, v: ReshapeVars, now = new Date().toISOString()): ReshapeState {
  const old = state.slots.find((s) => s.id === v.slot)
  if (!old) return state
  let slots = state.slots
  let changes = state.changes
  let payments = state.payments
  const { cut, next } = v
  const at = v.now ?? null

  if (old.ends_on) {
    if ((!next && !old.next_slot_id) || (next && next.id === old.next_slot_id)) return state
    throw new Error(CHANGED_ELSEWHERE)
  }
  // Where it ends and the new one starts: the cut, or its own first week if later (no lesson before its start).
  const end = old.starts_on && old.starts_on > cut ? old.starts_on : cut

  /** A lesson of the weeks before the cut although set for a later one: moved to before it, or already taught. */
  const kept = (c: ScheduleChange) =>
    c.kind === 'moved' && c.new_date !== null && (c.new_date < cut || (at !== null && `${c.new_date}T${c.new_time ?? old.start_time}` <= at))
  const keptOn = (date: string) => changes.some((c) => c.slot_id === old.id && c.original_date === date && kept(c))
  const keyDate = (key: string) => {
    const d = key.slice(old.id.length + 1)
    return key.startsWith(`${old.id}:`) && KEY_DATE.test(d) ? d : null
  }
  /** What goes when the lesson stops being this student's from the cut: plans and paid ticks set ahead. */
  const dropAhead = () => {
    if (payments)
      payments = payments.filter((p) => {
        const d = keyDate(p.lesson_key)
        return !(d && d >= cut && onDay(d, old.weekday) && !keptOn(d))
      })
    changes = changes.filter((c) => !(c.slot_id === old.id && c.kind !== 'extra' && c.original_date !== null && c.original_date >= cut && !kept(c)))
  }

  changes = changes.filter(
    (c) =>
      !(
        c.slot_id === old.id &&
        c.kind === 'moved' &&
        c.note === 'Kept as it was' &&
        c.new_date === c.original_date &&
        c.original_date !== null &&
        c.original_date >= cut &&
        !(at !== null && `${c.new_date}T${c.new_time ?? old.start_time}` <= at)
      ),
  )

  if (!next) {
    dropAhead()
    slots = slots.map((s) => (s.id === old.id ? { ...s, ends_on: end } : s))
    return { slots, changes, payments }
  }

  let split = !next.in_place
  if (!split && changes.some((c) => c.slot_id === old.id && c.kind !== 'extra' && ((c.original_date !== null && c.original_date < cut) || kept(c)))) split = true
  if (!split && payments?.some((p) => (keyDate(p.lesson_key) ?? '9999') < cut)) split = true
  if (split && next.id === old.id) throw new Error('The new regular lesson needs an id of its own.')

  const target = split ? next.id : old.id
  if (split) {
    if (!slots.some((s) => s.id === next.id)) {
      slots = [
        ...slots,
        {
          id: next.id,
          user_id: old.user_id,
          student_id: next.student_id,
          weekday: next.weekday,
          start_time: next.start_time,
          duration_min: next.duration_min,
          created_at: next.created_at ?? now,
          starts_on: end,
          ends_on: null,
          next_slot_id: null,
        },
      ]
    }
  } else {
    slots = slots.map((s) =>
      s.id === old.id ? { ...s, student_id: next.student_id, weekday: next.weekday, start_time: next.start_time, duration_min: next.duration_min } : s,
    )
  }

  if (next.student_id !== old.student_id) {
    dropAhead()
  } else if (split || next.weekday !== old.weekday) {
    const ahead = changes
      .filter((c) => c.slot_id === old.id && c.kind !== 'extra' && c.original_date !== null && c.original_date >= cut && onDay(c.original_date, old.weekday))
      .sort((a, b) => a.original_date!.localeCompare(b.original_date!) || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
    for (const c of ahead) {
      const to = onWeekday(c.original_date!, next.weekday)
      if (target === old.id && to === c.original_date) continue
      if (changes.some((x) => x.slot_id === target && x.original_date === to && x.id !== c.id)) continue
      const fill = kept(c)
      changes = changes.map((x) =>
        x.id === c.id
          ? {
              ...x,
              slot_id: target,
              original_date: to,
              ...(fill ? { new_time: x.new_time ?? old.start_time, duration_min: x.duration_min ?? old.duration_min } : {}),
            }
          : x,
      )
    }
    if (payments) {
      for (const p of payments) {
        const d = keyDate(p.lesson_key)
        if (!d || d < cut || !onDay(d, old.weekday)) continue
        const to = onWeekday(d, next.weekday)
        const key = `${target}:${to}`
        if (key === p.lesson_key || payments.some((x) => x.lesson_key === key)) continue
        payments = payments.map((x) => (x.id === p.id ? { ...x, lesson_key: key, lesson_date: x.lesson_date === d ? to : x.lesson_date } : x))
      }
    }
  }

  if (split) slots = slots.map((s) => (s.id === old.id ? { ...s, ends_on: end, next_slot_id: next.id } : s))
  return { slots, changes, payments }
}
