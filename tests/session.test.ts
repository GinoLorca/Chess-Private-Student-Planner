import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { page, doc, sleep, until, wait } from './wire-room.ts'
import { fenOf, marksAt } from '../src/lib/live/board.ts'
import { createGuest, type Guest } from '../src/lib/live/guest.ts'
import { parse } from '../src/lib/live/protocol.ts'
import type { LivePosition } from '../src/lib/live/session.ts'

// The coach's live lesson as the app runs it: kept on the device, carried on
// after a reload, handed from one tab or device to another, ended. The pages
// hear each other as in the demo (no server); each "device" has a storage of
// its own.  npm test

Object.assign(doc, { title: 'Planner' })
const beats: ReturnType<typeof setInterval>[] = []
Object.assign(page, {
  location: { origin: 'https://planner.test', pathname: '/', reload: () => assert.fail('the page was reloaded') },
  setInterval: (fn: () => void, ms: number) => {
    beats.push(setInterval(fn, ms))
    return beats.at(-1)
  },
})
const { createLive, GROUP } = await import('../src/lib/live/session.ts')
const { createVisit } = await import('../src/lib/live/visit.ts')
const { openWire } = await import('../src/lib/live/wire.ts')
const { liveLink, liveRoom, markLink, readLiveLink, roomFor, knownRoom } = await import('../src/lib/live/room.ts')

// ---------- Devices and pages ----------

/** Every connection made here, so a page can be gone from one moment to the next, as when it's reloaded. */
const lines: Line[] = []
class Line extends BroadcastChannel {
  gone = false
  constructor(name: string) {
    super(name)
    lines.push(this)
  }
  postMessage(msg: unknown) {
    if (!this.gone) super.postMessage(msg)
  }
  close() {
    this.gone = true
    super.close()
  }
}
Object.assign(globalThis, { BroadcastChannel: Line })
// The pages left open on purpose go with the file: then it ends by itself, and every test in it is reported.
after(() => {
  for (const line of lines) line.close()
  for (const beat of beats) clearInterval(beat)
})
const goneSince = (n: number) => {
  for (const line of lines.slice(n, n + 1)) {
    line.gone = true
    line.onmessage = null
  }
}

/** One connection is down for a while, as on a page a phone has put to sleep. What comes back brings it up again. */
const cutOff = (n: number) => {
  const line = lines[n]
  const hears = line.onmessage
  goneSince(n)
  return () => {
    line.gone = false
    line.onmessage = hears
  }
}

function storage() {
  const map = new Map<string, string>()
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, String(v)),
    removeItem: (k: string) => void map.delete(k),
  } as unknown as Storage & { map: Map<string, string> }
}
type Store = ReturnType<typeof storage>
const app = (device: Store, tab: Store = storage()) => createLive(null, { device: () => device, tab: () => tab })
type App = ReturnType<typeof app>

/** The student's page. */
function student(room: string) {
  const it = { guest: null as unknown as Guest, close: () => {} }
  it.guest = createGuest({ me: `s${Math.floor(performance.now() * 1000).toString(36)}`, now: () => Date.now(), send: (m) => wire.send(m) })
  const wire = openWire(null, room, {
    joined: (on) => it.guest.wire(on),
    message: (raw) => {
      const m = parse(raw)
      if (m) it.guest.receive(m)
    },
  })
  const timer = setInterval(() => it.guest.tick(), 250)
  it.close = () => {
    clearInterval(timer)
    wire.close()
  }
  return it
}
const boardOf = (g: Guest) => {
  const b = g.view().board
  assert(b, 'the student has no board')
  return b
}

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const ENDING = '8/8/8/3k4/8/3K4/3P4/8 w - - 0 1'
const at = (n: number, start = n % 2 ? START : ENDING): LivePosition => ({ key: `p${n}`, start, side: 'w', step: 0, href: `/students/s/lessons/l/coach?p=p${n}`, name: `Lesson 3, #${n}` })
const JOJO = { id: 's1', name: 'JoJo' }
let rooms = 0
const newRoom = () => `room${(++rooms).toString().padStart(12, '0')}`
const is = (live: App, what: string) => live.info()?.phase === what
/** This device runs the board, and the student has it. */
const together = (live: App, s: { guest: Guest }) => () => is(live, 'live') && live.view()?.student === 'here' && s.guest.view().phase === 'live'
const SOON = 6000

// (First: the pages of the other tests set the title too.)
test('the time in the tab’s title, and the title back at the end', async () => {
  const live = app(storage())
  live.goLive({ student: JOJO, room: newRoom(), position: at(1) })
  await until('the title', () => (doc as unknown as Document).title === 'Live 0 min · JoJo', 2000)
  live.end()
  assert.equal((doc as unknown as Document).title, 'Planner')
})

