export type SessionStatus = 'pending' | 'live' | 'completed' | 'interrupted'
export type SpeakerRole =
  | 'partner_a'
  | 'partner_b'
  | 'mirror'
  | 'system'
  | 'participant_unknown'
export type InterventionStage = 'interrupt' | 'quote_evidence' | 'mirror' | 'continue_or_close'
export type PartnerRole = 'partner_a' | 'partner_b'

export interface ModelOption {
  id: string
  label: string
  provider: string
  supportsVoice: boolean
  isDefault: boolean
  description: string
  latency: 'fast' | 'balanced' | 'deep'
  fallbackModelIds: string[]
}

export interface HomeworkSubmission {
  completed: boolean
  reflection: string
  submittedAt: string
}

export interface HomeworkGateAssignment {
  id: string
  title: string
  description: string
  reflectionPrompt: string
  targetPartnerRole: PartnerRole
  submission: HomeworkSubmission | null
}

export interface HomeworkPartnerStatus {
  targetPartnerRole: PartnerRole
  displayName: string
  hasSubmitted: boolean
  completed: boolean
  submittedAt?: string | null
}

export interface HomeworkGate {
  sourceSessionId: string
  createdAt: string
  myAssignment: HomeworkGateAssignment | null
  partnerStatus: HomeworkPartnerStatus | null
  requiredReflections: number
  submittedCount: number
  unlockedAt?: string | null
}

export interface WorkspaceInvitation {
  email: string
  recipientName?: string
  invitedByUserId: string
  invitedByName: string
  sentAt: string
}

export interface CoupleSummary {
  id: string
  inviteCode: string
  preferredModel: string
  partnerA: {
    userId: string
    displayName: string
    email?: string
  }
  partnerB?: {
    userId: string
    displayName: string
    email?: string
  }
  memorySummary: string
  activeHomeworkGate: HomeworkGate | null
  pendingInvitation: WorkspaceInvitation | null
}

export interface TranscriptSegment {
  speakerUserId?: string | null
  speakerRole: SpeakerRole
  speakerLabel: string
  text: string
  createdAt: string
  startedAtMs?: number
  endedAtMs?: number
  confidence?: number
  source: 'frontend-webspeech' | 'livekit-user' | 'agent-livekit' | 'system'
  tags: string[]
}

export interface InterventionEvent {
  id: string
  stage: InterventionStage
  severity: 'watch' | 'firm' | 'red'
  reason: string
  line: string
  prompt: string
  createdAt: string
}

export interface TruthReport {
  coreConflict: string
  truthSummary: string
  observedPatterns: string[]
  homework: Array<{
    id: string
    title: string
    description: string
    reflectionPrompt: string
    targetPartnerRole: PartnerRole
  }>
  nextGoal: string
  honestyScore: number
  clinicalFrame: string
}

export interface SessionMetrics {
  interventionCount: number
  overlapCount: number
  localTranscriptCount: number
  agentTranscriptCount: number
  honestyScore: number
  durationMs: number
}

export interface SessionSummary {
  id: string
  coupleId: string
  roomName: string
  status: SessionStatus
  selectedModel: string
  createdByUserId: string
  startedAt?: string | null
  endedAt?: string | null
  report?: TruthReport | null
  transcriptSegments: TranscriptSegment[]
  interventions: InterventionEvent[]
  metrics: SessionMetrics
}

export interface DashboardResponse {
  couple: CoupleSummary | null
  sessions: SessionSummary[]
  models: ModelOption[]
  canStartSession: boolean
  blockerReason?: string
  activeSession?: SessionSummary | null
}

export interface LiveKitTokenResponse {
  token: string
  serverUrl: string
}

export interface WorkspaceLeaveResponse {
  leftWorkspace: true
}
