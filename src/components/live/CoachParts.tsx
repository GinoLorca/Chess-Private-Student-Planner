import { useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { areIn } from '../../lib/live/words'
import { andHold } from '../../lib/holdTaps'
import { goOf } from '../../hooks/useGroupKeys'
import { useLiveView } from '../../hooks/useLive'

/** One of the small things to press at the foot of a card on the coach's side of a live lesson. */
export function Small({ on, onClick, title, disabled, children }: { on?: boolean; onClick: () => void; title?: string; disabled?: boolean; children: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      disabled={disabled}
      aria-pressed={on}
      className={clsx('min-h-9 text-[13px] font-semibold disabled:opacity-40', on ? 'rounded-lg bg-accent px-2.5 text-accent-ink' : 'text-ink-2 hover:text-ink')}
    >
      {children}
    </button>
  )
}

/** Something that happened, and what can be done about it. */
export function Note({ text, detail, action, onAction }: { text: string; detail?: string; action?: string; onAction?: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="mt-2 rounded-xl bg-surface-2 px-3 py-1.5 text-[14px] text-ink">
      <p className="flex min-h-8 items-center gap-2">
        <span className="min-w-0 flex-1">{text}</span>
        {action && (
          <button type="button" onClick={onAction && andHold(onAction)} className="-my-1 h-10 shrink-0 px-1 font-semibold text-accent-strong">
            {action}
          </button>
        )}
        {detail && (
          <button type="button" onClick={() => setOpen(!open)} className="-my-1 h-10 shrink-0 px-1 font-semibold text-ink-3">
            {open ? 'Less' : 'Details'}
          </button>
        )}
      </p>
      {open && <p className="pb-1 font-mono text-[12px] break-words text-ink-3">{detail}</p>}
    </div>
  )
}

/** Low on the screen: the clicker has to be pressed again, and what for. */
export function PressAgain({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="pointer-events-none fixed inset-x-0 bottom-24 z-30 flex justify-center px-4">
      <span className="rounded-full bg-ink px-4 py-2 text-[15px] font-semibold text-bg shadow-float">Press again{children}</span>
    </p>
  )
}

/** With a group: the clicker would end the question before everyone's move is in. `asked`: the one it was pressed for (useGroupKeys). */
export function PressAgainToStop({ asked }: { asked: string | null }) {
  const group = useLiveView()?.group
  if (!group?.round?.open || asked !== goOf(group.round)) return null
  return <PressAgain>: time’s up ({areIn(group.sent, group.of)})</PressAgain>
}
