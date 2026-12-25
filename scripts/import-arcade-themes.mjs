#!/usr/bin/env node
/**
 * Chess Arcade → this app: every theme, straight from Arcade's own source.
 *
 *   npm run arcade:import -- --from <chess-arcade checkout, or its index.html> [--check] [--prune]
 *
 * Reads Chess Arcade's single-file app and (re)writes, for every theme it has:
 *
 *   src/skins.arcade.css               colours for light and dark, bridged onto this app's tokens;
 *                                      the page pattern and artwork; board squares, last move and
 *                                      frame; piece treatment and colours; display and body fonts
 *   src/lib/arcadeThemes.generated.ts  the themes Settings lists, which ship artwork, colour the
 *                                      Theme Staunton pieces or bring sounds, and their analysis-board
 *                                      colours
 *   public/skins/<id>-bg.(svg|jpg)     artwork, where Arcade ships some
 *   public/skins/<id>/*.(svg|webp)     the theme's big pictures (its wall, its board): Arcade keeps
 *                                      them inside its stylesheet; here a device fetches them only
 *                                      when the theme is on
 *   public/sounds/themes/<id>/*.mp3    each theme's sounds (public/sounds/*.mp3: the defaults); an
 *                                      event Arcade points at another of them is shared, not copied
 *   index.html                         the Google Fonts the themes use
 *   src/lib/pieceSets/arcade.generated.ts   Arcade's piece sets this app doesn't have its own copy
 *                                      of (Settings → Piece style), each SVG tagged with its code;
 *   src/lib/pieceSets/arcade.generated.css  the CSS variables those sets read (Rim Light's cream) and
 *                                      a set's own dress (Court Cards' suits, gilt and laminate)
 *
 * The app's own touches on a theme (its description, folder stamps and sticky note, corners, how
 * much its wall is dimmed under text) come from scripts/arcade-themes.config.json. A theme Arcade
 * has that isn't in the config imports with defaults, so a new one shows up with no setup.
 *
 *   --check  report what's new or out of date, change nothing (exits 1 when anything is)
 *   --prune  delete artwork and sounds Arcade no longer ships (otherwise they're only listed)
 *   --only pieces | themes   write only the piece sets, or only the themes (default: both)
 *
 * No dependencies: Node 18+ only.
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const CONFIG_FILE = path.join(ROOT, 'scripts/arcade-themes.config.json')
const OUT_CSS = 'src/skins.arcade.css'
const OUT_TS = 'src/lib/arcadeThemes.generated.ts'
const OUT_PIECES = 'src/lib/pieceSets/arcade.generated.ts'
const OUT_PIECES_CSS = 'src/lib/pieceSets/arcade.generated.css'

// ---------------------------------------------------------------------------
// Arguments
// ---------------------------------------------------------------------------
const argv = process.argv.slice(2)
const flag = (name) => argv.includes(`--${name}`)
const option = (name) => {
  const i = argv.indexOf(`--${name}`)
  return i >= 0 ? argv[i + 1] : undefined
}
const fromArg = option('from')
if (!fromArg) {
  console.error('Usage: npm run arcade:import -- --from <chess-arcade checkout or index.html> [--check] [--prune]')
  process.exit(2)
}
const fromFile = fs.statSync(fromArg).isDirectory() ? path.join(fromArg, 'index.html') : fromArg
const html = fs.readFileSync(fromFile, 'utf8')
const config = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'))
const CHECK = flag('check')
const PRUNE = flag('prune')
const ONLY = option('only')
if (ONLY && ONLY !== 'pieces' && ONLY !== 'themes') {
  console.error('--only takes pieces or themes')
  process.exit(2)
}
const isPieceOutput = (rel) => rel === OUT_PIECES || rel === OUT_PIECES_CSS
const sourceHash = crypto.createHash('sha256').update(html).digest('hex').slice(0, 12)

// ---------------------------------------------------------------------------
// A small CSS reader: rules (with the @media they sit in), selector lists and
// declarations, skipping quoted strings so data: URLs can hold anything.
// ---------------------------------------------------------------------------
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '')

/** Index just past the brace that closes the one at `open`. */
function closeOf(text, open) {
  let depth = 0
  for (let i = open; i < text.length; i++) {
    const c = text[i]
    if (c === '"' || c === "'") {
      i = skipString(text, i)
      continue
    }
    if (c === '{') depth++
    else if (c === '}' && --depth === 0) return i + 1
  }
  return text.length
}
function skipString(text, at) {
  const q = text[at]
  for (let i = at + 1; i < text.length; i++) {
    if (text[i] === '\\') i++
    else if (text[i] === q) return i
  }
  return text.length
}
/** Split at top-level `sep` (not inside quotes, parentheses or brackets). */
function splitTop(text, sep) {
  const out = []
  let depth = 0
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '"' || c === "'") i = skipString(text, i)
    else if (c === '(' || c === '[') depth++
    else if (c === ')' || c === ']') depth--
    else if (c === sep && depth === 0) {
      out.push(text.slice(start, i))
      start = i + 1
    }
  }
  out.push(text.slice(start))
  return out.map((s) => s.trim()).filter(Boolean)
}
function parseRules(text, media = null) {
  const rules = []
  let i = 0
  while (i < text.length) {
    const open = nextBrace(text, i)
    if (open < 0) break
    const prelude = text.slice(i, open).split(';').pop().trim()
    const end = closeOf(text, open)
    const inner = text.slice(open + 1, end - 1)
    if (prelude.startsWith('@media') || prelude.startsWith('@supports')) rules.push(...parseRules(inner, prelude))
    else if (!prelude.startsWith('@')) rules.push({ selectors: splitTop(prelude.replace(/\s+/g, ' '), ','), body: inner, media })
    i = end
  }
  return rules
}
function nextBrace(text, from) {
  for (let i = from; i < text.length; i++) {
    if (text[i] === '"' || text[i] === "'") i = skipString(text, i)
    else if (text[i] === '{') return i
  }
  return -1
}
/** [property, value] pairs, in order. */
const declarations = (body) =>
  splitTop(body, ';')
    .map((d) => {
      const at = d.indexOf(':')
      return at < 0 ? null : [d.slice(0, at).trim(), d.slice(at + 1).trim().replace(/\s+/g, ' ')]
    })
    .filter(Boolean)

