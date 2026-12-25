import { asItStands, boardId, placeOf, playAlong, playMove, stepTo, turnOf, type LiveBoard, type Place } from './board.ts'

// ---------------------------------------------------------------------------
// A group on the shared board: up to eight children on one link, and the
// coach's questions to them ("Ask for a move"). Pure: who has which row, what
// counts as a child's answer, what comes next, and what the others are told.
//
// The coach's device holds all of it and decides (host.ts); a child's page
// has only its own name and its own answer (guest.ts). What the coach's device
// lets out about the children is put together in one place, `tell`.
// ---------------------------------------------------------------------------

export const MAX_CHILDREN = 8
export const MAX_NAME = 20
export const MAX_WHY = 120
/** A page may one day send more than one move. */
export const MAX_ANSWERS = 3

/** A child's row, worked out from the name: every page and every one of the coach's devices comes to the same one. */
export type Seat = string

export interface Child {
  seat: Seat
  /** '' when this device has taken the lesson over and the child's page hasn't said it yet: not shown, and can't be called. */
  name: string
}

/** A child's answer as the coach's device holds it. */
export interface Answer {
  /** Goes up with every change; numbered by the child's page. */
  k: number
  /** Nothing in it: what was sent can't be played. */
  moves: string[]
  /** The go it was sent in (Round.go); 0: it stands on the child's board, not sent yet. */
  sent: number
  why: string
  /** Changed after the child had been called or the answer shown: put aside, in case the coach asks again. */
  late?: string[]
}

export interface Round {
  /** No two questions share one. */
  id: number
  /** 1, and one more with every "Ask again". */
  go: number
  /** The board it was asked on, with nothing after it. */
  base: LiveBoard
  open: boolean
  answers: Record<Seat, Answer>
  /** Those the coach has gone to. */
  called: Seat[]
  /** The one whose move is on the board now. */
  up: Seat | null
  /** The recorded answer, once it's shown. */
  answer: string | null
  /** Where going round the group starts: one row further with every question. */
  first: Seat | null
  /** On a device that took the lesson over: the answers the one before it had, by their number. Said again, they're no news. */
  held?: Record<Seat, number>
}

/** All the coach's device knows of the group. */
export interface Group {
  /** Made at "Go live": a name is given for one lesson, so a page left open from the last one doesn't walk in. */
  lesson: string
  /** In the order they came in; never sorted. */
  children: Child[]
  /** Who has the pieces besides the coach. */
  turn: Seat | null
  /** The last question; it stays with its position until the next. */
  round: Round | null
}

/** What everyone is told about the question. */
export interface RoundPart {
  id: number
  go: number
  at: Place
  open: boolean
  /** By child: the answer the coach's device has (its `k`). */
  in: Record<Seat, number>
  /** While it's open, how many have sent theirs; then how many moves count. */
  sent: number
  /** How many are waited for: who is here, or has sent theirs (once it's closed: has a move). */
  of: number
  /** How many different moves there are; 0 while it's open. */
  kinds: number
  /** The move of the child who was called, and how many chose it. */
  up: { san: string; same: number } | null
  answer: string | null
}

/** What everyone is told about the group. */
export interface GroupPart {
  lesson: string
  seats: Seat[]
  /** No row for one more. */
  full: boolean
  /** Who has the pieces: the only name that's ever told. */
  turn: Child | null
  round: RoundPart | null
}

/** What a child's page says of itself. */
export interface ChildPart {
  lesson: string
  name: string
  /** Until the coach's device has it. */
  answer: Said | null
}
export interface Said {
  round: number
  k: number
  moves: string[]
  sent: number
  why: string
}

// ---------- Names ----------

const NAME = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} .'’&+-]*$/u
/** What doesn't show: a heart from a phone's keyboard leaves one behind, and two names that look the same would be two children. */
const UNSEEN = /\p{Default_Ignorable_Code_Point}+/gu
export const isName = (x: unknown): x is string =>
  typeof x === 'string' && x.length <= MAX_NAME * 2 && [...x].length <= MAX_NAME && NAME.test(x) && x === x.replace(UNSEEN, '').trim()

/** A name as it goes on the coach's list; '' when nothing usable was typed. */
export function cleanName(typed: string): string {
  const plain = typed
    .replace(UNSEEN, '')
    .normalize('NFC')
    .replace(/[^\p{L}\p{M}\p{N}.'’&+-]+/gu, ' ')
    .replace(/^[^\p{L}\p{N}]+/u, '')
  return [...plain].slice(0, MAX_NAME).join('').trim()
}

/** Capitals, accents, spaces and dots make no difference: "Zoë B." and "zoe b" are the same child. */
export function seatOf(name: string): Seat {
  const plain = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{M}\p{N}]/gu, '')
  return boardId('seat', plain, '')
}

