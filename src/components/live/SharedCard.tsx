import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { live } from '../../lib/live'
import { fenOf, followsAnswer, marksAt, playMove, stepTo, turnOf, type LiveBoard } from '../../lib/live/board'
import { livePosition, type LessonPlace } from '../../lib/live/positions'
import type { Puzzle } from '../../types/domain'
import { stepLabel, type LineStep } from '../../lib/solution'
import { parsePlacement } from '../../lib/fen'
import { useLiveInfo, useLiveView } from '../../hooks/useLive'
import { updateNow } from '../../lib/updates'
import { PaperCard } from '../lesson/Folder'
import { Button, IconButton } from '../ui/Button'
import { ChevronLeft, ChevronRight } from '../ui/Icons'
import { LinkSheet } from './LinkSheet'
import { MoveStrip } from './MoveStrip'
import { firstName } from './LiveLight'

/** How far the answer has been played on a board that started after `step` of its moves. */
export function answerOn(board: LiveBoard, steps: LineStep[], step: number) {
  const here = followsAnswer(board, steps.slice(step + 1).map((s) => s.san ?? ''))
  /** The board stands on the answer, after this many moves of it in all; or left it there. */
  return { on: here.on, at: step + here.played }
}

/** Why nothing can be played in a position, or null. */
function whyNot(board: LiveBoard): string | null {
  if (turnOf(board).turn) return null
  const pieces = Object.values(parsePlacement(fenOf(board)))
  const kings = pieces.includes('wK') && pieces.includes('bK')
  return kings ? 'Arrows only: this position isn’t a legal one, so no moves can be played.' : 'Arrows only: a king is missing, so no moves can be played.'
}

/**
 * What the coach does with the shared board: along its moves, the answer's
 * next move, the arrows prepared for it, and everything the student did there.
 */
export function SharedCard({
  position,
  drawing,
  onDraw,
  className,
}: {
  /** The position it is and where that stands; without one, just the board (a position this device doesn't have). */
  position?: { puzzle: Puzzle; steps: LineStep[]; place: LessonPlace; step: number; /** The answer isn't to be named: the coach's screen may be shared. */ hidden?: boolean }
  /** A finger on the board draws, from any piece, instead of moving it. */
  drawing: boolean
  onDraw: () => void
  className?: string
}) {
  const info = useLiveInfo()
  const view = useLiveView()
  if (!info || !view) return null
  const { board } = view
  const name = firstName(info.student.name)
  const { turn, over } = turnOf(board)
  const problem = whyNot(board)
  const mine = marksAt(board, 'coach')
  return (
    <PaperCard className={className}>
      <div className="p-3">
        <div className="flex gap-2">
          <IconButton label="Back a move" className="h-12 w-12 shrink-0 border border-line-strong bg-surface-2" onClick={() => live.step(board.at - 1)} disabled={board.at === 0}>
            <ChevronLeft />
          </IconButton>
          <IconButton label="Forward a move" className="h-12 w-12 shrink-0 border border-line-strong bg-surface-2" onClick={() => live.step(board.at + 1)} disabled={board.at >= board.sans.length}>
            <ChevronRight />
          </IconButton>
          {position ? <AnswerButton {...position} board={board} name={name} /> : <span className="flex-1" />}
        </div>
        <MoveStrip board={board} onGo={live.step} empty="No moves yet: play one, or let them." className="mt-2" />
        <p className="px-1 pt-1 text-[13px] text-ink-3">
          {over ? (over === 'checkmate' ? 'Checkmate.' : 'Stalemate.') : (problem ?? `${turn === 'b' ? 'Black' : 'White'} to move. ${name} plays ${board.side === 'b' ? 'Black' : 'White'}.`)}
        </p>
        {view.student === 'none' && <Waiting name={name} trying={view.trying} />}
        {view.undo && (
          <Note
            text={view.undo.by === 'student' ? `${name} played ${view.undo.label}.` : view.undo.label ? `You played ${view.undo.label}.` : 'Started over.'}
            action="Undo"
            onAction={live.undo}
          />
        )}
        {position && info.at && info.at.start !== livePosition(position.place, position.puzzle, position.step).start && (
          <Note text={`You changed this position. ${name} still has it as it was.`} action={`Send it to ${name}`} onAction={() => live.share(livePosition(position.place, position.puzzle))} />
        )}
        {view.oops && <Note text={`Something went wrong on ${name}’s page. Ask them to reload it.`} detail={view.oops} />}
        {view.outdated && <Note text={`${name}’s page is newer than this app.`} action="Update now" onAction={() => void updateNow()} />}
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 px-1">
          <Small on={drawing} onClick={onDraw} title="Drag from square to square, or tap one. (With a mouse, the right button always draws.)">
            {drawing ? 'Done drawing' : 'Draw arrows'}
          </Small>
          {/* Always in the same places: a second tap on one never lands on the next. */}
          <Small onClick={() => live.marks({ arrows: [], highlights: [] })} disabled={!mine.arrows.length && !mine.highlights.length}>
            Clear my arrows
          </Small>
          <Small onClick={() => live.step(0)} disabled={board.at === 0}>
            To the start
          </Small>
          <Small
            onClick={live.reset}
            title="Every move and drawing off the board"
            disabled={!board.sans.length && !Object.keys(board.marks.coach).length && !Object.keys(board.marks.student).length}
          >
            Start over
          </Small>
          {position && <PreparedMarks {...position} board={board} />}
        </div>
      </div>
    </PaperCard>
  )
}

