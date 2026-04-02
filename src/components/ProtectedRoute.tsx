import { useAuth } from '@clerk/react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAppSelector } from '../app/hooks'

export function ProtectedRoute() {
  const { isLoaded, userId } = useAuth()
  const location = useLocation()
  const authReady = useAppSelector((state) => state.auth.ready)

  if (!isLoaded || (userId && !authReady)) {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] flex items-center justify-center">
        <div className="glass-panel max-w-md p-8 text-center">
          <p className="text-sm uppercase tracking-[0.3em] text-[var(--muted)]">Project Mirror</p>
          <h1 className="mt-3 text-3xl font-semibold text-balance">Restoring your workspace</h1>
        </div>
      </div>
    )
  }

  if (!userId) {
    const redirectPath = `${location.pathname}${location.search}${location.hash}`
    const search = new URLSearchParams()

    if (redirectPath && redirectPath !== '/') {
      search.set('redirect', redirectPath)
    }

    return <Navigate to={`/sign-in${search.toString() ? `?${search.toString()}` : ''}`} replace />
  }

  return <Outlet />
}
