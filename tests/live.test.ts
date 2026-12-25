import test from 'node:test'
import assert from 'node:assert/strict'
import { Chess } from 'chess.js'
import { boardId, fenOf, followsAnswer, isFen, marksAt, movesOf, newBoard, placeOf, playMove, shareFen, stepTo, withMarks, type LiveBoard, type Marks } from '../src/lib/live/board.ts'
import { createGuest, type Guest, type GuestSave } from '../src/lib/live/guest.ts'
import { createHost, type Host, type HostSave, type HostStart } from '../src/lib/live/host.ts'
import { parse, type Msg } from '../src/lib/live/protocol.ts'

// The shared board of a live lesson, with a network and a clock of our own:
// messages get lost, late, doubled and out of order; pages reload, sleep and
// lose their connection; a second device takes over. Whatever happens, once
// things settle both sides must have the same board.  npm test

// ---------- A world to run it in ----------

function dice(seed: number) {
  let a = seed | 0
  const next = () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return { next, below: (n: number) => Math.floor(next() * n), chance: (p: number) => next() < p, pick: <T>(list: T[]): T => list[Math.floor(next() * list.length)] }
}

const STEP = 20
const TICK = 500

abstract class Device {
  name: string
  world: World
  /** Awake: its timers run. A sleeping device hears nothing. */
  awake = true
  /** Its connection is up. */
  up = false
  /** How far its clock is off. */
  skew = 0
  constructor(world: World, name: string) {
    this.world = world
    this.name = name
    world.devices.push(this)
  }
  now = () => this.world.t + this.skew
  say = (msg: Msg) => this.world.carry(this, msg)
  abstract hear(msg: Msg): void
  abstract tick(): void
  abstract wire(on: boolean): void
  connect() {
    this.up = true
    this.wire(true)
  }
  drop() {
    this.up = false
    this.wire(false)
  }
  /** The device dozes off: the page finds out only once it's back. */
  sleep() {
    this.awake = false
  }
  wake() {
    this.awake = true
    this.drop()
    this.connect()
  }
}

let ids = 0
const newId = (kind: string) => `${kind}${(++ids).toString(36)}`

/** One of the coach's devices: what the app does around the engine (keep, reload, go live). */
class Coach extends Device {
  host: Host | null = null
  saved: HostSave | null = null
  open(start: HostStart) {
    this.host = createHost({ me: newId('h'), now: this.now, send: this.say, save: (s) => (this.saved = structuredClone(s)) }, start)
    if (this.up) this.host.wire(true)
    return this.host
  }
  goLive(board: LiveBoard) {
    return this.open({ board, chosen: true })
  }
  reload() {
    this.host = null
    this.drop()
    if (this.saved) this.open({ board: this.saved.board, saved: this.saved })
    this.connect()
  }
  hear(msg: Msg) {
    this.host?.receive(msg)
  }
  tick() {
    this.host?.tick()
  }
  wire(on: boolean) {
    this.host?.wire(on)
  }
  get view() {
    assert(this.host)
    return this.host.view()
  }
}

/** The student's page (or the coach's `own` look at it). */
class Student extends Device {
  guest: Guest
  own: boolean
  constructor(world: World, name: string, own = false) {
    super(world, name)
    this.own = own
    this.guest = this.load()
  }
  load(before: GuestSave | null = null) {
    return createGuest({ me: newId('s'), own: this.own, before, now: this.now, send: this.say })
  }
  /** What the page puts by when it goes out of sight (lib/live/visit.ts). */
  put(): GuestSave | null {
    return JSON.parse(JSON.stringify(this.guest.save()))
  }
  reload(kept: GuestSave | null = null) {
    this.drop()
    this.guest = this.load(kept)
    this.connect()
  }
  hear(msg: Msg) {
    this.guest.receive(msg)
  }
  tick() {
    this.guest.tick()
  }
  wire(on: boolean) {
    this.guest?.wire(on)
  }
  get view() {
    return this.guest.view()
  }
  get board() {
    assert(this.view.board, `${this.name} has no board`)
    return this.view.board
  }
}

class World {
  t = 1_798_000_000_000
  devices: Device[] = []
  post: { at: number; to: Device; raw: string }[] = []
  net = { loss: 0, twice: 0, min: 20, max: 60 }
  roll: ReturnType<typeof dice>
  sent = 0
  /** Stop one particular message on its way. */
  stop: ((msg: Msg, from: Device, to: Device) => boolean) | null = null
  constructor(seed = 1) {
    this.roll = dice(seed)
  }
  carry(from: Device, msg: Msg) {
    assert(from.up, `${from.name} spoke with no connection`)
    const raw = JSON.stringify(msg)
    this.sent += 1
    assert.deepEqual(parse(JSON.parse(raw)), JSON.parse(raw), 'every message must arrive as it was sent')
    for (const to of this.devices) {
      if (to === from) continue
      if (this.stop?.(msg, from, to)) continue
      for (let copy = this.roll.chance(this.net.twice) ? 2 : 1; copy > 0; copy--) {
        if (this.roll.chance(this.net.loss)) continue
        this.post.push({ at: this.t + this.net.min + this.roll.next() * (this.net.max - this.net.min), to, raw })
      }
    }
  }
  run(ms: number, each?: () => void) {
    const end = this.t + ms
    while (this.t < end) {
      this.t += STEP
      const due = this.post.filter((p) => p.at <= this.t).sort((a, b) => a.at - b.at)
      this.post = this.post.filter((p) => p.at > this.t)
      for (const p of due) {
        if (!p.to.up || !p.to.awake) continue
        const msg = parse(JSON.parse(p.raw))
        if (msg && msg.t !== 'newer') p.to.hear(msg)
      }
      if (this.t % TICK < STEP) for (const d of [...this.devices]) if (d.awake) d.tick()
      each?.()
    }
  }
}

const POSITIONS = [
  'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR w KQkq - 0 1',
  '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1',
  '4k3/P7/8/8/8/8/p7/4K3 b - - 0 1',
  'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
]
const position = (n: number) => newBoard(boardId('room', `p${n}`, POSITIONS[n]), POSITIONS[n])
const arrow = (from: string, to: string, color = '#2ecc71') => ({ startSquare: from, endSquare: to, color, auto: false as const, seq: 1 })
const drawing = (...arrows: ReturnType<typeof arrow>[]): Marks => ({ arrows, highlights: [] })

/** A coach live on a position with the student there. */
function lesson(seed = 1, n = 3) {
  const world = new World(seed)
  const coach = new Coach(world, 'coach')
  const student = new Student(world, 'student')
  coach.connect()
  coach.goLive(position(n))
  student.connect()
  world.run(3000)
  assert.equal(coach.view.phase, 'live')
  assert.equal(coach.view.student, 'here')
  assert.equal(student.view.phase, 'live')
  assert.deepEqual(student.board, coach.view.board)
  return { world, coach, student, host: coach.host as Host }
}

