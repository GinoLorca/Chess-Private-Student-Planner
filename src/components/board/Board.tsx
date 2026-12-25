import { memo, type ComponentType, type CSSProperties, type HTMLAttributes, type ReactNode, type Ref } from 'react'
import clsx from 'clsx'
import type { BoardArrow, BoardHighlight, MoveGlyph } from '../../types/domain'
import { FILES, cellToSquare, isLightSquare, parsePlacement, squareToCell, type Orientation } from '../../lib/fen'
import { glyphInfo } from '../../lib/glyphs'
import { usePieceSet } from '../../state/PieceSetContext'
import { haloFor, highlightAlpha, solid, useArrowProfile } from '../../lib/arrowProfiles'
import { Arrows } from './Arrows'

export interface BoardProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  ref?: Ref<HTMLDivElement>
  fen: string
  orientation?: Orientation
  arrows?: BoardArrow[]
  highlights?: BoardHighlight[]
  /** Squares of the most recent move, tinted the way lichess does it. */
  lastMove?: { from: string; to: string } | null
  selected?: string | null
  coordinates?: boolean
  /** Squares whose piece should be hidden (e.g. the piece currently being dragged). */
  hiddenSquares?: string[]
  /** Interactive boards block scrolling gestures so a drag doesn't pan the page. */
  interactive?: boolean
  /** Extra layer rendered above pieces but below arrows (drop targets, ghosts…). */
  overlay?: ReactNode
  /** A move's symbol (!, ??…), as a badge in the corner of the square it landed on, the way Lichess Study shows it. */
  glyph?: { square: string; glyph: MoveGlyph } | null
}

/**
 * The one board used everywhere: thumbnails, the coach view, the editor. It is
 * a plain 8x8 grid of squares with an SVG arrow layer sharing the same box, so
 * every layer lines up by construction. Pieces come from the coach's chosen set.
 */
export const Board = memo(function Board({
  fen,
  orientation = 'white',
  arrows = [],
  highlights = [],
  lastMove = null,
  selected = null,
  coordinates = true,
  hiddenSquares,
  interactive = false,
  overlay,
  glyph = null,
  className,
  style,
  ...rest
}: BoardProps) {
  const { pieces } = usePieceSet()
  const profiled = useArrowProfile() !== 'default'
  const placement = parsePlacement(fen)
  const highlightBySquare = new Map(highlights.map((h) => [h.square, h.color]))
  const hidden = new Set(hiddenSquares ?? [])

  // Each square is its own memoised component, so a render (a drag, a new
  // arrow, a selection) only repaints the squares whose content changed; the
  // pieces' drawings aren't rebuilt on every pointer move.
  const cells: ReactNode[] = []
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const square = cellToSquare(x, y, orientation)
      const code = placement[square]
      cells.push(
        <Square
          key={square}
          square={square}
          Piece={code && !hidden.has(square) ? pieces[code] : null}
          highlight={highlightBySquare.get(square)}
          profiled={profiled}
          last={lastMove?.to === square ? 'to' : lastMove?.from === square ? 'from' : undefined}
          selected={selected === square}
          file={coordinates && y === 7}
          rank={coordinates && x === 0}
        />,
      )
    }
  }

  // A container so coordinate labels can size themselves in cqw — a fixed
  // fraction of the board's width, whatever size the board is rendered at.
  const boardStyle: CSSProperties = {
    containerType: 'inline-size',
    border: 'max(1px, 0.55cqw) solid var(--board-line)',
    ...style,
  }

  return (
    <div
      {...rest}
      data-no-pull
      // A board without coordinates is a small one (thumbnails, previews): skins keep its frame thin.
      data-bare={coordinates ? undefined : ''}
      className={clsx(
        'board-frame relative grid aspect-square w-full grid-cols-8 grid-rows-8 overflow-hidden rounded-sm shadow-card select-none [-webkit-touch-callout:none]',
        interactive && 'touch-none',
        className,
      )}
      style={boardStyle}
    >
      {cells}
      {overlay}
      <Arrows arrows={arrows} orientation={orientation} />
      {glyph && <GlyphBadge {...glyph} orientation={orientation} />}
    </div>
  )
})

