import { useRef, type CSSProperties } from 'react'
import clsx from 'clsx'
import { live } from '../../lib/live'
import { answerFrom, replyIsNext } from '../../lib/live/answer'
import { asItStands, isAt, placeOf } from '../../lib/live/board'
import { COLORS, childLine, otherSide, stepWords, stuckWords, whyNotAsk, type ChildLine } from '../../lib/live/coachWords'
import { goingRound, nextStep } from '../../lib/live/group'
import type { ChildView } from '../../lib/live/host'
import type { Puzzle } from '../../types/domain'
import type { LineStep } from '../../lib/solution'
import { andHold } from '../../lib/holdTaps'
import { useGuardedPress } from '../../hooks/useGuardedPress'
import { useLiveInfo, useLiveView } from '../../hooks/useLive'
import { PaperCard } from '../lesson/Folder'
import { Button } from '../ui/Button'
import { Small } from './CoachParts'

/** The position on the shared board, as it stands in the coach's lesson. */
export interface GroupPosition {
  puzzle: Puzzle
  steps: LineStep[]
  /** How many moves of the answer had been played where it was put up. */
  step: number
  /** For the coach to read out: it's never sent. */
  question: string
  /** The answer isn't to be named: the coach's screen may be shared. */
  hidden?: boolean
}

/**
 * The coach's card for a group, from "Go live" to "End": the question to read
 * out, one big button that is always the next step ("Ask for a move", "Time's
 * up", the next child's move, the answer), and a line for each child, in the
 * order they came in. A tap on a name gives that child the pieces.
 */
export function GroupCard({
  position,
  onShared,
  onLink,
  className,
}: {
  /** Without it (a position this device doesn't have): no question, no tick and no answer. */
  position?: GroupPosition
  /** The coach is on a board of their own. What's done here happens on the shared one: that's where it takes them. */
  onShared?: () => void
  onLink: () => void
  className?: string
}) {
  const info = useLiveInfo()
  const view = useLiveView()
  const group = view?.group
  if (!info || !view || !group || info.phase === 'elsewhere') return null
  const { board } = view
  const { children, round, turn } = group
  const going = goingRound(group, board)
  const answer = position ? answerFrom(round?.base.id === board.id ? round.base : board, position) : null
  const shown = position?.hidden ? null : answer
  const step = nextStep(group, board, answer?.san ?? null)
  const whyNot = whyNotAsk(group, board)
  // One green button at a time: with the other side's reply to play next, that's the one (SharedCard).
  const reply = step.do === 'ask' && position !== undefined && replyIsNext(board, position)
  const other = position ? otherSide(board, position.puzzle.side_to_move) : null
  const act = (todo: () => boolean) => {
    if (todo()) onShared?.()
  }
  const press = () =>
    act(() => {
      if (step.do === 'ask') return live.ask()
      if (step.do === 'stop') return live.stop()
      if (step.do === 'call') return live.call(step.seat)
      return answer !== null && live.reveal(answer.san)
    })
  // Wide enough for the longest name, so the moves line up under one another.
  const longest = Math.max(0, ...children.map((c) => [...c.name].length))
  return (
    <PaperCard className={className}>
      <div className="px-3 pt-3.5 pb-2.5">
        {position && <p className="move-name mb-2.5 px-1 font-display text-[18px] leading-[1.3] font-semibold text-ink">{position.question}</p>}
        {/* (On a board of their own the coach first sends a position, or goes back to the group's: then they ask.) */}
        {(step.do !== 'ask' || !onShared) && (
          <BigButton stands={`${step.do}:${step.do === 'call' ? step.seat : step.do === 'ask' ? other : ''}:${round?.id}:${round?.go}`} green={!reply} disabled={step.do === 'ask' && whyNot !== null} onPress={press}>
            {stepWords(step, group, shown?.label ?? null, other)}
          </BigButton>
        )}
        {step.do === 'ask' && whyNot && !onShared && (
          <p className="flex min-h-9 items-center gap-x-4 px-1 text-[13px] text-ink-3">
            {whyNot}
            {!group.present && <Small onClick={onLink}>The group’s link</Small>}
          </p>
        )}
        {children.length > 0 && (
          <div className="mt-2 grid grid-cols-1 gap-x-2 min-[540px]:grid-cols-2 lg:grid-cols-1" style={{ '--name': `calc(${longest} * 0.9ch)` } as CSSProperties}>
            {children.map((c) => (
              <ChildRow
                key={c.seat}
                child={c}
                line={childLine(c, group, board, shown?.san ?? null)}
                atBoard={turn === c.seat && !round?.open}
                // (Someone else's words fold away with it, and the rows move up: a second tap would hit the next child, or “Ask again”.)
                onTap={round?.open ? undefined : andHold(() => act(() => live.call(turn === c.seat ? null : c.seat)))}
              />
            ))}
          </div>
        )}
        {group.stuck > 0 && <p className="px-1 pt-1 text-[13px] text-ink-3">{stuckWords(group.stuck)}.</p>}
        {group.watching > 0 && <p className="px-1 pt-1 text-[13px] text-ink-3">{group.watching} more only watching: the group is full.</p>}
        {going && (
          <div className="flex flex-wrap items-center gap-x-[18px] px-1 pt-1">
            <Small onClick={andHold(() => act(live.again))} title="The same question once more: everyone’s move is still there, to keep or change">
              Ask again
            </Small>
            {step.do !== 'ask' && !onShared && !whyNot && !isAt(asItStands(board), placeOf(going.base)) && (
              <Small onClick={andHold(() => act(live.ask))} title="A new question, on the board as it stands now">
                Ask from here
              </Small>
            )}
            {answer && step.do !== 'reveal' && (
              <Small onClick={andHold(() => act(() => live.reveal(answer.san)))} title="On everyone’s board">
                {stepWords({ do: 'reveal' }, group, shown?.label ?? null)}
              </Small>
            )}
          </div>
        )}
      </div>
    </PaperCard>
  )
}

