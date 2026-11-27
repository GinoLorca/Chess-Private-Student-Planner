import { Chess } from 'chess.js'

// ---------------------------------------------------------------------------
// The Capture Calculator: play out a forcing line with captures on the board
// and keep a running material count, so a capture that "looks good" but loses
// material is plain to see. Repertoire Lab's calculator (lib/captureCalc.js)
// and Chess Arcade's, with the same rules and the same words: all three pass
// the same shared cases.
//
// Counting, from where the calculator was turned on (the start):
//   · a capture wins the piece taken: pawn 1, knight 3, bishop 3, rook 5,
//     queen 9 (en passant takes a pawn);
//   · a promotion wins what the new piece is worth over the pawn: a queen 8,
//     a rook 4, a bishop or a knight 2; a capturing promotion counts both;
//   · the balance is White's points less Black's.
// Whether the trades are finished is the board's own legal moves: can the
// side to move take on the square of the last capture? A pinned piece can't,
// so it doesn't count.
//
// The calculator's moves are scratch: never saved to the puzzle.
// ---------------------------------------------------------------------------

export type Color = 'w' | 'b'
type Piece = 'p' | 'n' | 'b' | 'r' | 'q' | 'k'

export const CALC_VALUES: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 }
export const PIECE_NAME: Record<string, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' }
export const SIDE_NAME: Record<Color, string> = { w: 'White', b: 'Black' }

/** The half-move of the game a line's first move is: 0 for White's first move, 23 for Black's 12th. */
function plyOffset(fen: string): number {
  const parts = fen.trim().split(/\s+/)
  const full = Math.max(1, parseInt(parts[5], 10) || 1)
  return (full - 1) * 2 + (parts[1] === 'b' ? 1 : 0)
}
const isWhiteMove = (i: number, fen: string) => (plyOffset(fen) + i) % 2 === 0
const moveNumberOf = (i: number, fen: string) => Math.floor((plyOffset(fen) + i) / 2) + 1

/** A move with its number, as the calculator writes it: "15. Bxh7+" for White, "15...Kxh7" for Black. */
export const moveLabel = (i: number, startFen: string, san: string) =>
  isWhiteMove(i, startFen) ? `${moveNumberOf(i, startFen)}. ${san}` : `${moveNumberOf(i, startFen)}...${san}`

/** A position's side to move. */
export const sideToMove = (fen: string): Color => (fen.trim().split(/\s+/)[1] === 'b' ? 'b' : 'w')

// ---------- Counting ----------

export interface CalcMove {
  san: string
  color: Color
  label: string
  from: string
  to: string
  captured: Piece | null
  enPassant: boolean
  promotion: Piece | null
  points: number
}

export interface CalcLine {
  startFen: string
  moves: CalcMove[]
  /** The position after every move; fens[0] is the start. */
  fens: string[]
}

/**
 * The sequence played from `startFen`: each move with what it took and what
 * it's worth to the side that played it, and the position after every move.
 * Stops at the first move that can't be played there. Null when the start
 * itself won't load.
 */
export function calcLine(startFen: string, sans: string[] = []): CalcLine | null {
  let game: Chess
  try {
    game = new Chess(startFen)
  } catch {
    return null
  }
  const start = game.fen()
  const moves: CalcMove[] = []
  const fens = [start]
  for (const san of sans) {
    let mv
    try {
      mv = game.move(san)
    } catch {
      mv = null
    }
    if (!mv) break
    const i = moves.length
    // chess.js says isCapture() is false for en passant, but `captured` is still 'p': `captured` is what's read.
    const captured = (mv.captured as Piece | undefined) ?? null
    const promotion = (mv.promotion as Piece | undefined) ?? null
    const points = (captured ? (CALC_VALUES[captured] ?? 0) : 0) + (promotion ? (CALC_VALUES[promotion] ?? 1) - 1 : 0)
    moves.push({
      san: mv.san,
      color: mv.color as Color,
      label: moveLabel(i, start, mv.san),
      from: mv.from,
      to: mv.to,
      captured,
      enPassant: Boolean(captured && mv.flags.includes('e')),
      promotion,
      points,
    })
    fens.push(game.fen())
  }
  return { startFen: start, moves, fens }
}

export type CalcStatus = { kind: 'none' } | { kind: 'mate' } | { kind: 'open'; side: Color; square: string } | { kind: 'done' }

export interface CalcCount {
  at: number
  fen: string | null
  turn: Color | null
  white: number
  black: number
  balance: number
  took: Record<Color, Piece[]>
  promoted: Record<Color, Piece[]>
  /** How many captures and promotions so far. */
  events: number
  status: CalcStatus
}

