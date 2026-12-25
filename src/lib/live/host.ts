import type { SolveLook } from '../shareSolve.ts'
import { hasPlace, isAt, isUntouched, movesOf, placeOf, playMove, resetBoard, stepTo, withMarks, type LiveBoard, type Marks, type Place, type Side, type Who } from './board.ts'
import * as groups from './group.ts'
import type { Child, ChildPart, Group, Round, Seat } from './group.ts'
import { GROUP_VERSION, MAX_OVER, MAX_PAGES, VERSION, applyAct, compareClaims, compareStates, type ActsMsg, type Claim, type HaveMsg, type Heard, type HelloMsg, type Msg, type StateMsg, type WhoMsg } from './protocol.ts'

// ---------------------------------------------------------------------------
// The coach's side of a live lesson: this device holds the board and says it
// out loud, whole, on every change, whenever the student's page turns out to
// be behind, and every couple of seconds anyway. Moves and drawings from the
// student's page are played here, in order, once each.
//
// Until the student is there, moves the coach plays are only tried out: they
// stay on this screen, and go when the student arrives.
//
// Only one of the coach's devices runs the board, and only the coach's own tap
// moves it from one to another. A device starting up asks first; one that was
// asleep or cut off asks whether it's still the one before it says a word.
// One that hears it has been replaced steps back until it's asked again.
//
// With a group (group.ts) there are several students on the same board: this
// device also holds who they are, the question that's open and their answers.
// Everything about that is behind `group`: with one student, not a word said
// here is any different.
//
// No timers, storage or connection in here: the app calls tick() a couple of
// times a second and hands over what arrives, and the tests do the same with
// a clock and a network of their own (tests/live.test.ts).
// ---------------------------------------------------------------------------

/** Nothing heard from the other side for this long: they're not there. */
export const GONE_AFTER = 7000
/** The other side has been saying this long that it doesn't hear this one: then it isn't there either. */
export const DEAF_AFTER = 3000
/** The board is said again this often even when nothing changes. */
const BEAT = 2500
/** Someone speaking gets an answer if nothing was said for this long (a page whose timers sleep still answers). */
export const ANSWER_AFTER = 1500
/** How long a device waits to hear of another one before it speaks, asking this often. */
const LISTEN = 1200
const ASK_EVERY = 400
/** What was on a board longer ago than this, with nobody there since, belongs to an earlier lesson. */
export const STALE_AFTER = 10 * 60_000
/** A screen that's there but hasn't had the latest board for this long. */
const BEHIND_AFTER = 4000
/** A move that wiped others off the board can be undone for this long. */
const UNDO_FOR = 30_000
/** After the end: how long a page that was asleep can still be told. */
const TELL_THE_END = 10 * 60_000

// In a group everything said goes to everyone, so everyone says less: the
// pages speak every four seconds, and what they say is answered together.
/** Nothing heard from a child's page for this long: it isn't there. (Long enough for this device to notice first when it's its own line that's dead: wire.ts, SILENT.) */
const CHILD_GONE_AFTER = 16_000
/** A child in another app is waited for this long. */
const WAIT_FOR = 60_000
/** A page at the door that hears nothing of the lesson for this long, more than an update takes, won't get in by itself. */
const STUCK_AFTER = 15_000
/** Nothing happened on this device for this long: it was asleep (as in wire.ts). */
const SLEPT = 8000
/** Several who need an answer get one between them, this often at most. */
const TOGETHER = 500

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
  /** When the student was last heard (ms); null when they haven't been here yet. */
  heard: number | null
  /** Another device took over; this one waits to be asked back. */
  replaced: boolean
  /** The coach chose this board and it hadn't gone up yet. */
  chosen: boolean
  /** A group lesson: the children, the question and their answers. */
  group?: Group
}

/** A child as the coach sees them. */
export interface ChildView extends Child {
  /** `wait`: this device has only just started up, and hasn't heard them yet. */
  light: 'here' | 'away' | 'lost' | 'wait'
  /** Not here since less than a minute: news. */
  lately: boolean
  screens: number
}

/** The group as the coach sees it. The same object until something in it changes. */
export interface GroupView {
  lesson: string
  /** Everyone whose name is known, in the order they came in. */
  children: ChildView[]
  /** How many are still at the door, giving their name; how many are there but hear nothing (a page from before group lessons whose update broke off); and how many came when the group was full, and only watch. */
  joining: number
  stuck: number
  watching: number
  /** How many are worth waiting for: here, or in another app for less than a minute, or not heard yet by a device that has only just started up. */
  present: number
  /** The child whose page the trouble in `oops` is from. */
  trouble: string | null
  turn: Seat | null
  round: Round | null
  /** While a question is open, how many have sent their move; then how many moves there are. Of how many. */
  sent: number
  of: number
}

