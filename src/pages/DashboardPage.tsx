import { useAuth, useClerk, useUser } from '@clerk/react'
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useAppDispatch, useAppSelector } from '../app/hooks'
import { AppSidebar } from '../components/AppSidebar'
import { ModelSelector } from '../components/ModelSelector'
import {
  useCreateCoupleMutation,
  useCreateSessionMutation,
  useGetDashboardQuery,
  useJoinCoupleMutation,
  useLeaveWorkspaceMutation,
  useRemovePartnerMutation,
  useSendWorkspaceInviteMutation,
  useSubmitHomeworkReflectionMutation,
  useUpdatePreferredModelMutation,
} from '../services/api/mirrorApi'
import { setSelectedModelId } from '../slices/sessionSlice'
import { getApiErrorMessage } from '../utils/api'
import { formatDuration, formatRelativeDate } from '../utils/format'

type ReflectionDraft = {
  completed: boolean
  reflection: string
  dirty: boolean
  saving: boolean
  saved: boolean
  error: string | null
  lastServerSubmittedAt: string | null
}

const createReflectionDraft = (existing?: {
  completed?: boolean
  reflection?: string
  submittedAt?: string
}): ReflectionDraft => ({
  completed: existing?.completed ?? false,
  reflection: existing?.reflection ?? '',
  dirty: false,
  saving: false,
  saved: Boolean(existing?.submittedAt),
  error: null,
  lastServerSubmittedAt: existing?.submittedAt ?? null,
})

