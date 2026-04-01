import { configureStore } from '@reduxjs/toolkit'
import { setupListeners } from '@reduxjs/toolkit/query'
import authReducer from '../slices/authSlice'
import sessionReducer from '../slices/sessionSlice'
import { mirrorApi } from '../services/api/mirrorApi'

export const store = configureStore({
  reducer: {
    auth: authReducer,
    session: sessionReducer,
    [mirrorApi.reducerPath]: mirrorApi.reducer,
  },
  middleware: (getDefaultMiddleware) =>
    getDefaultMiddleware().concat(mirrorApi.middleware),
})

setupListeners(store.dispatch)

export type RootState = ReturnType<typeof store.getState>
export type AppDispatch = typeof store.dispatch