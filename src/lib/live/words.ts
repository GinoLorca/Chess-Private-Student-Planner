import { isAt, turnOf, type LiveBoard } from './board.ts'
import type { GuestGroup } from './guest.ts'
import type { VisitView } from './visit.ts'

// ---------------------------------------------------------------------------
// What the student's page says is going on, in the strip over the board: in a
// one-to-one lesson, and to each child in a group. Pure, so that every
// situation can be gone through one by one (tests/words.test.ts).
// ---------------------------------------------------------------------------

export interface Words {
  tone: 'good' | 'wait' | 'over'
  text: string
  more?: string
}
export const NOBODY: Words = { tone: 'over', text: 'Your coach isn’t connected right now.', more: 'If your lesson is over, you can close this page.' }

/** What's going on, in the student's words; null while it's the board that has something to say. `back`: the page has just opened, or come back into sight. */
export function connection({ phase, closed, coachAway, full }: Pick<VisitView, 'phase' | 'closed' | 'coachAway' | 'full'>, back: boolean): Words | null {
  if (closed || phase === 'idle') return NOBODY
  if (phase === 'ended') return { tone: 'over', text: 'Lesson over. Nice work!', more: 'You can close this page.' }
  // Back from another app: the device let the connection go meanwhile, and nothing is wrong.
  if (back && (phase === 'reconnecting' || (phase === 'quiet' && !coachAway))) return { tone: 'wait', text: 'One moment…', more: 'Getting your board back.' }
  if (phase === 'reconnecting') return { tone: 'wait', text: 'Your internet dropped.', more: 'Trying again…' }
  if (phase === 'quiet') {
    if (full) return { tone: 'wait', text: 'That’s a lot of moves!', more: 'Wait for your coach now.' }
    return coachAway ? { tone: 'good', text: 'Your coach is looking at Zoom.', more: 'Keep going.' } : { tone: 'wait', text: 'Your coach is reconnecting.', more: 'Hang on, and stay on this page.' }
  }
  return null
}

export const colour = (side: 'w' | 'b' | null) => (side === 'b' ? 'Black' : 'White')
const GAME_OVER = { checkmate: 'Checkmate!', stalemate: 'Stalemate: a draw.' }

export function onTheBoard(board: LiveBoard, fresh: boolean): Words {
  const { turn, over } = turnOf(board)
  const you = `You play ${colour(board.side)}.`
  if (over) return { tone: 'good', text: GAME_OVER[over], more: you }
  if (!turn) return { tone: 'good', text: 'Look at this position.' }
  const whose = turn === board.side ? 'Your move!' : `${colour(turn)} to move.`
  return { tone: 'good', text: fresh ? 'New position!' : whose, more: you }
}

// ---------- In a group ----------

/** Where a sentence starts. */
export const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** "3 of 5 are in", on the coach's screen and the children's. */
export function areIn(sent: number, of: number): string {
  if (sent < of || of < 2) return `${sent} of ${of} ${sent === 1 ? 'is' : 'are'} in`
  return of === 2 ? 'both are in' : `all ${of} are in`
}

/** Always two lines, so the board under it never jumps. */
export interface ChildWords extends Words {
  more: string
  /** In the theme's colour: this child is to do something, or has found the answer. */
  filled?: boolean
  star?: boolean
}

/** What only the page itself knows. */
export interface ChildMoment {
  /** It has just opened, or come back into sight. */
  back: boolean
  /** Another position came up a moment ago. */
  fresh: boolean
  /** "Change my move": the pieces are back where the question was asked. */
  changing: boolean
  /** The move on the board was played since the question was (last) asked. */
  placed: boolean
  /** What was sent has been on its way for longer than it should be. */
  late: boolean
}

/** A child's part in the question that's open: their board is their own for it. Nobody's without a row in the group, or once the lesson is over. */
export const isAsked = ({ phase }: Pick<VisitView, 'phase'>, group: GuestGroup) => group.who !== null && !group.full && group.round?.open === true && phase !== 'ended'

/** The question that was asked on the board that's up, once it's closed: going round the group, and the answer. */
export const roundOn = (group: GuestGroup, board: LiveBoard) => (group.round && !group.round.open && group.round.at.id === board.id ? group.round : null)

