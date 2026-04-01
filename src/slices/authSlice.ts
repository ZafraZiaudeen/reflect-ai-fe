import { createSlice, type PayloadAction } from '@reduxjs/toolkit'

interface AuthState {
  clerkToken: string | null
  ready: boolean
}

const initialState: AuthState = {
  clerkToken: null,
  ready: false,
}

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    setClerkToken(state, action: PayloadAction<string | null>) {
      state.clerkToken = action.payload
      state.ready = true
    },
    clearClerkToken(state) {
      state.clerkToken = null
      state.ready = true
    },
  },
})

export const { setClerkToken, clearClerkToken } = authSlice.actions
export default authSlice.reducer
