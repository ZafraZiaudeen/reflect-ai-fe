import { Link, Navigate, useParams } from 'react-router-dom'
import { useAppSelector } from '../app/hooks'
import { SessionRoom } from '../components/SessionRoom'
import { useGetSessionQuery } from '../services/api/mirrorApi'
import { getApiErrorMessage } from '../utils/api'

export function SessionPage() {
  const { sessionId } = useParams<{ sessionId: string }>()
  const authReady = useAppSelector((state) => state.auth.ready)
  const { data: session, isLoading, error } = useGetSessionQuery(sessionId ?? '', {
    skip: !sessionId || !authReady,
    pollingInterval: 3000,
  })

  if (!sessionId) {
    return <Navigate to="/app" replace />
  }

  return (
    <div className="ambient-shell">
      <div className="mx-auto max-w-7xl px-6 py-8 lg:px-10">
        <div className="mb-6">
          <Link to="/app" className="text-sm uppercase tracking-[0.2em] text-[var(--muted)]">
            Back to dashboard
          </Link>
        </div>

        {!authReady || isLoading ? (
          <div className="glass-panel p-8 text-sm text-[var(--muted)]">Loading session room...</div>
        ) : error ? (
          <div className="glass-panel p-8 text-sm leading-7 text-[var(--muted)]">
            {getApiErrorMessage(
              error,
              'The session could not be loaded from the backend.',
            )}
          </div>
        ) : !session ? (
          <div className="glass-panel p-8 text-sm leading-7 text-[var(--muted)]">
            No session data was returned for this route.
          </div>
        ) : (
          <SessionRoom session={session} />
        )}
      </div>
    </div>
  )
}
