import * as real from './api'
import * as demo from './demo/demoApi'
import { isDemo } from './supabase'

// One import path for every screen. Demo mode (VITE_DEMO=1) swaps the whole
// backend for the in-memory store; nothing else in the app knows the difference.
const impl: typeof real = isDemo ? demo : real

export const listStudents = impl.listStudents
export const createStudent = impl.createStudent
export const updateStudent = impl.updateStudent
export const missingStudentColumns = impl.missingStudentColumns
export const teachMigrationMissing = impl.teachMigrationMissing
export const ensureTeachFolder = impl.ensureTeachFolder
export const createTeachFolder = impl.createTeachFolder
export { TEACH_COLOR, TEACH_MIGRATION, TEACH_NAME } from './api'
export const getUscfRating = impl.getUscfRating
export const getUscfHistory = impl.getUscfHistory
export { STUDENT_MIGRATION_COLUMNS } from './api'
export type { UscfEvent, UscfHistory, UscfRating } from './api'
export const deleteStudent = impl.deleteStudent
export const getFolderCounts = impl.getFolderCounts
export const listLessonPlans = impl.listLessonPlans
export const getLessonPlan = impl.getLessonPlan
export const createLessonPlan = impl.createLessonPlan
export const updateLessonPlan = impl.updateLessonPlan
export const createLessonFromPositions = impl.createLessonFromPositions
export const duplicateLessonPlan = impl.duplicateLessonPlan
export const getLessonHistory = impl.getLessonHistory
export const listLessonTemplates = impl.listLessonTemplates
export const createLessonTemplate = impl.createLessonTemplate
export const deleteLessonTemplate = impl.deleteLessonTemplate
export const deleteLessonPlan = impl.deleteLessonPlan
export const listSections = impl.listSections
export const createSection = impl.createSection
export const updateSection = impl.updateSection
export const deleteSection = impl.deleteSection
export const listAllPuzzleIds = impl.listAllPuzzleIds
export const getLessonBundle = impl.getLessonBundle
export const locatePuzzle = impl.locatePuzzle
export const listLibrary = impl.listLibrary
export const listPuzzles = impl.listPuzzles
export const getPuzzle = impl.getPuzzle
export const createPuzzle = impl.createPuzzle
export const updatePuzzle = impl.updatePuzzle
export const deletePuzzle = impl.deletePuzzle
export const listNotes = impl.listNotes
export const createNote = impl.createNote
export const updateNote = impl.updateNote
export const deleteNote = impl.deleteNote
export const getUserSettings = impl.getUserSettings
export const updateUserSettings = impl.updateUserSettings
export const listCustomPieceSets = impl.listCustomPieceSets
export const createCustomPieceSet = impl.createCustomPieceSet
export const deleteCustomPieceSet = impl.deleteCustomPieceSet
export const missingScheduleTables = impl.missingScheduleTables
export const listScheduleSlots = impl.listScheduleSlots
export const createScheduleSlot = impl.createScheduleSlot
export const updateScheduleSlot = impl.updateScheduleSlot
export const deleteScheduleSlot = impl.deleteScheduleSlot
export const reshapeScheduleSlot = impl.reshapeScheduleSlot
export const slotDatesMissing = impl.slotDatesMissing
export { SLOT_DATES_MIGRATION } from './api'
export const listScheduleChanges = impl.listScheduleChanges
export const saveScheduleChange = impl.saveScheduleChange
export const deleteScheduleChange = impl.deleteScheduleChange
export const findScheduleChange = impl.findScheduleChange
export const listReminders = impl.listReminders
export const createReminder = impl.createReminder
export const updateReminder = impl.updateReminder
export const deleteReminder = impl.deleteReminder
export const listStudentPlaces = impl.listStudentPlaces
export const saveStudentPlace = impl.saveStudentPlace
export const rateColumnMissing = impl.rateColumnMissing
export const codesMigrationMissing = impl.codesMigrationMissing
export { CODES_MIGRATION } from './api'
export const notesMigrationMissing = impl.notesMigrationMissing
export { NOTES_MIGRATION } from './api'
export { RATE_MIGRATION } from './api'
export const venuesTableMissing = impl.venuesTableMissing
export const listVenues = impl.listVenues
export const saveVenue = impl.saveVenue
export const updateVenue = impl.updateVenue
export const deleteVenue = impl.deleteVenue
export { VENUES_MIGRATION } from './api'
export type { VenueInput, VenuePatch } from './api'
export const paymentsTableMissing = impl.paymentsTableMissing
export const listPayments = impl.listPayments
export const markPaid = impl.markPaid
export const markUnpaid = impl.markUnpaid
export { PAYMENTS_MIGRATION } from './api'
export type { PaymentInput } from './api'
export { SCHEDULE_MIGRATION, SCHEDULE_TABLES } from './api'
export type { ChangeInput, PlacePatch, ReminderInput, ReminderPatch, SlotInput } from './api'

export type { LessonBundle, LessonPlanPatch, LibraryEntry, PuzzleLocation, PuzzlePatch, SettingsPatch } from './api'
