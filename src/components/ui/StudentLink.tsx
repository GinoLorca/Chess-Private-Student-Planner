import { useNavigate } from 'react-router-dom'
import clsx from 'clsx'
import type { Puzzle } from '../../types/domain'
import { encodeSolve, shareOf } from '../../lib/shareSolve'
import { Target } from './Icons'

/**
 * Student link: opens the Watch view for this position (as it's shown, at a
 * level if one is picked), with a link to send a student who has no account.
 * The student's moves come up there live. A new link (and room) each time.
 */
export function StudentLinkButton({ puzzle, className }: { puzzle: Puzzle; className?: string }) {
  const navigate = useNavigate()
  return (
    <button
      type="button"
      title="A link for a student to solve this on their own, no account; you watch their moves live"
      onClick={() => navigate(`/watch/${encodeSolve(shareOf(puzzle))}`)}
      className={clsx('inline-flex h-9 items-center gap-1.5 rounded-xl px-2 text-[13px] font-semibold text-ink-3 transition hover:bg-surface-2 hover:text-ink active:scale-95', className)}
    >
      <Target size={16} />
      <span>Student link</span>
    </button>
  )
}
