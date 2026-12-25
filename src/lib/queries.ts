import { useMemo } from 'react'
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import * as api from './data'
import type { LessonPayment, FolderKind, LessonPlan, LessonSection, LessonStatus, LessonTemplate, NewLessonInit, Note, Puzzle, Reminder, ScheduleChange, ScheduleSlot, Student, StudentPlace, Venue } from '../types/domain'
import { reminderFor, todayIso } from './schedule'
import { applyReshape, CHANGED_ELSEWHERE, type ReshapeVars } from './reshape'
import { schedulePaidExport } from './paidExport'
import { usePrivateFolders } from './privateFolders'
import { isTeach, sendLessonToTeach, sendPositionsToTeach, type TeachDestination, type TeachResult } from './teach'
import { recyclePosition, type RecycleDestination, type RecycleResult } from './recycle'

export const keys = {
  students: ['students'] as const,
  folderCounts: (studentId: string) => ['folderCounts', studentId] as const,
  lessonPlans: (studentId: string) => ['lessonPlans', studentId] as const,
  lesson: (planId: string) => ['lesson', planId] as const,
  puzzle: (puzzleId: string) => ['puzzle', puzzleId] as const,
  notes: (studentId: string, kind: Note['folder_kind']) => ['notes', studentId, kind] as const,
  settings: ['settings'] as const,
  lessonHistory: ['lessonHistory'] as const,
  lessonTemplates: ['lessonTemplates'] as const,
  pieceSets: ['pieceSets'] as const,
  library: ['library'] as const,
  uscf: (memberId: string) => ['uscf', memberId] as const,
  uscfHistory: (memberId: string) => ['uscfHistory', memberId] as const,
  scheduleMissing: ['scheduleMissing'] as const,
  scheduleSlots: ['scheduleSlots'] as const,
  scheduleChanges: ['scheduleChanges'] as const,
  reminders: ['reminders'] as const,
  places: ['places'] as const,
  rateMissing: ['rateMissing'] as const,
  codesMissing: ['codesMissing'] as const,
  notesMissing: ['notesMissing'] as const,
  teachMissing: ['teachMissing'] as const,
  paymentsMissing: ['paymentsMissing'] as const,
  payments: ['payments'] as const,
  venues: ['venues'] as const,
  venuesMissing: ['venuesMissing'] as const,
  slotDatesMissing: ['slotDatesMissing'] as const,
}

/** A student's live USCF rating, kept for six hours (and offline, from the persisted cache). */
export function useUscfRating(memberId: string | null | undefined) {
  return useQuery({
    queryKey: keys.uscf(memberId ?? ''),
    queryFn: () => api.getUscfRating(memberId!),
    enabled: Boolean(memberId),
    staleTime: 6 * 60 * 60_000,
    retry: 1,
  })
}

/** The member's tournament history with scores, for the player tracker; a slower lookup, kept a day. */
export function useUscfHistory(memberId: string | null | undefined) {
  return useQuery({
    queryKey: keys.uscfHistory(memberId ?? ''),
    queryFn: () => api.getUscfHistory(memberId!),
    enabled: Boolean(memberId),
    staleTime: 24 * 60 * 60_000,
    retry: 1,
  })
}

// ---------------------------------------------------------------------------
// students
// ---------------------------------------------------------------------------

/** Every position across every student, for the library page. */
/** Every position across the students, less the folders private on this device. */
export function useLibrary() {
  const hidden = usePrivateFolders()
  const q = useQuery({ queryKey: keys.library, queryFn: api.listLibrary })
  const data = useMemo(() => (hidden.length && q.data ? q.data.filter((e) => !hidden.includes(e.studentId)) : q.data), [q.data, hidden])
  return { ...q, data }
}

/** The student folders, less those private on this device (Settings → Private folders) and the Teach folders. */
export function useStudents() {
  const hidden = usePrivateFolders()
  const q = useAllStudents()
  const data = useMemo(() => q.data?.filter((s) => !hidden.includes(s.id) && !isTeach(s)), [q.data, hidden])
  return { ...q, data }
}

/** Every folder, private ones and Teach included: for Settings, where they're hidden and shown. */
export function useAllStudents() {
  return useQuery({ queryKey: keys.students, queryFn: api.listStudents })
}

/** The folders in Teach, in the order they were made. */
export function useTeachFolders() {
  const q = useAllStudents()
  const data = useMemo(() => q.data?.filter(isTeach).sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at)), [q.data])
  return { ...q, data }
}

/** Whether the database still needs 0014 (the Teach folders and De-Construct levels). */
export function useTeachMissing(enabled = true) {
  return useQuery({ queryKey: keys.teachMissing, queryFn: api.teachMigrationMissing, enabled, staleTime: 60 * 60_000 })
}

export function useTeachFolderMutations() {
  const qc = useQueryClient()
  const invalidate = () => qc.invalidateQueries({ queryKey: keys.students })
  const create = useMutation({ mutationFn: (name: string) => api.createTeachFolder(name), onSuccess: invalidate })
  return { create }
}

/** Positions, or a whole lesson, copied into Teach with the student taken out (see lib/teach). */
export function useSendToTeach() {
  const qc = useQueryClient()
  const landed = (r: TeachResult) => {
    qc.invalidateQueries({ queryKey: keys.students })
    qc.invalidateQueries({ queryKey: keys.lessonPlans(r.folderId) })
    qc.invalidateQueries({ queryKey: keys.folderCounts(r.folderId) })
    qc.invalidateQueries({ queryKey: keys.lesson(r.lessonId) })
    qc.invalidateQueries({ queryKey: keys.library })
  }
  const positions = useMutation({
    mutationFn: ({ to, patches }: { to: TeachDestination; patches: api.PuzzlePatch[] }) => sendPositionsToTeach(to, patches),
    onSuccess: landed,
  })
  const lesson = useMutation({
    mutationFn: ({ folderId, lesson, sections }: { folderId?: string; lesson: { title: string; theme: string }; sections: { title: string; patches: api.PuzzlePatch[] }[] }) =>
      sendLessonToTeach(folderId, lesson, sections),
    onSuccess: landed,
  })
  return { positions, lesson }
}

/** One position copied into another lesson, any folder's (see lib/recycle). */
export function useRecyclePosition() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ puzzle, to }: { puzzle: Puzzle; to: RecycleDestination }) => recyclePosition(puzzle, to),
    onSuccess: (r: RecycleResult) => {
      qc.invalidateQueries({ queryKey: keys.lessonPlans(r.studentId) })
      qc.invalidateQueries({ queryKey: keys.folderCounts(r.studentId) })
      qc.invalidateQueries({ queryKey: keys.lesson(r.lessonId) })
      qc.invalidateQueries({ queryKey: keys.lessonHistory })
      qc.invalidateQueries({ queryKey: keys.library })
    },
  })
}

