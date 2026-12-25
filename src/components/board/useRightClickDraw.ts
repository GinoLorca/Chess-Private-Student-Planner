import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type MouseEvent as ReactMouseEvent,
  type RefObject,
} from 'react'
import type { BoardArrow, BoardHighlight } from '../../types/domain'
import { DEFAULT_PEN, HIGHLIGHT_ALPHA, PENS, currentPen, heldPen, type Pen } from '../../lib/pens'
import { nextSeq, recolor, useArrowProfile } from '../../lib/arrowProfiles'
import { DRAG_THRESHOLD, RESTING_AFTER, isSecondaryButton, squareAtPoint } from './pointer'

const NONE_ARROWS: BoardArrow[] = []
const NONE_HIGHLIGHTS: BoardHighlight[] = []

/** How long a finger rests on a square before the press turns into drawing. */
const HOLD_MS = 350

export interface RightClickDraw {
  /**
   * Handles the drawing gestures; returns true when it took the event. A
   * left press on marks it may wipe (see clearOnClick) wipes them and takes
   * the event (it does nothing else); any other left press is the board's
   * own. A touch returns false, and only becomes a drawing if the finger
   * rests — or, a quick tap on marks it may wipe, a wipe when it lifts.
   */
  onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => boolean
  onContextMenu: (e: ReactMouseEvent) => void
  /** The saved arrows plus the one being dragged out. */
  arrows: BoardArrow[]
  highlights: BoardHighlight[]
  /** The square a drag started on, to show as selected. */
  from: string | null
  /** The current (or last) press turned into drawing: the board's own gesture should stand down. */
  claimed: () => boolean
  /** A touch drawing is under way, for hosts that must pause a swipe meanwhile. */
  drawing: boolean
  /** The press was a move: resting the finger on it a little longer doesn't draw as well. */
  drop: () => void
}

interface Options {
  boardRef: RefObject<HTMLDivElement | null>
  arrows: BoardArrow[]
  highlights: BoardHighlight[]
  /**
   * Where drawings are saved. Without these the board keeps its own sketch,
   * drawn over the arrows it was given and wiped when resetKey changes.
   */
  onArrowsChange?: (arrows: BoardArrow[]) => void
  onHighlightsChange?: (highlights: BoardHighlight[]) => void
  resetKey?: string
  /** A touch press just turned into drawing: drop any selection the press made. */
  onHold?: () => void
  /**
   * What a plain left click or a quick tap on the board wipes (the
   * Repertoire Lab gesture): 'all', every mark on the position (the
   * editors, where the marks are what's being edited); 'drawn', only those
   * drawn on this board this visit, so marks prepared in the editor stay
   * (a sketch, and the boards a lesson is taught from); false, none. A
   * sketch is 'drawn' unless told otherwise; saved marks, false.
   */
  clearOnClick?: 'all' | 'drawn' | false
  /**
   * Shown under the marks being drawn, never changed or wiped by them: a
   * puzzle's prepared arrows, a move's arrow, a level's own. With these apart,
   * a teaching board's own drawing is just `arrows` / `highlights`, and
   * 'all' wipes the whole of it every time, whatever happened in between.
   */
  fixedArrows?: BoardArrow[]
  fixedHighlights?: BoardHighlight[]
  /** Which of them go over the marks drawn here instead of under. */
  fixedOver?: { arrows: boolean; highlights: boolean }
  /**
   * The colour drawn in here with no pen key held (a live lesson's student
   * has their own). The device's arrow colours don't apply then, and drawing
   * a mark again just takes it off.
   */
  pen?: Pen
  /** A finger (or the left button) draws at once, with no resting first: everything on the board is a drawing. */
  drawAtOnce?: boolean
  /** A finger resting on this square may start a drawing; anywhere, unless told otherwise. */
  restsOn?: (square: string) => boolean
  enabled?: boolean
  /** The position the marks are on, for the Strategic arrow colours; the resetKey (every board's FEN) when not given. */
  fen?: string
}

