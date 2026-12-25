import assert from 'node:assert/strict'
import { test } from 'node:test'
import { marksAt, movesOf, newBoard, playMove, stepTo, type LiveBoard } from '../src/lib/live/board.ts'
import { MAX_CHILDREN, again, ask, call, canAsk, carryOver, cleanName, cleanWhy, countIn, facing, isName, moveOn, newGroup, nextStep, reveal, seatOf, sit, stop, take, tell, type Answer, type Group, type Said } from '../src/lib/live/group.ts'
import { groupEars } from '../src/lib/live/coachWords.ts'
import type { GuestSave } from '../src/lib/live/guest.ts'
import { parse, parseClaim, parseGroup, type HelloMsg, type Msg } from '../src/lib/live/protocol.ts'
import { Coach, STEP, Student, World, arrow, dice, drawing, position, randomMarks, randomMove, randomSquare } from './world.ts'

// ---------- By themselves: the rules ----------

const seats = (...names: string[]) => new Set(names.map(seatOf))
const NOBODY: ReadonlySet<string> = new Set()
const group = (...names: string[]) => names.reduce((g, name) => sit(g, name, null, NOBODY).group, newGroup('lesson'))
const names = (g: Pick<Group, 'children'>) => g.children.map((c) => c.name)
/** What a child's page says: a move for the question that's up. */
const answer = (g: Group, name: string, san: string, more: Partial<Said> = {}): Group => {
  const round = g.round?.id ?? 0
  const k = (g.round?.answers[seatOf(name)]?.k ?? 0) + 1
  return take(g, seatOf(name), { round, k, moves: [san], sent: g.round?.go ?? 0, why: '', ...more }) ?? g
}
const does = <T>(x: T | null): T => {
  assert(x !== null, 'that could be done')
  return x
}

test('a name: cleaned, and the same one however it’s written', () => {
  for (const [typed, name] of [
    ['  Mia ', 'Mia'],
    ['Zoë   B.', 'Zoë B.'],
    ['Mia 🦄✨', 'Mia'],
    ['Mia + Leo', 'Mia + Leo'],
    // (Some of these leave something behind that doesn't show.)
    ['Mia ❤️', 'Mia'],
    ['⭐️Mia⚽️', 'Mia'],
    ['Mi\u200da', 'Mia'],
    ['\u3164', ''],
    ['Mary-Jane O’Neil', 'Mary-Jane O’Neil'],
    ['<b>Mia</b>', 'b Mia b'],
    ['小明', '小明'],
    ['-Mia-', 'Mia-'],
    ['Alexandriana Victoria Rose', 'Alexandriana Victori'],
    ['Alexandriana Vict or', 'Alexandriana Vict or'],
    ['', ''],
    ['...', ''],
    ['🦄', ''],
  ]) {
    assert.equal(cleanName(typed), name, typed)
    assert.equal(cleanName(name), name, 'cleaned once is cleaned for good')
    assert.equal(isName(name), name !== '')
  }
  const roll = dice(3)
  for (let i = 0; i < 3000; i++) {
    const typed = String.fromCodePoint(...Array.from({ length: roll.below(30) }, () => roll.pick([roll.below(128), roll.below(0x700), roll.below(0xd800), 0x1f600 + roll.below(80), 32, 65 + roll.below(26), 0x34f, 0x200b + roll.below(5), 0xfe00 + roll.below(16), 0x300 + roll.below(16)])))
    const name = cleanName(typed)
    assert(name === '' || isName(name), JSON.stringify(typed))
    assert.equal(cleanName(name), name)
  }
  for (const [a, b] of [
    ['Mia', 'mia'],
    ['Zoë', 'zoe'],
    ['Zoe\u0308', 'Zoë'],
    ['Mia B.', 'mia b'],
    ['Mia+Leo', 'Mia + Leo'],
    ['JOSÉ', 'jose'],
  ])
    assert.equal(seatOf(a), seatOf(b), `${a} is ${b}`)
  for (const [a, b] of [
    ['Mia', 'Mia B'],
    ['Leo', 'Lea'],
    ['小明', '小红'],
  ])
    assert.notEqual(seatOf(a), seatOf(b), `${a} isn’t ${b}`)
  assert.equal(cleanWhy('  its\nmate\u202e next\u0007 '), 'its mate  next')
  assert.equal([...cleanWhy('é'.repeat(300))].length, 120)
})

test('a row for every child, in the order they came in', () => {
  let g = group('Mia', 'Leo', 'Zoe')
  assert.deepEqual(names(g), ['Mia', 'Leo', 'Zoe'])
  // Said again: nothing changes. Back again under another spelling: the row takes that one.
  assert.equal(sit(g, 'Leo', seatOf('Leo'), NOBODY).group, g)
  g = sit(g, 'LEO', null, NOBODY).group
  assert.deepEqual(names(g), ['Mia', 'LEO', 'Zoe'])
  // “Not Leo?”: everything that was the old name’s is the new one’s.
  g = does(ask(g, position(0), 5, seats('Mia'))).group
  g = answer(g, 'Leo', 'd3', { why: 'to see' })
  g = does(stop(g, position(0))).group
  g = does(call(g, position(0), seatOf('Leo'))).group
  g = sit(g, 'Lea', seatOf('Leo'), NOBODY).group
  assert.deepEqual(names(g), ['Mia', 'Lea', 'Zoe'])
  assert.deepEqual([g.turn, g.round?.up, g.round?.called, Object.keys(g.round?.answers ?? {})], [seatOf('Lea'), seatOf('Lea'), [seatOf('Lea')], [seatOf('Lea')]])
  // The name of a child who is there already: one row for the two pages, and the other one goes.
  g = sit(g, 'mia', seatOf('Lea'), NOBODY).group
  assert.deepEqual(names(g), ['mia', 'Zoe'])
  assert.deepEqual([g.turn, g.round?.up, g.round?.called, g.round?.answers], [seatOf('Mia'), null, [], {}])
  // A row nobody has any more isn't renamed for whoever says it was theirs.
  assert.deepEqual(names(sit(g, 'Ben', seatOf('Lea'), NOBODY).group), ['mia', 'Zoe', 'Ben'])
})

test('a ninth child waits for a row that nobody needs', () => {
  const eight = ['Mia', 'Leo', 'Zoe', 'Ben', 'Ava', 'Sam', 'Ida', 'Tom']
  const all = seats(...eight)
  let g = group(...eight)
  assert.equal(g.children.length, MAX_CHILDREN)
  assert.equal(sit(g, 'Kim', null, all).seat, null)
  assert.equal(tell(g, all).full, true)
  // Ben has gone.
  const gone = seats(...eight.filter((n) => n !== 'Ben'))
  assert.equal(tell(g, gone).full, false)
  const later = sit(g, 'Kim', null, gone)
  assert.equal(later.seat, seatOf('Kim'))
  assert.deepEqual(names(later.group), ['Mia', 'Leo', 'Zoe', 'Kim', 'Ava', 'Sam', 'Ida', 'Tom'])
  // Not while Ben has a move in the question, or has the pieces.
  g = answer(does(ask(g, position(0), 5, all)).group, 'Ben', 'd3')
  assert.equal(sit(g, 'Kim', null, gone).seat, null)
  g = does(call({ ...g, round: null }, position(0), seatOf('Ben'))).group
  assert.equal(sit(g, 'Kim', null, gone).seat, null)
  // A row without a name goes first.
  g = { ...g, turn: null, children: g.children.map((c) => (c.name === 'Ida' ? { ...c, name: '' } : c)) }
  assert.deepEqual(names(sit(g, 'Kim', null, NOBODY).group), ['Mia', 'Leo', 'Zoe', 'Ben', 'Ava', 'Sam', 'Kim', 'Tom'])
  // One who’s in the group already always has theirs.
  assert.equal(sit(g, 'Tom', null, all).seat, seatOf('Tom'))
})

const line = (board: LiveBoard, ...sans: string[]) => sans.reduce((b, san) => does(playMove(b, san)), board)

test('a question is asked on the board as it stands: moves to come are gone from it', () => {
  const g = group('Mia', 'Leo')
  const here = seats('Mia')
  let board = line(position(3), 'e4', 'e5', 'Nf3')
  board = { ...board, marks: { coach: { 0: drawing(arrow('e2', 'e4')), 3: drawing(arrow('g1', 'f3')) }, student: { 0: drawing(arrow('d2', 'd4')), 1: drawing(arrow('g8', 'f6')) } } }
  const asked = does(ask(g, stepTo(board, 1), 100, here))
  assert.deepEqual(asked.board.sans, ['e4'])
  assert.deepEqual(Object.keys(asked.board.marks.coach), ['0'])
  assert.deepEqual(asked.board.marks.student, {}, 'what a child has drawn is no hint for the others')
  assert.equal(asked.group.round?.base, asked.board)
  assert.deepEqual([asked.group.round?.id, asked.group.round?.go, asked.group.round?.open], [100, 1, true])
  // Not twice, not with nobody there, not where no move can be played.
  assert.equal(ask(asked.group, asked.board, 101, here), null)
  assert.equal(ask(g, board, 100, NOBODY), null)
  assert.equal(ask(g, board, 100, seats('Kim')), null)
  const bad = [line(position(0), 'Qxf7'), newBoard('stale', '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1'), newBoard('oneking', '8/8/8/8/8/8/8/K7 w - - 0 1')]
  for (const b of bad) {
    assert.equal(canAsk(b), false, b.start)
    assert.equal(ask(g, b, 100, here), null, b.start)
  }
  // Whatever the clock does, no two questions have the same number.
  const next = does(ask(does(stop(asked.group, asked.board)).group, asked.board, 7, here))
  assert.equal(next.group.round?.id, 101)
})

test('round the group: what’s on a child’s board counts, sent or not', () => {
  const start = position(0)
  let g = does(ask(group('Mia', 'Leo', 'Zoe', 'Ben'), start, 5, seats('Mia', 'Leo'))).group
  const all = seats('Mia', 'Leo', 'Zoe', 'Ben')
  g = answer(g, 'Mia', 'Qxf7#', { why: 'mate' })
  g = answer(g, 'Leo', 'd3')
  g = answer(g, 'Zoe', 'Qxf7+', { sent: 0 })
  assert.deepEqual(countIn(g, all), { sent: 2, of: 4 })
  // Ben has gone: nobody waits for that. Leo has gone, but has a move.
  assert.deepEqual(countIn(g, seats('Mia', 'Zoe')), { sent: 2, of: 3 })
  // Zoe goes too, with a move that was never sent: nobody waits for that either.
  assert.deepEqual(countIn(g, seats('Mia')), { sent: 2, of: 2 })
  // Nothing on the board, no way to call anyone, while it's open.
  assert.equal(call(g, start, seatOf('Mia')), null)
  assert.equal(reveal(g, start, 'Qxf7#'), null)
  assert.equal(again(g, start), null)
  g = does(stop(g, start)).group
  assert.equal(stop(g, start), null)
  assert.deepEqual(countIn(g, all), { sent: 3, of: 4 })

  let up = does(call(g, start, seatOf('Leo')))
  assert.deepEqual([up.board.sans, up.group.turn, up.group.round?.up], [['d3'], seatOf('Leo'), seatOf('Leo')])
  assert.equal(call(up.group, up.board, seatOf('Leo')), null)
  // Leo plays on while explaining; the next child starts from the question again.
  up = does(call(up.group, line(up.board, 'd6', 'Bg5'), seatOf('Zoe')))
  assert.deepEqual(up.board.sans, ['Qxf7#'], 'as the board writes it')
  // A child without a move gets the position and the pieces.
  up = does(call(up.group, up.board, seatOf('Ben')))
  assert.deepEqual([up.board, up.group.turn, up.group.round?.up], [start, seatOf('Ben'), null])
  // The pieces back.
  up = does(call(up.group, line(up.board, 'a3'), null))
  assert.deepEqual([up.board, up.group.turn, up.group.round?.up], [start, null, null])
  assert.deepEqual(up.group.round?.called, [seatOf('Leo'), seatOf('Zoe'), seatOf('Ben')])
  // The answer: the pieces are the coach’s, and from now on a tap on a name only hands them over.
  up = does(reveal(up.group, line(up.board, 'a3'), 'Qxf7'))
  assert.deepEqual([up.board.sans, up.group.turn, up.group.round?.answer], [['Qxf7#'], null, 'Qxf7#'])
  const after = does(call(up.group, up.board, seatOf('Mia')))
  assert.equal(after.board, up.board)
  assert.equal(after.group.turn, seatOf('Mia'))
  assert.equal(again(after.group, after.board), null)
  // A move the rules refuse there isn’t an answer.
  assert.equal(reveal(up.group, up.board, 'Ke3'), null)
})