/** A single folder (a student's or a Teach folder), served from the cached list so its screens open instantly. */
export function useStudent(studentId: string | undefined) {
  const hidden = usePrivateFolders()
  const q = useAllStudents()
  return { ...q, data: studentId && !hidden.includes(studentId) ? q.data?.find((s) => s.id === studentId) : undefined }
}

export function useFolderCounts(studentId: string | undefined) {
  return useQuery({
    queryKey: keys.folderCounts(studentId ?? ''),
    queryFn: () => api.getFolderCounts(studentId!),
    enabled: Boolean(studentId),
  })
}

export function useStudentMutations() {
  const qc = useQueryClient()
  const invalidate = () => qc.invalidateQueries({ queryKey: keys.students })
  const create = useMutation({
    mutationFn: ({ name, color }: { name: string; color: string }) => api.createStudent(name, color),
    onSuccess: invalidate,
  })
  const update = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<Pick<Student, 'name' | 'color' | 'logo' | 'uscf_id' | 'sort_order'>> }) =>
      api.updateStudent(id, patch),
    onMutate: async ({ id, patch }) => {
      await qc.cancelQueries({ queryKey: keys.students })
      const prev = qc.getQueryData<Student[]>(keys.students)
      qc.setQueryData<Student[]>(keys.students, (old) => old?.map((s) => (s.id === id ? { ...s, ...patch } : s)))
      return { prev }
    },
    onError: (_e, _v, ctx) => ctx?.prev && qc.setQueryData(keys.students, ctx.prev),
    onSettled: invalidate,
  })
  const remove = useMutation({ mutationFn: (id: string) => api.deleteStudent(id), onSuccess: invalidate })
  return { create, update, remove }
}

// ---------------------------------------------------------------------------
// lesson plans
// ---------------------------------------------------------------------------

export function useLessonPlans(studentId: string | undefined) {
  return useQuery({
    queryKey: keys.lessonPlans(studentId ?? ''),
    queryFn: () => api.listLessonPlans(studentId!),
    enabled: Boolean(studentId),
  })
}

export function useLesson(planId: string | undefined) {
  return useQuery({
    queryKey: keys.lesson(planId ?? ''),
    queryFn: () => api.getLessonBundle(planId!),
    enabled: Boolean(planId),
  })
}

export function useLessonPlanMutations(studentId: string) {
  const qc = useQueryClient()
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: keys.lessonPlans(studentId) })
    qc.invalidateQueries({ queryKey: keys.folderCounts(studentId) })
    qc.invalidateQueries({ queryKey: keys.lessonHistory })
  }
  const create = useMutation({
    mutationFn: (init: NewLessonInit = {}) => api.createLessonPlan(studentId, init),
    onSuccess: invalidate,
  })
  const createFromPositions = useMutation({
    mutationFn: (positions: api.PuzzlePatch[]) => api.createLessonFromPositions(studentId, positions),
    onSuccess: invalidate,
  })
  // Given another student's id the copy is recycled into their folder.
  const duplicate = useMutation({
    mutationFn: ({ planId, studentId: target }: { planId: string; studentId?: string }) => api.duplicateLessonPlan(planId, target),
    onSuccess: (_plan, { studentId: target }) => {
      invalidate()
      if (target && target !== studentId) {
        qc.invalidateQueries({ queryKey: keys.lessonPlans(target) })
        qc.invalidateQueries({ queryKey: keys.folderCounts(target) })
      }
    },
  })
  const update = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: api.LessonPlanPatch }) => api.updateLessonPlan(id, patch),
    onMutate: async ({ id, patch }) => {
      await qc.cancelQueries({ queryKey: keys.lesson(id) })
      const prev = qc.getQueryData<api.LessonBundle>(keys.lesson(id))
      if (prev) qc.setQueryData<api.LessonBundle>(keys.lesson(id), { ...prev, plan: { ...prev.plan, ...patch } })
      // The lesson list changes at once too (its status dots).
      const prevList = qc.getQueryData<LessonPlan[]>(keys.lessonPlans(studentId))
      if (prevList) qc.setQueryData<LessonPlan[]>(keys.lessonPlans(studentId), prevList.map((p) => (p.id === id ? { ...p, ...patch } : p)))
      return { prev, prevList }
    },
    onError: (_e, { id }, ctx) => {
      if (ctx?.prev) qc.setQueryData(keys.lesson(id), ctx.prev)
      if (ctx?.prevList) qc.setQueryData(keys.lessonPlans(studentId), ctx.prevList)
    },
    onSettled: (_d, _e, { id }) => {
      qc.invalidateQueries({ queryKey: keys.lesson(id) })
      invalidate()
    },
  })
  const remove = useMutation({ mutationFn: (id: string) => api.deleteLessonPlan(id), onSuccess: invalidate })
  return { create, createFromPositions, duplicate, update, remove }
}

/** The coach's recurring section titles, theme blocks and agenda items, most-used first. */
export function useLessonHistory() {
  return useQuery({ queryKey: keys.lessonHistory, queryFn: api.getLessonHistory })
}

export function useLessonTemplates() {
  return useQuery({ queryKey: keys.lessonTemplates, queryFn: api.listLessonTemplates })
}

export function useLessonTemplateMutations() {
  const qc = useQueryClient()
  const invalidate = () => qc.invalidateQueries({ queryKey: keys.lessonTemplates })
  const create = useMutation({
    mutationFn: (template: Pick<LessonTemplate, 'name' | 'theme' | 'sections' | 'agenda'>) =>
      api.createLessonTemplate(template),
    onSuccess: invalidate,
  })
  const remove = useMutation({ mutationFn: (id: string) => api.deleteLessonTemplate(id), onSuccess: invalidate })
  return { create, remove }
}

// ---------------------------------------------------------------------------
// sections + puzzles (always scoped to one lesson so one invalidation covers both)
// ---------------------------------------------------------------------------