test('the coach’s live lesson', { concurrency: true }, async (t) => {
  await t.test('goes live, both play, another position and back', async () => {
    const room = newRoom()
    const live = app(storage())
    assert.equal(live.info(), null)
    assert.equal(live.running(), false)
    live.goLive({ student: JOJO, room, position: at(1) })
    assert.equal(live.running(), true)
    assert.equal(live.info()?.at?.key, 'p1')
    assert.equal(live.info()?.justMe, false)
    const s = student(room)
    await until('the student has the board', together(live, s), SOON)
    assert.equal(boardOf(s.guest).start, START)
    assert(live.play('e4'))
    await until('the coach’s move is there', () => boardOf(s.guest).sans.length === 1, 1000)
    assert(s.guest.play('e5'))
    assert(s.guest.marks({ arrows: [{ startSquare: 'g1', endSquare: 'f3', color: '#3b9cff' }] }))
    await until('the student’s move and arrow are there', () => live.view()!.board.sans.length === 2 && marksAt(live.view()!.board, 'student').arrows.length === 1, 1000)

    // On to the next position: nothing of the first one is on it.
    assert(live.share(at(2)))
    assert.equal(live.info()?.at?.key, 'p2')
    await until('the next position is there', () => boardOf(s.guest).start === ENDING, 1000)
    assert.equal(boardOf(s.guest).sans.length, 0)
    assert(live.play('Ke3'))
    // And back: as it was left.
    assert(live.share(at(1)))
    await until('the first position is back', () => boardOf(s.guest).start === START, 1000)
    assert.deepEqual(boardOf(s.guest).sans, ['e4', 'e5'])
    assert.equal(marksAt(boardOf(s.guest), 'student').arrows.length, 1)
    // Or exactly as the coach is looking at it: what's the same stays, a different move takes the place of the rest, and that can be undone.
    assert(live.share(at(1), ['e4']))
    await until('after the first move, the second still to come', () => boardOf(s.guest).at === 1 && boardOf(s.guest).sans.length === 2, 1000)
    assert(live.share(at(1), ['e4', 'c5']))
    await until('after another second move', () => boardOf(s.guest).sans.join() === 'e4,c5' && boardOf(s.guest).at === 2, 1000)
    assert.deepEqual(live.view()?.undo, { by: 'coach', label: '1...c5' })
    assert(live.undo())
    await until('the student’s move is back', () => boardOf(s.guest).sans.join() === 'e4,e5', 1000)
    // Moves that can't be played there change nothing.
    assert.equal(live.share(at(2), ['Qh5']), false)
    assert.equal(live.info()?.at?.key, 'p1')

    live.end()
    assert.equal(live.info(), null)
    assert.equal(live.view(), null)
    await until('the student knows it’s over', () => s.guest.view().phase === 'ended', 2000)
    s.close()
  })

  await t.test('reloaded in the middle: carries on, with everything it knew', async () => {
    const room = newRoom()
    const device = storage()
    const tab = storage()
    let live = app(device, tab)
    const mine = lines.length
    live.look({ skin: 'neon' })
    live.goLive({ student: JOJO, room, position: at(1) })
    const s = student(room)
    await until('live', together(live, s), SOON)
    live.play('d4')
    live.share(at(2))
    live.side('b')
    live.justMe(true)
    await until('the second position is there', () => boardOf(s.guest).side === 'b', 1000)
    const before = live.info()!

    // The page is gone from one moment to the next; the student plays on meanwhile.
    goneSince(mine)
    assert(s.guest.play('Kc3'))
    live = app(device, tab)
    live.resume()
    assert.equal(live.info()?.phase, 'starting')
    assert.equal(live.info()?.at?.key, 'p2')
    assert.equal(live.info()?.at?.href, at(2).href)
    assert.equal(live.info()?.justMe, true)
    assert.equal(live.info()?.startedAt, before.startedAt)
    await until('live again', together(live, s), SOON)
    assert.equal(s.guest.view().look.skin, 'neon')
    assert.equal(live.view()?.board.side, 'b')
    await until('the student’s move is there', () => live.view()!.board.sans[0] === 'Kc3', 2000)
    live.play('Kc5')
    await until('and the coach’s after it', () => boardOf(s.guest).sans.join() === 'Kc3,Kc5', 1000)
    live.share(at(1))
    await until('the first position, as it was left before the reload', () => boardOf(s.guest).sans[0] === 'd4', 1000)
    live.end()
    assert.equal(device.map.has('live-lesson'), false)
    const again = app(device, tab)
    again.resume()
    assert.equal(again.info(), null, 'an ended lesson doesn’t come back')
    s.close()
  })

  await t.test('reloaded within a second of going live', async () => {
    const room = newRoom()
    const device = storage()
    app(device).goLive({ student: JOJO, room, position: at(1) })
    const live = app(device)
    live.resume()
    assert.equal(live.info()?.at?.key, 'p1')
    const s = student(room)
    await until('the student has the board', () => s.guest.view().board?.start === START, SOON)
    live.end()
    s.close()
  })

  await t.test('a second tab looks on, takes over, and the first steps back', async () => {
    const room = newRoom()
    const device = storage()
    const first = app(device)
    first.goLive({ student: JOJO, room, position: at(1) })
    const s = student(room)
    await until('live', together(first, s), SOON)
    first.play('c4')
    const second = app(device)
    second.resume()
    await until('the second tab hears the first', () => is(second, 'elsewhere') && second.info()!.otherHere, SOON)
    assert.equal(is(first, 'live'), true)
    assert.equal(second.share(at(2)), false, 'nothing is sent from a tab that only looks on')
    second.takeOver()
    await until('handed over', () => is(second, 'live') && is(first, 'elsewhere'), SOON)
    assert.deepEqual(second.view()!.board.sans, ['c4'])
    assert.equal(second.info()?.at?.key, 'p1')
    second.play('e5')
    await until('the student follows the second', () => boardOf(s.guest).sans.length === 2, 1000)
    // The first is told to put it away: the kept copy belongs to the second.
    first.dismiss()
    assert(device.map.has('live-lesson'))
    second.end()
    assert.equal(device.map.has('live-lesson'), false)
    await until('over', () => s.guest.view().phase === 'ended', 2000)
    s.close()
  })

  await t.test('another device takes over: the board comes along, and which position it is can be found', async () => {
    const room = newRoom()
    const ipad = app(storage())
    ipad.goLive({ student: JOJO, room, position: at(1) })
    const s = student(room)
    await until('live', together(ipad, s), SOON)
    ipad.play('e4')
    const mac = app(storage())
    mac.goLive({ student: JOJO, room, position: at(2) })
    await until('the Mac is told of the iPad', () => is(mac, 'elsewhere'), SOON)
    assert.equal(boardOf(s.guest).start, START, 'the student saw nothing of it')
    mac.takeOver()
    await until('handed over', () => is(mac, 'live') && is(ipad, 'elsewhere'), SOON)
    assert.deepEqual(mac.view()!.board.sans, ['e4'])
    assert.equal(mac.info()?.at, null)
    assert.equal(mac.info()?.boardId, mac.boardOf(at(1)))
    mac.place(at(1))
    assert.equal(mac.info()?.at?.key, 'p1')
    // Ended on the Mac: over on the iPad too.
    mac.end()
    await until('over on both', () => ipad.info() === null && s.guest.view().phase === 'ended', 2000)
    s.close()
  })

  await t.test('live with another student: the first one’s lesson ends', async () => {
    const [a, b] = [newRoom(), newRoom()]
    const live = app(storage())
    live.goLive({ student: JOJO, room: a, position: at(1) })
    const one = student(a)
    await until('live', together(live, one), SOON)
    live.goLive({ student: { id: 's2', name: 'Liam' }, room: b, position: at(2) })
    assert.equal(live.info()?.student.name, 'Liam')
    await until('the first is over', () => one.guest.view().phase === 'ended', 2000)
    const two = student(b)
    await until('the second has the board', () => two.guest.view().board?.start === ENDING, SOON)
    // And again with the first, on the same link.
    live.goLive({ student: JOJO, room: a, position: at(2) })
    await until('back with the first', () => one.guest.view().phase === 'live' && boardOf(one.guest).start === ENDING, SOON)
    live.end()
    one.close()
    two.close()
  })

  await t.test('forgotten: hours without a move', async () => {
    const device = storage()
    const live = app(device)
    live.goLive({ student: JOJO, room: newRoom(), position: at(1) })
    const kept = JSON.parse(device.map.get('live-lesson')!) as { usedAt: number }
    live.end()
    const reopened = (hoursAgo: number, change: object = {}) => {
      device.map.set('live-lesson', JSON.stringify({ ...kept, ...change, usedAt: Date.now() - hoursAgo * 3600_000 }))
      const next = app(device)
      const running = next.running()
      next.resume()
      const back = next.info() !== null
      next.end()
      return { running, back, left: device.map.has('live-lesson') }
    }
    assert.deepEqual(reopened(2), { running: true, back: true, left: false })
    assert.deepEqual(reopened(4), { running: false, back: false, left: false })
  })

  await t.test('left open until it is forgotten: a page waiting on the link isn’t told it’s over', async () => {
    const room = newRoom()
    const device = storage()
    const live = app(device)
    live.goLive({ student: JOJO, room, position: at(1) })
    const kept = JSON.parse(device.map.get('live-lesson')!) as object
    live.end()
    // Last used three hours ago, but for a few seconds.
    device.map.set('live-lesson', JSON.stringify({ ...kept, usedAt: Date.now() - 3 * 3600_000 + 5000 }))
    const next = app(device)
    next.resume()
    const s = student(room)
    await until('live', together(next, s), SOON)
    await until('forgotten', () => next.info() === null, 8000)
    assert.equal(device.map.has('live-lesson'), false)
    await wait(1000)
    assert.notEqual(s.guest.view().phase, 'ended')
    s.close()
  })

  await t.test('hidden in a second tab: the tab that runs the lesson still has its copy', async () => {
    const room = newRoom()
    const device = storage()
    const first = app(device)
    first.goLive({ student: JOJO, room, position: at(1) })
    await until('live', () => is(first, 'live'), SOON)
    const second = app(device)
    second.resume()
    await until('the second looks on', () => is(second, 'elsewhere'), SOON)
    second.dismiss()
    // As browsers do, for every tab but the one that did it.
    page.dispatchEvent(Object.assign(new Event('storage'), { key: 'live-lesson', newValue: null }))
    assert(device.map.has('live-lesson'))
    first.end()
    assert.equal(device.map.has('live-lesson'), false)
  })

  await t.test('sent after trying something out: only the moves asked for', async () => {
    const room = newRoom()
    const live = app(storage())
    live.goLive({ student: JOJO, room, position: at(1) })
    await until('live', () => is(live, 'live'), SOON)
    live.play('e4')
    live.play('e5')
    assert.equal(live.view()!.trying, true)
    assert(live.share(at(1), ['e4']))
    assert.deepEqual(live.view()!.board.sans, ['e4'])
    const s = student(room)
    await until('there', together(live, s), SOON)
    assert.deepEqual(boardOf(s.guest).sans, ['e4'])
    live.end()
    s.close()
  })

  await t.test('whatever is found on the device, the app opens', () => {
    const device = storage()
    const live = app(device)
    live.goLive({ student: JOJO, room: newRoom(), position: at(1) })
    live.share(at(2))
    const good = JSON.parse(device.map.get('live-lesson')!) as Record<string, unknown>
    live.end()
    const tries: unknown[] = [null, 1, 'x', [], {}, { ...good, v: 2 }, { ...good, room: '../../x' }, { ...good, host: null }, { ...good, host: { ...(good.host as object), board: { id: 'x' } } }, { ...good, student: 'JoJo' }]
    for (const x of tries) {
      device.map.set('live-lesson', JSON.stringify(x))
      const next = app(device)
      assert.equal(next.running(), false)
      next.resume()
      assert.equal(next.info(), null, JSON.stringify(x)?.slice(0, 80))
    }
    device.map.set('live-lesson', '{"v":1,')
    app(device).resume()
    // Only a part of it that isn't right: that part is left out.
    device.map.set('live-lesson', JSON.stringify({ ...good, positions: { ...(good.positions as object), bad: { key: 1 } }, sides: { p1: 'x', p2: 'b' }, boards: 7, look: 3 }))
    const next = app(device)
    next.resume()
    assert.equal(next.info()?.at?.key, 'p2')
    next.end()
  })

  await t.test('nothing can be kept on the device: the lesson works all the same', async () => {
    const none = () => {
      throw new Error('storage is off')
    }
    const live = createLive(null, { device: none, tab: none })
    live.resume()
    assert.equal(live.running(), false)
    const room = newRoom()
    live.goLive({ student: JOJO, room, position: at(1) })
    const s = student(room)
    await until('live', together(live, s), SOON)
    live.play('e4')
    await until('the move is there', () => fenOf(boardOf(s.guest)).includes('4P3'), 1000)
    live.end()
    assert.equal(live.info(), null)
    s.close()
  })

  await t.test('the screens hear only what matters to them', async () => {
    const room = newRoom()
    const live = app(storage())
    live.goLive({ student: JOJO, room, position: at(1) })
    const s = student(room)
    await until('live', together(live, s), SOON)
    await wait(600)
    const info = live.info()
    const view = live.view()
    live.play('e4')
    assert.equal(live.info(), info, 'a move is no news to the page around the board')
    assert.notEqual(live.view(), view)
    const calm = live.view()
    await wait(1500)
    assert.equal(live.info(), info)
    assert.equal(live.view(), calm, 'nothing happened, nothing is drawn again')
    live.end()
    s.close()
  })
})

