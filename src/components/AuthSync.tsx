import { useEffect } from 'react'
import { useAuth } from '@clerk/react'
import { useAppDispatch } from '../app/hooks'
import { clearClerkToken, setClerkToken } from '../slices/authSlice'

export function AuthSync() {
  const dispatch = useAppDispatch()
  const { getToken, userId, isLoaded } = useAuth()

  useEffect(() => {
    if (!isLoaded) {
      return
    }

    let active = true
    const syncToken = async () => {
      if (!userId) {
        dispatch(clearClerkToken())
        return
      }

      try {
        const token = await getToken()
        if (active) {
          dispatch(setClerkToken(token ?? null))
        }
      } catch {
        if (active) {
          dispatch(clearClerkToken())
        }
      }
    }

    void syncToken()
    const interval = window.setInterval(() => {
      void syncToken()
    }, 60_000)

    return () => {
      active = false
      window.clearInterval(interval)
    }
  }, [dispatch, getToken, isLoaded, userId])

  return null
}
