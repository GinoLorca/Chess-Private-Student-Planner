import fixtures from './fixtures.json'
import { sortLibrary, TEACH_COLOR, TEACH_NAME, type PaymentInput, type ChangeInput, type PlacePatch, type ReminderInput, type ReminderPatch, type SlotInput, type VenueInput, type VenuePatch, type LessonBundle, type LessonPlanPatch, type LibraryEntry, type PuzzleLocation, type PuzzlePatch, type SettingsPatch, type UscfEvent, type UscfHistory, type UscfRating } from '../api'
import { rankByUse } from '../rank'
import type {
  CustomPieceSet,
  FolderKind,
  LessonHistory,
  LessonPlan,
  LessonSection,
  LessonTemplate,
  NewLessonInit,
  Note,
  PieceImages,
  Puzzle,
  Reminder,
  ScheduleChange,
  ScheduleSlot,
  Student,
  StudentPlace,
  LessonPayment,
  UserSettings,
  Venue,
} from '../../types/domain'
import { roomFor } from '../live/room'
import { GROUP } from '../live/session'
import type { LessonZoom } from '../live/zoom'
import { addDays, reminderFor, todayIso, weekStart } from '../schedule'
import { applyReshape, type ReshapeVars } from '../reshape'

/**
 * In-memory stand-in for the Supabase API, seeded with the real imported
 * lessons. Lets the app run with VITE_DEMO=1 and no backend — for trying it
 * out, for screenshots, and for the automated checks that run on every phase.
 * Edits persist in localStorage so a demo session behaves like the real thing.
 */
interface Store {
  students: Student[]
  plans: LessonPlan[]
  sections: LessonSection[]
  puzzles: Puzzle[]
  notes: Note[]
  settings: UserSettings | null
  pieceSets?: CustomPieceSet[]
  templates?: LessonTemplate[]
  slots?: ScheduleSlot[]
  changes?: ScheduleChange[]
  reminders?: Reminder[]
  places?: StudentPlace[]
  payments?: LessonPayment[]
  /** Places with codes that aren't a student's (0015); a demo saved before them has none. */
  venues?: Venue[]
}

const KEY = 'lesson-planner-demo-store-v1'
const now = () => new Date().toISOString()
const uid = (p: string) => `${p}_${Math.random().toString(36).slice(2, 10)}`

function seed(): Store {
  const created = now()
  return {
    students: [
      ...fixtures.students.map((s, i) => ({ ...s, user_id: 'demo', sort_order: i, created_at: created })),
      // Teach: one folder with a lesson in it, the way it looks once a position has been sent there.
      { id: 'teach_main', user_id: 'demo', name: TEACH_NAME, color: TEACH_COLOR, kind: 'teach' as const, sort_order: 100, created_at: created },
    ],
    plans: [
      ...fixtures.plans.map((p) => ({ ...p, status: 'taught' as const, created_at: created, updated_at: created })),
      { id: 'teach_lp1', student_id: 'teach_main', number: 1, title: 'Back-rank mates', theme: '', agenda: [], status: 'planned' as const, created_at: created, updated_at: created },
    ],
    sections: [...fixtures.sections, { id: 'teach_lp1_s0', lesson_plan_id: 'teach_lp1', title: 'Back rank', sort_order: 0 }],
    puzzles: [
      ...fixtures.puzzles.map((p) => ({ ...p, side_to_move: p.side_to_move as 'w' | 'b' })),
      {
        id: 'teach_lp1_s0_p0',
        section_id: 'teach_lp1_s0',
        sort_order: 0,
        label: 'Rd8#',
        starting_fen: '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1',
        side_to_move: 'w' as const,
        arrows: [],
        highlights: [],
        quiz_prompt: "White to move. Black's king is boxed in by its own pawns: how does White finish?",
        summary: "Rd8# is mate: the f7, g7 and h7 pawns take the black king's escape squares, and nothing can come back to block or capture on the back rank.",
        solution: [{ san: 'Rd8#', fen: '3R2k1/5ppp/8/8/8/8/5PPP/6K1 b - - 1 1' }],
        reference_url: null,
        reference_label: null,
        status: 'planned' as const,
      },
    ],
    notes: [
      {
        id: 'note_1',
        student_id: 'stu_jojo',
        folder_kind: 'student_notes',
        title: 'Openings to revisit',
        body: 'Caro-Kann Advance: keep an eye on the light-squared bishop.',
        amount: null,
        created_at: created,
        updated_at: created,
      },
      {
        id: 'note_2',
        student_id: 'stu_jojo',
        folder_kind: 'invoices',
        title: 'September block (4 lessons)',
        body: 'Paid.',
        amount: 240,
        created_at: created,
        updated_at: created,
      },
    ],
    settings: null,
  }
}

