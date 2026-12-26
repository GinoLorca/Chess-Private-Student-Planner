import { supabase } from './supabase'
import type {
  BoardArrow,
  BoardHighlight,
  CustomPieceSet,
  FolderKind,
  LessonPlan,
  LessonSection,
  LessonStatus,
  Note,
  PieceImages,
  Puzzle,
  PuzzleLevels,
  PuzzleSource,
  SolutionMove,
  Student,
  UserSettings,
  LessonHistory,
  LessonTemplate,
  NewLessonInit,
  Reminder,
  ScheduleChange,
  ScheduleSlot,
  StudentPlace,
  LessonPayment,
  Venue,
} from '../types/domain'
import { rankByUse } from './rank'
import type { ReshapeVars } from './reshape'
import { addDays, weekStart } from './schedule'

// ---------------------------------------------------------------------------
// students
// ---------------------------------------------------------------------------

export async function listStudents(): Promise<Student[]> {
  const { data, error } = await supabase.from('students').select('*').order('sort_order', { ascending: true })
  if (error) throw error
  return data as Student[]
}

export async function createStudent(name: string, color: string): Promise<Student> {
  const { data: existing } = await supabase
    .from('students')
    .select('sort_order')
    .order('sort_order', { ascending: false })
    .limit(1)
  const nextOrder = existing && existing.length > 0 ? existing[0].sort_order + 1 : 0
  const { data: userData } = await supabase.auth.getUser()
  const { data, error } = await supabase
    .from('students')
    .insert({ name, color, sort_order: nextOrder, user_id: userData.user?.id })
    .select()
    .single()
  if (error) throw error
  return data as Student
}

export async function updateStudent(id: string, patch: Partial<Pick<Student, 'name' | 'color' | 'logo' | 'uscf_id' | 'sort_order'>>) {
  const { error } = await supabase.from('students').update(patch).eq('id', id)
  if (error) throw error
}

/** Student columns added by later migrations, and the file that adds each. */
export const STUDENT_MIGRATION_COLUMNS: Record<string, string> = {
  logo: '0007_student_logo.sql',
  uscf_id: '0008_student_uscf.sql',
}

// ---------------------------------------------------------------------------
// teach
// ---------------------------------------------------------------------------

/** The Teach folder: a folder like a student's, marked kind 'teach' (migration 0014). */
export const TEACH_NAME = 'Teach'
export const TEACH_COLOR = '#2e4a3f'
export const TEACH_MIGRATION = '0014_teach_and_levels.sql'

/** True when the database lacks 0014's columns: the Teach folder's mark and De-Construct's levels. */
export async function teachMigrationMissing(): Promise<boolean> {
  const [students, puzzles] = await Promise.all([
    supabase.from('students').select('kind').limit(1),
    supabase.from('puzzles').select('levels').limit(1),
  ])
  return Boolean((students.error && /kind/.test(students.error.message)) || (puzzles.error && /levels/.test(puzzles.error.message)))
}

/** A new folder in Teach, e.g. one prepared for a private student. */
export async function createTeachFolder(name: string, color: string = TEACH_COLOR): Promise<Student> {
  const { data: userData } = await supabase.auth.getUser()
  const { data, error } = await supabase
    .from('students')
    .insert({ name, color, kind: 'teach', sort_order: Date.now() % 1_000_000_000, user_id: userData.user?.id })
    .select()
    .single()
  if (error) throw error
  return data as Student
}

/** The first Teach folder, made (as "Teach") the first time one is needed. */
export async function ensureTeachFolder(): Promise<Student> {
  const { data, error } = await supabase.from('students').select('*').eq('kind', 'teach').order('created_at', { ascending: true }).limit(1)
  if (error) throw error
  if (data && data.length > 0) return data[0] as Student
  return createTeachFolder(TEACH_NAME)
}

/** Which of those columns this database doesn't have yet; empty when every migration has been run. */
export async function missingStudentColumns(): Promise<string[]> {
  const missing: string[] = []
  for (const column of Object.keys(STUDENT_MIGRATION_COLUMNS)) {
    const { error } = await supabase.from('students').select(column).limit(1)
    if (error && error.message.toLowerCase().includes(column)) missing.push(column)
  }
  return missing
}

/** A member's current USCF ratings, from the app's own /api/uscf function. */
export interface UscfRating {
  id: string
  name: string | null
  regular: number | null
  quick: number | null
  blitz: number | null
  expires: string | null
  fetchedAt: string
}

/** One rated event from the member's USCF history, with the score from its crosstable when read. */
export interface UscfEvent {
  date: string
  eventId: string
  name: string
  section: string | null
  points: number | null
  games: number | null
  before: number | null
  after: number | null
}

export interface UscfHistory extends UscfRating {
  events: UscfEvent[]
  eventsError?: string
}

