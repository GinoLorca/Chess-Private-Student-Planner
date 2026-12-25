import { useSyncExternalStore } from 'react'
import { ARCADE_THEMES } from './arcadeThemes.generated'
import type { PieceSetId } from './pieceSets'

/**
 * Skins: the app's own Folder look, plus the Chess Arcade skins ported token
 * for token. A skin sets colours, page background, board squares, piece
 * treatment, display font and corner radii; the layout never changes. The
 * newer Arcade themes also bring artwork, pieces of their own and sounds.
 */
export interface Skin {
  id: string
  label: string
  description: string
  /** The piece set Chess Arcade pairs with this skin: choosing the skin puts it on (see piecesFor). */
  suggestedPieceSet: PieceSetId
  /** Nocturnal by nature: its light mode is already dark chrome. */
  dark?: boolean
  /** Ships a picture of its own for the page (public/skins/<id>-bg.svg); a switch puts its pattern back. */
  art?: boolean
}

export const FOLDER_SKIN = 'folder'

// Folder is the app's own; every other skin is a Chess Arcade theme, generated
// by scripts/import-arcade-themes.mjs (see src/lib/arcadeThemes.generated.ts).
export const SKINS: Skin[] = [
  { id: FOLDER_SKIN, label: 'Folder', description: 'Manila folders, index cards, a sticky note. The default.', suggestedPieceSet: 'classic' },
  ...ARCADE_THEMES.map(({ id, label, description, suggestedPieceSet, dark, art }) => ({ id, label, description, suggestedPieceSet, dark, art })),
]

export function isSkinId(value: string): boolean {
  return SKINS.some((s) => s.id === value)
}

export const SKIN_STORAGE_KEY = 'skin'

/** Put the skin on <html> (or take it off for the Folder look) and remember it for the next launch. */
export function applySkin(id: string) {
  const root = document.documentElement
  if (id === FOLDER_SKIN || !isSkinId(id)) root.removeAttribute('data-skin')
  else root.setAttribute('data-skin', id)
  bringInGlass()
  try {
    localStorage.setItem(SKIN_STORAGE_KEY, id)
  } catch {
    // remembered only for this launch
  }
}

let glassFor: string | null = null

/**
 * A see-through board (Grand Theft's glass) shows plain squares until its own picture is in, on a slow
 * connection or a student's first look: the scene behind it, alone, would hide them. Called for the skin
 * on <html>, at launch too, so the glass is there with the first board.
 */
export function bringInGlass(tries = 0) {
  const root = document.documentElement
  const id = root.getAttribute('data-skin')
  if (glassFor === id && !tries) return // in already, or on its way
  glassFor = id
  if (root.getAttribute('data-glass') !== id) root.removeAttribute('data-glass')
  const pictures = ARCADE_THEMES.find((t) => t.id === id)?.glass
  if (!id || !pictures) return
  const still = () => root.getAttribute('data-skin') === id
  Promise.all(
    pictures.map((src) => {
      const picture = new Image()
      picture.src = src
      return picture.decode()
    }),
  ).then(
    () => still() && root.setAttribute('data-glass', id),
    () => setTimeout(() => still() && bringInGlass(tries + 1), Math.min(60_000, 4000 * 2 ** tries)), // no connection: try again
  )
}

const fetched = new Set<string>()

/**
 * Fetch the pictures of the theme that's on, once a launch, when the page is
 * quiet. The service worker keeps them, so the theme is whole with no
 * connection, by day and by night, not only the pictures seen so far.
 */
export function keepPictures(id: string) {
  if (fetched.has(id) || !navigator.serviceWorker?.controller) return
  fetched.add(id)
  const pictures = ARCADE_THEMES.find((t) => t.id === id)?.pictures ?? []
  setTimeout(() => {
    for (const url of pictures) void fetch(url).catch(() => {}) // no connection: the ones already kept stay
  }, 3000)
}

// ---------------------------------------------------------------------------
// The pieces a skin comes with: the ones last used with it, as this device saw
// them, else the set Chess Arcade pairs with it. So trying a theme on and going
// back brings back the pieces too.
// ---------------------------------------------------------------------------

const SKIN_PIECES_STORAGE_KEY = 'skin-pieces'

function readSkinPieces(): Record<string, unknown> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(SKIN_PIECES_STORAGE_KEY) ?? '{}')
    return saved && typeof saved === 'object' ? { ...saved } : {}
  } catch {
    return {}
  }
}

/** `picked`: chosen here just now, rather than arrived with the account's settings. */
export function rememberPieces(skin: string, pieceSetId: string, picked = false) {
  const saved = readSkinPieces()
  if (saved[skin] === pieceSetId) return
  // A theme put on by a device that didn't know the pieces used with it arrives with the set it
  // suggests; that says nothing about the ones picked here.
  if (!picked && saved[skin] && SKINS.find((s) => s.id === skin)?.suggestedPieceSet === pieceSetId) return
  try {
    localStorage.setItem(SKIN_PIECES_STORAGE_KEY, JSON.stringify({ ...saved, [skin]: pieceSetId }))
  } catch {
    // the skin comes back with Arcade's pick instead
  }
}

/** `known` says whether a remembered set still exists (an imported one can be deleted). */
export function piecesFor(skin: string, known: (pieceSetId: string) => boolean): string {
  const saved = readSkinPieces()[skin]
  if (typeof saved === 'string' && known(saved)) return saved
  return SKINS.find((s) => s.id === skin)?.suggestedPieceSet ?? 'classic'
}

// ---------------------------------------------------------------------------
// Artwork or pattern, per skin, per device: a skin with art shows its picture
// unless switched to its pattern here. Kept on <html> as data-art-off, a
// space-separated list of skin ids, so the CSS can pick (and index.html can
// set it before first paint).
// ---------------------------------------------------------------------------

export const ART_OFF_STORAGE_KEY = 'skin-art-off'
const ART_EVENT = 'skin-art-change'

function readArtOff(): string {
  try {
    return localStorage.getItem(ART_OFF_STORAGE_KEY) ?? ''
  } catch {
    return document.documentElement.getAttribute('data-art-off') ?? ''
  }
}

export function artOff(skin: string): boolean {
  return readArtOff().split(' ').includes(skin)
}

export function setArtOff(skin: string, off: boolean) {
  const ids = readArtOff()
    .split(' ')
    .filter((id) => id && id !== skin)
  if (off) ids.push(skin)
  const value = ids.join(' ')
  try {
    localStorage.setItem(ART_OFF_STORAGE_KEY, value)
  } catch {
    // held on the page for this visit
  }
  if (value) document.documentElement.setAttribute('data-art-off', value)
  else document.documentElement.removeAttribute('data-art-off')
  window.dispatchEvent(new Event(ART_EVENT))
}

/** Whether a skin is showing its pattern instead of its artwork on this device. */
export function useArtOff(skin: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener(ART_EVENT, cb)
      window.addEventListener('storage', cb)
      return () => {
        window.removeEventListener(ART_EVENT, cb)
        window.removeEventListener('storage', cb)
      }
    },
    () => artOff(skin),
    () => false,
  )
}
