import assert from 'node:assert/strict'
import { test } from 'node:test'
import { newBoard, playMove, stepTo, type LiveBoard } from '../src/lib/live/board.ts'
import { MAX_WHY, type RoundPart } from '../src/lib/live/group.ts'
import type { GuestGroup } from '../src/lib/live/guest.ts'
import type { VisitView } from '../src/lib/live/visit.ts'
import { MAX_WORDS, NOBODY, REASONS, childWords, connection, joinWhy, onTheBoard, roundOn, splitWhy, type ChildMoment } from '../src/lib/live/words.ts'

// What the student's page says in every situation: one-to-one, and to each child of a group.

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const MATE = 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3'
const STALEMATE = '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1'
const NO_KING = '8/8/8/3q4/8/8/8/K7 w - - 0 1'
const board = newBoard('here', START, 'w')
const after = (b: LiveBoard, ...sans: string[]) => sans.reduce((on, san) => playMove(on, san)!, b)

const at = (over: Partial<VisitView> = {}): VisitView => ({ phase: 'live', closed: false, coachAway: false, full: false, board, look: {}, sending: false, outdated: false, group: null, ...over })
const who = { lesson: 'l', name: 'Mia', seat: 'mia' }
const group = (over: Partial<GuestGroup> = {}): GuestGroup => ({ who, seats: ['mia', 'leo'], full: false, turn: null, round: null, move: null, why: '', sent: false, isIn: true, elsewhere: false, own: null, ...over })
const round = (over: Partial<RoundPart> = {}): RoundPart => ({ id: 1, go: 1, at: { id: 'here', at: 0, moves: '' }, open: true, in: {}, sent: 0, of: 5, kinds: 0, up: null, answer: null, ...over })
const calm: ChildMoment = { back: false, fresh: false, changing: false, placed: true, late: false }

/** Both lines, with what goes with them. */
function says(g: Partial<GuestGroup>, view: Partial<VisitView> = {}, now: Partial<ChildMoment> = {}, on = board) {
  const { text, more, tone, filled, star } = childWords(at(view), group(g), on, { ...calm, ...now })
  return [`${text} / ${more}`, [tone, filled && 'filled', star && 'star'].filter(Boolean).join(' ')]
}

test('one-to-one: the words are the ones there have always been', () => {
  assert.equal(connection(at(), false), null)
  assert.deepEqual(connection(at({ closed: true }), false), NOBODY)
  assert.deepEqual(connection(at({ phase: 'idle' }), true), NOBODY)
  assert.deepEqual(connection(at({ phase: 'ended' }), false), { tone: 'over', text: 'Lesson over. Nice work!', more: 'You can close this page.' })
  assert.deepEqual(connection(at({ phase: 'reconnecting' }), false), { tone: 'wait', text: 'Your internet dropped.', more: 'Trying again…' })
  assert.deepEqual(connection(at({ phase: 'reconnecting' }), true), { tone: 'wait', text: 'One moment…', more: 'Getting your board back.' })
  assert.deepEqual(connection(at({ phase: 'quiet' }), false), { tone: 'wait', text: 'Your coach is reconnecting.', more: 'Hang on, and stay on this page.' })
  assert.deepEqual(connection(at({ phase: 'quiet', coachAway: true }), true), { tone: 'good', text: 'Your coach is looking at Zoom.', more: 'Keep going.' })
  assert.deepEqual(connection(at({ phase: 'quiet', coachAway: true, full: true }), false), { tone: 'wait', text: 'That’s a lot of moves!', more: 'Wait for your coach now.' })

  assert.deepEqual(onTheBoard(board, false), { tone: 'good', text: 'Your move!', more: 'You play White.' })
  assert.deepEqual(onTheBoard({ ...board, side: 'b' }, false), { tone: 'good', text: 'White to move.', more: 'You play Black.' })
  assert.deepEqual(onTheBoard(after(board, 'e4'), false), { tone: 'good', text: 'Black to move.', more: 'You play White.' })
  assert.deepEqual(onTheBoard(board, true), { tone: 'good', text: 'New position!', more: 'You play White.' })
  assert.deepEqual(onTheBoard(newBoard('m', MATE, 'w'), true), { tone: 'good', text: 'Checkmate!', more: 'You play White.' })
  assert.deepEqual(onTheBoard(newBoard('s', STALEMATE, 'b'), false), { tone: 'good', text: 'Stalemate: a draw.', more: 'You play Black.' })
  assert.deepEqual(onTheBoard(newBoard('k', NO_KING, 'w'), true), { tone: 'good', text: 'Look at this position.' })
})

