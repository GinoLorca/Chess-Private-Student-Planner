import type { SolveLook } from '../shareSolve.ts'
import type { BoardArrow, BoardHighlight } from '../../types/domain.ts'
import { MAX_MARKS, MAX_MOVES, NO_MARKS, hasPlace, isAt, isFen, isPlayable, playMove, withMarks, type LiveBoard, type Marks, type MarksByMove, type Place, type Who } from './board.ts'
import { MAX_ANSWERS, MAX_CHILDREN, cleanWhy, isName, type Answer, type Child, type ChildPart, type Group, type GroupPart, type Round, type RoundPart, type Said } from './group.ts'

// ---------------------------------------------------------------------------
// What the coach's page and the student's page say to each other. Pure.
//
// The coach's page holds the board and always says all of it, never a change
// to it: a lost message costs nothing, the next one has everything. The
// student's page asks for changes ("this move, from this point of the board")
// and keeps asking until the coach's page says it has dealt with them.
//
// Anyone with the link can send on it, so everything that arrives is checked
// here first; what doesn't look right is as if it never came.
// ---------------------------------------------------------------------------

/** Goes up only when an older page couldn't understand a newer one. */
export const VERSION = 1
/**
 * A message with a group in it (or a child's name). A copy of the app from
 * before groups would show a board nothing can be done on: it takes this for
 * a newer app's, and loads that. Everything else is as it is with one student.
 */
export const GROUP_VERSION = 2

/**
 * Which device's board counts. Each time a device takes the board on, `epoch`
 * goes past every number heard so far; `over` lists the devices it took over
 * from, so one that was asleep meanwhile knows it has been replaced.
 */
export interface Claim {
  epoch: number
  host: string
  over: string[]
}

/** The coach's page: the whole board. `seq` goes up with every change of it; the same seq is the same board, said again. */
export interface StateMsg extends Claim {
  v: number
  t: 'state'
  seq: number
  board: LiveBoard
  look: SolveLook
  /** For each of the student's pages, the last of its moves and drawings dealt with (played or turned down). */
  acks: Record<string, number>
  /** The coach ended the lesson. */
  ended: boolean

  // How things stand right now, whatever the seq.
  /** Goes up with every message of this device, so a late one doesn't undo a newer. */
  n: number
  /** The pages this device hears. One that isn't here answers at once. */
  hears: string[]
  /** The coach has something else in front (Zoom): this page may not be able to answer for a while. */
  away: boolean
  /** The student has been here this lesson. */
  met: boolean
  /** In a group (v 2): its rows, who has the pieces, and the question. */
  group?: GroupPart
}

/** What every message of a student's page carries. */
interface FromPage {
  v: number
  me: string
  /** It's the coach's own look at the page (the browser the coach's app is signed in on), not the student. */
  own: boolean
}

/** The student's page: here I am, this is the board I have. */
export interface HelloMsg extends FromPage, Claim {
  t: 'hello'
  /** Goes up with every hello of this page, so a late one doesn't undo a newer. */
  n: number
  seq: number
  /** This page isn't hearing the coach's: answer at once. */
  calling: boolean
  /** The page is out of sight (another app or tab in front). */
  away: boolean
  pick: string | null
  /** Something went wrong on the page, for the coach to see. */
  oops: string | null
  /** In a group (v 2), once they've said it: the child's name, and their answer. */
  child?: ChildPart
}

/** One thing the student did, and exactly where on the board. Numbered, so it can be said twice and count once. */
export type Act = { n: number; place: Place } & ({ kind: 'move'; san: string } | { kind: 'marks'; marks: Marks })

/** The student's page: everything it did that the coach's page hasn't confirmed yet. */
export interface ActsMsg extends FromPage {
  t: 'acts'
  list: Act[]
}

/** A coach's device starting up, or back from a break: is another one running this board? With the highest number it knows of. */
export interface WhoMsg {
  v: number
  t: 'who'
  host: string
  epoch: number
}