export async function getUscfHistory(id: string): Promise<UscfHistory> {
  const res = await fetch(`/api/uscf?id=${encodeURIComponent(id)}&events=1`)
  const body = (await res.json().catch(() => ({}))) as Partial<UscfHistory> & { error?: string }
  if (!res.ok) throw new Error(body.error || `USCF lookup failed (${res.status})`)
  return { ...(body as UscfHistory), events: body.events ?? [] }
}

export async function getUscfRating(id: string): Promise<UscfRating> {
  const res = await fetch(`/api/uscf?id=${encodeURIComponent(id)}`)
  const body = (await res.json().catch(() => ({}))) as Partial<UscfRating> & { error?: string }
  if (!res.ok) throw new Error(body.error || `USCF lookup failed (${res.status})`)
  return body as UscfRating
}

export async function deleteStudent(id: string) {
  const { error } = await supabase.from('students').delete().eq('id', id)
  if (error) throw error
}

// ---------------------------------------------------------------------------
// folder counts
// ---------------------------------------------------------------------------

export async function getFolderCounts(studentId: string): Promise<Record<FolderKind, number>> {
  const [lessonPlans, misc, gameReview, invoices, studentNotes] = await Promise.all([
    supabase.from('lesson_plans').select('id', { count: 'exact', head: true }).eq('student_id', studentId),
    supabase
      .from('notes')
      .select('id', { count: 'exact', head: true })
      .eq('student_id', studentId)
      .eq('folder_kind', 'misc'),
    supabase
      .from('notes')
      .select('id', { count: 'exact', head: true })
      .eq('student_id', studentId)
      .eq('folder_kind', 'game_review'),
    supabase
      .from('notes')
      .select('id', { count: 'exact', head: true })
      .eq('student_id', studentId)
      .eq('folder_kind', 'invoices'),
    supabase
      .from('notes')
      .select('id', { count: 'exact', head: true })
      .eq('student_id', studentId)
      .eq('folder_kind', 'student_notes'),
  ])
  return {
    lesson_plan: lessonPlans.count ?? 0,
    misc: misc.count ?? 0,
    game_review: gameReview.count ?? 0,
    invoices: invoices.count ?? 0,
    student_notes: studentNotes.count ?? 0,
  }
}

// ---------------------------------------------------------------------------
// lesson plans
// ---------------------------------------------------------------------------

export async function listLessonPlans(studentId: string): Promise<LessonPlan[]> {
  const { data, error } = await supabase
    .from('lesson_plans')
    .select('*')
    .eq('student_id', studentId)
    .order('number', { ascending: false })
  if (error) throw error
  return data as LessonPlan[]
}

export async function getLessonPlan(id: string): Promise<LessonPlan> {
  const { data, error } = await supabase.from('lesson_plans').select('*').eq('id', id).single()
  if (error) throw error
  return data as LessonPlan
}

async function nextLessonNumber(studentId: string): Promise<number> {
  const { data: existing } = await supabase
    .from('lesson_plans')
    .select('number')
    .eq('student_id', studentId)
    .order('number', { ascending: false })
    .limit(1)
  return existing && existing.length > 0 ? existing[0].number + 1 : 1
}

/** A new lesson, numbered next, with its sections already in place. */
export async function createLessonPlan(studentId: string, init: NewLessonInit = {}): Promise<LessonPlan> {
  const nextNumber = await nextLessonNumber(studentId)
  const { data, error } = await supabase
    .from('lesson_plans')
    .insert({
      student_id: studentId,
      number: nextNumber,
      title: init.title ?? '',
      theme: init.theme ?? '',
      agenda: init.agenda ?? [],
    })
    .select()
    .single()
  if (error) throw error
  const plan = data as LessonPlan
  const sections = (init.sections ?? []).map((title, i) => ({ lesson_plan_id: plan.id, title, sort_order: i }))
  if (sections.length > 0) {
    const { error: sectionError } = await supabase.from('lesson_sections').insert(sections)
    if (sectionError) throw sectionError
  }
  return plan
}

/**
 * The simple way in: a lesson is its positions. One "Positions" section holds
 * them in the order they were pasted.
 */
export async function createLessonFromPositions(studentId: string, positions: PuzzlePatch[]): Promise<LessonPlan> {
  const plan = await createLessonPlan(studentId, { sections: ['Positions'] })
  const { data: sections, error } = await supabase.from('lesson_sections').select('id').eq('lesson_plan_id', plan.id).limit(1)
  if (error) throw error
  const sectionId = (sections as { id: string }[])[0].id
  for (const p of positions) await createPuzzle(sectionId, p)
  return plan
}

/**
 * A deep copy of a lesson as the student's next lesson, or, given another
 * student, recycled as that student's next lesson: sections and every
 * position (answer, notes, arrows, highlights, source) come along; status
 * starts over at planned.
 */
