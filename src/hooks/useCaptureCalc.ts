import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { calcCount, calcLine, calcPlay, calcStart, calcStep, sideToMove, startText, type CalcState } from '../lib/captureCalc'
import { isTextTarget } from '../lib/clicker'
import { useCalcEval } from './useCalcEval'

const HIDE_KEY = 'captureCalc.hideCount'

/** "Hide the count" is remembered on this device. */
function readHideCount(): boolean {
  try {
    return localStorage.getItem(HIDE_KEY) === '1'
  } catch {
    return false
  }
}
function writeHideCount(on: boolean) {
  try {
    if (on) localStorage.setItem(HIDE_KEY, '1')
    else localStorage.removeItem(HIDE_KEY)
  } catch {
    // private browsing: just this time
  }
}

/**
 * The Capture Calculator on a puzzle board: turned on at the position the board
 * shows, it takes the board over (moves for both sides, nothing saved) and the
 * card counts. V turns it on and off, Esc turns it off; while it's on, the
 * page hands the clicker and arrow keys to `forward` / `back`.
 *
 * `here()` is where the board is when it's turned on: its position and the
 * move that reached it ("14...Nd7"), or null at the puzzle's start.
 */
export function useCaptureCalc(here: () => { fen: string; label: string | null }, enabled = true) {
  const [calc, setCalc] = useState<CalcState | null>(null)
  const [hidden, setHiddenState] = useState(readHideCount)
  const line = useMemo(() => (calc ? calcLine(calc.startFen, calc.sans) : null), [calc])
  const count = useMemo(() => (calc && line ? calcCount(line, calc.at) : null), [calc, line])
  // On once turned on; `count` stays null when the position can't be played from (not a legal position).
  const on = Boolean(calc)
  const fen = count?.fen ?? null
  const engine = useCalcEval(on && !hidden, fen, line?.startFen ?? null)
  const move = calc && line && calc.at > 0 ? line.moves[calc.at - 1] : null

  const hereRef = useRef(here)
  useEffect(() => {
    hereRef.current = here
  })
  const start = useCallback(() => {
    const h = hereRef.current()
    setCalc(calcStart(h.fen, h.label))
  }, [])
  const stop = useCallback(() => setCalc(null), [])
  const toggle = useCallback(() => (calc ? stop() : start()), [calc, start, stop])
  const play = useCallback((san: string) => setCalc((c) => (c ? calcPlay(c, san) : c)), [])
  const go = useCallback((at: number) => setCalc((c) => (c ? calcStep(c, at) : c)), [])
  const forward = useCallback(() => setCalc((c) => (c ? calcStep(c, c.at + 1) : c)), [])
  const back = useCallback(() => setCalc((c) => (c ? calcStep(c, c.at - 1) : c)), [])
  const setHidden = useCallback((h: boolean) => {
    setHiddenState(h)
    writeHideCount(h)
  }, [])

  // V on and off; Esc off. (The clicker's keys are the page's, handed over while it's on.)
  useEffect(() => {
    if (!enabled) return
    const onKey = (e: KeyboardEvent) => {
      if (isTextTarget(e.target) || e.metaKey || e.ctrlKey || e.altKey) return
      if ((e.key === 'v' || e.key === 'V') && !e.repeat) {
        e.preventDefault()
        toggle()
      } else if (e.key === 'Escape' && calc) {
        e.preventDefault()
        stop()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toggle, stop, calc, enabled])

  return {
    on,
    calc,
    line,
    count,
    /** The calculator's board: its position and the move that reached it. */
    fen,
    lastMove: move ? { from: move.from, to: move.to } : null,
    /** The card's first line. */
    startLine: calc ? startText(calc.startLabel, sideToMove(calc.startFen)) : '',
    engine,
    hidden,
    setHidden,
    start,
    stop,
    toggle,
    play,
    go,
    forward,
    back,
  }
}

export type CaptureCalc = ReturnType<typeof useCaptureCalc>
