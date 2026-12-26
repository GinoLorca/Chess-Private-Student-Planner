import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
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
import { Check, ChevronLeft, ChevronRight, Close, Document, ExternalLink, Eye, EyeOff, More } from '../components/ui/Icons'
import { SendToTeachSheet } from '../components/teach/SendToTeachSheet'
import { isTeach } from '../lib/teach'
import { addedSquares, hasLevels, isLevelPuzzleId, levelName, levelPuzzle, levelRun, type LevelKey } from '../lib/levels'
import { levelShown, useShownLevels } from '../lib/shownLevel'
import { LevelPicker } from '../components/deconstruct/LevelPicker'
import { StudentLinkButton } from '../components/ui/StudentLink'
import { CaptureCalcCard } from '../components/lesson/CaptureCalcCard'
import { useCaptureCalc } from '../hooks/useCaptureCalc'
import { LevelMarks } from '../components/deconstruct/LevelMarks'
import { live } from '../lib/live'
import { fenOf, movesOf, turnOf } from '../lib/live/board'
import { livePosition, positionId, showLevelOf, type LessonPlace } from '../lib/live/positions'
import type { LiveInfo, LivePosition } from '../lib/live/session'
import { answerOn } from '../lib/live/answer'
import { namesOf } from '../lib/live/names'
import { isAsking, useLiveInfo, useLiveView } from '../hooks/useLive'
import { useGroupKeys } from '../hooks/useGroupKeys'
import { useSeen } from '../hooks/useLiveStatus'
import { GoLiveButton, LiveRow } from '../components/live/LiveRow'
import { LinkSheet } from '../components/live/LinkSheet'
import { ThemeSheet } from '../components/live/ThemeSheet'
import { SharedBoard } from '../components/live/SharedBoard'
import { SharedCard } from '../components/live/SharedCard'
import { GroupCard } from '../components/live/GroupCard'
import { PressAgain, PressAgainToStop } from '../components/live/CoachParts'
import { PrivateCard, type OwnLook } from '../components/live/PrivateCard'
import { ActionSheet } from '../components/ui/ActionSheet'
import { dialogUp } from '../lib/clicker'
import { ArrowProfileLabel } from '../components/board/ArrowProfileLabel'
import { useHideToggle } from '../hooks/useHideToggle'
import { useDrawMode } from '../hooks/useDrawMode'
import { useFlip } from '../hooks/useFlip'
import { useResumeState } from '../lib/resume'
import { MyNotes } from '../components/lesson/MyNotes'
import { analysisHref } from '../lib/analysisLink'
import { isZoomLink } from '../lib/zoomLink'
import { findMentions, type MentionTarget } from '../lib/moveMentions'
import { useMoveDemo } from '../hooks/useMoveDemo'
import { LineBar, MoveText } from '../components/lesson/MoveText'
import { playEventSound, useEventSound, useMoveSound } from '../analysis/sound'
import { useVisuals } from '../state/PieceSetContext'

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
  // link says (the run at Beginner; back out, at the position) and not at the other list's place. So is
  // another lesson (a live lesson's strip goes from one to the other).
  const { lessonPlanId = '' } = useParams()
  const [params] = useSearchParams()
  return <LessonView key={`${mode}:${lessonPlanId}:${params.get('levels') ?? ''}`} mode={mode} />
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

  // Coach view in a live lesson: this screen shows the board the student has, or one of the coach's own.
  const info = useLiveInfo()
  const { settings } = useVisuals()
  const onAir = mode === 'coach' && !solo ? info : null
  const running = onAir !== null && onAir.phase !== 'elsewhere'

  // Where it is: the position turned to; until then the one the link says, else the live lesson's.
  const [turned, setTurned] = useState<{ id: string; index: number } | null>(null)
  const find = (id: string) => items.findIndex((it) => it.puzzle.id === id || it.puzzle.id === positionId(id))
  const wanted = turned?.id ?? startId ?? (levelsOf ? undefined : onAir?.at?.key)
  const found = wanted ? find(wanted) : -1
  // One that's gone from the lesson leaves its place to the next.
  const index = found >= 0 ? found : Math.max(0, Math.min(turned?.index ?? 0, items.length - 1))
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

  /** A position as it's shown: at its picked level, unless this is a levels run already. */
  const shownAt = (i: number, level?: LevelKey) => {
    const { puzzle } = items[i]
    const key: LevelKey = levelsOf ? 'advanced' : (level ?? levelShown(puzzle, shownLevels))
    return { key, puzzle: levelPuzzle(puzzle, key) }
  }
  /** Where it stands in the lesson, for the live board. */
  const placeOf = (i: number, level?: LevelKey): LessonPlace => {
    const { puzzle, sectionTitle } = items[i]
    const { key } = shownAt(i, level)
    const all = lesson?.sections.flatMap((s) => lesson.puzzlesBySection[s.id] ?? []) ?? []
    return {
      studentId,
      lessonPlanId,
      lesson: lesson?.plan.number ?? 0,
      position: all.findIndex((p) => p.id === positionId(puzzle.id)) + 1,
      level: isLevelPuzzleId(puzzle.id) ? sectionTitle : key !== 'advanced' ? levelName(key) : undefined,
    }
  }
  const liveAt = (i: number, level?: LevelKey) => livePosition(placeOf(i, level), shownAt(i, level).puzzle)
  // The student sees what this screen shows: its position is the one on the shared board, and the coach hasn't stepped away.
  const shared = running && !onAir.justMe && items.length > 0 && onAir.at?.key === shownAt(index).puzzle.id ? onAir.at : null

  const fromLesson = params.get('from')
  const turnTo = (next: number) => {
    setDirection(next > index ? 1 : -1)
    setTurned({ id: items[next].puzzle.id, index: next })
    setParams({ p: items[next].puzzle.id, ...(levelsOf ? { levels: levelsOf } : {}), ...(fromLesson ? { from: fromLesson } : {}) }, { replace: true })
  }
  const go = (next: number) => {
    if (next < 0 || next >= items.length) return
    turnTo(next)
    // On the shared board the student goes along; from the coach's own board, or while the group is choosing a move, it's a look around.
    if (shared && !isAsking()) live.share(liveAt(next))
    else if (running) live.justMe(true)
  }
  // On the shared board a clicker or arrow key has to be pressed again to change the position: it changes for the student too.
  const [asked, setAsked] = useState<{ to: number } | null>(null)
  useEffect(() => {
    if (!asked) return
    const t = window.setTimeout(() => setAsked(null), 3000)
    return () => window.clearTimeout(t)
  }, [asked])
  const again = shared && asked && asked.to !== index ? asked.to : null
  const groupKeys = useGroupKeys()
  const turnByKey = (dir: 1 | -1) => {
    // With a group the forward button first goes round it; while a question is open the other one does nothing.
    if (shared && ((dir === 1 && groupKeys.forward()) || isAsking())) return
    const to = index + dir
    if (shared && again !== to) {
      if (to >= 0 && to < items.length) setAsked({ to })
      return
    }
    setAsked(null)
    go(to)
  }
  /** Over to the shared board, wherever it is. */
  const toShared = () => {
    // (Just taken over, which position it is was found a moment ago: LiveKeeper.)
    const at = live.info()?.at
    const i = at ? find(at.key) : -1
    live.justMe(false)
    if (at && i >= 0) {
      if (!levelsOf) showLevelOf(at.key)
      if (i !== index) turnTo(i)
    } else {
      // In another lesson; by itself when it isn't known here, or not in its lesson any more.
      if (at) showLevelOf(at.key)
      const here = Object.values(lesson?.puzzlesBySection ?? {}).some((list) => list.some((p) => at && p.id === positionId(at.key)))
      navigate(at && (here || !at.href.startsWith(`${base}/`)) ? at.href : '/live')
    }
  }
  // Taken over from another device: on to what the student has.
  const taking = onAir?.taking ?? false
  const took = useRef(false)
  useEffect(() => {
    if (taking) took.current = true
    else if (took.current) {
      took.current = false
      if (running) toShared()
    }
  })
  const [sheet, setSheet] = useState<'link' | 'theme' | null>(null)
  const closeSheet = useCallback(() => setSheet(null), [])

  const base = `/students/${studentId}/lessons/${lessonPlanId}`
  // Levels opened from a lesson go back to that position in it; from the position's page or the
  // De-Construct page, back there.
  const exitTo = solo
    ? '/'
    : levelsOf
      ? fromLesson === 'coach' || fromLesson === 'present' || fromLesson === 'learn'
        ? `${base}/${fromLesson}?p=${levelsOf}`
        : fromLesson === 'position'
          ? `${base}/puzzles/${levelsOf}`
          : `${base}/puzzles/${levelsOf}/deconstruct`
      : base
  // A sideways swipe anywhere on the screen turns the page, as in Photos. (Not the student's: a slip of the finger would.)
  const swipe = useSwipeNav((dir) => !shared && go(index + dir))

  if (isLoading && !lesson) return <LoadingPage />
  if (!lesson || items.length === 0) {
    return (
      <Page back={base} title="Nothing to show yet">
        <p className="text-ink-2">Add a position to this lesson first.</p>
      </Page>
    )
  }

  const current = items[index]
  const at = shownAt(index)
  const goLive = student && <GoLiveButton student={student} position={() => liveAt(index)} onLive={() => setSheet('link')} />
  const liveRow = (className: string) => (
    <LiveRow
      seen={shared !== null}
      onShared={toShared}
      onLink={() => setSheet('link')}
      goLive={student && !isTeach(student) && student.id !== onAir?.student.id ? goLive : undefined}
      className={className}
    />
  )

  const position = (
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
      onKeyTurn={turnByKey}
      onExit={() => navigate(exitTo)}
      onResult={(kind) => (kind === 'solved' ? solved.add : shown.add)(current.puzzle.id)}
      notesHidden={notesHidden}
      onToggleNotes={toggleNotes}
      onAir={
        onAir && running
          ? {
              info: onAir,
              zoom: isZoomLink(settings?.zoom_link),
              shared,
              place: placeOf(index),
              onShared: toShared,
              onSheet: setSheet,
              onLevel: (key) => shared && (isAsking() ? live.justMe(true) : live.share(liveAt(index, key))),
            }
          : undefined
      }
    />
  )

  return (
    <div className="flex min-h-svh touch-pan-y flex-col" {...swipe}>
      <header className="page-header pt-safe sticky top-0 z-30 border-b border-line bg-bg/85 backdrop-blur-md">
        <div className="mx-auto flex h-12 max-w-7xl items-center gap-2 px-2">
          <IconButton label="Exit" onClick={() => navigate(exitTo)}>
            <Close />
          </IconButton>
          <div className={clsx('min-w-0 flex-1', onAir && 'lg:max-w-[34%]')}>
            {/* In Coach view on a phone there's room beside Go live for one thing: which lesson it is. */}
            {mode === 'coach' && !solo && (
              <p className="truncate text-[13px] font-semibold text-on-bg sm:hidden">{levelsOf ? current.sectionTitle : `Lesson ${lesson.plan.number}`}</p>
            )}
            <p className={clsx('truncate text-[13px] font-semibold text-on-bg', mode === 'coach' && !solo && 'max-sm:hidden')}>
              {mode === 'coach' ? "Coach's view" : mode === 'learn' ? 'Learn' : 'Presenting'}
              {!solo && (
                <span className="text-on-bg-2">
                  {' '}
                  · {levelsOf ? `De-Construct · ${current.sectionTitle}` : `${student?.name} · Lesson ${lesson.plan.number}`}
                </span>
              )}
            </p>
          </div>
          {onAir ? liveRow('hidden min-w-0 flex-1 pl-4 lg:flex') : mode === 'coach' && !solo && goLive}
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
        {onAir && liveRow('mx-auto flex max-w-7xl px-3 lg:hidden')}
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
        {onAir ? (
          // The board changes when the student's does, with nothing sliding by first.
          position
        ) : (
          <AnimatePresence mode="wait" initial={false} custom={direction}>
            <motion.div
              key={`${mode}-${at.puzzle.id}`}
              custom={direction}
              initial={{ opacity: 0, x: direction * 40 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: direction * -40 }}
              transition={{ duration: 0.18 }}
            >
              {position}
            </motion.div>
          </AnimatePresence>
        )}
      </main>

      {again !== null && <PressAgain> for #{again + 1}</PressAgain>}
      {shared && <PressAgainToStop asked={groupKeys.asked} />}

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
      {mode === 'coach' && (
        <>
          <LinkSheet open={sheet === 'link'} onClose={closeSheet} />
          <ThemeSheet open={sheet === 'theme'} onClose={closeSheet} />
        </>
      )}
    </div>
  )
}

