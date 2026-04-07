import { useUser } from '@clerk/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAppDispatch, useAppSelector } from '../app/hooks'
import {
  useCompleteSessionMutation,
} from '../services/api/mirrorApi'
import {
  setLatestInterventionId,
  setRoomStatus,
  toggleTranscriptDrawer,
} from '../slices/sessionSlice'
import type { SessionSummary } from '../types/mirror'
import { formatDuration, formatRelativeDate } from '../utils/format'

interface SessionRoomProps {
  session: SessionSummary
}

type VoiceStatus = 'idle' | 'connecting' | 'reconnecting' | 'listening' | 'thinking' | 'speaking' | 'error'

interface TranscriptEntry {
  speaker: 'user' | 'mirror'
  partnerRole: string
  partnerName: string
  text: string
  timestamp: Date
}

interface InterventionAlert {
  id: string
  severity: 'watch' | 'firm' | 'red'
  reason: string
  line: string
  timestamp: Date
}

const statusLabelMap: Record<VoiceStatus, string> = {
  idle: 'Open the room',
  connecting: 'Connecting',
  reconnecting: 'Reconnecting...',
  listening: 'Listening',
  thinking: 'Mirror is thinking',
  speaking: 'Mirror is speaking',
  error: 'Connection issue',
}

const roomStatusFromVoiceStatus = (vs: VoiceStatus) => {
  switch (vs) {
    case 'idle': return 'idle' as const
    case 'connecting': return 'opening' as const
    case 'reconnecting': return 'reconnecting' as const
    case 'listening': return 'live' as const
    case 'thinking': return 'live' as const
    case 'speaking': return 'live' as const
    case 'error': return 'error' as const
  }
}

function float32ToInt16(buffer: Float32Array): ArrayBuffer {
  const int16 = new Int16Array(buffer.length)
  for (let i = 0; i < buffer.length; i++) {
    const s = Math.max(-1, Math.min(1, buffer[i]))
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff
  }
  return int16.buffer
}

function downsample(buffer: Float32Array, sourceSampleRate: number, targetSampleRate: number): Float32Array {
  if (sourceSampleRate === targetSampleRate) return buffer
  const ratio = sourceSampleRate / targetSampleRate
  const newLength = Math.round(buffer.length / ratio)
  const result = new Float32Array(newLength)
  for (let i = 0; i < newLength; i++) {
    const srcIndex = Math.round(i * ratio)
    result[i] = buffer[Math.min(srcIndex, buffer.length - 1)]
  }
  return result
}

const toWebSocketProtocol = (protocol: string): 'ws:' | 'wss:' =>
  protocol === 'https:' || protocol === 'wss:' ? 'wss:' : 'ws:'

const buildVoiceWebSocketEndpoint = (): URL => {
  const configuredApiUrl = import.meta.env.VITE_API_URL?.trim()
  const configuredVoiceUrl = import.meta.env.VITE_VOICE_WS_URL?.trim()
  const endpoint = configuredApiUrl
    ? new URL(configuredApiUrl, window.location.origin)
    : configuredVoiceUrl
      ? new URL(configuredVoiceUrl, window.location.origin)
      : new URL(window.location.origin)

  endpoint.protocol = toWebSocketProtocol(endpoint.protocol)
  endpoint.pathname = '/api/voice'
  endpoint.search = ''
  endpoint.hash = ''
  return endpoint
}

const buildVoiceWebSocketUrl = (sessionId: string, userId: string): string => {
  const endpoint = buildVoiceWebSocketEndpoint()
  endpoint.searchParams.set('sessionId', sessionId)
  if (userId) {
    endpoint.searchParams.set('userId', userId)
  }
  return endpoint.toString()
}


const getEscalationInfo = (level: number): { label: string; colorClass: string } => {
  if (level >= 75) return { label: 'Expert Mode', colorClass: 'escalation-red' }
  if (level >= 50) return { label: 'Direct', colorClass: 'escalation-yellow' }
  if (level >= 30) return { label: 'Observing', colorClass: 'escalation-warm' }
  return { label: 'Social Niceties', colorClass: 'escalation-green' }
}