// ---------- A group ----------

/** A child's page as the app runs it: with what it keeps in its tab, and on the device. */
const childPage = (room: string, device: Store = storage(), tab: Store = storage()) => createVisit(null, room, false, { device: () => device, tab: () => tab })
type ChildPage = ReturnType<typeof childPage>
const mineOf = (p: ChildPage) => {
  const g = p.view().group
  assert(g, 'the page isn’t in a group')
  return g
}
const namesOf = (live: App) => live.view()?.group?.children.map((c) => c.name) ?? []

test('a group lesson, as the app runs it', { concurrency: true }, async (t) => {
  await t.test('names, a question, the coach’s app and a child’s page loaded again in the middle of it', async () => {
    const room = newRoom()
    const [device, tab, phone, phoneTab] = [storage(), storage(), storage(), storage()]
    let live = app(device, tab)
    const coachLine = lines.length
    live.goLive({ student: GROUP, room, position: at(1) })
    assert.equal(live.info()?.group, true)
    assert.equal(live.info()?.student.name, 'Group')
    assert.equal(JSON.parse(device.map.get('live-lesson')!).v, 2, 'an app from before groups leaves it alone')
    const miaLine = lines.length
    let mia = childPage(room, phone, phoneTab)
    const leo = childPage(room)
    await until('both have the board', () => [mia, leo].every((p) => p.view().group && p.view().board?.start === START), SOON)
    assert.equal(mia.knownName(), null)
    assert.equal(mia.enter(' ! '), false)
    assert.equal(mia.knownName(), null)
    assert(mia.enter('Mia'))
    assert(leo.enter('Leo'))
    assert.equal(mia.knownName(), 'Mia')
    await until('both are on the list', () => namesOf(live).length === 2, 2000)
    assert(live.ask())
    assert.equal(live.play('e4'), false, 'the board stands still while a question is open')
    await until('the question is there', () => mineOf(mia).round?.open === true && mineOf(leo).round?.open === true, 1000)
    assert(mia.answer('e4'))
    assert(mia.why('It takes the middle'))
    assert(mia.done())
    await until('Mia’s move is in', () => live.view()?.group?.sent === 1 && mineOf(mia).isIn, 2000)

    // The link tapped again in the chat: a page of its own, in another tab of the same phone.
    const twice = childPage(room, phone, storage())
    await until('Mia goes on there', () => twice.view().group !== null, SOON)
    assert.deepEqual([mineOf(twice).who?.name, mineOf(twice).move, mineOf(twice).why, mineOf(twice).sent, mineOf(twice).isIn], ['Mia', 'e4', 'It takes the middle', true, true])
    goneSince(lines.length - 1)
    // On a device of the coach's every tab is another child, to try things out.
    const look = createVisit(null, room, true, { device: () => phone, tab: storage })
    await until('the coach’s own look', () => look.view().group !== null, SOON)
    assert.equal(look.view().group?.who, null)
    goneSince(lines.length - 1)

    // Both pages gone from one moment to the next.
    goneSince(miaLine)
    mia = childPage(room, phone, phoneTab)
    assert.deepEqual([mineOf(mia).who?.name, mineOf(mia).move, mineOf(mia).why, mineOf(mia).sent], ['Mia', 'e4', 'It takes the middle', true], 'at once, before a word was heard')
    goneSince(coachLine)
    live = app(device, tab)
    live.resume()
    assert.deepEqual([live.info()?.group, live.info()?.phase, namesOf(live)], [true, 'starting', namesOf(live)])
    assert.equal(namesOf(live).length, 2)
    assert.deepEqual([live.view()?.group?.sent, live.view()?.group?.of], [1, 2], 'Leo hasn’t been heard yet, but isn’t forgotten')
    assert(leo.answer('d4'))
    await until('live again, with both moves', () => is(live, 'live') && live.view()?.group?.of === 2 && Object.keys(live.view()?.group?.round?.answers ?? {}).length === 2, SOON)
    assert(live.stop())
    const seat = live.view()!.group!.children.find((c) => c.name === 'Mia')!.seat
    assert(live.call(seat))
    await until('Mia is at the board', () => mineOf(mia).turn?.mine === true && mineOf(leo).round?.up?.san === 'e4', 1000)
    assert.equal(live.view()?.group?.round?.answers[seat].why, 'It takes the middle')
    assert(mia.play('e5', { id: mia.view().board!.id, at: 1, moves: 'e4' }))
    await until('Mia’s move on the board is on the coach’s', () => live.view()?.board.sans.join() === 'e4,e5', 1000)
    assert.deepEqual(live.view()?.undo, null)
    // The pieces back, and the same question once more: both moves are still in place.
    const { id } = live.view()!.group!.round!
    assert(live.call(null))
    await until('Mia has given the pieces back', () => mineOf(mia).turn === null, 1000)
    assert(live.again())
    await until('asked again', () => mineOf(mia).round?.open === true && mineOf(leo).round?.open === true, 1000)
    const { round } = live.view()!.group!
    assert.deepEqual([round?.id, round?.go, Object.values(round?.answers ?? {}).flatMap((a) => a.moves).sort()], [id, 2, ['d4', 'e4']])
    assert(live.stop())
    assert(live.reveal('d4'))
    await until('the answer', () => mineOf(leo).round?.answer === 'd4', 1000)

    // Over: nothing is left on the coach's device, and on the child's only the child's own name.
    live.end()
    assert.equal(device.map.size, 0)
    await until('the children know', () => mia.view().phase === 'ended' && leo.view().phase === 'ended', 2000)
    assert.deepEqual([...phoneTab.map.keys()], [])
    assert.deepEqual([...phone.map.entries()], [['live-name', 'Mia']])

    // Next week, on the same link.
    live = app(device, tab)
    live.goLive({ student: GROUP, room, position: at(2) })
    await until('a lesson again', () => mia.view().phase === 'live' && mia.view().board?.start === ENDING, SOON)
    assert.equal(mineOf(mia).who, null, 'nobody walks in without a tap')
    assert.deepEqual(namesOf(live), [])
    assert(mia.enter(mia.knownName()!))
    await until('Mia is in', () => namesOf(live).join() === 'Mia', 2000)
    live.end()
  })

  await t.test('another device takes over in the middle of a question; a lesson with a student ends the group’s', async () => {
    const [room, other] = [newRoom(), newRoom()]
    const ipad = app(storage())
    ipad.goLive({ student: GROUP, room, position: at(1) })
    const mia = childPage(room)
    await until('there', () => mia.view().group !== null, SOON)
    mia.enter('Mia')
    await until('on the list', () => namesOf(ipad).length === 1, 2000)
    ipad.ask()
    await until('asked', () => mineOf(mia).round?.open === true, 1000)
    mia.answer('Nf3')
    await until('in', () => mineOf(mia).isIn, 2000)
    const mac = app(storage())
    mac.goLive({ student: GROUP, room, position: at(2) })
    await until('the Mac is told of the iPad', () => is(mac, 'elsewhere'), SOON)
    mac.takeOver()
    await until('handed over, with the question and the move', () => is(mac, 'live') && is(ipad, 'elsewhere') && mac.view()?.group?.children[0]?.name === 'Mia' && Object.values(mac.view()?.group?.round?.answers ?? {})[0]?.moves[0] === 'Nf3', SOON)
    assert.equal(mac.view()?.group?.round?.open, true)
    assert.equal(mac.info()?.at, null)
    mac.place(at(1))
    assert.equal(mac.info()?.at?.key, 'p1')
    // The coach's own choice of side for a position isn't put down while the board stands still.
    assert.equal(mac.side('b'), false)
    mac.stop()
    mac.share(at(2))
    mac.share(at(1))
    assert.equal(mac.view()?.board.side, 'w')

    mac.goLive({ student: JOJO, room: other, position: at(1) })
    assert.deepEqual([mac.info()?.group, mac.view()?.group], [false, null])
    await until('over for the group', () => mia.view().phase === 'ended', 2000)
    mac.end()
  })

  await t.test('ended here, but the line was down: “Go live” is a new lesson; on a device that knows nothing of that, the old one is offered', async () => {
    const room = newRoom()
    const [device, tab] = [storage(), storage()]
    let live = app(device, tab)
    const line = lines.length
    live.goLive({ student: GROUP, room, position: at(1) })
    const mia = childPage(room)
    await until('there', () => mia.view().group !== null, SOON)
    mia.enter('Mia')
    await until('on the list', () => namesOf(live).length === 1, 2000)
    goneSince(line)
    live.end()
    await sleep(600)
    assert.equal(mineOf(mia).who?.name, 'Mia', 'the child’s page hasn’t heard of the end')

    // Another device: the lesson is still on, as far as anyone there can tell.
    const mac = app(storage())
    mac.goLive({ student: GROUP, room, position: at(2) })
    await until('offered', () => is(mac, 'elsewhere'), SOON)
    assert.equal(mac.info()?.otherHere, false)
    mac.dismiss()

    // This one ended it. (Loaded again before the new one is up, it still knows.)
    live.goLive({ student: GROUP, room, position: at(2) })
    goneSince(lines.length - 1)
    live = app(device, tab)
    live.resume()
    await until('a new lesson', () => is(live, 'live') && live.view()?.group?.joining === 1, SOON)
    assert.deepEqual([namesOf(live), mineOf(mia).who], [[], null])
    live.end()
  })

  await t.test('a copy that isn’t right counts as none; one from before the update opens as it was', () => {
    const device = storage()
    const live = app(device)
    live.goLive({ student: GROUP, room: newRoom(), position: at(1) })
    const good = JSON.parse(device.map.get('live-lesson')!) as { host: { group: object } } & Record<string, unknown>
    live.end()
    const open = (x: unknown) => {
      device.map.set('live-lesson', JSON.stringify(x))
      const next = app(device)
      const running = next.running()
      next.resume()
      const group = next.info()?.group
      next.end()
      return [running, group]
    }
    assert.deepEqual(open(good), [true, true])
    const group = good.host.group
    for (const bad of [undefined, null, 7, {}, { ...group, children: 'x' }, { ...group, round: 3 }, { ...group, lesson: '' }]) assert.deepEqual(open({ ...good, host: { ...good.host, group: bad } }), [false, undefined], JSON.stringify(bad))
    const { group: _, ...host } = good.host
    assert.deepEqual(open({ ...good, v: 1, student: JOJO, host }), [true, false])
    assert.deepEqual(open({ ...good, v: 3 }), [false, undefined])
  })

  await t.test('nothing can be kept on the child’s device: the lesson works all the same', async () => {
    const none = () => {
      throw new Error('storage is off')
    }
    const room = newRoom()
    const live = app(storage())
    live.goLive({ student: GROUP, room, position: at(1) })
    const p = createVisit(null, room, false, { device: none, tab: none })
    await until('there', () => p.view().group !== null, SOON)
    assert.equal(p.knownName(), null)
    assert(p.enter('Zoë'))
    await until('on the list', () => namesOf(live).join() === 'Zoë', 2000)
    live.end()
  })

  await t.test('what a page finds in its tab, or on its device, is checked', async () => {
    const room = newRoom()
    const [device, tab] = [storage(), storage()]
    const live = app(storage())
    live.goLive({ student: GROUP, room, position: at(1) })
    const line = lines.length
    const p = childPage(room, device, tab)
    await until('there', () => p.view().group !== null, SOON)
    p.enter('Ben')
    const good = JSON.parse(tab.map.get('live-visit')!) as Record<string, unknown>
    goneSince(line)
    const again = (x: unknown, where = room) => {
      const store = storage()
      store.map.set('live-visit', typeof x === 'string' ? x : JSON.stringify(x))
      const n = lines.length
      const page = childPage(where, storage(), store)
      goneSince(n)
      return page.view().group?.who?.name
    }
    assert.equal(again(good), 'Ben')
    assert.equal(again(good, newRoom()), undefined, 'another link')
    for (const bad of ['{', 'null', '7', { ...good, heardAt: Date.now() - 2 * 3600_000 }, { ...good, heardAt: Date.now() + 60_000 }, { ...good, state: { v: 9 } }, { ...good, pending: 'x' }]) assert.equal(again(bad), undefined, JSON.stringify(bad).slice(0, 80))
    for (const who of [null, 7, { lesson: 'x', name: '<b>' }, { lesson: '', name: 'Ben' }, { lesson: 'someotherlesson', name: 'Ben' }]) assert.equal(again({ ...good, who }), undefined, JSON.stringify(who))
    device.map.set('live-name', '<img>')
    assert.equal(childPage(newRoom(), device).knownName(), null)

    const child = JSON.parse(device.map.get('live-child')!) as Record<string, unknown>
    const knows = (x: unknown) => {
      const store = storage()
      store.map.set('live-child', typeof x === 'string' ? x : JSON.stringify(x))
      return childPage(room, store)
    }
    const pages = [child, '{', 'null', '7', '[]', { ...child, name: '<b>' }, { ...child, name: undefined }, { ...child, lesson: 'a b' }, { ...child, lesson: 'someotherlesson' }, { ...child, answer: { round: 1 } }, { ...child, answer: 'e4' }].map(knows)
    await until('all of them there', () => pages.every((p) => p.view().group !== null), SOON)
    assert.deepEqual(pages.map((p) => p.view().group?.who?.name), ['Ben', ...pages.slice(1).map(() => undefined)])
    live.end()
  })
})