function together(coach: Coach, ...students: Student[]) {
  assert.equal(coach.view.phase, 'live')
  for (const s of students) {
    assert.equal(s.view.phase, 'live', `${s.name} is live`)
    assert.deepEqual(s.view.board, coach.view.board, `${s.name} has the coach's board`)
    assert.equal(s.view.sending, false, `${s.name} has nothing waiting`)
  }
}

// ---------- The rules of the board ----------

test('a board: moves, stepping back, another move takes the place of the rest', () => {
  let b = position(3)
  for (const san of ['e4', 'e5', 'Nf3']) b = playMove(b, san) as LiveBoard
  assert.equal(b.at, 3)
  b = withMarks(b, 'coach', 3, drawing(arrow('f3', 'e5')))
  b = withMarks(b, 'student', 1, drawing(arrow('e7', 'e5')))
  b = stepTo(b, 1)
  assert.equal(fenOf(b), 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1')
  // The same next move steps on and loses nothing.
  const same = playMove(b, 'e5') as LiveBoard
  assert.deepEqual(same.sans, ['e4', 'e5', 'Nf3'])
  assert.equal(marksAt(same, 'coach', 3).arrows.length, 1)
  // A different one replaces the rest, and what was drawn on it.
  const other = playMove(b, 'c5') as LiveBoard
  assert.deepEqual(other.sans, ['e4', 'c5'])
  assert.equal(marksAt(other, 'coach', 3).arrows.length, 0)
  assert.equal(marksAt(other, 'student', 1).arrows.length, 1)
  assert.equal(playMove(b, 'e4'), null)
  assert.deepEqual(movesOf(other).map((m) => m.label), ['1. e4', '1...c5'])
})

test('a position the rules refuse can be shown and drawn on, never played', () => {
  const b = newBoard('x', '8/8/8/3P4/8/8/8/8 w - - 0 1')
  assert.equal(fenOf(b), '8/8/8/3P4/8/8/8/8 w - - 0 1')
  assert.equal(playMove(b, 'd6'), null)
  assert.equal(marksAt(withMarks(b, 'coach', 0, drawing(arrow('d5', 'd6'))), 'coach').arrows.length, 1)
})

test('any saved position becomes one the other side takes', () => {
  for (const [fen, side] of [
    ['start', 'w'],
    ['8/8/8/8/8/8/8/8', 'b'],
    ['r3k2r/8/8/8/8/8/8/R3K2R b', 'w'],
    ['4k3/8/8/8/8/8/8/4K3 w KQkq x y z', 'w'],
    [' 4k3/8/8/8/8/8/8/4K3  w  -  -  0  1 ', 'b'],
  ] as const)
    assert(isFen(shareFen(fen, side)), `${fen} -> ${shareFen(fen, side)}`)
  assert.equal(shareFen('4k3/8/8/8/8/8/8/4K3', 'b').split(' ')[1], 'b')
})

test('castling can be played wherever king and rook are at home, unless the position says otherwise', () => {
  const rights = (fen: string) => shareFen(fen, 'w').split(' ')[2]
  assert.equal(rights('r3k2r/8/8/8/8/8/8/R3K2R w - - 0 1'), 'KQkq')
  assert.equal(rights('4k2r/8/8/8/8/8/8/R4K2 w - - 0 1'), 'k')
  assert.equal(rights('4k3/8/8/8/8/8/8/4K3 w - - 0 1'), '-')
  assert.equal(rights('r3k2r/8/8/8/8/8/8/R3K2R w Q - 0 1'), 'Q')
  const b = newBoard('x', shareFen('4k3/8/8/8/8/8/8/4K2R w - - 0 9', 'w'))
  assert.deepEqual(movesOf(playMove(b, 'O-O') as LiveBoard).map((m) => m.label), ['9. O-O'])
  // One that can't be loaded for its en passant square alone keeps its move number.
  assert.equal(shareFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq e3 0 12', 'w'), 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 12')
})

test('how far the answer has been played', () => {
  const answer = ['Qxf7#']
  const b = position(0)
  assert.deepEqual(followsAnswer(b, answer), { on: true, played: 0 })
  assert.deepEqual(followsAnswer(playMove(b, 'Qxf7#') as LiveBoard, ['Qxf7']), { on: true, played: 1 })
  assert.deepEqual(followsAnswer(playMove(b, 'Qf5') as LiveBoard, answer), { on: false, played: 0 })
})

// ---------- One chessboard ----------

test('moves and drawings go both ways', () => {
  const { world, coach, student, host } = lesson()
  assert(host.play('e4'))
  world.run(200)
  together(coach, student)
  assert(student.guest.play('e5'))
  assert.equal(student.board.at, 2, 'the student sees their own move at once')
  world.run(200)
  together(coach, student)
  assert.deepEqual(coach.view.board.sans, ['e4', 'e5'])
  assert(host.marks({ arrows: [arrow('g1', 'f3')] }))
  assert(student.guest.marks({ arrows: [arrow('b8', 'c6', '#3b9cff')] }))
  world.run(200)
  together(coach, student)
  assert.equal(marksAt(student.board, 'coach').arrows[0].endSquare, 'f3')
  assert.equal(marksAt(coach.view.board, 'student').arrows[0].endSquare, 'c6')
  // Kept with their move: gone when stepping back, there again coming forward.
  host.step(1)
  world.run(200)
  assert.equal(marksAt(student.board, 'coach').arrows.length, 0)
  host.step(2)
  world.run(200)
  assert.equal(marksAt(student.board, 'coach').arrows.length, 1)
  assert.equal(marksAt(student.board, 'student').arrows.length, 1)
  together(coach, student)
})

test('a move by each side at the same moment: the coach’s stands', () => {
  const { world, coach, student, host } = lesson()
  student.guest.play('e4')
  host.play('d4')
  world.run(500)
  together(coach, student)
  assert.deepEqual(coach.view.board.sans, ['d4'])
})

test('a student’s move whose confirmation is lost is never played twice', () => {
  const { world, coach, student, host } = lesson()
  world.stop = (m, from) => m.t === 'state' && from === coach
  student.guest.play('Nf3')
  world.run(300)
  assert.deepEqual(coach.view.board.sans, ['Nf3'])
  // Back to where it was played; the student's page is still repeating it.
  host.step(0)
  world.run(2500)
  assert.equal(coach.view.board.at, 0)
  world.stop = null
  world.run(1500)
  together(coach, student)
  assert.equal(coach.view.board.at, 0)
})

test('a student’s move that never arrived is sent again', () => {
  const { world, coach, student } = lesson()
  let lost = 0
  world.stop = (m) => m.t === 'acts' && ++lost <= 2
  student.guest.play('e4')
  world.run(500)
  assert.deepEqual(coach.view.board.sans, [])
  assert.equal(student.view.sending, true)
  world.run(3000)
  together(coach, student)
  assert.deepEqual(coach.view.board.sans, ['e4'])
})

test('what a student does after the coach has moved on is turned down, and they see where things are', () => {
  const { world, coach, student, host } = lesson()
  world.stop = (m) => m.t === 'state'
  host.show(position(1))
  student.guest.play('e4')
  student.guest.marks({ arrows: [arrow('d2', 'd4')] })
  world.run(2000)
  world.stop = null
  world.run(1500)
  together(coach, student)
  assert.deepEqual(student.board, position(1))
})

test('a drawing made while the coach stepped away lands on the move it was made on', () => {
  const { world, coach, student, host } = lesson()
  host.play('e4')
  world.run(200)
  host.step(0)
  student.guest.marks({ arrows: [arrow('e7', 'e5')] })
  world.run(500)
  together(coach, student)
  assert.equal(marksAt(coach.view.board, 'student', 1).arrows.length, 1)
  assert.equal(marksAt(coach.view.board, 'student', 0).arrows.length, 0)
})

test('a move counts only on the board it was meant for', () => {
  const { world, coach, student, host } = lesson()
  // A piece still in hand as the position changes under it.
  const seen = { coach: placeOf(coach.view.board), student: placeOf(student.board) }
  student.guest.play('e4')
  world.run(200)
  assert.equal(host.play('d4', seen.coach), false)
  assert.equal(student.guest.play('d4', seen.student), false)
  together(coach, student)
  assert.deepEqual(coach.view.board.sans, ['e4'])
})

test('a move that arrives late doesn’t wipe what the coach has played since', () => {
  const { world, coach, student, host } = lesson()
  world.stop = (m) => m.t === 'acts'
  student.guest.play('c4')
  // Meanwhile the coach shows a line and comes back to where it began.
  for (const san of ['e4', 'e5', 'Nf3']) host.play(san)
  host.step(0)
  world.stop = null
  world.run(2500)
  together(coach, student)
  assert.deepEqual(coach.view.board.sans, ['e4', 'e5', 'Nf3'])
})

test('a move that wipes others off the board can be undone', () => {
  const { world, coach, student, host } = lesson()
  for (const san of ['e4', 'e5', 'Nf3']) host.play(san)
  host.marks({ arrows: [arrow('f3', 'e5')] })
  host.step(1)
  world.run(300)
  assert.equal(coach.view.undo, null)
  student.guest.play('c5')
  world.run(300)
  assert.deepEqual(coach.view.undo, { by: 'student', label: '1...c5' })
  assert(host.undo())
  world.run(300)
  together(coach, student)
  assert.deepEqual(student.board.sans, ['e4', 'e5', 'Nf3'])
  assert.equal(student.board.at, 1)
  assert.equal(marksAt(student.board, 'coach', 3).arrows.length, 1)
  assert.equal(coach.view.undo, null)
  assert.equal(host.undo(), false)
  // The same goes for a fresh start, for a while; and stepping back loses nothing in the first place.
  host.reset()
  assert.deepEqual(coach.view.undo, { by: 'coach', label: null })
  world.run(31_000)
  assert.equal(coach.view.undo, null)
  host.play('d4')
  host.step(0)
  assert.equal(coach.view.undo, null)
  host.play('d4')
  assert.equal(coach.view.undo, null, 'the same move again just steps on')
  host.step(0)
  host.play('c4')
  assert.deepEqual(coach.view.undo, { by: 'coach', label: '1. c4' })
  host.show(position(1))
  assert.equal(coach.view.undo, null, 'not on another position')
})

test('the coach sees the piece the student has picked up, until the position changes', () => {
  const { world, coach, student, host } = lesson()
  student.guest.pick('g1')
  world.run(200)
  assert.equal(coach.view.studentPick, 'g1')
  host.play('d4')
  world.run(200)
  assert.equal(coach.view.studentPick, null)
})

test('a position left and come back to is as it was', () => {
  const { world, coach, student, host } = lesson()
  host.play('e4')
  host.marks({ arrows: [arrow('d2', 'd4')] })
  const left = coach.view.board
  host.show(position(1))
  world.run(300)
  host.show(left)
  world.run(300)
  together(coach, student)
  assert.deepEqual(student.board.sans, ['e4'])
  assert.equal(marksAt(student.board, 'coach').arrows.length, 1)
})

// ---------- Before the student is there ----------

test('what the coach tries before the student comes never reaches them', () => {
  const world = new World(3)
  const coach = new Coach(world, 'coach')
  const student = new Student(world, 'student')
  const seen: LiveBoard[] = []
  coach.connect()
  const host = coach.goLive(position(3))
  world.run(2000)
  host.marks({ arrows: [arrow('e2', 'e4')] })
  host.play('e4')
  host.play('e5')
  host.marks({ arrows: [arrow('g1', 'f3')] })
  assert.equal(coach.view.trying, true)
  assert.deepEqual(coach.view.board.sans, ['e4', 'e5'])
  assert.deepEqual(coach.saved?.board.sans, [])
  // Back at the start, a drawing there is on the board the student will see.
  host.step(0)
  host.marks({ arrows: [arrow('d2', 'd4')] })
  host.step(2)
  student.connect()
  world.run(3000, () => student.view.board && seen.push(student.view.board))
  assert(seen.length > 0)
  assert(seen.every((b) => b.sans.length === 0), 'not for a moment')
  assert.equal(coach.view.trying, false)
  together(coach, student)
  assert.equal(marksAt(student.board, 'coach').arrows[0].endSquare, 'd4')
  // From here on it's one board.
  host.play('d4')
  world.run(200)
  together(coach, student)
  // Also after a reload in the middle of the lesson, with the student out of reach for a moment.
  student.drop()
  coach.reload()
  world.run(2000)
  assert.equal(coach.view.student, 'lost', 'they were here a moment ago')
  coach.host?.play('d5')
  student.connect()
  world.run(1000)
  together(coach, student)
  assert.deepEqual(student.board.sans, ['d4', 'd5'])
})

test('picked up again long after the student left, the board waits for them as it was', () => {
  const { world, coach, student, host } = lesson()
  host.play('e4')
  world.run(300)
  student.drop()
  world.run(12 * 60_000)
  coach.reload()
  world.run(2000)
  assert.equal(coach.view.phase, 'live')
  assert.equal(coach.view.student, 'lost')
  coach.host?.play('e5')
  assert.equal(coach.view.trying, true)
  student.connect()
  world.run(1000)
  together(coach, student)
  assert.deepEqual(student.board.sans, ['e4'])
})

test('the coach’s own look at the student’s page works both ways, and isn’t taken for the student', () => {
  const world = new World(4)
  const coach = new Coach(world, 'coach')
  const preview = new Student(world, 'preview', true)
  coach.connect()
  const host = coach.goLive(position(3))
  preview.connect()
  world.run(2500)
  assert.equal(coach.view.student, 'none')
  assert.equal(coach.view.preview, true)
  host.play('e4')
  world.run(200)
  assert.deepEqual(preview.board.sans, ['e4'])
  preview.guest.play('e5')
  world.run(200)
  assert.deepEqual(coach.view.board.sans, ['e4', 'e5'])
  assert.deepEqual(preview.board, coach.view.board)
  // The student comes: the lesson's board, on all three.
  const student = new Student(world, 'student')
  student.connect()
  world.run(500)
  together(coach, student, preview)
  assert.deepEqual(student.board.sans, [])
  assert.equal(coach.view.student, 'here')
  assert.equal(coach.view.screens, 1)
})

test('last week’s page, still open, gets this week’s board and gives nothing of its own', () => {
  const { world, coach, student, host } = lesson()
  host.play('e4')
  student.guest.play('e5')
  world.run(500)
  coach.drop()
  coach.host = null
  world.run(3000)
  // Nobody there: what the student goes on playing is theirs alone.
  student.guest.play('Nf3')
  world.run(20 * 60_000)
  assert.equal(student.view.phase, 'idle')
  coach.connect()
  coach.goLive(position(3))
  world.run(3000)
  together(coach, student)
  assert.deepEqual(coach.view.board.sans, [])
})

// ---------- Lights ----------

test('the lights: before, here, out of sight, dropped, back', () => {
  const world = new World()
  const coach = new Coach(world, 'coach')
  const student = new Student(world, 'student')
  coach.connect()
  coach.goLive(position(3))
  world.run(3000)
  assert.equal(coach.view.student, 'none')
  assert.equal(student.view.phase, 'connecting')
  student.connect()
  world.run(300)
  assert.equal(coach.view.student, 'here')
  student.guest.away(true)
  student.sleep()
  world.run(200)
  assert.equal(coach.view.student, 'away')
  world.run(60_000)
  assert.equal(coach.view.student, 'away', 'still away, not lost: they said so')
  student.wake()
  student.guest.away(false)
  world.run(300)
  assert.equal(coach.view.student, 'here')
  student.drop()
  world.run(6000)
  assert.equal(coach.view.student, 'here')
  world.run(2500)
  assert.equal(coach.view.student, 'lost')
  assert.equal(student.view.phase, 'reconnecting')
  student.connect()
  world.run(300)
  assert.equal(coach.view.student, 'here')
  assert.equal(student.view.phase, 'live')
  coach.drop()
  world.run(9000)
  assert.equal(student.view.phase, 'quiet')
  coach.connect()
  world.run(300)
  together(coach, student)
})

test('the coach looks at Zoom and their page freezes: the student plays on, and it’s all there on return', () => {
  const { world, coach, student, host } = lesson()
  host.play('e4')
  world.run(200)
  host.away(true)
  coach.sleep()
  world.run(20_000)
  assert.equal(student.view.phase, 'quiet')
  assert.equal(student.view.coachAway, true)
  assert(student.guest.play('e5'))
  world.run(3000)
  assert(student.guest.marks({ arrows: [arrow('g1', 'f3', '#3b9cff')] }))
  assert.deepEqual(student.board.sans, ['e4', 'e5'])
  assert.equal(student.view.sending, true)
  world.run(60_000)
  coach.wake()
  host.away(false)
  world.run(2500)
  together(coach, student)
  assert.equal(student.view.coachAway, false)
  assert.deepEqual(coach.view.board.sans, ['e4', 'e5'])
  assert.equal(marksAt(coach.view.board, 'student').arrows[0].endSquare, 'f3')
})

test('back after a quarter of an hour on another app: what the student played meanwhile still counts', () => {
  const { world, coach, student, host } = lesson()
  host.play('e4')
  world.run(200)
  host.away(true)
  coach.sleep()
  world.run(60_000)
  assert(student.guest.play('e5'))
  world.run(15 * 60_000)
  coach.wake()
  host.away(false)
  world.run(3000)
  together(coach, student)
  assert.deepEqual(coach.view.board.sans, ['e4', 'e5'])
})

test('the coach’s app is shut down behind Zoom: opened again within the hour, it has what the student played meanwhile', () => {
  for (const [minutes, kept] of [
    [11, true],
    [45, true],
    [70, false],
  ] as const) {
    const { world, coach, student, host } = lesson()
    host.play('e4')
    world.run(200)
    host.away(true)
    world.run(100)
    coach.drop()
    coach.host = null
    world.run(20_000)
    assert(student.guest.play('e5'))
    world.run(minutes * 60_000)
    assert.equal(student.view.phase, kept ? 'quiet' : 'idle', `after ${minutes} minutes`)
    coach.reload()
    world.run(4000)
    together(coach, student)
    assert.deepEqual(coach.view.board.sans, kept ? ['e4', 'e5'] : ['e4'], `after ${minutes} minutes`)
  }
})

test('a student who tries out a great many moves meanwhile: they all arrive, and the page knows when it’s full', () => {
  const { world, coach, student, host } = lesson()
  host.away(true)
  coach.sleep()
  world.run(20_000)
  const there = ['Nf3', 'Nf6', 'Ng1', 'Ng8']
  let played = 0
  while (student.guest.play(there[played % 4])) {
    played += 1
    if (played % 10 === 0) world.run(1500)
  }
  assert.equal(played, 90)
  assert.equal(student.view.full, true)
  coach.wake()
  host.away(false)
  world.run(4000)
  together(coach, student)
  assert.equal(coach.view.board.sans.length, 90)
  assert.equal(student.view.full, false)
  assert(student.guest.play(there[played % 4]))
})

test('heard one way only: neither side is told all is well', () => {
  for (const deaf of ['coach', 'student']) {
    const { world, coach, student } = lesson()
    world.stop = (_m, _from, to) => to.name === deaf
    world.run(12_000)
    assert.equal(coach.view.student, 'lost', `the ${deaf} hears nothing`)
    assert.equal(student.view.phase, 'quiet', `the ${deaf} hears nothing`)
    world.stop = null
    world.run(3000)
    together(coach, student)
    assert.equal(coach.view.student, 'here')
  }
})

test('two screens, and one that stays behind', () => {
  const { world, coach, student, host } = lesson()
  assert.equal(coach.view.screens, 1)
  const phone = new Student(world, 'phone')
  phone.connect()
  world.run(1000)
  assert.equal(coach.view.screens, 2)
  assert.equal(coach.view.behind, false)
  // Its messages get out, the board doesn't get in; it hasn't noticed itself yet.
  world.stop = (m, _from, to) => to === phone && m.t === 'state'
  host.play('e4')
  world.run(3000)
  assert.equal(coach.view.behind, false, 'a moment is nothing')
  world.run(3000)
  assert.equal(coach.view.behind, true)
  world.stop = null
  world.run(3000)
  assert.equal(coach.view.behind, false)
  together(coach, student, phone)
  phone.drop()
  world.run(8000)
  assert.equal(coach.view.screens, 1)
  assert.equal(coach.view.student, 'here')
})

test('a clock set back an hour in the middle of the lesson changes nothing', () => {
  for (const which of ['coach', 'student']) {
    const { world, coach, student, host } = lesson()
    const device = which === 'coach' ? coach : student
    device.skew -= 3600_000
    world.run(3000)
    together(coach, student)
    host.play('e4')
    student.guest.play('e5')
    world.run(200)
    student.guest.play('e5')
    world.run(500)
    together(coach, student)
    assert.deepEqual(coach.view.board.sans, ['e4', 'e5'])
    const before = world.sent
    world.run(30_000)
    assert.equal(coach.view.student, 'here')
    assert.equal(student.view.phase, 'live')
    assert((world.sent - before) / 30 < 3)
  }
})

test('a page whose timers are asleep still counts as there, and still gets the moves', () => {
  const { world, coach, student, host } = lesson()
  // Chrome slows a covered window's timers to one a minute; messages still arrive.
  student.tick = () => {}
  world.run(120_000, () => assert.equal(coach.view.student, 'here'))
  host.play('e4')
  world.run(100)
  assert.deepEqual(student.board, coach.view.board)
  student.guest.tick()
  coach.tick = () => {}
  world.run(500)
  student.tick = () => student.guest.tick()
  world.run(120_000, () => assert.equal(student.view.phase, 'live'))
  student.guest.play('e5')
  world.run(200)
  assert.deepEqual(coach.view.board.sans, ['e4', 'e5'])
})

test('two people talking don’t set off a storm', () => {
  const { world, coach, student } = lesson()
  const another = new Student(world, 'another')
  another.connect()
  world.run(2000)
  const before = world.sent
  world.run(60_000)
  const perSecond = (world.sent - before) / 60
  assert(perSecond < 3, `${perSecond} messages a second`)
  together(coach, student, another)
})

// ---------- Reloads ----------

test('reloaded just after “Go live”: the board still goes up', () => {
  const { world, coach, student, host } = lesson()
  host.play('e4')
  world.run(300)
  host.end()
  world.run(3000)
  coach.goLive(position(1))
  world.run(200)
  coach.host?.marks({ arrows: [arrow('d1', 'd8')] })
  coach.reload()
  world.run(3000)
  together(coach, student)
  assert.equal(student.board.id, position(1).id)
  assert.equal(marksAt(student.board, 'coach').arrows.length, 1)
})

test('ended right after a reload: the student is told', () => {
  const { world, coach, student } = lesson()
  coach.reload()
  world.run(200)
  assert.equal(coach.view.phase, 'starting')
  coach.host?.end()
  world.run(500)
  assert.equal(student.view.phase, 'ended')
})

test('the coach’s page reloads: everything is still there', () => {
  const { world, coach, student, host } = lesson()
  host.play('e4')
  student.world.run(100)
  student.guest.play('e5')
  world.run(100)
  host.marks({ arrows: [arrow('g1', 'f3')] })
  const before = coach.view.board
  coach.reload()
  student.guest.marks({ arrows: [arrow('b8', 'c6')] })
  world.run(4000)
  together(coach, student)
  assert.deepEqual(coach.view.board.sans, before.sans)
  assert.equal(marksAt(coach.view.board, 'coach').arrows.length, 1)
  assert.equal(marksAt(coach.view.board, 'student').arrows.length, 1, 'drawn while the coach was away')
})

test('a move the coach’s page played but never got to confirm before reloading counts once', () => {
  const { world, coach, student } = lesson()
  world.stop = (m, from) => m.t === 'state' && from === coach
  student.guest.play('Nf3')
  world.run(100)
  assert.deepEqual(coach.view.board.sans, ['Nf3'])
  world.stop = null
  coach.reload()
  world.run(4000)
  together(coach, student)
  assert.deepEqual(coach.view.board.sans, ['Nf3'])
})

test('nothing could be kept on the coach’s device: the student’s page still has the board', () => {
  const { world, coach, student, host } = lesson()
  const early = structuredClone(coach.saved)
  for (const san of ['e4', 'e5', 'Nf3']) host.play(san)
  world.run(300)
  coach.saved = early
  coach.reload()
  world.run(4000)
  together(coach, student)
  assert.deepEqual(coach.view.board.sans, ['e4', 'e5', 'Nf3'])
})

test('the student’s page reloads: the board comes straight back', () => {
  const { world, coach, student, host } = lesson()
  host.play('e4')
  world.run(200)
  student.reload()
  world.run(400)
  together(coach, student)
  assert(student.guest.play('c5'))
  world.run(200)
  together(coach, student)
  assert.deepEqual(coach.view.board.sans, ['e4', 'c5'])
})

test('a phone shut the student’s page down behind Zoom: opened again it has the board and what they did, with nobody there', () => {
  const { world, coach, student, host } = lesson()
  host.play('e4')
  host.look({ skin: 'uptown' })
  world.run(200)
  host.away(true)
  world.run(200)
  coach.sleep()
  world.run(20_000)
  assert(student.guest.play('e5'))
  assert(student.guest.play('Nf3'))
  assert(student.guest.marks(drawing(arrow('f3', 'e5'))))
  world.run(10 * 60_000)
  const kept = student.put()
  student.drop()
  student.guest = student.load(kept)
  assert.deepEqual(student.board.sans, ['e4', 'e5', 'Nf3'], 'from the first moment')
  assert.equal(student.view.phase, 'reconnecting')
  assert.deepEqual(student.view.look, { skin: 'uptown' })
  assert(student.view.sending)
  student.connect()
  world.run(5000)
  assert.equal(student.view.phase, 'quiet')
  assert.equal(student.view.coachAway, true)
  assert(student.guest.play('Nc6'), 'and they play on')
  coach.wake()
  coach.host?.away(false)
  world.run(2500)
  together(coach, student)
  assert.deepEqual(coach.view.board.sans, ['e4', 'e5', 'Nf3', 'Nc6'])
  assert.equal(marksAt(coach.view.board, 'student', 3).arrows.length, 1)
  assert.equal(student.view.sending, false)
})

test('a move the student’s page had said before it loaded again is never played twice', () => {
  const { world, coach, student, host } = lesson()
  host.play('e4')
  world.run(200)
  // It arrives, but the word that it did doesn't.
  world.stop = (m, from) => m.t === 'state' && from === coach
  assert(student.guest.play('e5'))
  world.run(300)
  assert.deepEqual(coach.view.board.sans, ['e4', 'e5'])
  const kept = student.put()
  student.drop()
  world.stop = null
  // The coach starts over, and it stands where it was played once more.
  host.reset()
  host.play('e4')
  student.guest = student.load(kept)
  assert(student.view.sending)
  student.connect()
  world.run(3000)
  together(coach, student)
  assert.deepEqual(coach.view.board.sans, ['e4'])
  assert.equal(student.view.sending, false)
  // And what they do next counts.
  assert(student.guest.play('c5'))
  world.run(300)
  together(coach, student)
  assert.deepEqual(coach.view.board.sans, ['e4', 'c5'])
})

test('a page that loads again after the lesson moved on, or was over, shows how things are now', () => {
  const { world, coach, student, host } = lesson()
  host.play('e4')
  world.run(200)
  const old = student.put()
  host.show(position(1))
  world.run(200)
  student.reload(old)
  world.run(400)
  together(coach, student)
  assert.equal(student.board.id, position(1).id)
  host.end()
  world.run(300)
  assert.equal(student.view.phase, 'ended')
  assert.equal(student.put(), null, 'a lesson that’s over isn’t kept')
  // Shut down just before the end came.
  student.reload(old)
  world.run(1500)
  assert.equal(student.view.phase, 'ended')
})

// ---------- More than one device ----------

test('a second device asks before taking over, and carries on from the same board', () => {
  const { world, coach, student, host } = lesson()
  host.play('e4')
  world.run(200)
  const ipad = new Coach(world, 'ipad')
  ipad.connect()
  ipad.goLive(position(3))
  world.run(3000)
  assert.equal(ipad.view.phase, 'elsewhere')
  assert.equal(coach.view.phase, 'live')
  together(coach, student)
  ipad.host?.takeOver()
  world.run(500)
  assert.equal(coach.view.phase, 'elsewhere')
  together(ipad, student)
  assert.deepEqual(ipad.view.board.sans, ['e4'], 'the same position, with the moves on it')
  assert.equal(coach.host?.play('e5'), false, 'only one device runs the board')
  // And back.
  ipad.host?.play('d5')
  world.run(300)
  coach.host?.takeOver()
  world.run(500)
  together(coach, student)
  assert.equal(ipad.view.phase, 'elsewhere')
  assert.deepEqual(coach.view.board.sans, ['e4', 'd5'])
})

test('a device that slept through being replaced doesn’t take the board back when it wakes', () => {
  const { world, coach, student } = lesson()
  coach.sleep()
  world.run(10_000)
  const ipad = new Coach(world, 'ipad')
  ipad.connect()
  ipad.goLive(position(1))
  world.run(3000)
  together(ipad, student)
  // The new device is out of reach for a moment just as the old one wakes.
  ipad.drop()
  coach.wake()
  world.run(5000)
  assert.equal(coach.view.phase, 'elsewhere')
  assert.deepEqual(student.board, position(1))
  ipad.connect()
  world.run(1000)
  together(ipad, student)
  // Reloading it doesn't either.
  coach.reload()
  world.run(3000)
  assert.equal(coach.view.phase, 'elsewhere')
  together(ipad, student)
})

test('taking over just after waking up: with everything that happened meanwhile', () => {
  const { world, coach, student, host } = lesson()
  const ipad = new Coach(world, 'ipad')
  ipad.connect()
  ipad.goLive(position(1))
  world.run(3000)
  assert.equal(ipad.view.phase, 'elsewhere')
  ipad.sleep()
  for (const san of ['e4', 'e5', 'Nf3']) host.play(san)
  world.run(20_000)
  ipad.wake()
  ipad.host?.takeOver()
  assert.equal(ipad.view.taking, true)
  world.run(500)
  assert.equal(ipad.view.taking, false)
  together(ipad, student)
  assert.deepEqual(ipad.view.board.sans, ['e4', 'e5', 'Nf3'])
  assert.equal(coach.view.phase, 'elsewhere')
})

test('a device that slept through being replaced says nothing of its own when it wakes or reloads', () => {
  for (const back of ['wakes', 'reloads']) {
    const { world, coach, student, host } = lesson()
    host.play('e4')
    world.run(300)
    coach.sleep()
    world.run(10_000)
    const ipad = new Coach(world, 'ipad')
    ipad.connect()
    ipad.goLive(position(1))
    world.run(3000)
    ipad.host?.play('Rd8#')
    world.run(300)
    // The new one is out of reach just then: only the student's page is there to say so.
    ipad.drop()
    let old = 0
    world.stop = (m, from) => {
      if (from === coach && m.t === 'state') old += 1
      return false
    }
    coach.awake = true
    if (back === 'wakes') coach.wake()
    else coach.reload()
    world.run(5000)
    assert.equal(coach.view.phase, 'elsewhere', back)
    assert.equal(old, 0, back)
    ipad.connect()
    world.run(1000)
    together(ipad, student)
    assert.deepEqual(student.board.sans, ['Rd8#'])
  }
})

test('with nobody there to say otherwise it carries on, and gives way once the other is back', () => {
  const { world, coach, student } = lesson()
  coach.sleep()
  const ipad = new Coach(world, 'ipad')
  world.run(10_000)
  ipad.connect()
  ipad.goLive(position(1))
  world.run(3000)
  ipad.drop()
  student.drop()
  coach.wake()
  world.run(3000)
  assert.equal(coach.view.phase, 'live')
  ipad.connect()
  world.run(3000)
  assert.equal(coach.view.phase, 'elsewhere')
  student.connect()
  world.run(1000)
  together(ipad, student)
})

test('a device put in charge by hand isn’t undone by one waking up with a clock that runs ahead', () => {
  const world = new World(6)
  const mac = new Coach(world, 'mac')
  const student = new Student(world, 'student')
  mac.skew = 2 * 3600_000
  mac.connect()
  mac.goLive(position(3))
  student.connect()
  world.run(3000)
  together(mac, student)
  mac.sleep()
  student.sleep()
  world.run(10_000)
  // No one is there to tell the iPad of the Mac's number.
  const ipad = new Coach(world, 'ipad')
  ipad.connect()
  ipad.goLive(position(1))
  world.run(3000)
  assert.equal(ipad.view.phase, 'live')
  mac.wake()
  world.run(3000)
  assert.equal(ipad.view.phase, 'live')
  assert.equal(mac.view.phase, 'elsewhere')
  student.wake()
  world.run(1000)
  together(ipad, student)
})

test('a device whose clock is behind still gets through', () => {
  const { world, coach, student } = lesson()
  coach.sleep()
  world.run(30_000)
  const ipad = new Coach(world, 'ipad')
  ipad.skew = -3 * 3600_000
  // The student's page is asleep while it starts, so there's no one to warn it.
  student.sleep()
  ipad.connect()
  ipad.goLive(position(1))
  world.run(4000)
  assert.equal(ipad.view.phase, 'live')
  student.wake()
  world.run(1500)
  together(ipad, student)
  coach.wake()
  world.run(3000)
  together(ipad, student)
  assert.equal(coach.view.phase, 'elsewhere')
})

test('two devices that both think they run it: one steps back, the student follows the other', () => {
  const world = new World(5)
  const a = new Coach(world, 'a')
  const b = new Coach(world, 'b')
  const student = new Student(world, 'student')
  // They start without hearing each other.
  world.stop = (_m, from, to) => from instanceof Coach && to instanceof Coach
  a.connect()
  b.connect()
  a.goLive(position(1))
  b.goLive(position(3))
  world.run(3000)
  student.connect()
  world.run(1000)
  world.stop = null
  world.run(4000)
  const live = [a, b].filter((c) => c.view.phase === 'live')
  assert.equal(live.length, 1)
  together(live[0], student)
})

test('the coach’s device dies: another one going live on the same position has the moves', () => {
  const { world, coach, student, host } = lesson()
  host.play('e4')
  world.run(200)
  student.guest.play('e5')
  world.run(200)
  coach.sleep()
  world.run(20_000)
  const ipad = new Coach(world, 'ipad')
  ipad.connect()
  ipad.goLive(position(3))
  world.run(3000)
  together(ipad, student)
  assert.deepEqual(ipad.view.board.sans, ['e4', 'e5'])
})

test('a second tab opening the app listens longer than the first one reloading', () => {
  const { world, coach, student } = lesson()
  const tab = new Coach(world, 'tab')
  tab.saved = structuredClone(coach.saved)
  coach.reload()
  tab.connect()
  tab.open({ board: tab.saved!.board, saved: tab.saved!, patience: 2000 })
  world.run(6000)
  assert.equal(tab.view.phase, 'elsewhere')
  together(coach, student)
})

// ---------- The end ----------

test('ending the lesson, and going live again on the same link', () => {
  const { world, coach, student, host } = lesson()
  host.play('e4')
  world.run(200)
  world.net.loss = 0.5
  host.end()
  world.run(3000)
  world.net.loss = 0
  assert.equal(student.view.phase, 'ended')
  assert.equal(student.guest.play('e5'), false)
  world.run(60_000)
  coach.goLive(position(3))
  world.run(3000)
  together(coach, student)
  assert.deepEqual(coach.view.board.sans, [], 'a new lesson starts the position afresh')
})

test('the end reaches a page that was asleep when it came, minutes later', () => {
  const { world, coach, student, host } = lesson()
  student.guest.away(true)
  student.sleep()
  world.run(5000)
  host.end()
  world.run(8 * 60_000)
  assert.equal(host.finished(), false, 'still there to tell')
  student.wake()
  student.guest.away(false)
  world.run(300)
  assert.equal(student.view.phase, 'ended')
  world.run(3 * 60_000)
  assert.equal(host.finished(), true)
  // With no one ever there, there's no one to tell.
  const early = new World(2)
  const alone = new Coach(early, 'alone')
  alone.connect()
  alone.goLive(position(0))
  early.run(3000)
  alone.host?.end()
  early.run(3000)
  assert.equal(alone.host?.finished(), true)
  assert.equal(coach.view.phase, 'ended')
})

test('ended on one device, over on the other, even one that was asleep', () => {
  const { world, coach, student } = lesson()
  coach.sleep()
  const ipad = new Coach(world, 'ipad')
  world.run(10_000)
  ipad.connect()
  ipad.goLive(position(1))
  world.run(3000)
  ipad.host?.end()
  world.run(3000)
  ipad.drop()
  coach.wake()
  world.run(6000)
  assert.equal(coach.view.phase, 'ended')
  assert.equal(student.view.phase, 'ended')
})

// ---------- What arrives is checked ----------

test('nonsense is as if it never came', () => {
  const { coach, student, world } = lesson()
  const states: unknown[] = []
  const tap = new Student(world, 'tap')
  tap.connect()
  tap.hear = (m) => void states.push(m)
  world.run(3000)
  const good = structuredClone(states.find((m) => (m as Msg).t === 'state')) as Record<string, unknown> & { board: Record<string, unknown> }
  assert(parse(good))
  const bad: unknown[] = [
    null,
    7,
    'state',
    [],
    {},
    { v: 1 },
    { v: 1, t: 'state' },
    { ...good, epoch: -1 },
    { ...good, epoch: 1e300 },
    { ...good, seq: 'x' },
    { ...good, host: '' },
    { ...good, hears: ['a b'] },
    { ...good, n: undefined },
    { ...good, over: 'abc' },
    { ...good, acks: { a: -1 } },
    { ...good, board: null },
    { ...good, board: { ...good.board, start: '<img src=x>' } },
    { ...good, board: { ...good.board, sans: ['e4', 'e4'] } },
    { ...good, board: { ...good.board, sans: ['e4'], at: 2 } },
    { ...good, board: { ...good.board, marks: { coach: {}, student: { 0: { arrows: [{ startSquare: 'a1', endSquare: 'a2', color: 'red;}' }], highlights: [] } } } } },
    { v: 1, t: 'hello', me: 'a b' },
    { v: 1, t: 'who', host: 'abc' },
    { v: 1, t: 'have', me: 'abc', ago: -5, state: good },
    { v: 1, t: 'acts', me: 'abc', list: 'x' },
  ]
  for (const m of bad) assert.equal(parse(m), null, JSON.stringify(m))
  assert.deepEqual(parse({ ...good, v: 2 }), { t: 'newer' })
  // One bad item is turned down like any other, and doesn't hold up the ones after it.
  const acts = parse({ v: 1, t: 'acts', me: 'zz', list: [{ n: 1, kind: 'move', san: '???', place: {} }, { n: 2, kind: 'move', san: 'e4', place: { id: coach.view.board.id, at: 0, moves: '' } }] })
  assert(acts && acts.t === 'acts')
  coach.hear(acts)
  world.run(300)
  assert.deepEqual(coach.view.board.sans, ['e4'])
  together(coach, student)
})

test('the student is only ever told what is on the board', () => {
  const { coach, world } = lesson()
  const keys = new Set<string>()
  const walk = (x: unknown) => {
    if (Array.isArray(x)) x.forEach(walk)
    else if (x && typeof x === 'object')
      for (const [k, v] of Object.entries(x)) {
        if (!/^\d+$/.test(k)) keys.add(k)
        walk(v)
      }
  }
  world.stop = (m, from) => {
    if (from === coach) walk({ ...m, acks: {} })
    return false
  }
  coach.host?.play('e4')
  coach.host?.marks({ arrows: [arrow('g1', 'f3')], highlights: [{ square: 'e4', color: '#2ecc7166' }] })
  coach.host?.look({ skin: 'folder', board: 'wood', pieces: 'cburnett' })
  world.run(3000)
  assert.deepEqual([...keys].sort(), ['acks', 'arrows', 'at', 'auto', 'away', 'board', 'coach', 'color', 'endSquare', 'ended', 'epoch', 'hears', 'highlights', 'host', 'id', 'look', 'marks', 'met', 'n', 'over', 'pieces', 'sans', 'seq', 'side', 'skin', 'square', 'start', 'startSquare', 'student', 't', 'v'].sort())
})

// ---------- Anything can happen ----------

function randomMove(roll: ReturnType<typeof dice>, board: LiveBoard | null): string | null {
  if (!board) return null
  const moves = new Chess(fenOf(board)).moves()
  return moves.length ? roll.pick(moves) : null
}
const randomSquare = (roll: ReturnType<typeof dice>) => `${'abcdefgh'[roll.below(8)]}${1 + roll.below(8)}`
const randomMarks = (roll: ReturnType<typeof dice>): Marks =>
  roll.chance(0.3) ? { arrows: [], highlights: [] } : { arrows: Array.from({ length: roll.below(3) }, () => arrow(randomSquare(roll), randomSquare(roll))), highlights: Array.from({ length: roll.below(3) }, () => ({ square: randomSquare(roll), color: '#e5534b66' })) }

/** A minute and a half of everything going wrong at once, then ten quiet seconds. */
function chaos(seed: number, devices: number) {
  const world = new World(seed)
  const roll = dice(seed * 7919)
  world.net = { loss: roll.pick([0, 0.05, 0.2, 0.5]), twice: roll.pick([0, 0.1, 0.4]), min: 10, max: roll.pick([60, 400, 2500]) }
  const coaches = Array.from({ length: devices }, (_, i) => new Coach(world, `coach${i}`))
  const students = [new Student(world, 'student0')]
  if (roll.chance(0.3)) students.push(new Student(world, 'student1'))
  for (const d of [...coaches, ...students]) d.skew = roll.chance(0.2) ? Math.round((roll.next() - 0.5) * 2 * 3600_000) : 0
  coaches[0].connect()
  coaches[0].goLive(position(roll.below(4)))
  students.forEach((s) => s.connect())
  const kept: LiveBoard[] = []
  const old = new Map<Student, GuestSave | null>()

  const coachDoes = (c: Coach) => {
    const h = c.host
    if (!h) {
      if (roll.chance(0.3)) {
        if (!c.up) c.connect()
        c.goLive(position(roll.below(4)))
      }
      return
    }
    const v = h.view()
    if (v.phase === 'elsewhere') {
      if (roll.chance(0.15)) h.takeOver()
      return
    }
    const what = roll.below(10)
    if (roll.chance(0.1)) h.away(roll.chance(0.5))
    if (what < 4) {
      const san = randomMove(roll, v.board)
      if (san) h.play(san)
    } else if (what === 4) h.step(roll.below(v.board.sans.length + 1))
    else if (what === 5) h.marks(randomMarks(roll))
    else if (what === 6) h.undo()
    else if (what === 7) {
      kept.push(v.board)
      h.show(roll.chance(0.5) ? position(roll.below(4)) : roll.pick(kept))
    } else if (what === 8) h.reset()
    else h.side(roll.chance(0.5) ? 'w' : 'b')
  }
  const studentDoes = (s: Student) => {
    const v = s.view
    const what = roll.below(4)
    if (what < 2) {
      const san = randomMove(roll, v.board)
      if (san) s.guest.play(san)
    } else if (what === 2) s.guest.marks(randomMarks(roll))
    else s.guest.pick(roll.chance(0.5) ? null : randomSquare(roll))
  }
  const trouble = (d: Coach | Student) => {
    const what = roll.below(5)
    if (!d.awake) return d.wake()
    // The student's page has put by where it was, just now or a while ago, or it hasn't.
    if (what === 0) d instanceof Student ? d.reload(roll.pick([null, d.put(), old.get(d) ?? null])) : d.reload()
    else if (what === 1) d.sleep()
    else if (d.up) d.drop()
    else d.connect()
  }

  world.run(90_000, () => {
    if (roll.chance(0.02)) {
      const c = roll.pick(coaches)
      if (c.awake) coachDoes(c)
    }
    if (roll.chance(0.02)) {
      const s = roll.pick(students)
      if (s.awake) studentDoes(s)
      if (roll.chance(0.1)) old.set(s, s.put())
    }
    if (roll.chance(0.002)) trouble(roll.pick<Coach | Student>([...coaches, ...students]))
    if (world.t % 1000 < STEP)
      for (const s of students) {
        const b = s.view.board
        if (b) assert.equal(movesOf(b).length, b.sans.length)
      }
  })

  // Everything comes good.
  world.net = { loss: 0, twice: 0, min: 10, max: 80 }
  for (const d of [...coaches, ...students]) {
    if (!d.awake) d.wake()
    if (!d.up) d.connect()
  }
  world.run(10_000)
  // Every device replaced, or closed: the coach asks for the board back on one of them.
  if (!coaches.some((c) => c.host?.view().phase === 'live')) {
    const c = roll.pick(coaches.filter((x) => x.host))
    assert.equal(c.view.phase, 'elsewhere')
    c.host?.takeOver()
    world.run(3000)
  }
  const live = coaches.filter((c) => c.host?.view().phase === 'live')
  assert.equal(live.length, 1, `one device runs the board, not ${live.length}`)
  together(live[0], ...students)
  assert.equal(live[0].view.student, 'here')
  // And it works: a drawing each way.
  live[0].host?.marks(drawing(arrow('a1', 'h8')))
  students[0].guest.marks(drawing(arrow('h1', 'a8')))
  world.run(500)
  together(live[0], ...students)
  assert.equal(marksAt(live[0].view.board, 'student').arrows[0].endSquare, 'a8')
}

// RUNS=1000 FROM=5000 npm test: more of them, other ones.
const RUNS = Number(process.env.RUNS ?? 100)
const FROM = Number(process.env.FROM ?? 1)
for (const devices of [1, 2, 3])
  test(`${RUNS} lessons where everything goes wrong, ${devices} coach device${devices > 1 ? 's' : ''}`, () => {
    for (let seed = FROM; seed < FROM + RUNS; seed++) {
      try {
        chaos(seed, devices)
      } catch (e) {
        throw new Error(`seed ${seed}, ${devices} devices: ${(e as Error).message}`, { cause: e })
      }
    }
  })
