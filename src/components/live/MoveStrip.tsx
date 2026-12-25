import { useEffect, useRef } from 'react'
import clsx from 'clsx'
import { movesOf, type LiveBoard } from '../../lib/live/board'

/**
 * The moves played on the shared board, on one line that never changes height
 * (the screen mustn't jump as moves come in), or wrapped where there's room.
 * The one the board stands on stays in view. With `onGo` (the coach) a tap
 * goes there.
 */
export function MoveStrip({
  board,
  onGo,
  empty,
  beside,
  className,
}: {
  board: LiveBoard
  onGo?: (at: number) => void
  /** Shown before the first move. */
  empty: string
  /** On a screen on its side the strip is beside the board, with room for more lines. */
  beside?: boolean
  className?: string
}) {
  const strip = useRef<HTMLDivElement>(null)
  const moves = movesOf(board)
  useEffect(() => {
    const box = strip.current
    const chip = box?.querySelector<HTMLElement>('[aria-current="step"]')
    if (!box) return
    // The strip is the chips' offset parent: their offsets are within it. (Wrapped onto lines, it scrolls down instead.)
    const { offsetLeft: x = 0, offsetTop: y = 0, offsetWidth: w = 0, offsetHeight: h = 0 } = chip ?? {}
    const { scrollLeft, scrollTop, clientWidth, clientHeight } = box
    const inView = x >= scrollLeft && x + w <= scrollLeft + clientWidth && y >= scrollTop && y + h <= scrollTop + clientHeight
    if (!inView) box.scrollTo({ left: x - (clientWidth - w) / 2, top: y - (clientHeight - h) / 2, behavior: 'smooth' })
  }, [board.at, moves.length])
  const chip = 'shrink-0 rounded-lg px-2 py-1 font-mono text-[15px] font-semibold whitespace-nowrap transition'
  return (
    <div
      ref={strip}
      className={clsx(
        // (Safari would let two fingers in here zoom the page, whatever the page itself says.)
        'relative flex h-9 touch-pan-x touch-pan-y items-center gap-0.5 overflow-x-auto [scrollbar-width:none]',
        beside && 'side:h-auto side:max-h-[38svh] side:min-h-9 side:flex-wrap side:overflow-y-auto',
        className,
      )}
    >
      {moves.length === 0 && <span className={clsx('truncate px-1 text-[14px] text-ink-2', beside && 'side:whitespace-normal')}>{empty}</span>}
      {moves.map((m, i) => {
        // "1." before White's moves, "1..." before Black's only when it comes first.
        const number = m.color === 'w' || i === 0 ? m.label.slice(0, m.label.length - m.san.length) : ''
        const text = (
          <>
            {number && <span className="mr-0.5 text-[12px] font-normal opacity-70">{number.trim()}</span>}
            {m.san}
          </>
        )
        const here = i + 1 === board.at
        const look = clsx(chip, here ? 'bg-accent text-accent-ink' : i + 1 > board.at ? 'text-ink-2' : 'text-ink')
        // (Never translated: a browser that does it puts its own text in place of React's, and the strip would go on showing an old move.)
        return onGo ? (
          <button key={i} type="button" translate="no" aria-current={here ? 'step' : undefined} onClick={() => onGo(i + 1)} className={clsx(look, !here && 'hover:bg-surface-2')}>
            {text}
          </button>
        ) : (
          <span key={i} translate="no" aria-current={here ? 'step' : undefined} className={look}>
            {text}
          </span>
        )
      })}
    </div>
  )
}
