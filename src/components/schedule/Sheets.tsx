import { useState, type ReactNode } from 'react'
import type { Student, StudentPlace } from '../../types/domain'
import { addDays, addMinutes, fmtDay, fmtTime, isOn, localDateTime, minutesOf, parseDate, shortName, weekStart, whereLabel, type Occurrence } from '../../lib/schedule'
import { lastOwn } from '../../lib/reshape'
import { Modal } from '../ui/Modal'
import { Button } from '../ui/Button'
import { Bell, Calendar, Check, Close, Folder, Pencil, Refresh, Trash, Warning } from '../ui/Icons'
import { DayPicker, Field, GroupLabel, LengthPicker, StudentPicker, WeekdayPicker, inputClass } from './Fields'
import { Chip, ChipRow } from '../ui/Chip'
import { PlaceDetails } from './Places'
import { fmtHours, fmtMoney, fmtRate, lessonFee } from '../../lib/earnings'
import { Badge } from './Week'

// ---------------------------------------------------------------------------
// the lesson, opened
// ---------------------------------------------------------------------------

export interface LessonActions {
  onMove: () => void
  onCancel: () => void
  onUndo: () => void
  onRemoveExtra: () => void
  onEditPlace: () => void
  onOpenFolder: () => void
  onEditSlot: () => void
  /** Send this lesson to Apple Reminders; absent once the lesson is over. */
  onRemind?: () => void
}

/**
 * One lesson, opened from the week: when and where, the door codes, what
 * changed this week and why, and what can be done about it.
 */