// Initialised on first use, not at import, so a production build (no demo
// flag) can drop this whole module and its fixtures from the bundle.
let store: Store = null as unknown as Store
function db(): Store {
  if (store) return store
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return (store = JSON.parse(raw) as Store)
  } catch {
    // fall through to a fresh seed
  }
  return (store = seed())
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(db()))
  } catch {
    // demo mode keeps working in memory
  }
}

const delay = () => new Promise<void>((r) => setTimeout(r, 40))
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/**
 * A slow connection on demand, for trying how the app behaves on a real
 * network: localStorage 'demo-latency' (ms per round trip). A save lands on
 * the "server" partway through, at a slightly random moment, so two quick
 * saves can arrive out of order the way real requests can.
 */
function latency(): number {
  try {
    return Number(localStorage.getItem('demo-latency')) || 0
  } catch {
    return 0
  }
}

// students --------------------------------------------------------------------

export async function listStudents(): Promise<Student[]> {
  await delay()
  return [...db().students].sort((a, b) => a.sort_order - b.sort_order)
}

export async function createStudent(name: string, color: string): Promise<Student> {
  const student: Student = {
    id: uid('stu'),
    user_id: 'demo',
    name,
    color,
    sort_order: db().students.length,
    created_at: now(),
  }
  db().students.push(student)
  save()
  return student
}

export { STUDENT_MIGRATION_COLUMNS } from '../api'
export { TEACH_COLOR, TEACH_MIGRATION, TEACH_NAME } from '../api'

export async function missingStudentColumns(): Promise<string[]> {
  return []
}

export async function teachMigrationMissing(): Promise<boolean> {
  return false
}

export async function createTeachFolder(name: string, color: string = TEACH_COLOR): Promise<Student> {
  const folder: Student = { id: uid('stu'), user_id: 'demo', name, color, kind: 'teach', sort_order: db().students.length, created_at: now() }
  db().students.push(folder)
  save()
  return folder
}

export async function ensureTeachFolder(): Promise<Student> {
  return db().students.find((s) => s.kind === 'teach') ?? createTeachFolder(TEACH_NAME)
}

/** Stand-in ratings for the demo's members, so the folders show something without the network. */
const DEMO_RATINGS: Record<string, Omit<UscfRating, 'id' | 'fetchedAt'>> = {
  '32473012': { name: 'JOSEPH LIU', regular: 1436, quick: 1390, blitz: 1402, expires: '2027-06-30' },
  '32653994': { name: 'PARKER DOWNING', regular: 812, quick: 790, blitz: null, expires: '2027-03-31' },
}

const DEMO_EVENTS: Record<string, UscfEvent[]> = {
  '32473012': [
    { date: '2026-06-14', eventId: '202606141234', name: '2026 SUMMER SCHOLASTIC OPEN', section: '3: U1500', points: 3.5, games: 4, before: 1405, after: 1436 },
    { date: '2026-03-02', eventId: '202603021111', name: 'MARSHALL SUNDAY G/45', section: '1: OPEN', points: 2, games: 4, before: 1362, after: 1405 },
    { date: '2025-12-07', eventId: '202512071234', name: 'NYC SCHOLASTIC CHAMPIONSHIP', section: '2: K-6 U1400', points: 4, games: 5, before: 1290, after: 1362 },
  ],
  '32653994': [
    { date: '2026-05-17', eventId: '202605171234', name: 'CHELSEA CHESSMATES SPRING OPEN', section: '4: U900', points: 3, games: 4, before: 760, after: 812 },
    { date: '2026-02-08', eventId: '202602081234', name: 'PS 11 WINTER RATED', section: '2: U1000', points: 1.5, games: 4, before: null, after: 760 },
  ],
}

export async function getUscfHistory(id: string): Promise<UscfHistory> {
  const rating = await getUscfRating(id)
  return { ...rating, events: DEMO_EVENTS[id] ?? [] }
}

