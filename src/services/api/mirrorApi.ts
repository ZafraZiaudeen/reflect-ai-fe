import { getToken } from '@clerk/react'
import type {
  BaseQueryApi,
  BaseQueryFn,
  FetchArgs,
  FetchBaseQueryError,
} from '@reduxjs/toolkit/query'
import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react'
import type {
  CoupleSummary,
  DashboardResponse,
  LiveKitTokenResponse,
  ModelOption,
  SessionSummary,
  WorkspaceLeaveResponse,
} from '../../types/mirror'

const baseUrl = import.meta.env.VITE_API_URL || '/api'
const demoUserId = import.meta.env.VITE_DEMO_USER_ID?.trim()
const clerkConfigured = Boolean(import.meta.env.VITE_CLERK_PUBLISHABLE_KEY?.trim())

const rawBaseQuery = fetchBaseQuery({
  baseUrl,
  credentials: 'include',
})

const toHeaders = (headersInit?: FetchArgs['headers']): Headers => {
  const headers = new Headers()

  if (!headersInit) {
    return headers
  }

  if (headersInit instanceof Headers) {
    headersInit.forEach((value, key) => {
      headers.set(key, value)
    })
    return headers
  }

  if (Array.isArray(headersInit)) {
    for (const [key, value] of headersInit) {
      headers.set(key, value)
    }
    return headers
  }

  for (const [key, value] of Object.entries(headersInit)) {
    if (typeof value === 'string') {
      headers.set(key, value)
    }
  }

  return headers
}

const withAuthHeaders = async (
  args: string | FetchArgs,
  options?: {
    skipCache?: boolean
  },
): Promise<FetchArgs> => {
  const headers = toHeaders(typeof args === 'string' ? undefined : args.headers)

  if (clerkConfigured) {
    let token: string | null = null

    try {
      token = await getToken({
        skipCache: options?.skipCache ?? false,
      })
    } catch {
      token = null
    }

    if (token) {
      headers.set('authorization', `Bearer ${token}`)
    } else {
      headers.delete('authorization')
    }
  } else if (demoUserId) {
    headers.set('x-demo-user-id', demoUserId)
  }

  if (!headers.has('content-type')) {
    headers.set('content-type', 'application/json')
  }

  return typeof args === 'string'
    ? {
        url: args,
        headers,
      }
    : {
        ...args,
        headers,
      }
}

const baseQueryWithClerk: BaseQueryFn<string | FetchArgs, unknown, FetchBaseQueryError> = async (
  args,
  api: BaseQueryApi,
  extraOptions,
) => {
  let result = await rawBaseQuery(await withAuthHeaders(args), api, extraOptions)

  if (result.error?.status === 401 && clerkConfigured) {
    result = await rawBaseQuery(await withAuthHeaders(args, { skipCache: true }), api, extraOptions)
  }

  return result
}

const getDashboardBlockerReason = (couple: CoupleSummary): string | undefined => {
  if (!couple.partnerB?.userId) {
    return 'Invite the second partner before opening the room.'
  }

  if (!couple.activeHomeworkGate) {
    return undefined
  }

  const myReflectionSubmitted = Boolean(couple.activeHomeworkGate.myAssignment?.submission?.submittedAt)
  const partnerReflectionSubmitted = couple.activeHomeworkGate.partnerStatus
    ? couple.activeHomeworkGate.partnerStatus.hasSubmitted
    : true

  return myReflectionSubmitted && partnerReflectionSubmitted
    ? undefined
    : 'Both partners must submit the current homework reflection before the next session can open.'
}