export function LessonSheet({
  occurrence: o,
  student,
  place,
  rate,
  paid,
  paidOn,
  onTogglePaid,
  onClose,
  actions,
  remindAt,
  reminded,
}: {
  occurrence: Occurrence | null
  student?: Student
  place?: StudentPlace
  /** The student's hourly rate, when earnings show. */
  rate?: number | null
  /** The lesson's payment state, null when there's nothing to mark. */
  paid?: 'paid' | 'due' | 'open' | null
  paidOn?: string | null
  onTogglePaid?: () => void
  onClose: () => void
  actions: LessonActions
  /** When the lesson reminder's alert would go off, e.g. "Sun, Sep 27 at 9:27 PM". */
  remindAt?: string
  /** Already sent from this device. */
  reminded?: boolean
}) {
  const act = (fn: () => void) => () => {
    onClose()
    fn()
  }
  return (
    <Modal open={Boolean(o && student)} onClose={onClose} title={student?.name}>
      {o && student && (
        <div className="space-y-4">
          <div>
            <p className={isOn(o) ? 'text-[16px] font-semibold text-ink' : 'text-[16px] font-semibold text-ink-3 line-through'}>
              {fmtDay(o.date, { weekday: 'long' })} · {fmtTime(o.time)} – {fmtTime(addMinutes(o.time, o.duration))}
            </p>
            <StatusLine o={o} />
            {rate != null && o.state !== 'moved-away' && (
              <p className="mt-2 inline-flex items-baseline gap-2 rounded-xl bg-surface-2 px-3 py-1.5 text-[14px] text-ink-2 tabular-nums">
                {fmtRate(rate)} × {fmtHours(o.duration)}
                <span className={o.state === 'cancelled' ? 'font-display text-[20px] font-bold text-ink-3 line-through' : 'font-display text-[20px] font-bold text-ink'}>
                  {fmtMoney(lessonFee(o, rate)!)}
                </span>
                {o.state === 'cancelled' && <span className="text-[12.5px]">not billed</span>}
              </p>
            )}
            {paid && onTogglePaid && (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onTogglePaid}
                  aria-pressed={paid === 'paid'}
                  className={
                    paid === 'paid'
                      ? 'inline-flex h-10 items-center gap-2 rounded-full bg-accent px-4 text-[14.5px] font-bold text-accent-ink shadow-card transition active:scale-95'
                      : 'inline-flex h-10 items-center gap-2 rounded-full border-2 border-dashed border-line-strong px-4 text-[14.5px] font-bold text-ink-2 transition active:scale-95'
                  }
                >
                  <Check size={16} strokeWidth={paid === 'paid' ? 3 : 2} />
                  {paid === 'paid' ? 'Paid' : 'Mark as paid'}
                </button>
                <span className={paid === 'due' ? 'text-[13px] font-semibold text-warn' : 'text-[13px] text-ink-3'}>
                  {paid === 'paid'
                    ? `${paidOn ? `Marked ${fmtDay(paidOn)}` : 'Marked paid'} · tap to undo`
                    : paid === 'due'
                      ? 'Taught, not paid yet'
                      : 'Not paid yet'}
                </span>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-line bg-surface p-3">
            <PlaceDetails place={place} onEdit={act(actions.onEditPlace)} />
          </div>

          <div className="grid gap-2">
            {o.state === 'regular' && (
              <>
                <Action icon={<Calendar size={18} />} onClick={act(actions.onMove)} primary>
                  Reschedule this week's lesson
                </Action>
                <Action icon={<Close size={18} />} onClick={act(actions.onCancel)} danger>
                  Cancel this week's lesson
                </Action>
              </>
            )}
            {o.state === 'cancelled' && (
              <>
                <Action icon={<Refresh size={18} />} onClick={act(actions.onUndo)} primary>
                  It's back on: undo the cancellation
                </Action>
                <Action icon={<Calendar size={18} />} onClick={act(actions.onMove)}>
                  Reschedule it instead
                </Action>
              </>
            )}
            {(o.state === 'moved-away' || o.state === 'moved-here') && (
              <>
                <Action icon={<Calendar size={18} />} onClick={act(actions.onMove)} primary>
                  Change the new day or time
                </Action>
                <Action icon={<Refresh size={18} />} onClick={act(actions.onUndo)}>
                  Undo: back to the regular time
                </Action>
                <Action icon={<Close size={18} />} onClick={act(actions.onCancel)} danger>
                  Cancel it altogether
                </Action>
              </>
            )}
            {o.state === 'extra' && (
              <>
                <Action icon={<Calendar size={18} />} onClick={act(actions.onMove)} primary>
                  Change the day or time
                </Action>
                <Action icon={<Trash size={18} />} onClick={act(actions.onRemoveExtra)} danger>
                  Remove this one-off lesson
                </Action>
              </>
            )}
            {actions.onRemind && (
              <Button block variant="secondary" icon={<Bell size={18} />} onClick={act(actions.onRemind)} className="justify-start">
                <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-2 text-left">
                  <span>{reminded ? 'Send to Reminders again' : 'Add to Reminders'}</span>
                  {remindAt && <span className="text-[13px] font-medium opacity-70">Alert {remindAt}</span>}
                </span>
              </Button>
            )}
            <div className="mt-1 flex flex-wrap gap-2">
              <Button size="sm" variant="ghost" icon={<Folder size={15} />} onClick={act(actions.onOpenFolder)}>
                Open the folder
              </Button>
              {o.slot && (
                <Button size="sm" variant="ghost" icon={<Pencil size={15} />} onClick={act(actions.onEditSlot)}>
                  Change the regular time
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
    </Modal>
  )
}

function StatusLine({ o }: { o: Occurrence }) {
  const note = o.change?.note
  let line: ReactNode = null
  if (o.state === 'cancelled') line = <Badge tone="danger">Cancelled this week</Badge>
  else if (o.state === 'moved-away' && o.change?.new_date)
    line = <Badge tone="muted">Moved to {whereLabel(o.change.new_date, o.change.new_time ?? o.time, o.date)} this week</Badge>
  else if (o.state === 'moved-here' && o.change?.original_date && o.slot)
    line = <Badge tone="accent">Moved from {whereLabel(o.change.original_date, o.slot.start_time, o.date)}, this week only</Badge>
  else if (o.state === 'extra') line = <Badge tone="accent">One-off lesson</Badge>
  else if (o.slot)
    line = (
      <span className="text-[13px] text-ink-3">
        Every {fmtDay(o.date, { weekday: 'long' }).split(',')[0]}
        {o.slot.ends_on && ` until ${fmtDay(lastOwn(o.slot))}`}
      </span>
    )
  return (
    <div className="mt-1 space-y-1">
      {line}
      {note && <p className="text-[14px] text-ink-2">Reason: {note}</p>}
    </div>
  )
}

function Action({ icon, children, onClick, primary, danger }: { icon: ReactNode; children: ReactNode; onClick: () => void; primary?: boolean; danger?: boolean }) {
  return (
    <Button block variant={primary ? 'primary' : danger ? 'danger' : 'secondary'} icon={icon} onClick={onClick} className="justify-start">
      {children}
    </Button>
  )
}

// ---------------------------------------------------------------------------
// forms
// ---------------------------------------------------------------------------

export interface LessonTimeValues {
  studentId: string
  date: string
  time: string
  duration: number
  note: string
}

/** Pick a day, time and length (and, for a one-off, the student); used to move a lesson or add one. */
export function LessonTimeModal({
  open,
  title,
  intro,
  submitLabel,
  weekStart: start,
  initial,
  students,
  notePlaceholder = 'Parent asked, school trip, sick…',
  onClose,
  onSubmit,
}: {
  open: boolean
  title: string
  intro?: ReactNode
  submitLabel: string
  weekStart: string
  initial: LessonTimeValues
  /** Given for a one-off lesson, so the student can be chosen. */
  students?: Student[]
  notePlaceholder?: string
  onClose: () => void
  onSubmit: (v: LessonTimeValues) => Promise<void>
}) {
  return (
    <Modal open={open} onClose={onClose} title={title}>
      {open && (
        <LessonTimeForm
          key={JSON.stringify(initial)}
          intro={intro}
          submitLabel={submitLabel}
          weekStart={start}
          initial={initial}
          students={students}
          notePlaceholder={notePlaceholder}
          onClose={onClose}
          onSubmit={onSubmit}
        />
      )}
    </Modal>
  )
}

function LessonTimeForm({
  intro,
  submitLabel,
  weekStart: start,
  initial,
  students,
  notePlaceholder,
  onClose,
  onSubmit,
}: {
  intro?: ReactNode
  submitLabel: string
  weekStart: string
  initial: LessonTimeValues
  students?: Student[]
  notePlaceholder: string
  onClose: () => void
  onSubmit: (v: LessonTimeValues) => Promise<void>
}) {
  const [v, setV] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ready = Boolean(v.studentId && v.date && /^\d\d:\d\d$/.test(v.time))
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!ready) return
        setBusy(true)
        setError(null)
        try {
          await onSubmit({ ...v, note: v.note.trim() })
          onClose()
        } catch (err) {
          setError(err instanceof Error ? err.message : 'That could not be saved.')
        } finally {
          setBusy(false)
        }
      }}
    >
      {intro && <div className="-mt-1 text-[14px] text-ink-2">{intro}</div>}
      {students && (
        <div>
          <GroupLabel>Student</GroupLabel>
          <StudentPicker students={students} value={v.studentId} onChange={(studentId) => setV({ ...v, studentId })} />
        </div>
      )}
      <div>
        <GroupLabel>Day</GroupLabel>
        <DayPicker weekStart={v.date ? weekStart(v.date) : start} value={v.date} onChange={(date) => setV({ ...v, date })} />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-[150px_1fr]">
        <Field label="Time">
          <input type="time" required value={v.time} onChange={(e) => setV({ ...v, time: e.target.value })} className={inputClass} />
        </Field>
        <div>
          <GroupLabel>Length</GroupLabel>
          <LengthPicker value={v.duration} onChange={(duration) => setV({ ...v, duration })} />
        </div>
      </div>
      <Field label="Reason or note (optional)">
        <input value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} placeholder={notePlaceholder} className={inputClass} />
      </Field>
      {v.date && v.time && (
        <p className="rounded-xl bg-surface-2 px-3 py-2 text-[14px] text-ink-2">
          {fmtDay(v.date, { weekday: 'long' })} at {fmtTime(v.time)} – {fmtTime(addMinutes(v.time, v.duration))}
        </p>
      )}
      {error && <p className="text-[14px] text-danger">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onClose}>
          Back
        </Button>
        <Button type="submit" variant="primary" disabled={busy || !ready}>
          {busy ? 'Saving…' : submitLabel}
        </Button>
      </div>
    </form>
  )
}