/** What a child wrote, fit to be shown on one line. */
export const cleanWhy = (typed: string) =>
  [...typed.replace(/[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]+/gu, ' ').trim()].slice(0, MAX_WHY).join('').trim()

// ---------- Rows ----------

export const newGroup = (lesson: string): Group => ({ lesson, children: [], turn: null, round: null })

const moveOf = (group: Group, seat: Seat): string | undefined => group.round?.answers[seat]?.moves[0]

/** A row someone new may have: its child has gone, isn't at the board and has no move in the question. */
const isFree = (group: Group, seat: Seat, present: ReadonlySet<Seat>) => !present.has(seat) && group.turn !== seat && moveOf(group, seat) === undefined

/** One row takes the place of another: all that was the old one's is the new one's, or (a stranger's) goes with it. */
function replace(group: Group, old: Seat, by: Child, sameChild: boolean): Group {
  const now = (seat: Seat | null) => (seat !== old ? seat : sameChild ? by.seat : null)
  const r = group.round
  return {
    ...group,
    children: group.children.map((c) => (c.seat === old ? by : c)),
    turn: now(group.turn),
    round: r && {
      ...r,
      answers: Object.fromEntries(Object.entries(r.answers).flatMap(([seat, a]) => (seat !== old ? [[seat, a]] : sameChild ? [[by.seat, a]] : []))),
      called: r.called.flatMap((seat) => now(seat) ?? []),
      up: now(r.up),
      first: r.first === old ? by.seat : r.first,
    },
  }
}

/**
 * A page says its child's name: which row it has from now on, the same one
 * however often it's said; null when the group is full. `had`: the row it had
 * under another name, unless a page elsewhere still has it.
 */
export function sit(group: Group, name: string, had: Seat | null, present: ReadonlySet<Seat>): { group: Group; seat: Seat | null } {
  const seat = seatOf(name)
  const row = group.children.find((c) => c.seat === seat)
  const old = had !== seat && group.children.some((c) => c.seat === had) ? had : null
  if (row) {
    const named = row.name === name ? group : { ...group, children: group.children.map((c) => (c === row ? { seat, name } : c)) }
    if (old === null) return { group: named, seat }
    // The same child on another screen after all: the row it had by mistake goes, the pieces come along.
    const r = named.round
    const without = Object.fromEntries(Object.entries(r?.answers ?? {}).filter(([s]) => s !== old))
    return {
      group: {
        ...named,
        children: named.children.filter((c) => c.seat !== old),
        turn: named.turn === old ? seat : named.turn,
        round: r && { ...r, answers: without, called: r.called.filter((s) => s !== old), up: r.up === old ? null : r.up, first: r.first === old ? seat : r.first },
      },
      seat,
    }
  }
  const child = { seat, name }
  if (old !== null) return { group: replace(group, old, child, true), seat }
  if (group.children.length < MAX_CHILDREN) return { group: { ...group, children: [...group.children, child] }, seat }
  const free = group.children.filter((c) => isFree(group, c.seat, present))
  const place = free.find((c) => !c.name) ?? free[0]
  return place ? { group: replace(group, place.seat, child, false), seat } : { group, seat: null }
}

// ---------- The question ----------

/** A move can be asked for here: the rules know whose it is, and the game isn't over. */
export function canAsk(board: LiveBoard): boolean {
  const { turn, over } = turnOf(board)
  return turn !== null && over === null
}

/** What the coach does, done: the group and the board after it. Null when it can't be done now. */
type Done = { group: Group; board: LiveBoard } | null

/** The question that's about the board that's up, closed, with its answer not shown yet: the coach is going round the group. */
export const goingRound = (group: Pick<Group, 'round'>, board: LiveBoard): Round | null => (group.round && !group.round.open && group.round.answer === null && group.round.base.id === board.id ? group.round : null)

/** "Ask for a move", on the board as it stands: moves still to come on it would give them away. */
export function ask(group: Group, board: LiveBoard, now: number, present: ReadonlySet<Seat>): Done {
  const { children, round } = group
  if (round?.open || !children.some((c) => present.has(c.seat)) || !canAsk(board)) return null
  const stands = asItStands(board)
  // (What a child has drawn there was for that moment. Now it would be a hint for the others.)
  const base = { ...stands, marks: { ...stands.marks, student: {} } }
  const start = round ? children.findIndex((c) => c.seat === round.first) + 1 : 0
  const next: Round = {
    id: Math.max((round?.id ?? 0) + 1, Math.floor(now)),
    go: 1,
    base,
    open: true,
    answers: {},
    called: [],
    up: null,
    answer: null,
    first: children[start % children.length].seat,
  }
  return { group: { ...group, turn: null, round: next }, board: base }
}