// (Not among the others: every page in here has the same `document`.)
const sight = (state: 'visible' | 'hidden') => {
  doc.visibilityState = state
  doc.dispatchEvent(new Event('visibilitychange'))
}

test('a child’s page out of sight: the coach’s light says so, and the child is waited for', async () => {
  const room = newRoom()
  const live = app(storage())
  live.goLive({ student: GROUP, room, position: at(1) })
  const mia = childPage(room)
  await until('there', () => mia.view().group !== null, SOON)
  // A phone's keyboard puts a space after a word it has finished by itself.
  assert(mia.enter('Mia '))
  assert.equal(mia.knownName(), 'Mia', 'next time one tap is enough')
  const light = () => live.view()?.group?.children[0]?.light
  await until('on the list', () => light() === 'here', 2000)
  live.ask()
  try {
    sight('hidden')
    await until('in another app', () => light() === 'away', 2000)
    assert.equal(live.view()?.group?.of, 1)
  } finally {
    sight('visible')
  }
  await until('back', () => light() === 'here', 2000)
  page.dispatchEvent(new Event('pagehide'))
  await until('closed, or loading again', () => light() === 'away', 2000)
  page.dispatchEvent(new Event('pageshow'))
  live.end()
})

test('back on the tab that was opened first, after the next question was answered on the second', async () => {
  for (const [reached, asleep] of [
    [true, true],
    [false, true],
    [true, false],
  ]) {
    const [room, phone, tab] = [newRoom(), storage(), storage()]
    const live = app(storage())
    live.goLive({ student: GROUP, room, position: at(1) })
    const firstLine = lines.length
    let first = childPage(room, phone, tab)
    await until('there', () => first.view().group !== null, SOON)
    assert(first.enter('Mia'))
    await until('on the list', () => namesOf(live).length === 1, 2000)
    assert(live.ask())
    await until('the first question', () => mineOf(first).round?.open === true, 1000)
    assert(first.answer('e4'))
    assert(first.done())
    await until('the first answer is in', () => live.view()?.group?.sent === 1, 2000)

    // The phone puts that tab to sleep, or shuts it down; the link in the chat is tapped again.
    const wake = cutOff(firstLine)
    const secondLine = lines.length
    const second = childPage(room, phone)
    await until('Mia goes on there', () => second.view().group?.who?.name === 'Mia', SOON)
    assert(live.stop())
    assert(live.ask())
    await until('the next question', () => mineOf(second).round?.open === true && mineOf(second).move === null, 2000)
    if (!reached) goneSince(secondLine)
    assert(second.answer('d4'))
    assert(second.done())
    if (reached) await until('the second answer is in', () => live.view()?.group?.sent === 1, 2000)
    goneSince(secondLine)

    // The first one asks the device while it hasn't heard of that question yet, and again once it has. Until then what's there stays as it is.
    if (asleep) {
      wake()
      doc.dispatchEvent(new Event('visibilitychange'))
    } else first = childPage(room, phone, tab)
    await until(reached ? 'the answer is known there' : 'the answer that never left the other tab is known there', () => mineOf(first).move === 'd4', SOON)
    await until('and is in', () => mineOf(first).isIn && live.view()?.group?.sent === 1, 2000)
    assert.equal(mineOf(first).elsewhere, false)
    assert(live.stop())
    live.end()
  }
})

