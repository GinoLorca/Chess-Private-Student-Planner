import type { ReactNode } from 'react'
import { useAuth } from './AuthProvider'
import { LoginPage } from './LoginPage'
import { LoadingPage } from '../components/ui/Page'

export function ProtectedRoute({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth()
  if (loading) return <LoadingPage />
  if (!session) {
    // A coach's Watch link (#/watch/…) sent to a student opens as the student's page (#/solve/…, the same
    // puzzle): the Watch page itself (with the answer) stays behind the login.
    if (window.location.hash.startsWith('#/watch/')) {
      window.history.replaceState(null, '', window.location.href.replace('#/watch/', '#/solve/'))
      window.location.reload()
      return <LoadingPage />
    }
    return <LoginPage />
  }
  return <>{children}</>
}
