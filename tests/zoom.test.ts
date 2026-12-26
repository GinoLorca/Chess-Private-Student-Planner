import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { page, doc, sleep, until, wait } from './wire-room.ts'
import { createZoom, type AskZoom, type LessonZoom } from '../src/lib/live/zoom.ts'
import { seatOf } from '../src/lib/live/group.ts'
import type { LivePosition } from '../src/lib/live/session.ts'

// The page behind the link that opens with Zoom: the coach's Zoom link, asked
// of the database again and again, and the name a child gives before the
// lesson has begun.  npm test

Object.assign(doc, { title: 'Planner' })
// Everything these pages leave running, so that the file ends when its tests do.
const beats: ReturnType<typeof setInterval>[] = []
const later: ReturnType<typeof setTimeout>[] = []
/** What a page does once a minute: played by hand, see the test. */
const minutely: (() => void)[] = []
Object.assign(page, {
  location: { origin: 'https://planner.test', pathname: '/', reload: () => assert.fail('the page was reloaded') },
  setInterval: (fn: () => void, ms: number) => {
    if (ms === 60_000) minutely.push(fn)
    beats.push(setInterval(fn, ms))
    return beats.at(-1)
  },
  setTimeout: (fn: () => void, ms: number) => {
    later.push(setTimeout(fn, ms))
    return later.at(-1)
  },
})
/** Every page's connection, so that one can be gone from one moment to the next, as when a phone shuts it down. */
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
const { createLive, GROUP } = await import('../src/lib/live/session.ts')
const { createVisit } = await import('../src/lib/live/visit.ts')
after(() => {
  for (const line of lines) line.close()
  for (const beat of beats) clearInterval(beat)
  for (const one of later) clearTimeout(one)
})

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
let rooms = 0
const newRoom = () => `zoom${(++rooms).toString().padStart(12, '0')}`
const HOUR = 3600_000
const SOON = 6000
const sight = (state: 'visible' | 'hidden') => {
  doc.visibilityState = state
  doc.dispatchEvent(new Event('visibilitychange'))
}

// ---------- The coach's Zoom link ----------

const LINK = 'https://us02web.zoom.us/j/81234567890?pwd=abc.1'
const OTHER = 'https://zoom.us/my/coach.name'
/** A database that says what it's told to, or can't be reached. */
function database(says: LessonZoom | null | 'down') {
  const it = { says, asked: [] as string[], ask: null as unknown as AskZoom }
  it.ask = async (room) => {
    it.asked.push(room)
    await wait(5)
    if (it.says === 'down') throw new Error('no answer')
    return it.says
  }
  return it
}
/** The page of a lesson's link: `inZoom` as its address has it; `marks`: what it has put there. */
function zoomPage(db: { ask: AskZoom }, room = newRoom(), inZoom = false) {
  const marks: boolean[] = []
  return Object.assign(
    createZoom(db.ask, room, inZoom, (on) => marks.push(on)),
    { marks },
  )
}
const GROUPS: LessonZoom = { link: LINK, group: true }

test('the coach’s Zoom link: asked for, and asked for again', async () => {
  const room = newRoom()
  const db = database(GROUPS)
  const z = zoomPage(db, room)
  let told = 0
  z.subscribe(() => (told += 1))
  assert.deepEqual(z.view(), { zoom: null, stage: 'asking', unopened: false })
  await until('the answer', () => z.view().zoom !== null, 500)
  assert.deepEqual(z.view(), { zoom: GROUPS, stage: 'first', unopened: false })
  assert.deepEqual([db.asked, told], [[room], 1])

  // Looked at again right away: nothing new to ask. A while later there is; what's the same is the same object.
  const same = z.view()
  sight('visible')
  z.again()
  assert.equal(db.asked.length, 1)
  sleep(15_000)
  z.again()
  assert.equal(db.asked.length, 2)
  await wait(20)
  assert.equal(z.view(), same)

  // No answer for a while: what's known stays. Then the coach has another meeting.
  db.says = 'down'
  sleep(15_000)
  z.again()
  await wait(20)
  assert.equal(z.view(), same)
  db.says = { link: OTHER, group: true }
  await until('the coach’s other meeting', () => z.view().zoom?.link === OTHER, 2500)
  // Taken away: gone here too.
  db.says = null
  sleep(15_000)
  z.again()
  await until('gone', () => z.view().zoom === null, 500)
  assert.deepEqual(z.marks, [])
})

