import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import clsx from 'clsx'
import { marksAt, placeOf, turnOf, type LiveBoard, type Place } from '../../lib/live/board'
import { MAX_NAME, cleanName, seatOf } from '../../lib/live/group'
import type { GuestGroup } from '../../lib/live/guest'
import type { Visit, VisitView } from '../../lib/live/visit'
import { MAX_WORDS, REASONS, childWords, connection, isAsked, joinWhy, roundOn, splitWhy, type ChildWords } from '../../lib/live/words'
import { andHold } from '../../lib/holdTaps'
import { playMoveSound, useEventSound } from '../../analysis/sound'
import { useDrawMode } from '../../hooks/useDrawMode'
import { useFlipOf } from '../../hooks/useFlip'
import { AWAKE_FOR, useFresh, useJustBack, useSlow, useTouched } from '../../hooks/useMoments'
import { useWakeLock } from '../../hooks/useWakeLock'
import { Button } from '../ui/Button'
import { Check } from '../ui/Icons'
import { MoveStrip } from './MoveStrip'
import { SharedBoard } from './SharedBoard'
import { FullScreenTool, Hint, Light, Tool } from './StudentParts'

interface Props {
  visit: Visit
  view: VisitView
  board: LiveBoard
  group: GuestGroup
  /** The coach's own look at the page. */
  own: boolean
  onBroken: (error: unknown) => void
}

/**
 * A child's page in a group lesson: their first name, once, then the shared
 * board. Three things that never change places: what's going on, the board,
 * and what this child can do now. The pieces are theirs only while they're at
 * the board. When the coach asks for a move the board is their own, and what
 * they play on it goes to the coach.
 */
export function GroupLesson(props: Props) {
  const { own, ...lesson } = props
  const { visit, view, group } = lesson
  const over = view.phase === 'ended'
  const gone = useSlow(view.phase !== 'live', AWAKE_FOR)
  const lock = useWakeLock(!over && !gone && !view.closed)
  /** "Not Mia?" */
  const [renaming, setRenaming] = useState(false)
  /** The coach looks on without a name. */
  const [looking, setLooking] = useState(false)
  const named = group.who !== null || (own && looking)
  const goIn = () => setRenaming(false)
  const lookOn = () => {
    setLooking(true)
    goIn()
  }
  if (!over && (renaming || !named)) return <Door visit={visit} view={view} group={group} onIn={goIn} onBack={named ? goIn : null} onLook={own ? lookOn : null} />
  return <Lesson {...lesson} asleep={lock === 'off'} onName={() => setRenaming(true)} />
}

// ---------- The door ----------