/** Always in the same place, always the next step: so a press only counts for what the button said when it began. */
function BigButton({ stands, green, disabled, onPress, children }: { stands: string; green: boolean; disabled: boolean; onPress: () => void; children: string }) {
  const { counts, onPointerDown } = useGuardedPress(stands)
  return (
    <Button variant={green ? 'primary' : 'secondary'} size="lg" block className="!text-[17px] !font-bold" disabled={disabled} onPointerDown={onPointerDown} onClick={(e) => counts(e) && onPress()}>
      <span className="truncate">{children}</span>
    </Button>
  )
}

const LIGHTS: Record<ChildView['light'], { color: string; says: string }> = {
  here: { color: COLORS.good, says: 'here' },
  away: { color: COLORS.wait, says: 'in another app' },
  lost: { color: COLORS.bad, says: 'lost connection' },
  wait: { color: 'var(--line-strong)', says: 'not heard yet' },
}

/** A child: whether they're here, their move, and why. While a question is open there's nothing to press. */
function ChildRow({ child, line, atBoard, onTap }: { child: ChildView; line: ChildLine; atBoard: boolean; onTap?: () => void }) {
  const { move, right, why, note } = line
  const { color, says } = LIGHTS[child.light]
  const tapped = useRef(-Infinity)
  const light = (className: string) => <span role="img" aria-label={says} title={says} className={clsx('h-2.5 w-2.5 rounded-full', className)} style={{ background: color }} />
  const name = (className: string) => <span className={clsx('max-w-[45%] min-w-[max(42px,min(45%,var(--name)))] truncate text-[15px] font-bold text-ink', className)}>{child.name}</span>
  const played = move && (
    <span className="shrink-0 font-mono text-[15px] font-semibold text-ink">
      {move}
      {right && (
        // (Green in every theme: in a red one the theme's own colour would say “wrong”.)
        <span role="img" aria-label="the recorded answer" className="ml-1.5 font-sans" style={{ color: COLORS.good }}>
          ✓
        </span>
      )}
    </span>
  )
  return (
    <button
      type="button"
      onClick={(e) => {
        // (On a keyboard too: pressed twice it would give the pieces and take them back.)
        const twice = e.timeStamp - tapped.current < 500
        tapped.current = e.timeStamp
        if (!twice) onTap?.()
      }}
      disabled={!onTap}
      aria-pressed={atBoard}
      title={onTap && (atBoard ? 'Take the pieces back' : `Give ${child.name} the pieces`)}
      className={clsx('flex min-h-11 w-full min-w-0 items-center gap-2.5 rounded-xl px-2.5 py-1 text-left', atBoard ? 'bg-accent-soft' : onTap && 'pointer-fine:hover:bg-surface-2')}
    >
      {atBoard ? (
        // One running text, so that all of their words can be read: under the name too, where the row is short of room.
        <span className="min-w-0 flex-1 text-[14px] leading-[19px] break-words text-ink-2">
          {/* (Read out, it's the button that is pressed.) */}
          <span aria-hidden className="float-right pl-2.5 text-[12px] font-bold text-accent-strong">
            at the board
          </span>
          {light('mr-2.5 inline-block align-[-0.5px]')}
          {name('mr-1.5 inline-block align-bottom')} {played && <span className="mr-1.5">{played}</span>}{' '}
          {why ? <span className="italic">“{why}”</span> : note}
        </span>
      ) : (
        <>
          {light('shrink-0')}
          {name('shrink-0')}
          {played}
          {note && <span className={clsx('min-w-0 truncate text-[14px] text-ink-2', !move && 'flex-1')}>{note}</span>}
          {(move || !note) && <span className="min-w-0 flex-1 truncate text-[14px] text-ink-2 italic">{why && `“${why}”`}</span>}
          {child.screens > 1 && <span className="shrink-0 text-[12px] text-ink-3">{child.screens} screens</span>}
        </>
      )}
    </button>
  )
}