test('in sight all the time, with Zoom beside it: the coach’s other meeting is there a minute later', async () => {
  const db = database(GROUPS)
  const z = zoomPage(db)
  const aMinute = () => {
    sleep(60_000)
    minutely.at(-1)!()
  }
  await until('the answer', () => z.view().zoom !== null, 500)
  z.there()
  db.says = { link: OTHER, group: true }
  aMinute()
  await until('the other meeting', () => z.view().zoom?.link === OTHER, 500)
  assert.deepEqual([z.view().stage, db.asked.length], ['in', 2])
  // Out of sight it asks nothing. It does when it's back.
  sight('hidden')
  aMinute()
  assert.equal(db.asked.length, 2)
  sight('visible')
  assert.equal(db.asked.length, 3)
})

test('no answer: asked again and again, and at once when the internet is back', async () => {
  const db = database('down')
  const z = zoomPage(db)
  await until('a third time', () => db.asked.length === 3, 4000)
  assert.deepEqual(z.view(), { zoom: null, stage: 'asking', unopened: false })
  // The internet is back.
  db.says = { link: LINK, group: false }
  page.dispatchEvent(new Event('online'))
  await until('at once', () => z.view().zoom?.group === false, 100)
})

test('whatever it’s told, the page opens nothing but a link to join a Zoom meeting', async () => {
  for (const link of ['https://zoom.example.com/j/81234567890', 'javascript:alert(1)', 'https://us02web.zoom.us/s/81234567890', '', 'undefined']) {
    const z = zoomPage(database({ link, group: true }))
    await until('an answer', () => z.view().stage !== 'asking', 500)
    assert.deepEqual(z.view(), { zoom: null, stage: 'in', unopened: false }, link)
  }
})

test('what the page opens with: settled once, before anything else is shown', async () => {
  const opensWith = async (says: LessonZoom | null, inZoom = false) => {
    const z = zoomPage(database(says), newRoom(), inZoom)
    const before = z.view().stage
    await wait(30)
    return [before, z.view().stage, z.view().zoom?.link ?? null, ...z.marks]
  }
  assert.deepEqual(await opensWith(GROUPS), ['asking', 'first', LINK])
  assert.deepEqual(await opensWith(null), ['asking', 'in', null])
  // From Zoom's chat, or loaded again by a child who's there: nothing to wait for. The button in the lesson comes with the answer.
  assert.deepEqual(await opensWith(GROUPS, true), ['in', 'in', LINK])
  assert.deepEqual(await opensWith(null, true), ['in', 'in', null])

  // No answer for four seconds: the page goes on. One that comes later changes nothing on it but the button.
  const db = database('down')
  const late = zoomPage(db)
  await wait(3700)
  assert.equal(late.view().stage, 'asking')
  await until('on without it', () => late.view().stage === 'in', 700)
  db.says = GROUPS
  page.dispatchEvent(new Event('online'))
  await until('the answer', () => late.view().zoom !== null, 500)
  assert.deepEqual([late.view().stage, late.marks], ['in', []])
  // (There by now, with the board in front of them: loaded again, the page goes straight to it.)
  late.there()
  assert.deepEqual([late.view().stage, late.marks], ['in', [true]])
})

