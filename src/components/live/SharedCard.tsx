import { useState } from 'react'
import clsx from 'clsx'
import { live } from '../../lib/live'
import { answerFrom, answerOn } from '../../lib/live/answer'
import { fenOf, marksAt, playMove, stepTo, turnOf, type LiveBoard } from '../../lib/live/board'
import { goingRound } from '../../lib/live/group'
import { namesOf } from '../../lib/live/names'
import { livePosition, type LessonPlace } from '../../lib/live/positions'
import type { Puzzle } from '../../types/domain'
import { stepLabel, type LineStep } from '../../lib/solution'
import { parsePlacement } from '../../lib/fen'
import { useGuardedPress } from '../../hooks/useGuardedPress'
import { useLiveInfo, useLiveView } from '../../hooks/useLive'
import { updateNow } from '../../lib/updates'
import { PaperCard } from '../lesson/Folder'
import { Button, IconButton } from '../ui/Button'
import { ChevronLeft, ChevronRight } from '../ui/Icons'
import { Note, Small } from './CoachParts'
import { LinkSheet } from './LinkSheet'
import { MoveStrip } from './MoveStrip'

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
  const [link, setLink] = useState(false)
  if (!info || !view) return null
  const { board, group } = view
  const { who, Who } = namesOf(info)
  const { turn, over } = turnOf(board)
  const problem = whyNot(board)
  const mine = marksAt(board, 'coach')
  // Always in the same places: a second tap on one never lands on the next.
  const arrows = (
    <>
      <Small on={drawing} onClick={onDraw} title="Drag from square to square, or tap one. (With a mouse, the right button always draws.)">
        {drawing ? 'Done drawing' : 'Draw arrows'}
      </Small>
      <Small onClick={() => live.marks({ arrows: [], highlights: [] })} disabled={!mine.arrows.length && !mine.highlights.length}>
        Clear my arrows
      </Small>
    </>
  )
  const trouble = (
    <>
      {view.oops && <Note text={`Something went wrong on ${group ? (group.trouble ? `${group.trouble}’s page` : 'one of their pages') : `${who}’s page`}. Ask them to reload it.`} detail={view.oops} />}
      {view.outdated && <Note text={group ? 'One of their pages is newer than this app.' : `${who}’s page is newer than this app.`} action="Update now" onAction={() => void updateNow()} />}
    </>
  )
  // The board stands still while the group is choosing a move.
  if (group?.round?.open) {
    return (
      <PaperCard className={className}>
        <div className="px-3 py-2">
          <div className="flex flex-wrap items-center gap-x-4 px-1">{arrows}</div>
          <p className="px-1 pb-1 text-[13px] text-ink-3">The board stands still until time’s up. What you draw is a hint for everyone.</p>
          {trouble}
        </div>
      </PaperCard>
    )
  }
  const atBoard = group?.children.find((c) => c.seat === group.turn)?.name
  // Going round the group, the answer comes from the group's card: until it has been shown there's no playing it here.
  const round = group && goingRound(group, board)
  const later = round && position ? answerFrom(round.base, position) !== null : false
  // (In a group a child can move only once their name is tapped.)
  const none = `No moves yet: play one, or ${!group ? 'let them' : atBoard ? `let ${atBoard}` : 'tap a name'}.`
  const strip = (className: string) => <MoveStrip board={board} onGo={live.step} empty={none} className={className} />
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
          {later ? strip('min-w-0 flex-1 self-center') : position ? <AnswerButton {...position} board={board} name={who} group={Boolean(group)} /> : <span className="flex-1" />}
        </div>
        {!later && strip('mt-2')}
        <p className="px-1 pt-1 text-[13px] text-ink-3">
          {over
            ? over === 'checkmate'
              ? 'Checkmate.'
              : 'Stalemate.'
            : (problem ?? `${turn === 'b' ? 'Black' : 'White'} to move. ${atBoard ? `${atBoard} has the pieces, and so do you.` : `${Who} plays ${board.side === 'b' ? 'Black' : 'White'}.`}`)}
        </p>
        {/* Nobody has come yet: the link at hand, for when they can't find it. (The group's card has theirs.) */}
        {view.student === 'none' && !group && (
          <Note text={`${who} isn’t here yet${view.trying ? ': the moves you try now stay on this screen' : ''}.`} action={`${who}’s link`} onAction={() => setLink(true)} />
        )}
        {group && view.trying && <Note text="The moves you try now stay on this screen." />}
        <LinkSheet open={link} onClose={() => setLink(false)} />
        {view.undo && (
          <Note
            text={view.undo.by === 'student' ? `${view.undo.name ?? Who} played ${view.undo.label}.` : view.undo.label ? `You played ${view.undo.label}.` : 'Started over.'}
            action="Undo"
            onAction={live.undo}
          />
        )}
        {position && info.at && info.at.start !== livePosition(position.place, position.puzzle, position.step).start && (
          <Note text={`You changed this position. ${Who} still has it as it was.`} action={`Send it to ${who}`} onAction={() => live.share(livePosition(position.place, position.puzzle))} />
        )}
        {trouble}
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 px-1">
          {arrows}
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

/** The only way the answer gets onto the shared board: one move at a time, named. */
function AnswerButton({
  puzzle,
  steps,
  place,
  step,
  board,
  name,
  group,
  hidden,
}: {
  puzzle: Puzzle
  steps: LineStep[]
  place: LessonPlace
  step: number
  board: LiveBoard
  name: string
  /** “the group”: too long for a phone's button. */
  group: boolean
  hidden?: boolean
}) {
  const { on, at } = answerOn(board, steps, step)
  const next = steps[at + 1]
  const from = stepTo(board, at - step)
  // The other side's reply is the one to press; the student's own move is theirs to find first.
  const reply = turnOf(from).turn !== board.side
  // A press meant for what it said before does nothing: one that began before it changed, or a double tap's second,
  // now that it has just come up or names the student's own move. (A reply to their move can be pressed at once.)
  const { counts, onPointerDown } = useGuardedPress(`${board.id}:${at}:${on}`, reply ? 100 : 700)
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
      onPointerDown={onPointerDown}
      onClick={(e) => {
        if (!counts(e)) return
        // A recorded answer that can't be played out (a move typed for the wrong square): the position after it instead.
        if (!plays) return void live.share(livePosition(place, puzzle, next.index))
        if (!on) live.step(at - step)
        live.play(next.san ?? '')
      }}
    >
      <span className="truncate">
        {!plays ? (hidden ? 'Show what comes next' : `Show it after ${move}`) : on ? (hidden ? 'Play the next move' : `Play ${move}`) : hidden ? 'Take back, play on' : `Take back, play ${move}`}
        {plays && on && !hidden && <span className={clsx(group && 'max-sm:hidden')}> for {name}</span>}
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
