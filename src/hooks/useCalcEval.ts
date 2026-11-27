import { useEffect, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import { Engine } from '../analysis/engine'
import type { CalcScore } from '../lib/captureCalc'

// The engine's score for the Capture Calculator: the position its board is on,
// and the one it started from. A small Stockfish of its own (one line, sixteen
// deep), started only while the calculator is on and its count shown, and gone
// with it. Scores are kept by position, so stepping back and forth asks once.

const DEPTH = 16
const SHOWN_FROM = 10 // shallower than this jumps about too much to print

/** The position, without the move counters: the same position reached two ways is one score. */
const key = (fen: string) => fen.split(' ').slice(0, 4).join(' ')

/** A position that's over has its score without asking: mate, or level. */
function overScore(fen: string): CalcScore | null {
  try {
    const chess = new Chess(fen)
    if (chess.isCheckmate()) return { type: 'mate', value: chess.turn() === 'w' ? -1 : 1, over: true }
    if (chess.isGameOver()) return { type: 'cp', value: 0, over: true }
    return null
  } catch {
    return null
  }
}

type Known = Record<string, { score: CalcScore; depth: number }>

export function useCalcEval(on: boolean, fen: string | null, startFen: string | null): { now: CalcScore | null; before: CalcScore | null } {
  // What's been worked out, by position: drawn from `scores`; the engine's own bookkeeping in `cache`.
  const [scores, setScores] = useState<Known>({})
  const cache = useRef<Known>({})
  const engine = useRef<Engine | null>(null)
  const searching = useRef<string | null>(null)
  const want = useRef<{ on: boolean; fen: string | null; startFen: string | null }>({ on: false, fen: null, startFen: null })

  useEffect(() => {
    want.current = { on, fen, startFen }
    // What to search next, if anything: the board's position first, then the start.
    const ask = () => {
      const w = want.current
      const f = w.on
        ? ([w.fen, w.startFen].find((x): x is string => Boolean(x) && !overScore(x as string) && (cache.current[key(x as string)]?.depth ?? 0) < DEPTH) ?? null)
        : null
      if (!f) {
        engine.current?.stop()
        searching.current = null
        return
      }
      if (searching.current === f) return
      searching.current = f
      if (!engine.current) {
        const e = new Engine({ multiPV: 1 })
        e.onInfo((info) => {
          if (!info.fen || info.multipv !== 1) return
          const k = key(info.fen)
          const had = cache.current[k]
          if (!had || info.depth >= had.depth) {
            cache.current = { ...cache.current, [k]: { score: info.score, depth: info.depth } }
            if (info.depth >= SHOWN_FROM) setScores(cache.current)
          }
          if (info.depth >= DEPTH && searching.current && key(searching.current) === k) {
            searching.current = null
            ask()
          }
        })
        engine.current = e
      }
      void engine.current.analyze(f, { depth: DEPTH })
    }
    if (!on) {
      // Off: the engine goes.
      engine.current?.quit()
      engine.current = null
      searching.current = null
      return
    }
    ask()
  }, [on, fen, startFen])

  useEffect(
    () => () => {
      engine.current?.quit()
      engine.current = null
    },
    [],
  )

  const known = (f: string | null): CalcScore | null => {
    if (!f) return null
    const over = overScore(f)
    if (over) return over
    const got = scores[key(f)]
    return got && got.depth >= SHOWN_FROM ? got.score : null
  }
  return { now: on ? known(fen) : null, before: on ? known(startFen) : null }
}