test('asked again: every move is still there, one that came too late as well', () => {
  const start = position(0)
  let g = does(ask(group('Mia', 'Leo'), start, 5, seats('Mia'))).group
  g = answer(answer(g, 'Mia', 'Qxf7'), 'Leo', 'd3')
  g = does(stop(g, start)).group
  const up = does(call(g, start, seatOf('Leo')))
  // Leo changed it on a line that was down; the first one is on everyone's board by now.
  g = answer(up.group, 'Leo', 'Bxf7', { why: 'check' })
  const leo = () => g.round?.answers[seatOf('Leo')]
  assert.deepEqual([leo()?.moves, leo()?.late, leo()?.why], [['d3'], ['Bxf7+'], 'check'])
  // Mia hasn’t been called: hers still counts.
  g = answer(g, 'Mia', 'Nh3')
  assert.deepEqual(g.round?.answers[seatOf('Mia')].moves, ['Nh3'])
  const asked = does(again(g, up.board))
  g = asked.group
  assert.equal(asked.board, g.round?.base)
  assert.deepEqual([g.turn, g.round?.go, g.round?.open, g.round?.called, g.round?.up, g.round?.id], [null, 2, true, [], null, 5])
  assert.deepEqual([leo()?.moves, leo()?.late], [['Bxf7+'], undefined])
  // Nobody has sent anything this time round, until they say so.
  assert.deepEqual(countIn(g, seats('Mia', 'Leo')), { sent: 0, of: 2 })
  g = answer(g, 'Leo', 'Bxf7')
  assert.deepEqual(countIn(g, seats('Mia', 'Leo')), { sent: 1, of: 2 })
})

test('an answer: only for this question, only when it’s newer, only what can be played', () => {
  const start = position(0)
  const g = answer(does(ask(group('Mia'), start, 5, seats('Mia'))).group, 'Mia', 'd3', { k: 10 })
  const say = (more: Partial<Said>) => take(g, seatOf('Mia'), { round: 5, k: 11, moves: ['Nh3'], sent: 0, why: '', ...more })
  assert(say({}))
  assert.equal(say({ round: 4 }), null)
  assert.equal(say({ k: 10 }), null)
  assert.equal(say({ k: 9 }), null)
  // It’s in, so the page stops saying it; but there’s no move.
  const none = does(say({ moves: ['Ke4'] }))
  assert.deepEqual(none.round?.answers[seatOf('Mia')].moves, [])
  assert.deepEqual(countIn(none, NOBODY), { sent: 0, of: 0 })
  assert.equal(take(group('Mia'), seatOf('Mia'), { round: 0, k: 1, moves: ['d3'], sent: 0, why: '' }), null)
  // A message that comes late, from a page whose child has another row by now.
  assert.equal(take(g, seatOf('Leo'), { round: 5, k: 11, moves: ['Nh3'], sent: 0, why: '' }), null)
})

test('the next step, in every state, and a different child first with every question', () => {
  const start = position(0)
  const here = seats('Mia', 'Leo', 'Zoe')
  let g = group('Mia', 'Leo', 'Zoe')
  let board = start
  assert.deepEqual(nextStep(g, board, 'Qxf7#'), { do: 'ask' })
  const firsts: string[] = []
  for (let question = 0; question < 4; question++) {
    ;({ group: g, board } = does(ask(g, start, 5, here)))
    assert.deepEqual(nextStep(g, board, 'Qxf7#'), { do: 'stop' })
    g = answer(answer(answer(g, 'Mia', 'd3'), 'Leo', 'Qxf7'), 'Zoe', 'Nh3')
    ;({ group: g, board } = does(stop(g, board)))
    const order: string[] = []
    for (;;) {
      const step = nextStep(g, board, 'Qxf7#')
      if (step.do !== 'call') {
        assert.deepEqual(step, { do: 'reveal' })
        break
      }
      ;({ group: g, board } = does(call(g, board, step.seat)))
      order.push(names(g)[g.children.findIndex((c) => c.seat === step.seat)])
      assert(order.length <= 3)
    }
    assert.equal(new Set(order).size, 3)
    firsts.push(order[0])
    // Without a recorded answer there, or one that can’t be played: another question.
    assert.deepEqual(nextStep(g, board, null), { do: 'ask' })
    assert.deepEqual(nextStep(g, board, 'Ke4'), { do: 'ask' })
    ;({ group: g, board } = does(reveal(g, board, 'Qxf7#')))
    assert.deepEqual(nextStep(g, board, 'Qxf7#'), { do: 'ask' })
  }
  assert.deepEqual(firsts, ['Mia', 'Leo', 'Zoe', 'Mia'])
  // Whoever was called by name isn’t called again; whoever has no move, or no name yet, is passed over.
  g = does(ask(g, start, 5, here)).group
  g = answer(answer(g, 'Mia', 'd3'), 'Zoe', 'Nh3')
  ;({ group: g, board } = does(stop(g, start)))
  g = { ...g, children: g.children.map((c) => (c.name === 'Zoe' ? { ...c, name: '' } : c)) }
  assert.deepEqual(nextStep(g, board, null), { do: 'call', seat: seatOf('Mia') })
  ;({ group: g, board } = does(call(g, board, seatOf('Mia'))))
  assert.deepEqual(nextStep(g, board, null), { do: 'ask' })
  assert.equal(call(g, board, seatOf('Zoe')), null, 'a name nobody knows can’t be called')
  // On another position: ask. Back on this one: where it was.
  const other = position(1)
  assert.deepEqual(nextStep(moveOn(g, board, other), other, null), { do: 'ask' })
})

test('another position ends the question, and coming back finds it again', () => {
  const start = position(0)
  let g = answer(does(ask(group('Mia', 'Leo'), start, 5, seats('Mia'))).group, 'Mia', 'd3')
  // The same position, shown afresh: that’s time up, and nothing else.
  assert.deepEqual(moveOn(g, start, { ...start }), { ...g, round: g.round && { ...g.round, open: false } })
  g = moveOn(g, start, position(1))
  assert.deepEqual([g.turn, g.round?.open, g.round?.up], [null, false, null])
  assert.equal(again(g, position(1)), null)
  assert.equal(reveal(g, position(1), 'Rd8#'), null)
  // There, a name only gets the pieces.
  const there = does(call(g, position(1), seatOf('Mia')))
  assert.equal(there.board.id, position(1).id)
  assert.equal(there.group.round?.up, null)
  g = moveOn(there.group, position(1), start)
  assert.equal(g.turn, null)
  assert.deepEqual(does(call(g, start, seatOf('Mia'))).board.sans, ['d3'])
})

test('“The group plays Black instead” holds all the way round the question', () => {
  const start = position(0)
  let g = does(ask(group('Mia', 'Leo'), start, 5, seats('Mia', 'Leo'))).group
  g = answer(answer(g, 'Mia', 'd3'), 'Leo', 'Nh3')
  g = does(stop(g, start)).group
  let up = does(call(g, start, seatOf('Mia')))
  const turned = { ...up.board, side: 'b' as const }
  up = does(call(facing(up.group, turned), turned, seatOf('Leo')))
  assert.equal(up.board.side, 'b')
  assert.equal(does(call(up.group, up.board, null)).board.side, 'b')
  assert.equal(does(reveal(up.group, up.board, 'Qxf7')).board.side, 'b')
  assert.equal(does(again(up.group, up.board)).board.side, 'b')
  // On another position it's that one's own business.
  assert.equal(facing(g, { ...position(1), side: 'b' }), g)
})

test('a child who came by the pieces some other way still gets to show their move', () => {
  const start = position(0)
  let g = does(ask(group('Mia', 'Leo'), start, 5, seats('Mia', 'Leo'))).group
  g = answer(answer(g, 'Mia', 'd3'), 'Leo', 'Nh3')
  g = does(stop(g, start)).group
  let up = does(call(g, start, seatOf('Mia')))
  // Mia's page says "Leo" now: one row for the two, with the pieces. The big button says "Leo's move", and does it.
  up = { ...up, group: sit(up.group, 'Leo', seatOf('Mia'), NOBODY).group }
  assert.equal(up.group.turn, seatOf('Leo'))
  assert.deepEqual(nextStep(up.group, up.board, null), { do: 'call', seat: seatOf('Leo') })
  up = does(call(up.group, up.board, seatOf('Leo')))
  assert.deepEqual([up.board.sans, up.group.round?.up, up.group.round?.called], [['Nh3'], seatOf('Leo'), [seatOf('Leo')]])
  assert.equal(call(up.group, up.board, seatOf('Leo')), null)
  assert.deepEqual(nextStep(up.group, up.board, null), { do: 'ask' })
})

test('what the others are told: never a word, a name or a move before its time', () => {
  const start = position(0)
  const here = seats('Mia', 'Leo', 'Zoe')
  let g = does(ask(group('Mia', 'Leo', 'Zoe', 'Ben'), start, 5, here)).group
  g = answer(g, 'Mia', 'Qxf7', { why: 'mate in one' })
  g = answer(g, 'Leo', 'Qxf7', { why: 'because', sent: 0 })
  g = answer(g, 'Zoe', 'd3')
  const part = () => {
    const p = tell(g, here)
    const { turn: _, ...rest } = p
    for (const name of [...names(g), 'mate in one', 'because']) assert(!JSON.stringify(rest).includes(name), name)
    return p
  }
  const k = Object.fromEntries(['Mia', 'Leo', 'Zoe'].map((n) => [seatOf(n), 1]))
  const at = { id: start.id, at: 0, moves: '' }
  assert.deepEqual(part().round, { id: 5, go: 1, at, open: true, in: k, sent: 2, of: 3, kinds: 0, up: null, answer: null })
  assert(!JSON.stringify(part()).includes('Qxf7'))
  g = does(stop(g, start)).group
  assert.deepEqual(part().round, { id: 5, go: 1, at, open: false, in: k, sent: 3, of: 3, kinds: 2, up: null, answer: null })
  assert.equal(part().turn, null)
  g = does(call(g, start, seatOf('Leo'))).group
  assert.deepEqual(part().turn, { seat: seatOf('Leo'), name: 'Leo' })
  assert.deepEqual(part().round?.up, { san: 'Qxf7#', same: 2 })
  assert.equal(part().round?.answer, null)
  g = does(reveal(g, start, 'Qxf7')).group
  assert.deepEqual([part().turn, part().round?.up, part().round?.answer], [null, null, 'Qxf7#'])
})

test('taken over by another device: from what everyone was told, and what it knew', () => {
  const start = position(0)
  const here = seats('Mia', 'Leo')
  let g = answer(answer(does(ask(group('Mia', 'Leo', 'Zoe'), start, 5, here)).group, 'Mia', 'd3'), 'Leo', 'Nh3')
  g = does(stop(g, start)).group
  const { group: up, board } = does(call(g, start, seatOf('Leo')))
  // One that knows nothing: the rows, Leo at the board, and Leo's move.
  const fresh = carryOver(tell(up, here), line(board, 'd6'), null)
  assert.deepEqual(names(fresh), ['', 'Leo', ''])
  assert.deepEqual([fresh.turn, fresh.round?.up, fresh.round?.called], [seatOf('Leo'), seatOf('Leo'), [seatOf('Leo')]])
  assert.deepEqual(fresh.round?.base, start)
  assert.deepEqual(fresh.round?.answers, { [seatOf('Leo')]: { k: 0, moves: ['Nh3'], sent: 0, why: '' } })
  // Leo's page says it again: the words are back.
  const said = does(take(fresh, seatOf('Leo'), { round: 5, k: 1, moves: ['Nh3'], sent: 1, why: 'a knight' }))
  assert.equal(said.round?.answers[seatOf('Leo')].why, 'a knight')
  // One that had the lesson before: whatever it knew of this question.
  const knew = carryOver(tell(up, here), board, g)
  assert.deepEqual(names(knew), ['Mia', 'Leo', 'Zoe'])
  assert.deepEqual(knew.round?.answers[seatOf('Mia')].moves, ['d3'])
  // Asked again meanwhile: who was called before doesn’t count.
  const twice = does(again(up, board))
  assert.deepEqual(carryOver(tell(twice.group, here), twice.board, up).round?.called, [])
  // A row that has gone meanwhile (another name) doesn't come back.
  assert.deepEqual(names(carryOver({ ...tell(up, here), seats: [seatOf('Leo'), seatOf('Kim')] }, board, g)), ['Leo', ''])
  // A new lesson has nothing of the old one’s but the names its codes stand for.
  const other = carryOver({ ...tell(up, here), lesson: 'other', seats: [seatOf('Mia')], turn: null, round: null }, board, g)
  assert.deepEqual([names(other), other.round, other.lesson], [['Mia'], null, 'other'])
  // The coach had gone on to another position: that question is over.
  assert.equal(carryOver(tell(moveOn(up, board, position(1)), here), position(1), null).round, null)
  // Its first message can be read like any other, and it can call nobody it can’t name.
  assert(parseGroup(JSON.parse(JSON.stringify(fresh))))
  assert.equal(call(fresh, board, seatOf('Mia')), null)
})

// ---------- What's said ----------

