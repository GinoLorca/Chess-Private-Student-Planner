import { useState, type FormEvent } from 'react'
import clsx from 'clsx'
import { hasPasscode, meetingOf, readZoomLink, ZOOM_PROBLEMS } from '../../lib/zoomLink'
import { useSaveZoomLink, useZoomLink } from '../../hooks/useZoomLink'
import { Button, LinkButton } from '../ui/Button'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { Video } from '../ui/Icons'
import { Card } from '../ui/Page'

const NOT_SAVED = 'That didn’t save. Check your connection and try again.'

/** Settings → Zoom: the coach's own Zoom link, once for every lesson and every device. */
export function ZoomCard() {
  const link = useZoomLink()
  const save = useSaveZoomLink()
  const [changing, setChanging] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [failed, setFailed] = useState(false)
  if (!link || changing) return <ZoomForm save={save} onDone={() => setChanging(false)} onCancel={link ? () => setChanging(false) : null} />
  return (
    <Card className="mb-8 p-4">
      <p className="text-[17px] font-bold break-words text-ink">Meeting {meetingOf(link)}</p>
      <p className="mt-0.5 text-[14px] text-ink-2">
        {hasPasscode(link)
          ? 'Passcode included. Used for all your lessons.'
          : 'No passcode in this link. If Zoom asks the children for one, paste the whole invitation. If that doesn’t help, turn on “Embed passcode in invite link” in Zoom’s settings on the web, and copy the invitation again.'}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <LinkButton href={link} target="_blank" rel="noopener noreferrer" variant="primary" icon={<Video size={18} />}>
          Open Zoom
        </LinkButton>
        {/* (All three beside each other on a phone.) */}
        <Button
          className="!px-3"
          onClick={() => {
            setFailed(false)
            setChanging(true)
          }}
        >
          Change
        </Button>
        <Button variant="ghost" className="!px-3" onClick={() => setRemoving(true)}>
          Remove
        </Button>
      </div>
      {failed && (
        <p role="alert" className="mt-3 text-[14px] font-semibold text-warn">
          {NOT_SAVED}
        </p>
      )}
      <ul className="mt-4 list-disc space-y-1.5 pl-5 text-[14px] leading-relaxed text-ink-2">
        <li>Press Open Zoom once on each device you teach from. You should come in as the host. If Zoom says to wait for the host, sign in to Zoom there.</li>
        <li>For the parents: open a student’s folder and press Lesson link, or Teach and then Group link. There’s a message ready to send.</li>
        <li>Another meeting for an event? Change it here. The parents’ link stays the same.</li>
        <li>Leave Zoom’s waiting room on, and let in only people you know: everyone who ever had one of your links can knock, also after you change the meeting.</li>
      </ul>
      <ConfirmDialog
        open={removing}
        title="Remove your Zoom link?"
        body="Without it the lesson links only open the board."
        confirmLabel="Remove"
        onConfirm={async () => {
          setFailed(false)
          setFailed(!(await save(null)))
        }}
        onClose={() => setRemoving(false)}
      />
    </Card>
  )
}

function ZoomForm({ save, onDone, onCancel }: { save: (link: string) => Promise<boolean>; onDone: () => void; onCancel: (() => void) | null }) {
  const [pasted, setPasted] = useState('')
  const [busy, setBusy] = useState(false)
  const [wrong, setWrong] = useState<string | null>(null)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const read = readZoomLink(pasted)
    if ('problem' in read) return setWrong(ZOOM_PROBLEMS[read.problem])
    setBusy(true)
    const saved = await save(read.link)
    setBusy(false)
    if (saved) onDone()
    else setWrong(NOT_SAVED)
  }
  return (
    <Card className="mb-8 p-4">
      <form onSubmit={submit}>
        {!onCancel && (
          <p className="mb-3 text-[14px] leading-relaxed text-ink-2">
            Save your Zoom link once. Then one link takes a child to Zoom and to the board, and Go live gives you an Open Zoom button.
          </p>
        )}
        <label className="block">
          <span className="mb-1 block text-[13px] font-medium text-ink-2">Your Zoom link, or the whole invitation</span>
          <textarea
            value={pasted}
            onChange={(e) => {
              setPasted(e.target.value)
              setWrong(null)
            }}
            rows={3}
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            aria-describedby="zoom-link-hint"
            className="block w-full rounded-xl border border-line-strong bg-surface-2 px-3.5 py-2.5 text-[16px] leading-snug break-all text-ink outline-none focus:border-accent"
          />
        </label>
        <p id="zoom-link-hint" role={wrong ? 'alert' : undefined} className={clsx('mt-2 text-[14px]', wrong ? 'font-semibold text-warn' : 'text-ink-2')}>
          {wrong ??
            'Take a meeting that stays: a weekly one, or your personal room if it’s only for lessons. In Zoom, copy its invitation and paste all of it here. (One from “New meeting” is gone when you end it.)'}
        </p>
        <div className="mt-3 flex gap-2">
          <Button type="submit" variant="primary" disabled={busy || !pasted.trim()}>
            {busy ? 'Saving…' : 'Save'}
          </Button>
          {onCancel && (
            <Button type="button" variant="ghost" onClick={onCancel}>
              Cancel
            </Button>
          )}
        </div>
      </form>
    </Card>
  )
}