export async function duplicateLessonPlan(planId: string, studentId?: string): Promise<LessonPlan> {
  const source = await getLessonBundle(planId)
  const plan = await createLessonPlan(studentId ?? source.plan.student_id, {
    title: source.plan.title,
    theme: source.plan.theme,
    agenda: source.plan.agenda,
  })
  for (const section of source.sections) {
    const { data: created, error } = await supabase
      .from('lesson_sections')
      .insert({ lesson_plan_id: plan.id, title: section.title, sort_order: section.sort_order })
      .select()
      .single()
    if (error) throw error
    const puzzles = (source.puzzlesBySection[section.id] ?? []).map((p) => {
      const { id: _id, section_id: _s, ...rest } = p
      // A copy starts over: none of it given yet (when the database has the dot).
      return { ...rest, section_id: (created as LessonSection).id, ...(p.status ? { status: 'planned' as const } : {}) }
    })
    if (puzzles.length > 0) {
      const { error: puzzleError } = await supabase.from('puzzles').insert(puzzles)
      if (puzzleError) throw puzzleError
    }
  }
  return plan
}

export type LessonPlanPatch = Partial<Pick<LessonPlan, 'title' | 'agenda' | 'theme' | 'status' | 'taught_on'>>

export async function updateLessonPlan(id: string, patch: LessonPlanPatch) {
  const { error } = await supabase.from('lesson_plans').update(patch).eq('id', id)
  if (error) throw error
}

// ---------------------------------------------------------------------------
// lesson history + templates (what a new lesson starts from)
// ---------------------------------------------------------------------------

export async function getLessonHistory(): Promise<LessonHistory> {
  const [sections, plans] = await Promise.all([
    supabase.from('lesson_sections').select('title'),
    supabase.from('lesson_plans').select('theme, agenda'),
  ])
  if (sections.error) throw sections.error
  if (plans.error) throw plans.error
  return {
    sections: rankByUse((sections.data ?? []).map((r) => r.title as string)),
    themes: rankByUse((plans.data ?? []).map((r) => (r.theme as string) ?? '')),
    agenda: rankByUse((plans.data ?? []).flatMap((r) => (r.agenda as string[]) ?? [])),
  }
}

export async function listLessonTemplates(): Promise<LessonTemplate[]> {
  const { data, error } = await supabase.from('lesson_templates').select('*').order('created_at', { ascending: true })
  if (error) throw error
  return data as LessonTemplate[]
}

export async function createLessonTemplate(
  template: Pick<LessonTemplate, 'name' | 'theme' | 'sections' | 'agenda'>,
): Promise<LessonTemplate> {
  const { data, error } = await supabase.from('lesson_templates').insert(template).select().single()
  if (error) throw error
  return data as LessonTemplate
}

export async function deleteLessonTemplate(id: string) {
  const { error } = await supabase.from('lesson_templates').delete().eq('id', id)
  if (error) throw error
}

export async function deleteLessonPlan(id: string) {
  const { error } = await supabase.from('lesson_plans').delete().eq('id', id)
  if (error) throw error
}

// ---------------------------------------------------------------------------
// lesson sections
// ---------------------------------------------------------------------------

export async function listSections(lessonPlanId: string): Promise<LessonSection[]> {
  const { data, error } = await supabase
    .from('lesson_sections')
    .select('*')
    .eq('lesson_plan_id', lessonPlanId)
    .order('sort_order', { ascending: true })
  if (error) throw error
  return data as LessonSection[]
}

export async function createSection(lessonPlanId: string, title: string): Promise<LessonSection> {
  const { data: existing } = await supabase
    .from('lesson_sections')
    .select('sort_order')
    .eq('lesson_plan_id', lessonPlanId)
    .order('sort_order', { ascending: false })
    .limit(1)
  const nextOrder = existing && existing.length > 0 ? existing[0].sort_order + 1 : 0
  const { data, error } = await supabase
    .from('lesson_sections')
    .insert({ lesson_plan_id: lessonPlanId, title, sort_order: nextOrder })
    .select()
    .single()
  if (error) throw error
  return data as LessonSection
}

export async function updateSection(id: string, patch: Partial<Pick<LessonSection, 'title' | 'sort_order'>>) {
  const { error } = await supabase.from('lesson_sections').update(patch).eq('id', id)
  if (error) throw error
}

export async function deleteSection(id: string) {
  const { error } = await supabase.from('lesson_sections').delete().eq('id', id)
  if (error) throw error
}

// ---------------------------------------------------------------------------
// puzzles
// ---------------------------------------------------------------------------

/** All puzzle ids across every section of a lesson plan — used for a plan-wide progress count. */
export async function listAllPuzzleIds(lessonPlanId: string): Promise<string[]> {
  const sections = await listSections(lessonPlanId)
  const perSection = await Promise.all(
    sections.map(async (section) => {
      const { data, error } = await supabase.from('puzzles').select('id').eq('section_id', section.id)
      if (error) throw error
      return (data ?? []).map((row) => row.id as string)
    }),
  )
  return perSection.flat()
}

export interface LessonBundle {
  plan: LessonPlan
  sections: LessonSection[]
  puzzlesBySection: Record<string, Puzzle[]>
}

