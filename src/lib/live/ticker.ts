// ---------------------------------------------------------------------------
// A beat twice a second for everything a live lesson does by the clock. The
// coach's window is often behind Zoom, and a page out of sight has its own
// timers slowed to once a second, then once a minute; a worker's keep time.
// ---------------------------------------------------------------------------

const EVERY = 500
const listeners = new Set<() => void>()
let stop: (() => void) | null = null

const beat = () => listeners.forEach((fn) => fn())

function byTimer(): () => void {
  const timer = window.setInterval(beat, EVERY)
  return () => window.clearInterval(timer)
}

function start(): () => void {
  let end: () => void
  try {
    const url = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${EVERY})`], { type: 'text/javascript' }))
    const worker = new Worker(url)
    end = () => worker.terminate()
    worker.onmessage = beat
    // A browser that won't run it: the page's own timer, for what that's worth.
    worker.onerror = () => {
      worker.terminate()
      end = byTimer()
    }
  } catch {
    end = byTimer()
  }
  return () => end()
}

/** Calls `fn` twice a second until the returned function is called. */
export function onTick(fn: () => void): () => void {
  listeners.add(fn)
  stop ??= start()
  return () => {
    listeners.delete(fn)
    if (listeners.size) return
    stop?.()
    stop = null
  }
}
