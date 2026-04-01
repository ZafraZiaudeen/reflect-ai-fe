import { useEffect, useMemo, useRef, useState } from 'react'
import { Room, RoomEvent, Track } from 'livekit-client'
import { useNavigate } from 'react-router-dom'
import { useAppDispatch, useAppSelector } from '../app/hooks'
import {
  useAppendTranscriptMutation,
  useCompleteSessionMutation,
  useCreateLiveKitTokenMutation,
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

export function SessionRoom({ session }: SessionRoomProps) {
  const navigate = useNavigate()
  const dispatch = useAppDispatch()
  const transcriptDrawerOpen = useAppSelector((state) => state.session.transcriptDrawerOpen)
  const [createLiveKitToken, { isLoading: isCreatingToken }] = useCreateLiveKitTokenMutation()
  const [appendTranscript] = useAppendTranscriptMutation()
  const [completeSession, { isLoading: isCompleting }] = useCompleteSessionMutation()
  const [room, setRoom] = useState<Room | null>(null)
  const [participantNames, setParticipantNames] = useState<string[]>([])
  const [transcriptCaptureEnabled, setTranscriptCaptureEnabled] = useState(false)
  const [localMode, setLocalMode] = useState(false)
  const [roomError, setRoomError] = useState<string | null>(null)
  const [speechWarning, setSpeechWarning] = useState<string | null>(null)
  const audioContainerRef = useRef<HTMLDivElement | null>(null)

  const latestIntervention = session.interventions.at(-1) ?? null
  const honestyScore = session.report?.honestyScore ?? Math.max(35, 85 - session.interventions.length * 8)

  useEffect(() => {
    if (!latestIntervention?.id) {
      return
    }

    dispatch(setLatestInterventionId(latestIntervention.id))
  }, [dispatch, latestIntervention?.id])

  useEffect(() => {
    return () => {
      room?.disconnect()
    }
  }, [room])

  useEffect(() => {
    if (!transcriptCaptureEnabled) {
      return
    }

    const RecognitionCtor = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!RecognitionCtor) {
      setSpeechWarning('Browser transcript capture is unavailable here. Voice still works, but text storage needs Chromium speech recognition.')
      return
    }

    let active = true
    const recognition = new RecognitionCtor()
    recognition.continuous = true
    recognition.interimResults = true
    recognition.lang = 'en-US'

    recognition.onresult = (event) => {
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index]
        const alternative = result[0]
        const transcript = alternative?.transcript?.trim()
        if (!result.isFinal || !transcript) {
          continue
        }

        const endedAtMs = Date.now()
        const startedAtMs = endedAtMs - Math.max(900, transcript.split(/\s+/).length * 380)
        void appendTranscript({
          sessionId: session.id,
          text: transcript,
          startedAtMs,
          endedAtMs,
          confidence: alternative.confidence,
        })
      }
    }

    recognition.onerror = (event) => {
      setSpeechWarning(event.message || event.error)
    }

    recognition.onend = () => {
      if (active) {
        recognition.start()
      }
    }

    recognition.start()

    return () => {
      active = false
      recognition.onend = null
      recognition.stop()
    }
  }, [appendTranscript, session.id, transcriptCaptureEnabled])

  const timeline = useMemo(
    () =>
      [...session.transcriptSegments].sort(
        (left, right) => new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime(),
      ),
    [session.transcriptSegments],
  )

  const handleJoinRoom = async () => {
    try {
      dispatch(setRoomStatus('connecting'))
      setRoomError(null)
      setLocalMode(false)
      const tokenPayload = await createLiveKitToken({ sessionId: session.id }).unwrap()
      const nextRoom = new Room()

      const syncParticipants = () => {
        const names = [...nextRoom.remoteParticipants.values()].map(
          (participant) => participant.name || participant.identity,
        )
        setParticipantNames(names)
      }

      nextRoom.on(RoomEvent.ParticipantConnected, syncParticipants)
      nextRoom.on(RoomEvent.ParticipantDisconnected, syncParticipants)
      nextRoom.on(RoomEvent.TrackSubscribed, (track, _publication, participant) => {
        if (track.kind !== Track.Kind.Audio) {
          return
        }

        const element = track.attach()
        element.autoplay = true
        element.dataset.participantIdentity = participant.identity
        audioContainerRef.current?.appendChild(element)
      })
      nextRoom.on(RoomEvent.TrackUnsubscribed, (track) => {
        track.detach().forEach((element) => element.remove())
      })
      nextRoom.on(RoomEvent.Disconnected, () => {
        dispatch(setRoomStatus('idle'))
        setParticipantNames([])
      })

      await nextRoom.connect(tokenPayload.serverUrl, tokenPayload.token)
      await nextRoom.localParticipant.setMicrophoneEnabled(true)
      syncParticipants()
      setRoom(nextRoom)
      setTranscriptCaptureEnabled(true)
      dispatch(setRoomStatus('connected'))
    } catch (error) {
      dispatch(setRoomStatus('idle'))
      setRoomError(
        error instanceof Error
          ? `${error.message} You can still use transcript-only mode below.`
          : 'Unable to join the room. You can still use transcript-only mode below.',
      )
    }
  }

  const handleStartTranscriptOnly = () => {
    setTranscriptCaptureEnabled(true)
    setLocalMode(true)
    setRoomError(null)
    dispatch(setRoomStatus('connected'))
  }

  const handleEndSession = async () => {
    try {
      const finalized = await completeSession(session.id).unwrap()
      room?.disconnect()
      setTranscriptCaptureEnabled(false)
      setLocalMode(false)
      dispatch(setRoomStatus('idle'))
      navigate('/app', {
        state: {
          completedSessionId: finalized.id,
        },
      })
    } catch (error) {
      setRoomError(error instanceof Error ? error.message : 'Unable to close the session.')
    }
  }

  return (
    <div className="grid gap-6 xl:grid-cols-[1.2fr_0.8fr]">
      <section className="glass-panel p-6 lg:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="section-kicker">Open Door</p>
            <h2 className="mt-3 text-3xl font-semibold text-balance">Live relationship room</h2>
            <p className="mt-3 max-w-2xl text-sm leading-7 text-[var(--muted)]">
              Model: <span className="text-[var(--text)]">{session.selectedModel}</span>. Status: {session.status}. Started{' '}
              {formatRelativeDate(session.startedAt)}
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={handleJoinRoom}
              disabled={Boolean(room) || isCreatingToken}
              className="rounded-full bg-[var(--accent-strong)] px-5 py-3 text-sm font-semibold text-[#21130c] shadow-[0_15px_40px_rgba(240,170,112,0.35)] transition hover:translate-y-[-1px] disabled:opacity-60"
            >
              {room ? 'Room Connected' : isCreatingToken ? 'Connecting...' : 'Join Voice Room'}
            </button>
            <button
              type="button"
              onClick={handleStartTranscriptOnly}
              disabled={transcriptCaptureEnabled}
              className="rounded-full border border-white/15 px-5 py-3 text-sm font-semibold text-[var(--text)] transition hover:border-white/30 disabled:opacity-60"
            >
              {transcriptCaptureEnabled ? 'Transcript Capture On' : 'Start Transcript Only'}
            </button>
            <button
              type="button"
              onClick={handleEndSession}
              disabled={isCompleting}
              className="rounded-full border border-white/15 px-5 py-3 text-sm font-semibold text-[var(--text)] transition hover:border-white/30"
            >
              {isCompleting ? 'Closing...' : 'End Session'}
            </button>
          </div>
        </div>

        <div className="mt-8 grid gap-4 md:grid-cols-3">
          <div className="rounded-3xl border border-white/10 bg-white/4 p-5">
            <p className="section-kicker">Presence</p>
            <p className="mt-2 text-2xl font-semibold">{localMode ? 'Local' : `${participantNames.length + 1}/3`}</p>
            <p className="mt-3 text-sm text-[var(--muted)]">
              {localMode
                ? 'Transcript-only mode is active. Browser speech capture is writing turns to the backend without a LiveKit room.'
                : participantNames.length > 0
                ? participantNames.join(', ')
                : 'Waiting for the second partner and the Mirror agent to settle into the room.'}
            </p>
          </div>
          <div className="rounded-3xl border border-white/10 bg-white/4 p-5">
            <p className="section-kicker">Honesty Meter</p>
            <div className="mt-4 honesty-track">
              <div className="honesty-fill" style={{ width: `${honestyScore}%` }} />
            </div>
            <p className="mt-3 text-2xl font-semibold">{honestyScore}</p>
          </div>
          <div className="rounded-3xl border border-white/10 bg-white/4 p-5">
            <p className="section-kicker">Session Pulse</p>
            <p className="mt-2 text-2xl font-semibold">{formatDuration(session.metrics.durationMs)}</p>
            <p className="mt-3 text-sm text-[var(--muted)]">
              {session.metrics.interventionCount} interventions, {session.metrics.localTranscriptCount} captured local turns.
            </p>
          </div>
        </div>

        {(latestIntervention || roomError || speechWarning) && (
          <div className="mt-8 space-y-3">
            {latestIntervention && (
              <div className="rounded-3xl border border-[rgba(240,112,112,0.35)] bg-[rgba(240,112,112,0.1)] p-5">
                <p className="section-kicker text-[rgba(255,195,195,0.8)]">Intervention</p>
                <h3 className="mt-2 text-xl font-semibold">{latestIntervention.line}</h3>
                <p className="mt-2 text-sm leading-7 text-[rgba(255,225,225,0.88)]">
                  {latestIntervention.reason}
                </p>
              </div>
            )}
            {roomError && (
              <div className="rounded-3xl border border-[rgba(255,255,255,0.12)] bg-white/6 p-5 text-sm text-[var(--muted)]">
                {roomError}
              </div>
            )}
            {speechWarning && (
              <div className="rounded-3xl border border-[rgba(255,255,255,0.12)] bg-white/6 p-5 text-sm text-[var(--muted)]">
                {speechWarning}
              </div>
            )}
          </div>
        )}

        <div ref={audioContainerRef} className="sr-only" />
      </section>

      <aside className="glass-panel p-6 lg:p-8">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="section-kicker">Transcript</p>
            <h3 className="mt-2 text-2xl font-semibold">Session stream</h3>
          </div>
          <button
            type="button"
            onClick={() => dispatch(toggleTranscriptDrawer())}
            className="rounded-full border border-white/15 px-4 py-2 text-xs font-semibold uppercase tracking-[0.2em] text-[var(--muted)]"
          >
            {transcriptDrawerOpen ? 'Hide' : 'Show'}
          </button>
        </div>

        {transcriptDrawerOpen && (
          <div className="mt-6 max-h-[60vh] space-y-4 overflow-y-auto pr-2">
            {timeline.length === 0 && (
              <div className="rounded-3xl border border-dashed border-white/10 p-5 text-sm text-[var(--muted)]">
                Transcript capture starts once you join the voice room or enable transcript-only mode and the browser grants speech permission.
              </div>
            )}
            {timeline.map((segment) => (
              <article
                key={`${segment.createdAt}-${segment.speakerLabel}-${segment.text.slice(0, 12)}`}
                className="rounded-3xl border border-white/8 bg-white/5 p-4"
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
          </div>
        )}
      </aside>
    </div>
  )
}
