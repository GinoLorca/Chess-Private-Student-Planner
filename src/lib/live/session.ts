import type { SolveLook } from '../shareSolve.ts'
import { boardId, newBoard, playAlong, type LiveBoard, type Marks, type Place, type Side } from './board.ts'
import { freshStart } from './fresh.ts'
import { newGroup, type Seat } from './group.ts'
import { createHost, type Host, type HostPhase, type HostSave, type HostStart, type HostView } from './host.ts'
import { GROUP_VERSION, MAX_OVER, VERSION, compareClaims, parse, parseAcks, parseBoard, parseClaim, parseGroup, parseLook, type Claim } from './protocol.ts'
import { onTick } from './ticker.ts'
import { openWire, type Wire, type WireServer } from './wire.ts'

// ---------------------------------------------------------------------------
// The coach's live lesson: one board shared with one student, or with a group
// (which has a room of its own, as a student has). It belongs to no screen, so
// it goes on while the coach moves about the app, and it's kept on the device
// after every change, so a reload carries on where it was.
//
// The board itself, who has it and what's said about it are the engine's
// (host.ts). Here is what the engine doesn't know: which position of which
// lesson is on it, how the other positions were left, and whether the coach
// has stepped away from it ("Just me"). None of that leaves this device.
//
// The app has one of these (index.ts); the tests make their own.
// ---------------------------------------------------------------------------

export interface LiveStudent {
  id: string
  name: string
}
/** All groups share one link. */
export const GROUP: LiveStudent = { id: 'group', name: 'Group' }

/** A position of the coach's, to go on the shared board. Only `start` and `side` are ever sent. */
export interface LivePosition {
  /** Which one it is: its id (a level has one of its own). */
  key: string
  /** What goes on the board: its start, or where a line has got to (full FEN). */
  start: string
  /** The student's colour, unless the coach picks the other one. */
  side: Side
  /** How many moves of the answer have been played at `start`. */
  step: number
  /** Coach view on it, and what it's called. */
  href: string
  name: string
}

/** The lesson as the app's screens need it: changes only now and then. What's on the board and who's there is `view()`. */
export interface LiveInfo {
  student: LiveStudent
  /** With a group: who's in it and the question are in `view().group`. */
  group: boolean
  room: string
  phase: Exclude<HostPhase, 'ended'>
  /** Taking the board over from another device. */
  taking: boolean
  /** The other device that runs the board is answering. */
  otherHere: boolean
  /** Coach view has a board of its own; the student keeps the shared one. */
  justMe: boolean
  /** Which position of the coach's the shared board is; null when this device doesn't know (it was put up on another one). */
  at: LivePosition | null
  boardId: string
  startedAt: number
  /** Something is going on: worth keeping the screen on for. */
  awake: boolean
  /** The student's page is newer than this one, which has to reload. */
  outdated: boolean
}

interface Session {
  room: string
  student: LiveStudent
  startedAt: number
  /** The last time anything was done on the board, by either side. */
  usedAt: number
  justMe: boolean
  look: SolveLook
  /** By board: which position it is. */
  positions: Map<string, LivePosition>
  /** By board: how it was left, for when the coach comes back to it (checked when it's used). */
  boards: Map<string, unknown>
  /** By position: the student's colour, once the coach has picked it. */
  sides: Map<string, Side>
  /** This page's name for the engine, and the claim of the kept copy it was opened from. */
  me: string
  from: Claim | null
  host: Host
  wire: Wire
  saved: HostSave | null
  seen: LiveBoard | null
}

type Kept = Pick<Session, 'room' | 'student' | 'startedAt' | 'usedAt' | 'justMe' | 'look' | 'positions' | 'boards' | 'sides'> & { host: HostSave }

