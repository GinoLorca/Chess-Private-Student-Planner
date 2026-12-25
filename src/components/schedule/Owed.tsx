import clsx from 'clsx'
import type { Student } from '../../types/domain'
import { fmtMoney } from '../../lib/earnings'
import { addMinutes, fmtDay, fmtTime } from '../../lib/schedule'
import { weeksAgoLabel, type Owed, type OwedLesson, type OwedStudent } from '../../lib/owed'
import { Card } from '../ui/Page'
import { Modal } from '../ui/Modal'
import { Button, IconButton } from '../ui/Button'
import { Check, ChevronRight, EyeOff } from '../ui/Icons'

const lessons = (n: number) => `${n} lesson${n === 1 ? '' : 's'}`

/**
 * What's owed, at a glance: every lesson that's over and not marked paid,
 * this week's and earlier weeks' alike, so a lesson a parent forgot stays
 * here until it's marked paid. Only the total and counts: who owes what is
 * a tap away (the list), so the card can sit on a screen others see.
 */
export function OwedCard({ owed, onOpen, onHide }: { owed: Owed; onOpen: () => void; onHide: () => void }) {
  const clear = owed.total === 0 && owed.unpriced === 0
  return (
    <Card className="mb-6 p-4">
      <section aria-label="Owed">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-bold tracking-[0.18em] text-ink-3 uppercase">Owed</p>
          <IconButton label="Hide earnings" className="-mr-2 h-9 w-9 text-ink-3" onClick={onHide}>
            <EyeOff size={17} />
          </IconButton>
        </div>
        {clear ? (
          <button type="button" onClick={onOpen} className="mt-1 flex items-center gap-2 text-[15px] font-semibold text-ink-2">
            <Check size={17} strokeWidth={3} className="text-accent-strong" />
            All paid up
          </button>
        ) : (
          <button
            type="button"
            onClick={onOpen}
            className="mt-1 block w-full text-left"
            aria-label={`Owed ${owed.total > 0 ? fmtMoney(owed.total) : 'nothing priced'}${owed.unpriced > 0 ? `, and ${lessons(owed.unpriced)} with no rate yet` : ''}: see who and when`}
          >
            <span className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
              {owed.total > 0 ? (
                <span className="flex items-baseline gap-2">
                  <span className="font-display text-[40px] leading-none font-bold text-owed tabular-nums">{fmtMoney(owed.total)}</span>
                  <span className="text-[14px] text-ink-2">{lessons(owed.count)}</span>
                </span>
              ) : (
                <span className="text-[17px] font-bold text-ink">{lessons(owed.unpriced)} with no rate yet</span>
              )}
              <span className="flex flex-wrap gap-1.5">
                {owed.thisWeek > 0 && (
                  <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-[12.5px] font-bold text-ink-2 tabular-nums">This week {fmtMoney(owed.thisWeek)}</span>
                )}
                {owed.earlier > 0 && (
                  <span className="rounded-full bg-warn-soft px-2.5 py-0.5 text-[12.5px] font-bold text-owed tabular-nums">Earlier {fmtMoney(owed.earlier)}</span>
                )}
              </span>
            </span>
            <span className="mt-2 flex items-center gap-1 text-[13.5px] text-ink-2">
              {owed.oldest && <span>Oldest: {fmtDay(owed.oldest)} ·</span>}
              <span className="font-semibold text-accent-strong">See who and when</span>
              <ChevronRight size={16} className="text-accent-strong" />
            </span>
            {owed.unpriced > 0 && owed.total > 0 && <span className="mt-1 block text-[12.5px] text-ink-3">+ {lessons(owed.unpriced)} with no rate yet</span>}
          </button>
        )}
      </section>
    </Card>
  )
}

/**
 * Who owes what, student by student, oldest first: each lesson's day, time
 * and amount, with Mark paid on each and Mark all paid for a student. The
 * list is what's owed now plus the lessons marked paid while it's open, which
 * stay (ticked, to undo a slip) until it closes.
 */