/**
 * The count at move `at` of the line (0: the start). status: 'none' before
 * any capture or promotion, 'mate' when the position is checkmate, 'open'
 * while the side to move can still take on the square of the last capture,
 * 'done' once it can't.
 */
export function calcCount(line: CalcLine | null, at = line?.moves.length ?? 0): CalcCount {
  const n = Math.max(0, Math.min(at, line?.moves.length ?? 0))
  const pts = { w: 0, b: 0 }
  const took: Record<Color, Piece[]> = { w: [], b: [] }
  const promoted: Record<Color, Piece[]> = { w: [], b: [] }
  let last: CalcMove | null = null
  let events = 0
  for (const m of (line?.moves ?? []).slice(0, n)) {
    pts[m.color] += m.points
    if (m.captured) took[m.color].push(m.captured)
    if (m.promotion) promoted[m.color].push(m.promotion)
    if (m.captured || m.promotion) {
      last = m
      events += 1
    }
  }
  const fen = line?.fens[n] ?? null
  let status: CalcStatus = { kind: 'none' }
  let game: Chess | null = null
  try {
    game = fen ? new Chess(fen) : null
  } catch {
    game = null
  }
  if (game?.isCheckmate()) status = { kind: 'mate' }
  else if (last && game) {
    const side = game.turn() as Color
    const to = last.to
    const retake = game.moves({ verbose: true }).some((mv) => mv.to === to && mv.captured)
    status = retake ? { kind: 'open', side, square: to } : { kind: 'done' }
  }
  return {
    at: n,
    fen,
    turn: (game?.turn() as Color | undefined) ?? null,
    white: pts.w,
    black: pts.b,
    balance: pts.w - pts.b,
    took,
    promoted,
    events,
    status,
  }
}

// ---------- Words (the same in Repertoire Lab and Chess Arcade) ----------

export type You = 'white' | 'black' | Color | null

const named = (piece: string) => `a ${PIECE_NAME[piece]}`
const sideKey = (you: You) => (you === 'white' || you === 'w' ? 'w' : you === 'black' || you === 'b' ? 'b' : null)
const sideWithYou = (color: Color, you: You) => `${SIDE_NAME[color]}${sideKey(you) === color ? ' (you)' : ''}`

/** What a move did: "takes a pawn", "promotes to a queen", "takes a rook, promotes to a queen", or ''. */
export function moveWhat(m: CalcMove | null | undefined): string {
  if (!m) return ''
  return [m.captured ? `takes ${named(m.captured)}` : '', m.promotion ? `promotes to ${named(m.promotion)}` : ''].filter(Boolean).join(', ')
}

/** Its points: "+1", "+13", or '' for none. */
export const movePoints = (m: CalcMove | null | undefined) => (m?.points ? `+${m.points}` : '')

/** "Start: after 14...Nd7, White to move" / "Start: this position, White to move". */
export function startText(lastLabel: string | null, turn: Color): string {
  return `Start: ${lastLabel ? `after ${lastLabel}` : 'this position'}, ${SIDE_NAME[turn === 'b' ? 'b' : 'w']} to move`
}

/** The balance: "White +2", "Black +3", "Even". */
export function balanceText(balance: number, you: You = null): string {
  if (!balance) return 'Even'
  return `${sideWithYou(balance > 0 ? 'w' : 'b', you)} +${Math.abs(balance)}`
}

/** "White took: bishop, pawn (4)", "Black took: nothing"; null before any capture or promotion. */
export function tookText(color: Color, count: CalcCount, you: You = null): string | null {
  if (!count.events) return null
  const list = count.took[color]
  const side = sideWithYou(color, you)
  if (!list.length) return `${side} took: nothing`
  const sum = list.reduce((s, p) => s + (CALC_VALUES[p] ?? 0), 0)
  return `${side} took: ${list.map((p) => PIECE_NAME[p]).join(', ')} (${sum})`
}

/** "White promoted: queen (+8)"; null when that side didn't. */
export function promotedText(color: Color, count: CalcCount, you: You = null): string | null {
  const list = count.promoted[color] ?? []
  if (!list.length) return null
  const sum = list.reduce((s, p) => s + (CALC_VALUES[p] ?? 1) - 1, 0)
  return `${sideWithYou(color, you)} promoted: ${list.map((p) => PIECE_NAME[p]).join(', ')} (+${sum})`
}

