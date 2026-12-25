import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { live } from '../lib/live'
import { useLiveInfo, useLiveView } from '../hooks/useLive'
import { useDrawMode } from '../hooks/useDrawMode'
import { useFlipOf } from '../hooks/useFlip'
import { useClicker } from '../hooks/useClicker'
import { LinkSheet } from '../components/live/LinkSheet'
import { firstName } from '../components/live/LiveLight'
import { LiveRow } from '../components/live/LiveRow'
import { SharedBoard } from '../components/live/SharedBoard'
import { SharedCard } from '../components/live/SharedCard'
import { IconButton } from '../components/ui/Button'
import { Close } from '../components/ui/Icons'

/**
 * The shared board by itself: for a live lesson taken over from another
 * device, when this one doesn't have the position that's up (or it has gone
 * from its lesson). Anything else goes on in Coach view.
 */
export function LivePage() {
  const navigate = useNavigate()
  const info = useLiveInfo()
  const view = useLiveView()
  const [link, setLink] = useState(false)
  const board = view?.board
  const [flipped, flip] = useFlipOf(board?.id ?? '')
  const [drawing, toggleDrawing] = useDrawMode(board?.id)
  useClicker({
    next: () => board && live.step(board.at + 1),
    prev: () => board && live.step(board.at - 1),
    exit: () => navigate('/'),
  })
  if (!info || !board) return <Navigate to="/" replace />
  // As in Coach view: the side that moves first is at the bottom, and stays there.
  const facing = (board.start.split(' ')[1] === 'b') !== flipped ? 'black' : 'white'
  return (
    // (No zooming with two fingers: the board can't be pinched, so a page zoomed in beside it couldn't be put back.)
    <div className="flex min-h-svh touch-pan-y flex-col">
      <header className="page-header pt-safe sticky top-0 z-30 border-b border-line bg-bg/85 backdrop-blur-md">
        <div className="mx-auto flex h-12 max-w-7xl items-center gap-2 px-2">
          <IconButton label="Exit" onClick={() => navigate('/')}>
            <Close />
          </IconButton>
          <LiveRow onLink={() => setLink(true)} className="flex min-w-0 flex-1" />
        </div>
      </header>
      <main className="mx-auto grid w-full max-w-7xl flex-1 grid-cols-1 content-start gap-4 px-4 pt-4 pb-10 lg:grid-cols-[minmax(0,1.25fr)_minmax(320px,0.75fr)] lg:items-start">
        <div className="mx-auto w-full max-w-[min(736px,calc(100svh-120px))] min-w-0">
          <SharedBoard board={board} who="coach" orientation={facing} onPlay={live.play} onMarks={live.marks} picked={view.studentPick} drawAtOnce={drawing} className="shadow-float" />
        </div>
        <div>
          <SharedCard drawing={drawing} onDraw={toggleDrawing} />
          <div className="wall-plate mt-3 flex flex-wrap items-center gap-x-4 px-1 text-[14px] text-on-bg-2">
            {info.at ? (
              <Link to={info.at.href} className="py-2 font-semibold text-on-bg">
                Open {info.at.name}
              </Link>
            ) : (
              <span className="py-2">This position isn’t on this device: here’s {firstName(info.student.name)}’s board by itself.</span>
            )}
            <button type="button" onClick={flip} className="py-2 font-semibold text-on-bg">
              Flip my board
            </button>
          </div>
        </div>
      </main>
      <LinkSheet open={link} onClose={() => setLink(false)} />
    </div>
  )
}
