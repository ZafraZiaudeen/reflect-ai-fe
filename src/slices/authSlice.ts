import { createSlice, type PayloadAction } from '@reduxjs/toolkit'

interface AuthState {
  ready: boolean
  isAuthenticated: boolean
}

const initialState: AuthState = {
  ready: false,
  isAuthenticated: false,
}

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    setAuthState(state, action: PayloadAction<{ isAuthenticated: boolean }>) {
      state.ready = true
      state.isAuthenticated = action.payload.isAuthenticated
    },
  },
})

export const { setAuthState } = authSlice.actions
export default authSlice.reducer