/** Everything a lesson screen needs in two round trips instead of one per section. */
/** Where a position lives, for the short /p/<id> link. */
export interface PuzzleLocation {
  studentId: string
  lessonPlanId: string
}

export async function locatePuzzle(puzzleId: string): Promise<PuzzleLocation | null> {
  const { data, error } = await supabase
    .from('puzzles')
    .select('id, lesson_sections!inner(lesson_plan_id, lesson_plans!inner(id, student_id))')
    .eq('id', puzzleId)
    .maybeSingle()
  if (error) throw error
  if (!data) return null
  const section = data.lesson_sections as unknown as { lesson_plan_id: string; lesson_plans: { id: string; student_id: string } }
  return { studentId: section.lesson_plans.student_id, lessonPlanId: section.lesson_plan_id }
}

/** One position with everything needed to find it again: student, lesson, section. */
export interface LibraryEntry {
  puzzle: Puzzle
  studentId: string
  studentName: string
  studentColor: string
  lessonPlanId: string
  lessonNumber: number
  lessonTitle: string
  sectionTitle: string
  sectionOrder: number
}

/** Every position across every student, for browsing and linking. */
export async function listLibrary(): Promise<LibraryEntry[]> {
  const { data, error } = await supabase
    .from('puzzles')
    .select('*, lesson_sections!inner(title, sort_order, lesson_plan_id, lesson_plans!inner(id, number, title, student_id, students!inner(name, color)))')
  if (error) throw error
  type Row = Puzzle & {
    lesson_sections: {
      title: string
      sort_order: number
      lesson_plan_id: string
      lesson_plans: { id: string; number: number; title: string; student_id: string; students: { name: string; color: string } }
    }
  }
  return sortLibrary(
    (data as Row[]).map(({ lesson_sections: s, ...puzzle }) => ({
      puzzle: puzzle as Puzzle,
      studentId: s.lesson_plans.student_id,
      studentName: s.lesson_plans.students.name,
      studentColor: s.lesson_plans.students.color,
      lessonPlanId: s.lesson_plan_id,
      lessonNumber: s.lesson_plans.number,
      lessonTitle: s.lesson_plans.title,
      sectionTitle: s.title,
      sectionOrder: s.sort_order,
    })),
  )
}

/** Student A→Z, then newest lesson first, then section and position order. */
export function sortLibrary(entries: LibraryEntry[]): LibraryEntry[] {
  return [...entries].sort(
    (a, b) =>
      a.studentName.localeCompare(b.studentName) ||
      b.lessonNumber - a.lessonNumber ||
      a.sectionOrder - b.sectionOrder ||
      a.puzzle.sort_order - b.puzzle.sort_order,
  )
}

export async function getLessonBundle(lessonPlanId: string): Promise<LessonBundle> {
  const [plan, sections] = await Promise.all([getLessonPlan(lessonPlanId), listSections(lessonPlanId)])
  const puzzlesBySection: Record<string, Puzzle[]> = Object.fromEntries(sections.map((s) => [s.id, []]))
  if (sections.length > 0) {
    const { data, error } = await supabase
      .from('puzzles')
      .select('*')
      .in(
        'section_id',
        sections.map((s) => s.id),
      )
      .order('sort_order', { ascending: true })
    if (error) throw error
    for (const puzzle of data as Puzzle[]) puzzlesBySection[puzzle.section_id]?.push(puzzle)
  }
  return { plan, sections, puzzlesBySection }
}

export async function listPuzzles(sectionId: string): Promise<Puzzle[]> {
  const { data, error } = await supabase
    .from('puzzles')
    .select('*')
    .eq('section_id', sectionId)
    .order('sort_order', { ascending: true })
  if (error) throw error
  return data as Puzzle[]
}

export async function getPuzzle(id: string): Promise<Puzzle> {
  const { data, error } = await supabase.from('puzzles').select('*').eq('id', id).single()
  if (error) throw error
  return data as Puzzle
}

export interface PuzzlePatch {
  /** Moving a position to another section of its lesson. */
  section_id?: string
  label?: string
  starting_fen?: string
  side_to_move?: 'w' | 'b'
  arrows?: BoardArrow[]
  highlights?: BoardHighlight[]
  quiz_prompt?: string
  summary?: string
  solution?: SolutionMove[]
  reference_url?: string | null
  reference_label?: string | null
  sort_order?: number
  source?: PuzzleSource | null
  themes?: string[]
  done?: boolean
  /** Gone over with the student yet (migration 0012). */
  status?: LessonStatus
  /** The coach's own notes (migration 0013). */
  coach_notes?: string
  /** De-Construct's easier versions (migration 0014). */
  levels?: PuzzleLevels | null
}

