import { useEffect } from 'react'
import { useAuth } from '@clerk/react'
import { useAppDispatch } from '../app/hooks'
import { setAuthState } from '../slices/authSlice'

export function AuthSync() {
  const dispatch = useAppDispatch()
  const { isLoaded, isSignedIn, userId } = useAuth()

  useEffect(() => {
    if (!isLoaded) {
      return
    }

    dispatch(
      setAuthState({
        isAuthenticated: Boolean(userId && isSignedIn),
      }),
    )
  }, [dispatch, isLoaded, isSignedIn, userId])

  return null
}