export function useLessonContentMutations(planId: string) {
  const qc = useQueryClient()
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: keys.lesson(planId) })
    qc.invalidateQueries({ queryKey: keys.lessonHistory })
  }

  const createSection = useMutation({
    mutationFn: (title: string) => api.createSection(planId, title),
    onSuccess: invalidate,
  })
  const updateSection = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<Pick<LessonSection, 'title' | 'sort_order'>> }) =>
      api.updateSection(id, patch),
    onSuccess: invalidate,
  })
  const deleteSection = useMutation({ mutationFn: (id: string) => api.deleteSection(id), onSuccess: invalidate })
  const createPuzzle = useMutation({
    mutationFn: ({ sectionId, initial }: { sectionId: string; initial?: api.PuzzlePatch }) =>
      api.createPuzzle(sectionId, initial),
    onSuccess: invalidate,
  })
  const deletePuzzle = useMutation({ mutationFn: (id: string) => api.deletePuzzle(id), onSuccess: invalidate })
  /** Move a position to the end of another section; the cards move at once and move back if the save fails. */
  const movePuzzle = useMutation({
    mutationFn: ({ puzzle, toSectionId, sortOrder }: { puzzle: Puzzle; toSectionId: string; sortOrder: number }) =>
      api.updatePuzzle(puzzle.id, { section_id: toSectionId, sort_order: sortOrder }),
    onMutate: async ({ puzzle, toSectionId, sortOrder }) => {
      const key = keys.lesson(planId)
      await qc.cancelQueries({ queryKey: key })
      const prev = qc.getQueryData<api.LessonBundle>(key)
      if (prev) {
        const moved = { ...puzzle, section_id: toSectionId, sort_order: sortOrder }
        const bySection = Object.fromEntries(Object.entries(prev.puzzlesBySection).map(([sid, list]) => [sid, list.filter((p) => p.id !== puzzle.id)]))
        bySection[toSectionId] = [...(bySection[toSectionId] ?? []), moved]
        qc.setQueryData<api.LessonBundle>(key, { ...prev, puzzlesBySection: bySection })
      }
      return { prev }
    },
    onError: (_e, _v, ctx) => ctx?.prev && qc.setQueryData(keys.lesson(planId), ctx.prev),
    onSettled: (_d, _e, { puzzle }) => {
      invalidate()
      qc.invalidateQueries({ queryKey: keys.puzzle(puzzle.id) })
    },
  })
  /**
   * A section's positions in the coach's order. Every place is renumbered
   * from 0 (so positions that shared a number sort out) and only the ones
   * whose number changed are written; the cards move at once and move back
   * if the save fails.
   */
  const reorderSection = useMutation({
    mutationFn: async ({ ordered }: { sectionId: string; ordered: Puzzle[] }) => {
      await Promise.all(ordered.map((p, i) => (p.sort_order === i ? null : api.updatePuzzle(p.id, { sort_order: i }))))
    },
    onMutate: async ({ sectionId, ordered }) => {
      const key = keys.lesson(planId)
      await qc.cancelQueries({ queryKey: key })
      const prev = qc.getQueryData<api.LessonBundle>(key)
      if (prev) {
        const list = ordered.map((p, i) => ({ ...p, sort_order: i }))
        qc.setQueryData<api.LessonBundle>(key, { ...prev, puzzlesBySection: { ...prev.puzzlesBySection, [sectionId]: list } })
      }
      return { prev }
    },
    onError: (_e, _v, ctx) => ctx?.prev && qc.setQueryData(keys.lesson(planId), ctx.prev),
    onSettled: () => {
      invalidate()
      qc.invalidateQueries({ queryKey: keys.library })
    },
  })
  /** A position's red / yellow / green dot; the card changes at once. */
  const setPuzzleStatus = useMutation({
    // In the offline queue: a dot changed with no connection is kept on the device and sent later, even
    // if the app is closed in between (registerOfflineMutations), in the order the dots were changed.
    mutationKey: PUZZLE_STATUS_KEY,
    scope: { id: 'puzzle-status' },
    mutationFn: ({ puzzle, status }: { puzzle: Puzzle; status: LessonStatus }) => api.updatePuzzle(puzzle.id, { status }),
    onMutate: async ({ puzzle, status }) => {
      const key = keys.lesson(planId)
      await qc.cancelQueries({ queryKey: key })
      const prev = qc.getQueryData<api.LessonBundle>(key)
      if (prev) {
        const list = (prev.puzzlesBySection[puzzle.section_id] ?? []).map((p) => (p.id === puzzle.id ? { ...p, status } : p))
        qc.setQueryData<api.LessonBundle>(key, { ...prev, puzzlesBySection: { ...prev.puzzlesBySection, [puzzle.section_id]: list } })
      }
      const one = qc.getQueryData<Puzzle>(keys.puzzle(puzzle.id))
      if (one) qc.setQueryData<Puzzle>(keys.puzzle(puzzle.id), { ...one, status })
      return { prev }
    },
    onError: (_e, _v, ctx) => ctx?.prev && qc.setQueryData(keys.lesson(planId), ctx.prev),
    onSettled: (_d, _e, { puzzle }) => {
      invalidate()
      qc.invalidateQueries({ queryKey: keys.puzzle(puzzle.id) })
    },
  })
  /**
   * Positions not got to, carried into a new lesson: numbered next, the same
   * title and theme, each position under a section of the same name, in
   * the order they were in.
   */
  const moveToNewLesson = useMutation({
    mutationFn: async ({ puzzles }: { puzzles: Puzzle[] }) => {
      const bundle = qc.getQueryData<api.LessonBundle>(keys.lesson(planId)) ?? (await api.getLessonBundle(planId))
      const { plan: source, sections } = bundle
      const plan = await api.createLessonPlan(source.student_id, { title: source.title, theme: source.theme })
      const moving = new Set(puzzles.map((p) => p.id))
      let order = 0
      for (const section of sections) {
        const here = (bundle.puzzlesBySection[section.id] ?? []).filter((p) => moving.has(p.id))
        if (here.length === 0) continue
        const created = await api.createSection(plan.id, section.title)
        for (const p of here) await api.updatePuzzle(p.id, { section_id: created.id, sort_order: order++ })
      }
      return plan
    },
    onSettled: (plan, _e, { puzzles }) => {
      invalidate()
      for (const p of puzzles) qc.invalidateQueries({ queryKey: keys.puzzle(p.id) })
      if (plan) {
        qc.invalidateQueries({ queryKey: keys.lessonPlans(plan.student_id) })
        qc.invalidateQueries({ queryKey: keys.folderCounts(plan.student_id) })
      }
    },
  })
  return { createSection, updateSection, deleteSection, createPuzzle, deletePuzzle, movePuzzle, reorderSection, setPuzzleStatus, moveToNewLesson }
}

export function useCustomPieceSetMutations() {
  const qc = useQueryClient()
  const invalidate = () => qc.invalidateQueries({ queryKey: keys.pieceSets })
  const create = useMutation({
    mutationFn: ({ name, images }: { name: string; images: Record<string, string> }) =>
      api.createCustomPieceSet(name, images),
    onSuccess: invalidate,
  })
  const remove = useMutation({ mutationFn: (id: string) => api.deleteCustomPieceSet(id), onSuccess: invalidate })
  return { create, remove }
}