function GlyphBadge({ square, glyph, orientation }: { square: string; glyph: MoveGlyph; orientation: Orientation }) {
  const { x, y } = squareToCell(square, orientation)
  const info = glyphInfo(glyph)
  return (
    <span
      className="board-glyph pointer-events-none absolute flex items-center justify-center rounded-full font-sans leading-none font-bold text-white"
      title={info.name}
      aria-label={`${info.name} (${glyph})`}
      style={{
        // The square's top-right corner, a little in from the edge so the board's frame never cuts it.
        left: `${(x + 1) * 12.5 - 5.6}%`,
        top: `${y * 12.5 + 0.6}%`,
        width: '5cqw',
        height: '5cqw',
        fontSize: glyph.length > 1 ? '2.5cqw' : '3.1cqw',
        letterSpacing: glyph.length > 1 ? '-0.04em' : undefined,
        background: info.color,
        boxShadow: '0 0 0 max(1px, 0.3cqw) rgba(255,255,255,.85), 0 1px 3px rgba(0,0,0,.35)',
      }}
    >
      {glyph}
    </span>
  )
}

export { FILES }

const Square = memo(function Square({
  square,
  Piece,
  highlight,
  profiled,
  last,
  selected,
  file,
  rank,
}: {
  square: string
  Piece: ComponentType | null
  highlight?: string
  /** An arrow colour profile is on: highlights stronger, with a ring and a halo (Chess Arcade's annoSquareShadow). */
  profiled?: boolean
  last?: 'from' | 'to'
  selected: boolean
  /** Show the file letter / rank number in this square's corner. */
  file: boolean
  rank: boolean
}) {
  const light = isLightSquare(square)
  const coordColor = light ? 'var(--board-coord-on-light)' : 'var(--board-coord-on-dark)'
  return (
    <div
      data-square={square}
      className={clsx('board-sq relative', light ? 'light' : 'dark')}
      // Each square draws half the line; neighbours meet to make one stroke.
      style={SQUARE_LINE}
    >
      {last && <div className={clsx('board-last absolute inset-0', last)} />}
      {highlight && <div className="board-hl absolute inset-0" style={{ ...(profiled ? profiledHighlight(highlight) : { background: highlight }), '--hl': solid(highlight), '--hl-halo': haloFor(highlight) } as CSSProperties} />}
      {selected && <div className="absolute inset-0" style={SELECTED} />}
      {Piece && (
        <div className="board-piece absolute inset-[6%]">
          <Piece />
        </div>
      )}
      {rank && (
        <span className="pointer-events-none absolute top-[3%] left-[6%] text-[2.6cqw] leading-none font-bold" style={{ color: coordColor }}>
          {square[1]}
        </span>
      )}
      {file && (
        <span className="pointer-events-none absolute right-[7%] bottom-[3%] text-[2.6cqw] leading-none font-bold" style={{ color: coordColor }}>
          {square[0]}
        </span>
      )}
    </div>
  )
})

/** A highlight with a profile on: 70% (black 55%) so each colour keeps its own on a coloured square, ringed and haloed. */
function profiledHighlight(color: string): CSSProperties {
  // Only the pen colours (a highlight's colour with its 40% alpha); anything else the app paints stays as given.
  if (!/^#[0-9a-f]{8}$/i.test(color)) return { background: color }
  const c = solid(color)
  const halo = haloFor(c) === 'rgba(255,255,255,.6)' ? `max(3.5px, 0.75cqw) ${haloFor(c)}` : `max(3px, 0.68cqw) ${haloFor(c)}`
  return { background: c + highlightAlpha(c, true), boxShadow: `inset 0 0 0 max(2px, 0.45cqw) ${c}, inset 0 0 0 ${halo}` }
}

const SQUARE_LINE: CSSProperties = { boxShadow: 'inset 0 0 0 0.14cqw var(--board-line)' }
const SELECTED: CSSProperties = { boxShadow: 'inset 0 0 0 0.35em var(--board-select), inset 0 0 0 calc(0.35em + 1.5px) var(--board-select-edge)' }