/** "Time's up": what's on the children's boards counts. */
export function stop(group: Group, board: LiveBoard): Done {
  return group.round?.open ? { group: { ...group, round: { ...group.round, open: false } }, board } : null
}

/** "Ask again": the same question, everyone's move still in place, to be kept or changed. */
export function again(group: Group, board: LiveBoard): Done {
  const r = goingRound(group, board)
  if (!r) return null
  const answers = Object.fromEntries(Object.entries(r.answers).map(([seat, { late, ...a }]) => [seat, late ? { ...a, moves: late } : a]))
  return { group: { ...group, turn: null, round: { ...r, go: r.go + 1, open: true, answers, called: [], up: null } }, board: r.base }
}

/**
 * The pieces to a child, or (null) back to the coach. Going round the group,
 * that child's move comes up with it; otherwise the board stays as it is.
 */
export function call(group: Group, board: LiveBoard, seat: Seat | null): Done {
  if (group.round?.open) return null
  const r = goingRound(group, board)
  // They have the pieces already. (One who came by them some other way may still have a move to be brought up.)
  if (seat === group.turn && (seat === null || !r || r.called.includes(seat))) return null
  // (A name every page refused would hold up all their boards.)
  if (seat !== null && !group.children.some((c) => c.seat === seat && c.name)) return null
  if (!r) return { group: { ...group, turn: seat }, board }
  const san = seat === null ? undefined : moveOf(group, seat)
  const after = san === undefined ? null : playMove(r.base, san)
  return {
    group: { ...group, turn: seat, round: { ...r, up: after && seat, called: seat === null ? r.called : [...new Set([...r.called, seat])] } },
    board: after ?? r.base,
  }
}

/** "Show the answer", on everyone's board: the first move of it, from where the question was asked. */
export function reveal(group: Group, board: LiveBoard, san: string): Done {
  const r = group.round
  if (!r || r.open || r.base.id !== board.id) return null
  const after = playMove(r.base, san)
  return after && { group: { ...group, turn: null, round: { ...r, up: null, answer: after.sans[after.at - 1] } }, board: after }
}

/** Another board goes up, or this one as the coach has it: that ends the question, and on another position the pieces are the coach's. */
export function moveOn(group: Group, before: LiveBoard, next: LiveBoard): Group {
  const r = group.round
  if (next.id === before.id) return r?.open ? { ...group, round: { ...r, open: false } } : group
  return { ...group, turn: null, round: r && { ...r, open: false, up: null } }
}

/** The coach draws while a question is open: a hint for everyone, and part of the board it's asked on. */
export const drawn = (group: Group, board: LiveBoard): Group => (group.round?.open ? { ...group, round: { ...group.round, base: board } } : group)

/** The coach turns the children's side round: on the question's board too, which comes back with every step round the group. */
export const facing = (group: Group, { id, side }: LiveBoard): Group => (group.round?.base.id === id ? { ...group, round: { ...group.round, base: { ...group.round.base, side } } } : group)

/** An answer from a child's page: what the group is with it, or null when there's nothing new in it. */
export function take(group: Group, seat: Seat, said: Said): Group | null {
  const r = group.round
  const had = r?.answers[seat]
  // (A late message may be from a page whose child has another row by now: no answer without one.)
  if (!r || said.round !== r.id || said.k <= (had?.k ?? 0) || !group.children.some((c) => c.seat === seat)) return null
  // Checked against the board it was asked on, and written the way that board writes it.
  const after = playMove(r.base, said.moves[0])
  const moves = after ? [after.sans[r.base.at]] : []
  const answer: Answer = { k: said.k, moves, sent: said.sent, why: said.why }
  // Everyone has seen what this child played: that stays, whatever comes now.
  const settled = r.called.includes(seat) || (r.answer !== null && said.k > (r.held?.[seat] ?? 0))
  return { ...group, round: { ...r, answers: { ...r.answers, [seat]: settled ? { ...answer, moves: had?.moves ?? [], late: moves } : answer } } }
}

// ---------- What comes next ----------

export type Step = { do: 'ask' } | { do: 'stop' } | { do: 'call'; seat: Seat } | { do: 'reveal' }

