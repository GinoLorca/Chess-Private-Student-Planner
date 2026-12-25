import assert from 'node:assert/strict'
import { Chess } from 'chess.js'
import { boardId, fenOf, newBoard, type LiveBoard, type Marks } from '../src/lib/live/board.ts'
import { newGroup } from '../src/lib/live/group.ts'
import { createGuest, type Guest, type GuestSave } from '../src/lib/live/guest.ts'
import { createHost, type Host, type HostSave, type HostStart } from '../src/lib/live/host.ts'
import { parse, type Msg } from '../src/lib/live/protocol.ts'

// A network and a clock for the live lessons' tests: messages get lost, late,
// doubled and out of order; pages reload, sleep and lose their connection.

export function dice(seed: number) {
  let a = seed | 0
  const next = () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return { next, below: (n: number) => Math.floor(next() * n), chance: (p: number) => next() < p, pick: <T>(list: T[]): T => list[Math.floor(next() * list.length)] }
}

export const STEP = 20
export const TICK = 500

export abstract class Device {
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
/** The names of pages start from the beginning again: the same lesson then says the same, letter by letter. */
export const sameNames = () => void (ids = 0)

/** One of the coach's devices: what the app does around the engine (keep, reload, go live). */
export class Coach extends Device {
  host: Host | null = null
  saved: HostSave | null = null
  open(start: HostStart) {
    this.host = createHost({ me: newId('h'), now: this.now, send: this.say, save: (s) => (this.saved = structuredClone(s)) }, start)
    if (this.up) this.host.wire(true)
    return this.host
  }
  /** With a student, or with a group (a lesson of that name). `over`: the lesson this device has just ended. */
  goLive(board: LiveBoard, group?: string, over?: string[]) {
    return this.open({ board, chosen: true, ...(group !== undefined && { group: newGroup(group) }), ...(over && { over }) })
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
export class Student extends Device {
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

export class World {
  t = 1_798_000_000_000
  devices: Device[] = []
  post: { at: number; to: Device; raw: string }[] = []
  net = { loss: 0, twice: 0, min: 20, max: 60 }
  roll: ReturnType<typeof dice>
  sent = 0
  /** Everything said, as it goes out. */
  tap: ((raw: string, from: Device) => void) | null = null
  /** Stop one particular message on its way. */
  stop: ((msg: Msg, from: Device, to: Device) => boolean) | null = null
  constructor(seed = 1) {
    this.roll = dice(seed)
  }
  carry(from: Device, msg: Msg) {
    assert(from.up, `${from.name} spoke with no connection`)
    const raw = JSON.stringify(msg)
    this.sent += 1
    this.tap?.(raw, from)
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

export const POSITIONS = [
  'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR w KQkq - 0 1',
  '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1',
  '4k3/P7/8/8/8/8/p7/4K3 b - - 0 1',
  'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
]
export const position = (n: number) => newBoard(boardId('room', `p${n}`, POSITIONS[n]), POSITIONS[n])
export const arrow = (from: string, to: string, color = '#2ecc71') => ({ startSquare: from, endSquare: to, color, auto: false as const, seq: 1 })
export const drawing = (...arrows: ReturnType<typeof arrow>[]): Marks => ({ arrows, highlights: [] })

export function randomMove(roll: ReturnType<typeof dice>, board: LiveBoard | null): string | null {
  if (!board) return null
  const moves = new Chess(fenOf(board)).moves()
  return moves.length ? roll.pick(moves) : null
}
export const randomSquare = (roll: ReturnType<typeof dice>) => `${'abcdefgh'[roll.below(8)]}${1 + roll.below(8)}`
export const randomMarks = (roll: ReturnType<typeof dice>): Marks =>
  roll.chance(0.3) ? { arrows: [], highlights: [] } : { arrows: Array.from({ length: roll.below(3) }, () => arrow(randomSquare(roll), randomSquare(roll))), highlights: Array.from({ length: roll.below(3) }, () => ({ square: randomSquare(roll), color: '#e5534b66' })) }
