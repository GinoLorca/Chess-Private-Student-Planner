import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { onlineManager, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import scheduleSql from '../../supabase/migrations/0009_schedule.sql?raw'
import rateSql from '../../supabase/migrations/0010_student_rate.sql?raw'
import paymentsSql from '../../supabase/migrations/0011_lesson_payments.sql?raw'
import codesSql from '../../supabase/migrations/0012_codes_and_coverage.sql?raw'
import venuesSql from '../../supabase/migrations/0015_venues.sql?raw'
import slotDatesSql from '../../supabase/migrations/0016_slot_dates.sql?raw'
import type { Reminder, ScheduleChange, ScheduleSlot, Student, Venue } from '../types/domain'
import {
  useReminders,
  useScheduleChanges,
  useScheduleMissing,
  useScheduleMutations,
  useScheduleSlots,
  usePaymentMutations,
  usePayments,
  usePaymentsMissing,
  useCodesMissing,
  useRateMissing,
  useStudentPlaces,
  useStudents,
  useVenueMutations,
  useVenues,
  useVenuesMissing,
  useSlotDatesMissing,
  newId,
  isPending,
  keys,
} from '../lib/queries'
import { CODES_MIGRATION, PAYMENTS_MIGRATION, RATE_MIGRATION, SCHEDULE_MIGRATION, SLOT_DATES_MIGRATION, VENUES_MIGRATION } from '../lib/data'
import { MigrationNotice } from '../components/ui/MigrationNotice'
import {
  WEEKDAYS,
  addDays,
  addMinutes,
  directionsUrl,
  fmtDay,
  fmtTime,
  fmtWeekRange,
  isOn,
  isoDate,
  shortName,
  todayIso,
  weekLabel,
  weekStart,
  weekdayName,
  weekdayOf,
  fmtDue,
  lessonReminder,
  inWindow,
  localDateTime,
  parseDate,
  reminderFor,
  type Occurrence,
} from '../lib/schedule'
import { copyText } from '../lib/links'
import { fmtMoney, fmtMonth, lessonEnd, payKey, payable, lessonFee, monthOccurrences, monthOfWeek, setShowEarnings, tally, useShowEarnings } from '../lib/earnings'
import { LedgerCard } from '../components/schedule/Ledger'
import { Page, Card, SectionLabel, EmptyState, LoadingPage } from '../components/ui/Page'
import { Button, IconButton } from '../components/ui/Button'
import { ActionSheet } from '../components/ui/ActionSheet'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { Bell, Calendar, Check, ChevronLeft, ChevronRight, Close, Copy, Key, MapPin, Plus, Refresh, Train, Trash } from '../components/ui/Icons'
import type { ActionItem } from '../components/ui/ActionSheet'
import { WeekView } from '../components/schedule/Week'
import { CancelModal, DuplicateModal, LessonSheet, LessonTimeModal, SlotModal, type DuplicateValues, type LessonTimeValues, type SlotValues } from '../components/schedule/Sheets'
import { RemindersCard, ReminderToast } from '../components/schedule/Reminders'
import { sendToReminders } from '../lib/sendReminder'
import { OtherPlacesSection, PlaceModal, PlacesSection, VenueModal } from '../components/schedule/Places'
import { OwedCard, OwedSheet } from '../components/schedule/Owed'
import { cutWeek, groupOwed, owedLessons, owedMemory, pastSchedule, ranBefore, rememberOwed, subscribeOwedMemory, type OwedLesson } from '../lib/owed'
import { applyReshape, hasEnded, lastOwn, localNow, reshapeErrorText, type ReshapeState, type ReshapeVars } from '../lib/reshape'

/**
 * The coach's week: who they see, on what day, at what time. The regular
 * week is set once; a cancellation or a move changes one week only and writes
 * a reminder to send on to Apple Reminders. Below: the regular week itself,
 * and each student's address and door codes.
 */
export function SchedulePage() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const today = todayIso()
  const start = weekStart(params.get('week') ?? today)
  const setStart = (s: string) => setParams(s === weekStart(today) ? {} : { week: s }, { replace: true })

  const missing = useScheduleMissing()
  const ready = !(missing.data && missing.data.length > 0)
  const { data: studentList, isLoading: loadingStudents } = useStudents()
  const slots = useScheduleSlots(ready)
  const changes = useScheduleChanges(ready)
  const reminders = useReminders(ready)
  const placesQ = useStudentPlaces(ready)
  const m = useScheduleMutations()
  const qc = useQueryClient()
  const showEarnings = useShowEarnings()
  const rateMissing = useRateMissing(ready && showEarnings)
  const codesMissing = useCodesMissing(ready)
  const paymentsMissing = usePaymentsMissing(ready && showEarnings)
  const paymentsQ = usePayments(ready && showEarnings && paymentsMissing.data === false)
  const pay = usePaymentMutations()
  // Places with codes that aren't a student's (0015): a café bathroom, a school office.
  const venuesMissing = useVenuesMissing(ready)
  const venuesQ = useVenues(ready && venuesMissing.data === false)
  // A regular lesson's first and last weeks (0016), which changing one that has run needs.
  const slotDatesMissing = useSlotDatesMissing(ready)
  const vm = useVenueMutations()
  // Read again whenever a lesson is opened, so what's past (earned, remindable) is current.
  const [now, setNow] = useState(() => new Date())
  const [rateCopied, setRateCopied] = useState(false)

  const students = useMemo(() => new Map((studentList ?? []).map((s) => [s.id, s])), [studentList])
  const places = useMemo(() => new Map((placesQ.data ?? []).map((p) => [p.student_id, p])), [placesQ.data])

  // Coming back to the app (another tab, the iPad woken up) re-reads the time, so a lesson that has
  // just ended moves to owed without opening anything.
  useEffect(() => {
    const again = () => {
      if (document.visibilityState === 'visible') setNow(new Date())
    }
    document.addEventListener('visibilitychange', again)
    window.addEventListener('focus', again)
    return () => {
      document.removeEventListener('visibilitychange', again)
      window.removeEventListener('focus', again)
    }
  }, [])
  // The weeks as they were (lib/owed): a regular lesson not before it began, and an edited one with
  // its old day and student in the weeks its records show. The week, the ledger and Owed all use it.
  const memory = useSyncExternalStore(subscribeOwedMemory, owedMemory)
  const remembered = memory.starts
  const past = useMemo(
    () => pastSchedule({ slots: slots.data ?? [], changes: changes.data ?? [], payments: paymentsQ.data ?? [], today: isoDate(now), remembered }),
    [slots.data, changes.data, paymentsQ.data, now, remembered],
  )
  // What's owed: every lesson that's over and not marked paid, earlier weeks' too. Only once
  // everything it needs is here: with the paid marks still loading, every lesson would look owed.
  const canShowOwed = Boolean(
    showEarnings &&
      studentList &&
      paymentsMissing.data === false &&
      rateMissing.data === false &&
      paymentsQ.data &&
      placesQ.data &&
      slots.data &&
      changes.data,
  )
  const owed = useMemo(
    () =>
      canShowOwed
        ? owedLessons({
            slots: slots.data ?? [],
            changes: changes.data ?? [],
            payments: paymentsQ.data ?? [],
            rates: new Map((placesQ.data ?? []).map((p) => [p.student_id, p.hourly_rate ?? null])),
            now,
            visible: (id) => students.has(id),
            memory,
            past,
          })
        : null,
    [canShowOwed, slots.data, changes.data, paymentsQ.data, placesQ.data, students, now, memory, past],
  )
  // Where counting started stays remembered on this device, so undoing the first mark ever hides nothing.
  useEffect(() => {
    if (owed) rememberOwed(owed)
  }, [owed])
  /** The Owed list is open; `ticked` holds the lessons marked paid there, so they stay (ticked, to undo a slip) until it closes. */
  const [owedOpen, setOwedOpen] = useState(false)
  const [ticked, setTicked] = useState<Map<string, OwedLesson>>(() => new Map())
  // Hidden earnings (here, in Settings, or in another tab) close the list; it doesn't come back by itself.
  const [couldShowOwed, setCouldShowOwed] = useState(canShowOwed)
  if (couldShowOwed !== canShowOwed) {
    setCouldShowOwed(canShowOwed)
    if (!canShowOwed) setOwedOpen(false)
  }
  // Lessons of a folder private on this device stay off the week, as the folder does.
  const occurrences = past.week(start).filter((o) => students.has(o.studentId))

  const [opened, setOpened] = useState<Occurrence | null>(null)
  const [quick, setQuick] = useState<Occurrence | null>(null)
  const [moving, setMoving] = useState<Occurrence | null>(null)
  const [duplicating, setDuplicating] = useState<Occurrence | null>(null)
  const [remindedKeys, setRemindedKeys] = useState(loadReminded)
  const [cancelling, setCancelling] = useState<Occurrence | null>(null)
  const [undoing, setUndoing] = useState<Occurrence | null>(null)
  const [adding, setAdding] = useState(false)
  /** The day an extra lesson is being added on, or null. */
  const [addingExtra, setAddingExtra] = useState<string | null>(null)
  const [slotEdit, setSlotEdit] = useState<{ slot: ScheduleSlot | null; initial: SlotValues } | null>(null)
  const [deletingSlot, setDeletingSlot] = useState<ScheduleSlot | null>(null)
  const [placeFor, setPlaceFor] = useState<Student | null>(null)
  /** A place of its own being added (venue null, with the id it will have) or changed. */
  const [venueEdit, setVenueEdit] = useState<{ id: string; venue: Venue | null } | null>(null)
  const [deletingVenue, setDeletingVenue] = useState<Venue | null>(null)
  const [toast, setToast] = useState<Reminder | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  /**
   * Save a change. Online, wait for it (and its reminder). Offline, it's
   * already on screen and queued on the device, so carry on and say so.
   */
  async function commit<V, R>(mutation: { mutate: (v: V) => void; mutateAsync: (v: V) => Promise<R> }, vars: V): Promise<R | undefined> {
    if (onlineManager.isOnline()) return mutation.mutateAsync(vars)
    mutation.mutate(vars)
    setNotice("You're offline. The change is saved on this device and syncs when you're back online.")
    return undefined
  }
  const [copied, setCopied] = useState(false)

  if ((loadingStudents && !studentList) || (missing.isLoading && !missing.data)) return <LoadingPage />

  if (!ready) {
    return (
      <Page back="/" title="Schedule">
        <div role="alert" className="rounded-xl border border-warn/40 bg-warn-soft px-4 py-3 text-[14px] text-warn">
          <p className="font-semibold">One database update is needed before the schedule can be saved.</p>
          <p className="mt-1">
            In Supabase → SQL Editor → New query, paste {SCHEDULE_MIGRATION} and Run, once. It adds the weekly schedule, the reminders and
            each student's address and door codes.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={async () => {
                await copyText(scheduleSql)
                setCopied(true)
              }}
            >
              {copied ? 'Copied' : 'Copy the SQL'}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => missing.refetch()}>
              I've run it, check again
            </Button>
          </div>
          <p className="mt-2 text-[12.5px]">It's supabase/migrations/{SCHEDULE_MIGRATION} in the repo.</p>
        </div>
      </Page>
    )
  }

  const roster = studentList ?? []
  const nameOf = (id: string) => students.get(id)?.name ?? 'Student'
  const weekChanges = new Set(occurrences.filter((o) => o.change).map((o) => o.change!.id))
  const cancelled = occurrences.filter((o) => o.state === 'cancelled').length
  const moved = new Set(occurrences.filter((o) => o.state === 'moved-away' || o.state === 'moved-here').map((o) => o.change!.id)).size
  const extras = occurrences.filter((o) => o.state === 'extra').length
  const onCount = occurrences.filter(isOn).length
  const summary = [
    `${onCount} ${onCount === 1 ? 'lesson' : 'lessons'}`,
    moved && `${moved} moved`,
    cancelled && `${cancelled} cancelled`,
    extras && `${extras} one-off`,
  ].filter(Boolean)

  // --- actions ---------------------------------------------------------------

  async function send(r: Reminder) {
    const how = await sendToReminders(r)
    if (how === 'cancelled') return
    if (how === 'failed') {
      setNotice("Couldn't open the share sheet or copy the text on this device.")
      return
    }
    m.updateReminder.mutate({ id: r.id, patch: { shared_at: new Date().toISOString() } })
    if (how === 'copied') setNotice('Copied. Paste it into a new reminder in Apple Reminders.')
  }

  const originalDate = (o: Occurrence) => o.change?.original_date ?? o.date

  /** A lesson as it stands, sent to Apple Reminders with its alert the night before at 9:27 PM. */
  const reminderOf = (o: Occurrence): Reminder => ({
    id: '',
    user_id: '',
    change_id: null,
    done: false,
    shared_at: null,
    created_at: '',
    ...lessonReminder(o, nameOf(o.studentId), places.get(o.studentId)),
  })
  const canRemind = (o: Occurrence) => isOn(o) && lessonEnd(o) > now.getTime()
  async function remindLesson(o: Occurrence) {
    const how = await sendToReminders(reminderOf(o))
    if (how === 'cancelled') return
    if (how === 'failed') {
      setNotice("Couldn't open the share sheet or copy the text on this device.")
      return
    }
    setRemindedKeys(markReminded(o.key))
    // Only the shortcut can set the alert; the share sheet and the clipboard carry the text alone.
    if (how !== 'shortcut') {
      const at = fmtDue(reminderOf(o).due_at)
      setNotice(`${how === 'copied' ? 'Copied. Paste it into a new reminder in Apple Reminders' : 'Sent to Reminders'} without its alert: set it for ${at}, or add the shortcut in Settings to have it set for you.`)
    }
  }

  async function saveMove(o: Occurrence, v: LessonTimeValues) {
    if (o.state === 'extra') {
      const done = await commit(m.change, {
        input: { slot_id: null, student_id: o.studentId, kind: 'extra', original_date: null, new_date: v.date, new_time: v.time, duration_min: v.duration, note: v.note },
        id: o.change!.id,
        studentName: nameOf(o.studentId),
        slot: null,
      })
      if (done) setToast(done.reminder)
      return
    }
    const slot = o.slot!
    const from = originalDate(o)
    // Moved back to its own day and time: that's just the regular lesson again (if it still has that week).
    if (v.date === from && v.time === slot.start_time && v.duration === slot.duration_min && inWindow(slot, from)) {
      if (o.change) await commit(m.undo, { id: o.change.id, slot_id: o.change.slot_id, original_date: o.change.original_date })
      return
    }
    const done = await commit(m.change, {
      input: {
        slot_id: slot.id,
        student_id: o.studentId,
        kind: 'moved',
        original_date: from,
        new_date: v.date,
        new_time: v.time,
        duration_min: v.duration === slot.duration_min ? null : v.duration,
        note: v.note,
      },
      studentName: nameOf(o.studentId),
      slot,
    })
    if (done) setToast(done.reminder)
    // Follow the lesson if it moved into another week.
    if (weekStart(v.date) !== start) setStart(weekStart(v.date))
  }

  async function saveCancel(o: Occurrence, note: string) {
    const done = await commit(m.change, {
      input: { slot_id: o.slot!.id, student_id: o.studentId, kind: 'cancelled', original_date: originalDate(o), new_date: null, new_time: null, duration_min: null, note },
      studentName: nameOf(o.studentId),
      slot: o.slot,
    })
    if (done) setToast(done.reminder)
  }

  async function saveExtra(v: LessonTimeValues) {
    const done = await commit(m.change, {
      input: { slot_id: null, student_id: v.studentId, kind: 'extra', original_date: null, new_date: v.date, new_time: v.time, duration_min: v.duration, note: v.note },
      studentName: nameOf(v.studentId),
      slot: null,
    })
    if (done) setToast(done.reminder)
    if (weekStart(v.date) !== start) setStart(weekStart(v.date))
  }

  /**
   * A copy of a lesson on another day, standing on its own: a one-off lesson
   * for that day, or a new regular weekly lesson. Nothing links it back to
   * the lesson it came from, so changing either leaves the other alone.
   */
  async function saveDuplicate(o: Occurrence, v: DuplicateValues) {
    if (v.repeat === 'weekly') {
      const weekday = weekdayOf(v.date)
      const from = weekStart(v.date) > weekStart(today) ? weekStart(v.date) : weekStart(today)
      const dates = slotDatesMissing.data === false ? { starts_on: firstWeek(weekday, v.time, from) } : {}
      await commit(m.addSlot, { id: newId(), student_id: o.studentId, weekday, start_time: v.time, duration_min: v.duration, created_at: new Date().toISOString(), ...dates })
    } else {
      const done = await commit(m.change, {
        input: { slot_id: null, student_id: o.studentId, kind: 'extra', original_date: null, new_date: v.date, new_time: v.time, duration_min: v.duration, note: '' },
        studentName: nameOf(o.studentId),
        slot: null,
      })
      if (done) setToast(done.reminder)
    }
    if (weekStart(v.date) !== start) setStart(weekStart(v.date))
  }

  // Not known yet whether the database has 0016 (no connection since this device last asked).
  const notChecked = "The app couldn't check the database yet (no connection?). Try again once you're online."
  const needsDates = `Changing or removing a regular lesson that has run needs one database update first (${SLOT_DATES_MIGRATION}, on this page), so its past weeks stay as they were.`

  /**
   * What a change to a regular lesson (v) or its removal (v null) does, worked out now by the rule
   * the server runs (lib/owed cutWeek, lib/reshape): from which week, whether it has had a lesson
   * before then (then it ends there and a new one starts, so the weeks before keep it as it was),
   * and what that does to what's set ahead: moved to the new day, or gone.
   */
  const planFor = (slot: ScheduleSlot, v: SlotValues | null) => {
    const at = new Date()
    const reminders0 = reminders.data
    const allSlots = slots.data ?? []
    const chs = changes.data ?? []
    const pays = paymentsQ.data
    const weeks = pastSchedule({ slots: allSlots, changes: chs, payments: pays ?? [], today: isoDate(at), remembered: memory.starts })
    const { cut, first } = cutWeek({ slot, next: v && { weekday: v.weekday, start_time: v.time }, past: weeks, now: at })
    const ran = !isPending(slot.id) && ranBefore({ slot, cut, past: weeks, changes: chs, payments: pays ?? [], now: at })
    // Given to a student who already has this very lesson: the first student's just ends. One of
    // theirs that starts later doesn't cover the weeks between: that's said, and not saved (twinLater).
    const same = (s: ScheduleSlot) =>
      v !== null && v.studentId !== slot.student_id && !hasEnded(s) && s.id !== slot.id && s.student_id === v.studentId && s.weekday === v.weekday && s.start_time === v.time && s.duration_min === v.duration
    // Where the first student's lesson ends (lib/reshape): the cut, or its own start if that's later.
    const end = slot.starts_on && slot.starts_on > cut ? slot.starts_on : cut
    const twin = allSlots.some((s) => same(s) && (!s.starts_on || s.starts_on <= end))
    const twinLater = twin ? undefined : allSlots.find((s) => same(s))
    const base = (id: string, reminders?: ReshapeVars['reminders']): ReshapeVars => ({
      slot: slot.id,
      cut,
      now: localNow(at),
      next:
        v && !twin
          ? { id, student_id: v.studentId, weekday: v.weekday, start_time: v.time, duration_min: v.duration, in_place: !ran, created_at: parseDate(cut).toISOString() }
          : null,
      ...(reminders ? { reminders } : {}),
    })
    let out: ReshapeState | null = null
    try {
      out = applyReshape({ slots: allSlots, changes: chs, payments: pays }, base('next'))
    } catch {
      out = null
    }
    const after = new Map((out?.changes ?? chs).map((c) => [c.id, c]))
    // Still to come: what's set ahead that the coach and the family would care about.
    const ahead = (c: ScheduleChange) =>
      c.kind === 'cancelled' ? (c.original_date ?? '') >= isoDate(at) : localDateTime(c.new_date!, c.new_time ?? slot.start_time).getTime() > at.getTime()
    const mine = chs.filter((c) => c.slot_id === slot.id && c.kind !== 'extra' && ahead(c))
    const gone = mine.filter((c) => !after.has(c.id))
    // What went over to the new lesson (its reminders say the new day or time), and what of it changed day.
    const followed = mine.flatMap((c) => {
      const to = after.get(c.id)
      return to && (to.slot_id !== c.slot_id || to.original_date !== c.original_date) ? [{ from: c, to }] : []
    })
    const moved = followed.filter((x) => x.to.original_date !== x.from.original_date)
    // The open reminders of what's set ahead, written again for where each change is now: on the new
    // lesson or on this one changed in place (the new time), or kept on this one as it ends ("Just this
    // lesson"). Only those whose words change (a new day or time is in the title): the alert time is set
    // afresh only then, since one that has already gone off would read as a change. A reminder made
    // offline is found by its change once it has synced (lib/queries), so where the change ends up goes along.
    const endsOn = out?.slots.find((s) => s.id === slot.id)?.ends_on ?? null
    const rewrites: NonNullable<ReshapeVars['reminders']> = out
      ? mine.flatMap((c) => {
          const to = after.get(c.id)
          if (!to || !to.slot_id || to.original_date === null) return []
          const where = { slot_id: to.slot_id, original_date: to.original_date }
          const on = to.slot_id === slot.id && endsOn ? { start_time: slot.start_time, ends_on: endsOn } : v ? { start_time: v.time } : null
          if (!on) return []
          return (reminders0 ?? []).flatMap((r) => {
            if (r.change_id !== c.id || r.done) return []
            const fresh = reminderFor(to, nameOf(to.student_id), on, at)
            const patch = { title: fresh.title, notes: fresh.notes, due_at: fresh.due_at }
            return patch.title === r.title && patch.notes === r.notes
              ? []
              : [{ id: r.id, patch, change: where }]
          })
        })
      : []
    const vars = (id: string) =>
      base(
        id,
        rewrites.length ? rewrites.map((r) => (r.change?.slot_id === 'next' ? { ...r, change: { ...r.change, slot_id: id } } : r)) : undefined,
      )
    const left = new Set((out?.payments ?? []).map((x) => x.id))
    const marksGone = out?.payments ? (pays ?? []).filter((x) => x.lesson_key.startsWith(`${slot.id}:`) && !left.has(x.id)) : []
    // The old regular lesson's last lesson before the cut, as the weeks show it.
    const last =
      [addDays(cut, -14), addDays(cut, -7)]
        .flatMap((w) => weeks.week(w))
        .filter((o) => o.slot?.id === slot.id && (o.state === 'regular' || o.state === 'moved-here'))
        .map((o) => o.date)
        .sort()
        .pop() ?? null
    return { cut, first, ran, twin, twinLater, vars, gone, moved, rewrites, marksGone, last }
  }
  type Plan = ReturnType<typeof planFor>

  /** A student's matching regular lesson that starts in a later week: the weeks before it would have no lesson. */
  const twinLaterText = (s: ScheduleSlot) =>
    `${shortName(nameOf(s.student_id))} already has ${weekdayName(s.weekday)}s at ${fmtTime(s.start_time)}, from ${fmtDay(addDays(s.starts_on!, (s.weekday + 6) % 7))}. Remove that one first, or pick another day or time.`

  /** The live regular lesson that took over from an ended one, for the same student. */
  const successorOf = (slot: ScheduleSlot): ScheduleSlot | undefined => {
    const all = slots.data ?? []
    let s: ScheduleSlot | undefined = slot
    for (let i = 0; s && hasEnded(s) && i < 20; i++) {
      const from: ScheduleSlot = s
      s = from.next_slot_id
        ? all.find((x) => x.id === from.next_slot_id)
        : all.find((x) => !hasEnded(x) && x.student_id === from.student_id && x.starts_on === from.ends_on)
    }
    return s && !hasEnded(s) && s.student_id === slot.student_id ? s : undefined
  }

  /** The Monday of the first week whose lesson on that day and time is still ahead: a new regular lesson starts there. */
  const firstWeek = (weekday: number, time: string, from = weekStart(isoDate(new Date()))) => {
    const at = new Date()
    for (let w = from; ; w = addDays(w, 7)) if (localDateTime(addDays(w, (weekday + 6) % 7), time).getTime() > at.getTime()) return w
  }

  async function removeSlot(slot: ScheduleSlot) {
    try {
      // Made offline by an earlier version and not sent yet: it has nothing to keep.
      if (isPending(slot.id)) {
        await commit(m.removeSlot, slot.id)
        return
      }
      if (!slots.data || !changes.data) throw new Error("The schedule hasn't finished loading. Try again in a moment.")
      const p = planFor(slot, null)
      if (slotDatesMissing.data !== false) {
        if (slotDatesMissing.data === undefined) throw new Error(notChecked)
        if (p.ran) throw new Error(needsDates)
        await commit(m.removeSlot, slot.id)
        return
      }
      // Ended, never deleted: what it had (taught, paid or owed) stays in its weeks, even what this
      // device doesn't know of; one that never had a lesson just has none to show.
      await commit(m.reshapeSlot, p.vars(newId()))
    } catch (e) {
      setNotice(`${reshapeErrorText(e)} The regular lesson wasn't removed.`)
    }
  }

  async function saveSlot(v: SlotValues) {
    const input = { student_id: v.studentId, weekday: v.weekday, start_time: v.time, duration_min: v.duration }
    const slot = slotEdit?.slot
    if (!slot) {
      // From its first lesson still ahead (never one already over today, which would show as owed).
      const dates = slotDatesMissing.data === false ? { starts_on: firstWeek(v.weekday, v.time) } : {}
      await commit(m.addSlot, { ...input, id: newId(), created_at: new Date().toISOString(), ...dates })
      return
    }
    if (hasEnded(slot)) throw new Error('This regular lesson has ended, so it stays as it was. Add a new one for the weeks to come.')
    if (v.studentId === slot.student_id && v.weekday === slot.weekday && v.time === slot.start_time && v.duration === slot.duration_min) return
    // Made offline by an earlier version and not sent yet: it has no past.
    if (isPending(slot.id)) {
      await commit(m.updateSlot, { id: slot.id, patch: input })
      return
    }
    if (!slots.data || !changes.data) throw new Error("The schedule hasn't finished loading. Try again in a moment.")
    const p = planFor(slot, v)
    if (slotDatesMissing.data !== false) {
      // Before 0016 only one that hasn't run can change, as it is.
      if (slotDatesMissing.data === undefined) throw new Error(notChecked)
      if (p.ran) throw new Error(needsDates)
      await commit(m.updateSlot, { id: slot.id, patch: input })
      return
    }
    if (p.twinLater) throw new Error(twinLaterText(p.twinLater))
    try {
      await commit(m.reshapeSlot, p.vars(newId()))
    } catch (e) {
      throw new Error(reshapeErrorText(e))
    }
  }

  const moveInitial = (o: Occurrence): LessonTimeValues => ({
    studentId: o.studentId,
    date: o.change?.new_date ?? o.date,
    // The lesson's own time and length (a lesson kept as it was has its old ones).
    time: o.change?.new_time ?? o.time,
    duration: o.change?.duration_min ?? o.duration,
    note: o.change?.note ?? '',
  })

  /** The right-click / long-press menu: this week's changes, as the lesson's state allows. */
  const quickItems = (o: Occurrence): ActionItem[] => {
    const details: ActionItem = { label: 'Details, address and codes', icon: <MapPin />, onSelect: () => setOpened(o) }
    const address = places.get(o.studentId)?.address
    const travel: ActionItem[] = address
      ? [
          { label: 'Copy the address', icon: <Copy />, onSelect: () => void copyText(address).then((ok) => ok && setNotice(`Copied: ${address}`)) },
          { label: 'Transit route and ETA', icon: <Train />, onSelect: () => window.open(directionsUrl(address, 'transit'), '_blank', 'noopener') },
        ]
      : []
    const state = payState(o)
    const paidItem: ActionItem[] = state
      ? [{ label: state === 'paid' ? 'Mark as not paid' : 'Mark as paid', icon: <Check />, onSelect: () => togglePaid(o) }]
      : []
    const copy: ActionItem[] = isOn(o) ? [{ label: 'Duplicate…', icon: <Plus />, onSelect: () => setDuplicating(o) }] : []
    const remind: ActionItem[] = canRemind(o)
      ? [{ label: `Add to Reminders (alert ${fmtDue(reminderOf(o).due_at)})`, icon: <Bell />, onSelect: () => void remindLesson(o) }]
      : []
    return [...paidItem, ...lessonItems(o), ...remind, ...copy, ...travel, details]
  }
  const lessonItems = (o: Occurrence): ActionItem[] => {
    switch (o.state) {
      case 'regular':
        return [
          { label: "Reschedule this week's lesson", icon: <Calendar />, onSelect: () => setMoving(o) },
          { label: "Cancel this week's lesson", icon: <Close />, danger: true, onSelect: () => setCancelling(o) },
        ]
      case 'cancelled':
        return [
          { label: "It's back on: undo the cancellation", icon: <Refresh />, onSelect: () => setUndoing(o) },
          { label: 'Reschedule it instead', icon: <Calendar />, onSelect: () => setMoving(o) },
        ]
      case 'moved-away':
      case 'moved-here':
        return [
          { label: 'Change the new day or time', icon: <Calendar />, onSelect: () => setMoving(o) },
          { label: 'Undo: back to the regular time', icon: <Refresh />, onSelect: () => setUndoing(o) },
          { label: 'Cancel it altogether', icon: <Close />, danger: true, onSelect: () => setCancelling(o) },
        ]
      case 'extra':
        return [
          { label: 'Change the day or time', icon: <Calendar />, onSelect: () => setMoving(o) },
          { label: 'Remove this one-off lesson', icon: <Trash />, danger: true, onSelect: () => setUndoing(o) },
        ]
    }
  }

  const openSlot = (slot: ScheduleSlot | null, preset?: Partial<SlotValues>) =>
    setSlotEdit({
      slot,
      initial: slot
        ? { studentId: slot.student_id, weekday: slot.weekday, time: slot.start_time, duration: slot.duration_min }
        : { studentId: roster[0]?.id ?? '', weekday: 2, time: '16:00', duration: 60, ...preset },
    })

  // A lesson moved from a day after its regular lesson ended (pulled forward, already taught) has no day to go back to.
  const noWayBack = Boolean(undoing?.slot && undoing.change?.original_date && !inWindow(undoing.slot, undoing.change.original_date))
  // The regular lessons as they are now: an ended one is history, shown only in its weeks.
  const slotList = (slots.data ?? []).filter((s) => students.has(s.student_id) && !hasEnded(s))
  // Any at all, ended ones too: their weeks still have lessons (the week, the ledger, Owed).
  const anySlots = (slots.data ?? []).some((s) => students.has(s.student_id))

  // What the lessons come to, for the ledger and each lesson's fee.
  const rates = new Map((placesQ.data ?? []).map((p) => [p.student_id, p.hourly_rate ?? null]))
  const hasRates = [...rates.values()].some((r) => r != null)
  // This week's ledger is this month's; any other week goes to the month holding most of it.
  const month = start === weekStart(today) ? today.slice(0, 7) : monthOfWeek(start)
  const payments = new Map((paymentsQ.data ?? []).map((p) => [p.lesson_key, p.amount]))
  const payRow = new Map((paymentsQ.data ?? []).map((p) => [p.lesson_key, p]))
  /** A tick taken away: its own row, whose it is, and when it was tapped (lib/queries). */
  const untick = (key: string) => {
    const p = payRow.get(key)
    pay.unpaid.mutate({ lesson_key: key, id: p?.id, student_id: p?.student_id, at: new Date().toISOString() })
  }
  const paidOn = new Map((paymentsQ.data ?? []).map((p) => [p.lesson_key, p.paid_on]))
  // The ledger's owed figures count the same lessons as the Owed card; the month keeps private folders out, as the week does.
  const weekTally = tally(occurrences, rates, now, payments, owed?.keys)
  const monthTally = tally(
    monthOccurrences(month, slots.data ?? [], changes.data ?? [], past.week).filter((o) => students.has(o.studentId)),
    rates,
    now,
    payments,
    owed?.keys,
  )
  // Only once the paid marks are here: a tick before then would be the only mark the device knows of.
  const canMarkPaid = showEarnings && paymentsMissing.data === false && paymentsQ.data !== undefined
  /** 'paid', 'due' (taught, not paid), 'open' (still to come), or null when there's nothing to mark. */
  const payState = (o: Occurrence): 'paid' | 'due' | 'open' | null => {
    const key = payKey(o)
    // A lesson made offline still has a stand-in key until it syncs: a mark under it would be lost.
    if (!canMarkPaid || !key || !payable(o) || key.includes('pending-')) return null
    if (payments.has(key)) return 'paid'
    if (lessonEnd(o) > now.getTime()) return 'open'
    // Over and not paid: amber when it counts as owed (from where counting starts).
    return !owed || owed.keys.has(key) ? 'due' : 'open'
  }
  const togglePaid = (o: Occurrence) => {
    const key = payKey(o)
    if (!key) return
    if (payments.has(key)) untick(key)
    else pay.paid.mutate({ student_id: o.studentId, lesson_key: key, lesson_date: o.date, amount: lessonFee(o, rates.get(o.studentId)), paid_on: todayIso() })
  }
  /** One owed lesson marked paid (or, ticked by mistake, back to owed). */
  const toggleOwed = (l: OwedLesson) => {
    if (payments.has(l.key)) {
      untick(l.key)
      return
    }
    setTicked((t) => new Map(t).set(l.key, l))
    pay.paid.mutate({ student_id: l.o.studentId, lesson_key: l.key, lesson_date: l.o.date, amount: l.fee, paid_on: todayIso() })
  }
  const hideEarnings = () => {
    setOwedOpen(false)
    setShowEarnings(false)
    setNotice('Earnings are hidden on this device. Settings → Schedule shows them again.')
  }
  const openOwed = () => {
    setNow(new Date())
    setTicked(new Map())
    setOwedOpen(true)
    // Marks made on another device since: read them again (not while marks of this one are still going out).
    if (qc.isMutating({ mutationKey: ['payments'] }) === 0) void qc.invalidateQueries({ queryKey: keys.payments })
  }
  // The list: what's owed now, plus the lessons ticked while it's open, in the same order, so a row stays where it was when ticked.
  const owedRows = owed
    ? [...owed.lessons, ...[...ticked.values()].filter((l) => !owed.keys.has(l.key) && payments.has(l.key))].sort(
        (x, y) => x.o.date.localeCompare(y.o.date) || x.o.time.localeCompare(y.o.time),
      )
    : []
  // What's still owed on the regular lesson about to be removed.
  const owedOnRemoved = deletingSlot && owed ? owed.lessons.filter((l) => l.o.slot?.id === deletingSlot.id) : []
  const owedOnRemovedAmount = owedOnRemoved.reduce((t, l) => t + (l.fee ?? 0), 0)
  /** The rest a change or a removal does: what's set ahead moves or goes, paid ticks with it. */
  const consequences = (p: Plan, was: string): string[] => {
    const out: string[] = []
    const what = (c: ScheduleChange) => `${c.kind === 'cancelled' ? 'cancellation' : 'move'} of ${fmtDay(c.original_date!)}`
    if (p.moved.length) out.push(`Set ahead, the ${p.moved.map((x) => `${what(x.from)} moves to ${fmtDay(x.to.original_date!)}`).join(', the ')}.`)
    if (p.rewrites.length) out.push(`${p.rewrites.length === 1 ? 'The reminder for what’s set ahead is' : 'The reminders for what’s set ahead are'} updated to match.`)
    if (p.gone.length === 1) out.push(`The ${what(p.gone[0])} is removed, with its reminder.`)
    else if (p.gone.length > 1) out.push(`${p.gone.length} cancellations and moves set for later weeks are removed, with their reminders.`)
    const rewritten = new Set(p.rewrites.map((r) => r.id))
    const sent = [
      ...(reminders.data ?? []).filter((r) => rewritten.has(r.id) && r.shared_at),
      ...p.gone.flatMap((c) => (reminders.data ?? []).filter((r) => r.change_id === c.id && r.shared_at && !r.done)),
    ]
    if (sent.length) out.push(`If you sent ${sent.length === 1 ? 'its reminder' : 'those reminders'} to Apple Reminders, change ${sent.length === 1 ? 'it' : 'them'} there too.`)
    if (showEarnings && p.marksGone.length)
      out.push(
        `${was} had paid ahead for ${p.marksGone.map((x) => fmtDay(x.lesson_date)).join(', ')}: ${p.marksGone.length === 1 ? 'that tick is' : 'those ticks are'} removed, so settle it with the family.`,
      )
    return out
  }

  /** What changing a regular lesson does, said under the form as it's filled in. */
  const slotNote = (slot: ScheduleSlot, v: SlotValues): string | null => {
    if (isPending(slot.id) || hasEnded(slot) || !changes.data || !slots.data) return null
    const newStudent = v.studentId !== slot.student_id
    const newDay = v.weekday !== slot.weekday
    if (!newStudent && !newDay && v.time === slot.start_time && v.duration === slot.duration_min) return null
    const p = planFor(slot, v)
    if (p.ran && slotDatesMissing.data !== false) return slotDatesMissing.data === undefined ? notChecked : needsDates
    const was = shortName(nameOf(slot.student_id))
    const now = shortName(nameOf(v.studentId))
    const first = fmtDay(p.first ?? p.cut)
    const upTo = p.last ? `up to ${fmtDay(p.last)}` : 'up to now'
    const span = (time: string, mins: number) => `${fmtTime(time)} – ${fmtTime(addMinutes(time, mins))}`
    let lead: string
    if (p.twinLater) return twinLaterText(p.twinLater)
    if (newStudent) {
      if (p.twin)
        lead = `${now} already has ${weekdayName(v.weekday)}s at ${fmtTime(v.time)}, so this just ends ${was}'s${p.last ? `: the last one ${p.last < today ? 'was' : 'is'} ${fmtDay(p.last)}` : ''}.`
      else if (!p.ran) lead = `It's ${now}'s regular lesson from ${first}.`
      else lead = `From ${first} this is ${now}'s lesson. ${was}'s lessons ${upTo} stay ${was}'s, paid or owed.`
    } else if (!p.ran) lead = `The first lesson like this is ${first}.`
    else if (newDay)
      lead = `Lessons ${upTo} stay on ${weekdayName(slot.weekday)}s at ${fmtTime(slot.start_time)}; from ${first} it's ${weekdayName(v.weekday)}s at ${fmtTime(v.time)}.`
    else lead = `Lessons ${upTo} stay at ${span(slot.start_time, slot.duration_min)}; ${span(v.time, v.duration)} starts ${first}.`
    return [lead, ...consequences(p, was)].join(' ')
  }

  /** What removing a regular lesson does, for the dialog that asks. */
  const removalNote = (slot: ScheduleSlot): string => {
    const who = `${nameOf(slot.student_id)} on ${weekdayName(slot.weekday)}s at ${fmtTime(slot.start_time)}`
    if (!changes.data || !slots.data) return `${who} stops repeating.`
    const p = planFor(slot, null)
    if (p.ran && slotDatesMissing.data !== false) return slotDatesMissing.data === undefined ? notChecked : needsDates
    const was = shortName(nameOf(slot.student_id))
    if (!p.ran) return [`${who} is removed. It hasn't had a lesson yet.`, ...consequences(p, was)].join(' ')
    const lead = p.last ? `${who} stops: the last lesson ${p.last < today ? 'was' : 'is'} ${fmtDay(p.last)}.` : `${who} stops repeating.`
    const owes =
      showEarnings && owedOnRemoved.length > 0
        ? `${was} still owes ${owedOnRemovedAmount > 0 ? `${fmtMoney(owedOnRemovedAmount)} for ` : 'for '}${owedOnRemoved.length} lesson${owedOnRemoved.length === 1 ? '' : 's'}: ${owedOnRemoved.length === 1 ? 'it stays' : 'they stay'} on Owed until marked paid.`
        : ''
    // A lesson moved from before the end to after it still happens.
    const later = changes.data.filter((c) => c.slot_id === slot.id && c.kind === 'moved' && c.original_date && c.original_date < p.cut && c.new_date && c.new_date >= p.cut)
    const makeUp = later.length
      ? `The lesson moved to ${later.map((c) => fmtDay(c.new_date!)).join(', ')} still happens; cancel it in its week if it's off.`
      : ''
    return [lead, 'The lessons up to then stay as they were.', owes, ...consequences(p, was), makeUp].filter(Boolean).join(' ')
  }
  const missingMoney = [rateMissing.data && { file: RATE_MIGRATION, sql: rateSql }, paymentsMissing.data && { file: PAYMENTS_MIGRATION, sql: paymentsSql }].filter(
    (x): x is { file: string; sql: string } => Boolean(x),
  )
  const loadError = slots.error ?? changes.error

  return (
    <Page
      back="/"
      title="Schedule"
      width="wide"
      actions={
        <>
          {/* Straight to the addresses and door codes, at the bottom of a long page on a phone. */}
          <IconButton
            label="Addresses and codes"
            onClick={() => {
              const codes = document.getElementById('codes')
              codes?.scrollIntoView({ behavior: 'smooth', block: 'start' })
              // Focus goes there too, for VoiceOver and the keyboard.
              codes?.focus({ preventScroll: true })
            }}
          >
            <Key />
          </IconButton>
          <IconButton label="Add a lesson or place" onClick={() => setAdding(true)}>
            <Plus />
          </IconButton>
        </>
      }
    >
      {notice && (
        <div role="status" className="mb-4 flex items-start gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-[14px] text-ink-2">
          <p className="flex-1">{notice}</p>
          <button onClick={() => setNotice(null)} className="shrink-0 font-semibold underline underline-offset-2">
            OK
          </button>
        </div>
      )}
      {loadError && (
        <div role="alert" className="mb-4 rounded-xl border border-warn/40 bg-warn-soft px-4 py-3 text-[14px] text-warn">
          The schedule couldn't be loaded ({loadError instanceof Error ? loadError.message : 'unknown error'}). Pull down to try again.
        </div>
      )}

      <RemindersCard
        reminders={reminders.data ?? []}
        students={students}
        onSend={send}
        onDone={(r, done) => m.updateReminder.mutate({ id: r.id, patch: { done } })}
        onDelete={(r) => m.removeReminder.mutate(r.id)}
      />

      {/* What's owed, this week's and earlier weeks': a tap shows who and when. */}
      {owed && (anySlots || owed.lessons.length > 0) && <OwedCard owed={owed} onOpen={openOwed} onHide={hideEarnings} />}

      {/* The week */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="mr-auto min-w-0">
          <h2 className="text-[20px] font-bold text-on-bg">{weekLabel(start, today)}</h2>
          <p className="text-[14px] text-on-bg-2">
            {fmtWeekRange(start)}
            {anySlots && ` · ${summary.join(' · ')}`}
          </p>
        </div>
        {start !== weekStart(today) && (
          <Button size="sm" variant="secondary" onClick={() => setStart(weekStart(today))}>
            This week
          </Button>
        )}
        <div className="flex rounded-xl border border-line-strong bg-surface">
          <IconButton label="Previous week" onClick={() => setStart(addDays(start, -7))}>
            <ChevronLeft />
          </IconButton>
          <IconButton label="Next week" onClick={() => setStart(addDays(start, 7))}>
            <ChevronRight />
          </IconButton>
        </div>
      </div>

      {!anySlots && weekChanges.size === 0 ? (
        <EmptyState
          title="No regular lessons yet"
          body="Add each student's usual day and time once. Every week then fills itself in, and cancellations and moves change just that week."
          action={
            <Button variant="primary" icon={<Plus size={18} />} onClick={() => openSlot(null)} disabled={roster.length === 0}>
              Add a regular lesson
            </Button>
          }
        />
      ) : (
        <WeekView
          start={start}
          occurrences={occurrences}
          students={students}
          places={places}
          today={today}
          fees={showEarnings ? new Map(occurrences.map((o) => [o.key, lessonFee(o, rates.get(o.studentId))])) : undefined}
          paid={canMarkPaid ? new Map(occurrences.map((o) => [o.key, payState(o)])) : undefined}
          onOpen={(o) => {
            setNow(new Date())
            setOpened(o)
          }}
          onMenu={(o) => {
            setNow(new Date())
            setQuick(o)
          }}
          onAdd={setAddingExtra}
        />
      )}

      {showEarnings && (anySlots || weekChanges.size > 0) && (
        <LedgerCard
          week={weekTally}
          month={monthTally}
          weekTitle={weekLabel(start, today)}
          monthTitle={fmtMonth(month, today)}
          students={students}
          notice={
            missingMoney.length > 0 ? (
              <div className="rounded-xl bg-warn-soft px-3.5 py-3 text-[14px] text-warn">
                <p className="font-semibold">
                  {missingMoney.length === 1 ? 'One more database update' : 'Two more database updates'} for rates and paid lessons.
                </p>
                <p className="mt-1">
                  In Supabase → SQL Editor, paste {missingMoney.map((x) => x.file).join(' and ')} and Run, once. The button copies
                  {missingMoney.length === 1 ? ' it' : ' both'}.
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={async () => {
                      await copyText(missingMoney.map((x) => x.sql).join('\n\n'))
                      setRateCopied(true)
                    }}
                  >
                    {rateCopied ? 'Copied' : 'Copy the SQL'}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      void rateMissing.refetch()
                      void paymentsMissing.refetch()
                    }}
                  >
                    I've run it, check again
                  </Button>
                </div>
              </div>
            ) : !hasRates ? (
              <p className="text-[14px] text-ink-2">
                Add each student's hourly rate (the <span className="font-semibold">+ Rate</span> tag on their card below) to see what every lesson,
                the week and the month come to.
              </p>
            ) : undefined
          }
          onSetRate={(id) => setPlaceFor(students.get(id) ?? null)}
          onHide={hideEarnings}
          onOwed={owed ? openOwed : undefined}
        />
      )}

      {/* The regular week */}
      <div className="mt-10 mb-2 flex items-center justify-between gap-2">
        <SectionLabel tone="page" className="mb-0">
          Regular week
        </SectionLabel>
        <Button size="sm" variant="soft" icon={<Plus size={15} />} onClick={() => openSlot(null)} disabled={roster.length === 0}>
          Regular lesson
        </Button>
      </div>
      {slotDatesMissing.data && (
        <div className="mb-3">
          <MigrationNotice
            file={SLOT_DATES_MIGRATION}
            sql={slotDatesSql}
            adds="a first and last week for each regular lesson, so changing or removing one that has run keeps its past weeks as they were"
            onCheck={() => void slotDatesMissing.refetch()}
          />
        </div>
      )}
      <Card className="divide-y divide-line px-4">
        {slotList.length === 0 ? (
          <p className="py-4 text-[14px] text-ink-3">Nothing yet. A regular lesson repeats every week on its day.</p>
        ) : (
          WEEKDAYS.filter((d) => slotList.some((s) => s.weekday === d.value)).map((d) => (
            <div key={d.value} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
              <p className="w-28 shrink-0 text-[14px] font-bold text-ink">{d.long}</p>
              <div className="flex flex-wrap gap-2">
                {slotList
                  .filter((s) => s.weekday === d.value)
                  .map((s) => {
                    const st = students.get(s.student_id)!
                    const first = s.starts_on ? addDays(s.starts_on, (s.weekday + 6) % 7) : null
                    // The one it took over from still has a lesson to come (this week's).
                    const before = s.starts_on ? (slots.data ?? []).find((x) => x.next_slot_id === s.id && x.student_id === s.student_id) : undefined
                    const beforeLast = before?.ends_on ? lastOwn(before) : null
                    return (
                      <button
                        key={s.id}
                        onClick={() => openSlot(s)}
                        className="flex min-h-10 flex-wrap items-center gap-x-2 rounded-full border border-line-strong bg-surface-2 px-3.5 py-1.5 text-[14px] transition active:scale-95"
                      >
                        <span className="block h-3 w-3 rounded-full ring-1 ring-black/10" style={{ background: st.color }} />
                        <span className="font-semibold text-ink">{shortName(st.name)}</span>
                        <span className="text-ink-2 tabular-nums">
                          {fmtTime(s.start_time)} – {fmtTime(addMinutes(s.start_time, s.duration_min))}
                        </span>
                        {first && first > today && (
                          <span className="text-[12.5px] text-ink-3">
                            from {fmtDay(first)}
                            {before && beforeLast && beforeLast >= today && ` · ${weekdayName(before.weekday)}s until ${fmtDay(beforeLast)}`}
                          </span>
                        )}
                      </button>
                    )
                  })}
              </div>
            </div>
          ))
        )}
      </Card>

      {/* Where, and the codes to get in: places of their own first (a venue's code has no other way in), then each student's. */}
      <section id="codes" tabIndex={-1} aria-label="Addresses and door codes" className="mt-10 scroll-mt-28 outline-none">
        <SectionLabel tone="page">Addresses and door codes</SectionLabel>
        <div className="mb-6">
          {venuesMissing.data ? (
            <MigrationNotice
              file={VENUES_MIGRATION}
              sql={venuesSql}
              adds="codes that aren't a student's (a café bathroom, a school office)"
              onCheck={() => void venuesMissing.refetch()}
            />
          ) : venuesMissing.data === false ? (
            <OtherPlacesSection
              venues={venuesQ.data ?? []}
              loading={venuesQ.isPending}
              error={Boolean(venuesQ.error) && !venuesQ.data}
              onRetry={() => void venuesQ.refetch()}
              onAdd={() => setVenueEdit({ id: newId(), venue: null })}
              onEdit={(v) => setVenueEdit({ id: v.id, venue: v })}
            />
          ) : null}
        </div>
        {codesMissing.data && (
          <div className="mb-4">
            <MigrationNotice
              file={CODES_MIGRATION}
              sql={codesSql}
              adds="more venue and bathroom codes, and the covered dots on positions"
              onCheck={() => void codesMissing.refetch()}
            />
          </div>
        )}
        {roster.length === 0 ? (
          <EmptyState tone="page" title="No students yet" body="Each student's address and codes show here once you add them on the Students page." />
        ) : (
          <PlacesSection students={roster} places={places} showRates={showEarnings && rateMissing.data === false} onEdit={setPlaceFor} />
        )}
      </section>

      {/* Sheets and dialogs */}
      <LessonSheet
        occurrence={opened}
        student={opened ? students.get(opened.studentId) : undefined}
        place={opened ? places.get(opened.studentId) : undefined}
        rate={showEarnings && opened ? rates.get(opened.studentId) : undefined}
        paid={opened ? payState(opened) : null}
        paidOn={opened ? (paidOn.get(payKey(opened) ?? '') ?? null) : null}
        onTogglePaid={() => opened && togglePaid(opened)}
        onClose={() => setOpened(null)}
        actions={{
          onMove: () => setMoving(opened),
          onCancel: () => setCancelling(opened),
          onUndo: () => setUndoing(opened),
          onRemoveExtra: () => setUndoing(opened),
          onEditPlace: () => opened && setPlaceFor(students.get(opened.studentId) ?? null),
          onOpenFolder: () => opened && navigate(`/students/${opened.studentId}`),
          // An ended regular lesson stays as it was: its successor, if it has one, is the one to change.
          onEditSlot: () => {
            const slot = opened?.slot
            if (!slot) return
            if (!hasEnded(slot)) return openSlot(slot)
            const next = successorOf(slot)
            if (next) openSlot(next)
            else setNotice(`This regular lesson ended after the week of ${fmtDay(addDays(slot.ends_on!, -7))}, so it stays as it was. Add a new one for the weeks to come.`)
          },
          onRemind: opened && canRemind(opened) ? () => void remindLesson(opened) : undefined,
        }}
        remindAt={opened && canRemind(opened) ? fmtDue(reminderOf(opened).due_at) : undefined}
        reminded={opened ? remindedKeys.has(opened.key) : false}
      />

      <LessonTimeModal
        open={Boolean(moving)}
        title={moving ? `${moving.state === 'extra' ? 'Move' : 'Reschedule'} ${shortName(nameOf(moving.studentId))}'s lesson` : ''}
        intro={
          moving?.slot ? (
            moving.slot.ends_on ? (
              <>
                Just this lesson. The {weekdayName(moving.slot.weekday)} {fmtTime(moving.slot.start_time)} lessons end after{' '}
                {fmtDay(lastOwn(moving.slot))}. A reminder is written.
              </>
            ) : (
              <>
                This week only. The regular {weekdayName(moving.slot.weekday)} {fmtTime(moving.slot.start_time)} lesson stays as it is, and a
                reminder is written.
              </>
            )
          ) : (
            'A reminder is written for the new time.'
          )
        }
        submitLabel={moving?.state === 'extra' ? 'Save' : 'Move the lesson'}
        weekStart={start}
        initial={moving ? moveInitial(moving) : { studentId: '', date: start, time: '16:00', duration: 60, note: '' }}
        onClose={() => setMoving(null)}
        onSubmit={(v) => saveMove(moving!, v)}
      />

      <CancelModal
        open={Boolean(cancelling)}
        title={cancelling ? `Cancel ${shortName(nameOf(cancelling.studentId))}'s lesson on ${fmtDay(cancelling.change?.original_date ?? cancelling.date)}?` : ''}
        body={
          cancelling?.slot
            ? cancelling.slot.ends_on
              ? `Just this lesson. The ${weekdayName(cancelling.slot.weekday)} ${fmtTime(cancelling.slot.start_time)} lessons end after ${fmtDay(lastOwn(cancelling.slot))}. A reminder is written.`
              : `Just this week. The regular ${weekdayName(cancelling.slot.weekday)} ${fmtTime(cancelling.slot.start_time)} lesson carries on after it, and a reminder is written.`
            : undefined
        }
        onClose={() => setCancelling(null)}
        onSubmit={(note) => saveCancel(cancelling!, note)}
      />

      <LessonTimeModal
        open={addingExtra !== null}
        title="Extra lesson"
        submitLabel="Add the lesson"
        weekStart={start}
        initial={{ studentId: roster[0]?.id ?? '', date: addingExtra ?? start, time: '16:00', duration: 60, note: '' }}
        students={roster}
        notePlaceholder="Make-up for last week…"
        onClose={() => setAddingExtra(null)}
        onSubmit={saveExtra}
      />

      <DuplicateModal
        source={duplicating}
        studentName={duplicating ? nameOf(duplicating.studentId) : ''}
        occurrences={occurrences}
        names={new Map(roster.map((s) => [s.id, s.name]))}
        onClose={() => setDuplicating(null)}
        onSubmit={(v) => saveDuplicate(duplicating!, v)}
      />

      <SlotModal
        open={Boolean(slotEdit)}
        title={slotEdit?.slot ? 'Regular lesson' : 'New regular lesson'}
        initial={slotEdit?.initial ?? { studentId: '', weekday: 2, time: '16:00', duration: 60 }}
        students={roster}
        onClose={() => setSlotEdit(null)}
        onSubmit={saveSlot}
        onDelete={slotEdit?.slot ? () => setDeletingSlot(slotEdit.slot) : undefined}
        noteFor={(v) => (slotEdit?.slot ? slotNote(slotEdit.slot, v) : null)}
      />

      <ConfirmDialog
        open={Boolean(deletingSlot)}
        title="Remove this regular lesson?"
        body={deletingSlot ? removalNote(deletingSlot) : undefined}
        confirmLabel="Remove"
        onConfirm={() => removeSlot(deletingSlot!)}
        onClose={() => setDeletingSlot(null)}
      />

      <ConfirmDialog
        open={Boolean(undoing) && noWayBack}
        title="This lesson can't go back"
        body={
          undoing?.slot?.ends_on
            ? `Its regular lesson ended after ${fmtDay(lastOwn(undoing.slot))}, so there's no regular day to put it back to. To call it off, cancel it instead.`
            : undefined
        }
        confirmLabel="OK"
        onConfirm={() => undefined}
        onClose={() => setUndoing(null)}
      />

      <ConfirmDialog
        open={Boolean(undoing) && !noWayBack}
        title={undoing?.state === 'extra' ? 'Remove this one-off lesson?' : 'Put the lesson back to its regular time?'}
        body={
          undoing
            ? `${undoing.state === 'extra' ? '' : `${shortName(nameOf(undoing.studentId))} is back on ${fmtDay(undoing.change?.original_date ?? undoing.date)} at ${fmtTime(undoing.slot?.start_time ?? undoing.time)}. `}Its reminder is removed here; if you sent it to Apple Reminders, delete it there too.`
            : undefined
        }
        confirmLabel={undoing?.state === 'extra' ? 'Remove' : 'Put it back'}
        danger={undoing?.state === 'extra'}
        onConfirm={() => commit(m.undo, { id: undoing!.change!.id, slot_id: undoing!.change!.slot_id, original_date: undoing!.change!.original_date }).then(() => undefined)}
        onClose={() => setUndoing(null)}
      />

      <ActionSheet
        open={Boolean(quick)}
        onClose={() => setQuick(null)}
        title={quick ? `${shortName(nameOf(quick.studentId))} · ${fmtDay(quick.date)}, ${fmtTime(quick.time)}` : undefined}
        items={quick ? quickItems(quick) : []}
      />

      <ActionSheet
        open={adding}
        onClose={() => setAdding(false)}
        title="Add"
        items={[
          { label: 'One-off lesson (a make-up, an extra)', icon: <Calendar />, onSelect: () => setAddingExtra(start <= today && today <= addDays(start, 6) ? today : start) },
          { label: 'Regular weekly lesson', icon: <Plus />, onSelect: () => openSlot(null) },
          ...(venuesMissing.data === false
            ? [{ label: 'A place and its codes (not a student)', icon: <Key />, onSelect: () => setVenueEdit({ id: newId(), venue: null }) }]
            : []),
        ]}
      />

      <PlaceModal
        student={placeFor}
        place={placeFor ? places.get(placeFor.id) : null}
        rate={!showEarnings ? 'off' : rateMissing.data === false ? 'on' : 'pending'}
        codes={codesMissing.data === false}
        onClose={() => setPlaceFor(null)}
        onSave={(patch) => commit(m.savePlace, { studentId: placeFor!.id, patch }).then(() => undefined)}
      />

      <VenueModal
        open={Boolean(venueEdit)}
        venue={venueEdit?.venue ?? null}
        onClose={() => setVenueEdit(null)}
        onSave={async (name, patch) => {
          const fields = {
            name,
            address: patch.address ?? '',
            door_code: patch.door_code ?? '',
            bathroom_code: patch.bathroom_code ?? '',
            bathroom_note: patch.bathroom_note ?? '',
            extra_codes: patch.extra_codes ?? [],
            notes: patch.notes ?? '',
          }
          const was = venueEdit!.venue
          if (!was) {
            await commit(vm.save, { id: venueEdit!.id, ...fields })
            return
          }
          // Only what changed, so an older copy on another device can't put back what was changed there.
          const changed = Object.fromEntries(
            Object.entries(fields).filter(([k, x]) => JSON.stringify(x) !== JSON.stringify(was[k as keyof typeof fields])),
          ) as Partial<typeof fields>
          if (Object.keys(changed).length > 0) await commit(vm.update, { id: was.id, patch: changed })
        }}
        onDelete={() => venueEdit?.venue && setDeletingVenue(venueEdit.venue)}
      />

      <ConfirmDialog
        open={Boolean(deletingVenue)}
        title={`Delete ${deletingVenue?.name || 'this place'}?`}
        body="Its address and codes are removed on every device. No student is affected."
        confirmLabel="Delete"
        onConfirm={() => commit(vm.remove, deletingVenue!.id).then(() => undefined)}
        onClose={() => setDeletingVenue(null)}
      />

      <OwedSheet
        groups={owedOpen && canShowOwed ? groupOwed(owedRows) : null}
        total={owed?.total ?? 0}
        unpriced={owed?.unpriced ?? 0}
        since={owed?.since ?? today}
        sinceWhy={owed?.sinceWhy ?? 'added'}
        students={students}
        isPaid={(key) => payments.has(key)}
        onToggle={toggleOwed}
        onMarkAll={(lessons) => lessons.forEach((l) => !payments.has(l.key) && toggleOwed(l))}
        onSetRate={(id) => {
          setOwedOpen(false)
          setPlaceFor(students.get(id) ?? null)
        }}
        onClose={() => setOwedOpen(false)}
      />

      <ReminderToast reminder={toast} onSend={send} onClose={() => setToast(null)} />
    </Page>
  )
}

// Which lessons were sent to Apple Reminders from this device, by lesson key.
const REMINDED_KEY = 'lesson-reminders-sent'
function loadReminded(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(REMINDED_KEY) ?? '[]') as string[])
  } catch {
    return new Set()
  }
}
function markReminded(key: string): Set<string> {
  const next = loadReminded()
  next.add(key)
  try {
    // The last 200 are plenty; old weeks drop off.
    localStorage.setItem(REMINDED_KEY, JSON.stringify([...next].slice(-200)))
  } catch {
    // private window or storage off: the button just won't remember
  }
  return next
}
