import { createClient } from '@supabase/supabase-js'

// ---------------------------------------------------------------------------
// The connection a live lesson runs over: a Supabase Realtime channel (no
// table, nothing stored), the same way on the coach's page and the student's.
//
// It has a client of its own, apart from the app's: signed in as no one, with
// quick heartbeats, and thrown away and made again whenever it looks dead. The
// library reconnects by itself too, but not while the page is hidden, and
// after a phone has slept it can take a while to notice. Whatever happens in
// between, `joined(true)` means messages go through from here on; both sides
// then say everything again (lib/live/host.ts, guest.ts), so nothing here
// needs to be kept or repeated.
// ---------------------------------------------------------------------------

export interface WireServer {
  url: string
  key: string
}

export interface WireHandlers {
  /** Connected (true) or not (false); told only when it changes. */
  joined: (on: boolean) => void
  message: (raw: unknown) => void
}

export interface Wire {
  /** Say something to everyone else in the room. Nothing happens while not connected. */
  send: (msg: unknown) => void
  close: () => void
}

/** The server is asked for a sign of life this often. */
const HEARTBEAT = 5000
/** Nothing at all heard for this long on a connection that should be up: it isn't. */
const SILENT = 12_000
/** Not connected after this long: start afresh. */
const STUCK = 10_000
/** Back from sleep, or on another network: how long a connection that claims to be up has to prove it. */
const PROVE = 2500
/** A page's timers ran late by this much: it was asleep. */
const SLEPT = 8000

/** `server` null: no backend (the demo), pages of the same browser hear each other. */
export function openWire(server: WireServer | null, room: string, on: WireHandlers): Wire {
  return server ? overRealtime(server, `live-${room}`, on) : overThisBrowser(`live-${room}`, on)
}

function overRealtime(server: WireServer, topic: string, on: WireHandlers): Wire {
  let line: ReturnType<typeof dial> | null = null
  let up = false
  let closed = false
  let dialledAt = 0
  let heardAt = 0
  /** When it must have been heard from by (0: not being asked). */
  let proveBy = 0
  let checkedAt = Date.now()

  const heard = () => {
    heardAt = Date.now()
    proveBy = 0
  }
  const set = (now: boolean) => {
    if (now === up || closed) return
    up = now
    on.joined(up)
  }

  function dial() {
    // Every frame that arrives counts as a sign of life, whatever it is.
    class Socket extends WebSocket {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols)
        this.addEventListener('message', () => line === mine && heard())
      }
    }
    const client = createClient(server.url, server.key, {
      // No sign-in: the coach's page joins as the student's does, with the public key.
      accessToken: async () => server.key,
      realtime: {
        transport: Socket,
        heartbeatIntervalMs: HEARTBEAT,
        timeout: 8000,
        reconnectAfterMs: (tries: number) => [300, 1000, 2000][tries - 1] ?? 5000,
      },
    })
    const channel = client.channel(topic, { config: { broadcast: { self: false } } })
    const mine = { client, channel }
    channel.on('broadcast', { event: 'live' }, ({ payload }: { payload: unknown }) => {
      if (line === mine && !closed) on.message(payload)
    })
    channel.subscribe((status) => {
      if (line === mine) set(status === 'SUBSCRIBED')
    })
    return mine
  }

  function start() {
    const old = line
    line = null
    set(false)
    dialledAt = Date.now()
    proveBy = 0
    line = dial()
    if (old) hangUp(old)
  }

  /** Still there? Ask the server, and give it a moment to answer. */
  function prove() {
    if (proveBy || !line) return
    proveBy = Date.now() + PROVE
    line.client.realtime.push({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: `prove${proveBy}` })
    window.setTimeout(check, PROVE + 50)
  }

  /** The page is back in sight, or the network changed. */
  function wake() {
    if (closed) return
    checkedAt = Date.now()
    if (up) prove()
    // One just started is left to finish.
    else if (Date.now() - dialledAt > 1500) start()
  }

  function check() {
    if (closed) return
    const now = Date.now()
    const slept = now - checkedAt > SLEPT
    checkedAt = now
    if (proveBy && now >= proveBy) start()
    else if (slept) wake()
    else if (up ? now - heardAt > SILENT : now - dialledAt > STUCK) start()
  }

  const seen = () => document.visibilityState === 'visible' && wake()
  const lost = () => up && prove()
  const timer = window.setInterval(check, 1000)
  document.addEventListener('visibilitychange', seen)
  window.addEventListener('pageshow', wake)
  window.addEventListener('online', wake)
  window.addEventListener('offline', lost)
  start()

  return {
    send: (msg) => {
      if (!up || !line || !line.client.realtime.isConnected()) return
      void line.channel.send({ type: 'broadcast', event: 'live', payload: msg }).catch(() => undefined)
    },
    close: () => {
      if (closed) return
      closed = true
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', seen)
      window.removeEventListener('pageshow', wake)
      window.removeEventListener('online', wake)
      window.removeEventListener('offline', lost)
      if (line) hangUp(line)
      line = null
    },
  }
}

/**
 * Close a connection for good. One the library was in the middle of closing
 * itself (to reopen it) ignores the first call, so it's told again.
 */
function hangUp({ client }: { client: { realtime: { disconnect: () => Promise<unknown> } } }) {
  const close = () => void client.realtime.disconnect().catch(() => undefined)
  close()
  for (const later of [2500, 10_000]) window.setTimeout(close, later)
}

// ---------- The demo, and its tests ----------

/** What a test can do to the demo's connection: lose, double and delay messages, or cut it. */
export interface WireFaults {
  loss?: number
  twice?: number
  min?: number
  max?: number
  cut?: boolean
}

function overThisBrowser(name: string, on: WireHandlers): Wire {
  const bc = new BroadcastChannel(name)
  let faults: WireFaults = {}
  let up = false
  let closed = false
  const set = (now: boolean) => {
    if (now === up || closed) return
    up = now
    on.joined(up)
  }
  bc.onmessage = (e: MessageEvent<unknown>) => up && !closed && on.message(e.data)
  window.setTimeout(() => set(!faults.cut), 0)
  ;(window as unknown as { __liveFaults?: (f: WireFaults) => void }).__liveFaults = (f) => {
    faults = f
    set(!f.cut)
  }
  return {
    send: (msg) => {
      if (!up || closed) return
      for (let copies = Math.random() < (faults.twice ?? 0) ? 2 : 1; copies > 0; copies--) {
        if (Math.random() < (faults.loss ?? 0)) continue
        const wait = (faults.min ?? 0) + Math.random() * ((faults.max ?? 0) - (faults.min ?? 0))
        if (wait > 0) window.setTimeout(() => !closed && bc.postMessage(msg), wait)
        else bc.postMessage(msg)
      }
    },
    close: () => {
      closed = true
      bc.close()
    },
  }
}
