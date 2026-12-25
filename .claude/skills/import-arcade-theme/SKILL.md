---
name: import-arcade-theme
description: Bring a Chess Arcade theme (skin) into this app, or bring every theme up to date with Chess Arcade. Use whenever the coach says they added or changed a theme in Chess Arcade, names an Arcade theme to "import", "add", "bring over" or "wire up" (Drive-Thru, Rosé, Chess Book, Uptown Express, Outer Space...), asks for "the latest themes", or notices a theme here looks different from Arcade (backgrounds, sounds, pieces, colours).
---

# Import a Chess Arcade theme

Every Chess Arcade theme in this app is generated from Arcade's own source by
`scripts/import-arcade-themes.mjs`. Never hand-port a theme: run the importer.
It reads Arcade's single `index.html` and writes:

| Output | What |
| --- | --- |
| `src/skins.arcade.css` | colours for light and dark (bridged onto this app's tokens), the page pattern and artwork, board squares or the board's picture, last move, the frame, piece treatment and colours (`--pw-*`, `svg[data-p]`), display and body fonts. Only the CSS variables something here reads: Arcade's themes set hundreds more |
| `src/lib/arcadeThemes.generated.ts` | the themes Settings lists: the pieces each comes with (Arcade's `PIECE_STYLE_DEFAULTS`), which ship artwork or sounds; analysis-board colours |
| `public/skins/<id>-bg.(svg\|jpg)` | artwork, only where Arcade ships some |
| `public/skins/<id>/*` | pictures Arcade keeps inside its CSS (walls, boards), each named after its variable; anything under 3,000 characters stays in the CSS |
| `public/sounds/themes/<id>/*.mp3` | the theme's sounds (move, capture, castle, check, checkmate, promote, win, lose, matchStart); an event Arcade points at another of the theme's sounds (Uptown's solved is its capture) is shared through `soundAliases`, not copied |
| `index.html` | any Google Font a theme uses that isn't loaded yet |
| `src/lib/pieceSets/arcade.generated.ts` (+ `.css`) | Arcade's piece sets (its `PIECE_SETS`, Settings → Piece style there) that this app has no copy of its own, with their names and hints, each SVG tagged with its code; and the `:root` CSS variables only a set reads (Rim Light's `--pw-rim-white`), and a set's own dress (Court Cards' suits and gilt), keyed on `[data-pset]`. `pieceSets` in the config maps the sets this app has its own copy of (Arcade's `default` is Theme Staunton, `wavyCoach` is Wavy) |

The app's own choices per theme (description, folder stamps, sticky note,
clip, corner radii, how much a busy wall is calmed) live in
`scripts/arcade-themes.config.json`; its `_readme` lists every key. App-only CSS
(the Folder design under each theme) lives in `src/skins.css`. Neither is touched by
the importer.

## One, two, three

**1. Get today's Chess Arcade.** Clone `GinoLorca/chess-arcade` into the
scratchpad (add the repo to the session first if it isn't there), or pull an
existing checkout. Then see what changed, without writing anything:

```sh
npm run arcade:import -- --from <path-to-chess-arcade> --check
```

It lists every theme it found, files that are new or out of date, themes new
in Arcade, and artwork or sounds Arcade no longer ships.

**2. Import.**

```sh
npm run arcade:import -- --from <path-to-chess-arcade>
```

`--only pieces` writes just the piece sets (when the coach asks only for new piece sets, so
no theme file or sound is overwritten); `--only themes` just the themes. If `--check` listed files Arcade no longer ships, show the coach that list and
get a yes before deleting them (their standing rule), then run again with
`--prune`. A theme new in Arcade imports with defaults; give it a config entry
(description, stamps and sticky note under `tokens`; `dimWall` when its wall is a
whole scene that words can't sit on; `boardBacking` when its board is
see-through) and its index card and stamp touches in `src/skins.css`.

**3. Look at it, then ship.** `VITE_DEMO=1 npx vite`, Settings → Theme → the
theme (its pieces go on with it). Check a lesson page, a position page, Coach
view and the analysis board in light and dark, at Mac, iPad and iPhone widths:
page background, words that sit straight on it, board and frame, pieces, a move
and its highlight, card titles in the theme's display font, no sideways scroll.
Then once with its pictures blocked: the board must still show squares. Then typecheck (`npx tsc --noEmit -p tsconfig.app.json`),
lint, build, commit with the generated files, push.

## What it maps, and what it leaves

Arcade selectors scoped to a theme (`:root[data-skin="id"] …`; Tournament Felt
is Arcade's default, `:root` / `:root:not([data-skin])`) become this app's:

- `--bg`, `--surface`, `--ink`, `--brass`… → the app's tokens through a bridge
  repeated in the dark block (the app's own dark colours come later in the
  cascade and would otherwise win)
- `…:not([data-custom-bg]) body::before` → the page pattern; `THEME_ART` /
  `THEME_ART_SVG` → artwork, with a per-device Artwork / Pattern switch
- `.sq.light` / `.sq.dark` → `.board-sq`; `.sq.last-move` → `.board-last`
- a board drawn as one picture (`.board:not(…)`) → the board frame's background,
  its squares clear over it and plain squares under it for when the picture
  hasn't loaded (a see-through board shows only those until its own picture is
  in: `glass` in the generated file, `data-glass` on the page); thumbnails keep
  the plain colours
- `.board-frame` border-image → the frame, as it is; a frame drawn with insets,
  rings and studs → one small SVG border picture (`--frame-art`). Full-size
  boards only, never the analysis board
- `.piece-wrap`, `svg[data-p]` → `.board-piece` (layout properties dropped);
  the analysis board gets the same for themes Repertoire Lab has no palette for
- the title rule's font → `--font-display` (and `.font-display`); `body` font →
  `--font-sans`

Left out on purpose: whatever moves (weather, glows, the move ring), Arcade's
phone-only layouts (`@media`), and rules for one theme with one piece set
(Stained Glass re-tints plain Staunton; it comes with its own set here).

Everything else in Arcade (drill cards, panels, buttons, HUDs) has no
counterpart here; the importer counts those rules as skipped. If a theme's
look depends on one of them, add the equivalent by hand in `src/skins.css`.

If the importer stops with "Chess Arcade has no … any more", Arcade renamed a
constant it reads (`SKIN_LABEL`, `SOUND_DATA`, `SKIN_SOUND_DEFAULTS`,
`PIECE_STYLE_DEFAULTS`, `THEME_ART`, `THEME_ART_SVG`): update the importer, don't hand-port.