/** Cancel one week's lesson, with an optional reason for the reminder. */
export function CancelModal({
  open,
  title,
  body,
  onClose,
  onSubmit,
}: {
  open: boolean
  title: string
  body?: string
  onClose: () => void
  onSubmit: (note: string) => Promise<void>
}) {
  return (
    <Modal open={open} onClose={onClose} title={title}>
      {open && <CancelForm body={body} onClose={onClose} onSubmit={onSubmit} />}
    </Modal>
  )
}

function CancelForm({ body, onClose, onSubmit }: { body?: string; onClose: () => void; onSubmit: (note: string) => Promise<void> }) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        setError(null)
        try {
          await onSubmit(note.trim())
          onClose()
        } catch (err) {
          setError(err instanceof Error ? err.message : 'That could not be saved.')
        } finally {
          setBusy(false)
        }
      }}
    >
      {body && <p className="-mt-1 text-[14px] text-ink-2">{body}</p>}
      <Field label="Reason (optional)">
        <input autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder="Sick, family trip, parent cancelled…" className={inputClass} />
      </Field>
      {error && <p className="text-[14px] text-danger">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onClose}>
          Back
        </Button>
        <Button type="submit" variant="danger" disabled={busy}>
          {busy ? 'Saving…' : 'Cancel the lesson'}
        </Button>
      </div>
    </form>
  )
}

