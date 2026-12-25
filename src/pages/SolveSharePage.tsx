import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useParams } from 'react-router-dom'
import { useSolve } from '../hooks/useSolve'
import { SolveBoardView, SolveStatus } from '../components/board/SolveBoard'
import { decodeSolve, openRoom, roomFromCode, shareSteps, type SolveMarks, type SolveShare, type SolveState } from '../lib/shareSolve'
import { checkForUpdate } from '../lib/updates'
import { PublicVisualsProvider } from '../state/PieceSetContext'
import { FullscreenButton } from '../components/ui/FullscreenButton'

/**
 * The student's page: one position to solve, from a link, with no account.
 * Nothing else of the coach's shows. Every move and try goes out live to the
 * coach's Watch view.
 */
export function SolveSharePage() {
  const { code = '' } = useParams()
  const share = useMemo(() => decodeSolve(code), [code])
  const room = share || /^live/i.test(code) ? null : roomFromCode(code) // (a live lesson's link with letters missing is no puzzle's)
  // Not a link this copy knows: it may be an old copy kept on the device; look for the new one (the page reloads itself onto it).
  useEffect(() => {
    if (!share && !room) checkForUpdate().catch(() => undefined)
  }, [share, room])
  // A short link: the puzzle comes from the coach's open Watch page.
  if (room) return <FromCoach room={room} />
  if (!share) {
    return (
      <main className="grid min-h-svh place-items-center px-6 text-center">
        <div>
          <p className="text-[17px] text-on-bg-2">This link isn't complete. Ask your coach to send it again.</p>
          <button type="button" onClick={() => window.location.reload()} className="mt-4 rounded-xl border border-line bg-surface px-4 py-2 text-[15px] font-semibold text-ink">
            Try again
          </button>
        </div>
      </main>
    )
  }
  return <Guarded share={share} />
}

/** A short link: ask the coach's Watch page for the puzzle (again every couple of seconds until it answers). */
function FromCoach({ room }: { room: string }) {
  const [share, setShare] = useState<SolveShare | null>(null)
  useEffect(() => {
    if (share) return
    let asked: number | undefined
    const r = openRoom(room, {
      puzzle: (code) => {
        const s = decodeSolve(code)
        if (s && s.room === room) setShare(s)
      },
      joined: () => {
        r.send('want')
        asked = window.setInterval(() => r.send('want'), 2000)
      },
    })
    return () => {
      window.clearInterval(asked)
      r.close()
    }
  }, [room, share])
  if (!share) {
    return (
      <main className="grid min-h-svh place-items-center px-6 text-center">
        <p className="text-[17px] text-on-bg-2">Getting your puzzle from your coach…</p>
      </main>
    )
  }
  // In the coach's look, as their page sent it.
  return (
    <PublicVisualsProvider look={share.look}>
      <Guarded share={share} />
    </PublicVisualsProvider>
  )
}

/**
 * The puzzle, with anything that goes wrong on the student's page told to the
 * coach's Watch page (it shows there), and a Try again in place of a blank page.
 */
function Guarded({ share }: { share: SolveShare }) {
  useEffect(() => {
    const r = openRoom(share.room, {})
    const tell = (message: string) => r.send('oops', { message: `${message} (${navigator.userAgent.replace(/^Mozilla\/5\.0 /, '').slice(0, 120)})` })
    const onError = (e: ErrorEvent) => tell(e.message || 'error')
    const onRejection = (e: PromiseRejectionEvent) => tell(String((e.reason as Error)?.message ?? e.reason ?? 'error'))
    window.addEventListener('error', onError)
    window.addEventListener('unhandledrejection', onRejection)
    return () => {
      window.removeEventListener('error', onError)
      window.removeEventListener('unhandledrejection', onRejection)
      r.close()
    }
  }, [share.room])
  return (
    <SolveBoundary room={share.room}>
      <Solve share={share} />
    </SolveBoundary>
  )
}

class SolveBoundary extends Component<{ room: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: unknown) {
    const r = openRoom(this.props.room, {})
    r.send('oops', { message: error instanceof Error ? error.message : String(error) })
    window.setTimeout(() => r.close(), 1000)
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <main className="grid min-h-svh place-items-center px-6 text-center">
        <div>
          <p className="text-[17px] text-on-bg-2">Something went wrong with this puzzle.</p>
          <button type="button" onClick={() => window.location.reload()} className="mt-4 rounded-xl border border-line bg-surface px-4 py-2 text-[15px] font-semibold text-ink">
            Try again
          </button>
        </div>
      </main>
    )
  }
}