const at = { id: position(0).id, at: 0, moves: '' }
const MIA = seatOf('Mia')
const hello = (child?: unknown, v = 2) => ({ v, t: 'hello', me: 's1', own: false, n: 1, epoch: 1, host: 'h1', over: [], seq: 1, calling: false, away: false, pick: null, oops: null, ...(child !== undefined && { child }) })
const child = { lesson: 'x1', name: 'Mia', answer: { round: 5, k: 7, moves: ['d3'], sent: 1, why: 'its mate next' } }
const round = { id: 5, go: 1, at, open: false, in: { [MIA]: 7 }, sent: 1, of: 1, kinds: 1, up: { san: 'd3', same: 1 }, answer: 'Qxf7#' }
const part = { lesson: 'x1', seats: [MIA], full: false, turn: { seat: MIA, name: 'Mia' }, round }
const state = (more: object = { group: part }, v = 2) => ({ v, t: 'state', epoch: 1, host: 'h1', over: [], seq: 1, board: position(0), look: {}, acks: {}, ended: false, n: 1, hears: ['s1'], away: false, met: true, ...more })
const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x))

test('a group’s messages arrive as they were sent, and everyone else’s have nothing new in them', () => {
  for (const m of [hello(child), hello({ ...child, answer: null }), state(), state({ group: { ...part, turn: null, round: null } }), state({ group: { ...part, round: { ...round, up: null, answer: null } } }), { v: 2, t: 'have', me: 's1', own: false, ago: 5, state: state() }]) assert.deepEqual(parse(copy(m)), copy(m))
  // Older than groups: what’s new in it is left out, and nothing is put in.
  assert.deepEqual(parse(copy(hello(child, 1))), copy(hello(undefined, 1)))
  assert.deepEqual(parse(copy(state({ group: part }, 1))), copy(state({}, 1)))
  // Newer than this: load again.
  for (const m of [hello(child, 3), state({ group: part }, 3)]) assert.deepEqual(parse(copy(m)), { t: 'newer' })
})

test('nonsense in anything a group says is as if it never came', () => {
  const long = 'x'.repeat(50)
  const without = <T extends object>(x: T, k: keyof T) => Object.fromEntries(Object.entries(x).filter(([key]) => key !== k))
  const bad: unknown[] = [
    hello(),
    hello(null),
    hello('Mia'),
    hello([]),
    hello({ ...child, lesson: 'a b' }),
    hello(without(child, 'lesson')),
    hello(without(child, 'answer')),
    ...['', ' Mia', 'Mia ', long, '<b>', 'a\nb', '.', 7, null, 'Mia\u202e'].map((name) => hello({ ...child, name })),
    ...[
      7,
      'd3',
      [],
      { ...child.answer, round: -1 },
      { ...child.answer, round: 1e300 },
      { ...child.answer, k: 1.5 },
      { ...child.answer, k: 1e15 },
      { ...child.answer, k: '7' },
      { ...child.answer, sent: true },
      { ...child.answer, moves: [] },
      { ...child.answer, moves: 'd3' },
      { ...child.answer, moves: ['d3', 'd4', 'e4', 'e3'] },
      { ...child.answer, moves: ['<b>'] },
      { ...child.answer, moves: [null] },
      { ...child.answer, why: null },
      without(child.answer, 'why'),
    ].map((a) => hello({ ...child, answer: a })),
    state({}),
    ...[
      null,
      7,
      [],
      { ...part, lesson: '' },
      { ...part, seats: 'x' },
      { ...part, seats: ['a b'] },
      { ...part, seats: ['constructor'] },
      { ...part, seats: Array.from({ length: 9 }, (_, i) => `s${i}`) },
      { ...part, turn: 'Mia' },
      without(part, 'turn'),
      { ...part, turn: { seat: MIA, name: '' } },
      { ...part, turn: { seat: 'constructor', name: 'Mia' } },
      { ...part, turn: { name: 'Mia' } },
      without(part, 'round'),
      { ...part, round: 7 },
      ...[
        { id: 1e300 },
        { go: null },
        { at: null },
        { at: { ...at, id: '' } },
        { at: { ...at, at: -1 } },
        { at: { ...at, moves: 7 } },
        { in: [] },
        { in: { [MIA]: 'x' } },
        { in: { 'a b': 1 } },
        { in: { constructor: 1 } },
        { in: Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`s${i}`, 1])) },
        { sent: -1 },
        { of: '3' },
        { kinds: undefined },
        { up: 'd3' },
        { up: { san: 'd3' } },
        { up: { san: '<b>', same: 1 } },
        { answer: '<b>' },
        { answer: undefined },
      ].map((more) => ({ ...part, round: { ...round, ...more } })),
    ].map((g) => state({ group: g })),
    { v: 2, t: 'who', host: 'h1', epoch: 1 },
    { v: 2, t: 'acts', me: 's1', own: false, list: [] },
    { v: 2, t: 'have', me: 's1', own: false, ago: 5, state: state({ group: part }, 1) },
    { v: 2, t: 'have', me: 's1', own: false, ago: 5, state: state({ group: 7 }) },
  ]
  for (const m of bad) assert.equal(parse(copy(m)), null, JSON.stringify(m))
  // Too long, or with something odd in it, but good enough: made fit to be shown.
  const wordy = parse(copy(hello({ ...child, answer: { ...child.answer, why: `a\u202eb${'c'.repeat(5000)}` } }))) as HelloMsg
  assert.equal(wordy.child?.answer?.why.length, 120)
  assert(wordy.child?.answer?.why.startsWith('a bccc'))

  // The coach's own copy, from an app that wrote something else.
  let g = answer(does(ask(group('Mia', 'Leo'), position(0), 5, seats('Mia'))).group, 'Mia', 'd3', { why: 'why not' })
  g = does(call(does(stop(g, position(0))).group, position(0), MIA)).group
  assert.deepEqual(parseGroup(copy(g)), copy(g))
  // With a move that was put aside too.
  const aside = answer(g, 'Mia', 'Nh3')
  assert.deepEqual(aside.round?.answers[MIA].late, ['Nh3'])
  assert.deepEqual(parseGroup(copy(aside)), copy(aside))
  const kept = copy(g) as unknown as Record<string, unknown> & { round: Record<string, unknown> }
  for (const m of [null, 7, { ...kept, lesson: 7 }, { ...kept, children: [{ seat: 'x', name: '<b>' }] }, { ...kept, children: null }, { ...kept, turn: 7 }, { ...kept, round: undefined }, { ...kept, round: 7 }, ...['base', 'answers', 'called', 'up', 'answer', 'first', 'id', 'go'].map((k) => ({ ...kept, round: { ...kept.round, [k]: 'a b' } }))])
    assert.equal(parseGroup(m === null ? null : copy(m)), null, JSON.stringify(m))
})

// ---------- Whole lessons ----------

const FIVE = ['Mia', 'Leo', 'Zoe', 'Ben', 'Ava']

/** Everyone has the coach's board and the same word on the group, and nothing is on its way any more. */
function together(coach: Coach, ...pages: Student[]) {
  assert.equal(coach.view.phase, 'live')
  const told = pages[0].guest.save()?.state
  for (const p of pages) {
    const { view } = p
    assert.equal(view.phase, 'live', p.name)
    assert.deepEqual(view.board, coach.view.board, `${p.name} has the coach’s board`)
    assert.equal(view.sending, false, `${p.name} waits for nothing`)
    assert.deepEqual(p.guest.save()?.state.group, told?.group, `${p.name} knows what the others know`)
  }
}

function page(world: World, name: string, own = false) {
  const p = new Student(world, name, own)
  p.connect()
  return p
}

/** Live with a group, everyone in under their own name. */
function lesson(children = FIVE, seed = 1) {
  const world = new World(seed)
  const coach = new Coach(world, 'coach')
  coach.connect()
  coach.goLive(position(0), 'lesson1')
  const pages = children.map((name) => page(world, name))
  world.run(2500)
  // One after the other: that's the order of the rows.
  for (const p of pages) {
    assert(p.guest.enter(p.name), p.name)
    world.run(100)
  }
  world.run(1500)
  assert(coach.host)
  const g = () => {
    const { group: seen } = coach.view
    assert(seen)
    return seen
  }
  /** A child as the coach sees them. */
  const row = (name: string) => {
    const c = g().children.find((x) => x.name === name)
    assert(c, `${name} has a row`)
    return c
  }
  const said = (name: string) => g().round?.answers[seatOf(name)]
  return { world, coach, host: coach.host, pages, g, row, said }
}
/** The page's side of the group. */
const my = (p: Student) => {
  assert(p.view.group)
  return p.view.group
}

test('a lesson with five children, from start to end', () => {
  const world = new World(1)
  const coach = new Coach(world, 'coach')
  coach.connect()
  const host = coach.goLive(position(0), 'lesson1')
  world.run(3000)
  assert.deepEqual([host.view().student, host.view().group?.children, host.ask()], ['none', [], false])
  const pages = FIVE.map((name) => page(world, name))
  const [mia, leo, zoe, ben, ava] = pages
  world.run(1000)
  const g = () => {
    const seen = host.view().group
    assert(seen)
    return seen
  }
  // At the door: they see the board already, and the coach sees that someone is there.
  assert.deepEqual([g().joining, g().children.length, host.view().student], [5, 0, 'here'])
  assert.deepEqual([my(mia).who, my(mia).seats, my(mia).own], [null, [], null])
  assert.deepEqual(mia.board, host.view().board)
  assert.equal(host.ask(), false, 'nobody has said who they are yet')
  assert.equal(mia.guest.enter('  ... '), false)
  assert.equal(mia.guest.play('d3'), false)
  for (const p of pages) {
    assert(p.guest.enter(p.name))
    world.run(100)
  }
  world.run(1000)
  assert.deepEqual([g().joining, names(g()), g().children.map((c) => c.light)], [0, FIVE, FIVE.map(() => 'here')])
  assert.equal(my(ava).seats.length, 5)
  together(coach, ...pages)

  // The coach plays and draws, and hands Leo the pieces.
  host.play('d3')
  world.run(200)
  assert.equal(mia.guest.play('d6'), false, 'only for watching')
  assert(host.call(seatOf('Leo')))
  world.run(200)
  assert.deepEqual([my(leo).turn, my(mia).turn], [{ name: 'Leo', mine: true }, { name: 'Leo', mine: false }])
  assert(leo.guest.play('d6'))
  assert(leo.guest.marks(drawing(arrow('c8', 'g4'))))
  assert.equal(mia.guest.play('h6'), false)
  world.run(700)
  leo.guest.pick('g8')
  world.run(700)
  assert.deepEqual(mia.board.sans, ['d3', 'd6'])
  assert.equal(marksAt(mia.board, 'student').arrows.length, 1)
  assert.equal(host.view().studentPick, 'g8')
  // Leo plays another move in place of a line: the coach can take it back, and reads whose it was.
  host.step(1)
  world.run(200)
  assert(leo.guest.play('Nf6'))
  world.run(200)
  assert.deepEqual(host.view().undo, { by: 'student', label: '1...Nf6', name: 'Leo' })
  assert(host.call(null))
  world.run(200)
  assert.equal(leo.guest.play('a6'), false)
  assert.equal(host.view().studentPick, null)

  // The question.
  host.show(position(0))
  assert(host.ask())
  assert.equal(host.ask(), false)
  world.run(300)
  for (const p of pages) assert.equal(my(p).round?.open, true)
  assert(mia.guest.answer('Qxf7#'))
  world.run(1000)
  assert.deepEqual([my(mia).move, my(mia).sent, my(mia).isIn, my(mia).own?.sans, mia.board.sans], ['Qxf7#', false, true, ['Qxf7#'], []])
  assert.deepEqual([g().sent, g().of], [0, 5], 'on Mia’s board, not sent yet')
  assert(mia.guest.done())
  mia.guest.why('It makes a threat')
  leo.guest.answer('d3')
  leo.guest.why('its mate next')
  leo.guest.done()
  zoe.guest.answer('Nh3')
  zoe.guest.answer('Qxf7')
  world.run(1000)
  assert.deepEqual([g().sent, g().of], [2, 5])
  assert.deepEqual([my(ben).round?.sent, my(ben).round?.of], [2, 5])
  assert.deepEqual(
    FIVE.map((name) => g().round?.answers[seatOf(name)]).map((a) => a && [a.moves[0], a.why, a.sent]),
    [['Qxf7#', 'It makes a threat', 1], ['d3', 'its mate next', 1], ['Qxf7#', '', 0], undefined, undefined],
  )
  // Everything stands still, but the coach can draw a hint. Nobody can do anything on the shared board.
  assert.deepEqual([host.play('d3'), host.reset(), host.side('b'), host.call(seatOf('Mia')), mia.guest.play('d3')], [false, false, false, false, false])
  assert(host.marks(drawing(arrow('f3', 'f7'))))
  ava.guest.answer('d4')
  ava.guest.answer('d3')
  world.run(600)
  assert.equal(marksAt(my(mia).own as LiveBoard, 'coach').arrows.length, 1, 'over the move on Mia’s own board too')

  // Time's up: Zoe's move counts, though it was never sent.
  assert(host.stop())
  world.run(300)
  assert.deepEqual([g().sent, g().of], [4, 5])
  assert.equal(my(ben).round?.kinds, 2)
  assert.equal(ben.guest.answer('d3'), false)
  // To Leo first; then the button goes round the others.
  assert(host.call(seatOf('Leo')))
  world.run(300)
  assert.deepEqual([my(ava).round?.up, my(ava).turn, my(ava).move], [{ san: 'd3', same: 2 }, { name: 'Leo', mine: false }, 'd3'])
  assert.deepEqual(my(leo).turn, { name: 'Leo', mine: true })
  assert(leo.guest.play('h6'))
  world.run(300)
  assert.deepEqual(ben.board.sans, ['d3', 'h6'])
  const next = () => nextStep(g(), host.view().board, 'Qxf7#')
  for (const name of ['Mia', 'Zoe', 'Ava']) {
    assert.deepEqual(next(), { do: 'call', seat: seatOf(name) })
    host.call(seatOf(name))
  }
  world.run(300)
  assert.deepEqual(next(), { do: 'reveal' })
  assert(host.reveal('Qxf7#'))
  world.run(300)
  for (const p of pages) assert.equal(my(p).round?.answer, 'Qxf7#')
  assert.deepEqual(
    pages.map((p) => my(p).move === my(p).round?.answer),
    [true, false, true, false, false],
  )
  together(coach, ...pages)

  // Another position, another question.
  host.show(position(1))
  world.run(300)
  assert.notEqual(my(mia).round?.at.id, mia.board.id)
  assert(host.ask())
  world.run(300)
  assert.deepEqual([my(mia).move, my(mia).why, my(mia).round?.answer], [null, '', null])
  together(coach, ...pages)

  host.end()
  world.run(2000)
  for (const p of pages) {
    assert.equal(p.view.phase, 'ended')
    assert.equal(p.guest.enter('Mia'), false)
  }
  assert.deepEqual([g().round, g().turn], [null, null])
})

