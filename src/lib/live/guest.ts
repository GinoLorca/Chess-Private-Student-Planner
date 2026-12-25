import type { SolveLook } from '../shareSolve.ts'
import { isAt, marksAt, placeOf, playMove, withMarks, type LiveBoard, type Marks, type Place } from './board.ts'
import { cleanName, cleanWhy, seatOf, type ChildPart, type RoundPart, type Said, type Seat } from './group.ts'
import { ANSWER_AFTER, DEAF_AFTER, GONE_AFTER, STALE_AFTER } from './host.ts'
import { GROUP_VERSION, VERSION, applyAct, compareClaims, compareStates, type Act, type Heard, type HelloMsg, type Msg, type StateMsg } from './protocol.ts'

// ---------------------------------------------------------------------------
// The student's side of a live lesson: shows the board the coach's device
// says, and tells it what the student does. A move or a drawing shows here at
// once and is said again every second until the coach's device has dealt with
// it; the board that comes back settles it either way. That also holds while
// the coach is looking at Zoom and their device doesn't answer: the student
// plays on, and it's all there when they come back.
//
// In a group (group.ts) the page is one child's: it says their name, and
// while a question is open the move on their own board, again and again until
// the coach's device lists it. The shared board is theirs to move on only
// while they're the one at the board.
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

// In a group everyone hears everything, so each page says less.
const CHILD_HELLO_EVERY = 4000
/** The coach's device gets an answer if this page's last word is this old. */
const CHILD_ANSWER_AFTER = 3500
/** Something new is said at once, but never more often than this. */
const CHILD_PACE = 500
/** A coach's device starting up asks three times in a row. */
const HAVE_EVERY = 1000
/** No sign of the coach's device for a while: it may be behind Zoom, where it only answers. */
const CHILD_ALONE_EVERY = 60_000

/**
 * `connecting`: no connection yet. `waiting`: connected, no board yet (the
 * coach hasn't started). `live`: both sides hear each other.
 * `reconnecting`: this page's connection is down. `quiet`: this page is
 * connected, the coach's device isn't answering. `idle`: no sign of it for so
 * long that the lesson may well be over. `ended`: the coach ended the lesson.
 */
export type GuestPhase = 'connecting' | 'waiting' | 'live' | 'reconnecting' | 'quiet' | 'idle' | 'ended'

/** Who a page is for, in the lesson the name was given for. */
export interface ChildName {
  lesson: string
  name: string
  seat: Seat
}

/** The group as one child's page has it. The same object until something in it changes. */
export interface GuestGroup {
  /** The child, once they've said who they are in this lesson. */
  who: ChildName | null
  /** Rows that are taken; `full`: there's none for another child. */
  seats: Seat[]
  full: boolean
  /** Who has the pieces besides the coach: this child, or someone else. */
  turn: { name: string; mine: boolean } | null
  round: RoundPart | null
  /** This child's move for the question, their words, and whether they've sent it (this time round, if it's asked again). */
  move: string | null
  why: string
  sent: boolean
  /** The coach's device has it, just as it is here. */
  isIn: boolean
  /** Another screen of this child's has answered (since). */
  elsewhere: boolean
  /** While a question is open: the board with their move on it. */
  own: LiveBoard | null
}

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
  /** Null with one student (or before the first board). */
  group: GuestGroup | null
}

/** What a page has with it when it loads again: the last board, and what it did that wasn't confirmed. */
export interface GuestSave {
  me: string
  state: StateMsg
  heardAt: number
  pending: Act[]
  /** In a group: the child, and their answer to the question that was up. */
  who?: ChildName
  mine?: Said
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
  /** In a group: the child, and their answer to the question that's up. */
  let who: ChildName | null = before?.who ?? null
  let mine: Said | null = before?.mine ?? null

  let joined = false
  let away = false
  let pick: string | null = null
  let oops: string | null = null
  let outdated = false
  let hellos = 0
  let helloAt = -Infinity
  let actsAt = -Infinity
  let haveAt = -Infinity
  /** Something new was held back for a moment. */
  let owed = false

  /** Nobody has answered for so long that what's still waiting is no part of a lesson that starts now. */
  const lapsed = () => since(heardAt) > STALE_AFTER * (coachAway ? PATIENCE.stale : 1)

