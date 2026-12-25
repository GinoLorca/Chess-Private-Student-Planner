import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import clsx from 'clsx'
import { marksAt, placeOf, turnOf, type LiveBoard } from '../lib/live/board'
import { parseLook } from '../lib/live/protocol'
import { createVisit, type Visit, type VisitView } from '../lib/live/visit'
import { isDemo, liveServer } from '../lib/supabase'
import type { SolveLook } from '../lib/shareSolve'
import { holdUpdates, updateNow } from '../lib/updates'
import { useEventSound } from '../analysis/sound'
import { useDrawMode } from '../hooks/useDrawMode'
import { useFlipOf } from '../hooks/useFlip'
import { useWakeLock } from '../hooks/useWakeLock'
import { PublicVisualsProvider } from '../state/PieceSetContext'
import { MoveStrip } from '../components/live/MoveStrip'
import { SharedBoard } from '../components/live/SharedBoard'
import { Button } from '../components/ui/Button'
import { FullscreenButton } from '../components/ui/FullscreenButton'
import { ScreenBoundary } from '../components/ui/ScreenBoundary'

const LOOK = 'live-look'
/** With no word from the coach for this long the screen may go to sleep. */
const AWAKE_FOR = 15 * 60_000
/** Still nobody there after this long: a word on what to do. */
const SLOW = 20_000

/**
 * The student's side of a live lesson, from the link the coach pastes in the
 * Zoom chat: the shared board, as big as it goes, with no account and nothing
 * to set up. It shows whatever the coach puts on it, and the student moves
 * and draws on it too. Nothing else of the coach's comes here: not the
 * answer, not the notes, not whose lesson it is.
 */
export function LiveStudentPage({ room }: { room: string }) {
  const visit = visitTo(room)
  const view = useSyncExternalStore(visit.subscribe, visit.view)
  // Until the first board is here, the look of the last lesson.
  const [last] = useState(lastLook)
  const look = view.board ? view.look : last
  useEffect(() => {
    if (view.board) keepLook(view.look)
  }, [view.board, view.look])
  // The coach's app is newer than this page: over to the new one.
  useEffect(() => {
    if (view.outdated) void updateNow()
  }, [view.outdated])
  useReportTrouble(visit)
  return (
    <PublicVisualsProvider look={look}>
      <ScreenBoundary onError={(error) => visit.oops(messageOf(error))} fallback={<Broken />}>
        {view.board ? <Lesson visit={visit} view={view} board={view.board} /> : <Lobby visit={visit} view={view} />}
      </ScreenBoundary>
    </PublicVisualsProvider>
  )
}

/** One visit for as long as the page is open, whatever React does. */
let visit: Visit | null = null
function visitTo(room: string): Visit {
  if (visit) return visit
  const mine = createVisit(liveServer, room, own)
  // A new version of the app waits until the lesson is over.
  holdUpdates(() => mine.view().board !== null && mine.view().phase !== 'ended')
  return (visit = mine)
}

/** The coach opened the link where their own app is signed in: a look at what the student sees, not the student. */
const own = isCoach()
function isCoach(): boolean {
  if (isDemo) return false
  try {
    return Object.keys(localStorage).some((key) => key === 'live-lesson' || /^sb-.+-auth-token$/.test(key))
  } catch {
    return false
  }
}

function lastLook(): SolveLook {
  try {
    return parseLook(JSON.parse(localStorage.getItem(LOOK) ?? 'null'))
  } catch {
    return {}
  }
}
function keepLook(look: SolveLook) {
  try {
    localStorage.setItem(LOOK, JSON.stringify(look))
  } catch {
    // Then the next lesson starts out plain.
  }
}

const messageOf = (error: unknown) => String((error as Error | null)?.message ?? error ?? 'error').slice(0, 200)

/** Anything that goes wrong on this page shows on the coach's screen for a while. */
function useReportTrouble(visit: Visit) {
  useEffect(() => {
    let clear = 0
    const tell = (message: string) => {
      // Said by some browsers when nothing is wrong, or by something that isn't this page's.
      if (/ResizeObserver|^Script error/.test(message)) return
      visit.oops(message)
      window.clearTimeout(clear)
      clear = window.setTimeout(() => visit.oops(null), 60_000)
    }
    const onError = (e: ErrorEvent) => tell(messageOf(e.message || e.error))
    const onRejection = (e: PromiseRejectionEvent) => tell(messageOf(e.reason))
    window.addEventListener('error', onError)
    window.addEventListener('unhandledrejection', onRejection)
    return () => {
      window.clearTimeout(clear)
      window.removeEventListener('error', onError)
      window.removeEventListener('unhandledrejection', onRejection)
    }
  }, [visit])
}

interface Words {
  tone: 'good' | 'wait' | 'over'
  text: string
  more?: string
}
const LIGHTS = { good: '#2e9b4e', wait: '#e0a800', over: '#8a8a84' }
const NOBODY: Words = { tone: 'over', text: 'Your coach isn’t connected right now.', more: 'If your lesson is over, you can close this page.' }

