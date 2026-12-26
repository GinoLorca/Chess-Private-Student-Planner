import type { Marks, Place } from './board.ts'
import { freshStart } from './fresh.ts'
import { cleanName, isName, seatOf, type ChildPart } from './group.ts'
import { createGuest, type ChildName, type Guest, type GuestSave, type GuestView } from './guest.ts'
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
  /** The name a child gave before the coach was live: it goes in by itself once the lesson has begun and they look at the page. */
  early: string | null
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

/** In this tab, until the lesson begins: the name given before it. */
const EARLY = 'live-early'

/** The first name typed last on this device: for the next group lesson one tap is enough. */
const NAME = 'live-name'
/** Until the lesson is over: who the child on this device is in it, and their answer. For the next page of it: the link tapped again in the chat opens a new one each time. */
const CHILD = 'live-child'

function parsePutBy(raw: string | null): ChildPart | null {
  try {
    return parseChild(JSON.parse(raw ?? 'null'))
  } catch {
    return null
  }
}
/** It's about the child who's on this page. */
const isSame = (child: ChildPart | null, who: ChildName | undefined): child is ChildPart => child !== null && child.lesson === who?.lesson && seatOf(child.name) === who.seat

/** `own`: the coach's own look at the page. */
export function createVisit(server: WireServer | null, room: string, own: boolean, storage: { device: () => Storage; tab: () => Storage } = { device: () => localStorage, tab: () => sessionStorage }) {
  const listeners = new Set<() => void>()
  let guest: Guest
  let wire: Wire | null = null
  let rest: (() => void) | null = null
  let usedAt = 0
  /** Hung up because the child is on another page of this device. */
  let aside = false
  /** The way to Zoom is in front of the board. */
  let covered = false
  /** They've had the lesson's board in front of them. (Only then it's over for them too: the coach's device says so for ten minutes, also to those who are here for the next one.) */
  let met = false
  let early = keptEarly()
  let view: VisitView

  const inSight = () => document.visibilityState === 'visible'

  // Storage can be full or off: then the board comes from the coach's device, and the name is typed again.
  function keep(save: GuestSave | null) {
    try {
      if (save) storage.tab().setItem(KEY, JSON.stringify({ room, met, ...save }))
      else storage.tab().removeItem(KEY)
    } catch {
      // see above
    }
  }
  function kept(): (GuestSave & { met: boolean }) | null {
    try {
      const x = JSON.parse(storage.tab().getItem(KEY) ?? 'null') as { met?: unknown } | null
      const save = parseSave(x, room)
      return save && { ...save, met: x?.met !== false }
    } catch {
      return null
    }
  }
  const keepIfNeeded = () => keep(inSight() && !guest.view().group ? null : guest.save())
  function keptEarly(): { name: string; at: number } | null {
    try {
      const x = JSON.parse(storage.tab().getItem(EARLY) ?? 'null') as { room?: unknown; name?: unknown; at?: unknown } | null
      return x?.room === room && isName(x.name) ? { name: x.name, at: Number(x.at) } : null
    } catch {
      return null
    }
  }
  function setEarly(name: string | null) {
    early = name === null ? null : { name, at: Date.now() }
    try {
      if (early) storage.tab().setItem(EARLY, JSON.stringify({ room, ...early }))
      else storage.tab().removeItem(EARLY)
    } catch {
      // see above
    }
  }

  // (Not on a device of the coach's: there every tab is a child of its own, to try things out.)
  /** What this page has put by about its child for the others on this device, with its mark: the page in front puts it by last. */
  let told = { lesson: '', text: '' }
  const mark = newId()
  function onDevice() {
    try {
      return parsePutBy(storage.device().getItem(CHILD))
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
        // (A page from before may not have heard of the latest question yet. What was answered to it isn't lost then.)
        const there = onDevice()
        const newer = isSame(there, who) && (there.answer?.k ?? 0) > (mine?.k ?? 0)
        const text = JSON.stringify({ lesson: who.lesson, name: who.name, answer: newer ? there.answer : (mine ?? null), page: mark })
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
    if (early && !(Date.now() - early.at < KEPT_FOR && Date.now() >= early.at)) setEarly(null)
    const { group: begun, phase } = guest.view()
    // (In sight only: a page forgotten behind others, from trying the link, would bring in a child who isn't there.)
    if (early && begun && phase !== 'ended' && inSight()) {
      const { name } = early
      const seat = seatOf(name)
      // (Another page of this device may have been here before. Somebody else of that name, or the child's other device: then the page asks.)
      if (begun.who?.seat === seat || !begun.seats.includes(seat)) setEarly(null)
      // (It comes by here again.)
      if (!early && begun.who?.seat !== seat && guest.enter(name)) return
    }
    const now = guest.view()
    // (`live`, not just a board: back from Zoom a phone still has the one from before, for a moment.)
    if (now.board && now.phase === 'live' && !covered && inSight()) met = true
    // A lesson that's over is for those who were in it. Whoever came while it was ending, or is on the way to Zoom, is here for the next one.
    const past = now.phase === 'ended' && (!met || covered)
    // (While the child is on another page nobody sees this one; looked at, it's back before anything is drawn.)
    view = { ...now, ...(past && { phase: 'waiting', board: null, group: null }), closed: wire === null && !aside, early: early?.name ?? null }
    if (!inSight() || view.group) keepIfNeeded()
    const group = view.group
    // (What was answered on another page of this device is known here too, before this one puts by that it has no answer.)
    if (group?.who && group.round && (group.elsewhere || group.move === null)) askDevice()
    if (group) tellDevice()
    listeners.forEach((fn) => fn())
  }

  function join() {
    if (wire) return
    aside = false
    const before = kept()
    met = before?.met === true
    guest = createGuest({ me: newId(), own, before, now: () => Date.now(), send: (msg) => wire?.send(msg), onChange: refresh })
    wire = openWire(server, room, {
      joined: (on) => guest.wire(on),
      message: (raw) => {
        const msg = parse(raw)
        if (msg) guest.receive(msg)
      },
      stuck: (connect) => void freshStart(server, connect),
    })
    away()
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

  const away = () => guest.away(!inSight() || covered)
  const looked = () => {
    away()
    keepIfNeeded()
    if (!inSight()) {
      told.text = ''
      return
    }
    usedAt = Date.now()
    join()
    askDevice()
    refresh()
    if (view.group) tellDevice()
  }
  document.addEventListener('visibilitychange', looked)
  // The link tapped again opens another tab. On a computer the one behind it stays awake, and costs everybody's line as
  // much as one more child would: once the same child is on another page it hangs up, until it's looked at again.
  window.addEventListener('storage', (e) => {
    if (own || !wire || e.key !== CHILD || inSight() || !isSame(parsePutBy(e.newValue), guest.save()?.who)) return
    aside = true
    hangUp()
  })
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
      const name = cleanName(typed)
      if (!name) return false
      if (guest.enter(name)) setEarly(null)
      else if (view.board) return false
      else setEarly(name)
      try {
        storage.device().setItem(NAME, name)
      } catch {
        // then it's typed again next time
      }
      refresh()
      return true
    },
    /** Here for a lesson: one that's over is put away, and a page that has hung up joins again. */
    anew: () => {
      join()
      met = false
      refresh()
    },
    /** The way to Zoom is in front of the board: the coach isn't told that they see it. */
    cover: (on: boolean) => {
      covered = on
      away()
      refresh()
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
