import { shortName } from '../schedule'
import type { LiveInfo } from './session'

/** What the coach calls the student, as on the schedule: a nickname, else the first name. */
export const firstName = (name: string) => shortName(name).trim() || 'your student'

/** Who the lesson is with, inside a sentence and where one starts. */
export function namesOf({ group, student }: Pick<LiveInfo, 'group' | 'student'>): { who: string; Who: string } {
  if (group) return { who: 'the group', Who: 'The group' }
  const name = firstName(student.name)
  return { who: name, Who: name }
}
