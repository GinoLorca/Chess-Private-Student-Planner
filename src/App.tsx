import { lazy, Suspense, useEffect, type ReactNode } from 'react'
import { HashRouter, Route, Routes, useLocation } from 'react-router-dom'
import { AuthProvider } from './auth/AuthProvider'
import { ProtectedRoute } from './auth/ProtectedRoute'
import { PieceSetProvider, PublicVisualsProvider } from './state/PieceSetContext'
import { AppearanceProvider, QueryProvider } from './app/providers'
import { LoadingPage } from './components/ui/Page'
import { ScreenBoundary } from './components/ui/ScreenBoundary'
import { readLiveLink } from './lib/live/room'
import { decodeSolve } from './lib/shareSolve'
import { OfflineBar } from './components/ui/OfflineBar'
import { SaveErrorBar } from './components/ui/SaveErrorBar'
import { LiveKeeper } from './app/LiveKeeper'
import { Prefetcher } from './app/Prefetcher'
import { ResumeTracker } from './app/ResumeTracker'
import { PrivateFolderGate } from './app/PrivateFolderGate'
import { ReminderSweep } from './components/schedule/ReminderSweep'
import { SpeedCheckPanel } from './components/ui/SpeedCheckPanel'
import { PullToRefresh } from './components/ui/PullToRefresh'

// Each screen loads on demand so the first paint on an iPad only pulls the
// student list, not the editor and its drag-and-drop machinery.
const loads: (() => Promise<unknown>)[] = []
const screen: typeof lazy = (load) => {
  loads.push(load)
  return lazy(load)
}
/** All of them now, for a live lesson. One that can't be had is asked for again when it's opened. */
const loadScreens = () => void Promise.allSettled(loads.map((load) => load()))

const DashboardPage = screen(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })))
const StudentPage = screen(() => import('./pages/StudentPage').then((m) => ({ default: m.StudentPage })))
const NotesPage = screen(() => import('./pages/NotesPage').then((m) => ({ default: m.NotesPage })))
const LessonPlanListPage = screen(() =>
  import('./pages/LessonPlanListPage').then((m) => ({ default: m.LessonPlanListPage })),
)
const LessonPlanDetailPage = screen(() =>
  import('./pages/LessonPlanDetailPage').then((m) => ({ default: m.LessonPlanDetailPage })),
)
const PuzzlePage = screen(() => import('./pages/PuzzlePage').then((m) => ({ default: m.PuzzlePage })))
const PuzzleEditorPage = screen(() => import('./pages/PuzzleEditorPage').then((m) => ({ default: m.PuzzleEditorPage })))
const AnnotatePage = screen(() => import('./pages/AnnotatePage').then((m) => ({ default: m.AnnotatePage })))
const LibraryPage = screen(() => import('./pages/LibraryPage').then((m) => ({ default: m.LibraryPage })))
const PuzzleLinkPage = screen(() => import('./pages/PuzzleLinkPage').then((m) => ({ default: m.PuzzleLinkPage })))
const LessonViewPage = screen(() => import('./pages/LessonViewPage').then((m) => ({ default: m.LessonViewPage })))
const LessonSheetPage = screen(() => import('./pages/LessonSheetPage').then((m) => ({ default: m.LessonSheetPage })))
const SchedulePage = screen(() => import('./pages/SchedulePage').then((m) => ({ default: m.SchedulePage })))
const SettingsPage = screen(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })))
const TeachPage = screen(() => import('./pages/TeachPage').then((m) => ({ default: m.TeachPage })))
const DeconstructPage = screen(() => import('./pages/DeconstructPage').then((m) => ({ default: m.DeconstructPage })))
const AnalysisPage = screen(() => import('./pages/AnalysisPage').then((m) => ({ default: m.AnalysisPage })))
const SolveSharePage = lazy(() => import('./pages/SolveSharePage').then((m) => ({ default: m.SolveSharePage })))
const LiveStudentPage = lazy(() => import('./pages/LiveStudentPage').then((m) => ({ default: m.LiveStudentPage })))
const LivePage = screen(() => import('./pages/LivePage').then((m) => ({ default: m.LivePage })))
const WatchSolvePage = screen(() => import('./pages/WatchSolvePage').then((m) => ({ default: m.WatchSolvePage })))

const lesson = '/students/:studentId/lessons/:lessonPlanId'

/** One that breaks doesn't take the rest of the app with it. */
function Screens({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  return (
    <ScreenBoundary at={pathname}>
      <Suspense fallback={<LoadingPage />}>{children}</Suspense>
    </ScreenBoundary>
  )
}

/** The connection went just as a student's page was opening: says so, and opens it again once the server answers. */
function BoardNotLoaded() {
  useEffect(() => {
    const again = window.setInterval(() => void fetch(window.location.pathname, { cache: 'no-store' }).then((answer) => answer.ok && window.location.reload()).catch(() => undefined), 4000)
    return () => window.clearInterval(again)
  }, [])
  return (
    <main className="grid min-h-svh place-items-center px-6 text-center">
      <p role="status" className="text-[17px] text-on-bg">Your board couldn’t load. Check your internet. Trying again…</p>
    </main>
  )
}

function App() {
  // A student link (#/solve/…) opens with no account: just that puzzle, on the default look.
  if (`${window.location.hash}/`.startsWith('#/solve/')) {
    const code = window.location.hash.slice('#/solve/'.length).split(/[?#/]/)[0]
    // Or the board of their live lesson.
    const lesson = readLiveLink(code)
    if (lesson) {
      return (
        <AppearanceProvider>
          <ScreenBoundary fallback={<BoardNotLoaded />}>
            <Suspense fallback={<LoadingPage />}>
              <LiveStudentPage {...lesson} />
            </Suspense>
          </ScreenBoundary>
        </AppearanceProvider>
      )
    }
    // In the coach's look, as the link carries it.
    const look = decodeSolve(code)?.look
    return (
      <AppearanceProvider>
        <PublicVisualsProvider look={look}>
          <HashRouter>
            <Suspense fallback={<LoadingPage />}>
              <Routes>
                <Route path="/solve/:code" element={<SolveSharePage />} />
                {/* Cut off when it was copied: the page says the link isn't complete. */}
                <Route path="*" element={<SolveSharePage />} />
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
                <ScreenBoundary fallback={null}>
                  <LiveKeeper loadScreens={loadScreens} />
                </ScreenBoundary>
                <OfflineBar />
                <SaveErrorBar />
                <ResumeTracker />
                <PrivateFolderGate />
                <Prefetcher />
                <ReminderSweep />
                <SpeedCheckPanel />
                <PullToRefresh>
                <Screens>
                  <Routes>
                    <Route path="/" element={<DashboardPage />} />
                    <Route path="/settings" element={<SettingsPage />} />
                    <Route path="/schedule" element={<SchedulePage />} />
                    <Route path="/library" element={<LibraryPage />} />
                    <Route path="/teach" element={<TeachPage />} />
                    <Route path="/analysis" element={<AnalysisPage />} />
                    <Route path="/p/:puzzleId" element={<PuzzleLinkPage />} />
                    <Route path="/watch/:code" element={<WatchSolvePage />} />
                    <Route path="/live" element={<LivePage />} />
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
                </Screens>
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
