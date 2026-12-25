import type { SolveLook } from '../shareSolve.ts'
import { hasPlace, placeOf, playMove, resetBoard, stepTo, withMarks, type LiveBoard, type Marks, type Place, type Side } from './board.ts'
import { MAX_OVER, MAX_PAGES, VERSION, applyAct, compareClaims, compareStates, type ActsMsg, type Claim, type HaveMsg, type HelloMsg, type Msg, type StateMsg } from './protocol.ts'

// ---------------------------------------------------------------------------
// The coach's side of a live lesson: this device holds the board and says it
// out loud, whole, on every change, whenever the student's page turns out to
// be behind, and every couple of seconds anyway. Moves and drawings from the
// student's page are played here, in order, once each.
//
// Only one of the coach's devices runs the board. One starting up asks first;
// if another answers, the coach is asked whether to take over. A device that
// hears it has been replaced steps back and stays back until the coach says
// otherwise on it.
//
// No timers, storage or connection in here: the app calls tick() a couple of
// times a second and hands over what arrives, and the tests do the same with
// a clock and a network of their own (tests/live.test.ts).
// ---------------------------------------------------------------------------

/** Nothing heard from the other side for this long: they're not there. */
export const GONE_AFTER = 7000
/** The board is said again this often even when nothing changes. */
const BEAT = 2500
/** Someone speaking gets an answer if nothing was said for this long (a page whose timers sleep still answers). */
export const ANSWER_AFTER = 1500
/** How long a device starting up waits to hear of another one, asking this often. */
const LISTEN = 1200
const ASK_EVERY = 400

/**
 * `starting`: finding out whether another device runs the board.
 * `live`: this device runs it.
 * `elsewhere`: another device does; the coach can take over.
 * `ended`: the lesson is over.
 */
export type HostPhase = 'starting' | 'live' | 'elsewhere' | 'ended'

/** What's kept on the device, so a reload carries on where it was. */
export interface HostSave extends Claim {
  seq: number
  board: LiveBoard
  acks: Record<string, number>
  /** Another device took over; this one waits to be asked back. */
  replaced: boolean
}

export interface HostView {
  phase: HostPhase
  board: LiveBoard
  /** The piece the coach has picked up. */
  pick: string | null
  /** The piece the student has picked up, on the board as it stands. */
  studentPick: string | null
  /** The student: hasn't opened the link yet, is here, has the page out of sight, or dropped off. */
  student: 'none' | 'here' | 'away' | 'lost'
  /** When the student's page was last heard (ms), null before the first time. */
  studentHeard: number | null
  /** This device's own connection. */
  joined: boolean
  /** The other device is answering (in `elsewhere`). */
  otherHere: boolean
  /** Trouble the student's page reported. */
  oops: string | null
}

export interface HostDeps {
  /** This page's id, new each time it loads. */
  me: string
  now: () => number
  /** Say something; only called while connected. */
  send: (msg: Msg) => void
  save?: (saved: HostSave) => void
  onChange?: () => void
}

export interface HostStart {
  board: LiveBoard
  look?: SolveLook
  /** What this device kept from before it was reloaded. */
  saved?: HostSave
  /**
   * The coach chose this board just now: it's what goes up, whatever was on
   * before. Otherwise the lesson carries on from the latest board anyone has.
   */
  chosen?: boolean
  /** Extra time to listen for another device first (this page isn't the one that was running the board). */
  patience?: number
}

interface Page {
  heard: number
  /** Its latest hello. */
  n: number
  away: boolean
  pick: string | null
  oops: string | null
}

