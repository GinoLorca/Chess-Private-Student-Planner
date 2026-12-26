import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { live } from '../../lib/live'
import { inviteNow } from '../../lib/live/invite'
import { namesOf } from '../../lib/live/names'
import { liveLink } from '../../lib/live/room'
import { hereSoFar } from '../../lib/live/coachWords'
import type { LiveInfo } from '../../lib/live/session'
import { copyText } from '../../lib/links'
import { andHold, holdTaps } from '../../lib/holdTaps'
import { meetingOf } from '../../lib/zoomLink'
import { useLiveInfo, useLiveView } from '../../hooks/useLive'
import { useZoomLink } from '../../hooks/useZoomLink'
import { Button, LinkButton } from '../ui/Button'
import { Check, Copy, Share, Video } from '../ui/Icons'
import { Modal } from '../ui/Modal'
import { LiveLight } from './LiveLight'

/**
 * What comes first in a live lesson: the coach's way into the Zoom call, and
 * the student's link. It closes by itself when they arrive; a group's stays
 * while they come in, one after the other.
 */
export function LinkSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const info = useLiveInfo()
  return (
    <Modal open={open && info !== null} onClose={onClose} title={info ? (info.group ? 'Your group is live' : `${namesOf(info).Who}’s board is live`) : ''}>
      <LinkBody onClose={onClose} />
    </Modal>
  )
}

/** The lesson the coach has gone to Zoom for, by when it began. Kept here: the sheet comes and goes. */
let wentFor = 0

function LinkBody({ onClose }: { onClose: () => void }) {
  const info = useLiveInfo()
  const view = useLiveView()
  // (Whether there's one is settled as the sheet opens: nothing moves under a finger. Which one it is may still change.)
  const saved = useZoomLink()
  const [first] = useState(saved)
  const zoom = first && (saved ?? first)
  const startedAt = info?.startedAt
  const [went, setWent] = useState(() => wentFor === startedAt)
  const here = view?.student === 'here' && info?.phase === 'live'
  const [wasHere] = useState(here)
  const group = info?.group === true
  useEffect(() => {
    // (A student who was there first: Open Zoom is still to be pressed.)
    if (!here || wasHere || group || (zoom && !went)) return
    onClose()
    // Under the sheet is the button that plays the answer's next move.
    holdTaps()
  }, [here, wasHere, group, zoom, went, onClose])
  if (!info) return null
  const { who: name } = namesOf(info)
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
  if (zoom) {
    const onWent = () => {
      wentFor = info.startedAt
      setWent(true)
    }
    return <WithZoom info={info} zoom={zoom} here={here} went={went} onWent={onWent} onClose={onClose} />
  }
  return <JustTheLink info={info} onClose={onClose} />
}

/**
 * With a Zoom link saved. The one green button is what comes next: into Zoom, and from there to the board. The links
 * further down are for whoever is missing; everyone else has theirs from their parents (LessonLink).
 */
interface WithZoomProps {
  info: LiveInfo
  zoom: string
  here: boolean
  went: boolean
  onWent: () => void
  onClose: () => void
}
function WithZoom({ info, zoom, here, went, onWent, onClose }: WithZoomProps) {
  const [copied, setCopied] = useState<'chat' | 'parent' | 'failed' | null>(null)
  const { group } = info
  const { who } = namesOf(info)
  const copy = async (what: 'chat' | 'parent', text: string) => {
    const done = await copyText(text)
    setCopied(done ? what : 'failed')
    // Whoever pastes it in Zoom's chat has gone there. (With the student at the board the sheet would close at once, and "Copied" couldn't be read.)
    if (done && what === 'chat' && !here) onWent()
  }
  const there = went || copied === 'chat'
  const link = liveLink(info.room)
  const text = inviteNow(link)
  return (
    <div className="space-y-3">
      <LinkButton href={zoom} target="_blank" rel="noopener noreferrer" variant={there ? 'secondary' : 'primary'} size="lg" block icon={<Video size={20} />} onClick={onWent}>
        Open Zoom
      </LinkButton>
      <p className="px-1 text-[13px] text-ink-2">
        Meeting {meetingOf(zoom)}, {group ? 'the children’s' : `${who}’s`} too
      </p>
      {group ? <WhoIsIn /> : <LiveLight className="min-h-10 text-ink" />}
      <Button variant={there ? 'primary' : 'secondary'} size="lg" block onClick={andHold(onClose)}>
        To the board
      </Button>
      <h3 className="pt-2 text-[15px] font-bold text-ink">{group ? 'Someone' : who} has no board?</h3>
      <p className="!mt-1 text-[14px] text-ink-2">
        Say in Zoom: “Go back to the chess page.”{group && ' A name shows up here once that child is on it.'}
      </p>
      <Button
        variant={copied === 'chat' ? 'soft' : 'secondary'}
        size="lg"
        block
        icon={copied === 'chat' ? <Check size={18} /> : <Copy size={18} />}
        onClick={() => void copy('chat', liveLink(info.room, true))}
      >
        {copied === 'chat' ? 'Copied: paste it in the Zoom chat' : 'Copy the link for the Zoom chat'}
      </Button>
      {typeof navigator.share === 'function' && (
        <Button size="lg" block icon={<Share size={18} />} onClick={() => navigator.share({ text }).catch(() => undefined)}>
          Send it to a parent
        </Button>
      )}
      <Button variant={copied === 'parent' ? 'soft' : 'secondary'} size="lg" block icon={copied === 'parent' ? <Check size={18} /> : <Copy size={18} />} onClick={() => void copy('parent', text)}>
        {copied === 'parent' ? 'Copied: paste it in your message' : 'Copy it for a parent'}
      </Button>
      {copied === 'failed' && <p className="text-[14px] text-warn">{NOT_COPIED}</p>}
      <TheLink link={link} />
      <p className="text-[14px] text-ink-2">
        Don’t share your screen in Zoom: this page shows the answer{group ? ' and everyone’s moves' : `, and ${who} has the board already`}.
      </p>
    </div>
  )
}

const NOT_COPIED = 'It couldn’t be copied here. Press and hold the link below to copy it.'
const TheLink = ({ link }: { link: string }) => <p className="rounded-xl bg-surface-2 px-3 py-2 font-mono text-[12px] leading-snug break-all text-ink-2 select-all">{link}</p>

/** Without one: the student's link, for the Zoom chat. */
function JustTheLink({ info, onClose }: { info: LiveInfo; onClose: () => void }) {
  const [copied, setCopied] = useState<'no' | 'yes' | 'failed'>('no')
  const { group } = info
  const { who: name } = namesOf(info)
  const link = liveLink(info.room)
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
      <TheLink link={link} />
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
      <Link to="/settings" className="block text-[14px] font-semibold text-accent-strong underline-offset-2 hover:underline">
        Save your Zoom link in Settings, and one link takes {group ? 'everyone' : name} to Zoom and to the board ›
      </Link>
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
