// ---------------------------------------------------------------------------
// The coach's Zoom link, out of whatever was pasted: the link, or the whole
// invitation Zoom copies. What's kept is the plain link to join, put together
// again from the few parts that count. A link that starts the meeting is turned
// down: it carries the coach's own key, and whoever taps it is the host.
//
// Pure, so that every kind of link can be gone through (tests/zoom-link.test.ts).
// ---------------------------------------------------------------------------

/** The one form that's kept. The database lets no other in (migration 0017), and the children's page opens no other. */
const KEPT = /^https:\/\/([a-z0-9-]+\.)*zoom\.(us|com)\/(j\/[0-9]{9,12}|my\/[A-Za-z0-9._-]{2,60})(\?pwd=[A-Za-z0-9._~%+=-]{1,200})?$/
export const isZoomLink = (x: unknown): x is string => typeof x === 'string' && KEPT.test(x)

export type ZoomProblem = 'start' | 'register' | 'page' | 'number' | 'nothing'
export const ZOOM_PROBLEMS: Record<ZoomProblem, string> = {
  start: 'That link starts the meeting as you, so don’t give it to anyone. Copy the invite link instead.',
  register: 'That link asks everyone to register first. Use a meeting without registration.',
  page: 'That’s a page of Zoom’s, not the link to join. Copy your meeting’s invite link. It looks like https://us02web.zoom.us/j/…',
  number: 'That’s only the meeting’s number. Paste its invite link, or the whole invitation.',
  nothing: 'There’s no Zoom link in there. It looks like https://us02web.zoom.us/j/…',
}

const LINKS = /(?:https?:\/\/)?(?:[a-z0-9-]+\.)*zoom\.(?:us|com)\/[^\s<>"'“”‘’()[\]{}|\\]*/gi

export function readZoomLink(pasted: string): { link: string } | { problem: ZoomProblem } {
  let problem: ZoomProblem | null = null
  // (Second time with the %-signs taken out: a mail program or calendar may have wrapped the link in one of its own.)
  for (const text of [pasted, unwrapped(pasted)]) {
    for (const found of text.match(LINKS) ?? []) {
      const [, host, path, query = ''] = /^(?:https?:\/\/)?([^/]+)\/([^?#]*)(?:\?([^#]*))?/i.exec(found.replace(/[.,;:!?]+$/, ''))!
      if (/(^|&)zak=/i.test(query) || /^s\//i.test(path)) {
        problem = 'start'
        continue
      }
      const pwd = /(?:^|&)pwd=([^&]*)/.exec(query)?.[1]
      const link = `https://${host.toLowerCase()}/${path.replace(/\/+$/, '')}${pwd ? `?pwd=${pwd}` : ''}`
      if (isZoomLink(link)) return { link }
      problem ??= /\/register\b/i.test(path) ? 'register' : 'page'
    }
  }
  return { problem: problem ?? (/(^|\D)\d{3}[ -]?\d{3,4}[ -]?\d{3,4}(?!\d)/.test(pasted) ? 'number' : 'nothing') }
}

function unwrapped(text: string) {
  return text.replace(/(?:%[0-9a-f]{2})+/gi, (codes) => {
    try {
      return decodeURIComponent(codes)
    } catch {
      return codes
    }
  })
}

/** Which meeting it is, as Zoom writes it: "812 3456 7890", or the name in a personal link. */
export function meetingOf(link: string): string {
  const [, number, name] = /\/(?:j\/([0-9]+)|my\/([^?]+))/.exec(link) ?? []
  return number?.replace(number.length > 10 ? /^(\d{3})(\d{4})/ : /^(\d{3})(\d{3})/, '$1 $2 ') ?? name ?? ''
}
/** The passcode goes along in the link; otherwise Zoom may ask each child for it. */
export const hasPasscode = (link: string) => link.includes('?pwd=')
