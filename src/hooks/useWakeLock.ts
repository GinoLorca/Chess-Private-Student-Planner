import { useEffect, useState } from 'react'

/** Safari counts a press as a touch only once it's let go: these are what a lock can be asked for on. */
const TOUCHES = ['pointerup', 'touchend', 'click', 'keydown']

/**
 * Keep the screen on while `active` (a lesson view, a live board). An iPad
 * that dims mid-puzzle breaks the flow at the table; Safari supports this
 * from iOS 16.4.
 *
 * The device lets go of it whenever the page is out of sight, and may refuse
 * it (a low battery, Safari before the first touch), so it's asked for again
 * when the page is back, when it was taken away, and on every touch until
 * it's there. `on` once it really holds, `off` until then, `none` where the
 * browser has no such thing.
 */
export function useWakeLock(active = true): 'on' | 'off' | 'none' {
  const [on, setOn] = useState(false)
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null
    let asking = false
    let over = false
    let again = 0

    const request = async () => {
      if (over || asking || lock || document.visibilityState !== 'visible') return
      asking = true
      try {
        const got = await navigator.wakeLock.request('screen')
        if (over) return void got.release().catch(() => {})
        lock = got
        setOn(true)
        got.addEventListener('release', () => {
          if (lock !== got) return
          lock = null
          setOn(false)
          window.clearTimeout(again)
          again = window.setTimeout(request, 1000)
        })
      } catch {
        // Not now: at the next touch.
      } finally {
        asking = false
      }
    }

    void request()
    document.addEventListener('visibilitychange', request)
    for (const touch of TOUCHES) window.addEventListener(touch, request, { capture: true, passive: true })
    return () => {
      over = true
      window.clearTimeout(again)
      document.removeEventListener('visibilitychange', request)
      for (const touch of TOUCHES) window.removeEventListener(touch, request, { capture: true })
      void lock?.release().catch(() => {})
      lock = null
      setOn(false)
    }
  }, [active])
  return 'wakeLock' in navigator ? (on ? 'on' : 'off') : 'none'
}
