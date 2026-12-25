import type { SolveLook } from '../shareSolve.ts'
import { isAt, marksAt, placeOf, playMove, type LiveBoard, type Marks, type Place } from './board.ts'
import { ANSWER_AFTER, DEAF_AFTER, GONE_AFTER, STALE_AFTER } from './host.ts'
import { VERSION, applyAct, compareClaims, compareStates, type Act, type Heard, type Msg, type StateMsg } from './protocol.ts'

// ---------------------------------------------------------------------------
// The student's side of a live lesson: shows the board the coach's device
// says, and tells it what the student does. A move or a drawing shows here at
// once and is said again every second until the coach's device has dealt with
// it; the board that comes back settles it either way. That also holds while
// the coach is looking at Zoom and their device doesn't answer: the student
// plays on, and it's all there when they come back.
//
// Pure, like the coach's side (lib/live/host.ts): the page calls tick() a
// couple of times a second and hands over what arrives.
// ---------------------------------------------------------------------------

/** The page says it's here this often, and what the student did is said again this often until it's confirmed. */
const HELLO_EVERY = 2000
const REPEAT_EVERY = 1000
/** The most that can wait to be confirmed (one message carries MAX_ACTS): nothing more until the coach's device is back. */
const MAX_PENDING = 90
/** No sign of the coach for this long: the lesson may well be over. */
const IDLE_AFTER = 15 * 60_000
/** Not when they were last looking at Zoom: their device lets this page be, or shuts it down, while they go on talking. An hour, then. */
const PATIENCE = { idle: 4, stale: 6 }

/**
 * `connecting`: no connection yet. `waiting`: connected, no board yet (the
 * coach hasn't started). `live`: both sides hear each other.
 * `reconnecting`: this page's connection is down. `quiet`: this page is
 * connected, the coach's device isn't answering. `idle`: no sign of it for so
 * long that the lesson may well be over. `ended`: the coach ended the lesson.
 */
export type GuestPhase = 'connecting' | 'waiting' | 'live' | 'reconnecting' | 'quiet' | 'idle' | 'ended'

export interface GuestView {
  phase: GuestPhase
  /** The board, with what the student just did on it. */
  board: LiveBoard | null
  /** The coach had something else in front (Zoom) when last heard: their device may not answer until they're back. */
  coachAway: boolean
  look: SolveLook
  /** The student did something the coach's device hasn't confirmed yet. */
  sending: boolean
  /** So much of it that the board takes no more for now. */
  full: boolean
  /** The coach's app is newer than this page: it has to reload. */
  outdated: boolean
}

/** What a page has with it when it loads again: the last board, and what it did that wasn't confirmed. */
export interface GuestSave {
  me: string
  state: StateMsg
  heardAt: number
  pending: Act[]
}

export interface GuestDeps {
  /** This page's id, new each time it loads. */
  me: string
  /** The coach's own look at the page, in the browser their app is signed in on. */
  own?: boolean
  /** The same page before it loaded again. */
  before?: GuestSave | null
  now: () => number
  /** Say something; only called while connected. */
  send: (msg: Msg) => void
  onChange?: () => void
}

const NO_LOOK: SolveLook = {}
const alike = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)

/** The same board said again, or with one part changed, keeps the parts that didn't: a drawing under way isn't disturbed. */
function settle(before: LiveBoard | null, next: LiveBoard): LiveBoard {
  if (!before || before.id !== next.id) return next
  const sans = alike(before.sans, next.sans) ? before.sans : next.sans
  const coach = alike(before.marks.coach, next.marks.coach) ? before.marks.coach : next.marks.coach
  const student = alike(before.marks.student, next.marks.student) ? before.marks.student : next.marks.student
  const marks = coach === before.marks.coach && student === before.marks.student ? before.marks : { coach, student }
  if (sans === before.sans && marks === before.marks && before.at === next.at && before.side === next.side && before.start === next.start) return before
  return { ...next, sans, marks }
}

