// ---------------------------------------------------------------------------
// A student's link. Each student has one room of their own, always the same,
// so the link from last week still opens the right lesson. It's worked out
// from the coach's account and the student's record; neither can be read back
// from it, and nobody can guess it. (The database works it out the same way,
// to find the Zoom link that goes with it: migration 0017.)
// ---------------------------------------------------------------------------

const LETTERS = 'abcdefghijklmnopqrstuvwxyz0123456789'
const rooms = new Map<string, string>()

/** The room if it has been worked out already (a tap that copies the link can't wait for it). */
export const knownRoom = (coachId: string, studentId: string) => rooms.get(`${coachId}|${studentId}`) ?? null

export async function roomFor(coachId: string, studentId: string): Promise<string> {
  const who = `${coachId}|${studentId}`
  const known = rooms.get(who)
  if (known) return known
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`live lesson|${who}`)))
  const room = Array.from(digest.slice(0, 16), (byte) => LETTERS[byte % LETTERS.length]).join('')
  rooms.set(who, room)
  return room
}

const hashOf = (room: string, inZoom: boolean) => `#/solve/live${room}${inZoom ? '-in' : ''}`

/**
 * A copy of the app from before live lessons takes this for a short puzzle link: it says "Getting your puzzle…" while it updates itself.
 * Once the coach has saved a Zoom link its page opens with "Join on Zoom". `inZoom`: the one for Zoom's own chat. Whoever
 * taps that is on Zoom already, and the page opens with the board. (An older copy of the app opens both as the plain one.)
 */
export function liveLink(room: string, inZoom = false): string {
  const { origin, pathname } = window.location
  return `${origin}${pathname}${hashOf(room, inZoom)}`
}

/** A live lesson's link, from what comes after #/solve/; whatever a chat app stuck on the end is left off. Null for any other link. */
export function readLiveLink(code: string): { room: string; inZoom: boolean } | null {
  try {
    const [, room, ending] = /^live([a-z0-9]{16})(-in)?(?![a-z0-9])/.exec(decodeURIComponent(code).trim().toLowerCase()) ?? []
    return room ? { room, inZoom: ending !== undefined } : null
  } catch {
    return null
  }
}
export const liveRoom = (code: string) => readLiveLink(code)?.room ?? null

/**
 * On the page itself: its own address says that the child is on Zoom. A phone may shut the whole browser down while
 * Zoom is in front, and what a page has kept in its tab is gone then. The address isn't: the page comes back as if
 * it had been opened from Zoom's chat. (Changed like this, it doesn't load again.)
 */
export function markLink(room: string, inZoom: boolean) {
  try {
    window.history.replaceState(window.history.state, '', hashOf(room, inZoom))
  } catch {
    // Then it asks once more.
  }
}
