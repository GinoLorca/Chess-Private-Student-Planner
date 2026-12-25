import { useEffect, useRef, useState } from 'react'
import { live } from '../lib/live'
import { nextStep, type Round } from '../lib/live/group'

/** A question, and which go at it: "Ask again" makes it another one. */
export const goOf = ({ id, go }: Pick<Round, 'id' | 'go'>) => `${id}:${go}`

/**
 * The clicker's forward button with a group, once the moves on the board have
 * been walked: time's up (pressed again to say so, unless everyone is in),
 * then from child to child. Never a new question and never the answer: those
 * two are a tap on the screen.
 */
export function useGroupKeys() {
  /** Pressed once: the question it would end. */
  const [asked, setAsked] = useState<string | null>(null)
  const busy = useRef(-Infinity)
  useEffect(() => {
    if (!asked) return
    const t = window.setTimeout(() => setAsked(null), 3000)
    return () => window.clearTimeout(t)
  }, [asked])
  /** True when the press was the group's; otherwise it's for the page to turn. */
  const forward = (): boolean => {
    const view = live.view()
    if (!view?.group) return false
    const { group, board } = view
    // One press, one child: a second right after it is a slip of the thumb.
    if (performance.now() - busy.current < 700) return true
    const step = nextStep(group, board, null)
    if (step.do === 'stop' && group.round) {
      if (group.sent < group.of && asked !== goOf(group.round)) {
        setAsked(goOf(group.round))
        return true
      }
      setAsked(null)
      live.stop()
    } else if (step.do === 'call') live.call(step.seat)
    else return false
    busy.current = performance.now()
    return true
  }
  return { forward, asked }
}