test('on Zoom: once the page has gone out of sight, or they say so', async () => {
  const z = zoomPage(database(GROUPS))
  await until('the way to Zoom', () => z.view().stage === 'first', 500)
  // Another app in front, without the button: nobody has gone to Zoom.
  sight('hidden')
  sight('visible')
  assert.equal(z.view().stage, 'first')
  // Pressed, and nothing opens (a mail app's own little browser): the button stays, with a word on what to do.
  z.going()
  assert.deepEqual([z.view().stage, z.view().unopened], ['first', false])
  await until('a word on it', () => z.view().unopened, 3500)
  assert.deepEqual([z.view().stage, z.marks], ['first', []])
  // Nobody got to Zoom that way: left minutes later for something else, it still has the button.
  sleep(5 * 60_000)
  sight('hidden')
  sight('visible')
  assert.deepEqual([z.view().stage, z.marks], ['first', []])
  // Pressed again, and it does, once the device has asked whether it may.
  z.going()
  assert.equal(z.view().unopened, false)
  sleep(10_000)
  sight('hidden')
  assert.deepEqual([z.view().stage, z.view().unopened, z.marks], ['in', false, [true]])
  sight('visible')
  await wait(3200)
  assert.deepEqual([z.view().stage, z.view().unopened], ['in', false])
  // The lesson is over: opened again from the phone's tabs, the page is there for the next one. This one stays as it is.
  z.over()
  z.over()
  assert.deepEqual([z.view().stage, z.marks], ['in', [true, false]])
  // Hours later, on a page that was never closed.
  z.anew()
  assert.deepEqual([z.view().stage, z.marks], ['first', [true, false]])
  z.there()
  assert.deepEqual([z.view().stage, z.marks], ['in', [true, false, true]])
  z.anew()
  assert.deepEqual([z.view().stage, z.marks], ['first', [true, false, true, false]])
  // The lesson over, and looked at again: within the hour it's as it was. Later they've come for another lesson.
  z.there()
  z.over()
  sleep(50 * 60_000)
  sight('hidden')
  sight('visible')
  assert.deepEqual([z.view().stage, z.marks.splice(0)], ['in', [true, false, true, false, true, false]])
  z.over()
  sleep(20 * 60_000)
  sight('hidden')
  sight('visible')
  assert.deepEqual([z.view().stage, z.marks], ['first', []])
  // (Unless the coach was live once more.)
  z.there()
  z.over()
  z.there()
  sleep(2 * HOUR)
  sight('hidden')
  sight('visible')
  assert.equal(z.view().stage, 'in')
  // "Zoom" in the lesson asks nothing and says nothing.
  z.going()
  await wait(3200)
  assert.deepEqual([z.view().stage, z.view().unopened], ['in', false])
})

test('tried out once, and found again days later: the way to Zoom comes first', async () => {
  const z = zoomPage(database(GROUPS))
  await until('the way to Zoom', () => z.view().stage === 'first', 500)
  z.there()
  // Most of a long lesson in Zoom, and back at the board: that's the time their address has from then on.
  sight('hidden')
  sleep(110 * 60_000)
  sight('visible')
  assert.equal(z.view().stage, 'in')
  z.there()
  assert.deepEqual(z.marks, [true, true])
  // In front of them all the while: whatever the time, nothing changes by itself.
  sleep(3 * HOUR)
  sight('visible')
  assert.equal(z.view().stage, 'in')
  // Out of sight for days. (It never heard that a lesson was over: there was none.)
  sight('hidden')
  sleep(50 * HOUR)
  sight('visible')
  assert.deepEqual([z.view().stage, z.marks], ['first', [true, true, false]])
})

test('the coach takes the link away while the way to Zoom is in front: the page goes on without it', async () => {
  const db = database(GROUPS)
  const z = zoomPage(db)
  await until('the way to Zoom', () => z.view().stage === 'first', 500)
  db.says = null
  sleep(15_000)
  z.again()
  await until('on', () => z.view().stage === 'in', 500)
  assert.deepEqual([z.view().zoom, z.marks], [null, []])
})

test('no Zoom link: loaded again in the lesson, the page has nothing to wait for', async () => {
  const z = zoomPage(database(null))
  await until('the answer', () => z.view().stage === 'in', 500)
  z.there()
  z.over()
  z.anew()
  assert.deepEqual([z.view(), z.marks], [{ zoom: null, stage: 'in', unopened: false }, [true, false]])
})

// ---------- A name before the lesson ----------

const app = () => {
  const [device, tab] = [storage(), storage()]
  return createLive(null, { device: () => device, tab: () => tab })
}
type App = ReturnType<typeof app>
const childPage = (room: string, device: Store = storage(), tab: Store = storage()) => createVisit(null, room, false, { device: () => device, tab: () => tab })
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const position: LivePosition = { key: 'p1', start: START, side: 'w', step: 0, href: '/', name: 'Lesson 3, #1' }
const names = (live: App) => live.view()?.group?.children.map((c) => c.name) ?? []
const groupOf = (p: ReturnType<typeof childPage>) => p.view().group

