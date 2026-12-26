import { turnOf, type LiveBoard, type Side } from './board.ts'
import { canAsk, type Seat, type Step } from './group.ts'
import type { ChildView, GroupView, HostView } from './host.ts'
import { areIn, colour, upper } from './words.ts'

// ---------------------------------------------------------------------------
// What the coach's screen says about a group: the light in the top bar, the
// big button and a line for each child. Pure, so that every situation can be
// gone through one by one (tests/coach-words.test.ts). What the children read
// is in words.ts.
// ---------------------------------------------------------------------------

export interface Light {
  /** Fine, on its way, or something for the coach to look at. */
  tone: 'good' | 'wait' | 'bad'
  text: string
}
export const COLORS: Record<Light['tone'], string> = { good: '#2e9b4e', wait: '#e0a800', bad: '#d64545' }

/** Who still has to type a name, or (when their device knows it) to press “I'm in!”. */
const atTheDoor = (joining: number) => (joining ? `${joining} ${joining === 1 ? 'is' : 'are'} joining` : null)
/** Whose page hears nothing of the lesson, and what the coach tells them. */
const shutOut = (stuck: number) => `${stuck} can’t get in`
export const stuckWords = (stuck: number) => `${shutOut(stuck)}: they need to tap the link again`
const names = (list: ChildView[]) => (list.length < 3 ? list.map((c) => c.name).join(' and ') : String(list.length))

/** How the group stands, in a few words: the question first, then how many are here, and who went a moment ago. */
export function groupLight({ children, joining, stuck, round, sent, of }: GroupView, preview: boolean): Light {
  if (round?.open && of) return { tone: 'good', text: upper(areIn(sent, of)) }
  if (stuck) return { tone: 'wait', text: shutOut(stuck) }
  const here = children.filter((c) => c.light === 'here').length
  const away = children.filter((c) => c.light === 'away')
  const lost = children.filter((c) => c.light === 'lost')
  const door = atTheDoor(joining)
  const inAnother = (list: ChildView[]) => (list.length === 1 ? `${list[0].name}’s in another app` : `${names(list)} are in another app`)
  if (here) {
    // (Someone gone for longer is no news any more: their row says it.)
    const gone = lost.filter((c) => c.lately)
    const looking = away.filter((c) => c.lately)
    if (gone.length) return { tone: 'wait', text: `${here} here · lost ${names(gone)}` }
    if (looking.length) return { tone: 'wait', text: `${here} here · ${inAnother(looking)}` }
    return { tone: 'good', text: door ? `${here} here · ${door}` : `${here} here` }
  }
  if (door) return { tone: 'wait', text: upper(door) }
  if (away.length) return { tone: 'wait', text: inAnother(away) }
  if (lost.length) return { tone: 'bad', text: children.length === 1 ? `Lost ${lost[0].name}` : 'Lost everyone' }
  return { tone: 'wait', text: preview ? 'Only your own preview is open' : 'Waiting for the group' }
}

/** Whose move a question would ask for now, when it isn't the side the position is about: a move has been played on the board. */
export function otherSide(board: LiveBoard, side: Side): Side | null {
  const { turn } = turnOf(board)
  return turn === side ? null : turn
}

/** What the big button says. `answer`: the recorded answer's next move, unless it isn't to be named. `other`: see otherSide. */
export function stepWords(step: Step, { children, round, sent, of }: GroupView, answer: string | null, other: Side | null = null): string {
  if (step.do === 'ask') return other ? `Ask for ${colour(other)}’s move` : 'Ask for a move'
  if (step.do === 'stop') return of ? `Time’s up · ${areIn(sent, of)}` : 'Time’s up'
  if (step.do === 'reveal') return answer ? `Show the answer: ${answer}` : 'Show the answer'
  return `${children.find((c) => c.seat === step.seat)?.name}’s move: ${round?.answers[step.seat]?.moves[0]}`
}