export function usePuzzle(puzzleId: string | undefined) {
  return useQuery({
    queryKey: keys.puzzle(puzzleId ?? ''),
    queryFn: () => api.getPuzzle(puzzleId!),
    enabled: Boolean(puzzleId),
  })
}

export function usePuzzleMutations(puzzleId: string, planId?: string) {
  const qc = useQueryClient()
  const key = ['puzzle', puzzleId]
  const update = useMutation({
    // One position's saves go one at a time, in the order they were made:
    // drawing marks quickly on a slow connection could otherwise land out
    // of order, and an older set of arrows overwrite a newer one.
    mutationKey: key,
    scope: { id: `puzzle-${puzzleId}` },
    mutationFn: (patch: api.PuzzlePatch) => api.updatePuzzle(puzzleId, patch),
    onMutate: async (patch) => {
      // A read already on its way would land after this change and wipe it.
      await qc.cancelQueries({ queryKey: keys.puzzle(puzzleId) })
      if (planId) await qc.cancelQueries({ queryKey: keys.lesson(planId) })
      const prev = qc.getQueryData<Puzzle>(keys.puzzle(puzzleId))
      if (prev) qc.setQueryData<Puzzle>(keys.puzzle(puzzleId), { ...prev, ...patch })
      // The lesson views read from the bundle, so patch the copy there as well.
      const prevBundle = planId ? qc.getQueryData<api.LessonBundle>(keys.lesson(planId)) : undefined
      if (planId && prevBundle) {
        qc.setQueryData<api.LessonBundle>(keys.lesson(planId), {
          ...prevBundle,
          puzzlesBySection: Object.fromEntries(
            Object.entries(prevBundle.puzzlesBySection).map(([sid, list]) => [
              sid,
              list.map((p) => (p.id === puzzleId ? { ...p, ...patch } : p)),
            ]),
          ),
        })
      }
      return { prev, prevBundle }
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(keys.puzzle(puzzleId), ctx.prev)
      if (planId && ctx?.prevBundle) qc.setQueryData(keys.lesson(planId), ctx.prevBundle)
    },
    onSettled: () => {
      // Re-read only after the last save in the queue: reading between two
      // saves brings back the server's copy without the newest marks, which
      // then vanish from the board for a moment (or for good).
      if (qc.isMutating({ mutationKey: key }) > 1) return
      qc.invalidateQueries({ queryKey: keys.puzzle(puzzleId) })
      if (planId) qc.invalidateQueries({ queryKey: keys.lesson(planId) })
    },
  })
  return { update }
}

// ---------------------------------------------------------------------------
// notes
// ---------------------------------------------------------------------------

export function useNotes(studentId: string | undefined, kind: Note['folder_kind']) {
  return useQuery({
    queryKey: keys.notes(studentId ?? '', kind),
    queryFn: () => api.listNotes(studentId!, kind),
    enabled: Boolean(studentId),
  })
}

export function useNoteMutations(studentId: string, kind: Note['folder_kind']) {
  const qc = useQueryClient()
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: keys.notes(studentId, kind) })
    qc.invalidateQueries({ queryKey: keys.folderCounts(studentId) })
  }
  const create = useMutation({ mutationFn: () => api.createNote(studentId, kind), onSuccess: invalidate })
  const update = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<Pick<Note, 'title' | 'body' | 'amount'>> }) =>
      api.updateNote(id, patch),
    onMutate: async ({ id, patch }) => {
      const key = keys.notes(studentId, kind)
      await qc.cancelQueries({ queryKey: key })
      const prev = qc.getQueryData<Note[]>(key)
      qc.setQueryData<Note[]>(key, (old) => old?.map((n) => (n.id === id ? { ...n, ...patch } : n)))
      return { prev }
    },
    onError: (_e, _v, ctx) => ctx?.prev && qc.setQueryData(keys.notes(studentId, kind), ctx.prev),
    onSettled: invalidate,
  })
  const remove = useMutation({ mutationFn: (id: string) => api.deleteNote(id), onSuccess: invalidate })
  return { create, update, remove }
}


// ---------------------------------------------------------------------------
// schedule
// ---------------------------------------------------------------------------

/** Schedule tables the database still lacks (the 0009 migration not yet run). */
export function useScheduleMissing() {
  return useQuery({ queryKey: keys.scheduleMissing, queryFn: api.missingScheduleTables, staleTime: 60 * 60_000 })
}

/**
 * Not read again while a change to a regular lesson is still being sent (lib/reshape): the
 * server's copy would lack it, and the week would flick back for a moment (its settle reads them).
 */
const noReshapeSending = (qc: QueryClient) => () => qc.isMutating({ mutationKey: MUTATION_KEYS.reshapeSlot }) === 0

export function useScheduleSlots(enabled = true) {
  const qc = useQueryClient()
  const quiet = noReshapeSending(qc)
  return useQuery({ queryKey: keys.scheduleSlots, queryFn: api.listScheduleSlots, enabled, retry: 1, refetchOnMount: quiet, refetchOnWindowFocus: quiet, refetchOnReconnect: quiet })
}

export function useScheduleChanges(enabled = true) {
  const qc = useQueryClient()
  const quiet = noReshapeSending(qc)
  return useQuery({ queryKey: keys.scheduleChanges, queryFn: api.listScheduleChanges, enabled, retry: 1, refetchOnMount: quiet, refetchOnWindowFocus: quiet, refetchOnReconnect: quiet })
}

export function useReminders(enabled = true) {
  return useQuery({ queryKey: keys.reminders, queryFn: api.listReminders, enabled, retry: 1 })
}

/** Whether 0012 (more door codes, each position's covered dot) is still to be run. */
export function useCodesMissing(enabled = true) {
  return useQuery({ queryKey: keys.codesMissing, queryFn: api.codesMigrationMissing, enabled, staleTime: 60 * 60_000 })
}

/** Whether the column for the coach's own notes is still to be added (migration 0013). */
export function useNotesMissing(enabled = true) {
  return useQuery({ queryKey: keys.notesMissing, queryFn: api.notesMigrationMissing, enabled, staleTime: 60 * 60_000 })
}

/** Whether the hourly-rate column is still to be added (migration 0010). */
export function useRateMissing(enabled = true) {
  return useQuery({ queryKey: keys.rateMissing, queryFn: api.rateColumnMissing, enabled, staleTime: 60 * 60_000 })
}

