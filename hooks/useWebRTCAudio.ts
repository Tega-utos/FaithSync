'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { createClient } from '@/lib/supabase/client'

interface UseWebRTCAudioOptions {
  roomId: string | null
  userId: string | null
  userName?: string
  isEnabled: boolean
  onSpeakingChange?: (isSpeaking: boolean) => void
  onPeerSpeakingChange?: (peerId: string, isSpeaking: boolean) => void
}

interface PeerConnectionState {
  pc: RTCPeerConnection
  audioElement: HTMLAudioElement
  pendingCandidates: RTCIceCandidateInit[]
  isMuted: boolean
  isSpeaking: boolean
}

export function useWebRTCAudio({
  roomId,
  userId,
  userName = 'Member',
  isEnabled,
  onSpeakingChange,
  onPeerSpeakingChange,
}: UseWebRTCAudioOptions) {
  const [isMicMuted, setIsMicMuted] = useState(true) // Muted by default on entry
  const [isSpeakerMuted, setIsSpeakerMuted] = useState(false)
  const [isSelfSpeaking, setIsSelfSpeaking] = useState(false)
  const [activePeers, setActivePeers] = useState<string[]>([])
  const [speakingPeers, setSpeakingPeers] = useState<Record<string, boolean>>({})
  const [peerMuteStates, setPeerMuteStates] = useState<Record<string, boolean>>({})
  const [isInitialized, setIsInitialized] = useState(false)
  const [hasMicPermission, setHasMicPermission] = useState<boolean | null>(null)
  const [audioBlocked, setAudioBlocked] = useState(false)

  // Stable refs so inline callbacks or speaker toggles NEVER tear down the WebRTC session
  const onSpeakingChangeRef = useRef(onSpeakingChange)
  const onPeerSpeakingChangeRef = useRef(onPeerSpeakingChange)
  const isSpeakerMutedRef = useRef(isSpeakerMuted)

  useEffect(() => {
    onSpeakingChangeRef.current = onSpeakingChange
  }, [onSpeakingChange])

  useEffect(() => {
    onPeerSpeakingChangeRef.current = onPeerSpeakingChange
  }, [onPeerSpeakingChange])

  useEffect(() => {
    isSpeakerMutedRef.current = isSpeakerMuted
  }, [isSpeakerMuted])

  const localStreamRef = useRef<MediaStream | null>(null)
  const peerConnectionsRef = useRef<Map<string, PeerConnectionState>>(new Map())
  const audioContextRef = useRef<AudioContext | null>(null)
  const analyserRef = useRef<AnalyserNode | null>(null)
  const animFrameRef = useRef<number | null>(null)
  const iceServersRef = useRef<RTCIceServer[]>([
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  ])
  const channelRef = useRef<any>(null)
  const userIdRef = useRef(userId)

  useEffect(() => {
    userIdRef.current = userId
  }, [userId])

  // Helper: unlock / resume all audio elements & AudioContext (crucial for iPhone Safari / PWA)
  const unlockAudio = useCallback(async () => {
    if (audioContextRef.current && audioContextRef.current.state === 'suspended') {
      await audioContextRef.current.resume().catch(() => {})
    }
    let stillBlocked = false
    for (const { audioElement } of peerConnectionsRef.current.values()) {
      audioElement.muted = isSpeakerMutedRef.current
      if (audioElement.srcObject) {
        try {
          await audioElement.play()
        } catch {
          stillBlocked = true
        }
      }
    }
    setAudioBlocked(stillBlocked)
  }, [])

  // Helper: create and send an SDP offer for a given peer
  const sendOfferToPeer = useCallback(async (targetPeerId: string, pc: RTCPeerConnection) => {
    const uid = userIdRef.current
    if (!channelRef.current || !uid) return
    try {
      const offer = await pc.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: false,
      })
      await pc.setLocalDescription(offer)
      channelRef.current.send({
        type: 'broadcast',
        event: 'offer',
        payload: {
          senderId: uid,
          targetId: targetPeerId,
          sdp: pc.localDescription,
        },
      })
    } catch (err) {
      console.error('Error creating/sending WebRTC offer:', err)
    }
  }, [])

  // 1. Fetch ICE Servers configuration (STUN/TURN)
  useEffect(() => {
    fetch('/api/webrtc/ice-servers')
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data?.iceServers) && data.iceServers.length > 0) {
          iceServersRef.current = data.iceServers
        }
      })
      .catch((err) => {
        console.warn('Fallback to standard STUN server:', err)
      })
  }, [])

  // 2. Setup Local Audio Stream & Speaking Decibel Monitor
  const setupLocalAudio = useCallback(
    async (startUnmuted = false): Promise<MediaStream | null> => {
      if (localStreamRef.current && localStreamRef.current.getAudioTracks().length > 0) {
        if (startUnmuted) {
          localStreamRef.current.getAudioTracks().forEach((track) => {
            track.enabled = true
          })
          setIsMicMuted(false)
        }
        return localStreamRef.current
      }

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setHasMicPermission(false)
        return null
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        })

        stream.getAudioTracks().forEach((track) => {
          track.enabled = startUnmuted
        })

        localStreamRef.current = stream
        setHasMicPermission(true)
        setIsMicMuted(!startUnmuted)

        // Add audio track to any existing peer connections AND renegotiate
        for (const [peerId, { pc }] of peerConnectionsRef.current.entries()) {
          const senders = pc.getSenders()
          const hasAudio = senders.some((s) => s.track && s.track.kind === 'audio')
          if (!hasAudio) {
            stream.getAudioTracks().forEach((track) => {
              pc.addTrack(track, stream)
            })
            if (pc.signalingState === 'stable') {
              sendOfferToPeer(peerId, pc)
            }
          }
        }

        // Audio analysis for speaking detection
        try {
          const AudioCtx = window.AudioContext || (window as any).webkitAudioContext
          if (AudioCtx) {
            const ctx = new AudioCtx()
            audioContextRef.current = ctx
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
              if (!analyserRef.current || !localStreamRef.current) return

              const isAudioTrackLive = localStreamRef.current
                .getAudioTracks()
                .some((t) => t.enabled)

              if (isAudioTrackLive) {
                analyserRef.current.getByteFrequencyData(dataArray)
                let sum = 0
                for (let i = 0; i < bufferLength; i++) {
                  sum += dataArray[i]
                }
                const average = sum / bufferLength

                if (average > 16) {
                  speakingCount = Math.min(speakingCount + 1, 10)
                } else {
                  speakingCount = Math.max(speakingCount - 1, 0)
                }

                const speaking = speakingCount >= 2
                setIsSelfSpeaking((prev) => {
                  if (prev !== speaking) {
                    onSpeakingChangeRef.current?.(speaking)
                    const uid = userIdRef.current
                    if (channelRef.current && uid) {
                      channelRef.current.send({
                        type: 'broadcast',
                        event: 'speaking_state',
                        payload: { peerId: uid, isSpeaking: speaking },
                      })
                    }
                  }
                  return speaking
                })
              } else {
                setIsSelfSpeaking((prev) => {
                  if (prev) {
                    onSpeakingChangeRef.current?.(false)
                    const uid = userIdRef.current
                    if (channelRef.current && uid) {
                      channelRef.current.send({
                        type: 'broadcast',
                        event: 'speaking_state',
                        payload: { peerId: uid, isSpeaking: false },
                      })
                    }
                  }
                  return false
                })
              }

              animFrameRef.current = requestAnimationFrame(checkVolume)
            }

            animFrameRef.current = requestAnimationFrame(checkVolume)
          }
        } catch (audioCtxErr) {
          console.warn('AudioContext voice detector error:', audioCtxErr)
        }

        return stream
      } catch (err: any) {
        console.warn('Mic permission error / denied:', err)
        setHasMicPermission(false)
        return null
      }
    },
    [sendOfferToPeer]
  )

  // 3. Create Peer Connection for a specific peer (stable across re-renders)
  const createPeerConnection = useCallback(
    (targetPeerId: string, isInitiator: boolean) => {
      const existing = peerConnectionsRef.current.get(targetPeerId)
      if (existing) {
        return existing.pc
      }

      const pc = new RTCPeerConnection({
        iceServers: iceServersRef.current,
        iceCandidatePoolSize: 4,
      })

      // Attach audio element to DOM with playsInline for iOS Safari / PWA reliability
      const audioEl = document.createElement('audio')
      audioEl.autoplay = true
      audioEl.setAttribute('playsinline', 'true')
      audioEl.setAttribute('webkit-playsinline', 'true')
      audioEl.style.display = 'none'
      audioEl.volume = 1.0
      audioEl.muted = isSpeakerMutedRef.current
      if (typeof document !== 'undefined' && document.body) {
        document.body.appendChild(audioEl)
      }

      // Attach remote tracks
      pc.ontrack = (event) => {
        const remoteStream = event.streams?.[0] || new MediaStream([event.track])
        audioEl.srcObject = remoteStream
        audioEl.muted = isSpeakerMutedRef.current
        audioEl.play().then(
          () => setAudioBlocked(false),
          (playErr) => {
            console.warn('iOS/Browser autoplay blocked — tap to enable audio:', playErr)
            setAudioBlocked(true)
          }
        )
      }

      // Ensure an audio transceiver exists even if mic permission wasn't granted yet (allows smooth unmute renegotiation)
      if (localStreamRef.current && localStreamRef.current.getAudioTracks().length > 0) {
        localStreamRef.current.getTracks().forEach((track) => {
          pc.addTrack(track, localStreamRef.current!)
        })
      } else {
        try {
          pc.addTransceiver('audio', { direction: 'sendrecv' })
        } catch {}
      }

      // Send local ICE candidates to peer
      pc.onicecandidate = (event) => {
        const uid = userIdRef.current
        if (event.candidate && channelRef.current && uid) {
          channelRef.current.send({
            type: 'broadcast',
            event: 'ice_candidate',
            payload: {
              senderId: uid,
              targetId: targetPeerId,
              candidate: event.candidate.toJSON(),
            },
          })
        }
      }

      pc.oniceconnectionstatechange = () => {
        if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
          setActivePeers((prev) => (prev.includes(targetPeerId) ? prev : [...prev, targetPeerId]))
        } else if (pc.iceConnectionState === 'failed') {
          try {
            pc.restartIce()
          } catch {}
        }
      }

      pc.onconnectionstatechange = () => {
        if (
          pc.connectionState === 'disconnected' ||
          pc.connectionState === 'failed' ||
          pc.connectionState === 'closed'
        ) {
          setActivePeers((prev) => prev.filter((id) => id !== targetPeerId))
          setSpeakingPeers((prev) => {
            const next = { ...prev }
            delete next[targetPeerId]
            return next
          })
        } else if (pc.connectionState === 'connected') {
          setActivePeers((prev) => (prev.includes(targetPeerId) ? prev : [...prev, targetPeerId]))
        }
      }

      peerConnectionsRef.current.set(targetPeerId, {
        pc,
        audioElement: audioEl,
        pendingCandidates: [],
        isMuted: false,
        isSpeaking: false,
      })

      if (isInitiator) {
        sendOfferToPeer(targetPeerId, pc)
      }

      return pc
    },
    [sendOfferToPeer]
  )

  // 4. Main Lifecycle: Connect to Supabase Realtime Signaling Channel (ONLY restarts when room/enabled changes!)
  useEffect(() => {
    if (!isEnabled || !roomId || !userId) return

    let isMounted = true
    const supabase = createClient()
    const channelName = `live_webrtc_room_${roomId}`
    const channel = supabase.channel(channelName, {
      config: { broadcast: { self: false } },
    })
    channelRef.current = channel

    // Fetch latest ICE servers + initialize local audio, then subscribe
    const initRoom = async () => {
      try {
        const res = await fetch('/api/webrtc/ice-servers')
        const data = await res.json()
        if (Array.isArray(data?.iceServers) && data.iceServers.length > 0) {
          iceServersRef.current = data.iceServers
        }
      } catch {}

      await setupLocalAudio(false)
      if (!isMounted) return
      setIsInitialized(true)

      channel
        .on('broadcast', { event: 'peer_join' }, async ({ payload }) => {
          if (!payload || payload.senderId === userId) return
          const peerId = payload.senderId
          // Reply with peer_ack so both sides always see each other even on simultaneous joins
          channel.send({
            type: 'broadcast',
            event: 'peer_ack',
            payload: { senderId: userId, targetId: peerId, userName },
          })
          // Deterministic initiator (smaller userId sends offer — avoids SDP glare)
          if (userId < peerId) {
            createPeerConnection(peerId, true)
          }
        })
        .on('broadcast', { event: 'peer_ack' }, async ({ payload }) => {
          if (!payload || payload.targetId !== userId || payload.senderId === userId) return
          const peerId = payload.senderId
          if (userId < peerId) {
            createPeerConnection(peerId, true)
          }
        })
        .on('broadcast', { event: 'offer' }, async ({ payload }) => {
          if (!payload || payload.targetId !== userId) return
          const { senderId, sdp } = payload
          const pc = createPeerConnection(senderId, false)
          const peerState = peerConnectionsRef.current.get(senderId)
          try {
            await pc.setRemoteDescription(new RTCSessionDescription(sdp))

            // Flush any ICE candidates that arrived before the offer
            if (peerState && peerState.pendingCandidates.length > 0) {
              for (const cand of peerState.pendingCandidates) {
                await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {})
              }
              peerState.pendingCandidates = []
            }

            const answer = await pc.createAnswer()
            await pc.setLocalDescription(answer)
            channel.send({
              type: 'broadcast',
              event: 'answer',
              payload: {
                senderId: userId,
                targetId: senderId,
                sdp: pc.localDescription,
              },
            })
          } catch (offerErr) {
            console.error('Error handling offer:', offerErr)
          }
        })
        .on('broadcast', { event: 'answer' }, async ({ payload }) => {
          if (!payload || payload.targetId !== userId) return
          const { senderId, sdp } = payload
          const peerState = peerConnectionsRef.current.get(senderId)
          if (peerState?.pc) {
            try {
              await peerState.pc.setRemoteDescription(new RTCSessionDescription(sdp))
              if (peerState.pendingCandidates.length > 0) {
                for (const cand of peerState.pendingCandidates) {
                  await peerState.pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {})
                }
                peerState.pendingCandidates = []
              }
            } catch (ansErr) {
              console.error('Error handling answer:', ansErr)
            }
          }
        })
        .on('broadcast', { event: 'ice_candidate' }, async ({ payload }) => {
          if (!payload || payload.targetId !== userId) return
          const { senderId, candidate } = payload
          if (!candidate) return
          const peerState = peerConnectionsRef.current.get(senderId)
          if (!peerState?.pc) return

          if (peerState.pc.remoteDescription && peerState.pc.remoteDescription.type) {
            try {
              await peerState.pc.addIceCandidate(new RTCIceCandidate(candidate))
            } catch (iceErr) {
              console.warn('ICE candidate addition error:', iceErr)
            }
          } else {
            peerState.pendingCandidates.push(candidate)
          }
        })
        .on('broadcast', { event: 'mute_state' }, ({ payload }) => {
          if (!payload) return
          const { peerId, isMuted } = payload
          setPeerMuteStates((prev) => ({ ...prev, [peerId]: isMuted }))
        })
        .on('broadcast', { event: 'speaking_state' }, ({ payload }) => {
          if (!payload) return
          const { peerId, isSpeaking } = payload
          setSpeakingPeers((prev) => ({ ...prev, [peerId]: isSpeaking }))
          onPeerSpeakingChangeRef.current?.(peerId, isSpeaking)
        })
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            const announce = () => {
              if (!isMounted || !channelRef.current) return
              channel.send({
                type: 'broadcast',
                event: 'peer_join',
                payload: { senderId: userId, userName },
              })
            }
            announce()
            // Retry announce once after 2s in case peers subscribed simultaneously
            setTimeout(() => {
              if (peerConnectionsRef.current.size === 0) announce()
            }, 2000)
          }
        })
    }

    initRoom()

    return () => {
      isMounted = false
      setIsInitialized(false)
      setActivePeers([])
      setSpeakingPeers({})
      setAudioBlocked(false)
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current)
      if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
        audioContextRef.current.close().catch(() => {})
      }

      peerConnectionsRef.current.forEach(({ pc, audioElement }) => {
        try {
          audioElement.srcObject = null
          audioElement.pause()
          if (audioElement.parentNode) {
            audioElement.parentNode.removeChild(audioElement)
          }
          pc.close()
        } catch {}
      })
      peerConnectionsRef.current.clear()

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
  }, [isEnabled, roomId, userId, userName, setupLocalAudio, createPeerConnection])

  // 5. Toggle Local Microphone Mute / Unmute (also unlocks iOS remote audio on user tap!)
  const toggleMic = useCallback(async () => {
    try {
      await unlockAudio()

      let stream = localStreamRef.current
      if (!stream || stream.getAudioTracks().length === 0 || stream.getAudioTracks()[0].readyState === 'ended') {
        stream = await setupLocalAudio(true)
        if (stream) {
          setIsMicMuted(false)
          return true
        }
        return false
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

  // 6. Toggle Speaker (Mute / Unmute incoming peer voice & unlock iOS audio)
  const toggleSpeaker = useCallback(() => {
    const nextSpeakerMuted = !isSpeakerMutedRef.current
    isSpeakerMutedRef.current = nextSpeakerMuted
    setIsSpeakerMuted(nextSpeakerMuted)
    peerConnectionsRef.current.forEach(({ audioElement }) => {
      audioElement.muted = nextSpeakerMuted
      if (!nextSpeakerMuted && audioElement.srcObject) {
        audioElement.play().then(
          () => setAudioBlocked(false),
          () => setAudioBlocked(true)
        )
      }
    })
    return nextSpeakerMuted
  }, [])

  return {
    isMicMuted,
    isSpeakerMuted,
    isSelfSpeaking,
    hasMicPermission,
    isInitialized,
    activePeers,
    speakingPeers,
    peerMuteStates,
    audioBlocked,
    unlockAudio,
    toggleMic,
    toggleSpeaker,
  }
}
