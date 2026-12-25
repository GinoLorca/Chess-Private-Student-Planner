import type { Marks, Place } from './board.ts'
import { freshStart } from './fresh.ts'
import { createGuest, type Guest, type GuestSave, type GuestView } from './guest.ts'
import { VERSION, parse } from './protocol.ts'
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

// ---------- Kept in this tab, for as long as the page is out of sight ----------
// A phone may shut the page down while Zoom is in front. Opened again it has the
// board at once, and what the student did last, even with the coach's device out
// of reach. Checked as strictly as what comes over the network.

const KEY = 'live-visit'
/** Any later and it's another lesson. */
const KEPT_FOR = 3600_000

function keep(room: string, save: GuestSave | null) {
  try {
    if (save) sessionStorage.setItem(KEY, JSON.stringify({ room, ...save }))
    else sessionStorage.removeItem(KEY)
  } catch {
    // then the board comes from the coach's device
  }
}
function kept(room: string): GuestSave | null {
  try {
    const raw = JSON.parse(sessionStorage.getItem(KEY) ?? 'null')
    const ago = Date.now() - raw?.heardAt
    if (raw?.room !== room || !(ago >= 0 && ago < KEPT_FOR)) return null
    const state = parse(raw.state)
    const acts = parse({ v: VERSION, t: 'acts', me: raw.me, list: raw.pending })
    return state?.t === 'state' && acts?.t === 'acts' ? { me: acts.me, state, heardAt: raw.heardAt, pending: acts.list } : null
  } catch {
    return null
  }
}

/** `own`: the coach's own look at the page. */
export function createVisit(server: WireServer | null, room: string, own: boolean) {
  const listeners = new Set<() => void>()
  let guest: Guest
  let wire: Wire | null = null
  let rest: (() => void) | null = null
  let usedAt = 0
  let view: VisitView

  const inSight = () => document.visibilityState === 'visible'
  const keepWhileHidden = () => keep(room, inSight() ? null : guest.save())

  function refresh() {
    view = { ...guest.view(), closed: wire === null }
    if (!inSight()) keepWhileHidden()
    listeners.forEach((fn) => fn())
  }

  function join() {
    if (wire) return
    guest = createGuest({ me: newId(), own, before: kept(room), now: () => Date.now(), send: (msg) => wire?.send(msg), onChange: refresh })
    wire = openWire(server, room, {
      joined: (on) => guest.wire(on),
      message: (raw) => {
        const msg = parse(raw)
        if (msg) guest.receive(msg)
      },
      stuck: (connect) => void freshStart(server, connect),
    })
    guest.away(!inSight())
    keepWhileHidden()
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
    guest.away(!inSight())
    keepWhileHidden()
    if (!inSight()) return
    usedAt = Date.now()
    join()
  }
  document.addEventListener('visibilitychange', looked)
  window.addEventListener('pageshow', looked)
  window.addEventListener('pagehide', () => {
    guest.away(true)
    keep(room, guest.save())
  })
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