export async function getUscfRating(id: string): Promise<UscfRating> {
  await delay()
  const known = DEMO_RATINGS[id]
  if (!known) throw new Error('No member with that ID on the USCF page')
  return { id, ...known, fetchedAt: now() }
}

export async function updateStudent(id: string, patch: Partial<Pick<Student, 'name' | 'color' | 'logo' | 'uscf_id' | 'sort_order'>>) {
  db().students = db().students.map((s) => (s.id === id ? { ...s, ...patch } : s))
  save()
}

export async function deleteStudent(id: string) {
  const planIds = new Set(db().plans.filter((p) => p.student_id === id).map((p) => p.id))
  const sectionIds = new Set(db().sections.filter((s) => planIds.has(s.lesson_plan_id)).map((s) => s.id))
  db().students = db().students.filter((s) => s.id !== id)
  db().plans = db().plans.filter((p) => !planIds.has(p.id))
  db().sections = db().sections.filter((s) => !sectionIds.has(s.id))
  db().puzzles = db().puzzles.filter((p) => !sectionIds.has(p.section_id))
  db().notes = db().notes.filter((n) => n.student_id !== id)
  // The database cascades a student's schedule away with them; so does the demo.
  const store = db()
  if (store.slots) {
    store.slots = store.slots.filter((s) => s.student_id !== id)
    store.changes = (store.changes ?? []).filter((c) => c.student_id !== id)
    store.reminders = (store.reminders ?? []).filter((r) => r.student_id !== id)
    store.places = (store.places ?? []).filter((p) => p.student_id !== id)
  }
  // Their paid marks go too (the database cascades them).
  if (store.payments) store.payments = store.payments.filter((p) => p.student_id !== id)
  save()
}

export async function getFolderCounts(studentId: string): Promise<Record<FolderKind, number>> {
  await delay()
  const count = (kind: Note['folder_kind']) =>
    db().notes.filter((n) => n.student_id === studentId && n.folder_kind === kind).length
  return {
    lesson_plan: db().plans.filter((p) => p.student_id === studentId).length,
    misc: count('misc'),
    game_review: count('game_review'),
    invoices: count('invoices'),
    student_notes: count('student_notes'),
  }
}

// lesson plans ------------------------------------------------------------------

export async function listLessonPlans(studentId: string): Promise<LessonPlan[]> {
  await delay()
  return db().plans.filter((p) => p.student_id === studentId).sort((a, b) => b.number - a.number)
}

export async function getLessonPlan(id: string): Promise<LessonPlan> {
  const plan = db().plans.find((p) => p.id === id)
  if (!plan) throw new Error('Lesson plan not found')
  return plan
}

export async function createLessonPlan(studentId: string, init: NewLessonInit = {}): Promise<LessonPlan> {
  const numbers = db().plans.filter((p) => p.student_id === studentId).map((p) => p.number)
  const plan: LessonPlan = {
    id: uid('lp'),
    student_id: studentId,
    number: numbers.length ? Math.max(...numbers) + 1 : 1,
    title: init.title ?? '',
    theme: init.theme ?? '',
    agenda: init.agenda ?? [],
    status: 'planned',
    taught_on: null,
    created_at: now(),
    updated_at: now(),
  }
  db().plans.push(plan)
  ;(init.sections ?? []).forEach((title, i) =>
    db().sections.push({ id: uid('sec'), lesson_plan_id: plan.id, title, sort_order: i }),
  )
  save()
  return plan
}

export async function createLessonFromPositions(studentId: string, positions: PuzzlePatch[]): Promise<LessonPlan> {
  const plan = await createLessonPlan(studentId, { sections: ['Positions'] })
  const section = db().sections.find((s) => s.lesson_plan_id === plan.id)!
  for (const p of positions) await createPuzzle(section.id, p)
  return plan
}

export async function duplicateLessonPlan(planId: string, studentId?: string): Promise<LessonPlan> {
  const source = await getLessonBundle(planId)
  const plan = await createLessonPlan(studentId ?? source.plan.student_id, {
    title: source.plan.title,
    theme: source.plan.theme,
    agenda: source.plan.agenda,
  })
  for (const section of source.sections) {
    const copy: LessonSection = { id: uid('sec'), lesson_plan_id: plan.id, title: section.title, sort_order: section.sort_order }
    db().sections.push(copy)
    for (const puzzle of source.puzzlesBySection[section.id] ?? []) {
      db().puzzles.push({ ...puzzle, id: uid('pz'), section_id: copy.id, status: 'planned' })
    }
  }
  save()
  return plan
}

