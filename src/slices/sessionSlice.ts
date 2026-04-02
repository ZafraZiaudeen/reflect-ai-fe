import { createSlice, type PayloadAction } from '@reduxjs/toolkit'

interface SessionState {
  selectedModelId: string | null
  transcriptDrawerOpen: boolean
  roomStatus:
    | 'idle'
    | 'authenticating'
    | 'opening'
    | 'waiting_for_partner'
    | 'mirror_joining'
    | 'live'
    | 'reconnecting'
    | 'saved'
    | 'error'
  latestInterventionId: string | null
}

const initialState: SessionState = {
  selectedModelId: null,
  transcriptDrawerOpen: false,
  roomStatus: 'idle',
  latestInterventionId: null,
}

const sessionSlice = createSlice({
  name: 'session',
  initialState,
  reducers: {
    setSelectedModelId(state, action: PayloadAction<string | null>) {
      state.selectedModelId = action.payload
    },
    toggleTranscriptDrawer(state) {
      state.transcriptDrawerOpen = !state.transcriptDrawerOpen
    },
    setRoomStatus(state, action: PayloadAction<SessionState['roomStatus']>) {
      state.roomStatus = action.payload
    },
    setLatestInterventionId(state, action: PayloadAction<string | null>) {
      state.latestInterventionId = action.payload
    },
  },
})

export const {
  setLatestInterventionId,
  setRoomStatus,
  setSelectedModelId,
  toggleTranscriptDrawer,
} = sessionSlice.actions
export default sessionSlice.reducer
