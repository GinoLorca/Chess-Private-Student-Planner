import { Chess } from 'chess.js'
import type { RealtimeChannel } from '@supabase/supabase-js'
import type { BoardArrow, BoardHighlight, CustomBoard, Puzzle } from '../types/domain'
import type { LineStep } from './solution'
import { normalizeFen } from './fen'
import { isDemo, supabase } from './supabase'

// ---------------------------------------------------------------------------
// A position to solve, for a student with no account: everything it needs
// travels in the link itself (the position, whose move, the question and the
// answer line, scrambled so it doesn't read at a glance), so opening it needs
// no login and reaches nothing else in the account. Each link also carries a
// room: the student's moves go out on it live, and the coach's Watch view
// listens, so the coach sees every try as it's played (Supabase Realtime
// broadcast: no table, nothing stored).
// ---------------------------------------------------------------------------

export interface SolveShare {
  /** Starting position (full FEN). */
  fen: string
  /** The answer line, in SAN. */
  line: string[]
  /** The question, e.g. "White to move." */
  prompt: string
  /** The room the moves are relayed on. */
  room: string
  /** The coach's look (skin, board colours, built-in piece set), so the student's board looks the same. */
  look?: SolveLook
}

export interface SolveLook {
  skin?: string
  board?: string
  custom?: CustomBoard | null
  pieces?: string
}

/** What the student's page sends after every move or try. */
export interface SolveState {
  fen: string
  lastMove: { from: string; to: string } | null
  played: string[]
  wrong: string | null
  misses: number
  solved: boolean
  /** Bumped on every send, so a repeated wrong try still shows as a new one. */
  seq: number
}

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let bin = ''
  bytes.forEach((b) => (bin += String.fromCharCode(b)))
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(code: string): string {
  const b64 = code.replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4))
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))
}

export function encodeSolve(share: SolveShare): string {
  // Reversed before encoding: the answer doesn't sit readable in a decoded link.
  return toBase64Url(JSON.stringify({ f: share.fen, l: share.line, q: share.prompt, r: share.room, v: share.look }).split('').reverse().join(''))
}

export function decodeSolve(code: string): SolveShare | null {
  try {
    const o = JSON.parse(fromBase64Url(code).split('').reverse().join('')) as { f?: unknown; l?: unknown; q?: unknown; r?: unknown; v?: unknown }
    if (typeof o.f !== 'string' || !Array.isArray(o.l) || typeof o.r !== 'string') return null
    const v = o.v && typeof o.v === 'object' ? (o.v as SolveLook) : undefined
    return { fen: o.f, line: o.l.filter((m): m is string => typeof m === 'string'), prompt: typeof o.q === 'string' ? o.q : '', room: o.r, look: v }
  } catch {
    return null
  }
}

/** A new share of a position, with a fresh room, in the coach's look. */
export function shareOf(p: Puzzle, look?: SolveLook): SolveShare {
  const room = (crypto.randomUUID?.() ?? `${Date.now()}${Math.random()}`).replace(/[^a-z0-9]/gi, '').slice(0, 16)
  return { fen: normalizeFen(p.starting_fen, p.side_to_move), line: p.solution.map((m) => m.san), prompt: p.quiz_prompt, room, look }
}

/** The student's link: the whole puzzle in it (long). */
export function solveLink(code: string): string {
  const { origin, pathname } = window.location
  return `${origin}${pathname}#/solve/${code}`
}

/**
 * The short student link: just the room. Messages and chat apps cut a long
 * link in two; this one stays whole. The student's page gets the puzzle (and
 * the coach's look) from the coach's Watch page, so that page must be open.
 */
export function roomLink(room: string): string {
  const { origin, pathname } = window.location
  return `${origin}${pathname}#/solve/${room}`
}

/** A short link's room, from its code (anything a chat app stuck on the end, like a full stop, left off); none if it isn't one. */
export function roomFromCode(code: string): string | null {
  const m = /^([a-z0-9]{6,32})(?![a-z0-9])/i.exec(decodeURIComponent(code).trim())
  return m ? m[1] : null
}

/**
 * A page that doesn't know its link may be an older copy of the app kept on
 * the device: look for the new one now (the app reloads itself onto it).
 */
export function checkForUpdate() {
  navigator.serviceWorker
    ?.getRegistration()
    .then((r) => r?.update())
    .catch(() => undefined)
}

/** The line as steps for the solve board. */
export function shareSteps(share: SolveShare): LineStep[] {
  const steps: LineStep[] = [{ index: 0, fen: share.fen }]
  try {
    const chess = new Chess(share.fen)
    share.line.forEach((san, i) => {
      const m = chess.move(san)
      steps.push({ index: i + 1, fen: chess.fen(), san: m.san, from: m.from, to: m.to })
    })
  } catch {
    // A line that stops replaying ends there.
  }
  return steps
}

