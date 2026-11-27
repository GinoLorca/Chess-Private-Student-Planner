import { useCallback, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import clsx from 'clsx'
import type { BoardArrow, BoardHighlight } from '../types/domain'
import { useLesson, usePuzzle, usePuzzleMutations, useStudent } from '../lib/queries'
import { normalizeFen } from '../lib/fen'
import { lineSteps, stepLabel } from '../lib/solution'
import { sanWithGlyph } from '../lib/glyphs'
import { useClicker } from '../hooks/useClicker'
import { Page, Card, LoadingPage, SectionLabel } from '../components/ui/Page'
import { effectiveQuizPrompt } from '../lib/prompts'
import { CopyLinkButton } from '../components/ui/CopyLink'
import { Button, IconButton } from '../components/ui/Button'
import { DrawableBoard } from '../components/board/DrawableBoard'
import { SolveBoardView, SolveStatus } from '../components/board/SolveBoard'
import { useSolve } from '../hooks/useSolve'
import { ChevronLeft, ChevronRight, ExternalLink, Eye, EyeOff, Layers, Pencil, Play, Target, Teach } from '../components/ui/Icons'
import { SendToTeachSheet } from '../components/teach/SendToTeachSheet'
import { DeconstructCard } from '../components/deconstruct/DeconstructCard'
import { ArrowProfileLabel } from '../components/board/ArrowProfileLabel'
import { isTeach } from '../lib/teach'
import { analysisHref } from '../lib/analysisLink'
import { useHideToggle } from '../hooks/useHideToggle'
import { opposite, useFlip } from '../hooks/useFlip'
import { useResumeState } from '../lib/resume'
import { MyNotes } from '../components/lesson/MyNotes'
import { findMentions } from '../lib/moveMentions'
import { useMoveDemo } from '../hooks/useMoveDemo'
import { LineBar, MoveText } from '../components/lesson/MoveText'
import { useEventSound, useMoveSound } from '../analysis/sound'
import { hasLevels } from '../lib/levels'
import { levelShown, shownPuzzle, useShownLevels } from '../lib/shownLevel'
import { LevelPicker } from '../components/deconstruct/LevelPicker'
import { StudentLinkButton } from '../components/ui/StudentLink'
import { MoveBoard } from '../components/board/MoveBoard'
import { FullscreenButton } from '../components/ui/FullscreenButton'
import { CaptureCalcCard } from '../components/lesson/CaptureCalcCard'
import { useCaptureCalc } from '../hooks/useCaptureCalc'

/**
 * One position. It opens with the eye closed: the answer and explanation
 * hidden and the board live, to be solved. Open the eye (or solve it) and
 * everything shows; the board then steps through the answer: click it,
 * click a move, or use the clicker / arrow keys.
 */
export function PuzzlePage() {
  const { studentId = '', lessonPlanId = '', puzzleId = '' } = useParams()
  const location = useLocation()
  const { data: student } = useStudent(studentId)
  const { data: lesson } = useLesson(lessonPlanId)
  const { data: original, isLoading } = usePuzzle(puzzleId)
  const { update } = usePuzzleMutations(puzzleId, lessonPlanId)
  // A broken-down position shows at the level picked for it (Beginner, Intermediate or Advanced, the
  // position itself), from the Level dropdown; everything below follows. Only the position itself is saved to.
  const shownLevels = useShownLevels()
  const levelKey = original ? levelShown(original, shownLevels) : 'advanced'
  const puzzle = useMemo(() => (original ? shownPuzzle(original, shownLevels) : undefined), [original, shownLevels])
  const atLevel = levelKey !== 'advanced'

  const steps = useMemo(() => (puzzle ? lineSteps(puzzle) : []), [puzzle])
  // The moves and squares named in the explanation and the answer's comments, to show on the board.
  const mentions = useMemo(
    () =>
      puzzle
        ? findMentions(puzzle, [{ text: puzzle.summary, at: 0 }, ...puzzle.solution.map((m, i) => ({ text: m.comment ?? '', at: i + 1 }))])
        : [],
    [puzzle],
  )
  // The move the answer is stepped to, the eye and the flip come back as
  // they were if iOS closes the app while this position is open.
  const [step, setStep] = useResumeState(`pos:${puzzleId}:step`, 0)
  const last = Math.max(0, steps.length - 1)
  const next = useCallback(() => setStep((s) => Math.min(last, s + 1)), [last, setStep])
  const prev = useCallback(() => setStep((s) => Math.max(0, s - 1)), [setStep])
  // The eye hides the answer and explanation: tap it, long-press a clicker button, or press B.
  const [hidden, toggleHidden, setHidden] = useHideToggle(true, `pos:${puzzleId}:eye`)
  // Each position opens with the eye closed: the answer hidden, the board ready to solve.
  const [sendingToTeach, setSendingToTeach] = useState(false)
  const [openedId, setOpenedId] = useState(`${puzzleId}:${levelKey}`)
  if (openedId !== `${puzzleId}:${levelKey}`) {
    // Another position opens with the eye closed; another level of this one, from its start.
    if (!openedId.startsWith(`${puzzleId}:`)) setHidden(true)
    setOpenedId(`${puzzleId}:${levelKey}`)
    setStep(0)
  }
  // With the answer hidden the board is live, to play the line out; solving
  // it brings the answer back, at the move the line was played to.
  const solve = useSolve(steps, puzzle?.id ?? puzzleId, (at) => {
    setStep(at)
    setHidden(false)
  })
  const boardRef = useRef<HTMLDivElement>(null)
  const demo = useMoveDemo({
    start: puzzle ? normalizeFen(puzzle.starting_fen, puzzle.side_to_move) : '',
    step,
    setStep,
    boardRef,
    reset: `${puzzle?.id ?? puzzleId}:${hidden}`,
  })
  // The Capture Calculator (V): turned on at whatever the board shows, it takes the board over
  // (both sides' moves, nothing saved) and the clicker and arrow keys step through its moves.
  const cc = useCaptureCalc(() => {
    const start = puzzle ? normalizeFen(puzzle.starting_fen, puzzle.side_to_move) : ''
    if (hidden) {
      const at = solve.step
      return { fen: solve.current?.fen ?? start, label: puzzle && at > 0 ? `${stepLabel(puzzle, at)} ${solve.current?.san ?? ''}` : null }
    }
    if (demo.view) return { fen: demo.view.fen, label: null }
    const at = Math.min(step, Math.max(0, steps.length - 1))
    return { fen: steps[at]?.fen ?? start, label: puzzle && at > 0 ? `${stepLabel(puzzle, at)} ${steps[at]?.san ?? ''}` : null }
  })
  // While a side line from the text is up, the clicker and arrow keys walk it.
  const { forward: demoForward, back: demoBack } = demo
  const stepForward = useCallback(() => demoForward() || next(), [demoForward, next])
  const stepBack = useCallback(() => demoBack() || prev(), [demoBack, prev])
  useClicker({ next: cc.on ? cc.forward : stepForward, prev: cc.on ? cc.back : stepBack, hold: cc.on ? undefined : toggleHidden })
  // A move shown makes its sound: stepping the answer, a side line, a move
  // played with the eye closed. Keyed by the position, so opening or closing
  // the eye on the same position is quiet. Solving it plays the win.
  const d = demo.demo
  const calcMove = cc.calc && cc.line && cc.calc.at > 0 ? cc.line.moves[cc.calc.at - 1] : null
  const shown = cc.on
    ? { fen: cc.fen ?? undefined, san: calcMove?.san }
    : hidden
    ? { fen: solve.current?.fen, san: solve.current?.san }
    : demo.view
      ? { fen: demo.view.fen, san: d?.kind === 'line' && d.ply >= 0 ? d.line.plies[d.ply].san : undefined }
      : { fen: steps[step]?.fen, san: step > 0 ? steps[step]?.san : undefined }
  useMoveSound(shown.fen ?? '', shown.san)
  useEventSound(solve.solved, 'solved')
  const [flipped] = useFlip(`pos:${puzzleId}:flip`)
  // Marks drawn on the starting position are saved with it; on a move of
  // the answer they're a sketch for that move, gone when the board moves on.
  const [sketch, setSketch] = useState<{ at: string; arrows: BoardArrow[]; highlights: BoardHighlight[] }>({ at: '', arrows: [], highlights: [] })

  if (isLoading && !puzzle) return <LoadingPage />
  const base = `/students/${studentId}/lessons/${lessonPlanId}`
  if (!puzzle || !original) return <Page back={base}>Position not found.</Page>

  const section = lesson?.sections.find((s) => s.id === puzzle.section_id)
  const fen = normalizeFen(puzzle.starting_fen, puzzle.side_to_move)
  const toMove = puzzle.side_to_move === 'w' ? 'White' : 'Black'
  const sideView = puzzle.side_to_move === 'b' ? 'black' : 'white'
  const orientation = flipped ? opposite(sideView) : sideView
  // Hidden = the quiz alone: the start position, no answer arrows, no moves, no label.
  const shownStep = hidden ? 0 : step
  const current = steps[Math.min(shownStep, last)]
  const atStart = shownStep === 0
  const lastMove = !atStart && current?.from && current?.to ? { from: current.from, to: current.to } : null
  // A side line or threat from the text, up in place of the answer.
  const showing = hidden ? null : demo.view
  // Drawings on the starting position are saved with it; anything else is a sketch.
  const editable = atStart && !showing && !atLevel
  const sketchAt = `${puzzle.id}:${showing ? showing.key : shownStep}`
  const here = sketch.at === sketchAt ? sketch : { at: sketchAt, arrows: [], highlights: [] }
  // The move just played, as an arrow, on a move the coach hasn't marked; a
  // marked move shows only what was drawn on it, as the editor does.
  const marked = Boolean(current?.arrows?.length || current?.highlights?.length)
  const moveArrow = !atStart && !marked && current?.arrow ? current.arrow : null
  // On a move of the answer: what the coach drew there in the editor, and its symbol.
  const moveMarks = !atStart && !showing && current ? { arrows: current.arrows ?? [], highlights: current.highlights ?? [] } : { arrows: [], highlights: [] }
  const glyph = !atStart && !showing && current?.glyph && current.to ? { square: current.to, glyph: current.glyph } : null
  const shownArrows = showing ? showing.arrows : moveArrow ? [moveArrow, ...moveMarks.arrows] : moveMarks.arrows
  const mark = demo.mark
  const unmarked = (list: BoardHighlight[]) => list.filter((h) => !(mark && h.square === mark.square && h.color === mark.color))

  return (
    <Page
      back={base}
      eyebrow={[student?.name, lesson ? `Lesson ${lesson.plan.number}` : null, section?.title].filter(Boolean).join(' · ')}
      width="full"
      actions={
        <>
          <IconButton label={hidden ? 'Show answer and explanation' : 'Hide answer and explanation'} onClick={toggleHidden}>
            {hidden ? <EyeOff /> : <Eye />}
          </IconButton>
          <CopyLinkButton puzzleId={original.id} />
          {/* A link for a student with no account to solve it; her moves come up live on the Watch view. */}
          <StudentLinkButton puzzle={puzzle} />
          {/* The position as the student sees it, on Repertoire Lab's analysis board, with its line to step through. */}
          <Link
            to={analysisHref({
              fen,
              orientation,
              back: location.pathname + location.search,
              title: hidden ? '' : puzzle.label,
              line: puzzle.solution.map((m) => m.san),
            })}
          >
            {/* Icons alone on a phone, so the top bar fits. */}
            <Button variant="ghost" size="sm" icon={<Target size={16} />} aria-label="Analyze" title="Analyze">
              <span className="hidden sm:inline">Analyze</span>
            </Button>
          </Link>
          {/* A copy for teaching anyone, the student taken out (Teach folders don't send to themselves). */}
          {student && !isTeach(student) && (
            <Button variant="ghost" size="sm" icon={<Teach size={16} />} aria-label="Send to Teach" title="Send to Teach" onClick={() => setSendingToTeach(true)}>
              <span className="hidden sm:inline">Teach</span>
            </Button>
          )}
          {/* De-Construct is also a card below on every size; up here where there's room. */}
          <Link to={`${base}/puzzles/${original.id}/deconstruct`} className="hidden lg:block">
            <Button variant="ghost" size="sm" icon={<Layers size={16} />} title="De-Construct: Beginner, Intermediate, Advanced">
              De-Construct
            </Button>
          </Link>
          <Link to={`${base}/coach?p=${original.id}`}>
            <Button variant="ghost" size="sm" icon={<Play size={16} />} aria-label="Coach view" title="Coach view">
              <span className="hidden sm:inline">Coach view</span>
            </Button>
          </Link>
          {/* At a level, Edit opens that level in the editor. */}
          <Link to={atLevel ? `${base}/puzzles/${original.id}/levels/${levelKey}/edit` : `${base}/puzzles/${original.id}/edit`}>
            {/* On a phone the pencil alone, so the top bar keeps to the screen. */}
            <Button variant="primary" size="sm" icon={<Pencil size={16} />} aria-label="Edit" title="Edit">
              <span className="hidden sm:inline">Edit</span>
            </Button>
          </Link>
        </>
      }
    >
      {/* iPad and iPhone get the larger board. A Mac (a mouse or trackpad) keeps its own sizes, larger in a wide window, and never
          taller than the window, so the whole board is always in view. */}
      <div className="mx-auto grid max-w-6xl gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:items-start pointer-fine:lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] pointer-fine:min-[1280px]:max-w-[1300px] pointer-fine:min-[1280px]:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="mx-auto w-full min-w-0 max-w-[644px] pointer-fine:max-w-[min(560px,calc(100svh-190px))] pointer-fine:min-[1280px]:max-w-[min(665px,calc(100svh-190px))]">
          {/* The title sits on its own paper strip so it reads on any skin's background. */}
          <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-xl border border-line bg-surface px-4 py-2.5 shadow-card">
            {/* Room for the name first: on a phone the Level dropdown and whose move go under it. */}
            <h1 className="min-w-[9rem] flex-1 truncate text-[24px] font-bold tracking-tight text-ink">{hidden ? 'Position' : puzzle.label || 'Untitled position'}</h1>
            <span className="flex shrink-0 items-center gap-3">
              {/* Broken down: the level it's shown at, picked here. */}
              {hasLevels(original) && (
                <LevelPicker
                  puzzle={original}
                  value={levelKey}
                  runTo={`${base}/present?levels=${original.id}&from=position`}
                  editTo={`${base}/puzzles/${original.id}/deconstruct`}
                />
              )}
              <span className="text-[14px] font-semibold text-ink-2">{toMove} to play</span>
            </span>
          </div>
          {/* The starting position carries the saved annotations; each answer
              move shows its own arrow. Drawings are saved only on the start. */}
          <div ref={boardRef}>
          {cc.on && cc.fen ? (
            // The Capture Calculator's board: moves for both sides, a sketch of its own.
            <MoveBoard fen={cc.fen} orientation={orientation} lastMove={cc.lastMove} onMove={(san) => cc.play(san)} />
          ) : hidden ? (
            // The answer hidden, the board is live: play the line out.
            <SolveBoardView solve={solve} orientation={orientation} />
          ) : (
            <DrawableBoard
              fen={showing ? showing.fen : atStart || !current ? fen : current.fen}
              arrows={editable ? puzzle.arrows : [...shownArrows, ...here.arrows]}
              highlights={[...(editable ? puzzle.highlights : [...moveMarks.highlights, ...here.highlights]), ...(mark ? [mark] : [])]}
              lastMove={showing ? showing.lastMove : lastMove}
              glyph={glyph}
              orientation={orientation}
              onArrowsChange={(arrows) =>
                // The move's own arrow is shown, not drawn: it stays out of the sketch.
                editable ? update.mutate({ arrows }) : setSketch((s) => ({ ...(s.at === sketchAt ? s : here), arrows: arrows.filter((a) => !shownArrows.includes(a)) }))
              }
              onHighlightsChange={(highlights) =>
                editable
                  ? update.mutate({ highlights: unmarked(highlights) })
                  : setSketch((s) => ({ ...(s.at === sketchAt ? s : here), highlights: unmarked(highlights).filter((h) => !moveMarks.highlights.includes(h)) }))
              }
              onClick={showing ? stepForward : last > 0 ? next : undefined}
            />
          )}
          </div>
          <ArrowProfileLabel className="mt-1.5 block px-1" />
          {cc.on ? (
            <div className="mt-3 flex items-center gap-2">
              <Button variant="secondary" size="md" icon={<ChevronLeft size={18} />} onClick={cc.back} disabled={!cc.calc?.at}>
                Back
              </Button>
              <p className="min-w-0 flex-1 truncate text-center text-[14px] font-semibold text-on-bg-2">Capture Calculator</p>
              <Button variant="secondary" size="md" onClick={cc.forward} disabled={(cc.calc?.at ?? 0) >= (cc.calc?.sans.length ?? 0)}>
                Forward
                <ChevronRight size={18} />
              </Button>
            </div>
          ) : showing ? (
            <LineBar demo={demo} puzzle={puzzle} className="mt-3" />
          ) : last > 0 && !hidden && (
            <div className="mt-3 flex items-center gap-2">
              <Button variant="secondary" size="md" icon={<ChevronLeft size={18} />} onClick={prev} disabled={atStart}>
                Back
              </Button>
              <p className="min-w-0 flex-1 truncate text-center font-mono text-[15px] font-semibold whitespace-nowrap text-on-bg">
                {atStart ? 'Start' : `${stepLabel(puzzle, shownStep)} ${current?.san ?? ''}${current?.glyph ?? ''}`}
                <span className="ml-2 font-sans text-[12px] font-medium whitespace-nowrap text-on-bg-2 tabular-nums">
                  {shownStep} / {last}
                </span>
              </p>
              <Button variant="soft" size="md" onClick={next} disabled={shownStep >= last}>
                {atStart ? 'Play first move' : shownStep >= last ? 'End of line' : 'Next move'}
                <ChevronRight size={18} />
              </Button>
            </div>
          )}
          {/* The Capture Calculator (V) and full screen, under the board. */}
          <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
            <FullscreenButton />
            <Button
              variant={cc.on ? 'soft' : 'secondary'}
              size="sm"
              onClick={cc.toggle}
              title="Play out a capture sequence and keep a running material count (V)"
              aria-pressed={cc.on}
            >
              Capture Calculator
            </Button>
          </div>
        </div>

        <div className="space-y-4">
          {cc.on && (
            <CaptureCalcCard
              line={cc.line}
              count={cc.count}
              start={cc.startLine}
              hidden={cc.hidden}
              onHide={cc.setHidden}
              onGo={cc.go}
              onDone={cc.stop}
              engine={cc.engine}
              flipped={orientation === 'black'}
            />
          )}
          <Card className="p-4">
            <SectionLabel>Quiz prompt</SectionLabel>
            <p className="text-[17px] leading-snug font-medium text-ink">{effectiveQuizPrompt(puzzle, section?.title)}</p>
          </Card>

          <Card className="p-4">
            <SectionLabel>Answer</SectionLabel>
            {hidden ? (
              solve.step > 0 || solve.misses > 0 ? (
                <SolveStatus solve={solve} label={(i) => stepLabel(puzzle, i)} onReveal={toggleHidden} />
              ) : (
                <p className="text-[14px] text-ink-3">Hidden with the explanation.</p>
              )
            ) : puzzle.solution.length === 0 ? (
              <p className="text-[15px] text-ink-3">No solution recorded yet.</p>
            ) : (
              <ol className="-mx-2 space-y-0.5">
                {puzzle.solution.map((move, i) => {
                  const on = step === i + 1 && !showing
                  return (
                    // The whole row steps the answer there; moves named in its comment sit above that.
                    <li
                      key={i}
                      className={clsx('relative flex items-baseline gap-3 rounded-lg px-2 py-1 transition', on ? 'bg-accent-soft' : 'hover:bg-surface-2')}
                    >
                      <button
                        onClick={() => {
                          demo.close()
                          setStep(i + 1)
                        }}
                        aria-current={on ? 'step' : undefined}
                        className="flex shrink-0 items-baseline gap-3 text-left after:absolute after:inset-0 after:rounded-lg"
                      >
                        <span className="w-8 shrink-0 text-right font-mono text-[13px] text-ink-3 tabular-nums">{stepLabel(puzzle, i + 1)}</span>
                        <span className="font-mono text-[17px] font-semibold text-ink">{sanWithGlyph(move)}</span>
                      </button>
                      {move.comment && !hidden && (
                        <span className="text-[14px] text-ink-2">
                          <MoveText text={move.comment} mentions={mentions[i + 1] ?? []} demo={demo} />
                        </span>
                      )}
                    </li>
                  )
                })}
              </ol>
            )}
          </Card>

          {(hidden || puzzle.summary || puzzle.solution.some((m) => m.comment)) && (
            <Card className="p-4">
              <div className="flex items-center justify-between">
                <SectionLabel className="mb-0">Explanation</SectionLabel>
                <IconButton label={hidden ? 'Show explanation' : 'Hide explanation'} onClick={toggleHidden} className="-mr-2">
                  {hidden ? <EyeOff /> : <Eye />}
                </IconButton>
              </div>
              {hidden ? (
                <p className="mt-1 text-[14px] text-ink-3">Answer and explanation hidden.</p>
              ) : (
                puzzle.summary && (
                  <p className="mt-2 text-[16px] leading-relaxed whitespace-pre-wrap text-ink">
                    <MoveText text={puzzle.summary} mentions={mentions[0] ?? []} demo={demo} />
                  </p>
                )
              )}
            </Card>
          )}

          <Card className="p-4">
            <MyNotes key={original.id} puzzle={original} lessonPlanId={lessonPlanId} hidden={hidden} />
          </Card>

          {/* Once it's broken down, the Level dropdown above the board takes over from this card. */}
          {!hasLevels(original) && (
            <Card className="p-4">
              <DeconstructCard puzzle={original} to={`${base}/puzzles/${original.id}/deconstruct`} presentTo={`${base}/present?levels=${original.id}`} hidden={hidden} />
            </Card>
          )}

          {puzzle.reference_url && (
            <a
              href={puzzle.reference_url}
              target="_blank"
              rel="noreferrer"
              className="block text-[14px] font-medium text-accent-on-bg underline-offset-2 hover:underline"
            >
              {puzzle.reference_label || puzzle.reference_url}
              <ExternalLink size={13} className="ml-1 inline-block align-[-1px]" />
            </a>
          )}
        </div>
      </div>
      <SendToTeachSheet
        open={sendingToTeach}
        onClose={() => setSendingToTeach(false)}
        studentName={student?.name ?? ''}
        items={[{ puzzle: original, sectionTitle: section?.title ?? 'Positions' }]}
      />
    </Page>
  )
}