test('a name given before the lesson: in by itself once the coach is live', async () => {
  const room = newRoom()
  const [phone, tab] = [storage(), storage()]
  const mia = childPage(room, phone, tab)
  assert.equal(mia.enter(' ! '), false)
  assert.equal(mia.view().early, null)
  assert(mia.enter('  Mia '))
  assert.deepEqual([mia.view().early, mia.view().group, mia.knownName()], ['Mia', null, 'Mia'])
  // Another try before anything has begun: the last one counts.
  assert(mia.enter('Mia B.'))
  const live = app()
  live.goLive({ student: GROUP, room, position })
  await until('in', () => names(live).join() === 'Mia B.', SOON)
  assert.deepEqual([mia.view().early, groupOf(mia)?.who?.name], [null, 'Mia B.'])
  assert.equal(tab.map.has('live-early'), false)
  // Over, and another one: nobody walks in twice on one tap.
  live.end()
  await until('over', () => mia.view().phase === 'ended', 2000)
  live.goLive({ student: GROUP, room, position })
  await until('the next lesson', () => mia.view().phase === 'live' && groupOf(mia)?.who === null, SOON)
  assert.deepEqual(names(live), [])
  live.end()
})

test('the phone shuts the page down behind Zoom: the name is still there', async () => {
  const room = newRoom()
  const [phone, tab] = [storage(), storage()]
  childPage(room, phone, tab).enter('Leo')
  lines.at(-1)!.close()
  const leo = childPage(room, phone, tab)
  assert.equal(leo.view().early, 'Leo')
  const live = app()
  live.goLive({ student: GROUP, room, position })
  await until('in', () => names(live).join() === 'Leo', SOON)
  live.end()
  // Not in another lesson's, and not checked less than what's typed.
  const kept = (x: unknown, where = room) => {
    const store = storage()
    store.map.set('live-early', typeof x === 'string' ? x : JSON.stringify(x))
    return childPage(where, storage(), store).view().early
  }
  const good = { room, name: 'Leo', at: Date.now() }
  assert.equal(kept(good), 'Leo')
  assert.equal(kept(good, newRoom()), null)
  for (const bad of ['{', 'null', '7', { ...good, name: '<b>' }, { ...good, name: 7 }, { ...good, at: 'x' }, { ...good, at: Date.now() - 1.1 * HOUR }, { ...good, at: Date.now() + HOUR }]) assert.equal(kept(bad), null, JSON.stringify(bad))
})

test('a name that’s taken by the time the lesson begins: the page has to ask', async () => {
  const room = newRoom()
  const live = app()
  live.goLive({ student: GROUP, room, position })
  const first = childPage(room)
  await until('there', () => groupOf(first) !== null, SOON)
  assert(first.enter('Mia'))
  await until('on the list', () => names(live).length === 1, 2000)
  const tab = storage()
  // (Typed before a word of the lesson was heard.)
  const second = childPage(room, storage(), tab)
  assert(second.enter('mia'))
  await until('there too', () => groupOf(second) !== null, SOON)
  assert.deepEqual([second.view().early, groupOf(second)?.who, groupOf(second)?.seats], ['mia', null, [seatOf('Mia')]])
  // Not them: another name takes its place.
  assert(second.enter('Mia B.'))
  await until('two of them', () => names(live).length === 2, 2000)
  assert.deepEqual([second.view().early, groupOf(second)?.who?.name, tab.map.has('live-early')], [null, 'Mia B.', false])
  // It's them, on another device.
  const third = childPage(room)
  third.enter('Mia')
  await until('there as well', () => groupOf(third) !== null, SOON)
  assert.equal(groupOf(third)?.who, null)
  assert(third.enter('Mia'))
  assert.equal(groupOf(third)?.who?.name, 'Mia')
  await wait(600)
  assert.equal(names(live).length, 2)
  live.end()
})