export interface SlotValues {
  studentId: string
  weekday: number
  time: string
  duration: number
}

/** A regular weekly lesson: who, which weekday, what time, how long. */
export function SlotModal({
  open,
  title,
  initial,
  students,
  onClose,
  onSubmit,
  onDelete,
  noteFor,
}: {
  open: boolean
  title: string
  initial: SlotValues
  students: Student[]
  onClose: () => void
  onSubmit: (v: SlotValues) => Promise<void>
  onDelete?: () => void
  /** A line on what saving these values will do, when it's more than an edit (another student). */
  noteFor?: (v: SlotValues) => string | null
}) {
  return (
    <Modal open={open} onClose={onClose} title={title}>
      {open && (
        <SlotForm key={JSON.stringify(initial)} initial={initial} students={students} onClose={onClose} onSubmit={onSubmit} onDelete={onDelete} noteFor={noteFor} />
      )}
    </Modal>
  )
}

function SlotForm({
  initial,
  students,
  onClose,
  onSubmit,
  onDelete,
  noteFor,
}: {
  initial: SlotValues
  students: Student[]
  onClose: () => void
  onSubmit: (v: SlotValues) => Promise<void>
  onDelete?: () => void
  noteFor?: (v: SlotValues) => string | null
}) {
  const [v, setV] = useState(initial)
  const note = noteFor?.(v) ?? null
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ready = Boolean(v.studentId && /^\d\d:\d\d$/.test(v.time))
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!ready) return
        setBusy(true)
        setError(null)
        try {
          await onSubmit(v)
          onClose()
        } catch (err) {
          setError(err instanceof Error ? err.message : 'That could not be saved.')
        } finally {
          setBusy(false)
        }
      }}
    >
      <div>
        <GroupLabel>Student</GroupLabel>
        <StudentPicker students={students} value={v.studentId} onChange={(studentId) => setV({ ...v, studentId })} />
      </div>
      <div>
        <GroupLabel>Every</GroupLabel>
        <WeekdayPicker value={v.weekday} onChange={(weekday) => setV({ ...v, weekday })} />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-[150px_1fr]">
        <Field label="Time">
          <input type="time" required value={v.time} onChange={(e) => setV({ ...v, time: e.target.value })} className={inputClass} />
        </Field>
        <div>
          <GroupLabel>Length</GroupLabel>
          <LengthPicker value={v.duration} onChange={(duration) => setV({ ...v, duration })} />
        </div>
      </div>
      {note && (
        <p role="status" className="rounded-xl bg-surface-2 px-3.5 py-2.5 text-[13.5px] leading-snug text-ink-2">
          {note}
        </p>
      )}
      {error && <p className="text-[14px] text-danger">{error}</p>}
      <div className="flex items-center justify-between gap-2">
        {onDelete ? (
          <Button
            type="button"
            variant="ghost"
            className="text-danger"
            icon={<Trash size={16} />}
            onClick={() => {
              onClose()
              onDelete()
            }}
          >
            Remove
          </Button>
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Back
          </Button>
          <Button type="submit" variant="primary" disabled={busy || !ready}>
            {busy ? 'Saving…' : 'Save'}
          </Button>
        </div>
      </div>
    </form>
  )
}

/** The first lesson on or after `date`, weekly at `time`, that's still ahead: where a new regular lesson starts. */
function firstAhead(date: string, time: string): string {
  const now = Date.now()
  let d = date
  for (let i = 0; i < 520 && localDateTime(d, time).getTime() <= now; i++) d = addDays(d, 7)
  return d
}

export interface DuplicateValues {
  date: string
  time: string
  duration: number
  /** 'once': that day only; 'weekly': a new regular lesson on that weekday from then on. */
  repeat: 'once' | 'weekly'
}

/**
 * Copy a lesson to another day: pick the day, adjust the time and length if
 * it clashes with something already there, and choose that day only or every
 * week. The copy is a lesson of its own, not linked to the one it came from.
 */