/** "What's your first name?", or one tap on a device that knows it. In the upper half of the screen: a phone's keyboard takes the lower one. */
function Door({
  visit,
  view,
  group,
  onIn,
  onBack,
  onLook,
}: {
  visit: Visit
  view: VisitView
  group: GuestGroup
  onIn: () => void
  /** They have a name already, and are here to change it. */
  onBack: (() => void) | null
  onLook: (() => void) | null
}) {
  const me = group.who
  const [known] = useState(() => (me ? null : visit.knownName()))
  const [asking, setAsking] = useState<'name' | 'known' | 'twin'>(known ? 'known' : 'name')
  const [typed, setTyped] = useState('')
  const [hint, setHint] = useState<string | null>(null)
  const box = useRef<HTMLInputElement>(null)
  const trouble = connection(view, useJustBack())
  // (With its capital: on a computer nothing puts it there while typing.)
  const name = cleanName(typed.trim().replace(/^\p{L}/u, (letter) => letter.toUpperCase()))

  const enter = (as: string) => {
    if (visit.enter(as)) onIn()
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!name) {
      setHint('Type your first name here.')
      box.current?.focus()
    } else if (seatOf(name) !== me?.seat && group.seats.includes(seatOf(name))) setAsking('twin')
    else enter(name)
  }
  return (
    <main className="min-h-svh touch-pan-y px-5 pt-[calc(env(safe-area-inset-top)+clamp(0.75rem,9svh,5.25rem))] pb-6">
      <div className="mx-auto w-full max-w-sm rounded-2xl border border-line bg-surface px-[1.375rem] py-6 shadow-card">
        {asking === 'known' && known && (
          <>
            <Title>Hi, {known}!</Title>
            <Big className="mt-4" onClick={() => enter(known)}>
              I’m in!
            </Big>
            <Small onClick={() => setAsking('name')}>I’m not {known}</Small>
          </>
        )}
        {asking === 'twin' && (
          <>
            <Title>{name} is already here.</Title>
            <p className="mt-1.5 text-[17px] text-ink">Is that you on another screen?</p>
            <div className="mt-4 grid grid-cols-[3fr_2fr] gap-2">
              <Big onClick={() => enter(name)}>Yes, that’s me</Big>
              <Button
                size="lg"
                className="!text-[17px]"
                onClick={() => {
                  setAsking('name')
                  setHint(`Add a letter, like ${name.slice(0, MAX_NAME - 3)} B.`)
                }}
              >
                No
              </Button>
            </div>
          </>
        )}
        {asking === 'name' && (
          <form onSubmit={submit}>
            {/* (Room for two lines from the start: with its own font, which comes a moment later, it may need them, and the box would slip down under a finger.) */}
            <Title id="first-name" className="flex min-h-[2.4em] items-end">
              Hi! What’s your first name?
            </Title>
            <input
              ref={box}
              aria-labelledby="first-name"
              aria-describedby="first-name-hint"
              value={typed}
              onChange={(e) => {
                setTyped(e.target.value)
                setHint(null)
              }}
              // (Typed at once where there's a keyboard; on a phone it would come up by itself.)
              autoFocus={hint !== null || window.matchMedia('(pointer: fine)').matches}
              maxLength={MAX_NAME * 2}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="words"
              spellCheck={false}
              enterKeyHint="go"
              className="mt-4 mb-3 block h-14 w-full rounded-xl border-2 border-accent bg-surface px-4 text-[20px] text-ink outline-none focus-visible:ring-4 focus-visible:ring-accent/25"
            />
            <Big type="submit">I’m in!</Big>
            <p id="first-name-hint" role={hint ? 'alert' : undefined} className={clsx('mt-3.5 text-[14px] leading-snug', hint ? 'font-semibold text-ink' : 'text-ink-2')}>
              {hint ?? 'Your coach sees your name. The others see it when you’re at the board.'}
            </p>
            {onBack && me && <Small onClick={onBack}>I’m still {me.name}</Small>}
          </form>
        )}
        {onLook && (
          <p className="mt-3 border-t border-line pt-3 text-[14px] leading-snug text-ink-2">
            This is your own look. Type a name to try it as a child, or{' '}
            <button type="button" className="font-semibold text-ink underline underline-offset-2" onClick={onLook}>
              just look on
            </button>
            .
          </p>
        )}
      </div>
      {trouble && (
        <div role="status" className="mx-auto mt-3 flex w-full max-w-sm items-center gap-3 rounded-xl border border-line bg-surface px-4 py-2.5 text-[14px] leading-snug text-ink-2 shadow-card">
          <Light tone={trouble.tone} className={clsx('h-3 w-3 shrink-0 rounded-full', trouble.tone === 'wait' && 'animate-pulse')} />
          <p>
            <span className="font-semibold text-ink">{trouble.text}</span> <span>{trouble.more}</span>
          </p>
          {view.closed && (
            <Button variant="primary" className="ml-auto" onClick={visit.join}>
              Join again
            </Button>
          )}
        </div>
      )}
    </main>
  )
}

const Title = ({ id, className, children }: { id?: string; className?: string; children: ReactNode }) => (
  <h1 id={id} className={clsx('font-display text-[26px] leading-[1.2] font-bold break-words text-ink', className)}>
    {children}
  </h1>
)

/** The one thing to press next. */
function Big({ type = 'button', onClick, className, children }: { type?: 'button' | 'submit'; onClick?: () => void; className?: string; children: ReactNode }) {
  return (
    <Button type={type} variant="primary" size="lg" block className={clsx('!text-[17px] !font-bold', className)} onClick={onClick}>
      <span>{children}</span>
    </Button>
  )
}

