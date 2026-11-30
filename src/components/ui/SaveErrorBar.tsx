import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'

/** The changes this bar speaks for: a position's dot, and its saves (arrows, notes, edits). */
const WATCHED = new Set(['puzzle', 'puzzle-status'])

/**
 * A strip under the status bar when a change the server refused didn't save
 * (not one waiting for a connection: those wait in the queue and the offline
 * strip counts them). Without it a dot would just go back to its old colour,
 * or look saved here and be red on the next device.
 */
export function SaveErrorBar() {
  const qc = useQueryClient()
  const [message, setMessage] = useState<string | null>(null)

  useEffect(
    () =>
      qc.getMutationCache().subscribe((event) => {
        if (event.type !== 'updated' || event.action.type !== 'error') return
        const key = event.mutation.options.mutationKey?.[0]
        if (typeof key !== 'string' || !WATCHED.has(key)) return
        const error = event.action.error
        const why = error instanceof Error ? error.message : typeof error === 'object' && error && 'message' in error ? String((error as { message: unknown }).message) : String(error)
        setMessage(`${key === 'puzzle-status' ? 'A dot change' : 'A change to a position'} didn’t save. ${why}`)
      }),
    [qc],
  )

  if (!message) return null
  return (
    <div role="alert" className="pt-safe sticky top-0 z-40 flex items-start justify-center gap-3 bg-warn-soft px-4 py-1.5 text-[13px] font-semibold text-warn">
      <p className="min-w-0">{message}</p>
      <button type="button" onClick={() => setMessage(null)} className="shrink-0 underline underline-offset-2">
        Dismiss
      </button>
    </div>
  )
}
