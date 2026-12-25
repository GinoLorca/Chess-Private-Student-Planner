// ---------------------------------------------------------------------------
// What's owed: every lesson that's over and not marked paid, however many
// weeks ago, so a lesson a parent forgot stays owed until it's marked paid.
//
// Lessons aren't stored one by one (they come from the regular week and its
// changes), so they're worked out here, week by week, from where counting
// starts to today:
//   - a lesson that's on (regular, moved here, one-off), over, not cancelled,
//     with no paid mark under its key, for a student shown on this device
//     (private and Teach folders stay out); each counted once;
//   - priced at the student's rate now (there's no rate history), a lesson
//     with no rate listed apart;
//   - counting starts at the week of the first lesson ever marked paid (at
//     most a year back), and at OWED_FROM at the latest, so with nothing
//     marked the lessons don't drop off as weeks go by.
//
// Past weeks are taken as they were (pastSchedule), here and on the week and
// the ledger alike, so all three agree:
//   - a regular lesson doesn't run before it began: the day it was added, or
//     its first own record if that's earlier (marks filled in for weeks
//     before it was added);
//   - a regular lesson whose day or student was later changed is rebuilt
//     from its own records up to this week (its cancellations, moves and
//     paid marks), so those weeks keep their day and student; the weeks to
//     come are the lesson as it is now.
// Changing a regular lesson's day or time (planSlotEdit) puts each of its
// past lessons with no record on record as it was: a move to its own day
// and time, which the week shows as the lesson itself. The new day starts
// this week if this week's lesson hasn't begun and the new time is still
// ahead, next week otherwise; what's set ahead for the old day (a
// cancellation, a move, a paid mark) goes to the new day of its week.
// This device remembers where counting started (OwedMemory), so undoing the
// first mark ever doesn't hide the lessons after it.
// ---------------------------------------------------------------------------

import type { LessonPayment, ScheduleChange, ScheduleSlot } from '../types/domain'
import { KEPT_NOTE, addDays, isoDate, parseDate, weekOccurrences, weekStart, weekdayOf, type Occurrence } from './schedule'
import { lessonEnd, lessonFee, payKey, payable } from './earnings'

/** Monday of the week Owed was added: it always counts from here at the latest, paid marks or not. */
export const OWED_FROM = '2026-12-21'
export const OWED_LOOKBACK_WEEKS = 52

/** One lesson owed: the lesson, its pay key, its fee (none with no rate), how many weeks back, still syncing (made offline). */
export interface OwedLesson {
  o: Occurrence
  key: string
  fee: number | null
  weeksAgo: number
  syncing: boolean
}
/** A student's owed lessons, oldest first. */
export interface OwedStudent {
  studentId: string
  lessons: OwedLesson[]
  amount: number
  unpriced: number
}
export interface Owed {
  since: string
  sinceWhy: 'first-paid' | 'added' | 'cap'
  lessons: OwedLesson[]
  keys: Set<string>
  total: number
  thisWeek: number
  earlier: number
  count: number
  unpriced: number
  oldest: string | null
  byStudent: OwedStudent[]
  /** Each regular lesson's first day, for this device to remember. */
  starts: Record<string, string>
}
/** What this device remembers: where counting started, and each regular lesson's first day. Both only ever move earlier. */
export interface OwedMemory {
  since?: string
  starts?: Record<string, string>
}

const round2 = (n: number) => Math.round(n * 100) / 100
const DATE = /^\d{4}-\d{2}-\d{2}$/

/** Where counting starts, and why. `remembered` is a start this device saw before (OwedMemory). */
export function owedSince(payments: Pick<LessonPayment, 'lesson_date'>[], today: string, remembered?: string): { since: string; why: Owed['sinceWhy'] } {
  const thisWeek = weekStart(today)
  const cap = addDays(thisWeek, -7 * OWED_LOOKBACK_WEEKS)
  const added = weekStart(OWED_FROM) > thisWeek ? thisWeek : weekStart(OWED_FROM)
  let first: string | null = remembered && DATE.test(remembered) ? remembered : null
  for (const p of payments) if (p.lesson_date && (first === null || p.lesson_date < first)) first = p.lesson_date
  const w = first ? weekStart(first) : null
  if (!w || w >= added) return { since: added < cap ? cap : added, why: added < cap ? 'cap' : 'added' }
  return w < cap ? { since: cap, why: 'cap' } : { since: w, why: 'first-paid' }
}

/** A dated fact about a regular lesson: what day and student it had then. */
interface SlotRecord {
  date: string
  week: string
  weekday: number
  studentId: string
}

