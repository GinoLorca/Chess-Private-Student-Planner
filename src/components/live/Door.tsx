import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import clsx from 'clsx'
import { MAX_NAME, cleanName, seatOf } from '../../lib/live/group'
import type { GuestGroup } from '../../lib/live/guest'
import type { Visit, VisitView } from '../../lib/live/visit'
import { NOBODY, connection, upper, type Words } from '../../lib/live/words'
import { AWAKE_FOR, useJustBack, useSlow } from '../../hooks/useMoments'
import { useWakeLock } from '../../hooks/useWakeLock'
import { Button } from '../ui/Button'
import { Big, JoinOnZoom, Light, Small, Title, ZOOM_HELP, type ZoomPart } from './StudentParts'

// What a student sees before the board: a child's first name in a group, the
// way to Zoom, and the wait for the coach.

const mouse = () => window.matchMedia('(pointer: fine)').matches

/** In the upper half of the screen: a phone's keyboard takes the lower one. */
const Card = ({ under, children }: { under?: ReactNode; children: ReactNode }) => (
  <main className="min-h-svh touch-pan-y px-5 pt-[calc(env(safe-area-inset-top)+clamp(0.75rem,9svh,5.25rem))] pb-6">
    <div className="mx-auto w-full max-w-sm rounded-2xl border border-line bg-surface px-[1.375rem] py-6 shadow-card">{children}</div>
    {under}
  </main>
)

/**
 * Under "Join on Zoom". Back at the board before the coach is heard would be too early: a phone soon shuts Zoom
 * down behind another app while its sound isn't connected. (On a computer Zoom's own page is in front then.)
 */
function ZoomWords({ zoom }: { zoom: ZoomPart }) {
  const opens = mouse() ? 'Zoom opens in a new tab. When you hear your coach, come back to the tab “Chessboard”.' : 'Zoom opens. When you hear your coach, come back here for the board.'
  // (Nothing has come in front of the page. On an iPad that may be because Zoom is beside it.)
  const unopened = `Can you see Zoom? Press “I’m on Zoom already”. If not, ${ZOOM_HELP}`
  // (In a <span>: a browser that translates the page puts its own words in, and bare ones wouldn't change any more.)
  return <span>{zoom.unopened ? unopened : opens}</span>
}

// (Not the form's own button: that's what the keyboard's own key would press.)
const OnZoomAlready = ({ onClick }: { onClick: () => void }) => (
  <Button type="button" size="lg" block className="mt-3.5 !text-[16px]" onClick={onClick}>
    <span>I’m on Zoom already</span>
  </Button>
)

/** One student's lesson, before they're on Zoom. */
export function ZoomDoor({ zoom }: { zoom: ZoomPart }) {
  return (
    <Card>
      <Title>Your chess lesson is on Zoom.</Title>
      <JoinOnZoom
        link={zoom.link}
        className="mt-4"
        onGo={() => {
          zoom.onGo()
          return true
        }}
      />
      <p role="status" className="mt-3.5 text-[14px] leading-snug text-ink-2">
        <ZoomWords zoom={zoom} />
      </p>
      <OnZoomAlready onClick={zoom.onThere} />
    </Card>
  )
}

