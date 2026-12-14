'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { createClient } from '@/lib/supabase/client'

export type VoiceConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'waiting'
  | 'connected'
  | 'reconnecting'

interface UseWebRTCAudioOptions {
  roomId: string | null
  userId: string | null
  userName?: string
  isEnabled: boolean
  /** Telegram 1-on-1 calls start with mic live; group calls can start muted or live */
  startUnmuted?: boolean
  onSpeakingChange?: (isSpeaking: boolean) => void
  onPeerSpeakingChange?: (peerId: string, isSpeaking: boolean) => void
}

interface PeerConnectionState {
  pc: RTCPeerConnection
  audioElement: HTMLAudioElement
  pendingCandidates: RTCIceCandidateInit[]
  makingOffer: boolean
  ignoreOffer: boolean
  isPolite: boolean
}

export function useWebRTCAudio({
  roomId,
  userId,
  userName = 'Member',
  isEnabled,
  startUnmuted = true,
  onSpeakingChange,
  onPeerSpeakingChange,
}: UseWebRTCAudioOptions) {
  const [isMicMuted, setIsMicMuted] = useState(!startUnmuted)
  const [isSpeakerMuted, setIsSpeakerMuted] = useState(false)
  const [isSelfSpeaking, setIsSelfSpeaking] = useState(false)
  const [activePeers, setActivePeers] = useState<string[]>([])
  const [speakingPeers, setSpeakingPeers] = useState<Record<string, boolean>>({})
  const [peerMuteStates, setPeerMuteStates] = useState<Record<string, boolean>>({})
  const [isInitialized, setIsInitialized] = useState(false)
  const [hasMicPermission, setHasMicPermission] = useState<boolean | null>(null)
  const [micErrorReason, setMicErrorReason] = useState<string | null>(null)
  const [audioBlocked, setAudioBlocked] = useState(false)
  const [voiceStatus, setVoiceStatus] = useState<VoiceConnectionStatus>('idle')

  // Stable refs so inline callbacks or speaker toggles NEVER tear down the call
  const onSpeakingChangeRef = useRef(onSpeakingChange)
  const onPeerSpeakingChangeRef = useRef(onPeerSpeakingChange)
  const isSpeakerMutedRef = useRef(isSpeakerMuted)
  const startUnmutedRef = useRef(startUnmuted)
  const userIdRef = useRef(userId)

  useEffect(() => {
    onSpeakingChangeRef.current = onSpeakingChange
  }, [onSpeakingChange])

  useEffect(() => {
    onPeerSpeakingChangeRef.current = onPeerSpeakingChange
  }, [onPeerSpeakingChange])

  useEffect(() => {
    isSpeakerMutedRef.current = isSpeakerMuted
  }, [isSpeakerMuted])

  useEffect(() => {
    startUnmutedRef.current = startUnmuted
  }, [startUnmuted])

  useEffect(() => {
    userIdRef.current = userId
  }, [userId])

  const localStreamRef = useRef<MediaStream | null>(null)
  const peerConnectionsRef = useRef<Map<string, PeerConnectionState>>(new Map())
  const audioContextRef = useRef<AudioContext | null>(null)
  const analyserRef = useRef<AnalyserNode | null>(null)
  const animFrameRef = useRef<number | null>(null)
  const iceServersRef = useRef<RTCIceServer[]>([
    {
      urls: [
        'stun:stun.cloudflare.com:3478',
        'stun:stun.l.google.com:19302',
        'stun:stun1.l.google.com:19302',
      ],
    },
  ])
  const channelRef = useRef<any>(null)
  const mountedRef = useRef(false)

  // Helper: safely play a remote audio element & flag autoplay block if needed
  const tryPlayAudioElement = useCallback(async (audioEl: HTMLAudioElement) => {
    audioEl.muted = isSpeakerMutedRef.current
    audioEl.volume = 1.0
    if (!audioEl.srcObject) return true
    try {
      await audioEl.play()
      setAudioBlocked(false)
      return true
    } catch {
      setAudioBlocked(true)
      return false
    }
  }, [])

  // Helper: unlock / resume all remote audio elements & AudioContext on user gesture (crucial for iOS Safari / Chrome)
  const unlockAudio = useCallback(async () => {
    if (audioContextRef.current && audioContextRef.current.state === 'suspended') {
      await audioContextRef.current.resume().catch(() => {})
    }
    let anyBlocked = false
    for (const { audioElement } of peerConnectionsRef.current.values()) {
      const ok = await tryPlayAudioElement(audioElement)
      if (!ok) anyBlocked = true
    }
    setAudioBlocked(anyBlocked)
  }, [tryPlayAudioElement])

  // Helper: cleanly destroy a single peer connection
  const destroyPeerConnection = useCallback((peerId: string) => {
    const state = peerConnectionsRef.current.get(peerId)
    if (!state) return
    try {
      state.audioElement.srcObject = null
      state.audioElement.pause()
      if (state.audioElement.parentNode) {
        state.audioElement.parentNode.removeChild(state.audioElement)
      }
      state.pc.onicecandidate = null
      state.pc.ontrack = null
      state.pc.onnegotiationneeded = null
      state.pc.oniceconnectionstatechange = null
      state.pc.onconnectionstatechange = null
      state.pc.close()
    } catch {}
    peerConnectionsRef.current.delete(peerId)
    setActivePeers((prev) => prev.filter((id) => id !== peerId))
    setSpeakingPeers((prev) => {
      if (!(peerId in prev)) return prev
      const next = { ...prev }
      delete next[peerId]
      return next
    })
  }, [])

  // Helper: attach local audio track to an existing peer via replaceTrack (zero SDP breakage!)
  const attachLocalTrackToPeer = useCallback(
    async (pc: RTCPeerConnection, stream: MediaStream) => {
      const audioTrack = stream.getAudioTracks()[0]
      if (!audioTrack) return

      const transceivers = pc.getTransceivers()
      const audioTransceiver = transceivers.find(
        (t) =>
          t.sender?.track?.kind === 'audio' ||
          t.receiver?.track?.kind === 'audio' ||
          t.mid === '0'
      )

      if (audioTransceiver) {
        try {
          if (audioTransceiver.direction === 'recvonly' || audioTransceiver.direction === 'inactive') {
            audioTransceiver.direction = 'sendrecv'
          }
          await audioTransceiver.sender.replaceTrack(audioTrack)
          return
        } catch (err) {
          console.warn('replaceTrack fallback to addTrack:', err)
        }
      }

      const hasSender = pc.getSenders().some((s) => s.track && s.track.kind === 'audio')
      if (!hasSender) {
        pc.addTrack(audioTrack, stream)
      }
    },
    []
  )

  // 1. Setup Local Microphone Stream & Speaking Level Detector
  const setupLocalAudio = useCallback(
    async (wantUnmuted: boolean): Promise<MediaStream | null> => {
      if (
        localStreamRef.current &&
        localStreamRef.current.getAudioTracks().some((t) => t.readyState === 'live')
      ) {
        localStreamRef.current.getAudioTracks().forEach((track) => {
          track.enabled = wantUnmuted
        })
        setIsMicMuted(!wantUnmuted)
        setHasMicPermission(true)
        setMicErrorReason(null)
        return localStreamRef.current
      }

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setHasMicPermission(false)
        setIsMicMuted(true)
        setMicErrorReason('Microphone requires HTTPS or localhost.')
        return null
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            channelCount: 1,
          },
          video: false,
        })

        stream.getAudioTracks().forEach((track) => {
          track.enabled = wantUnmuted
        })

        localStreamRef.current = stream
        setHasMicPermission(true)
        setMicErrorReason(null)
        setIsMicMuted(!wantUnmuted)

        // Attach via replaceTrack to every existing peer connection immediately!
        for (const { pc } of peerConnectionsRef.current.values()) {
          await attachLocalTrackToPeer(pc, stream)
        }

        // Notify peers of our mute state
        if (channelRef.current && userIdRef.current) {
          channelRef.current.send({
            type: 'broadcast',
            event: 'mute_state',
            payload: { peerId: userIdRef.current, isMuted: !wantUnmuted },
          })
        }

        // Speaking detection via WebAudio Analyser
        try {
          const AudioCtx = window.AudioContext || (window as any).webkitAudioContext
          if (AudioCtx) {
            const ctx = audioContextRef.current || new AudioCtx()
            audioContextRef.current = ctx
            if (ctx.state === 'suspended') {
              ctx.resume().catch(() => {})
            }
            const source = ctx.createMediaStreamSource(stream)
            const analyser = ctx.createAnalyser()
            analyser.fftSize = 256
            analyser.smoothingTimeConstant = 0.5
            source.connect(analyser)
            analyserRef.current = analyser

            const bufferLength = analyser.frequencyBinCount
            const dataArray = new Uint8Array(bufferLength)

            let speakingCount = 0
            const checkVolume = () => {
              if (!mountedRef.current || !analyserRef.current || !localStreamRef.current) return

              const isAudioTrackLive = localStreamRef.current
                .getAudioTracks()
                .some((t) => t.enabled && t.readyState === 'live')

              if (isAudioTrackLive) {
                analyserRef.current.getByteFrequencyData(dataArray)
                let sum = 0
                for (let i = 0; i < bufferLength; i++) {
                  sum += dataArray[i]
                }
                const average = sum / bufferLength
                speakingCount = average > 14 ? Math.min(speakingCount + 1, 10) : Math.max(speakingCount - 1, 0)

                const speaking = speakingCount >= 2
                setIsSelfSpeaking((prev) => {
                  if (prev !== speaking) {
                    onSpeakingChangeRef.current?.(speaking)
                    if (channelRef.current && userIdRef.current) {
                      channelRef.current.send({
                        type: 'broadcast',
                        event: 'speaking_state',
                        payload: { peerId: userIdRef.current, isSpeaking: speaking },
                      })
                    }
                  }
                  return speaking
                })
              } else {
                setIsSelfSpeaking((prev) => {
                  if (prev) {
                    onSpeakingChangeRef.current?.(false)
                    if (channelRef.current && userIdRef.current) {
                      channelRef.current.send({
                        type: 'broadcast',
                        event: 'speaking_state',
                        payload: { peerId: userIdRef.current, isSpeaking: false },
                      })
                    }
                  }
                  return false
                })
              }

              animFrameRef.current = requestAnimationFrame(checkVolume)
            }

            if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current)
            animFrameRef.current = requestAnimationFrame(checkVolume)
          }
        } catch (audioCtxErr) {
          console.warn('AudioContext voice detector note:', audioCtxErr)
        }

        return stream
      } catch (err: any) {
        console.warn('Mic permission error / denied:', err)
        setHasMicPermission(false)
        setIsMicMuted(true)
        setMicErrorReason(
          err?.name === 'NotAllowedError'
            ? 'Microphone permission denied — allow mic access to speak.'
            : 'Microphone unavailable on this device.'
        )
        return null
      }
    },
    [attachLocalTrackToPeer]
  )

  // 2. Create or Reuse Peer Connection with WebRTC Perfect Negotiation
  const getOrCreatePeerConnection = useCallback(
    (targetPeerId: string, forceReset = false): PeerConnectionState => {
      const existing = peerConnectionsRef.current.get(targetPeerId)
      if (existing) {
        const isDead =
          forceReset ||
          existing.pc.connectionState === 'failed' ||
          existing.pc.connectionState === 'closed' ||
          existing.pc.iceConnectionState === 'failed' ||
          existing.pc.iceConnectionState === 'closed'
        if (!isDead) {
          return existing
        }
        destroyPeerConnection(targetPeerId)
      }

      const uid = userIdRef.current || ''
      const isPolite = uid > targetPeerId

      const pc = new RTCPeerConnection({
        iceServers: iceServersRef.current,
        iceCandidatePoolSize: 6,
      })

      // DOM-attached playsInline <audio> element for iOS Safari / Android Chrome / Desktop reliability
      const audioEl = document.createElement('audio')
      audioEl.autoplay = true
      audioEl.setAttribute('playsinline', 'true')
      audioEl.setAttribute('webkit-playsinline', 'true')
      audioEl.style.position = 'fixed'
      audioEl.style.width = '0'
      audioEl.style.height = '0'
      audioEl.style.opacity = '0'
      audioEl.style.pointerEvents = 'none'
      audioEl.volume = 1.0
      audioEl.muted = isSpeakerMutedRef.current
      if (typeof document !== 'undefined' && document.body) {
        document.body.appendChild(audioEl)
      }

      const peerState: PeerConnectionState = {
        pc,
        audioElement: audioEl,
        pendingCandidates: [],
        makingOffer: false,
        ignoreOffer: false,
        isPolite,
      }

      peerConnectionsRef.current.set(targetPeerId, peerState)

      // Handle incoming remote audio track (and replay on track unmute!)
      pc.ontrack = (event) => {
        const remoteStream = event.streams?.[0] || new MediaStream([event.track])
        audioEl.srcObject = remoteStream
        tryPlayAudioElement(audioEl)

        event.track.onunmute = () => {
          tryPlayAudioElement(audioEl)
        }
      }

      // Always allocate a sendrecv audio transceiver up front so replaceTrack works with zero renegotiation
      if (
        localStreamRef.current &&
        localStreamRef.current.getAudioTracks().some((t) => t.readyState === 'live')
      ) {
        localStreamRef.current.getAudioTracks().forEach((track) => {
          pc.addTrack(track, localStreamRef.current!)
        })
      } else {
        try {
          pc.addTransceiver('audio', { direction: 'sendrecv' })
        } catch {}
      }

      // Perfect Negotiation: trigger offer cleanly whenever negotiation is needed
      pc.onnegotiationneeded = async () => {
        const currentUid = userIdRef.current
        if (!channelRef.current || !currentUid) return
        // Only the impolite peer initiates the very first offer to prevent glare on simultaneous join
        if (isPolite && !pc.remoteDescription) return
        try {
          peerState.makingOffer = true
          const offer = await pc.createOffer({
            offerToReceiveAudio: true,
            offerToReceiveVideo: false,
          })
          if (pc.signalingState !== 'stable') return
          await pc.setLocalDescription(offer)
          channelRef.current.send({
            type: 'broadcast',
            event: 'description',
            payload: {
              senderId: currentUid,
              targetId: targetPeerId,
              description: pc.localDescription,
            },
          })
        } catch (err) {
          console.warn('WebRTC negotiation error:', err)
        } finally {
          peerState.makingOffer = false
        }
      }

      pc.onicecandidate = (event) => {
        const currentUid = userIdRef.current
        if (event.candidate && channelRef.current && currentUid) {
          channelRef.current.send({
            type: 'broadcast',
            event: 'ice_candidate',
            payload: {
              senderId: currentUid,
              targetId: targetPeerId,
              candidate: event.candidate.toJSON(),
            },
          })
        }
      }

      const syncConnectionStatus = () => {
        if (!mountedRef.current) return
        const connectedIds: string[] = []
        let anyReconnecting = false
        for (const [pid, st] of peerConnectionsRef.current.entries()) {
          if (
            st.pc.connectionState === 'connected' ||
            st.pc.iceConnectionState === 'connected' ||
            st.pc.iceConnectionState === 'completed'
          ) {
            connectedIds.push(pid)
          } else if (
            st.pc.connectionState === 'disconnected' ||
            st.pc.iceConnectionState === 'disconnected'
          ) {
            anyReconnecting = true
          }
        }
        setActivePeers(connectedIds)
        if (connectedIds.length > 0) {
          setVoiceStatus('connected')
        } else if (anyReconnecting) {
          setVoiceStatus('reconnecting')
        } else if (peerConnectionsRef.current.size > 0) {
          setVoiceStatus('connecting')
        } else {
          setVoiceStatus('waiting')
        }
      }

      pc.oniceconnectionstatechange = () => {
        if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
          tryPlayAudioElement(audioEl)
        } else if (pc.iceConnectionState === 'failed') {
          try {
            pc.restartIce()
          } catch {}
        }
        syncConnectionStatus()
      }

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          tryPlayAudioElement(audioEl)
        } else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          setSpeakingPeers((prev) => {
            const next = { ...prev }
            delete next[targetPeerId]
            return next
          })
        }
        syncConnectionStatus()
      }

      return peerState
    },
    [destroyPeerConnection, tryPlayAudioElement]
  )

  // Helper: explicitly kick off an offer from the impolite peer (smaller userId)
  const initiateOfferIfLeader = useCallback(
    async (peerId: string, forceReset = false) => {
      const uid = userIdRef.current
      if (!uid || !channelRef.current || peerId === uid) return
      const peerState = getOrCreatePeerConnection(peerId, forceReset)
      if (peerState.isPolite) return // Wait for leader's offer
      if (peerState.makingOffer || peerState.pc.signalingState !== 'stable') return

      try {
        peerState.makingOffer = true
        const offer = await peerState.pc.createOffer({
          offerToReceiveAudio: true,
          offerToReceiveVideo: false,
        })
        if (peerState.pc.signalingState !== 'stable') return
        await peerState.pc.setLocalDescription(offer)
        channelRef.current.send({
          type: 'broadcast',
          event: 'description',
          payload: {
            senderId: uid,
            targetId: peerId,
            description: peerState.pc.localDescription,
          },
        })
      } catch (err) {
        console.warn('WebRTC offer initiate note:', err)
      } finally {
        peerState.makingOffer = false
      }
    },
    [getOrCreatePeerConnection]
  )

  // 3. Main Voice Room Lifecycle (Presence-backed discovery + non-blocking mic setup)
  useEffect(() => {
    if (!isEnabled || !roomId || !userId) {
      setVoiceStatus('idle')
      return
    }

    mountedRef.current = true
    setVoiceStatus('connecting')

    const supabase = createClient()
    const channelName = `live_webrtc_room_${roomId}`
    const channel = supabase.channel(channelName, {
      config: {
        broadcast: { self: false },
        presence: { key: userId },
      },
    })
    channelRef.current = channel

    // Unlock audio automatically on ANY click/tap inside the window while in a live call
    const handleGlobalGesture = () => {
      unlockAudio()
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', handleGlobalGesture, { passive: true })
    }

    let reconnectWatchdog: ReturnType<typeof setInterval> | null = null

    const initRoom = async () => {
      // 1. Fetch fresh ICE servers (STUN + TURN if configured)
      try {
        const res = await fetch('/api/webrtc/ice-servers')
        const data = await res.json()
        if (Array.isArray(data?.iceServers) && data.iceServers.length > 0) {
          iceServersRef.current = data.iceServers
        }
      } catch {}

      if (!mountedRef.current) return

      // 2. Start mic request in parallel — NEVER block signaling subscription on the browser mic prompt!
      setupLocalAudio(startUnmutedRef.current).catch(() => {})

      const connectPresentPeers = (forceReset = false) => {
        const state = channel.presenceState() as Record<string, any[]>
        const otherPeerIds = Object.keys(state).filter((id) => id && id !== userId)
        if (otherPeerIds.length === 0) {
          if (peerConnectionsRef.current.size === 0) setVoiceStatus('waiting')
          return
        }
        otherPeerIds.forEach((peerId) => {
          const existing = peerConnectionsRef.current.get(peerId)
          const needsConnect =
            forceReset ||
            !existing ||
            existing.pc.connectionState === 'failed' ||
            existing.pc.connectionState === 'closed' ||
            existing.pc.connectionState === 'disconnected'
          if (needsConnect) {
            if (userId < peerId) {
              initiateOfferIfLeader(peerId, forceReset)
            } else {
              // Ensure our receiver peerConnection is ready & nudge leader
              getOrCreatePeerConnection(peerId, forceReset)
              channel.send({
                type: 'broadcast',
                event: 'peer_ready',
                payload: { senderId: userId, targetId: peerId },
              })
            }
          }
        })
      }

      // 3. Wire Presence + Perfect Negotiation signaling handlers
      channel
        .on('presence', { event: 'sync' }, () => {
          connectPresentPeers(false)
        })
        .on('presence', { event: 'join' }, ({ key }) => {
          if (!key || key === userId) return
          if (userId < key) {
            initiateOfferIfLeader(key, true)
          } else {
            getOrCreatePeerConnection(key, true)
            channel.send({
              type: 'broadcast',
              event: 'peer_ready',
              payload: { senderId: userId, targetId: key },
            })
          }
        })
        .on('presence', { event: 'leave' }, ({ key }) => {
          if (!key || key === userId) return
          destroyPeerConnection(key)
        })
        .on('broadcast', { event: 'peer_ready' }, ({ payload }) => {
          if (!payload || payload.targetId !== userId || !payload.senderId) return
          initiateOfferIfLeader(payload.senderId, false)
        })
        .on('broadcast', { event: 'peer_leave' }, ({ payload }) => {
          if (!payload?.senderId || payload.senderId === userId) return
          destroyPeerConnection(payload.senderId)
        })
        .on('broadcast', { event: 'description' }, async ({ payload }) => {
          if (!payload || payload.targetId !== userId || !payload.description) return
          const { senderId, description } = payload
          const peerState = getOrCreatePeerConnection(senderId, false)
          const { pc, isPolite } = peerState

          try {
            const offerCollision =
              description.type === 'offer' &&
              (peerState.makingOffer || pc.signalingState !== 'stable')

            peerState.ignoreOffer = !isPolite && offerCollision
            if (peerState.ignoreOffer) return

            if (offerCollision) {
              await Promise.all([
                pc.setLocalDescription({ type: 'rollback' }),
                pc.setRemoteDescription(new RTCSessionDescription(description)),
              ])
            } else {
              await pc.setRemoteDescription(new RTCSessionDescription(description))
            }

            // Flush queued ICE candidates now that remoteDescription is set
            if (peerState.pendingCandidates.length > 0) {
              for (const cand of peerState.pendingCandidates) {
                await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {})
              }
              peerState.pendingCandidates = []
            }

            if (description.type === 'offer') {
              const answer = await pc.createAnswer()
              await pc.setLocalDescription(answer)
              channel.send({
                type: 'broadcast',
                event: 'description',
                payload: {
                  senderId: userId,
                  targetId: senderId,
                  description: pc.localDescription,
                },
              })
            }
          } catch (descErr) {
            console.warn('WebRTC description handling note:', descErr)
          }
        })
        .on('broadcast', { event: 'ice_candidate' }, async ({ payload }) => {
          if (!payload || payload.targetId !== userId || !payload.candidate) return
          const { senderId, candidate } = payload
          const peerState = getOrCreatePeerConnection(senderId, false)

          if (peerState.pc.remoteDescription && peerState.pc.remoteDescription.type) {
            try {
              await peerState.pc.addIceCandidate(new RTCIceCandidate(candidate))
            } catch (iceErr) {
              if (!peerState.ignoreOffer) {
                console.warn('ICE candidate note:', iceErr)
              }
            }
          } else {
            peerState.pendingCandidates.push(candidate)
          }
        })
        .on('broadcast', { event: 'mute_state' }, ({ payload }) => {
          if (!payload?.peerId) return
          setPeerMuteStates((prev) => ({ ...prev, [payload.peerId]: Boolean(payload.isMuted) }))
        })
        .on('broadcast', { event: 'speaking_state' }, ({ payload }) => {
          if (!payload?.peerId) return
          const speaking = Boolean(payload.isSpeaking)
          setSpeakingPeers((prev) => ({ ...prev, [payload.peerId]: speaking }))
          onPeerSpeakingChangeRef.current?.(payload.peerId, speaking)
        })
        .subscribe(async (status) => {
          if (status === 'SUBSCRIBED' && mountedRef.current) {
            setIsInitialized(true)
            setVoiceStatus('waiting')
            try {
              await channel.track({
                userId,
                userName,
                joinedAt: Date.now(),
              })
            } catch {}
            // Watchdog every 4s: automatically heals any stalled/missed handshake
            reconnectWatchdog = setInterval(() => {
              if (!mountedRef.current) return
              connectPresentPeers(false)
            }, 4000)
          }
        })
    }

    initRoom()

    return () => {
      mountedRef.current = false
      if (reconnectWatchdog) clearInterval(reconnectWatchdog)
      if (typeof window !== 'undefined') {
        window.removeEventListener('pointerdown', handleGlobalGesture)
      }

      setIsInitialized(false)
      setActivePeers([])
      setSpeakingPeers({})
      setAudioBlocked(false)
      setVoiceStatus('idle')

      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current)
      if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
        audioContextRef.current.close().catch(() => {})
        audioContextRef.current = null
      }

      if (channelRef.current && userIdRef.current) {
        try {
          channelRef.current.send({
            type: 'broadcast',
            event: 'peer_leave',
            payload: { senderId: userIdRef.current },
          })
          channelRef.current.untrack()
        } catch {}
      }

      for (const peerId of Array.from(peerConnectionsRef.current.keys())) {
        destroyPeerConnection(peerId)
      }

      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((track) => track.stop())
        localStreamRef.current = null
      }

      if (channelRef.current) {
        channelRef.current.unsubscribe()
        supabase.removeChannel(channelRef.current)
        channelRef.current = null
      }
    }
  }, [
    isEnabled,
    roomId,
    userId,
    userName,
    setupLocalAudio,
    getOrCreatePeerConnection,
    initiateOfferIfLeader,
    destroyPeerConnection,
    unlockAudio,
  ])

  // 4. Toggle Local Microphone Mute / Unmute (instant, also unlocks remote audio)
  const toggleMic = useCallback(async () => {
    try {
      await unlockAudio()

      let stream = localStreamRef.current
      if (!stream || !stream.getAudioTracks().some((t) => t.readyState === 'live')) {
        stream = await setupLocalAudio(true)
        return Boolean(stream)
      }

      const audioTrack = stream.getAudioTracks()[0]
      if (audioTrack) {
        const nextEnabled = !audioTrack.enabled
        audioTrack.enabled = nextEnabled
        setIsMicMuted(!nextEnabled)

        if (channelRef.current && userIdRef.current) {
          channelRef.current.send({
            type: 'broadcast',
            event: 'mute_state',
            payload: { peerId: userIdRef.current, isMuted: !nextEnabled },
          })
        }
        return nextEnabled
      }
      return false
    } catch (err) {
      console.error('Mic toggle error:', err)
      return false
    }
  }, [setupLocalAudio, unlockAudio])

  // 5. Toggle Speaker (Mute / Unmute incoming peer voice & unlock iOS audio)
  const toggleSpeaker = useCallback(() => {
    const nextSpeakerMuted = !isSpeakerMutedRef.current
    isSpeakerMutedRef.current = nextSpeakerMuted
    setIsSpeakerMuted(nextSpeakerMuted)
    peerConnectionsRef.current.forEach(({ audioElement }) => {
      audioElement.muted = nextSpeakerMuted
      if (!nextSpeakerMuted && audioElement.srcObject) {
        tryPlayAudioElement(audioElement)
      }
    })
    return nextSpeakerMuted
  }, [tryPlayAudioElement])

  return {
    isMicMuted,
    isSpeakerMuted,
    isSelfSpeaking,
    hasMicPermission,
    micErrorReason,
    isInitialized,
    voiceStatus,
    activePeers,
    speakingPeers,
    peerMuteStates,
    audioBlocked,
    unlockAudio,
    toggleMic,
    toggleSpeaker,
  }
}
