import { isZoomLink } from '../zoomLink.ts'
import { IN_ZOOM_FOR } from './room.ts'
import type { WireServer } from './wire.ts'

// ---------------------------------------------------------------------------
// The coach's Zoom link, on the page that a lesson's link opens. The database
// tells it, by the lesson's code (0017_zoom_link.sql). It's never taken from
// what's said in the lesson: anyone with the link can say something there, and
// would send the children wherever they like.
//
// And whether the page opens with "Join on Zoom". That's settled once, before
// anything else is shown, and only the child ends it: whatever is up by then,
// a board above all, isn't covered or changed under a finger any more.
//
// A help, no more: without an answer the page is as it is without Zoom.
// ---------------------------------------------------------------------------

export interface LessonZoom {
  link: string
  /** It's the group's lesson, not one student's. Known before the coach is live. */
  group: boolean
}
/** What the database says of a lesson: null when no Zoom link is saved, or the code is nobody's. Fails when it can't be asked. */
export type AskZoom = (room: string) => Promise<LessonZoom | null>

/** No answer after this long: none this time. */
const PATIENCE = 8000

export const askServer =
  ({ url, key }: WireServer): AskZoom =>
  async (room) => {
    const stop = new AbortController()
    const timer = setTimeout(() => stop.abort(), PATIENCE)
    try {
      const answer = await fetch(`${url}/rest/v1/rpc/lesson_zoom`, {
        method: 'POST',
        headers: { apikey: key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_room: room }),
        cache: 'no-store',
        signal: stop.signal,
      })
      // (A database without it, from before Zoom links: there's none.)
      if (answer.status === 404) return null
      if (!answer.ok) throw new Error(`lesson_zoom: ${answer.status}`)
      const [row] = (await answer.json()) as { link?: unknown; for_group?: unknown }[]
      return row ? { link: String(row.link), group: row.for_group === true } : null
    } finally {
      clearTimeout(timer)
    }
  }

export interface ZoomView {
  /** Null: there's none, or not known yet. */
  zoom: LessonZoom | null
  /** `asking`: nothing to show yet. `first`: the way to Zoom. `in`: the page as it is without it. */
  stage: 'asking' | 'first' | 'in'
  /** "Join on Zoom" was pressed a moment ago, and nothing has come in front of the page. */
  unopened: boolean
}

/** With no answer by then, the page goes on without it. */
const HOLD = 4000
/** Something that opens does so much sooner. */
const OPENS_IN = 3000
/** Or the device asks first whether Zoom may open. Whoever leaves the page later than this has something else to do. */
const OPENS_WITHIN = 30_000
/** Asked and told: not again before this, however often the page is looked at. */
const FRESH_FOR = 10_000
/** And while it stays in sight, as it does with Zoom beside it: the coach may have changed the meeting. */
const LOOK_AGAIN = 60_000
/** No answer: again after this long, and longer each time. */
const AGAIN = [1000, 2000, 4000, 8000, 15_000, 30_000, 60_000]
/** The lesson has been over for this long: whoever looks at its page again has come for another one. */
const NEXT_AFTER = 3600_000

/** `inZoom`: as the page's address has it, and `mark` puts it there (room.ts). */
export function createZoom(ask: AskZoom, room: string, inZoom: boolean, mark: (inZoom: boolean) => void) {
  const listeners = new Set<() => void>()
  let answer: LessonZoom | null | undefined
  let stage: ZoomView['stage'] = inZoom ? 'in' : 'asking'
  let unopened = false
  let marked = inZoom
  /** When the lesson was over. */
  let overAt = Infinity
  /** Out of sight since. */
  let leftAt = Infinity
  let askedAt = -Infinity
  let asking = false
  let failed = 0
  let again = 0
  let opening = 0
  /** When "Join on Zoom" was pressed. */
  let pressedAt = -Infinity
  let view: ZoomView = { zoom: null, stage, unopened }

  const holding = stage === 'asking' ? window.setTimeout(() => settle('in'), HOLD) : 0

  function refresh() {
    const zoom = answer ?? null
    if (zoom?.link === view.zoom?.link && zoom?.group === view.zoom?.group && stage === view.stage && unopened === view.unopened) return
    view = { zoom, stage, unopened }
    listeners.forEach((fn) => fn())
  }
  function settle(next: ZoomView['stage']) {
    window.clearTimeout(holding)
    window.clearTimeout(opening)
    pressedAt = -Infinity
    unopened = false
    stage = next
    refresh()
  }
  /** (On: every time, so that it's the time they were last there.) */
  function note(on: boolean) {
    if (on || marked) mark((marked = on))
  }

  async function askNow() {
    if (asking) return
    asking = true
    window.clearTimeout(again)
    askedAt = Date.now()
    try {
      const next = await ask(room)
      failed = 0
      // (The page opens nothing but a link to join a Zoom meeting, whatever it's told.)
      answer = next && isZoomLink(next.link) ? next : null
      if (stage === 'asking') settle(answer ? 'first' : 'in')
      // (Taken away since: there's nowhere to go.)
      if (stage === 'first' && !answer) settle('in')
    } catch {
      again = window.setTimeout(askAgain, AGAIN[Math.min(failed, AGAIN.length - 1)])
      failed += 1
    }
    asking = false
    refresh()
  }
  /** Whether the coach has saved a link, or another one, since. */
  const askAgain = () => {
    if (document.visibilityState === 'visible' && (failed || Date.now() - askedAt > FRESH_FOR)) void askNow()
  }
  document.addEventListener('visibilitychange', () => {
    const now = Date.now()
    if (document.visibilityState === 'hidden') {
      leftAt = now
      // Something has come in front of the page: Zoom, or its own page.
      if (stage === 'first' && now - pressedAt < OPENS_WITHIN) there()
      return
    }
    // (Not from this lesson any more, or never heard that it was over: they tried the link out, days ago.)
    if (stage === 'in' && (now - overAt > NEXT_AFTER || now - leftAt > IN_ZOOM_FOR)) anew()
    leftAt = Infinity
    askAgain()
  })
  window.addEventListener('pageshow', askAgain)
  window.addEventListener('online', askAgain)
  window.setInterval(askAgain, LOOK_AGAIN)
  void askNow()

  /** They're on Zoom, or have been at the board: that's what the page is for from here on. (Loaded again it has the board at once, whether there's a Zoom link or not.) */
  function there() {
    overAt = Infinity
    note(true)
    settle('in')
  }
  /** Hours later it's another lesson they come for, on a page that was never closed. */
  function anew() {
    overAt = Infinity
    note(false)
    settle(answer ? 'first' : 'in')
  }

  return {
    subscribe: (fn: () => void) => {
      listeners.add(fn)
      return () => void listeners.delete(fn)
    },
    view: () => view,
    again: askAgain,
    there,
    /** "Join on Zoom" is pressed. That it opened shows when the page goes out of sight; until then the button stays. */
    going: () => {
      if (stage !== 'first') return
      window.clearTimeout(opening)
      pressedAt = Date.now()
      unopened = false
      opening = window.setTimeout(() => {
        unopened = true
        refresh()
      }, OPENS_IN)
      refresh()
    },
    /** The lesson is over: loaded again, or opened again from the phone's tabs, the page is there for the next one. */
    over: () => {
      if (overAt === Infinity) overAt = Date.now()
      note(false)
    },
    anew,
  }
}

export type Zoom = ReturnType<typeof createZoom>
