import type { SolveLook } from '../shareSolve.ts'
import { marksAt, placeOf, playMove, type LiveBoard, type Marks, type Place } from './board.ts'
import { ANSWER_AFTER, GONE_AFTER } from './host.ts'
import { VERSION, applyAct, compareClaims, compareStates, type Act, type Heard, type Msg, type StateMsg } from './protocol.ts'

// ---------------------------------------------------------------------------
// The student's side of a live lesson: shows the board the coach's device
// says, and tells it what the student does. A move or a drawing shows here at
// once and is said again every second until the coach's device has dealt with
// it; the board that comes back settles it either way.
//
// Pure, like the coach's side (lib/live/host.ts): the page calls tick() a
// couple of times a second and hands over what arrives.
// ---------------------------------------------------------------------------

/** The page says it's here this often, and what the student did is said again this often until it's confirmed. */
const HELLO_EVERY = 2000
const REPEAT_EVERY = 1000
/** More than this unconfirmed at once and something's wrong: nothing more until it clears. */
const MAX_PENDING = 40

/**
 * `connecting`: no connection yet. `waiting`: connected, no board yet (the
 * coach hasn't started). `live`: the coach's device is answering.
 * `reconnecting`: this page's connection is down. `quiet`: this page is
 * connected, the coach's device isn't answering. `ended`: the lesson is over.
 */
export type GuestPhase = 'connecting' | 'waiting' | 'live' | 'reconnecting' | 'quiet' | 'ended'

export interface GuestView {
  phase: GuestPhase
  /** The board, with what the student just did on it. */
  board: LiveBoard | null
  /** The piece the coach has picked up, on the board as it stands. */
  coachPick: string | null
  look: SolveLook
  /** The student did something the coach's device hasn't confirmed yet. */
  sending: boolean
  /** The coach's app is newer than this page: it has to reload. */
  outdated: boolean
}

export interface GuestDeps {
  /** This page's id, new each time it loads. */
  me: string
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

export function createGuest({ me, now, send, onChange }: GuestDeps) {
  /** The last board the coach's device said. */
  let state: StateMsg | null = null
  let heardAt = -Infinity
  /** What the student did and the coach's device hasn't confirmed, in order. */
  let pending: Act[] = []
  let count = 0
  let board: LiveBoard | null = null

  let joined = false
  let away = false
  let pick: string | null = null
  let oops: string | null = null
  let outdated = false
  let hellos = 0
  let helloAt = -Infinity
  let actsAt = -Infinity

  function hello() {
    if (!joined) return
    helloAt = now()
    hellos += 1
    send({ v: VERSION, t: 'hello', me, n: hellos, epoch: state?.epoch ?? 0, host: state?.host ?? '', over: state?.over ?? [], seq: state?.seq ?? 0, calling: now() - heardAt >= GONE_AFTER, away, pick, oops })
  }
  function acts() {
    if (!joined || !pending.length) return
    actsAt = now()
    send({ v: VERSION, t: 'acts', me, list: pending })
  }

  /** The coach's board with what's still on its way there. */
  function rebuild() {
    board = state && settle(board, pending.reduce(applyAct, state.board))
  }

  function onState(m: StateMsg) {
    const newer = state ? compareStates(m, state) : 1
    if (newer < 0) {
      // An older message from the device this page follows still means it's there; one from a device that was replaced doesn't.
      if (state && compareClaims(m, state) === 0) heardAt = now()
      return refresh()
    }
    const first = !state || compareClaims(m, state) !== 0
    heardAt = now()
    if (newer > 0) {
      state = m
      pending = pending.filter((a) => a.n > (m.acks[me] ?? 0))
      rebuild()
    }
    // Answered even when this page's timers are asleep; at once when the coach's page hears no one, or is one it hasn't met.
    if (first || m.calling || now() - helloAt >= ANSWER_AFTER) hello()
    refresh()
  }

  function receive(m: Heard) {
    if (m.t === 'state') onState(m)
    else if (m.t === 'who') {
      if (state && joined) send({ v: VERSION, t: 'have', me, state })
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
    const t = now()
    if (joined && t - helloAt >= HELLO_EVERY) hello()
    if (joined && t - actsAt >= REPEAT_EVERY) acts()
    refresh()
  }

  function phase(): GuestPhase {
    if (!state) return joined ? 'waiting' : 'connecting'
    if (state.ended) return 'ended'
    if (now() - heardAt < GONE_AFTER) return 'live'
    return joined ? 'quiet' : 'reconnecting'
  }

  const ready = () => board !== null && phase() === 'live' && pending.length < MAX_PENDING

  function add(act: Omit<Extract<Act, { kind: 'move' }>, 'n'> | Omit<Extract<Act, { kind: 'marks' }>, 'n'>) {
    count += 1
    pending = [...pending, { ...act, n: count }]
    rebuild()
    acts()
    refresh()
  }

  const api = {
    receive,
    wire,
    tick,
    /** A move by the student, where the board stands. False when it can't be played, or the coach isn't there. */
    play: (san: string) => {
      const next = ready() && board ? playMove(board, san) : null
      if (!next || !board) return false
      add({ kind: 'move', place: placeOf(board), san: next.sans[next.at - 1] })
      return true
    },
    /** The student's own drawings, at the move they were drawn on. */
    marks: (patch: Partial<Marks>, place: Place | null = board && placeOf(board)) => {
      if (!ready() || !board || !place) return false
      // The latest for a move stands for the ones before it.
      const marks = { ...marksAt(board, 'student', place.at), ...patch }
      pending = pending.filter((a) => !(a.kind === 'marks' && a.place.id === place.id && a.place.at === place.at && a.place.line === place.line))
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
  }

  function snapshot(): GuestView {
    const there = state !== null && board !== null && state.board.at === board.at && state.board.id === board.id && state.board.sans.length === board.sans.length
    return { phase: phase(), board, coachPick: there && state ? state.pick : null, look: state && !alike(state.look, view?.look) ? state.look : (view?.look ?? NO_LOOK), sending: pending.length > 0, outdated }
  }
  let view: GuestView = { phase: 'connecting', board: null, coachPick: null, look: NO_LOOK, sending: false, outdated: false }
  function refresh() {
    const next = snapshot()
    if ((Object.keys(next) as (keyof GuestView)[]).every((k) => next[k] === view[k])) return
    view = next
    onChange?.()
  }

  return api
}

export type Guest = ReturnType<typeof createGuest>
