import { fenOf, marksAt, movesOf, placeOf, type LiveBoard, type Marks, type Place, type Who } from '../../lib/live/board'
import type { Orientation } from '../../lib/fen'
import type { BoardHighlight } from '../../types/domain'
import { PENS } from '../../lib/pens'
import { useMoveSound } from '../../analysis/sound'
import { MoveBoard, PickOverlay } from '../board/MoveBoard'
import { Button } from '../ui/Button'
import { ScreenBoundary } from '../ui/ScreenBoundary'

/** The student draws in blue, the coach in their own colours: on both screens it's plain who drew what. */
const STUDENT_PEN = PENS.find((p) => p.id === 'blue')

interface Props {
  board: LiveBoard
  /** Whose screen this is. */
  who: Who
  orientation: Orientation
  /** Both come with the board as it was when the piece or the pen went down. */
  onPlay: (san: string, place: Place) => void
  onMarks: (patch: Partial<Marks>, place: Place) => void
  /** The piece the other side has picked up. */
  picked?: string | null
  onPick?: (square: string | null) => void
  /** Drawing with a finger, no resting first. */
  drawAtOnce?: boolean
  /** No moves on it. (The coach's, while the group is choosing one.) */
  disabled?: boolean
  /** Pieces only; with `disabled` it's just to look at (a child in a group whose turn it isn't). */
  noDrawing?: boolean
  /** It makes no sound of its own: in a group every microphone would send it round Zoom. */
  silent?: boolean
  className?: string
}

/**
 * The board of a live lesson, the same on both sides: either one plays any
 * legal move on it, and everything drawn shows on both. Each side's marks are
 * its own: the other can't change them, and no tap wipes anything.
 *
 * One that can't be drawn says so in its place; the lesson carries on around
 * it, and the next move or position has another go.
 */
export function SharedBoard({ onBroken, ...props }: Props & { onBroken?: (error: unknown) => void }) {
  return (
    <ScreenBoundary at={placeKey(props.board)} onError={onBroken} fallback={<BrokenBoard />}>
      <Board {...props} />
    </ScreenBoundary>
  )
}
const placeKey = (board: LiveBoard) => `${board.id}|${board.sans.slice(0, board.at).join(' ')}`

function BrokenBoard() {
  return (
    <div className="grid aspect-square place-items-center rounded-xl border border-line bg-surface p-6 text-center">
      <div>
        <p className="text-[17px] text-ink">Something went wrong with this board.</p>
        <Button variant="primary" className="mt-4" onClick={() => window.location.reload()}>
          Reload
        </Button>
      </div>
    </div>
  )
}

function Board({ board, who, orientation, onPlay, onMarks, picked, onPick, drawAtOnce, disabled, noDrawing, silent, className }: Props) {
  const fen = fenOf(board)
  const place = placeOf(board)
  const last = movesOf(board)[board.at - 1]
  const mine = marksAt(board, who)
  const theirs = marksAt(board, who === 'coach' ? 'student' : 'coach')
  useMoveSound(placeKey(board), silent ? undefined : last?.san)
  return (
    <div className={className} data-swipe-own>
      <MoveBoard
        fen={fen}
        orientation={orientation}
        lastMove={last ? { from: last.from, to: last.to } : null}
        onMove={(san) => onPlay(san, place)}
        disabled={disabled}
        noDrawing={noDrawing}
        onSelect={onPick}
        arrows={mine.arrows}
        highlights={mine.highlights}
        onArrowsChange={(arrows) => onMarks({ arrows }, place)}
        onHighlightsChange={(highlights) => onMarks({ highlights }, place)}
        clearOnClick={false}
        shared={{
          arrows: theirs.arrows,
          highlights: theirs.highlights.map((h) => both(h, mine.highlights, who)),
          // The same on both screens: the coach's arrow over the student's; a square both have marked, half and half.
          over: { arrows: who === 'student', highlights: true },
          pen: who === 'student' ? STUDENT_PEN : undefined,
          drawAtOnce,
          movesFirst: who === 'student',
          overlay: picked ? <PickOverlay fen={fen} square={picked} orientation={orientation} /> : null,
          still: disabled && who === 'coach',
        }}
      />
    </div>
  )
}

function both(theirs: BoardHighlight, mine: BoardHighlight[], who: Who): BoardHighlight {
  const own = mine.find((h) => h.square === theirs.square)
  if (!own || own.color === theirs.color) return theirs
  const [coach, student] = who === 'coach' ? [own, theirs] : [theirs, own]
  return { ...theirs, color: `linear-gradient(135deg, ${coach.color} 50%, ${student.color} 50%)` }
}
