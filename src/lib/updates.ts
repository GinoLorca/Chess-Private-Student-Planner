import { registerSW } from 'virtual:pwa-register'

// ---------------------------------------------------------------------------
// A new version of the app. It's looked for at launch, every hour, on a pull
// down and from Settings; once it's on the device the page reloads itself
// onto it, so an installed iPad app never sits on an old build.
//
// Never in the middle of a live lesson, on either side of it. While one is on
// nothing is looked for, and a version that arrives by itself (the browser
// looks whenever a page of the app opens) waits: the page goes over to it the
// next time it's out of sight with no lesson on. Until then it runs on what
// it has loaded; the files of its own version may be gone from the device,
// which is why a live lesson loads every screen beforehand (App.tsx).
//
// Nor under a text that's being written: most are saved only once they're left.
// ---------------------------------------------------------------------------

const holds = new Set<() => boolean>()
const held = () => [...holds].some((hold) => hold())
const writing = () => document.activeElement?.matches('input, textarea, [contenteditable]') === true
const busy = () => held() || writing()

/** Updates wait for as long as `hold` says so. */
export function holdUpdates(hold: () => boolean): () => void {
  holds.add(hold)
  return () => void holds.delete(hold)
}

let waiting = false
let forced = false
/** Out of sight for this long first: what was just written is saved by then. */
const SAVED_AFTER = 3000

/** Once, as the page starts. `visitor`: a student opening a lesson's link; nothing of the app is put on their device. */
export function startUpdates({ visitor = false } = {}) {
  // A screen of this version that is neither on the device any more nor on the server: over to the new one.
  // (Not without a connection: then there may be nothing to come back to.)
  window.addEventListener('vite:preloadError', () => {
    fetch(window.location.pathname, { cache: 'no-store' })
      .then((answer) => answer.ok && reloadOnce('screen-gone', 60_000))
      .catch(() => undefined)
  })
  if (visitor && !navigator.serviceWorker?.controller) return
  registerSW({
    immediate: true,
    onNeedReload: () => {
      if (forced || !busy()) window.location.reload()
      else waiting = true
    },
    onRegisteredSW(_url, registration) {
      if (registration) window.setInterval(() => !held() && registration.update().catch(() => undefined), 60 * 60 * 1000)
    },
  })
  const goOver = () => document.visibilityState === 'hidden' && !busy() && window.location.reload()
  document.addEventListener('visibilitychange', () => {
    if (waiting && document.visibilityState === 'hidden') window.setTimeout(goOver, SAVED_AFTER)
  })
}

/**
 * Look for a newer version now. `found`: it's on its way, and the page reloads
 * by itself. `held`: a lesson is on, it can wait.
 */
export async function checkForUpdate(): Promise<'found' | 'current' | 'held'> {
  if (held()) return 'held'
  const registration = await navigator.serviceWorker?.getRegistration()
  if (!registration) return 'current'
  await registration.update()
  registration.waiting?.postMessage({ type: 'SKIP_WAITING' })
  return registration.waiting || registration.installing ? 'found' : 'current'
}

/**
 * The other side of the lesson runs a newer version than this page can follow:
 * over to it now, lesson or not.
 */
export async function updateNow() {
  forced = true
  try {
    const registration = await navigator.serviceWorker?.getRegistration()
    await registration?.update()
    // It reloads by itself once the new version is ready.
    if (registration?.installing || registration?.waiting) return
  } catch {
    // no answer: a reload is all that's left
  }
  reloadOnce('too-old', 60_000)
}

/** Reload, unless that was done for the same reason a moment ago. False when it isn't done. */
function reloadOnce(why: string, notWithin: number): boolean {
  try {
    const key = `reloaded:${why}`
    if (Date.now() - Number(sessionStorage.getItem(key) ?? 0) < notWithin) return false
    sessionStorage.setItem(key, String(Date.now()))
  } catch {
    // Nowhere to note it: a page that keeps reloading would be worse.
    return false
  }
  window.location.reload()
  return true
}
