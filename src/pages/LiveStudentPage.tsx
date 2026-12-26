import { useEffect, useState, useSyncExternalStore } from 'react'
import clsx from 'clsx'
import { marksAt, placeOf, turnOf, type LiveBoard } from '../lib/live/board'
import { parseLook } from '../lib/live/protocol'
import { markLink } from '../lib/live/room'
import { createVisit, type Visit, type VisitView } from '../lib/live/visit'
import { connection, onTheBoard } from '../lib/live/words'
import { askServer, createZoom, type Zoom } from '../lib/live/zoom'
import { isDemo, liveServer } from '../lib/supabase'
import type { SolveLook } from '../lib/shareSolve'
import { holdUpdates, updateNow } from '../lib/updates'
import { useEventSound } from '../analysis/sound'
import { useDrawMode } from '../hooks/useDrawMode'
import { useFlipOf } from '../hooks/useFlip'
import { AWAKE_FOR, useFresh, useJustBack, useSlow, useTouched } from '../hooks/useMoments'
import { useWakeLock } from '../hooks/useWakeLock'
import { PublicVisualsProvider } from '../state/PieceSetContext'
import { Lobby, ZoomDoor } from '../components/live/Door'
import { GroupLesson } from '../components/live/GroupLesson'
import { MoveStrip } from '../components/live/MoveStrip'
import { SharedBoard } from '../components/live/SharedBoard'
import { FullScreenTool, Hint, Light, Tool, ZoomTool, type ZoomPart } from '../components/live/StudentParts'
import { Button } from '../components/ui/Button'
import { ScreenBoundary } from '../components/ui/ScreenBoundary'

const LOOK = 'live-look'

/**
 * The student's side of a live lesson, from the link their parents have or the
 * coach pastes in the Zoom chat: the shared board, as big as it goes, with no
 * account and nothing to set up. It shows whatever the coach puts on it, and
 * the student moves and draws on it too. Nothing else of the coach's comes
 * here: not the answer, not the notes, not whose lesson it is. With a Zoom
 * link saved it also leads to the call: first, unless the link says that
 * they're on Zoom (`inZoom`).
 */
export function LiveStudentPage({ room, inZoom }: { room: string; inZoom: boolean }) {
  const { visit, zoom } = pageOf(room, inZoom)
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
  const { stage, part, group } = useZoom(zoom, visit, view)
  return (
    <PublicVisualsProvider look={look}>
      <ScreenBoundary onError={(error) => visit.oops(messageOf(error))} fallback={<Broken />}>
        {stage === 'asking' ? (
          <Lobby visit={visit} view={view} opening />
        ) : group ? (
          <GroupLesson visit={visit} view={view} board={view.board} group={view.group} zoom={part} own={own} onBroken={(error) => visit.oops(messageOf(error))} />
        ) : part?.first ? (
          <ZoomDoor zoom={part} />
        ) : !view.board ? (
          <Lobby visit={visit} view={view} zoomLink={part?.link} />
        ) : (
          <Lesson visit={visit} view={view} board={view.board} zoomLink={part?.link} />
        )}
      </ScreenBoundary>
    </PublicVisualsProvider>
  )
}

/** One visit for as long as the page is open, whatever React does. */
let page: { visit: Visit; zoom: Zoom } | null = null
function pageOf(room: string, inZoom: boolean) {
  if (page) return page
  const visit = createVisit(liveServer, room, own)
  const ask = liveServer ? askServer(liveServer) : async (of: string) => (await import('../lib/demo/demoApi')).lessonZoom(of)
  const zoom = createZoom(ask, room, inZoom, (on) => markLink(room, on))
  visit.cover(zoom.view().stage !== 'in')
  // A new version of the app waits until the lesson is over.
  holdUpdates(() => visit.view().board !== null && visit.view().phase !== 'ended')
  return (page = { visit, zoom })
}

/** The way to Zoom, as far as the lesson has a say in it. `group`: the page is a group lesson's, which may not have begun. */
function useZoom(zoom: Zoom, visit: Visit, view: VisitView): { stage: 'asking' | 'first' | 'in'; part: ZoomPart | null; group: boolean } {
  const { zoom: saved, stage, unopened } = useSyncExternalStore(zoom.subscribe, zoom.view)
  const first = stage === 'first' && saved !== null
  const { board, phase, closed, early, coachAway } = view
  // The coach may have saved another link since. (They're off to Zoom, or back from it: a good moment to ask.)
  useEffect(() => zoom.again(), [zoom, phase, coachAway])
  useEffect(() => visit.cover(stage !== 'in'), [visit, stage])
  // With the board in front of them they've arrived, however they got here.
  const arrived = stage === 'in' && phase === 'live' && (!view.group || view.group.who !== null)
  useEffect(() => {
    if (arrived) zoom.there()
  }, [zoom, arrived])
  useEffect(() => {
    if (phase === 'ended') zoom.over()
  }, [zoom, phase])
  useEffect(() => {
    if (closed) zoom.anew()
  }, [zoom, closed])
  // On a computer Zoom opens in a tab beside this one: the way back has a name.
  useEffect(() => {
    if (saved) document.title = 'Chessboard'
  }, [saved])
  const part = saved && {
    link: saved.link,
    first,
    unopened,
    onGo: () => {
      visit.anew()
      zoom.going()
    },
    onThere: () => {
      visit.anew()
      zoom.there()
    },
  }
  return { stage, part, group: board ? view.group !== null : early !== null || (first && saved.group) }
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

function Lesson({ visit, view, board, zoomLink }: { visit: Visit; view: VisitView; board: LiveBoard; zoomLink?: string }) {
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
        'side:grid-cols-[min(calc(100svh-1rem),calc(100vw-17.5rem))_15.5rem] side:grid-rows-[auto_1fr]',
      )}
      style={{ '--board': 'min(calc(100vw - 1rem), max(15rem, calc(100svh - 13.5rem)))' } as React.CSSProperties}
    >
      <div className="flex min-h-[3.75rem] items-center gap-3 rounded-xl border border-line bg-surface px-4 py-2 shadow-card side:col-start-2">
        <Light tone={words.tone} className={clsx('h-3 w-3 shrink-0 rounded-full', words.tone === 'wait' && 'animate-pulse')} />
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

      <div className="w-(--board) justify-self-center side:col-start-1 side:row-span-2 side:row-start-1 side:w-full">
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

      <div className="space-y-2.5 side:col-start-2">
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
            <FullScreenTool />
            {zoomLink && <ZoomTool link={zoomLink} />}
          </div>
        )}
        {drawing && !over && <Hint>Pieces don’t move while you’re drawing. Tap “Done drawing” to play.</Hint>}
        {lock === 'off' && !touched && !over && <Hint>Tap anywhere once so your screen stays on.</Hint>}
        {own && <Hint>This is your own look at what your student sees.</Hint>}
      </div>
    </main>
  )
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