const css = stripComments([...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n'))
const rules = parseRules(css)

// ---------------------------------------------------------------------------
// JavaScript literals Arcade keeps its data in.
// ---------------------------------------------------------------------------
/** A JS string literal (or several joined with +) at `from`, decoded; and where it ended. */
function readJsStringAt(text, from) {
  let i = from
  let out = ''
  for (;;) {
    while (/\s/.test(text[i])) i++
    const q = text[i]
    if (q !== "'" && q !== '"') break
    const end = skipString(text, i)
    const raw = text.slice(i + 1, end)
    out += JSON.parse('"' + raw.replace(/\\'/g, "'").replace(/(?<!\\)"/g, '\\"') + '"')
    i = end + 1
    let j = i
    while (/\s/.test(text[j])) j++
    if (text[j] !== '+') break
    let k = j + 1
    while (/\s/.test(text[k])) k++
    if (text[k] !== "'" && text[k] !== '"') break
    i = k
  }
  return [out, i]
}
const readJsString = (text, from) => readJsStringAt(text, from)[0]
/** `{ key: value, ... }` read entry by entry: string values decoded, object values as their source text. */
function readMap(text, from) {
  const open = text.indexOf('{', from)
  const end = closeOf(text, open)
  const out = {}
  let i = open + 1
  while (i < end - 1) {
    // Commas, whitespace and comments between entries.
    for (;;) {
      const gap = /^(?:[\s,]+|\/\/[^\n]*|\/\*[\s\S]*?\*\/)/.exec(text.slice(i, i + 4000))
      if (!gap) break
      i += gap[0].length
    }
    const m = /^(?:(\w+)|'([^']+)'|"([^"]+)")\s*:\s*/.exec(text.slice(i, i + 200))
    if (!m) break
    const key = m[1] ?? m[2] ?? m[3]
    i += m[0].length
    if (text[i] === '{') {
      const close = closeOf(text, i)
      out[key] = text.slice(i, close)
      i = close
    } else if (text[i] === "'" || text[i] === '"') {
      const [value, next] = readJsStringAt(text, i)
      out[key] = value
      i = next
    } else {
      const stop = text.slice(i).search(/[,}\n]/)
      out[key] = text.slice(i, i + stop).trim()
      i += stop
    }
  }
  return out
}
const readStringMap = (text, from) => Object.fromEntries(Object.entries(readMap(text, from)).filter(([, v]) => !v.startsWith('{')))
const at = (marker) => {
  const i = html.indexOf(marker)
  if (i < 0) throw new Error(`Chess Arcade has no "${marker}" any more: the importer needs updating.`)
  return i + marker.length
}

const SKIN_LABEL = readStringMap(html, at('const SKIN_LABEL ='))
const THEME_IDS = Object.keys(SKIN_LABEL).filter((id) => id !== 'custom')

// Sounds: Arcade's defaults, and each theme's own set.
const SOUND_DATA = readStringMap(html, at('const SOUND_DATA ='))
const SKIN_SOUNDS = {}
{
  for (const [id, source] of Object.entries(readMap(html, at('const SKIN_SOUND_DEFAULTS =')))) {
    if (THEME_IDS.includes(id) && source.startsWith('{')) SKIN_SOUNDS[id] = readStringMap(source, 0)
  }
}
// An event Arcade points at another of a theme's sounds rather than storing it twice
// (SKIN_SOUND_DEFAULTS.uptown.solved = SKIN_SOUND_DEFAULTS.uptown.capture): shared here too.
const SKIN_SOUND_ALIASES = {}
for (const [, id, key, fromId, fromKey] of html.matchAll(/SKIN_SOUND_DEFAULTS\.(\w+)\.(\w+)\s*=\s*SKIN_SOUND_DEFAULTS\.(\w+)\.(\w+)\s*;/g)) {
  if (!THEME_IDS.includes(id) || !SKIN_SOUNDS[fromId]?.[fromKey]) continue
  if (fromId === id) (SKIN_SOUND_ALIASES[id] ??= {})[key] = fromKey
  else (SKIN_SOUNDS[id] ??= {})[key] = SKIN_SOUNDS[fromId][fromKey]
}

// Themes whose check is a full recording: a checking move plays it alone, as in Arcade (it was lost under the move's own).
const CHECK_ALONE = Object.keys(readMap(html, at('const CHECK_ALONE_SKINS =')))

// Artwork: Bauhaus and Game Boy's pictures, and any theme in THEME_ART_SVG.
const ART = {}
{
  const svgs = readStringMap(html, at('const THEME_ART_SVG ='))
  for (const [id, svg] of Object.entries(svgs)) ART[id] = { ext: 'svg', data: Buffer.from(svg) }
  for (const [id, name] of Object.entries(readMap(html, at('const THEME_ART =')))) {
    const start = at(`const ${name} =`)
    const statement = html.slice(start, html.indexOf(';', start))
    // Built at runtime from an SVG constant: 'data:image/svg+xml,' + encodeURIComponent(X).
    const ref = statement.match(/encodeURIComponent\((\w+)\)/)
    if (ref) {
      ART[id] = { ext: 'svg', data: Buffer.from(readJsString(html, at(`const ${ref[1]} =`))) }
      continue
    }
    const value = readJsString(html, start)
    if (value.startsWith('data:image/jpeg;base64,')) ART[id] = { ext: 'jpg', data: Buffer.from(value.split(',')[1], 'base64') }
    else if (value.startsWith('data:image/png;base64,')) ART[id] = { ext: 'png', data: Buffer.from(value.split(',')[1], 'base64') }
    else if (value.startsWith('data:image/svg+xml,')) ART[id] = { ext: 'svg', data: Buffer.from(decodeURIComponent(value.slice(19))) }
  }
}

