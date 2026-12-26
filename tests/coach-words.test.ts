import assert from 'node:assert/strict'
import { test } from 'node:test'
import { newBoard, playMove, type LiveBoard } from '../src/lib/live/board.ts'
import { childLine, groupEars, groupLight, hereSoFar, otherSide, stepWords, studentEars, whyNotAsk } from '../src/lib/live/coachWords.ts'
import type { Answer, Round } from '../src/lib/live/group.ts'
import type { ChildView, GroupView, HostView } from '../src/lib/live/host.ts'
import { inviteFor, inviteNow } from '../src/lib/live/invite.ts'
import { areIn } from '../src/lib/live/words.ts'

// What the coach's screen says about a group: the light, the big button, a line for each child, and what's heard.

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const board = newBoard('here', START, 'w')
const other = newBoard('there', START, 'w')

/** Mia, Leo…: here, unless it's said otherwise (`lost!`: only just). */
const child = (says: string): ChildView => {
  const [name, light = 'here'] = says.split(' ')
  return { seat: name.toLowerCase(), name, light: light.replace('!', '') as ChildView['light'], lately: light.endsWith('!'), screens: light === 'here' ? 1 : 0 }
}
const group = (children: string[], over: Partial<GroupView> = {}): GroupView => {
  const rows = children.map(child)
  return { lesson: 'l', children: rows, joining: 0, stuck: 0, watching: 0, present: rows.filter((c) => c.light === 'here').length, trouble: null, turn: null, round: null, sent: 0, of: 0, ...over }
}
const answer = (san: string, over: Partial<Answer> = {}): Answer => ({ k: 1, moves: san ? [san] : [], sent: 1, why: '', ...over })
const round = (answers: Record<string, Answer> = {}, over: Partial<Round> = {}): Round => ({ id: 1, go: 1, base: board, open: true, answers, called: [], up: null, answer: null, first: null, ...over })
const FIVE = ['Mia', 'Leo', 'Zoe', 'Ben', 'Ava']

test('how many moves are in, said as anyone would', () => {
  assert.deepEqual(
    [[0, 5], [1, 5], [3, 5], [5, 5], [0, 2], [1, 2], [2, 2], [0, 1], [1, 1]].map(([sent, of]) => areIn(sent, of)),
    ['0 of 5 are in', '1 of 5 is in', '3 of 5 are in', 'all 5 are in', '0 of 2 are in', '1 of 2 is in', 'both are in', '0 of 1 are in', '1 of 1 is in'],
  )
})

test('the light: how many are here, and who went a moment ago', () => {
  const says = (children: string[], over: Partial<GroupView> = {}, preview = false) => {
    const { tone, text } = groupLight(group(children, over), preview)
    return `${tone}: ${text}`
  }
  assert.equal(says([]), 'wait: Waiting for the group')
  assert.equal(says([], {}, true), 'wait: Only your own preview is open')
  assert.equal(says([], { joining: 1 }), 'wait: 1 is joining')
  assert.equal(says([], { joining: 3 }), 'wait: 3 are joining')
  assert.equal(says(['Mia']), 'good: 1 here')
  assert.equal(says(FIVE), 'good: 5 here')
  assert.equal(says(FIVE, { joining: 1 }), 'good: 5 here · 1 is joining')
  // Someone whose page is an old one, or whose line only goes one way, needs a word from the coach: that alone, so it fits on a phone.
  assert.equal(says([], { joining: 1, stuck: 1 }), 'wait: 1 can’t get in')
  assert.equal(says(['Mia', 'Leo', 'Zoe lost!'], { stuck: 2 }), 'wait: 2 can’t get in')
  assert.equal(says(FIVE, { stuck: 1, round: round(), sent: 1, of: 5 }), 'good: 1 of 5 is in', 'not in the middle of a question: the card says it')
  // Gone just now: by name while that fits. After a minute it's no news any more, the row says it.
  assert.equal(says(['Mia', 'Leo', 'Zoe', 'Ben', 'Ava lost!']), 'wait: 4 here · lost Ava')
  assert.equal(says(['Mia', 'Leo', 'Zoe', 'Ben lost!', 'Ava lost!'], { joining: 1 }), 'wait: 3 here · lost Ben and Ava')
  assert.equal(says(['Mia', 'Leo', 'Zoe lost!', 'Ben lost!', 'Ava lost!']), 'wait: 2 here · lost 3')
  assert.equal(says(['Mia', 'Leo', 'Zoe', 'Ben', 'Ava lost']), 'good: 4 here')
  assert.equal(says(['Mia', 'Leo', 'Zoe', 'Ben', 'Ava away!']), 'wait: 4 here · Ava’s in another app')
  assert.equal(says(['Mia', 'Leo', 'Zoe', 'Ben away!', 'Ava away!']), 'wait: 3 here · Ben and Ava are in another app')
  assert.equal(says(['Mia', 'Leo', 'Zoe', 'Ben', 'Ava away']), 'good: 4 here')
  assert.equal(says(['Mia', 'Leo', 'Zoe', 'Ben away!', 'Ava lost!']), 'wait: 3 here · lost Ava')
  // Nobody left.
  assert.equal(says(['Mia away', 'Leo away!']), 'wait: Mia and Leo are in another app')
  assert.equal(says(['Mia away', 'Leo lost']), 'wait: Mia’s in another app')
  assert.equal(says(['Mia lost', 'Leo lost!']), 'bad: Lost everyone')
  assert.equal(says(['Mia lost']), 'bad: Lost Mia')
  assert.equal(says(['Mia lost'], { joining: 1 }), 'wait: 1 is joining')
  // This device has only just started up: nobody has been heard yet.
  assert.equal(says(['Mia wait', 'Leo wait']), 'wait: Waiting for the group')
  // While a question is open: how many are in, whoever comes and goes.
  assert.equal(says(FIVE, { round: round(), sent: 0, of: 5 }), 'good: 0 of 5 are in')
  assert.equal(says(['Mia', 'Leo', 'Zoe', 'Ben', 'Ava lost!'], { round: round(), sent: 4, of: 4, joining: 1 }), 'good: All 4 are in')
  assert.equal(says(['Mia', 'Leo'], { round: round(), sent: 2, of: 2 }), 'good: Both are in')
  assert.equal(says(['Mia lost'], { round: round(), sent: 0, of: 0 }), 'bad: Lost Mia', 'with nobody left it says that')
  assert.equal(says(FIVE, { round: round({}, { open: false }), sent: 3, of: 5 }), 'good: 5 here')
})