export interface SolveMarks {
  arrows: BoardArrow[]
  highlights: BoardHighlight[]
}

type RoomEvent = 'state' | 'hello' | 'marks' | 'select' | 'want' | 'puzzle' | 'oops'
const EVENTS: RoomEvent[] = ['state', 'hello', 'marks', 'select', 'want', 'puzzle', 'oops']

export interface RoomHandlers {
  state?: (s: SolveState) => void
  hello?: () => void
  marks?: (m: SolveMarks) => void
  select?: (s: { square: string | null; fen: string }) => void
  /** The student's page asks for the puzzle (a short link carries only the room). */
  want?: () => void
  /** The coach's Watch page answers with it. */
  puzzle?: (code: string) => void
  /** Something went wrong on the student's page: what, for the coach to see. */
  oops?: (message: string) => void
  /** Connected (again). */
  joined?: () => void
  /** The connection dropped. */
  left?: () => void
}

function handle(h: RoomHandlers, event: string, payload: unknown) {
  if (event === 'state') h.state?.(payload as SolveState)
  else if (event === 'hello') h.hello?.()
  else if (event === 'marks') h.marks?.(payload as SolveMarks)
  else if (event === 'select') h.select?.(payload as { square: string | null; fen: string })
  else if (event === 'want') h.want?.()
  else if (event === 'puzzle') h.puzzle?.((payload as { code: string }).code)
  else if (event === 'oops') h.oops?.(String((payload as { message?: unknown })?.message ?? ''))
}

interface Shared {
  subs: Set<RoomHandlers>
  joined: boolean
  send: (event: RoomEvent, payload: unknown) => void
  close: () => void
  drop?: number
}

// One connection per room on a page, shared by everything on it that listens,
// and kept a few seconds after the last one lets go. (Supabase hands back the
// same channel for the same room while an old one is still closing; closing
// and reopening it, as a short link's page did going from "getting the
// puzzle" to the puzzle, left the page listening on a channel that then shut.)
const rooms = new Map<string, Shared>()

function connect(name: string): Shared {
  const shared: Shared = { subs: new Set(), joined: false, send: () => {}, close: () => {} }
  const deliver = (event: string, payload: unknown) =>
    shared.subs.forEach((h) => {
      try {
        handle(h, event, payload)
      } catch {
        // one listener's trouble isn't the others'
      }
    })
  const joinedNow = () => {
    shared.joined = true
    shared.subs.forEach((h) => h.joined?.())
  }
  if (isDemo) {
    // No backend: a same-browser channel stands in.
    const bc = new BroadcastChannel(name)
    bc.onmessage = (e: MessageEvent<{ event: string; payload: unknown }>) => deliver(e.data.event, e.data.payload)
    shared.send = (event, payload) => {
      try {
        bc.postMessage({ event, payload })
      } catch {
        // closed
      }
    }
    shared.close = () => bc.close()
    window.setTimeout(joinedNow, 0)
    return shared
  }
  const channel: RealtimeChannel = supabase.channel(name, { config: { broadcast: { self: false } } })
  for (const event of EVENTS) channel.on('broadcast', { event }, ({ payload }) => deliver(event, payload))
  channel.subscribe((status) => {
    if (status === 'SUBSCRIBED') joinedNow()
    else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
      shared.joined = false
      shared.subs.forEach((h) => h.left?.())
    }
  })
  shared.send = (event, payload) => {
    void channel.send({ type: 'broadcast', event, payload }).catch(() => undefined)
  }
  shared.close = () => void supabase.removeChannel(channel)
  return shared
}

/**
 * The live room for a share. The student's page sends `state`; the coach's
 * Watch view sends `hello` when it opens, and the student's page answers with
 * where it is.
 */
export function openRoom(room: string, on: RoomHandlers) {
  const name = `solve-${room}`
  let found = rooms.get(name)
  if (found) window.clearTimeout(found.drop)
  else {
    found = connect(name)
    rooms.set(name, found)
  }
  const shared = found
  shared.subs.add(on)
  if (shared.joined) window.setTimeout(() => shared.subs.has(on) && on.joined?.(), 0)
  let open = true
  return {
    send: (event: RoomEvent, payload: unknown = {}) => {
      if (open) shared.send(event, payload)
    },
    close: () => {
      if (!open) return
      open = false
      shared.subs.delete(on)
      if (shared.subs.size > 0) return
      shared.drop = window.setTimeout(() => {
        if (shared.subs.size > 0) return
        rooms.delete(name)
        shared.close()
      }, 5000)
    },
  }
}
