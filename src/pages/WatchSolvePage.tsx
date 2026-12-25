import { useEffect, useMemo, useRef, useState } from 'react'
import type { BoardArrow, BoardHighlight } from '../types/domain'
import { useRightClickDraw } from '../components/board/useRightClickDraw'
import { PickOverlay } from '../components/board/MoveBoard'
import { Chess, type Square } from 'chess.js'
import { useParams } from 'react-router-dom'
import { Board } from '../components/board/Board'
import { Page } from '../components/ui/Page'
import { Button } from '../components/ui/Button'
import { Check, LinkIcon } from '../components/ui/Icons'
import { copyText } from '../lib/links'
import { decodeSolve, openRoom, roomLink, solveLink, type SolveState } from '../lib/shareSolve'
import { FullscreenButton } from '../components/ui/FullscreenButton'

/**
 * The coach's side of a student link: the link to send, and the student's board
 * live, every move and every wrong try as it's played.
 */
export function WatchSolvePage() {
  const { code = '' } = useParams()
  const share = useMemo(() => decodeSolve(code), [code])
  const [state, setState] = useState<SolveState | null>(null)
  const [tries, setTries] = useState<string[]>([])
  // The piece the student has picked up (tapped or dragging), for the position it was picked in.
  const [pick, setPick] = useState<{ square: string | null; fen: string } | null>(null)
  // Something that went wrong on the student's page, as it reported it.
  const [problem, setProblem] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  // The short link (Messages and chats cut a long one in two); her page gets the puzzle from this page.
  const link = share ? roomLink(share.room) : solveLink(code)
  // What the coach draws on this board goes to the student's board too.
  const roomRef = useRef<ReturnType<typeof openRoom> | null>(null)
  const marks = useRef<{ arrows: BoardArrow[]; highlights: BoardHighlight[] }>({ arrows: [], highlights: [] })
  const sendMarks = (m: { arrows: BoardArrow[]; highlights: BoardHighlight[] }) => {
    marks.current = m
    roomRef.current?.send('marks', m)
  }

  useEffect(() => {
    if (!share) return
    let lastSeq = -1
    let lastMisses = 0
    const r = openRoom(share.room, {
      state: (s) => {
        if (s.seq === lastSeq) return
        // Her page may have just opened: it gets what's drawn.
        if (lastSeq === -1 || s.seq < lastSeq) r.send('marks', marks.current)
        lastSeq = s.seq
        if (s.wrong && s.misses > lastMisses) setTries((t) => [...t, s.wrong as string])
        lastMisses = s.misses
        setState(s)
      },
      // Ask the student's page where it is, in case it was opened before this view.
      select: (p) => setPick(p),
      oops: (message) => setProblem(message || 'unknown error'),
      want: () => r.send('puzzle', { code }),
      joined: () => r.send('hello'),
    })
    roomRef.current = r
    return () => r.close()
  }, [share, code])

  useEffect(() => {
    if (!copied) return
    const t = window.setTimeout(() => setCopied(false), 1800)
    return () => window.clearTimeout(t)
  }, [copied])

  if (!share) return <Page back={-1} title="Link not found">This student link isn't complete.</Page>
  const white = share.fen.split(' ')[1] !== 'b'
  const fullmove = Number(share.fen.split(' ')[5] ?? 1)
  const line = (sans: string[]) =>
    sans
      .map((san, i) => {
        const ply = i + (white ? 0 : 1)
        const n = Math.floor(ply / 2) + fullmove
        return ply % 2 === 0 ? `${n}. ${san}` : i === 0 ? `${n}… ${san}` : san
      })
      .join(' ')

  return (
    <Page back={-1} title="Student link · live" width="full">
      {/* The board as big as the screen allows; the link, the moves and the answer beside it on a wide screen. */}
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-center">
        <div className="mx-auto w-full max-w-[calc(100svh-140px-var(--strip))] lg:mx-0 lg:w-[min(calc(100svh-100px-var(--strip)),calc(100vw-470px))] lg:max-w-none">
          <CoachBoard
            fen={state?.fen ?? share.fen}
            orientation={white ? 'white' : 'black'}
            lastMove={state?.lastMove ?? null}
            room={share.room}
            onMarks={sendMarks}
            picked={pick && pick.fen === (state?.fen ?? share.fen) ? pick.square : null}
          />
          <p className="mt-2 text-center text-[13px] text-on-bg-2">Right-drag for an arrow, right-click a square to highlight it, click to clear: the student sees them too.</p>
        </div>
        <div className="mx-auto w-full max-w-xl space-y-4 lg:mx-0 lg:w-[390px] lg:shrink-0">
          <FullscreenButton />
          <section className="rounded-xl border border-line bg-surface p-4 shadow-card">
            <p className="text-[12px] font-semibold tracking-wider text-ink-3 uppercase">Student's link</p>
            <p className="mt-1 text-[14px] text-ink-2">Send it in the Zoom chat, a text or an email. No account needed; it shows only this puzzle. Keep this page open: the student's page gets the puzzle from it.</p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button variant="primary" icon={copied ? <Check size={17} /> : <LinkIcon size={17} />} onClick={async () => setCopied(await copyText(link))}>
                {copied ? 'Copied' : "Copy student's link"}
              </Button>
            </div>
            <input readOnly value={link} onFocus={(e) => e.currentTarget.select()} className="mt-3 h-10 w-full rounded-lg border border-line bg-surface-2 px-2 font-mono text-[12px] text-ink-2" aria-label="Student's link" />
          </section>

          <section className="rounded-xl border border-line bg-surface p-4 shadow-card" aria-live="polite">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[12px] font-semibold tracking-wider text-ink-3 uppercase">Student's moves</p>
              <span className="flex items-center gap-1.5 text-[13px] font-semibold text-ink-2">
                <span className={state ? 'h-2.5 w-2.5 rounded-full bg-[#2e9b4e]' : 'h-2.5 w-2.5 animate-pulse rounded-full bg-ink-3/50'} />
                {state ? 'Student has it open' : 'Waiting for the student to open it…'}
              </span>
            </div>
            {state?.solved && (
              <p className="mt-2 inline-block -rotate-3 rounded-md border-[3px] px-2 font-display text-[18px] font-bold tracking-[0.12em] uppercase" style={{ color: 'var(--stamp-taught)', borderColor: 'var(--stamp-taught)' }}>
                Solved{state.misses ? ` · ${state.misses} ✗` : ''}
              </p>
            )}
            <p className="mt-2 min-h-6 font-mono text-[16px] font-semibold text-ink">{state && state.played.length ? line(state.played) : '—'}</p>
            {state?.wrong && !state.solved && <p className="mt-1 text-[15px] font-semibold text-danger">Tried {state.wrong} ✗</p>}
            {pick?.square && pick.fen === (state?.fen ?? share.fen) && !state?.solved && (
              <p className="mt-1 text-[15px] font-semibold text-accent-strong">Selected: {pieceName(pick.fen, pick.square)}</p>
            )}
            {tries.length > 0 && <p className="mt-2 text-[13.5px] text-ink-3">Wrong tries so far: {tries.join(', ')}</p>}
            {problem && (
              <p className="mt-2 rounded-lg bg-warn-soft px-2.5 py-1.5 text-[13px] text-warn">
                The student's page reported a problem: {problem}
              </p>
            )}
          </section>

          <section className="rounded-xl border border-line bg-surface p-4 shadow-card">
            <p className="text-[12px] font-semibold tracking-wider text-ink-3 uppercase">Answer (only you see this)</p>
            <p className="mt-1 font-mono text-[15px] text-ink-2">{line(share.line) || '—'}</p>
          </section>
        </div>
      </div>
    </Page>
  )
}