/** A blank position, or one pre-filled from an import. */
export async function createPuzzle(sectionId: string, initial: PuzzlePatch = {}): Promise<Puzzle> {
  const { data: existing } = await supabase
    .from('puzzles')
    .select('sort_order')
    .eq('section_id', sectionId)
    .order('sort_order', { ascending: false })
    .limit(1)
  const nextOrder = existing && existing.length > 0 ? existing[0].sort_order + 1 : 0
  const { data, error } = await supabase
    .from('puzzles')
    .insert({
      section_id: sectionId,
      sort_order: nextOrder,
      label: `#${nextOrder + 1}`,
      starting_fen: 'start',
      side_to_move: 'w',
      arrows: [],
      highlights: [],
      quiz_prompt: '',
      summary: '',
      solution: [],
      ...initial,
    })
    .select()
    .single()
  if (error) throw error
  return data as Puzzle
}

export async function updatePuzzle(id: string, patch: PuzzlePatch) {
  // Read back which row changed: with a lapsed sign-in the server changes nothing and still says "ok",
  // and a dot that looked saved would quietly be red on the next device.
  const { data, error } = await supabase.from('puzzles').update(patch).eq('id', id).select('id')
  if (error) throw error
  if (!data || data.length === 0) throw new Error('The server didn’t take the change: sign out and back in, then try again.')
}

export async function deletePuzzle(id: string) {
  const { error } = await supabase.from('puzzles').delete().eq('id', id)
  if (error) throw error
}

// ---------------------------------------------------------------------------
// notes
// ---------------------------------------------------------------------------

export async function listNotes(studentId: string, folderKind: Note['folder_kind']): Promise<Note[]> {
  const { data, error } = await supabase
    .from('notes')
    .select('*')
    .eq('student_id', studentId)
    .eq('folder_kind', folderKind)
    .order('created_at', { ascending: false })
  if (error) throw error
  return data as Note[]
}

export async function createNote(studentId: string, folderKind: Note['folder_kind']): Promise<Note> {
  const { data, error } = await supabase
    .from('notes')
    .insert({ student_id: studentId, folder_kind: folderKind, title: 'Untitled', body: '' })
    .select()
    .single()
  if (error) throw error
  return data as Note
}

export async function updateNote(id: string, patch: Partial<Pick<Note, 'title' | 'body' | 'amount'>>) {
  const { error } = await supabase.from('notes').update(patch).eq('id', id)
  if (error) throw error
}

export async function deleteNote(id: string) {
  const { error } = await supabase.from('notes').delete().eq('id', id)
  if (error) throw error
}

// ---------------------------------------------------------------------------
// user settings
// ---------------------------------------------------------------------------

/** Null when the signed-in user has never saved a preference yet — callers should fall back to defaults. */
export async function getUserSettings(): Promise<UserSettings | null> {
  const { data, error } = await supabase.from('user_settings').select('*').maybeSingle()
  if (error) throw error
  return data as UserSettings | null
}

export type SettingsPatch = Partial<
  Pick<UserSettings, 'piece_set' | 'lichess_username' | 'chesscom_username' | 'board_theme' | 'custom_board' | 'skin' | 'zoom_link'>
>

export async function updateUserSettings(patch: SettingsPatch) {
  const { data: userData } = await supabase.auth.getUser()
  const userId = userData.user?.id
  if (!userId) throw new Error('Not signed in')
  const { error } = await supabase.from('user_settings').upsert({ user_id: userId, ...patch }, { onConflict: 'user_id' })
  if (error) throw error
}

// ---------------------------------------------------------------------------
// custom piece sets (imported images)
// ---------------------------------------------------------------------------

export async function listCustomPieceSets(): Promise<CustomPieceSet[]> {
  const { data, error } = await supabase.from('custom_piece_sets').select('*').order('created_at', { ascending: true })
  if (error) throw error
  return data as CustomPieceSet[]
}

export async function createCustomPieceSet(name: string, images: PieceImages): Promise<CustomPieceSet> {
  const { data: userData } = await supabase.auth.getUser()
  const { data, error } = await supabase
    .from('custom_piece_sets')
    .insert({ name, images, user_id: userData.user?.id })
    .select()
    .single()
  if (error) throw error
  return data as CustomPieceSet
}

export async function deleteCustomPieceSet(id: string) {
  const { error } = await supabase.from('custom_piece_sets').delete().eq('id', id)
  if (error) throw error
}

// ---------------------------------------------------------------------------
// schedule: regular slots, one-week changes, reminders, places
// ---------------------------------------------------------------------------

/** The tables 0009_schedule.sql adds. */
export const SCHEDULE_TABLES = ['schedule_slots', 'schedule_changes', 'reminders', 'student_places'] as const
export const SCHEDULE_MIGRATION = '0009_schedule.sql'

/** Which schedule tables this database doesn't have yet; empty once the migration has run. */
export async function missingScheduleTables(): Promise<string[]> {
  const missing: string[] = []
  for (const table of SCHEDULE_TABLES) {
    const { error } = await supabase.from(table).select('*').limit(1)
    if (error && (error.code === 'PGRST205' || error.code === '42P01' || /does not exist|schema cache|could not find the table/i.test(error.message)))
      missing.push(table)
  }
  return missing
}

