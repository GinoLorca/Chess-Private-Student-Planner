import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { onlineManager, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import scheduleSql from '../../supabase/migrations/0009_schedule.sql?raw'
import rateSql from '../../supabase/migrations/0010_student_rate.sql?raw'
import paymentsSql from '../../supabase/migrations/0011_lesson_payments.sql?raw'
import codesSql from '../../supabase/migrations/0012_codes_and_coverage.sql?raw'
import venuesSql from '../../supabase/migrations/0015_venues.sql?raw'
import type { Reminder, ScheduleSlot, Student, Venue } from '../types/domain'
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
  newId,
  isPending,
  keys,
  pendingId,
  stableId,
} from '../lib/queries'
import { CODES_MIGRATION, PAYMENTS_MIGRATION, RATE_MIGRATION, SCHEDULE_MIGRATION, VENUES_MIGRATION, listPayments, listScheduleChanges, paymentsTableMissing } from '../lib/data'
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
  parseDate,
  shortName,
  todayIso,
  weekLabel,
  weekStart,
  weekdayName,
  weekdayOf,
  fmtDue,
  lessonReminder,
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
import { groupOwed, owedLessons, owedMemory, owedSince, pastSchedule, planSlotEdit, rememberOwed, subscribeOwedMemory, type OwedLesson } from '../lib/owed'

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
    // Moved back to its own day and time: that's just the regular lesson again.
    if (v.date === from && v.time === slot.start_time && v.duration === slot.duration_min) {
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
      await commit(m.addSlot, { student_id: o.studentId, weekday: weekdayOf(v.date), start_time: v.time, duration_min: v.duration })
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

  /**
   * The lessons of a regular lesson that are over and not marked paid, so they can be kept before
   * it goes: read again from the server when online (marks made on another device since count),
   * from this device's copy offline. Refuses rather than guess when the marks can't be read.
   */
  async function owedOn(slot: ScheduleSlot): Promise<OwedLesson[]> {
    const cantRead = "The paid marks couldn't be read, so the lessons still owed on it can't be kept. Try again with a connection."
    if (!slots.data || !changes.data) throw new Error("The schedule hasn't finished loading. Try again in a moment.")
    let pays = paymentsQ.data
    let chs = changes.data
    // Not while this device's own changes are still going out: the server's copy would be missing them.
    const settled = qc.isMutating({ mutationKey: ['payments'] }) === 0 && qc.isMutating({ mutationKey: ['schedule'] }) === 0
    if (onlineManager.isOnline() && settled) {
      const missingTable = await qc.fetchQuery({ queryKey: keys.paymentsMissing, queryFn: paymentsTableMissing }).catch(() => null)
      if (missingTable === true) return []
      if (missingTable === null) throw new Error(cantRead)
      pays = await qc.fetchQuery({ queryKey: keys.payments, queryFn: listPayments, staleTime: 0 }).catch(() => undefined)
      chs = (await qc.fetchQuery({ queryKey: keys.scheduleChanges, queryFn: listScheduleChanges, staleTime: 0 }).catch(() => undefined)) ?? chs
    } else if (!pays && paymentsMissing.data === true) return []
    if (!pays) throw new Error(cantRead)
    const all = owedLessons({ slots: slots.data, changes: chs, payments: pays, rates, now: new Date(), visible: () => true, memory })
    return all.lessons.filter((l) => l.o.slot?.id === slot.id)
  }
  /**
   * Keep a regular lesson's unpaid lessons as one-offs, so they stay owed after it goes (its moves
   * and paid marks go with it). Each keeps the same id however often it's kept, so a retry adds nothing.
   */
  async function keepOwed(slot: ScheduleSlot): Promise<string[]> {
    const kept = (await owedOn(slot)).map((l) => ({
      id: stableId(`keep:${l.key}`),
      input: {
        slot_id: null,
        student_id: l.o.studentId,
        kind: 'extra' as const,
        original_date: null,
        new_date: l.o.date,
        new_time: l.o.time,
        duration_min: l.o.duration,
        note: `From the regular ${weekdayName(slot.weekday)} lesson`,
      },
    }))
    await Promise.all(kept.map((k) => commit(m.quietChange, k)))
    return kept.map((k) => k.id)
  }
  async function removeSlot(slot: ScheduleSlot) {
    try {
      const kept = await keepOwed(slot)
      try {
        await commit(m.removeSlot, slot.id)
      } catch (e) {
        // It stays, so its lessons are owed on it again: the one-offs would count them twice.
        await Promise.all(kept.map((id) => commit(m.undo, { id, slot_id: null, original_date: null }))).catch(() => undefined)
        throw e
      }
    } catch (e) {
      setNotice(`${e instanceof Error ? e.message : String(e)} The regular lesson wasn't removed.`)
    }
  }
  /** The regular lesson ran before today, so its past weeks are on record (and a new student can't take them over). */
  const hasPast = (slot: ScheduleSlot) => !isPending(slot.id) && (past.starts[slot.id] ?? today) < today
  /** When a new regular lesson starts counting: now, or tomorrow if today's lesson at that time has already begun. */
  const startsAt = (weekday: number, time: string, at = new Date()) => {
    const day = isoDate(at)
    return weekdayOf(day) === weekday && `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}` >= time
      ? parseDate(addDays(day, 1)).toISOString()
      : at.toISOString()
  }
  /** A new regular lesson's first day: today if its time today is still ahead, else its next day. */
  const firstLesson = (weekday: number, time: string) => {
    const from = isoDate(new Date(startsAt(weekday, time)))
    return addDays(from, (weekday - weekdayOf(from) + 7) % 7)
  }
  /** What changing a regular lesson's day, time or length takes (lib/owed planSlotEdit), worked out now. */
  const editPlan = (slot: ScheduleSlot, v: SlotValues) => {
    const at = new Date()
    const day = isoDate(at)
    const chs = changes.data ?? []
    const pays = paymentsMissing.data === false ? (paymentsQ.data ?? null) : null
    const weeks = pastSchedule({ slots: slots.data ?? [], changes: chs, payments: pays ?? [], today: day, remembered: memory.starts })
    return planSlotEdit({
      slot,
      next: { weekday: v.weekday, start_time: v.time, duration_min: v.duration },
      past: weeks,
      changes: chs,
      payments: pays,
      since: owedSince(pays ?? [], day, memory.since).since,
      now: at,
    })
  }

  async function saveSlot(v: SlotValues) {
    const input = { student_id: v.studentId, weekday: v.weekday, start_time: v.time, duration_min: v.duration }
    const slot = slotEdit?.slot
    if (!slot) {
      await commit(m.addSlot, { ...input, created_at: new Date().toISOString() })
      return
    }
    if (v.studentId !== slot.student_id && hasPast(slot)) {
      // Another student takes the time: a new regular lesson for them from its next time, and the old
      // one goes, keeping what's still owed on it, so nothing the first student owes lands on the second.
      const kept = await keepOwed(slot)
      // Saved again after a failure: the new one may be there already.
      const twin = (slots.data ?? []).some(
        (s) => s.id !== slot.id && s.student_id === v.studentId && s.weekday === v.weekday && s.start_time === v.time && s.duration_min === v.duration,
      )
      if (!twin) await commit(m.addSlot, { ...input, created_at: startsAt(v.weekday, v.time) })
      try {
        await commit(m.removeSlot, slot.id)
      } catch (e) {
        await Promise.all(kept.map((id) => commit(m.undo, { id, slot_id: null, original_date: null }))).catch(() => undefined)
        throw e
      }
      return
    }
    if (!isPending(slot.id) && (v.weekday !== slot.weekday || v.time !== slot.start_time || v.duration !== slot.duration_min)) {
      // Its past stays as it was: lessons with no record kept on record, what's set ahead for the old day moved with it.
      if (!changes.data) throw new Error("The schedule hasn't finished loading. Try again in a moment.")
      const plan = editPlan(slot, v)
      await Promise.all([
        ...plan.keep.map((k) => commit(m.quietChange, { id: pendingId(), input: k })),
        ...plan.follow.map(({ change: c, original_date }) =>
          commit(m.quietChange, {
            id: c.id,
            from: c.original_date ?? undefined,
            input: { slot_id: c.slot_id, student_id: c.student_id, kind: c.kind, original_date, new_date: c.new_date, new_time: c.new_time, duration_min: c.duration_min, note: c.note },
          }),
        ),
        ...plan.marks.flatMap(({ from, lesson_key, lesson_date }) => [
          commit(pay.unpaid, from.lesson_key),
          commit(pay.paid, { student_id: from.student_id, lesson_key, lesson_date, amount: from.amount, paid_on: from.paid_on }),
        ]),
      ])
    }
    await commit(m.updateSlot, { id: slot.id, patch: input })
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

  const slotList = (slots.data ?? []).filter((s) => students.has(s.student_id))

  // What the lessons come to, for the ledger and each lesson's fee.
  const rates = new Map((placesQ.data ?? []).map((p) => [p.student_id, p.hourly_rate ?? null]))
  const hasRates = [...rates.values()].some((r) => r != null)
  // This week's ledger is this month's; any other week goes to the month holding most of it.
  const month = start === weekStart(today) ? today.slice(0, 7) : monthOfWeek(start)
  const payments = new Map((paymentsQ.data ?? []).map((p) => [p.lesson_key, p.amount]))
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
    if (payments.has(key)) pay.unpaid.mutate(key)
    else pay.paid.mutate({ student_id: o.studentId, lesson_key: key, lesson_date: o.date, amount: lessonFee(o, rates.get(o.studentId)), paid_on: todayIso() })
  }
  /** One owed lesson marked paid (or, ticked by mistake, back to owed). */
  const toggleOwed = (l: OwedLesson) => {
    if (payments.has(l.key)) {
      pay.unpaid.mutate(l.key)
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
      {owed && (slotList.length > 0 || owed.lessons.length > 0) && <OwedCard owed={owed} onOpen={openOwed} onHide={hideEarnings} />}

      {/* The week */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="mr-auto min-w-0">
          <h2 className="text-[20px] font-bold text-on-bg">{weekLabel(start, today)}</h2>
          <p className="text-[14px] text-on-bg-2">
            {fmtWeekRange(start)}
            {slotList.length > 0 && ` · ${summary.join(' · ')}`}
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

      {slotList.length === 0 && weekChanges.size === 0 ? (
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

      {showEarnings && slotList.length + weekChanges.size > 0 && (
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
                    return (
                      <button
                        key={s.id}
                        onClick={() => openSlot(s)}
                        className="flex h-10 items-center gap-2 rounded-full border border-line-strong bg-surface-2 px-3.5 text-[14px] transition active:scale-95"
                      >
                        <span className="block h-3 w-3 rounded-full ring-1 ring-black/10" style={{ background: st.color }} />
                        <span className="font-semibold text-ink">{shortName(st.name)}</span>
                        <span className="text-ink-2 tabular-nums">
                          {fmtTime(s.start_time)} – {fmtTime(addMinutes(s.start_time, s.duration_min))}
                        </span>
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
          onEditSlot: () => opened?.slot && openSlot(opened.slot),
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
            <>
              This week only. The regular {weekdayName(moving.slot.weekday)} {fmtTime(moving.slot.start_time)} lesson stays as it is, and a
              reminder is written.
            </>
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
            ? `Just this week. The regular ${weekdayName(cancelling.slot.weekday)} ${fmtTime(cancelling.slot.start_time)} lesson carries on after it, and a reminder is written.`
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
        noteFor={(v) => {
          const slot = slotEdit?.slot
          if (!slot || isPending(slot.id)) return null
          if (v.studentId !== slot.student_id) {
            if (!hasPast(slot)) return null
            const was = shortName(nameOf(slot.student_id))
            return `This starts a new regular lesson for ${shortName(nameOf(v.studentId))} from ${fmtDay(firstLesson(v.weekday, v.time))}. ${was}'s past weeks of it come off the schedule; any lesson ${was} hasn't paid for stays, as a one-off.`
          }
          const newDay = v.weekday !== slot.weekday
          if (!newDay && v.time === slot.start_time && v.duration === slot.duration_min) return null
          if (!hasPast(slot) || !changes.data) return null
          const plan = editPlan(slot, v)
          const first = newDay
            ? `Lessons up to now stay on ${weekdayName(slot.weekday)}s; ${weekdayName(v.weekday)}s start ${fmtDay(plan.firstNew)}.`
            : `Lessons up to now keep their time and length; the new ones start ${fmtDay(plan.firstNew)}.`
          const ahead = [
            ...plan.follow.map(({ change: c }) => `the ${c.kind === 'cancelled' ? 'cancellation' : 'move'} of ${fmtDay(c.original_date!)}`),
            ...(showEarnings ? plan.marks.map(({ from }) => `the paid mark for ${fmtDay(from.lesson_date)}`) : []),
          ]
          return ahead.length
            ? `${first} Set ahead, ${ahead.join(', ')} ${ahead.length === 1 ? 'moves' : 'move'} to the ${weekdayName(v.weekday)} of ${ahead.length === 1 ? 'its' : 'their'} week.`
            : first
        }}
      />

      <ConfirmDialog
        open={Boolean(deletingSlot)}
        title="Remove this regular lesson?"
        body={
          deletingSlot
            ? `${nameOf(deletingSlot.student_id)} on ${weekdayName(deletingSlot.weekday)}s at ${fmtTime(deletingSlot.start_time)} stops repeating, and its cancellations and moves go with it.` +
              (owedOnRemoved.length > 0
                ? ` ${shortName(nameOf(deletingSlot.student_id))} still owes ${owedOnRemovedAmount > 0 ? `${fmtMoney(owedOnRemovedAmount)} for ` : 'for '}${owedOnRemoved.length} lesson${owedOnRemoved.length === 1 ? '' : 's'}: ${owedOnRemoved.length === 1 ? 'it stays' : 'they stay'} on Owed, as one-off lessons, until marked paid.`
                : ' Any lesson not marked paid yet stays, as a one-off.')
            : undefined
        }
        confirmLabel="Remove"
        onConfirm={() => removeSlot(deletingSlot!)}
        onClose={() => setDeletingSlot(null)}
      />

      <ConfirmDialog
        open={Boolean(undoing)}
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