export function OwedSheet({
  groups,
  total,
  unpriced,
  since,
  sinceWhy,
  students,
  isPaid,
  onToggle,
  onMarkAll,
  onSetRate,
  onClose,
}: {
  /** What's owed, with the lessons ticked while open; null when closed. */
  groups: OwedStudent[] | null
  /** The total still owed, and the lessons owed with no rate. */
  total: number
  unpriced: number
  since: string
  sinceWhy: Owed['sinceWhy']
  students: Map<string, Student>
  isPaid: (key: string) => boolean
  onToggle: (l: OwedLesson) => void
  onMarkAll: (lessons: OwedLesson[]) => void
  onSetRate: (studentId: string) => void
  onClose: () => void
}) {
  const open = Boolean(groups)
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={total > 0 ? `Owed · ${fmtMoney(total)}` : unpriced > 0 ? `Owed · ${lessons(unpriced)}, no rate yet` : 'Owed · all paid up'}
    >
      {groups && (
        <div className="space-y-5">
          <p className="text-[14px] text-ink-2">Lessons that are over and not marked paid yet.</p>
          {groups.length === 0 && <p className="rounded-xl bg-surface-2 px-3.5 py-3 text-[15px] text-ink-2">Nothing owed. Every lesson that's over is marked paid.</p>}
          {groups.map((g) => {
            const s = students.get(g.studentId)
            // Still owed (lessons made offline count, they just can't be marked until they sync), and of those what can be marked.
            const unpaid = g.lessons.filter((l) => !isPaid(l.key))
            const left = unpaid.filter((l) => !l.syncing)
            const amountLeft = unpaid.reduce((t, l) => t + (l.fee ?? 0), 0)
            const priced = unpaid.some((l) => l.fee != null)
            return (
              <section key={g.studentId} aria-label={s?.name ?? 'Student'} className="space-y-2">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: s?.color ?? 'var(--color-line-strong)' }} />
                  <h3 className="min-w-0 flex-1 text-[17px] font-bold text-ink">{s?.name ?? 'Student'}</h3>
                  <span className="text-[14px] font-semibold text-owed tabular-nums">
                    {unpaid.length === 0 ? 'Paid' : priced ? fmtMoney(amountLeft) : ''}
                    <span className="font-normal text-ink-3">
                      {unpaid.length > 0 ? `${priced ? ' · ' : ''}${lessons(unpaid.length)}` : ''}
                      {unpaid.length > 0 && !priced ? ', no rate yet' : ''}
                      {unpaid.some((l) => l.syncing) ? ' · syncing' : ''}
                    </span>
                  </span>
                  {g.unpriced > 0 && (
                    <button type="button" onClick={() => onSetRate(g.studentId)} className="text-[13px] font-semibold text-accent-strong underline underline-offset-2">
                      Set rate
                    </button>
                  )}
                </div>
                <ul className="divide-y divide-line rounded-xl border border-line">
                  {g.lessons.map((l) => {
                    const paid = isPaid(l.key)
                    const o = l.o
                    const note = o.state === 'moved-here' && o.change?.original_date ? `moved from ${fmtDay(o.change.original_date)}` : o.state === 'extra' ? 'one-off' : ''
                    return (
                      <li key={l.key} className={clsx('flex items-center gap-3 px-3 py-2.5', paid && 'opacity-60')}>
                        <div className="min-w-0 flex-1">
                          <p className="flex flex-wrap items-baseline gap-x-2 text-[15px] font-semibold text-ink">
                            {fmtDay(o.date)}
                            <span className={clsx('text-[12px] font-bold', l.weeksAgo > 0 ? 'text-owed' : 'text-ink-3')}>{weeksAgoLabel(l.weeksAgo)}</span>
                          </p>
                          <p className="text-[13px] text-ink-3">
                            {fmtTime(o.time)} – {fmtTime(addMinutes(o.time, o.duration))}
                            {note && ` · ${note}`}
                          </p>
                        </div>
                        {l.fee != null ? (
                          <span className={clsx('shrink-0 text-[15px] font-bold tabular-nums', paid ? 'text-ink-3 line-through' : 'text-owed')}>{fmtMoney(l.fee)}</span>
                        ) : (
                          <span className="shrink-0 text-[13px] text-ink-3">no rate</span>
                        )}
                        <button
                          type="button"
                          disabled={l.syncing}
                          onClick={() => onToggle(l)}
                          aria-pressed={paid}
                          aria-label={paid ? `${fmtDay(o.date)}: paid. Tap to undo` : `Mark ${fmtDay(o.date)} paid`}
                          className={clsx(
                            'inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13.5px] font-bold transition active:scale-95 disabled:opacity-50',
                            paid ? 'bg-accent text-accent-ink shadow-card' : 'border-2 border-dashed border-line-strong text-ink-2',
                          )}
                        >
                          <Check size={15} strokeWidth={paid ? 3 : 2} />
                          {l.syncing ? 'Syncing…' : paid ? 'Paid' : 'Mark paid'}
                        </button>
                      </li>
                    )
                  })}
                </ul>
                {left.length > 1 && (
                  <Button size="sm" variant="soft" icon={<Check size={15} />} onClick={() => onMarkAll(left)}>
                    Mark all {left.length} paid
                  </Button>
                )}
              </section>
            )
          })}
          <p className="border-t border-line pt-3 text-[12.5px] text-ink-3">
            Counted from the week of {fmtDay(since)}
            {sinceWhy === 'first-paid' ? ' (the first lesson you marked paid)' : sinceWhy === 'cap' ? ' (a year back at most)' : ''}. Each lesson is priced at the
            student's rate now.
          </p>
          <div className="flex justify-end">
            <Button variant="primary" onClick={onClose}>
              Done
            </Button>
          </div>
        </div>
      )}
    </Modal>
  )
}
