import { useEffect, useState } from 'react'
import { live } from '../../lib/live'
import { liveLink } from '../../lib/live/room'
import { copyText } from '../../lib/links'
import { holdTaps } from '../../lib/holdTaps'
import { useLiveInfo, useLiveView } from '../../hooks/useLive'
import { Button } from '../ui/Button'
import { Check, Copy, Share } from '../ui/Icons'
import { Modal } from '../ui/Modal'
import { LiveLight, firstName } from './LiveLight'

/** The student's link, to paste into the Zoom chat. It closes by itself when they arrive. */
export function LinkSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const info = useLiveInfo()
  return (
    <Modal open={open && info !== null} onClose={onClose} title={info ? `${firstName(info.student.name)}’s board is live` : ''}>
      <LinkBody onClose={onClose} />
    </Modal>
  )
}

function LinkBody({ onClose }: { onClose: () => void }) {
  const info = useLiveInfo()
  const here = useLiveView()?.student === 'here' && info?.phase === 'live'
  const [wasHere] = useState(here)
  const [copied, setCopied] = useState<'no' | 'yes' | 'failed'>('no')
  useEffect(() => {
    if (!here || wasHere) return
    onClose()
    // Under the sheet is the button that plays the answer's next move.
    holdTaps()
  }, [here, wasHere, onClose])
  if (!info) return null
  const name = firstName(info.student.name)
  const link = liveLink(info.room)
  if (info.phase === 'elsewhere') {
    return (
      <div className="space-y-3 text-[15px] text-ink-2">
        <p>Another of your devices is running {name}’s board. Take it over to run it from here: {name} keeps the same link and the same board.</p>
        <Button variant="primary" size="lg" block onClick={live.takeOver}>
          Take over
        </Button>
      </div>
    )
  }
  return (
    <div className="space-y-3">
      <Button
        variant={copied === 'yes' ? 'soft' : 'primary'}
        size="lg"
        block
        icon={copied === 'yes' ? <Check size={18} /> : <Copy size={18} />}
        onClick={async () => setCopied((await copyText(link)) ? 'yes' : 'failed')}
      >
        {copied === 'yes' ? 'Copied: paste it in the Zoom chat' : `Copy ${name}’s link`}
      </Button>
      {typeof navigator.share === 'function' && (
        <Button size="lg" block icon={<Share size={18} />} onClick={() => navigator.share({ url: link }).catch(() => undefined)}>
          Share it another way
        </Button>
      )}
      <p className="rounded-xl bg-surface-2 px-3 py-2 font-mono text-[12px] leading-snug break-all text-ink-2 select-all">{link}</p>
      {copied === 'failed' && <p className="text-[14px] text-warn">It couldn’t be copied here. Press and hold the link above to copy it.</p>}
      <ul className="list-disc space-y-1 pl-5 text-[14px] text-ink-2">
        <li>Come straight back here after pasting it.</li>
        <li>Don’t share your screen in Zoom: this page shows the answer, and {name} has the board already.</li>
        <li>{name}’s link is the same every lesson.</li>
      </ul>
      <LiveLight className="pt-1 text-ink" />
    </div>
  )
}