/** "What's your first name?", or one tap on a device that knows it; with Zoom first, on the way there. The same before the lesson has begun: the name goes in as it does. */
export function Door({
  visit,
  view,
  group,
  zoom,
  onIn,
  onBack,
  onLook,
}: {
  visit: Visit
  view: VisitView
  /** Null: the lesson hasn't begun. */
  group: GuestGroup | null
  zoom: ZoomPart | null
  onIn: () => void
  /** They have a name already, and are here to change it. */
  onBack: (() => void) | null
  onLook: (() => void) | null
}) {
  const me = group?.who ?? null
  const was = me?.name ?? view.early
  const toZoom = zoom?.first === true
  const isTaken = (name: string) => seatOf(name) !== me?.seat && group?.seats.includes(seatOf(name)) === true
  // (The name they gave before the lesson, when it couldn't go in by itself: somebody of that name is there.)
  const refused = group ? view.early : null
  const [known, setKnown] = useState(() => (onBack || refused ? null : (me?.name ?? view.early ?? visit.knownName())))
  const [asking, setAsking] = useState<'name' | 'known' | 'twin'>(refused ? 'twin' : known ? 'known' : 'name')
  const [typed, setTyped] = useState(refused ?? '')
  const [hint, setHint] = useState<string | null>(null)
  const box = useRef<HTMLInputElement>(null)
  const join = useRef<HTMLAnchorElement>(null)
  const trouble = connection(view, useJustBack())
  // (With its capital: on a computer nothing puts it there while typing.)
  const name = cleanName((asking === 'known' && known ? known : typed).trim().replace(/^\p{L}/u, (letter) => letter.toUpperCase()))

  const goIn = () => {
    if (visit.enter(name)) onIn()
  }
  /** False: there's no name yet. */
  const enter = () => {
    if (!name) {
      setHint('Type your first name here.')
      box.current?.focus()
      return false
    }
    if (isTaken(name)) {
      setTyped(name)
      setAsking('twin')
    } else goIn()
    return true
  }
  /** Zoom opens in any case: whose name it is can wait until they're back. */
  const go = () => {
    if (name) zoom?.onGo()
    return enter()
  }
  const isThere = () => {
    if (name) zoom?.onThere()
    enter()
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    // (The keyboard's own key does what the button does.)
    if (toZoom) join.current?.click()
    else enter()
  }
  return (
    <Card
      under={
        trouble && (
          <div role="status" className="mx-auto mt-3 flex w-full max-w-sm items-center gap-3 rounded-xl border border-line bg-surface px-4 py-2.5 text-[14px] leading-snug text-ink-2 shadow-card">
            <Light tone={trouble.tone} className={clsx('h-3 w-3 shrink-0 rounded-full', trouble.tone === 'wait' && 'animate-pulse')} />
            <p>
              <span className="font-semibold text-ink">{trouble.text}</span> <span>{trouble.more}</span>
            </p>
            {view.closed && (
              <Button variant="primary" className="ml-auto" onClick={visit.join}>
                Join again
              </Button>
            )}
          </div>
        )
      }
    >
      {asking === 'known' && known && (
        <>
          <Title>Hi, {known}!</Title>
          {toZoom ? (
            <>
              <JoinOnZoom link={zoom.link} className="mt-4" onGo={go} />
              <p role="status" className="mt-3.5 text-[14px] leading-snug text-ink-2">
                <ZoomWords zoom={zoom} />
              </p>
              <OnZoomAlready onClick={isThere} />
            </>
          ) : (
            <Big className="mt-4" onClick={enter}>
              I’m in!
            </Big>
          )}
          <Small onClick={() => setAsking('name')}>I’m not {known}</Small>
        </>
      )}
      {asking === 'twin' && (
        <>
          <Title>{name} is already here.</Title>
          <p className="mt-1.5 text-[17px] text-ink">Is that you on another screen?</p>
          <div className="mt-4 grid grid-cols-[3fr_2fr] gap-2">
            <Big
              onClick={() => {
                setKnown(name)
                setAsking('known')
                goIn()
              }}
            >
              Yes, that’s me
            </Big>
            <Button
              size="lg"
              className="!text-[17px]"
              onClick={() => {
                setAsking('name')
                setHint(`Add a letter, like ${name.slice(0, MAX_NAME - 3)} B.`)
              }}
            >
              No
            </Button>
          </div>
        </>
      )}
      {asking === 'name' && (
        <form onSubmit={submit}>
          {/* (Room for two lines from the start: with its own font, which comes a moment later, it may need them, and the box would slip down under a finger.) */}
          <Title id="first-name" className="flex min-h-[2.4em] items-end">
            Hi! What’s your first name?
          </Title>
          <input
            ref={box}
            aria-labelledby="first-name"
            aria-describedby="first-name-hint"
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value)
              setHint(null)
            }}
            // (Typed at once where there's a keyboard; on a phone it would come up by itself.)
            autoFocus={hint !== null || mouse()}
            maxLength={MAX_NAME * 2}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="words"
            spellCheck={false}
            enterKeyHint="go"
            className="mt-4 mb-3 block h-14 w-full rounded-xl border-2 border-accent bg-surface px-4 text-[20px] text-ink outline-none focus-visible:ring-4 focus-visible:ring-accent/25"
          />
          {toZoom ? <JoinOnZoom ref={join} link={zoom.link} onGo={go} /> : <Big type="submit">I’m in!</Big>}
          <p id="first-name-hint" role={hint ? 'alert' : undefined} className={clsx('mt-3.5 text-[14px] leading-snug', hint ? 'font-semibold text-ink' : 'text-ink-2')}>
            {hint ?? (toZoom ? <ZoomWords zoom={zoom} /> : 'Your coach sees your name. The others see it when you’re at the board.')}
          </p>
          {toZoom && <OnZoomAlready onClick={isThere} />}
          {onBack && was && <Small onClick={onBack}>I’m still {was}</Small>}
        </form>
      )}
      {onLook && (
        <p className="mt-3 border-t border-line pt-3 text-[14px] leading-snug text-ink-2">
          This is your own look. Type a name to try it as a child, or{' '}
          <button type="button" className="font-semibold text-ink underline underline-offset-2" onClick={onLook}>
            just look on
          </button>
          .
        </p>
      )}
    </Card>
  )
}

