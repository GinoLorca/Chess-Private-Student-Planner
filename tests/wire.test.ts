import test from 'node:test'
import assert from 'node:assert/strict'
import { room, until, wait } from './wire-room.ts'

// The connection of a live lesson over the real Supabase library, against a
// stand-in server that drops, stalls and refuses connections.  npm test

test('the connection', { concurrency: true }, async (t) => {
  await Promise.all([
    t.test('both sides join and hear each other, not themselves', async () => {
      const { talks, server, end } = await room()
      await talks()
      assert.equal(server.heard[0].event, 'live')
      await end()
    }),

    t.test('cut off: back within two seconds', async () => {
      const { server, a, b, talks, end } = await room()
      server.kill()
      await until('both notice', () => !a.up && !b.up, 500)
      const took = await until('both back', () => a.up && b.up, 2500)
      await talks()
      console.log(`  cut off: back after ${took} ms`)
      await end()
    }),

    t.test('a connection that goes dead without a word is noticed and replaced', async () => {
      const { server, a, talks, end } = await room()
      server.blackhole((_c, i) => i === 0)
      const noticed = await until('noticed', () => !a.up, 13_000)
      const took = await until('back', () => a.up, 4000)
      await talks()
      console.log(`  gone dead: noticed after ${noticed} ms, back ${took} ms later`)
      await end()
    }),

    t.test('the server is away for a while: back soon after it returns', async () => {
      const { server, a, b, talks, end } = await room()
      server.refusing = true
      server.kill()
      await wait(14_000)
      assert(!a.up && !b.up)
      server.refusing = false
      const took = await until('back', () => a.up && b.up, 6000)
      await talks()
      console.log(`  server back: connected after ${took} ms`)
      await end()
    }),

    t.test('a line that takes its time to open gets more of it at the second try', async () => {
      const { server, a, b, talks, end } = await room()
      server.opens = 12_000
      server.kill()
      await until('both notice', () => !a.up && !b.up, 500)
      const took = await until('both back', () => a.up && b.up, 26_000)
      server.opens = 0
      await talks()
      console.log(`  12 seconds to open: connected after ${took} ms`)
      await end()
    }),

    t.test('no connection whatever is tried, with the network there: the page is told', async () => {
      const { server, a, b, talks, end } = await room()
      server.refusing = true
      server.kill()
      await wait(27_000)
      assert.equal(a.stuck, 0)
      await until('told', () => a.stuck > 0 && b.stuck > 0, 6000)
      server.refusing = false
      await until('back', () => a.up && b.up, 6000)
      const told = a.stuck
      await wait(2500)
      assert.equal(a.stuck, told)
      await talks()
      await end()
    }),

    t.test('a slow line is not a dead one', async () => {
      const { server, a, b, end } = await room()
      server.delay = 1500
      await wait(15_000)
      assert.equal(a.downs + b.downs, 0)
      await end()
    }),
  ])
})
