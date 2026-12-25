import type { WireServer } from './wire.ts'

const KEY = 'live-fresh-start'
const NOT_AGAIN_FOR = 5 * 60_000
let busy = false

/**
 * The live lesson can't connect whatever is tried. If the server does answer
 * otherwise, it's this page that is stuck (an iPhone that changed networks can
 * end up like that): start it afresh, once. With no internet there's nothing
 * to be gained; the connection keeps trying by itself.
 */
export async function freshStart(server: WireServer | null) {
  if (!server || busy) return
  busy = true
  try {
    if (Date.now() - Number(sessionStorage.getItem(KEY) ?? 0) < NOT_AGAIN_FOR) return
    await Promise.race([
      fetch(`${server.url}/auth/v1/health`, { mode: 'no-cors', cache: 'no-store' }),
      new Promise((_, fail) => setTimeout(() => fail(new Error('no answer')), 6000)),
    ])
    // Not while something is being written: most texts are saved only once they're left.
    if (document.visibilityState !== 'visible' || document.activeElement?.matches('input, textarea, [contenteditable]')) return
    sessionStorage.setItem(KEY, String(Date.now()))
    window.location.reload()
  } catch {
    // No answer, or nowhere to note that this was tried: leave the page alone.
  } finally {
    busy = false
  }
}