/** Nobody has come yet: the link at hand, for when they can't find it. */
function Waiting({ name, trying }: { name: string; trying: boolean }) {
  const [link, setLink] = useState(false)
  return (
    <>
      <Note text={`${name} isn’t here yet${trying ? ': the moves you try now stay on this screen' : ''}.`} action={`${name}’s link`} onAction={() => setLink(true)} />
      <LinkSheet open={link} onClose={() => setLink(false)} />
    </>
  )
}

/** The only way the answer gets onto the shared board: one move at a time, named. */
function AnswerButton({
  puzzle,
  steps,
  place,
  step,
  board,
  name,
  hidden,
}: {
  puzzle: Puzzle
  steps: LineStep[]
  place: LessonPlace
  step: number
  board: LiveBoard
  name: string
  hidden?: boolean
}) {
  const { on, at } = answerOn(board, steps, step)
  const next = steps[at + 1]
  const from = stepTo(board, at - step)
  // The other side's reply is the one to press; the student's own move is theirs to find first.
  const reply = turnOf(from).turn !== board.side
  // A press meant for what it said before does nothing: one that began before it changed, or a double tap's second,
  // now that it has just come up or names the student's own move. (A reply to their move can be pressed at once.)
  const stands = `${board.id}:${at}:${on}`
  const said = useRef<string | null>(null)
  const counts = useRef(0)
  const began = useRef(0)
  useEffect(() => {
    if (said.current === stands) return
    counts.current = performance.now() + (said.current === null || !reply ? 700 : 100)
    said.current = stands
  }, [stands, reply])
  const block = 'h-12 min-w-0 flex-1 px-3'
  if (!next) {
    return (
      <Button variant="soft" className={block} disabled>
        {steps.length > 1 ? 'End of the answer' : 'No answer recorded'}
      </Button>
    )
  }
  const move = `${stepLabel(puzzle, next.index)} ${next.san}`
  const plays = playMove(from, next.san ?? '') !== null
  return (
    <Button
      variant={on && reply ? 'primary' : 'secondary'}
      className={block}
      onPointerDown={() => {
        began.current = performance.now()
      }}
      onClick={(e) => {
        // (Pressed with a key, there's no pointer: detail is 0.)
        if ((e.detail ? began.current : performance.now()) < counts.current) return
        // A recorded answer that can't be played out (a move typed for the wrong square): the position after it instead.
        if (!plays) return void live.share(livePosition(place, puzzle, next.index))
        if (!on) live.step(at - step)
        live.play(next.san ?? '')
      }}
    >
      <span className="truncate">
        {!plays ? (hidden ? 'Show what comes next' : `Show it after ${move}`) : on ? (hidden ? 'Play the next move' : `Play ${move} for ${name}`) : hidden ? 'Take back, play on' : `Take back, play ${move}`}
      </span>
    </Button>
  )
}

/** The arrows the coach prepared for this position, or this move of the answer: on the shared board only when they say so. */
function PreparedMarks({ steps, step, board }: { steps: LineStep[]; step: number; board: LiveBoard }) {
  const { on, at } = answerOn(board, steps, step)
  const { arrows = [], highlights = [] } = steps[at] ?? {}
  const mine = marksAt(board, 'coach')
  const newArrows = arrows.filter((a) => !mine.arrows.some((b) => a.startSquare === b.startSquare && a.endSquare === b.endSquare))
  const newHighlights = highlights.filter((h) => !mine.highlights.some((b) => h.square === b.square))
  if (!on || (!newArrows.length && !newHighlights.length)) return null
  return <Small onClick={() => live.marks({ arrows: [...mine.arrows, ...newArrows], highlights: [...mine.highlights, ...newHighlights] })}>Show my prepared arrows</Small>
}

function Small({ on, onClick, title, disabled, children }: { on?: boolean; onClick: () => void; title?: string; disabled?: boolean; children: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      disabled={disabled}
      aria-pressed={on}
      className={clsx('min-h-9 text-[13px] font-semibold disabled:opacity-40', on ? 'rounded-lg bg-accent px-2.5 text-accent-ink' : 'text-ink-2 hover:text-ink')}
    >
      {children}
    </button>
  )
}

function Note({ text, detail, action, onAction }: { text: string; detail?: string; action?: string; onAction?: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="mt-2 rounded-xl bg-surface-2 px-3 py-1.5 text-[14px] text-ink">
      <p className="flex min-h-8 items-center gap-2">
        <span className="min-w-0 flex-1">{text}</span>
        {action && (
          <button type="button" onClick={onAction} className="-my-1 h-10 shrink-0 px-1 font-semibold text-accent-strong">
            {action}
          </button>
        )}
        {detail && (
          <button type="button" onClick={() => setOpen(!open)} className="-my-1 h-10 shrink-0 px-1 font-semibold text-ink-3">
            {open ? 'Less' : 'Details'}
          </button>
        )}
      </p>
      {open && <p className="pb-1 font-mono text-[12px] break-words text-ink-3">{detail}</p>}
    </div>
  )
}
