import { useClerk, useUser } from '@clerk/react'
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAppDispatch, useAppSelector } from '../app/hooks'
import { ModelSelector } from '../components/ModelSelector'
import {
  useCreateCoupleMutation,
  useCreateSessionMutation,
  useGetDashboardQuery,
  useJoinCoupleMutation,
  useSubmitHomeworkReflectionMutation,
  useUpdatePreferredModelMutation,
} from '../services/api/mirrorApi'
import { setSelectedModelId } from '../slices/sessionSlice'
import { getApiErrorMessage } from '../utils/api'
import { formatDuration, formatRelativeDate } from '../utils/format'

type ReflectionDraft = {
  completed: boolean
  reflection: string
}

export function DashboardPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const dispatch = useAppDispatch()
  const { signOut } = useClerk()
  const { user } = useUser()
  const authReady = useAppSelector((state) => state.auth.ready)
  const selectedModelId = useAppSelector((state) => state.session.selectedModelId)
  const { data: dashboard, isLoading, error } = useGetDashboardQuery(undefined, {
    skip: !authReady,
    refetchOnMountOrArgChange: true,
  })

  const [createCouple, createCoupleState] = useCreateCoupleMutation()
  const [joinCouple, joinCoupleState] = useJoinCoupleMutation()
  const [updatePreferredModel, updateModelState] = useUpdatePreferredModelMutation()
  const [createSession, createSessionState] = useCreateSessionMutation()
  const [submitHomeworkReflection, homeworkState] = useSubmitHomeworkReflectionMutation()

  const [createForm, setCreateForm] = useState({ displayName: '', email: '' })
  const [joinForm, setJoinForm] = useState({ inviteCode: '', displayName: '', email: '' })
  const [reflectionDrafts, setReflectionDrafts] = useState<Record<string, ReflectionDraft>>({})

  const defaultDisplayName =
    user?.fullName || user?.firstName || user?.username || 'Mirror Partner'
  const defaultEmail = user?.primaryEmailAddress?.emailAddress || ''
  const completedSessionId = ((location.state as { completedSessionId?: string } | null) ?? null)
    ?.completedSessionId

  useEffect(() => {
    if (!user) {
      return
    }

    setCreateForm((current) => ({
      displayName: current.displayName || defaultDisplayName,
      email: current.email || defaultEmail,
    }))
    setJoinForm((current) => ({
      ...current,
      displayName: current.displayName || defaultDisplayName,
      email: current.email || defaultEmail,
    }))
  }, [defaultDisplayName, defaultEmail, user])

  useEffect(() => {
    if (!dashboard) {
      return
    }

    const defaultModel =
      dashboard.couple?.preferredModel ||
      dashboard.models.find((model) => model.isDefault)?.id ||
      dashboard.models[0]?.id ||
      null

    if (defaultModel && !selectedModelId) {
      dispatch(setSelectedModelId(defaultModel))
    }
  }, [dashboard, dispatch, selectedModelId])

  useEffect(() => {
    const assignments = dashboard?.couple?.activeHomeworkGate?.assignments
    if (!assignments || !user?.id) {
      return
    }

    setReflectionDrafts((current) => {
      const next = { ...current }
      let changed = false

      for (const assignment of assignments) {
        if (next[assignment.id]) {
          continue
        }

        const existing = assignment.reflections.find((reflection) => reflection.userId === user.id)
        next[assignment.id] = {
          completed: existing?.completed ?? false,
          reflection: existing?.reflection ?? '',
        }
        changed = true
      }

      return changed ? next : current
    })
  }, [dashboard?.couple?.activeHomeworkGate?.assignments, user?.id])

  const workspaceError =
    createCoupleState.error || joinCoupleState.error || updateModelState.error

  const handleCreateCouple = async () => {
    try {
      await createCouple({
        displayName: createForm.displayName.trim() || defaultDisplayName,
        email: createForm.email.trim() || defaultEmail,
      }).unwrap()
    } catch {
      // Mutation state already exposes the API error to the UI.
    }
  }

  const handleJoinCouple = async () => {
    try {
      await joinCouple({
        inviteCode: joinForm.inviteCode.trim(),
        displayName: joinForm.displayName.trim() || defaultDisplayName,
        email: joinForm.email.trim() || defaultEmail,
      }).unwrap()
    } catch {
      // Mutation state already exposes the API error to the UI.
    }
  }

  const handleSelectModel = async (modelId: string) => {
    dispatch(setSelectedModelId(modelId))
    try {
      await updatePreferredModel({ modelId }).unwrap()
    } catch {
      // Mutation state already exposes the API error to the UI.
    }
  }

  const handleStartSession = async () => {
    try {
      const session = await createSession({
        selectedModel: selectedModelId || dashboard?.couple?.preferredModel,
      }).unwrap()

      navigate(`/sessions/${session.id}`)
    } catch {
      // Mutation state already exposes the API error to the UI.
    }
  }

  const handleSubmitHomework = async (assignmentId: string) => {
    if (!activeHomeworkGate) {
      return
    }

    const draft = reflectionDrafts[assignmentId] ?? { completed: false, reflection: '' }
    try {
      await submitHomeworkReflection({
        sessionId: activeHomeworkGate.sourceSessionId,
        assignmentId,
        completed: draft.completed,
        reflection: draft.reflection.trim(),
      }).unwrap()
    } catch {
      // Mutation state already exposes the API error to the UI.
    }
  }

  if (!authReady || isLoading) {
    return (
      <div className="ambient-shell">
        <div className="mx-auto flex min-h-screen max-w-6xl items-center justify-center px-6 py-10 lg:px-10">
          <div className="glass-panel max-w-xl p-8 text-center">
            <p className="section-kicker">Project Mirror</p>
            <h1 className="mt-4 text-3xl font-semibold">Restoring the couple workspace</h1>
            <p className="mt-4 text-sm leading-7 text-[var(--muted)]">
              Loading your dashboard, models, and stored session history.
            </p>
          </div>
        </div>
      </div>
    )
  }

  if (error || !dashboard) {
    return (
      <div className="ambient-shell">
        <div className="mx-auto flex min-h-screen max-w-6xl items-center justify-center px-6 py-10 lg:px-10">
          <div className="glass-panel max-w-2xl p-8">
            <p className="section-kicker">API connection</p>
            <h1 className="mt-4 text-3xl font-semibold">The dashboard could not reach the backend.</h1>
            <p className="mt-4 text-sm leading-7 text-[var(--muted)]">
              {getApiErrorMessage(
                error,
                'Start the API on port 3000 or set VITE_API_URL if the backend is running somewhere else.',
              )}
            </p>
          </div>
        </div>
      </div>
    )
  }

  const activeHomeworkGate = dashboard.couple?.activeHomeworkGate

  return (
    <div className="ambient-shell">
      <div className="mx-auto max-w-7xl px-6 py-8 lg:px-10">
        <header className="mb-8 flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="section-kicker">Project Mirror</p>
            <h1 className="mt-3 text-4xl font-semibold text-balance">Couple workspace dashboard</h1>
            <p className="mt-3 max-w-3xl text-sm leading-7 text-[var(--muted)]">
              The routing is now connected to real app pages instead of the Tailwind test button.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void signOut()}
            className="rounded-full bg-[var(--accent-strong)] px-5 py-3 text-sm font-semibold text-[#21130c] shadow-[0_15px_40px_rgba(240,170,112,0.35)]"
          >
            Sign out
          </button>
        </header>

        {completedSessionId && (
          <div className="mb-6 rounded-3xl border border-[rgba(141,211,208,0.26)] bg-[rgba(141,211,208,0.12)] p-5 text-sm text-[rgba(221,248,245,0.92)]">
            Session {completedSessionId} was closed and saved.
          </div>
        )}

        {!dashboard.couple ? (
          <div className="grid gap-6 lg:grid-cols-2">
            <section className="glass-panel p-7">
              <p className="section-kicker">Create workspace</p>
              <h2 className="mt-3 text-3xl font-semibold">Open the room for partner A</h2>
              <div className="mt-6 space-y-4">
                <input
                  value={createForm.displayName}
                  onChange={(event) =>
                    setCreateForm((current) => ({ ...current, displayName: event.target.value }))
                  }
                  placeholder="Display name"
                />
                <input
                  type="email"
                  value={createForm.email}
                  onChange={(event) =>
                    setCreateForm((current) => ({ ...current, email: event.target.value }))
                  }
                  placeholder="Email"
                />
              </div>
              {workspaceError && (
                <p className="mt-4 text-sm text-[rgba(255,210,210,0.92)]">
                  {getApiErrorMessage(workspaceError)}
                </p>
              )}
              <button
                type="button"
                onClick={() => void handleCreateCouple()}
                disabled={createCoupleState.isLoading}
                className="mt-6 rounded-full bg-[var(--accent-strong)] px-6 py-3 text-sm font-semibold text-[#21130c] disabled:opacity-60"
              >
                {createCoupleState.isLoading ? 'Creating...' : 'Create couple workspace'}
              </button>
            </section>

            <section className="glass-panel p-7">
              <p className="section-kicker">Join workspace</p>
              <h2 className="mt-3 text-3xl font-semibold">Attach the second partner</h2>
              <div className="mt-6 space-y-4">
                <input
                  value={joinForm.inviteCode}
                  onChange={(event) =>
                    setJoinForm((current) => ({
                      ...current,
                      inviteCode: event.target.value.toUpperCase(),
                    }))
                  }
                  placeholder="Invite code"
                />
                <input
                  value={joinForm.displayName}
                  onChange={(event) =>
                    setJoinForm((current) => ({ ...current, displayName: event.target.value }))
                  }
                  placeholder="Display name"
                />
                <input
                  type="email"
                  value={joinForm.email}
                  onChange={(event) =>
                    setJoinForm((current) => ({ ...current, email: event.target.value }))
                  }
                  placeholder="Email"
                />
              </div>
              {workspaceError && (
                <p className="mt-4 text-sm text-[rgba(255,210,210,0.92)]">
                  {getApiErrorMessage(workspaceError)}
                </p>
              )}
              <button
                type="button"
                onClick={() => void handleJoinCouple()}
                disabled={joinCoupleState.isLoading}
                className="mt-6 rounded-full border border-white/15 px-6 py-3 text-sm font-semibold text-[var(--text)] disabled:opacity-60"
              >
                {joinCoupleState.isLoading ? 'Joining...' : 'Join with invite code'}
              </button>
            </section>
          </div>
        ) : (
          <>
            <div className="grid gap-6 xl:grid-cols-[1.15fr_0.85fr]">
              <section className="glass-panel p-7">
                <p className="section-kicker">Open Door</p>
                <h2 className="mt-3 text-3xl font-semibold">Session launch and model control</h2>
                <div className="mt-8 grid gap-4 md:grid-cols-3">
                  <div className="rounded-3xl border border-white/10 bg-white/5 p-5">
                    <p className="section-kicker">Partners</p>
                    <p className="mt-3 text-2xl font-semibold">
                      {dashboard.couple.partnerB ? '2/2 ready' : '1/2 connected'}
                    </p>
                    <p className="mt-3 text-sm text-[var(--muted)]">
                      Invite code: {dashboard.couple.inviteCode}
                    </p>
                  </div>
                  <div className="rounded-3xl border border-white/10 bg-white/5 p-5">
                    <p className="section-kicker">Memory</p>
                    <p className="mt-3 text-sm leading-7 text-[var(--muted)]">
                      {dashboard.couple.memorySummary || 'No truth report stored yet.'}
                    </p>
                  </div>
                  <div className="rounded-3xl border border-white/10 bg-white/5 p-5">
                    <p className="section-kicker">Sessions</p>
                    <p className="mt-3 text-2xl font-semibold">{dashboard.sessions.length}</p>
                    <p className="mt-3 text-sm text-[var(--muted)]">
                      Stored through the backend API and MongoDB.
                    </p>
                  </div>
                </div>

                <div className="mt-8">
                  <ModelSelector
                    models={dashboard.models}
                    selectedModelId={selectedModelId}
                    onSelect={(modelId) => void handleSelectModel(modelId)}
                  />
                </div>

                <div className="mt-8 flex flex-wrap items-center gap-4">
                  <button
                    type="button"
                    onClick={() => void handleStartSession()}
                    disabled={!dashboard.canStartSession || createSessionState.isLoading}
                    className="rounded-full bg-[var(--accent-strong)] px-6 py-3 text-sm font-semibold text-[#21130c] disabled:opacity-60"
                  >
                    {createSessionState.isLoading ? 'Opening...' : 'Open session room'}
                  </button>
                  {!dashboard.canStartSession && (
                    <p className="text-sm leading-7 text-[var(--muted)]">{dashboard.blockerReason}</p>
                  )}
                  {createSessionState.error && (
                    <p className="text-sm text-[rgba(255,210,210,0.92)]">
                      {getApiErrorMessage(createSessionState.error)}
                    </p>
                  )}
                </div>
              </section>

              <aside className="glass-panel p-7">
                <p className="section-kicker">Couple snapshot</p>
                <div className="mt-6 space-y-4">
                  <div className="rounded-3xl border border-white/10 bg-white/5 p-5">
                    <p className="text-sm uppercase tracking-[0.2em] text-[var(--muted)]">Partner A</p>
                    <p className="mt-3 text-xl font-semibold">{dashboard.couple.partnerA.displayName}</p>
                  </div>
                  <div className="rounded-3xl border border-white/10 bg-white/5 p-5">
                    <p className="text-sm uppercase tracking-[0.2em] text-[var(--muted)]">Partner B</p>
                    <p className="mt-3 text-xl font-semibold">
                      {dashboard.couple.partnerB?.displayName || 'Waiting for partner B'}
                    </p>
                  </div>
                  <div className="rounded-3xl border border-white/10 bg-white/5 p-5">
                    <p className="text-sm uppercase tracking-[0.2em] text-[var(--muted)]">Quick routes</p>
                    <div className="mt-4 flex flex-wrap gap-3">
                      <Link
                        to="/"
                        className="rounded-full border border-white/15 px-4 py-2 text-sm font-semibold text-[var(--text)]"
                      >
                        Landing page
                      </Link>
                    </div>
                  </div>
                </div>
              </aside>
            </div>
            {activeHomeworkGate && (
              <section className="glass-panel mt-6 p-7">
                <p className="section-kicker">Homework gate</p>
                <h2 className="mt-3 text-3xl font-semibold">Reflection unlocks the next session</h2>
                <div className="mt-6 grid gap-5 lg:grid-cols-2">
                  {activeHomeworkGate.assignments.map((assignment) => {
                    const existing = assignment.reflections.find(
                      (reflection) => reflection.userId === user?.id,
                    )
                    const draft = reflectionDrafts[assignment.id] ?? {
                      completed: existing?.completed ?? false,
                      reflection: existing?.reflection ?? '',
                    }

                    return (
                      <article
                        key={assignment.id}
                        className="rounded-3xl border border-white/10 bg-white/5 p-6"
                      >
                        <h3 className="text-xl font-semibold">{assignment.title}</h3>
                        <p className="mt-3 text-sm leading-7 text-[var(--muted)]">
                          {assignment.description}
                        </p>
                        <p className="mt-4 text-sm leading-7 text-[var(--text)]">
                          Prompt: {assignment.reflectionPrompt}
                        </p>
                        <label className="mt-4 flex items-center gap-3 text-sm text-[var(--muted)]">
                          <input
                            type="checkbox"
                            checked={draft.completed}
                            onChange={(event) =>
                              setReflectionDrafts((current) => ({
                                ...current,
                                [assignment.id]: {
                                  completed: event.target.checked,
                                  reflection: current[assignment.id]?.reflection ?? draft.reflection,
                                },
                              }))
                            }
                            className="h-4 w-4"
                          />
                          I completed this assignment
                        </label>
                        <textarea
                          value={draft.reflection}
                          onChange={(event) =>
                            setReflectionDrafts((current) => ({
                              ...current,
                              [assignment.id]: {
                                completed: current[assignment.id]?.completed ?? draft.completed,
                                reflection: event.target.value,
                              },
                            }))
                          }
                          rows={5}
                          className="mt-4"
                          placeholder="Write the reflection you want stored for this assignment."
                        />
                        <p className="mt-4 text-xs uppercase tracking-[0.2em] text-[var(--muted)]">
                          {assignment.reflections.length}/{activeHomeworkGate.requiredReflections} submitted
                          {existing ? ` - Last saved ${formatRelativeDate(existing.submittedAt)}` : ''}
                        </p>
                        <button
                          type="button"
                          onClick={() => void handleSubmitHomework(assignment.id)}
                          disabled={homeworkState.isLoading}
                          className="mt-5 rounded-full border border-white/15 px-5 py-3 text-sm font-semibold text-[var(--text)] disabled:opacity-60"
                        >
                          {homeworkState.isLoading ? 'Saving...' : 'Save reflection'}
                        </button>
                      </article>
                    )
                  })}
                </div>
                {homeworkState.error && (
                  <p className="mt-5 text-sm text-[rgba(255,210,210,0.92)]">
                    {getApiErrorMessage(homeworkState.error)}
                  </p>
                )}
              </section>
            )}

            <section className="glass-panel mt-6 p-7">
              <p className="section-kicker">Session history</p>
              <h2 className="mt-3 text-3xl font-semibold">Stored reports and open rooms</h2>
              {dashboard.sessions.length === 0 ? (
                <div className="mt-6 rounded-3xl border border-dashed border-white/10 p-6 text-sm leading-7 text-[var(--muted)]">
                  No sessions have been stored yet. Open one above to test the end-to-end route into the
                  live room.
                </div>
              ) : (
                <div className="mt-6 grid gap-5 lg:grid-cols-2">
                  {dashboard.sessions.map((session) => (
                    <article key={session.id} className="rounded-3xl border border-white/10 bg-white/5 p-6">
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div>
                          <p className="text-sm uppercase tracking-[0.2em] text-[var(--muted)]">
                            {session.status}
                          </p>
                          <h3 className="mt-2 text-xl font-semibold">{session.selectedModel}</h3>
                        </div>
                        <Link
                          to={`/sessions/${session.id}`}
                          className="rounded-full border border-white/15 px-4 py-2 text-sm font-semibold text-[var(--text)]"
                        >
                          Open session
                        </Link>
                      </div>
                      <div className="mt-5 grid gap-3 sm:grid-cols-3">
                        <div>
                          <p className="text-xs uppercase tracking-[0.2em] text-[var(--muted)]">Started</p>
                          <p className="mt-2 text-sm text-[var(--text)]">{formatRelativeDate(session.startedAt)}</p>
                        </div>
                        <div>
                          <p className="text-xs uppercase tracking-[0.2em] text-[var(--muted)]">Duration</p>
                          <p className="mt-2 text-sm text-[var(--text)]">{formatDuration(session.metrics.durationMs)}</p>
                        </div>
                        <div>
                          <p className="text-xs uppercase tracking-[0.2em] text-[var(--muted)]">Interventions</p>
                          <p className="mt-2 text-sm text-[var(--text)]">{session.metrics.interventionCount}</p>
                        </div>
                      </div>
                      <p className="mt-5 text-sm leading-7 text-[var(--muted)]">
                        {session.report?.truthSummary ||
                          'This room is still open or has not produced a truth report yet.'}
                      </p>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  )
}
