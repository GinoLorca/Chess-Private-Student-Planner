export type FolderKind = 'misc' | 'game_review' | 'invoices' | 'lesson_plan' | 'student_notes'

export const FOLDER_KINDS: { kind: FolderKind; label: string }[] = [
  { kind: 'lesson_plan', label: 'Lesson Plan' },
  { kind: 'invoices', label: 'Invoices' },
  { kind: 'game_review', label: 'Game Review' },
  { kind: 'student_notes', label: 'Student Notes' },
  { kind: 'misc', label: 'MISC' },
]

export interface Student {
  id: string
  user_id: string
  name: string
  color: string
  /** A school badge: a built-in /logos path or a small data URL. */
  logo?: string | null
  /** USCF member number; the live rating is looked up from it. */
  uscf_id?: string | null
  sort_order: number
  created_at: string
  /** 'teach': the Teach folder, lessons for anyone built from students' positions (migration 0014). */
  kind?: 'student' | 'teach'
}

export type LessonStatus = 'planned' | 'in_progress' | 'taught'

export const LESSON_STATUS: { value: LessonStatus; label: string }[] = [
  { value: 'planned', label: 'Planned' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'taught', label: 'Taught' },
]

export interface LessonPlan {
  id: string
  student_id: string
  number: number
  title: string
  agenda: string[]
  /** Multi-week theme block this lesson belongs to, e.g. "Endgames — October". */
  theme?: string
  status?: LessonStatus
  /** ISO date (yyyy-mm-dd) the lesson was marked taught. */
  taught_on?: string | null
  created_at: string
  updated_at: string
}

/** A saved lesson shape: what a new lesson starts from. */
export interface LessonTemplate {
  id: string
  user_id: string
  name: string
  theme: string
  sections: string[]
  agenda: string[]
  created_at: string
}

/** What a new lesson is created with — copied from last time, a template, or nothing. */
export interface NewLessonInit {
  title?: string
  theme?: string
  agenda?: string[]
  sections?: string[]
}

/** The coach's own recurring choices, most-used first, for tap-to-pick chips. */
export interface LessonHistory {
  sections: string[]
  themes: string[]
  agenda: string[]
}

export interface LessonSection {
  id: string
  lesson_plan_id: string
  title: string
  sort_order: number
}

/** What a mark the coach drew carries for the arrow colour profiles (lib/arrowProfiles); the app's own marks have neither. */
interface DrawnMeta {
  /** The profile that coloured it, or false for a pen key or Default. */
  auto?: 'sequential' | 'strategic' | false
  /** Draw order, across a position's arrows and highlights. */
  seq?: number
}

export interface BoardArrow extends DrawnMeta {
  startSquare: string
  endSquare: string
  color: string
}

export interface BoardHighlight extends DrawnMeta {
  square: string
  color: string
}

/** A move's symbol, as in Lichess Study: brilliant, good, interesting, dubious, a mistake, a blunder. */
export type MoveGlyph = '!!' | '!' | '!?' | '?!' | '?' | '??'

export interface SolutionMove {
  san: string
  fen: string
  comment?: string
  /** Drawn on the position after this move, shown when the answer is stepped there. */
  arrows?: BoardArrow[]
  highlights?: BoardHighlight[]
  glyph?: MoveGlyph
}

export type PuzzleSourceKind =
  | 'lichess_puzzle'
  | 'lichess_study'
  | 'lichess_game'
  | 'chesscom_game'
  | 'pgn'
  | 'fen'
  | 'screenshot'
  | 'manual'

export interface PuzzleSource {
  kind: PuzzleSourceKind
  url?: string
  id?: string
  /** For games: the ply the puzzle starts from. */
  ply?: number
  /** Lichess puzzle rating, when known. */
  rating?: number
}

export interface Puzzle {
  id: string
  section_id: string
  sort_order: number
  label: string
  starting_fen: string
  side_to_move: 'w' | 'b'
  arrows: BoardArrow[]
  highlights: BoardHighlight[]
  quiz_prompt: string
  summary: string
  solution: SolutionMove[]
  reference_url: string | null
  reference_label: string | null
  source?: PuzzleSource | null
  themes?: string[]
  /** Annotated and saved in the workbench. */
  done?: boolean
  /** Gone over with the student yet: the red, yellow or green dot (migration 0012). */
  status?: LessonStatus
  /** The coach's own notes from solving it by hand; never shown to the student (migration 0013). */
  coach_notes?: string
  /** De-Construct: its easier versions, the position itself being Advanced (migration 0014). */
  levels?: PuzzleLevels | null
}

/** The easier versions De-Construct makes of a position; the position itself is Advanced. */
export type LevelId = 'beginner' | 'intermediate'

/** One easier version: the same idea with fewer pieces, its own answer and wording. */
export interface PuzzleLevel {
  starting_fen: string
  side_to_move: 'w' | 'b'
  label: string
  quiz_prompt: string
  summary: string
  solution: SolutionMove[]
  arrows: BoardArrow[]
  highlights: BoardHighlight[]
  /** Suggested by the strip-down (checked: a deeper Stockfish look agreed), or set by the coach. */
  made?: { by: 'engine' | 'coach'; checked?: boolean }
}