test('only the child at the board moves anything on it', () => {
  const { world, coach, host, pages } = lesson()
  const [mia, leo, zoe] = pages
  host.call(seatOf('Leo'))
  world.run(300)
  // The pieces go to Zoe while a move of Leo's is on its way.
  assert(leo.guest.play('Qxf7'))
  host.call(seatOf('Zoe'))
  assert.deepEqual(leo.board.sans, ['Qxf7#'], 'on Leo’s own screen for a moment')
  world.run(1500)
  assert.deepEqual(coach.view.board.sans, [])
  together(coach, ...pages)
  // Somebody's page that doesn't keep to it, or hasn't said who it is.
  const act = { n: 1, place: { id: mia.board.id, at: 0, moves: '' }, kind: 'move', san: 'd3' } as const
  const meOf = (p: Student) => p.guest.save()?.me ?? ''
  coach.hear({ v: 1, t: 'acts', me: meOf(mia), own: false, list: [act] })
  coach.hear({ v: 1, t: 'acts', me: 'stranger', own: false, list: [act] })
  assert.deepEqual(coach.view.board.sans, [])
  // Zoe may, until there's a question.
  zoe.guest.play('d3')
  world.run(300)
  assert.deepEqual(mia.board.sans, ['d3'])
  zoe.guest.pick('g8')
  zoe.guest.play('d6')
  host.ask()
  world.run(1500)
  assert.deepEqual([coach.view.board.sans, coach.view.studentPick], [['d3'], null])
  together(coach, ...pages)
})

test('a line that was down while the question was answered: the move is there when it’s back', () => {
  const { world, coach, host, pages, said } = lesson()
  const [mia, leo, zoe] = pages
  host.ask()
  world.run(300)
  for (const p of [mia, leo, zoe]) p.drop()
  mia.guest.answer('Qxf7')
  mia.guest.done()
  leo.guest.answer('d3')
  zoe.guest.answer('Nh3')
  world.run(9000)
  assert.equal(mia.view.phase, 'reconnecting')
  assert.equal(my(mia).isIn, false)
  assert.equal(mia.view.sending, true)
  host.stop()
  // Back after Time's up: it counts.
  mia.connect()
  world.run(1000)
  assert.deepEqual(said('Mia')?.moves, ['Qxf7#'])
  assert.equal(my(mia).isIn, true)
  // Back only when the coach has been to Leo already, without a move: it's put aside, and not lost.
  host.call(seatOf('Leo'))
  leo.connect()
  world.run(1000)
  assert.deepEqual([said('Leo')?.moves, said('Leo')?.late], [[], ['d3']])
  host.call(null)
  host.again()
  world.run(500)
  assert.deepEqual([said('Leo')?.moves, my(leo).move, my(leo).sent], [['d3'], 'd3', false])
  // Back when the answer is out: no move, no star.
  host.stop()
  host.reveal('Qxf7')
  zoe.connect()
  world.run(1000)
  assert.deepEqual(said('Zoe')?.moves, [])
  together(coach, ...pages)
})

test('asked again: another go for everyone, on every page at once', () => {
  const { world, coach, host, pages, g } = lesson(['Mia', 'Leo'])
  const [mia, leo] = pages
  host.ask()
  world.run(300)
  for (const [p, san] of [[mia, 'd3'], [leo, 'Nh3']] as const) {
    p.guest.answer(san)
    p.guest.why(`why ${san}`)
    p.guest.done()
  }
  world.run(1500)
  host.stop()
  host.call(seatOf('Mia'))
  host.again()
  assert.deepEqual([g().sent, g().of], [0, 2])
  world.run(300)
  assert.deepEqual([my(mia).round?.go, my(mia).round?.open, my(mia).move, my(mia).why, my(mia).sent, my(mia).isIn], [2, true, 'd3', 'why d3', false, true])
  // Kept: one press. Changed: the reason is asked for afresh.
  mia.guest.done()
  leo.guest.answer('Qxf7')
  leo.guest.done()
  world.run(1500)
  assert.deepEqual([g().sent, my(leo).why, my(mia).sent], [2, '', true])
  together(coach, ...pages)
})

test('“Next” by mistake: back again, and everyone’s move is still there', () => {
  const { world, coach, host, pages, g, said } = lesson(['Mia', 'Leo'])
  host.ask()
  world.run(300)
  pages[0].guest.answer('d3')
  world.run(300)
  host.show(position(1))
  world.run(300)
  assert.equal(g().round?.open, false)
  assert.equal(my(pages[0]).round?.open, false)
  assert.equal(pages[0].board.id, position(1).id)
  host.show(position(0))
  assert(host.again())
  world.run(300)
  assert.deepEqual([said('Mia')?.moves, my(pages[0]).move, my(pages[0]).own?.sans], [['d3'], 'd3', ['d3']])
  together(coach, ...pages)
})

test('the coach’s page reloads in the middle of a question', () => {
  const { world, coach, host, pages, said } = lesson()
  const [mia, leo, zoe] = pages
  host.ask()
  world.run(300)
  mia.guest.answer('Qxf7')
  leo.guest.answer('d3')
  world.run(700)
  coach.reload()
  // What comes in before it runs the board again isn't lost.
  zoe.guest.answer('Nh3')
  leo.guest.why('a pawn')
  world.run(4000)
  assert.equal(coach.view.group?.round?.open, true)
  assert.deepEqual([said('Mia')?.moves, said('Leo')?.why, said('Zoe')?.moves], [['Qxf7#'], 'a pawn', ['Nh3']])
  assert.deepEqual(names(coach.view.group), FIVE)
  together(coach, ...pages)
  assert(coach.host?.stop())
  assert(coach.host?.call(seatOf('Mia')))
  // And again with a child at the board.
  coach.reload()
  world.run(4000)
  assert.deepEqual(my(mia).turn, { name: 'Mia', mine: true })
  assert.deepEqual(my(mia).round?.up, { san: 'Qxf7#', same: 1 })
  assert.equal(nextStep(coach.view.group, coach.view.board, 'Qxf7#').do, 'call')
  together(coach, ...pages)
})

test('pressed right after a reload, before anyone has answered: it counts', () => {
  const { world, coach, host, pages, said } = lesson()
  const [mia, leo] = pages
  host.ask()
  world.run(300)
  mia.guest.answer('Qxf7')
  leo.guest.answer('d3')
  world.run(700)
  coach.reload()
  leo.guest.answer('Nh3')
  assert.equal(coach.view.phase, 'starting')
  assert(coach.host?.stop(), '“Time’s up”')
  world.run(4000)
  // What came in meanwhile was on Leo's board when time was up.
  assert.deepEqual([my(leo).round?.open, said('Mia')?.moves, said('Leo')?.moves], [false, ['Qxf7#'], ['Nh3']])
  together(coach, ...pages)
  coach.reload()
  assert(coach.host?.call(seatOf('Mia')), 'Mia’s move')
  world.run(4000)
  assert.deepEqual([my(mia).turn, my(leo).round?.up], [{ name: 'Mia', mine: true }, { san: 'Qxf7#', same: 1 }])
  coach.reload()
  assert(coach.host?.reveal('Qxf7#'), 'the answer')
  world.run(4000)
  assert.deepEqual([my(mia).turn, my(leo).round?.answer], [null, 'Qxf7#'])
  together(coach, ...pages)
  assert(coach.host?.show(position(2)))
  coach.reload()
  assert(coach.host?.ask(), 'the next question')
  world.run(4000)
  assert.deepEqual([my(mia).round?.open, my(leo).round?.open], [true, true])
  together(coach, ...pages)
  // With nobody there any more it counts too, until that's known. Then a question needs someone here.
  assert(coach.host?.stop())
  for (const p of pages) p.drop()
  world.run(20_000)
  assert.equal(coach.host?.ask(), false)
  coach.reload()
  world.run(8000)
  assert.equal(coach.host?.ask(), false)
})

test('loaded again in the middle of a question: nobody is forgotten in the count', () => {
  const { world, coach, host, pages } = lesson()
  const [mia, leo, zoe, ben, ava] = pages
  const count = () => `${coach.view.group?.sent} of ${coach.view.group?.of}`
  const sends = (p: Student, san: string) => assert(p.guest.answer(san) && p.guest.done(), p.name)
  host.ask()
  world.run(300)
  sends(mia, 'Qxf7')
  sends(leo, 'd3')
  world.run(2000)
  assert.equal(count(), '2 of 5')
  // Neither the coach nor a child reads anything else, from the first moment on: “both are in” would end the question.
  coach.reload()
  let ears = groupEars(coach.view.group!)
  const heard: string[] = []
  const listen = () => {
    const sound = ears(coach.view.group!, world.t)
    if (sound) heard.push(sound)
  }
  const [seen, read] = [new Set([count()]), new Set<string>()]
  world.run(9000, () => {
    listen()
    seen.add(count())
    read.add(`${my(mia).round?.sent} of ${my(mia).round?.of}`)
  })
  assert.deepEqual([[...seen], [...read], heard], [['2 of 5'], ['2 of 5'], []])
  // And the sound for “everyone’s in” comes when they are.
  for (const p of [zoe, ben, ava]) sends(p, 'Nh3')
  world.run(2000, listen)
  assert.deepEqual([count(), heard], ['5 of 5', ['in']])
  coach.reload()
  ears = groupEars(coach.view.group!)
  world.run(9000, listen)
  assert.deepEqual([count(), heard], ['5 of 5', ['in']], 'not a second time')
  // One who has gone counts until it's sure.
  assert(coach.host?.stop() && coach.host.show(position(2)) && coach.host.ask())
  world.run(300)
  ava.drop()
  world.run(20_000)
  assert.equal(count(), '0 of 4')
  coach.reload()
  assert.deepEqual([count(), coach.view.group?.children.at(-1)?.light], ['0 of 5', 'wait'])
  world.run(9000)
  assert.deepEqual([count(), coach.view.group?.children.at(-1)?.light], ['0 of 4', 'lost'])
})

test('another device takes over in the middle of a question: the answers come in again by themselves', () => {
  const { world, coach, host, pages } = lesson()
  const [mia, leo, zoe, ben] = pages
  host.ask()
  world.run(300)
  mia.guest.answer('Qxf7')
  mia.guest.why('mate')
  leo.guest.answer('d3')
  world.run(700)
  const mac = new Coach(world, 'mac')
  mac.connect()
  mac.goLive(position(2), 'lesson2')
  world.run(1500)
  assert.equal(mac.view.phase, 'elsewhere')
  mac.host?.takeOver()
  for (const runs = () => mac.view.phase === 'live'; !runs(); ) world.run(STEP)
  // For a moment it knows only that there are rows, not whose. Nobody can be called yet.
  assert.equal(mac.view.phase, 'live')
  assert.deepEqual([mac.view.group?.lesson, mac.view.group?.children, mac.view.group?.round?.open], ['lesson1', [], true])
  assert.equal(mac.host?.call(seatOf('Mia')), false)
  world.run(1000)
  assert.equal(coach.view.phase, 'elsewhere')
  const seen = mac.view.group
  assert(seen)
  assert.deepEqual(names(seen), FIVE)
  assert.deepEqual([seen.round?.answers[seatOf('Mia')].why, seen.round?.answers[seatOf('Leo')].moves], ['mate', ['d3']])
  zoe.guest.answer('Nh3')
  world.run(500)
  assert.deepEqual(mac.view.group?.round?.answers[seatOf('Zoe')].moves, ['Nh3'])
  together(mac, ...pages)
  mac.host?.stop()
  mac.host?.call(seatOf('Mia'))
  world.run(500)
  // Ben goes by Benny now, and the first device takes the lesson back: it doesn't bring the old name with it.
  ben.guest.enter('Benny')
  world.run(500)
  coach.host?.takeOver()
  world.run(2000)
  assert.deepEqual(names(coach.view.group as Group), ['Mia', 'Leo', 'Zoe', 'Benny', 'Ava'])
  assert.deepEqual([coach.view.group?.turn, coach.view.group?.round?.up, coach.view.group?.round?.answers[seatOf('Mia')].why], [seatOf('Mia'), seatOf('Mia'), 'mate'])
  assert.deepEqual(nextStep(coach.view.group as Group, coach.view.board, null), { do: 'call', seat: seatOf('Leo') })
  together(coach, ...pages)
})