  function hello() {
    if (!joined) return
    helloAt = now()
    hellos += 1
    owed = false
    const msg: HelloMsg = {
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
    }
    send(who && state?.group ? { ...msg, v: GROUP_VERSION, child: { lesson: who.lesson, name: who.name, answer: isIn() ? null : mine } } : msg)
  }
  /** Something new to say: at once; in a group not before everyone has had a moment's rest. */
  function speak() {
    if (!state?.group || since(helloAt) >= CHILD_PACE) hello()
    else owed = true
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

  // ---------- In a group ----------

  /** The number the coach's device has for this child's answer. */
  const held = () => (who && state?.group?.round?.in[who.seat]) ?? 0
  /** There's no answer here that the coach's device hasn't got. */
  const isIn = () => !mine || held() >= mine.k
  const asking = () => (state?.group?.round?.open ? state.group.round : null)
  /** The shared board is this child's to move on. */
  const atBoard = () => !state?.group || (who !== null && state.group.turn?.seat === who.seat && !state.group.round?.open)

  /** Another lesson, another question, someone else's turn: what was this child's for the last one is over. */
  function settleGroup() {
    const group = state?.group
    if (!group) return
    if (who?.lesson !== group.lesson) who = null
    if (!who || mine?.round !== group.round?.id) mine = null
    if (atBoard()) return
    // (The coach's device turns these down.)
    pending = []
    pick = null
  }

  /** The child's answer, changed: numbered past every one the coach's device can have. */
  function say(answer: Omit<Said, 'k'>) {
    mine = { ...answer, k: Math.max(Math.floor(now()), (mine?.k ?? 0) + 1, held() + 1) }
    speak()
    refresh()
  }

  function onState(m: StateMsg) {
    const claim = state ? compareClaims(m, state) : 1
    // From a device that was replaced.
    if (claim < 0) return
    const heardHere = m.hears.includes(me)
    // The first board comes once the coach's device knows someone's here: until then it may be one nobody was meant to see.
    if (!state && !heardHere) return m.group && since(helloAt) < CHILD_PACE ? undefined : hello()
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
      settleGroup()
      rebuild()
    }
    // Who is here and whose answers are in changes on the same board too, and so can the row of the child who has the pieces.
    // (Only on the same one: to a page that has just loaded again, a late message about an earlier board is the first it hears.)
    else if (m.group && m.n >= said && m.seq === state.seq && !alike(m.group, state.group)) {
      state = { ...state, group: m.group }
      settleGroup()
      rebuild()
    }
    was = undefined
    // Back from a break in a group: its last word was that it hears nothing, and the next would be seconds away.
    if (m.group && quiet >= GONE_AFTER) owed = true
    // Answered even when this page's timers are asleep; at once after missing some, when the coach's device doesn't hear it, or is one it hasn't met.
    if (claim > 0 || (state.group ? since(helloAt) >= (heardHere && quiet <= 3000 ? CHILD_ANSWER_AFTER : CHILD_PACE) : !heardHere || quiet > 3000 || since(helloAt) >= ANSWER_AFTER)) hello()
    refresh()
  }