function Solve({ share }: { share: NonNullable<ReturnType<typeof decodeSolve>> }) {
  const steps = useMemo(() => shareSteps(share), [share])
  const solve = useSolve(steps, share.room)
  const white = share.fen.split(' ')[1] !== 'b'
  const label = (i: number) => {
    const ply = i - 1 + (white ? 0 : 1)
    const n = Math.floor(ply / 2) + Number(share.fen.split(' ')[5] ?? 1)
    return ply % 2 === 0 ? `${n}.` : `${n}…`
  }

  // Live to the coach: where the board is after every move or try, and again whenever the coach's view opens.
  const seq = useRef(0)
  const room = useRef<ReturnType<typeof openRoom> | null>(null)
  const latest = useRef<Omit<SolveState, 'seq'> | null>(null)
  const [live, setLive] = useState(false)
  // The coach's arrows and highlights, live.
  const [marks, setMarks] = useState<SolveMarks>({ arrows: [], highlights: [] })
  const state: Omit<SolveState, 'seq'> = {
    fen: solve.current.fen,
    lastMove: solve.current.from && solve.current.to ? { from: solve.current.from, to: solve.current.to } : null,
    played: solve.steps.slice(1, solve.step + 1).map((s) => s.san ?? ''),
    wrong: solve.wrong,
    misses: solve.misses,
    solved: solve.solved,
  }
  latest.current = state
  useEffect(() => {
    const r = openRoom(share.room, {
      hello: () => latest.current && r.send('state', { ...latest.current, seq: ++seq.current }),
      marks: (m) => setMarks({ arrows: m.arrows ?? [], highlights: m.highlights ?? [] }),
      joined: () => {
        setLive(true)
        if (latest.current) r.send('state', { ...latest.current, seq: ++seq.current })
      },
      left: () => setLive(false),
    })
    room.current = r
    return () => r.close()
  }, [share.room])
  useEffect(() => {
    room.current?.send('state', { ...state, seq: ++seq.current })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.fen, state.wrong, state.misses, state.solved])

  const prompt = share.prompt.trim() || `${white ? 'White' : 'Black'} to move.`
  return (
    <main className="min-h-svh">
      {/* As big as the screen allows: on a wide screen the board takes the height and the rest goes beside it. */}
      <div className="pt-safe mx-auto flex w-full flex-col gap-3 px-4 pt-4 pb-8 lg:flex-row lg:items-start lg:justify-center lg:gap-5">
        <div className="mx-auto w-full max-w-[calc(100svh-210px)] min-w-[280px] lg:mx-0 lg:w-[min(calc(100svh-40px),calc(100vw-400px))] lg:max-w-none">
          <SolveBoardView
            solve={solve}
            orientation={white ? 'white' : 'black'}
            arrows={marks.arrows}
            highlights={marks.highlights}
            // The piece she picks up shows on the coach's board too, with its moves.
            onSelect={(square) => {
              room.current?.send('select', { square, fen: solve.current.fen })
            }}
          />
        </div>
        <div className="mx-auto w-full max-w-[calc(100svh-210px)] min-w-[280px] order-first space-y-3 lg:order-last lg:mx-0 lg:w-[330px] lg:max-w-none lg:min-w-0">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3 shadow-card">
            <h1 className="min-w-0 text-[22px] leading-tight font-bold text-ink">{prompt}</h1>
            <span className="flex shrink-0 items-center gap-1.5 text-[12.5px] font-semibold text-ink-3" title={live ? 'Your coach can see your moves' : 'Connecting…'}>
              <span className={live ? 'h-2.5 w-2.5 rounded-full bg-[#2e9b4e]' : 'h-2.5 w-2.5 rounded-full bg-ink-3/50'} />
              <span>{live ? 'Live' : '…'}</span>
            </span>
          </div>
          <div className="rounded-xl border border-line bg-surface px-4 py-2.5 shadow-card">
            {solve.step === 0 && !solve.wrong ? (
              <p className="min-h-9 py-1.5 text-[15px] text-ink-2">Find the best move: drag a piece, or tap it and then a square.</p>
            ) : (
              <SolveStatus solve={solve} label={label} />
            )}
            {solve.wrong && !solve.solved && <p className="pb-1 text-[14px] font-medium text-danger">Not quite. Try again.</p>}
          </div>
          <FullscreenButton />
        </div>
      </div>
    </main>
  )
}
