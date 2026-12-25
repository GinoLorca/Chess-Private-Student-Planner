import { useEffect, useState } from 'react'
import clsx from 'clsx'
import type { Student } from '../../types/domain'
import { live } from '../../lib/live'
import { firstName, namesOf } from '../../lib/live/names'
import { knownRoom, roomFor } from '../../lib/live/room'
import { GROUP, type LivePosition, type LiveStudent } from '../../lib/live/session'
import { andHold } from '../../lib/holdTaps'
import { isTeach } from '../../lib/teach'
import { useStudents } from '../../lib/queries'
import { useAuth } from '../../auth/AuthProvider'
import { useLiveInfo, useLiveView } from '../../hooks/useLive'
import { ActionSheet } from '../ui/ActionSheet'
import { Button } from '../ui/Button'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { LiveLight } from './LiveLight'

/** Starts a live lesson with this folder's student on the position that's up; from a Teach folder it asks who with: a group, or one of the students. */
export function GoLiveButton({ student, position, onLive }: { student: Student; position: () => LivePosition; onLive: () => void }) {
  const { session } = useAuth()
  const coach = session?.user.id ?? ''
  const info = useLiveInfo()
  const view = useLiveView()
  const { data: students = [] } = useStudents()
  const [asking, setAsking] = useState<'who' | 'sure' | null>(null)
  const teach = isTeach(student)
  // Worked out beforehand, so the lesson starts within the tap.
  useEffect(() => {
    if (coach) void roomFor(coach, teach ? GROUP.id : student.id)
  }, [coach, teach, student.id])

  const start = async ({ id, name }: LiveStudent) => {
    const room = knownRoom(coach, id) ?? (await roomFor(coach, id))
    live.goLive({ student: { id, name }, room, position: position() })
    onLive()
  }
  const press = () => {
    if (teach) setAsking('who')
    else if (info && info.phase !== 'elsewhere' && view && view.student !== 'none') setAsking('sure')
    else void start(student)
  }
  return (
    <>
      <Button variant="primary" size="sm" onClick={press} title="Share this board with your student over a link, live">
        {info ? `Go live with ${firstName(student.name)}` : 'Go live'}
      </Button>
      <ActionSheet
        open={asking === 'who'}
        onClose={() => setAsking(null)}
        title="Go live with"
        items={[{ label: 'A group (one link for everyone)', onSelect: () => void start(GROUP) }, ...students.map((s) => ({ label: s.name, onSelect: () => void start(s) }))]}
      />
      <ConfirmDialog
        open={asking === 'sure'}
        title={info?.group ? 'End the group lesson?' : `End the lesson with ${firstName(info?.student.name ?? '')}?`}
        body={`${view?.student === 'here' ? 'They’re still there. ' : ''}Going live with ${firstName(student.name)} ends ${info?.group ? 'the group lesson and closes everyone’s board' : 'their lesson and closes their board'}.`}
        confirmLabel={`Go live with ${firstName(student.name)}`}
        onConfirm={() => start(student)}
        onClose={() => setAsking(null)}
      />
    </>
  )
}

/**
 * The live lesson in Coach view's top bar: whether the student has the board,
 * whether they see what's on this screen, and the end of it.
 */
export function LiveRow({
  seen,
  onShared,
  onLink,
  goLive,
  className,
}: {
  /** The student sees the board on this screen. */
  seen?: boolean
  /** Over to the shared board, wherever it is. Without it there's nothing to switch: the shared board is all there is here. */
  onShared?: () => void
  /** The light: the student's link. */
  onLink: () => void
  /** In another student's folder: a lesson with them instead. */
  goLive?: React.ReactNode
  className?: string
}) {
  const info = useLiveInfo()
  const [ending, setEnding] = useState(false)
  if (!info) return null
  const { who, Who } = namesOf(info)
  const half = 'h-9 rounded-lg px-2.5 text-[13px] font-semibold whitespace-nowrap transition'
  return (
    <div className={clsx('h-11 items-center gap-2', className)}>
      <button type="button" onClick={onLink} title={`${Who}’s link`} className="flex h-11 min-w-0 items-center text-on-bg">
        <LiveLight />
      </button>
      <span className="flex-1" />
      {info.phase === 'elsewhere' ? (
        <>
          <Button variant="primary" size="sm" onClick={andHold(live.takeOver)}>
            Take over
          </Button>
          <Button size="sm" onClick={andHold(live.dismiss)}>
            Hide
          </Button>
        </>
      ) : (
        <>
          {/* (No room for it beside the light on a phone: there the lesson that's on is ended first.) */}
          {goLive && <span className="contents max-sm:hidden">{goLive}</span>}
          {onShared && (
            <div role="group" aria-label={`What ${who} sees`} className="flex shrink-0 rounded-xl bg-surface-2 p-0.5">
              <button type="button" aria-pressed={seen} onClick={onShared} className={clsx(half, seen ? 'bg-[#2e7d46] text-white' : 'text-ink')}>
                Shared
              </button>
              <button type="button" aria-pressed={!seen} onClick={() => live.justMe(true)} className={clsx(half, seen ? 'text-ink' : 'bg-[#8a5a00] text-white')}>
                Just me
              </button>
            </div>
          )}
          <Button size="sm" onClick={() => setEnding(true)}>
            End
          </Button>
        </>
      )}
      <EndLesson open={ending} onClose={() => setEnding(false)} />
    </div>
  )
}

export function EndLesson({ open, onClose }: { open: boolean; onClose: () => void }) {
  const info = useLiveInfo()
  const name = firstName(info?.student.name ?? '')
  return (
    <ConfirmDialog
      open={open && info !== null}
      title={info?.group ? 'End the group lesson?' : `End the lesson with ${name}?`}
      body={info?.group ? 'Everyone’s board closes. The link works again next time.' : `${name}’s board closes. Their link works again the next time you go live.`}
      confirmLabel="End lesson"
      onConfirm={live.end}
      onClose={onClose}
    />
  )
}
