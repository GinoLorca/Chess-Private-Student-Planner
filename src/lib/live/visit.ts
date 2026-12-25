import type { Marks, Place } from './board.ts'
import { freshStart } from './fresh.ts'
import { isName, seatOf } from './group.ts'
import { createGuest, type Guest, type GuestSave, type GuestView } from './guest.ts'
import { VERSION, parse, parseChild } from './protocol.ts'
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
// of reach. In a group it's kept in sight too: who the child is and their move
// are there however the page came to load again. Checked as strictly as what
// comes over the network.

const KEY = 'live-visit'
/** Any later and it's another lesson. */
const KEPT_FOR = 3600_000

function parseSave(raw: unknown, room: string): GuestSave | null {
  const x = raw as Partial<GuestSave & { room: string }> | null
  const ago = Date.now() - Number(x?.heardAt)
  if (!x || x.room !== room || !(ago >= 0 && ago < KEPT_FOR)) return null
  const state = parse(x.state)
  const acts = parse({ v: VERSION, t: 'acts', me: x.me, list: x.pending })
  if (state?.t !== 'state' || acts?.t !== 'acts') return null
  const child = x.who ? parseChild({ ...x.who, answer: x.mine ?? null }) : null
  return {
    me: acts.me,
    state,
    heardAt: Number(x.heardAt),
    pending: acts.list,
    ...(child && { who: { lesson: child.lesson, name: child.name, seat: seatOf(child.name) } }),
    ...(child?.answer && { mine: child.answer }),
  }
}

/** The first name typed last on this device: for the next group lesson one tap is enough. */
const NAME = 'live-name'
/** Until the lesson is over: who the child on this device is in it, and their answer. For the next page of it: the link tapped again in the chat opens a new one each time. */
const CHILD = 'live-child'

/** `own`: the coach's own look at the page. */
export function createVisit(server: WireServer | null, room: string, own: boolean, storage: { device: () => Storage; tab: () => Storage } = { device: () => localStorage, tab: () => sessionStorage }) {
  const listeners = new Set<() => void>()
  let guest: Guest
  let wire: Wire | null = null
  let rest: (() => void) | null = null
  let usedAt = 0
  let view: VisitView

  const inSight = () => document.visibilityState === 'visible'

  // Storage can be full or off: then the board comes from the coach's device, and the name is typed again.
  function keep(save: GuestSave | null) {
    try {
      if (save) storage.tab().setItem(KEY, JSON.stringify({ room, ...save }))
      else storage.tab().removeItem(KEY)
    } catch {
      // see above
    }
  }
  function kept(): GuestSave | null {
    try {
      return parseSave(JSON.parse(storage.tab().getItem(KEY) ?? 'null'), room)
    } catch {
      return null
    }
  }
  const keepIfNeeded = () => keep(inSight() && !guest.view().group ? null : guest.save())

  // (Not on a device of the coach's: there every tab is a child of its own, to try things out.)
  /** What this page has put by about its child for the others on this device. */
  let told = { lesson: '', text: '' }
  function onDevice() {
    try {
      return parseChild(JSON.parse(storage.device().getItem(CHILD) ?? 'null'))
    } catch {
      return null
    }
  }
  function tellDevice() {
    if (own) return
    const { who, mine } = guest.save() ?? {}
    try {
      if (view.phase === 'ended') {
        if (told.lesson && onDevice()?.lesson === told.lesson) storage.device().removeItem(CHILD)
      } else if (who && inSight()) {
        const text = JSON.stringify({ lesson: who.lesson, name: who.name, answer: mine ?? null })
        if (text !== told.text) storage.device().setItem(CHILD, text)
        told = { lesson: who.lesson, text }
      }
    } catch {
      // then the next page asks for the name
    }
  }
  function askDevice() {
    const child = own ? null : onDevice()
    if (child) guest.recall(child)
  }

  function refresh() {
    view = { ...guest.view(), closed: wire === null }
    if (!inSight() || view.group) keepIfNeeded()
    if (view.group) tellDevice()
    listeners.forEach((fn) => fn())
  }

  function join() {
    if (wire) return
    guest = createGuest({ me: newId(), own, before: kept(), now: () => Date.now(), send: (msg) => wire?.send(msg), onChange: refresh })
    wire = openWire(server, room, {
      joined: (on) => guest.wire(on),
      message: (raw) => {
        const msg = parse(raw)
        if (msg) guest.receive(msg)
      },
      stuck: (connect) => void freshStart(server, connect),
    })
    guest.away(!inSight())
    askDevice()
    keepIfNeeded()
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
    keepIfNeeded()
    if (!inSight()) return
    usedAt = Date.now()
    join()
    askDevice()
  }
  document.addEventListener('visibilitychange', looked)
  window.addEventListener('pageshow', looked)
  window.addEventListener('pagehide', () => {
    guest.away(true)
    keep(guest.save())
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
    // In a group (guest.ts).
    enter: (typed: string) => {
      const who = guest.enter(typed) ? guest.view().group?.who : null
      if (!who) return false
      try {
        storage.device().setItem(NAME, who.name)
      } catch {
        // then it's typed again next time
      }
      return true
    },
    /** The name that was typed last on this device. It's nowhere else. */
    knownName: (): string | null => {
      try {
        const name = storage.device().getItem(NAME)
        return isName(name) ? name : null
      } catch {
        return null
      }
    },
    answer: (san: string) => guest.answer(san),
    done: () => guest.done(),
    why: (text: string) => guest.why(text),
    oops: (message: string | null) => guest.oops(message),
  }
}

export type Visit = ReturnType<typeof createVisit>