test('the link tapped again: the tab behind hangs up, and joins again when it’s looked at', async () => {
  const [room, laptop, tab] = [newRoom(), storage(), storage()]
  const live = app(storage())
  live.goLive({ student: GROUP, room, position: at(1) })
  const line = lines.length
  const first = childPage(room, laptop, tab)
  await until('there', () => first.view().group !== null, SOON)
  assert(first.enter('Mia'))
  await until('on the list', () => namesOf(live).length === 1, 2000)
  assert(live.ask())
  await until('the question', () => mineOf(first).round?.open === true, 1000)
  assert(first.answer('e4'))
  const child = () => JSON.parse(laptop.map.get('live-child') ?? 'null') as { lesson: string; name: string; answer: { k: number; moves: string[] } | null }
  /** Another page of this device puts something by: every page but that one hears of it. */
  const elsewhere = (x: unknown, key = 'live-child') => {
    const newValue = typeof x === 'string' ? x : JSON.stringify(x)
    laptop.map.set(key, newValue)
    page.dispatchEvent(Object.assign(new Event('storage'), { key, newValue }))
  }
  const good = child()
  assert.deepEqual([good.name, good.answer?.moves], ['Mia', ['e4']])
  try {
    // In sight it stays, whatever goes on elsewhere (two windows side by side).
    elsewhere({ ...good, page: 'other' })
    assert.equal(lines[line].gone, false)
    sight('hidden')
    // Another child on the same computer, another lesson, another app's business, nonsense: no reason to go.
    for (const x of [{ ...good, name: 'Leo' }, { ...good, lesson: 'someotherlesson' }, 'null', '{', '7']) elsewhere(x)
    elsewhere(good, 'live-name')
    assert.equal(lines[line].gone, false)
    // The same child, with another move by now.
    const newer = { ...good, page: 'other', answer: { ...good.answer!, k: good.answer!.k + 1000, moves: ['d4'] } }
    elsewhere(newer)
    assert.equal(lines[line].gone, true, 'hung up')
    assert.equal(first.view().closed, false, 'but it doesn’t look closed: it isn’t seen until it has joined again')
    elsewhere(newer)
  } finally {
    sight('visible')
  }
  // Back: joined again, with the newer move, which it hasn't written over.
  assert.equal(lines.length, line + 2)
  await until('the newer move', () => mineOf(first).move === 'd4' && mineOf(first).isIn, SOON)
  assert.deepEqual(child().answer?.moves, ['d4'])
  // Now the other tab is the one behind, and is told so.
  assert.notDeepEqual(child(), { ...good, page: 'other', answer: child().answer })
  live.end()
})

