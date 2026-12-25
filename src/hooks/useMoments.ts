import { useEffect, useState } from 'react'

// What a live lesson's student page knows of time passing.

/** With no word from the coach for this long the screen may go to sleep. */
export const AWAKE_FOR = 15 * 60_000

/** True for a moment after `what` changes (not when it first shows). */
export function useFresh(what: string, ms = 4000): boolean {
  const [seen, setSeen] = useState(what)
  useEffect(() => {
    if (seen === what) return
    const t = window.setTimeout(() => setSeen(what), ms)
    return () => window.clearTimeout(t)
  }, [seen, what, ms])
  return seen !== what
}

/** The page has just opened, or come back into sight. */
export function useJustBack(ms = 5000): boolean {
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

/** `waiting` has been going on for this long. */
export function useSlow(waiting: boolean, ms: number): boolean {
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

/** The page has been touched: a phone only keeps its screen on for one that has. */
export function useTouched(): boolean {
  const [touched, setTouched] = useState(false)
  useEffect(() => {
    if (touched) return
    const touch = () => setTouched(true)
    window.addEventListener('pointerup', touch)
    return () => window.removeEventListener('pointerup', touch)
  }, [touched])
  return touched
}
