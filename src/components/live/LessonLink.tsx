import { useEffect, useState } from 'react'
import { copyText } from '../../lib/links'
import { inviteFor } from '../../lib/live/invite'
import { firstName } from '../../lib/live/names'
import { knownRoom, liveLink, roomFor } from '../../lib/live/room'
import { GROUP, type LiveStudent } from '../../lib/live/session'
import { useAuth } from '../../auth/AuthProvider'
import { useZoomLink } from '../../hooks/useZoomLink'
import { Button } from '../ui/Button'
import { Check, Copy, LinkIcon, Share } from '../ui/Icons'
import { Modal } from '../ui/Modal'

/**
 * For the parents, days before the lesson: the link in a message that says what to do with it. Only with a Zoom link
 * saved: without one the link is the board's alone, and is handed over in the lesson itself (LinkSheet).
 */
export function LessonLinkButton({ student }: { /** GROUP for a group. */ student: LiveStudent }) {
  const zoom = useZoomLink()
  const [open, setOpen] = useState(false)
  if (!zoom) return null
  const group = student.id === GROUP.id
  return (
    <>
      <Button variant="ghost" size="sm" icon={<LinkIcon size={16} />} onClick={() => setOpen(true)}>
        {group ? 'Group link' : 'Lesson link'}
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title={group ? 'The group’s lesson link' : `${firstName(student.name)}’s lesson link`}>
        <Invite student={student} />
      </Modal>
    </>
  )
}

function Invite({ student }: { student: LiveStudent }) {
  const { session } = useAuth()
  const coach = session?.user.id ?? ''
  const [room, setRoom] = useState(() => knownRoom(coach, student.id))
  useEffect(() => {
    if (coach) void roomFor(coach, student.id).then(setRoom)
  }, [coach, student.id])
  const [copied, setCopied] = useState<'no' | 'yes' | 'failed'>('no')
  if (!room) return null
  const group = student.id === GROUP.id
  const text = inviteFor(group ? null : firstName(student.name), liveLink(room))
  const share = typeof navigator.share === 'function'
  return (
    <div className="space-y-3">
      {/* (On a small phone, or one on its side, it scrolls in its box: the button is there without looking for it.) */}
      <p className="max-h-[45svh] overflow-y-auto rounded-xl bg-surface-2 px-3.5 py-3 text-[14px] leading-relaxed break-words whitespace-pre-line text-ink select-text">{text}</p>
      {share && (
        <Button variant="primary" size="lg" block icon={<Share size={18} />} onClick={() => navigator.share({ text }).catch(() => undefined)}>
          Send it
        </Button>
      )}
      <Button
        variant={copied === 'yes' ? 'soft' : share ? 'secondary' : 'primary'}
        size="lg"
        block
        icon={copied === 'yes' ? <Check size={18} /> : <Copy size={18} />}
        onClick={async () => setCopied((await copyText(text)) ? 'yes' : 'failed')}
      >
        {copied === 'yes' ? 'Copied: paste it in your message' : 'Copy it'}
      </Button>
      {copied === 'failed' && <p className="text-[14px] text-warn">It couldn’t be copied here. Press and hold the text above to copy it.</p>}
      <p className="text-[14px] text-ink-2">It’s the same link every time. You don’t have to be live to send it.</p>
      {/* (Two pages waiting with the same name go in at the same moment, as one child on two screens: neither can ask.) */}
      {group && <p className="text-[14px] text-ink-2">Two children with the same first name? Ask one family to type a letter with it, like “Mia B.”</p>}
    </div>
  )
}
