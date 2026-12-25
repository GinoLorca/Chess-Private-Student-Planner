import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import clsx from 'clsx'
import type { BoardArrow, BoardHighlight, LessonStatus, Puzzle } from '../types/domain'
import { useCodesMissing, useLesson, useLessonContentMutations, useStudent } from '../lib/queries'
import { StatusDot } from '../components/lesson/StatusDot'
import { nextStatus } from '../lib/lessonStatus'
import { canSolveLine, lineSteps, sameMove, stepLabel } from '../lib/solution'
import { normalizeFen, pieceList, type Orientation, type SideSetup } from '../lib/fen'
import { useSessionSet } from '../hooks/useSessionSet'
import { useWakeLock } from '../hooks/useWakeLock'
import { useClicker } from '../hooks/useClicker'
import { useSwipeNav } from '../hooks/useSwipeNav'
import { DrawableBoard } from '../components/board/DrawableBoard'
import { MoveBoard } from '../components/board/MoveBoard'
import { SolveBoardView, SolveStatus } from '../components/board/SolveBoard'
import { useSolve } from '../hooks/useSolve'
import { effectiveQuizPrompt } from '../lib/prompts'
import { Button, IconButton } from '../components/ui/Button'
import { LoadingPage, Page, SectionLabel } from '../components/ui/Page'
import { PaperCard, StickyNote } from '../components/lesson/Folder'
import { FOLDER_COLORS, onColor } from '../lib/colors'
import { Check, ChevronLeft, ChevronRight, Close, Document, ExternalLink, Eye, EyeOff } from '../components/ui/Icons'
import { SendToTeachSheet } from '../components/teach/SendToTeachSheet'
import { isTeach } from '../lib/teach'
import { addedSquares, hasLevels, levelPuzzle, levelRun, type LevelKey } from '../lib/levels'
import { levelShown, useShownLevels } from '../lib/shownLevel'
import { LevelPicker } from '../components/deconstruct/LevelPicker'
import { StudentLinkButton } from '../components/ui/StudentLink'
import { CaptureCalcCard } from '../components/lesson/CaptureCalcCard'
import { useCaptureCalc } from '../hooks/useCaptureCalc'
import { LevelMarks } from '../components/deconstruct/LevelMarks'
import { ArrowProfileLabel } from '../components/board/ArrowProfileLabel'
import { useHideToggle } from '../hooks/useHideToggle'
import { useFlip } from '../hooks/useFlip'
import { useResumeState } from '../lib/resume'
import { MyNotes } from '../components/lesson/MyNotes'
import { analysisHref } from '../lib/analysisLink'
import { findMentions } from '../lib/moveMentions'
import { useMoveDemo } from '../hooks/useMoveDemo'
import { LineBar, MoveText } from '../components/lesson/MoveText'
import { playEventSound, useEventSound, useMoveSound } from '../analysis/sound'

type Mode = 'coach' | 'present' | 'learn'

/**
 * The lesson-table views. Coach: everything visible — set-up list, prompt,
 * answer stepper, notes — for the coach's eyes across the board. Present: the
 * student's view, quiz first, answer on reveal. Learn: the board is live and
 * nothing is given away until the line is played out or given up. Same
 * skeleton, different defaults.
 */
export function LessonViewPage({ mode }: { mode: Mode }) {
  // A levels run is a list of its own: a fresh view going in and coming back out, so it starts where the
  // link says (the run at Beginner; back out, at the position) and not at the other list's place.
  const [params] = useSearchParams()
  return <LessonView key={params.get('levels') ?? ''} mode={mode} />
}