test('one child on two screens is one child, and the last answer counts', () => {
  const { world, coach, host, pages, g, row, said } = lesson(['Mia', 'Zoë'])
  const tablet = page(world, 'Zoe’s tablet')
  world.run(500)
  // The page can ask: that name is in already.
  assert(my(tablet).seats.includes(seatOf('zoe')))
  tablet.guest.enter('zoe')
  world.run(500)
  // The last to sit down says how it's written; it doesn't go back and forth between the two.
  for (let i = 0; i < 20; i++) {
    assert.deepEqual([names(g()), row('zoe').screens], [['Mia', 'zoe'], 2])
    world.run(500)
  }
  const phone = pages[1]
  host.ask()
  world.run(300)
  phone.guest.answer('d3')
  phone.guest.done()
  world.run(700)
  assert.deepEqual([my(tablet).elsewhere, my(tablet).move, my(phone).elsewhere], [true, null, false])
  assert.deepEqual([g().sent, g().of], [1, 2])
  tablet.guest.answer('Qxf7')
  world.run(700)
  assert.deepEqual([said('Zoe')?.moves, my(tablet).elsewhere, my(phone).elsewhere], [['Qxf7#'], false, true])
  // Even from a screen whose clock is an hour behind.
  phone.skew = -3600_000
  phone.guest.answer('Nh3')
  world.run(700)
  assert.deepEqual(said('Zoe')?.moves, ['Nh3'])
  host.stop()
  host.call(seatOf('Zoe'))
  world.run(500)
  assert.deepEqual([my(tablet).turn, my(phone).turn], [{ name: 'zoe', mine: true }, { name: 'zoe', mine: true }])
  tablet.guest.play('d6')
  world.run(500)
  together(coach, ...pages, tablet)
})

test('“Not Mia?”: the row, the move and the pieces go along with the new name', () => {
  const { world, coach, host, pages, g, said } = lesson(['Mia', 'Leo'])
  const [mia] = pages
  host.ask()
  world.run(300)
  mia.guest.answer('Qxf7')
  world.run(700)
  mia.guest.enter('Mila')
  world.run(700)
  assert.deepEqual([names(g()), said('Mila')?.moves, my(mia).move, my(mia).isIn], [['Mila', 'Leo'], ['Qxf7#'], 'Qxf7#', true])
  host.stop()
  host.call(seatOf('Mila'))
  world.run(500)
  mia.guest.enter('Milena')
  world.run(500)
  assert.deepEqual([names(g()), my(mia).turn], [['Milena', 'Leo'], { name: 'Milena', mine: true }])
  // Another child's name by mistake, and back.
  mia.guest.enter('leo')
  world.run(500)
  assert.deepEqual(names(g()), ['leo'])
  mia.guest.enter('Milena')
  world.run(500)
  assert.deepEqual(names(g()), ['leo', 'Milena'])
  world.run(4500)
  together(coach, ...pages)
})

test('another name while at the board, with a second screen open: the pieces go with the name, and no board stays behind', () => {
  const { world, coach, host, pages } = lesson(['Mia', 'Leo'])
  const [mia] = pages
  const phone = page(world, 'phone')
  world.run(500)
  phone.guest.enter('Mia')
  world.run(500)
  host.call(seatOf('Mia'))
  world.run(500)
  phone.guest.away(true)
  world.run(500)
  // For a moment nothing the coach's device says gets to the phone, nor what the phone does to the coach's device.
  world.stop = (m, from, to) => (from === coach && to === phone) || (from === phone && m.t === 'acts')
  mia.guest.enter('Mila')
  world.run(500)
  assert.deepEqual(my(mia).turn, { name: 'Mila', mine: true })
  phone.guest.away(false)
  phone.guest.play('d3')
  assert.deepEqual(phone.board.sans, ['d3'])
  world.stop = (m, from) => from === phone && m.t === 'acts'
  world.run(3000)
  assert.deepEqual([my(phone).turn, phone.board.sans], [{ name: 'Mila', mine: false }, []])
  together(coach, ...pages, phone)
})

test('who is waited for: a page in the background for a minute, one that’s gone for sixteen seconds', () => {
  const { world, host, pages, g, row } = lesson()
  const [mia, leo, zoe, ben, ava] = pages
  host.ask()
  world.run(300)
  assert.equal(g().of, 5)
  // Ben closes the page, Ava's line drops, Zoe looks at Zoom.
  ben.guest.away(true)
  ben.drop()
  ava.drop()
  zoe.guest.away(true)
  world.run(7000)
  assert.deepEqual([row('Ben').light, row('Ava').light, row('Zoe').light, g().of], ['away', 'here', 'away', 5])
  world.run(10_000)
  assert.deepEqual([row('Ava').light, row('Ava').screens, g().of, my(mia).round?.of], ['lost', 0, 4, 4])
  world.run(40_000)
  assert.deepEqual([row('Zoe').light, g().of], ['away', 4], 'for a whole minute')
  world.run(6000)
  // (A page that was closed said it was out of sight, and nothing after that: the two can't be told apart.)
  assert.deepEqual([row('Zoe').light, row('Ben').light, g().of], ['away', 'away', 2])
  mia.guest.answer('d3')
  mia.guest.done()
  leo.guest.answer('d3')
  leo.guest.done()
  world.run(1500)
  assert.deepEqual([g().sent, g().of], [2, 2])
  // Zoe comes back and is counted again.
  zoe.guest.away(false)
  world.run(300)
  assert.deepEqual([row('Zoe').light, g().of], ['here', 3])
  // Another look at Zoom is waited for like the first.
  zoe.guest.away(true)
  world.run(30_000)
  assert.deepEqual([row('Zoe').light, g().of], ['away', 3])
})

test('a ninth child watches, and gets a row once one is free', () => {
  const eight = ['Mia', 'Leo', 'Zoe', 'Ben', 'Ava', 'Sam', 'Ida', 'Tom']
  const { world, coach, host, pages, g } = lesson(eight)
  const kim = page(world, 'Kim')
  world.run(500)
  kim.guest.enter('Kim')
  world.run(500)
  assert.deepEqual([g().watching, g().joining, g().children.length, my(kim).full, my(pages[0]).full], [1, 0, 8, true, false])
  assert.deepEqual(kim.board, coach.view.board)
  host.ask()
  world.run(300)
  // (What they play goes nowhere for now, and holds nobody up.)
  kim.guest.answer('d3')
  world.run(2000)
  assert.deepEqual([my(kim).isIn, g().round?.answers], [false, {}])
  pages[3].drop()
  world.run(18_000)
  assert.deepEqual([names(g())[3], g().watching, my(kim).full, my(kim).isIn], ['Kim', 0, false, true])
  assert.deepEqual(g().round?.answers[seatOf('Kim')].moves, ['d3'])
  pages[3].connect()
  world.run(1000)
  assert.deepEqual([my(pages[3]).full, my(kim).full, g().watching], [true, false, 1])
})

test('a page that hears nothing of the lesson, an old one whose update broke off: the coach is told', () => {
  const { world, coach, g } = lesson(['Mia', 'Leo'])
  const old = page(world, 'old')
  world.stop = (_m, _from, to) => to === old
  // (An update may take a while on a slow line. Until then there's nothing to say.)
  world.run(12_000)
  assert.deepEqual([g().stuck, g().joining], [0, 0])
  world.run(6000)
  assert.deepEqual([g().stuck, g().joining, names(g())], [1, 0, ['Mia', 'Leo']])
  // Opened again it's a page like any other; the one from before isn't heard any more.
  old.drop()
  world.stop = null
  const again = page(world, 'Zoe')
  world.run(8000)
  assert.deepEqual([g().stuck, g().joining], [0, 1])
  again.guest.enter('Zoe')
  world.run(500)
  assert.deepEqual([g().stuck, g().joining, names(g())], [0, 0, ['Mia', 'Leo', 'Zoe']])
  // The coach's own line down for a while says nothing about anybody.
  coach.drop()
  world.run(20_000)
  coach.connect()
  world.run(3000)
  assert.equal(g().stuck, 0)
})

test('a page left open from the last lesson doesn’t walk into the next', () => {
  const { world, coach, host, pages, g } = lesson(['Mia', 'Leo'])
  host.end()
  world.run(1000)
  coach.goLive(position(1), 'lesson2')
  world.run(4000)
  assert.deepEqual([names(coach.view.group as Group), coach.view.group?.joining], [[], 2])
  for (const p of pages) assert.equal(my(p).who, null)
  pages[1].guest.enter('Leo')
  world.run(500)
  assert.deepEqual(names(g()), ['Leo'])
  // One that was asleep all along still says the old lesson's name.
  const sleeper = pages[0]
  sleeper.guest.enter('Mia')
  world.run(500)
  sleeper.sleep()
  coach.host?.end()
  world.run(1000)
  coach.goLive(position(0), 'lesson3')
  world.run(4000)
  sleeper.wake()
  world.run(1000)
  assert.deepEqual([names(g()), my(sleeper).who], [[], null])
})

test('the coach’s own look counts as a child only once it has a name', () => {
  const { world, coach, host, g } = lesson(['Mia'])
  const mine = page(world, 'preview', true)
  world.run(1000)
  assert.deepEqual([g().joining, coach.view.preview, coach.view.screens], [0, true, 1])
  mine.guest.enter('Test')
  world.run(1000)
  assert.deepEqual([names(g()), coach.view.preview, coach.view.screens], [['Mia', 'Test'], false, 2])
  host.call(seatOf('Test'))
  world.run(300)
  assert(mine.guest.play('d3'))
  world.run(300)
  assert.deepEqual(coach.view.board.sans, ['d3'])
})

test('the coach tries it alone, before anyone is there', () => {
  const world = new World(1)
  const coach = new Coach(world, 'coach')
  coach.connect()
  const host = coach.goLive(position(0), 'lesson1')
  world.run(3000)
  host.play('d3')
  assert.equal(coach.view.trying, true)
  const mine = page(world, 'tab', true)
  world.run(1000)
  assert.equal(coach.view.student, 'none')
  mine.guest.enter('Test')
  world.run(1000)
  // From now on there's one board, the lesson's; what was tried before stays behind, as with one student.
  assert.deepEqual([coach.view.trying, coach.view.board.sans, coach.view.student], [false, [], 'here'])
  assert(host.ask())
  world.run(300)
  mine.guest.answer('d3')
  world.run(700)
  assert.deepEqual(coach.view.group?.round?.answers[seatOf('Test')].moves, ['d3'])
})

test('the coach behind Zoom: the children think on, and it’s all there on return', () => {
  const { world, coach, host, pages, said } = lesson()
  const [mia, leo] = pages
  host.ask()
  world.run(300)
  host.away(true)
  world.run(300)
  coach.sleep()
  mia.guest.answer('Qxf7')
  mia.guest.done()
  world.run(60_000)
  leo.guest.answer('d3')
  mia.guest.why('mate')
  assert.deepEqual([mia.view.phase, my(mia).isIn], ['quiet', false])
  // (With nobody to hear it there's no hurry: each of the five speaks every four seconds, as ever.)
  const before = world.sent
  world.run(60_000)
  assert(world.sent - before <= 5 * 17, `${world.sent - before} messages in a minute`)
  coach.wake()
  host.away(false)
  world.run(3000)
  assert.deepEqual([said('Mia')?.moves, said('Mia')?.why, said('Mia')?.sent, said('Leo')?.moves], [['Qxf7#'], 'mate', 1, ['d3']])
  together(coach, ...pages)
})

