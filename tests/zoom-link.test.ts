import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { ZOOM_PROBLEMS, hasPasscode, isZoomLink, meetingOf, readZoomLink } from '../src/lib/zoomLink.ts'

const link = (pasted: string) => {
  const read = readZoomLink(pasted)
  return 'link' in read ? read.link : `(${read.problem})`
}

const PLAIN = 'https://us02web.zoom.us/j/81234567890?pwd=RlpyWjdCcHhVMnZ0RFBYNFgxZz09'

test('the link itself, as Zoom copies it', () => {
  assert.equal(link(PLAIN), PLAIN)
  assert.equal(link(`  ${PLAIN}\n`), PLAIN)
  assert.equal(link('https://us05web.zoom.us/j/8123456789?pwd=aB3-x_Yz.1'), 'https://us05web.zoom.us/j/8123456789?pwd=aB3-x_Yz.1')
  assert.equal(link('https://zoom.us/j/582869084'), 'https://zoom.us/j/582869084')
  assert.equal(link('https://some-school.zoom.us/j/81234567890'), 'https://some-school.zoom.us/j/81234567890')
  assert.equal(link('https://us02web.zoom.us/my/knight.rider?pwd=abc'), 'https://us02web.zoom.us/my/knight.rider?pwd=abc')
  assert.equal(link('https://zoom.com/j/81234567890'), 'https://zoom.com/j/81234567890')
  // Typed by hand, or by a phone that starts with a capital.
  assert.equal(link('zoom.us/j/8123456789'), 'https://zoom.us/j/8123456789')
  assert.equal(link('Https://US02web.Zoom.us/j/81234567890/'), 'https://us02web.zoom.us/j/81234567890')
  assert.equal(link('http://zoom.us/j/8123456789'), 'https://zoom.us/j/8123456789')
})

test('only what counts is kept', () => {
  assert.equal(link(`${PLAIN}#success`), PLAIN)
  assert.equal(link('https://us02web.zoom.us/j/81234567890?omn=812&pwd=AbC.1&from=addon&uname=Someone&tk=x'), 'https://us02web.zoom.us/j/81234567890?pwd=AbC.1')
  assert.equal(link('https://us02web.zoom.us/j/81234567890?pwd='), 'https://us02web.zoom.us/j/81234567890')
  assert.equal(link('https://us02web.zoom.us/j/81234567890?xpwd=a&pwd=b'), 'https://us02web.zoom.us/j/81234567890?pwd=b')
  // Every letter of it as it was.
  assert.equal(link('https://us02web.zoom.us/j/81234567890?pwd=a%2Bb+c%3D%3D'), 'https://us02web.zoom.us/j/81234567890?pwd=a%2Bb+c%3D%3D')
})

test('out of a whole invitation', () => {
  const invitation = `Someone is inviting you to a scheduled Zoom meeting.

Topic: Chess lesson
Time: Jan 5, 2027 05:00 PM Eastern Time (US and Canada)
Join Zoom Meeting
${PLAIN}

View meeting insights with Zoom AI Companion
https://us02web.zoom.us/launch/edl?muid=abc-def

Meeting ID: 812 3456 7890
Passcode: 123456

---
One tap mobile
+13052241968,,81234567890#,,,,*123456# US

Join by SIP
• 81234567890@zoomcrc.com

Join instructions
https://us02web.zoom.us/meetings/81234567890/invitations?signature=abc`
  assert.equal(link(invitation), PLAIN)
  assert.equal(link(invitation.replaceAll('\n', '\r\n')), PLAIN)
  // The page of the meeting comes first: it's the link to join that counts.
  assert.equal(link(`https://us02web.zoom.us/meetings/81234567890/invitations?signature=abc ${PLAIN}`), PLAIN)
  assert.equal(link(`Zoom: <${PLAIN}>`), PLAIN)
  assert.equal(link(`Join us (${PLAIN}).`), PLAIN)
  assert.equal(link(`My room is ${PLAIN}.`), PLAIN)
  assert.equal(link(`[Zoom](${PLAIN})`), PLAIN)
})