/** The student's answer to `who`: the last board it was shown, and how long ago (ms). */
export interface HaveMsg extends FromPage {
  t: 'have'
  ago: number
  state: StateMsg
}

/** From a page newer than this one: it needs updating before it can take part. */
export interface NewerMsg {
  t: 'newer'
}

export type Msg = StateMsg | HelloMsg | ActsMsg | WhoMsg | HaveMsg
export type Heard = Msg | NewerMsg

/** Which of two claims counts: positive when `a` does. The highest epoch; the same one on two devices goes to the higher id. */
export function compareClaims(a: Pick<Claim, 'epoch' | 'host'>, b: Pick<Claim, 'epoch' | 'host'>): number {
  if (a.epoch !== b.epoch) return a.epoch - b.epoch
  return a.host === b.host ? 0 : a.host > b.host ? 1 : -1
}

/** Which of two boards is the later: the claim that counts, then the later change. */
export function compareStates(a: Pick<StateMsg, 'epoch' | 'host' | 'seq'>, b: Pick<StateMsg, 'epoch' | 'host' | 'seq'>): number {
  return compareClaims(a, b) || a.seq - b.seq
}

/**
 * Something the student did, done to a board: the coach's page and the
 * student's (which doesn't wait for the answer) both do it here. It counts
 * only where it was done: a move needs the board to stand exactly there with
 * the same moves to come, a drawing needs that move still to be part of the
 * line.
 */
export function applyAct(board: LiveBoard, act: Act): LiveBoard {
  if (act.kind === 'move') return isAt(board, act.place) ? (playMove(board, act.san) ?? board) : board
  return hasPlace(board, act.place) ? withMarks(board, 'student', act.place.at, act.marks) : board
}

// ---------- Checking what arrives ----------

/** The most a page may have waiting to be confirmed; it stops taking more long before. */
export const MAX_ACTS = 100
/** How many devices a claim remembers taking over from. */
export const MAX_OVER = 24
/** How many of the student's page loads the coach's page keeps count of. */
export const MAX_PAGES = 30

type Obj = Record<string, unknown>
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x)
const isId = (x: unknown): x is string => typeof x === 'string' && /^[a-z0-9-]{1,40}$/i.test(x)
const isCount = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 0
/**
 * A claim's number is a time, or a little past one. One from years ahead, made
 * up, would leave no room to go past it: the link would be of no use any more.
 */