/** What's going on, to one child of a group. Never "wrong", and never who had it or how many. */
export function childWords(view: VisitView, group: GuestGroup, board: LiveBoard, now: ChildMoment): ChildWords {
  const name = group.who?.name
  // Before anything else: a page left open after the lesson hangs up one day, and that's no trouble of anyone's.
  if (view.phase === 'ended') return { tone: 'over', text: name ? `Lesson over. Nice work, ${name}!` : 'Lesson over. Nice work!', more: 'You can close this page.' }
  const trouble = connection(view, now.back) as ChildWords | null
  if (trouble && trouble.tone === 'over') return trouble
  if (isAsked(view, group)) return asked(view, group, board, now)
  if (trouble) return trouble
  if (group.full) return { tone: 'good', text: 'The group is full.', more: 'You can watch.' }
  if (group.round?.open) return { tone: 'good', text: 'Everyone is choosing a move.', more: 'Type a name to try it yourself.' }

  const { turn, over } = turnOf(board)
  const status = over ? GAME_OVER[over] : turn ? `${colour(turn)} to move.` : 'Look at this position.'
  const round = roundOn(group, board)
  if (group.turn?.mine) {
    const why = !round || round.answer !== null ? status : round.up ? `Tell us why you like ${round.up.san}.` : 'Show us an idea.'
    return { tone: 'good', filled: true, text: `${name}, you’re at the board!`, more: why }
  }
  if (group.turn) {
    const { name: other } = group.turn
    if (!round?.up) return { tone: 'good', text: `${other} is at the board.`, more: 'Listen in.' }
    const { san, same } = round.up
    return { tone: 'good', text: `${other}’s move: ${san}`, more: san === group.move ? 'The same as yours!' : same > 1 ? `${same} of you chose it.` : 'Listen in.' }
  }
  if (round && round.answer !== null) {
    if (round.answer === group.move) return { tone: 'good', filled: true, star: true, text: 'You found it!', more: `The answer is ${round.answer}.` }
    return { tone: 'good', text: `The answer is ${round.answer}.`, more: 'Can you see why?' }
  }
  // (Once the coach has moved on from there it's their board to watch again.)
  if (round && isAt(board, round.at)) return { tone: 'good', text: 'Time’s up!', more: found(round) }
  return { tone: 'good', text: over ? status : now.fresh ? 'New position!' : 'Watch the board.', more: 'Your coach has the pieces.' }
}

/** How many moves there were, without whose and without which is right. */
function found({ kinds, sent, of }: { kinds: number; sent: number; of: number }): string {
  if (kinds === 0) return 'No moves this time.'
  if (kinds > 1) return `You found ${kinds} different moves.`
  return sent < 2 ? 'One of you found a move.' : sent < of ? `${sent} of you found the same move.` : 'You all found the same move!'
}

/** While a question is open. What's wrong goes on the second line: the question stays. */
function asked(view: VisitView, { who, round, move, sent, isIn, elsewhere }: GuestGroup, board: LiveBoard, now: ChildMoment): ChildWords {
  const { go, sent: count, of } = round!
  const { tone, more: trouble } = down(view, now.back, move !== null && isIn)
  const say = (text: string, more: string): ChildWords => ({ tone, filled: true, text, more: trouble ?? more })
  // (It may be chosen there and not sent yet: this page can't tell.)
  if (elsewhere) return say('Look at your other screen.', 'Or play your move here.')
  if (move === null || now.changing) return say(`Your turn, ${who!.name}!`, `${colour(turnOf(board).turn)} to move. What would you play?`)
  if (!sent) return go > 1 && !now.placed ? say(`Another go, ${who!.name}!`, `Keep ${move} or change it.`) : say(`Your move: ${move}`, 'Only your coach sees it for now.')
  if (!isIn && (now.late || trouble)) return say('On its way…', 'Keep this page open.')
  return say(!isIn || of < 2 ? 'Sent!' : `Sent! ${upper(areIn(count, of))}.`, 'You can still change it.')
}

function down({ phase, coachAway }: VisitView, back: boolean, isIn: boolean): { tone: Words['tone']; more: string | null } {
  if (phase !== 'reconnecting' && phase !== 'quiet') return { tone: 'good', more: null }
  if (phase === 'quiet' && coachAway) return { tone: 'good', more: 'Your coach is in Zoom. Keep going.' }
  if (back) return { tone: 'wait', more: 'One moment…' }
  if (phase === 'quiet') return { tone: 'wait', more: 'Your coach is reconnecting. Stay here.' }
  return { tone: 'wait', more: isIn ? 'Internet dropped, but your move is in.' : 'No internet. Your move goes when it’s back.' }
}

// ---------- Why a move ----------

/** What a child can tap for why they like their move. The coach reads it beside the move. */
export const REASONS = ['It wins something', 'It makes a threat', 'It stops a threat', 'It defends', 'My piece gets better', 'Just a feeling']
/** As much as fits on the coach's card. */
export const MAX_WORDS = 80

/** A reason that was tapped and a few words of the child's own go to the coach as one. */
export const joinWhy = (reason: string | null, words: string) => [reason, words.trim()].filter(Boolean).join(': ')
export function splitWhy(why: string): { reason: string | null; words: string } {
  const reason = REASONS.find((r) => why === r || why.startsWith(`${r}: `)) ?? null
  return { reason, words: reason ? why.slice(reason.length + 2) : why }
}