/** What's going on, in the student's words; null while it's the board that has something to say. */
function connection({ phase, closed, coachAway, full }: VisitView, back: boolean): Words | null {
  if (closed || phase === 'idle') return NOBODY
  if (phase === 'ended') return { tone: 'over', text: 'Lesson over. Nice work!', more: 'You can close this page.' }
  // Back from another app: the device let the connection go meanwhile, and nothing is wrong.
  if (back && (phase === 'reconnecting' || (phase === 'quiet' && !coachAway))) return { tone: 'wait', text: 'One moment…', more: 'Getting your board back.' }
  if (phase === 'reconnecting') return { tone: 'wait', text: 'Your internet dropped.', more: 'Trying again…' }
  if (phase === 'quiet') {
    if (full) return { tone: 'wait', text: 'That’s a lot of moves!', more: 'Wait for your coach now.' }
    return coachAway ? { tone: 'good', text: 'Your coach is looking at Zoom.', more: 'Keep going.' } : { tone: 'wait', text: 'Your coach is reconnecting.', more: 'Hang on, and stay on this page.' }
  }
  return null
}

function onTheBoard(board: LiveBoard, fresh: boolean): Words {
  const { turn, over } = turnOf(board)
  const you = `You play ${board.side === 'b' ? 'Black' : 'White'}.`
  if (over) return { tone: 'good', text: over === 'checkmate' ? 'Checkmate!' : 'Stalemate: a draw.', more: you }
  if (!turn) return { tone: 'good', text: 'Look at this position.' }
  const whose = turn === board.side ? 'Your move!' : `${turn === 'b' ? 'Black' : 'White'} to move.`
  return { tone: 'good', text: fresh ? 'New position!' : whose, more: you }
}

/** True for a moment after `what` changes (not when it first shows). */
function useFresh(what: string, ms = 4000): boolean {
  const [seen, setSeen] = useState(what)
  useEffect(() => {
    if (seen === what) return
    const t = window.setTimeout(() => setSeen(what), ms)
    return () => window.clearTimeout(t)
  }, [seen, what, ms])
  return seen !== what
}

/** The page has just opened, or come back into sight. */
function useJustBack(ms = 5000): boolean {
  const [back, setBack] = useState(true)
  useEffect(() => {
    let t = 0
    const look = () => {
      window.clearTimeout(t)
      setBack(document.visibilityState === 'visible')
      t = window.setTimeout(() => setBack(false), ms)
    }
    look()
    document.addEventListener('visibilitychange', look)
    return () => {
      window.clearTimeout(t)
      document.removeEventListener('visibilitychange', look)
    }
  }, [ms])
  return back
}

function useSlow(waiting: boolean, ms: number): boolean {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (!waiting) return
    const t = window.setTimeout(() => setSlow(true), ms)
    return () => {
      window.clearTimeout(t)
      setSlow(false)
    }
  }, [waiting, ms])
  return slow
}

/** Before the first board. */
function Lobby({ visit, view }: { visit: Visit; view: VisitView }) {
  const idle = useSlow(view.phase === 'waiting' || view.phase === 'connecting', AWAKE_FOR)
  useWakeLock(!idle && !view.closed)
  const slow = useSlow(true, SLOW)
  const words: Words = view.closed
    ? NOBODY
    : view.phase === 'connecting'
      ? { tone: 'wait', text: 'Opening your board…', more: slow ? 'This is taking a while. Check that this device is on the internet.' : undefined }
      : { tone: 'good', text: 'You’re in! Waiting for your coach.', more: slow ? 'Your board shows up here by itself. Stay on this page.' : undefined }
  return (
    <main className="grid min-h-svh touch-pan-y place-items-center px-6">
      <div className="w-full max-w-sm rounded-2xl border border-line bg-surface p-6 text-center shadow-card">
        <span aria-hidden className={clsx('mx-auto mb-4 block h-3.5 w-3.5 rounded-full', !view.closed && 'animate-pulse')} style={{ background: LIGHTS[words.tone] }} />
        <h1 role="status" className="text-[20px] leading-snug font-bold text-ink">
          {words.text}
        </h1>
        {words.more && <p className="mt-2 text-[15px] text-ink-2">{words.more}</p>}
        {view.closed && (
          <Button variant="primary" size="lg" block className="mt-4" onClick={visit.join}>
            Join again
          </Button>
        )}
      </div>
    </main>
  )
}

/** An iPad leaves full screen at the first drag downward, a piece's too, and a page can't prevent it (WebKit bug 264215). */
const LEAVES_FULLSCREEN = navigator.maxTouchPoints > 0 && /iPad|Macintosh/.test(navigator.userAgent)