export async function updateLessonPlan(id: string, patch: LessonPlanPatch) {
  db().plans = db().plans.map((p) => (p.id === id ? { ...p, ...patch, updated_at: now() } : p))
  save()
}

export async function getLessonHistory(): Promise<LessonHistory> {
  return {
    sections: rankByUse(db().sections.map((s) => s.title)),
    themes: rankByUse(db().plans.map((p) => p.theme ?? '')),
    agenda: rankByUse(db().plans.flatMap((p) => p.agenda)),
  }
}

export async function listLessonTemplates(): Promise<LessonTemplate[]> {
  return [...(db().templates ?? [])]
}

export async function createLessonTemplate(
  template: Pick<LessonTemplate, 'name' | 'theme' | 'sections' | 'agenda'>,
): Promise<LessonTemplate> {
  const created: LessonTemplate = { id: uid('tpl'), user_id: 'demo', created_at: now(), ...template }
  db().templates = [...(db().templates ?? []), created]
  save()
  return created
}

export async function deleteLessonTemplate(id: string) {
  db().templates = (db().templates ?? []).filter((t) => t.id !== id)
  save()
}

export async function deleteLessonPlan(id: string) {
  const sectionIds = new Set(db().sections.filter((s) => s.lesson_plan_id === id).map((s) => s.id))
  db().plans = db().plans.filter((p) => p.id !== id)
  db().sections = db().sections.filter((s) => !sectionIds.has(s.id))
  db().puzzles = db().puzzles.filter((p) => !sectionIds.has(p.section_id))
  save()
}

// sections ----------------------------------------------------------------------

export async function listSections(lessonPlanId: string): Promise<LessonSection[]> {
  return db().sections.filter((s) => s.lesson_plan_id === lessonPlanId).sort((a, b) => a.sort_order - b.sort_order)
}

export async function createSection(lessonPlanId: string, title: string): Promise<LessonSection> {
  const existing = await listSections(lessonPlanId)
  const section: LessonSection = { id: uid('sec'), lesson_plan_id: lessonPlanId, title, sort_order: existing.length }
  db().sections.push(section)
  save()
  return section
}

export async function updateSection(id: string, patch: Partial<Pick<LessonSection, 'title' | 'sort_order'>>) {
  db().sections = db().sections.map((s) => (s.id === id ? { ...s, ...patch } : s))
  save()
}

export async function deleteSection(id: string) {
  db().sections = db().sections.filter((s) => s.id !== id)
  db().puzzles = db().puzzles.filter((p) => p.section_id !== id)
  save()
}

// puzzles -----------------------------------------------------------------------

export async function listAllPuzzleIds(lessonPlanId: string): Promise<string[]> {
  const sectionIds = new Set((await listSections(lessonPlanId)).map((s) => s.id))
  return db().puzzles.filter((p) => sectionIds.has(p.section_id)).map((p) => p.id)
}

export async function locatePuzzle(puzzleId: string): Promise<PuzzleLocation | null> {
  const puzzle = db().puzzles.find((p) => p.id === puzzleId)
  const section = puzzle && db().sections.find((s) => s.id === puzzle.section_id)
  const plan = section && db().plans.find((p) => p.id === section.lesson_plan_id)
  return plan ? { studentId: plan.student_id, lessonPlanId: plan.id } : null
}

export async function listLibrary(): Promise<LibraryEntry[]> {
  await delay()
  const entries: LibraryEntry[] = []
  for (const puzzle of db().puzzles) {
    const section = db().sections.find((s) => s.id === puzzle.section_id)
    const plan = section && db().plans.find((p) => p.id === section.lesson_plan_id)
    const student = plan && db().students.find((s) => s.id === plan.student_id)
    if (!section || !plan || !student) continue
    entries.push({
      puzzle,
      studentId: student.id,
      studentName: student.name,
      studentColor: student.color,
      lessonPlanId: plan.id,
      lessonNumber: plan.number,
      lessonTitle: plan.title,
      sectionTitle: section.title,
      sectionOrder: section.sort_order,
    })
  }
  return sortLibrary(entries)
}