export function useStudentPlaces(enabled = true) {
  return useQuery({ queryKey: keys.places, queryFn: api.listStudentPlaces, enabled, retry: 1 })
}

/** Whether the table for places of their own is still to be added (migration 0015). */
/** Whether regular lessons can have a first and last week yet (0016), which changing one that has run needs. */
export function useSlotDatesMissing(enabled = true) {
  return useQuery({ queryKey: keys.slotDatesMissing, queryFn: api.slotDatesMissing, enabled, staleTime: 60 * 60_000 })
}

export function useVenuesMissing(enabled = true) {
  return useQuery({ queryKey: keys.venuesMissing, queryFn: api.venuesTableMissing, enabled, staleTime: 60 * 60_000 })
}

/** Places with codes that aren't a student's (a café bathroom, a school office), by name. */
export function useVenues(enabled = true) {
  return useQuery({ queryKey: keys.venues, queryFn: api.listVenues, enabled, retry: 1 })
}

// ---------------------------------------------------------------------------
// Schedule changes, made to work with no connection. Each kind has a key and
// its function registered on the client (registerOfflineMutations), so a
// change made offline is saved on the device with the cache and sent when
// the connection returns, even after the app was closed. The hooks below
// also show each change at once (an optimistic update) instead of waiting.
// ---------------------------------------------------------------------------

type ChangeVars = { input: api.ChangeInput; id?: string; studentName: string; slot: ScheduleSlot | null }
type SlotUpdateVars = { id: string; patch: Partial<api.SlotInput> }
/**
 * A change that tells the family nothing, so it writes no reminder. Written by an earlier version
 * (a one-off kept for what's owed, a lesson kept as it was, a change following its lesson: `from`
 * the day it was for); kept so such a change still queued on a device goes out.
 */
type QuietVars = { id: string; input: api.ChangeInput; from?: string }
type ReminderVars = { id: string; patch: api.ReminderPatch }
type PlaceVars = { studentId: string; patch: api.PlacePatch }
/** Which change to undo; the slot and date find it once a change made offline has its real id. */
export type UndoVars = { id: string; slot_id: string | null; original_date: string | null }

/** Temporary ids given to things made offline, until the server gives real ones. */
export const isPending = (id: string) => id.startsWith('pending-')
export const pendingId = () => `pending-${Math.random().toString(36).slice(2, 10)}`

/**
 * A real id made on the device (a v4 uuid), for a row the server takes as it
 * is: one added offline can then be changed or deleted before it syncs, every
 * step landing on the same row. Older Safari and plain http lack randomUUID.
 */
export function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const b = new Uint8Array(16)
  crypto.getRandomValues(b)
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

export const MUTATION_KEYS = {
  addSlot: ['schedule', 'addSlot'],
  updateSlot: ['schedule', 'updateSlot'],
  removeSlot: ['schedule', 'removeSlot'],
  quietChange: ['schedule', 'quietChange'],
  reshapeSlot: ['schedule', 'reshapeSlot'],
  change: ['schedule', 'change'],
  undo: ['schedule', 'undo'],
  updateReminder: ['schedule', 'updateReminder'],
  removeReminder: ['schedule', 'removeReminder'],
  savePlace: ['schedule', 'savePlace'],
  saveVenue: ['schedule', 'saveVenue'],
  updateVenue: ['schedule', 'updateVenue'],
  removeVenue: ['schedule', 'removeVenue'],
  paid: ['payments', 'paid'],
  unpaid: ['payments', 'unpaid'],
} as const

/**
 * New regular lessons whose change was refused (made on another device first, lib/reshape), kept
 * on the device: what was queued after it for that lesson (a paid tick, a cancellation) is
 * refused too, out loud, instead of landing on a lesson that doesn't exist.
 */
const REFUSED_KEY = 'refused-regular-lessons'
const refusedSlots = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(REFUSED_KEY) ?? '[]') as string[]
  } catch {
    return []
  }
}
function refuseSlot(id: string) {
  try {
    localStorage.setItem(REFUSED_KEY, JSON.stringify([...refusedSlots().filter((x) => x !== id), id].slice(-50)))
  } catch {
    // Private mode: this session only knows it from the error.
  }
}
/** Marks the error so the save bar says what happened (code P0001: not tried again). */
export const REFUSED_AFTER = 'RefusedAfterReshape'
/** A paid tick taken away: the lesson's key, the tick's own row and its student when the device has it, and when it was tapped. */
export type UnpaidVars = string | { lesson_key: string; id?: string; student_id?: string; at?: string }
function notRefused(slotId: string | null | undefined) {
  if (!slotId || !refusedSlots().includes(slotId)) return
  const e = new Error("It was for a regular lesson whose change didn't go through (it had been changed on another device first), so it wasn't saved either.")
  throw Object.assign(e, { name: REFUSED_AFTER, code: 'P0001' })
}
const keySlot = (lessonKey: string) => (lessonKey.startsWith('extra:') ? null : lessonKey.split(':')[0])