export function DashboardPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const dispatch = useAppDispatch()
  const { signOut } = useClerk()
  const { user, isLoaded: isUserLoaded } = useUser()
  const { userId } = useAuth()
  const selectedModelId = useAppSelector((state) => state.session.selectedModelId)
  const { data: dashboard, isLoading, error } = useGetDashboardQuery(undefined, {
    skip: !isUserLoaded || !userId,
    refetchOnMountOrArgChange: true,
    pollingInterval: 1500,
    refetchOnFocus: true,
    refetchOnReconnect: true,
  })

  const [createCouple, createCoupleState] = useCreateCoupleMutation()
  const [joinCouple, joinCoupleState] = useJoinCoupleMutation()
  const [sendWorkspaceInvite, sendWorkspaceInviteState] = useSendWorkspaceInviteMutation()
  const [removePartner, removePartnerState] = useRemovePartnerMutation()
  const [leaveWorkspace, leaveWorkspaceState] = useLeaveWorkspaceMutation()
  const [updatePreferredModel, updateModelState] = useUpdatePreferredModelMutation()
  const [createSession, createSessionState] = useCreateSessionMutation()
  const [submitHomeworkReflection] = useSubmitHomeworkReflectionMutation()

  const [createForm, setCreateForm] = useState({ displayName: '', email: '' })
  const [joinForm, setJoinForm] = useState({ inviteCode: '', displayName: '', email: '' })
  const [inviteForm, setInviteForm] = useState({ email: '', recipientName: '' })
  const [reflectionDrafts, setReflectionDrafts] = useState<Record<string, ReflectionDraft>>({})

  const defaultDisplayName =
    user?.fullName || user?.firstName || user?.username || 'Mirror Partner'
  const defaultEmail = user?.primaryEmailAddress?.emailAddress || ''
  const inviteCodeFromLink = searchParams.get('invite')?.trim().toUpperCase() || ''
  const inviteEmailFromLink = searchParams.get('email')?.trim() || ''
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
      inviteCode: current.inviteCode || inviteCodeFromLink,
      displayName: current.displayName || defaultDisplayName,
      email: current.email || inviteEmailFromLink || defaultEmail,
    }))
  }, [defaultDisplayName, defaultEmail, inviteCodeFromLink, inviteEmailFromLink, user])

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
        const existing = assignment.reflections.find((reflection) => reflection.userId === user.id)
        const serverDraft = createReflectionDraft(existing)
        const currentDraft = next[assignment.id]

        if (!currentDraft) {
          next[assignment.id] = serverDraft
          changed = true
          continue
        }

        if (currentDraft.dirty || currentDraft.saving) {
          continue
        }

        const shouldSyncFromServer =
          currentDraft.lastServerSubmittedAt !== serverDraft.lastServerSubmittedAt ||
          currentDraft.completed !== serverDraft.completed ||
          currentDraft.reflection !== serverDraft.reflection ||
          currentDraft.saved !== serverDraft.saved

        if (shouldSyncFromServer) {
          next[assignment.id] = serverDraft
          changed = true
        }
      }

      return changed ? next : current
    })
  }, [dashboard?.couple?.activeHomeworkGate?.assignments, user?.id])

  useEffect(() => {
    const pendingInvitation = dashboard?.couple?.pendingInvitation
    if (!pendingInvitation) {
      return
    }

    setInviteForm((current) => ({
      email: current.email || pendingInvitation.email,
      recipientName: current.recipientName || pendingInvitation.recipientName || '',
    }))
  }, [dashboard?.couple?.pendingInvitation])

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

      navigate('/app', { replace: true })
    } catch {
      // Mutation state already exposes the API error to the UI.
    }
  }

  const handleSendWorkspaceInvite = async () => {
    try {
      await sendWorkspaceInvite({
        email: inviteForm.email.trim(),
        recipientName: inviteForm.recipientName.trim() || undefined,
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
    if (resumableSession) {
      navigate(`/app/sessions/${resumableSession.id}`)
      return
    }

    try {
      const session = await createSession({
        selectedModel: selectedModelId || dashboard?.couple?.preferredModel,
      }).unwrap()

      navigate(`/app/sessions/${session.id}`)
    } catch {
      // Mutation state already exposes the API error to the UI.
    }
  }

  const activeHomeworkGate = dashboard?.couple?.activeHomeworkGate

  const updateReflectionDraft = (
    assignmentId: string,
    nextValue: Partial<Pick<ReflectionDraft, 'completed' | 'reflection'>>,
  ) => {
    setReflectionDrafts((current) => {
      const existingDraft = current[assignmentId] ?? createReflectionDraft()
      return {
        ...current,
        [assignmentId]: {
          ...existingDraft,
          ...nextValue,
          dirty: true,
          saving: false,
          saved: false,
          error: null,
        },
      }
    })
  }

  const handleSubmitHomework = async (assignmentId: string) => {
    if (!activeHomeworkGate) {
      return
    }
    const draft = reflectionDrafts[assignmentId] ?? createReflectionDraft()
    if (draft.saving) {
      return
    }

    setReflectionDrafts((current) => ({
      ...current,
      [assignmentId]: {
        ...(current[assignmentId] ?? createReflectionDraft()),
        saving: true,
        error: null,
      },
    }))

    try {
      const couple = await submitHomeworkReflection({
        sessionId: activeHomeworkGate.sourceSessionId,
        assignmentId,
        completed: draft.completed,
        reflection: draft.reflection.trim(),
      }).unwrap()

      const savedReflection =
        couple.activeHomeworkGate?.assignments
          .find((assignment) => assignment.id === assignmentId)
          ?.reflections.find((reflection) => reflection.userId === user?.id) ?? null

      setReflectionDrafts((current) => ({
        ...current,
        [assignmentId]: {
          completed: savedReflection?.completed ?? draft.completed,
          reflection: savedReflection?.reflection ?? draft.reflection,
          dirty: false,
          saving: false,
          saved: true,
          error: null,
          lastServerSubmittedAt: savedReflection?.submittedAt ?? current[assignmentId]?.lastServerSubmittedAt ?? null,
        },
      }))
    } catch (submissionError) {
      setReflectionDrafts((current) => ({
        ...current,
        [assignmentId]: {
          ...(current[assignmentId] ?? draft),
          saving: false,
          saved: false,
          error: getApiErrorMessage(submissionError as Parameters<typeof getApiErrorMessage>[0]),
        },
      }))
    }
  }

  const handleRemovePartner = async () => {
    if (!window.confirm('Remove the second partner from this workspace? They can only come back with a new invite code.')) {
      return
    }

    try {
      await removePartner().unwrap()
    } catch {
      // Mutation state already exposes the API error to the UI.
    }
  }

  const handleLeaveWorkspace = async () => {
    if (!window.confirm('Leave this workspace? You will lose access until someone invites you back.')) {
      return
    }

    try {
      await leaveWorkspace().unwrap()
      navigate('/app', { replace: true })
    } catch {
      // Mutation state already exposes the API error to the UI.
    }
  }

  if (!isUserLoaded || !userId || isLoading) {
    return (
      <div className="ambient-shell">
        <div className="mx-auto flex min-h-screen max-w-6xl items-center justify-center px-6 py-10 lg:px-10">
          <div className="glass-panel max-w-xl p-8 text-center">
            <p className="section-kicker">Project Mirror</p>
            <h1 className="mt-4 text-3xl font-semibold">Restoring your shared workspace</h1>
            <p className="mt-4 text-sm leading-7 text-[var(--muted)]">
              Authenticating your session, loading partner details, and restoring the saved room state.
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
            <h1 className="mt-4 text-3xl font-semibold">The workspace could not reach the backend.</h1>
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

  const latestSession = dashboard.sessions[0]
  const partnerConnected = Boolean(dashboard.couple?.partnerB)
  const resumableSession =
    latestSession && latestSession.status !== 'completed' && partnerConnected ? latestSession : null

  if (!dashboard.couple) {
    return (
      <div className="ambient-shell">
        <div className="mx-auto max-w-7xl px-6 py-8 lg:px-10">
          <div className="grid gap-6 xl:grid-cols-[280px_minmax(0,1fr)]">
            <AppSidebar
              eyebrow="Navigation"
              title="Workspace setup"
              description="Start with one clear action. You can either open a new workspace or join one you were invited to."
              items={[
                {
                  href: '#create-workspace',
                  label: 'Create workspace',
                  description: 'Open the shared room as the first partner.',
                },
                {
                  href: '#join-workspace',
                  label: 'Join workspace',
                  description: 'Use the invitation link or invite code to join.',
                },
                {
                  to: '/',
                  end: true,
                  label: 'Home',
                  description: 'Return to the calmer public landing page.',
                },
              ]}
              meta={
                <div className="status-banner p-4">
                  <p className="section-kicker">Three easy steps</p>
                  <p className="mt-3 text-sm leading-7 text-[var(--text)]">
                    1. Create the workspace. 2. Send the partner invitation from the dashboard. 3.
                    Your partner signs in and joins the same room.
                  </p>
                </div>
              }
              footer={
                <button type="button" onClick={() => void signOut()} className="btn-ghost w-full">
                  Sign out
                </button>
              }
            />

            <main className="space-y-6">
              <section className="glass-panel p-8 lg:p-10">
                <p className="section-kicker">Shared workspace</p>
                <h1 className="mt-4 text-4xl font-semibold text-balance lg:text-5xl">
                  Set up the room first, then invite the other partner in.
                </h1>
                <p className="mt-4 max-w-3xl text-sm leading-8 text-[var(--muted)] lg:text-base">
                  The app now supports sending a workspace invitation by email after you create the
                  room, so you do not have to manually explain the join flow.
                </p>
              </section>

              <section id="create-workspace" className="glass-panel p-8">
                <p className="section-kicker">Create workspace</p>
                <h2 className="mt-3 text-3xl font-semibold">Open the shared room as partner one</h2>
                <div className="mt-6 grid gap-4 lg:grid-cols-2">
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
                {createCoupleState.error && (
                  <p className="mt-4 text-sm text-[var(--danger)]">
                    {getApiErrorMessage(createCoupleState.error)}
                  </p>
                )}
                <div className="mt-6 flex flex-wrap items-center gap-4">
                  <button
                    type="button"
                    onClick={() => void handleCreateCouple()}
                    disabled={createCoupleState.isLoading}
                    className="btn-primary"
                  >
                    {createCoupleState.isLoading ? 'Creating workspace...' : 'Create workspace'}
                  </button>
                  <p className="text-sm leading-7 text-[var(--muted)]">
                    After creation, you will see an "Invite partner" section inside the dashboard.
                  </p>
                </div>
              </section>

              <section id="join-workspace" className="glass-panel p-8">
                <p className="section-kicker">Join workspace</p>
                <h2 className="mt-3 text-3xl font-semibold">Enter the invitation you received</h2>
                {inviteCodeFromLink && (
                  <div className="status-banner mt-6 p-5">
                    <p className="section-kicker">Invitation detected</p>
                    <p className="mt-3 text-sm leading-7 text-[var(--text)]">
                      Your join form was pre-filled from an invitation link. Review it and continue
                      when you are ready.
                    </p>
                  </div>
                )}
                <div className="mt-6 grid gap-4 lg:grid-cols-3">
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
                {joinCoupleState.error && (
                  <p className="mt-4 text-sm text-[var(--danger)]">
                    {getApiErrorMessage(joinCoupleState.error)}
                  </p>
                )}
                <div className="mt-6 flex flex-wrap items-center gap-4">
                  <button
                    type="button"
                    onClick={() => void handleJoinCouple()}
                    disabled={joinCoupleState.isLoading}
                    className="btn-secondary"
                  >
                    {joinCoupleState.isLoading ? 'Joining workspace...' : 'Join workspace'}
                  </button>
                  <p className="text-sm leading-7 text-[var(--muted)]">
                    If you came from an email link, the invite code should already be filled in.
                  </p>
                </div>
              </section>
            </main>
          </div>
        </div>
      </div>
    )
  }

  const isWorkspaceOwner = dashboard.couple.partnerA.userId === user?.id

  return (
    <div className="ambient-shell">
      <div className="mx-auto max-w-7xl px-6 py-8 lg:px-10">
        <div className="grid gap-6 xl:grid-cols-[280px_minmax(0,1fr)]">
          <AppSidebar
            eyebrow="Navigation"
            title="Couple workspace"
            description="Use the sidebar to move between the most important parts of the dashboard without hunting around."
            items={[
              {
                href: '#workspace-overview',
                label: 'Overview',
                description: 'Launch sessions, review partner status, and choose a model.',
              },
              {
                href: partnerConnected ? '#partner-status' : '#partner-invite',
                label: partnerConnected ? 'Partner status' : 'Invite partner',
                description: partnerConnected
                  ? 'See who is connected to the workspace.'
                  : 'Send the join invitation directly from the app.',
              },
              ...(activeHomeworkGate
                ? [
                    {
                      href: '#homework-gate',
                      label: 'Homework',
                      description: 'Review reflections that unlock the next session.',
                    },
                  ]
                : []),
              {
                href: '#session-history',
                label: 'Session history',
                description: 'Return to saved reports and previous rooms.',
              },
              ...(latestSession
                ? [
                    {
                      to: `/app/sessions/${latestSession.id}`,
                      label: resumableSession ? 'Resume session' : 'Latest session',
                      description: resumableSession
                        ? 'Rejoin the active room instead of opening a new one.'
                        : 'Jump back into the newest room.',
                    },
                  ]
                : []),
            ]}
            meta={
              <div className="space-y-4">
                <div className="surface-card p-4">
                  <p className="section-kicker">Partners</p>
                  <p className="mt-3 text-2xl font-semibold">
                    {partnerConnected ? '2 of 2 connected' : '1 of 2 connected'}
                  </p>
                  <p className="mt-2 text-sm leading-7 text-[var(--muted)]">
                    Invite code: {dashboard.couple.inviteCode}
                  </p>
                </div>
                <div className="surface-card p-4">
                  <p className="section-kicker">Memory</p>
                  <p className="mt-3 text-sm leading-7 text-[var(--muted)]">
                    {dashboard.couple.memorySummary || 'Your shared memory summary will appear here after a completed session.'}
                  </p>
                </div>
              </div>
            }
            footer={
              <div className="space-y-3">
                <Link to="/" className="btn-ghost w-full">
                  Landing page
                </Link>
                <button type="button" onClick={() => void signOut()} className="btn-secondary w-full">
                  Sign out
                </button>
              </div>
            }
          />

          <main className="space-y-6">
            <header className="glass-panel p-8 lg:p-10">
              <p className="section-kicker">Workspace overview</p>
              <h1 className="mt-4 text-4xl font-semibold text-balance lg:text-5xl">
                Welcome back to your shared reflection room.
              </h1>
              <p className="mt-4 max-w-3xl text-sm leading-8 text-[var(--muted)] lg:text-base">
                The dashboard now includes a dedicated invitation step, a sidebar for easier
                movement, and softer visual pacing so the next action is easier to find.
              </p>
            </header>

            {completedSessionId && (
              <div className="status-banner p-5 text-sm">
                Session {completedSessionId} was closed and saved. You can revisit it from the
                history section below.
              </div>
            )}

            <section id="workspace-overview" className="glass-panel p-8">
              {isWorkspaceOwner ? (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <p className="section-kicker">Open Door</p>
                      <h2 className="mt-3 text-3xl font-semibold">Session launch and workspace pulse</h2>
                      <p className="mt-3 max-w-2xl text-sm leading-7 text-[var(--muted)]">
                        Keep the overview simple: confirm both partners, choose the model, then start a
                        room when you are ready.
                      </p>
                    </div>
                  </div>

                  <div className="mt-8 grid gap-4 md:grid-cols-3">
                    <div className="stat-card p-5">
                      <p className="section-kicker">Partners</p>
                      <p className="mt-3 text-2xl font-semibold">
                        {partnerConnected ? '2/2 ready' : 'Waiting for partner two'}
                      </p>
                      <p className="mt-3 text-sm leading-7 text-[var(--muted)]">
                        {partnerConnected
                          ? `${dashboard.couple.partnerA.displayName} and ${dashboard.couple.partnerB?.displayName} are attached to this workspace.`
                          : 'Send the invitation below so your partner can enter the same shared room.'}
                      </p>
                    </div>
                    <div className="stat-card p-5">
                      <p className="section-kicker">Sessions</p>
                      <p className="mt-3 text-2xl font-semibold">{dashboard.sessions.length}</p>
                      <p className="mt-3 text-sm leading-7 text-[var(--muted)]">
                        Stored reports stay accessible without leaving the dashboard.
                      </p>
                    </div>
                    <div className="stat-card p-5">
                      <p className="section-kicker">Homework</p>
                      <p className="mt-3 text-2xl font-semibold">
                        {activeHomeworkGate ? 'In progress' : 'Clear'}
                      </p>
                      <p className="mt-3 text-sm leading-7 text-[var(--muted)]">
                        {activeHomeworkGate
                          ? 'Reflections are still required before the next session unlocks.'
                          : 'No pending reflections are blocking the next session.'}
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
                      disabled={(!dashboard.canStartSession && !resumableSession) || createSessionState.isLoading}
                      className="btn-primary"
                    >
                      {createSessionState.isLoading
                        ? 'Opening session...'
                        : resumableSession
                          ? 'Rejoin active session'
                          : 'Open session room'}
                    </button>
                    {!dashboard.canStartSession && !resumableSession && (
                      <p className="text-sm leading-7 text-[var(--muted)]">{dashboard.blockerReason}</p>
                    )}
                    {createSessionState.error && (
                      <p className="text-sm text-[var(--danger)]">
                        {getApiErrorMessage(createSessionState.error)}
                      </p>
                    )}
                    {updateModelState.error && (
                      <p className="text-sm text-[var(--danger)]">
                        {getApiErrorMessage(updateModelState.error)}
                      </p>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <p className="section-kicker">Session room</p>
                  <h2 className="mt-3 text-3xl font-semibold">
                    {dashboard.activeSession
                      ? `Room created by ${dashboard.couple?.partnerA.displayName || 'your partner'}`
                      : `Waiting for ${dashboard.couple?.partnerA.displayName || 'your partner'}`}
                  </h2>

                  {dashboard.activeSession ? (
                    <div className="mt-8 text-center">
                      <p className="text-sm leading-7 text-[var(--muted)]">
                        {dashboard.couple?.partnerA.displayName || 'Your partner'} has opened a session room and is waiting for you to join.
                      </p>
                      <button
                        type="button"
                        onClick={() => navigate(`/app/sessions/${dashboard.activeSession!.id}`)}
                        className="btn-primary mt-6"
                        style={{ fontSize: '1.1rem', padding: '0.85rem 2.5rem' }}
                      >
                        Join room with {dashboard.couple?.partnerA.displayName || 'your partner'}
                      </button>
                    </div>
                  ) : (
                    <div className="mt-8 flex items-center gap-4">
                      <span
                        className="h-3 w-3 rounded-full bg-[var(--accent)]"
                        style={{ animation: 'pulse 1.8s ease-in-out infinite' }}
                      />
                      <p className="text-sm leading-7 text-[var(--muted)]">
                        Waiting for {dashboard.couple?.partnerA.displayName || 'the workspace owner'} to create a session room. This page updates automatically.
                      </p>
                    </div>
                  )}
                </>
              )}
            </section>

            <section
              id={partnerConnected ? 'partner-status' : 'partner-invite'}
              className="glass-panel p-8"
            >
              <p className="section-kicker">{partnerConnected ? 'Partner status' : 'Invite partner'}</p>
              <h2 className="mt-3 text-3xl font-semibold">
                {partnerConnected
                  ? 'Both partners are connected to the same workspace'
                  : 'Send the invitation directly from the dashboard'}
              </h2>

              {!partnerConnected ? (
                <>
                  <p className="mt-4 max-w-3xl text-sm leading-8 text-[var(--muted)]">
                    This is the new invite step. Enter your partner&apos;s email address and the app will
                    send a guided join link that already includes the workspace invite code.
                  </p>
                  <div className="mt-6 grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
                    <input
                      type="email"
                      value={inviteForm.email}
                      onChange={(event) =>
                        setInviteForm((current) => ({ ...current, email: event.target.value }))
                      }
                      placeholder="Partner email"
                    />
                    <input
                      value={inviteForm.recipientName}
                      onChange={(event) =>
                        setInviteForm((current) => ({
                          ...current,
                          recipientName: event.target.value,
                        }))
                      }
                      placeholder="Partner name (optional)"
                    />
                  </div>
                  {sendWorkspaceInviteState.error && (
                    <p className="mt-4 text-sm text-[var(--danger)]">
                      {getApiErrorMessage(sendWorkspaceInviteState.error)}
                    </p>
                  )}
                  <div className="mt-6 flex flex-wrap items-center gap-4">
                    <button
                      type="button"
                      onClick={() => void handleSendWorkspaceInvite()}
                      disabled={sendWorkspaceInviteState.isLoading}
                      className="btn-secondary"
                    >
                      {sendWorkspaceInviteState.isLoading ? 'Sending invitation...' : 'Send invitation'}
                    </button>
                    <p className="text-sm leading-7 text-[var(--muted)]">
                      Your partner can still join manually with code <strong>{dashboard.couple.inviteCode}</strong>.
                    </p>
                  </div>

                  {dashboard.couple.pendingInvitation && (
                    <div className="callout-warm mt-6 p-5">
                      <p className="section-kicker">Last invitation sent</p>
                      <p className="mt-3 text-sm leading-7 text-[var(--text)]">
                        Sent to <strong>{dashboard.couple.pendingInvitation.email}</strong>
                        {dashboard.couple.pendingInvitation.recipientName
                          ? ` for ${dashboard.couple.pendingInvitation.recipientName}`
                          : ''}
                        {' '}on {formatRelativeDate(dashboard.couple.pendingInvitation.sentAt)}.
                      </p>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div className="mt-6 grid gap-4 lg:grid-cols-2">
                    <article className="surface-card p-5">
                      <p className="section-kicker">Partner one</p>
                      <h3 className="mt-3 text-2xl font-semibold">{dashboard.couple.partnerA.displayName}</h3>
                      <p className="mt-2 text-sm leading-7 text-[var(--muted)]">
                        {dashboard.couple.partnerA.email || 'Email not shared'}
                      </p>
                    </article>
                    <article className="surface-card p-5">
                      <p className="section-kicker">Partner two</p>
                      <h3 className="mt-3 text-2xl font-semibold">
                        {dashboard.couple.partnerB?.displayName || 'Waiting for partner two'}
                      </h3>
                      <p className="mt-2 text-sm leading-7 text-[var(--muted)]">
                        {dashboard.couple.partnerB?.email || 'Email not shared'}
                      </p>
                    </article>
                  </div>
                  <div className="mt-6 flex flex-wrap items-center gap-4">
                    {isWorkspaceOwner && (
                      <button
                        type="button"
                        onClick={() => void handleRemovePartner()}
                        disabled={removePartnerState.isLoading}
                        className="btn-ghost"
                      >
                        {removePartnerState.isLoading ? 'Removing partner...' : 'Remove second partner'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleLeaveWorkspace()}
                      disabled={leaveWorkspaceState.isLoading}
                      className="btn-secondary"
                    >
                      {leaveWorkspaceState.isLoading ? 'Leaving workspace...' : 'Leave workspace'}
                    </button>
                    {!isWorkspaceOwner && (
                      <p className="text-sm leading-7 text-[var(--muted)]">
                        The partner who created the workspace can remove the second partner. Either partner can still leave on their own.
                      </p>
                    )}
                  </div>
                </>
              )}
              {!partnerConnected && (
                <div className="mt-6 flex flex-wrap items-center gap-4">
                  <button
                    type="button"
                    onClick={() => void handleLeaveWorkspace()}
                    disabled={leaveWorkspaceState.isLoading}
                    className="btn-ghost"
                  >
                    {leaveWorkspaceState.isLoading ? 'Leaving workspace...' : 'Leave workspace'}
                  </button>
                  <p className="text-sm leading-7 text-[var(--muted)]">
                    Leaving removes your access until a fresh invite code is shared again.
                  </p>
                </div>
              )}
              {removePartnerState.error && (
                <p className="mt-4 text-sm text-[var(--danger)]">
                  {getApiErrorMessage(removePartnerState.error)}
                </p>
              )}
              {leaveWorkspaceState.error && (
                <p className="mt-4 text-sm text-[var(--danger)]">
                  {getApiErrorMessage(leaveWorkspaceState.error)}
                </p>
              )}
            </section>

            {activeHomeworkGate && (
              <section id="homework-gate" className="glass-panel p-8">
                <p className="section-kicker">Homework gate</p>
                <h2 className="mt-3 text-3xl font-semibold">Reflections unlock the next session</h2>
                <p className="mt-4 max-w-3xl text-sm leading-8 text-[var(--muted)]">
                  Each partner can complete their reflection here so the next session begins with
                  continuity rather than confusion.
                </p>
                <div className="mt-6 grid gap-5 lg:grid-cols-2">
                  {activeHomeworkGate.assignments.map((assignment) => {
                    const existing = assignment.reflections.find(
                      (reflection) => reflection.userId === user?.id,
                    )
                    const draft = reflectionDrafts[assignment.id] ?? createReflectionDraft(existing)
                    const draftStatus = draft.error
                      ? draft.error
                      : draft.saving
                        ? 'Saving reflection...'
                        : draft.dirty
                          ? 'Unsaved changes'
                          : existing
                            ? `Last saved ${formatRelativeDate(existing.submittedAt)}`
                            : draft.saved && draft.lastServerSubmittedAt
                              ? `Last saved ${formatRelativeDate(draft.lastServerSubmittedAt)}`
                              : 'Not saved yet'

                    return (
                      <article key={assignment.id} className="surface-card p-6">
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
                              updateReflectionDraft(assignment.id, {
                                completed: event.target.checked,
                              })
                            }
                            className="h-4 w-4"
                          />
                          I completed this assignment
                        </label>
                        <textarea
                          value={draft.reflection}
                          onChange={(event) =>
                            updateReflectionDraft(assignment.id, {
                              reflection: event.target.value,
                            })
                          }
                          rows={5}
                          className="mt-4"
                          placeholder="Write the reflection you want stored for this assignment."
                        />
                        <p className="mt-4 text-xs uppercase tracking-[0.2em] text-[var(--muted)]">
                          {assignment.reflections.length}/{activeHomeworkGate.requiredReflections} submitted
                          {draft.lastServerSubmittedAt ? ` - Last saved ${formatRelativeDate(draft.lastServerSubmittedAt)}` : ''}
                        </p>
                        <p className={`mt-3 text-sm ${draft.error ? 'text-[var(--danger)]' : 'text-[var(--muted)]'}`}>
                          {draftStatus}
                        </p>
                        <button
                          type="button"
                          onClick={() => void handleSubmitHomework(assignment.id)}
                          disabled={draft.saving}
                          className="btn-ghost mt-5"
                        >
                          {draft.saving ? 'Saving reflection...' : draft.saved && !draft.dirty ? 'Saved' : 'Save reflection'}
                        </button>
                      </article>
                    )
                  })}
                </div>
              </section>
            )}

            <section id="session-history" className="glass-panel p-8">
              <p className="section-kicker">Session history</p>
              <h2 className="mt-3 text-3xl font-semibold">Stored reports and saved rooms</h2>
              {(() => {
                const seen = new Set<string>();
                const deduped = dashboard.sessions.filter((session) => {
                  if (session.status === 'completed') return true;
                  if (session.status === 'pending' || session.status === 'live') {
                    if (seen.has('active')) return false;
                    seen.add('active');
                    return true;
                  }
                  const key = `${session.status}-${session.selectedModel}`;
                  if (seen.has(key)) return false;
                  seen.add(key);
                  return true;
                });
                return deduped.length === 0 ? (
                  <div className="surface-card mt-6 p-6 text-sm leading-7 text-[var(--muted)]">
                    No sessions have been stored yet. Once both partners are connected, open a room
                    from the overview section.
                  </div>
                ) : (
                  <div className="mt-6 grid gap-5 lg:grid-cols-2">
                    {deduped.map((session) => (
                      <article key={session.id} className="surface-card p-6">
                        <div className="flex flex-wrap items-start justify-between gap-4">
                          <div>
                            <p className="text-sm uppercase tracking-[0.2em] text-[var(--muted)]">
                              {session.status}
                            </p>
                            <h3 className="mt-2 text-xl font-semibold">{session.selectedModel}</h3>
                          </div>
                          <Link to={`/app/sessions/${session.id}`} className="btn-ghost">
                            {session.status === 'completed' ? 'Open session' : 'Rejoin room'}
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
                            'This room is still open or has not produced a stored summary yet.'}
                        </p>
                      </article>
                    ))}
                  </div>
                );
              })()}
            </section>
          </main>
        </div>
      </div>
    </div>
  )
}
