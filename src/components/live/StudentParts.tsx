import type { MouseEvent, ReactNode, Ref } from 'react'
import clsx from 'clsx'
import { Button, LinkButton } from '../ui/Button'
import { FullscreenButton } from '../ui/FullscreenButton'
import { Video } from '../ui/Icons'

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

export const Title = ({ id, className, children }: { id?: string; className?: string; children: ReactNode }) => (
  <h1 id={id} className={clsx('font-display text-[26px] leading-[1.2] font-bold break-words text-ink', className)}>
    {children}
  </h1>
)

/** The one thing to press next. */
const BIG = '!text-[17px] !font-bold'
export function Big({ type = 'button', onClick, className, children }: { type?: 'button' | 'submit'; onClick?: () => void; className?: string; children: ReactNode }) {
  return (
    <Button type={type} variant="primary" size="lg" block className={clsx(BIG, className)} onClick={onClick}>
      <span>{children}</span>
    </Button>
  )
}

export const Small = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => (
  <button type="button" onClick={onClick} className="mt-1 -mb-2 block py-2.5 text-[14px] font-semibold text-ink-2 hover:text-ink">
    {children}
  </button>
)

// ---------- To the coach's Zoom meeting ----------
// Always an ordinary link that the child taps: a phone or computer hands it to the Zoom app, and this page stays where it is.

/** The coach's Zoom meeting, for a page of the lesson. */
export interface ZoomPart {
  link: string
  /** The page opens with it: nobody has gone there yet. */
  first: boolean
  /** "Join on Zoom" was pressed a moment ago, and nothing seems to have opened. */
  unopened: boolean
  onGo: () => void
  /** They say they're there. */
  onThere: () => void
}

/** A child presses long, and twice: no preview, no menu, no second tab. */
const PRESSED = {
  target: '_blank',
  rel: 'noopener noreferrer',
  draggable: false,
  onContextMenu: (e: MouseEvent) => e.preventDefault(),
}
const twice = (e: MouseEvent) => e.detail > 1

/** `onGo`: false, and Zoom stays closed. */
export function JoinOnZoom({ link, onGo, className, ref, children = 'Join on Zoom' }: { link: string; onGo?: () => boolean; className?: string; ref?: Ref<HTMLAnchorElement>; children?: ReactNode }) {
  return (
    <LinkButton
      ref={ref}
      href={link}
      {...PRESSED}
      variant="primary"
      size="lg"
      block
      icon={<Video size={22} className="shrink-0" />}
      className={clsx(BIG, 'select-none [-webkit-touch-callout:none]', className)}
      onClick={(e: MouseEvent) => {
        if (twice(e) || onGo?.() === false) e.preventDefault()
      }}
    >
      <span>{children}</span>
    </LinkButton>
  )
}

/** Back to the call, from the board. */
export const ZoomTool = ({ link }: { link: string }) => (
  <LinkButton href={link} {...PRESSED} size="sm" icon={<Video size={18} />} className="!h-11 select-none [-webkit-touch-callout:none]" onClick={(e: MouseEvent) => twice(e) && e.preventDefault()}>
    <span>Zoom</span>
  </LinkButton>
)

/** For when it doesn't: from a chat or mail app's own little browser, or with no Zoom on the device. */
export const NO_ZOOM = 'Zoom doesn’t open? Check that the Zoom app is on this device, or open this page in Safari or Chrome.'