test('the link tapped again on the same device: the same child, not one more', async () => {
  const room = newRoom()
  const live = app()
  live.goLive({ student: GROUP, room, position })
  const phone = storage()
  const first = childPage(room, phone)
  await until('there', () => groupOf(first) !== null, SOON)
  first.enter('Ava')
  await until('on the list', () => names(live).length === 1, 2000)
  const second = childPage(room, phone)
  second.enter('Ava')
  await until('there', () => groupOf(second)?.who?.name === 'Ava', SOON)
  assert.equal(second.view().early, null)
  // A brother on the family's iPad.
  const third = childPage(room, phone)
  third.enter('Ben')
  await until('Ben is in', () => names(live).length === 2 && groupOf(third)?.who?.name === 'Ben', SOON)
  live.end()
})

test('a page nobody is looking at brings in nobody', async () => {
  const room = newRoom()
  const mia = childPage(room)
  mia.enter('Mia')
  // A parent has tried the link and gone on to something else, or the child is on Zoom.
  sight('hidden')
  const live = app()
  live.goLive({ student: GROUP, room, position })
  await until('there', () => groupOf(mia) !== null, SOON)
  await wait(100)
  assert.deepEqual([mia.view().early, groupOf(mia)?.who, names(live)], ['Mia', null, []])
  // Back from Zoom: in at once.
  sight('visible')
  assert.deepEqual([mia.view().early, groupOf(mia)?.who?.name], [null, 'Mia'])
  await until('on the list', () => names(live).join() === 'Mia', 2000)
  live.end()
})

test('hours later it’s another lesson, and one student’s lesson asks for no name', async () => {
  const room = newRoom()
  const zoe = childPage(room)
  zoe.enter('Zoe')
  sleep(3.5 * HOUR)
  // (Hung up by now; looked at, it's back.)
  sight('visible')
  const live = app()
  live.goLive({ student: GROUP, room, position })
  await until('there', () => groupOf(zoe) !== null, SOON)
  assert.deepEqual([zoe.view().early, groupOf(zoe)?.who, names(live)], [null, null, []])
  live.end()

  const one = newRoom()
  const child = childPage(one)
  child.enter('Zoe')
  live.goLive({ student: { id: 's1', name: 'Zoe' }, room: one, position })
  await until('the board', () => child.view().board !== null, SOON)
  assert.equal(child.view().group, null)
  assert.equal(child.enter('Zoe'), false)
  live.end()
})

test('back on the page of a lesson that’s long over: it’s put away for the next one', async () => {
  const room = newRoom()
  const live = app()
  live.goLive({ student: GROUP, room, position })
  const mia = childPage(room)
  await until('there', () => groupOf(mia) !== null, SOON)
  mia.enter('Mia')
  mia.anew()
  assert.equal(groupOf(mia)?.who?.name, 'Mia', 'not while it’s on')
  await until('on the list', () => names(live).length === 1, 2000)
  live.end()
  await until('over', () => mia.view().phase === 'ended', 2000)
  // (Over the connection it has: a new one, just as Zoom comes in front, may not get through.)
  const connections = lines.length
  mia.anew()
  assert.deepEqual([mia.view().phase, mia.view().board, mia.view().group, mia.view().closed], ['waiting', null, null, false])
  assert(mia.enter('Mia'))
  assert.equal(mia.view().early, 'Mia')
  assert.equal(lines.length, connections)
  live.goLive({ student: GROUP, room, position })
  await until('in', () => names(live).join() === 'Mia', SOON)
  live.end()
})