export type PuzzleLevels = Partial<Record<LevelId, PuzzleLevel>>

export interface CustomBoard {
  light: string
  dark: string
}

export interface UserSettings {
  user_id: string
  /** A built-in id, or 'custom:<id>' for an imported set. */
  piece_set: string
  lichess_username?: string
  chesscom_username?: string
  board_theme?: string
  custom_board?: CustomBoard | null
  /** 'folder' or a Chess Arcade skin id. */
  skin?: string
  /** The link to join the coach's Zoom meeting (lib/zoomLink.ts). */
  zoom_link?: string | null
  updated_at: string
}

/** Twelve images keyed wK, wQ, wR, wB, wN, wP, bK, bQ, bR, bB, bN, bP — data URLs. */
export type PieceImages = Record<string, string>

export interface CustomPieceSet {
  id: string
  user_id: string
  name: string
  images: PieceImages
  created_at: string
}

export interface Note {
  id: string
  student_id: string
  folder_kind: Exclude<FolderKind, 'lesson_plan'>
  title: string
  body: string
  amount: number | null
  created_at: string
  updated_at: string
}

// ---------------------------------------------------------------------------
// schedule
// ---------------------------------------------------------------------------

/** A student's regular weekly lesson: every <weekday> at <start_time>. */
export interface ScheduleSlot {
  id: string
  user_id: string
  student_id: string
  /** 0 = Sunday … 6 = Saturday, as JavaScript's getDay(). */
  weekday: number
  /** Local wall-clock time, "HH:MM" (24-hour). */
  start_time: string
  duration_min: number
  created_at: string
  /**
   * Its first and last weeks (0016): its lesson on a day d is on when d >= starts_on and
   * d < ends_on (each a Monday, when set). Changing a regular lesson that has run ends it and
   * starts a new one, so past weeks keep it as it was. Missing before 0016, and on rows cached
   * before it: no limit.
   */
  starts_on?: string | null
  ends_on?: string | null
  /** The regular lesson that took over from this one when it ended (null when it was removed). */
  next_slot_id?: string | null
}

export type ScheduleChangeKind = 'cancelled' | 'moved' | 'extra'

/**
 * A change to one week only: a regular lesson cancelled or moved on a given
 * date, or a one-off extra lesson. The regular slot itself never changes.
 */
export interface ScheduleChange {
  id: string
  user_id: string
  /** The regular slot this changes; null for a one-off extra lesson. */
  slot_id: string | null
  student_id: string
  kind: ScheduleChangeKind
  /** The date the regular lesson would have been ("YYYY-MM-DD"); null for an extra. */
  original_date: string | null
  /** Where it happens instead (moved, extra). */
  new_date: string | null
  new_time: string | null
  duration_min: number | null
  note: string
  created_at: string
}

/** A to-do the app writes when the week changes, to hand on to Apple Reminders. */
export interface Reminder {
  id: string
  user_id: string
  student_id: string | null
  change_id: string | null
  title: string
  notes: string
  /** When it's due, as an ISO timestamp; null for no due date. */
  due_at: string | null
  done: boolean
  /** When it was last sent to Apple Reminders. */
  shared_at: string | null
  created_at: string
}

/** One more code to get in somewhere: what it opens, and the code. */
export interface PlaceCode {
  /** What it opens, e.g. "Chick-fil-A bathroom". */
  label: string
  code: string
}

/** Where a student's lessons happen, and the codes to get in. */
export interface StudentPlace {
  student_id: string
  user_id: string
  address: string
  door_code: string
  bathroom_code: string
  /** Where that bathroom is, e.g. "McDonald's next door". */
  bathroom_note: string
  notes: string
  /** Codes beyond the front door and the one bathroom, e.g. another venue's bathroom (migration 0012). */
  extra_codes?: PlaceCode[]
  /** Dollars an hour; a lesson's fee is this times its length. Null until set (migration 0010). */
  hourly_rate?: number | null
  updated_at: string
}

/** The address and codes of a place, as a student's place and a place of its own share them. */
export type PlaceInfo = Pick<StudentPlace, 'address' | 'door_code' | 'bathroom_code' | 'bathroom_note' | 'notes' | 'extra_codes'>

/**
 * A place with codes that isn't a student's: a café or store bathroom, a
 * library, a school office (migration 0015). Never among the students, on a
 * lesson or in invoices. Its id is made on the device, so one added offline
 * can be changed or deleted before it syncs.
 */
export interface Venue {
  id: string
  user_id: string
  /** What it is, e.g. "Chick-fil-A, 8th Ave". */
  name: string
  address: string
  door_code: string
  bathroom_code: string
  /** Where that bathroom is, e.g. "at the back, past the counter". */
  bathroom_note: string
  /** Codes beyond the door and the bathroom. */
  extra_codes: PlaceCode[]
  notes: string
  created_at: string
  updated_at: string
}

/** A lesson marked paid; see 0011_lesson_payments.sql for how lessons are keyed. */
export interface LessonPayment {
  id: string
  user_id: string
  student_id: string
  lesson_key: string
  lesson_date: string
  /** The fee when it was marked paid; null if the student had no rate then. */
  amount: number | null
  paid_on: string
  created_at: string
}
