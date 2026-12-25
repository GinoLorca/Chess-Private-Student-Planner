import { liveServer } from '../supabase'
import { createLive } from './session'

/** The app's live lesson, whatever screen is up. */
export const live = createLive(liveServer)