export function createHost({ me, now, send, save, onChange }: HostDeps, start: HostStart) {
  let phase: HostPhase = start.saved?.replaced ? 'elsewhere' : 'starting'
  let board = start.board
  let look = start.look ?? {}
  let acks: Record<string, number> = { ...start.saved?.acks }
  let pick: string | null = null

  let epoch = 0
  let seq = start.saved?.seq ?? 0
  let over: string[] = start.saved ? [...start.saved.over, start.saved.host] : []
  /** The highest epoch anyone has mentioned: a claim goes past it. */
  let seen = start.saved?.epoch ?? 0
  /** The seq of the last change of position: a picked-up piece from before it is nowhere now. */
  let movedAt = 0

  let chosen = start.chosen ?? false
  /** What this device last had, to tell a later board from an older one. */
  let mine: Pick<StateMsg, 'epoch' | 'host' | 'seq'> | null = start.saved ? { epoch: start.saved.epoch, host: start.saved.host, seq: start.saved.seq } : null
  /** The latest board heard from anyone else: another device of the coach's, or the student's copy of it. */
  let latest: StateMsg | null = null
  let otherHeard = -Infinity

  let joined = false
  let joinedAt = 0
  let askedAt = -Infinity
  let saidAt = -Infinity
  let endSaid = 0
  let endedAt = 0
  const pages = new Map<string, Page>()

  // ---------- Saying things ----------

  /** One of the student's pages was heard just now. */
  const hearsSomeone = () => [...pages.values()].some((p) => now() - p.heard < GONE_AFTER)
  function state(): StateMsg {
    return { v: VERSION, t: 'state', epoch, host: me, over, seq, board, pick, look, acks, ended: phase === 'ended', calling: !hearsSomeone() }
  }
  function say() {
    if (!joined) return
    saidAt = now()
    send(state())
  }
  function ask() {
    if (!joined) return
    askedAt = now()
    send({ v: VERSION, t: 'who', host: me })
  }
  function keep() {
    // Not this device's board yet: still kept under the claim it was reloaded with.
    const by = phase === 'starting' ? { epoch: mine?.epoch ?? 0, host: mine?.host ?? me } : { epoch, host: me }
    save?.({ ...by, over, seq, board, acks, replaced: phase === 'elsewhere' })
  }
  /** Something about the board changed: number it, keep it, say it. */
  function changed({ moved = false, keepIt = true } = {}) {
    if (phase === 'starting') {
      // Not this device's to say yet; it goes out with the claim.
      if (keepIt) keep()
      return refresh()
    }
    seq += 1
    if (moved) {
      movedAt = seq
      pick = null
      for (const p of pages.values()) p.pick = null
    }
    if (keepIt) keep()
    say()
    refresh()
  }

  // ---------- Who runs the board ----------

  /** This device runs the board from now on. */
  function claim() {
    const from = latest && !(mine && compareStates(latest, mine) <= 0) ? latest : null
    if (from) {
      // Carry on from the later board; one the coach chose just now stays, unless it's the same position with more on it.
      if (!from.ended && (!chosen || from.board.id === board.id)) board = from.board
      over = [...over, ...from.over, from.host]
    }
    if (latest) for (const [page, n] of Object.entries(latest.acks)) acks[page] = Math.max(acks[page] ?? 0, n)
    over = [...new Set(over)].filter((h) => h !== me).slice(-MAX_OVER)
    epoch = Math.max(seen + 1, Math.floor(now()))
    seen = epoch
    seq += 1
    movedAt = seq
    pick = null
    phase = 'live'
    chosen = false
    mine = null
    latest = null
    keep()
    say()
    refresh()
  }

  /** Another device has taken over (`by`: its board, if it was heard directly). */
  function stepBack(by: StateMsg | null) {
    phase = 'elsewhere'
    mine = { epoch, host: me, seq }
    latest = by
    otherHeard = by ? now() : -Infinity
    pick = null
    keep()
    if (!by) ask()
    refresh()
  }

  function onState(m: StateMsg) {
    if (m.host === me) return
    seen = Math.max(seen, m.epoch)
    if (phase === 'ended') return
    if (phase === 'live') {
      if (compareClaims(m, { epoch, host: me }) < 0) {
        // A device that was replaced and hasn't heard: this puts it right.
        if (!m.ended && now() - saidAt > 300) say()
      } else if (m.ended) finish()
      else stepBack(m)
      return
    }
    if (!latest || compareStates(m, latest) >= 0) latest = m
    if (m.ended) {
      // The coach ended the lesson on the other device: it's over here too. (A new "Go live" after that isn't.)
      if (phase === 'elsewhere' && compareStates(m, latest) >= 0) finish()
      return
    }
    otherHeard = now()
    if (phase === 'starting') phase = 'elsewhere'
    refresh()
  }

  // ---------- The student's page ----------

  function hear(id: string, m?: HelloMsg) {
    const before = pages.get(id)
    pages.delete(id)
    const page: Page = { n: 0, away: false, pick: null, oops: null, ...before, heard: now() }
    if (!m) page.away = false
    else if (m.n > page.n) {
      page.n = m.n
      page.away = m.away
      page.oops = m.oops
      // Picked up on the board as it is now, not on one that has changed since.
      page.pick = m.epoch === epoch && m.host === me && m.seq >= movedAt ? m.pick : null
    }
    // Last heard, last in the list.
    pages.set(id, page)
    if (pages.size > MAX_PAGES) pages.delete(pages.keys().next().value as string)
  }

  function onHello(m: HelloMsg) {
    seen = Math.max(seen, m.epoch)
    hear(m.me, m)
    if (phase === 'live') {
      if (compareClaims(m, { epoch, host: me }) > 0) {
        // The student follows another device. One that took over from this one: step back.
        if (m.over.includes(me)) return stepBack(null)
        // One this device never heard of, from before it started (a clock running ahead): go past it.
        over = [...new Set([...over, m.host])].slice(-MAX_OVER)
        epoch = seen + 1
        seen = epoch
        changed()
        return
      }
      const behind = m.calling || m.epoch !== epoch || m.host !== me || m.seq !== seq
      if (now() - saidAt >= (behind ? 200 : ANSWER_AFTER)) say()
    } else if (phase === 'ended' && now() - saidAt >= 200) say()
    refresh()
  }

  function onActs(m: ActsMsg) {
    hear(m.me)
    if (phase !== 'live') return refresh()
    const fresh = m.list.filter((a) => a.n > (acks[m.me] ?? 0)).sort((a, b) => a.n - b.n)
    if (!fresh.length) {
      // Already dealt with; the page hasn't heard. Say so again.
      if (now() - saidAt >= 200) say()
      return refresh()
    }
    const before = board
    for (const act of fresh) {
      board = applyAct(board, act)
      acks = { ...acks, [m.me]: act.n }
    }
    trimAcks()
    changed({ moved: board.at !== before.at || board.sans !== before.sans })
  }

  /** Forget the counts of page loads long gone. */
  function trimAcks() {
    const ids = Object.keys(acks)
    if (ids.length <= MAX_PAGES) return
    for (const id of ids) {
      if (Object.keys(acks).length <= MAX_PAGES) break
      if (!pages.has(id)) delete acks[id]
    }
  }

  function onHave(m: HaveMsg) {
    seen = Math.max(seen, m.state.epoch)
    hear(m.me)
    if (phase === 'live' && compareClaims(m.state, { epoch, host: me }) > 0 && !m.state.over.includes(me)) {
      // The answer came after this device went ahead: go past it.
      epoch = seen + 1
      seen = epoch
      changed()
      return
    }
    if ((phase === 'starting' || phase === 'elsewhere') && m.state.host !== me && (!latest || compareStates(m.state, latest) > 0)) latest = m.state
    // Ended on the other device while this one was asleep.
    if (phase === 'elsewhere' && latest?.ended && mine && compareStates(latest, mine) > 0) finish()
    refresh()
  }

  function onWho(from: string) {
    if (from !== me && phase === 'live') say()
  }

  // ---------- What the app calls ----------

  function receive(m: Msg) {
    if (m.t === 'state') onState(m)
    else if (m.t === 'hello') onHello(m)
    else if (m.t === 'acts') onActs(m)
    else if (m.t === 'have') onHave(m)
    else onWho(m.host)
  }

  /** The connection came up or went down. */
  function wire(on: boolean) {
    if (on === joined) return
    joined = on
    if (on) {
      joinedAt = now()
      if (phase === 'starting' || phase === 'elsewhere') ask()
      else say()
    }
    refresh()
  }

  /** A couple of times a second. */
  function tick() {
    const t = now()
    if (joined) {
      if (phase === 'starting') {
        if (t - joinedAt >= LISTEN + (start.patience ?? 0)) claim()
        else if (t - askedAt >= ASK_EVERY) ask()
      } else if (phase === 'live') {
        if (t - saidAt >= BEAT) say()
      } else if (phase === 'ended' && endSaid < 3 && t - saidAt >= 300) {
        endSaid += 1
        say()
      }
    }
    refresh()
  }

  const canChange = () => phase === 'live' || phase === 'starting'

  /** Put `next` in the board's place. False when this device doesn't run the board, or nothing changed. */
  function put(next: LiveBoard | null, moved: boolean): boolean {
    if (!canChange() || !next || next === board) return false
    board = next
    changed({ moved })
    return true
  }

  function finish() {
    if (phase === 'ended') return
    const ran = phase === 'live'
    phase = 'ended'
    endedAt = now()
    pick = null
    if (ran) {
      seq += 1
      say()
    } else endSaid = 3
    refresh()
  }

  const api = {
    receive,
    wire,
    tick,
    /** A move by the coach, where the board stands. */
    play: (san: string) => canChange() && put(playMove(board, san), true),
    step: (at: number) => put(stepTo(board, at), true),
    reset: () => put(resetBoard(board), true),
    /** Another position (or this one afresh). */
    show: (next: LiveBoard) => put(next, true),
    side: (side: Side) => side !== board.side && put({ ...board, side }, false),
    /** The coach's own drawings, at the move they were drawn on (if the board still has it). */
    marks: (patch: Partial<Marks>, place: Place = placeOf(board)) => hasPlace(board, place) && put(withMarks(board, 'coach', place.at, patch), false),
    pick: (square: string | null) => {
      if (phase !== 'live' || square === pick) return
      pick = square
      changed({ keepIt: false })
    },
    look: (next: SolveLook) => {
      if (JSON.stringify(next) === JSON.stringify(look)) return
      look = next
      if (phase === 'live') changed({ keepIt: false })
    },
    /** The coach wants this device to run the board. */
    takeOver: () => {
      if (phase === 'elsewhere') claim()
    },
    end: finish,
    /** The end has been said (or there was no one to say it to): the connection can close. */
    finished: () => phase === 'ended' && (endSaid >= 3 || now() - endedAt > 60_000),
    view: () => view,
  }

  // ---------- What the screen shows ----------

  function snapshot(): HostView {
    const t = now()
    let heard: number | null = null
    let student: HostView['student'] = 'none'
    let studentPick: string | null = null
    let oops: string | null = null
    for (const p of pages.values()) {
      const there = t - p.heard < GONE_AFTER
      // Several pages (a phone and a tablet): whoever is here counts first, then the last one heard.
      if (there && !p.away) student = 'here'
      else if (student !== 'here' && p.heard >= (heard ?? -Infinity)) student = p.away ? 'away' : 'lost'
      if (there && p.pick) studentPick = p.pick
      if (p.oops && there) oops = p.oops
      heard = Math.max(heard ?? -Infinity, p.heard)
    }
    return { phase, board, pick, studentPick, student, studentHeard: heard, joined, otherHere: phase === 'elsewhere' && t - otherHeard < GONE_AFTER, oops }
  }
  let view = snapshot()
  function refresh() {
    const next = snapshot()
    // When the student was last heard changes all the time; it's a change worth showing only once they've dropped off.
    const same = (Object.keys(next) as (keyof HostView)[]).every((k) => next[k] === view[k] || (k === 'studentHeard' && next.student === 'here'))
    if (same) return
    view = next
    onChange?.()
  }

  return api
}

export type Host = ReturnType<typeof createHost>
