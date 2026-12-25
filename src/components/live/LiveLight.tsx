import { useEffect, useState } from 'react'
import clsx from 'clsx'
import type { HostView } from '../../lib/live/host'
import type { LiveInfo } from '../../lib/live/session'
import { shortName } from '../../lib/schedule'
import { useLiveInfo, useLiveView } from '../../hooks/useLive'

/** What the coach calls the student, as on the schedule: a nickname, else the first name. */
export const firstName = (name: string) => shortName(name).trim() || 'your student'

interface Status {
  /** Fine, on its way, or something for the coach to look at. */
  tone: 'good' | 'wait' | 'bad'
  text: string
}
const COLORS = { good: '#2e9b4e', wait: '#e0a800', bad: '#d64545' }

function statusOf(info: LiveInfo, view: HostView): Status {
  const name = firstName(info.student.name)
  if (info.taking) return { tone: 'wait', text: 'Taking over…' }
  if (info.phase === 'elsewhere') return { tone: 'wait', text: info.otherHere ? `Another device is running ${name}’s board` : `Another device was running ${name}’s board` }
  if (!view.joined) return navigator.onLine ? { tone: 'wait', text: info.phase === 'starting' ? 'Connecting…' : 'Reconnecting…' } : { tone: 'bad', text: 'You’re offline' }
  if (info.phase === 'starting') return { tone: 'wait', text: 'Connecting…' }
  if (view.student === 'here') {
    if (view.behind) return { tone: 'wait', text: `${name}’s board is catching up` }
    return { tone: 'good', text: view.screens > 1 ? `${name}’s here · ${view.screens} screens` : `${name}’s here` }
  }
  if (view.student === 'away') return { tone: 'wait', text: `${name}’s in another app` }
  if (view.student === 'lost') return { tone: 'bad', text: `Lost ${name}` }
  return { tone: 'wait', text: view.preview ? 'Only your own preview is open' : `Waiting for ${name}` }
}

/** Good news shows at once; anything else once it has lasted a moment, so a hiccup doesn't flicker. */
function useSteady(status: Status | null): Status | null {
  const [shown, setShown] = useState(status)
  const settled = !status || !shown || status.tone === 'good' || status.text === shown.text
  useEffect(() => {
    const t = window.setTimeout(() => setShown(status), settled ? 0 : 1500)
    return () => window.clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status?.text])
  return settled ? status : shown
}

/** How the lesson stands, as the light says it. */
export function useLiveStatus(): Status | null {
  const info = useLiveInfo()
  const view = useLiveView()
  return useSteady(info && view ? statusOf(info, view) : null)
}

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