test('the big button says what it does', () => {
  const asked = group(FIVE, { round: round({ leo: answer('exf3') }), sent: 3, of: 5 })
  assert.equal(stepWords({ do: 'ask' }, asked, null), 'Ask for a move')
  assert.equal(stepWords({ do: 'stop' }, asked, null), 'Time’s up · 3 of 5 are in')
  assert.equal(stepWords({ do: 'stop' }, group([], { round: round() }), null), 'Time’s up')
  assert.equal(stepWords({ do: 'call', seat: 'leo' }, asked, 'Qxd1'), 'Leo’s move: exf3')
  assert.equal(stepWords({ do: 'reveal' }, asked, '1… Qxd1'), 'Show the answer: 1… Qxd1')
  // The coach's screen may be seen by others: the answer isn't named.
  assert.equal(stepWords({ do: 'reveal' }, asked, null), 'Show the answer')
})

test('with the other side to move, “Ask for a move” says whose', () => {
  const ask = (on: LiveBoard, side: 'w' | 'b' = 'w') => stepWords({ do: 'ask' }, group(FIVE), null, otherSide(on, side))
  const [one, two] = [playMove(board, 'e4')!, playMove(playMove(board, 'e4')!, 'e5')!]
  assert.deepEqual([ask(board), ask(one), ask(two), ask({ ...one, at: 0 })], ['Ask for a move', 'Ask for Black’s move', 'Ask for a move', 'Ask for a move'])
  // Whichever side the children look from.
  assert.equal(ask({ ...board, side: 'b' }), 'Ask for a move')
  const black = newBoard('b', START.replace(' w ', ' b '), 'b')
  assert.deepEqual([ask(black, 'b'), ask(playMove(black, 'e5')!, 'b')], ['Ask for a move', 'Ask for White’s move'])
  // Nobody can move there: the button is grey anyway, and says nothing odd.
  assert.equal(ask(newBoard('k', '8/8/8/3q4/8/8/8/K7 w - - 0 1', 'w')), 'Ask for a move')
})