/**
 * The Repertoire Lab gesture on any board: right-drag draws an arrow,
 * right-click a square highlights it, the same again removes it, and a plain
 * left click wipes a sketch (see clearOnClick). Hold Z / R / F / C while dragging for
 * green / red / blue / yellow; green with nothing held. A trackpad
 * two-finger tap counts as the right button.
 *
 * On a touch screen a finger resting on a square takes the right button's
 * place: rest, then drag for an arrow, or rest and lift to highlight. With
 * no keys to pick a colour, drawing the same mark again steps it through
 * the pens and then removes it. A quick tap wipes a sketch, as a click
 * does; with nothing drawn, quick taps and drags stay the board's own.
 *
 * The wiping click or tap does only that — no piece picked up, no step
 * forward — as in Chess Arcade and Repertoire Lab: the next one is the
 * board's. In an editor it wipes every mark on the position; elsewhere only
 * the marks drawn here, so arrows the page shows (a move's, a level's own)
 * and those prepared in the editor stay, and don't make a tap a wipe.
 */
export function useRightClickDraw({
  boardRef,
  arrows,
  highlights,
  onArrowsChange,
  onHighlightsChange,
  resetKey = '',
  onHold,
  clearOnClick,
  fixedArrows = NONE_ARROWS,
  fixedHighlights = NONE_HIGHLIGHTS,
  fixedOver,
  pen: ownPen,
  drawAtOnce = false,
  restsOn,
  enabled = true,
  fen,
}: Options): RightClickDraw {
  // Settings → Arrow colors, on this device: what colours a mark drawn with no pen key.
  const deviceProfile = useArrowProfile()
  const profile = ownPen ? 'default' : deviceProfile
  const position = fen ?? resetKey
  const [preview, setPreview] = useState<BoardArrow | null>(null)
  const [from, setFrom] = useState<string | null>(null)
  const [drawing, setDrawing] = useState(false)
  const claimedRef = useRef(false)
  const holdingRef = useRef(false)
  /** The finger that draws, or will once it has rested; `going`: it has left the square it came down on. */
  const touchRef = useRef<{ id: number; since: number; going: () => boolean; drop: () => void } | null>(null)

  // No save handlers: a sketch of the board's own, gone with the position.
  const local = !onArrowsChange
  const wipes = clearOnClick ?? (local ? 'drawn' : false)
  const [sketch, setSketch] = useState<{ key: string; arrows: BoardArrow[]; highlights: BoardHighlight[] }>({ key: resetKey, arrows: [], highlights: [] })
  const own = sketch.key === resetKey ? sketch : { key: resetKey, arrows: [], highlights: [] }
  const marks = local ? own : { arrows, highlights }
  const setArrows = (next: BoardArrow[]) => (local ? setSketch({ ...own, arrows: next }) : onArrowsChange?.(next))
  const setHighlights = (next: BoardHighlight[]) => (local ? setSketch({ ...own, highlights: next }) : onHighlightsChange?.(next))

  // The marks drawn here, by position: what a click or a tap wipes short of
  // 'all'. A host's marks come back mixed with what the page shows itself
  // (or what was prepared in the editor), which isn't this board's to wipe
  // (and mustn't turn a tap that steps on into a wipe).
  const drawn = useRef(new Set<string>())
  const arrowKey = (a: { startSquare: string; endSquare: string }) => `${resetKey}|a:${a.startSquare}-${a.endSquare}`
  const squareKey = (square: string) => `${resetKey}|h:${square}`
  const drawnHere = () =>
    marks.arrows.some((a) => drawn.current.has(arrowKey(a))) || marks.highlights.some((h) => drawn.current.has(squareKey(h.square)))
  // The position now, for a tap's lift to tell whether its press played a move.
  const keyRef = useRef(resetKey)
  useEffect(() => {
    keyRef.current = resetKey
  })
  /** A click or a tap now would wipe something. */
  const wipeable = () => (wipes === 'all' ? marks.arrows.length > 0 || marks.highlights.length > 0 : wipes === 'drawn' && drawnHere())
  function wipe() {
    const arrowsLeft = wipes === 'all' ? [] : marks.arrows.filter((a) => !drawn.current.has(arrowKey(a)))
    const highlightsLeft = wipes === 'all' ? [] : marks.highlights.filter((h) => !drawn.current.has(squareKey(h.square)))
    if (arrowsLeft.length !== marks.arrows.length) setArrows(arrowsLeft)
    if (highlightsLeft.length !== marks.highlights.length) setHighlights(highlightsLeft)
    for (const k of [...drawn.current]) if (k.startsWith(`${resetKey}|`)) drawn.current.delete(k)
  }
  /**
   * Both lists after a change, with the profile's colours worked out again
   * (taking an arrow off recolours the ones after it); each list is only
   * sent on if it changed.
   */
  function setMarks(nextArrows: BoardArrow[], nextHighlights: BoardHighlight[]) {
    const r = recolor(profile, position, nextArrows, nextHighlights)
    const arrowsChanged = JSON.stringify(r.arrows) !== JSON.stringify(marks.arrows)
    const highlightsChanged = JSON.stringify(r.highlights) !== JSON.stringify(marks.highlights)
    if (local) {
      if (arrowsChanged || highlightsChanged) setSketch({ key: resetKey, arrows: r.arrows, highlights: r.highlights })
      return
    }
    if (arrowsChanged) onArrowsChange?.(r.arrows)
    if (highlightsChanged) onHighlightsChange?.(r.highlights)
  }

  /** Who colours a mark drawn now: a held pen key, else the profile (Default: green). */
  function drawnBy(): { color: string; auto: BoardArrow['auto'] } {
    const held = heldPen()
    if (held) return { color: held.value, auto: false }
    return { color: (ownPen ?? DEFAULT_PEN).value, auto: profile === 'default' ? false : profile }
  }

  /** The arrow being dragged out, in the colour it will take. */
  function previewArrow(start: string, end: string): BoardArrow {
    const by = drawnBy()
    const arrow: BoardArrow = { startSquare: start, endSquare: end, color: by.color, auto: by.auto, seq: nextSeq(marks.arrows, marks.highlights) }
    if (!by.auto) return arrow
    const others = marks.arrows.filter((a) => !(a.startSquare === start && a.endSquare === end))
    return recolor(profile, position, [...others, arrow], marks.highlights).arrows.at(-1) ?? arrow
  }

  // A mark drawn again: in Default, or with a pen key, the same colour takes
  // it off (another colour repaints it); one the profile coloured comes off
  // when drawn again the same way, keyless.
  const sameMark = (existing: { color: string; auto?: BoardArrow['auto'] }, by: { color: string; auto: BoardArrow['auto'] }, color: string) =>
    by.auto ? existing.auto === by.auto : existing.color === color

  // Once a finger is drawing, the page mustn't scroll under it. Safari only
  // honours this from a listener that isn't passive, so it's added by hand.
  useEffect(() => {
    const el = boardRef.current
    if (!el) return
    const stop = (e: TouchEvent) => {
      if (holdingRef.current) e.preventDefault()
    }
    el.addEventListener('touchmove', stop, { passive: false })
    return () => el.removeEventListener('touchmove', stop)
  }, [boardRef])

  function toggleHighlight(square: string, pen: string, by = drawnBy()) {
    const color = pen + HIGHLIGHT_ALPHA
    const existing = marks.highlights.find((h) => h.square === square)
    const mark: BoardHighlight = { square, color, auto: by.auto, seq: nextSeq(marks.arrows, marks.highlights) }
    drawn.current.add(squareKey(square))
    if (existing && sameMark(existing, by, color)) setMarks(marks.arrows, marks.highlights.filter((h) => h.square !== square))
    else if (existing) setMarks(marks.arrows, marks.highlights.map((h) => (h.square === square ? mark : h)))
    else setMarks(marks.arrows, [...marks.highlights, mark])
  }

  function toggleArrow(start: string, end: string, pen: string, by = drawnBy()) {
    const i = marks.arrows.findIndex((a) => a.startSquare === start && a.endSquare === end)
    const arrow: BoardArrow = { startSquare: start, endSquare: end, color: pen, auto: by.auto, seq: nextSeq(marks.arrows, marks.highlights) }
    drawn.current.add(arrowKey(arrow))
    if (i >= 0 && sameMark(marks.arrows[i], by, pen)) setMarks(marks.arrows.filter((_, j) => j !== i), marks.highlights)
    else if (i >= 0) setMarks(marks.arrows.map((a, j) => (j === i ? arrow : a)), marks.highlights)
    else setMarks([...marks.arrows, arrow], marks.highlights)
  }

  /** The pen after this one, or null after the last: drawing a mark again on touch. */
  function nextPen(color: string | undefined) {
    if (!color) return currentPen().value
    const i = PENS.findIndex((p) => color.toLowerCase().startsWith(p.value.toLowerCase()))
    return i >= 0 && i < PENS.length - 1 ? PENS[i + 1].value : null
  }

  function cycleHighlight(square: string) {
    // With a profile on (or a colour of its own) there's no pen to step through: drawing again takes it off.
    if (profile !== 'default' || ownPen) return toggleHighlight(square, drawnBy().color)
    const existing = marks.highlights.find((h) => h.square === square)
    const pen = nextPen(existing?.color)
    if (!pen) setHighlights(marks.highlights.filter((h) => h.square !== square))
    else toggleHighlight(square, pen)
  }

  function cycleArrow(start: string, end: string) {
    if (profile !== 'default' || ownPen) return toggleArrow(start, end, drawnBy().color)
    const existing = marks.arrows.find((a) => a.startSquare === start && a.endSquare === end)
    const pen = nextPen(existing?.color)
    if (!pen) setArrows(marks.arrows.filter((a) => a !== existing))
    else toggleArrow(start, end, pen)
  }

  /**
   * A press that drew shouldn't also click the board (a step forward, say).
   * Only until the next press, though: a tap straight after is a tap.
   */
  function swallowNextClick() {
    const el = boardRef.current
    if (!el) return
    const done = () => {
      el.removeEventListener('click', swallow, { capture: true })
      window.removeEventListener('pointerdown', done, { capture: true })
    }
    function swallow(ev: Event) {
      ev.stopPropagation()
      ev.preventDefault()
      done()
    }
    el.addEventListener('click', swallow, { capture: true })
    window.addEventListener('pointerdown', done, { capture: true })
    window.setTimeout(done, 600)
  }

  function onTouchDown(e: ReactPointerEvent<HTMLDivElement>): boolean {
    const start = squareAtPoint(e.clientX, e.clientY, boardRef.current)
    if (!start || (!drawAtOnce && restsOn && !restsOn(start))) return false
    const target = e.currentTarget
    const id = e.pointerId
    const startX = e.clientX
    const startY = e.clientY
    const keyAtDown = resetKey
    let dragging = false
    let last = start

    const begin = () => {
      holdingRef.current = true
      claimedRef.current = true
      setDrawing(true)
      setFrom(start)
      onHold?.()
      try {
        target.setPointerCapture(id)
      } catch {
        // the finger already lifted
      }
    }
    const timer = drawAtOnce ? 0 : window.setTimeout(begin, HOLD_MS)
    if (drawAtOnce) begin()

    const stop = () => {
      window.clearTimeout(timer)
      target.removeEventListener('pointermove', onMove)
      target.removeEventListener('pointerup', onUp)
      target.removeEventListener('pointercancel', onUp)
      if (touchRef.current?.id === id) touchRef.current = null
    }
    const done = () => {
      holdingRef.current = false
      setDrawing(false)
      setPreview(null)
      setFrom(null)
    }
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return
      const far = Math.hypot(ev.clientX - startX, ev.clientY - startY) >= DRAG_THRESHOLD
      // Moving before the hold: a tap, a piece drag or a scroll, not ours.
      if (!holdingRef.current) {
        if (far) stop()
        return
      }
      if (!dragging && !far) return
      dragging = true
      const sq = squareAtPoint(ev.clientX, ev.clientY, boardRef.current)
      if (sq && sq !== last) {
        last = sq
        setPreview(sq === start ? null : previewArrow(start, sq))
      }
    }
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return
      stop()
      if (!holdingRef.current) {
        // A quick tap — not held, not moved — on marks it may wipe: they're
        // wiped, and that's all. The piece the press picked up goes back
        // down and the click that follows doesn't step the board on. (Not
        // if the press played a move: that's a new position already.)
        if (ev.type !== 'pointercancel' && keyRef.current === keyAtDown && wipeable()) {
          wipe()
          claimedRef.current = true
          onHold?.()
          swallowNextClick()
        }
        return
      }
      done()
      swallowNextClick()
      if (ev.type === 'pointercancel') return
      const end = squareAtPoint(ev.clientX, ev.clientY, boardRef.current) ?? last
      if (!dragging || end === start) cycleHighlight(start)
      else cycleArrow(start, end)
    }
    touchRef.current = {
      id,
      since: performance.now(),
      going: () => last !== start,
      drop: () => {
        stop()
        if (holdingRef.current) done()
      },
    }
    target.addEventListener('pointermove', onMove)
    target.addEventListener('pointerup', onUp)
    target.addEventListener('pointercancel', onUp)
    return drawAtOnce
  }

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>): boolean {
    claimedRef.current = false
    if (!enabled) return false
    if (e.pointerType !== 'mouse') {
      const first = touchRef.current
      if (first && first.id !== e.pointerId) {
        // Another finger, or a palm, while one draws: nothing at all. Unless that one is only resting on the board, or this one takes a piece: then it's this one that counts.
        const square = drawAtOnce || !restsOn ? null : squareAtPoint(e.clientX, e.clientY, boardRef.current)
        const takes = square !== null && !restsOn?.(square)
        if (first.going() || !(takes || performance.now() - first.since > RESTING_AFTER)) return true
        first.drop()
      }
      return e.isPrimary || drawAtOnce ? onTouchDown(e) : false
    }
    if (e.button === 0 && !drawAtOnce) {
      // A plain left click on marks it may wipe wipes them and does nothing
      // else; with none, it's the board's own click as usual.
      if (!wipeable()) return false
      wipe()
      claimedRef.current = true
      swallowNextClick()
      return true
    }
    if (e.button !== 0 && !isSecondaryButton(e)) return false
    const start = squareAtPoint(e.clientX, e.clientY, boardRef.current)
    if (!start) return false
    e.preventDefault()
    e.stopPropagation()
    claimedRef.current = true
    const target = e.currentTarget
    target.setPointerCapture(e.pointerId)
    const startX = e.clientX
    const startY = e.clientY
    let dragging = false
    let last = start
    setFrom(start)

    const onMove = (ev: PointerEvent) => {
      if (!dragging && Math.hypot(ev.clientX - startX, ev.clientY - startY) < DRAG_THRESHOLD) return
      dragging = true
      const sq = squareAtPoint(ev.clientX, ev.clientY, boardRef.current)
      if (sq && sq !== last) {
        last = sq
        setPreview(sq === start ? null : previewArrow(start, sq))
      }
    }
    const onUp = (ev: PointerEvent) => {
      target.removeEventListener('pointermove', onMove)
      target.removeEventListener('pointerup', onUp)
      target.removeEventListener('pointercancel', onUp)
      setPreview(null)
      setFrom(null)
      // The pen is read at release, so a key pressed mid-drag still counts.
      const by = drawnBy()
      const end = squareAtPoint(ev.clientX, ev.clientY, boardRef.current) ?? last
      if (!dragging || end === start) toggleHighlight(start, by.color, by)
      else toggleArrow(start, end, by.color, by)
    }
    target.addEventListener('pointermove', onMove)
    target.addEventListener('pointerup', onUp)
    target.addEventListener('pointercancel', onUp)
    return true
  }

  const layers = <T,>(fixed: T[], drawnHere: T[], over = false) => (over ? [...drawnHere, ...fixed] : [...fixed, ...drawnHere])
  const shownArrows = layers(fixedArrows, local ? [...arrows, ...own.arrows] : arrows, fixedOver?.arrows)
  const shownHighlights = layers(fixedHighlights, local ? [...highlights, ...own.highlights] : highlights, fixedOver?.highlights)
  return {
    onPointerDown,
    onContextMenu: (e) => e.preventDefault(),
    arrows: preview ? [...shownArrows, preview] : shownArrows,
    highlights: shownHighlights,
    from,
    claimed: () => claimedRef.current,
    drawing,
    drop: () => touchRef.current?.drop(),
  }
}