/** Why no move can be asked for, or null. */
export function whyNotAsk({ children, present }: GroupView, board: LiveBoard): string | null {
  if (!present) return children.length ? 'Nobody’s here right now.' : 'Nobody’s here yet.'
  if (canAsk(board)) return null
  return turnOf(board).over ? 'The game is over here.' : 'No moves can be played here.'
}

/** Who has come, by name, for the sheet with the link; null while there's nobody to name. (Whoever is in Zoom with the board behind it hasn't got the board.) */
export function hereSoFar({ children, joining, stuck, watching }: GroupView): string | null {
  const those = (light: ChildView['light']) => children.filter((c) => c.light === light).map((c) => c.name).join(', ')
  const here = those('here')
  const away = those('away')
  const door = stuck ? stuckWords(stuck) : atTheDoor(joining)
  const parts = [here && `Here so far: ${here}`, away && `in another app: ${away}`, door, watching && `${watching} more only watching`].filter(Boolean)
  return here || away || door ? upper(parts.join(' · ')) : null
}

export interface ChildLine {
  /** Their move in the question that was asked on this board. */
  move: string | null
  /** It's the recorded answer. */
  right: boolean
  /** Why they like it, in their words. */
  why: string
  /** What there is to say otherwise. */
  note: string
}

/** A child's line on the group card. `right`: the recorded answer, written as the board writes it. */
export function childLine({ seat, light }: ChildView, { round }: GroupView, board: LiveBoard, right: string | null): ChildLine {
  // (Another position is up: the moves on that one are only waiting there.)
  const asked = round?.base.id === board.id ? round : null
  const answer = asked?.answers[seat]
  const move = answer?.moves[0] ?? null
  if (asked && answer && move) return { move, right: move === right, why: answer.why, note: asked.open && answer.sent !== asked.go ? 'not sent yet' : '' }
  const note = light === 'away' ? 'in another app' : light === 'lost' ? 'lost connection' : light === 'wait' || !asked ? '' : asked.open ? 'thinking…' : 'no move'
  return { move: null, right: false, why: '', note }
}

/**
 * What the coach hears of one student: here, or dropped out. Back from another
 * app is no news, unless that's where they came from: with Zoom first, and for
 * a moment whenever the link is opened, the board isn't in front of them yet.
 */
export function studentEars(before?: HostView['student']) {
  let was = before
  /** They had the board when they went to the other app. */
  let met = was === 'here' || was === 'away'
  return (now: HostView['student']): 'here' | 'lost' | null => {
    const news = was !== 'away' || !met
    if (now === was) return null
    was = now
    if (now === 'away') return null
    met = now === 'here'
    return now === 'none' ? null : now === 'lost' || news ? now : null
  }
}

/**
 * What the coach hears of a group: a child here for the first time, one who
 * dropped out, everyone's move in. Told the group's every change; `t` in ms.
 */
export function groupEars(before: GroupView) {
  const met = new Set<Seat>(before.children.map((c) => c.seat))
  const allIn = ({ round, sent, of }: GroupView) => (round?.open && of > 0 && sent >= of ? `${round.id}:${round.go}` : null)
  let was = before
  /** The go everyone was in for already: it's heard once, however often a move is changed after that. */
  let rung = allIn(before)
  let lostAt = -Infinity
  return (now: GroupView, t: number): 'here' | 'lost' | 'in' | null => {
    const lost = now.children.some((c) => c.light === 'lost' && was.children.some((w) => w.seat === c.seat && (w.light === 'here' || w.light === 'away')))
    const fresh = now.children.filter((c) => c.light === 'here' && !met.has(c.seat))
    for (const c of fresh) met.add(c.seat)
    was = now
    const full = allIn(now)
    const rings = full !== null && full !== rung
    if (rings) rung = full
    // (When it's the coach's own line that's down they all go, one after the other.)
    if (lost && t - lostAt > 10_000) {
      lostAt = t
      return 'lost'
    }
    return rings ? 'in' : fresh.length ? 'here' : null
  }
}