/** What each change does on the server; shared by the hooks and by changes restored from the device. */
function mutationFns(qc: QueryClient) {
  return {
    addSlot: (input: api.SlotInput) => api.createScheduleSlot(input),
    // Change or end a regular lesson from a week on (lib/reshape); the paid marks set ahead may move with
    // it, and the open reminders of what's set ahead are written again once it has gone through.
    reshapeSlot: async (v: ReshapeVars) => {
      try {
        notRefused(v.slot)
        await api.reshapeScheduleSlot(v)
      } catch (e) {
        // Refused, or made on a lesson that was: the one it would have made isn't there either.
        const msg = typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e)
        const refused = (e as { name?: unknown } | null)?.name === REFUSED_AFTER || msg.includes(CHANGED_ELSEWHERE)
        if (refused && v.next && v.next.id !== v.slot) refuseSlot(v.next.id)
        throw e
      }
      schedulePaidExport()
      // A reminder made offline has its server id by now (changes go in order): found by its change.
      let server: Reminder[] | null = null
      for (const r of v.reminders ?? []) {
        let id: string | undefined = r.id
        if (isPending(id)) {
          const c = r.change ? await api.findScheduleChange(r.change.slot_id, r.change.original_date) : null
          server = c ? (server ?? (await api.listReminders())) : server
          id = c ? server?.find((x) => x.change_id === c.id && !x.done)?.id : undefined
        }
        if (id) await api.updateReminder(id, r.patch)
      }
    },
    // A slot or reminder made offline has no server id yet; its next sync replaces it.
    updateSlot: async ({ id, patch }: SlotUpdateVars) => {
      notRefused(id)
      return isPending(id) ? undefined : api.updateScheduleSlot(id, patch)
    },
    removeSlot: async (id: string) => {
      notRefused(id)
      return isPending(id) ? undefined : api.deleteScheduleSlot(id)
    },
    // No reminder: nothing changes for the family.
    quietChange: async ({ id, input, from }: QuietVars) => {
      notRefused(input.slot_id)
      // A slot's change is saved by lesson and day, so a retry finds it without an id of its own.
      if (from === undefined) return api.saveScheduleChange(input, undefined, input.slot_id ? undefined : id)
      // An update. Made offline too: by now it has synced (changes go in order), so find it by lesson and day.
      const realId = !isPending(id) ? id : (await api.listScheduleChanges()).find((c) => c.slot_id === input.slot_id && c.original_date === from)?.id
      return realId ? api.saveScheduleChange(input, realId) : undefined
    },
    /**
     * A week's change and the reminder it writes, together. A lesson has one
     * change per date, so an earlier change to it is replaced, and that
     * change's open reminder goes (the new one says where things stand).
     */
    change: async ({ input, id, studentName, slot }: ChangeVars) => {
      notRefused(input.slot_id)
      const known = (qc.getQueryData<ScheduleChange[]>(keys.scheduleChanges) ?? []).filter((c) => !isPending(c.id))
      const realId = id && !isPending(id) ? id : undefined
      const replaced = realId
        ? known.find((c) => c.id === realId)
        : input.slot_id
          ? known.find((c) => c.slot_id === input.slot_id && c.original_date === input.original_date)
          : undefined
      const saved = await api.saveScheduleChange(input, replaced?.id ?? realId)
      const stale = (qc.getQueryData<Reminder[]>(keys.reminders) ?? []).filter((r) => r.change_id === saved.id && !r.done && !isPending(r.id))
      await Promise.all(stale.map((r) => api.deleteReminder(r.id)))
      const reminder = await api.createReminder({ ...reminderFor(saved, studentName, slot), change_id: saved.id })
      return { saved, reminder }
    },
    undo: async ({ id, slot_id, original_date }: UndoVars) => {
      if (!isPending(id)) return api.deleteScheduleChange(id)
      // Made offline too: by now it has synced (changes go in order), so find it by lesson and date,
      // wherever it went (sent late, it follows a regular lesson that ended to the one that took over).
      if (!slot_id || !original_date) return
      const real = await api.findScheduleChange(slot_id, original_date)
      if (real) await api.deleteScheduleChange(real.id)
    },
    updateReminder: async ({ id, patch }: ReminderVars) => (isPending(id) ? undefined : api.updateReminder(id, patch)),
    removeReminder: async (id: string) => (isPending(id) ? undefined : api.deleteReminder(id)),
    savePlace: ({ studentId, patch }: PlaceVars) => api.saveStudentPlace(studentId, patch),
    saveVenue: (input: api.VenueInput) => api.saveVenue(input),
    updateVenue: ({ id, patch }: { id: string; patch: api.VenuePatch }) => api.updateVenue(id, patch),
    removeVenue: (id: string) => api.deleteVenue(id),
    paid: async (input: api.PaymentInput) => {
      notRefused(keySlot(input.lesson_key))
      await api.markPaid(input)
      schedulePaidExport()
    },
    // The tick's own row when the device knows it: it stays the same row wherever a change on
    // another device moved it, and a retry after it went finds nothing more to take away. Gone,
    // because another device took it away and ticked the lesson again before this tap: that one
    // (the same student's: a lesson handed to someone else keeps its key).
    // (A key alone: queued by an older copy of the app, or ticked offline and not synced yet.)
    unpaid: async (v: UnpaidVars) => {
      const { lesson_key, id, student_id, at } = typeof v === 'string' ? { lesson_key: v, id: undefined, student_id: undefined, at: undefined } : v
      notRefused(keySlot(lesson_key))
      await api.markUnpaid(lesson_key, id && !isPending(id) ? { id, student_id, at } : undefined)
      schedulePaidExport()
    },
  }
}

/** A position's dot (red, yellow, green): its key in the offline queue. */
export const PUZZLE_STATUS_KEY = ['puzzle-status'] as const

/** Settings (the theme, pieces, board colours, usernames): their key in the offline queue. */
export const SETTINGS_SAVE_KEY = ['settings-save'] as const

/** Called once on the client: lets changes saved on the device send themselves later. */
export function registerOfflineMutations(qc: QueryClient) {
  const fns = mutationFns(qc)
  for (const name of Object.keys(MUTATION_KEYS) as (keyof typeof MUTATION_KEYS)[]) {
    qc.setMutationDefaults([...MUTATION_KEYS[name]], { mutationFn: fns[name] as (v: unknown) => Promise<unknown>, scope: { id: 'schedule' } })
  }
  // A position's dot, and its saves (arrows, notes, edits, levels): the position's id is the dot's own
  // or, for a save, the second part of its key (['puzzle', id]), so one restored from the device knows
  // where it goes.
  qc.setMutationDefaults([...PUZZLE_STATUS_KEY], {
    mutationFn: (v: unknown) => {
      const { puzzle, status } = v as { puzzle: Puzzle; status: LessonStatus }
      return api.updatePuzzle(puzzle.id, { status })
    },
  })
  qc.setMutationDefaults([...SETTINGS_SAVE_KEY], { mutationFn: (patch: unknown) => api.updateUserSettings(patch as api.SettingsPatch) })
  qc.setMutationDefaults(['puzzle'], {
    mutationFn: (patch: unknown, context) => api.updatePuzzle(String(context.mutationKey?.[1] ?? ''), patch as api.PuzzlePatch),
  })
}

/** Schedule changes are sent one at a time, in the order they were made (an undo after its change). */
const IN_ORDER = { id: 'schedule' }

/** Change a cached list at once, and hand back the old one to undo it if the save fails. */
async function patchList<T>(qc: QueryClient, key: readonly unknown[], apply: (list: T[]) => T[]) {
  await qc.cancelQueries({ queryKey: key })
  const prev = qc.getQueryData<T[]>(key)
  qc.setQueryData<T[]>(key, (old) => apply(old ?? []))
  return { key, prev }
}
const restore = (qc: QueryClient) => (_e: unknown, _v: unknown, ctx?: { key: readonly unknown[]; prev?: unknown }[] | { key: readonly unknown[]; prev?: unknown }) => {
  for (const c of Array.isArray(ctx) ? ctx : ctx ? [ctx] : []) if (c.prev !== undefined) qc.setQueryData(c.key, c.prev)
}