test('one student’s page: kept while it’s out of sight, and only then', async () => {
  const [room, tab] = [newRoom(), storage()]
  const live = app(storage())
  live.goLive({ student: JOJO, room, position: at(1) })
  const line = lines.length
  const p = childPage(room, storage(), tab)
  await until('there', () => p.view().board !== null && live.view()?.student === 'here', SOON)
  assert.equal(tab.map.has('live-visit'), false)
  try {
    sight('hidden')
    live.play('e4')
    await until('the coach’s move, unseen', () => p.view().board?.sans.length === 1, 2000)
    // The phone shuts it down, without a word.
    goneSince(line)
  } finally {
    doc.visibilityState = 'visible'
  }
  const again = childPage(room, storage(), tab)
  assert.deepEqual(again.view().board?.sans, ['e4'], 'at once, before a word was heard')
  await until('there again', () => again.view().phase === 'live', SOON)
  assert.equal(tab.map.has('live-visit'), false)
  // Loaded again while it's being looked at.
  page.dispatchEvent(new Event('pagehide'))
  assert(tab.map.has('live-visit'))
  page.dispatchEvent(new Event('pageshow'))
  live.end()
})

test('a phone that shut the app down in the background', async () => {
  // Its storage for the visit comes back with the app (lib/resume.ts); a page out of sight waits a little longer before it speaks.
  const device = storage()
  const tab = storage()
  const room = newRoom()
  const n = lines.length
  app(device, tab).goLive({ student: JOJO, room, position: at(1) })
  const s = student(room)
  await until('the board is there', () => s.guest.view().board !== null, SOON)
  goneSince(n)
  doc.visibilityState = 'hidden'
  const live = app(device, tab)
  live.resume()
  doc.visibilityState = 'visible'
  doc.dispatchEvent(new Event('visibilitychange'))
  await until('live again', together(live, s), SOON)
  assert.equal(s.guest.view().coachAway, false)
  live.end()
  s.close()
})

