import { live } from '../../lib/live'
import { marksAt, movesOf, type Marks } from '../../lib/live/board'
import { goingRound } from '../../lib/live/group'
import { namesOf } from '../../lib/live/names'
import { livePosition, type LessonPlace } from '../../lib/live/positions'
import { andHold } from '../../lib/holdTaps'
import type { Puzzle } from '../../types/domain'
import { useLiveInfo, useLiveView } from '../../hooks/useLive'
import { PaperCard } from '../lesson/Folder'
import { Button } from '../ui/Button'
import { ChevronLeft } from '../ui/Icons'

/** Where the coach's own board stands: the moves that lead there from the position's start, the last one's name, and what they drew. */
export interface OwnLook {
  /** Null where the shared board can't follow (a threat in the text). */
  moves: string[] | null
  upTo: string
  /** How many of them are the answer's (all but a side line's). */
  step: number
  drawn: Marks
}

/**
 * During a live lesson, on a board only the coach sees: back to the shared one,
 * or this position to the student. The first button never gives anything away;
 * the answer, or a line from the notes, goes over only by its last move's name.
 */
export function PrivateCard({ puzzle, place, look, onBack, className }: { puzzle: Puzzle; place: LessonPlace; look: OwnLook; onBack: () => void; className?: string }) {
  const info = useLiveInfo()
  const view = useLiveView()
  if (!info || info.phase === 'elsewhere') return null
  const { who, Who } = namesOf(info)
  const at = info.at?.key === puzzle.id ? info.at : null
  // Put up from after a move that couldn't be played: the position itself is still to be sent.
  const later = at !== null && at.step > 0
  // (Changed since it was sent, it's another position again.)
  const same = at !== null && (later || at.start === livePosition(place, puzzle).start)
  // What the student plays meanwhile shows here. (Moves tried before they come aren't on theirs.)
  const last = view && !view.trying && movesOf(view.board)[view.board.at - 1]
  const send = (moves?: string[]) => {
    const position = livePosition(place, puzzle)
    const sent = live.share(position, moves) || live.share(livePosition(place, puzzle, look.step))
    const board = live.view()?.board
    // What the coach drew goes along with the moves it was drawn on; the position by itself never gives anything away.
    if (!sent || !moves || !board || board.at !== moves.length) return
    const { arrows, highlights } = look.drawn
    if (!arrows.length && !highlights.length) return
    const mine = marksAt(board, 'coach')
    live.marks({ arrows: [...mine.arrows, ...arrows], highlights: [...mine.highlights, ...highlights] })
  }
  const stepped = look.moves !== null && look.moves.length > 0
  const group = view?.group
  // One green button at a time: with a question going it's the one on the group's card, which leads back too.
  const first = group && (group.round?.open || goingRound(group, view.board)) ? 'soft' : 'primary'
  if (group?.round?.open) {
    // The question goes on meanwhile. Sending anything ends it: that's never the button to press first, and no answer goes by accident.
    const where = info.at?.href.startsWith(`/students/${place.studentId}/lessons/${place.lessonPlanId}/`) ? info.at.name.replace(/^Lesson \d+, /, '') : info.at?.name
    return (
      <PaperCard className={className}>
        <div className="space-y-2 p-3">
          <p className="px-1 text-[14px] text-ink-2">Only you see this. The question {where && !at ? `on ${where} ` : ''}is still open.</p>
          <Button variant={first} size="lg" block icon={<ChevronLeft size={18} />} onClick={andHold(onBack)}>
            Back to {who}’s board
          </Button>
          {!at && (
            <Button block title="It ends the question" onClick={andHold(send)}>
              Send #{place.position} to {who}
            </Button>
          )}
        </div>
      </PaperCard>
    )
  }
  return (
    <PaperCard className={className}>
      <div className="space-y-2 p-3">
        <p className="px-1 text-[14px] text-ink-2">
          Only you see this. {Who} has {same ? 'the shared board' : at ? 'this position as it was' : (info.at?.name ?? 'another position')}
          {last ? `, after ${last.label}` : ''}.
        </p>
        {same ? (
          <Button variant={first} size="lg" block icon={<ChevronLeft size={18} />} onClick={andHold(onBack)}>
            Back to {who}’s board
          </Button>
        ) : (
          <Button variant={first} size="lg" block onClick={andHold(send)}>
            Send #{place.position} to {who}
          </Button>
        )}
        <div className="flex flex-wrap gap-2">
          {stepped && (
            <Button className="min-w-0 flex-1" onClick={andHold(() => look.moves && send(look.moves))}>
              <span className="truncate">
                Show {who} up to {look.upTo}
              </span>
            </Button>
          )}
          {!same && (
            <Button className="flex-1" icon={<ChevronLeft size={18} />} onClick={andHold(onBack)}>
              Back to {who}’s board
            </Button>
          )}
          {later && (
            <Button className="flex-1" onClick={andHold(send)}>
              Send #{place.position} from the start
            </Button>
          )}
        </div>
      </div>
    </PaperCard>
  )
}
