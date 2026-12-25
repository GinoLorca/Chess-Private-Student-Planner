import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { reshapeErrorText } from '../../lib/reshape'
import { REFUSED_AFTER } from '../../lib/queries'

/** The changes this bar speaks for: a position's dot, its saves (arrows, notes, edits), and Settings (the theme). */
const WATCHED = new Set(['puzzle', 'puzzle-status', 'settings-save'])
/** And a place of its own, and a regular lesson changed: these sit among the schedule's changes, so only these of them. */
const PLACE_CHANGES = new Set(['saveVenue', 'updateVenue', 'removeVenue', 'reshapeSlot', 'addSlot', 'updateSlot', 'removeSlot'])

/** Which change a message is about, so the same change going through later clears it. */
interface Shown {
  key: string
  kind: string
  text: string
}

/**
 * A strip under the status bar when a change the server refused didn't save
 * (not one waiting for a connection: those wait in the queue and the offline
 * strip counts them). Without it a dot would just go back to its old colour,
 * or look saved here and be red on the next device. Gone by itself once the
 * same kind of change goes through.
 */
export function SaveErrorBar() {
  const qc = useQueryClient()
  const [shown, setShown] = useState<Shown | null>(null)

  useEffect(
    () =>
      qc.getMutationCache().subscribe((event) => {
        if (event.type !== 'updated') return
        const key = event.mutation.options.mutationKey?.[0]
        const kind = event.mutation.options.mutationKey?.[1]
        // Any schedule change or paid tick queued after a regular lesson's change that was refused (lib/queries).
        if (event.action.type === 'error' && (key === 'schedule' || key === 'payments') && (event.action.error as { name?: unknown } | null)?.name === REFUSED_AFTER) {
          const what = key === 'payments' ? 'A paid mark didn’t save.' : 'A change to the schedule didn’t save.'
          setShown({ key: String(key), kind: String(kind), text: `${what} ${(event.action.error as Error).message}` })
          return
        }
        const place = key === 'schedule' && typeof kind === 'string' && PLACE_CHANGES.has(kind)
        if (!place && (typeof key !== 'string' || !WATCHED.has(key))) return
        const k = String(key)
        const sub = place ? String(kind) : ''
        if (event.action.type === 'success') {
          setShown((s) => (s && s.key === k && s.kind === sub ? null : s))
          return
        }
        if (event.action.type !== 'error') return
        const error = event.action.error
        const why = error instanceof Error ? error.message : typeof error === 'object' && error && 'message' in error ? String((error as { message: unknown }).message) : String(error)
        if (sub === 'reshapeSlot' || sub === 'updateSlot' || sub === 'removeSlot') {
          setShown({ key: k, kind: sub, text: `A change to a regular lesson didn’t go through. ${reshapeErrorText(error)}` })
          return
        }
        const what =
          sub === 'addSlot'
            ? 'A new regular lesson didn’t save.'
            : sub === 'removeVenue'
            ? 'Deleting a place didn’t go through.'
            : place
              ? 'A place’s address and codes didn’t save.'
              : key === 'puzzle-status'
                ? 'A dot change didn’t save.'
                : key === 'settings-save'
                ? 'A change in Settings didn’t save.'
                : 'A change to a position didn’t save.'
        setShown({ key: k, kind: sub, text: `${what} ${why}` })
      }),
    [qc],
  )

  if (!shown) return null
  return (
    <div role="alert" className="pt-safe sticky top-0 z-40 flex items-start justify-center gap-3 bg-warn-soft px-4 py-1.5 text-[13px] font-semibold text-warn">
      <p className="min-w-0">{shown.text}</p>
      <button type="button" onClick={() => setShown(null)} className="shrink-0 underline underline-offset-2">
        Dismiss
      </button>
    </div>
  )
}
