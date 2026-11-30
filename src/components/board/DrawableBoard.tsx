import { useEffect, useRef } from 'react'
import type { BoardArrow, BoardHighlight } from '../../types/domain'
import { Board, type BoardProps } from './Board'
import { useRightClickDraw } from './useRightClickDraw'

interface DrawableBoardProps extends Omit<BoardProps, 'ref' | 'arrows' | 'highlights'> {
  arrows: BoardArrow[]
  highlights: BoardHighlight[]
  onArrowsChange: (arrows: BoardArrow[]) => void
  onHighlightsChange: (highlights: BoardHighlight[]) => void
  /** A finger is drawing: a swipe around the board should hold off. */
  onDrawingChange?: (drawing: boolean) => void
  /** Shown under the drawing, never changed or wiped by it (a puzzle's prepared arrows, a move's own). */
  fixedArrows?: BoardArrow[]
  fixedHighlights?: BoardHighlight[]
  /** What a click or tap wipes; 'drawn' unless told otherwise (see useRightClickDraw). */
  clearOnClick?: 'all' | 'drawn' | false
}

/** A read-only board that still takes arrows and highlights: right-drag on a mouse, rest-and-drag on touch. */
export function DrawableBoard({
  arrows,
  highlights,
  onArrowsChange,
  onHighlightsChange,
  onDrawingChange,
  onPointerDown,
  fixedArrows,
  fixedHighlights,
  clearOnClick = 'drawn',
  ...rest
}: DrawableBoardProps) {
  const boardRef = useRef<HTMLDivElement>(null)
  // A lesson is taught from these boards: a click or a tap takes off what was
  // drawn here, never the marks prepared in the editor.
  const draw = useRightClickDraw({ boardRef, arrows, highlights, onArrowsChange, onHighlightsChange, resetKey: rest.fen, clearOnClick, fixedArrows, fixedHighlights })
  const drawing = draw.drawing
  const report = useRef(onDrawingChange)
  useEffect(() => {
    report.current = onDrawingChange
  })
  useEffect(() => report.current?.(drawing), [drawing])
  return (
    <Board
      ref={boardRef}
      {...rest}
      arrows={draw.arrows}
      highlights={draw.highlights}
      selected={draw.from ?? rest.selected}
      onPointerDown={(e) => {
        if (!draw.onPointerDown(e)) onPointerDown?.(e)
      }}
      onContextMenu={draw.onContextMenu}
    />
  )
}