test('a group: watching, and at the board', () => {
  assert.deepEqual(says({}), ['Watch the board. / Your coach has the pieces.', 'good'])
  assert.deepEqual(says({}, {}, { fresh: true }), ['New position! / Your coach has the pieces.', 'good'])
  assert.deepEqual(says({}, {}, {}, newBoard('m', MATE, 'w')), ['Checkmate! / Your coach has the pieces.', 'good'])
  assert.deepEqual(says({ turn: { name: 'Leo', mine: false } }), ['Leo is at the board. / Listen in.', 'good'])
  assert.deepEqual(says({ turn: { name: 'Mia', mine: true } }), ['Mia, you’re at the board! / White to move.', 'good filled'])
  assert.deepEqual(says({ turn: { name: 'Mia', mine: true } }, {}, {}, newBoard('s', STALEMATE, 'w')), ['Mia, you’re at the board! / Stalemate: a draw.', 'good filled'])
  assert.deepEqual(says({ turn: { name: 'Mia', mine: true } }, {}, {}, newBoard('k', NO_KING, 'w')), ['Mia, you’re at the board! / Look at this position.', 'good filled'])
})

test('a group: the question, from the first look at it to “Sent!”', () => {
  const open = round()
  const move = { round: open, move: 'e4', isIn: false }
  assert.deepEqual(says({ round: open }), ['Your turn, Mia! / White to move. What would you play?', 'good filled'])
  assert.deepEqual(says({ round: open }, {}, {}, newBoard('here', START.replace(' w ', ' b '), 'w')), ['Your turn, Mia! / Black to move. What would you play?', 'good filled'])
  assert.deepEqual(says(move), ['Your move: e4 / Only your coach sees it for now.', 'good filled'])
  // "Change my move": back to the question; the move is still there to keep.
  assert.deepEqual(says({ ...move, sent: true }, {}, { changing: true }), ['Your turn, Mia! / White to move. What would you play?', 'good filled'])
  // Sent: at once, then with the count; the coach's device counts them.
  assert.deepEqual(says({ ...move, sent: true }), ['Sent! / You can still change it.', 'good filled'])
  assert.deepEqual(says({ ...move, sent: true }, {}, { late: true }), ['On its way… / Keep this page open.', 'good filled'])
  assert.deepEqual(says({ ...move, sent: true, isIn: true, round: round({ sent: 3 }) }), ['Sent! 3 of 5 are in. / You can still change it.', 'good filled'])
  assert.deepEqual(says({ ...move, sent: true, isIn: true, round: round({ sent: 5 }) }), ['Sent! All 5 are in. / You can still change it.', 'good filled'])
  // Alone with the coach there's nobody to count.
  assert.deepEqual(says({ ...move, sent: true, isIn: true, round: round({ sent: 1, of: 1 }) }), ['Sent! / You can still change it.', 'good filled'])
  // On this child's other screen.
  assert.deepEqual(says({ round: open, elsewhere: true }), ['Your move is in! / From your other screen. Play here to change it.', 'good filled'])
})

test('a group: the same question once more', () => {
  const again = round({ go: 2 })
  assert.deepEqual(says({ round: again, move: 'e4' }, {}, { placed: false }), ['Another go, Mia! / Keep e4 or change it.', 'good filled'])
  // Without a move from the first time it's asked as it was then.
  assert.deepEqual(says({ round: again }, {}, { placed: false }), ['Your turn, Mia! / White to move. What would you play?', 'good filled'])
  assert.deepEqual(says({ round: again, move: 'd4', isIn: false }), ['Your move: d4 / Only your coach sees it for now.', 'good filled'])
  assert.deepEqual(says({ round: again, move: 'e4', sent: true, isIn: false }, {}, { placed: false }), ['Sent! / You can still change it.', 'good filled'])
})