test('why no move can be asked for', () => {
  const over = newBoard('m', 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3', 'w')
  const noKing = newBoard('k', '8/8/8/3q4/8/8/8/K7 w - - 0 1', 'w')
  assert.equal(whyNotAsk(group(['Mia']), board), null)
  assert.equal(whyNotAsk(group([]), board), 'Nobody’s here yet.')
  assert.equal(whyNotAsk(group(['Mia lost']), board), 'Nobody’s here right now.')
  assert.equal(whyNotAsk(group([]), over), 'Nobody’s here yet.', 'the first thing to put right')
  assert.equal(whyNotAsk(group(['Mia']), over), 'The game is over here.')
  assert.equal(whyNotAsk(group(['Mia']), noKing), 'No moves can be played here.')
  // Someone looking at another app for a moment is worth waiting for.
  assert.equal(whyNotAsk(group(['Mia away!'], { present: 1 }), board), null)
})

test('who has come, for the sheet with the link', () => {
  assert.equal(hereSoFar(group([])), null)
  assert.equal(hereSoFar(group(['Mia lost'])), null)
  assert.equal(hereSoFar(group(['Mia', 'Zoe', 'Ben lost'])), 'Here so far: Mia, Zoe')
  // In Zoom, with the board behind it: they haven't got the board.
  assert.equal(hereSoFar(group(['Mia', 'Leo away!', 'Zoe', 'Ava away'])), 'Here so far: Mia, Zoe · in another app: Leo, Ava')
  assert.equal(hereSoFar(group(['Leo away!'], { joining: 1 })), 'In another app: Leo · 1 is joining')
  assert.equal(hereSoFar(group([], { joining: 2 })), '2 are joining')
  assert.equal(hereSoFar(group(['Mia'], { stuck: 1, joining: 1 })), 'Here so far: Mia · 1 can’t get in: they need to tap the link again')
  assert.equal(hereSoFar(group(['Mia', 'Leo'], { joining: 1, watching: 1 })), 'Here so far: Mia, Leo · 1 is joining · 1 more only watching')
})

test('the message for a parent: the link has a line to itself, and it names the button their child will see', () => {
  const link = 'https://example.com/#/solve/liveabcdefgh01234567'
  for (const text of [inviteFor(null, link), inviteFor('Mia', link), inviteNow(link)]) {
    assert.equal(text.split('\n')[1], link)
    assert.equal(text.split(link).length, 2)
    assert.match(text, /press “Join on Zoom”/)
  }
  assert.match(inviteFor(null, link), /^Our group chess lessons are on Zoom\..*type your child’s first name.*If Zoom asks for a name, type it there too\. Once your child hears me/s)
  assert.match(inviteFor('Mia', link), /^Mia’s chess lessons are on Zoom\..*If Zoom asks for a name, type Mia\. Once Mia hears me.*the device Mia will use/s)
  assert.doesNotMatch(inviteFor('Mia', link), /first name/)
  // (Not once they're in Zoom: behind another app, before its sound is on, a phone soon shuts it down.)
  assert.match(inviteNow(link), /Once you hear me, go back/)
})

test('a child’s line: the move, whether it’s the answer, and why', () => {
  const line = (says: string, r: Round | null, on: LiveBoard = board) => {
    const { move, right, why, note } = childLine(child(says), group([says], { round: r }), on, 'e4')
    return [move, right && '✓', why && `“${why}”`, note].filter(Boolean).join(' ')
  }
  // No question: only who isn't here.
  assert.deepEqual(['Mia', 'Mia wait', 'Mia away!', 'Mia away', 'Mia lost!'].map((c) => line(c, null)), ['', '', 'in another app', 'in another app', 'lost connection'])
  // Open: as the moves come in.
  assert.equal(line('Mia', round()), 'thinking…')
  assert.equal(line('Mia wait', round()), '')
  assert.equal(line('Mia away!', round()), 'in another app')
  assert.equal(line('Mia', round({ mia: answer('e4', { sent: 0 }) })), 'e4 ✓ not sent yet')
  assert.equal(line('Mia', round({ mia: answer('e4', { why: 'the middle' }) })), 'e4 ✓ “the middle”')
  assert.equal(line('Mia', round({ mia: answer('d4') })), 'd4')
  // Gone since, but the move is there.
  assert.equal(line('Mia lost!', round({ mia: answer('d4') })), 'd4')
  // An answer that couldn't be played is none.
  assert.equal(line('Mia', round({ mia: answer('') })), 'thinking…')
  // Another go: the move from the first one is there, but hasn't been sent again.
  assert.equal(line('Mia', round({ mia: answer('e4', { why: 'the middle' }) }, { go: 2 })), 'e4 ✓ “the middle” not sent yet')
  // Time's up: sent or not, it counts.
  const up = { open: false }
  assert.equal(line('Mia', round({ mia: answer('e4', { sent: 0 }) }, up)), 'e4 ✓')
  assert.equal(line('Mia', round({}, up)), 'no move')
  assert.equal(line('Mia lost', round({}, up)), 'lost connection')
  // Another position is up: the moves belong to the other one.
  assert.equal(line('Mia', round({ mia: answer('e4') }, up), other), '')
  assert.equal(line('Mia', round({ mia: answer('e4') }, up), playMove(board, 'd4')!), 'e4 ✓', 'moves played on it make no other position')
})

test('what the coach hears of one student: here, and dropped out', () => {
  const heard = (all: string, before?: HostView['student']) => {
    const ears = studentEars(before)
    return all.split(' ').map((now) => ears(now as HostView['student']) ?? '-').join(' ')
  }
  assert.equal(heard('none here here'), '- here -')
  // From Zoom, or the page has only just opened: “in another app” first.
  assert.equal(heard('none away here'), '- - here')
  assert.equal(heard('away away here'), '- - here')
  // To Zoom and back is no news, however often.
  assert.equal(heard('here away here away here'), 'here - - - -')
  // Dropped out, and back: with the link tapped again, the page is “in another app” for a moment.
  assert.equal(heard('here lost here'), 'here lost here')
  assert.equal(heard('here lost away here away here'), 'here lost - here - -')
  assert.equal(heard('here away lost away here'), 'here - lost - here')
  // The student's next lesson, and the coach's device loaded again in the middle of one.
  assert.equal(heard('here none away here'), 'here - - here')
  assert.equal(heard('away here', 'here'), '- -')
  assert.equal(heard('here', 'away'), '-')
  assert.equal(heard('here', 'none'), 'here')
})

test('what the coach hears: the first time someone’s here, someone lost, everyone in', () => {
  let t = 100_000
  const ears = groupEars(group([]))
  const hear = (now: GroupView, wait = 1000) => ears(now, (t += wait))
  assert.equal(hear(group([], { joining: 1 })), null, 'not before there’s a name')
  assert.equal(hear(group(['Mia'])), 'here')
  assert.equal(hear(group(['Mia'])), null)
  assert.equal(hear(group(['Mia', 'Leo', 'Zoe'])), 'here', 'two at once are one sound')
  // To another app and back: nothing. Lost: once; and back, quietly.
  assert.equal(hear(group(['Mia away!', 'Leo', 'Zoe'])), null)
  assert.equal(hear(group(['Mia', 'Leo', 'Zoe'])), null)
  assert.equal(hear(group(['Mia lost!', 'Leo', 'Zoe'])), 'lost')
  assert.equal(hear(group(['Mia lost!', 'Leo lost!', 'Zoe'])), null, 'the coach’s own line: one after the other, one sound')
  assert.equal(hear(group(['Mia', 'Leo', 'Zoe'])), null)
  assert.equal(hear(group(['Mia lost!', 'Leo', 'Zoe']), 11_000), 'lost')
  assert.equal(hear(group(['Mia lost', 'Leo', 'Zoe'])), null)
  // A question: everyone's in. Once, however often it's said, changed or added to after that.
  const ask = (sent: number, of: number, over: Partial<Round> = {}, children = ['Mia', 'Leo', 'Zoe']) => group(children, { round: round({}, over), sent, of })
  assert.equal(hear(ask(0, 3)), null)
  assert.equal(hear(ask(2, 3)), null)
  assert.equal(hear(ask(3, 3)), 'in')
  assert.equal(hear(ask(3, 3)), null)
  assert.equal(hear(ask(3, 4, {}, ['Mia', 'Leo', 'Zoe', 'Ben'])), 'here', 'someone late')
  assert.equal(hear(ask(4, 4, {}, ['Mia', 'Leo', 'Zoe', 'Ben'])), null)
  assert.equal(hear(ask(4, 4, { open: false }, ['Mia', 'Leo', 'Zoe', 'Ben'])), null)
  assert.equal(hear(ask(0, 4, { go: 2 }, ['Mia', 'Leo', 'Zoe', 'Ben'])), null)
  assert.equal(hear(ask(4, 4, { go: 2 }, ['Mia', 'Leo', 'Zoe', 'Ben'])), 'in', 'another go')
  // The last one everybody waited for leaves: then everyone who's left is in.
  assert.equal(hear(ask(3, 4, { id: 2 }, ['Mia', 'Leo', 'Zoe', 'Ben'])), null)
  assert.equal(hear(ask(3, 3, { id: 2 }, ['Mia', 'Leo', 'Zoe', 'Ben lost']), 20_000), 'lost')
  assert.equal(hear(ask(3, 3, { id: 2 }, ['Mia', 'Leo', 'Zoe', 'Ben lost'])), null)
  // Nobody there at all isn't everyone.
  assert.equal(hear(ask(0, 0, { id: 3 }, ['Mia lost', 'Leo lost', 'Zoe lost', 'Ben lost'])), null)
  // This device loads again in the middle: nobody "arrives", and what was in was in.
  const again = groupEars(ask(3, 3, { id: 4 }, ['Mia wait', 'Leo wait', 'Zoe wait']))
  assert.equal(again(ask(3, 3, { id: 4 }), t), null)
})