export async function getLessonBundle(lessonPlanId: string): Promise<LessonBundle> {
  await delay()
  await wait(latency() / 2)
  const plan = await getLessonPlan(lessonPlanId)
  const sections = await listSections(lessonPlanId)
  const puzzlesBySection: Record<string, Puzzle[]> = {}
  for (const s of sections) puzzlesBySection[s.id] = await listPuzzles(s.id)
  await wait(latency() / 2)
  return { plan, sections, puzzlesBySection }
}

export async function listPuzzles(sectionId: string): Promise<Puzzle[]> {
  return db().puzzles.filter((p) => p.section_id === sectionId).sort((a, b) => a.sort_order - b.sort_order)
}

export async function getPuzzle(id: string): Promise<Puzzle> {
  await delay()
  await wait(latency() / 2)
  const puzzle = db().puzzles.find((p) => p.id === id)
  if (!puzzle) throw new Error('Puzzle not found')
  await wait(latency() / 2)
  return puzzle
}

export async function createPuzzle(sectionId: string, initial: PuzzlePatch = {}): Promise<Puzzle> {
  const existing = await listPuzzles(sectionId)
  const puzzle: Puzzle = {
    id: uid('pz'),
    section_id: sectionId,
    sort_order: existing.length,
    label: `#${existing.length + 1}`,
    starting_fen: 'start',
    side_to_move: 'w',
    arrows: [],
    highlights: [],
    quiz_prompt: '',
    summary: '',
    solution: [],
    reference_url: null,
    reference_label: null,
    ...initial,
  }
  db().puzzles.push(puzzle)
  save()
  return puzzle
}

export async function updatePuzzle(id: string, patch: PuzzlePatch) {
  const lag = latency()
  if (lag) await wait(lag * (0.2 + Math.random() * 0.6))
  db().puzzles = db().puzzles.map((p) => (p.id === id ? { ...p, ...patch } : p))
  save()
  if (lag) await wait(lag / 2)
}

export async function deletePuzzle(id: string) {
  db().puzzles = db().puzzles.filter((p) => p.id !== id)
  save()
}

// notes -------------------------------------------------------------------------

export async function listNotes(studentId: string, folderKind: Note['folder_kind']): Promise<Note[]> {
  await delay()
  return db().notes
    .filter((n) => n.student_id === studentId && n.folder_kind === folderKind)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
}

export async function createNote(studentId: string, folderKind: Note['folder_kind']): Promise<Note> {
  const note: Note = {
    id: uid('note'),
    student_id: studentId,
    folder_kind: folderKind,
    title: 'Untitled',
    body: '',
    amount: null,
    created_at: now(),
    updated_at: now(),
  }
  db().notes.push(note)
  save()
  return note
}

export async function updateNote(id: string, patch: Partial<Pick<Note, 'title' | 'body' | 'amount'>>) {
  db().notes = db().notes.map((n) => (n.id === id ? { ...n, ...patch, updated_at: now() } : n))
  save()
}

export async function deleteNote(id: string) {
  db().notes = db().notes.filter((n) => n.id !== id)
  save()
}

// settings ----------------------------------------------------------------------

export async function getUserSettings(): Promise<UserSettings | null> {
  return db().settings
}

export async function updateUserSettings(patch: SettingsPatch) {
  db().settings = { user_id: 'demo', piece_set: 'classic', ...db().settings, ...patch, updated_at: now() }
  save()
}

/** What the database answers a child's page (0017_zoom_link.sql). */
export async function lessonZoom(room: string): Promise<LessonZoom | null> {
  const link = db().settings?.zoom_link
  if (!link) return null
  for (const id of [GROUP.id, ...db().students.map((s) => s.id)]) if ((await roomFor('demo', id)) === room) return { link, group: id === GROUP.id }
  return null
}

// custom piece sets ---------------------------------------------------------------

export async function listCustomPieceSets(): Promise<CustomPieceSet[]> {
  return db().pieceSets ?? []
}

export async function createCustomPieceSet(name: string, images: PieceImages): Promise<CustomPieceSet> {
  const set: CustomPieceSet = { id: uid('set'), user_id: 'demo', name, images, created_at: now() }
  db().pieceSets = [...(db().pieceSets ?? []), set]
  save()
  return set
}

