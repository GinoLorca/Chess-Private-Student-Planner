import type { WireServer } from './wire.ts'

const KEY = 'live-fresh-start'
const NOT_AGAIN_FOR = 5 * 60_000
/** With the server within reach, a new connection is up long before this. */
const PATIENCE = 15_000
let busy = false
let stuckAt = 0

/**
 * The live lesson can't connect whatever is tried (called again and again while
 * that's so; `connect` tries a new one at once). Most often the internet is
 * gone: once the server answers, a new connection comes up and that's that. If
 * it doesn't, it's this page that is stuck (an iPhone that changed networks can
 * end up like that): start it afresh, once.
 */
export async function freshStart(server: WireServer | null, connect: () => void) {
  stuckAt = Date.now()
  if (!server || busy) return
  busy = true
  const answers = () =>
    Promise.race([
      fetch(`${server.url}/auth/v1/health`, { mode: 'no-cors', cache: 'no-store' }),
      new Promise((_, fail) => setTimeout(() => fail(new Error('no answer')), 6000)),
    ])
  try {
    await answers()
    connect()
    await new Promise((done) => setTimeout(done, PATIENCE))
    await answers()
    // Not said for a while: it's connected.
    if (Date.now() - stuckAt > 2000) return
    // Not while something is being written: most texts are saved only once they're left.
    if (document.visibilityState !== 'visible' || document.activeElement?.matches('input, textarea, [contenteditable]')) return
    if (Date.now() - Number(sessionStorage.getItem(KEY) ?? 0) < NOT_AGAIN_FOR) return
    sessionStorage.setItem(KEY, String(Date.now()))
    window.location.reload()
  } catch {
    // No answer, or nowhere to note that this was tried: leave the page alone.
  } finally {
    busy = false
  }
}