export interface HostView {
  phase: HostPhase
  /** Taking the board over from another device: just asking for the latest. */
  taking: boolean
  /** The board on this screen. */
  board: LiveBoard
  /** Moves tried while the student isn't there yet: only this screen has them. */
  trying: boolean
  /** The piece the student has picked up, on the board as it stands. */
  studentPick: string | null
  /** The student: hasn't opened the link yet, is here, has something else in front of the page, or dropped off. */
  student: 'none' | 'here' | 'away' | 'lost'
  /** When the student was last heard (ms), null before the first time. */
  studentHeard: number | null
  /** How many screens the student has the board open on. */
  screens: number
  /** One of them hasn't had the latest board for a few seconds now. */
  behind: boolean
  /** The coach has the student's page open too. */
  preview: boolean
  /** This device is connected (and has made sure it still runs the board). */
  joined: boolean
  /** The other device is answering (in `elsewhere`). */
  otherHere: boolean
  /** A move that took others off the board, or a fresh start (no label): it can still be undone. In a group, with the child's name. */
  undo: { by: Who; label: string | null; name?: string } | null
  /** Trouble the student's page reported. */
  oops: string | null
  /** The student's page is newer than this one: it has to reload. */
  outdated: boolean
  /** Null with one student. */
  group: GroupView | null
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
  /** A new lesson with a group: nobody in it yet. */
  group?: Group
  /** The claims of a lesson that has ended on this very device: whoever missed the end still has it, but it's over. */
  over?: string[]
}

interface Page {
  /** The coach's own look at the student's page. */
  own: boolean
  since: number
  heard: number
  /** Its latest hello, and the board it had then. */
  n: number
  has: Pick<StateMsg, 'epoch' | 'host' | 'seq'>
  away: boolean
  /** Since when it has been saying it doesn't hear this device. */
  deaf: number | null
  pick: string | null
  oops: string | null
  /** In a group. Since when it has been out of sight; the name it gave for this lesson; the row that name has. */
  awayAt: number | null
  name: string | null
  seat: Seat | null
}