test('a student’s link', async () => {
  const room = await roomFor('coach-1', 'student-1')
  assert.match(room, /^[a-z0-9]{16}$/)
  assert.equal(await roomFor('coach-1', 'student-1'), room)
  assert.equal(knownRoom('coach-1', 'student-1'), room)
  assert.equal(knownRoom('coach-1', 'student-9'), null)
  assert.notEqual(await roomFor('coach-1', 'student-2'), room)
  assert.notEqual(await roomFor('coach-2', 'student-1'), room)
  // As the database works it out too (0017_zoom_link.sql, tried on a real one): the parents have these links, and the Zoom button depends on both being the same.
  const coach = '11111111-1111-4111-8111-111111111111'
  assert.deepEqual([await roomFor(coach, 'group'), await roomFor(coach, '22222222-2222-4222-8222-222222222222')], ['d7jcp0lp23xy1ve2', 'bnk3mp9jd0z5dy2e'])
  const link = liveLink(room)
  assert.equal(link, `https://planner.test/#/solve/live${room}`)
  const code = link.split('#/solve/')[1]
  // However it comes out of a chat.
  for (const ending of ['', '.', ')', '%20', '?utm_source=zoom', '%E2%80%9D', ' see you']) assert.equal(liveRoom(code + ending), room, ending)
  assert.equal(liveRoom(code.toUpperCase()), room)
  // Not a lesson: a puzzle's link, short or long; a room cut short or run on.
  for (const other of ['abc123', 'N4IgzgLgTg', code.slice(0, -1), `${code}x`, '', '%E0%A4%A']) assert.equal(liveRoom(other), null, other)
  // The one for Zoom's chat: the same room, for someone who's on Zoom. An ending that was cut off or run on is the plain link.
  assert.equal(liveLink(room, true), `${link}-in`)
  for (const ending of ['', '.', '%20', '?utm_source=zoom', ' see you']) assert.deepEqual(readLiveLink(`${code}-in${ending}`), { room, inZoom: true }, ending)
  assert.deepEqual(readLiveLink(`${code}-IN`), { room, inZoom: true })
  for (const ending of ['', '-', '-i', '-into', '.', '?-in']) assert.deepEqual(readLiveLink(code + ending), { room, inZoom: false }, ending)
  // What a page puts into its own address once its child is on Zoom: it counts for this lesson, not for good.
  let address = ''
  Object.assign(page, { history: { state: null, replaceState: (_state: unknown, _title: string, to: string) => (address = to) } })
  markLink(room, true)
  const own = /^#\/solve\/(.*-in-([0-9]+))$/.exec(address)!
  assert.deepEqual(readLiveLink(own[1]), { room, inZoom: true })
  const after = (minutes: number) => readLiveLink(`${code}-in-${Number(own[2]) - minutes}`)
  assert.deepEqual([after(110), after(130), after(3 * 24 * 60)].map((x) => x?.inZoom), [true, false, false])
  assert.deepEqual([after(3 * 24 * 60)?.room, after(-5)?.inZoom], [room, true])
  markLink(room, false)
  assert.equal(address, `#/solve/${code}`)
})

// (The last one: the clock is hours ahead after it.)
test('a page left open hangs up after hours, not minutes, and joins again when it’s looked at', async () => {
  const room = newRoom()
  const line = lines.length
  const p = childPage(room)
  // The child is early, the coach very late.
  sleep(2 * 3600_000)
  await wait(1200)
  assert.deepEqual([p.view().closed, lines[line].gone], [false, false])
  sleep(2 * 3600_000)
  await until('hung up', () => p.view().closed, 3000)
  assert.equal(lines[line].gone, true)
  const live = app(storage())
  live.goLive({ student: GROUP, room, position: at(1) })
  doc.dispatchEvent(new Event('visibilitychange'))
  assert.equal(p.view().closed, false)
  await until('there', () => p.view().group !== null, SOON)
  live.end()
})
