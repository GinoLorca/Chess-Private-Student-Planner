import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { page, doc, until, wait } from './wire-room.ts'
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
const { createLive } = await import('../src/lib/live/session.ts')
const { openWire } = await import('../src/lib/live/wire.ts')
const { liveLink, liveRoom, roomFor, knownRoom } = await import('../src/lib/live/room.ts')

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
  const link = liveLink(room)
  assert.equal(link, `https://planner.test/#/solve/live${room}`)
  const code = link.split('#/solve/')[1]
  // However it comes out of a chat.
  for (const ending of ['', '.', ')', '%20', '?utm_source=zoom', '%E2%80%9D', ' see you']) assert.equal(liveRoom(code + ending), room, ending)
  assert.equal(liveRoom(code.toUpperCase()), room)
  // Not a lesson: a puzzle's link, short or long; a room cut short or run on.
  for (const other of ['abc123', 'N4IgzgLgTg', code.slice(0, -1), `${code}x`, '', '%E0%A4%A']) assert.equal(liveRoom(other), null, other)
})