const Small = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => (
  <button type="button" onClick={onClick} className="mt-1 -mb-2 block py-2.5 text-[14px] font-semibold text-ink-2 hover:text-ink">
    {children}
  </button>
)

// ---------- The lesson ----------

function Lesson({ visit, view, board, group, onBroken, asleep, onName }: Omit<Props, 'own'> & { asleep: boolean; onName: () => void }) {
  const { who, move, sent, isIn, round } = group
  const over = view.phase === 'ended'
  const back = useJustBack()
  const fresh = useFresh(board.id)
  const touched = useTouched()

  // The question that's open, and this go of it ("Ask again" is another one): what was pressed in the last one is over with it.
  const asked = isAsked(view, group)
  const go = asked && round ? `${round.id}:${round.go}` : null
  const [changing, setChanging] = useState<string | null>(null)
  const [placed, setPlaced] = useState<string | null>(null)
  const choosing = asked && (move === null || group.elsewhere || changing === go)
  const late = useSlow(asked && sent && !isIn, 1500)

  const atBoard = !over && !asked && group.turn?.mine === true
  const [drawing, toggleDrawing] = useDrawMode(atBoard ? board.id : undefined)
  const [flipped, flip] = useFlipOf(`${board.id}:${board.side}`)
  const orientation = (board.side === 'b') !== flipped ? 'black' : 'white'
  const shown = asked && !choosing ? (group.own ?? board) : board
  const mine = marksAt(board, 'student')

  // Their turn, to answer or at the board: the whole board, wherever they had scrolled to.
  const call = atBoard ? 'board' : go
  useEffect(() => {
    if (call) window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [call])

  const words = childWords(view, group, board, { back, fresh, changing: asked && changing === go, placed: asked && placed === go, late })
  useEventSound(words.star === true, 'solved')

  const play = (san: string, place: Place) => {
    if (!(asked ? visit.answer(san) : visit.play(san, place))) return
    playMoveSound(san)
    setChanging(null)
    setPlaced(go)
  }
  /** Another go: the move stays as it is. */
  const keeps = asked && move !== null && !sent && round!.go > 1 && placed !== go

  // After time's up the reason can still be given, until the answer is shown.
  const closed = !over && who !== null && !group.full && !atBoard ? roundOn(group, board) : null
  const going = closed !== null && closed.answer === null
  const moved = move !== null && !group.elsewhere
  const { turn, over: gameOver } = turnOf(board)

  return (
    <main
      className={clsx(
        // As in a one-to-one lesson (LiveStudentPage): the board as wide as it goes, no zooming with two fingers.
        'flex min-h-svh touch-pan-y flex-col items-center gap-x-4 gap-y-2.5 pt-[max(0.5rem,env(safe-area-inset-top))] pr-[max(0.5rem,env(safe-area-inset-right))] pb-[max(0.5rem,env(safe-area-inset-bottom))] pl-[max(0.5rem,env(safe-area-inset-left))]',
        'side:grid side:grid-cols-[min(calc(100svh-1rem),calc(100vw-17.5rem))_15.5rem] side:grid-rows-[auto_1fr] side:content-start side:items-start side:justify-center',
      )}
      style={{ '--board': 'min(calc(100vw - 1rem), max(15rem, calc(100svh - 13.5rem)))' } as CSSProperties}
    >
      <Strip words={words}>
        {view.closed && !over && (
          <Button variant="primary" className="ml-auto" onClick={visit.join}>
            Join again
          </Button>
        )}
      </Strip>

      {/* (On a phone on its side the reasons scroll past it.) */}
      <div className="w-(--board) side:sticky side:top-[max(0.5rem,env(safe-area-inset-top))] side:col-start-1 side:row-span-2 side:row-start-1 side:w-full">
        <SharedBoard
          board={shown}
          who="student"
          orientation={orientation}
          onPlay={play}
          onMarks={visit.marks}
          onPick={visit.pick}
          onBroken={onBroken}
          drawAtOnce={drawing}
          disabled={!atBoard && !choosing}
          noDrawing={!atBoard}
          silent
          className={clsx('rounded-sm shadow-float', (atBoard || asked) && 'outline-4 outline-accent')}
        />
      </div>

      {/* From "Send my move" until the answer is shown nothing moves under a child's finger, and a half-written word survives: the reasons keep their place, here and on the screen. */}
      <div className="w-[max(20rem,var(--board))] max-w-full space-y-2.5 side:col-start-2 side:w-full">
        {asked && choosing && <Line>{moved ? 'Play another move, or keep the one you had.' : 'Play one move. Only your coach sees it for now.'}</Line>}
        {asked && choosing && moved && (
          <Big
            onClick={andHold(() => {
              setChanging(null)
              if (keeps) visit.done()
            })}
          >
            {`Keep ${move}`}
          </Big>
        )}
        {asked && !choosing && (sent ? <Sent isIn={isIn || !late} /> : <Big onClick={visit.done}>{keeps ? `Keep ${move}` : 'Send my move'}</Big>)}

        {going &&
          (moved ? (
            <p className="flex h-13 items-center justify-center gap-2 rounded-xl border border-line bg-surface text-[17px] text-ink shadow-card">
              Your move: <b className="font-mono font-semibold">{move}</b>
            </p>
          ) : (
            <Line>{group.elsewhere ? 'Your move came from your other screen.' : 'No move this time. Listen in.'}</Line>
          ))}
        {moved && round && (going || (asked && !choosing)) && (
          <Reasons key={`${round.id}:${move}`} why={group.why} onWhy={visit.why}>
            {/* (Too late, it's gone but keeps its room.) */}
            <button type="button" onClick={andHold(() => setChanging(go))} className={clsx('-my-2.5 shrink-0 py-2.5 font-semibold text-on-bg', !asked && 'invisible')}>
              Change my move
            </button>
          </Reasons>
        )}

        {!asked && (board.sans.length > 0 || !(over || going)) && (
          <div className="rounded-xl border border-line bg-surface px-2 py-1 shadow-card">
            <MoveStrip
              board={board}
              beside
              empty={!atBoard ? 'No moves yet.' : drawing ? 'Drag from square to square to draw.' : turn && !gameOver ? 'Drag a piece, or tap it and then a square.' : 'No moves to play here.'}
            />
          </div>
        )}
        {atBoard && !drawing && <Line>You can move the pieces and draw.</Line>}
        {!over && (!asked || choosing) && (
          <div className="flex flex-wrap gap-2">
            {atBoard && (
              <Tool on={drawing} onClick={toggleDrawing}>
                {drawing ? 'Done drawing' : 'Draw arrows'}
              </Tool>
            )}
            {atBoard && (mine.arrows.length > 0 || mine.highlights.length > 0) && <Tool onClick={() => visit.marks({ arrows: [], highlights: [] }, placeOf(board))}>Clear my arrows</Tool>}
            <Tool onClick={flip}>Flip board</Tool>
            {!asked && <FullScreenTool />}
          </div>
        )}
        {drawing && <Hint>Pieces don’t move while you’re drawing. Tap “Done drawing” to play.</Hint>}
        {asleep && !touched && !over && <Hint>Tap anywhere once so your screen stays on.</Hint>}
        {!over && !asked && !atBoard && (
          <p className="wall-plate flex flex-wrap items-center gap-x-1.5 px-1 text-[14px] text-on-bg-2">
            <span>{who ? `You’re ${who.name} ·` : 'This is your own look at what a child sees.'}</span>
            <button type="button" onClick={onName} className="py-2 font-semibold text-on-bg">
              {who ? `Not ${who.name}?` : 'Type a name'}
            </button>
          </p>
        )}
      </div>
    </main>
  )
}

/** What's going on. The same height whatever it says, so nothing under it jumps; and in sight wherever a child has scrolled to on a small screen. */
function Strip({ words, children }: { words: ChildWords; children?: ReactNode }) {
  const { tone, filled, star, text, more } = words
  return (
    <div
      className={clsx(
        'sticky top-[env(safe-area-inset-top)] z-10 flex min-h-[3.875rem] w-[max(20rem,var(--board))] max-w-full items-center gap-3 rounded-xl border px-4 py-2 shadow-card transition-colors',
        'side:static side:col-start-2 side:min-h-[5.25rem] side:w-full',
        filled ? 'border-accent bg-accent text-accent-ink' : 'border-line bg-surface text-ink',
      )}
    >
      {star ? (
        <span aria-hidden className="text-[32px] leading-none [filter:drop-shadow(0_0_1.5px_rgb(0_0_0/0.6))]">
          ⭐
        </span>
      ) : (
        !filled && <Light tone={tone} className={clsx('h-3 w-3 shrink-0 rounded-full', tone === 'wait' && 'animate-pulse')} />
      )}
      <p role="status" className="min-w-0 leading-snug">
        <span className="block text-[18px] font-bold break-words">{text}</span>
        <span className={clsx('block text-[14px]', filled ? 'opacity-90' : 'text-ink-2')}>{more}</span>
      </p>
      {children}
    </div>
  )
}

/** A line straight on the page. */
const Line = ({ children }: { children: ReactNode }) => (
  <p className="wall-plate px-1 text-[14px] leading-snug text-on-bg">
    <span>{children}</span>
  </p>
)

/** Where "Send my move" was: a second tap there does nothing. (Words that change have an element of their own, here and everywhere on this page: a browser that translates it puts its own text in place of React's.) */
const Sent = ({ isIn }: { isIn: boolean }) => (
  <p className="flex h-13 items-center justify-center gap-2 rounded-xl border border-accent/30 bg-accent-soft text-[17px] font-bold text-accent-strong">
    {isIn && <Check size={20} />}
    <span>{isIn ? 'Sent' : 'On its way…'}</span>
  </p>
)

/** Why they like it, if they want to say: a tap on a reason, a few words, or both. The words go to the coach by themselves, a moment after the last letter. */
function Reasons({ why, onWhy, children }: { why: string; onWhy: (why: string) => void; children: ReactNode }) {
  const [reason, setReason] = useState(() => splitWhy(why).reason)
  const [words, setWords] = useState(() => splitWhy(why).words)
  const tapped = useRef({ reason: '', at: 0 })
  const said = useRef(why)
  const say = (next: string) => {
    if (next === said.current) return
    said.current = next
    onWhy(next)
  }
  const now = joinWhy(reason, words)
  // What's written when this goes away (the answer is shown, their turn at the board, "Change my move") still belongs to this move.
  const last = useRef(() => {})
  useEffect(() => {
    last.current = () => say(now)
  })
  useEffect(() => {
    const t = window.setTimeout(() => last.current(), 800)
    return () => window.clearTimeout(t)
  }, [now])
  useEffect(() => () => last.current(), [])
  return (
    <div className="space-y-2.5">
      <div className="wall-plate flex flex-wrap items-baseline justify-between gap-x-3 px-1 text-[14px] text-on-bg">
        <span>
          Why this move? <span className="opacity-75">(You can skip this.)</span>
        </span>
        {children}
      </div>
      <div className="flex flex-wrap gap-2">
        {REASONS.map((r) => (
          <button
            key={r}
            type="button"
            aria-pressed={r === reason}
            onClick={() => {
              // (A double tap is one tap: the second must not take it off again.)
              const { reason: before, at } = tapped.current
              tapped.current = { reason: r, at: performance.now() }
              if (r === before && performance.now() - at < 500) return
              const next = r === reason ? null : r
              setReason(next)
              say(joinWhy(next, words))
            }}
            className={clsx(
              'h-10 rounded-xl border px-3 text-[14px] font-semibold whitespace-nowrap transition active:scale-[0.98]',
              r === reason ? 'border-accent bg-accent-soft text-accent-strong ring-1 ring-accent ring-inset' : 'border-line-strong bg-surface text-ink',
            )}
          >
            {r}
          </button>
        ))}
      </div>
      <input
        aria-label="A few words on why"
        placeholder="Or write a few words"
        value={words}
        onChange={(e) => setWords(e.target.value)}
        onBlur={() => say(now)}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        maxLength={MAX_WORDS}
        autoComplete="off"
        enterKeyHint="done"
        className="block h-[2.875rem] w-full rounded-xl border border-line-strong bg-surface px-3.5 text-[16px] text-ink outline-none placeholder:text-ink-3 focus-visible:border-accent"
      />
    </div>
  )
}
