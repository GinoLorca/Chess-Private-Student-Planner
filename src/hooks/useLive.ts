import { useSyncExternalStore } from 'react'
import { live } from '../lib/live'

/** The live lesson going on, or null: who with, which position, whether the coach has stepped away from it. Changes only now and then. */
export const useLiveInfo = () => useSyncExternalStore(live.subscribe, live.info)

/** What's on the shared board and who's there. Changes with every move: for the parts of a screen that show just that. */
export const useLiveView = () => useSyncExternalStore(live.subscribe, live.view)

/** A question to the group is open: the shared board stands still, and going to another position is only the coach's own look. */
export const isAsking = () => live.view()?.group?.round?.open === true
