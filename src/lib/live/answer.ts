import type { Puzzle } from '../../types/domain'
import { stepLabel, type LineStep } from '../solution'
import { followsAnswer, playMove, turnOf, type LiveBoard } from './board'

// The position's recorded answer against the shared board. On the coach's device only: none of it is ever sent.

/** How far the answer has been played on a board that started after `step` of its moves. */
export function answerOn(board: LiveBoard, steps: LineStep[], step: number) {
  const here = followsAnswer(board, steps.slice(step + 1).map((s) => s.san ?? ''))
  /** The board stands on the answer, after this many moves of it in all; or left it there. */
  return { on: here.on, at: step + here.played }
}

interface Answer {
  puzzle: Puzzle
  steps: LineStep[]
  step: number
}

/** The answer's move from where `board` stands: as the board writes it, and with its number. Null when there's none, or it can't be played. */
export function answerFrom(board: LiveBoard, { puzzle, steps, step }: Answer): { san: string; label: string } | null {
  const { on, at } = answerOn(board, steps, step)
  const next = on ? steps[at + 1] : undefined
  const after = next && playMove(board, next.san ?? '')
  return next && after ? { san: after.sans[after.at - 1], label: `${stepLabel(puzzle, next.index)} ${next.san}` } : null
}

/** The answer goes on with the other side's reply: that one is the coach's to play, not the students' to find. */
export const replyIsNext = (board: LiveBoard, answer: Answer) => turnOf(board).turn !== board.side && answerFrom(board, answer) !== null
