import { useEffect, useRef } from 'react'
import clsx from 'clsx'
import {
  balanceText,
  evalNumber,
  evalText,
  evalVersusCount,
  movePoints,
  moveWhat,
  promotedText,
  statusText,
  tookText,
  verdictText,
  type CalcCount,
  type CalcLine,
  type CalcScore,
} from '../../lib/captureCalc'
import { Button } from '../ui/Button'

// The two-sided bar's half is full at this many points either way.
const BAR_FULL = 10

/**
 * The Capture Calculator's card (lib/captureCalc): where it started, the moves
 * with what each took, the balance on a two-sided bar, what changed hands,
 * whether the trades are finished, and the engine's view beside the count,
 * Repertoire Lab's card in this app's look. "Hide the count" (work it out in
 * your head first) hides the points, the balance, the engine and the verdict;
 * the moves and the status line stay.
 */
export function CaptureCalcCard({
  line,
  count,
  start,
  hidden,
  onHide,
  onGo,
  onDone,
  engine,
  flipped = false,
  className,
}: {
  line: CalcLine | null
  /** None when the position can't be played from (it isn't a legal position). */
  count: CalcCount | null
  /** "Start: this position, White to move". */
  start: string
  hidden: boolean
  onHide: (hide: boolean) => void
  /** Step the board to a point of the sequence (0: the start). */
  onGo: (at: number) => void
  onDone: () => void
  engine: { now: CalcScore | null; before: CalcScore | null }
  /** The board is seen from Black's side: the engine bar fills from the top. */
  flipped?: boolean
  className?: string
}) {
  const moves = line?.moves ?? []
  const at = count?.at ?? 0
  // The move the board is on stays in view in a long sequence, scrolled inside the list only.
  const listRef = useRef<HTMLOListElement>(null)
  useEffect(() => {
    const box = listRef.current
    const el = box?.querySelector<HTMLElement>('[aria-current="step"]')
    if (!box || !el) return
    const top = el.offsetTop - box.offsetTop
    if (top < box.scrollTop) box.scrollTop = top
    else if (top + el.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = top + el.offsetHeight - box.clientHeight
  }, [at, moves.length])

  if (!count) {
    return (
      <section aria-label="Capture Calculator" className={clsx('space-y-3 rounded-xl border border-line bg-surface p-4 shadow-card', className)}>
        <div className="flex items-center gap-2">
          <h2 className="flex-1 text-[12px] font-bold tracking-wider text-ink-3 uppercase">Capture Calculator</h2>
          <Button size="sm" variant="secondary" onClick={onDone}>
            Done
          </Button>
        </div>
        <p className="text-[14.5px] text-ink-2">This position can't be played out: it isn't a legal chess position (a king missing, say). Fix it in the editor, or step to a move of the answer.</p>
      </section>
    )
  }
  const bal = count.balance
  const fill = (Math.min(Math.abs(bal), BAR_FULL) / BAR_FULL) * 50
  const verdict = verdictText(count)
  const score = engine.now
  // Only once something has changed hands: before that there's no count to set against it.
  const versus = count.events > 0 ? evalVersusCount(bal, score) : null
  return (
    <section aria-label="Capture Calculator" className={clsx('flex gap-3 rounded-xl border border-line bg-surface p-4 shadow-card', className)}>
      {/* The engine's bar for the position the calculator is on: White's share fills from White's side. */}
      {!hidden && <EngineBar score={score} flipped={flipped} />}
      <div className="min-w-0 flex-1 space-y-3">
        <div className="flex items-center gap-2">
          <h2 className="flex-1 text-[12px] font-bold tracking-wider text-ink-3 uppercase">Capture Calculator</h2>
          <Button size="sm" variant="secondary" onClick={onDone} title="Turn off the Capture Calculator (V or Esc)">
            Done
          </Button>
        </div>
        <button
          type="button"
          aria-current={at === 0 ? 'step' : undefined}
          onClick={() => onGo(0)}
          className={clsx('w-full rounded-lg px-2 py-1 text-left text-[14px] font-semibold', at === 0 ? 'bg-accent-soft text-accent-strong' : 'text-ink-2 hover:bg-surface-2')}
        >
          {start}
        </button>
        {moves.length > 0 ? (
          <ol ref={listRef} className="max-h-56 space-y-0.5 overflow-y-auto">
            {moves.map((m, i) => {
              const what = moveWhat(m)
              const current = i === at - 1
              return (
                <li key={i}>
                  <button
                    type="button"
                    aria-current={current ? 'step' : undefined}
                    onClick={() => onGo(i + 1)}
                    className={clsx(
                      'flex w-full items-baseline gap-2 rounded-lg px-2 py-1 text-left text-[14px]',
                      current ? 'bg-accent-soft' : 'hover:bg-surface-2',
                      i >= at && 'opacity-45',
                    )}
                  >
                    <span className={clsx('shrink-0 font-mono text-[14px] text-ink', what && 'font-bold')}>{m.label}</span>
                    <span className="min-w-0 flex-1 truncate text-ink-2">{what}</span>
                    <span className="shrink-0 font-mono text-[13px] font-bold text-accent-strong tabular-nums">{hidden ? '' : movePoints(m)}</span>
                  </button>
                </li>
              )
            })}
          </ol>
        ) : (
          <p className="px-2 text-[14px] text-ink-3">Play moves for both sides on the board.</p>
        )}

        {hidden ? (
          <p className="rounded-lg bg-surface-2 px-3 py-2 text-[14px] text-ink-2">Count hidden: work it out in your head first.</p>
        ) : (
          <div>
            <div className="font-display text-[26px] leading-none font-bold text-ink" aria-live="polite">
              {balanceText(bal)}
            </div>
            <div className="mt-2 flex items-center gap-2 text-[12px] font-semibold text-ink-3" aria-hidden>
              <span>White</span>
              <span className="relative h-3 flex-1 overflow-hidden rounded-full bg-line-strong">
                {bal !== 0 && (
                  <span
                    className={clsx('absolute inset-y-0', bal > 0 ? 'bg-white' : 'bg-[#2b2b2b]')}
                    style={bal > 0 ? { right: '50%', width: `${fill}%` } : { left: '50%', width: `${fill}%` }}
                  />
                )}
                <span className="absolute inset-y-0 left-1/2 w-px bg-ink-3" />
              </span>
              <span>Black</span>
            </div>
          </div>
        )}

        {!hidden && (
          <div className="rounded-lg bg-surface-2 px-3 py-2 text-[14px]">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-[11px] font-bold tracking-wider text-ink-3 uppercase">Engine</span>
              {score ? (
                <>
                  <strong className="text-ink" aria-live="polite">
                    {evalText(score)}
                  </strong>
                  <span className="font-mono text-[13px] text-ink-3">{evalNumber(score)}</span>
                </>
              ) : (
                <span className="text-ink-3">working it out…</span>
              )}
            </div>
            {versus && <p className="mt-1 font-semibold text-warn">{versus}</p>}
            {at > 0 && engine.before && (
              <p className="mt-1 text-[13px] text-ink-3">
                Before these moves: {evalText(engine.before).replace(/^About/, 'about')} ({evalNumber(engine.before)}).
              </p>
            )}
          </div>
        )}

        {count.events > 0 && !hidden && (
          <div className="space-y-0.5 text-[13.5px] text-ink-2">
            {[tookText('w', count), promotedText('w', count), tookText('b', count), promotedText('b', count)]
              .filter((t): t is string => Boolean(t))
              .map((t) => (
                <div key={t}>{t}</div>
              ))}
          </div>
        )}

        <p className="text-[14.5px] text-ink">
          {statusText(count)}
          {verdict && !hidden && <strong> {verdict}</strong>}
        </p>
        <Button size="sm" variant="ghost" onClick={() => onHide(!hidden)}>
          {hidden ? 'Show the count' : 'Hide the count'}
        </Button>
      </div>
    </section>
  )
}

/** A thin evaluation bar: White's share of the height, the number at its end. */
function EngineBar({ score, flipped }: { score: CalcScore | null; flipped: boolean }) {
  const mate = score?.type === 'mate'
  const cp = score ? (mate ? (score.value > 0 ? 1500 : -1500) : score.value) : 0
  const pct = score ? 50 + 50 * (2 / (1 + Math.exp(-cp / 320)) - 1) : 50
  const white = Math.max(3, Math.min(97, pct))
  return (
    <div className="relative w-3 shrink-0 overflow-hidden rounded-full bg-[#2b2b2b]" aria-hidden title="Engine evaluation">
      <div className={clsx('absolute inset-x-0 bg-[#eeebe2] transition-[height] duration-300', flipped ? 'top-0' : 'bottom-0')} style={{ height: `${white}%` }} />
      <div className="absolute inset-x-0 top-1/2 h-px bg-[#c9a227]" />
    </div>
  )
}
