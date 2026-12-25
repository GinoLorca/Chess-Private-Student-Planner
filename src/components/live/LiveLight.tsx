import clsx from 'clsx'
import { COLORS } from '../../lib/live/coachWords'
import { useLiveStatus } from '../../hooks/useLiveStatus'

/** The coach's light: whether the student has the board, in a word. */
export function LiveLight({ className }: { className?: string }) {
  const status = useLiveStatus()
  if (!status) return null
  return (
    <span role="status" className={clsx('flex min-w-0 items-center gap-2 text-[14px] font-semibold', className)}>
      <span aria-hidden className={clsx('h-2.5 w-2.5 shrink-0 rounded-full', status.tone === 'wait' && 'animate-pulse')} style={{ background: COLORS[status.tone] }} />
      <span className="truncate">{status.text}</span>
    </span>
  )
}
