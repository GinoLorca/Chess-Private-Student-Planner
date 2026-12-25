import { useEffect, useRef } from 'react'

/**
 * For a button that says something else from one moment to the next: a press
 * meant for what it said before does nothing. That's one that began less than
 * `wait` ms after it changed (`stands`: what it would do now), or 700 ms
 * after it came up: a double tap's second one, or a finger already on its way.
 */
export function useGuardedPress(stands: string, wait = 700) {
  const said = useRef<string | null>(null)
  const from = useRef(0)
  const began = useRef(0)
  useEffect(() => {
    if (said.current === stands) return
    from.current = performance.now() + (said.current === null ? 700 : wait)
    said.current = stands
  }, [stands, wait])
  return {
    onPointerDown: () => {
      began.current = performance.now()
    },
    /** (Pressed with a key, there's no pointer: detail is 0.) */
    counts: (e: { detail: number }) => (e.detail ? began.current : performance.now()) >= from.current,
  }
}