export function createHost({ me, now, send, save, onChange }: HostDeps, start: HostStart) {
  const saved = start.saved
  /** Time gone since `t`. A clock that was set back makes everything long ago, not yet to come. */
  const since = (t: number) => {
    const gone = now() - t
    return gone < 0 ? Infinity : gone
  }

  let phase: HostPhase = saved?.replaced ? 'elsewhere' : 'starting'
  /** The lesson's board: the one the student has. */
  let board = start.board
  /** The same with the moves the coach is trying out while the student isn't there yet. */
  let aside: LiveBoard | null = null
  let look = start.look ?? {}
  let acks: Record<string, number> = { ...saved?.acks }
  let away = false

  // ---------- Which device's board counts ----------
  let epoch = 0
  let over: string[] = (saved ? [...saved.over, saved.host] : (start.over ?? [])).slice(-MAX_OVER)
  /** The coach pressed "Go live" with this board, and it has yet to go up. */
  let chosen = start.chosen ?? saved?.chosen ?? false
  /** What this device last ran, to tell a later board from an older one. */
  let mine: Pick<StateMsg, 'epoch' | 'host' | 'seq'> | null = saved && !saved.chosen ? { epoch: saved.epoch, host: saved.host, seq: saved.seq } : null
  /** The newest claim anyone else has mentioned. */
  let newest: Pick<Claim, 'epoch' | 'host'> | null = null
  /** The latest board heard from anyone else: another device of the coach's, or the student's copy of it (`fresh` when it's from this lesson). */
  let latest: { state: StateMsg; fresh: boolean } | null = null
  let otherHeard = -Infinity
  /** The coach put this device in charge by hand and it has been connected since: it can't have missed being replaced. */
  let sure = false
  /** Back from a break: not a word before it's clear this device still runs the board. */
  let mute = false
  /** When the coach pressed "Take over", until it's done. */
  let taking: number | null = null

  // ---------- What was said, and when ----------
  /** Goes up with every change of what's told. */
  let seq = saved?.seq ?? 0
  let told: LiveBoard | null = null
  let changes: { seq: number; at: number }[] = []
  /** The seq of the last change of position: a piece picked up before it is nowhere now. */
  let movedAt = 0
  let said = 0
  let saidAt = -Infinity
  /** The pages it was said to: one that isn't among them doesn't know yet that it's heard. */
  let listed: string[] = []
  /** Someone needs an answer that would have come too soon after the last thing said: at the next tick. */
  let owed = false
  let askedAt = -Infinity
  let keptAt = -Infinity

  let joined = false
  let joinedAt = 0
  /** Since when the student's pages can be expected to have this device's board. */
  let speaksSince = 0
  let endedAt = 0
  let repeats = 0
  /** Another device has the last word on the end. */
  let nothingToTell = false
  let outdated = false

  // ---------- The student ----------
  const pages = new Map<string, Page>()
  let heard: number | null = saved?.heard ?? null
  /** The student has been here this lesson: from then on every move is the lesson's. */
  let met = heard !== null && since(heard) < STALE_AFTER

  let undo: { board: LiveBoard; at: number; view: NonNullable<HostView['undo']> } | null = null

  // ---------- The group ----------
  let group: Group | null = saved?.group ?? start.group ?? null
  /** What was last told about it. */
  let toldGroup = ''

  const shown = () => aside ?? board
  /** With a group: the last word that came in before this device's own line went down. Nobody can be heard since, so nothing is known of them: they stay as they were. */
  let cut: number | null = null
  let awakeAt = now()
  /** Time gone since `t` in what's heard of a page. */
  const quietFor = (t: number) => (cut === null ? since(t) : Math.max(0, cut - t))
  const hears = (p: Page) => quietFor(p.heard) < (group ? CHILD_GONE_AFTER : GONE_AFTER)
  // (In a group a page back from a break says only seconds later that it hears again.)
  const isHere = (p: Page) => hears(p) && !(p.deaf !== null && quietFor(p.deaf) > DEAF_AFTER * (group ? 2 : 1))
  const inFront = (p: Page) => isHere(p) && !p.away
  const somePage = (test: (p: Page) => boolean) => [...pages.values()].some(test)
  /** This device has only just started up and hasn't heard this child yet. */
  const unheard = (seat: Seat) => (phase === 'starting' || since(speaksSince) < 2 * BEAT) && !somePage((p) => p.seat === seat)
  /**
   * The children worth waiting for: here, or in another app for less than a
   * minute; also one who hasn't been heard yet. Left out of the count, they'd
   * make it “everyone’s in” each time the coach's page loads again.
   */
  const present = () =>
    new Set([
      ...[...pages.values()].flatMap((p) => (p.seat !== null && (inFront(p) || (p.awayAt !== null && quietFor(p.awayAt) < WAIT_FOR)) ? p.seat : [])),
      ...(group?.children ?? []).flatMap((c) => (unheard(c.seat) ? c.seat : [])),
    ])
  /** The rows nobody else can have now. A device that has only just started, or is back from a break, can't tell who has gone: then that's all of them. */
  const taken = () => (phase === 'live' && joined && !mute && since(speaksSince) > CHILD_GONE_AFTER ? present() : new Set(group?.children.map((c) => c.seat)))

  // ---------- Saying things ----------

  /** What goes out: the lesson's board. The coach's own look at the student's page also shows what's being tried out. */
  const telling = () => (aside && somePage((p) => p.own && hears(p)) ? aside : board)

  function number() {
    seq += 1
    told = telling()
    changes = [...changes, { seq, at: now() }].slice(-60)
  }
  function say() {
    if (!joined || mute || !epoch || (phase !== 'live' && phase !== 'ended')) return
    if (told !== telling()) number()
    said += 1
    saidAt = now()
    owed = false
    listed = [...pages].filter(([, p]) => hears(p)).map(([id]) => id)
    const state: StateMsg = {
      v: VERSION,
      t: 'state',
      epoch,
      host: me,
      over,
      seq,
      board: telling(),
      look,
      acks,
      ended: phase === 'ended',
      n: said,
      hears: listed,
      away,
      met,
    }
    if (!group) return send(state)
    const part = groups.tell(group, present(), taken())
    toldGroup = JSON.stringify(part)
    send({ ...state, v: GROUP_VERSION, group: part })
  }
  /** To someone who's behind: now, or in a moment if something was said just now (it may be on its way to them). */
  function answer() {
    if (since(saidAt) >= (group ? TOGETHER : 200)) say()
    else owed = true
  }
  function ask() {
    if (!joined) return
    askedAt = now()
    send({ v: VERSION, t: 'who', host: me, epoch: highest() })
  }
  function keep() {
    keptAt = now()
    // Not this device's board yet: still kept under the claim it was reloaded with.
    const by = epoch ? { epoch, host: me } : { epoch: mine?.epoch ?? 0, host: mine?.host ?? me }
    const all: HostSave = { ...by, over, seq, board, acks, heard, replaced: phase === 'elsewhere', chosen }
    save?.(group ? { ...all, group } : all)
  }
  /** Something about the board changed: number it, keep it, say it. */
  function changed({ moved = false } = {}) {
    number()
    if (moved) {
      movedAt = seq
      for (const p of pages.values()) p.pick = null
    }
    keep()
    say()
    refresh()
  }

  // ---------- Who runs the board ----------

  const highest = () => Math.max(epoch, mine?.epoch ?? 0, newest?.epoch ?? 0)
  function note(c: Pick<Claim, 'epoch' | 'host'>) {
    if (c.host !== me && (!newest || compareClaims(c, newest) > 0)) newest = { epoch: c.epoch, host: c.host }
  }
  function offer(state: StateMsg, fresh: boolean) {
    if (state.host === me) return
    const later = latest ? compareStates(state, latest.state) : 1
    if (later >= 0) latest = { state, fresh: fresh || (later === 0 && latest?.fresh === true) }
  }

  /** This device runs the board from now on. */
  function claim() {
    const from = latest && latest.fresh && !latest.state.ended && !(mine && compareStates(latest.state, mine) <= 0) ? latest.state : null
    // Carry on from the later board; one the coach chose just now goes up instead, unless that's the same position with more on it.
    if (from && (!chosen || from.board.id === board.id)) {
      board = from.board
      aside = null
    }
    // The group too, unless this is a new lesson; an open question is about this very board.
    if (group && from?.group && !chosen) {
      group = groups.carryOver(from.group, board, group)
      if (group.round?.open) board = group.round.base
    }
    if (latest) {
      over = [...over, ...latest.state.over, latest.state.host]
      for (const [page, n] of Object.entries(latest.state.acks)) acks = { ...acks, [page]: Math.max(acks[page] ?? 0, n) }
      trimAcks()
    }
    over = [...new Set(over)].filter((h) => h !== me).slice(-MAX_OVER)
    // By hand it goes past everything; carrying on after a reload it only follows on from itself.
    const byHand = chosen || taking !== null || !mine
    epoch = byHand ? Math.max(highest() + 1, Math.floor(now())) : (mine?.epoch ?? 0) + 1
    sure = byHand && joined
    phase = 'live'
    mute = false
    taking = null
    chosen = false
    mine = null
    latest = null
    speaksSince = now()
    if (from?.met || somePage((p) => !p.own && hears(p))) meet()
    changed({ moved: true })
  }

  /** At the end of listening: no other device answered. */
  function begin() {
    // A group is still in the lesson of another device, one that has gone quiet (its battery is empty): that lesson is
    // offered, as it is while the device answers. A new one would ask every child for a name again and lose their moves.
    if (chosen && group && latest?.fresh && latest.state.group && !latest.state.ended && !over.includes(latest.state.host)) return giveWay()
    // Carrying on after a reload, but the board has been on another device since (which isn't answering now), or the lesson has ended there.
    if (!chosen && mine && newest && compareClaims(newest, mine) > 0) {
      if (latest?.state.ended && compareClaims(latest.state, newest) >= 0) finish()
      else giveWay()
    } else claim()
  }

  /** Another device runs the board: this one hadn't got to it yet. */
  function giveWay() {
    phase = 'elsewhere'
    chosen = false
    aside = null
    keep()
    refresh()
  }

  /** Another device has taken over (`by`: its board, if it was heard directly). */
  function stepBack(by: StateMsg | null) {
    phase = 'elsewhere'
    mine = { epoch, host: me, seq }
    latest = by && { state: by, fresh: true }
    otherHeard = by ? now() : -Infinity
    sure = false
    mute = false
    aside = null
    undo = null
    keep()
    if (!by) ask()
    refresh()
  }

  /** Still the one. */
  function carryOn() {
    mute = false
    speaksSince = now()
    say()
    refresh()
  }

  /** The numbers have gone past this device's, though the coach put it in charge (a clock running ahead somewhere): go past them. */
  function goPast(host: string) {
    over = [...new Set([...over, host])].slice(-MAX_OVER)
    epoch = highest() + 1
    speaksSince = now()
    changed()
  }

  /** The student follows this claim. If it isn't this device's: was this one replaced without hearing of it? True when that changed anything. */
  function follows(c: Claim): boolean {
    if (phase !== 'live' || compareClaims(c, { epoch, host: me }) <= 0) return false
    if (sure && !c.over.includes(me)) goPast(c.host)
    else stepBack(null)
    return true
  }

  /** Another device's board. */
  function onState(m: StateMsg) {
    if (m.host === me) return
    note(m)
    const later = phase === 'live' || phase === 'ended' ? compareClaims(m, { epoch, host: me }) : mine ? compareClaims(m, mine) : 1
    if (phase === 'ended') {
      if (later > 0) nothingToTell = true
      return
    }
    if (phase === 'live') {
      if (later > 0) {
        if (m.ended) finish(true)
        else stepBack(m)
      }
      // A device that was replaced and hasn't heard: this puts it right.
      else if (!m.ended && since(saidAt) > 300) say()
      return
    }
    offer(m, true)
    if (m.ended) {
      // The coach ended the lesson on the other device: it's over here too. (Not if "Go live" was pressed here since.)
      if (!chosen && later >= 0 && latest?.state === m) finish(true)
      return
    }
    otherHeard = now()
    if (phase === 'starting') {
      // One with an older claim than this device had steps back once it hears this one.
      if (chosen || later >= 0) giveWay()
    } else if (taking !== null) claim()
    refresh()
  }

  /** A device asks who runs the board. */
  function onWho(m: WhoMsg) {
    if (m.host === me) return
    // It knows of this number; it doesn't say whose it is.
    note({ epoch: m.epoch, host: '' })
    // One back from a break with a number past this one's, though the coach put this one in charge meanwhile.
    if (phase === 'live' && !mute && sure && m.epoch > epoch) goPast(m.host)
    else say()
  }

  // ---------- The student's page ----------

  function hear(m: HelloMsg | ActsMsg | HaveMsg) {
    const t = now()
    const page: Page = pages.get(m.me) ?? { own: m.own, since: t, heard: t, n: 0, has: { epoch: 0, host: '', seq: 0 }, away: false, deaf: null, pick: null, oops: null, awayAt: null, name: null, seat: null }
    page.heard = t
    const news = m.t === 'hello' && m.n > page.n
    if (m.t === 'hello' && m.n > page.n) {
      page.n = m.n
      page.has = { epoch: m.epoch, host: m.host, seq: m.seq }
      page.away = m.away
      page.deaf = m.calling ? (page.deaf ?? t) : null
      page.oops = m.oops
      page.awayAt = m.away ? (page.awayAt ?? t) : null
      // Picked up on the board as it is now, not on one that has changed since.
      page.pick = m.epoch === epoch && m.host === me && m.seq >= movedAt ? m.pick : null
    }
    // Last heard, last in the list.
    pages.delete(m.me)
    pages.set(m.me, page)
    if (pages.size > MAX_PAGES) pages.delete(pages.keys().next().value as string)
    if (news && m.t === 'hello') sitDown(page, m.child)
    // (The coach's own look at the page is one of the group once it has a name.)
    if (page.own && page.seat === null) return
    heard = t
    if (phase === 'starting' || phase === 'live') meet()
  }

  /** Which child a page is for. */
  function sitDown(page: Page, child: ChildPart | undefined) {
    if (!group || phase === 'ended') return
    const name = child?.lesson === group.lesson ? child.name : null
    // Said again. (Two screens may write the same name differently: the last one to sit down has it.)
    if (name !== null && name === page.name && group.children.some((c) => c.seat === page.seat && c.name)) return
    const had = page.seat
    page.name = name
    page.seat = null
    if (name === null) return
    // Another name on the same page: the row takes it, unless a second screen still has the old one.
    // (The row of someone who has gone is only for a child who's here.)
    const old = somePage((p) => p !== page && p.seat === had && inFront(p)) ? null : had
    const sat = groups.sit(group, name, old, inFront(page) ? taken() : new Set(group.children.map((c) => c.seat)))
    page.seat = sat.seat
    if (sat.group === group) return
    group = sat.group
    keep()
  }

  /** A child's answer: kept here before their page hears that it's in. */
  function takeAnswer(m: HelloMsg) {
    const seat = pages.get(m.me)?.seat
    const next = group && seat && m.child?.answer && phase === 'live' && !mute ? groups.take(group, seat, m.child.answer) : null
    if (!next) return
    group = next
    keep()
  }

  /** The student is here: from now on there's one board, the lesson's. */
  function meet() {
    if (met) return
    met = true
    aside = null
    undo = null
    keep()
  }

  function onHello(m: HelloMsg) {
    hear(m)
    note(m)
    if (follows(m)) return
    const same = m.epoch === epoch && m.host === me
    if (phase === 'live' && mute && same) return carryOn()
    if (same) takeAnswer(m)
    if (m.calling || !same || m.seq !== seq || !listed.includes(m.me)) answer()
    // An answer that came in, someone who came or went: everyone's told.
    else if (group && (m.child?.answer || JSON.stringify(groups.tell(group, present(), taken())) !== toldGroup)) answer()
    else if (phase === 'live' && since(saidAt) >= (group ? BEAT : ANSWER_AFTER)) say()
    refresh()
  }

  function onActs(m: ActsMsg) {
    hear(m)
    if (phase !== 'live' || mute) return refresh()
    const seat = pages.get(m.me)?.seat ?? null
    // A page that hasn't said whose it is says this again once it has.
    if (group && seat === null) return refresh()
    // In a group only the child at the board may do anything on it, and nobody while a question is open: from anyone else it's turned down.
    const may = !group || (seat === group.turn && !group.round?.open)
    const fresh = m.list.filter((a) => a.n > (acks[m.me] ?? 0)).sort((a, b) => a.n - b.n)
    if (!fresh.length) {
      // Already dealt with; the page hasn't heard. Say so again.
      answer()
      return refresh()
    }
    const before = shown()
    for (const act of fresh) {
      const was = shown()
      const next = may ? applyAct(was, act) : was
      if (act.kind === 'move') remember(was, next, 'student')
      put(next)
      acks = { ...acks, [m.me]: act.n }
    }
    trimAcks()
    changed({ moved: shown().at !== before.at || shown().sans !== before.sans })
  }

  /** Forget the counts of page loads long gone. */
  function trimAcks() {
    const tooMany = Object.keys(acks).length - MAX_PAGES
    if (tooMany <= 0) return
    const gone = Object.keys(acks).filter((id) => !pages.has(id)).slice(0, tooMany)
    acks = Object.fromEntries(Object.entries(acks).filter(([id]) => !gone.includes(id)))
  }

  function onHave(m: HaveMsg) {
    hear(m)
    note(m.state)
    if (phase === 'live') {
      const later = compareClaims(m.state, { epoch, host: me })
      if (later > 0 && m.state.ended) return finish(true)
      if (later === 0 && mute) return carryOn()
      follows(m.state)
    }
    if (phase === 'starting' || phase === 'elsewhere') {
      offer(m.state, m.ago < STALE_AFTER)
      // Ended on the other device while this one was asleep.
      if (phase === 'elsewhere' && latest?.state.ended && mine && compareClaims(latest.state, mine) > 0) return finish(true)
    }
    refresh()
  }

  // ---------- What the app calls ----------

  function receive(m: Heard) {
    noticeSleep()
    if (m.t === 'state') onState(m)
    else if (m.t === 'hello') onHello(m)
    else if (m.t === 'acts') onActs(m)
    else if (m.t === 'have') onHave(m)
    else if (m.t === 'who') onWho(m)
    else {
      outdated = true
      refresh()
    }
  }

  /** The connection came up or went down. */
  function wire(on: boolean) {
    noticeSleep()
    if (on === joined) return
    joined = on
    if (!on) {
      sure = false
      if (group && pages.size) cut = Math.max(...[...pages.values()].map((p) => p.heard))
    } else {
      joinedAt = now()
      if (cut !== null) excuse(since(cut))
      cut = null
      if (phase === 'live') mute = true
      if (phase === 'ended') say()
      else ask()
    }
    refresh()
  }

  /** The time this device couldn't hear anyone doesn't count: whoever was here before has the usual while to be heard again. */
  function excuse(gone: number) {
    if (gone === Infinity) return
    for (const p of pages.values()) {
      p.heard += gone
      if (p.deaf !== null) p.deaf += gone
      if (p.awayAt !== null) p.awayAt += gone
    }
  }

  /** First on anything that happens: was this device asleep until now? */
  function noticeSleep() {
    const slept = since(awakeAt)
    awakeAt = now()
    if (group && cut === null && slept > SLEPT) excuse(slept)
  }

  /** A couple of times a second. */
  function tick() {
    noticeSleep()
    if (joined) {
      if (phase === 'starting' || (phase === 'live' && mute) || taking !== null) {
        const patience = phase === 'starting' ? (start.patience ?? 0) : 0
        if (since(Math.max(joinedAt, taking ?? 0)) < LISTEN + patience) {
          if (since(askedAt) >= ASK_EVERY) ask()
        } else if (phase === 'starting') begin()
        else if (phase === 'live') carryOn()
        else claim()
      } else if (phase === 'live') {
        if ((owed && (!group || since(saidAt) >= TOGETHER / 2)) || since(saidAt) >= BEAT) say()
      } else if (phase === 'ended' && (owed || repeats > 0) && since(saidAt) >= 300) {
        repeats = Math.max(0, repeats - 1)
        say()
      }
    }
    if (undo && since(undo.at) > UNDO_FOR) undo = null
    // So a reload knows the student was here a moment ago.
    if (phase === 'live' && heard !== null && since(heard) < GONE_AFTER && since(keptAt) > 20_000) keep()
    refresh()
  }

  const canChange = () => phase === 'live' || phase === 'starting'
  /** While a question is open the board stands still, for the coach too; what's drawn on it is a hint. */
  const canMove = () => canChange() && !group?.round?.open
  /** The board after something was done on it: the lesson's, or while the student isn't there yet, this screen's. */
  function put(next: LiveBoard) {
    if (next === shown()) return
    if (met) board = next
    else aside = next
  }

  /** `after` lacks moves that `before` had: they can be brought back for a while. */
  function remember(before: LiveBoard, after: LiveBoard, by: Who) {
    if (before === after || before.sans.every((san, i) => after.sans[i] === san)) return
    const name = by === 'student' && group?.children.find((c) => c.seat === group?.turn)?.name
    undo = { board: before, at: now(), view: { by, label: movesOf(after)[after.at - 1]?.label ?? '', ...(name && { name }) } }
  }

  /** What the coach does with the group: done, kept and told; or false when it can't be done now. */
  function withGroup(todo: (group: Group, board: LiveBoard) => { group: Group; board: LiveBoard } | null): boolean {
    const done = group && canChange() ? todo(group, shown()) : null
    if (!group || !done) return false
    const moved = done.board !== shown()
    // There's a way back from each of these already. (The pieces to someone else, and nothing more, leaves the undo as it is.)
    if (moved || done.group.round !== group.round) undo = null
    group = done.group
    if (moved) {
      aside = null
      board = done.board
    }
    // A piece a child had in hand is back in its place, whatever came.
    changed({ moved: true })
    return true
  }

  /** The lesson is over. `there`: ended on another device, which tells the student. */
  function finish(there = false) {
    if (phase === 'ended') return
    nothingToTell = there || phase !== 'live'
    repeats = nothingToTell ? 0 : 3
    phase = 'ended'
    endedAt = now()
    aside = null
    undo = null
    taking = null
    mute = false
    if (group) group = { ...group, turn: null, round: null }
    number()
    if (!nothingToTell) say()
    refresh()
  }

  const api = {
    receive,
    wire,
    tick,
    /** A move by the coach, on the board as they saw it: turned down if that has changed since. */
    play: (san: string, place: Place = placeOf(shown())) => {
      const before = shown()
      const after = canMove() && isAt(before, place) ? playMove(before, san) : null
      if (!after) return false
      remember(before, after, 'coach')
      put(after)
      changed({ moved: true })
      return true
    },
    /** Along the moves already played, for both. */
    step: (at: number) => {
      const after = stepTo(shown(), at)
      if (!canMove() || after === shown()) return false
      put(after)
      changed({ moved: true })
      return true
    },
    /** The position afresh: moves and drawings gone. */
    reset: () => {
      const before = shown()
      if (!canMove() || isUntouched(before)) return false
      undo = { board: before, at: now(), view: { by: 'coach', label: null } }
      aside = null
      board = resetBoard(board)
      changed({ moved: true })
      return true
    },
    /** Take back the last change that wiped moves off the board. */
    undo: () => {
      if (!undo || !canMove()) return false
      put({ ...undo.board, side: board.side })
      undo = null
      changed({ moved: true })
      return true
    },
    /** Another position (or this one as given: moves that lose their place can be brought back). */
    show: (next: LiveBoard) => {
      const before = shown()
      if (!canChange() || next === before) return false
      if (group) group = groups.moveOn(group, before, next)
      board = next
      aside = null
      undo = null
      if (next.id === before.id) remember(before, next, 'coach')
      changed({ moved: true })
      return true
    },
    /** The student's colour. */
    side: (side: Side) => {
      if (!canMove() || side === board.side) return false
      board = { ...board, side }
      if (aside) aside = { ...aside, side }
      if (group) group = groups.facing(group, board)
      changed()
      return true
    },
    /** The coach's own drawings, at the move they were drawn on (if the board still has it). */
    marks: (patch: Partial<Marks>, place: Place = placeOf(shown())) => {
      if (!canChange() || !hasPlace(shown(), place)) return false
      // Drawn on a part of the lesson's board, the student will see it when they come.
      if (hasPlace(board, place)) board = withMarks(board, 'coach', place.at, patch)
      if (aside) aside = withMarks(aside, 'coach', place.at, patch)
      if (group) group = groups.drawn(group, board)
      changed()
      return true
    },

    // With a group. Each returns false when it can't be done now.
    /** "Ask for a move", on the board as it stands. */
    ask: () => withGroup((g, on) => groups.ask(g, on, now(), present())),
    /** "Time's up." */
    stop: () => withGroup(groups.stop),
    /** The same question once more. */
    again: () => withGroup(groups.again),
    /** To a child: the pieces, and going round the group their move on the board. Null: back to the coach. */
    call: (seat: Seat | null) => withGroup((g, on) => groups.call(g, on, seat)),
    /** The recorded answer, on everyone's board. */
    reveal: (san: string) => withGroup((g, on) => groups.reveal(g, on, san)),

    look: (next: SolveLook) => {
      if (JSON.stringify(next) === JSON.stringify(look)) return
      look = next
      number()
      say()
    },
    /** The coach's page went out of sight, or came back. */
    away: (on: boolean) => {
      if (on === away) return
      away = on
      say()
    },
    /** The coach wants this device to run the board. */
    takeOver: () => {
      if (phase !== 'elsewhere' || taking !== null) return
      taking = now()
      ask()
      refresh()
    },
    end: () => {
      // Pressed right after a reload: it's this device's lesson to end.
      if (phase === 'starting' && mine) claim()
      finish()
    },
    /** The lesson's board, without moves only tried out here. */
    lesson: () => board,
    /** The end has been told to whoever might have been asleep, or there's no one to tell: the connection can close. */
    finished: () => phase === 'ended' && repeats === 0 && (nothingToTell || (heard === null && pages.size === 0) || since(endedAt) > TELL_THE_END),
    view: () => view,
  }

  // ---------- What the screen shows ----------

  function isBehind(p: Page): boolean {
    const missed = p.has.epoch === epoch && p.has.host === me ? changes.find((c) => c.seq > p.has.seq)?.at : 0
    return missed !== undefined && since(Math.max(missed, speaksSince, p.since)) > BEHIND_AFTER
  }

  let seenGroup: GroupView | null = null
  function groupView(): GroupView | null {
    if (!group) return null
    const all = [...pages.values()]
    const strangers = all.filter((p) => !p.own && p.seat === null && inFront(p))
    const lightOf = (seat: Seat, theirs: Page[]): ChildView['light'] => {
      if (!joined) return 'wait'
      if (theirs.some(inFront)) return 'here'
      if (theirs.at(-1)?.away) return 'away'
      return unheard(seat) ? 'wait' : 'lost'
    }
    const wentAt = (theirs: Page[]) => theirs.at(-1)?.awayAt ?? theirs.at(-1)?.heard ?? speaksSince
    const troubled = all.findLast((p) => p.oops && inFront(p))
    const next: GroupView = {
      lesson: group.lesson,
      children: group.children.flatMap((c) => {
        const theirs = all.filter((p) => p.seat === c.seat)
        const light = lightOf(c.seat, theirs)
        return c.name ? { ...c, light, lately: light !== 'here' && quietFor(wentAt(theirs)) < WAIT_FOR, screens: theirs.filter(inFront).length } : []
      }),
      // (A page that has only passed the board on, to a device starting up, hasn't said yet whose it is.)
      joining: strangers.filter((p) => p.n > 0 && p.name === null).length,
      stuck: all.filter((p) => !p.own && p.seat === null && p.name === null && p.deaf !== null && quietFor(p.deaf) > STUCK_AFTER && quietFor(p.heard) < GONE_AFTER).length,
      watching: strangers.filter((p) => p.name !== null).length,
      present: present().size,
      trouble: group.children.find((c) => c.seat === troubled?.seat)?.name || null,
      turn: group.turn,
      round: group.round,
      ...groups.countIn(group, present()),
    }
    const plain = (g: GroupView | null) => JSON.stringify({ ...g, round: null })
    if (!seenGroup || seenGroup.round !== next.round || plain(seenGroup) !== plain(next)) seenGroup = next
    return seenGroup
  }

  function snapshot(): HostView {
    const theirs = [...pages.values()].filter((p) => !p.own || p.seat !== null)
    const here = theirs.filter(inFront)
    return {
      phase,
      taking: taking !== null,
      board: shown(),
      trying: aside !== null,
      studentPick: [...pages.values()].findLast((p) => isHere(p) && p.pick)?.pick ?? null,
      // With several pages (a phone and a tablet) one that's here counts first, then the last one heard.
      student: here.length ? 'here' : theirs.at(-1)?.away ? 'away' : heard !== null ? 'lost' : 'none',
      studentHeard: heard,
      screens: here.length,
      // (A group's pages speak too seldom to tell.)
      behind: !group && phase === 'live' && !mute && here.some(isBehind),
      preview: somePage((p) => p.own && p.seat === null && isHere(p)),
      joined: joined && !mute,
      otherHere: phase === 'elsewhere' && since(otherHeard) < GONE_AFTER,
      undo: undo?.view ?? null,
      oops: here.findLast((p) => p.oops)?.oops ?? null,
      outdated,
      group: groupView(),
    }
  }
  let view = snapshot()
  function refresh() {
    const next = snapshot()
    // When the student was last heard changes all the time; it's worth showing only once they've dropped off.
    const same = (Object.keys(next) as (keyof HostView)[]).every((k) => next[k] === view[k] || (k === 'studentHeard' && next.student === 'here'))
    if (same) return
    view = next
    onChange?.()
  }

  return api
}

export type Host = ReturnType<typeof createHost>
