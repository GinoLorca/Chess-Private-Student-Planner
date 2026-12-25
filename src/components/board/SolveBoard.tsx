import { useEffect, useRef } from 'react'
import type { Orientation } from '../../lib/fen'
import type { Solve } from '../../hooks/useSolve'
import type { BoardArrow, BoardHighlight } from '../../types/domain'
import { MoveBoard } from './MoveBoard'
import { Button, IconButton } from '../ui/Button'
import { Eye, Refresh } from '../ui/Icons'

/** The live board. It owns its pointer, so page swipes don't fight piece drags. */
export function SolveBoardView({
  solve,
  orientation,
  className,
  arrows,
  highlights,
  onSelect,
}: {
  solve: Solve
  orientation: Orientation
  className?: string
  /** Shown on the board (a coach's, from a student link). */
  arrows?: BoardArrow[]
  highlights?: BoardHighlight[]
  /** The piece picked up, or none (sent to the coach from a student link). */
  onSelect?: (square: string | null) => void
}) {
  const { current, wrong, misses, solved, tryMove } = solve
  const lastMove = current.from && current.to ? { from: current.from, to: current.to } : null
  const ref = useRef<HTMLDivElement>(null)
  // A wrong move shakes the board. As a transform-only animation the
  // browser runs it on the GPU; moved from script frame by frame, Safari
  // redrew the whole board (every square and glowing piece) on every frame
  // of it, the stutter Chess Arcade found in its own miss flash.
  useEffect(() => {
    if (!wrong || !misses || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    ref.current?.animate(SHAKE, { duration: 400, easing: 'ease-out' })
  }, [wrong, misses])
  return (
    <div ref={ref} className={className} data-swipe-own>
      <MoveBoard fen={current.fen} orientation={orientation} lastMove={lastMove} onMove={tryMove} disabled={solved} arrows={arrows} highlights={highlights} onSelect={onSelect} />
    </div>
  )
}

const SHAKE: Keyframe[] = [0, -12, 12, -7, 7, 0].map((x) => ({ transform: `translateX(${x}px)` }))

/** The moves played so far, the last wrong try struck through, and the stamp once it's played out. */
export function SolveStatus({
  solve,
  label,
  onReveal,
}: {
  solve: Solve
  /** The move number for a step, e.g. "1." or "1…". */
  label: (index: number) => string
  /** Shown once solved, to bring the answer and explanation back. */
  onReveal?: () => void
}) {
  const { steps, step, wrong, misses, solved, reset } = solve
  return (
    <div className="flex min-h-9 flex-wrap items-center gap-2" aria-live="polite">
      {solved && (
        <span
          className="inline-block shrink-0 -rotate-6 rounded-md border-[3px] px-2 py-px font-display text-[16px] font-bold tracking-[0.12em] uppercase"
          style={{ color: 'var(--stamp-taught)', borderColor: 'var(--stamp-taught)' }}
        >
          Solved
        </span>
      )}
      {/* (Never translated: a browser that does it puts its own text in place of React's, and the first move would stay the only one.) */}
      <p translate="no" className="min-w-[8rem] flex-1 font-mono text-[15px] leading-snug font-semibold text-ink-2">
        {steps
          .slice(1, step + 1)
          .map((s) => `${label(s.index)} ${s.san}`)
          .join('  ')}
        {wrong && <span className="ml-2 text-danger line-through">{wrong}</span>}
      </p>
      {solved && misses > 0 && <span className="shrink-0 text-[12.5px] text-ink-3 tabular-nums">{misses} ✗</span>}
      {solved && onReveal && (
        <Button size="sm" variant="soft" icon={<Eye size={15} />} onClick={onReveal}>
          Answer
        </Button>
      )}
      {(step > 0 || misses > 0) && (
        <IconButton label="Start again" className="-mr-1 h-9 w-9 shrink-0 text-ink-3" onClick={reset}>
          <Refresh size={17} />
        </IconButton>
      )}
    </div>
  )
}
