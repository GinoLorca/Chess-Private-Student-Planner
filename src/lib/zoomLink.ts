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

// (Up to the first sign that no link has. With "…", so that one that was cut short isn't taken for a whole one.)
const LINKS = /(?:https?:\/\/)?(?:[a-z0-9-]+\.)*zoom\.(?:us|com)\/[\w.~:/?#@!$&*+,;=%…-]*/gi
/** Signs nobody sees, which chats and mail programs put beside a link and into long ones. */
const UNSEEN = /[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g

export function readZoomLink(pasted: string): { link: string } | { problem: ZoomProblem } {
  const seen = pasted.replace(UNSEEN, '')
  let problem: ZoomProblem | null = null
  /** A link to join without a passcode: the same one may come once more, with it. */
  let bare: string | null = null
  // (Second time with the %-signs taken out: a mail program or calendar may have wrapped the link in one of its own.)
  for (const text of [seen, unwrapped(seen)]) {
    for (const found of text.match(LINKS) ?? []) {
      const [, host, path, query = ''] = /^(?:https?:\/\/)?([^/]+)\/([^?#&]*)(?:\?([^#]*))?/i.exec(found.replace(/\.{2,}$/, '…').replace(/[.,;:!?*]+$/, ''))!
      if (/(^|&)zak=/i.test(query) || /^s\//i.test(path)) {
        problem = 'start'
        continue
      }
      const meeting = `https://${host.toLowerCase()}/${path.replace(/\/+$/, '')}`
      const pwd = /(?:^|[&;])pwd=([^&]*)/.exec(query)?.[1]
      const link = pwd ? `${meeting}?pwd=${pwd}` : meeting
      if (!isZoomLink(link)) problem ??= /\/register\b/i.test(path) ? 'register' : 'page'
      else if (!pwd) bare ??= meeting
      else if (!bare || bare === meeting) return { link }
    }
  }
  if (bare) return { link: bare }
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
