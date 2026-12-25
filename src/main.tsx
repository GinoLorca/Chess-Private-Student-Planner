import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { live } from './lib/live'
import { liveRoom } from './lib/live/room'
import { restoreOnLaunch } from './lib/resume'
import { bringInGlass } from './lib/skins'
import { holdUpdates, startUpdates } from './lib/updates'

/** What a student's link opens (App.tsx), apart from the coach's app. */
const LINK = '#/solve/'
const isLink = () => `${window.location.hash}/`.startsWith(LINK)
const link = isLink()

if (!link) {
  // Reopened after iOS closed the app in the background: back to the screen
  // it was on, before anything draws (see src/lib/resume.ts).
  restoreOnLaunch()
  // And on with the live lesson that was going on: the student is waiting for the board.
  live.resume()
}

// The theme index.html put on: its board's picture, for the first board drawn.
bringInGlass()

// The service worker keeps the whole app on the device for offline use, and
// brings new versions of it: never in the middle of a live lesson, which any
// window of the coach's browser knows of (see src/lib/updates.ts).
holdUpdates(live.running)
startUpdates({ visitor: link && liveRoom(window.location.hash.slice(LINK.length)) !== null })

// A student's link pasted over the app's address, the other way round, or over another link.
window.addEventListener('hashchange', () => (link || isLink()) && window.location.reload())

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