/** Coach view in a live lesson. */
interface OnAir {
  info: LiveInfo
  /** The coach's Zoom link is saved: it's in the sheet with the student's. */
  zoom: boolean
  /** The position as it was put on the shared board, when that's the board on this screen; null on the coach's own. */
  shared: LivePosition | null
  place: LessonPlace
  onShared: () => void
  onSheet: (sheet: 'link' | 'theme') => void
  onLevel: (key: LevelKey) => void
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
  onKeyTurn,
  onExit,
  onResult,
  notesHidden,
  onToggleNotes,
  original,
  levelKey = 'advanced',
  onAir,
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
  /** The same by the clicker or an arrow key. */
  onKeyTurn: (dir: 1 | -1) => void
  onExit: () => void
  /** Learn view: the position was solved on the board, or given up. */
  onResult?: (kind: 'solved' | 'shown') => void
  notesHidden: boolean
  onToggleNotes: () => void
  onAir?: OnAir
}) {
  const { lessonPlanId = '', studentId = '' } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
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

  // A live lesson, with this screen on the board the student has: the step is wherever that board stands in the
  // answer. Nothing on this page moves the shared board except what says so: the answer and the notes are looked
  // at on the coach's own board ("Just me").
  const shared = onAir?.shared ?? null
  const view = useLiveView()
  const board = view?.board
  // The tab above the board says so only while the light does.
  const seen = useSeen()
  const onBoard = shared && board ? answerOn(board, steps, Math.min(shared.step, steps.length - 1)) : null
  if (onBoard && onBoard.at !== step) setStep(onBoard.at)
  const [fingerDraws, toggleFingerDraws] = useDrawMode(board?.id)
  /** A move of the answer: always looked at on the coach's own board. */
  const goTo = (to: number) => {
    if (shared) live.justMe(true)
    setStep(to)
  }
  const pick = (t: MentionTarget) => {
    if (shared && t.kind !== 'main') live.justMe(true)
    if (t.kind === 'main') goTo(t.step)
    demo.pick(t)
  }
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
  const liveHidden = notesHidden && !solving && !shared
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
  const turn = shared && board ? turnOf(board) : null
  const toMove = (turn?.turn ?? puzzle.side_to_move) === 'w' ? 'White' : 'Black'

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
  // (The shared board makes its own.)
  useMoveSound(shownFen, shared ? undefined : shownSan)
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
    // The shared board: along the moves played on it. Never the answer's next one.
    if (shared && board) return board.at < board.sans.length ? void live.step(board.at + 1) : onKeyTurn(1)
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
  }, [shared, board, onKeyTurn, demoUp, demoForward, solving, outcome, revealed, atEnd, next, onSwipe, setStep, setRevealed])
  const backward = useCallback(() => {
    if (shared && board) return board.at > 0 ? void live.step(board.at - 1) : onKeyTurn(-1)
    if (demoUp && demoBack()) return
    if (step > 0) prev()
    else onSwipe(-1)
  }, [shared, board, onKeyTurn, demoUp, demoBack, step, prev, onSwipe])
  // The Capture Calculator (V), Coach view and Present: turned on at whatever the board shows, it takes
  // the board over (both sides' moves, nothing saved), and the clicker and arrow keys step its moves.
  const cc = useCaptureCalc(() => {
    if (mode === 'learn') return { fen: steps[0].fen, label: null }
    if (shared && board) {
      // It counts on the coach's own board, from where the shared one stands.
      live.justMe(true)
      return { fen: fenOf(board), label: movesOf(board)[board.at - 1]?.label ?? null }
    }
    if (liveHidden) {
      const at = solve.step
      return { fen: solve.current?.fen ?? steps[0].fen, label: at > 0 ? `${stepLabel(puzzle, at)} ${solve.current?.san ?? ''}` : null }
    }
    if (showing) return { fen: showing.fen, label: null }
    if (notesHidden || solving) return { fen: steps[0].fen, label: null }
    return { fen: current.fen, label: step > 0 ? `${stepLabel(puzzle, step)} ${current.san ?? ''}` : null }
  }, mode !== 'learn')
  // Back on the shared board, what was up on the coach's own is put away.
  if (shared && cc.on) cc.stop()
  if (shared && demo.demo) demo.close()
  useClicker({
    next: cc.on ? cc.forward : forward,
    prev: cc.on ? cc.back : backward,
    exit: cc.on ? undefined : onExit,
    hold: cc.on ? undefined : onToggleNotes,
  })

  // Square brackets jump a whole position either way, whatever the step.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || dialogUp()) return
      if (e.key === ']') onSwipe(1)
      else if (e.key === '[') onSwipe(-1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onSwipe])

  // Where the coach's own board stands, for showing it to the student.
  const ownLook = (): OwnLook => {
    const drawn = { arrows: sketchArrows, highlights: sketchHighlights }
    const upTo = (sans: string[], at: number) => ({ moves: sans, upTo: sans.length ? `${stepLabel(puzzle, sans.length)} ${sans[sans.length - 1]}` : '', step: at, drawn })
    if (cc.on) return { moves: null, upTo: '', step, drawn }
    if (d && showing) return d.kind === 'line' ? upTo(d.line.plies.slice(0, d.ply + 1).map((p) => p.san), Math.min(d.ply + 1, d.line.branch)) : { moves: null, upTo: '', step, drawn }
    const at = liveHidden ? solve.step : step
    return upTo(steps.slice(1, at + 1).map((s) => s.san ?? ''), at)
  }
  const analyze = analysisHref({
    fen: shared && board ? fenOf(board) : normalizeFen(puzzle.starting_fen, puzzle.side_to_move),
    orientation,
    back: location.pathname + location.search,
    title: puzzle.label,
    line: shared ? undefined : puzzle.solution.map((m) => m.san),
  })
  const deconstruct = `/students/${studentId}/lessons/${lessonPlanId}/puzzles/${puzzle.id}/deconstruct`
  const [menu, setMenu] = useState(false)
  const { who, Who } = onAir ? namesOf(onAir.info) : { who: '', Who: '' }
  // With a group: their card, over the one for the board. The question to read out is on it as long as this is the
  // position they have (and there's no card of its own for it then).
  const group = onAir?.info.group === true
  const theirs = group && onAir?.info.at?.key === puzzle.id ? onAir.info.at : null
  const ask = effectiveQuizPrompt(puzzle, sectionTitle)
  const asking = view?.group?.round?.open === true
  const card = (className?: string) =>
    onAir &&
    (shared ? (
      <SharedCard
        position={{ puzzle, steps, place: onAir.place, step: Math.min(shared.step, steps.length - 1), hidden: notesHidden }}
        drawing={fingerDraws}
        onDraw={toggleFingerDraws}
        className={className}
      />
    ) : (
      <PrivateCard puzzle={puzzle} place={onAir.place} look={ownLook()} onBack={onAir.onShared} className={className} />
    ))

  return (
    <div
      className={clsx(
        'grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(320px,0.75fr)] lg:items-start pointer-fine:lg:grid-cols-[minmax(0,1.15fr)_minmax(320px,0.85fr)]',
        // The live board's controls: under the board, or at the top of the right column.
        onAir && 'lg:grid-rows-[auto_1fr]',
      )}
    >
      {/* Square board, so cap its width by the viewport height: on an iPad in
          landscape the whole board must fit above the nav. There the caption
          moves up beside the section tab, giving the board its height. A Mac
          (a mouse or trackpad) keeps the smaller board it had before. */}
      <div
        className={clsx(
          'mx-auto w-full min-w-0 [--board-max:736px] [--board-reserve:236px] lg:row-span-2 lg:[--board-reserve:200px] pointer-fine:[--board-max:640px] pointer-fine:lg:[--board-reserve:236px]',
          // The live board's buttons go under it: above the bar at the bottom too, unless that makes the board too small to play on.
          // (With a group: the question, the big button and six names, two to a line.)
          onAir && (group ? 'max-lg:[--controls:294px] max-lg:[--least:17.5rem]' : 'max-lg:[--controls:64px]'),
        )}
        style={
          {
            '--room': 'calc(100svh - var(--board-reserve) - var(--strip))',
            maxWidth: 'min(var(--board-max), max(var(--room) - var(--controls, 0px), min(var(--least, 15rem), var(--room))))',
          } as CSSProperties
        }
      >
        {/* (With a group what doesn't fit beside the tab goes above it, on a small screen.) */}
        <div className={clsx('flex items-end gap-x-3 pl-3', group && 'max-lg:flex-wrap-reverse max-lg:items-start max-lg:gap-y-1')}>
          {/* On a phone the tab keeps to half the row and Coach view's links wrap beside it. In a live lesson it says who sees this board. */}
          <p
            className={clsx(
              'folder-tab flex h-8 min-w-0 shrink-0 items-center gap-2 rounded-t-xl px-3.5 text-[12px] font-bold tracking-[0.08em] uppercase sm:max-w-none',
              // (“Everyone sees this” is never cut short: the position's own name gives way.)
              !group && 'sm:shrink',
              !onAir && 'max-w-[42%]',
            )}
            style={onAir ? { background: shared ? '#2e7d46' : '#8a5a00', color: '#fff' } : { background: color, color: onColor(color).inkSoft }}
          >
            <span className="block h-2 w-2 shrink-0 rounded-[2px]" style={{ background: onAir ? '#fff' : onColor(color).dot }} />
            <span className="truncate">{onAir ? (shared ? (seen ? (group ? 'Everyone sees this' : `${who} sees this`) : `${Who}’s board`) : 'Only you see this') : sectionTitle}</span>
          </p>
          <div className={clsx('wall-plate ml-auto flex min-w-0 items-end justify-end gap-x-3', !group && 'flex-wrap')}>
          <Caption className={clsx('hidden lg:flex', group ? 'mb-1 h-[29px]' : 'pb-1')} fits={group} dot={dot} position={position} label={revealed && !notesHidden ? puzzle.label : ''} toMove={turn?.over ? null : toMove} />
          {mode === 'coach' && !onAir && (
            <Link to={analyze} className="shrink-0 pb-1.5 text-[13px] font-medium text-on-bg-2 hover:text-on-bg">
              Analyze
            </Link>
          )}
          {mode === 'coach' && !onAir && !level?.fresh.length && <StudentLinkButton puzzle={puzzle} className="shrink-0 !h-auto pb-1.5 !text-on-bg-2 hover:!text-on-bg" />}
          {mode === 'coach' && !onAir && teachFrom !== undefined && (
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
              runTo={`/students/${studentId}/lessons/${lessonPlanId}/${mode}?levels=${original.id}&p=${levelRun(original)[0].puzzle.id}&from=${mode}`}
              editTo={`/students/${studentId}/lessons/${lessonPlanId}/puzzles/${original.id}/deconstruct`}
              onPick={onAir?.onLevel}
            />
          ) : (
            mode === 'coach' &&
            !onAir &&
            !level && (
              <Link
                to={deconstruct}
                className="shrink-0 pb-1.5 text-[13px] font-medium text-on-bg-2 hover:text-on-bg"
                title="De-Construct: Beginner, Intermediate, Advanced"
              >
                De-Construct
              </Link>
            )
          )}
          {/* What the drawn colours mean, while a profile is on; under the board on a phone. */}
          <ArrowProfileLabel className="hidden shrink-0 pb-1.5 sm:block" />
          {mode !== 'learn' && !onAir && (
            <button
              onClick={cc.toggle}
              aria-pressed={cc.on}
              title="Play out a capture sequence and keep a running material count (V)"
              className={clsx('shrink-0 pb-1.5 text-[13px] font-medium hover:text-on-bg', cc.on ? 'font-semibold text-accent-on-bg' : 'text-on-bg-2')}
            >
              Capture Calculator
            </button>
          )}
          {onAir ? (
            <button onClick={() => setMenu(true)} aria-haspopup="dialog" className="-mt-3 -mb-1 flex h-11 shrink-0 items-center gap-1 text-[13px] font-semibold text-on-bg-2 hover:text-on-bg">
              <More size={18} /> More
            </button>
          ) : (
            <button onClick={flip} className="shrink-0 pb-1.5 text-[13px] font-medium text-on-bg-2 hover:text-on-bg">
              Flip board
            </button>
          )}
          </div>
        </div>
        <LevelMarks fresh={shared ? undefined : level?.fresh}>
        <div ref={boardRef}>
        {shared && board ? (
          <SharedBoard board={board} who="coach" orientation={orientation} onPlay={live.play} onMarks={live.marks} picked={view?.studentPick} drawAtOnce={fingerDraws} disabled={asking} className="shadow-float" />
        ) : cc.on && cc.fen ? (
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
        {/* (The shared board's card says whose move it is, and needs the room.) */}
        <Caption className={clsx('wall-plate mt-2 flex lg:hidden', onAir && 'hidden!')} dot={dot} position={position} label={revealed && !notesHidden ? puzzle.label : ''} toMove={toMove} />
        <ArrowProfileLabel className="mt-1 block px-1 sm:hidden" />
      </div>

      {onAir && group ? (
        <div className="min-w-0 space-y-3 lg:mt-6">
          <GroupCard
            position={theirs ? { puzzle, steps, step: Math.min(theirs.step, steps.length - 1), question: ask, hidden: notesHidden } : undefined}
            onShared={shared ? undefined : onAir.onShared}
            onLink={() => onAir.onSheet('link')}
          />
          {card()}
        </div>
      ) : (
        card('lg:mt-6')
      )}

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
            className={clsx(!onAir && 'mt-5 lg:mt-6')}
          />
        )}
        {mode === 'coach' && !onAir && (
          <StickyNote className="mt-5 lg:mt-6">
            <p className="mb-1 text-[12px] font-bold tracking-[0.12em] uppercase opacity-70">Set up the board</p>
            <PieceLine label="White" pieces={list.white} />
            <PieceLine label="Black" pieces={list.black} />
          </StickyNote>
        )}

        {!theirs && (
          <PaperCard className="p-4" tilt={-0.3}>
            <SectionLabel>Ask</SectionLabel>
            <p className="move-name font-display text-[22px] leading-snug font-medium text-ink">{ask}</p>
          </PaperCard>
        )}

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
              {step > 0 && !shared && (
                <button onClick={() => setStep(0)} className="text-[13px] font-medium text-ink-3 hover:text-ink">
                  Reset
                </button>
              )}
              {shared && <span className="text-[12px] font-medium text-ink-3">Tap a move to look at it yourself</span>}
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
                        goTo(s.index)
                      }}
                      className={clsx(
                        'h-10 rounded-xl px-3 font-mono text-[16px] font-semibold transition',
                        s.index === step && onBoard?.on !== false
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
                    <MoveText text={current.comment} mentions={mentions[step] ?? []} demo={{ ...demo, pick }} />
                  </p>
                )}
                <div className={clsx('mt-3 flex gap-2', shared && 'hidden')}>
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
                <MoveText text={puzzle.summary} mentions={mentions[0] ?? []} demo={{ ...demo, pick }} />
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
            className="block px-1 text-[13px] font-medium text-accent-on-bg underline-offset-2 hover:underline"
          >
            {puzzle.reference_label || puzzle.reference_url}
            <ExternalLink size={12} className="ml-1 inline-block align-[-1px]" />
          </a>
        )}
      </div>
      {teachFrom !== undefined && (
        <SendToTeachSheet open={sendingToTeach} onClose={() => setSendingToTeach(false)} studentName={teachFrom} items={[{ puzzle, sectionTitle }]} />
      )}
      {onAir && (
        <ActionSheet
          open={menu}
          onClose={() => setMenu(false)}
          title={`Live with ${who}`}
          items={[
            { label: onAir.zoom ? `Zoom and ${who}’s link` : `${Who}’s link`, onSelect: () => onAir.onSheet('link') },
            { label: 'Theme', onSelect: () => onAir.onSheet('theme') },
            // (While a question is open the board stays as it is.)
            ...(asking ? [] : [{ label: `${Who} plays ${board?.side === 'b' ? 'White' : 'Black'} instead`, onSelect: () => void live.side(board?.side === 'b' ? 'w' : 'b') }]),
            { label: 'Flip my board', onSelect: flip },
            { label: cc.on ? 'Close the Capture Calculator' : 'Capture Calculator (just me)', onSelect: cc.toggle },
            { label: 'Analyze (just me)', onSelect: () => navigate(analyze) },
            ...(teachFrom !== undefined ? [{ label: 'Send to Teach', onSelect: () => setSendingToTeach(true) }] : []),
            ...(!level && !(original && hasLevels(original)) ? [{ label: 'De-Construct', onSelect: () => navigate(deconstruct) }] : []),
          ]}
        />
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
  fits = false,
  className,
}: {
  position: number
  label: string
  /** Null when the game is over. */
  toMove: string | null
  dot?: ReactNode
  /** One line of a set height, with as much as there's room for: the rest goes to a line below it that isn't seen. */
  fits?: boolean
  className?: string
}) {
  return (
    <div className={clsx('min-w-0 items-center gap-3', fits ? 'flex-wrap justify-end overflow-hidden' : 'justify-between', className)}>
      {dot}
      <p className={clsx('min-w-0 flex-1 truncate text-[15px] font-semibold text-on-bg', fits && 'max-w-max basis-22')}>
        <span className="text-on-bg-2">#{position}</span> <span className="move-name font-display text-[19px]">{label}</span>
      </p>
      {toMove && <p className="shrink-0 text-[12px] font-semibold tracking-[0.1em] text-on-bg-2 uppercase">{toMove} to play</p>}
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
