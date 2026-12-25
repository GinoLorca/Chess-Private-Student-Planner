import { createClient } from '@supabase/supabase-js'
import { onTick } from './ticker.ts'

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
  /** In sight and on a network, yet not connected for half a minute, whatever was tried: perhaps the page itself needs a fresh start. Said again until it is. `connect` tries a new connection at once. */
  stuck?: (connect: () => void) => void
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
/** Not connected after this long: start afresh, with more patience each time (a slow line may need it). */
const STUCK = [10_000, 15_000, 25_000, 40_000]
/** Back from sleep, or on another network: how long a connection that claims to be up has to prove it. */
const PROVE = 2500
/** Nothing happened on the page for this long: it was asleep. After a long sleep the connection is gone for sure. */
const SLEPT = 8000
const SLEPT_LONG = 60_000
/** Awake and still not connected after this long: see `stuck`. */
const HOPELESS = 30_000

/** `server` null: no backend (the demo), pages of the same browser hear each other. */
export function openWire(server: WireServer | null, room: string, on: WireHandlers): Wire {
  return server ? overRealtime(server, `live-${room}`, on) : overThisBrowser(`live-${room}`, on)
}

function overRealtime(server: WireServer, topic: string, on: WireHandlers): Wire {
  let line: ReturnType<typeof dial> | null = null
  /** What the library says of the connection. */
  let subscribed = false
  /** The page was asleep: whether it still is what the library says has to be seen first. */
  let doubted = false
  let up = false
  let closed = false
  /** Attempts in a row that came to nothing, and those of them that had all the time they were given. */
  let failed = 0
  let ranOut = 0
  let downSince = Date.now()
  let dialledAt = 0
  let heardAt = 0
  let checkedAt = Date.now()
  /** The sign of life asked for, and when it must have come by. */
  let proof: { ref: string; by: number } | null = null

  function tell() {
    const now = subscribed && !doubted
    if (now === up || closed) return
    up = now
    if (up) failed = ranOut = 0
    else downSince = Date.now()
    on.joined(up)
  }

  function dial() {
    // Every frame that arrives counts as a sign of life, whatever it is; the one asked for by name is proof.
    class Socket extends WebSocket {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols)
        this.addEventListener('message', (e: MessageEvent<unknown>) => {
          if (line !== mine || closed) return
          noticeSleep()
          if (line !== mine) return
          heardAt = Date.now()
          if (proof && typeof e.data === 'string' && e.data.includes(proof.ref)) {
            proof = null
            doubted = false
            tell()
          }
        })
      }
    }
    const client = createClient(server.url, server.key, {
      // No sign-in: the coach's page joins as the student's does, with the public key.
      accessToken: async () => server.key,
      realtime: {
        transport: Socket,
        heartbeatIntervalMs: HEARTBEAT,
        timeout: 8000,
        reconnectAfterMs: (n: number) => [300, 1000, 2000][n - 1] ?? 5000,
      },
    })
    const channel = client.channel(topic, { config: { broadcast: { self: false } } })
    const mine = { client, channel }
    channel.on('broadcast', { event: 'live' }, ({ payload }: { payload: unknown }) => {
      if (line === mine && !closed) on.message(payload)
    })
    channel.subscribe((status) => {
      if (line !== mine || closed) return
      subscribed = status === 'SUBSCRIBED'
      if (subscribed) {
        heardAt = Date.now()
        proof = null
        doubted = false
      }
      tell()
      // Out of sight the library doesn't reconnect, and a page's repeating timers run once a minute there; a single one set right now does run.
      if (!subscribed && document.visibilityState !== 'visible') window.setTimeout(() => line === mine && !subscribed && wake(), Math.min(1600 * (failed + 1), 10_000))
    })
    return mine
  }

  function start() {
    const old = line
    line = null
    if (old && !subscribed) {
      failed += 1
      if (Date.now() - dialledAt > patience()) ranOut += 1
    }
    subscribed = false
    doubted = false
    proof = null
    tell()
    dialledAt = Date.now()
    line = dial()
    if (old) hangUp(old)
  }
  const patience = () => STUCK[Math.min(ranOut, STUCK.length - 1)]

  /** Still there? Ask the server, and give it a moment to answer. */
  function prove() {
    if (proof || !line) return
    proof = { ref: `prove${Date.now()}`, by: Date.now() + PROVE }
    line.client.realtime.push({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: proof.ref })
    window.setTimeout(check, PROVE + 50)
  }

  /**
   * First on anything that happens: was the page asleep until now? Then what
   * it knows is old, and the connection may be gone without a word: nobody is
   * told it's up before it has shown that it is.
   */
  function noticeSleep() {
    const now = Date.now()
    const gap = now - Math.max(checkedAt, heardAt, dialledAt)
    checkedAt = now
    if (gap < SLEPT) return
    downSince = now
    if (proof) return
    if (gap > SLEPT_LONG) return start()
    if (!subscribed) return
    doubted = true
    tell()
    prove()
  }

  /** The page is back in sight, or the network changed. */
  function wake() {
    if (closed) return
    noticeSleep()
    if (subscribed) prove()
    // One just started is left to finish.
    else if (Date.now() - dialledAt > 1500) start()
  }

  function check() {
    if (closed) return
    noticeSleep()
    const now = Date.now()
    // While an answer is awaited, only that counts: after a sleep everything else is long ago.
    if (proof) {
      if (now >= proof.by) start()
    } else if (subscribed ? now - heardAt > SILENT : now - dialledAt > patience()) start()
    if (!up && now - downSince > HOPELESS && navigator.onLine !== false && document.visibilityState === 'visible') on.stuck?.(wake)
  }

  const seen = () => document.visibilityState === 'visible' && wake()
  const lost = () => subscribed && prove()
  const rest = onTick(check)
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
      rest()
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