test('wrapped by a mail program or a calendar', () => {
  const inside = encodeURIComponent('https://us02web.zoom.us/j/81234567890?pwd=AbC.1')
  assert.equal(link(`https://www.google.com/url?q=${inside}&sa=D&ust=17`), 'https://us02web.zoom.us/j/81234567890?pwd=AbC.1')
  assert.equal(link(`https://nam01.safelinks.protection.outlook.com/?url=${inside}&data=05%7C01%7C&sdata=%2F`), 'https://us02web.zoom.us/j/81234567890?pwd=AbC.1')
  // Copied from an event in Google's calendar: half of it wrapped, and without its passcode it would still be a link to join.
  assert.equal(link('https://www.google.com/url?q=https://us02web.zoom.us/j/81234567890?pwd%3DAbC.1%26from%3Daddon&sa=D&source=calendar&usd=2'), 'https://us02web.zoom.us/j/81234567890?pwd=AbC.1')
  assert.equal(link('https://www.google.com/url?q=https://us02web.zoom.us/j/81234567890&sa=D&source=calendar'), 'https://us02web.zoom.us/j/81234567890')
  // (Signs that spell nothing don't break it.)
  assert.equal(link('%E0%A4%A 100%'), '(nothing)')
})

test('the passcode may come later: with the same meeting, not with another', () => {
  const bare = 'https://us02web.zoom.us/j/81234567890'
  assert.equal(link(`Join: ${bare} <${bare}?pwd=AbC.1>`), `${bare}?pwd=AbC.1`)
  assert.equal(link(`<a href="${bare}?omn=1&amp;pwd=AbC.1&amp;from=x">${bare}</a>`), `${bare}?pwd=AbC.1`)
  assert.equal(link(`${bare} or https://us02web.zoom.us/j/89999999999?pwd=xyz`), bare)
})

test('with something stuck to it', () => {
  for (const [before, after] of [
    ['\u200b', '\u200b'],
    ['\u200e', '\u200f'],
    ['\u2068', '\u2069'],
    ['*', '*'],
    ['Zoom：', '。'],
    ['', '—see you there'],
    ['→', '，再见'],
  ]) assert.equal(link(before + PLAIN + after), PLAIN, JSON.stringify([before, after]))
  // Inside a long one, where a line may break. (Cut there, it would be a link with the wrong passcode.)
  assert.equal(link(`${PLAIN.slice(0, 50)}\u200b${PLAIN.slice(50)}`), PLAIN)
  // Cut short, as some apps show it: not a whole one.
  assert.equal(link(`${PLAIN.slice(0, 50)}…`), '(page)')
  assert.equal(link(`${PLAIN.slice(0, 50)}...`), '(page)')
})

test('what isn’t a link to join, and why', () => {
  assert.equal(link('https://us02web.zoom.us/s/81234567890?zak=eyJ0eXAi'), '(start)')
  assert.equal(link('https://us02web.zoom.us/s/81234567890'), '(start)')
  assert.equal(link('https://us02web.zoom.us/j/81234567890?pwd=abc&zak=eyJ0eXAi'), '(start)')
  assert.equal(link('https://us02web.zoom.us/meeting/register/tZ0qce6sqzMuHt'), '(register)')
  assert.equal(link('https://us02web.zoom.us/webinar/register/WN_abc'), '(register)')
  assert.equal(link('https://us02web.zoom.us/meeting/81234567890'), '(page)')
  assert.equal(link('https://app.zoom.us/wc/81234567890/join?fromPWA=1&pwd=abc.1'), '(page)')
  assert.equal(link('https://us02web.zoom.us/rec/share/abc.def'), '(page)')
  assert.equal(link('https://us02web.zoom.us/w/81234567890?tk=abc'), '(page)')
  assert.equal(link('https://zoom.us/join'), '(page)')
  assert.equal(link('https://zoom.us/j/123'), '(page)')
  assert.equal(link('812 3456 7890'), '(number)')
  assert.equal(link('Meeting ID: 812-3456-7890, passcode 1234'), '(number)')
  assert.equal(link('8123456789'), '(number)')
  assert.equal(link('https://meet.google.com/abc-defg-hij'), '(nothing)')
  assert.equal(link(''), '(nothing)')
  assert.equal(link('   '), '(nothing)')
  // A start link beside the one to join (Zoom's mail to the host has both): only the one to join.
  assert.equal(link(`Start: https://us02web.zoom.us/s/81234567890?zak=k Join: ${PLAIN}`), PLAIN)
  for (const words of Object.values(ZOOM_PROBLEMS)) assert.ok(words.length > 20)
})

