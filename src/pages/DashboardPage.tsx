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
  useUpdateSessionModelMutation,
} from '../services/api/mirrorApi'
import { setSelectedModelId } from '../slices/sessionSlice'
import { getApiErrorMessage } from '../utils/api'
import { formatDuration, formatRelativeDate } from '../utils/format'

type ReflectionDraft = {
  assignmentId: string | null
  completed: boolean
  reflection: string
  editing: boolean
  dirty: boolean
  saving: boolean
  saved: boolean
  error: string | null
  lastServerSubmittedAt: string | null
  lastLocalSavedAt: string | null
}

type StoredReflectionDraft = {
  completed: boolean
  reflection: string
  dirty: boolean
  lastLocalSavedAt: string | null
}

const createReflectionDraft = (existing?: {
  assignmentId?: string | null
  completed?: boolean
  reflection?: string
  submittedAt?: string
}): ReflectionDraft => ({
  assignmentId: existing?.assignmentId ?? null,
  completed: existing?.completed ?? false,
  reflection: existing?.reflection ?? '',
  editing: !Boolean(existing?.submittedAt),
  dirty: false,
  saving: false,
  saved: Boolean(existing?.submittedAt),
  error: null,
  lastServerSubmittedAt: existing?.submittedAt ?? null,
  lastLocalSavedAt: null,
})

const REFLECTION_DRAFT_STORAGE_KEY = 'mirror-reflection-drafts'

const readStoredReflectionDraft = (assignmentId: string): StoredReflectionDraft | null => {
  if (typeof window === 'undefined') {
    return null
  }

  try {
    const raw = window.localStorage.getItem(REFLECTION_DRAFT_STORAGE_KEY)
    if (!raw) {
      return null
    }

    const storedDrafts = JSON.parse(raw) as Record<string, Partial<StoredReflectionDraft>>
    const storedDraft = storedDrafts[assignmentId]
    if (!storedDraft) {
      return null
    }

    return {
      completed: Boolean(storedDraft.completed),
      reflection: typeof storedDraft.reflection === 'string' ? storedDraft.reflection : '',
      dirty: Boolean(storedDraft.dirty),
      lastLocalSavedAt:
        typeof storedDraft.lastLocalSavedAt === 'string' ? storedDraft.lastLocalSavedAt : null,
    }
  } catch {
    return null
  }
}

const writeStoredReflectionDraft = (
  assignmentId: string | null,
  draft: StoredReflectionDraft,
): void => {
  if (!assignmentId || typeof window === 'undefined') {
    return
  }

  try {
    const raw = window.localStorage.getItem(REFLECTION_DRAFT_STORAGE_KEY)
    const storedDrafts = raw ? (JSON.parse(raw) as Record<string, StoredReflectionDraft>) : {}
    const hasStoredContent =
      draft.completed || draft.reflection.trim().length > 0 || Boolean(draft.lastLocalSavedAt)

    if (hasStoredContent) {
      storedDrafts[assignmentId] = draft
    } else {
      delete storedDrafts[assignmentId]
    }

    if (Object.keys(storedDrafts).length === 0) {
      window.localStorage.removeItem(REFLECTION_DRAFT_STORAGE_KEY)
      return
    }

    window.localStorage.setItem(REFLECTION_DRAFT_STORAGE_KEY, JSON.stringify(storedDrafts))
  } catch {
    // Ignore local storage failures so reflection editing still works.
  }
}

const mergeReflectionDraftWithStored = (
  serverDraft: ReflectionDraft,
  storedDraft: StoredReflectionDraft | null,
): ReflectionDraft => {
  if (!storedDraft) {
    return serverDraft
  }

  const hasStoredContent =
    storedDraft.completed || storedDraft.reflection.trim().length > 0 || Boolean(storedDraft.lastLocalSavedAt)
  if (!hasStoredContent) {
    return serverDraft
  }

  if (storedDraft.dirty) {
    return {
      ...serverDraft,
      completed: storedDraft.completed,
      reflection: storedDraft.reflection,
      editing: true,
      dirty: true,
      saved: false,
      lastLocalSavedAt: storedDraft.lastLocalSavedAt,
    }
  }

  if (!serverDraft.lastServerSubmittedAt) {
    return {
      ...serverDraft,
      completed: storedDraft.completed,
      reflection: storedDraft.reflection,
      editing: true,
      dirty: false,
      saved: false,
      lastLocalSavedAt: storedDraft.lastLocalSavedAt,
    }
  }

  return {
    ...serverDraft,
    lastLocalSavedAt: storedDraft.lastLocalSavedAt ?? serverDraft.lastLocalSavedAt,
  }
}