export async function deleteCustomPieceSet(id: string) {
  db().pieceSets = (db().pieceSets ?? []).filter((s) => s.id !== id)
  save()
}

// Shared with the real API; the data layer expects the same surface from both.
export { sortLibrary }

// schedule ----------------------------------------------------------------------

/**
 * A believable week for the demo: Jojo on Tuesdays, Parker on Thursdays, and
 * this week Parker's lesson moved to Tuesday, so Tuesday holds two.
 */
function seedSchedule(store: Store) {
  if (store.slots) return
  const mon = weekStart(todayIso())
  // The regular week was set up six weeks ago, so the ledger and the Owed card have weeks to look back on.
  const created = new Date(`${addDays(mon, -42)}T09:00:00`).toISOString()
  store.slots = [
    { id: 'slot_jojo', user_id: 'demo', student_id: 'stu_jojo', weekday: 2, start_time: '16:00', duration_min: 60, created_at: created },
    { id: 'slot_parker', user_id: 'demo', student_id: 'stu_parker', weekday: 4, start_time: '16:30', duration_min: 60, created_at: created },
    { id: 'slot_aria', user_id: 'demo', student_id: 'stu_aria', weekday: 1, start_time: '15:45', duration_min: 45, created_at: created },
  ]
  const moved: ScheduleChange = {
    id: 'chg_parker',
    user_id: 'demo',
    slot_id: 'slot_parker',
    student_id: 'stu_parker',
    kind: 'moved',
    original_date: addDays(mon, 3),
    new_date: addDays(mon, 1),
    new_time: '17:30',
    duration_min: null,
    note: 'School trip on Thursday',
    created_at: created,
  }
  store.changes = [moved]
  store.reminders = [
    { id: 'rem_parker', user_id: 'demo', change_id: moved.id, done: false, shared_at: null, created_at: created, ...reminderFor(moved, 'Parker Downing', store.slots[1]) },
  ]
  // Paid marks for most past lessons, with a few left unpaid (Jojo two weeks running, Parker last
  // week), so the Owed card shows what it's for; Aria has no rate yet.
  if (!store.payments) {
    const paid = (slot: string, student: string, date: string, amount: number): LessonPayment => ({
      id: `pay_${slot}_${date}`,
      user_id: 'demo',
      student_id: student,
      lesson_key: `${slot}:${date}`,
      lesson_date: date,
      amount,
      paid_on: date,
      created_at: created,
    })
    store.payments = [
      ...[6, 5, 4, 3].map((k) => paid('slot_jojo', 'stu_jojo', addDays(mon, 1 - 7 * k), 60)),
      ...[6, 5, 4, 3, 2].map((k) => paid('slot_parker', 'stu_parker', addDays(mon, 3 - 7 * k), 45)),
    ]
  }
  store.places = [
    {
      student_id: 'stu_jojo',
      user_id: 'demo',
      address: '245 E 63rd St, New York, NY',
      door_code: '4417#',
      bathroom_code: '',
      bathroom_note: '',
      notes: 'Doorman building; ask for the Liu family.',
      hourly_rate: 60,
      updated_at: created,
    },
    {
      student_id: 'stu_parker',
      user_id: 'demo',
      address: 'Chelsea Chessmates, 180 8th Ave, New York, NY',
      door_code: '2580',
      bathroom_code: '1357',
      bathroom_note: "McDonald's next door",
      extra_codes: [{ label: 'Chick-fil-A bathroom', code: '19-18-07' }],
      notes: '',
      hourly_rate: 45,
      updated_at: created,
    },
  ]
  save()
}
function sched() {
  const store = db()
  seedSchedule(store)
  return store as Store & Required<Pick<Store, 'slots' | 'changes' | 'reminders' | 'places'>>
}

export { SCHEDULE_MIGRATION, SCHEDULE_TABLES } from '../api'

export async function missingScheduleTables(): Promise<string[]> {
  return []
}

export { RATE_MIGRATION, CODES_MIGRATION, NOTES_MIGRATION } from '../api'

export async function rateColumnMissing(): Promise<boolean> {
  return false
}

export async function codesMigrationMissing(): Promise<boolean> {
  return false
}

export async function notesMigrationMissing(): Promise<boolean> {
  return false
}