test('the child’s page loads again: name, move and words are still there', () => {
  const { world, coach, host, pages, said, row } = lesson()
  const [mia, leo] = pages
  host.ask()
  world.run(300)
  mia.guest.answer('Qxf7')
  mia.guest.why('mate')
  world.run(700)
  mia.reload(mia.put())
  world.run(1000)
  assert.deepEqual([my(mia).who?.name, my(mia).move, my(mia).why, my(mia).isIn, my(mia).elsewhere], ['Mia', 'Qxf7#', 'mate', true, false])
  // Before it could be said at all.
  leo.drop()
  leo.guest.answer('d3')
  leo.reload(leo.put())
  world.run(1000)
  assert.deepEqual(said('Leo')?.moves, ['d3'])
  // Nothing was kept: the name again, and the coach's device still has the move.
  mia.reload(null)
  world.run(1000)
  assert.equal(my(mia).who, null)
  mia.guest.enter('Mia')
  world.run(1000)
  assert.deepEqual([my(mia).elsewhere, my(mia).move, said('Mia')?.moves], [true, null, ['Qxf7#']])
  together(coach, ...pages)
  world.run(17_000)
  assert.equal(row('Mia').screens, 1)
})

test('what the coach sees stays the same thing until it changes', () => {
  const { world, coach, host, pages } = lesson(['Mia', 'Leo'])
  host.ask()
  world.run(1000)
  const before = coach.view.group
  const theirs = my(pages[0])
  world.run(20_000)
  assert.equal(coach.view.group, before, 'every hello would draw the coach’s board again, in the middle of a drag')
  assert.equal(my(pages[0]), theirs)
  pages[1].guest.answer('d3')
  world.run(1000)
  assert.notEqual(coach.view.group, before)
})

test('a page whose timers are asleep still counts as there', () => {
  const { world, coach, pages, row } = lesson(['Mia', 'Leo'])
  pages[0].tick = () => {}
  world.run(60_000)
  assert.equal(row('Mia').light, 'here')
  together(coach, ...pages)
})

test('after the end the pages are silent, and back by themselves when there’s a lesson again', () => {
  const { world, coach, host, pages } = lesson()
  const count = (ms: number) => {
    const before = world.sent
    world.run(ms)
    return world.sent - before
  }
  host.end()
  world.run(5000)
  assert.equal(count(30 * 60_000), 0)
  // Ended by mistake: everyone's back as soon as the coach is live again.
  coach.goLive(position(1), 'lesson2')
  world.run(4500)
  for (const p of pages) assert.deepEqual([p.view.phase, my(p).who, p.board.id], ['live', null, position(1).id])
  // The coach's device gone for good: a word a minute, and the lesson goes on if it does come back.
  coach.sleep()
  world.run(20 * 60_000)
  const alone = count(10 * 60_000) / 10 / pages.length
  assert(alone <= 1.1, `${alone} a minute`)
  assert.equal(pages[0].view.phase, 'idle')
  coach.wake()
  world.run(4000)
  assert.deepEqual([pages[0].view.phase, coach.view.student], ['live', 'here'])
})

/** What a child's row says, all the while. */
const lights = (coach: Coach, name: string, seen: string[]) => () => {
  const now = coach.view.group?.children.find((c) => c.name === name)?.light ?? 'nobody'
  if (seen.at(-1) !== now) seen.push(now)
}

test('a child who leaves with a move they hadn’t sent holds nobody up', () => {
  const { world, host, pages, g } = lesson(['Mia', 'Leo', 'Zoe'])
  const [mia, leo, zoe] = pages
  host.ask()
  world.run(300)
  for (const p of [mia, leo]) {
    p.guest.answer('d3')
    p.guest.done()
  }
  zoe.guest.answer('Nh3')
  world.run(1000)
  assert.deepEqual([g().sent, g().of], [2, 3])
  zoe.drop()
  world.run(17_000)
  assert.deepEqual([g().sent, g().of], [2, 2])
  // It still counts when time's up.
  host.stop()
  assert.deepEqual([g().sent, g().of], [3, 3])
})

test('back after a break: here, and it stays that way', () => {
  for (const ms of [3000, 9000, 20_000, 90_000]) {
    const { world, coach, pages } = lesson(['Mia', 'Leo'])
    const seen: string[] = []
    pages[0].drop()
    world.run(ms, lights(coach, 'Mia', seen))
    pages[0].connect()
    world.run(20_000, lights(coach, 'Mia', seen))
    assert.deepEqual(seen, ms < 16_000 ? ['here'] : ['here', 'lost', 'here'], `after ${ms / 1000} seconds`)
  }
  // Even when one of the first words between the two gets lost.
  for (let nth = 1; nth <= 5; nth++) {
    const { world, coach, pages } = lesson(['Mia', 'Leo'], nth)
    const seen: string[] = []
    pages[0].drop()
    world.run(17_000, lights(coach, 'Mia', seen))
    let said = 0
    world.stop = (_, from, to) => (from === pages[0] ? to === coach : from === coach && to === pages[0]) && ++said === nth
    pages[0].connect()
    world.run(20_000, lights(coach, 'Mia', seen))
    assert.deepEqual(seen, ['here', 'lost', 'here'], `without message ${nth}`)
  }
})

test('nine names: a reload or another device never gives a present child’s row away', () => {
  const eight = ['Mia', 'Leo', 'Zoe', 'Ben', 'Ava', 'Sam', 'Ida', 'Tom']
  for (let seed = 1; seed <= 12; seed++) {
    const { world, coach, pages } = lesson(eight, seed)
    const kim = page(world, 'Kim')
    world.run(500)
    kim.guest.enter('Kim')
    world.run(1000)
    coach.reload()
    world.run(20_000)
    assert.deepEqual([names(coach.view.group as Group), my(kim).full], [eight, true], `loaded again, lesson ${seed}`)
    const mac = new Coach(world, 'mac')
    mac.connect()
    mac.goLive(position(2), 'lesson2')
    world.run(1500)
    mac.host?.takeOver()
    world.run(20_000)
    assert.deepEqual([names(mac.view.group as Group), my(kim).full], [eight, true], `taken over, lesson ${seed}`)
    // The device wakes up after a break, and what was said meanwhile comes before anything else: the last word of the others is old by then.
    mac.host?.away(true)
    world.run(100)
    mac.sleep()
    const missed: Msg[] = []
    world.stop = (m, _from, to) => to === mac && missed.push(m) > 0
    world.run(17_000 + seed * 1000)
    world.stop = null
    mac.awake = true
    mac.host?.wire(false)
    for (const m of missed.slice(-20)) mac.hear(m)
    mac.up = false
    mac.connect()
    mac.host?.away(false)
    world.run(18_000)
    assert.deepEqual([names(mac.view.group as Group), my(kim).full], [eight, true], `back after a break, lesson ${seed}`)
    // One of them does go: then it's Kim's, on the device that took over as well.
    pages[3].drop()
    world.run(20_000)
    assert.deepEqual([names(mac.view.group as Group)[3], my(kim).full], ['Kim', false])
  }
})

test('taken over when the answer has been shown: everyone’s move is still there', () => {
  const { world, host, pages } = lesson(['Mia', 'Leo', 'Zoe'])
  const [mia, leo, zoe] = pages
  host.ask()
  world.run(300)
  mia.guest.answer('Qxf7')
  mia.guest.why('mate')
  leo.guest.answer('d3')
  world.run(1000)
  host.stop()
  host.call(seatOf('Leo'))
  host.reveal('Qxf7')
  // Too late: that's no move.
  zoe.drop()
  world.run(300)
  const mac = new Coach(world, 'mac')
  mac.connect()
  mac.goLive(position(2), 'lesson2')
  world.run(1500)
  mac.host?.takeOver()
  world.run(6000)
  const answers = () => mac.view.group?.round?.answers
  assert.deepEqual([answers()?.[seatOf('Mia')].moves, answers()?.[seatOf('Mia')].why, answers()?.[seatOf('Leo')].moves], [['Qxf7#'], 'mate', ['d3']])
  assert.deepEqual([mac.view.group?.sent, mac.view.group?.of], [2, 2])
  // The same once more: this device had them, and hands them on in turn.
  mac.reload()
  world.run(6000)
  assert.deepEqual([answers()?.[seatOf('Mia')].moves, answers()?.[seatOf('Leo')].moves], [['Qxf7#'], ['d3']])
  together(mac, mia, leo)
})

test('an answer that only gets through once the answer is out is no move, on whichever device', () => {
  const { world, host, pages } = lesson(['Mia', 'Leo'])
  const [mia, leo] = pages
  host.ask()
  world.run(300)
  mia.guest.answer('d3')
  leo.drop()
  leo.guest.answer('Qxf7')
  world.run(1000)
  host.stop()
  host.reveal('Qxf7')
  const mac = new Coach(world, 'mac')
  mac.connect()
  mac.goLive(position(2), 'lesson2')
  world.run(1500)
  mac.host?.takeOver()
  world.run(3000)
  leo.connect()
  world.run(3000)
  assert.deepEqual([mac.view.group?.round?.answers[seatOf('Mia')].moves, mac.view.group?.round?.answers[seatOf('Leo')].moves], [['d3'], []])
  assert.equal(my(leo).isIn, true)
})

test('the coach’s page loads again: nobody is at the door who isn’t', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const { world, coach } = lesson(FIVE, seed)
    coach.reload()
    const seen = new Set<number | undefined>()
    world.run(8000, () => seen.add(coach.view.group?.joining))
    assert.deepEqual([...seen], [0], `lesson ${seed}`)
  }
})

test('a page that loads again takes no old word for the latest', () => {
  const { world, coach, host, pages, said } = lesson(['Mia', 'Leo'])
  const [mia] = pages
  // Something the coach's device said before the question is late.
  let late: Msg | null = null
  world.tap = (raw, from) => {
    if (from === coach) late = JSON.parse(raw) as Msg
  }
  world.run(3000)
  world.tap = null
  host.ask()
  world.run(300)
  // The line goes down, Mia plays, sends it, and loads the page again. That's when it comes.
  mia.drop()
  mia.guest.answer('Qxf7')
  mia.guest.done()
  mia.reload(mia.put())
  assert(late)
  mia.hear(late)
  world.run(5000)
  assert.deepEqual([my(mia).move, my(mia).sent, my(mia).isIn, said('Mia')?.moves], ['Qxf7#', true, true, ['Qxf7#']])
  together(coach, ...pages)
})

test('the pace: a group says little enough for the free plan', () => {
  // Supabase counts a message once when it's sent and once for everyone who gets it.
  const count = (run: () => void, world: World, ms: number) => {
    const before = world.sent
    run()
    return ((world.sent - before) * world.devices.length) / (ms / 1000)
  }
  for (const [children, rest, busy] of [
    [6, 15, 70],
    [8, 24, 100],
  ]) {
    const { world, host, pages } = lesson(['Mia', 'Leo', 'Zoe', 'Ben', 'Ava', 'Sam', 'Ida', 'Tom'].slice(0, children))
    const still = count(() => world.run(60_000), world, 60_000)
    assert(still < rest, `${children} children at rest: ${still} a second`)
    host.ask()
    world.run(2000)
    // The busiest a question gets: every child plays, and every child sends, in the same moment. (The second in which the coach's page loads again, or another device takes over, is busier.)
    for (const now of [(p: Student) => p.guest.answer('d3'), (p: Student) => p.guest.done()]) {
      const all = count(
        () => {
          pages.forEach(now)
          world.run(1000)
        },
        world,
        1000,
      )
      assert(all <= busy, `${children} children all at once: ${all} in a second`)
    }
  }
})

test('the pace: no more is said once the answers are in, while the coach goes round, or after a reload', () => {
  for (const [children, rest] of [
    [6, 15],
    [8, 24],
  ]) {
    const { world, coach, host, pages } = lesson(['Mia', 'Leo', 'Zoe', 'Ben', 'Ava', 'Sam', 'Ida', 'Tom'].slice(0, children))
    // Counted as above: once when it's sent, and once for everyone who gets it.
    const still = (when: string) => {
      world.run(3000)
      const before = world.sent
      world.run(60_000)
      const all = ((world.sent - before) * world.devices.length) / 60
      assert(all < rest, `${children} children ${when}: ${all} a second`)
    }
    host.ask()
    world.run(300)
    // Everyone plays, sends and writes, one right after the other.
    for (const p of pages) {
      p.guest.answer('Qxf7')
      world.run(200)
      p.guest.done()
      world.run(200)
      p.guest.why('mate')
    }
    still('with every move in')
    host.stop()
    host.call(seatOf('Leo'))
    world.run(300)
    pages[1].guest.pick('g8')
    pages[1].guest.marks(drawing(arrow('c8', 'g4')))
    still('with Leo at the board')
    // The coach's page loads again and asks three times who has the board: no child's page answers all three.
    const answers: string[] = []
    world.tap = (raw, from) => void ((JSON.parse(raw) as Msg).t === 'have' && answers.push(from.name))
    coach.reload()
    still('after a reload')
    for (const p of pages) {
      const times = answers.filter((name) => name === p.name).length
      assert(times <= 2, `${p.name}’s page answers ${times} times`)
    }
  }
})

