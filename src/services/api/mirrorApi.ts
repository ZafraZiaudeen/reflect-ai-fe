import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react'
import type { RootState } from '../../app/store'
import type {
  CoupleSummary,
  DashboardResponse,
  LiveKitTokenResponse,
  ModelOption,
  SessionSummary,
} from '../../types/mirror'

const baseUrl = import.meta.env.VITE_API_URL || '/api'
const demoUserId = import.meta.env.VITE_DEMO_USER_ID

export const mirrorApi = createApi({
  reducerPath: 'mirrorApi',
  baseQuery: fetchBaseQuery({
    baseUrl,
    credentials: 'include',
    prepareHeaders: (headers, { getState }) => {
      const token = (getState() as RootState).auth.clerkToken
      if (token) {
        headers.set('authorization', `Bearer ${token}`)
      } else if (demoUserId) {
        headers.set('x-demo-user-id', demoUserId)
      }
      if (!headers.has('content-type')) {
        headers.set('content-type', 'application/json')
      }
      return headers
    },
  }),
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
    submitHomeworkReflection: builder.mutation<unknown, { sessionId: string; assignmentId: string; completed: boolean; reflection: string }>({
      query: ({ sessionId, ...body }) => ({
        url: `sessions/${sessionId}/homework`,
        method: 'PATCH',
        body,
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
  useSubmitHomeworkReflectionMutation,
  useUpdatePreferredModelMutation,
} = mirrorApi