const KEY = 'live-lesson'
/** Says which tab was running the board: that one carries on at once after a reload, another listens a little longer first. */
const TAB = 'live-lesson-tab'
/** Nothing done on the board for this long: the coach forgot to end it. */
const FORGET_AFTER = 3 * 3600_000
/** And if another device had taken it over, it's sooner past caring. */
const FORGET_TAKEN_AFTER = 3600_000
/** With no student and nothing done for this long, the screen may sleep. */
const AWAKE_FOR = 15 * 60_000
const LISTEN_LONGER = 2000
const MAX_KEPT = 60

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
const text = (x: unknown): x is string => typeof x === 'string' && x.length <= 300
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => (byte % 36).toString(36)).join('')

/** The last thing put in stays; the oldest goes when there are too many. */
function put<V>(map: Map<string, V>, key: string, value: V) {
  map.delete(key)
  map.set(key, value)
  if (map.size > MAX_KEPT) map.delete(map.keys().next().value as string)
}
const mapOf = (x: unknown) => new Map(isObj(x) ? Object.entries(x).slice(-MAX_KEPT) : [])

function parsePosition(x: unknown): LivePosition | null {
  if (!isObj(x) || !text(x.key) || !text(x.start) || !text(x.href) || !x.href.startsWith('/') || !text(x.name)) return null
  return { key: x.key, start: x.start, side: x.side === 'b' ? 'b' : 'w', step: typeof x.step === 'number' ? x.step : 0, href: x.href, name: x.name }
}

/**
 * What was kept, checked as strictly as what comes over the network; null for anything that isn't right.
 * (With a group in it, it says so: an app from before groups leaves it alone.)
 */
function parseKept(raw: unknown): Kept | null {
  if (!isObj(raw) || (raw.v !== VERSION && raw.v !== GROUP_VERSION) || !text(raw.room) || !/^[a-z0-9]{6,32}$/.test(raw.room) || !isObj(raw.student) || !text(raw.student.id) || !text(raw.student.name) || !isObj(raw.host)) return null
  const h = raw.host
  const claim = parseClaim(h)
  const board = parseBoard(h.board)
  const acks = parseAcks(h.acks)
  const group = raw.v === GROUP_VERSION ? parseGroup(h.group) : undefined
  if (!claim || !board || !acks || group === null || typeof h.seq !== 'number' || typeof raw.startedAt !== 'number' || typeof raw.usedAt !== 'number') return null
  const positions = new Map<string, LivePosition>()
  for (const [id, x] of mapOf(raw.positions)) {
    const p = parsePosition(x)
    if (p) positions.set(id, p)
  }
  const sides = new Map<string, Side>()
  for (const [key, side] of mapOf(raw.sides)) if (side === 'w' || side === 'b') sides.set(key, side)
  return {
    room: raw.room,
    student: { id: raw.student.id, name: raw.student.name },
    startedAt: raw.startedAt,
    usedAt: raw.usedAt,
    justMe: raw.justMe === true,
    look: parseLook(raw.look),
    positions,
    boards: mapOf(raw.boards),
    sides,
    host: { ...claim, seq: h.seq, board, acks, heard: typeof h.heard === 'number' ? h.heard : null, replaced: h.replaced === true, chosen: h.chosen === true, ...(group && { group }) },
  }
}

export interface LiveStart {
  /** GROUP for a group. */
  student: LiveStudent
  room: string
  position: LivePosition
}