function LessonView({ mode }: { mode: Mode }) {
  const { studentId = '', lessonPlanId = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const { data: student } = useStudent(studentId)
  const { data: lesson, isLoading } = useLesson(lessonPlanId)
  useWakeLock()
  // Present and Learn open with the skin's "match start".
  useEffect(() => {
    if (mode !== 'coach') playEventSound('matchStart')
  }, [mode])

  const startId = params.get('p')
  // A shared link (solo) shows one position and nothing about whose lesson it
  // is: no student name, no lesson number, no neighbours to swipe to.
  const solo = params.get('solo') === '1'
  // De-Construct: one position's levels in order, Beginner to Advanced, the pieces each adds settling on.
  const levelsOf = params.get('levels')

  const items = useMemo((): { puzzle: Puzzle; sectionTitle: string; fresh?: string[] }[] => {
    if (!lesson) return []
    const all = lesson.sections.flatMap((section) =>
      (lesson.puzzlesBySection[section.id] ?? []).map((puzzle) => ({ puzzle, sectionTitle: section.title })),
    )
    if (levelsOf) {
      const source = all.find((it) => it.puzzle.id === levelsOf)?.puzzle
      if (!source) return []
      const run = levelRun(source)
      return run.map((l, i) => ({
        puzzle: l.puzzle,
        sectionTitle: l.name,
        fresh: i > 0 ? addedSquares(run[i - 1].puzzle.starting_fen, l.puzzle.starting_fen) : [],
      }))
    }
    return solo ? all.filter((it) => it.puzzle.id === startId) : all
  }, [lesson, solo, startId, levelsOf])

  const [index, setIndex] = useState(() => Math.max(0, items.findIndex((i) => i.puzzle.id === startId)))
  const [direction, setDirection] = useState(1)
  // "Mark taught" (Coach view) is the position's own dot, turned green: saved and synced like a tap
  // on the dot. Taken back this visit, it goes back to the colour it had.
  const { setPuzzleStatus } = useLessonContentMutations(lessonPlanId)
  const dotBefore = useRef(new Map<string, LessonStatus>())
  // Learn view keeps a tally for the session: solved on the board, or shown.
  const solved = useSessionSet(`learn-solved-${lessonPlanId}`)
  const shown = useSessionSet(`learn-shown-${lessonPlanId}`)
  // The eye in the top bar (or the clicker's third button) hides the notes across positions.
  const [notesHidden, toggleNotes] = useHideToggle(false, `${mode}:${lessonPlanId}:eye`)
  // Each broken-down position at the level picked for it (the Level dropdown), remembered on the device.
  const shownLevels = useShownLevels()

  // Once the lesson loads, land on the requested puzzle (deep link from a position page).
  useEffect(() => {
    if (!startId || items.length === 0) return
    const i = items.findIndex((it) => it.puzzle.id === startId)
    if (i >= 0) setIndex(i)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.length])

  const go = useCallback(
    (next: number) => {
      if (next < 0 || next >= items.length) return
      setDirection(next > index ? 1 : -1)
      setIndex(next)
      setParams({ p: items[next].puzzle.id, ...(levelsOf ? { levels: levelsOf } : {}) }, { replace: true })
    },
    [index, items, setParams, levelsOf],
  )

  const base = `/students/${studentId}/lessons/${lessonPlanId}`
  // Levels opened from a lesson go back to that position in it; from the position's page or the
  // De-Construct page, back there.
  const fromLesson = params.get('from')
  const exitTo = solo
    ? '/'
    : levelsOf
      ? fromLesson === 'coach' || fromLesson === 'present' || fromLesson === 'learn'
        ? `${base}/${fromLesson}?p=${levelsOf}`
        : fromLesson === 'position'
          ? `${base}/puzzles/${levelsOf}`
          : `${base}/puzzles/${levelsOf}/deconstruct`
      : base
  // A sideways swipe anywhere on the screen turns the page, as in Photos.
  const swipe = useSwipeNav((dir) => go(index + dir))

  if (isLoading && !lesson) return <LoadingPage />
  if (!lesson || items.length === 0) {
    return (
      <Page back={base} title="Nothing to show yet">
        <p className="text-ink-2">Add a position to this lesson first.</p>
      </Page>
    )
  }

  const current = items[Math.min(index, items.length - 1)]
  // The position as it's shown: at its picked level, unless this is a levels run already.
  const atKey: LevelKey = levelsOf ? 'advanced' : levelShown(current.puzzle, shownLevels)
  const at = { key: atKey, puzzle: levelPuzzle(current.puzzle, atKey) }

  return (
    <div className="flex min-h-svh touch-pan-y flex-col" {...swipe}>
      <header className="page-header pt-safe sticky top-0 z-30 border-b border-line bg-bg/85 backdrop-blur-md">
        <div className="mx-auto flex h-12 max-w-7xl items-center gap-2 px-2">
          <IconButton label="Exit" onClick={() => navigate(exitTo)}>
            <Close />
          </IconButton>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold text-on-bg">
              {mode === 'coach' ? "Coach's view" : mode === 'learn' ? 'Learn' : 'Presenting'}
              {!solo && (
                <span className="text-on-bg-2">
                  {' '}
                  · {levelsOf ? `De-Construct · ${current.sectionTitle}` : `${student?.name} · Lesson ${lesson.plan.number}`}
                </span>
              )}
            </p>
          </div>
          {mode === 'learn' && (
            <span className="hidden rounded-full bg-surface-2 px-2.5 py-0.5 text-[13px] font-semibold text-ink-2 tabular-nums sm:inline">
              {solved.set.size} solved · {shown.set.size} shown
            </span>
          )}
          {!solo && (
            <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-[13px] font-semibold text-ink-2 tabular-nums">
              {index + 1} / {items.length}
            </span>
          )}
          <IconButton label={notesHidden ? 'Show explanation' : 'Hide explanation'} onClick={toggleNotes}>
            {notesHidden ? <EyeOff /> : <Eye />}
          </IconButton>
          {mode === 'coach' && (
            <Link to={`${base}/sheet`}>
              <IconButton label="Lesson sheet">
                <Document />
              </IconButton>
            </Link>
          )}
        </div>
        <div className={clsx('mx-auto flex max-w-7xl gap-1 px-3 pb-2', solo && 'hidden')}>
          {items.map((it, i) => (
            <button
              key={it.puzzle.id}
              onClick={() => go(i)}
              aria-label={`Position ${i + 1}`}
              className={clsx(
                'h-1.5 flex-1 rounded-full transition',
                i === index
                  ? 'bg-accent'
                  : (mode === 'learn' ? solved.set.has(it.puzzle.id) : it.puzzle.status === 'taught')
                    ? 'bg-accent/40'
                    : mode === 'learn' && shown.set.has(it.puzzle.id)
                      ? 'bg-ink-3/50'
                      : 'bg-line-strong',
              )}
            />
          ))}
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-3 pb-28">
        <AnimatePresence mode="wait" initial={false} custom={direction}>
          <motion.div
            key={`${mode}-${at.puzzle.id}`}
            custom={direction}
            initial={{ opacity: 0, x: direction * 40 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: direction * -40 }}
            transition={{ duration: 0.18 }}
          >
            <PuzzleView
              key={`${mode}-${at.puzzle.id}`}
              puzzle={at.puzzle}
              original={levelsOf ? undefined : current.puzzle}
              levelKey={at.key}
              sectionTitle={current.sectionTitle}
              position={index + 1}
              mode={mode}
              color={student?.color ?? FOLDER_COLORS[0]}
              teachFrom={student && !isTeach(student) && !levelsOf && at.key === 'advanced' ? student.name : undefined}
              level={levelsOf ? { fresh: current.fresh ?? [] } : at.key !== 'advanced' ? { fresh: [] } : undefined}
              onSwipe={(dir) => go(index + dir)}
              onExit={() => navigate(exitTo)}
              onResult={(kind) => (kind === 'solved' ? solved.add : shown.add)(current.puzzle.id)}
              notesHidden={notesHidden}
              onToggleNotes={toggleNotes}
            />
          </motion.div>
        </AnimatePresence>
      </main>

      <nav className={clsx('page-header pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-line bg-bg/90 backdrop-blur-md', solo && 'hidden')}>
        <div className="mx-auto flex max-w-7xl items-center gap-2 px-3 py-2">
          <Button variant="secondary" icon={<ChevronLeft size={18} />} onClick={() => go(index - 1)} disabled={index === 0} aria-label="Previous">
            <span className="max-[430px]:hidden">Previous</span>
          </Button>
          <div className="flex-1" />
          {mode === 'coach' && !levelsOf && (
            <Button
              variant={current.puzzle.status === 'taught' ? 'soft' : 'ghost'}
              icon={<Check size={18} />}
              title="This position's dot: green (taught), saved on every device"
              onClick={() => {
                const p = current.puzzle
                if (p.status === 'taught') {
                  setPuzzleStatus.mutate({ puzzle: p, status: dotBefore.current.get(p.id) ?? 'in_progress' })
                } else {
                  dotBefore.current.set(p.id, p.status ?? 'planned')
                  setPuzzleStatus.mutate({ puzzle: p, status: 'taught' })
                }
              }}
            >
              {current.puzzle.status === 'taught' ? 'Taught' : 'Mark taught'}
            </Button>
          )}
          <div className="flex-1" />
          <Button variant="primary" onClick={() => go(index + 1)} disabled={index === items.length - 1}>
            Next
            <ChevronRight size={18} />
          </Button>
        </div>
      </nav>
    </div>
  )
}

function PuzzleView({
  puzzle,
  sectionTitle,
  position,
  mode,
  color,
  teachFrom,
  level,
  onSwipe,
  onExit,
  onResult,
  notesHidden,
  onToggleNotes,
  original,
  levelKey = 'advanced',
}: {
  puzzle: Puzzle
  /** The position itself, when it's shown at one of its levels or could be: for the Level dropdown. */
  original?: Puzzle
  /** The level it's shown at. */
  levelKey?: LevelKey
  sectionTitle: string
  position: number
  mode: Mode
  /** The student's folder colour: the section tab above the board takes it. */
  color: string
  /** Coach view in a student's folder: their name, for Send to Teach (none in a Teach folder). */
  teachFrom?: string
  /** One of De-Construct's levels: shown, never saved to; `fresh`, the squares of the pieces it adds. */
  level?: { fresh: string[] }
  onSwipe: (dir: 1 | -1) => void
  onExit: () => void
  /** Learn view: the position was solved on the board, or given up. */
  onResult?: (kind: 'solved' | 'shown') => void
  notesHidden: boolean
  onToggleNotes: () => void
}) {
  const { lessonPlanId = '', studentId = '' } = useParams()
  const location = useLocation()
  const [sendingToTeach, setSendingToTeach] = useState(false)
  // Coach and Present carry the position's red / yellow / green dot, to mark it as it's gone over.
  const { setPuzzleStatus } = useLessonContentMutations(lessonPlanId)
  const codesMissing = useCodesMissing(mode !== 'learn')
  const dot =
    mode !== 'learn' && !level && codesMissing.data === false ? (
      <StatusDot status={puzzle.status} what="Position" onTap={() => setPuzzleStatus.mutate({ puzzle, status: nextStatus(puzzle.status) })} className="-my-2 -ml-2" />
    ) : null
  const steps = useMemo(() => lineSteps(puzzle), [puzzle])
  // The move stepped to, the answer shown and the flip come back as they
  // were if iOS closes the app while this position is up.
  const [step, setStep] = useResumeState(`${mode}:${puzzle.id}:step`, 0)
  // Right-drag drawings: on the starting position they're saved with the
  // puzzle; mid-line they're a sketch for this position only.
  const [sketch, setSketch] = useState<{ at: string; arrows: BoardArrow[]; highlights: BoardHighlight[] } | null>(null)
  const [revealed, setRevealed] = useResumeState(`${mode}:${puzzle.id}:revealed`, mode === 'coach')
  // Learn view: the answer stays hidden and the board is live until the line
  // is played out (solved) or given up (shown). Needs a legal recorded line.
  const canSolve = mode === 'learn' && canSolveLine(steps)
  const solving = canSolve && !revealed
  // The moves and squares named in the explanation and comments, to show on the board.
  const mentions = useMemo(
    () => findMentions(puzzle, [{ text: puzzle.summary, at: 0 }, ...puzzle.solution.map((m, i) => ({ text: m.comment ?? '', at: i + 1 }))]),
    [puzzle],
  )
  const boardRef = useRef<HTMLDivElement>(null)
  const demo = useMoveDemo({ start: steps[0].fen, step, setStep, boardRef, reset: `${revealed}:${notesHidden}` })
  // The eye closed on a revealed position: the board goes live so the line can still be played.
  const hiddenNow = useRef(notesHidden)
  useEffect(() => {
    hiddenNow.current = notesHidden
  })
  const solve = useSolve(steps, puzzle.id, (at) => {
    // Solved with the eye closed: open it on the move the line was played to.
    setStep(at)
    if (hiddenNow.current) onToggleNotes()
  })
  const liveHidden = notesHidden && !solving
  const [outcome, setOutcome] = useState<'solved' | 'shown' | null>(null)
  const [wrong, setWrong] = useState<string | null>(null)
  const [misses, setMisses] = useState(0)
  const [flipped, flip] = useFlip(`${mode}:${puzzle.id}:flip`)
  // A finger drawing on the board mustn't also swipe to the next position:
  // the drag holds off while it draws, and a press that drew never turns the page.
  const [boardDrawing, setBoardDrawing] = useState(false)
  const drewThisPress = useRef(false)
  const onDrawingChange = (drawing: boolean) => {
    if (drawing) drewThisPress.current = true
    setBoardDrawing(drawing)
  }
  const sideOrientation: Orientation = puzzle.side_to_move === 'b' ? 'black' : 'white'
  const orientation: Orientation = flipped ? (sideOrientation === 'white' ? 'black' : 'white') : sideOrientation
  const current = steps[step]
  const atStart = step === 0
  const list = useMemo(() => pieceList(puzzle.starting_fen), [puzzle.starting_fen])
  const toMove = puzzle.side_to_move === 'w' ? 'White' : 'Black'

  // Answer annotations are hints; the student only sees them once revealed.
  // The eye closed = the quiz alone, whatever the step: start position, no arrows, no moves.
  // A side line or threat tapped in the text, up in place of the answer.
  const showing = revealed && !notesHidden && !solving ? demo.view : null
  // A level's own marks show at the start, but drawing on them is a sketch: a level is never saved from here.
  const levelMarks = level && revealed && atStart && !notesHidden && !showing ? puzzle : null
  const showAnnotations = !level && revealed && atStart && !notesHidden && !showing
  const demoUp = Boolean(showing)
  const { forward: demoForward, back: demoBack } = demo
  // A move shown makes its sound, keyed by the position (an eye toggled on
  // the same position stays quiet). Solved plays the win; "Show me the
  // answer" the lose.
  const d = demo.demo
  const shownFen = showing ? showing.fen : liveHidden ? solve.current.fen : !solving && notesHidden ? steps[0].fen : current.fen
  const shownSan = showing
    ? d?.kind === 'line' && d.ply >= 0
      ? d.line.plies[d.ply].san
      : undefined
    : liveHidden
      ? solve.current.san
      : !solving && notesHidden
        ? undefined
        : current.san
  useMoveSound(shownFen, shownSan)
  useEventSound(outcome === 'solved' || solve.solved, 'solved')
  useEventSound(outcome === 'shown', 'lose')
  // What's drawn while teaching is a sketch for where the board is (a move, a side line, the start),
  // never saved into the puzzle: a click or a tap always wipes all of it. The puzzle's prepared marks
  // (the editor's, Annotate's) show underneath, untouched.
  const sketchAt = showing ? showing.key : `step:${step}`
  const sketchHere = sketch && sketch.at === sketchAt ? sketch : null
  // The move just played, as an arrow, on a move the coach hasn't marked; a
  // marked move shows only what was drawn on it, as the editor does.
  const marked = Boolean(current.arrows?.length || current.highlights?.length)
  const moveArrow = !atStart && !marked && current.arrow && revealed && !notesHidden ? current.arrow : null
  // On a move of the answer: what the coach drew there in the editor, and its symbol.
  const atMove = !atStart && revealed && !notesHidden && !showing
  const moveMarks = atMove ? { arrows: current.arrows ?? [], highlights: current.highlights ?? [] } : null
  const glyph = atMove && current.glyph && current.to ? { square: current.to, glyph: current.glyph } : null
  const shownArrows = showing ? showing.arrows : moveMarks ? [...(moveArrow ? [moveArrow] : []), ...moveMarks.arrows] : levelMarks ? levelMarks.arrows : []
  const fixedHighlights = levelMarks?.highlights ?? moveMarks?.highlights ?? []
  // A square tapped in the text, while the text is up.
  const mark = revealed && !notesHidden ? demo.mark : null
  const unmarked = (list: BoardHighlight[]) => list.filter((h) => !(mark && h.square === mark.square && h.color === mark.color))
  const fixedArrows = showAnnotations ? puzzle.arrows : shownArrows
  const fixedMarks = [...(showAnnotations ? puzzle.highlights : fixedHighlights), ...(mark ? [mark] : [])]
  const sketchArrows = sketchHere?.arrows ?? []
  const sketchHighlights = sketchHere?.highlights ?? []
  const setArrows = (arrows: BoardArrow[]) => setSketch((s) => ({ at: sketchAt, arrows, highlights: s && s.at === sketchAt ? s.highlights : [] }))
  const setHighlights = (highlights: BoardHighlight[]) =>
    setSketch((s) => ({ at: sketchAt, highlights: unmarked(highlights), arrows: s && s.at === sketchAt ? s.arrows : [] }))
  const lastMove = showing
    ? showing.lastMove
    : !atStart && !notesHidden && current.from && current.to
      ? { from: current.from, to: current.to }
      : null

  const last = steps.length - 1
  const finish = (kind: 'solved' | 'shown') => {
    setOutcome(kind)
    onResult?.(kind)
    if (kind === 'shown') {
      setStep(0)
      setRevealed(true)
    }
  }
  const tryMove = (san: string) => {
    if (!solving || outcome) return
    const expected = steps[step + 1]
    if (!expected || !sameMove(san, expected.san ?? '')) {
      setWrong(san)
      setMisses((n) => n + 1)
      return
    }
    setWrong(null)
    const after = step + 1
    setStep(after)
    if (after >= last) return finish('solved')
    // The other side answers after a beat, then it's the solver's move again.
    window.setTimeout(() => {
      setStep(after + 1)
      if (after + 1 >= last) finish('solved')
    }, 550)
  }

  const next = useCallback(() => setStep((s) => Math.min(steps.length - 1, s + 1)), [steps.length, setStep])
  const prev = useCallback(() => setStep((s) => Math.max(0, s - 1)), [setStep])

  // One clicker button walks the whole lesson: reveal, each answer move,
  // then the next position. The other button walks it back.
  const atEnd = step === steps.length - 1
  const forward = useCallback(() => {
    // A side line from the text walks first.
    if (demoUp && demoForward()) return
    if (solving) {
      // While solving, the clicker never gives the answer away: it moves on
      // to the explanation once solved, or to the next position.
      if (outcome === 'solved') {
        setStep(0)
        setRevealed(true)
      } else onSwipe(1)
    } else if (!revealed) setRevealed(true)
    else if (!atEnd) next()
    else onSwipe(1)
  }, [demoUp, demoForward, solving, outcome, revealed, atEnd, next, onSwipe, setStep, setRevealed])
  const backward = useCallback(() => {
    if (demoUp && demoBack()) return
    if (step > 0) prev()
    else onSwipe(-1)
  }, [demoUp, demoBack, step, prev, onSwipe])
  // The Capture Calculator (V), Coach view and Present: turned on at whatever the board shows, it takes
  // the board over (both sides' moves, nothing saved), and the clicker and arrow keys step its moves.
  const cc = useCaptureCalc(() => {
    if (mode === 'learn') return { fen: steps[0].fen, label: null }
    if (liveHidden) {
      const at = solve.step
      return { fen: solve.current?.fen ?? steps[0].fen, label: at > 0 ? `${stepLabel(puzzle, at)} ${solve.current?.san ?? ''}` : null }
    }
    if (showing) return { fen: showing.fen, label: null }
    if (notesHidden || solving) return { fen: steps[0].fen, label: null }
    return { fen: current.fen, label: step > 0 ? `${stepLabel(puzzle, step)} ${current.san ?? ''}` : null }
  }, mode !== 'learn')
  useClicker({
    next: cc.on ? cc.forward : forward,
    prev: cc.on ? cc.back : backward,
    exit: cc.on ? undefined : onExit,
    hold: cc.on ? undefined : onToggleNotes,
  })

  // Square brackets jump a whole position either way, whatever the step.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      if (e.key === ']') onSwipe(1)
      else if (e.key === '[') onSwipe(-1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onSwipe])

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(320px,0.75fr)] lg:items-start pointer-fine:lg:grid-cols-[minmax(0,1.15fr)_minmax(320px,0.85fr)]">
      {/* Square board, so cap its width by the viewport height: on an iPad in
          landscape the whole board must fit above the nav. There the caption
          moves up beside the section tab, giving the board its height. A Mac
          (a mouse or trackpad) keeps the smaller board it had before. */}
      <div
        className="mx-auto w-full min-w-0 [--board-max:736px] [--board-reserve:236px] lg:[--board-reserve:176px] pointer-fine:[--board-max:640px] pointer-fine:lg:[--board-reserve:236px]"
        style={{ maxWidth: 'min(var(--board-max), calc(100svh - var(--board-reserve)))' }}
      >
        <div className="flex items-end gap-3 pl-3">
          {/* On a phone the tab keeps to half the row and Coach view's links wrap beside it. */}
          <p
            className="folder-tab flex h-8 max-w-[42%] min-w-0 shrink-0 items-center gap-2 rounded-t-xl px-3.5 text-[12px] font-bold tracking-[0.08em] uppercase sm:max-w-none sm:shrink"
            style={{ background: color, color: onColor(color).inkSoft }}
          >
            <span className="block h-2 w-2 shrink-0 rounded-[2px]" style={{ background: onColor(color).dot }} />
            <span className="truncate">{sectionTitle}</span>
          </p>
          <div className="wall-plate ml-auto flex min-w-0 flex-wrap items-end justify-end gap-x-3">
          <Caption className="hidden pb-1 lg:flex" dot={dot} position={position} label={revealed && !notesHidden ? puzzle.label : ''} toMove={toMove} />
          {mode === 'coach' && (
            <Link
              to={analysisHref({
                fen: normalizeFen(puzzle.starting_fen, puzzle.side_to_move),
                orientation,
                back: location.pathname + location.search,
                title: puzzle.label,
                line: puzzle.solution.map((m) => m.san),
              })}
              className="shrink-0 pb-1.5 text-[13px] font-medium text-on-bg-2 hover:text-on-bg"
            >
              Analyze
            </Link>
          )}
          {mode === 'coach' && !level?.fresh.length && <StudentLinkButton puzzle={puzzle} className="shrink-0 !h-auto pb-1.5 !text-on-bg-2 hover:!text-on-bg" />}
          {mode === 'coach' && teachFrom !== undefined && (
            <button onClick={() => setSendingToTeach(true)} className="shrink-0 pb-1.5 text-[13px] font-medium text-on-bg-2 hover:text-on-bg" title="Send to Teach">
              Teach
            </button>
          )}
          {/* Broken down: the Level dropdown shows it at Beginner, Intermediate or Advanced in place, runs all
              three (then back here) or opens De-Construct. Not broken down yet: Coach view's way in to De-Construct. */}
          {original && hasLevels(original) ? (
            <LevelPicker
              puzzle={original}
              value={levelKey}
              tone="page"
              className="shrink-0 pb-0.5"
              runTo={`/students/${studentId}/lessons/${lessonPlanId}/${mode}?levels=${original.id}&from=${mode}`}
              editTo={`/students/${studentId}/lessons/${lessonPlanId}/puzzles/${original.id}/deconstruct`}
            />
          ) : (
            mode === 'coach' &&
            !level && (
              <Link
                to={`/students/${studentId}/lessons/${lessonPlanId}/puzzles/${puzzle.id}/deconstruct`}
                className="shrink-0 pb-1.5 text-[13px] font-medium text-on-bg-2 hover:text-on-bg"
                title="De-Construct: Beginner, Intermediate, Advanced"
              >
                De-Construct
              </Link>
            )
          )}
          {/* What the drawn colours mean, while a profile is on; under the board on a phone. */}
          <ArrowProfileLabel className="hidden shrink-0 pb-1.5 sm:block" />
          {mode !== 'learn' && (
            <button
              onClick={cc.toggle}
              aria-pressed={cc.on}
              title="Play out a capture sequence and keep a running material count (V)"
              className={clsx('shrink-0 pb-1.5 text-[13px] font-medium hover:text-on-bg', cc.on ? 'font-semibold text-accent-on-bg' : 'text-on-bg-2')}
            >
              Capture Calculator
            </button>
          )}
          <button onClick={flip} className="shrink-0 pb-1.5 text-[13px] font-medium text-on-bg-2 hover:text-on-bg">
            Flip board
          </button>
          </div>
        </div>
        <LevelMarks fresh={level?.fresh}>
        <div ref={boardRef}>
        {cc.on && cc.fen ? (
          // The Capture Calculator's board: moves for both sides, a sketch of its own.
          <div data-swipe-own className="shadow-float">
            <MoveBoard fen={cc.fen} orientation={orientation} lastMove={cc.lastMove} onMove={(san) => cc.play(san)} />
          </div>
        ) : solving ? (
          // A live board: a swipe container would fight piece drags, so the
          // board owns its pointer and the page turns from anywhere else.
          <motion.div
            initial={{ x: 0 }}
            animate={{ x: wrong ? [0, -12, 12, -7, 7, 0] : 0 }}
            transition={{ duration: 0.4 }}
            key={misses}
            data-swipe-own
          >
            <MoveBoard fen={current.fen} orientation={orientation} lastMove={lastMove} onMove={tryMove} disabled={Boolean(outcome)} />
          </motion.div>
        ) : liveHidden ? (
          // The eye closed, the board is live: play the line out.
          <SolveBoardView solve={solve} orientation={orientation} className="shadow-float" />
        ) : (
        <motion.div
          drag={boardDrawing ? false : 'x'}
          dragConstraints={{ left: 0, right: 0 }}
          dragElastic={0.15}
          onPointerDownCapture={() => (drewThisPress.current = false)}
          onDragEnd={(_, info) => {
            if (drewThisPress.current) return
            if (info.offset.x < -70 || info.velocity.x < -500) onSwipe(1)
            else if (info.offset.x > 70 || info.velocity.x > 500) onSwipe(-1)
          }}
          className="touch-pan-y"
          data-swipe-own
        >
          <DrawableBoard
            fen={showing ? showing.fen : notesHidden ? steps[0].fen : current.fen}
            orientation={orientation}
            fixedArrows={fixedArrows}
            fixedHighlights={fixedMarks}
            arrows={sketchArrows}
            highlights={sketchHighlights}
            clearOnClick="all"
            lastMove={lastMove}
            glyph={glyph}
            onArrowsChange={setArrows}
            onHighlightsChange={setHighlights}
            onClick={() => (showing ? demo.forward() : revealed ? next() : undefined)}
            onDrawingChange={onDrawingChange}
            className="shadow-float"
          />
        </motion.div>
        )}
        </div>
        </LevelMarks>
        {showing && <LineBar demo={demo} puzzle={puzzle} className="mt-2" />}
        <Caption className="mt-2 flex lg:hidden" dot={dot} position={position} label={revealed && !notesHidden ? puzzle.label : ''} toMove={toMove} />
        <ArrowProfileLabel className="mt-1 block px-1 sm:hidden" />
      </div>

      <div className="space-y-3">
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
            className="mt-5 lg:mt-6"
          />
        )}
        {mode === 'coach' && (
          <StickyNote className="mt-5 lg:mt-6">
            <p className="mb-1 text-[12px] font-bold tracking-[0.12em] uppercase opacity-70">Set up the board</p>
            <PieceLine label="White" pieces={list.white} />
            <PieceLine label="Black" pieces={list.black} />
          </StickyNote>
        )}

        <PaperCard className="p-4" tilt={-0.3}>
          <SectionLabel>Ask</SectionLabel>
          <p className="font-display text-[22px] leading-snug font-medium text-ink">{effectiveQuizPrompt(puzzle, sectionTitle)}</p>
        </PaperCard>

        {solving ? (
          outcome === 'solved' ? (
            <PaperCard className="p-4" tilt={0.4}>
              <div className="flex items-center gap-4">
                <span
                  className="inline-block -rotate-6 rounded-md border-[3px] px-3 py-0.5 font-display text-[22px] font-bold tracking-[0.12em] uppercase"
                  style={{ color: 'var(--stamp-taught)', borderColor: 'var(--stamp-taught)' }}
                >
                  Solved
                </span>
                <p className="text-[15px] text-ink-2">
                  {misses === 0 ? 'First try.' : `${misses} wrong ${misses === 1 ? 'try' : 'tries'} along the way.`}
                </p>
              </div>
              <Button
                variant="primary"
                size="lg"
                block
                className="mt-4"
                icon={<Eye size={20} />}
                onClick={() => {
                  setStep(0)
                  setRevealed(true)
                }}
              >
                Show explanation
              </Button>
            </PaperCard>
          ) : (
            <PaperCard className="p-4" tilt={0.4}>
              <SectionLabel>Your move</SectionLabel>
              <p className="text-[17px] leading-snug text-ink">
                {wrong ? `${wrong}? Not that one, try again.` : step === 0 ? `Play ${toMove}'s move on the board.` : 'Good. Keep going.'}
              </p>
              {step > 0 && (
                <p className="mt-2 font-mono text-[15px] font-semibold text-ink-2">
                  {steps
                    .slice(1, step + 1)
                    .map((s) => `${stepLabel(puzzle, s.index)} ${s.san}`)
                    .join('  ')}
                </p>
              )}
              <button onClick={() => finish('shown')} className="mt-3 text-[13px] font-medium text-ink-3 hover:text-ink">
                Show me the answer
              </button>
            </PaperCard>
          )
        ) : !revealed ? (
          <Button variant="primary" size="lg" block icon={<Eye size={20} />} onClick={() => setRevealed(true)}>
            Reveal answer
          </Button>
        ) : notesHidden ? (
          <PaperCard className="p-4" tilt={0.4}>
            <div className="flex items-center justify-between">
              <SectionLabel className="mb-0">Answer</SectionLabel>
              <IconButton label="Show answer and explanation" onClick={onToggleNotes} className="-mr-2">
                <EyeOff />
              </IconButton>
            </div>
            {liveHidden && (solve.step > 0 || solve.misses > 0) ? (
              <SolveStatus solve={solve} label={(i) => stepLabel(puzzle, i)} onReveal={onToggleNotes} />
            ) : (
              <p className="text-[14px] text-ink-3">Answer and explanation hidden.</p>
            )}
          </PaperCard>
        ) : (
          <PaperCard className="p-4" tilt={0.4}>
            <div className="flex items-center justify-between">
              <SectionLabel className="mb-0">Answer</SectionLabel>
              {step > 0 && (
                <button onClick={() => setStep(0)} className="text-[13px] font-medium text-ink-3 hover:text-ink">
                  Reset
                </button>
              )}
            </div>
            {steps.length === 1 ? (
              <p className="mt-2 text-[15px] text-ink-3">No answer recorded.</p>
            ) : (
              <>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {steps.slice(1).map((s) => (
                    <button
                      key={s.index}
                      onClick={() => {
                        demo.close()
                        setStep(s.index)
                      }}
                      className={clsx(
                        'h-10 rounded-xl px-3 font-mono text-[16px] font-semibold transition',
                        s.index === step
                          ? 'bg-accent text-accent-ink'
                          : s.index < step
                            ? 'bg-surface-2 text-ink-3'
                            : 'bg-surface-2 text-ink hover:bg-surface-3',
                      )}
                    >
                      <span className="mr-1 text-[12px] font-normal opacity-70">{stepLabel(puzzle, s.index)}</span>
                      {s.san}
                      {s.glyph}
                    </button>
                  ))}
                </div>
                {current.comment && !notesHidden && (
                  <p className="mt-3 text-[15px] leading-relaxed text-ink">
                    <MoveText text={current.comment} mentions={mentions[step] ?? []} demo={demo} />
                  </p>
                )}
                <div className="mt-3 flex gap-2">
                  <Button
                    variant="secondary"
                    size="md"
                    onClick={() => {
                      demo.close()
                      prev()
                    }}
                    disabled={atStart}
                    icon={<ChevronLeft size={18} />}
                  >
                    Back
                  </Button>
                  <Button
                    variant="soft"
                    size="md"
                    className="flex-1"
                    onClick={() => {
                      demo.close()
                      next()
                    }}
                    disabled={step === steps.length - 1}
                  >
                    {atStart ? 'Play first move' : step === steps.length - 1 ? 'End of line' : 'Next move'}
                    <ChevronRight size={18} />
                  </Button>
                </div>
              </>
            )}
          </PaperCard>
        )}

        {revealed && puzzle.summary && !notesHidden && (
          <PaperCard className="p-4" ruled tilt={-0.4}>
            <div className="flex items-center justify-between">
              <SectionLabel className="mb-0">Explanation</SectionLabel>
              <IconButton label={notesHidden ? 'Show explanation' : 'Hide explanation'} onClick={onToggleNotes} className="-mr-2">
                {notesHidden ? <EyeOff /> : <Eye />}
              </IconButton>
            </div>
            {notesHidden ? (
              <p className="text-[14px] text-ink-3">Hidden.</p>
            ) : (
              <p className="mt-1 text-[16px] leading-[28px] whitespace-pre-wrap text-ink">
                <MoveText text={puzzle.summary} mentions={mentions[0] ?? []} demo={demo} />
              </p>
            )}
          </PaperCard>
        )}

        {/* The coach's own notes: Coach view only, never on the student's screen. At a level, the position's own. */}
        {mode === 'coach' && (!level || original) && (
          <PaperCard className="p-4" ruled tilt={0.3}>
            <MyNotes key={(original ?? puzzle).id} puzzle={original ?? puzzle} lessonPlanId={lessonPlanId} hidden={!revealed || notesHidden} />
          </PaperCard>
        )}

        {mode === 'coach' && puzzle.reference_url && (
          <a
            href={puzzle.reference_url}
            target="_blank"
            rel="noreferrer"
            className="block px-1 text-[13px] font-medium text-accent underline-offset-2 hover:underline"
          >
            {puzzle.reference_label || puzzle.reference_url}
            <ExternalLink size={12} className="ml-1 inline-block align-[-1px]" />
          </a>
        )}
      </div>
      {teachFrom !== undefined && (
        <SendToTeachSheet open={sendingToTeach} onClose={() => setSendingToTeach(false)} studentName={teachFrom} items={[{ puzzle, sectionTitle }]} />
      )}
    </div>
  )
}