export type SlotInput = Pick<ScheduleSlot, 'student_id' | 'weekday' | 'start_time' | 'duration_min'> & {
  /** An id made on the device (lib/queries newId), so a retry adds nothing and later changes can name it before it syncs. */
  id?: string
  /** When it starts counting: set on the device, so one added offline keeps the day it was added. */
  created_at?: string
  /** Its first week (0016), the Monday of its first lesson still ahead when it was added. */
  starts_on?: string
}

/** Every row of a table, page by page: the server hands back at most 1,000 at a time. */
async function allRows<T>(table: string, order: string): Promise<T[]> {
  const all: T[] = []
  for (let from = 0, page = 0; page < 50; page++, from += 1000) {
    const { data, error } = await supabase.from(table).select('*').order(order).range(from, from + 999)
    if (error) throw error
    const rows = (data ?? []) as T[]
    all.push(...rows)
    if (rows.length < 1000) break
  }
  return all
}

export async function listScheduleSlots(): Promise<ScheduleSlot[]> {
  // Ended ones too (0016): their weeks still show them.
  const rows = await allRows<ScheduleSlot>('schedule_slots', 'id')
  return rows.sort((a, b) => a.weekday - b.weekday || a.start_time.localeCompare(b.start_time) || a.id.localeCompare(b.id))
}

export async function createScheduleSlot(input: SlotInput): Promise<ScheduleSlot> {
  if (input.id) {
    // Sent again (a retry, or the queue after a restart): the row already there is the one.
    const { data, error } = await supabase.from('schedule_slots').upsert(input, { onConflict: 'id', ignoreDuplicates: true }).select()
    if (error) throw error
    if (data && data.length) return data[0] as ScheduleSlot
    const again = await supabase.from('schedule_slots').select('*').eq('id', input.id).single()
    if (again.error) throw again.error
    return again.data as ScheduleSlot
  }
  const { data, error } = await supabase.from('schedule_slots').insert(input).select().single()
  if (error) throw error
  return data as ScheduleSlot
}

export const SLOT_DATES_MIGRATION = '0016_slot_dates.sql'

/** True when the database lacks 0016 (a regular lesson's first and last weeks, and the function that changes one). */
export async function slotDatesMissing(): Promise<boolean> {
  const { error } = await supabase.from('schedule_slots').select('starts_on, ends_on, next_slot_id').limit(1)
  if (!error) return false
  if (error.code === '42703' || /starts_on|ends_on|next_slot_id/.test(error.message)) return true
  // Never reached the server (offline): no answer yet, so it's asked again rather than taken as there.
  throw error
}

/**
 * Where a lesson of a regular lesson that has ended went (0016): to the regular lesson that took
 * over, on its day of the same week, if it's the same student's, as the database's follow-slot
 * triggers send a late change or paid tick. The same lesson when it hasn't ended.
 */
async function followLesson(slot: string, date: string): Promise<{ slot: string; date: string }> {
  let at = { slot, date }
  for (let hops = 0; hops < 20; hops++) {
    const { data: s, error } = await supabase.from('schedule_slots').select('id, student_id, ends_on, next_slot_id').eq('id', at.slot).maybeSingle()
    if (error) {
      if (error.code === '42703' || /ends_on|next_slot_id/.test(error.message)) return at // before 0016: nothing ends
      throw error
    }
    if (!s || !s.ends_on || at.date < s.ends_on || !s.next_slot_id) return at
    // Its own lesson kept from before the end stays where it is.
    const { data: own, error: e2 } = await supabase.from('schedule_changes').select('id').eq('slot_id', s.id).eq('original_date', at.date).limit(1)
    if (e2) throw e2
    if (own && own.length) return at
    const { data: n, error: e3 } = await supabase.from('schedule_slots').select('id, student_id, weekday').eq('id', s.next_slot_id).maybeSingle()
    if (e3) throw e3
    if (!n || n.student_id !== s.student_id) return at
    at = { slot: n.id, date: addDays(weekStart(at.date), (n.weekday + 6) % 7) }
  }
  return at
}

/** A regular lesson's change on a date, wherever it is now (one sent late may have followed its lesson). */
export async function findScheduleChange(slotId: string, date: string): Promise<ScheduleChange | null> {
  for (let i = 0; i < 2; i++) {
    const at = i === 0 ? { slot: slotId, date } : await followLesson(slotId, date)
    if (i === 1 && at.slot === slotId && at.date === date) return null
    const { data, error } = await supabase.from('schedule_changes').select().eq('slot_id', at.slot).eq('original_date', at.date).maybeSingle()
    if (error) throw error
    if (data) return data as ScheduleChange
  }
  return null
}

/**
 * Change or end a regular lesson from a week on, all at once on the server (0016's
 * reshape_schedule_slot, as lib/reshape describes): the weeks before keep it as it was.
 */
export async function reshapeScheduleSlot(v: ReshapeVars): Promise<void> {
  const { error } = await supabase.rpc('reshape_schedule_slot', { p_slot: v.slot, p_cut: v.cut, p_next: v.next, p_now: v.now ?? null })
  if (error) throw error
}

