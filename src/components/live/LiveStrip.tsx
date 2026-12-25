import { useLayoutEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { live } from '../../lib/live'
import { showLevelOf } from '../../lib/live/positions'
import { andHold } from '../../lib/holdTaps'
import { useLiveInfo } from '../../hooks/useLive'
import { Button } from '../ui/Button'
import { LiveLight } from './LiveLight'

/** Over to the shared board, from anywhere in the app. */
export function useToBoard() {
  const navigate = useNavigate()
  return () => {
    const at = live.info()?.at
    live.justMe(false)
    if (at) showLevelOf(at.key)
    navigate(at?.href ?? '/live')
  }
}

/**
 * A live lesson goes on while the coach is elsewhere in the app: this strip
 * stays across the top of every other screen, with the way back. The bars that
 * stick to the top there go below it (index.css).
 */
export function LiveStrip() {
  const info = useLiveInfo()
  const { pathname } = useLocation()
  const toBoard = useToBoard()
  // Coach view and the board by itself have it all in their own top bar.
  const shown = info !== null && !pathname.endsWith('/coach') && pathname !== '/live'
  useLayoutEffect(() => {
    if (!shown) return
    const root = document.documentElement
    root.setAttribute('data-live-strip', '')
    return () => root.removeAttribute('data-live-strip')
  }, [shown])
  if (!shown || !info) return null
  const elsewhere = info.phase === 'elsewhere'
  return (
    <div className="live-strip sticky top-0 z-[45] flex items-center gap-2 bg-ink px-3 text-bg print:hidden">
      <LiveLight className="flex-1" />
      {info.at && !elsewhere && <span className="hidden shrink-0 text-[13px] opacity-80 sm:block">{info.at.name}</span>}
      {elsewhere ? (
        <>
          <Button size="sm" onClick={andHold(live.takeOver)}>
            Take over
          </Button>
          <Button size="sm" onClick={andHold(live.dismiss)}>
            Hide
          </Button>
        </>
      ) : (
        <Button size="sm" onClick={andHold(toBoard)}>
          Back to the board
        </Button>
      )}
    </div>
  )
}