/** A regular lesson's own records up to the end of this week, oldest first: its cancellations and moves (by the day they were for) and its paid marks. */
function slotRecords(slot: ScheduleSlot, changes: ScheduleChange[], payments: Pick<LessonPayment, 'lesson_key' | 'student_id'>[], thisWeek: string): SlotRecord[] {
  const out: SlotRecord[] = []
  const add = (date: string, studentId: string) => {
    // A record of a week still to come (a cancellation set ahead) says nothing about the weeks gone by.
    const week = weekStart(date)
    if (week <= thisWeek) out.push({ date, week, weekday: weekdayOf(date), studentId })
  }
  for (const c of changes) if (c.slot_id === slot.id && c.kind !== 'extra' && c.original_date) add(c.original_date, c.student_id)
  const prefix = `${slot.id}:`
  for (const p of payments) {
    if (!p.lesson_key.startsWith(prefix)) continue
    const date = p.lesson_key.slice(prefix.length)
    if (DATE.test(date)) add(date, p.student_id)
  }
  return out.sort((a, b) => a.date.localeCompare(b.date))
}

/**
 * A regular lesson as it was in a given week (a Monday), from its records:
 * up to the week of its last record on another day or with another student,
 * each week takes the day and student of its next record; after that, and
 * in the weeks to come, it's the lesson as it is now. This week counts as
 * gone by: its lesson on the old day, kept on record when the day changed,
 * keeps the week on that day.
 */
export function slotAsOf(slot: ScheduleSlot, records: SlotRecord[], thisWeek: string): (w: string) => ScheduleSlot {
  const isOff = (r: SlotRecord) => r.weekday !== slot.weekday || r.studentId !== slot.student_id
  const off = records.filter(isOff)
  if (off.length === 0) return () => slot
  const boundary = addDays(off[off.length - 1].week, 7)
  return (w) => {
    if (w >= boundary || w > thisWeek) return slot
    const r = records.find((x) => x.week >= w)!
    return isOff(r) ? { ...slot, weekday: r.weekday, student_id: r.studentId } : slot
  }
}

/** The weeks as they were: the same lessons for the week view, the ledger and what's owed. */
export interface PastSchedule {
  /** A week's lessons (the week starting on Monday `w`). Each lesson's slot is the regular lesson as it is now, so editing it edits the real one. */
  week(w: string): Occurrence[]
  /** Each regular lesson's first day. */
  starts: Record<string, string>
}

export function pastSchedule(a: {
  slots: ScheduleSlot[]
  changes: ScheduleChange[]
  payments: Pick<LessonPayment, 'lesson_key' | 'student_id'>[]
  today: string
  /** First days remembered on this device (OwedMemory.starts). */
  remembered?: Record<string, string>
}): PastSchedule {
  const thisWeek = weekStart(a.today)
  const live = new Map(a.slots.map((s) => [s.id, s]))
  const starts: Record<string, string> = {}
  const asOf = a.slots.map((s) => {
    const records = slotRecords(s, a.changes, a.payments, thisWeek)
    const made = new Date(s.created_at)
    let start = Number.isNaN(made.getTime()) ? null : isoDate(made)
    if (records.length && (start === null || records[0].date < start)) start = records[0].date
    const kept = a.remembered?.[s.id]
    if (kept && DATE.test(kept) && (start === null || kept < start)) start = kept
    if (start) starts[s.id] = start
    return slotAsOf(s, records, thisWeek)
  })
  return {
    starts,
    week: (w) => {
      const out: Occurrence[] = []
      for (const o of weekOccurrences(w, asOf.map((f) => f(w)), a.changes)) {
        if (!o.slot) {
          out.push(o)
          continue
        }
        // Nothing before a regular lesson began (a move to here is a record of it, so it stays).
        const start = starts[o.slot.id]
        if (o.state !== 'moved-here' && start && o.date < start) continue
        out.push({ ...o, slot: live.get(o.slot.id) ?? o.slot })
      }
      return out
    },
  }
}

/** A change as saved (api ChangeInput). */
export type ChangeFields = Pick<ScheduleChange, 'slot_id' | 'student_id' | 'kind' | 'original_date' | 'new_date' | 'new_time' | 'duration_min' | 'note'>

/** What changing a regular lesson's day, time or length takes, so its past stays as it was. */
export interface SlotEditPlan {
  /** Past lessons with no record of their own, put on record as they were (a move to their own day and time). */
  keep: ChangeFields[]
  /** Changes set ahead for the old day, each going to the new day of its week. */
  follow: { change: ScheduleChange; original_date: string }[]
  /** Paid marks set ahead for the old day, the same way. */
  marks: { from: LessonPayment; lesson_key: string; lesson_date: string }[]
  /** The first lesson on the new day and time. */
  firstNew: string
}

