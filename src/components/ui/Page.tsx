import clsx from 'clsx'
import type { ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ChevronLeft, Home } from './Icons'
import { useOnline } from '../../lib/offline'

interface PageProps {
  title?: ReactNode
  /** Small line above the title — a student name, a lesson number. */
  eyebrow?: ReactNode
  /** Where the back chevron goes. Omit to hide it; -1 means history back. */
  back?: string | -1
  actions?: ReactNode
  /** Wide pages (the lesson table views) opt out of the reading-width container. */
  width?: 'reading' | 'wide' | 'full'
  children: ReactNode
  className?: string
}

// The word goes when a full bar on a phone has no room for it: it wraps below the chevron, out of sight.
const BACK = 'flex h-11 min-w-[26px] shrink flex-wrap items-center gap-x-0.5 overflow-hidden rounded-xl pl-1 text-[15px] font-medium text-accent-on-bg active:opacity-60'

/**
 * Standard screen frame: a sticky, translucent top bar under the status bar,
 * then content. Titles live in the content flow (not the bar) so they can be
 * large and wrap on a phone without fighting the back button for space.
 */
export function Page({ title, eyebrow, back, actions, width = 'reading', children, className }: PageProps) {
  const navigate = useNavigate()
  const container = width === 'reading' ? 'max-w-3xl' : width === 'wide' ? 'max-w-6xl' : 'max-w-none'

  return (
    <div className="min-h-svh">
      <header className="page-header pt-safe sticky top-0 z-30 border-b border-line bg-bg/85 backdrop-blur-md">
        <div className={clsx('mx-auto flex h-12 items-center gap-1 px-2', container)}>
          {/* Home first, in the corner where a thumb lands; Back beside it. */}
          {back !== undefined && back !== '/' && (
            <Link
              to="/"
              aria-label="Students"
              title="Students"
              className="grid h-11 w-11 place-items-center rounded-xl text-accent-on-bg active:opacity-60"
            >
              <Home size={21} />
            </Link>
          )}
          {back !== undefined ? (
            back === -1 ? (
              <button
                onClick={() => navigate(-1)}
                className={BACK}
              >
                <ChevronLeft size={22} className="h-11 shrink-0" />
                <span className="pr-3 leading-11">Back</span>
              </button>
            ) : (
              <Link
                to={back}
                className={BACK}
              >
                <ChevronLeft size={22} className="h-11 shrink-0" />
                <span className="pr-3 leading-11">Back</span>
              </Link>
            )
          ) : (
            <div className="w-2" />
          )}
          <div className="flex-1" />
          <div className="flex shrink-0 items-center gap-1">{actions}</div>
        </div>
      </header>

      <main className={clsx('mx-auto px-4 pt-4 pb-24', container, className)}>
        {(eyebrow || title) && (
          <div className="mb-5">
            {eyebrow && <p className="mb-1 text-[13px] font-semibold tracking-wide text-on-bg-2 uppercase">{eyebrow}</p>}
            {title && <h1 className="text-balance text-[28px] leading-tight font-bold tracking-tight text-on-bg">{title}</h1>}
          </div>
        )}
        {children}
      </main>
    </div>
  )
}

export function Card({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div {...rest} className={clsx('rounded-2xl border border-line bg-surface shadow-card', className)}>
      {children}
    </div>
  )
}

/** `tone="page"` for a label straight on the page background (Settings), where a skin's table may be dark. */
export function SectionLabel({ children, className, tone = 'card' }: { children: ReactNode; className?: string; tone?: 'card' | 'page' }) {
  return (
    <p className={clsx('mb-2 text-[12px] font-semibold tracking-wider uppercase', tone === 'page' ? 'text-on-bg-2' : 'text-ink-3', className)}>
      {children}
    </p>
  )
}

export function EmptyState({ title, body, action, tone = 'card' }: { title: string; body?: string; action?: ReactNode; tone?: 'card' | 'page' }) {
  // On the page's own background (a skin's table), the page's ink; on a card, the card's.
  return (
    <div className="rounded-2xl border border-dashed border-line-strong px-6 py-12 text-center">
      <p className={clsx('text-[15px] font-semibold', tone === 'page' ? 'text-on-bg' : 'text-ink')}>{title}</p>
      {body && <p className={clsx('mt-1 text-[14px]', tone === 'page' ? 'text-on-bg-2' : 'text-ink-3')}>{body}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  )
}

export function Spinner({ className }: { className?: string }) {
  return (
    <div
      className={clsx('h-6 w-6 animate-spin rounded-full border-2 border-line-strong border-t-accent', className)}
      role="status"
      aria-label="Loading"
    />
  )
}

/** Offline with nothing cached for this screen, the spinner would never end; say so instead. */
export function LoadingPage() {
  const online = useOnline()
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-4 px-6 text-center">
      <Spinner />
      {!online && (
        <p className="max-w-xs text-[14px] text-on-bg-2">
          You're offline and this screen hasn't been saved to the device yet. It will load when the connection returns.
        </p>
      )}
    </div>
  )
}
