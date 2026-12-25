import { useNavigate } from 'react-router-dom'
import clsx from 'clsx'
import type { Puzzle } from '../../types/domain'
import { encodeSolve, shareOf } from '../../lib/shareSolve'
import { Share } from './Icons'
import { useVisuals } from '../../state/PieceSetContext'

/**
 * Student link: opens the Watch view for this position (as it's shown, at a
 * level if one is picked), with a link to send a student who has no account.
 * The student's moves come up there live. A new link (and room) each time.
 */
export function StudentLinkButton({ puzzle, iconOnPhone, className }: { puzzle: Puzzle; /** Just the icon on a phone, for a full top bar. */ iconOnPhone?: boolean; className?: string }) {
  const navigate = useNavigate()
  // The student's board looks like the coach's: skin, board colours and pieces (an imported set can't travel; it falls back).
  const { skin, boardTheme, customBoard, pieceSetId } = useVisuals()
  return (
    <button
      type="button"
      aria-label="Student link"
      title="A link for a student to solve this on their own, no account; you watch their moves live"
      onClick={() => navigate(`/watch/${encodeSolve(shareOf(puzzle, { skin, board: boardTheme, custom: customBoard, pieces: pieceSetId }))}`)}
      className={clsx('inline-flex h-9 items-center gap-1.5 rounded-xl px-2 text-[13px] font-semibold text-ink-3 transition hover:bg-surface-2 hover:text-ink active:scale-95', className)}
    >
      <Share size={16} />
      <span className={clsx(iconOnPhone && 'hidden sm:inline')}>Student link</span>
    </button>
  )
}
