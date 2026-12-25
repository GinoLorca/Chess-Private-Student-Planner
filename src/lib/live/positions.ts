import type { LessonBundle } from '../data'
import type { Puzzle } from '../../types/domain'
import { hasLevels, isLevelPuzzleId, levelRun, type LevelKey } from '../levels'
import { setShownLevel } from '../shownLevel'
import { answerProblem, lineSteps } from '../solution'
import { boardId, shareFen } from './board'
import type { LivePosition } from './session'

// ---------------------------------------------------------------------------
// The coach's positions as they go on the shared board. Only the start (its
// pieces and whose move it is) and the student's colour ever leave the device
// (session.ts); the rest is how the app finds its way back to the position.
// ---------------------------------------------------------------------------

/** Where a position stands in its lesson. */
export interface LessonPlace {
  studentId: string
  lessonPlanId: string
  /** The lesson's number, and the position's (from 1). */
  lesson: number
  position: number
  /** The level it's shown at, when it isn't the position itself. */
  level?: string
}

/** The position itself, when `id` is one of its levels. */
export const positionId = (id: string) => (isLevelPuzzleId(id) ? id.slice(0, id.indexOf('~')) : id)

/** The app shows the position at the level `id` says. */
export const showLevelOf = (id: string) => setShownLevel(positionId(id), isLevelPuzzleId(id) ? (id.slice(id.indexOf('~') + 1) as LevelKey) : 'advanced')

/**
 * A position from its start, or, when its answer can't be played out from
 * there, as it stands after `step` moves of it. The moves count from 1, as
 * the answer's do everywhere in the app.
 */
export function livePosition(place: LessonPlace, puzzle: Puzzle, step = 0): LivePosition {
  const fen = step ? lineSteps(puzzle)[step].fen : puzzle.starting_fen
  const move = 1 + Math.floor((step + (puzzle.side_to_move === 'b' ? 1 : 0)) / 2)
  return {
    key: puzzle.id,
    start: shareFen(fen, puzzle.side_to_move).replace(/\d+$/, String(move)),
    side: puzzle.side_to_move,
    step,
    href: `/students/${place.studentId}/lessons/${place.lessonPlanId}/coach?p=${positionId(puzzle.id)}`,
    name: `Lesson ${place.lesson}, #${place.position}${place.level ? ` · ${place.level}` : ''}`,
  }
}

/** Which position of the coach's a shared board is, by its id: for one that was put up on another device. */
export function findPosition(room: string, id: string, lessons: LessonBundle[]): LivePosition | null {
  for (const { plan, sections, puzzlesBySection } of lessons) {
    const puzzles = sections.flatMap((s) => puzzlesBySection[s.id] ?? [])
    for (const [i, p] of puzzles.entries()) {
      for (const { puzzle, name } of levelRun(p)) {
        const place = { studentId: plan.student_id, lessonPlanId: plan.id, lesson: plan.number, position: i + 1, level: hasLevels(p) && puzzle !== p ? name : undefined }
        // Shared as it stands after a move only where the answer can't be played out.
        const starts = answerProblem(puzzle) ? puzzle.solution.length : 0
        for (let step = 0; step <= starts; step++) {
          const at = livePosition(place, puzzle, step)
          if (boardId(room, at.key, at.start) === id) return at
        }
      }
    }
  }
  return null
}
