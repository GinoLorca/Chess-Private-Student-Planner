import { useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Board } from '../components/board/Board'
import { Page } from '../components/ui/Page'
import { Button } from '../components/ui/Button'
import { Check, LinkIcon } from '../components/ui/Icons'
import { copyText } from '../lib/links'
import { decodeSolve, openRoom, solveLink, type SolveState } from '../lib/shareSolve'

/**
 * The coach's side of a student link: the link to send, and the student's board
 * live, every move and every wrong try as it's played.
 */
export function WatchSolvePage() {
  const { code = '' } = useParams()
  const share = useMemo(() => decodeSolve(code), [code])
  const [state, setState] = useState<SolveState | null>(null)
  const [tries, setTries] = useState<string[]>([])
  const [copied, setCopied] = useState(false)
  const link = solveLink(code)

  useEffect(() => {
    if (!share) return
    let lastSeq = -1
    let lastMisses = 0
    const r = openRoom(share.room, {
      state: (s) => {
        if (s.seq === lastSeq) return
        lastSeq = s.seq
        if (s.wrong && s.misses > lastMisses) setTries((t) => [...t, s.wrong as string])
        lastMisses = s.misses
        setState(s)
      },
      // Ask the student's page where it is, in case it was opened before this view.
      joined: () => r.send('hello'),
    })
    return () => r.close()
  }, [share])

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
    <Page back={-1} title="Student link · live" width="wide">
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-start">
        <div className="mx-auto w-full max-w-[560px]">
          <Board fen={state?.fen ?? share.fen} orientation={white ? 'white' : 'black'} lastMove={state?.lastMove ?? null} />
        </div>
        <div className="space-y-4">
          <section className="rounded-xl border border-line bg-surface p-4 shadow-card">
            <p className="text-[12px] font-semibold tracking-wider text-ink-3 uppercase">Student's link</p>
            <p className="mt-1 text-[14px] text-ink-2">Send it in the Zoom chat, a text or an email. No account needed; it shows only this puzzle.</p>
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
            {tries.length > 0 && <p className="mt-2 text-[13.5px] text-ink-3">Wrong tries so far: {tries.join(', ')}</p>}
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