/** "No captures yet.", "Checkmate. The count doesn’t matter now.", "Not finished: Black can take back on e5.", "Trades finished." */
export function statusText(count: CalcCount): string {
  const s = count.status
  if (s.kind === 'mate') return 'Checkmate. The count doesn’t matter now.'
  if (s.kind === 'open') return `Not finished: ${SIDE_NAME[s.side]} can take back on ${s.square}.`
  if (s.kind === 'done') return 'Trades finished.'
  return 'No captures yet.'
}

/** Once the trades are finished: "White comes out ahead by 2.", "It’s an even trade."; null otherwise. Never "(you)". */
export function verdictText(count: CalcCount): string | null {
  if (count.status.kind !== 'done') return null
  if (!count.balance) return 'It’s an even trade.'
  return `${SIDE_NAME[count.balance > 0 ? 'w' : 'b']} comes out ahead by ${Math.abs(count.balance)}.`
}

// ---------- The engine's view of it ----------
// The count says who has more; the engine says who stands better, and they
// can disagree, which is the lesson: up two pawns and losing. A score is from
// White's side: { type: 'cp', value } in hundredths of a pawn, or
// { type: 'mate', value } in moves (negative: Black mates).

export interface CalcScore {
  type: 'cp' | 'mate'
  value: number
  /** The game is over in that position (a mate on the board). */
  over?: boolean
}

// Under this many hundredths either way, nobody is better.
const EVAL_EVEN = 30

/** Whose position is better: 'w', 'b', or null (about even, or no score yet). */
export function evalSide(score: CalcScore | null): Color | null {
  if (!score) return null
  if (score.type === 'mate') return score.value < 0 ? 'b' : 'w'
  if (Math.abs(score.value) < EVAL_EVEN) return null
  return score.value > 0 ? 'w' : 'b'
}

/** The number: "+1.4", "−0.6", "0.0", "M3". */
export function evalNumber(score: CalcScore | null): string {
  if (!score) return ''
  if (score.type === 'mate') return `M${Math.abs(score.value)}`
  const pawns = (Math.abs(score.value) / 100).toFixed(1)
  if (pawns === '0.0') return '0.0'
  return `${score.value > 0 ? '+' : '−'}${pawns}`
}

/** In words: "About even", "White is a little better", "Black is better", "White is winning", "Black mates in 3". */
export function evalText(score: CalcScore | null, you: You = null): string {
  if (!score) return ''
  const side = evalSide(score)
  if (!side) return 'About even'
  const who = sideWithYou(side, you)
  if (score.type === 'mate') {
    const n = Math.abs(score.value)
    return n <= 1 && score.over ? `${who} has checkmated` : `${who} mates in ${n}`
  }
  const by = Math.abs(score.value)
  if (by < 100) return `${who} is a little better`
  if (by < 300) return `${who} is better`
  return `${who} is winning`
}

/**
 * Where the count and the engine part ways, in a sentence; null when they
 * agree. "White is up 2 in material, but Black has the better position."
 */
export function evalVersusCount(balance: number, score: CalcScore | null, you: You = null): string | null {
  if (!score) return null
  const better = evalSide(score)
  const ahead: Color | null = balance > 0 ? 'w' : balance < 0 ? 'b' : null
  if (better === ahead) return null
  if (!ahead) return `The count is even, but ${sideWithYou(better as Color, you)} has the better position.`
  const up = `${sideWithYou(ahead, you)} is up ${Math.abs(balance)} in material`
  if (!better) return `${up}, but the position is about even.`
  return `${up}, but ${sideWithYou(better, you)} has the better position.`
}

// ---------- The calculator's own state ----------

export interface CalcState {
  /** The position it was turned on at (the board stays there underneath). */
  startFen: string
  /** The move that reached it ("14...Nd7"), for "Start: after …"; null at a puzzle's start. */
  startLabel: string | null
  /** The moves played since, and how far along them the board is. */
  sans: string[]
  at: number
}

export function calcStart(startFen: string, startLabel: string | null = null): CalcState {
  return { startFen, startLabel, sans: [], at: 0 }
}

/** A move played on the board: the next move of the sequence if it's the same one, otherwise it replaces the rest. */
export function calcPlay(calc: CalcState, san: string): CalcState {
  if (calc.sans[calc.at] === san) return { ...calc, at: calc.at + 1 }
  return { ...calc, sans: [...calc.sans.slice(0, calc.at), san], at: calc.at + 1 }
}

/** Step to a point of the sequence (0: the start); the moves after it stay. */
export function calcStep(calc: CalcState, at: number): CalcState {
  const n = Math.max(0, Math.min(calc.sans.length, Number(at) || 0))
  return n === calc.at ? calc : { ...calc, at: n }
}
