import { useMemo, useState } from 'react'
import { onlineManager } from '@tanstack/react-query'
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
} from '../lib/queries'
import { CODES_MIGRATION, PAYMENTS_MIGRATION, RATE_MIGRATION, SCHEDULE_MIGRATION, VENUES_MIGRATION } from '../lib/data'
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
  shortName,
  todayIso,
  weekLabel,
  weekOccurrences,
  weekStart,
  weekdayName,
  weekdayOf,
  fmtDue,
  lessonReminder,
  type Occurrence,
} from '../lib/schedule'
import { copyText } from '../lib/links'
import { fmtMonth, lessonEnd, payKey, payable, lessonFee, monthOccurrences, monthOfWeek, setShowEarnings, tally, useShowEarnings } from '../lib/earnings'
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
  // Lessons of a folder private on this device stay off the week, as the folder does.
  const occurrences = weekOccurrences(start, slots.data ?? [], changes.data ?? []).filter((o) => students.has(o.studentId))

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

  async function saveSlot(v: SlotValues) {
    const input = { student_id: v.studentId, weekday: v.weekday, start_time: v.time, duration_min: v.duration }
    if (slotEdit?.slot) await commit(m.updateSlot, { id: slotEdit.slot.id, patch: input })
    else await commit(m.addSlot, input)
  }

  const moveInitial = (o: Occurrence): LessonTimeValues => ({
    studentId: o.studentId,
    date: o.change?.new_date ?? o.date,
    time: o.change?.new_time ?? o.slot?.start_time ?? o.time,
    duration: o.change?.duration_min ?? o.slot?.duration_min ?? o.duration,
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
  const weekTally = tally(occurrences, rates, now, payments)
  const monthTally = tally(monthOccurrences(month, slots.data ?? [], changes.data ?? []), rates, now, payments)
  const canMarkPaid = showEarnings && paymentsMissing.data === false
  /** 'paid', 'due' (taught, not paid), 'open' (still to come), or null when there's nothing to mark. */
  const payState = (o: Occurrence): 'paid' | 'due' | 'open' | null => {
    const key = payKey(o)
    if (!canMarkPaid || !key || !payable(o)) return null
    if (payments.has(key)) return 'paid'
    return lessonEnd(o) <= now.getTime() ? 'due' : 'open'
  }
  const togglePaid = (o: Occurrence) => {
    const key = payKey(o)
    if (!key) return
    if (payments.has(key)) pay.unpaid.mutate(key)
    else pay.paid.mutate({ student_id: o.studentId, lesson_key: key, lesson_date: o.date, amount: lessonFee(o, rates.get(o.studentId)), paid_on: todayIso() })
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
          onHide={() => {
            setShowEarnings(false)
            setNotice('Earnings are hidden on this device. Settings → Schedule shows them again.')
          }}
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
      />

      <ConfirmDialog
        open={Boolean(deletingSlot)}
        title="Remove this regular lesson?"
        body={
          deletingSlot
            ? `${nameOf(deletingSlot.student_id)} on ${weekdayName(deletingSlot.weekday)}s at ${fmtTime(deletingSlot.start_time)} stops repeating, and its cancellations and moves go with it.`
            : undefined
        }
        confirmLabel="Remove"
        onConfirm={() => commit(m.removeSlot, deletingSlot!.id).then(() => undefined)}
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
