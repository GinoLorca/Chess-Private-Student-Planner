import { lazy, Suspense } from 'react'
import { HashRouter, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './auth/AuthProvider'
import { ProtectedRoute } from './auth/ProtectedRoute'
import { PieceSetProvider, PublicVisualsProvider } from './state/PieceSetContext'
import { AppearanceProvider, QueryProvider } from './app/providers'
import { LoadingPage } from './components/ui/Page'
import { decodeSolve } from './lib/shareSolve'
import { OfflineBar } from './components/ui/OfflineBar'
import { SaveErrorBar } from './components/ui/SaveErrorBar'
import { Prefetcher } from './app/Prefetcher'
import { ResumeTracker } from './app/ResumeTracker'
import { PrivateFolderGate } from './app/PrivateFolderGate'
import { ReminderSweep } from './components/schedule/ReminderSweep'
import { SpeedCheckPanel } from './components/ui/SpeedCheckPanel'
import { PullToRefresh } from './components/ui/PullToRefresh'

// Each screen loads on demand so the first paint on an iPad only pulls the
// student list, not the editor and its drag-and-drop machinery.
const DashboardPage = lazy(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })))
const StudentPage = lazy(() => import('./pages/StudentPage').then((m) => ({ default: m.StudentPage })))
const NotesPage = lazy(() => import('./pages/NotesPage').then((m) => ({ default: m.NotesPage })))
const LessonPlanListPage = lazy(() =>
  import('./pages/LessonPlanListPage').then((m) => ({ default: m.LessonPlanListPage })),
)
const LessonPlanDetailPage = lazy(() =>
  import('./pages/LessonPlanDetailPage').then((m) => ({ default: m.LessonPlanDetailPage })),
)
const PuzzlePage = lazy(() => import('./pages/PuzzlePage').then((m) => ({ default: m.PuzzlePage })))
const PuzzleEditorPage = lazy(() => import('./pages/PuzzleEditorPage').then((m) => ({ default: m.PuzzleEditorPage })))
const AnnotatePage = lazy(() => import('./pages/AnnotatePage').then((m) => ({ default: m.AnnotatePage })))
const LibraryPage = lazy(() => import('./pages/LibraryPage').then((m) => ({ default: m.LibraryPage })))
const PuzzleLinkPage = lazy(() => import('./pages/PuzzleLinkPage').then((m) => ({ default: m.PuzzleLinkPage })))
const LessonViewPage = lazy(() => import('./pages/LessonViewPage').then((m) => ({ default: m.LessonViewPage })))
const LessonSheetPage = lazy(() => import('./pages/LessonSheetPage').then((m) => ({ default: m.LessonSheetPage })))
const SchedulePage = lazy(() => import('./pages/SchedulePage').then((m) => ({ default: m.SchedulePage })))
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })))
const TeachPage = lazy(() => import('./pages/TeachPage').then((m) => ({ default: m.TeachPage })))
const DeconstructPage = lazy(() => import('./pages/DeconstructPage').then((m) => ({ default: m.DeconstructPage })))
const AnalysisPage = lazy(() => import('./pages/AnalysisPage').then((m) => ({ default: m.AnalysisPage })))
const SolveSharePage = lazy(() => import('./pages/SolveSharePage').then((m) => ({ default: m.SolveSharePage })))
const WatchSolvePage = lazy(() => import('./pages/WatchSolvePage').then((m) => ({ default: m.WatchSolvePage })))

const lesson = '/students/:studentId/lessons/:lessonPlanId'

function App() {
  // A student link (#/solve/…) opens with no account: just that puzzle, on the default look.
  if (window.location.hash.startsWith('#/solve/')) {
    // In the coach's look, as the link carries it.
    const look = decodeSolve(window.location.hash.slice('#/solve/'.length).split(/[?#/]/)[0])?.look
    return (
      <AppearanceProvider>
        <PublicVisualsProvider look={look}>
          <HashRouter>
            <Suspense fallback={<LoadingPage />}>
              <Routes>
                <Route path="/solve/:code" element={<SolveSharePage />} />
              </Routes>
            </Suspense>
          </HashRouter>
        </PublicVisualsProvider>
      </AppearanceProvider>
    )
  }
  return (
    <AppearanceProvider>
      <QueryProvider>
        <AuthProvider>
          <ProtectedRoute>
            <PieceSetProvider>
              <HashRouter>
                <OfflineBar />
                <SaveErrorBar />
                <ResumeTracker />
                <PrivateFolderGate />
                <Prefetcher />
                <ReminderSweep />
                <SpeedCheckPanel />
                <PullToRefresh>
                <Suspense fallback={<LoadingPage />}>
                  <Routes>
                    <Route path="/" element={<DashboardPage />} />
                    <Route path="/settings" element={<SettingsPage />} />
                    <Route path="/schedule" element={<SchedulePage />} />
                    <Route path="/library" element={<LibraryPage />} />
                    <Route path="/teach" element={<TeachPage />} />
                    <Route path="/analysis" element={<AnalysisPage />} />
                    <Route path="/p/:puzzleId" element={<PuzzleLinkPage />} />
                    <Route path="/watch/:code" element={<WatchSolvePage />} />
                    <Route path="/students/:studentId" element={<StudentPage />} />
                    <Route path="/students/:studentId/notes/:folderKind" element={<NotesPage />} />
                    <Route path="/students/:studentId/lessons" element={<LessonPlanListPage />} />
                    <Route path={lesson} element={<LessonPlanDetailPage />} />
                    <Route path={`${lesson}/annotate`} element={<AnnotatePage />} />
                    <Route path={`${lesson}/puzzles/:puzzleId`} element={<PuzzlePage />} />
                    <Route path={`${lesson}/puzzles/:puzzleId/edit`} element={<PuzzleEditorPage />} />
                    <Route path={`${lesson}/puzzles/:puzzleId/deconstruct`} element={<DeconstructPage />} />
                    <Route path={`${lesson}/puzzles/:puzzleId/levels/:level/edit`} element={<PuzzleEditorPage />} />
                    <Route path={`${lesson}/present`} element={<LessonViewPage mode="present" />} />
                    <Route path={`${lesson}/coach`} element={<LessonViewPage mode="coach" />} />
                    <Route path={`${lesson}/learn`} element={<LessonViewPage mode="learn" />} />
                    <Route path={`${lesson}/sheet`} element={<LessonSheetPage />} />
                  </Routes>
                </Suspense>
                </PullToRefresh>
              </HashRouter>
            </PieceSetProvider>
          </ProtectedRoute>
        </AuthProvider>
      </QueryProvider>
    </AppearanceProvider>
  )
}

export default App