export function useScheduleMutations() {
  const qc = useQueryClient()
  const fns = mutationFns(qc)
  const refresh = (...which: (keyof typeof keys)[]) => () =>
    Promise.all(which.map((k) => qc.invalidateQueries({ queryKey: keys[k] as readonly unknown[] })))
  const now = () => new Date().toISOString()

  const addSlot = useMutation({
    mutationKey: MUTATION_KEYS.addSlot,
    scope: IN_ORDER,
    mutationFn: fns.addSlot,
    onMutate: (input) =>
      patchList<ScheduleSlot>(qc, keys.scheduleSlots, (l) =>
        input.id && l.some((x) => x.id === input.id) ? l : [...l, { user_id: '', ends_on: null, next_slot_id: null, ...input, id: input.id ?? pendingId(), created_at: input.created_at ?? now() }],
      ),
    onError: restore(qc),
    onSettled: refresh('scheduleSlots'),
  })
  const updateSlot = useMutation({
    mutationKey: MUTATION_KEYS.updateSlot,
    scope: IN_ORDER,
    mutationFn: fns.updateSlot,
    onMutate: ({ id, patch }) => patchList<ScheduleSlot>(qc, keys.scheduleSlots, (l) => l.map((x) => (x.id === id ? { ...x, ...patch } : x))),
    onError: restore(qc),
    onSettled: refresh('scheduleSlots'),
  })
  const removeSlot = useMutation({
    mutationKey: MUTATION_KEYS.removeSlot,
    scope: IN_ORDER,
    mutationFn: fns.removeSlot,
    onMutate: async (id) => {
      const gone = new Set((qc.getQueryData<ScheduleChange[]>(keys.scheduleChanges) ?? []).filter((c) => c.slot_id === id).map((c) => c.id))
      const ctx: { key: readonly unknown[]; prev?: unknown }[] = [
        await patchList<ScheduleSlot>(qc, keys.scheduleSlots, (l) => l.filter((x) => x.id !== id)),
        await patchList<ScheduleChange>(qc, keys.scheduleChanges, (l) => l.filter((c) => c.slot_id !== id)),
      ]
      // Its changes' reminders go with them, as on the server.
      if (gone.size && qc.getQueryData(keys.reminders)) ctx.push(await patchList<Reminder>(qc, keys.reminders, (l) => l.filter((r) => !r.change_id || !gone.has(r.change_id))))
      return ctx
    },
    onError: restore(qc),
    onSettled: refresh('scheduleSlots', 'scheduleChanges', 'reminders'),
  })

  /**
   * Change or end a regular lesson from a week on (lib/reshape): shown at once by the same rule the
   * server runs, and read back from the server once it's done.
   */
  const reshapeSlot = useMutation({
    mutationKey: MUTATION_KEYS.reshapeSlot,
    scope: IN_ORDER,
    mutationFn: fns.reshapeSlot,
    onMutate: async (v) => {
      await Promise.all([keys.scheduleSlots, keys.scheduleChanges, keys.payments, keys.reminders].map((k) => qc.cancelQueries({ queryKey: k })))
      const prev = {
        slots: qc.getQueryData<ScheduleSlot[]>(keys.scheduleSlots),
        changes: qc.getQueryData<ScheduleChange[]>(keys.scheduleChanges),
        payments: qc.getQueryData<LessonPayment[]>(keys.payments),
        reminders: qc.getQueryData<Reminder[]>(keys.reminders),
      }
      let out
      try {
        out = applyReshape({ slots: prev.slots ?? [], changes: prev.changes ?? [], payments: prev.payments }, v)
      } catch {
        // Ended already on this device's copy: the server decides (and says so if it refuses).
        return []
      }
      const kept = new Set(out.changes.map((c) => c.id))
      qc.setQueryData(keys.scheduleSlots, out.slots)
      qc.setQueryData(keys.scheduleChanges, out.changes)
      if (prev.payments) qc.setQueryData(keys.payments, out.payments)
      const rewrite = new Map((v.reminders ?? []).map((r) => [r.id, r.patch]))
      if (prev.reminders)
        qc.setQueryData(
          keys.reminders,
          prev.reminders.filter((r) => !r.change_id || kept.has(r.change_id)).map((r) => (rewrite.has(r.id) ? { ...r, ...rewrite.get(r.id) } : r)),
        )
      return [
        { key: keys.scheduleSlots, prev: prev.slots },
        { key: keys.scheduleChanges, prev: prev.changes },
        { key: keys.payments, prev: prev.payments },
        { key: keys.reminders, prev: prev.reminders },
      ]
    },
    onError: restore(qc),
    // The paid marks only once none is still being sent (the last mark's settle reads them).
    onSettled: () =>
      Promise.all([
        refresh('scheduleSlots', 'scheduleChanges', 'reminders')(),
        qc.isMutating({ mutationKey: ['payments'] }) === 0 ? qc.invalidateQueries({ queryKey: keys.payments }) : undefined,
      ]),
  })

  const change = useMutation({
    mutationKey: MUTATION_KEYS.change,
    scope: IN_ORDER,
    mutationFn: fns.change,
    // The week shows the change and its reminder straight away, online or not.
    onMutate: async ({ input, id, studentName, slot }) => {
      const tempId = pendingId()
      let changeId = tempId
      const changes = await patchList<ScheduleChange>(qc, keys.scheduleChanges, (l) => {
        const at = l.findIndex((c) => (id ? c.id === id : input.slot_id !== null && c.slot_id === input.slot_id && c.original_date === input.original_date))
        if (at >= 0) {
          changeId = l[at].id
          return l.map((c, i) => (i === at ? { ...c, ...input } : c))
        }
        return [...l, { id: tempId, user_id: '', created_at: now(), ...input }]
      })
      const reminders = await patchList<Reminder>(qc, keys.reminders, (l) => [
        { id: pendingId(), user_id: '', change_id: changeId, done: false, shared_at: null, created_at: now(), ...reminderFor(input, studentName, slot) },
        ...l.filter((r) => !(r.change_id === changeId && !r.done)),
      ])
      return [changes, reminders]
    },
    onError: restore(qc),
    onSettled: refresh('scheduleChanges', 'reminders'),
  })
  /** Put the week back as usual; the change's reminders go with it. */
  const undo = useMutation({
    mutationKey: MUTATION_KEYS.undo,
    scope: IN_ORDER,
    mutationFn: fns.undo,
    onMutate: async ({ id }) => [
      await patchList<ScheduleChange>(qc, keys.scheduleChanges, (l) => l.filter((c) => c.id !== id)),
      await patchList<Reminder>(qc, keys.reminders, (l) => l.filter((r) => r.change_id !== id)),
    ],
    onError: restore(qc),
    onSettled: refresh('scheduleChanges', 'reminders'),
  })

  const updateReminder = useMutation({
    mutationKey: MUTATION_KEYS.updateReminder,
    scope: IN_ORDER,
    mutationFn: fns.updateReminder,
    onMutate: ({ id, patch }) => patchList<Reminder>(qc, keys.reminders, (l) => l.map((r) => (r.id === id ? { ...r, ...patch } : r))),
    onError: restore(qc),
    onSettled: refresh('reminders'),
  })
  const removeReminder = useMutation({
    mutationKey: MUTATION_KEYS.removeReminder,
    scope: IN_ORDER,
    mutationFn: fns.removeReminder,
    onMutate: (id) => patchList<Reminder>(qc, keys.reminders, (l) => l.filter((r) => r.id !== id)),
    onError: restore(qc),
    onSettled: refresh('reminders'),
  })

  const savePlace = useMutation({
    mutationKey: MUTATION_KEYS.savePlace,
    scope: IN_ORDER,
    mutationFn: fns.savePlace,
    onMutate: ({ studentId, patch }) =>
      patchList<StudentPlace>(qc, keys.places, (l) => {
        const prev = l.find((p) => p.student_id === studentId)
        const blank = { address: '', door_code: '', bathroom_code: '', bathroom_note: '', notes: '', hourly_rate: null, extra_codes: [] }
        const next: StudentPlace = { ...blank, ...prev, ...patch, student_id: studentId, user_id: prev?.user_id ?? '', updated_at: now() }
        return [...l.filter((p) => p.student_id !== studentId), next]
      }),
    onError: restore(qc),
    onSettled: refresh('places'),
  })

  return { addSlot, updateSlot, removeSlot, reshapeSlot, change, undo, updateReminder, removeReminder, savePlace }
}

