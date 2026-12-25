import type { ReactNode } from 'react'
import { Button } from '../ui/Button'
import { FullscreenButton } from '../ui/FullscreenButton'

// Small parts of the student's page, the same in a one-to-one lesson and in a group.

/** The light beside the words: all is well, something is on its way, it's over. */
export function Light({ tone, className }: { tone: 'good' | 'wait' | 'over'; className: string }) {
  return <span aria-hidden className={className} style={{ background: LIGHTS[tone] }} />
}
const LIGHTS = { good: '#2e9b4e', wait: '#e0a800', over: '#8a8a84' }

export function Tool({ on, onClick, children }: { on?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Button size="sm" aria-pressed={on} variant={on ? 'primary' : 'secondary'} className="!h-11" onClick={onClick}>
      {/* (An element of its own: a browser that translates the page would leave a bare "Draw arrows" there while drawing.) */}
      <span>{children}</span>
    </Button>
  )
}

/** An iPad leaves full screen at the first drag downward, a piece's too, and a page can't prevent it (WebKit bug 264215). */
const LEAVES_FULLSCREEN = navigator.maxTouchPoints > 0 && /iPad|Macintosh/.test(navigator.userAgent)
export const FullScreenTool = () => (LEAVES_FULLSCREEN ? null : <FullscreenButton className="!h-11" />)

export function Hint({ children }: { children: ReactNode }) {
  return <p className="rounded-xl bg-surface-2 px-3 py-2 text-[14px] text-ink">{children}</p>
}
