import test from 'node:test'
import assert from 'node:assert/strict'
import { page, doc, wait } from './wire-room.ts'
import { startRealtime } from './realtime-server.ts'

// The last resort of a live lesson that can't connect (lib/live/fresh.ts): the
// page loads again, but only when it's the page that is stuck.  npm test

const visit = new Map<string, string>()
Object.assign(globalThis, { sessionStorage: { getItem: (k: string) => visit.get(k) ?? null, setItem: (k: string, v: string) => void visit.set(k, v) } })
let reloads = 0
Object.assign(page, { location: { reload: () => (reloads += 1) } })
let box: { matches: () => boolean } | null = null
Object.defineProperty(doc, 'activeElement', { get: () => box })
const { freshStart } = await import('../src/lib/live/fresh.ts')

test('a page that can’t connect though the server answers loads again, once', async (t) => {
  // (Anything answers here, if only with "not found".)
  const server = await startRealtime()
  t.after(() => server.close())
  const here = { url: server.url, key: 'public-key' }
  let connects = 0
  /** Said twice a second for as long as there's no connection, as the wire does. */
  const stuckFor = async (ms: number, where = here) => {
    for (const end = Date.now() + ms; Date.now() < end; await wait(500)) void freshStart(where, () => (connects += 1))
  }

  // No internet: nothing to be gained.
  await stuckFor(1500, { ...here, url: 'http://127.0.0.1:9' })
  assert.equal(connects, 0)

  // It's back: a new connection is tried at once, and that was all it took.
  await stuckFor(1500)
  assert.equal(connects, 1)
  await wait(15_000)
  assert.equal(reloads, 0)

  // Really stuck, but something is being written.
  box = { matches: () => true }
  await stuckFor(17_000)
  assert(connects > 1)
  assert.equal(reloads, 0)
  box = null

  await stuckFor(17_000)
  assert.equal(reloads, 1)
  // (Not again so soon, but a new connection is still tried.)
  connects = 0
  await stuckFor(17_000)
  assert(connects > 0)
  assert.equal(reloads, 1)
})