const isEpoch = (x: unknown): x is number => isCount(x) && x < Date.now() + 2 * 366 * 24 * 3600_000
const isSquare = (x: unknown): x is string => typeof x === 'string' && /^[a-h][1-8]$/.test(x)
const isColor = (x: unknown): x is string => typeof x === 'string' && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(x)
const isSan = (x: unknown): x is string => typeof x === 'string' && /^[a-hKQRBNO1-8x=+#-]{2,10}$/.test(x)

/** A name that finds something in any list there is ('constructor'). */
const isBuiltIn = (x: string) => x in {}

/** A list with every item checked, or null if any of them (or their number) isn't right. */
function listOf<T>(x: unknown, max: number, one: (item: unknown) => T | null): T[] | null {
  if (!Array.isArray(x) || x.length > max) return null
  const out: T[] = []
  for (const item of x) {
    const ok = one(item)
    if (ok === null) return null
    out.push(ok)
  }
  return out
}

/** What a drawn mark carries for the arrow colour profiles, if it's there. */
function drawnMeta(x: Obj): Pick<BoardArrow, 'auto' | 'seq'> {
  const meta: Pick<BoardArrow, 'auto' | 'seq'> = {}
  if (x.auto === false || x.auto === 'sequential' || x.auto === 'strategic') meta.auto = x.auto
  if (isCount(x.seq)) meta.seq = x.seq
  return meta
}

function parseMarks(x: unknown): Marks | null {
  if (!isObj(x)) return null
  const arrows = listOf<BoardArrow>(x.arrows, MAX_MARKS, (a) =>
    isObj(a) && isSquare(a.startSquare) && isSquare(a.endSquare) && isColor(a.color) ? { startSquare: a.startSquare, endSquare: a.endSquare, color: a.color, ...drawnMeta(a) } : null,
  )
  const highlights = listOf<BoardHighlight>(x.highlights, MAX_MARKS, (h) => (isObj(h) && isSquare(h.square) && isColor(h.color) ? { square: h.square, color: h.color, ...drawnMeta(h) } : null))
  return arrows && highlights ? { arrows, highlights } : null
}

function parseMarksByMove(x: unknown, moves: number): MarksByMove | null {
  if (!isObj(x)) return null
  const out: MarksByMove = {}
  for (const [key, value] of Object.entries(x)) {
    if (!/^\d{1,4}$/.test(key) || Number(key) > moves) return null
    const marks = parseMarks(value)
    if (!marks) return null
    out[Number(key)] = marks
  }
  return out
}

export function parseBoard(x: unknown): LiveBoard | null {
  if (!isObj(x) || !isId(x.id) || !isFen(x.start) || !isCount(x.at) || (x.side !== 'w' && x.side !== 'b') || !isObj(x.marks)) return null
  const sans = listOf(x.sans, MAX_MOVES, (s) => (isSan(s) ? s : null))
  if (!sans || x.at > sans.length) return null
  const sides: Record<Who, MarksByMove | null> = { coach: parseMarksByMove(x.marks.coach, sans.length), student: parseMarksByMove(x.marks.student, sans.length) }
  if (!sides.coach || !sides.student || !isPlayable(x.start, sans)) return null
  return { id: x.id, start: x.start, sans, at: x.at, side: x.side, marks: { coach: sides.coach, student: sides.student } }
}

export function parseLook(x: unknown): SolveLook {
  if (!isObj(x)) return {}
  const name = (v: unknown) => (typeof v === 'string' && /^[\w:-]{1,60}$/.test(v) ? v : undefined)
  const custom = isObj(x.custom) && isColor(x.custom.light) && isColor(x.custom.dark) ? { light: x.custom.light, dark: x.custom.dark } : undefined
  const look: SolveLook = { skin: name(x.skin), board: name(x.board), custom, pieces: name(x.pieces) }
  // Only what's there: the same look always reads the same.
  return Object.fromEntries(Object.entries(look).filter(([, v]) => v !== undefined))
}

export function parseAcks(x: unknown): Record<string, number> | null {
  if (!isObj(x)) return null
  const entries = Object.entries(x)
  if (entries.length > MAX_PAGES * 2 || !entries.every(([k, n]) => isId(k) && !isBuiltIn(k) && isCount(n))) return null
  return Object.fromEntries(entries) as Record<string, number>
}

export function parseClaim(x: Obj): Claim | null {
  const over = listOf(x.over, MAX_OVER, (h) => (isId(h) ? h : null))
  // (Nobody's, from a page that has no board yet.)
  const nobodys = x.host === '' && x.epoch === 0
  return isEpoch(x.epoch) && (isId(x.host) || nobodys) && over ? { epoch: x.epoch, host: nobodys ? '' : (x.host as string), over } : null
}

function parseState(x: Obj, grouped: boolean): StateMsg | null {
  const claim = parseClaim(x)
  const board = parseBoard(x.board)
  const acks = parseAcks(x.acks)
  const hears = listOf(x.hears, MAX_PAGES, (id) => (isId(id) ? id : null))
  if (!claim || !claim.host || !board || !acks || !hears || !isCount(x.seq) || !isCount(x.n)) return null
  const state: StateMsg = { v: VERSION, t: 'state', ...claim, seq: x.seq, board, look: parseLook(x.look), acks, ended: x.ended === true, n: x.n, hears, away: x.away === true, met: x.met === true }
  if (!grouped) return state
  const group = parseGroupPart(x.group)
  return group && { ...state, v: GROUP_VERSION, group }
}

function parsePlace(x: unknown): Place | null {
  if (!isObj(x)) return null
  const { id, at, moves } = x
  return isId(id) && isCount(at) && at <= MAX_MOVES && typeof moves === 'string' && moves.length <= MAX_MOVES * 11 ? { id, at, moves } : null
}

/**
 * One thing the student did. A numbered one that makes no sense still counts
 * as said (it fits nowhere, so it's turned down): left out, the student's
 * page would go on repeating it, and everything after it, for good.
 */
function parseAct(x: unknown): Act | null {
  if (!isObj(x) || !isCount(x.n)) return null
  const nothing: Act = { n: x.n, place: { id: '-', at: 0, moves: '' }, kind: 'marks', marks: NO_MARKS }
  const place = parsePlace(x.place)
  if (!place) return nothing
  if (x.kind === 'move') return isSan(x.san) ? { n: x.n, place, kind: 'move', san: x.san } : nothing
  const marks = x.kind === 'marks' ? parseMarks(x.marks) : null
  return marks ? { n: x.n, place, kind: 'marks', marks } : nothing
}

// ---------- A group's parts ----------

/** Something there may be none of: null stays null, undefined says it isn't right. */
const maybe = <T>(x: unknown, one: (x: unknown) => T | null): T | null | undefined => (x === null ? null : (one(x) ?? undefined))
/** A row's code. */
const seat = (x: unknown) => (isId(x) && !isBuiltIn(x) ? x : null)
const san = (x: unknown) => (isSan(x) ? x : null)
/** A question's and an answer's number are times too, like a claim's: the next one goes past them. */
const isTime = isEpoch

function child(x: unknown): Child | null {
  const row = isObj(x) ? seat(x.seat) : null
  return row && isObj(x) && isName(x.name) ? { seat: row, name: x.name } : null
}

/** By child, with every one checked. */
function byChild<T>(x: unknown, one: (item: unknown) => T | null): Record<string, T> | null {
  if (!isObj(x)) return null
  const list = listOf(Object.entries(x), MAX_CHILDREN, (e) => {
    const [row, item] = e as [string, unknown]
    const ok = seat(row) === null ? null : one(item)
    return ok === null ? null : ([row, ok] as const)
  })
  return list && Object.fromEntries(list)
}

/** By child, the number of an answer. */
const numbers = (x: unknown) => byChild(x, (k) => (isTime(k) ? k : null))

/** What was last told about a question. */
function parseRoundPart(x: unknown): RoundPart | null {
  if (!isObj(x) || !isTime(x.id) || !isCount(x.go) || !isCount(x.sent) || !isCount(x.of) || !isCount(x.kinds)) return null
  const at = parsePlace(x.at)
  const held = numbers(x.in)
  const up = maybe(x.up, (u) => (isObj(u) && isSan(u.san) && isCount(u.same) ? { san: u.san, same: u.same } : null))
  const answer = maybe(x.answer, san)
  if (!at || !held || up === undefined || answer === undefined) return null
  return { id: x.id, go: x.go, at, open: x.open === true, in: held, sent: x.sent, of: x.of, kinds: x.kinds, up, answer }
}

function parseGroupPart(x: unknown): GroupPart | null {
  if (!isObj(x) || !isId(x.lesson)) return null
  const seats = listOf(x.seats, MAX_CHILDREN, seat)
  const turn = maybe(x.turn, child)
  const round = maybe(x.round, parseRoundPart)
  return seats && turn !== undefined && round !== undefined ? { lesson: x.lesson, seats, full: x.full === true, turn, round } : null
}

function parseSaid(x: unknown): Said | null {
  if (!isObj(x) || !isTime(x.round) || !isTime(x.k) || !isCount(x.sent) || typeof x.why !== 'string') return null
  const moves = listOf(x.moves, MAX_ANSWERS, san)
  return moves?.length ? { round: x.round, k: x.k, moves, sent: x.sent, why: cleanWhy(x.why.slice(0, 1000)) } : null
}

export function parseChild(x: unknown): ChildPart | null {
  if (!isObj(x) || !isId(x.lesson) || !isName(x.name)) return null
  const answer = maybe(x.answer, parseSaid)
  return answer === undefined ? null : { lesson: x.lesson, name: x.name, answer }
}

function parseAnswer(x: unknown): Answer | null {
  if (!isObj(x) || !isTime(x.k) || !isCount(x.sent) || typeof x.why !== 'string') return null
  const moves = listOf(x.moves, MAX_ANSWERS, san)
  const late = x.late === undefined ? [] : listOf(x.late, MAX_ANSWERS, san)
  if (!moves || !late) return null
  return { k: x.k, moves, sent: x.sent, why: cleanWhy(x.why.slice(0, 1000)), ...(x.late !== undefined && { late }) }
}

function parseRound(x: unknown): Round | null {
  if (!isObj(x) || !isTime(x.id) || !isCount(x.go)) return null
  const base = parseBoard(x.base)
  const answers = byChild(x.answers, parseAnswer)
  const called = listOf(x.called, MAX_CHILDREN, seat)
  const up = maybe(x.up, seat)
  const answer = maybe(x.answer, san)
  const first = maybe(x.first, seat)
  const held = x.held === undefined ? {} : numbers(x.held)
  if (!base || !answers || !called || up === undefined || answer === undefined || first === undefined || !held) return null
  return { id: x.id, go: x.go, base, open: x.open === true, answers, called, up, answer, first, ...(x.held !== undefined && { held }) }
}

/** The group as the coach's device kept it. */
export function parseGroup(x: unknown): Group | null {
  if (!isObj(x) || !isId(x.lesson)) return null
  // (A name that isn't known yet: a device that has just taken the lesson over.)
  const children = listOf<Child>(x.children, MAX_CHILDREN, (c) => {
    const row = isObj(c) && c.name === '' ? seat(c.seat) : null
    return row ? { seat: row, name: '' } : child(c)
  })
  const turn = maybe(x.turn, seat)
  const round = maybe(x.round, parseRound)
  return children && turn !== undefined && round !== undefined ? { lesson: x.lesson, children, turn, round } : null
}

/** A message as it should be, or null: only what's known, every part checked. */
export function parse(raw: unknown): Heard | null {
  if (!isObj(raw) || !isCount(raw.v)) return null
  if (raw.v > GROUP_VERSION) return { t: 'newer' }
  const grouped = raw.v === GROUP_VERSION
  if (raw.t === 'state') return parseState(raw, grouped)
  if (raw.t === 'who') return !grouped && isId(raw.host) && isEpoch(raw.epoch) ? { v: VERSION, t: 'who', host: raw.host, epoch: raw.epoch } : null
  if (!isId(raw.me)) return null
  const page: FromPage = { v: grouped ? GROUP_VERSION : VERSION, me: raw.me, own: raw.own === true }
  if (raw.t === 'hello') {
    const claim = parseClaim(raw)
    const child = grouped ? parseChild(raw.child) : undefined
    if (!claim || !isCount(raw.n) || !isCount(raw.seq) || !(raw.pick === null || isSquare(raw.pick)) || child === null) return null
    const hello: HelloMsg = { ...page, t: 'hello', n: raw.n, ...claim, seq: raw.seq, calling: raw.calling === true, away: raw.away === true, pick: raw.pick, oops: typeof raw.oops === 'string' ? raw.oops.slice(0, 300) : null }
    return child ? { ...hello, child } : hello
  }
  if (raw.t === 'acts') {
    const list = grouped ? null : listOf(raw.list, MAX_ACTS, parseAct)
    return list && { ...page, t: 'acts', list }
  }
  if (raw.t === 'have') {
    const state = isObj(raw.state) && (!grouped || raw.state.v === GROUP_VERSION) ? parseState(raw.state, grouped) : null
    return state && isCount(raw.ago) ? { ...page, t: 'have', ago: raw.ago, state } : null
  }
  return null
}