test('somewhere else dressed up as Zoom', () => {
  for (const fake of [
    'https://zoom.us.example.com/j/81234567890',
    'https://evilzoom.us/j/81234567890',
    'https://example.com/zoom.us/j/81234567890',
    'https://zoom.us@example.com/j/81234567890',
    'https://example.com/?u=zoom.us/j/81234567890',
    'javascript:alert(1)//zoom.us/j/81234567890',
  ]) {
    const read = readZoomLink(fake)
    // Nothing, or the real thing: the address is always put together afresh.
    if ('link' in read) assert.equal(new URL(read.link).hostname, 'zoom.us', fake)
    assert.equal(isZoomLink(fake), false, fake)
  }
})

test('what the database and the children’s page let through', () => {
  for (const good of [PLAIN, 'https://zoom.us/j/582869084', 'https://us02web.zoom.us/my/knight.rider']) assert.equal(isZoomLink(good), true)
  const bad = [
    null,
    undefined,
    42,
    '',
    PLAIN.replace('https', 'http'),
    `${PLAIN} `,
    `${PLAIN}\n`,
    `\n${PLAIN}`,
    `${PLAIN}&zak=abc`,
    `${PLAIN}#x`,
    'https://us02web.zoom.us/s/81234567890',
    'https://us02web.zoom.us/j/81234567890?zak=abc',
    'https://us02web.zoom.us/j/81234567890/../../s/1',
    'https://us02web.zoom.us/j/81234567890?pwd=a"onclick=',
    'https://us02web.zoom.us:444/j/81234567890',
    'https://user@zoom.us/j/81234567890',
    'https://us02web.ZOOM.us/j/81234567890',
    `https://us02web.zoom.us/j/81234567890?pwd=${'a'.repeat(201)}`,
  ]
  for (const x of bad) assert.equal(isZoomLink(x), false, String(x))
  // The database's own check is the same one, letter for letter.
  const sql = readFileSync(new URL('../supabase/migrations/0017_zoom_link.sql', import.meta.url), 'utf8')
  const pattern = /zoom_link ~ '([^']+)'/.exec(sql)?.[1]
  assert.ok(pattern, 'the check in the migration')
  const there = new RegExp(pattern)
  for (const x of [...bad.filter((b) => typeof b === 'string'), PLAIN, 'https://zoom.us/j/582869084', 'https://us02web.zoom.us/my/knight.rider']) assert.equal(there.test(x), isZoomLink(x), x)
})

test('how it’s shown', () => {
  assert.equal(meetingOf(PLAIN), '812 3456 7890')
  assert.equal(meetingOf('https://zoom.us/j/8123456789'), '812 345 6789')
  assert.equal(meetingOf('https://zoom.us/j/582869084'), '582 869 084')
  assert.equal(meetingOf('https://zoom.us/my/knight.rider?pwd=abc'), 'knight.rider')
  assert.equal(hasPasscode(PLAIN), true)
  assert.equal(hasPasscode('https://zoom.us/j/582869084'), false)
})