// Fonts: Arcade's Google Fonts request, family by family.
const ARCADE_FONTS = {}
{
  const link = html.match(/https:\/\/fonts\.googleapis\.com\/css2\?([^"']+)/)
  for (const part of (link ? link[1] : '').split('&')) {
    if (!part.startsWith('family=')) continue
    const spec = part.slice(7)
    ARCADE_FONTS[decodeURIComponent(spec.split(':')[0].replace(/\+/g, ' '))] = spec
  }
}

// The pieces Arcade puts on with each theme, by this app's names for the sets.
const PAIRED = {}
for (const [id, set] of Object.entries(readStringMap(html, at('const PIECE_STYLE_DEFAULTS =')))) {
  PAIRED[id] = config.pieceSets?.[set] ?? set
}

// ---------------------------------------------------------------------------
// Big pictures. Arcade's newer themes keep theirs (a wall, a board's squares)
// in CSS variables as data: URLs, up to half a megabyte each. Here each one
// becomes a file under public/skins/<id>/, so the stylesheet every page loads
// stays small and a device fetches only the theme it shows.
// ---------------------------------------------------------------------------
const INLINE_MAX = 3000
const PICTURE_TYPES = { 'image/svg+xml': 'svg', 'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpg' }
const outputs = new Map() // path relative to ROOT -> Buffer|string
const pictures = new Map() // theme + content -> its address
function filePictures(id, name, value, variant = '', ground = '') {
  if (value.length < INLINE_MAX) return value
  return value.replace(/url\((["']?)data:([\w/+.-]+)([^,]*),([\s\S]*?)\1\)/g, (all, _quote, type, params, data) => {
    const ext = PICTURE_TYPES[type]
    if (all.length < INLINE_MAX || !ext) return all
    let bytes = params.includes(';base64') ? Buffer.from(data, 'base64') : Buffer.from(decodeURIComponent(data))
    if (ground) bytes = Buffer.from(onGround(id, bytes.toString('utf8'), ground))
    const key = `${id} ${crypto.createHash('sha256').update(bytes).digest('hex')}`
    let address = pictures.get(key)
    if (!address) {
      const plain = name.replace(/^--/, '')
      address = `/skins/${id}/${plain}.${ext}`
      if (outputs.has(`public${address}`)) address = `/skins/${id}/${plain}${variant || '-2'}.${ext}`
      if (outputs.has(`public${address}`)) throw new Error(`${id}: two different pictures want to be ${address}`)
      outputs.set(`public${address}`, bytes)
      pictures.set(key, address)
    }
    return `url('${address}')`
  })
}

/** An SVG with a colour painted behind it. */
function onGround(id, svg, color) {
  const open = /<svg[^>]*>/.exec(svg)
  if (!open) throw new Error(`${id}: the board's picture isn't an SVG, so its colour can't be painted into it`)
  const at = open.index + open[0].length
  return `${svg.slice(0, at)}<rect width='100%' height='100%' fill='${color}'/>${svg.slice(at)}`
}

/**
 * A board drawn as a picture over a plain colour (Stained Glass's panes over
 * their lead): the picture without the colour, and which picture file gets the
 * colour painted in, so that other squares can wait underneath it.
 */
function boardGround(id, picture, ...sets) {
  const layers = splitTop(picture, ',')
  const follow = (t, value) => {
    for (let name; (name = /^var\((--[\w-]+)\)$/.exec(String(value).trim())?.[1]) && t[name]; ) value = t[name]
    return String(value).trim()
  }
  if (layers.length < 2 || !hex(follow(sets[0], layers.at(-1)))) return { picture, grounds: {} }
  const grounds = {}
  for (const t of sets) {
    const color = follow(t, layers.at(-1))
    let name = /var\((--[\w-]+)\)/.exec(layers.at(-2))?.[1]
    for (let next; (next = /^var\((--[\w-]+)\)$/.exec(String(t[name] ?? '').trim())?.[1]); ) name = next
    if (!name || (grounds[name] ?? color) !== color) throw new Error(`${id}: can't tell which picture its board's colour goes with`)
    grounds[name] = color
  }
  return { picture: layers.slice(0, -1).join(', '), grounds }
}

// ---------------------------------------------------------------------------
// Which of a theme's CSS variables anything here reads. Arcade's themes set
// hundreds (a moving sky, weather, move hints); only the ones this app's own
// code or an imported rule uses come over, and whatever those are made of.
// ---------------------------------------------------------------------------
const namesIn = (text) => [...String(text).matchAll(/--[a-zA-Z][\w-]*/g)].map((m) => m[0])
const APP_NAMES = new Set()
{
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(file)
      else if (/\.(css|tsx?)$/.test(entry.name) && !/generated|skins\.arcade/.test(entry.name)) for (const n of namesIn(fs.readFileSync(file, 'utf8'))) APP_NAMES.add(n)
    }
  }
  walk(path.join(ROOT, 'src'))
}
/** The names in `seeds`, and every name their values lead to, in any of `sets`. */
function reachable(seeds, ...sets) {
  const seen = new Set()
  const queue = [...seeds]
  while (queue.length) {
    const name = queue.pop()
    if (seen.has(name)) continue
    seen.add(name)
    for (const t of sets) if (t[name]) queue.push(...namesIn(t[name]))
  }
  return seen
}

// ---------------------------------------------------------------------------
// Colours
// ---------------------------------------------------------------------------
/** Custom properties of every top-level rule whose only selector is exactly `selector`. */
function tokens(selector) {
  const out = {}
  for (const r of rules) {
    if (r.media || r.selectors.length !== 1 || r.selectors[0] !== selector) continue
    for (const [k, v] of declarations(r.body)) if (k.startsWith('--')) out[k] = v
  }
  return out
}
const scope = (id) => (id === 'felt' ? ':root:not([data-skin])' : `:root[data-skin="${id}"]`)
const lightOf = (id) => (id === 'felt' ? tokens(':root') : tokens(`:root[data-skin="${id}"]`))
const darkOf = (id) => (id === 'felt' ? tokens(':root[data-theme="dark"]') : tokens(`:root[data-skin="${id}"][data-theme="dark"]`))

// Felt is Arcade's default, so its colours sit in :root among the app's own
// settings: keep only the names some theme sets, and the felt pattern's own.
const THEME_KEYS = new Set(THEME_IDS.filter((id) => id !== 'felt').flatMap((id) => [...Object.keys(lightOf(id)), ...Object.keys(darkOf(id))]))
const filterFelt = (t) => Object.fromEntries(Object.entries(t).filter(([k]) => THEME_KEYS.has(k) || k.startsWith('--felt-')))

function hex(value) {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(value).trim())
  if (!m) return null
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1]
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
}
const luminance = (rgb) => {
  const [r, g, b] = rgb.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function contrast(a, b) {
  const x = hex(a)
  const y = hex(b)
  if (!x || !y) return 21
  const [l1, l2] = [luminance(x), luminance(y)].sort((p, q) => q - p)
  return (l1 + 0.05) / (l2 + 0.05)
}

/** Ink straight on the page background: the theme's ink, or its paper where the table is dark. Quiet words are nearer full strength on a picture. */
function pageInk(t, onPicture) {
  const onBg = contrast(t['--ink'], t['--bg']) >= 4.5 ? 'var(--ink)' : 'var(--surface)'
  const accent = ['--brass-text', '--brass', '--brass-soft'].find((k) => t[k] && contrast(t[k], t['--bg']) >= 3)
  return {
    '--on-bg': onBg,
    '--on-bg-2': `color-mix(in srgb, ${onBg} ${onPicture ? 88 : 72}%, var(--bg))`,
    '--accent-on-bg': accent ? `var(${accent})` : onBg,
  }
}

/** Words on an accent fill: the theme's ink for it, or white or black where that's hard to read (Felt and Game Boy by day). */
function accentInk(t) {
  if (contrast(t['--brass-ink'], t['--brass']) >= 4.5) return {}
  return { '--accent-ink': contrast('#ffffff', t['--brass']) >= contrast('#111111', t['--brass']) ? '#ffffff' : '#111111' }
}

// Arcade's colours onto this app's names. Accent fills are the theme's
// "brass"; accent text uses --brass-text where the theme has one. Repeated in
// the dark block: the app's own dark colours come later in the cascade.
const BRIDGE = {
  '--ink-2': 'var(--ink-soft)',
  '--ink-3': 'color-mix(in srgb, var(--ink-soft) 72%, var(--bg))',
  '--line-strong': 'color-mix(in srgb, var(--line) 70%, var(--ink))',
  '--surface-3': 'color-mix(in srgb, var(--surface-2) 82%, var(--ink))',
  '--accent': 'var(--brass)',
  '--accent-strong': 'var(--brass-text, color-mix(in srgb, var(--brass) 82%, var(--ink)))',
  '--accent-ink': 'var(--brass-ink)',
  '--accent-soft': 'color-mix(in srgb, var(--brass) 18%, var(--surface))',
  '--danger': 'var(--bad)',
  '--danger-soft': 'var(--bad-soft)',
  '--warn': 'var(--hanging)',
  '--warn-soft': 'color-mix(in srgb, var(--hanging) 18%, var(--surface))',
  '--board-line': 'var(--board-border)',
  '--board-coord-on-light': 'var(--board-dark)',
  '--board-coord-on-dark': 'var(--board-light)',
  '--board-last-move': 'color-mix(in srgb, var(--brass-soft) 45%, transparent)',
  '--paper': 'var(--surface)',
  '--paper-rule': 'color-mix(in srgb, var(--line) 30%, transparent)',
  '--paper-head-rule': 'color-mix(in srgb, var(--bad) 45%, transparent)',
  '--shadow-lg': 'var(--shadow)',
}

// ---------------------------------------------------------------------------
// Per-theme rules: what Arcade does to the page, board and pieces under a
// theme, mapped onto this app's elements. Anything else (Arcade's own drill
// cards, panels, buttons) has no counterpart here and is only counted.
// ---------------------------------------------------------------------------
function themeRules(id) {
  const base = scope(id)
  const found = { pattern: [], body: [], title: null, squares: [], last: [], lastDark: [], lastFrom: [], lastFromDark: [], markDark: [], pieces: [], frame: [], frameGlow: [], board: [], skipped: 0 }
  for (const r of rules) {
    for (const sel of r.selectors) {
      if (!sel.startsWith(base)) continue
      // "Not while the Court Cards pieces are on": here a set that dresses itself sees to that (pieceSetDress).
      const rest = sel.slice(base.length).replace(/^:not\(\[data-pset="\w+"\]\)/, '')
      const decls = declarations(r.body)
      // The device's own dark mode and Arcade's phone layouts; and what a skin does to one of
      // Arcade's sets only (Stained Glass re-tinting its Staunton), which the pieces here don't name.
      if (r.media || rest.startsWith('[data-pset=')) {
        found.skipped++
        continue
      }
      if (/^(:not\(\[data-custom-bg\]\))? body::before$/.test(rest)) found.pattern.push(...decls)
      else if (rest === ' body') found.body.push(...decls)
      else if (/\.title\b/.test(rest) && !found.title && decls.some(([k]) => k === 'font-family')) found.title = decls
      else if (rest === ' .sq.light' || rest === ' .sq.dark') found.squares.push({ which: rest.slice(5), decls })
      else if (rest === ' .sq.last-move') found.last.push(...decls)
      else if (rest === ' .sq.dark.last-move' || rest === ' .sq:where(.dark).last-move') found.lastDark.push(...decls)
      else if (rest === ' .sq.last-move:not(.lm-to)') found.lastFrom.push(...decls)
      else if (rest === ' .sq.dark.last-move:not(.lm-to)') found.lastFromDark.push(...decls)
      else if (rest === ' .sq.dark.anno-hl') found.markDark.push(...decls)
      else if (rest === ' .board-frame') found.frame.push(...decls)
      else if (rest === ' .board-frame::after') found.frameGlow.push(...decls)
      // The full boards' own picture (not the arena's, a tiny board's or the header's).
      else if (/^ \.board(:not\(\.[\w-]+(, ?\.[\w-]+)*\))+$/.test(rest) && decls.some(([k]) => k === 'background')) found.board.push(...decls)
      else if (/piece-wrap|svg\[data-p/.test(rest)) {
        // An :is() list keeps the alternatives that are a board's pieces (".sq .piece-wrap"): a drag
        // ghost or a drill's own pieces (".wl-who .piece-wrap") have no counterpart here.
        const mapped = rest
          .replace(/:is\(([^()]*)\)/g, (all, list) => {
            const keep = list.split(',').map((x) => x.trim()).filter((x) => x === '.sq .piece-wrap' || x === '.piece-wrap')
            return keep.length ? keep[0] : all
          })
          .replace(/\.sq \.piece-wrap/g, '.board-piece')
          .replace(/\.piece-wrap/g, '.board-piece')
          .replace(/:has\(>\s*/g, ':has(')
        // Arcade lays its piece wrapper out its own way: on the piece itself only the look comes over.
        const look = mapped.includes('::') ? decls : decls.filter(([k]) => !LAYOUT.includes(k))
        // Arcade-only places: a drag ghost, a drill's board or panel (any class above the piece).
        if (/drag-ghost|#board|move-ring|plaque|promo|picked|\.sq\b|\.[\w-]+ \.board-piece/.test(mapped)) found.skipped++
        else if (look.length) found.pieces.push({ sel: mapped, decls: look })
      } else found.skipped++
    }
  }
  // A theme that doesn't set its own title face uses Arcade's default (h1.title): only the face comes over.
  if (!found.title) {
    const r = rules.find((x) => !x.media && x.selectors.some((t) => t === 'h1.title' || t === '.title') && declarations(x.body).some(([k]) => k === 'font-family'))
    if (r) found.title = pick(declarations(r.body), ['font-family', 'letter-spacing'])
  }
  return found
}

// ---------------------------------------------------------------------------
// Frames. Arcade's board sits in a padded box, and a theme dresses the box: a
// colour, rings (inset shadows), a stitched line (a dashed outline), studs in
// the corners (small radial gradients). Here the frame is the board's border,
// which can only wear a picture, so those are drawn as one: an SVG with
// corners FRAME deep and sides long enough that stretching them never shows.
// ---------------------------------------------------------------------------
const FRAME = 12
/** Full-size boards. Small ones have no frame, and the analysis board is sized to the pixel by its own page. */
const FRAMED = '.board-frame:not([data-bare], .rl-analysis *)'
const FRAME_SIDE = 560
const px = (v) => (/^-?[\d.]+(px)?$/.test(v ?? '') ? parseFloat(v) : NaN)
/** A value with every var() put in, from one mode's tokens. */
function solid(value, t, depth = 0) {
  if (depth > 20) return value
  return value.replace(/var\((--[\w-]+)(?:\s*,\s*((?:[^()]|\([^()]*\))*))?\)/g, (all, name, other) => (t[name] ? solid(t[name], t, depth + 1) : other !== undefined ? solid(other, t, depth + 1) : all))
}
const lastOf = (decls, name) => decls.filter(([k]) => k === name).pop()?.[1]
/** `inset 0 0 0 5px color` → { spread, color }; anything else (a soft shadow) → null. */
function ring(shadow, inset) {
  const m = /^(inset\s+)?0 0 0 ([\d.]+)px (.+)$/.exec(shadow)
  return m && Boolean(m[1]) === inset ? { spread: +m[2], color: m[3] } : null
}
/** What the frame wears, or null when the theme only colours it (the app's own plain edge does that). */
function frameLook(frame, glow) {
  const shadows = splitTop(lastOf(frame, 'box-shadow') ?? '', ',')
  const rings = shadows.map((x) => ring(x, true)).filter(Boolean)
  const dashed = /^([\d.]+)px dashed (.+)$/.exec(lastOf(frame, 'outline') ?? '')
  if (!rings.length && !dashed) return null
  return {
    rings,
    dash: dashed ? { width: +dashed[1], color: dashed[2], depth: -(px(lastOf(frame, 'outline-offset')) || 0) - +dashed[1] / 2 } : null,
    studs: splitTop(lastOf(frame, 'background-image') ?? '', ',').map((g) => /^radial-gradient\(circle at (\d+)px (\d+)px, (.+)\)$/.exec(g)).filter(Boolean).slice(0, 1).map((m) => splitTop(m[3], ',')),
    radius: Math.min(FRAME, px(lastOf(frame, 'border-radius')) || 0),
    base: lastOf(frame, 'background-color') ?? lastOf(frame, 'background') ?? 'none',
    // Light round the outside: rings and glow drawn beyond the frame's own edge.
    outside: [...shadows.filter((x) => ring(x, false)), ...splitTop(lastOf(glow, 'box-shadow') ?? '', ',').filter((x) => !x.startsWith('inset'))],
  }
}
/** The frame as a picture in one mode's colours. */
function framePicture(look, t) {
  const size = FRAME * 2 + FRAME_SIDE
  const color = (v) => solid(v, t).replace(/"/g, "'")
  const n = (v) => +v.toFixed(2)
  const line = (from, to, paint) => {
    const mid = (from + to) / 2
    return `<rect x="${n(mid)}" y="${n(mid)}" width="${n(size - 2 * mid)}" height="${n(size - 2 * mid)}" rx="${n(Math.max(0, look.radius - mid))}" fill="none" stroke="${color(paint)}" stroke-width="${n(to - from)}"/>`
  }
  const out = [`<rect width="${size}" height="${size}" rx="${look.radius}" fill="${color(look.base)}"/>`]
  let depth = 0
  for (const r of look.rings) {
    if (r.spread <= depth) continue // under one already drawn
    out.push(line(depth, Math.min(FRAME, r.spread), r.color))
    depth = r.spread
  }
  if (look.dash) {
    const { width, depth: at, color: paint } = look.dash
    const curve = Math.max(0, look.radius - at)
    const pen = `fill="none" stroke="${color(paint)}" stroke-width="${n(width * 0.75)}"`
    // The stitches start and end half a gap from each corner, whatever side they're on.
    const side = `stroke-dasharray="4.2 2.8" stroke-dashoffset="-1.4"`
    const arc = curve ? `stroke-dasharray="${n((curve * Math.PI) / 4 - 2.2)} 2.2" stroke-dashoffset="-1.1"` : ''
    const [a, b, far] = [n(at + curve), n(size - at - curve), n(size - at)]
    out.push(`<path d="M${a} ${at}H${b}M${far} ${a}V${b}M${b} ${far}H${a}M${at} ${b}V${a}" ${pen} ${side}/>`)
    if (curve) out.push(...[`M${at} ${a}A${curve} ${curve} 0 0 1 ${a} ${at}`, `M${b} ${at}A${curve} ${curve} 0 0 1 ${far} ${a}`, `M${far} ${b}A${curve} ${curve} 0 0 1 ${b} ${far}`, `M${a} ${far}A${curve} ${curve} 0 0 1 ${at} ${b}`].map((d) => `<path d="${d}" ${pen} ${arc}/>`))
  }
  for (const stops of look.studs) {
    // Its rings from the outside in, as solid discs: sharp at this size, where a gradient would blur.
    const discs = stops.map((x) => /^(.+?)(?: 0)? ([\d.]+)px$/.exec(x)).filter((m) => m && m[1] !== 'transparent').reverse()
    for (const x of [FRAME / 2 + 0.5, size - FRAME / 2 - 0.5]) for (const y of [FRAME / 2 + 0.5, size - FRAME / 2 - 0.5]) for (const m of discs) out.push(`<circle cx="${x}" cy="${y}" r="${m[2]}" fill="${color(m[1])}"/>`)
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">${out.join('')}</svg>`
  return `url("data:image/svg+xml,${svg.replace(/"/g, "'").replace(/%/g, '%25').replace(/#/g, '%23').replace(/</g, '%3C').replace(/>/g, '%3E')}")`
}

const LAYOUT = ['position', 'display', 'width', 'height', 'inset', 'top', 'left', 'right', 'bottom', 'margin', 'transform']
const declBlock = (decls, indent = '  ') => decls.map(([k, v]) => `${indent}${k}: ${v};`).join('\n')
const pick = (decls, names) => decls.filter(([k]) => names.includes(k))

// ---------------------------------------------------------------------------
// Build everything in memory, then write what changed.
// ---------------------------------------------------------------------------
const themes = []
const css_ = []
const fontsNeeded = new Set()
const report = []

css_.push(`/* ---------------------------------------------------------------------------
   Generated by scripts/import-arcade-themes.mjs from Chess Arcade (${sourceHash}).
   Do not edit: change scripts/arcade-themes.config.json (or skins.css, for the
   app's own touches) and run the importer again.
   --------------------------------------------------------------------------- */

/* A preview card wears only its own theme: nothing leaks in from the page's. */
.skin-surface[data-skin] { --brass-text: initial; --pw-white-fill: initial; --pw-black-fill: initial; --pw-stroke: initial; --pw-detail: initial; }
`)

for (const id of THEME_IDS) {
  const cfg = config.themes?.[id] ?? {}
  const light0 = id === 'felt' ? filterFelt(lightOf(id)) : lightOf(id)
  const dark0 = { ...light0, ...(id === 'felt' ? filterFelt(darkOf(id)) : darkOf(id)) }
  if (!light0['--bg']) {
    report.push(`${id}: no colours found in Arcade, skipped`)
    continue
  }
  const found = themeRules(id)
  const fontOf = (decls) => decls.find(([k]) => k === 'font-family')?.[1]
  const display = cfg.display ?? (found.title ? fontOf(found.title) : null) ?? "'Fraunces', Georgia, serif"
  const body = fontOf(found.body)
  for (const f of [display, body]) if (f) fontsNeeded.add(f.split(',')[0].replace(/["']/g, '').trim())
  const art = ART[id] ? `/skins/${id}-bg.${ART[id].ext}` : null
  const sounds = Object.keys(SKIN_SOUNDS[id] ?? {})
  const soundAliases = SKIN_SOUND_ALIASES[id]
  const frame = frameLook(found.frame, found.frameGlow)
  const bordered = found.frame.some(([k]) => k === 'border-image')

  // Only the variables something reads, and what those are made of; the big pictures as files.
  const spoken = [found.pattern, found.body, found.title ?? [], found.last, found.lastDark, found.lastFrom, found.lastFromDark, found.markDark, found.board, bordered ? found.frame : [], ...found.squares.map((x) => x.decls), ...found.pieces.map((x) => x.decls)]
  const seeds = [...APP_NAMES, ...namesIn(JSON.stringify([BRIDGE, cfg])), '--bg-scrim', ...namesIn(JSON.stringify(spoken)), ...namesIn(JSON.stringify(frame))]
  const keep = reachable(seeds, light0, dark0)
  const board = found.board.length ? boardGround(id, lastOf(found.board, 'background'), light0, dark0) : null
  const kept = (t, variant) => Object.fromEntries(Object.entries(t).filter(([k]) => keep.has(k)).map(([k, v]) => [k, filePictures(id, k, v, variant, board?.grounds[k])]))
  const light = kept(light0, '')
  const dark = kept(dark0, '-dark')
  if (frame) {
    light['--frame-art'] = framePicture(frame, light0)
    dark['--frame-art'] = framePicture(frame, dark0)
  }
  // Where the wall is a picture, words that sit straight on it get the page's colour behind them (skins.css).
  const onPicture = Boolean(art || cfg.dimWall)
  if (onPicture) for (const t of [light, dark]) t['--wall-plate'] = 'color-mix(in srgb, var(--bg) 84%, transparent)'
  if (cfg.dimWall) {
    light['--wall-dim'] = `color-mix(in srgb, var(--bg) ${cfg.dimWall.light}%, transparent)`
    dark['--wall-dim'] = `color-mix(in srgb, var(--bg) ${cfg.dimWall.dark}%, transparent)`
  }

  const tokenBlock = (t, extra) =>
    declBlock([
      ...Object.entries(t),
      ...(t['--brass-text'] ? [] : [['--brass-text', 'initial']]),
      ...Object.entries({ ...BRIDGE, ...accentInk(t) }),
      ...Object.entries(pageInk(t, onPicture)),
      ['--font-display', display],
      ...(body ? [['--font-sans', body]] : []),
      ...Object.entries({ ...(cfg.tokens ?? {}), ...extra }),
    ])
  const sel = (s = '') => `:root[data-skin="${id}"]${s}, .skin-surface[data-skin="${id}"]${s}`
  const label = cfg.label ?? SKIN_LABEL[id]
  css_.push(`/* ============ ${label.toUpperCase()} ============ */
${sel()} {
${tokenBlock(light, cfg.lightTokens ?? {})}
}
:root[data-theme='dark'][data-skin="${id}"], :root[data-theme='dark'] .skin-surface[data-skin="${id}"] {
${tokenBlock(dark, cfg.darkTokens ?? {})}
}`)

  // The page: the theme's pattern; its artwork on top unless switched off on this device. A wall
  // that's a whole scene is dimmed the way artwork is, for the words that sit straight on it.
  if (found.pattern.length) {
    const pattern = found.pattern.map(([k, v]) => [k, cfg.dimWall && k === 'background' ? `linear-gradient(var(--wall-dim), var(--wall-dim)), ${v}` : v])
    css_.push(`:root[data-skin="${id}"] body::before, .skin-surface[data-skin="${id}"] {\n${declBlock(pattern)}\n}`)
  }
  if (art) {
    css_.push(`:root[data-skin="${id}"]:not([data-art-off~="${id}"]) body::before,
:root:not([data-art-off~="${id}"]) .skin-surface[data-skin="${id}"] {
  background-image: linear-gradient(var(--bg-scrim), var(--bg-scrim)), url('${art}');
  background-size: cover; background-position: center center; background-repeat: no-repeat;
}`)
  }
  // Display type: the font-display utility is compiled to Fraunces, so point it at the theme's face.
  const titleLook = pick(found.title ?? [], ['font-style', 'font-weight', 'letter-spacing'])
  css_.push(`:is(:root[data-skin="${id}"] :not(.skin-surface *), .skin-surface[data-skin="${id}"] *).font-display {\n  font-family: var(--font-display);${titleLook.length ? '\n' + declBlock(titleLook) : ''}\n}`)

  // The board. A preview of another theme on this one's page keeps its own (:where, so no weight is added).
  const own = (x) => x.replace(/(::[\w-]+)?$/, `:not(:where(.skin-surface:not([data-skin="${id}"]) *))$1`)
  const analysis = !cfg.analysisFromRepertoireLab
  for (const { which, decls } of found.squares) {
    css_.push(`${own(`[data-skin="${id}"] .board-sq.${which}`)} {\n${declBlock(decls)}\n}`)
    if (analysis) {
      const forced = decls.map(([k, v]) => [k, k === 'background-color' ? `${v} !important` : v])
      css_.push(`.rl-analysis[data-rl-skin='${id}'] [data-square-color='${which === 'light' ? 'white' : 'black'}'] {\n${declBlock(forced)}\n}`)
    }
  }
  if (found.last.length) css_.push(`[data-skin="${id}"] .board-last {\n  background: transparent;\n${declBlock(found.last)}\n}`)
  if (found.lastDark.length) css_.push(`[data-skin="${id}"] .board-sq.dark .board-last {\n${declBlock(found.lastDark)}\n}`)
  if (found.lastFrom.length) css_.push(`[data-skin="${id}"] .board-last.from {\n${declBlock(found.lastFrom)}\n}`)
  if (found.lastFromDark.length) css_.push(`[data-skin="${id}"] .board-sq.dark .board-last.from {\n${declBlock(found.lastFromDark)}\n}`)
  if (found.markDark.length) css_.push(`[data-skin="${id}"] .board-frame:not([data-bare]) .board-sq.dark .board-hl {\n  background: none !important;\n${declBlock(found.markDark)}\n}`)
  // A board drawn as one picture: the squares are clear over it. Full-size boards only, as in
  // Arcade; thumbnails keep the plain colours, which read better small.
  if (board) {
    // A see-through board (Grand Theft's glass) keeps the scene behind it wherever it sits: on a card too.
    // Plain squares at the very bottom (the top-left one is light from either
    // side): the board to read while the picture loads, or with no connection.
    const squares = 'repeating-conic-gradient(var(--board-dark) 0 25%, var(--board-light) 0 50%) 0 0 / 25% 25%'
    const frost = cfg.boardBacking && lastOf(found.frame, 'backdrop-filter')
    const layers = [!frost && board.picture, cfg.boardBacking, squares].filter(Boolean).join(', ')
    css_.push(`[data-skin="${id}"] .board-frame:not([data-bare]), .rl-analysis[data-rl-skin='${id}'] .board-frame {
  background: ${layers}; background-origin: padding-box; background-clip: padding-box;
}
[data-skin="${id}"] .board-frame:not([data-bare]) .board-sq { background-color: transparent; box-shadow: none !important; }
.rl-analysis[data-rl-skin='${id}'] [data-square-color] { background-color: transparent !important; }`)
    if (frost) css_.push(`[data-skin="${id}"] .board-frame:not([data-bare])::before, .rl-analysis[data-rl-skin='${id}'] .board-frame::before {
  content: ''; position: absolute; inset: 0; pointer-events: none;
  background: ${board.picture};
  -webkit-backdrop-filter: ${frost}; backdrop-filter: ${frost};
}`)
    // The scene behind a see-through board, without the board's own picture, hides the squares: both
    // wait until that picture is in (data-glass, src/lib/skins.ts).
    if (cfg.boardBacking) {
      const waiting = `:root[data-skin="${id}"]:not([data-glass="${id}"]) :is(.board-frame:not([data-bare]), .rl-analysis[data-rl-skin='${id}'] .board-frame)`
      css_.push(`${waiting} { background: ${squares}; background-origin: padding-box; background-clip: padding-box; }\n${waiting}::before { content: none; }`)
    }
  }
  if (bordered) {
    // The board sets its border inline as a shorthand, which resets border-image: hence !important.
    css_.push(`[data-skin="${id}"] ${FRAMED} {
  border-style: solid !important;
  border-color: transparent !important;
  border-width: clamp(6px, 1.9cqw, 24px) !important;
${declBlock(pick(found.frame, ['border-image', 'border-image-source', 'border-image-slice', 'border-image-repeat']).map(([k, v]) => [k, `${v} !important`]))}
}`)
  } else if (frame) {
    const wide = 'clamp(7px, 1.1cqw, 14px)'
    css_.push(`[data-skin="${id}"] ${FRAMED} {
  border-style: solid !important;
  border-color: transparent !important;
  border-width: ${wide} !important;
  border-image: var(--frame-art) ${FRAME} / ${wide} stretch !important;
  border-radius: calc(${wide} * ${+(frame.radius / FRAME).toFixed(3)});${frame.outside.length ? `\n  box-shadow: ${frame.outside.join(', ')};` : ''}
}`)
  }
  // The pieces: the treatment every piece gets, and per-piece colours (data-p).
  for (const { sel: s, decls } of found.pieces) {
    css_.push(`${own(`[data-skin="${id}"]${s}`)} {\n${declBlock(decls)}\n}`)
    // The analysis board's Theme Staunton pieces sit in a span of their own.
    if (analysis && s.startsWith(' .board-piece')) {
      css_.push(`.rl-analysis[data-rl-skin='${id}'] [data-piece] > span${s.slice(' .board-piece'.length)} {\n${declBlock(decls)}\n}`)
    }
  }

  // Assets.
  if (art) outputs.set(`public/skins/${id}-bg.${ART[id].ext}`, ART[id].data)
  for (const [key, uri] of Object.entries(SKIN_SOUNDS[id] ?? {})) {
    outputs.set(`public/sounds/themes/${id}/${key}.mp3`, Buffer.from(uri.split(',')[1], 'base64'))
  }

  const pal = (t) => ({
    '--bg': t['--bg'], '--panel': t['--surface'], '--card': t['--surface-2'],
    '--card-hover': `color-mix(in srgb, ${t['--surface-2']} 90%, ${t['--ink']})`,
    '--border': t['--line'], '--text': t['--ink'], '--muted': t['--ink-soft'],
    '--accent': t['--brass-text'] ?? t['--brass'], '--accent-dim': t['--brass-soft'],
    '--green': t['--good'], '--red': t['--bad'], '--amber': t['--hanging'], '--track': t['--surface-2'],
    boardLight: t['--board-light'], boardDark: t['--board-dark'],
    pieceLight: t['--pw-white-fill'] ?? '#ffffff', pieceDark: t['--pw-black-fill'] ?? '#000000',
  })
  // A see-through board's own pictures, which it can't be read without.
  const glass = []
  if (cfg.boardBacking) {
    for (const [, name] of board.picture.matchAll(/var\((--[\w-]+)/g))
      for (const t of [light, dark]) for (const [, url] of String(t[name] ?? '').matchAll(/url\(["']?(\/skins\/[^"')]+)/g)) if (!glass.includes(url)) glass.push(url)
    if (!glass.length) throw new Error(`${id}: its board is see-through (boardBacking), but it has no picture of its own.`)
  }
  themes.push({
    id,
    label,
    description: cfg.description ?? `${label}, from Chess Arcade.`,
    suggestedPieceSet: cfg.suggestedPieceSet ?? PAIRED[id] ?? 'staunton',
    dark: cfg.dark ?? luminance(hex(light0['--bg']) ?? [1, 1, 1]) < 0.05,
    art: Boolean(art),
    pictures: [...outputs.keys()].filter((rel) => rel.startsWith(`public/skins/${id}/`) || rel.startsWith(`public/skins/${id}-bg.`)).map((rel) => rel.slice('public'.length)).sort(),
    ...(glass.length ? { glass } : {}),
    sounds,
    ...(soundAliases ? { soundAliases } : {}),
    ...(CHECK_ALONE.includes(id) ? { checkAlone: true } : {}),
    ...(analysis ? { palette: { light: pal(light0), dark: pal(dark0) } } : {}),
  })
  report.push(`${id.padEnd(11)} ${label.padEnd(16)} pattern:${found.pattern.length ? 'y' : '-'} art:${art ? 'y' : '-'} squares:${found.squares.length} pieces:${found.pieces.length} frame:${bordered ? 'picture' : frame ? 'drawn' : '-'} board:${found.board.length ? 'picture' : 'squares'} set:${themes.at(-1).suggestedPieceSet} sounds:${sounds.length}${soundAliases ? `+${Object.keys(soundAliases).length} shared` : ''} (Arcade-only rules skipped: ${found.skipped})`)
}

for (const [key, uri] of Object.entries(SOUND_DATA)) outputs.set(`public/sounds/${key}.mp3`, Buffer.from(uri.split(',')[1], 'base64'))
outputs.set(OUT_CSS, css_.join('\n\n') + '\n')
outputs.set(
  OUT_TS,
  `// Generated by scripts/import-arcade-themes.mjs from Chess Arcade (${sourceHash}).
// Do not edit: change scripts/arcade-themes.config.json and run the importer again.
import type { PieceSetId } from './pieceSets'

export interface ArcadeTheme {
  id: string
  label: string
  description: string
  /** The piece set Chess Arcade pairs with this theme (this app's id for it); choosing the theme puts it on. */
  suggestedPieceSet: PieceSetId
  /** Nocturnal by nature: its light mode is already dark chrome. */
  dark: boolean
  /** Ships artwork (public/skins/<id>-bg.*); a switch in Settings puts its pattern back. */
  art: boolean
  /** Every picture it uses (its artwork, walls, boards): fetched when it's put on, so it's whole with no connection. */
  pictures: string[]
  /** A see-through board's own pictures: until they're in, it shows plain squares (src/lib/skins.ts). */
  glass?: string[]
  /** The events it has its own sound for (public/sounds/themes/<id>/<event>.mp3). */
  sounds: string[]
  /** Events that play another of its sounds, as Arcade shares them (event -> the sound it plays). */
  soundAliases?: Record<string, string>
  /** Its check is a full recording, so a checking move plays that and nothing else. */
  checkAlone?: boolean
  /** The analysis board's colours, for themes Repertoire Lab has no palette for. */
  palette?: { light: Record<string, string>; dark: Record<string, string> }
}

export const ARCADE_SOURCE = '${sourceHash}'

export const ARCADE_THEMES: ArcadeTheme[] = ${JSON.stringify(themes, null, 2)}
`,
)

// Fonts: add any family the themes use that index.html doesn't load yet (never removes one).
{
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')
  const m = indexHtml.match(/https:\/\/fonts\.googleapis\.com\/css2\?([^"']+)/)
  if (m) {
    const have = new Set(m[1].split('&').filter((p) => p.startsWith('family=')).map((p) => decodeURIComponent(p.slice(7).split(':')[0].replace(/\+/g, ' '))))
    const add = [...fontsNeeded].filter((f) => !have.has(f) && ARCADE_FONTS[f]).map((f) => `family=${ARCADE_FONTS[f]}`)
    if (add.length) {
      const query = m[1].replace(/&display=swap/, '') + '&' + add.join('&') + (m[1].includes('display=swap') ? '&display=swap' : '')
      outputs.set('index.html', indexHtml.replace(m[1], query))
    }
  }
}

// ---------------------------------------------------------------------------
// Piece sets (Settings → Piece style there): every set in Arcade's PIECE_SETS
// that this app has no copy of its own (config.pieceSets maps those: Arcade's
// default is Theme Staunton here, its Wavy Coach the app's Wavy), with its
// name and hint from Arcade's settings, each SVG tagged with its code as
// Arcade does at runtime. CSS variables only a set reads (Rim Light's
// --pw-rim-white) come along from Arcade's :root rules.
// ---------------------------------------------------------------------------
const pieceSets = []
/**
 * A set that dresses its own pieces: Court Cards prints a suit on every officer, gilds Black and
 * puts a glint in the fill. Arcade keys that on <html data-pset>; here each drawn piece names its
 * set on the element round its <svg>, so the dress goes wherever the piece does (a board, a
 * preview in Settings) and nowhere else. Returns its rules, '' for a set that needs none.
 */
function pieceSetDress(id) {
  const base = `:root[data-pset="${id}"]`
  const piece = `[data-pset="${id}"][data-pset][data-pset]` // outweighs anything a skin says about a piece
  const out = []
  for (const r of rules) {
    if (r.media) continue // the device's own dark mode: this app always says which it is (data-theme)
    const mapped = new Set()
    for (const sel of r.selectors) {
      if (!sel.startsWith(base)) continue
      const rest = sel.slice(base.length)
      if (rest === '') mapped.add(piece)
      else if (rest === '[data-theme="dark"]') mapped.add(`:root[data-theme='dark'] ${piece}`)
      else if (rest.startsWith(' .board .piece-wrap')) mapped.add(piece + rest.slice(' .board .piece-wrap'.length))
      else if (/^ (\.piece-wrap )?svg\[data-p/.test(rest)) mapped.add(`${piece} ${rest.replace(/^ (\.piece-wrap )?/, '')}`)
      // A drag ghost, a promotion picker, a drill's own pieces: Arcade's, with no counterpart here.
    }
    if (mapped.size) out.push(`${[...mapped].join(', ')} {\n${declBlock(declarations(r.body))}\n}`)
  }
  if (!out.length) return ''
  const holders = [`.board-piece:has(> [data-pset="${id}"])`, `.rl-analysis [data-piece] > span:has(> [data-pset="${id}"])`]
  out.push(`/* Dressed already: what a skin does to a piece (a shadow, Uptown's coloured tab) stays off it. */
${holders.join(', ')} { filter: none !important; }
${holders.map((h) => `${h}::after`).join(', ')} { content: none !important; }`)
  return out.join('\n')
}
{
  const own = config.pieceSets ?? {}
  const setNames = readMap(html, at('const PIECE_SETS =')) // id -> the constant holding it
  const labels = Object.fromEntries([...html.matchAll(/<button class="toggle[^"]*" data-val="(\w+)">([^<]+)<\/button>/g)].map((m) => [m[1], m[2]]))
  const hints = readStringMap(html, at('const PIECE_STYLE_HINTS ='))
  const vars = new Set()
  const dresses = []
  const defs = new Set() // hidden <svg>s holding the gradients a dress paints with
  for (const [id, constName] of Object.entries(setNames)) {
    if (own[id]) continue
    const svgs = readMap(html, at(`const ${constName.trim()} =`))
    const codes = Object.keys(svgs)
    if (codes.length !== 12) throw new Error(`Chess Arcade's ${id} piece set has ${codes.length} pieces, not 12: the importer needs updating.`)
    const tagged = Object.fromEntries(
      codes.map((code) => [code, svgs[code].replace('<svg ', `<svg data-p="${code}" `).replace(/stroke:#f4ecd6/g, 'stroke:var(--pw-detail,#f4ecd6)')]),
    )
    for (const svg of Object.values(tagged)) for (const m of svg.matchAll(/var\((--pw-[\w-]+)/g)) vars.add(m[1])
    // Arcade's hint, up to where it starts going through the pieces one by one.
    const description = (hints[id] ?? '').split(/[:;]/)[0].trim()
    pieceSets.push({ id, label: (labels[id] ?? id).replace(/ Chess Set$/, ''), description, svgs: tagged })
    const dress = pieceSetDress(id)
    if (!dress) continue
    dresses.push(`/* ${pieceSets.at(-1).label}: the set's own dress, whatever skin is on. */\n${dress}`)
    for (const [, ref] of dress.matchAll(/url\(#([\w-]+)\)/g)) {
      const i = html.indexOf(`id="${ref}"`)
      if (i < 0) throw new Error(`Chess Arcade's ${id} pieces paint with #${ref}, which isn't in the page: the importer needs updating.`)
      defs.add(html.slice(html.lastIndexOf('<svg', i), html.indexOf('</svg>', i) + 6))
    }
  }
  // A variable a skin sets is the skin's; one Arcade defines on :root for a set (with any @supports fallback) comes along.
  const rootRules = []
  for (const v of [...vars].sort()) {
    const plain = new RegExp(`(?:^|[\\s}])(:root\\s*\\{[^}]*${v}\\s*:[^}]*\\})`, 'm')
    const supports = new RegExp(`(@supports[^{]*\\{\\s*:root\\s*\\{[^}]*${v}\\s*:[^}]*\\}\\s*\\})`)
    const a = plain.exec(css)?.[1]
    const b = supports.exec(css)?.[1]
    // For a preview too, worked out from its own theme's colours.
    for (const rule of [a, b]) if (rule) rootRules.push(rule.replace(/\s+/g, ' ').replace(':root', ':root, .skin-surface').trim())
  }
  outputs.set(
    OUT_PIECES_CSS,
    `/* Generated by scripts/import-arcade-themes.mjs from Chess Arcade (${sourceHash}). Do not edit.
   The CSS variables Arcade's piece sets read that no skin sets, and the sets' own dress. */
${[...rootRules, ...dresses].join('\n')}
`,
  )
  outputs.set(
    OUT_PIECES,
    `// Generated by scripts/import-arcade-themes.mjs from Chess Arcade (${sourceHash}). Do not edit:
// run the importer again. Chess Arcade's piece sets this app has no copy of its own, as Arcade
// draws them: every colour a CSS variable (--pw-white-fill, --pw-black-fill, --pw-stroke,
// --pw-detail), so a skin paints them, and each <svg> tagged with its code (data-p="bQ").
import './arcade.generated.css'

export interface ArcadePieceSet {
  id: string
  label: string
  description: string
  /** wK…bP → the piece's SVG. */
  svgs: Record<string, string>
}

export const ARCADE_PIECE_SETS = ${JSON.stringify(pieceSets, null, 2)} as const satisfies readonly ArcadePieceSet[]

/** Gradients some sets paint with, in hidden <svg>s that have to be somewhere on the page. */
export const ARCADE_PIECE_DEFS = ${JSON.stringify([...defs].join(''))}

export type ArcadePieceSetId = (typeof ARCADE_PIECE_SETS)[number]['id']
`,
  )
  report.push(`piece sets: ${pieceSets.map((s) => s.label).join(', ') || 'none new'}${Object.keys(own).length ? ` (Arcade's ${Object.keys(own).join(', ')} are this app's ${Object.values(own).join(', ')})` : ''}`)
}

// ---------------------------------------------------------------------------
// Compare, write, report.
// ---------------------------------------------------------------------------
const changed = []
for (const [rel, content] of outputs) {
  if (ONLY && (ONLY === 'pieces') !== isPieceOutput(rel)) continue
  const file = path.join(ROOT, rel)
  const next = Buffer.isBuffer(content) ? content : Buffer.from(content)
  const now = fs.existsSync(file) ? fs.readFileSync(file) : null
  if (now && now.equals(next)) continue
  changed.push(`${now ? 'update' : 'new   '} ${rel}`)
  if (!CHECK) {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, next)
  }
}
// What Arcade no longer ships: a renamed picture, a dropped sound, a whole theme that's gone. Both folders are this script's alone.
const stale = []
const lookFor = (dir) => {
  if (!fs.existsSync(path.join(ROOT, dir))) return
  for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`
    if (entry.isDirectory()) lookFor(rel)
    else if (!entry.name.startsWith('.') && !outputs.has(rel)) stale.push(rel)
  }
}
for (const dir of ['public/skins', 'public/sounds/themes']) lookFor(dir)
if (ONLY === 'pieces') stale.length = 0 // the themes' files aren't this run's
if (PRUNE && !CHECK) for (const rel of stale) fs.rmSync(path.join(ROOT, rel))

console.log(`Chess Arcade ${sourceHash}: ${themes.length} themes`)
for (const line of report) console.log('  ' + line)
const known = new Set(Object.keys(config.themes ?? {}))
const fresh = themes.filter((t) => !known.has(t.id)).map((t) => t.label)
if (fresh.length) console.log(`New in Arcade (imported with defaults; add them to the config to tune): ${fresh.join(', ')}`)
console.log(changed.length ? `${CHECK ? 'Out of date' : 'Wrote'}:\n  ${changed.join('\n  ')}` : 'Everything is up to date.')
if (stale.length) console.log(`${PRUNE && !CHECK ? 'Deleted' : 'No longer in Arcade (run with --prune to delete)'}:\n  ${stale.join('\n  ')}`)
if (CHECK && (changed.length || stale.length)) process.exit(1)
