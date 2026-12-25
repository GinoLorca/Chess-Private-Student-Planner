import { useState } from 'react'

/**
 * A finger draws at once on the shared board, with no resting first: until it's
 * turned off, or another position is up (a drag is a move again then).
 */
export function useDrawMode(boardId: string | undefined): [on: boolean, toggle: () => void] {
  const [drawingOn, setDrawingOn] = useState<string | null>(null)
  // Off for good with another position: coming back to this one doesn't bring it back on.
  if (drawingOn !== null && drawingOn !== boardId) setDrawingOn(null)
  const on = boardId !== undefined && drawingOn === boardId
  return [on, () => setDrawingOn(on ? null : (boardId ?? null))]
}