/**
 * A place of its own added (save), changed (update) or deleted: shown at once, kept on the
 * device with no connection (sent even if the app closes in between), in
 * order with the rest of the schedule's changes.
 */
export function useVenueMutations() {
  const qc = useQueryClient()
  const fns = mutationFns(qc)
  const refresh = () => qc.invalidateQueries({ queryKey: keys.venues })
  const save = useMutation({
    mutationKey: MUTATION_KEYS.saveVenue,
    scope: IN_ORDER,
    mutationFn: fns.saveVenue,
    onMutate: (input) =>
      patchList<Venue>(qc, keys.venues, (l) => {
        const at = new Date().toISOString()
        const prev = l.find((v) => v.id === input.id)
        const next: Venue = { user_id: '', created_at: at, ...prev, ...input, updated_at: at }
        return [...l.filter((v) => v.id !== input.id), next].sort((a, b) => a.name.localeCompare(b.name))
      }),
    onError: restore(qc),
    onSettled: refresh,
  })
  // A saved place changed: only what changed goes (see api.updateVenue).
  const update = useMutation({
    mutationKey: MUTATION_KEYS.updateVenue,
    scope: IN_ORDER,
    mutationFn: fns.updateVenue,
    onMutate: ({ id, patch }) =>
      patchList<Venue>(qc, keys.venues, (l) =>
        l.map((v) => (v.id === id ? { ...v, ...patch, updated_at: new Date().toISOString() } : v)).sort((a, b) => a.name.localeCompare(b.name)),
      ),
    onError: restore(qc),
    onSettled: refresh,
  })
  const remove = useMutation({
    mutationKey: MUTATION_KEYS.removeVenue,
    scope: IN_ORDER,
    mutationFn: fns.removeVenue,
    onMutate: (id) => patchList<Venue>(qc, keys.venues, (l) => l.filter((v) => v.id !== id)),
    onError: restore(qc),
    onSettled: refresh,
  })
  return { save, update, remove }
}

/** Open reminders, for the badge on the Schedule button. 0 before the schedule migration has run. */
export function useOpenReminderCount(): number {
  const missing = useScheduleMissing()
  const ready = Boolean(missing.data && missing.data.length === 0)
  const reminders = useReminders(ready)
  return (reminders.data ?? []).filter((r) => !r.done).length
}

/** Whether the paid-lessons table is still to be added (migration 0011). */
export function usePaymentsMissing(enabled = true) {
  return useQuery({ queryKey: keys.paymentsMissing, queryFn: api.paymentsTableMissing, enabled, staleTime: 60 * 60_000 })
}

export function usePayments(enabled = true) {
  const qc = useQueryClient()
  // Not read again while marks are still being sent: the server's copy would lack them, and those
  // lessons would show as owed for a moment (the last mark's settle reads them in the end). Nor
  // while a change to a regular lesson that moves them is.
  const quiet = () => qc.isMutating({ mutationKey: ['payments'] }) === 0 && noReshapeSending(qc)()
  return useQuery({
    queryKey: keys.payments,
    queryFn: api.listPayments,
    enabled,
    retry: 1,
    refetchOnMount: () => quiet(),
    refetchOnWindowFocus: () => quiet(),
    refetchOnReconnect: () => quiet(),
  })
}

/** Mark a lesson paid or not; the tick shows at once (online or not) and rolls back if the save fails. */
export function usePaymentMutations() {
  const qc = useQueryClient()
  const fns = mutationFns(qc)
  // Read the marks again only after the last one in a run is sent: reading between them brings back
  // the server's copy without the later marks, and those lessons flash back to owed (Mark all paid).
  // (The one settling is still counted while it settles, hence > 1.)
  const settle = () => (qc.isMutating({ mutationKey: ['payments'] }) > 1 ? undefined : qc.invalidateQueries({ queryKey: keys.payments }))
  const paid = useMutation({
    mutationKey: MUTATION_KEYS.paid,
    scope: IN_ORDER,
    mutationFn: fns.paid,
    onMutate: (input) =>
      patchList<LessonPayment>(qc, keys.payments, (list) => [
        ...list.filter((p) => p.lesson_key !== input.lesson_key),
        { id: `pending-${input.lesson_key}`, user_id: '', paid_on: todayIso(), created_at: '', ...input },
      ]),
    onError: restore(qc),
    onSettled: settle,
  })
  const unpaid = useMutation({
    mutationKey: MUTATION_KEYS.unpaid,
    scope: IN_ORDER,
    mutationFn: fns.unpaid,
    onMutate: (v) => {
      const lessonKey = typeof v === 'string' ? v : v.lesson_key
      return patchList<LessonPayment>(qc, keys.payments, (list) => list.filter((p) => p.lesson_key !== lessonKey))
    },
    onError: restore(qc),
    onSettled: settle,
  })
  return { paid, unpaid }
}

export type { FolderKind }