test('a group: time’s up, one child after the other, and the answer', () => {
  const closed = (over: Partial<RoundPart>) => round({ open: false, sent: 5, of: 5, kinds: 3, ...over })
  const mine = { move: 'e4', sent: true }
  assert.deepEqual(says({ ...mine, round: closed({}) }), ['Time’s up! / You found 3 different moves.', 'good'])
  assert.deepEqual(says({ ...mine, round: closed({ kinds: 1 }) }), ['Time’s up! / You all found the same move!', 'good'])
  assert.deepEqual(says({ ...mine, round: closed({ kinds: 1, sent: 2 }) }), ['Time’s up! / 2 of you found the same move.', 'good'])
  assert.deepEqual(says({ ...mine, round: closed({ kinds: 1, sent: 1 }) }), ['Time’s up! / One of you found a move.', 'good'])
  assert.deepEqual(says({ round: closed({ kinds: 0, sent: 0 }) }), ['Time’s up! / No moves this time.', 'good'])
  // The coach plays on from there, or steps back to look at something: it's their board again.
  assert.deepEqual(says({ ...mine, round: closed({}) }, {}, {}, after(board, 'd4')), ['Watch the board. / Your coach has the pieces.', 'good'])
  assert.deepEqual(says({ ...mine, round: closed({}) }, {}, {}, stepTo(after(board, 'd4'), 0)), ['Watch the board. / Your coach has the pieces.', 'good'])

  const leo = { name: 'Leo', mine: false }
  const me = { name: 'Mia', mine: true }
  const up = (san: string, same: number) => closed({ up: { san, same } })
  assert.deepEqual(says({ ...mine, turn: leo, round: up('d4', 2) }), ['Leo’s move: d4 / 2 of you chose it.', 'good'])
  assert.deepEqual(says({ ...mine, turn: leo, round: up('d4', 1) }), ['Leo’s move: d4 / Listen in.', 'good'])
  assert.deepEqual(says({ ...mine, turn: leo, round: up('e4', 2) }), ['Leo’s move: e4 / The same as yours!', 'good'])
  assert.deepEqual(says({ ...mine, turn: leo, round: closed({}) }), ['Leo is at the board. / Listen in.', 'good'])
  assert.deepEqual(says({ ...mine, turn: me, round: up('e4', 1) }, {}, {}, after(board, 'e4')), ['Mia, you’re at the board! / Tell us why you like e4.', 'good filled'])
  assert.deepEqual(says({ turn: me, round: closed({}) }), ['Mia, you’re at the board! / Show us an idea.', 'good filled'])

  const shown = closed({ answer: 'e4' })
  assert.deepEqual(says({ ...mine, round: shown }, {}, {}, after(board, 'e4')), ['You found it! / The answer is e4.', 'good filled star'])
  assert.deepEqual(says({ move: 'd4', sent: true, round: shown }, {}, {}, after(board, 'e4')), ['The answer is e4. / Can you see why?', 'good'])
  assert.deepEqual(says({ round: shown }, {}, {}, after(board, 'e4')), ['The answer is e4. / Can you see why?', 'good'])
  // Then the pieces to someone: no longer about their move.
  assert.deepEqual(says({ ...mine, turn: me, round: shown }, {}, {}, after(board, 'e4')), ['Mia, you’re at the board! / Black to move.', 'good filled'])
  // And on the next position nothing of it is left.
  const next = newBoard('next', START, 'w')
  assert.equal(roundOn(group({ round: shown }), next), null)
  assert.deepEqual(says({ ...mine, round: shown }, {}, { fresh: true }, next), ['New position! / Your coach has the pieces.', 'good'])
  assert.deepEqual(says({ ...mine, turn: leo, round: closed({}) }, {}, {}, next), ['Leo is at the board. / Listen in.', 'good'])
})

