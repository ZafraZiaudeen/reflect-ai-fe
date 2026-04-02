import { Link, Navigate, useParams } from 'react-router-dom'
import { useAppSelector } from '../app/hooks'
import { SessionRoom } from '../components/SessionRoom'
import { useGetSessionQuery } from '../services/api/mirrorApi'
import { getApiErrorMessage } from '../utils/api'
import { formatDuration, formatRelativeDate } from '../utils/format'

export function SessionPage() {
  const { sessionId } = useParams<{ sessionId: string }>()
  const authReady = useAppSelector((state) => state.auth.ready)
  const isAuthenticated = useAppSelector((state) => state.auth.isAuthenticated)
  const { data: session, isLoading, error } = useGetSessionQuery(sessionId ?? '', {
    skip: !sessionId || !authReady || !isAuthenticated,
    pollingInterval: 1500,
    refetchOnFocus: true,
    refetchOnReconnect: true,
  })

  if (!sessionId) {
    return <Navigate to="/app" replace />
  }

  return (
    <div className="open-door-shell">
      <div className="mx-auto max-w-6xl px-6 py-8 lg:px-10">
        <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="section-kicker text-[rgba(213,226,232,0.7)]">Project Mirror</p>
            <h1 className="mt-3 text-3xl font-semibold text-white">Live room</h1>
            <p className="mt-3 text-sm leading-7 text-[rgba(233,239,244,0.68)]">
              Dark stage, single primary action, and a hidden transcript unless you need it.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              to="/app"
              className="btn-ghost border-[rgba(213,226,232,0.22)] bg-[rgba(213,226,232,0.08)] text-white"
            >
              Back to dashboard
            </Link>
            {session && (
              <div className="rounded-full border border-[rgba(213,226,232,0.16)] bg-[rgba(213,226,232,0.08)] px-4 py-2 text-sm text-[rgba(244,247,250,0.88)]">
                {session.selectedModel} | {formatRelativeDate(session.startedAt)} |{' '}
                {formatDuration(session.metrics.durationMs)}
              </div>
            )}
          </div>
        </header>

        {!authReady || !isAuthenticated || isLoading ? (
          <div className="glass-panel p-8 text-sm text-[var(--muted)]">
            Authenticating and restoring the room...
          </div>
        ) : error ? (
          <div className="glass-panel p-8 text-sm leading-7 text-[var(--muted)]">
            {getApiErrorMessage(error, 'The session could not be loaded from the backend.')}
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