test('the pace: a child who tries one move after the other says so twice a second at most', () => {
  const { world, host, pages, said } = lesson(['Mia', 'Leo'])
  const [mia] = pages
  host.ask()
  world.run(1000)
  let spoke = 0
  world.tap = (_, from) => void (from === mia && spoke++)
  for (const san of ['d3', 'd4', 'a3', 'a4', 'b3', 'b4', 'c3', 'g3', 'h3', 'Nh3']) {
    assert(mia.guest.answer(san))
    world.run(100)
  }
  assert(spoke <= 3, `${spoke} messages in a second`)
  world.run(1000)
  assert.deepEqual(said('Mia')?.moves, ['Nh3'])
})

test('another move for the question: the new one stands on the child’s own board, and has to be sent again', () => {
  const { world, host, pages, g, said } = lesson(['Mia', 'Leo'])
  const [mia] = pages
  host.ask()
  world.run(300)
  mia.guest.answer('Nh3')
  mia.guest.why('it comes out')
  assert.deepEqual(my(mia).own?.sans, ['Nh3'])
  // The same one played once more keeps its words.
  mia.guest.answer('Nh3')
  mia.guest.done()
  world.run(1500)
  assert.deepEqual([my(mia).why, my(mia).sent, g().sent], ['it comes out', true, 1])
  mia.guest.answer('Qxf7')
  assert.deepEqual([my(mia).own?.sans, my(mia).move, my(mia).why, my(mia).sent], [['Qxf7#'], 'Qxf7#', '', false])
  world.run(1500)
  assert.deepEqual([said('Mia')?.moves, g().sent], [['Qxf7#'], 0])
  // After Time's up there's only the board everyone has.
  host.stop()
  world.run(300)
  assert.equal(my(mia).own, null)
})

test('the words also after Time’s up, and at the board: the move stays as it was', () => {
  const { world, coach, host, pages, said } = lesson(['Mia', 'Leo'])
  const [mia] = pages
  host.ask()
  world.run(300)
  mia.guest.answer('Qxf7')
  world.run(700)
  host.stop()
  world.run(300)
  assert(mia.guest.why('it is mate'))
  world.run(700)
  assert.deepEqual([said('Mia')?.moves, said('Mia')?.why], [['Qxf7#'], 'it is mate'])
  host.call(seatOf('Mia'))
  world.run(300)
  assert(mia.guest.why('the king has nowhere to go'))
  world.run(700)
  assert.deepEqual([said('Mia')?.moves, said('Mia')?.why, coach.view.board.sans], [['Qxf7#'], 'the king has nowhere to go', ['Qxf7#']])
  together(coach, ...pages)
})

test('while nobody has the pieces: a page that hasn’t said whose it is moves nothing, and no child’s hand shows', () => {
  const { world, coach, host, pages } = lesson(['Mia', 'Leo'])
  const [mia] = pages
  assert.equal(coach.view.group?.turn, null)
  coach.hear({ v: 1, t: 'acts', me: 'stranger', own: false, list: [{ n: 1, place: { id: mia.board.id, at: 0, moves: '' }, kind: 'move', san: 'd3' }] })
  assert.deepEqual(coach.view.board.sans, [])
  assert.equal(mia.guest.marks(drawing(arrow('e2', 'e4'))), false)
  // Thinking about the question, a child picks up a piece on a board of their own: that's not for the coach's.
  host.ask()
  world.run(300)
  mia.guest.pick('f3')
  world.run(700)
  assert.equal(coach.view.studentPick, null)
  together(coach, ...pages)
})

test('an answer that got lost is there a second later', () => {
  for (const what of ['hello', 'state'] as const) {
    const { world, coach, host, pages, said } = lesson(['Mia', 'Leo'])
    const [mia] = pages
    host.ask()
    world.run(1000)
    // The answer itself, or the word that it's in.
    let lost = 0
    world.stop = (m, from, to) => m.t === what && [from, to].includes(coach) && [from, to].includes(mia) && lost++ < 1
    mia.guest.answer('Qxf7')
    world.run(2200)
    assert.deepEqual([lost > 0, said('Mia')?.moves, my(mia).isIn], [true, ['Qxf7#'], true], `${what} lost`)
  }
})

test('the coach’s device has died in the middle of a question: “Go live” on another one offers the lesson, with everything in it', () => {
  const { world, coach, host, pages } = lesson(['Mia', 'Leo'])
  const [mia, leo] = pages
  host.ask()
  world.run(300)
  mia.guest.answer('Qxf7')
  mia.guest.done()
  world.run(1000)
  coach.drop()
  coach.host = null
  world.run(60_000)
  // Leo sends a move while there's nobody to hear it.
  leo.guest.answer('d3')
  leo.guest.done()
  world.run(1000)
  const mac = new Coach(world, 'mac')
  mac.connect()
  mac.goLive(position(2), 'lesson2')
  world.run(3000)
  assert.deepEqual([mac.view.phase, mac.view.otherHere], ['elsewhere', false])
  for (const p of pages) assert.equal(my(p).who?.name, p.name, 'nobody is asked for a name again')
  // Loaded again meanwhile, it's still offered.
  mac.reload()
  world.run(3000)
  assert.equal(mac.view.phase, 'elsewhere')
  mac.host?.takeOver()
  world.run(3000)
  const g = mac.view.group
  assert.deepEqual([mac.view.phase, g?.lesson, names(g as Group), g?.sent, g?.round?.open, mac.view.board.id], ['live', 'lesson1', ['Mia', 'Leo'], 2, true, position(0).id])
  assert.deepEqual(['Mia', 'Leo'].map((n) => g?.round?.answers[seatOf(n)].moves[0]), ['Qxf7#', 'd3'])
  together(mac, mia, leo)
})

test('the coach’s own line is down, or their device asleep: that says nothing about the children, and the count stays', () => {
  const { world, coach, host, pages, g } = lesson(FIVE)
  const lights = () => coach.view.group?.children.map((c) => c.light)
  const all = (light: string) => FIVE.map(() => light)
  host.ask()
  world.run(300)
  for (const p of pages.slice(0, 3)) {
    p.guest.answer('d3')
    p.guest.done()
  }
  world.run(2000)
  /** Whatever is heard and said meanwhile, nobody is ever told of fewer. */
  const steady = () => {
    assert(!lights()?.includes('lost'), `${lights()}`)
    assert.deepEqual([coach.view.group?.sent, coach.view.group?.of, coach.view.group?.present], [3, 5, 5])
    for (const p of pages) assert.deepEqual([my(p).round?.sent, my(p).round?.of], [3, 5], p.name)
  }
  steady()
  coach.drop()
  world.run(60_000, steady)
  assert.deepEqual([lights(), coach.view.joined], [all('wait'), false])
  coach.connect()
  world.run(20_000, steady)
  assert.deepEqual(lights(), all('here'))
  // Ten minutes behind Zoom, with nothing running; the clock may tick once more before the line is seen to be dead.
  for (const ms of [0, 1000]) {
    coach.sleep()
    world.run(600_000)
    coach.awake = true
    if (ms) world.run(ms, steady)
    coach.wake()
    world.run(20_000, steady)
    assert.deepEqual(lights(), all('here'))
  }
  // Someone who goes for good meanwhile is missed soon after.
  coach.drop()
  world.run(5000)
  pages[4].drop()
  world.run(30_000, steady)
  coach.connect()
  world.run(18_000)
  assert.deepEqual([lights(), g().sent, g().of], [['here', 'here', 'here', 'here', 'lost'], 3, 4])
})

test('the link tapped again in the chat: the new page goes on where the last one was', () => {
  const { world, coach, host, pages, g, said } = lesson(['Mia', 'Leo'])
  const [mia, leo] = pages
  const says = (p: Student) => {
    const { lesson = '', name = '' } = p.guest.save()?.who ?? {}
    return { lesson, name, answer: p.guest.save()?.mine ?? null }
  }
  host.ask()
  world.run(300)
  mia.guest.answer('Qxf7')
  mia.guest.why('mate')
  mia.guest.done()
  world.run(1000)
  const before = said('Mia') ?? null
  // The first page goes out of sight, as a new one opens in front of it.
  mia.guest.away(true)
  const again = new Student(world, 'Mia again')
  again.guest.recall(says(mia))
  again.connect()
  world.run(1000)
  assert.deepEqual([my(again).who?.name, my(again).move, my(again).why, my(again).sent, my(again).isIn, my(again).elsewhere], ['Mia', 'Qxf7#', 'mate', true, true, false])
  assert.deepEqual([names(g()), g().joining, g().sent, said('Mia')], [['Mia', 'Leo'], 0, 1, does(before)])
  assert.deepEqual(coach.view.group?.children.map((c) => [c.light, c.screens]), [['here', 1], ['here', 1]])
  // She thinks again, on the new page; back on the first one, that's her move there too.
  again.guest.answer('d3')
  world.run(1000)
  mia.guest.recall(says(again))
  mia.guest.away(false)
  world.run(1000)
  assert.deepEqual([my(mia).move, my(mia).isIn, my(mia).elsewhere, said('Mia')?.moves], ['d3', true, false, ['d3']])
  // An older one, or another child's, changes nothing.
  mia.guest.recall({ ...says(mia), answer: { round: g().round!.id, ...does(before) } })
  mia.guest.recall({ ...says(leo), answer: { round: g().round!.id, k: world.t + 5000, moves: ['Nh3'], sent: 1, why: '' } })
  assert.deepEqual([my(mia).who?.name, my(mia).move], ['Mia', 'd3'])

  // An answer to another question is over with it; and in another lesson the page is at the door.
  const open = (child: ReturnType<typeof says>) => {
    const p = new Student(world, 'one more')
    p.guest.recall(child)
    p.connect()
    world.run(1500)
    return p
  }
  assert.deepEqual([my(open({ ...says(mia), answer: { round: 7, k: world.t, moves: ['Nh3'], sent: 1, why: '' } })).move], [null])
  const old = open({ ...says(mia), lesson: 'lastweek' })
  assert.deepEqual([my(old).who, my(old).move, g().joining], [null, null, 1])
  together(coach, mia, leo, again)
})

test('the coach’s app loaded again dozens of times: what it keeps can be read back', () => {
  const { world, coach } = lesson(['Mia'])
  const leo = page(world, 'Leo')
  for (let i = 0; i < 30; i++) {
    coach.reload()
    world.run(2000)
  }
  // Once more, and someone comes in before it's clear who runs the board.
  coach.reload()
  leo.guest.enter('Leo')
  world.run(400)
  assert.deepEqual([coach.view.phase, names(coach.saved?.group as Group)], ['starting', ['Mia', 'Leo']])
  assert(parseClaim({ ...coach.saved }))
})

test('“Go live” again is a new lesson when nobody has the last one any more', () => {
  const { world, coach, host, pages } = lesson(['Mia', 'Leo'])
  const again = (lesson: string, over?: string[]) => {
    const next = coach.goLive(position(0), lesson, over)
    coach.connect()
    world.run(4000)
    assert.deepEqual([coach.view.phase, coach.view.group?.lesson, coach.view.group?.children, coach.view.group?.round, coach.view.group?.joining], ['live', lesson, [], null, 2])
    for (const p of pages) assert.deepEqual([my(p).who, my(p).round], [null, null])
    return next
  }
  host.ask()
  world.run(300)
  pages[0].guest.answer('Qxf7')
  world.run(1000)
  // Ended here while the line was down: the children's pages still have it, but the coach is done with it.
  coach.drop()
  host.end()
  world.run(20_000)
  const { host: id, over } = coach.saved ?? { host: '', over: [] }
  again('lesson2', [id, ...over])
  for (const p of pages) p.guest.enter(p.name)
  world.run(1000)
  assert.equal(coach.view.group?.children.length, 2)
  // Not ended at all, but long ago: a page left open from it is no lesson.
  coach.drop()
  coach.host = null
  world.run(11 * 60_000)
  again('lesson3')
})

test('“The group plays Black instead”, tapped while going round: the next child’s move comes up from that side too', () => {
  const { world, coach, host, pages } = lesson(['Mia', 'Leo'])
  host.ask()
  world.run(300)
  pages[0].guest.answer('d3')
  pages[1].guest.answer('Nh3')
  world.run(1000)
  host.stop()
  host.call(seatOf('Mia'))
  assert(host.side('b'))
  host.call(seatOf('Leo'))
  world.run(500)
  assert.deepEqual([coach.view.board.sans, coach.view.board.side, pages[0].board.side], [['Nh3'], 'b', 'b'])
  together(coach, ...pages)
})

test('what the coach’s card is told: how many are there, who has only just gone, whose page has trouble', () => {
  const { world, pages, g, row } = lesson(['Mia', 'Leo', 'Zoe'])
  const [, leo, zoe] = pages
  assert.deepEqual([g().present, row('Leo').lately, g().trouble], [3, false, null])
  leo.guest.oops('TypeError: x is undefined')
  world.run(1000)
  assert.equal(g().trouble, 'Leo')
  leo.guest.oops(null)
  leo.drop()
  zoe.guest.away(true)
  world.run(17_000)
  assert.deepEqual([g().present, g().trouble], [2, null])
  assert.deepEqual([row('Leo').light, row('Leo').lately, row('Zoe').light, row('Zoe').lately], ['lost', true, 'away', true])
  // After a minute it's no news any more, and nobody waits.
  world.run(60_000)
  assert.deepEqual([g().present, row('Leo').lately, row('Zoe').light, row('Zoe').lately], [1, false, 'away', false])
})

