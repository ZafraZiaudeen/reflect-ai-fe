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

type VoiceStatus = 'idle' | 'connecting' | 'listening' | 'thinking' | 'speaking' | 'error'

interface TranscriptEntry {
  speaker: 'user' | 'mirror'
  text: string
  timestamp: Date
}

const statusLabelMap: Record<VoiceStatus, string> = {
  idle: 'Open the room',
  connecting: 'Connecting',
  listening: 'Listening',
  thinking: 'Mirror is thinking',
  speaking: 'Mirror is speaking',
  error: 'Connection issue',
}

const roomStatusFromVoiceStatus = (vs: VoiceStatus) => {
  switch (vs) {
    case 'idle': return 'idle' as const
    case 'connecting': return 'opening' as const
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


export function SessionRoom({ session }: SessionRoomProps) {
  const navigate = useNavigate()
  const dispatch = useAppDispatch()
  const transcriptDrawerOpen = useAppSelector((state) => state.session.transcriptDrawerOpen)
  const [completeSession, { isLoading: isCompleting }] = useCompleteSessionMutation()

  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>('idle')
  const [liveTranscripts, setLiveTranscripts] = useState<TranscriptEntry[]>([])
  const [interimText, setInterimText] = useState<string>('')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [micEnabled, setMicEnabled] = useState(false)

  const wsRef = useRef<WebSocket | null>(null)
  const audioContextRef = useRef<AudioContext | null>(null)
  const captureContextRef = useRef<AudioContext | null>(null)
  const mediaStreamRef = useRef<MediaStream | null>(null)
  const scriptProcessorRef = useRef<ScriptProcessorNode | null>(null)
  const audioQueueRef = useRef<ArrayBuffer[]>([])
  const isPlayingRef = useRef(false)
  const currentSourceRef = useRef<AudioBufferSourceNode | null>(null)
  const sessionActiveRef = useRef(false)

  const latestIntervention = session.interventions.at(-1) ?? null
  const honestyScore = session.report?.honestyScore ?? Math.max(35, 85 - session.interventions.length * 8)
  const canOpenRoom = session.status !== 'completed'
  const sessionPulseText = `${session.metrics.interventionCount} interventions, ${session.metrics.localTranscriptCount} captured partner turns.`

  useEffect(() => {
    if (latestIntervention?.id) {
      dispatch(setLatestInterventionId(latestIntervention.id))
    }
  }, [dispatch, latestIntervention?.id])

  useEffect(() => {
    dispatch(setRoomStatus(roomStatusFromVoiceStatus(voiceStatus)))
  }, [dispatch, voiceStatus])

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      sessionActiveRef.current = false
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
      // Copy the buffer because decodeAudioData detaches the source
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
          isFinal?: boolean
          speechFinal?: boolean
          status?: string
          message?: string
          sessionId?: string
          partnerName?: string
        }

        switch (msg.type) {
          case 'connected':
            setVoiceStatus('listening')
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
                  { speaker: 'user', text: msg.text!, timestamp: new Date() },
                ])
                setInterimText('')
              } else if (msg.text) {
                setInterimText(msg.text)
              }
            } else if (msg.speaker === 'mirror' && msg.isFinal && msg.text) {
              setLiveTranscripts((prev) => [
                ...prev,
                { speaker: 'mirror', text: msg.text!, timestamp: new Date() },
              ])
            }
            break

          case 'audio_start':
            setVoiceStatus('speaking')
            break

          case 'response_end':
            // Response fully delivered
            break

          case 'interrupt':
            stopPlayback()
            setVoiceStatus('listening')
            break

          case 'error':
            console.error('[SessionRoom] Server error:', msg.message)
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

      setMicEnabled(true)
    } catch (err) {
      console.error('[SessionRoom] Microphone access failed:', err)
      setErrorMessage(
        'Microphone access was blocked. Please allow microphone permissions and try again.',
      )
    }
  }, [])


  const handleJoinRoom = useCallback(async () => {
    if (!canOpenRoom) return

    setVoiceStatus('connecting')
    setErrorMessage(null)
    setLiveTranscripts([])
    setInterimText('')
    stopPlayback()

    if (!audioContextRef.current || audioContextRef.current.state === 'closed') {
      audioContextRef.current = new AudioContext()
    }
    if (audioContextRef.current.state === 'suspended') {
      void audioContextRef.current.resume()
    }

    sessionActiveRef.current = true

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const host = window.location.host
    const wsUrl = `${protocol}//${host}/api/voice?sessionId=${session.id}`

    const ws = new WebSocket(wsUrl)
    wsRef.current = ws

    ws.binaryType = 'arraybuffer'

    ws.onopen = () => {
      console.log('[SessionRoom] WebSocket connected')
      void startMicCapture()
    }

    ws.onmessage = handleWsMessage

    ws.onerror = (err) => {
      console.error('[SessionRoom] WebSocket error:', err)
      setVoiceStatus('error')
      setErrorMessage('Voice connection failed. Please try again.')
    }

    ws.onclose = (event) => {
      console.log('[SessionRoom] WebSocket closed:', event.code, event.reason)
      if (sessionActiveRef.current) {
        sessionActiveRef.current = false
        setVoiceStatus('idle')
        setMicEnabled(false)
        stopPlayback()
      }
    }
  }, [canOpenRoom, session.id, handleWsMessage, startMicCapture, stopPlayback])


  const handleLeaveRoom = useCallback(() => {
    sessionActiveRef.current = false

    mediaStreamRef.current?.getTracks().forEach((t) => t.stop())
    mediaStreamRef.current = null
    scriptProcessorRef.current?.disconnect()
    scriptProcessorRef.current = null
    captureContextRef.current?.close()
    captureContextRef.current = null
    setMicEnabled(false)

    // Stop playback
    stopPlayback()

    // Close WebSocket
    wsRef.current?.close()
    wsRef.current = null

    setVoiceStatus('idle')
    setInterimText('')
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
    ? 'Voice room connected'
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
          </div>
          <h2 className="mt-6 text-4xl font-semibold text-white sm:text-5xl">
            One room. One button. Two honest people.
          </h2>
          <p className="mx-auto mt-5 max-w-2xl text-sm leading-8 text-[rgba(233,239,244,0.72)] sm:text-base">
            Mirror speaks directly to you. Open the door and speak your truth.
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

          {/* Live transcript bubble */}
          {isConnected && (liveTranscripts.length > 0 || interimText) && (
            <div className="mt-8 mx-auto max-w-2xl space-y-3">
              {liveTranscripts.slice(-4).map((entry, i) => (
                <div
                  key={`live-${i}-${entry.timestamp.getTime()}`}
                  className={`rounded-2xl px-5 py-3 text-sm ${
                    entry.speaker === 'mirror'
                      ? 'bg-[rgba(217,143,118,0.15)] text-[rgba(244,247,250,0.9)] text-left'
                      : 'bg-[rgba(213,226,232,0.1)] text-[rgba(233,239,244,0.8)] text-right'
                  }`}
                >
                  <span className="text-xs font-semibold opacity-60 block mb-1">
                    {entry.speaker === 'mirror' ? 'Mirror' : 'You'}
                  </span>
                  {entry.text}
                </div>
              ))}
              {interimText && (
                <div className="rounded-2xl bg-[rgba(213,226,232,0.06)] px-5 py-3 text-sm text-[rgba(233,239,244,0.5)] text-right italic">
                  {interimText}...
                </div>
              )}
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
            <div className="open-door-stat">
              <p className="section-kicker text-[rgba(213,226,232,0.56)]">Honesty Meter</p>
              <div className="mt-4 honesty-track">
                <div className="honesty-fill" style={{ width: `${honestyScore}%` }} />
              </div>
              <p className="mt-3 text-2xl font-semibold text-white">{honestyScore}</p>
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
                Full conversation history. New entries appear as the session progresses.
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
                className="surface-card p-4"
              >
                <div className="flex items-center justify-between gap-4">
                  <p className="text-sm font-semibold text-[var(--text)]">{segment.speakerLabel}</p>
                  <p className="text-xs uppercase tracking-[0.2em] text-[var(--muted)]">
                    {formatRelativeDate(segment.createdAt)}
                  </p>
                </div>
                <p className="mt-3 text-sm leading-7 text-[var(--muted)]">{segment.text}</p>
              </article>
            ))}
            {/* Live (not yet persisted) entries */}
            {liveTranscripts.map((entry, i) => (
              <article
                key={`live-drawer-${i}-${entry.timestamp.getTime()}`}
                className="surface-card p-4 border-l-2 border-[var(--accent)]"
              >
                <div className="flex items-center justify-between gap-4">
                  <p className="text-sm font-semibold text-[var(--text)]">
                    {entry.speaker === 'mirror' ? 'Mirror' : 'You'}
                  </p>
                  <p className="text-xs uppercase tracking-[0.2em] text-[var(--muted)]">just now</p>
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
