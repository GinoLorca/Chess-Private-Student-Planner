import { createHash } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Duplex } from 'node:stream'

// A stand-in for Supabase Realtime: just the parts a live lesson uses (join a
// channel, heartbeats, broadcasts), speaking the same protocol to the same
// library, and able to misbehave the way networks do. And the one question a
// child's page asks the database. For the tests only.

interface Conn {
  id: number
  socket: Duplex
  topics: Map<string, string>
  /** Taken off the network without a word: nothing arrives, nothing is sent, the connection looks open. */
  dead: boolean
}

export interface RealtimeServer {
  url: string
  conns: Conn[]
  /** Everything broadcast so far. */
  heard: { topic: string; event: string; payload: unknown }[]
  /** Turn new connections away. */
  refusing: boolean
  /** Hold every message back this long (ms). */
  delay: number
  /** Take this long to let a new connection in (ms). */
  opens: number
  /** Connections made since the start. */
  made: number
  /** What a lesson's code gets from the database (0017_zoom_link.sql): its rows, an error's number, or null for no answer at all. */
  lookup: (room: string) => { link: string; for_group: boolean }[] | number | null
  kill: (which?: (c: Conn, i: number) => boolean) => void
  blackhole: (which?: (c: Conn, i: number) => boolean) => void
  close: () => Promise<void>
}

const encoder = new TextEncoder()
const decoder = new TextDecoder()

function frame(data: string | Uint8Array): Buffer {
  const body = typeof data === 'string' ? Buffer.from(data) : Buffer.from(data)
  const op = typeof data === 'string' ? 1 : 2
  const head = body.length < 126 ? Buffer.from([0x80 | op, body.length]) : body.length < 65536 ? Buffer.from([0x80 | op, 126, body.length >> 8, body.length & 255]) : Buffer.concat([Buffer.from([0x80 | op, 127]), size64(body.length)])
  return Buffer.concat([head, body])
}
function size64(n: number) {
  const b = Buffer.alloc(8)
  b.writeBigUInt64BE(BigInt(n))
  return b
}

/** A broadcast as the library sends it: binary, kind 3. */
function readPush(data: Buffer) {
  const [, joinLen, refLen, topicLen, eventLen, metaLen] = data
  let at = 7
  const take = (n: number) => decoder.decode(data.subarray(at, (at += n)))
  take(joinLen)
  take(refLen)
  const topic = take(topicLen)
  const event = take(eventLen)
  take(metaLen)
  return { topic, event, body: data.subarray(at) }
}
/** And as it reaches the others: binary, kind 4. */
function writeBroadcast(topic: string, event: string, body: Uint8Array) {
  const t = encoder.encode(topic)
  const e = encoder.encode(event)
  return Buffer.concat([Buffer.from([4, t.length, e.length, 0, 1]), t, e, body])
}

export async function startRealtime(port = 0): Promise<RealtimeServer> {
  let ids = 0
  const http: Server = createServer(async (req, res) => {
    const anywhere = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }
    if (req.method === 'OPTIONS') return void res.writeHead(204, anywhere).end()
    if (req.url !== '/rest/v1/rpc/lesson_zoom') return void res.writeHead(404, anywhere).end()
    let asked = ''
    for await (const part of req) asked += part
    const rows = it.lookup((JSON.parse(asked) as { p_room: string }).p_room)
    if (typeof rows === 'number') res.writeHead(rows, anywhere).end()
    else if (rows) res.writeHead(200, { ...anywhere, 'Content-Type': 'application/json' }).end(JSON.stringify(rows))
  })
  const it: RealtimeServer = {
    url: '',
    conns: [],
    heard: [],
    refusing: false,
    lookup: () => [],
    delay: 0,
    opens: 0,
    made: 0,
    kill: (which = () => true) => [...it.conns].filter(which).forEach((c) => c.socket.destroy()),
    blackhole: (which = () => true) => it.conns.filter(which).forEach((c) => (c.dead = true)),
    close: () =>
      new Promise((done) => {
        it.conns.forEach((c) => c.socket.destroy())
        http.close(() => done())
        http.closeAllConnections()
      }),
  }
  const later = (fn: () => void) => (it.delay ? setTimeout(fn, it.delay) : fn())
  const say = (c: Conn, data: string | Uint8Array) =>
    later(() => {
      if (!c.dead && !c.socket.destroyed) c.socket.write(frame(data))
    })

  http.on('upgrade', (req, socket) => {
    if (it.refusing) {
      socket.end('HTTP/1.1 503 Service Unavailable\r\n\r\n')
      return
    }
    const key = createHash('sha1')
      .update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64')
    const letIn = () => {
      if (!socket.destroyed) socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${key}\r\n\r\n`)
    }
    if (it.opens) setTimeout(letIn, it.opens)
    else letIn()
    const conn: Conn = { id: ++ids, socket, topics: new Map(), dead: false }
    it.conns.push(conn)
    it.made += 1
    const gone = () => (it.conns = it.conns.filter((c) => c !== conn))
    socket.on('close', gone)
    socket.on('end', () => socket.end())
    socket.on('error', gone)

    const text = (raw: string) => {
      const [joinRef, ref, topic, event] = JSON.parse(raw) as [string | null, string | null, string, string, unknown]
      const reply = (response: unknown) => say(conn, JSON.stringify([joinRef, ref, topic, 'phx_reply', { status: 'ok', response }]))
      if (topic === 'phoenix') reply({})
      else if (event === 'phx_join') {
        conn.topics.set(topic, joinRef ?? '')
        reply({ postgres_changes: [] })
        say(conn, JSON.stringify([joinRef, null, topic, 'system', { status: 'ok', message: 'Subscribed', extension: 'system', channel: topic }]))
      } else if (event === 'phx_leave') {
        conn.topics.delete(topic)
        reply({})
        say(conn, JSON.stringify([joinRef, null, topic, 'phx_close', {}]))
      }
    }
    const binary = (data: Buffer) => {
      const { topic, event, body } = readPush(data)
      if (!conn.topics.has(topic)) return
      it.heard.push({ topic, event, payload: JSON.parse(decoder.decode(body)) })
      const out = writeBroadcast(topic, event, body)
      for (const c of it.conns) if (c !== conn && c.topics.has(topic)) say(c, out)
    }

    let buffer = Buffer.alloc(0)
    socket.on('data', (chunk: Buffer) => {
      if (conn.dead) return
      buffer = Buffer.concat([buffer, chunk])
      for (;;) {
        if (buffer.length < 2) return
        const op = buffer[0] & 15
        let len = buffer[1] & 127
        let at = 2
        if (len === 126) {
          if (buffer.length < 4) return
          len = buffer.readUInt16BE(2)
          at = 4
        } else if (len === 127) {
          if (buffer.length < 10) return
          len = Number(buffer.readBigUInt64BE(2))
          at = 10
        }
        if (buffer.length < at + 4 + len) return
        const mask = buffer.subarray(at, at + 4)
        const body = Buffer.from(buffer.subarray(at + 4, at + 4 + len))
        for (let i = 0; i < body.length; i++) body[i] ^= mask[i & 3]
        buffer = buffer.subarray(at + 4 + len)
        if (op === 8) {
          socket.end(Buffer.from([0x88, 0]))
          return
        }
        if (op === 1) text(body.toString())
        else if (op === 2) binary(body)
      }
    })
  })
  await new Promise<void>((ready) => http.listen(port, '127.0.0.1', ready))
  it.url = `http://127.0.0.1:${(http.address() as AddressInfo).port}`
  return it
}