test('a group: trouble. With a question open that stays, and the second line says what’s wrong', () => {
  const open = round()
  assert.deepEqual(says({}, { phase: 'reconnecting' }), ['Your internet dropped. / Trying again…', 'wait'])
  assert.deepEqual(says({}, { phase: 'quiet' }), ['Your coach is reconnecting. / Hang on, and stay on this page.', 'wait'])
  assert.deepEqual(says({}, { phase: 'idle' }), [`${NOBODY.text} / ${NOBODY.more}`, 'over'])
  assert.deepEqual(says({ round: open }, { phase: 'reconnecting' }), ['Your turn, Mia! / Internet dropped. Your move goes when it’s back.', 'wait filled'])
  assert.deepEqual(says({ round: open, move: 'e4', isIn: false }, { phase: 'reconnecting' }), ['Your move: e4 / Internet dropped. Your move goes when it’s back.', 'wait filled'])
  assert.deepEqual(says({ round: open, move: 'e4', isIn: false, sent: true }, { phase: 'reconnecting' }), ['On its way… / Internet dropped. Your move goes when it’s back.', 'wait filled'])
  assert.deepEqual(says({ round: open, move: 'e4', sent: true }, { phase: 'reconnecting' }), ['Sent! / Your internet dropped, but your move is in.', 'wait filled'].map((s, i) => (i ? s : s.replace('Sent!', 'Sent! 0 of 5 are in.'))))
  assert.deepEqual(says({ round: open }, { phase: 'quiet' }), ['Your turn, Mia! / Your coach is reconnecting. Stay on this page.', 'wait filled'])
  assert.deepEqual(says({ round: open }, { phase: 'quiet', coachAway: true }), ['Your turn, Mia! / Your coach is looking at Zoom. Keep going.', 'good filled'])
  assert.deepEqual(says({ round: open }, { phase: 'reconnecting' }, { back: true }), ['Your turn, Mia! / One moment…', 'wait filled'])
  // Nobody there any more: no question either.
  assert.deepEqual(says({ round: open }, { closed: true }), [`${NOBODY.text} / ${NOBODY.more}`, 'over'])
  // The end comes first, whatever else: a page left open hangs up some day.
  for (const view of [{}, { closed: true }]) {
    assert.deepEqual(says({ round: open }, { phase: 'ended', ...view }), ['Lesson over. Nice work, Mia! / You can close this page.', 'over'])
    assert.deepEqual(says({ who: null }, { phase: 'ended', ...view }), ['Lesson over. Nice work! / You can close this page.', 'over'])
  }
})

test('a group: someone without a row, and the coach’s own look', () => {
  assert.deepEqual(says({ full: true }), ['The group is full. / You can watch.', 'good'])
  assert.deepEqual(says({ full: true, round: round() }), ['The group is full. / You can watch.', 'good'])
  assert.deepEqual(says({ who: null, round: round() }), ['Everyone is choosing a move. / Type a name to try it yourself.', 'good'])
  assert.deepEqual(says({ who: null }), ['Watch the board. / Your coach has the pieces.', 'good'])
  assert.deepEqual(says({ who: null, turn: { name: 'Leo', mine: false }, round: round({ open: false, up: { san: 'e4', same: 1 } }) }), ['Leo’s move: e4 / Listen in.', 'good'])
})

test('a reason that was tapped and a child’s own words go as one, and come apart again', () => {
  assert.equal(joinWhy(null, ''), '')
  assert.equal(joinWhy(REASONS[0], ''), 'It wins something')
  assert.equal(joinWhy(null, '  it wins a pawn '), 'it wins a pawn')
  assert.equal(joinWhy(REASONS[0], 'the queen'), 'It wins something: the queen')
  for (const reason of [null, ...REASONS]) {
    for (const words of ['', 'the queen', 'a: b', 'because']) assert.deepEqual(splitWhy(joinWhy(reason, words)), { reason, words })
    // The longest there can be still fits in what's sent.
    assert.ok(joinWhy(reason, 'x'.repeat(MAX_WORDS)).length <= MAX_WHY)
  }
  // Words that only begin like a reason are a child's own.
  assert.deepEqual(splitWhy('It defends everything'), { reason: null, words: 'It defends everything' })
})