export function DuplicateModal({
  source,
  studentName,
  occurrences,
  names,
  onClose,
  onSubmit,
}: {
  source: Occurrence | null
  studentName: string
  /** The week's lessons, to warn of a clash on the chosen day. */
  occurrences: Occurrence[]
  names: Map<string, string>
  onClose: () => void
  onSubmit: (v: DuplicateValues) => Promise<void>
}) {
  return (
    <Modal open={Boolean(source)} onClose={onClose} title={source ? `Duplicate ${shortName(studentName)}'s lesson` : ''}>
      {source && <DuplicateForm key={source.key} source={source} occurrences={occurrences} names={names} onClose={onClose} onSubmit={onSubmit} />}
    </Modal>
  )
}

function DuplicateForm({
  source,
  occurrences,
  names,
  onClose,
  onSubmit,
}: {
  source: Occurrence
  occurrences: Occurrence[]
  names: Map<string, string>
  onClose: () => void
  onSubmit: (v: DuplicateValues) => Promise<void>
}) {
  const [v, setV] = useState<DuplicateValues>({ date: '', time: source.time, duration: source.duration, repeat: 'once' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ready = Boolean(v.date && /^\d\d:\d\d$/.test(v.time)) && !(v.date === source.date && v.time === source.time)
  // Lessons already on the chosen day that the copy would overlap.
  const start = v.time ? minutesOf(v.time) : 0
  const clash = occurrences.filter(
    (o) => isOn(o) && o.date === v.date && minutesOf(o.time) < start + v.duration && start < minutesOf(o.time) + o.duration,
  )
  const weekday = v.date ? parseDate(v.date).toLocaleDateString('en-US', { weekday: 'long' }) : ''
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!ready) return
        setBusy(true)
        setError(null)
        try {
          await onSubmit(v)
          onClose()
        } catch (err) {
          setError(err instanceof Error ? err.message : 'That could not be saved.')
        } finally {
          setBusy(false)
        }
      }}
    >
      <p className="-mt-1 text-[14px] text-ink-2">
        From {fmtDay(source.date, { weekday: 'long' })}, {fmtTime(source.time)} – {fmtTime(addMinutes(source.time, source.duration))}
      </p>
      <div>
        <GroupLabel>To which day?</GroupLabel>
        <DayPicker weekStart={weekStart(source.date)} value={v.date} onChange={(date) => setV({ ...v, date })} />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-[150px_1fr]">
        <Field label="Time">
          <input type="time" required value={v.time} onChange={(e) => setV({ ...v, time: e.target.value })} className={inputClass} />
        </Field>
        <div>
          <GroupLabel>Length</GroupLabel>
          <LengthPicker value={v.duration} onChange={(duration) => setV({ ...v, duration })} />
        </div>
      </div>
      <div>
        <GroupLabel>Repeat</GroupLabel>
        <ChipRow>
          <Chip selected={v.repeat === 'once'} onClick={() => setV({ ...v, repeat: 'once' })}>
            That day only
          </Chip>
          <Chip selected={v.repeat === 'weekly'} onClick={() => setV({ ...v, repeat: 'weekly' })}>
            {weekday ? `Every ${weekday}` : 'Every week'}
          </Chip>
        </ChipRow>
      </div>
      {clash.length > 0 && (
        <p className="flex items-start gap-2 rounded-xl bg-warn-soft px-3 py-2 text-[14px] text-warn">
          <Warning size={16} className="mt-0.5 shrink-0" />
          <span>
            Clashes with{' '}
            {clash
              .map((o) => `${shortName(names.get(o.studentId) ?? 'a lesson')} ${fmtTime(o.time)} – ${fmtTime(addMinutes(o.time, o.duration))}`)
              .join(', ')}
          </span>
        </p>
      )}
      {v.date && v.time && (
        <p className="rounded-xl bg-surface-2 px-3 py-2 text-[14px] text-ink-2">
          {v.repeat === 'weekly' ? `Every ${weekday} from ${fmtDay(firstAhead(v.date, v.time))}` : fmtDay(v.date, { weekday: 'long' })} at {fmtTime(v.time)} –{' '}
          {fmtTime(addMinutes(v.time, v.duration))}
        </p>
      )}
      {error && <p className="text-[14px] text-danger">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onClose}>
          Back
        </Button>
        <Button type="submit" variant="primary" disabled={busy || !ready}>
          {busy ? 'Saving…' : 'Duplicate'}
        </Button>
      </div>
    </form>
  )
}
