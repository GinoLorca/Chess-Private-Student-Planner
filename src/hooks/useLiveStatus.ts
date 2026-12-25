import { useEffect, useState } from 'react'
import { groupLight, type Light } from '../lib/live/coachWords'
import type { HostView } from '../lib/live/host'
import { namesOf } from '../lib/live/names'
import type { LiveInfo } from '../lib/live/session'
import { useLiveInfo, useLiveView } from './useLive'

function statusOf(info: LiveInfo, view: HostView): Light {
  const { who: name } = namesOf(info)
  if (info.taking) return { tone: 'wait', text: 'Taking over…' }
  if (info.phase === 'elsewhere') return { tone: 'wait', text: info.otherHere ? `Another device is running ${name}’s board` : `Another device was running ${name}’s board` }
  if (!view.joined) return navigator.onLine ? { tone: 'wait', text: info.phase === 'starting' ? 'Connecting…' : 'Reconnecting…' } : { tone: 'bad', text: 'You’re offline' }
  if (info.phase === 'starting') return { tone: 'wait', text: 'Connecting…' }
  if (view.group) return groupLight(view.group, view.preview)
  if (view.student === 'here') {
    if (view.behind) return { tone: 'wait', text: `${name}’s board is catching up` }
    return { tone: 'good', text: view.screens > 1 ? `${name}’s here · ${view.screens} screens` : `${name}’s here` }
  }
  if (view.student === 'away') return { tone: 'wait', text: `${name}’s in another app` }
  if (view.student === 'lost') return { tone: 'bad', text: `Lost ${name}` }
  return { tone: 'wait', text: view.preview ? 'Only your own preview is open' : `Waiting for ${name}` }
}

/** Good news shows at once; anything else once it has lasted a moment, so a hiccup doesn't flicker. */
function useSteady(status: Light | null): Light | null {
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
export function useLiveStatus(): Light | null {
  const info = useLiveInfo()
  const view = useLiveView()
  return useSteady(info && view ? statusOf(info, view) : null)
}

/** They see the shared board: the light says so. (In a group, whoever of them is in: that one isn't is another matter. A page that's still asking for a name has no board yet.) */
export function useSeen(): boolean {
  const good = useLiveStatus()?.tone === 'good'
  const view = useLiveView()
  return view?.group ? view.joined && (view.group.watching > 0 || view.group.children.some((c) => c.light === 'here')) : good
}
