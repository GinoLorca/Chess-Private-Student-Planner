import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { LessonBundle } from '../lib/data'
import { live } from '../lib/live'
import { findPosition } from '../lib/live/positions'
import { playArrival } from '../analysis/sound'
import { useLiveInfo } from '../hooks/useLive'
import { useWakeLock } from '../hooks/useWakeLock'
import { useVisuals } from '../state/PieceSetContext'
import { LiveStrip } from '../components/live/LiveStrip'

/**
 * Mounted once, signed in: what a live lesson needs whatever screen the coach
 * is on. The screen stays awake while something is going on, the student's
 * board follows the coach's theme, every screen is loaded beforehand (a new
 * version of the app may take this one's files away, see lib/updates.ts), and
 * the strip across the top leads back to the board.
 */
export function LiveKeeper({ loadScreens }: { loadScreens: () => void }) {
  const info = useLiveInfo()
  const on = info !== null
  useWakeLock(Boolean(info?.awake))
  useEffect(() => {
    if (on) loadScreens()
  }, [on, loadScreens])

  // Not before the coach's own settings are in: the student would see the default look go by.
  const { settings, skin, boardTheme, customBoard, pieceSetId } = useVisuals()
  const known = settings !== null
  useEffect(() => {
    if (known) live.look({ skin, board: boardTheme, custom: customBoard, pieces: pieceSetId })
  }, [known, skin, boardTheme, customBoard, pieceSetId])

  useFindPosition(info && !info.at ? info.room : null, info?.boardId ?? '')
  useArrivals(on && info?.phase !== 'elsewhere')
  return <LiveStrip />
}

/** Heard as well as seen: the student is here, or has dropped out. (Looking at another app for a moment isn't leaving.) */
function useArrivals(on: boolean) {
  useEffect(() => {
    if (!on) return
    let was = live.view()?.student
    return live.subscribe(() => {
      const now = live.view()?.student
      if (now === undefined || now === was) return
      if (now === 'here' && was !== 'away') playArrival(true)
      else if (now === 'lost') playArrival(false)
      was = now
    })
  }, [on])
}

/** The board came from another of the coach's devices: which position it is, from the lessons on this one. */
function useFindPosition(room: string | null, boardId: string) {
  const qc = useQueryClient()
  useEffect(() => {
    if (!room) return
    const look = () => {
      const lessons = qc.getQueriesData<LessonBundle>({ queryKey: ['lesson'] }).flatMap(([, lesson]) => lesson ?? [])
      const found = findPosition(room, boardId, lessons)
      if (found) live.place(found)
      return found !== null
    }
    if (look()) return
    // Again whenever more lessons are in.
    let timer = 0
    const stop = qc.getQueryCache().subscribe((event) => {
      if (event.query.queryKey[0] !== 'lesson' || (event.type !== 'added' && event.type !== 'updated')) return
      window.clearTimeout(timer)
      timer = window.setTimeout(look, 500)
    })
    return () => {
      window.clearTimeout(timer)
      stop()
    }
  }, [qc, room, boardId])
}