export async function updateScheduleSlot(id: string, patch: Partial<SlotInput>) {
  const { error } = await supabase.from('schedule_slots').update(patch).eq('id', id)
  if (error) throw error
}

export async function deleteScheduleSlot(id: string) {
  const { error } = await supabase.from('schedule_slots').delete().eq('id', id)
  if (error) throw error
}

export type ChangeInput = Pick<ScheduleChange, 'slot_id' | 'student_id' | 'kind' | 'original_date' | 'new_date' | 'new_time' | 'duration_min' | 'note'>

export async function listScheduleChanges(): Promise<ScheduleChange[]> {
  // Every one: a change missing would bring its lesson back.
  const rows = await allRows<ScheduleChange>('schedule_changes', 'id')
  return rows.sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
}

/**
 * Save a week's change. A regular lesson has at most one change per date, so
 * cancelling a lesson that was moved (or moving one that was cancelled)
 * replaces the earlier change instead of stacking a second.
 */
export async function saveScheduleChange(input: ChangeInput, id?: string, newId?: string): Promise<ScheduleChange> {
  // `newId`: an id made on the device, so a retry finds the same row instead of adding a second.
  const query = id
    ? supabase.from('schedule_changes').update(input).eq('id', id)
    : input.slot_id
      ? supabase.from('schedule_changes').upsert(input, { onConflict: 'slot_id,original_date' })
      : newId
        ? supabase.from('schedule_changes').upsert({ ...input, id: newId }, { onConflict: 'id' })
        : supabase.from('schedule_changes').insert(input)
  const { data, error } = await query.select().single()
  if (error) throw error
  return data as ScheduleChange
}

/** Undo a change; its reminders go with it. */
export async function deleteScheduleChange(id: string) {
  const { error } = await supabase.from('schedule_changes').delete().eq('id', id)
  if (error) throw error
}

export type ReminderInput = Pick<Reminder, 'title' | 'notes' | 'due_at' | 'student_id' | 'change_id'>
export type ReminderPatch = Partial<Pick<Reminder, 'title' | 'notes' | 'due_at' | 'done' | 'shared_at'>>

export async function listReminders(): Promise<Reminder[]> {
  const { data, error } = await supabase.from('reminders').select('*').order('created_at', { ascending: false })
  if (error) throw error
  return data as Reminder[]
}

export async function createReminder(input: ReminderInput): Promise<Reminder> {
  const { data, error } = await supabase.from('reminders').insert(input).select().single()
  if (error) throw error
  return data as Reminder
}

export async function updateReminder(id: string, patch: ReminderPatch) {
  const { error } = await supabase.from('reminders').update(patch).eq('id', id)
  if (error) throw error
}

export async function deleteReminder(id: string) {
  const { error } = await supabase.from('reminders').delete().eq('id', id)
  if (error) throw error
}

export type PlacePatch = Partial<Pick<StudentPlace, 'address' | 'door_code' | 'bathroom_code' | 'bathroom_note' | 'notes' | 'hourly_rate' | 'extra_codes'>>

export const RATE_MIGRATION = '0010_student_rate.sql'

/** True when the database lacks student_places.hourly_rate (0010 not run yet). */
export async function rateColumnMissing(): Promise<boolean> {
  const { error } = await supabase.from('student_places').select('hourly_rate').limit(1)
  return Boolean(error && /hourly_rate/.test(error.message))
}

export const CODES_MIGRATION = '0012_codes_and_coverage.sql'

/** True when the database lacks 0012's columns: more door codes, and each position's covered dot. */
export async function codesMigrationMissing(): Promise<boolean> {
  const [places, puzzles] = await Promise.all([
    supabase.from('student_places').select('extra_codes').limit(1),
    supabase.from('puzzles').select('status').limit(1),
  ])
  return Boolean((places.error && /extra_codes/.test(places.error.message)) || (puzzles.error && /status/.test(puzzles.error.message)))
}

export const NOTES_MIGRATION = '0013_coach_notes.sql'

/** True when the database lacks 0013's column for the coach's own notes on a position. */
export async function notesMigrationMissing(): Promise<boolean> {
  const { error } = await supabase.from('puzzles').select('coach_notes').limit(1)
  return Boolean(error && /coach_notes/.test(error.message))
}

export async function listStudentPlaces(): Promise<StudentPlace[]> {
  const { data, error } = await supabase.from('student_places').select('*')
  if (error) throw error
  // numeric arrives as a number from PostgREST, but be sure.
  return (data as StudentPlace[]).map((p) => ({
    ...p,
    hourly_rate: p.hourly_rate == null ? null : Number(p.hourly_rate),
    extra_codes: Array.isArray(p.extra_codes) ? p.extra_codes : [],
  }))
}

export async function saveStudentPlace(studentId: string, patch: PlacePatch) {
  const { error } = await supabase
    .from('student_places')
    .upsert({ student_id: studentId, ...patch, updated_at: new Date().toISOString() }, { onConflict: 'student_id' })
  if (error) throw error
}