export function SessionRoom({ session }: SessionRoomProps) {
  const navigate = useNavigate()
  const dispatch = useAppDispatch()
  const { user } = useUser()
  const transcriptDrawerOpen = useAppSelector((state) => state.session.transcriptDrawerOpen)
  const [completeSession, { isLoading: isCompleting }] = useCompleteSessionMutation()

  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>('idle')
  const [liveTranscripts, setLiveTranscripts] = useState<TranscriptEntry[]>([])
  const [interimText, setInterimText] = useState<string>('')
  const [interimSpeaker, setInterimSpeaker] = useState<string>('')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [myPartnerName, setMyPartnerName] = useState<string>('')
  const [connectedPartners, setConnectedPartners] = useState<Array<{ role: string; name: string }>>([])

  // Real-time honesty & escalation
  const [honestyScore, setHonestyScore] = useState<number>(
    session.report?.honestyScore ?? session.metrics.honestyScore ?? 72,
  )
  const [escalationLevel, setEscalationLevel] = useState<number>(25)
  const [detectedPatterns, setDetectedPatterns] = useState<string[]>([])
  const [interventionAlert, setInterventionAlert] = useState<InterventionAlert | null>(null)

  const wsRef = useRef<WebSocket | null>(null)
  const audioContextRef = useRef<AudioContext | null>(null)
  const captureContextRef = useRef<AudioContext | null>(null)
  const mediaStreamRef = useRef<MediaStream | null>(null)
  const scriptProcessorRef = useRef<ScriptProcessorNode | null>(null)
  const audioQueueRef = useRef<ArrayBuffer[]>([])
  const isPlayingRef = useRef(false)
  const currentSourceRef = useRef<AudioBufferSourceNode | null>(null)
  const sessionActiveRef = useRef(false)
  const reconnectAttemptRef = useRef(0)
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pingIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const latestIntervention = session.interventions.at(-1) ?? null
  const canOpenRoom = session.status !== 'completed'
  const sessionPulseText = `${session.metrics.interventionCount} interventions, ${session.metrics.localTranscriptCount} captured partner turns.`

  const escalationInfo = getEscalationInfo(escalationLevel)

  useEffect(() => {
    if (latestIntervention?.id) {
      dispatch(setLatestInterventionId(latestIntervention.id))
    }
  }, [dispatch, latestIntervention?.id])

  useEffect(() => {
    dispatch(setRoomStatus(roomStatusFromVoiceStatus(voiceStatus)))
  }, [dispatch, voiceStatus])

  useEffect(() => {
    const persistedHonestyScore = session.report?.honestyScore ?? session.metrics.honestyScore ?? 72
    if (voiceStatus === 'idle' || voiceStatus === 'error') {
      setHonestyScore(persistedHonestyScore)
    }
  }, [session.id, session.metrics.honestyScore, session.report?.honestyScore, voiceStatus])

  // Auto-dismiss intervention alert after 8 seconds
  useEffect(() => {
    if (!interventionAlert) return
    const timer = setTimeout(() => setInterventionAlert(null), 8000)
    return () => clearTimeout(timer)
  }, [interventionAlert])

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      sessionActiveRef.current = false
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current)
      if (pingIntervalRef.current) clearInterval(pingIntervalRef.current)
      wsRef.current?.close()
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop())
      scriptProcessorRef.current?.disconnect()
      captureContextRef.current?.close()
      audioContextRef.current?.close()
    }
  }, [])

  const statusLabel = statusLabelMap[voiceStatus]


  const playNextInQueue = useCallback(async () => {
    if (!audioContextRef.current || audioQueueRef.current.length === 0) {
      isPlayingRef.current = false
      if (sessionActiveRef.current) {
        setVoiceStatus('listening')
      }
      return
    }

    isPlayingRef.current = true
    setVoiceStatus('speaking')

    const mp3Buffer = audioQueueRef.current.shift()!

    try {
      const copy = mp3Buffer.slice(0)
      const audioBuffer = await audioContextRef.current.decodeAudioData(copy)
      const source = audioContextRef.current.createBufferSource()
      source.buffer = audioBuffer
      source.connect(audioContextRef.current.destination)
      currentSourceRef.current = source

      source.onended = () => {
        currentSourceRef.current = null
        void playNextInQueue()
      }

      source.start()
    } catch (err) {
      console.warn('[SessionRoom] Failed to decode/play audio:', err)
      currentSourceRef.current = null
      void playNextInQueue()
    }
  }, [])

  const enqueueAudio = useCallback(
    (audioData: ArrayBuffer) => {
      audioQueueRef.current.push(audioData)
      if (!isPlayingRef.current) {
        void playNextInQueue()
      }
    },
    [playNextInQueue],
  )

  const stopPlayback = useCallback(() => {
    audioQueueRef.current.length = 0
    if (currentSourceRef.current) {
      try {
        currentSourceRef.current.onended = null
        currentSourceRef.current.stop()
      } catch { /* already stopped */ }
      currentSourceRef.current = null
    }
    isPlayingRef.current = false
  }, [])


  const handleWsMessage = useCallback(
    (event: MessageEvent) => {
      if (event.data instanceof Blob || event.data instanceof ArrayBuffer) {
        // Binary data = TTS audio (MP3)
        const processBlob = async () => {
          let buffer: ArrayBuffer
          if (event.data instanceof Blob) {
            buffer = await event.data.arrayBuffer()
          } else {
            buffer = event.data
          }
          enqueueAudio(buffer)
        }
        void processBlob()
        return
      }

      // JSON control messages
      try {
        const msg = JSON.parse(event.data as string) as {
          type: string
          text?: string
          speaker?: string
          partnerRole?: string
          partnerName?: string
          isFinal?: boolean
          speechFinal?: boolean
          status?: string
          message?: string
          sessionId?: string
          honestyScore?: number
          escalationLevel?: number
          detectedPatterns?: string[]
          intervention?: InterventionAlert
          transcript?: { speaker: string; partnerRole: string; partnerName: string; text: string; isFinal: boolean }
        }

        switch (msg.type) {
          case 'connected':
            setVoiceStatus('listening')
            if (msg.partnerName) setMyPartnerName(msg.partnerName)
            if (typeof msg.honestyScore === 'number') setHonestyScore(msg.honestyScore)
            if (typeof msg.escalationLevel === 'number') setEscalationLevel(msg.escalationLevel)
            break

          case 'status':
            if (msg.status === 'thinking') setVoiceStatus('thinking')
            else if (msg.status === 'listening') setVoiceStatus('listening')
            break

          case 'transcript':
            if (msg.speaker === 'user') {
              if (msg.isFinal && msg.text) {
                setLiveTranscripts((prev) => [
                  ...prev,
                  {
                    speaker: 'user',
                    partnerRole: msg.partnerRole || 'partner_a',
                    partnerName: msg.partnerName || 'Partner',
                    text: msg.text!,
                    timestamp: new Date(),
                  },
                ])
                setInterimText('')
                setInterimSpeaker('')
              } else if (msg.text) {
                setInterimText(msg.text)
                setInterimSpeaker(msg.partnerName || '')
              }
            }
            // Mirror transcripts are now added via audio_start to stay in sync with audio
            break

          case 'honesty_update':
            if (typeof msg.honestyScore === 'number') setHonestyScore(msg.honestyScore)
            if (typeof msg.escalationLevel === 'number') setEscalationLevel(msg.escalationLevel)
            if (msg.detectedPatterns) setDetectedPatterns(msg.detectedPatterns)
            break

          case 'intervention':
            if (msg.intervention) {
              setInterventionAlert({
                ...msg.intervention,
                timestamp: new Date(),
              })
            }
            break

          case 'session_history': {
            const transcripts = (msg as unknown as {
              transcripts?: Array<{ speaker: string; partnerName: string; partnerRole: string; text: string }>
            }).transcripts
            if (transcripts?.length) {
              setLiveTranscripts(
                transcripts.map((t) => ({
                  speaker: t.speaker as 'user' | 'mirror',
                  partnerRole: t.partnerRole,
                  partnerName: t.partnerName,
                  text: t.text,
                  timestamp: new Date(),
                })),
              )
            }
            break
          }

          case 'partner_joined':
            if (msg.partnerName && msg.partnerRole) {
              setConnectedPartners((prev) => {
                if (prev.some((p) => p.role === msg.partnerRole)) return prev
                return [...prev, { role: msg.partnerRole!, name: msg.partnerName! }]
              })
            }
            break

          case 'partner_left':
            if (msg.partnerRole) {
              setConnectedPartners((prev) =>
                prev.filter((p) => p.role !== msg.partnerRole),
              )
            }
            break

          case 'audio_start':
            setVoiceStatus('speaking')
            if (msg.transcript?.speaker === 'mirror' && msg.transcript.text) {
              setLiveTranscripts((prev) => [
                ...prev,
                {
                  speaker: 'mirror' as const,
                  partnerRole: 'mirror',
                  partnerName: 'Mirror',
                  text: msg.transcript!.text,
                  timestamp: new Date(),
                },
              ])
            }
            break

          case 'response_end':
            break

          case 'interrupt':
            stopPlayback()
            setVoiceStatus('listening')
            break

          case 'error':
            console.error('[SessionRoom] Server error:', msg.message)
            setVoiceStatus('error')
            setErrorMessage(msg.message ?? 'An error occurred.')
            break

          default:
            break
        }
      } catch {
        // Not JSON - ignore
      }
    },
    [enqueueAudio, stopPlayback],
  )

  /* ── Start mic capture ──────────────────────────────────────────── */

  const startMicCapture = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      })

      mediaStreamRef.current = stream

      const captureCtx = new AudioContext()
      captureContextRef.current = captureCtx
      const nativeSampleRate = captureCtx.sampleRate

      const source = captureCtx.createMediaStreamSource(stream)
      const processor = captureCtx.createScriptProcessor(4096, 1, 1)
      scriptProcessorRef.current = processor

      processor.onaudioprocess = (e) => {
        const ws = wsRef.current
        if (ws && ws.readyState === WebSocket.OPEN) {
          const float32Data = e.inputBuffer.getChannelData(0)
          const resampled = downsample(float32Data, nativeSampleRate, 16000)
          const pcm16 = float32ToInt16(resampled)
          ws.send(pcm16)
        }
      }

      source.connect(processor)
      processor.connect(captureCtx.destination)
    } catch (err) {
      console.error('[SessionRoom] Microphone access failed:', err)
      setVoiceStatus('error')
      setErrorMessage(
        'Microphone access was blocked. Please allow microphone permissions and try again.',
      )
    }
  }, [])


  const connectWebSocket = useCallback((isReconnect = false) => {
    if (!audioContextRef.current || audioContextRef.current.state === 'closed') {
      audioContextRef.current = new AudioContext()
    }
    if (audioContextRef.current.state === 'suspended') {
      void audioContextRef.current.resume()
    }

    const userId = user?.id || ''
    const wsUrl = buildVoiceWebSocketUrl(session.id, userId)

    const ws = new WebSocket(wsUrl)
    wsRef.current = ws
    ws.binaryType = 'arraybuffer'

    ws.onopen = () => {
      console.log(`[SessionRoom] WebSocket ${isReconnect ? 're' : ''}connected`)
      reconnectAttemptRef.current = 0
      void startMicCapture()

      // Start client-side ping interval (every 25s)
      if (pingIntervalRef.current) clearInterval(pingIntervalRef.current)
      pingIntervalRef.current = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ping' }))
        }
      }, 25_000)
    }

    ws.onmessage = handleWsMessage

    ws.onerror = (err) => {
      console.error('[SessionRoom] WebSocket error:', err)
    }

    ws.onclose = (event) => {
      console.log('[SessionRoom] WebSocket closed:', event.code, event.reason)
      if (pingIntervalRef.current) {
        clearInterval(pingIntervalRef.current)
        pingIntervalRef.current = null
      }

      if (!sessionActiveRef.current) return

      // Normal close — user intentionally left
      if (event.code === 1000) {
        sessionActiveRef.current = false
        setVoiceStatus('idle')
        stopPlayback()
        return
      }

      // Abnormal close — attempt auto-reconnect (max 3 attempts with exponential backoff)
      const attempt = reconnectAttemptRef.current
      if (attempt < 3) {
        const delay = Math.min(1000 * Math.pow(2, attempt), 8000)
        reconnectAttemptRef.current = attempt + 1
        console.log(`[SessionRoom] Reconnecting in ${delay}ms (attempt ${attempt + 1}/3)`)
        setVoiceStatus('reconnecting')
        stopPlayback()

        reconnectTimerRef.current = setTimeout(() => {
          if (sessionActiveRef.current) {
            connectWebSocket(true)
          }
        }, delay)
      } else {
        // All reconnect attempts exhausted
        sessionActiveRef.current = false
        setVoiceStatus('error')
        stopPlayback()
        setErrorMessage(
          event.reason || 'The voice room closed unexpectedly. Re-open the room to continue.',
        )
      }
    }
  }, [session.id, user?.id, handleWsMessage, startMicCapture, stopPlayback])

  const handleJoinRoom = useCallback(async () => {
    if (!canOpenRoom) return

    setVoiceStatus('connecting')
    setErrorMessage(null)
    setLiveTranscripts([])
    setInterimText('')
    setInterimSpeaker('')
    setDetectedPatterns([])
    setInterventionAlert(null)
    setConnectedPartners([])
    stopPlayback()

    sessionActiveRef.current = true
    reconnectAttemptRef.current = 0

    connectWebSocket(false)
  }, [canOpenRoom, connectWebSocket, stopPlayback])


  const handleLeaveRoom = useCallback(() => {
    sessionActiveRef.current = false

    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current)
      reconnectTimerRef.current = null
    }
    if (pingIntervalRef.current) {
      clearInterval(pingIntervalRef.current)
      pingIntervalRef.current = null
    }

    mediaStreamRef.current?.getTracks().forEach((t) => t.stop())
    mediaStreamRef.current = null
    scriptProcessorRef.current?.disconnect()
    scriptProcessorRef.current = null
    captureContextRef.current?.close()
    captureContextRef.current = null

    stopPlayback()

    wsRef.current?.close()
    wsRef.current = null

    setVoiceStatus('idle')
    setInterimText('')
    setInterimSpeaker('')
  }, [stopPlayback])


  const handleEndSession = useCallback(async () => {
    try {
      handleLeaveRoom()
      const finalized = await completeSession(session.id).unwrap()
      dispatch(setRoomStatus('saved'))
      navigate('/app', { state: { completedSessionId: finalized.id } })
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Unable to close the session.')
    }
  }, [completeSession, dispatch, handleLeaveRoom, navigate, session.id])


  const handleInterrupt = useCallback(() => {
    stopPlayback()
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'interrupt' }))
    }
    setVoiceStatus('listening')
  }, [stopPlayback])


  const isConnected = voiceStatus !== 'idle' && voiceStatus !== 'error' && voiceStatus !== 'connecting'

  const joinButtonLabel = isConnected
    ? 'Door Open'
    : voiceStatus === 'connecting'
      ? 'Opening...'
      : !canOpenRoom
        ? 'Session Archived'
        : 'Open Door'

  const joinButtonHint = isConnected
    ? `Connected as ${myPartnerName || 'Partner'}`
    : !canOpenRoom
      ? 'Completed sessions stay read-only'
      : 'Enter the live room'

  const presenceText = !canOpenRoom
    ? 'This session has been completed. You can review the transcript, but the live room stays closed.'
    : isConnected
      ? voiceStatus === 'speaking'
        ? 'Mirror is speaking. Click to interrupt.'
        : voiceStatus === 'thinking'
          ? 'Mirror is processing your words...'
          : connectedPartners.length > 0
            ? `Mirror is listening. Both partners are in the room.`
            : 'Mirror is listening. Speak naturally.'
      : 'Open the room when you are ready. Mirror will greet you and begin the session.'

  // Merge persisted transcripts with live ones
  const timeline = useMemo(() => {
    const persisted = [...session.transcriptSegments].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
    )
    return persisted
  }, [session.transcriptSegments])

  return (
    <div className="space-y-6">
      <section id="session-room" className="open-door-panel">
        <div className="mx-auto max-w-4xl text-center">
          <p className="section-kicker text-[rgba(213,226,232,0.76)]">Open Door</p>
          <div className="mt-4 inline-flex items-center gap-3 rounded-full border border-[rgba(213,226,232,0.16)] bg-[rgba(213,226,232,0.08)] px-4 py-2 text-sm text-[rgba(244,247,250,0.88)]">
            <span
              className={`h-2.5 w-2.5 rounded-full shadow-[0_0_18px_rgba(217,143,118,0.6)] ${
                isConnected
                  ? voiceStatus === 'speaking'
                    ? 'bg-green-400 animate-pulse'
                    : voiceStatus === 'thinking'
                      ? 'bg-yellow-400 animate-pulse'
                      : 'bg-[var(--accent)]'
                  : 'bg-[var(--accent)]'
              }`}
            />
            {statusLabel}
            {isConnected && myPartnerName && (
              <span className="text-[rgba(213,226,232,0.5)]">
                — {myPartnerName}
              </span>
            )}
          </div>

          {/* Connected partners indicator */}
          {isConnected && connectedPartners.length > 0 && (
            <div className="mt-3 flex items-center justify-center gap-2">
              {connectedPartners.map((p) => (
                <span
                  key={p.role}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[rgba(213,226,232,0.12)] bg-[rgba(213,226,232,0.06)] px-3 py-1 text-xs text-[rgba(233,239,244,0.7)]"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-green-400" />
                  {p.name} joined
                </span>
              ))}
            </div>
          )}

          <h2 className="mt-6 text-4xl font-semibold text-white sm:text-5xl">
            One room. One button. Two honest people.
          </h2>
          <p className="mx-auto mt-5 max-w-2xl text-sm leading-8 text-[rgba(233,239,244,0.72)] sm:text-base">
            Mirror speaks directly to both of you. Open the door and speak your truth.
          </p>

          <div className="open-door-stage mt-10">
            <div className="open-door-rings" aria-hidden="true" />
            <button
              type="button"
              onClick={isConnected && voiceStatus === 'speaking' ? handleInterrupt : handleJoinRoom}
              disabled={isConnected && voiceStatus !== 'speaking' ? true : !canOpenRoom}
              className="open-door-button"
            >
              <span className="open-door-button-label">
                {isConnected && voiceStatus === 'speaking' ? 'Interrupt' : joinButtonLabel}
              </span>
              <span className="open-door-button-hint">
                {isConnected && voiceStatus === 'speaking' ? 'Tap to cut in' : joinButtonHint}
              </span>
            </button>
          </div>

          {/* Intervention alert banner */}
          {interventionAlert && (
            <div className={`mt-6 mx-auto max-w-2xl rounded-2xl p-4 text-left border ${
              interventionAlert.severity === 'red'
                ? 'border-red-500/30 bg-red-500/10'
                : interventionAlert.severity === 'firm'
                  ? 'border-orange-400/30 bg-orange-400/10'
                  : 'border-yellow-400/30 bg-yellow-400/10'
            }`}>
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em]">
                <span className={`h-2 w-2 rounded-full ${
                  interventionAlert.severity === 'red'
                    ? 'bg-red-400 animate-pulse'
                    : interventionAlert.severity === 'firm'
                      ? 'bg-orange-400'
                      : 'bg-yellow-400'
                }`} />
                <span className={
                  interventionAlert.severity === 'red'
                    ? 'text-red-300'
                    : interventionAlert.severity === 'firm'
                      ? 'text-orange-300'
                      : 'text-yellow-300'
                }>
                  Intervention — {interventionAlert.severity.toUpperCase()}
                </span>
              </div>
              <p className="mt-2 text-sm text-white font-semibold">{interventionAlert.line}</p>
              <p className="mt-1 text-xs text-[rgba(233,239,244,0.6)]">{interventionAlert.reason}</p>
            </div>
          )}

          {/* Live transcript bubbles */}
          {isConnected && (liveTranscripts.length > 0 || interimText) && (
            <div className="mt-8 mx-auto max-w-2xl space-y-3">
              {liveTranscripts.slice(-6).map((entry, i) => (
                <div
                  key={`live-${i}-${entry.timestamp.getTime()}`}
                  className={`rounded-2xl px-5 py-3 text-sm ${
                    entry.speaker === 'mirror'
                      ? 'bg-[rgba(217,143,118,0.15)] text-[rgba(244,247,250,0.9)] text-left'
                      : entry.partnerRole === 'partner_b'
                        ? 'bg-[rgba(102,136,165,0.15)] text-[rgba(233,239,244,0.8)] text-left'
                        : 'bg-[rgba(213,226,232,0.1)] text-[rgba(233,239,244,0.8)] text-right'
                  }`}
                >
                  <span className="text-xs font-semibold opacity-60 block mb-1">
                    {entry.partnerName || (entry.speaker === 'mirror' ? 'Mirror' : 'Partner')}
                  </span>
                  {entry.text}
                </div>
              ))}
              {interimText && (
                <div className="rounded-2xl bg-[rgba(213,226,232,0.06)] px-5 py-3 text-sm text-[rgba(233,239,244,0.5)] text-right italic">
                  {interimSpeaker && <span className="text-xs font-semibold opacity-40 block mb-1">{interimSpeaker}</span>}
                  {interimText}...
                </div>
              )}
            </div>
          )}

          {/* Detected patterns (shown when escalation is active) */}
          {isConnected && detectedPatterns.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              {detectedPatterns.map((pattern, i) => (
                <span
                  key={`${pattern}-${i}`}
                  className="rounded-full border border-[rgba(217,143,118,0.25)] bg-[rgba(217,143,118,0.08)] px-3 py-1 text-xs text-[rgba(217,143,118,0.9)]"
                >
                  {pattern.replace(/_/g, ' ')}
                </span>
              ))}
            </div>
          )}

          <div className="mt-8 grid gap-4 md:grid-cols-3">
            <div className="open-door-stat">
              <p className="section-kicker text-[rgba(213,226,232,0.56)]">Status</p>
              <p className="mt-3 text-2xl font-semibold text-white">
                {isConnected ? 'Live' : 'Ready'}
              </p>
              <p className="mt-3 text-sm leading-7 text-[rgba(233,239,244,0.66)]">{presenceText}</p>
            </div>

            {/* Radical Honesty Meter */}
            <div className="open-door-stat">
              <p className="section-kicker text-[rgba(213,226,232,0.56)]">Radical Honesty Meter</p>
              <div className="mt-3 flex items-center justify-between text-xs text-[rgba(213,226,232,0.4)]">
                <span>Social Niceties</span>
                <span>Radical Truth</span>
              </div>
              <div className={`mt-2 honesty-track ${escalationInfo.colorClass}`}>
                <div
                  className="honesty-fill"
                  style={{
                    width: `${escalationLevel}%`,
                    transition: 'width 0.6s ease, background 0.6s ease',
                  }}
                />
              </div>
              <div className="mt-2 flex items-center justify-between">
                <span className={`text-sm font-bold ${
                  escalationLevel >= 75 ? 'text-red-400' :
                  escalationLevel >= 50 ? 'text-yellow-400' :
                  escalationLevel >= 30 ? 'text-orange-300' : 'text-green-400'
                }`}>
                  {escalationInfo.label}
                </span>
                <span className="text-lg font-semibold text-white">{escalationLevel}</span>
              </div>

              <div className="mt-3 pt-3 border-t border-[rgba(213,226,232,0.08)]">
                <p className="text-xs text-[rgba(213,226,232,0.4)] mb-1">Honesty Score</p>
                <div className="honesty-track">
                  <div
                    className="honesty-fill"
                    style={{
                      width: `${honestyScore}%`,
                      transition: 'width 0.6s ease',
                    }}
                  />
                </div>
                <p className="mt-1 text-lg font-semibold text-white">{honestyScore}</p>
              </div>
            </div>

            <div className="open-door-stat">
              <p className="section-kicker text-[rgba(213,226,232,0.56)]">Session Pulse</p>
              <p className="mt-3 text-2xl font-semibold text-white">{formatDuration(session.metrics.durationMs)}</p>
              <p className="mt-3 text-sm leading-7 text-[rgba(233,239,244,0.66)]">{sessionPulseText}</p>
            </div>
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => dispatch(toggleTranscriptDrawer())}
              className="btn-ghost border-[rgba(213,226,232,0.22)] bg-[rgba(213,226,232,0.08)] text-white"
            >
              {transcriptDrawerOpen ? 'Hide transcript' : 'Show transcript'}
            </button>
            <button
              type="button"
              onClick={handleLeaveRoom}
              disabled={!isConnected}
              className="btn-ghost border-[rgba(213,226,232,0.22)] bg-[rgba(213,226,232,0.08)] text-white"
            >
              Leave room
            </button>
            <button
              type="button"
              onClick={handleEndSession}
              disabled={isCompleting}
              className="btn-ghost border-[rgba(213,226,232,0.22)] bg-[rgba(213,226,232,0.08)] text-white"
            >
              {isCompleting ? 'Saving...' : 'End Session'}
            </button>
          </div>
        </div>

        {(latestIntervention || errorMessage) && (
          <div className="mx-auto mt-10 max-w-3xl space-y-3">
            {latestIntervention && (
              <div className="open-door-alert">
                <p className="section-kicker text-[rgba(217,143,118,0.8)]">Intervention</p>
                <h3 className="mt-2 text-xl font-semibold text-white">{latestIntervention.line}</h3>
                <p className="mt-3 text-sm leading-7 text-[rgba(233,239,244,0.74)]">
                  {latestIntervention.reason}
                </p>
              </div>
            )}
            {errorMessage && <div className="open-door-banner">{errorMessage}</div>}
          </div>
        )}
      </section>

      {transcriptDrawerOpen && (
        <section id="session-transcript" className="glass-panel p-6 lg:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="section-kicker">Session details</p>
              <h3 className="mt-2 text-2xl font-semibold">Transcript</h3>
              <p className="mt-3 max-w-2xl text-sm leading-7 text-[var(--muted)]">
                Full conversation history with partner identification. New entries appear as the session progresses.
              </p>
            </div>
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-3">
            <div className="stat-card p-5">
              <p className="section-kicker">Model</p>
              <p className="mt-3 text-lg font-semibold text-[var(--text)]">{session.selectedModel}</p>
              <p className="mt-3 text-sm leading-7 text-[var(--muted)]">
                Started {formatRelativeDate(session.startedAt)}
              </p>
            </div>
            <div className="stat-card p-5">
              <p className="section-kicker">Mirror speech</p>
              <p className="mt-3 text-lg font-semibold text-[var(--text)]">
                {session.metrics.agentTranscriptCount}
              </p>
              <p className="mt-3 text-sm leading-7 text-[var(--muted)]">
                Stored assistant turns.
              </p>
            </div>
            <div className="stat-card p-5">
              <p className="section-kicker">Partner speech</p>
              <p className="mt-3 text-lg font-semibold text-[var(--text)]">
                {session.metrics.localTranscriptCount}
              </p>
              <p className="mt-3 text-sm leading-7 text-[var(--muted)]">
                Stored partner turns.
              </p>
            </div>
          </div>

          <div className="mt-6 max-h-[60vh] space-y-4 overflow-y-auto pr-2">
            {timeline.length === 0 && liveTranscripts.length === 0 && (
              <div className="surface-card border-dashed p-5 text-sm text-[var(--muted)]">
                Transcript entries will appear here once Mirror or you start speaking.
              </div>
            )}
            {timeline.map((segment) => (
              <article
                key={`${segment.createdAt}-${segment.speakerLabel}-${segment.text.slice(0, 12)}`}
                className={`surface-card p-4 ${
                  segment.speakerRole === 'partner_b' ? 'border-l-2 border-[var(--accent-strong)]' :
                  segment.speakerRole === 'partner_a' ? 'border-l-2 border-[var(--accent)]' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-4">
                  <p className="text-sm font-semibold text-[var(--text)]">{segment.speakerLabel}</p>
                  <div className="flex items-center gap-2">
                    <span className={`rounded-full px-2 py-0.5 text-[0.65rem] font-bold uppercase tracking-wider ${
                      segment.speakerRole === 'mirror'
                        ? 'bg-[rgba(217,143,118,0.15)] text-[var(--accent)]'
                        : segment.speakerRole === 'partner_b'
                          ? 'bg-[rgba(102,136,165,0.15)] text-[var(--accent-strong)]'
                          : 'bg-[rgba(140,151,112,0.15)] text-[var(--accent-moss)]'
                    }`}>
                      {segment.speakerRole === 'mirror' ? 'Mirror' : segment.speakerRole === 'partner_a' ? 'Partner A' : 'Partner B'}
                    </span>
                    <p className="text-xs uppercase tracking-[0.2em] text-[var(--muted)]">
                      {formatRelativeDate(segment.createdAt)}
                    </p>
                  </div>
                </div>
                <p className="mt-3 text-sm leading-7 text-[var(--muted)]">{segment.text}</p>
              </article>
            ))}
            {/* Live (not yet persisted) entries */}
            {liveTranscripts.map((entry, i) => (
              <article
                key={`live-drawer-${i}-${entry.timestamp.getTime()}`}
                className={`surface-card p-4 border-l-2 ${
                  entry.speaker === 'mirror' ? 'border-[var(--accent)]' :
                  entry.partnerRole === 'partner_b' ? 'border-[var(--accent-strong)]' :
                  'border-[var(--accent-moss)]'
                }`}
              >
                <div className="flex items-center justify-between gap-4">
                  <p className="text-sm font-semibold text-[var(--text)]">
                    {entry.partnerName}
                  </p>
                  <div className="flex items-center gap-2">
                    <span className={`rounded-full px-2 py-0.5 text-[0.65rem] font-bold uppercase tracking-wider ${
                      entry.speaker === 'mirror'
                        ? 'bg-[rgba(217,143,118,0.15)] text-[var(--accent)]'
                        : entry.partnerRole === 'partner_b'
                          ? 'bg-[rgba(102,136,165,0.15)] text-[var(--accent-strong)]'
                          : 'bg-[rgba(140,151,112,0.15)] text-[var(--accent-moss)]'
                    }`}>
                      {entry.speaker === 'mirror' ? 'Mirror' : entry.partnerRole === 'partner_a' ? 'Partner A' : 'Partner B'}
                    </span>
                    <p className="text-xs uppercase tracking-[0.2em] text-[var(--muted)]">just now</p>
                  </div>
                </div>
                <p className="mt-3 text-sm leading-7 text-[var(--muted)]">{entry.text}</p>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