/** The board on the Watch page: the student's position, and what the coach draws on it, sent to the student's board. */
function CoachBoard({
  fen,
  orientation,
  lastMove,
  room,
  onMarks,
  picked,
}: {
  fen: string
  orientation: 'white' | 'black'
  lastMove: { from: string; to: string } | null
  room: string
  onMarks: (m: { arrows: BoardArrow[]; highlights: BoardHighlight[] }) => void
  /** The square of the piece the student has picked up. */
  picked: string | null
}) {
  const boardRef = useRef<HTMLDivElement>(null)
  // Kept as she moves (they're for the lesson, not one position); a click clears them.
  const draw = useRightClickDraw({ boardRef, arrows: [], highlights: [], resetKey: room, clearOnClick: 'drawn' })
  const send = useRef(onMarks)
  useEffect(() => {
    send.current = onMarks
  })
  const key = draw.drawing ? null : JSON.stringify([draw.arrows, draw.highlights])
  useEffect(() => {
    if (key === null) return
    send.current({ arrows: draw.arrows, highlights: draw.highlights })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return (
    <Board
      ref={boardRef}
      fen={fen}
      orientation={orientation}
      lastMove={lastMove}
      arrows={draw.arrows}
      highlights={draw.highlights}
      selected={draw.from}
      onPointerDown={(e) => void draw.onPointerDown(e)}
      onContextMenu={draw.onContextMenu}
      overlay={<PickOverlay fen={fen} square={picked} orientation={orientation} />}
    />
  )
}

const PIECE_NAMES: Record<string, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' }

/** "knight on e7": the piece on a square of a position. */
function pieceName(fen: string, square: string): string {
  try {
    const p = new Chess(fen).get(square as Square)
    return p ? `${PIECE_NAMES[p.type]} on ${square}` : square
  } catch {
    return square
  }
}