// ---------------------------------------------------------------------------
// places of their own: codes that aren't a student's (0015)
// ---------------------------------------------------------------------------

export const VENUES_MIGRATION = '0015_venues.sql'

/** What's saved for a place: the whole row but who owns it and when it was made (the database fills those). */
export type VenueInput = Pick<Venue, 'id' | 'name' | 'address' | 'door_code' | 'bathroom_code' | 'bathroom_note' | 'extra_codes' | 'notes'>

/** True when the database lacks venues (0015 not run yet). */
export async function venuesTableMissing(): Promise<boolean> {
  const { error } = await supabase.from('venues').select('id').limit(1)
  return Boolean(error && (error.code === 'PGRST205' || error.code === '42P01' || /does not exist|schema cache|could not find the table/i.test(error.message)))
}

export async function listVenues(): Promise<Venue[]> {
  const { data, error } = await supabase.from('venues').select('*').order('name')
  if (error) throw error
  return (data as Venue[]).map((v) => ({ ...v, extra_codes: Array.isArray(v.extra_codes) ? v.extra_codes : [] }))
}

/** A change to a place that's already saved: only the fields that changed. */
export type VenuePatch = Partial<Omit<VenueInput, 'id'>>

/** Adds a new place, by the id made on the device (so changes queued offline after it land on the same row). */
export async function saveVenue(input: VenueInput) {
  const { data, error } = await supabase
    .from('venues')
    .upsert({ ...input, updated_at: new Date().toISOString() }, { onConflict: 'id' })
    .select('id')
  if (error) throw error
  if (!data || data.length === 0) throw new Error('The server didn’t take the change: sign out and back in, then try again.')
}

/**
 * Changes a saved place, sending only what was changed: a device that was
 * offline with an older copy can't put back a code changed elsewhere, and a
 * place deleted on another device isn't brought back.
 */
export async function updateVenue(id: string, patch: VenuePatch) {
  const { data, error } = await supabase
    .from('venues')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('id')
  if (error) throw error
  if (!data || data.length === 0) throw new Error('This place was deleted on another device, so the change wasn’t kept.')
}

export async function deleteVenue(id: string) {
  const { error } = await supabase.from('venues').delete().eq('id', id)
  if (error) throw error
}

// ---------------------------------------------------------------------------
// paid lessons
// ---------------------------------------------------------------------------

export const PAYMENTS_MIGRATION = '0011_lesson_payments.sql'

/** True when the database lacks lesson_payments (0011 not run yet). */
export async function paymentsTableMissing(): Promise<boolean> {
  const { error } = await supabase.from('lesson_payments').select('id').limit(1)
  return Boolean(error && (error.code === 'PGRST205' || error.code === '42P01' || /does not exist|schema cache|could not find the table/i.test(error.message)))
}

/** paid_on is the coach's own date when they tap (left to the database it would be UTC's, a day ahead in the evening). */
export type PaymentInput = Pick<LessonPayment, 'student_id' | 'lesson_key' | 'lesson_date' | 'amount'> & { paid_on?: string }

export async function listPayments(): Promise<LessonPayment[]> {
  // Every paid mark is needed: a mark missing would show its lesson as owed.
  const all = await allRows<LessonPayment>('lesson_payments', 'id')
  return all.map((p) => ({ ...p, amount: p.amount == null ? null : Number(p.amount) }))
}

export async function markPaid(input: PaymentInput) {
  const { error } = await supabase.from('lesson_payments').upsert(input, { onConflict: 'user_id,lesson_key' })
  if (error) throw error
}

export async function markUnpaid(lessonKey: string, row?: { id: string; student_id?: string; at?: string }) {
  // The tick's own row: the same row wherever another device's change moved it. Gone already: the
  // lesson's tick for the same student made before the tap (another device took this one away and
  // ticked it again), if any.
  if (row) {
    const { data, error } = await supabase.from('lesson_payments').delete().eq('id', row.id).select('id')
    if (error) throw error
    if ((data && data.length) || !row.at || !row.student_id) return
    const { error: e2 } = await supabase
      .from('lesson_payments')
      .delete()
      .eq('lesson_key', lessonKey)
      .eq('student_id', row.student_id)
      .lte('created_at', row.at)
    if (e2) throw e2
    return
  }
  const { data, error } = await supabase.from('lesson_payments').delete().eq('lesson_key', lessonKey).select('id')
  if (error) throw error
  if (data && data.length) return
  // Not there: its regular lesson may have changed on another device, and the tick moved with it.
  const m = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):(\d{4}-\d{2}-\d{2})$/.exec(lessonKey)
  if (!m) return
  const at = await followLesson(m[1], m[2])
  if (at.slot === m[1] && at.date === m[2]) return
  const { error: e2 } = await supabase.from('lesson_payments').delete().eq('lesson_key', `${at.slot}:${at.date}`)
  if (e2) throw e2
}