export function createLive(server: WireServer | null, storage: { device: () => Storage; tab: () => Storage } = { device: () => localStorage, tab: () => sessionStorage }) {
  let current: Session | null = null
  /** Lessons that have ended but may still have to tell a page that was asleep. */
  const ending = new Set<Session>()
  let look: SolveLook = {}
  let resting: (() => void) | null = null
  let watching = false
  let title: string | null = null
  const listeners = new Set<() => void>()

  // ---------- Kept on the device ----------
  // Storage can be full or off: then a reload finds nothing, and the board comes back from the student's page.

  function stored(): unknown {
    try {
      return JSON.parse(storage.device().getItem(KEY) ?? 'null')
    } catch {
      return null
    }
  }
  function forget() {
    try {
      storage.device().removeItem(KEY)
    } catch {
      // nothing kept there
    }
  }
  /** The kept copy belongs to a later claim than `mine`: another tab of this browser has taken the board on since. */
  function isLater(mine: Pick<Claim, 'epoch' | 'host'>) {
    const raw = stored()
    const theirs = isObj(raw) && isObj(raw.host) ? parseClaim(raw.host) : null
    return theirs !== null && compareClaims(theirs, mine) > 0
  }
  function keep(s: Session, always = false) {
    const host = s.saved
    // Only what this very page runs: one that's looking on must not write over the one that does.
    if (!host || s !== current || host.host !== s.me || (!always && isLater(host))) return
    const { room, student, startedAt, usedAt, justMe, positions, boards, sides } = s
    const kept = { v: host.group ? GROUP_VERSION : VERSION, room, student, startedAt, usedAt, justMe, look: s.look, positions: Object.fromEntries(positions), boards: Object.fromEntries(boards), sides: Object.fromEntries(sides), host }
    try {
      storage.device().setItem(KEY, JSON.stringify(kept))
      storage.tab().setItem(TAB, s.me)
    } catch {
      // see above
    }
  }

  // ---------- Opening and closing ----------

  type Opening = Pick<Session, 'room' | 'student' | 'startedAt' | 'usedAt' | 'justMe' | 'look' | 'positions' | 'boards' | 'sides'>
  function open(lesson: Opening, start: HostStart): Session {
    const me = newId()
    const s = { ...lesson, me, from: start.saved ?? null, saved: null, seen: start.board } as Session
    s.host = createHost(
      {
        me,
        now: () => Date.now(),
        send: (msg) => s.wire.send(msg),
        save: (saved) => {
          s.saved = saved
          keep(s)
        },
        onChange: () => changed(s),
      },
      { ...start, look: s.look },
    )
    s.wire = openWire(server, s.room, {
      joined: (on) => s.host.wire(on),
      message: (raw) => {
        const msg = parse(raw)
        if (msg) s.host.receive(msg)
      },
      stuck: (connect) => s === current && void freshStart(server, connect),
    })
    s.host.away(document.visibilityState !== 'visible')
    resting ??= onTick(tick)
    if (!watching) {
      watching = true
      const seen = () => {
        const away = document.visibilityState !== 'visible'
        for (const one of [current, ...ending]) one?.host.away(away)
      }
      document.addEventListener('visibilitychange', seen)
      window.addEventListener('pagehide', () => current?.host.away(true))
      window.addEventListener('pageshow', seen)
      // Another tab of this browser let go of the lesson ("Hide"), and with it of the copy of this one, which runs it.
      window.addEventListener('storage', (e) => {
        if (e.key === KEY && !e.newValue && current) keep(current)
      })
    }
    return s
  }

  function close(s: Session) {
    ending.delete(s)
    s.wire.close()
    if (current || ending.size) return
    resting?.()
    resting = null
  }

  /** The lesson is over for this device: off the screens at once. */
  function leave(s: Session) {
    // (The kept copy may be that of another tab of this browser, which has taken the board on since.)
    if (!isLater(s.saved?.host === s.me ? s.saved : (s.from ?? { epoch: 0, host: '' }))) forget()
    current = null
    entitle(null)
    ending.add(s)
  }

  // ---------- By the clock ----------

  /** The time in the tab's title: a tab that changes it isn't put to sleep by the browser. Null: the app's own title back. */
  function entitle(live: string | null) {
    if (live === null && title === null) return
    title ??= document.title
    const now = live ?? title
    if (document.title !== now) document.title = now
    if (live === null) title = null
  }

  function tick() {
    for (const s of [...ending]) {
      s.host.tick()
      if (s.host.finished()) close(s)
    }
    const s = current
    if (!s) return
    s.host.tick()
    if (s !== current) return
    // Forgotten hours ago: let go of it without a word (someone may be waiting on the link for the next one).
    if (Date.now() - s.usedAt > FORGET_AFTER) {
      leave(s)
      close(s)
      return tell()
    }
    const minutes = Math.max(0, Math.floor((Date.now() - s.startedAt) / 60_000))
    entitle(s.host.view().phase === 'elsewhere' ? null : `Live ${minutes} min · ${s.student.name}`)
    tell()
  }

  function changed(s: Session) {
    if (s !== current) return
    const view = s.host.view()
    if (view.phase === 'ended') leave(s)
    else if (view.board !== s.seen) {
      s.seen = view.board
      s.usedAt = Date.now()
    }
    tell()
  }

  // ---------- For the screens ----------

  function snapshot(): LiveInfo | null {
    const s = current
    if (!s) return null
    const v = s.host.view()
    return {
      student: s.student,
      group: v.group !== null,
      room: s.room,
      phase: v.phase === 'ended' ? 'elsewhere' : v.phase,
      taking: v.taking,
      otherHere: v.otherHere,
      justMe: s.justMe,
      at: s.positions.get(v.board.id) ?? null,
      boardId: v.board.id,
      startedAt: s.startedAt,
      awake: v.phase !== 'elsewhere' && Date.now() - Math.max(s.usedAt, v.studentHeard ?? 0) < AWAKE_FOR,
      outdated: v.outdated,
    }
  }
  let info: LiveInfo | null = null
  let view: HostView | null = null
  function tell() {
    const next = snapshot()
    const same = next === info || (next && info && (Object.keys(next) as (keyof LiveInfo)[]).every((k) => next[k] === info![k]))
    const nextView = current?.host.view() ?? null
    if (same && nextView === view) return
    if (!same) info = next
    view = nextView
    listeners.forEach((fn) => fn())
  }

  const boardFor = (s: Session, p: LivePosition) => newBoard(boardId(s.room, p.key, p.start), p.start, s.sides.get(p.key) ?? p.side)

  /** Something the coach does on the board. */
  function act(todo: (host: Host) => boolean): boolean {
    if (!current) return false
    current.usedAt = Date.now()
    return todo(current.host)
  }

  const api = {
    subscribe: (fn: () => void) => {
      listeners.add(fn)
      return () => void listeners.delete(fn)
    },
    info: () => info,
    view: () => view,

    /** A lesson is going on in this browser, in this tab or another. */
    running: () => {
      if (current) return current.host.view().phase !== 'elsewhere'
      const kept = parseKept(stored())
      return kept !== null && !kept.host.replaced && Date.now() - kept.usedAt < FORGET_AFTER
    },

    /** Share a position with a student or a group, from its start. One lesson at a time: any other ends. */
    goLive: ({ student, room, position }: LiveStart) => {
      api.end()
      const before = [...ending].filter((s) => s.room === room)
      before.forEach(close)
      const now = Date.now()
      const lesson: Opening = { room, student, startedAt: now, usedAt: now, justMe: false, look, positions: new Map(), boards: new Map(), sides: new Map() }
      const board = newBoard(boardId(room, position.key, position.start), position.start, position.side)
      lesson.positions.set(board.id, position)
      // Every group lesson has an id of its own: a name is given for one lesson. And one that has just ended here is over, whoever missed it.
      const group = student.id === GROUP.id && { group: newGroup(newId()), over: before.flatMap((s) => [...(s.saved?.over ?? []), s.me]).slice(-MAX_OVER) }
      const s = open(lesson, { board, chosen: true, ...group })
      current = s
      // Kept from the first moment: reloaded within the second, it still goes live.
      s.saved = { epoch: 0, host: s.me, over: [], seq: 0, board, acks: {}, heard: null, replaced: false, chosen: true, ...group }
      keep(s, true)
      tell()
    },

    /** After a reload: carry on with the lesson that was going on. */
    resume: () => {
      if (current) return
      const kept = parseKept(stored())
      if (!kept) return
      if (Date.now() - kept.usedAt > (kept.host.replaced ? FORGET_TAKEN_AFTER : FORGET_AFTER)) return forget()
      const { host, ...lesson } = kept
      let mark: string | null = null
      try {
        mark = storage.tab().getItem(TAB)
      } catch {
        // then it's taken for another tab
      }
      const sameTab = mark === host.host && document.visibilityState === 'visible'
      current = open(lesson, { board: host.board, saved: host, patience: sameTab ? 0 : LISTEN_LONGER })
      tell()
    },

    /**
     * A position on the shared board: as it was left if it has been there
     * before, or standing after `moves`. False when it can't be (those moves
     * can't be played there, or another device runs the board).
     */
    share: (position: LivePosition, moves?: string[]): boolean => {
      const s = current
      if (!s || s.host.view().phase === 'elsewhere') return false
      const fresh = boardFor(s, position)
      const now = s.host.view().board
      const left = now.id === fresh.id ? s.host.lesson() : parseBoard(s.boards.get(fresh.id))
      const as = left?.id === fresh.id ? { ...left, side: fresh.side } : fresh
      const next = moves ? playAlong(as, moves) : as
      if (!next) return false
      if (now.id !== fresh.id) put(s.boards, now.id, s.host.lesson())
      put(s.positions, fresh.id, position)
      s.justMe = false
      s.usedAt = Date.now()
      s.host.show(next)
      keep(s)
      tell()
      return true
    },
    /** The board of a position, if it were on: to tell which one the shared board is. */
    boardOf: (position: LivePosition) => (current ? boardFor(current, position).id : null),
    /** Which position the shared board is, once it's found (it was put up on another device). */
    place: (position: LivePosition) => {
      if (!current || current.positions.has(boardFor(current, position).id)) return
      put(current.positions, boardFor(current, position).id, position)
      keep(current)
      tell()
    },
    /** Coach view goes its own way, or back to the shared board. */
    justMe: (on: boolean) => {
      if (!current || current.justMe === on) return
      current.justMe = on
      current.usedAt = Date.now()
      keep(current)
      tell()
    },

    play: (san: string, place?: Place) => act((host) => host.play(san, place)),
    step: (at: number) => act((host) => host.step(at)),
    reset: () => act((host) => host.reset()),
    undo: () => act((host) => host.undo()),
    marks: (patch: Partial<Marks>, place?: Place) => act((host) => host.marks(patch, place)),
    side: (side: Side) => {
      const at = info?.at
      // (While a question is open the board stays as it is.)
      if (current && at && !view?.group?.round?.open) put(current.sides, at.key, side)
      return act((host) => host.side(side))
    },
    // With a group (what each does is in host.ts); false when it can't be done now.
    ask: () => act((host) => host.ask()),
    stop: () => act((host) => host.stop()),
    again: () => act((host) => host.again()),
    call: (seat: Seat | null) => act((host) => host.call(seat)),
    reveal: (san: string) => act((host) => host.reveal(san)),
    look: (next: SolveLook) => {
      look = next
      if (!current) return
      current.look = next
      current.host.look(next)
      keep(current)
    },

    /** This device runs the board from now on. */
    takeOver: () => {
      if (!current) return
      current.justMe = false
      current.usedAt = Date.now()
      current.host.takeOver()
      tell()
    },
    /** Another device runs the board and this one needn't show it. */
    dismiss: () => {
      const s = current
      if (!s || s.host.view().phase !== 'elsewhere') return
      leave(s)
      close(s)
      tell()
    },
    end: () => {
      const s = current
      if (!s) return
      // Gone from the device first: whatever happens next, a reload doesn't bring it back.
      leave(s)
      s.host.end()
      tell()
    },
  }
  return api
}

export type Live = ReturnType<typeof createLive>