export const mirrorApi = createApi({
  reducerPath: 'mirrorApi',
  baseQuery: baseQueryWithClerk,
  tagTypes: ['Dashboard', 'Session', 'Model'],
  endpoints: (builder) => ({
    getDashboard: builder.query<DashboardResponse, void>({
      query: () => 'dashboard',
      providesTags: ['Dashboard'],
    }),
    getModels: builder.query<ModelOption[], void>({
      query: () => 'models',
      providesTags: ['Model'],
    }),
    createCouple: builder.mutation<CoupleSummary, { displayName?: string; email?: string; avatarUrl?: string }>({
      query: (body) => ({
        url: 'couples',
        method: 'POST',
        body,
      }),
      invalidatesTags: ['Dashboard'],
    }),
    joinCouple: builder.mutation<CoupleSummary, { inviteCode: string; displayName?: string; email?: string; avatarUrl?: string }>({
      query: (body) => ({
        url: 'couples/join',
        method: 'POST',
        body,
      }),
      invalidatesTags: ['Dashboard'],
    }),
    sendWorkspaceInvite: builder.mutation<CoupleSummary, { email: string; recipientName?: string }>({
      query: (body) => ({
        url: 'couples/invitations',
        method: 'POST',
        body,
      }),
      invalidatesTags: ['Dashboard'],
    }),
    removePartner: builder.mutation<CoupleSummary, void>({
      query: () => ({
        url: 'couples/partner',
        method: 'DELETE',
      }),
      invalidatesTags: ['Dashboard', 'Session'],
    }),
    leaveWorkspace: builder.mutation<WorkspaceLeaveResponse, void>({
      query: () => ({
        url: 'couples/leave',
        method: 'POST',
      }),
      invalidatesTags: ['Dashboard', 'Session'],
    }),
    updatePreferredModel: builder.mutation<ModelOption, { modelId: string }>({
      query: (body) => ({
        url: 'couples/preferences',
        method: 'PATCH',
        body,
      }),
      invalidatesTags: ['Dashboard', 'Model'],
    }),
    createSession: builder.mutation<SessionSummary, { selectedModel?: string }>({
      query: (body) => ({
        url: 'sessions',
        method: 'POST',
        body,
      }),
      invalidatesTags: ['Dashboard', 'Session'],
    }),
    getSession: builder.query<SessionSummary, string>({
      query: (sessionId) => `sessions/${sessionId}`,
      providesTags: (_result, _error, sessionId) => [{ type: 'Session', id: sessionId }],
    }),
    completeSession: builder.mutation<SessionSummary, string>({
      query: (sessionId) => ({
        url: `sessions/${sessionId}/complete`,
        method: 'POST',
      }),
      invalidatesTags: ['Dashboard', 'Session'],
    }),
    submitHomeworkReflection: builder.mutation<CoupleSummary, { sessionId: string; assignmentId: string; completed: boolean; reflection: string }>({
      query: ({ sessionId, ...body }) => ({
        url: `sessions/${sessionId}/homework`,
        method: 'PATCH',
        body,
      }),
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled
          dispatch(
            mirrorApi.util.updateQueryData('getDashboard', undefined, (draft) => {
              if (draft.couple) {
                draft.couple = data
                draft.blockerReason = getDashboardBlockerReason(data)
                draft.canStartSession = !draft.blockerReason
              }
            }),
          )
        } catch {
          // The mutation error already flows through the calling component.
        }
      },
      invalidatesTags: ['Dashboard', 'Session'],
    }),
    updateSessionModel: builder.mutation<SessionSummary, { sessionId: string; modelId: string }>({
      query: ({ sessionId, modelId }) => ({
        url: `sessions/${sessionId}/model`,
        method: 'PATCH',
        body: { modelId },
      }),
      invalidatesTags: ['Dashboard', 'Session'],
    }),
    appendTranscript: builder.mutation<SessionSummary, { sessionId: string; text: string; startedAtMs?: number; endedAtMs?: number; confidence?: number }>({
      query: ({ sessionId, ...body }) => ({
        url: `sessions/${sessionId}/transcripts`,
        method: 'POST',
        body,
      }),
      invalidatesTags: (_result, _error, { sessionId }) => [{ type: 'Session', id: sessionId }],
    }),
    createLiveKitToken: builder.mutation<LiveKitTokenResponse, { sessionId: string }>({
      query: (body) => ({
        url: 'livekit/token',
        method: 'POST',
        body,
      }),
    }),
  }),
})

export const {
  useAppendTranscriptMutation,
  useCompleteSessionMutation,
  useCreateCoupleMutation,
  useCreateLiveKitTokenMutation,
  useCreateSessionMutation,
  useGetDashboardQuery,
  useGetModelsQuery,
  useGetSessionQuery,
  useJoinCoupleMutation,
  useLeaveWorkspaceMutation,
  useRemovePartnerMutation,
  useSendWorkspaceInviteMutation,
  useSubmitHomeworkReflectionMutation,
  useUpdatePreferredModelMutation,
  useUpdateSessionModelMutation,
} = mirrorApi