const at = (date: string, time: string) => {
  const d = parseDate(date)
  const [h, m] = time.split(':').map(Number)
  d.setHours(h || 0, m || 0, 0, 0)
  return d.getTime()
}

/**
 * Changing a regular lesson's day, time or length (same student): what to put on record first.
 * `payments` null when the marks aren't known on this device: every past lesson is then kept
 * on record, which does no harm to one that's paid (its mark still finds it).
 */
export function planSlotEdit(a: {
  slot: ScheduleSlot
  next: Pick<ScheduleSlot, 'weekday' | 'start_time' | 'duration_min'>
  past: PastSchedule
  changes: ScheduleChange[]
  payments: LessonPayment[] | null
  since: string
  now: Date
}): SlotEditPlan {
  const { slot, next } = a
  const today = isoDate(a.now)
  const thisWeek = weekStart(today)
  const dayOf = (w: string, weekday: number) => addDays(w, (weekday + 6) % 7)
  const newThisWeek = dayOf(thisWeek, next.weekday)
  const plan: SlotEditPlan = { keep: [], follow: [], marks: [], firstNew: newThisWeek }
  if (next.weekday === slot.weekday && next.start_time === slot.start_time && next.duration_min === slot.duration_min) return plan
  const own = (o: Occurrence) => o.slot?.id === slot.id && o.state !== 'moved-here' && o.state !== 'extra'
  // This week stays as it was once its lesson has begun, or when the new time has already gone by.
  const current = a.past.week(thisWeek).find(own)
  const begun = current ? at(current.date, current.time) <= a.now.getTime() : false
  const stay = begun || at(newThisWeek, next.start_time) <= a.now.getTime()
  if (stay) plan.firstNew = addDays(newThisWeek, 7)
  const recorded = new Set<string>()
  for (const c of a.changes) if (c.slot_id === slot.id && c.kind !== 'extra' && c.original_date) recorded.add(c.original_date)
  const prefix = `${slot.id}:`
  for (const p of a.payments ?? []) if (p.lesson_key.startsWith(prefix)) recorded.add(p.lesson_key.slice(prefix.length))
  const last = stay ? thisWeek : addDays(thisWeek, -7)
  for (let w = a.since; w <= last; w = addDays(w, 7)) {
    for (const o of a.past.week(w)) {
      if (!own(o) || o.state !== 'regular' || recorded.has(o.date)) continue
      plan.keep.push({ slot_id: slot.id, student_id: o.studentId, kind: 'moved', original_date: o.date, new_date: o.date, new_time: o.time, duration_min: o.duration, note: KEPT_NOTE })
    }
  }
  if (next.weekday === slot.weekday) return plan
  // What's set ahead for the old day goes with it (this week's too, if the new day starts this week).
  const ahead = (d: string) => weekdayOf(d) === slot.weekday && (weekStart(d) > thisWeek || (weekStart(d) === thisWeek && !stay))
  const moved = (d: string) => dayOf(weekStart(d), next.weekday)
  for (const c of a.changes) {
    if (c.slot_id !== slot.id || c.kind === 'extra' || !c.original_date || !ahead(c.original_date)) continue
    const to = moved(c.original_date)
    if (!recorded.has(to)) plan.follow.push({ change: c, original_date: to })
  }
  for (const p of a.payments ?? []) {
    if (!p.lesson_key.startsWith(prefix)) continue
    const d = p.lesson_key.slice(prefix.length)
    if (!DATE.test(d) || !ahead(d)) continue
    const to = moved(d)
    if (!recorded.has(to)) plan.marks.push({ from: p, lesson_key: `${prefix}${to}`, lesson_date: to })
  }
  return plan
}

/** Owed lessons by student: priced students first, oldest debt first, then the larger amount; students with no rate last. */
export function groupOwed(lessons: OwedLesson[]): OwedStudent[] {
  const by = new Map<string, OwedStudent>()
  for (const l of lessons) {
    const d = by.get(l.o.studentId) ?? { studentId: l.o.studentId, lessons: [], amount: 0, unpriced: 0 }
    d.lessons.push(l)
    if (l.fee == null) d.unpriced++
    else d.amount += l.fee
    by.set(l.o.studentId, d)
  }
  return [...by.values()]
    .map((d) => ({ ...d, amount: round2(d.amount) }))
    .sort((x, y) => (x.amount > 0 ? 0 : 1) - (y.amount > 0 ? 0 : 1) || x.lessons[0].o.date.localeCompare(y.lessons[0].o.date) || y.amount - x.amount)
}