export async function listScheduleSlots(): Promise<ScheduleSlot[]> {
  await delay()
  return [...sched().slots].sort((a, b) => a.weekday - b.weekday || a.start_time.localeCompare(b.start_time))
}

export async function createScheduleSlot(input: SlotInput): Promise<ScheduleSlot> {
  const store = sched()
  // Sent again with the same id made on the device: the one already there is it.
  const there = input.id ? store.slots.find((s) => s.id === input.id) : undefined
  if (there) return there
  const slot: ScheduleSlot = { user_id: 'demo', ...input, id: input.id ?? uid('slot'), created_at: input.created_at ?? now() }
  store.slots.push(slot)
  save()
  return slot
}

export { SLOT_DATES_MIGRATION } from '../api'

export async function slotDatesMissing(): Promise<boolean> {
  return false
}

/** As the database's reshape_schedule_slot (0016): lib/reshape is the same rule, written for the device. */
export async function reshapeScheduleSlot(v: ReshapeVars): Promise<void> {
  const store = sched()
  const out = applyReshape({ slots: store.slots, changes: store.changes, payments: store.payments ?? [] }, v)
  // A change that goes takes its reminders with it, as the database's cascade does.
  const kept = new Set(out.changes.map((c) => c.id))
  store.reminders = store.reminders.filter((r) => !r.change_id || kept.has(r.change_id))
  store.slots = out.slots
  store.changes = out.changes
  store.payments = out.payments
  save()
}

export async function updateScheduleSlot(id: string, patch: Partial<SlotInput>) {
  const store = sched()
  store.slots = store.slots.map((s) => (s.id === id ? { ...s, ...patch } : s))
  save()
}

export async function deleteScheduleSlot(id: string) {
  const store = sched()
  const gone = new Set(store.changes.filter((c) => c.slot_id === id).map((c) => c.id))
  store.slots = store.slots.filter((s) => s.id !== id)
  store.changes = store.changes.filter((c) => !gone.has(c.id))
  store.reminders = store.reminders.filter((r) => !r.change_id || !gone.has(r.change_id))
  save()
}

export async function listScheduleChanges(): Promise<ScheduleChange[]> {
  await delay()
  return [...sched().changes]
}

export async function saveScheduleChange(input: ChangeInput, id?: string, newId?: string): Promise<ScheduleChange> {
  const store = sched()
  const existing = id
    ? store.changes.find((c) => c.id === id)
    : input.slot_id
      ? store.changes.find((c) => c.slot_id === input.slot_id && c.original_date === input.original_date)
      : newId
        ? store.changes.find((c) => c.id === newId)
        : undefined
  if (existing) {
    const next = { ...existing, ...input }
    store.changes = store.changes.map((c) => (c.id === existing.id ? next : c))
    save()
    return next
  }
  const change: ScheduleChange = { id: newId ?? uid('chg'), user_id: 'demo', created_at: now(), ...input }
  store.changes.push(change)
  save()
  return change
}

/** As the real one: where a lesson's change is now (one sent late follows its regular lesson to the one that took over). */
export async function findScheduleChange(slotId: string, date: string): Promise<ScheduleChange | null> {
  const store = sched()
  let at = { slot: slotId, date }
  for (let hops = 0; hops <= 20; hops++) {
    const found = store.changes.find((c) => c.slot_id === at.slot && c.original_date === at.date)
    if (found) return found
    const s = store.slots.find((x) => x.id === at.slot)
    if (!s || !s.ends_on || at.date < s.ends_on || !s.next_slot_id) return null
    const n = store.slots.find((x) => x.id === s.next_slot_id)
    if (!n || n.student_id !== s.student_id) return null
    at = { slot: n.id, date: addDays(weekStart(at.date), (n.weekday + 6) % 7) }
  }
  return null
}

export async function deleteScheduleChange(id: string) {
  const store = sched()
  store.changes = store.changes.filter((c) => c.id !== id)
  store.reminders = store.reminders.filter((r) => r.change_id !== id)
  save()
}

export async function listReminders(): Promise<Reminder[]> {
  await delay()
  return [...sched().reminders].sort((a, b) => b.created_at.localeCompare(a.created_at))
}