export function createGuest({ me, own = false, before = null, now, send, onChange }: GuestDeps) {
  /** Time gone since `t`; a clock that was set back makes everything long ago. */
  const since = (t: number) => {
    const gone = now() - t
    return gone < 0 ? Infinity : gone
  }

  /** The last board the coach's device said, and when that device was last heard. */
  let state: StateMsg | null = before?.state ?? null
  let heardAt = before?.heardAt ?? -Infinity
  /** Its newest message so far, and what it said of itself: it has something else in front, or hasn't heard this page (since when). */
  let said = 0
  let coachAway = before?.state.away ?? false
  let deaf: number | null = null
  /** What the student did and the coach's device hasn't confirmed, in order. */
  let pending: Act[] = before?.pending ?? []
  let count = pending.at(-1)?.n ?? 0
  /** It may have dealt with some of that under this page's last name: nothing is said again before that's known. */
  let was = pending.length ? before?.me : undefined
  let board: LiveBoard | null = null

  let joined = false
  let away = false
  let pick: string | null = null
  let oops: string | null = null
  let outdated = false
  let hellos = 0
  let helloAt = -Infinity
  let actsAt = -Infinity

  /** Nobody has answered for so long that what's still waiting is no part of a lesson that starts now. */
  const lapsed = () => since(heardAt) > STALE_AFTER * (coachAway ? PATIENCE.stale : 1)

  function hello() {
    if (!joined) return
    helloAt = now()
    hellos += 1
    send({
      v: VERSION,
      t: 'hello',
      me,
      own,
      n: hellos,
      epoch: state?.epoch ?? 0,
      host: state?.host ?? '',
      over: state?.over ?? [],
      seq: state?.seq ?? 0,
      calling: since(heardAt) >= GONE_AFTER,
      away,
      pick,
      oops,
    })
  }
  function acts() {
    if (!joined || !pending.length || was || lapsed()) return
    actsAt = now()
    send({ v: VERSION, t: 'acts', me, own, list: pending })
  }

  /** The coach's board with what's still on its way there. */
  function rebuild() {
    board = state && settle(board, pending.reduce(applyAct, state.board))
  }

  function onState(m: StateMsg) {
    const claim = state ? compareClaims(m, state) : 1
    // From a device that was replaced.
    if (claim < 0) return
    const heardHere = m.hears.includes(me)
    // The first board comes once the coach's device knows someone's here: until then it may be one nobody was meant to see.
    if (!state && !heardHere) return hello()
    const quiet = since(heardAt)
    // (The same page of the coach's back after all: then it's still that lesson.)
    if ((claim > 0 && lapsed()) || m.ended) pending = []
    if (claim > 0 || m.n > said) {
      said = m.n
      coachAway = m.away
      deaf = heardHere ? null : (deaf ?? now())
    }
    heardAt = now()
    if (!state || compareStates(m, state) > 0) {
      state = m
      pending = pending.filter((a) => a.n > Math.max(m.acks[me] ?? 0, m.acks[was ?? ''] ?? 0))
      rebuild()
    }
    was = undefined
    // Answered even when this page's timers are asleep; at once after missing some, when the coach's device doesn't hear it, or is one it hasn't met.
    if (claim > 0 || !heardHere || quiet > 3000 || since(helloAt) >= ANSWER_AFTER) hello()
    refresh()
  }

  function receive(m: Heard) {
    if (m.t === 'state') onState(m)
    else if (m.t === 'who') {
      if (state && joined) send({ v: VERSION, t: 'have', me, own, ago: Math.round(Math.min(since(heardAt), 1e12)), state })
    } else if (m.t === 'newer') {
      outdated = true
      refresh()
    }
  }

  /** The connection came up or went down. */
  function wire(on: boolean) {
    if (on === joined) return
    joined = on
    if (on) {
      hello()
      acts()
    }
    refresh()
  }

  /** A couple of times a second. */
  function tick() {
    if (joined && since(helloAt) >= HELLO_EVERY) hello()
    if (joined && since(actsAt) >= REPEAT_EVERY) acts()
    refresh()
  }

  function phase(): GuestPhase {
    if (!state) return joined ? 'waiting' : 'connecting'
    if (state.ended) return 'ended'
    if (since(heardAt) < GONE_AFTER && !(deaf !== null && since(deaf) > DEAF_AFTER)) return 'live'
    if (since(heardAt) > IDLE_AFTER * (coachAway ? PATIENCE.idle : 1) && since(heardAt) < Infinity) return 'idle'
    return joined ? 'quiet' : 'reconnecting'
  }

  /** There's a board to play on. The coach needn't be answering right now: what's done waits for them. */
  const ready = () => state !== null && !state.ended && pending.length < MAX_PENDING

  function add(act: Omit<Extract<Act, { kind: 'move' }>, 'n'> | Omit<Extract<Act, { kind: 'marks' }>, 'n'>) {
    count += 1
    const one: Act = { ...act, n: count }
    pending = [...pending, one]
    // On top of what's there already: the rest needn't be played over again.
    board = board && settle(board, applyAct(board, one))
    acts()
    refresh()
  }

  const api = {
    receive,
    wire,
    tick,
    /** A move by the student, on the board as they saw it. False when it can't be played there, or that board has changed since. */
    play: (san: string, place: Place | null = board && placeOf(board)) => {
      if (!ready() || !board || !place || !isAt(board, place)) return false
      const next = playMove(board, san)
      if (!next) return false
      add({ kind: 'move', place, san: next.sans[next.at - 1] })
      return true
    },
    /** The student's own drawings, at the move they were drawn on. */
    marks: (patch: Partial<Marks>, place: Place | null = board && placeOf(board)) => {
      if (!ready() || !board || !place) return false
      // The latest for a move stands for the ones before it.
      const marks = { ...marksAt(board, 'student', place.at), ...patch }
      pending = pending.filter((a) => !(a.kind === 'marks' && a.place.id === place.id && a.place.at === place.at && a.place.moves === place.moves))
      add({ kind: 'marks', place, marks })
      return true
    },
    /** The piece the student has picked up. */
    pick: (square: string | null) => {
      if (square === pick) return
      pick = square
      hello()
    },
    /** The page went out of sight, or came back. */
    away: (on: boolean) => {
      if (on === away) return
      away = on
      hello()
    },
    /** Something went wrong on the page: tell the coach. */
    oops: (message: string | null) => {
      if (message === oops) return
      oops = message
      hello()
    },
    view: () => view,
    /** For when the page has to load again. */
    save: (): GuestSave | null => state && !state.ended ? { me, state: { ...state, away: coachAway }, heardAt, pending } : null,
  }

  function snapshot(): GuestView {
    return { phase: phase(), board, coachAway, look: state && !alike(state.look, view?.look) ? state.look : (view?.look ?? NO_LOOK), sending: pending.length > 0, full: pending.length >= MAX_PENDING, outdated }
  }
  rebuild()
  let view: GuestView = { phase: phase(), board, coachAway, look: state?.look ?? NO_LOOK, sending: pending.length > 0, full: pending.length >= MAX_PENDING, outdated }
  function refresh() {
    const next = snapshot()
    if ((Object.keys(next) as (keyof GuestView)[]).every((k) => next[k] === view[k])) return
    view = next
    onChange?.()
  }

  return api
}

export type Guest = ReturnType<typeof createGuest>