/** The coach's next step, for the big button and the clicker. `answer`: the recorded answer's move from where the question was asked. */
export function nextStep({ children, round: r }: Pick<Group, 'children' | 'round'>, board: LiveBoard, answer: string | null): Step {
  if (r?.open) return { do: 'stop' }
  if (!r || r.answer !== null || r.base.id !== board.id) return { do: 'ask' }
  const from = Math.max(
    0,
    children.findIndex((c) => c.seat === r.first),
  )
  const next = [...children.slice(from), ...children.slice(0, from)].find((c) => c.name && r.answers[c.seat]?.moves.length && !r.called.includes(c.seat))
  if (next) return { do: 'call', seat: next.seat }
  return answer !== null && playMove(r.base, answer) ? { do: 'reveal' } : { do: 'ask' }
}

/** How far the question is: how many have sent a move (once it's closed: whose move counts), of how many. */
export function countIn(group: Pick<Group, 'children' | 'round'>, present: ReadonlySet<Seat>): { sent: number; of: number } {
  const r = group.round
  // (One who's gone with a move they hadn't sent is waited for no longer than one without a move.)
  const isIn = (seat: Seat) => (r?.answers[seat]?.moves.length ?? 0) > 0 && (!r?.open || r.answers[seat].sent === r.go)
  return {
    sent: group.children.filter((c) => isIn(c.seat)).length,
    of: group.children.filter((c) => isIn(c.seat) || present.has(c.seat)).length,
  }
}

// ---------- What leaves the coach's device ----------

/**
 * All that everyone is told about the group. Never here: what a child wrote,
 * any name but that of the child at the board, who is missing, and, while a
 * question is open, any move or how many different ones there are. `taken`:
 * the rows nobody else can have now.
 */
export function tell(group: Group, present: ReadonlySet<Seat>, taken = present): GroupPart {
  const { lesson, children, round: r } = group
  const moves = Object.values(r?.answers ?? {}).flatMap((a) => a.moves[0] ?? [])
  const up = r && !r.open && r.up !== null ? moveOf(group, r.up) : undefined
  return {
    lesson,
    seats: children.map((c) => c.seat),
    full: children.length >= MAX_CHILDREN && !children.some((c) => isFree(group, c.seat, taken)),
    turn: (!r?.open && children.find((c) => c.seat === group.turn && c.name)) || null,
    round: r && {
      id: r.id,
      go: r.go,
      at: placeOf(r.base),
      open: r.open,
      in: Object.fromEntries(Object.entries(r.answers).map(([seat, a]) => [seat, a.k])),
      ...countIn(group, present),
      kinds: r.open ? 0 : new Set(moves).size,
      up: up === undefined ? null : { san: up, same: moves.filter((m) => m === up).length },
      answer: r.open ? null : r.answer,
    },
  }
}

/**
 * Another of the coach's devices takes the lesson over: the group from what
 * was last told (`part`, with `board`) and what this device knew already. The
 * children's answers aren't in what's told: their pages say them again, since
 * nothing here says they've been heard.
 */
export function carryOver(part: GroupPart, board: LiveBoard, known: Group | null): Group {
  const names = new Map(known?.children.map((c) => [c.seat, c.name]))
  if (part.turn) names.set(part.turn.seat, part.turn.name)
  const seats = [...new Set(part.seats)]
  const children = seats.map((seat) => ({ seat, name: names.get(seat) ?? '' }))
  const turn = part.turn && seats.includes(part.turn.seat) ? part.turn.seat : null
  const r = part.round
  const along = r && r.at.id === board.id ? playAlong(board, r.at.moves ? r.at.moves.split(' ') : []) : null
  if (!r || !along) return { lesson: part.lesson, children, turn, round: null }
  const mine = known?.lesson === part.lesson && known.round?.id === r.id ? known.round : null
  const answers = Object.fromEntries(Object.entries(mine?.answers ?? {}).filter(([seat]) => seats.includes(seat)))
  // (While it's open nobody has been called: this device may have gone on by itself before it heard it was replaced.)
  const called = mine?.go === r.go && !r.open ? mine.called.filter((seat) => seats.includes(seat)) : []
  const up = r.up && turn
  // What's on the board now is that child's move, whatever their page says next.
  if (r.up && turn) answers[turn] = { ...(answers[turn] ?? { k: 0, sent: 0, why: '' }), moves: [r.up.san] }
  return {
    lesson: part.lesson,
    children,
    turn,
    round: {
      id: r.id,
      go: r.go,
      base: asItStands(stepTo(along, r.at.at)),
      open: r.open,
      answers,
      called: up ? [...new Set([...called, up])] : called,
      up,
      answer: r.answer,
      first: seats.find((seat) => seat === mine?.first) ?? null,
      held: r.in,
    },
  }
}