  function receive(m: Heard) {
    if (m.t === 'state') onState(m)
    else if (m.t === 'who') {
      if (!state || !joined || (state.group && since(haveAt) < HAVE_EVERY)) return
      haveAt = now()
      send({ v: state.v, t: 'have', me, own, ago: Math.round(Math.min(since(heardAt), 1e12)), state })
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

  /** How often the page speaks. A group's pages left open say next to nothing: they hear it when there's a lesson again. */
  function pace() {
    if (!state?.group) return HELLO_EVERY
    if (owed) return CHILD_PACE / 2
    if (state.ended) return Infinity
    if (phase() === 'idle') return CHILD_ALONE_EVERY
    // (Again and again only while the coach's device is there to hear it. Back from Zoom, it gets everything at once.)
    return isIn() || since(heardAt) >= GONE_AFTER ? CHILD_HELLO_EVERY : REPEAT_EVERY
  }

  /** A couple of times a second. */
  function tick() {
    if (joined && since(helloAt) >= pace()) hello()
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
  const ready = () => state !== null && !state.ended && pending.length < MAX_PENDING && atBoard()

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
      const next = atBoard() ? square : null
      if (next === pick) return
      pick = next
      speak()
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

    // In a group.
    /** The child's name, for this lesson; their answer goes along with a new one. False when there's nothing usable in it. */
    enter: (typed: string) => {
      const name = cleanName(typed)
      if (!name || !state?.group || state.ended) return false
      who = { lesson: state.group.lesson, name, seat: seatOf(name) }
      hello()
      refresh()
      return true
    },
    /**
     * What this device knows of its child from another page: the link tapped
     * again in the chat opens a new one each time, and it goes on where the
     * last one was. Only within the same lesson (settleGroup).
     */
    recall: ({ lesson, name, answer }: ChildPart) => {
      const seat = seatOf(name)
      if ((state && !state.group) || (who && (who.lesson !== lesson || who.seat !== seat))) return
      // (Not an answer to a question this page hasn't heard of yet: the page asks again once it has.)
      const newer = answer !== null && answer.k > (mine?.k ?? 0) && (!state?.group || answer.round === state.group.round?.id)
      if (who && !newer) return
      who ??= { lesson, name, seat }
      if (newer) mine = answer
      settleGroup()
      if (state) speak()
      refresh()
    },
    /** Their move for the open question, on their own board; it takes the place of the last one. */
    answer: (san: string) => {
      const round = asking()
      const next = who && round && board && !state?.ended ? playMove(board, san) : null
      if (!round || !next) return false
      const move = next.sans[next.at - 1]
      // Another move asks for its reason afresh.
      say({ round: round.id, moves: [move], sent: 0, why: mine?.moves[0] === move ? mine.why : '' })
      return true
    },
    /** "Send my move": they're done, for now. */
    done: () => {
      const round = asking()
      if (!round || !mine) return false
      if (mine.sent !== round.go) say({ ...mine, sent: round.go })
      return true
    },
    /** A few words on why; also after time is up. */
    why: (typed: string) => {
      const why = cleanWhy(typed)
      if (!mine || state?.ended) return false
      if (why !== mine.why) say({ ...mine, why })
      return true
    },

    view: () => view,
    /** For when the page has to load again. */
    save: (): GuestSave | null => state && !state.ended ? { me, state: { ...state, away: coachAway }, heardAt, pending, ...(who && { who }), ...(mine && { mine }) } : null,
  }

  /** The child's own board while a question is open: the shared one, with what the coach draws on it, and their move. */
  let played: { on: LiveBoard; san: string; board: LiveBoard } | null = null
  function ownBoard(): LiveBoard | null {
    const san = mine?.moves[0]
    if (!board || !san) return board
    if (played?.on === board && played.san === san) return played.board
    const next = playMove(board, san) ?? board
    played = { on: board, san, board: next === board ? board : withMarks(next, 'coach', next.at, marksAt(board, 'coach')) }
    return played.board
  }
  let seenGroup: GuestGroup | null = null
  function groupView(): GuestGroup | null {
    const group = state?.group
    if (!group) return null
    const { seats, turn, round } = group
    const next: GuestGroup = {
      who,
      seats,
      full: group.full && !(who && seats.includes(who.seat)),
      turn: turn && { name: turn.name, mine: turn.seat === who?.seat },
      round,
      move: mine?.moves[0] ?? null,
      why: mine?.why ?? '',
      sent: mine !== null && mine.sent === round?.go,
      isIn: isIn(),
      elsewhere: held() > (mine?.k ?? 0),
      own: round?.open ? ownBoard() : null,
    }
    if (!seenGroup || seenGroup.own !== next.own || !alike({ ...seenGroup, own: null }, { ...next, own: null })) seenGroup = next
    return seenGroup
  }

  function snapshot(): GuestView {
    return {
      phase: phase(),
      board,
      coachAway,
      look: state && !alike(state.look, view?.look) ? state.look : (view?.look ?? NO_LOOK),
      sending: pending.length > 0 || !isIn(),
      full: pending.length >= MAX_PENDING,
      outdated,
      group: groupView(),
    }
  }
  settleGroup()
  rebuild()
  let view: GuestView = { phase: phase(), board, coachAway, look: state?.look ?? NO_LOOK, sending: pending.length > 0 || !isIn(), full: pending.length >= MAX_PENDING, outdated, group: groupView() }
  function refresh() {
    const next = snapshot()
    if ((Object.keys(next) as (keyof GuestView)[]).every((k) => next[k] === view[k])) return
    view = next
    onChange?.()
  }

  return api
}

export type Guest = ReturnType<typeof createGuest>
