import type { CSSProperties } from 'react'
import clsx from 'clsx'
import { PIECE_SETS } from '../../lib/pieceSets'
import { PieceSetOverrideContext, useVisuals } from '../../state/PieceSetContext'
import { FOLDER_SKIN, SKINS } from '../../lib/skins'
import { resolveBoard } from '../../lib/boardThemes'
import { START_FEN } from '../../lib/fen'
import { FOLDER_COLORS } from '../../lib/colors'
import { Board } from '../board/Board'
import { StatusStamp } from '../lesson/Folder'
import { Check } from './Icons'

/** Every theme to pick from, each in its own look: in Settings, and during a live lesson. */
export function ThemeGrid({ className }: { className?: string }) {
  const { skin, setSkin, boardTheme, customBoard } = useVisuals()
  // Folder's boards take the coach's own colours (Settings → Board colours); a theme's squares are its own.
  const own = resolveBoard(boardTheme, customBoard)
  const ownBoard = { '--board-light': own.light, '--board-dark': own.dark } as CSSProperties
  return (
    <div className={clsx('grid grid-cols-2 gap-3', className)}>
      {SKINS.map((sk) => {
        const selected = skin === sk.id
        return (
          <button
            key={sk.id}
            onClick={() => setSkin(sk.id)}
            aria-pressed={selected}
            className={clsx(
              'skin-surface relative overflow-hidden rounded-2xl border-2 p-3 text-left transition',
              selected ? 'border-accent' : 'border-line hover:border-line-strong',
            )}
            data-skin={sk.id}
            style={{ background: 'var(--surface)', color: 'var(--ink)', fontFamily: 'var(--font-sans)', ...(sk.id === FOLDER_SKIN && ownBoard) }}
          >
            {/* Shown with the pieces it comes with; the one that's on, with the pieces that are. */}
            <PieceSetOverrideContext.Provider value={selected ? null : PIECE_SETS[sk.suggestedPieceSet]}>
              <SkinPreview />
            </PieceSetOverrideContext.Provider>
            <span className="mt-2.5 block truncate text-[15px] leading-tight font-bold" style={{ fontFamily: 'var(--font-display)' }}>
              {sk.label}
            </span>
            <span className="mt-0.5 block text-[12px] leading-snug" style={{ color: 'var(--ink-2)' }}>
              {sk.description}
            </span>
            {selected && (
              <span className="absolute top-2 right-2 grid h-6 w-6 place-items-center rounded-full bg-accent text-accent-ink">
                <Check size={14} />
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}

/** A folder in miniature: tab, stamp, sticky note and a board on an index card, all in the card's skin. */
function SkinPreview() {
  const color = FOLDER_COLORS[0]
  return (
    <div className="pointer-events-none" aria-hidden>
      <div className="pl-2">
        <span
          className="folder-tab flex h-5 w-fit items-center gap-1 rounded-t-lg px-2 text-[9px] font-bold tracking-[0.08em] text-black/60 uppercase"
          style={{ background: color }}
        >
          <span className="block h-1.5 w-1.5 rounded-[1px] bg-black/35" />
          Student
        </span>
      </div>
      <div className="folder-body rounded-r-xl rounded-bl-xl p-2 shadow-[0_10px_22px_-16px_rgba(0,0,0,0.45)]" style={{ background: color }}>
        <div className="flex items-start gap-2">
          <div className="index-card w-[62px] shrink-0 rounded-md border border-line bg-surface p-1 shadow-[0_6px_14px_-10px_rgba(0,0,0,0.5)]">
            <Board fen={START_FEN} coordinates={false} className="rounded-[2px] shadow-none" />
          </div>
          <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5 pt-0.5">
            <StatusStamp status="taught" size="sm" />
            <div className="folder-sticky w-full rotate-[1.5deg]">
              <div className="sticky-paper rounded-xs bg-sticky px-2 py-1.5 text-[9px] leading-snug font-semibold text-sticky-ink">
                Agenda
                <br />
                Back rank
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