/** "#4 b6+ … White to play": which position this is, its name once shown, and whose move. */
function Caption({
  position,
  label,
  toMove,
  dot,
  className,
}: {
  position: number
  label: string
  toMove: string
  dot?: ReactNode
  className?: string
}) {
  return (
    <div className={clsx('min-w-0 items-center justify-between gap-3', className)}>
      {dot}
      <p className="min-w-0 flex-1 truncate text-[15px] font-semibold text-on-bg">
        <span className="text-on-bg-2">#{position}</span> <span className="font-display text-[19px]">{label}</span>
      </p>
      <p className="shrink-0 text-[12px] font-semibold tracking-[0.1em] text-on-bg-2 uppercase">{toMove} to play</p>
    </div>
  )
}

/** One side's set-up: the pieces on one line, the pawns on the next, so it reads like a real call-out. */
function PieceLine({ label, pieces }: { label: string; pieces: SideSetup }) {
  return (
    <div className="flex items-baseline gap-2 py-1 text-[17px] leading-relaxed">
      <span className="w-12 shrink-0 text-[13px] font-semibold uppercase opacity-60">{label}</span>
      <div className="min-w-0">
        <p className="font-mono font-semibold tracking-wide">{pieces.pieces.length ? pieces.pieces.join('  ') : '—'}</p>
        <p className="font-mono font-medium tracking-wide opacity-80">
          <span className="mr-2 text-[12px] font-semibold uppercase opacity-70">Pawns</span>
          {pieces.pawns.length ? pieces.pawns.join('  ') : 'none'}
        </p>
      </div>
    </div>
  )
}
