import type { SerializedError } from '@reduxjs/toolkit'
import type { FetchBaseQueryError } from '@reduxjs/toolkit/query'

type ApiError = FetchBaseQueryError | SerializedError | undefined

type ErrorPayload = {
  message?: string
  error?: string
}

const isErrorPayload = (value: unknown): value is ErrorPayload =>
  typeof value === 'object' && value !== null

export const getApiErrorMessage = (
  error: ApiError,
  fallback = 'Something went wrong.',
): string => {
  if (!error) {
    return fallback
  }

  if ('status' in error) {
    if (error.status === 401) {
      return 'Your session expired or could not be refreshed. Please sign in again and reopen the room.'
    }

    if ('error' in error && typeof error.error === 'string' && error.error) {
      return error.error
    }

    if (typeof error.data === 'string' && error.data) {
      return error.data
    }

    if (isErrorPayload(error.data)) {
      if (typeof error.data.message === 'string' && error.data.message) {
        return error.data.message
      }

      if (typeof error.data.error === 'string' && error.data.error) {
        return error.data.error
      }
    }

    return `Request failed (${String(error.status)}).`
  }

  return error.message || fallback
}