/** Every lesson owed, with the totals the card shows and the keys the ledger counts. */
export function owedLessons(a: {
  slots: ScheduleSlot[]
  changes: ScheduleChange[]
  payments: LessonPayment[]
  rates: Map<string, number | null | undefined>
  now: Date
  visible: (studentId: string) => boolean
  memory?: OwedMemory
  /** The weeks as they were, if already worked out for the same records. */
  past?: PastSchedule
}): Owed {
  const today = isoDate(a.now)
  const thisWeek = weekStart(today)
  const { since, why } = owedSince(a.payments, today, a.memory?.since)
  const paid = new Set(a.payments.map((p) => p.lesson_key))
  const past = a.past ?? pastSchedule({ slots: a.slots, changes: a.changes, payments: a.payments, today, remembered: a.memory?.starts })
  const seen = new Set<string>()
  const list: OwedLesson[] = []
  for (let w = since; w <= thisWeek; w = addDays(w, 7)) {
    for (const o of past.week(w)) {
      if (!payable(o) || !a.visible(o.studentId)) continue
      if (lessonEnd(o) > a.now.getTime()) continue
      const key = payKey(o)!
      if (paid.has(key) || seen.has(key)) continue
      seen.add(key)
      const fee = lessonFee(o, a.rates.get(o.studentId))
      if (fee === 0) continue
      const weeksAgo = Math.round((parseDate(thisWeek).getTime() - parseDate(weekStart(o.date)).getTime()) / (7 * 86400000))
      list.push({ o, key, fee, weeksAgo, syncing: key.includes('pending-') })
    }
  }
  list.sort((x, y) => x.o.date.localeCompare(y.o.date) || x.o.time.localeCompare(y.o.time))
  let total = 0
  let thisW = 0
  let unpriced = 0
  for (const l of list) {
    if (l.fee == null) unpriced++
    else {
      total += l.fee
      if (l.weeksAgo === 0) thisW += l.fee
    }
  }
  return {
    since,
    sinceWhy: why,
    lessons: list,
    keys: new Set(list.map((l) => l.key)),
    total: round2(total),
    thisWeek: round2(thisW),
    earlier: round2(total - thisW),
    count: list.length - unpriced,
    unpriced,
    oldest: list.find((l) => l.fee != null)?.o.date ?? null,
    byStudent: groupOwed(list),
    starts: past.starts,
  }
}

/** "This week", "Last week", "3 weeks ago". */
export function weeksAgoLabel(n: number): string {
  if (n <= 0) return 'This week'
  if (n === 1) return 'Last week'
  return `${n} weeks ago`
}

// ---------------------------------------------------------------------------
// This device's memory of where counting started (see the top of the file).
// ---------------------------------------------------------------------------

const MEMORY_KEY = 'owed-memory-v1'

let memorySnapshot: OwedMemory | null = null
const memoryListeners = new Set<() => void>()
/** The memory as this page sees it (for useSyncExternalStore): updated as soon as something is remembered. */
export const owedMemory = () => (memorySnapshot ??= readOwedMemory())
export function subscribeOwedMemory(listener: () => void) {
  memoryListeners.add(listener)
  return () => {
    memoryListeners.delete(listener)
  }
}

export function readOwedMemory(): OwedMemory {
  try {
    const m = JSON.parse(localStorage.getItem(MEMORY_KEY) ?? '{}') as OwedMemory
    return m && typeof m === 'object' ? m : {}
  } catch {
    return {}
  }
}

/** Keep the earliest start seen, and each regular lesson's earliest first day; nothing is written when nothing moved earlier. */
export function rememberOwed(owed: Pick<Owed, 'since' | 'sinceWhy' | 'starts'>) {
  // From the page's copy, so a device that can't write still settles (nothing moved, nothing to tell).
  const m = { ...owedMemory() }
  let changed = false
  // Only a start set by a paid mark is worth keeping: the fixed one is there anyway.
  if (owed.sinceWhy === 'first-paid' && (!m.since || owed.since < m.since)) {
    m.since = owed.since
    changed = true
  }
  const starts = { ...(m.starts ?? {}) }
  for (const [id, d] of Object.entries(owed.starts)) {
    if (!starts[id] || d < starts[id]) {
      starts[id] = d
      changed = true
    }
  }
  if (!changed) return
  const next: OwedMemory = { since: m.since, starts }
  try {
    localStorage.setItem(MEMORY_KEY, JSON.stringify(next))
  } catch {
    // Private mode or full: counting is still remembered until the page closes.
  }
  memorySnapshot = next
  for (const f of memoryListeners) f()
}
