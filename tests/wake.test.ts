import test from 'node:test'
import assert from 'node:assert/strict'
import { doc, page, room, sleep, until, wait } from './wire-room.ts'

// The connection of a live lesson when the page comes back in sight or the
// network changes.  npm test

test('back in sight after sleeping: a dead connection is replaced within four seconds', async () => {
  const { server, a, b, talks, end } = await room()
  await wait(1600)
  server.blackhole()
  doc.dispatchEvent(new Event('visibilitychange'))
  const took = await until('back', () => a.ups === 2 && b.ups === 2, 4000)
  await talks()
  console.log(`  woke up: back after ${took} ms`)
  await end()
})

test('back in sight with a good connection: nothing happens', async () => {
  const { a, b, server, talks, end } = await room()
  const made = server.made
  for (let i = 0; i < 12; i++) {
    doc.dispatchEvent(new Event('visibilitychange'))
    await wait(600)
  }
  assert.equal(a.downs + b.downs, 0)
  assert.equal(server.made, made)
  await talks()
  await end()
})

test('trouble upon trouble leaves one connection a side', async () => {
  const { server, a, b, talks, end } = await room()
  for (let i = 0; i < 6; i++) {
    if (i % 3 === 0) server.kill()
    else if (i % 3 === 1) server.blackhole()
    else page.dispatchEvent(new Event('online'))
    await wait(1700)
    doc.dispatchEvent(new Event('visibilitychange'))
    await wait(300)
  }
  await until('back', () => a.up && b.up, 9000)
  // Long enough for any connection thrown away earlier to try coming back.
  await wait(12_000)
  assert.equal(server.conns.filter((c) => !c.dead).length, 2)
  await talks()
  await end()
})

test('after a short sleep the connection has to show it’s still there before anyone is told so', async () => {
  const { server, a, b, talks, end } = await room()
  const made = server.made
  sleep(20_000)
  // The first thing to happen on waking is a message that had been waiting.
  b.wire.send({ from: 'b' })
  await until('doubted', () => a.downs === 1 && b.downs === 1, 1500)
  await until('and there after all', () => a.up && b.up, 1500)
  assert.equal(server.made, made, 'the same connection')
  assert.deepEqual(a.got, [{ from: 'b' }])
  await talks()
  // Gone while asleep: replaced.
  sleep(20_000)
  server.blackhole()
  const took = await until('back', () => a.ups === 3 && b.ups === 3, 5000)
  await talks()
  console.log(`  gone during a short sleep: back after ${took} ms`)
  await end()
})

test('after a long sleep a new connection is made at once', async () => {
  const { server, a, b, talks, end } = await room()
  const made = server.made
  server.blackhole()
  sleep(5 * 60_000)
  doc.dispatchEvent(new Event('visibilitychange'))
  assert.equal(a.up, false)
  const took = await until('back', () => a.up && b.up, 1000)
  assert.equal(server.made, made + 2)
  await talks()
  console.log(`  after five minutes asleep: back after ${took} ms`)
  await end()
})

test('cut off while out of sight: back without anyone looking', async () => {
  const { server, a, b, talks, end } = await room()
  doc.visibilityState = 'hidden'
  await wait(1600)
  server.kill()
  const took = await until('back', () => a.ups === 2 && b.ups === 2, 4000)
  doc.visibilityState = 'visible'
  await talks()
  console.log(`  out of sight: back after ${took} ms`)
  await end()
})
