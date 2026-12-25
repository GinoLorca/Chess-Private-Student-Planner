import clsx from 'clsx'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Chess, type Square } from 'chess.js'
import { Board } from './Board'
import { squareAtPoint, DRAG_THRESHOLD, RESTING_AFTER } from './pointer'
import { useRightClickDraw } from './useRightClickDraw'
import { usePieceSet } from '../../state/PieceSetContext'
import { normalizeFen, squareToCell, type Orientation } from '../../lib/fen'
import type { Pen } from '../../lib/pens'
import type { BoardArrow, BoardHighlight, MoveGlyph } from '../../types/domain'
import { Modal } from '../ui/Modal'
import { markRendered } from '../../lib/speedCheck'

interface MoveBoardProps {
  fen: string
  orientation?: Orientation
  arrows?: BoardArrow[]
  highlights?: BoardHighlight[]
  lastMove?: { from: string; to: string } | null
  /** Called with the SAN and resulting FEN of a legal move. */
  onMove: (san: string, fen: string) => void
  disabled?: boolean
  /** When set, right-drag draws arrows and right-click highlights, saved through these. */
  onArrowsChange?: (arrows: BoardArrow[]) => void
  onHighlightsChange?: (highlights: BoardHighlight[]) => void
  /** The symbol of the move just played (!, ??…), on its square. */
  glyph?: { square: string; glyph: MoveGlyph } | null
  /** What a left click or a quick tap on the board wipes (see useRightClickDraw); an editor passes 'all'. */
  clearOnClick?: 'all' | 'drawn' | false
  /** The piece picked up (tapped, or being dragged), or none: a student link sends it to the coach. */
  onSelect?: (square: string | null) => void
  /** Nothing can be drawn on it. With `disabled` it's only to look at: a finger on it scrolls the page. */
  noDrawing?: boolean
  /** A live lesson's shared board: the other side's marks, shown but not changed here, and how this side draws (see useRightClickDraw). */
  shared?: {
    arrows: BoardArrow[]
    highlights: BoardHighlight[]
    over: { arrows: boolean; highlights: boolean }
    pen?: Pen
    drawAtOnce?: boolean
    /** A slow press on a piece that can move is still a move, never the start of a drawing. */
    movesFirst?: boolean
    /** Drawn above the pieces, below the arrows. */
    overlay?: ReactNode
    /** It stands still for a while (the group is choosing a move): it can be drawn on, but a piece in hand is put down. */
    still?: boolean
  }
}

/**
 * Plays legal moves on the board: tap a piece to see where it can go, tap a
 * target (or drag). Illegal positions (a missing king, say) just show the
 * board and let the caller explain why moves can't be recorded.
 */
