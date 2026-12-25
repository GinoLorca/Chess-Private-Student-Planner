import { Chess } from 'chess.js'
import { calcLine, sideToMove, type CalcLine } from '../captureCalc.ts'
import { normalizeFen, parsePlacement, serializePlacement, type Placement } from '../fen.ts'
import type { BoardArrow, BoardHighlight } from '../../types/domain.ts'

// ---------------------------------------------------------------------------
// The shared board of a live lesson, and the rules for changing it. Pure: the
// coach's page and the student's page both use these, so a move or an arrow
// means exactly the same thing on both (tests/live.test.ts).
//
// A board is a starting position, the moves played from it, how far along
// them it stands, and what each side has drawn at each move. It never carries
// the position's name, question, answer or notes: only what is on the board.
// ---------------------------------------------------------------------------

export type Side = 'w' | 'b'
export type Who = 'coach' | 'student'

export interface Marks {
  arrows: BoardArrow[]
  highlights: BoardHighlight[]
}
/** What one side has drawn, by move: 0 is the start, 1 after the first move, and so on. */
export type MarksByMove = Record<number, Marks>

export interface LiveBoard {
  /** Which position this is. The same position has the same id all lesson, on any of the coach's devices. */
  id: string
  /** The starting position (full FEN). */
  start: string
  /** The moves played from it. */
  sans: string[]
  /** How many of them are on the board now. */
  at: number
  /** The student's colour: their board faces it. */
  side: Side
  marks: Record<Who, MarksByMove>
}

/** Where a board stood: which position, how many moves in, and all the moves on it (also those still to come). */
export interface Place {
  id: string
  at: number
  moves: string
}

export const NO_MARKS: Marks = { arrows: [], highlights: [] }

/** A lesson never gets near these; they keep a message a sensible size whatever happens. */
export const MAX_MOVES = 300
export const MAX_MARKS = 40

/** A FEN with all its parts, the only kind the other side's page takes. */
export const isFen = (x: unknown): x is string =>
  typeof x === 'string' && x.length <= 100 && /^([pnbrqk1-8]{1,8}\/){7}[pnbrqk1-8]{1,8} [wb] (-|[KQkqA-Ha-h]{1,4}) (-|[a-h][36]) \d{1,4} \d{1,4}$/i.test(x)

/** Castling as far as the pieces allow it: king and rook where they start. */
function castling(pieces: Placement): string {
  const side = (king: string, rank: string, short: string, long: string) =>
    pieces[`e${rank}`] === `${king}K` ? (pieces[`h${rank}`] === `${king}R` ? short : '') + (pieces[`a${rank}`] === `${king}R` ? long : '') : ''
  return side('w', '1', 'K', 'Q') + side('b', '8', 'k', 'q') || '-'
}

/**
 * A position as it's shared: always a FEN the other side takes. One saved
 * with a part missing or misspelt keeps its pieces, side to move and move
 * number. Most are saved without saying whether castling is still on; then it
 * is, wherever king and rook haven't left home.
 */
export function shareFen(fen: string, side: Side): string {
  const [placement, toMove, rights, passant, half, full] = normalizeFen(fen, side).split(' ')
  const pieces = parsePlacement(placement)
  const count = (x: string, least: string) => (/^\d{1,4}$/.test(x) ? x : least)
  const whole = [placement, toMove, rights === '-' ? castling(pieces) : rights, passant, half, full].join(' ')
  return isFen(whole) && loads(whole) ? whole : [serializePlacement(pieces), toMove, castling(pieces), '-', count(half, '0'), count(full, '1')].join(' ')
}
function loads(fen: string): boolean {
  try {
    new Chess(fen)
    return true
  } catch {
    return false
  }
}

export function newBoard(id: string, start: string, side: Side = sideToMove(start)): LiveBoard {
  return { id, start, sans: [], at: 0, side, marks: { coach: {}, student: {} } }
}

// Lines already replayed, so stepping and redrawing don't work them out again.
const lines = new Map<string, CalcLine | null>()
function lineOf(start: string, sans: string[]): CalcLine | null {
  const key = `${start}|${sans.join(' ')}`
  const found = lines.get(key)
  if (found !== undefined) return found
  const line = calcLine(start, sans)
  if (lines.size >= MAX_MOVES) lines.delete(lines.keys().next().value as string)
  lines.set(key, line)
  return line
}

/** The moves of a board, each with where it came from and its number ("3...Nf6"); none when the position can't be played from. */
export function movesOf(board: LiveBoard) {
  return lineOf(board.start, board.sans)?.moves ?? []
}

/** The position a board shows. One the rules can't load (a king missing) is shown as it is: it can be drawn on, not played. */
export function fenOf(board: LiveBoard): string {
  return lineOf(board.start, board.sans)?.fens[board.at] ?? board.start
}

/** Every move of a board can really be played from its start. */
export function isPlayable(start: string, sans: string[]): boolean {
  if (!sans.length) return true
  return lineOf(start, sans)?.moves.length === sans.length
}

export function placeOf(board: LiveBoard): Place {
  return { id: board.id, at: board.at, moves: board.sans.join(' ') }
}

/**
 * The board stands exactly where `place` says, with the same moves still to
 * come: one played there replaces those, so it must have been seen with them.
 */
export function isAt(board: LiveBoard, place: Place): boolean {
  return board.id === place.id && board.at === place.at && board.sans.join(' ') === place.moves
}