// ---------- Anything can happen ----------

/** What must hold for the coach's list at any moment. */
function sane(g: Group | null | undefined, board: LiveBoard) {
  assert(g)
  const rows = g.children.map((c) => c.seat)
  const has = (seat: string | null) => seat === null || rows.includes(seat)
  assert(rows.length <= MAX_CHILDREN && new Set(rows).size === rows.length, 'one row a child, eight at most')
  for (const c of g.children) assert(!c.name || seatOf(c.name) === c.seat, `${c.name} has the row of that name`)
  assert(has(g.turn), 'the pieces are with someone in the group')
  const r = g.round
  if (!r) return
  assert([...Object.keys(r.answers), ...r.called, r.up, r.first].every(has), 'nothing of a child who has no row')
  assert.equal(new Set(r.called).size, r.called.length)
  assert.equal(r.base.at, r.base.sans.length, 'nothing to come on the board it was asked on')
  if (r.open) assert.deepEqual([g.turn, r.up, r.answer, r.called, board], [null, null, null, [], r.base])
  if (r.up !== null) assert(g.turn === r.up && r.called.includes(r.up) && r.answers[r.up].moves.length === 1)
  for (const a of Object.values(r.answers)) for (const san of a.moves) assert(playMove(r.base, san))
}

/** A minute and a half with a group: messages lost, late and doubled, pages loading again, asleep, cut off, second screens, other names, other devices. */
function chaos(seed: number, devices: number) {
  const world = new World(seed)
  const roll = dice(seed * 6301)
  world.net = { loss: roll.pick([0, 0.05, 0.15, 0.3]), twice: roll.pick([0, 0.1, 0.4]), min: 10, max: roll.pick([60, 400, 1500]) }
  const coaches = Array.from({ length: devices }, (_, i) => new Coach(world, `coach${i}`))
  let lessons = 0
  const goLive = (c: Coach) => {
    if (!c.up) c.connect()
    c.saved = null
    c.goLive(position(roll.below(4)), `lesson${++lessons}`)
  }
  // Every name and every word can be told apart from anything else that's said (codes are in small letters).
  let made = 0
  const newName = () => `Kid${++made}`
  const called = new Map<Student, string>()
  const kids: Student[] = []
  const add = (name: string) => {
    const p = new Student(world, name, roll.chance(0.1))
    called.set(p, name)
    kids.push(p)
    p.connect()
  }

  /** The answers shown, by question; every answer a page has given, by child and number. */
  const shown = new Set<number>()
  const given = new Map<string, { round: number; moves: string[]; why: string }>()

  // Every word that leaves the coach's devices.
  world.tap = (raw, from) => {
    if (!(from instanceof Coach)) return
    const m = JSON.parse(raw) as Msg
    if (m.t !== 'state') return
    assert.equal(m.v, 2)
    const part = m.group
    assert(part)
    assert(!raw.includes('Why'), 'a child’s words are for the coach')
    assert(!JSON.stringify({ ...m, group: { ...part, turn: null } }).includes('Kid'), 'no name but that of the child at the board')
    const r = part.round
    assert(!m.ended || (r === null && part.turn === null))
    if (!r) return
    if (r.open) {
      assert.deepEqual([r.kinds, r.up, r.answer, part.turn], [0, null, null, null])
      assert.deepEqual({ id: m.board.id, at: m.board.at, moves: m.board.sans.join(' ') }, r.at)
      assert.equal(m.board.sans.length, m.board.at)
    }
    if (r.answer) assert(shown.has(r.id), 'the answer was shown by the coach')
    assert(r.sent <= r.of && r.of <= MAX_CHILDREN)
  }

  for (const d of coaches) d.skew = roll.chance(0.2) ? Math.round((roll.next() - 0.5) * 2 * 3600_000) : 0
  coaches[0].connect()
  goLive(coaches[0])
  const many = 3 + roll.below(6)
  for (let i = 0; i < many; i++) add(newName())
  if (roll.chance(0.4)) add(called.get(kids[0]) ?? '')
  for (const p of kids) p.skew = roll.chance(0.2) ? Math.round((roll.next() - 0.5) * 2 * 3600_000) : 0
  const old = new Map<Student, GuestSave | null>()
  const boards: LiveBoard[] = []

  const coachDoes = (c: Coach) => {
    const h = c.host
    if (!h || h.view().phase === 'ended') {
      if (roll.chance(0.3)) goLive(c)
      return
    }
    const v = h.view()
    if (v.phase === 'elsewhere') {
      if (roll.chance(0.15)) h.takeOver()
      return
    }
    assert(v.group)
    const what = roll.below(24)
    if (roll.chance(0.1)) h.away(roll.chance(0.5))
    if (what < 5) h.ask()
    else if (what < 8) h.stop()
    else if (what < 13) h.call(roll.chance(0.15) ? null : (roll.pick([...v.group.children, { seat: 'nobody' }]).seat ?? null))
    else if (what === 13) h.again()
    else if (what === 14) {
      const r = v.group.round
      const san = r && randomMove(roll, r.base)
      if (r && san) {
        shown.add(r.id)
        h.reveal(san)
      }
    } else if (what < 18) {
      const san = randomMove(roll, v.board)
      if (san) h.play(san)
    } else if (what === 18) h.step(roll.below(v.board.sans.length + 1))
    else if (what === 19) h.marks(randomMarks(roll))
    else if (what === 20) h.undo()
    else if (what === 21) {
      boards.push(v.board)
      h.show(roll.chance(0.5) ? position(roll.below(4)) : roll.pick(boards))
    } else if (what === 22) roll.pick([() => h.reset(), () => h.side(roll.chance(0.5) ? 'w' : 'b')])()
    else if (roll.chance(0.1)) h.end()
  }
  const enter = (p: Student) => p.guest.enter(called.get(p) ?? '')
  const wrote = (p: Student) => {
    const mine = p.guest.save()?.mine
    const who = p.view.group?.who
    if (mine && who) given.set(`${who.seat} ${mine.k}`, { round: mine.round, moves: mine.moves, why: mine.why })
  }
  const childDoes = (p: Student) => {
    const g = p.view.group
    if (!g) return
    if (!g.who) {
      if (roll.chance(0.7)) enter(p)
      return
    }
    const what = roll.below(12)
    if (what < 5) {
      const san = randomMove(roll, p.board)
      if (g.round?.open ? san && p.guest.answer(san) : san && p.guest.play(san)) assert(g.round?.open || g.turn?.mine, 'only at the board, or for a question')
    } else if (what < 7) p.guest.done()
    else if (what < 9) p.guest.why(`Why${roll.below(1000)}`)
    else if (what === 9) p.guest.marks(randomMarks(roll))
    else if (what === 10) p.guest.pick(roll.chance(0.5) ? null : randomSquare(roll))
    else if (roll.chance(0.15)) {
      called.set(p, newName())
      enter(p)
    } else p.guest.away(roll.chance(0.3))
    wrote(p)
  }
  const trouble = (d: Coach | Student) => {
    const what = roll.below(5)
    if (!d.awake) return d.wake()
    // A lesson that's over isn't kept.
    if (d instanceof Coach && d.host?.view().phase === 'ended') d.saved = null
    if (what === 0 && d instanceof Student) d.reload(roll.pick([null, d.put(), d.put(), old.get(d) ?? null]))
    else if (what === 0) {
      d.reload()
      // The coach doesn't wait until everyone is there again.
      if (d instanceof Coach) for (let i = roll.below(4); i > 0; i--) coachDoes(d)
    }
    else if (what === 1) d.sleep()
    else if (d.up) d.drop()
    else d.connect()
  }

  world.run(90_000, () => {
    if (roll.chance(0.03)) {
      const c = roll.pick(coaches)
      if (c.awake) coachDoes(c)
    }
    if (roll.chance(0.08)) {
      const p = roll.pick(kids)
      if (p.awake) childDoes(p)
      if (roll.chance(0.05)) old.set(p, p.put())
    }
    if (roll.chance(0.003)) trouble(roll.pick<Coach | Student>([...coaches, ...kids, ...kids]))
    if (world.t % 1000 < STEP)
      for (const c of coaches)
        if (c.host && c.view.phase !== 'ended' && (c.saved || c.view.phase !== 'starting')) {
          assert(c.saved?.group)
          sane({ ...c.saved.group }, c.saved.board)
          if (c.view.group) assert.deepEqual(c.view.group.round, c.saved.group.round, 'what the coach sees is what’s kept')
        }
  })

  // Everything comes good.
  world.net = { loss: 0, twice: 0, min: 10, max: 80 }
  for (const d of [...coaches, ...kids]) {
    if (!d.awake) d.wake()
    if (!d.up) d.connect()
  }
  for (const p of kids) p.guest.away(false)
  world.run(10_000)
  const alive = () => coaches.filter((c) => c.host && c.view.phase === 'live')
  if (!alive().length) {
    // Every device replaced, or the lesson over: the coach asks for the board back, or goes live again.
    const offered = () => coaches.find((x) => x.host && x.view.phase === 'elsewhere')?.host
    if (!offered()) goLive(coaches[0])
    world.run(6000)
    // (Nobody had heard the end of the last one: it's offered again.)
    offered()?.takeOver()
    world.run(6000)
  }
  for (const p of kids) if (!p.view.group?.who) assert(enter(p), `${p.name} can come in`)
  world.run(30_000)
  const live = alive()
  assert.equal(live.length, 1, `one device runs the board, not ${live.length}`)
  const [coach] = live
  together(coach, ...kids.filter((p) => !my(p).full))
  sane(coach.saved?.group, coach.view.board)
  const g = coach.view.group
  assert(g)
  for (const p of kids) {
    const { who, isIn } = my(p)
    assert(who)
    if (my(p).full) continue
    assert(g.children.some((c) => c.seat === who.seat && c.name && c.light === 'here'), `${who.name} is on the list`)
    // The last answer of every child is there, once, as it was given.
    const mine = p.guest.save()?.mine
    assert(isIn)
    if (!mine) continue
    assert.equal(mine.round, g.round?.id)
    const got: Answer | undefined = g.round?.answers[who.seat]
    assert(got && got.k >= mine.k)
    if (got.k === mine.k) assert.deepEqual([got.late ?? got.moves, got.why, got.sent], [mine.moves, mine.why, mine.sent])
  }
  // Nothing has crossed over from another question, or another child. (An answer given under a name that has changed since keeps its number.)
  for (const [seat, a] of Object.entries(g.round?.answers ?? {})) {
    const from = given.get(`${seat} ${a.k}`) ?? [...given].find(([key]) => key.endsWith(` ${a.k}`))?.[1]
    if (a.k) assert(from && from.round === g.round?.id && from.why === a.why, `${seat}: an answer nobody gave`)
  }
  // And it works: a question, everyone's move, round the group.
  const h = coach.host
  assert(h)
  h.show(position(3))
  world.run(1000)
  assert(h.ask())
  // (The row of a child who has gone comes free with the new question: a ninth one has time to take it.)
  world.run(6000)
  for (const p of kids) {
    const san = randomMove(roll, position(3))
    assert(san && p.guest.answer(san), `${p.name} can answer`)
    p.guest.done()
  }
  world.run(3000)
  // (A row that has just come free is on the coach's list a moment before the child's page knows.)
  const seated = kids.filter((p) => coach.view.group?.children.some((c) => c.seat === my(p).who?.seat))
  assert.deepEqual([coach.view.group?.sent, coach.view.group?.of], [new Set(seated.map((p) => my(p).who?.seat)).size, coach.view.group?.of])
  assert(h.stop())
  for (;;) {
    const seen = coach.view.group
    assert(seen)
    const step = nextStep(seen, coach.view.board, null)
    if (step.do !== 'call') break
    assert(h.call(step.seat))
    world.run(500)
    for (const p of seated) assert.equal(my(p).turn?.mine, my(p).who?.seat === step.seat)
  }
  const last = seated.find((p) => my(p).turn?.mine)
  assert(last)
  const san = randomMove(roll, last.board)
  if (san) assert(last.guest.play(san))
  world.run(1500)
  together(coach, ...seated)
  if (san) assert.equal(movesOf(coach.view.board).at(-1)?.san, last.board.sans.at(-1))
}

// RUNS=1000 FROM=5000 npm test: more of them, other ones.
const RUNS = Number(process.env.RUNS ?? 40)
const FROM = Number(process.env.FROM ?? 1)
for (const devices of [1, 2])
  test(`${RUNS} group lessons where everything goes wrong, ${devices} coach device${devices > 1 ? 's' : ''}`, () => {
    for (let seed = FROM; seed < FROM + RUNS; seed++) {
      try {
        chaos(seed, devices)
      } catch (e) {
        throw new Error(`lesson ${seed} with ${devices}: ${(e as Error).message}`, { cause: e })
      }
    }
  })