export function MoveBoard({
  fen,
  orientation = 'white',
  arrows,
  highlights,
  lastMove,
  onMove,
  disabled,
  onArrowsChange,
  onHighlightsChange,
  glyph,
  clearOnClick,
  onSelect,
  noDrawing = false,
  shared,
}: MoveBoardProps) {
  const { pieces } = usePieceSet()
  const boardRef = useRef<HTMLDivElement>(null)
  const ghostRef = useRef<HTMLDivElement>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [drag, setDrag] = useState<{ code: string; x: number; y: number; from: string; size: number } | null>(null)
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null)
  // The position changed under a piece that was picked up (the other side of a live lesson played): it's put down.
  const [shown, setShown] = useState(fen)
  if (shown !== fen) {
    setShown(fen)
    setSelected(null)
    setDrag(null)
    setPromotion(null)
  }
  // Only to look at from now on, or standing still: what was picked up is put down.
  const looking = noDrawing && disabled === true
  const still = looking || shared?.still === true
  if (still && (selected || drag || promotion)) {
    setSelected(null)
    setDrag(null)
    setPromotion(null)
  }
  const fenNow = useRef(fen)
  const stillNow = useRef(still)
  /** The finger (or mouse) that has a piece, until it lets go; `going`: it's on its way with it. */
  const held = useRef<{ id: number; since: number; going: boolean } | null>(null)
  useLayoutEffect(() => {
    fenNow.current = fen
    stillNow.current = still
  }, [fen, still])
  // Drawing works on every move board: saved through the handlers when
  // given, otherwise a sketch that goes when the position moves on.
  const draw = useRightClickDraw({
    boardRef,
    arrows: arrows ?? [],
    highlights: highlights ?? [],
    onArrowsChange,
    onHighlightsChange,
    resetKey: fen,
    clearOnClick,
    fixedArrows: shared?.arrows,
    fixedHighlights: shared?.highlights,
    fixedOver: shared?.over,
    pen: shared?.pen,
    drawAtOnce: shared?.drawAtOnce,
    restsOn: shared?.movesFirst ? (square) => !legal.has(square) : undefined,
    onHold: () => {
      setSelected(null)
      setDrag(null)
    },
    enabled: !noDrawing,
  })

  const chess = useMemo(() => {
    try {
      return new Chess(normalizeFen(fen))
    } catch {
      return null
    }
  }, [fen])

  // Every piece's moves, worked out when the position appears rather than
  // when a piece is pressed, so selecting one shows its moves at once.
  const legal = useMemo(() => {
    const map = new Map<string, Set<string>>()
    if (!chess) return map
    for (const m of chess.moves({ verbose: true })) {
      const set = map.get(m.from) ?? new Set<string>()
      set.add(m.to)
      map.set(m.from, set)
    }
    return map
  }, [chess])
  const targets = (selected && legal.get(selected)) || NO_TARGETS

  function tryMove(from: string, to: string, promotionPiece?: string): boolean {
    if (!chess) return false
    const candidates = chess.moves({ square: from as Square, verbose: true }).filter((m) => m.to === to)
    if (candidates.length === 0) return false
    if (candidates.some((m) => m.promotion) && !promotionPiece) {
      setPromotion({ from, to })
      return true
    }
    const next = new Chess(chess.fen())
    const move = next.move({ from, to, promotion: promotionPiece ?? 'q' })
    onMove(move.san, next.fen())
    setSelected(null)
    return true
  }

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (draw.onPointerDown(e)) return
    if (disabled || !chess) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    // Another finger, or a palm, while one has a piece: nothing at all when that one is taking it somewhere. Else it may take
    // a piece too, but where it lands isn't where the first one's goes, unless that one is only resting there (a thumb holding the iPad).
    const other = held.current && held.current.id !== e.pointerId && !e.isPrimary ? held.current : null
    if (other?.going) return
    const counts = !other || performance.now() - other.since > RESTING_AFTER
    const square = squareAtPoint(e.clientX, e.clientY, boardRef.current)
    if (!square) return
    const piece = chess.get(square as Square)
    const isOwn = piece && piece.color === chess.turn()

    if (selected && targets.has(square)) {
      if (!counts) return
      draw.drop()
      tryMove(selected, square)
      return
    }
    if (!isOwn) {
      if (counts) setSelected(null)
      return
    }

    setSelected(square)
    const code = `${piece.color}${piece.type.toUpperCase()}`
    const id = e.pointerId
    const hold = { id, since: performance.now(), going: false }
    held.current = hold
    const target = e.currentTarget
    try {
      target.setPointerCapture(id)
    } catch {
      // the pointer is already gone
    }
    const startX = e.clientX
    const startY = e.clientY
    let moved = false
    // The piece lifts the moment it's pressed and follows the pointer, the
    // way lichess's board does: nothing waits for the pointer to travel
    // first. React hears about it once; after that the piece is moved
    // directly, so the board isn't re-rendered on every pointer move.
    // Lifted at the size it sits on the board (a square less its inset).
    const size = ((boardRef.current?.clientWidth ?? 512) / 8) * 0.88
    setDrag({ code, x: startX, y: startY, from: square, size })
    // Moves can come far faster than the screen redraws (trackpads above
    // all): the latest is noted every time and the piece moved once a
    // frame, as Chess Arcade does, so the work never piles up mid-drag.
    let frame = 0
    let lastX = startX
    let lastY = startY
    const paint = () => {
      frame = 0
      if (!hold.going && Math.hypot(lastX - startX, lastY - startY) > size * 0.4) {
        hold.going = true
        // Another finger has taken a piece meanwhile: it's this one that's playing.
        if (held.current !== hold) {
          held.current = hold
          setDrag({ code, x: lastX, y: lastY, from: square, size })
        }
      }
      if (held.current === hold) placeGhost(lastX, lastY)
    }
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return
      // A finger that rested has become a pen; the piece stays put.
      if (draw.claimed()) return
      if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) >= DRAG_THRESHOLD) moved = true
      lastX = ev.clientX
      lastY = ev.clientY
      if (!frame) frame = requestAnimationFrame(paint)
    }
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return
      if (frame) cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      const mine = held.current === hold || held.current === null
      if (mine) {
        held.current = null
        setDrag(null)
      }
      // Pressed and let go in place: it's a selection, the piece drops back. (Nor is it a move once the position has changed.)
      if (!moved || draw.claimed() || ev.type === 'pointercancel' || fenNow.current !== fen || stillNow.current) return
      const to = squareAtPoint(ev.clientX, ev.clientY, boardRef.current)
      if (to && to !== square && tryMove(square, to)) return
      if (mine) setSelected(square)
    }
    // Listened for on the whole window, not just the board: the pointer
    // is followed wherever it goes, whatever the browser does with capture.
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  // The speed check (Settings → Troubleshooting) times these; nothing otherwise.
  useLayoutEffect(() => {
    if (selected) markRendered('selected')
  }, [selected])
  const lifted = Boolean(drag)
  const picked = drag?.from ?? selected
  const reportPick = useRef(onSelect)
  useEffect(() => {
    reportPick.current = onSelect
  })
  useEffect(() => {
    reportPick.current?.(picked)
  }, [picked])
  useLayoutEffect(() => {
    if (lifted) markRendered('lifted')
  }, [lifted])

  const DragPiece = drag ? pieces[drag.code] : null
  function placeGhost(x: number, y: number) {
    const el = ghostRef.current
    if (el) el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`
  }
  const promoColor = chess?.turn() ?? 'w'

  return (
    <>
      <Board
        ref={boardRef}
        fen={fen}
        orientation={orientation}
        arrows={draw.arrows}
        highlights={draw.highlights}
        lastMove={lastMove}
        glyph={glyph}
        selected={draw.from}
        hiddenSquares={drag ? [drag.from] : undefined}
        interactive={!looking}
        onPointerDown={onPointerDown}
        onContextMenu={draw.onContextMenu}
        overlay={
          // The selected piece and its moves, drawn on a layer of their own
          // that's always there: pressing a piece repaints only this, never
          // the squares and pieces beneath (dear with the textured skins).
          <>
            {shared?.overlay}
            <svg className="pointer-events-none absolute inset-0 h-full w-full will-change-transform" viewBox="0 0 8 8" aria-hidden>
              {selected && <SelectRing square={selected} orientation={orientation} />}
              {[...targets].map((sq) => (
                <MoveMark key={sq} square={sq} takes={Boolean(chess?.get(sq as Square))} orientation={orientation} />
              ))}
            </svg>
          </>
        }
      />
      {/* The lifted piece's layer is always there, hidden, so lifting a
          piece only puts the picture in it rather than building it first. */}
      <div
        ref={ghostRef}
        aria-hidden
        className={clsx('pointer-events-none fixed top-0 left-0 z-50 h-16 w-16 drop-shadow-lg will-change-transform', !drag && 'invisible')}
        style={drag ? { width: drag.size, height: drag.size, transform: `translate(${drag.x}px, ${drag.y}px) translate(-50%, -50%)` } : undefined}
      >
        {DragPiece && <DragPiece />}
      </div>
      <Modal open={Boolean(promotion)} onClose={() => setPromotion(null)} title="Promote to" variant="dialog">
        <div className="grid grid-cols-4 gap-2">
          {(['q', 'r', 'b', 'n'] as const).map((p) => {
            const Piece = pieces[`${promoColor}${p.toUpperCase()}`]
            return (
              <button
                key={p}
                onClick={() => {
                  if (promotion) tryMove(promotion.from, promotion.to, p)
                  setPromotion(null)
                }}
                className="aspect-square rounded-xl bg-surface-2 p-2 hover:bg-surface-3"
              >
                <Piece />
              </button>
            )
          })}
        </div>
      </Modal>
    </>
  )
}

const NO_TARGETS: ReadonlySet<string> = new Set()

/**
 * A picked-up piece as another board shows it (the coach's Watch board): its
 * square outlined and its legal moves dotted, as on the board it was picked on.
 */
export function PickOverlay({ fen, square, orientation }: { fen: string; square: string | null; orientation: Orientation }) {
  const chess = useMemo(() => {
    try {
      return new Chess(normalizeFen(fen))
    } catch {
      return null
    }
  }, [fen])
  if (!square || !chess) return null
  const targets = new Set(chess.moves({ square: square as Square, verbose: true }).map((m) => m.to))
  return (
    <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 8 8" aria-hidden>
      <SelectRing square={square} orientation={orientation} />
      {[...targets].map((sq) => (
        <MoveMark key={sq} square={sq} takes={Boolean(chess.get(sq as Square))} orientation={orientation} />
      ))}
    </svg>
  )
}

// Each mark has a pale edge under it (--board-select-edge) in the themes whose squares would swallow it; none in Folder.

/** Somewhere the picked piece can go: a dot, or a ring round a piece it can take. */
function MoveMark({ square, takes, orientation }: { square: string; takes: boolean; orientation: Orientation }) {
  const c = squareToCell(square, orientation)
  const at = { cx: c.x + 0.5, cy: c.y + 0.5 }
  return takes ? (
    <>
      <circle {...at} r={0.405} fill="none" stroke="var(--board-select-edge)" strokeWidth={0.13} />
      <circle {...at} r={0.405} fill="none" stroke="var(--board-select)" strokeWidth={0.07} />
    </>
  ) : (
    <>
      <circle {...at} r={0.1775} fill="none" stroke="var(--board-select-edge)" strokeWidth={0.035} />
      <circle {...at} r={0.16} fill="var(--board-select)" />
    </>
  )
}

/** The pressed piece's square, outlined the way a selected square always was. */
function SelectRing({ square, orientation }: { square: string; orientation: Orientation }) {
  const c = squareToCell(square, orientation)
  const box = { x: c.x + 0.04, y: c.y + 0.04, width: 0.92, height: 0.92, fill: 'none' }
  return (
    <>
      <rect {...box} stroke="var(--board-select-edge)" strokeWidth={0.14} />
      <rect {...box} stroke="var(--board-select)" strokeWidth={0.08} />
    </>
  )
}