/** `place` is a point of this board's moves, wherever the board stands now and whatever comes after it. */
export function hasPlace(board: LiveBoard, place: Place): boolean {
  const there = place.moves ? place.moves.split(' ') : []
  return board.id === place.id && place.at <= board.sans.length && place.at <= there.length && board.sans.slice(0, place.at).join(' ') === there.slice(0, place.at).join(' ')
}

const upTo = (marks: MarksByMove, at: number): MarksByMove =>
  Object.fromEntries(Object.entries(marks).filter(([ply]) => Number(ply) <= at)) as unknown as MarksByMove

/**
 * A move played where the board stands: the next move of the line if it's the
 * same one, otherwise it takes the place of the rest (and of what was drawn
 * on it). Null when it can't be played there.
 */
export function playMove(board: LiveBoard, san: string): LiveBoard | null {
  let played: string
  try {
    played = new Chess(fenOf(board)).move(san).san
  } catch {
    return null
  }
  if (board.sans[board.at] === played) return { ...board, at: board.at + 1 }
  if (board.at >= MAX_MOVES) return null
  return {
    ...board,
    sans: [...board.sans.slice(0, board.at), played],
    at: board.at + 1,
    marks: { coach: upTo(board.marks.coach, board.at), student: upTo(board.marks.student, board.at) },
  }
}

/**
 * `moves` played from the start, one after the other: as far as the board has
 * the same ones, they and what was drawn on them stay. Null when they can't
 * all be played.
 */
export function playAlong(board: LiveBoard, moves: string[]): LiveBoard | null {
  if (!moves.length) return stepTo(board, 0)
  // (In one go: a line of hundreds of moves, played one by one from the start each time, takes seconds.)
  const sans = moves.length > MAX_MOVES ? [] : (lineOf(board.start, moves)?.moves ?? []).map((m) => m.san)
  if (sans.length < moves.length) return null
  const apart = sans.findIndex((san, i) => san !== board.sans[i])
  // The same moves as far as they go: those that come after them stay too.
  if (apart < 0) return { ...board, at: sans.length }
  return { ...board, sans, at: sans.length, marks: { coach: upTo(board.marks.coach, apart), student: upTo(board.marks.student, apart) } }
}

/** Whose move it is where the board stands, and whether the game is over there; `turn` is null for a position the rules can't load. */
export function turnOf(board: LiveBoard): { turn: Side | null; over: 'checkmate' | 'stalemate' | null } {
  try {
    const game = new Chess(fenOf(board))
    return { turn: game.turn(), over: game.isCheckmate() ? 'checkmate' : game.isStalemate() ? 'stalemate' : null }
  } catch {
    return { turn: null, over: null }
  }
}

/** Forward or back along the moves already played; they all stay. */
export function stepTo(board: LiveBoard, at: number): LiveBoard {
  const n = Math.max(0, Math.min(board.sans.length, Math.trunc(at) || 0))
  return n === board.at ? board : { ...board, at: n }
}

/** The board just as it stands: moves still to come, and what was drawn on them, are gone. */
export function asItStands(board: LiveBoard): LiveBoard {
  if (board.at === board.sans.length) return board
  return { ...board, sans: board.sans.slice(0, board.at), marks: { coach: upTo(board.marks.coach, board.at), student: upTo(board.marks.student, board.at) } }
}

/** Back to the start, the moves and the drawings gone. */
export function resetBoard(board: LiveBoard): LiveBoard {
  return newBoard(board.id, board.start, board.side)
}

export function marksAt(board: LiveBoard, who: Who, at = board.at): Marks {
  return board.marks[who][at] ?? NO_MARKS
}

/** One side's drawings at a move, changed (either list, or both). The other side's are never touched. */
export function withMarks(board: LiveBoard, who: Who, at: number, patch: Partial<Marks>): LiveBoard {
  const next: Marks = { ...marksAt(board, who, at), ...patch }
  const mine = { ...board.marks[who] }
  if (next.arrows.length || next.highlights.length) mine[at] = { arrows: next.arrows.slice(-MAX_MARKS), highlights: next.highlights.slice(-MAX_MARKS) }
  else delete mine[at]
  return { ...board, marks: { ...board.marks, [who]: mine } }
}

/** Nothing has been played or drawn on it yet. */
export function isUntouched(board: LiveBoard): boolean {
  return board.sans.length === 0 && Object.keys(board.marks.coach).length === 0 && Object.keys(board.marks.student).length === 0
}

/**
 * How far the answer has been played on the board: the number of its moves
 * the board's own agree with, from the start up to where it stands. `on` is
 * false once the board has gone another way.
 */
export function followsAnswer(board: LiveBoard, answer: string[]): { on: boolean; played: number } {
  let n = 0
  while (n < board.at && n < answer.length && sameSan(board.sans[n], answer[n])) n++
  return { on: n === board.at, played: n }
}

const bare = (san: string) => san.replace(/[+#!?=\s]/g, '').replace(/0/g, 'O')
/** The same move, written with or without its check sign or symbol. */
export const sameSan = (a: string | undefined, b: string | undefined) => a !== undefined && b !== undefined && bare(a) === bare(b)

/**
 * A short id for a position within a room: the same on every device of the
 * coach's, and meaningless to anyone else (cyrb53, not a secret).
 */
export function boardId(room: string, position: string, start: string): string {
  const text = `${room}|${position}|${start}`
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 2654435761)
    h2 = Math.imul(h2 ^ c, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}