test('the lesson before is only just over: whoever opens the link now is here for the next one', async () => {
  const room = newRoom()
  const live = app()
  live.goLive({ student: GROUP, room, position })
  const leo = childPage(room)
  await until('there', () => groupOf(leo) !== null, SOON)
  leo.enter('Leo')
  await until('on the list', () => names(live).length === 1, 2000)
  live.end()
  await until('over', () => leo.view().phase === 'ended', 2000)
  // (The coach's device says so for ten minutes, to anyone who asks.)
  sleep(5 * 60_000)
  await wait(600)
  const ben = childPage(room)
  await wait(1500)
  assert.deepEqual([ben.view().phase, ben.view().board, ben.view().group], ['waiting', null, null])
  assert(ben.enter('Ben'))
  assert.equal(ben.view().early, 'Ben')
  // Who was in it reads that it's over, until they're on the way to Zoom for the next one.
  assert.equal(leo.view().phase, 'ended')
  leo.cover(true)
  assert.deepEqual([leo.view().phase, leo.view().board, leo.view().group], ['waiting', null, null])
  leo.cover(false)
  assert.equal(leo.view().phase, 'ended')
  live.goLive({ student: GROUP, room, position })
  await until('in', () => names(live).join() === 'Ben', SOON)
  assert.deepEqual([ben.view().phase, ben.view().early, groupOf(ben)?.who?.name], ['live', null, 'Ben'])
  await until('the next one, for Leo too', () => leo.view().phase === 'live' && groupOf(leo)?.who === null, SOON)
  live.end()
})

test('two groups, one after the other: whoever comes early for the second hasn’t missed anything when the first is over', async () => {
  const room = newRoom()
  const live = app()
  live.goLive({ student: GROUP, room, position })
  const mia = childPage(room)
  await until('there', () => groupOf(mia) !== null, SOON)
  mia.enter('Mia')
  await until('on the list', () => names(live).length === 1, 2000)
  // Ben types the name with the way to Zoom in front, and is in Zoom's waiting room when that lesson ends. So is Ava, whose phone shuts the page down meanwhile.
  const [phone, tab, kept] = [storage(), storage(), storage()]
  const ben = childPage(room)
  const n = lines.length
  const ava = childPage(room, phone, tab)
  for (const p of [ben, ava]) p.cover(true)
  await until('their pages', () => [ben, ava].every((p) => groupOf(p) !== null), SOON)
  assert(ben.enter('Ben') && ava.enter('Ava'))
  sight('hidden')
  for (const p of [ben, ava]) p.cover(false)
  await wait(600)
  lines[n].close()
  tab.map.forEach((text, key) => kept.map.set(key, text))
  live.end()
  await until('over', () => mia.view().phase === 'ended', 2000)
  sleep(60_000)
  await wait(600)
  sight('visible')
  const back = childPage(room, phone, kept)
  await wait(1500)
  assert.equal(mia.view().phase, 'ended')
  for (const p of [ben, back]) assert.deepEqual([p.view().phase, p.view().board, p.view().group], ['waiting', null, null])
  // The one they came for has been in front of them, however shortly: when that's over, the page says so.
  sight('hidden')
  live.goLive({ student: GROUP, room, position })
  await until('the next one', () => ben.view().phase === 'live', SOON)
  sight('visible')
  live.end()
  await until('over for Ben too', () => ben.view().phase === 'ended', 2000)
})

test('one student’s link, tried out by the coach a moment before: they wait for the lesson', async () => {
  const room = newRoom()
  const live = app()
  const student = { id: 's1', name: 'Zoe' }
  live.goLive({ student, room, position })
  const look = childPage(room)
  await until('the coach’s own look', () => look.view().phase === 'live', SOON)
  live.end()
  await until('over', () => look.view().phase === 'ended', 2000)
  await wait(600)
  const zoe = childPage(room)
  await wait(1500)
  assert.deepEqual([zoe.view().phase, zoe.view().board], ['waiting', null])
  live.goLive({ student, room, position })
  await until('the board', () => zoe.view().phase === 'live' && zoe.view().board !== null, SOON)
  live.end()
})

test('the phone shut the page down in the lesson, and it’s over by the time they’re back: the page says so', async () => {
  const room = newRoom()
  const live = app()
  live.goLive({ student: GROUP, room, position })
  const [phone, tab] = [storage(), storage()]
  const n = lines.length
  const mia = childPage(room, phone, tab)
  await until('there', () => groupOf(mia) !== null, SOON)
  mia.enter('Mia')
  await until('on the list', () => names(live).length === 1, 2000)
  lines[n].close()
  live.end()
  await wait(600)
  const again = childPage(room, phone, tab)
  await until('over', () => again.view().phase === 'ended', SOON)
  assert(again.view().board !== null)
})
