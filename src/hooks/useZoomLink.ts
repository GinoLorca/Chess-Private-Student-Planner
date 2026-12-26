import { useQuery, useQueryClient } from '@tanstack/react-query'
import * as api from '../lib/data'
import { keys } from '../lib/queries'
import { isZoomLink } from '../lib/zoomLink'
import type { UserSettings } from '../types/domain'

/**
 * The coach's saved Zoom link, or null. Read again when it comes up on a screen: changed on another device a moment ago,
 * the old one would take the coach to one meeting and the children to another.
 */
export function useZoomLink(): string | null {
  const qc = useQueryClient()
  // (Not while a setting is on its way to the server, as in app/providers.tsx.)
  const { data } = useQuery({ queryKey: keys.settings, queryFn: api.getUserSettings, refetchOnMount: () => qc.isMutating() === 0 })
  const link = data?.zoom_link
  return isZoomLink(link) ? link : null
}

/**
 * Saves it, or takes it away (null). Not through the offline queue like the other settings: a link that's only on this
 * device would look saved, and the children's pages wouldn't have it. False: it isn't saved.
 */
export function useSaveZoomLink() {
  const qc = useQueryClient()
  return async (link: string | null): Promise<boolean> => {
    try {
      await api.updateUserSettings({ zoom_link: link })
      const saved = await api.getUserSettings()
      if ((saved?.zoom_link ?? null) !== link) return false
      await qc.cancelQueries({ queryKey: keys.settings })
      // (Another setting may still be waiting to be sent: only this one is taken from the server.)
      qc.setQueryData<UserSettings | null>(keys.settings, (old) => (old ? { ...old, zoom_link: link } : saved))
      return true
    } catch {
      return false
    }
  }
}
