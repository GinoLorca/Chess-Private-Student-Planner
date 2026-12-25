import type { Marks, Place } from './board.ts'
import { freshStart } from './fresh.ts'
import { createGuest, type Guest, type GuestView } from './guest.ts'
import { parse } from './protocol.ts'
import { onTick } from './ticker.ts'
import { openWire, type Wire, type WireServer } from './wire.ts'

// ---------------------------------------------------------------------------
// The student's page: a guest of the lesson (guest.ts) with its connection,
// from when it opens until it's closed. Left open with nobody there for hours, it
// hangs up; looked at again, or asked to, it joins again.
// ---------------------------------------------------------------------------

/** No sign of the coach for this long, and nobody has looked at the page either: hang up. */
const HANG_UP_AFTER = 3 * 3600_000

export interface VisitView extends GuestView {
  /** Hung up after hours with nobody there. */
  closed: boolean
}

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => (byte % 36).toString(36)).join('')

/** `own`: the coach's own look at the page. */
export function createVisit(server: WireServer | null, room: string, own: boolean) {
  const listeners = new Set<() => void>()
  let guest: Guest
  let wire: Wire | null = null
  let rest: (() => void) | null = null
  let usedAt = 0
  let view: VisitView

  function refresh() {
    view = { ...guest.view(), closed: wire === null }
    listeners.forEach((fn) => fn())
  }

  function join() {
    if (wire) return
    guest = createGuest({ me: newId(), own, now: () => Date.now(), send: (msg) => wire?.send(msg), onChange: refresh })
    wire = openWire(server, room, {
      joined: (on) => guest.wire(on),
      message: (raw) => {
        const msg = parse(raw)
        if (msg) guest.receive(msg)
      },
      // What the student did since is only here, and gone with the page.
      stuck: () => !guest.view().sending && void freshStart(server),
    })
    guest.away(document.visibilityState !== 'visible')
    usedAt = Date.now()
    rest = onTick(() => {
      guest.tick()
      if (guest.view().phase === 'live') usedAt = Date.now()
      else if (Date.now() - usedAt > HANG_UP_AFTER) hangUp()
    })
    refresh()
  }

  function hangUp() {
    rest?.()
    rest = null
    wire?.close()
    wire = null
    refresh()
  }

  const looked = () => {
    const visible = document.visibilityState === 'visible'
    guest.away(!visible)
    if (!visible) return
    usedAt = Date.now()
    join()
  }
  document.addEventListener('visibilitychange', looked)
  window.addEventListener('pageshow', looked)
  window.addEventListener('pagehide', () => guest.away(true))
  join()

  return {
    subscribe: (fn: () => void) => {
      listeners.add(fn)
      return () => void listeners.delete(fn)
    },
    view: () => view,
    join,
    play: (san: string, place: Place) => guest.play(san, place),
    marks: (patch: Partial<Marks>, place: Place) => guest.marks(patch, place),
    pick: (square: string | null) => guest.pick(square),
    oops: (message: string | null) => guest.oops(message),
  }
}

export type Visit = ReturnType<typeof createVisit>
