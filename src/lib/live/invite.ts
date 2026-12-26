// ---------------------------------------------------------------------------
// What goes to a parent with the lesson's link in it, once the coach's Zoom
// link is saved. The link has a line to itself: chat apps make one long link
// of whatever touches it.
// ---------------------------------------------------------------------------

/** Before the lesson. `name`: the student's; null for a group. */
export function inviteFor(name: string | null, link: string): string {
  const child = name ?? 'your child'
  return [
    // (A family may have both: which is which has to show.)
    `${name ? `${name}’s` : 'Our group'} chess lessons are on Zoom. This link opens Zoom and our chessboard:`,
    link,
    `At lesson time tap it${name ? '' : ', type your child’s first name'} and press “Join on Zoom”. Once ${child} hears me, go back to that page: the board is there. It’s the same link every lesson.`,
    `Please try it once beforehand, on the device ${child} will use, with the Zoom app installed. If Zoom then asks you to wait, everything works. If Zoom doesn’t open, open the link in Safari or Chrome.`,
  ].join('\n')
}

/** The lesson is on, and somebody is missing. */
export const inviteNow = (link: string) =>
  ['Here’s the link:', link, 'Tap it and press “Join on Zoom”. Once you hear me, go back to that page: the board is there.'].join('\n')