/** Still nobody there after this long: a word on what to do. */
const SLOW = 20_000

/** The wait for the first board. */
export function Lobby({
  visit,
  view,
  opening = false,
  name = null,
  zoomLink = null,
  onName,
}: {
  visit: Visit
  view: VisitView
  /** It isn't settled yet what the page opens with. */
  opening?: boolean
  /** Given already, in a group. */
  name?: string | null
  zoomLink?: string | null
  onName?: () => void
}) {
  const idle = useSlow(view.phase === 'waiting' || view.phase === 'connecting', AWAKE_FOR)
  useWakeLock(!idle && !view.closed)
  const slow = useSlow(true, SLOW)
  const connecting = opening || view.phase === 'connecting'
  // (From when it began: back from Zoom, a phone has to connect again.)
  const late = useSlow(connecting, SLOW)
  const words: Words = view.closed
    ? NOBODY
    : connecting
      ? { tone: 'wait', text: 'Opening your board…', more: late ? 'This is taking a while. Check that this device is on the internet.' : undefined }
      : {
          tone: 'good',
          text: name ? `You’re in, ${name}! Waiting for your coach.` : 'You’re in! Waiting for your coach.',
          // (Not "stay here": with a phone the lesson begins in Zoom.)
          more: zoomLink ? 'Wait in Zoom until you hear them. The board comes up here by itself.' : slow ? 'Your board shows up here by itself. Stay on this page.' : undefined,
        }
  return (
    <main className="grid min-h-svh touch-pan-y place-items-center px-6">
      <div className="w-full max-w-sm rounded-2xl border border-line bg-surface p-6 text-center shadow-card">
        <Light tone={words.tone} className={clsx('mx-auto mb-4 block h-3.5 w-3.5 rounded-full', !view.closed && 'animate-pulse')} />
        <h1 role="status" className="text-[20px] leading-snug font-bold text-ink">
          {words.text}
        </h1>
        {words.more && <p className="mt-2 text-[15px] text-ink-2">{words.more}</p>}
        {view.closed && (
          <Button variant="primary" size="lg" block className="mt-4" onClick={visit.join}>
            Join again
          </Button>
        )}
        {zoomLink && !view.closed && (
          <>
            <JoinOnZoom link={zoomLink} className="mt-4">
              Open Zoom
            </JoinOnZoom>
            <p className="mt-3 text-[13px] leading-snug text-ink-2">Zoom doesn’t open? {upper(ZOOM_HELP)}</p>
          </>
        )}
        {name && onName && (
          <button type="button" onClick={onName} className="mt-2 -mb-2 py-2.5 text-[14px] font-semibold text-ink-2 hover:text-ink">
            Not {name}?
          </button>
        )}
      </div>
    </main>
  )
}