export async function createReminder(input: ReminderInput): Promise<Reminder> {
  const reminder: Reminder = { id: uid('rem'), user_id: 'demo', done: false, shared_at: null, created_at: now(), ...input }
  sched().reminders.push(reminder)
  save()
  return reminder
}

export async function updateReminder(id: string, patch: ReminderPatch) {
  const store = sched()
  store.reminders = store.reminders.map((r) => (r.id === id ? { ...r, ...patch } : r))
  save()
}

export async function deleteReminder(id: string) {
  const store = sched()
  store.reminders = store.reminders.filter((r) => r.id !== id)
  save()
}

export async function listStudentPlaces(): Promise<StudentPlace[]> {
  await delay()
  return [...sched().places]
}

export async function saveStudentPlace(studentId: string, patch: PlacePatch) {
  const store = sched()
  const blank = { address: '', door_code: '', bathroom_code: '', bathroom_note: '', notes: '', hourly_rate: null, extra_codes: [] }
  const prev = store.places.find((p) => p.student_id === studentId)
  const next: StudentPlace = { ...blank, ...prev, ...patch, student_id: studentId, user_id: 'demo', updated_at: now() }
  store.places = [...store.places.filter((p) => p.student_id !== studentId), next]
  save()
}

// places of their own (0015) ---------------------------------------------------

export { VENUES_MIGRATION } from '../api'

/** Two places to start from, added once (a demo saved before places existed gets them too). */
function venuesStore(): Venue[] {
  const store = db()
  if (!store.venues) {
    const at = now()
    const blank = { user_id: 'demo', address: '', door_code: '', bathroom_code: '', bathroom_note: '', extra_codes: [], notes: '', created_at: at, updated_at: at }
    store.venues = [
      { ...blank, id: 'venue_chickfila', name: 'Chick-fil-A, 8th Ave', address: '855 8th Ave, New York, NY', bathroom_code: '19-18-07', bathroom_note: 'At the back, past the counter' },
      { ...blank, id: 'venue_ps11', name: 'PS 11 front office', door_code: '1942#', extra_codes: [{ label: 'Staff bathroom', code: '0807' }], notes: 'Sign in at the desk first.' },
    ]
    save()
  }
  return store.venues
}

export async function venuesTableMissing(): Promise<boolean> {
  return false
}

export async function listVenues(): Promise<Venue[]> {
  await delay()
  return [...venuesStore()].sort((a, b) => a.name.localeCompare(b.name))
}

export async function saveVenue(input: VenueInput) {
  const list = venuesStore()
  const prev = list.find((v) => v.id === input.id)
  const at = now()
  const next: Venue = { user_id: 'demo', created_at: at, ...prev, ...input, updated_at: at }
  db().venues = [...list.filter((v) => v.id !== input.id), next]
  save()
}

export async function updateVenue(id: string, patch: VenuePatch) {
  const list = venuesStore()
  const prev = list.find((v) => v.id === id)
  if (!prev) throw new Error('This place was deleted on another device, so the change wasn’t kept.')
  db().venues = list.map((v) => (v.id === id ? { ...v, ...patch, updated_at: now() } : v))
  save()
}

export async function deleteVenue(id: string) {
  db().venues = venuesStore().filter((v) => v.id !== id)
  save()
}

// paid lessons ------------------------------------------------------------------

export { PAYMENTS_MIGRATION } from '../api'

export async function paymentsTableMissing(): Promise<boolean> {
  return false
}

export async function listPayments(): Promise<LessonPayment[]> {
  await delay()
  return [...(db().payments ?? [])]
}

export async function markPaid(input: PaymentInput) {
  const store = db()
  const rest = (store.payments ?? []).filter((p) => p.lesson_key !== input.lesson_key)
  store.payments = [...rest, { id: uid('pay'), user_id: 'demo', paid_on: now().slice(0, 10), created_at: now(), ...input }]
  save()
}

export async function markUnpaid(lessonKey: string, row?: { id: string; student_id?: string; at?: string }) {
  const store = db()
  const list = store.payments ?? []
  const own = row ? list.some((p) => p.id === row.id) : false
  store.payments = list.filter((p) =>
    !row
      ? p.lesson_key !== lessonKey
      : own
        ? p.id !== row.id
        : !(row.at && row.student_id && p.lesson_key === lessonKey && p.student_id === row.student_id && p.created_at <= row.at),
  )
  save()
}
