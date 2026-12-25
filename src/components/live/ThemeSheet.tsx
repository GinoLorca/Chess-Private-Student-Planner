import { useLiveInfo } from '../../hooks/useLive'
import { Modal } from '../ui/Modal'
import { ThemeGrid } from '../ui/ThemeGrid'
import { firstName } from '../../lib/live/names'

/** The theme, in the middle of a lesson: on both screens at once, and the app's from then on. */
export function ThemeSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const info = useLiveInfo()
  return (
    <Modal open={open} onClose={onClose} title="Theme">
      {info && <p className="-mt-2 mb-3 text-[14px] text-ink-2">It changes on {info.group ? 'everyone' : firstName(info.student.name)}’s screen too.</p>}
      <ThemeGrid />
    </Modal>
  )
}