const getLastKnownSavedAt = (draft: Pick<ReflectionDraft, 'lastServerSubmittedAt' | 'lastLocalSavedAt'>) =>
  draft.lastServerSubmittedAt || draft.lastLocalSavedAt || null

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
  const [updateSessionModel] = useUpdateSessionModelMutation()
  const [createSession, createSessionState] = useCreateSessionMutation()
  const [submitHomeworkReflection] = useSubmitHomeworkReflectionMutation()

  const [createForm, setCreateForm] = useState({ displayName: '', email: '' })
  const [joinForm, setJoinForm] = useState({ inviteCode: '', displayName: '', email: '' })
  const [inviteForm, setInviteForm] = useState({ email: '', recipientName: '' })
  const [reflectionDraft, setReflectionDraft] = useState<ReflectionDraft>(createReflectionDraft())

  const activeHomeworkGate = dashboard?.couple?.activeHomeworkGate
  const myHomeworkAssignment = activeHomeworkGate?.myAssignment ?? null
  const myReflectionSubmitted = Boolean(myHomeworkAssignment?.submission?.submittedAt)
  const partnerReflectionSubmitted = activeHomeworkGate?.partnerStatus
    ? activeHomeworkGate.partnerStatus.hasSubmitted
    : true
  const reflectionGateLocked = Boolean(
    activeHomeworkGate && (!myReflectionSubmitted || !partnerReflectionSubmitted),
  )
  const storedReflectionDraft =
    myHomeworkAssignment ? readStoredReflectionDraft(myHomeworkAssignment.id) : null
  const serverReflectionDraft = myHomeworkAssignment
    ? createReflectionDraft({
        assignmentId: myHomeworkAssignment.id,
        completed: myHomeworkAssignment.submission?.completed,
        reflection: myHomeworkAssignment.submission?.reflection,
        submittedAt: myHomeworkAssignment.submission?.submittedAt,
      })
    : createReflectionDraft()
  const hydratedReflectionDraft = myHomeworkAssignment
    ? mergeReflectionDraftWithStored(serverReflectionDraft, storedReflectionDraft)
    : createReflectionDraft()
  const activeReflectionDraft =
    myHomeworkAssignment && reflectionDraft.assignmentId !== myHomeworkAssignment.id
      ? hydratedReflectionDraft
      : reflectionDraft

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
    if (!myHomeworkAssignment) {
      setReflectionDraft((current) =>
        current.assignmentId === null ? current : createReflectionDraft(),
      )
      return
    }

    setReflectionDraft((current) => {
      if (current.assignmentId !== myHomeworkAssignment.id) {
        return hydratedReflectionDraft
      }

      if (current.dirty || current.saving) {
        return current
      }

      if (!hydratedReflectionDraft.lastServerSubmittedAt && getLastKnownSavedAt(current)) {
        return current
      }

      if (hydratedReflectionDraft.lastServerSubmittedAt) {
        return {
          ...hydratedReflectionDraft,
          editing: false,
          lastLocalSavedAt: current.lastLocalSavedAt,
          saved: true,
        }
      }

      const shouldSyncFromServer =
        current.lastServerSubmittedAt !== hydratedReflectionDraft.lastServerSubmittedAt ||
        current.completed !== hydratedReflectionDraft.completed ||
        current.reflection !== hydratedReflectionDraft.reflection ||
        current.saved !== hydratedReflectionDraft.saved

      return shouldSyncFromServer
        ? {
            ...hydratedReflectionDraft,
            lastLocalSavedAt: current.lastLocalSavedAt,
          }
        : current
    })
  }, [
    hydratedReflectionDraft.completed,
    hydratedReflectionDraft.lastLocalSavedAt,
    hydratedReflectionDraft.lastServerSubmittedAt,
    hydratedReflectionDraft.reflection,
    hydratedReflectionDraft.saved,
    myHomeworkAssignment?.id,
  ])

  useEffect(() => {
    writeStoredReflectionDraft(reflectionDraft.assignmentId, {
      completed: reflectionDraft.completed,
      reflection: reflectionDraft.reflection,
      dirty: reflectionDraft.dirty,
      lastLocalSavedAt: reflectionDraft.lastLocalSavedAt,
    })
  }, [
    reflectionDraft.assignmentId,
    reflectionDraft.completed,
    reflectionDraft.dirty,
    reflectionDraft.lastLocalSavedAt,
    reflectionDraft.reflection,
  ])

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
      // If the user picked a different model, update the live session before entering.
      if (selectedModelId && selectedModelId !== resumableSession.selectedModel) {
        try {
          await updateSessionModel({ sessionId: resumableSession.id, modelId: selectedModelId }).unwrap()
        } catch {
          // Non-fatal: enter the session anyway with the old model.
        }
      }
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

  const updateReflectionDraft = (
    nextValue: Partial<Pick<ReflectionDraft, 'completed' | 'reflection'>>,
  ) => {
    if (!myHomeworkAssignment) {
      return
    }

    setReflectionDraft((current) => {
      const base =
        current.assignmentId === myHomeworkAssignment.id ? current : hydratedReflectionDraft

      return {
        ...base,
        assignmentId: myHomeworkAssignment.id,
        ...nextValue,
        editing: true,
        dirty: true,
        saving: false,
        saved: false,
        error: null,
      }
    })
  }

  const handleEnableReflectionEditing = () => {
    if (!myHomeworkAssignment) {
      return
    }

    setReflectionDraft((current) => {
      const base =
        current.assignmentId === myHomeworkAssignment.id ? current : hydratedReflectionDraft

      return {
        ...base,
        assignmentId: myHomeworkAssignment.id,
        editing: true,
        error: null,
      }
    })
  }

  const handleCancelReflectionEditing = () => {
    if (!myHomeworkAssignment) {
      return
    }

    setReflectionDraft((current) => {
      if (serverReflectionDraft.assignmentId !== myHomeworkAssignment.id) {
        return current
      }

      return {
        ...serverReflectionDraft,
        lastLocalSavedAt: current.lastLocalSavedAt,
      }
    })
  }

  const handleSubmitHomework = async () => {
    if (!activeHomeworkGate || !myHomeworkAssignment) {
      return
    }
    const assignmentId = myHomeworkAssignment.id
    const draft = activeReflectionDraft
    if (draft.saving) {
      return
    }

    setReflectionDraft((current) => {
      const base = current.assignmentId === assignmentId ? current : draft

      return {
        ...base,
        assignmentId,
        saving: true,
        error: null,
      }
    })

    try {
      const couple = await submitHomeworkReflection({
        sessionId: activeHomeworkGate.sourceSessionId,
        assignmentId,
        completed: true,
        reflection: draft.reflection.trim(),
      }).unwrap()

      const savedAssignment = couple.activeHomeworkGate?.myAssignment ?? null
      const savedSubmission = savedAssignment?.submission ?? null
      if (!savedSubmission?.submittedAt) {
        throw new Error('The reflection was not confirmed by the server. Please try saving again.')
      }
      const localSavedAt = new Date().toISOString()

      setReflectionDraft({
        assignmentId: savedAssignment?.id ?? assignmentId,
        completed: true,
        reflection: savedSubmission?.reflection ?? draft.reflection.trim(),
        editing: false,
        dirty: false,
        saving: false,
        saved: true,
        error: null,
        lastServerSubmittedAt: savedSubmission?.submittedAt ?? null,
        lastLocalSavedAt: savedSubmission?.submittedAt ?? localSavedAt,
      })
    } catch (submissionError) {
      setReflectionDraft((current) => {
        const base = current.assignmentId === assignmentId ? current : draft

        return {
          ...base,
          assignmentId,
          editing: true,
          saving: false,
          saved: false,
          error: getApiErrorMessage(submissionError as Parameters<typeof getApiErrorMessage>[0]),
        }
      })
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
                        {activeHomeworkGate ? (reflectionGateLocked ? 'In progress' : 'Ready') : 'Clear'}
                      </p>
                      <p className="mt-3 text-sm leading-7 text-[var(--muted)]">
                        {activeHomeworkGate
                          ? reflectionGateLocked
                            ? 'Your reflection gate is still blocking the next session.'
                            : 'Both reflections are saved and the next session can open.'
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
                      : 'Start or join a session'}
                  </h2>

                  {dashboard.activeSession ? (
                    <div className="mt-8">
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
                    <>
                      <p className="mt-3 max-w-2xl text-sm leading-7 text-[var(--muted)]">
                        You can open the next session room and your partner will be notified to join.
                      </p>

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
                      </div>
                    </>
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
                  Each partner saves one private reflection here. We only show whether your partner
                  has submitted so the next session can reopen cleanly.
                </p>
                <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
                  {myHomeworkAssignment ? (
                    <article className="surface-card p-6">
                      {(() => {
                        const lastKnownSavedAt =
                          activeReflectionDraft.saved ? getLastKnownSavedAt(activeReflectionDraft) : null
                        const hasLocalReflectionContent =
                          activeReflectionDraft.completed || activeReflectionDraft.reflection.trim().length > 0
                        const canEditSavedReflection =
                          activeReflectionDraft.saved &&
                          !activeReflectionDraft.dirty &&
                          !activeReflectionDraft.editing
                        const draftStatus = activeReflectionDraft.error
                          ? activeReflectionDraft.error
                          : activeReflectionDraft.saving
                            ? 'Saving reflection...'
                            : activeReflectionDraft.dirty
                              ? 'Unsaved changes'
                              : activeReflectionDraft.saved && lastKnownSavedAt
                                ? `Last saved ${formatRelativeDate(lastKnownSavedAt)}`
                                : hasLocalReflectionContent
                                  ? 'Unsaved draft'
                                : 'Not saved yet'

                        return (
                          <>
                            <h3 className="text-xl font-semibold">{myHomeworkAssignment.title}</h3>
                            <p className="mt-3 text-sm leading-7 text-[var(--muted)]">
                              {myHomeworkAssignment.description}
                            </p>
                            <p className="mt-4 text-sm leading-7 text-[var(--text)]">
                              Prompt: {myHomeworkAssignment.reflectionPrompt}
                            </p>
                            <textarea
                              value={activeReflectionDraft.reflection}
                              onChange={(event) =>
                                updateReflectionDraft({
                                  reflection: event.target.value,
                                })
                              }
                              rows={5}
                              className="mt-4"
                              placeholder="Write the reflection you want stored for this assignment."
                              readOnly={!activeReflectionDraft.editing}
                            />
                            <p className="mt-4 text-xs uppercase tracking-[0.2em] text-[var(--muted)]">
                              One reflection per partner
                              {lastKnownSavedAt
                                ? ` - Last saved ${formatRelativeDate(lastKnownSavedAt)}`
                                : ''}
                            </p>
                            <p
                              className={`mt-3 text-sm ${
                                activeReflectionDraft.error ? 'text-[var(--danger)]' : 'text-[var(--muted)]'
                              }`}
                            >
                              {draftStatus}
                            </p>
                            <div className="mt-5 flex flex-wrap items-center gap-3">
                              {canEditSavedReflection ? (
                                <button
                                  type="button"
                                  onClick={handleEnableReflectionEditing}
                                  className="btn-secondary"
                                >
                                  Edit reflection
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => void handleSubmitHomework()}
                                  disabled={activeReflectionDraft.saving || !activeReflectionDraft.reflection.trim()}
                                  className="btn-ghost"
                                >
                                  {activeReflectionDraft.saving
                                    ? 'Saving reflection...'
                                    : activeReflectionDraft.lastServerSubmittedAt || activeReflectionDraft.lastLocalSavedAt
                                      ? 'Save changes'
                                      : 'Save reflection'}
                                </button>
                              )}
                              {activeReflectionDraft.saved && activeReflectionDraft.editing && (
                                <button
                                  type="button"
                                  onClick={handleCancelReflectionEditing}
                                  disabled={activeReflectionDraft.saving}
                                  className="btn-secondary"
                                >
                                  Cancel
                                </button>
                              )}
                            </div>
                          </>
                        )
                      })()}
                    </article>
                  ) : (
                    <article className="surface-card p-6 text-sm leading-7 text-[var(--muted)]">
                      Your reflection prompt is not available yet. Refresh the dashboard once the
                      next homework gate is generated.
                    </article>
                  )}

                  <aside className="surface-card p-6">
                    <p className="section-kicker">Submission status</p>
                    <p className="mt-3 text-2xl font-semibold">
                      {reflectionGateLocked ? 'Waiting on both reflections' : 'Ready for the next session'}
                    </p>
                    <p className="mt-3 text-sm leading-7 text-[var(--muted)]">
                      {activeHomeworkGate.partnerStatus
                        ? activeHomeworkGate.partnerStatus.hasSubmitted
                          ? `${activeHomeworkGate.partnerStatus.displayName} has submitted their reflection${activeHomeworkGate.partnerStatus.submittedAt ? ` ${formatRelativeDate(activeHomeworkGate.partnerStatus.submittedAt)}` : ''}.`
                          : `${activeHomeworkGate.partnerStatus.displayName} has not submitted yet.`
                        : 'No partner status is available for this homework gate.'}
                    </p>
                    <p className="mt-4 text-sm leading-7 text-[var(--muted)]">
                      Your partner's reflection text is hidden here, but the session-opening AI will
                      still receive both saved reflections once they are submitted.
                    </p>
                  </aside>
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
