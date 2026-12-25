import assert from 'node:assert/strict'
import { setMaxListeners } from 'node:events'
import { startRealtime } from './realtime-server.ts'

// Two sides of a live lesson's connection, over the real Supabase library,
// against the stand-in server. For the tests only.

// The page the connection code expects around it.
export const page = Object.assign(new EventTarget(), { setTimeout, clearTimeout, setInterval, clearInterval })
export const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' })
setMaxListeners(0, page, doc)
Object.assign(globalThis, { window: page, document: doc })
const { openWire } = await import('../src/lib/live/wire.ts')

/** The device sleeps: time goes by, nothing on the page runs. */
const clock = Date.now.bind(Date)
let skipped = 0
Date.now = () => clock() + skipped
export const sleep = (ms: number) => (skipped += ms)

export const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
export async function until(what: string, ok: () => boolean, ms: number) {
  const from = Date.now()
  while (!ok()) {
    if (Date.now() - from > ms) assert.fail(`${what}: not within ${ms} ms`)
    await wait(20)
  }
  return Date.now() - from
}

export async function room() {
  const server = await startRealtime()
  const side = () => {
    const it = { up: false, ups: 0, downs: 0, stuck: 0, got: [] as unknown[], wire: null as unknown as ReturnType<typeof openWire> }
    it.wire = openWire({ url: server.url, key: 'public-key' }, 'abcdef1234567890', {
      joined: (on) => {
        it.up = on
        if (on) it.ups += 1
        else it.downs += 1
      },
      message: (m) => it.got.push(m),
      stuck: () => (it.stuck += 1),
    })
    return it
  }
  const a = side()
  const b = side()
  await until('both joined', () => a.up && b.up, 3000)
  /** Each hears the other. */
  const talks = async () => {
    a.got = []
    b.got = []
    a.wire.send({ from: 'a' })
    b.wire.send({ from: 'b', text: 'Ñ ♞ 1…Nf6' })
    await until('a hears b', () => a.got.length > 0, 1000)
    await until('b hears a', () => b.got.length > 0, 1000)
    assert.deepEqual(a.got, [{ from: 'b', text: 'Ñ ♞ 1…Nf6' }])
    assert.deepEqual(b.got, [{ from: 'a' }])
  }
  const end = async () => {
    a.wire.close()
    b.wire.close()
    // (A connection gone dead never hears that it was closed.)
    await until('nothing left behind', () => server.conns.every((c) => c.dead), 6000)
    await server.close()
  }
  return { server, a, b, talks, end }
}
