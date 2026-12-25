import { useEffect, useState } from 'react'
import { live } from '../../lib/live'
import { namesOf } from '../../lib/live/names'
import { liveLink } from '../../lib/live/room'
import { hereSoFar } from '../../lib/live/coachWords'
import { copyText } from '../../lib/links'
import { andHold, holdTaps } from '../../lib/holdTaps'
import { useLiveInfo, useLiveView } from '../../hooks/useLive'
import { Button } from '../ui/Button'
import { Check, Copy, Share } from '../ui/Icons'
import { Modal } from '../ui/Modal'
import { LiveLight } from './LiveLight'

/**
 * The student's link, to paste into the Zoom chat. It closes by itself when
 * they arrive; a group's stays while they come in, one after the other.
 */
export function LinkSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const info = useLiveInfo()
  return (
    <Modal open={open && info !== null} onClose={onClose} title={info ? (info.group ? 'Your group is live' : `${namesOf(info).Who}’s board is live`) : ''}>
      <LinkBody onClose={onClose} />
    </Modal>
  )
}

function LinkBody({ onClose }: { onClose: () => void }) {
  const info = useLiveInfo()
  const view = useLiveView()
  const here = view?.student === 'here' && info?.phase === 'live'
  const [wasHere] = useState(here)
  const group = info?.group === true
  const [copied, setCopied] = useState<'no' | 'yes' | 'failed'>('no')
  useEffect(() => {
    if (!here || wasHere || group) return
    onClose()
    // Under the sheet is the button that plays the answer's next move.
    holdTaps()
  }, [here, wasHere, group, onClose])
  if (!info) return null
  const { who: name } = namesOf(info)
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
      {group ? (
        <>
          <WhoIsIn />
          <Button variant={copied === 'yes' ? 'primary' : 'secondary'} size="lg" block onClick={andHold(onClose)}>
            To the board
          </Button>
          <ul className="list-disc space-y-1 pl-5 text-[14px] text-ink-2">
            <li>Come straight back here after pasting it.</li>
            <li>Don’t share your screen in Zoom: this page shows the answer and what everyone plays, and they have the board already.</li>
            <li>It’s the same link for every group lesson. Someone late, or not in the list? Copy it and paste it again.</li>
          </ul>
        </>
      ) : (
        <>
          <ul className="list-disc space-y-1 pl-5 text-[14px] text-ink-2">
            <li>Come straight back here after pasting it.</li>
            <li>Don’t share your screen in Zoom: this page shows the answer, and {name} has the board already.</li>
            <li>{name}’s link is the same every lesson. If {name} has the page open but isn’t here, they tap it again.</li>
          </ul>
          <LiveLight className="pt-1 text-ink" />
        </>
      )}
    </div>
  )
}

/** The names as they come in; until then, or when something's wrong, what the light says. */
function WhoIsIn() {
  const view = useLiveView()
  const names = view?.group && view.phase === 'live' && view.joined ? hereSoFar(view.group) : null
  // (The same height from the start: the button under it stays put as the first ones come in.)
  return <div className="flex min-h-10 items-center">{names ? <p className="text-[15px] font-semibold text-ink">{names}</p> : <LiveLight className="text-ink" />}</div>
}