function Lesson({ visit, view, board }: { visit: Visit; view: VisitView; board: LiveBoard }) {
  // (With another position, or the other colour, it faces their side again.)
  const [flipped, flip] = useFlipOf(`${board.id}:${board.side}`)
  const [drawing, toggleDrawing] = useDrawMode(board.id)
  const fresh = useFresh(board.id)
  const over = view.phase === 'ended'
  const gone = useSlow(view.phase !== 'live', AWAKE_FOR)
  const lock = useWakeLock(!over && !gone && !view.closed)
  const touched = useTouched()
  const back = useJustBack()
  const words = connection(view, back) ?? onTheBoard(board, fresh)
  useEventSound(!over && turnOf(board).over === 'checkmate', 'solved')
  const mine = marksAt(board, 'student')
  const told = (error: unknown) => visit.oops(messageOf(error))
  const orientation = (board.side === 'b') !== flipped ? 'black' : 'white'
  return (
    <main
      className={clsx(
        // No zooming with two fingers: the board can't be pinched, so a page zoomed in beside it couldn't be put back.
        'grid min-h-svh touch-pan-y grid-cols-[minmax(0,max(20rem,var(--board)))] content-start justify-center gap-x-4 gap-y-2.5 pt-[max(0.5rem,env(safe-area-inset-top))] pr-[max(0.5rem,env(safe-area-inset-right))] pb-[max(0.5rem,env(safe-area-inset-bottom))] pl-[max(0.5rem,env(safe-area-inset-left))]',
        // On its side: the board takes the height, the rest goes beside it.
        'landscape:grid-cols-[min(calc(100svh-1rem),calc(100vw-17.5rem))_15.5rem] landscape:grid-rows-[auto_1fr]',
      )}
      style={{ '--board': 'min(calc(100vw - 1rem), calc(100svh - 13.5rem))' } as React.CSSProperties}
    >
      <div className="flex min-h-[3.75rem] items-center gap-3 rounded-xl border border-line bg-surface px-4 py-2 shadow-card landscape:col-start-2">
        <span aria-hidden className={clsx('h-3 w-3 shrink-0 rounded-full', words.tone === 'wait' && 'animate-pulse')} style={{ background: LIGHTS[words.tone] }} />
        <p role="status" className="min-w-0 leading-snug text-ink">
          <span className="block text-[18px] font-bold">{words.text}</span>
          {words.more && <span className="block text-[14px] text-ink-2">{words.more}</span>}
        </p>
        {view.closed && (
          <Button variant="primary" className="ml-auto" onClick={visit.join}>
            Join again
          </Button>
        )}
      </div>

      <div className="w-(--board) justify-self-center landscape:col-start-1 landscape:row-span-2 landscape:row-start-1 landscape:w-full">
        <SharedBoard
          board={board}
          who="student"
          orientation={orientation}
          onPlay={visit.play}
          onMarks={visit.marks}
          onPick={visit.pick}
          onBroken={told}
          drawAtOnce={drawing}
          disabled={over}
          className="shadow-float"
        />
      </div>

      <div className="space-y-2.5 landscape:col-start-2">
        {(!over || board.sans.length > 0) && (
          <div className="rounded-xl border border-line bg-surface px-2 py-1 shadow-card">
            <MoveStrip
              board={board}
              beside
              empty={drawing ? 'Drag from square to square to draw.' : turnOf(board).turn && !turnOf(board).over ? 'Drag a piece, or tap it and then a square.' : 'No moves to play here.'}
            />
          </div>
        )}
        {!over && (
          <div className="flex flex-wrap gap-2">
            <Tool on={drawing} onClick={toggleDrawing}>
              {drawing ? 'Done drawing' : 'Draw arrows'}
            </Tool>
            {(mine.arrows.length > 0 || mine.highlights.length > 0) && <Tool onClick={() => visit.marks({ arrows: [], highlights: [] }, placeOf(board))}>Clear my arrows</Tool>}
            <Tool onClick={flip}>Flip board</Tool>
            {!LEAVES_FULLSCREEN && <FullscreenButton className="!h-11" />}
          </div>
        )}
        {drawing && !over && <Hint>Pieces don’t move while you’re drawing. Tap “Done drawing” to play.</Hint>}
        {lock === 'off' && !touched && !over && <Hint>Tap anywhere once so your screen stays on.</Hint>}
        {own && <Hint>This is your own look at what your student sees.</Hint>}
      </div>
    </main>
  )
}

function Tool({ on, onClick, children }: { on?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Button size="sm" aria-pressed={on} variant={on ? 'primary' : 'secondary'} className="!h-11" onClick={onClick}>
      {children}
    </Button>
  )
}

function Hint({ children }: { children: ReactNode }) {
  return <p className="rounded-xl bg-surface-2 px-3 py-2 text-[14px] text-ink">{children}</p>
}

function Broken() {
  return (
    <div className="grid min-h-60 place-items-center rounded-xl border border-line bg-surface p-6 text-center">
      <div>
        <p className="text-[17px] text-ink">Something went wrong here.</p>
        <Button variant="primary" className="mt-4" onClick={() => window.location.reload()}>
          Try again
        </Button>
      </div>
    </div>
  )
}

/** The page has been touched: a phone only keeps its screen on for one that has. */
function useTouched(): boolean {
  const [touched, setTouched] = useState(false)
  useEffect(() => {
    if (touched) return
    const touch = () => setTouched(true)
    window.addEventListener('pointerup', touch)
    return () => window.removeEventListener('pointerup', touch)
  }, [touched])
  return touched
}
