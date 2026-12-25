// ---------------------------------------------------------------------------
// A student's link. Each student has one room of their own, always the same,
// so the link from last week still opens the right lesson. It's worked out
// from the coach's account and the student's record; neither can be read back
// from it, and nobody can guess it.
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

/** A copy of the app from before live lessons takes this for a short puzzle link: it says "Getting your puzzle…" while it updates itself. */
export function liveLink(room: string): string {
  const { origin, pathname } = window.location
  return `${origin}${pathname}#/solve/live${room}`
}

/** The room of a live lesson's link, from what comes after #/solve/; whatever a chat app stuck on the end is left off. Null for any other link. */
export function liveRoom(code: string): string | null {
  try {
    return /^live([a-z0-9]{16})(?![a-z0-9])/.exec(decodeURIComponent(code).trim().toLowerCase())?.[1] ?? null
  } catch {
    return null
  }
}
