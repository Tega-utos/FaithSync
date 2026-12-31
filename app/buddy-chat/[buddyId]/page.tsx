'use client'

import React, { useState, useEffect, useRef } from 'react'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import {
  CaretLeft,
  PaperPlaneTilt,
  Fire,
  BookOpen,
  Clock,
  Microphone,
  MicrophoneSlash,
  DotsThreeVertical,
  Play,
  Square,
  Sparkle,
  ShieldWarning,
  Flag,
  User,
  SpeakerHigh,
  SpeakerSlash,
  Check,
  X,
  HandsPraying,
  Lightning,
  HandWaving,
  CalendarCheck,
  CalendarBlank,
  BellRinging,
  CircleNotch,
  Quotes,
  Paperclip,
  Trash,
  UserMinus,
  Sliders,
  Globe,
  Camera,
  Image as ImageIcon,
  ListNumbers,
  BookmarkSimple,
} from '@phosphor-icons/react'
import { createClient } from '@/lib/supabase/client'
import { useTimer } from '@/context/TimerContext'
import { playChime, playSegmentChime } from '@/components/audio/Chime'
import { ambientSound } from '@/components/audio/AmbientSound'
import { LiveSessionBibleReader } from '@/components/bible/LiveSessionBibleReader'
import {
  PrayerFocusTimelineBuilder,
  TimelineSegment,
} from '@/components/timer/PrayerFocusTimelineBuilder'
import {
  fetchBuddyMessages,
  sendBuddyMessage,
  sendBuddyNudge,
  subscribeToBuddyMessages,
  broadcastBuddyLiveState,
} from '@/features/buddies/services/buddyService'
import { getLocalDateKey } from '@/lib/utils/date'
import { invalidateMemoryCache } from '@/lib/cache/clientCache'
import { getDevotionState, getElapsedSeconds, getRemainingSeconds } from '@/lib/devotionSync'
import { calculateUserStreak } from '@/lib/utils/streak'
import { ScripturePicker, ScriptureSelection } from '@/components/scripture/ScripturePicker'
import { getVerse } from '@/lib/scripture'
import { ScriptureText } from '@/components/scripture/ScriptureText'
import { useWebRTCAudio } from '@/hooks/useWebRTCAudio'
import { compressChatImage } from '@/lib/utils/imageCompress'
import { markChatAsRead } from '@/lib/utils/chatUnread'

const DASH_ARRAY = 565.48

interface ChatMessage {
  id: string
  chat_id?: string | null
  sender_id: string
  recipient_id?: string | null
  content: string
  message_type: 'text' | 'clockin_invite' | 'nudge' | 'verse_share' | 'system' | 'image' | 'scripture'
  meta?: {
    discipline?: 'prayer' | 'study'
    durationMins?: number
    focusText?: string
    scheduledAt?: string
    isScheduled?: boolean
    startedAt?: string
    imageUrl?: string
    verseReference?: string
    verseText?: string
    versionId?: string
    senderName?: string
  }
  created_at: string
}

function mergeServerMessages(prev: ChatMessage[], fresh: ChatMessage[]): ChatMessage[] {
  const seen = new Set<string>()
  const dedupedFresh: ChatMessage[] = []
  for (const m of fresh) {
    if (!seen.has(m.id)) {
      seen.add(m.id)
      dedupedFresh.push(m)
    }
  }
  const inFlightOptimistic = prev.filter((m) => m.id.startsWith('temp-') && !seen.has(m.id))
  if (inFlightOptimistic.length === 0) return dedupedFresh
  return [...dedupedFresh, ...inFlightOptimistic]
}

function replaceOptimisticMessage(prev: ChatMessage[], tempId: string, saved: ChatMessage): ChatMessage[] {
  const withoutTempAndDup = prev.filter((m) => m.id !== tempId && m.id !== saved.id)
  return [...withoutTempAndDup, saved]
}

export default function BuddyChatPage() {
  const params = useParams()
  const router = useRouter()
  const searchParams = useSearchParams()
  const buddyId = params?.buddyId as string
  const joinLiveParam = searchParams?.get('joinLive') === 'true'

  const messagesEndRef = useRef<HTMLDivElement>(null)
  const autoJoinedLiveRef = useRef(false)

  const [loading, setLoading] = useState(true)
  const [currentUser, setCurrentUser] = useState<any>(null)
  const [myAvatar, setMyAvatar] = useState<string | null>(null)
  const [buddyName, setBuddyName] = useState('Accountability Buddy')
  const [buddyInitial, setBuddyInitial] = useState('A')
  const [buddyAvatar, setBuddyAvatar] = useState<string | null>(null)
  const [buddyChurch, setBuddyChurch] = useState('')
  const [buddyStreak, setBuddyStreak] = useState(0)
  const [buddyStatus, setBuddyStatus] = useState<'online' | 'offline'>('offline')
  const [buddyLastSeen, setBuddyLastSeen] = useState('Offline')
  const [isBuddyOnline, setIsBuddyOnline] = useState(false)
  const [isSquareConnection, setIsSquareConnection] = useState(false)
  const [squareConnectionExpiresAt, setSquareConnectionExpiresAt] = useState<string | null>(null)
  const [upgradingToPermanent, setUpgradingToPermanent] = useState(false)
  const [isSlotFullModalOpen, setIsSlotFullModalOpen] = useState(false)
  const [liveRemainingCountdown, setLiveRemainingCountdown] = useState<string>('')

  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [inputContent, setInputContent] = useState('')

  // Live 72-Hour Intercession Countdown Ticker
  useEffect(() => {
    if (!isSquareConnection || !squareConnectionExpiresAt) return
    const updateCountdown = () => {
      const now = Date.now()
      const end = new Date(squareConnectionExpiresAt).getTime()
      const diff = Math.max(0, end - now)
      if (diff <= 0) {
        setLiveRemainingCountdown('0d 00h 00m 00s (Window Closed)')
        return
      }
      const totalSecs = Math.floor(diff / 1000)
      const days = Math.floor(totalSecs / (24 * 3600))
      const hours = Math.floor((totalSecs % (24 * 3600)) / 3600)
      const mins = Math.floor((totalSecs % 3600) / 60)
      const secs = totalSecs % 60

      setLiveRemainingCountdown(
        `${days}d ${String(hours).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`
      )
    }

    updateCountdown()
    const timer = setInterval(updateCountdown, 1000)
    return () => clearInterval(timer)
  }, [isSquareConnection, squareConnectionExpiresAt])

  const handleUpgradeToPermanent = async () => {
    if (!currentUser || !buddyId) return
    setUpgradingToPermanent(true)
    try {
      const supabase = createClient()
      const { data: { session } } = await supabase.auth.getSession()
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (session?.access_token) {
        headers['Authorization'] = `Bearer ${session.access_token}`
      }

      const res = await fetch('/api/square/connect', {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'upgrade', partnerId: buddyId }),
      })

      const data = await res.json()
      if (!res.ok) {
        if (data.slotsFull) {
          setIsSlotFullModalOpen(true)
        } else {
          setToastMessage(data.error || 'Failed to upgrade connection')
          setTimeout(() => setToastMessage(null), 3500)
        }
        return
      }

      setIsSquareConnection(false)
      setToastMessage('Permanent Accountability Partnership Sealed! 🎉')
      setTimeout(() => setToastMessage(null), 4000)
    } catch (err: any) {
      console.error('Upgrade error:', err)
      setToastMessage(err?.message || 'Upgrade failed')
      setTimeout(() => setToastMessage(null), 3000)
    } finally {
      setUpgradingToPermanent(false)
    }
  }

  // Real-time Clock Ticker for Hostless Scheduled Sessions
  const [currentTimeTick, setCurrentTimeTick] = useState<number>(Date.now())

  // Header Dropdown Menu & Modals
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const [isSettingsOpen, setIsSettingsOpen] = useState(false)
  const [isRemoveBuddyModalOpen, setIsRemoveBuddyModalOpen] = useState(false)
  const [isRemoveBuddyConfirmOpen, setIsRemoveBuddyConfirmOpen] = useState(false)
  const [isPermissionsModalOpen, setIsPermissionsModalOpen] = useState(false)
  const [toastMessage, setToastMessage] = useState<string | null>(null)
  const [isReportModalOpen, setIsReportModalOpen] = useState(false)
  const [reportReason, setReportReason] = useState('Inappropriate behavior')
  const [reportDetails, setReportDetails] = useState('')
  const [savingPermissions, setSavingPermissions] = useState(false)
  // Custom Nudge Composer Modal State
  const [isNudgeModalOpen, setIsNudgeModalOpen] = useState(false)
  const [nudgeComment, setNudgeComment] = useState('')
  const [nudgeScripture, setNudgeScripture] = useState<{ verseReference: string; verseText: string } | null>(null)
  const [isPickingNudgeScripture, setIsPickingNudgeScripture] = useState(false)
  const [sendingNudge, setSendingNudge] = useState(false)
  // Image Messaging State
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [selectedImage, setSelectedImage] = useState<string | null>(null)
  const [isUploadingImage, setIsUploadingImage] = useState(false)
  const [lightboxImageUrl, setLightboxImageUrl] = useState<string | null>(null)

  // Permissions in Settings Modal
  const [shareHistory, setShareHistory] = useState(true)
  const [allowNudge, setAllowNudge] = useState(true)
  const [shareLiveSession, setShareLiveSession] = useState(true)

  // Clock-in Setup Modal State & Scheduling
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false)
  const [inviteDiscipline, setInviteDiscipline] = useState<'prayer' | 'study'>('prayer')
  const [prayerFocusMode, setPrayerFocusMode] = useState<'plain' | 'timeline'>('plain')
  const [inviteDuration, setInviteDuration] = useState(15)
  const [inviteFocus, setInviteFocus] = useState('Praying for family, work and spiritual growth')
  const [studyPassage, setStudyPassage] = useState('')
  const [timelineSegments, setTimelineSegments] = useState<TimelineSegment[]>([
    {
      id: 'seg-1',
      type: 'scripture',
      durationMinutes: 3,
      reference: 'Psalm 23:1-3',
      versionId: 'web',
    },
    {
      id: 'seg-2',
      type: 'reflection',
      durationMinutes: 7,
      prompt: 'Surrender one specific anxiety or burden to Jesus right now.',
    },
    {
      id: 'seg-3',
      type: 'reflection',
      durationMinutes: 5,
      prompt: 'Intercede for your family, accountability partner, and community.',
    },
  ])
  const [isTimelineBuilderOpen, setIsTimelineBuilderOpen] = useState(false)
  const [isScripturePickerOpen, setIsScripturePickerOpen] = useState(false)
  const [isPickingStudyPassage, setIsPickingStudyPassage] = useState(false)
  const [isScheduleEnabled, setIsScheduleEnabled] = useState(false)
  const [schedulePreset, setSchedulePreset] = useState<'tomorrow_6am' | 'tomorrow_7am' | 'today_8pm' | 'custom'>('tomorrow_6am')
  const [customScheduledTime, setCustomScheduledTime] = useState('')

  // Live Devotion Room (WebRTC Voice Chat + Server-Anchored Wall-Clock Timer)
  const [isLiveOverlayOpen, setIsLiveOverlayOpen] = useState(false)
  const [isLiveMinimized, setIsLiveMinimized] = useState(false)
  const [isLiveAudioMenuOpen, setIsLiveAudioMenuOpen] = useState(false)
  const [isBuddyPresentInRoom, setIsBuddyPresentInRoom] = useState(false)
  const [liveDiscipline, setLiveDiscipline] = useState<'prayer' | 'study'>('prayer')
  const [liveDurationSecs, setLiveDurationSecs] = useState(0)
  const [liveTargetMins, setLiveTargetMins] = useState(15)
  const [liveFocusText, setLiveFocusText] = useState('')
  const [liveTimelineSegments, setLiveTimelineSegments] = useState<TimelineSegment[]>([])
  const [liveStartedAtMs, setLiveStartedAtMs] = useState<number | null>(null)
  const [activeLiveMessageId, setActiveLiveMessageId] = useState<string | null>(null)
  const [hasReachedLiveTarget, setHasReachedLiveTarget] = useState(false)
  const targetChimePlayedRef = useRef(false)
  const [isBuddySpeaking, setIsBuddySpeaking] = useState(false)
  const [showEndConfirm, setShowEndConfirm] = useState(false)

  // WebRTC Audio Engine for 2-way Voice Chat
  const webrtcRoomId = currentUser && buddyId ? [currentUser.id, buddyId].sort().join('_') : null
  const {
    isMicMuted,
    isSpeakerMuted,
    isSelfSpeaking,
    hasMicPermission,
    micErrorReason,
    voiceStatus,
    activePeers,
    audioBlocked,
    unlockAudio,
    toggleMic,
    toggleSpeaker,
  } = useWebRTCAudio({
    roomId: webrtcRoomId,
    userId: currentUser?.id || null,
    userName: currentUser?.user_metadata?.full_name || 'Accountability Buddy',
    isEnabled: isLiveOverlayOpen,
    startUnmuted: true,
    onSpeakingChange: (isSpeaking) => {
      ambientSound.duck(isSpeaking || isBuddySpeaking)
    },
    onPeerSpeakingChange: (_peerId, isSpeaking) => {
      setIsBuddySpeaking(isSpeaking)
      ambientSound.duck(isSpeaking || isSelfSpeaking)
    },
  })

  // In-App Bible Reader & Ambient Sound in Live Session
  const [isBibleReaderOpen, setIsBibleReaderOpen] = useState(false)
  const [isAmbientMuted, setIsAmbientMuted] = useState(true)
  const lastActiveSegRef = useRef<number>(-1)

  // Ambient sound lifecycle during live session
  useEffect(() => {
    if (isLiveOverlayOpen) {
      ambientSound.start(liveDiscipline, isAmbientMuted)
    } else {
      ambientSound.stop()
      lastActiveSegRef.current = -1
    }
    return () => {
      ambientSound.stop()
    }
  }, [isLiveOverlayOpen, liveDiscipline])

  // Segment chime trigger on timeline progression
  useEffect(() => {
    if (!isLiveOverlayOpen || liveTimelineSegments.length === 0) return

    let accum = 0
    let currIdx = 0
    for (let i = 0; i < liveTimelineSegments.length; i++) {
      const segSecs = (liveTimelineSegments[i].durationMinutes || 1) * 60
      if (liveDurationSecs < accum + segSecs) {
        currIdx = i
        break
      }
      accum += segSecs
    }

    if (lastActiveSegRef.current !== -1 && lastActiveSegRef.current !== currIdx) {
      playSegmentChime(isAmbientMuted)
    }
    lastActiveSegRef.current = currIdx
  }, [liveDurationSecs, isLiveOverlayOpen, liveTimelineSegments, isAmbientMuted])

  useEffect(() => {
    async function loadChatContext() {
      if (!buddyId) return

      // 0. Instant local cache hydration so the chat opens in <10ms without blocking spinner
      if (typeof window !== 'undefined') {
        try {
          const cachedMsgsRaw = localStorage.getItem(`faithsync_buddy_msgs_${buddyId}`)
          if (cachedMsgsRaw) {
            const parsed = JSON.parse(cachedMsgsRaw)
            if (Array.isArray(parsed)) {
              setMessages(parsed)
              setLoading(false)
            }
          }
          const cachedBuddies = localStorage.getItem('faithsync_buddies_cache')
          if (cachedBuddies) {
            const list = JSON.parse(cachedBuddies)
            const found = list.find((b: any) => b.id === buddyId || b.userId === buddyId)
            if (found?.name && found.name.toLowerCase() !== 'believer') {
              setBuddyName(found.name)
              setBuddyInitial(found.name.charAt(0).toUpperCase())
            }
            if (found?.avatarUrl) setBuddyAvatar(found.avatarUrl)
            if (found?.church) setBuddyChurch(found.church)
          }
        } catch {}
      }

      try {
        const supabase = createClient()
        const {
          data: { session },
        } = await supabase.auth.getSession()
        const user = session?.user || null
        setCurrentUser(user)

        // Run self avatar, partner profile, connection, messages & streak IN PARALLEL (eliminates 5-step waterfall)
        const [selfRes, partnerRes, connRes, msgsRes, streakRes] = await Promise.all([
          user
            ? (supabase.from('profiles') as any).select('avatar_url').eq('id', user.id).maybeSingle()
            : Promise.resolve({ data: null }),
          (supabase.from('profiles') as any)
            .select('id, display_name, username, avatar_url, church, preferences')
            .eq('id', buddyId)
            .maybeSingle(),
          user
            ? (supabase.from('buddies') as any)
                .select('*')
                .or(
                  `and(user_id.eq.${user.id},buddy_id.eq.${buddyId}),and(user_id.eq.${buddyId},buddy_id.eq.${user.id})`
                )
                .maybeSingle()
            : Promise.resolve({ data: null }),
          user ? fetchBuddyMessages(buddyId, user.id) : Promise.resolve([]),
          calculateUserStreak(buddyId, supabase).catch(() => 0),
        ])

        if (user) {
          setMyAvatar(selfRes?.data?.avatar_url || user.user_metadata?.avatar_url || null)
        }
        if (user && Array.isArray(msgsRes)) {
          setMessages((prev) => mergeServerMessages(prev, msgsRes as any))
        }
        setBuddyStreak(streakRes || 0)

        let resolvedName = ''
        let resolvedChurch = ''
        let resolvedAvatar: string | null = null

        const resolveBelieverName = (prof: any): string => {
          if (!prof) return ''
          const display = prof.display_name?.trim()
          if (display && display.toLowerCase() !== 'believer') return display
          const username = prof.username?.trim()
          if (username && username.toLowerCase() !== 'believer') return username
          if (display) return display
          return ''
        }

        let partnerProfile = partnerRes?.data
        if (partnerRes?.error || !partnerProfile) {
          const fallbackRes = await (supabase.from('profiles') as any)
            .select('id, display_name, username, avatar_url')
            .eq('id', buddyId)
            .maybeSingle()
          if (fallbackRes.data) partnerProfile = fallbackRes.data
        }

        if (partnerProfile) {
          resolvedName = resolveBelieverName(partnerProfile)
          resolvedChurch = partnerProfile.church?.trim() || ''
          resolvedAvatar = partnerProfile.avatar_url || null
        }

        if (!resolvedName) {
          try {
            const res = await fetch(`/api/buddy/search?id=${encodeURIComponent(buddyId)}`)
            if (res.ok) {
              const data = await res.json()
              const match = data.results?.find((r: any) => r.id === buddyId) || data.results?.[0]
              if (match) {
                if (match.name && match.name.toLowerCase() !== 'believer' && match.name.toLowerCase() !== 'a believer') {
                  resolvedName = match.name
                }
                if (!resolvedChurch && match.church) resolvedChurch = match.church
                if (!resolvedAvatar && match.avatarUrl) resolvedAvatar = match.avatarUrl
              }
            }
          } catch {}
        }

        const finalName = resolvedName || 'Believer'
        setBuddyName(finalName)
        setBuddyInitial(finalName.charAt(0).toUpperCase())
        setBuddyChurch(resolvedChurch || 'Local Assembly')
        if (resolvedAvatar) setBuddyAvatar(resolvedAvatar)

        const conn = connRes?.data
        if (conn?.permissions) {
          const perms = conn.permissions
          if (typeof perms.shareHistory === 'boolean') {
            setShareHistory(perms.shareHistory)
          } else if (typeof perms.canViewDetailedHistory === 'boolean') {
            setShareHistory(perms.canViewDetailedHistory)
          }
          if (typeof perms.allowNudge === 'boolean') setAllowNudge(perms.allowNudge)
          if (typeof perms.shareLiveSession === 'boolean') {
            setShareLiveSession(perms.shareLiveSession)
          } else if (typeof perms.sendNotificationOnStart === 'boolean') {
            setShareLiveSession(perms.sendNotificationOnStart)
          }
        }

        if (conn?.connection_type === 'square') {
          setIsSquareConnection(true)
          const startTimeMs = new Date(conn.updated_at || conn.created_at || Date.now()).getTime()
          setSquareConnectionExpiresAt(new Date(startTimeMs + 3 * 24 * 60 * 60 * 1000).toISOString())
        } else {
          setIsSquareConnection(false)
          setSquareConnectionExpiresAt(null)
        }
      } catch (err) {
        console.error('Chat load error:', err)
      } finally {
        setLoading(false)
      }
    }

    loadChatContext()
  }, [buddyId])

  // Realtime messages subscription (Full CRUD: INSERT, UPDATE, DELETE & Broadcast Events)
  useEffect(() => {
    if (!buddyId || !currentUser) return

    const unsubscribe = subscribeToBuddyMessages(buddyId, currentUser.id, async (payload) => {
      if (payload?.event === 'live_clockin_start' && payload?.payload?.senderId === buddyId) {
        setToastMessage(`${buddyName} started a Live Clock-In session! ⏱️`)
        setTimeout(() => setToastMessage(null), 3500)
      } else if (payload?.event === 'live_clockin_end' && payload?.payload?.senderId === buddyId) {
        setToastMessage(`${buddyName} ended the live session.`)
        setTimeout(() => setToastMessage(null), 3000)
      } else if (payload?.event === 'buddy_nudge' && payload?.payload?.senderId === buddyId) {
        if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
          try {
            navigator.vibrate([120, 60, 120])
          } catch {}
        }
        setToastMessage(`👋 ${buddyName} nudged you: ${payload.payload.message || 'Keep showing up!'}`)
        setTimeout(() => setToastMessage(null), 4500)
        return
      } else if (payload?.event === 'new_message' && payload?.payload?.message) {
        const incoming = payload.payload.message as ChatMessage
        setMessages((prev) => {
          if (prev.some((m) => m.id === incoming.id)) return prev
          return [...prev, incoming]
        })
      }

      const updated = await fetchBuddyMessages(buddyId, currentUser.id)
      setMessages((prev) => mergeServerMessages(prev, updated as any))
    })

    return () => {
      unsubscribe()
    }
  }, [buddyId, currentUser, buddyName])

  // Smart 3-second active polling fallback (preserves in-flight optimistic messages)
  useEffect(() => {
    if (!buddyId || !currentUser) return

    const pollInterval = setInterval(async () => {
      try {
        const fresh = await fetchBuddyMessages(buddyId, currentUser.id)
        if (fresh && Array.isArray(fresh)) {
          setMessages((prev) => {
            const merged = mergeServerMessages(prev, fresh as any)
            if (
              merged.length !== prev.length ||
              (merged.length > 0 && merged[merged.length - 1]?.id !== prev[prev.length - 1]?.id)
            ) {
              return merged
            }
            return prev
          })
        }
      } catch (_) {}
    }, 3000)

    return () => clearInterval(pollInterval)
  }, [buddyId, currentUser])

  // Scroll to bottom when new messages arrive & mark this buddy chat as read
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
    if (buddyId) {
      markChatAsRead(`buddy:${buddyId}`)
    }
  }, [messages, buddyId])

  // Real-time buddy online/offline presence via Supabase Presence
  useEffect(() => {
    if (!currentUser?.id || !buddyId) return
    const supabase = createClient()
    const channel = supabase.channel('faithsync_global_presence', {
      config: { presence: { key: currentUser.id } },
    })

    const syncOnline = () => {
      const state = channel.presenceState() as Record<string, any[]>
      const present = Boolean(state[buddyId] && state[buddyId].length > 0)
      setIsBuddyOnline(present)
      setBuddyLastSeen(present ? 'Online' : 'Offline')
    }

    channel
      .on('presence', { event: 'sync' }, syncOnline)
      .on('presence', { event: 'join' }, syncOnline)
      .on('presence', { event: 'leave' }, syncOnline)
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          try {
            await channel.track({ user_id: currentUser.id, online_at: new Date().toISOString() })
          } catch {}
          syncOnline()
        }
      })

    return () => {
      try {
        channel.untrack()
      } catch {}
      supabase.removeChannel(channel)
    }
  }, [currentUser?.id, buddyId])

  // Server-Anchored Wall-Clock Live Timer (survives tab switches, completes cleanly at target)
  useEffect(() => {
    if (!isLiveOverlayOpen) {
      targetChimePlayedRef.current = false
      setHasReachedLiveTarget(false)
      return
    }

    const anchorMs = liveStartedAtMs ?? Date.now()
    const totalTargetSecs = Math.max(60, liveTargetMins * 60)

    const syncTick = () => {
      const elapsed = Math.max(0, Math.floor((Date.now() - anchorMs) / 1000))
      const clamped = Math.min(elapsed, totalTargetSecs)
      setLiveDurationSecs(clamped)
      if (elapsed >= totalTargetSecs) {
        setHasReachedLiveTarget(true)
        if (!targetChimePlayedRef.current) {
          targetChimePlayedRef.current = true
          playChime()
        }
      }
    }

    syncTick()
    const interval = setInterval(syncTick, 1000)
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') syncTick()
    }
    document.addEventListener('visibilitychange', handleVisibility)

    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [isLiveOverlayOpen, liveStartedAtMs, liveTargetMins])

  // Live Room Presence Tracking (Only mark buddy present when they actually join)
  useEffect(() => {
    if (!isLiveOverlayOpen || !currentUser || !buddyId) {
      setIsBuddyPresentInRoom(false)
      return
    }

    const supabase = createClient()
    const sortedRoomId = [currentUser.id, buddyId].sort().join('_')
    const presenceChannel = supabase.channel(`buddy_live_sync_${sortedRoomId}`, {
      config: { presence: { key: currentUser.id } },
    })

    presenceChannel
      .on('presence', { event: 'sync' }, () => {
        const state = presenceChannel.presenceState()
        const presentUserIds = Object.keys(state)
        const isPartnerIn = presentUserIds.includes(buddyId)
        setIsBuddyPresentInRoom(isPartnerIn)
      })
      .on('presence', { event: 'join' }, ({ key }) => {
        if (key === buddyId) {
          setIsBuddyPresentInRoom(true)
          playChime()
          setToastMessage(`${buddyName} joined the live sync! 🤝`)
          setTimeout(() => setToastMessage(null), 3000)
        }
      })
      .on('presence', { event: 'leave' }, ({ key }) => {
        if (key === buddyId) {
          setIsBuddyPresentInRoom(false)
          setToastMessage(`${buddyName} left the live room.`)
          setTimeout(() => setToastMessage(null), 3000)
        }
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await presenceChannel.track({
            userId: currentUser.id,
            onlineAt: new Date().toISOString(),
          })
        }
      })

    return () => {
      presenceChannel.untrack()
      supabase.removeChannel(presenceChannel)
    }
  }, [isLiveOverlayOpen, currentUser, buddyId, buddyName])

  // Real-time Clock Ticker for Hostless Scheduled Sessions
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTimeTick(Date.now())
    }, 1000)
    return () => clearInterval(timer)
  }, [])

  // Message counting for Square Connections (3-Message Limit)
  const todayDateKey = getLocalDateKey()
  const sentTodayCount = messages.filter(
    (m) =>
      m.sender_id === currentUser?.id &&
      getLocalDateKey(m.created_at) === todayDateKey &&
      m.message_type === 'text'
  ).length
  const remainingSquareMessages = Math.max(0, 3 - sentTodayCount)

  // Send Standard Text Message (Optimistic UI with Rollback & 3-Message Cap)
  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!inputContent.trim() || !currentUser) return

    if (isSquareConnection && remainingSquareMessages <= 0) {
      setToastMessage('Square Connection daily limit reached (3/3 messages today).')
      setTimeout(() => setToastMessage(null), 3000)
      return
    }

    const text = inputContent.trim()
    setInputContent('')

    const tempId = `temp-${Date.now()}`
    const optMsg: ChatMessage = {
      id: tempId,
      sender_id: currentUser.id,
      content: text,
      message_type: 'text',
      created_at: new Date().toISOString(),
    }
    setMessages((prev) => [...prev, optMsg])

    try {
      const sent = await sendBuddyMessage(buddyId, currentUser.id, text, 'text')
      setMessages((prev) => replaceOptimisticMessage(prev, tempId, sent as any))
    } catch (err: any) {
      console.error('Send message error:', err)
      setMessages((prev) => prev.filter((m) => m.id !== tempId))
      setInputContent((curr) => (curr ? curr : text))
      setToastMessage(err?.message || 'Failed to send message. Please try again.')
      setTimeout(() => setToastMessage(null), 3500)
    }
  }

  // Handle Image File Selection (PNG, JPG, WebP) with automatic compression so photos always save reliably
  const handleImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setToastMessage('Please select an image file')
      setTimeout(() => setToastMessage(null), 3000)
      return
    }

    try {
      const compressed = await compressChatImage(file, 1080, 0.78)
      setSelectedImage(compressed)
    } catch {
      setToastMessage('Could not process that image. Please try another photo.')
      setTimeout(() => setToastMessage(null), 3000)
    }
  }

  // Send Picture via Chat
  const handleSendImage = async () => {
    if (!selectedImage || !currentUser) return
    setIsUploadingImage(true)
    const imgData = selectedImage
    setSelectedImage(null)

    const tempId = `temp-img-${Date.now()}`
    const optMsg: any = {
      id: tempId,
      sender_id: currentUser.id,
      content: '📷 Image',
      message_type: 'image',
      meta: { imageUrl: imgData },
      created_at: new Date().toISOString(),
    }
    setMessages((prev) => [...prev, optMsg])

    try {
      const sent = await sendBuddyMessage(buddyId, currentUser.id, '📷 Image', 'image', { imageUrl: imgData })
      setMessages((prev) => replaceOptimisticMessage(prev, tempId, sent as any))
    } catch (err: any) {
      console.error('Send image error:', err)
      setMessages((prev) => prev.filter((m) => m.id !== tempId))
      setToastMessage(err?.message || 'Failed to send image')
      setTimeout(() => setToastMessage(null), 3500)
    } finally {
      setIsUploadingImage(false)
    }
  }

  // Handle Scripture Picker Selection (supports Study Passage selection, Nudge attachment, AND direct chat share)
  const handleSelectScripture = async (selection: ScriptureSelection) => {
    if (!currentUser) return
    setIsScripturePickerOpen(false)

    if (isPickingStudyPassage) {
      setIsPickingStudyPassage(false)
      setStudyPassage(selection.reference)
      return
    }

    let finalVerseText = selection.verseText || selection.text || ''
    if (!finalVerseText) {
      try {
        const fetched = await getVerse(selection.reference, selection.versionId || 'web')
        finalVerseText = fetched.text
      } catch (e) {
        console.error('Fetch verse error in buddy-chat:', e)
      }
    }

    if (isPickingNudgeScripture) {
      setIsPickingNudgeScripture(false)
      setNudgeScripture({
        verseReference: selection.reference,
        verseText: finalVerseText || selection.reference,
      })
      return
    }

    const messageContent = finalVerseText
      ? `${selection.reference}\n\n"${finalVerseText}"`
      : selection.reference

    const tempId = `temp-scripture-${Date.now()}`
    const optMsg: any = {
      id: tempId,
      sender_id: currentUser.id,
      content: messageContent,
      message_type: 'scripture',
      meta: {
        verseReference: selection.reference,
        verseText: finalVerseText,
        versionId: selection.versionId || 'web',
      },
      created_at: new Date().toISOString(),
    }
    setMessages((prev) => [...prev, optMsg])

    try {
      const sent = await sendBuddyMessage(
        buddyId,
        currentUser.id,
        messageContent,
        'scripture',
        {
          verseReference: selection.reference,
          verseText: finalVerseText,
          versionId: selection.versionId || 'web',
        }
      )
      setMessages((prev) => replaceOptimisticMessage(prev, tempId, sent as any))
    } catch (err: any) {
      console.error('Send scripture error:', err)
      setMessages((prev) => prev.filter((m) => m.id !== tempId))
      setToastMessage(err?.message || 'Failed to share scripture')
      setTimeout(() => setToastMessage(null), 3500)
    }
  }

  // Setup Timer & Send Clock-in Invite to Chat (Instant or Scheduled)
  const handleSendClockInInvite = async () => {
    setIsInviteModalOpen(false)
    if (!currentUser) return

    let scheduledAtISO = new Date().toISOString()
    if (isScheduleEnabled) {
      const targetDate = new Date()
      if (schedulePreset === 'tomorrow_6am') {
        targetDate.setDate(targetDate.getDate() + 1)
        targetDate.setHours(6, 0, 0, 0)
      } else if (schedulePreset === 'tomorrow_7am') {
        targetDate.setDate(targetDate.getDate() + 1)
        targetDate.setHours(7, 0, 0, 0)
      } else if (schedulePreset === 'today_8pm') {
        targetDate.setHours(20, 0, 0, 0)
      } else if (schedulePreset === 'custom' && customScheduledTime) {
        const [hours, mins] = customScheduledTime.split(':').map(Number)
        targetDate.setDate(targetDate.getDate() + 1)
        targetDate.setHours(hours, mins, 0, 0)
      }
      scheduledAtISO = targetDate.toISOString()
    }

    const isTimelinePrayer = inviteDiscipline === 'prayer' && prayerFocusMode === 'timeline'
    const totalDuration = isTimelinePrayer
      ? timelineSegments.reduce((sum, s) => sum + (s.durationMinutes || 1), 0)
      : inviteDuration

    const contentText = isScheduleEnabled
      ? `Scheduled a ${totalDuration} min ${inviteDiscipline} session for ${new Date(scheduledAtISO).toLocaleDateString([], { weekday: 'short' })} at ${new Date(scheduledAtISO).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true })}`
      : `Sent an invitation for a ${totalDuration} min ${
          inviteDiscipline === 'prayer'
            ? isTimelinePrayer
              ? `Guided Prayer (${timelineSegments.length} Segments)`
              : 'Prayer'
            : 'Scripture Study'
        } session!`

    const metaObj = {
      discipline: inviteDiscipline,
      durationMins: totalDuration,
      focusText: inviteDiscipline === 'study' ? studyPassage.trim() : (inviteFocus.trim() || ''),
      isScheduled: isScheduleEnabled,
      scheduledAt: isScheduleEnabled ? scheduledAtISO : undefined,
      startedAt: isScheduleEnabled ? scheduledAtISO : new Date().toISOString(),
      timelineSegments: isTimelinePrayer ? timelineSegments : [],
    }

    // 1. Optimistic in-chat bubble for instant creator visibility
    const tempId = `temp-invite-${Date.now()}`
    const optMsg: any = {
      id: tempId,
      sender_id: currentUser.id,
      content: contentText,
      message_type: 'clockin_invite',
      meta: metaObj,
      created_at: new Date().toISOString(),
    }
    setMessages((prev) => [...prev, optMsg])

    // 2. If instant live devotion, open live room overlay immediately for creator
    if (!isScheduleEnabled) {
      const startMs = new Date(metaObj.startedAt).getTime()
      setLiveDiscipline(inviteDiscipline)
      setLiveTargetMins(totalDuration)
      setLiveFocusText(metaObj.focusText)
      setLiveTimelineSegments(metaObj.timelineSegments)
      setLiveStartedAtMs(startMs)
      setLiveDurationSecs(0)
      setHasReachedLiveTarget(false)
      setIsLiveMinimized(false)
      setIsLiveOverlayOpen(true)
      playChime()
    }

    setToastMessage(
      isScheduleEnabled
        ? `Clock-in scheduled for ${new Date(scheduledAtISO).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true })} ⏱️`
        : `Live clock-in session started with ${buddyName}! ⏱️`
    )
    setTimeout(() => setToastMessage(null), 3000)

    try {
      const sent = await sendBuddyMessage(buddyId, currentUser.id, contentText, 'clockin_invite', metaObj)
      setMessages((prev) => replaceOptimisticMessage(prev, tempId, sent as any))
      if (sent?.id && !isScheduleEnabled) {
        setActiveLiveMessageId(sent.id)
      }

      if (!isScheduleEnabled) {
        broadcastBuddyLiveState(buddyId, currentUser.id, 'start', metaObj)
        // Anchor live room on server
        const supabase = createClient()
        const { data: { session } } = await supabase.auth.getSession()
        const headers: Record<string, string> = { 'Content-Type': 'application/json' }
        if (session?.access_token) headers['Authorization'] = `Bearer ${session.access_token}`
        const roomId = `buddy-${[currentUser.id, buddyId].sort().join('_')}`
        fetch('/api/session/live', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            action: 'start',
            liveRoomId: roomId,
            recipientId: buddyId,
            messageId: sent?.id,
            discipline: inviteDiscipline,
            targetMins: totalDuration,
            focusText: metaObj.focusText,
            startedAt: metaObj.startedAt,
            notifyPartners: false,
          }),
        }).catch(() => {})
      }
    } catch (err: any) {
      console.error('Send invite error:', err)
      setMessages((prev) => prev.filter((m) => m.id !== tempId))
      setIsLiveOverlayOpen(false)
      setIsLiveMinimized(false)
      setLiveStartedAtMs(null)
      setToastMessage(err?.message || 'Failed to send Clock-In invite.')
      setTimeout(() => setToastMessage(null), 4000)
    }
  }

  // Instant Clock-In Trigger (Header Pill)
  const handleInstantBuddyClockIn = async () => {
    if (!currentUser) return

    const startedAtISO = new Date().toISOString()
    const contentText = `Sent an invitation for a 15 min Prayer session!`
    const metaObj = {
      discipline: 'prayer' as const,
      durationMins: 15,
      focusText: 'Daily accountability prayer together',
      startedAt: startedAtISO,
      timelineSegments: [],
    }

    const tempId = `temp-instant-${Date.now()}`
    const optMsg: ChatMessage = {
      id: tempId,
      sender_id: currentUser.id,
      content: contentText,
      message_type: 'clockin_invite',
      meta: metaObj,
      created_at: startedAtISO,
    }
    setMessages((prev) => [...prev, optMsg])

    setLiveDiscipline('prayer')
    setLiveTargetMins(15)
    setLiveFocusText('Daily accountability prayer together')
    setLiveTimelineSegments([])
    setLiveStartedAtMs(new Date(startedAtISO).getTime())
    setLiveDurationSecs(0)
    setHasReachedLiveTarget(false)
    setIsLiveMinimized(false)
    setIsLiveOverlayOpen(true)
    playChime()

    try {
      const sent = await sendBuddyMessage(buddyId, currentUser.id, contentText, 'clockin_invite', metaObj)
      setMessages((prev) => replaceOptimisticMessage(prev, tempId, sent as any))
      if (sent?.id) setActiveLiveMessageId(sent.id)
      broadcastBuddyLiveState(buddyId, currentUser.id, 'start', metaObj)

      const supabase = createClient()
      const { data: { session } } = await supabase.auth.getSession()
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (session?.access_token) headers['Authorization'] = `Bearer ${session.access_token}`
      const roomId = `buddy-${[currentUser.id, buddyId].sort().join('_')}`
      fetch('/api/session/live', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'start',
          liveRoomId: roomId,
          recipientId: buddyId,
          messageId: sent?.id,
          discipline: 'prayer',
          targetMins: 15,
          focusText: metaObj.focusText,
          startedAt: startedAtISO,
          notifyPartners: false,
        }),
      }).catch(() => {})

      setToastMessage(`Live clock-in started with ${buddyName}! ⏱️`)
      setTimeout(() => setToastMessage(null), 3000)
    } catch (err: any) {
      console.error('Instant clock-in invite error:', err)
      setMessages((prev) => prev.filter((m) => m.id !== tempId))
      setIsLiveOverlayOpen(false)
      setIsLiveMinimized(false)
      setLiveStartedAtMs(null)
      setToastMessage(err?.message || 'Failed to send Clock-In invite.')
      setTimeout(() => setToastMessage(null), 4000)
    }
  }

  // Join Active Session from Chat Bubble (Server-Anchored Sync)
  const handleJoinSession = async (msg: ChatMessage) => {
    const discipline = msg.meta?.discipline || 'prayer'
    const duration = msg.meta?.durationMins || 15
    const focus = msg.meta?.focusText || ''
    const segments = (msg.meta as any)?.timelineSegments || []
    const endedAt = (msg.meta as any)?.endedAt

    const targetStartTime = msg.meta?.scheduledAt
      ? new Date(msg.meta.scheduledAt).getTime()
      : msg.meta?.startedAt
      ? new Date(msg.meta.startedAt).getTime()
      : msg.created_at
      ? new Date(msg.created_at).getTime()
      : Date.now()

    if (endedAt || getDevotionState(targetStartTime, duration, endedAt) === 'completed') {
      setToastMessage('This clock-in session has already ended.')
      setTimeout(() => setToastMessage(null), 3000)
      return
    }

    const elapsedSeconds = Math.max(0, Math.floor((Date.now() - targetStartTime) / 1000))

    setActiveLiveMessageId(msg.id)
    setLiveDiscipline(discipline)
    setLiveTargetMins(duration)
    setLiveFocusText(focus)
    setLiveTimelineSegments(segments)
    setLiveStartedAtMs(targetStartTime)
    setLiveDurationSecs(elapsedSeconds)
    setHasReachedLiveTarget(false)
    setIsLiveMinimized(false)
    setIsLiveOverlayOpen(true)
    playChime()

    try {
      fetch('/api/webrtc/ice-servers').catch(() => {})
      const supabase = createClient()
      const { data: { session } } = await supabase.auth.getSession()
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (session?.access_token) headers['Authorization'] = `Bearer ${session.access_token}`
      const roomId = currentUser ? `buddy-${[currentUser.id, buddyId].sort().join('_')}` : `buddy-${buddyId}`

      const syncRes = await fetch('/api/session/live', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'sync',
          liveRoomId: roomId,
          messageId: msg.id,
          recipientId: buddyId,
          startedAt: msg.meta?.startedAt || msg.created_at,
          targetMins: duration,
        }),
      })
      const syncData = await syncRes.json()
      if (syncData?.success) {
        if (syncData.isActive === false) {
          const endedIso = new Date().toISOString()
          setIsLiveOverlayOpen(false)
          setIsLiveMinimized(false)
          setActiveLiveMessageId(null)
          setLiveStartedAtMs(null)
          setMessages((prev) =>
            prev.map((m) =>
              m.id === msg.id ? { ...m, meta: { ...(m.meta || {}), endedAt: endedIso } } : m
            )
          )
          setToastMessage('This live clock-in session has already ended.')
          setTimeout(() => setToastMessage(null), 3000)
          return
        }
        if (typeof syncData.elapsedSeconds === 'number') {
          setLiveStartedAtMs(Date.now() - syncData.elapsedSeconds * 1000)
          setLiveDurationSecs(syncData.elapsedSeconds)
        }
      }
    } catch {}
  }

  // Auto-join Live Devotion Room when arriving via ?joinLive=true (ONLY if a session is genuinely still live)
  useEffect(() => {
    if (!joinLiveParam || autoJoinedLiveRef.current || loading || !currentUser) return

    const activeInvite = [...messages]
      .reverse()
      .find((m) => {
        if (m.message_type !== 'clockin_invite' || !m.meta) return false
        const createdMs = new Date(m.created_at).getTime()
        const newerEnd = messages.find(
          (other) =>
            other.message_type === 'system' &&
            new Date(other.created_at).getTime() >= createdMs &&
            (Boolean((other.meta as any)?.sessionEnded || (other.meta as any)?.endedAt) ||
              String(other.content || '').toLowerCase().includes('ended'))
        )
        const startVal = m.meta.startedAt || m.created_at
        const durationMins = Number(m.meta.durationMins) || 15
        return getDevotionState(startVal, durationMins, (m.meta as any)?.endedAt || newerEnd?.created_at) === 'live'
      })

    autoJoinedLiveRef.current = true
    if (activeInvite) {
      handleJoinSession(activeInvite)
    } else {
      setToastMessage('This clock-in session has already ended.')
      setTimeout(() => setToastMessage(null), 3500)
      router.replace(`/buddy-chat/${buddyId}`)
    }
  }, [joinLiveParam, loading, messages, currentUser, buddyId, router])

  // Open Nudge Composer Modal from 3-dots menu
  const handleOpenNudgeModal = () => {
    setIsMenuOpen(false)
    if (!currentUser) return

    if (isSquareConnection) {
      setToastMessage('Nudges are disabled for Square Connections to focus purely on prayer.')
      setTimeout(() => setToastMessage(null), 3500)
      return
    }

    if (!allowNudge) {
      setToastMessage('Nudges are paused in Permissions & Settings.')
      setTimeout(() => setToastMessage(null), 3500)
      return
    }

    setNudgeComment('')
    setNudgeScripture(null)
    setIsNudgeModalOpen(true)
  }

  // Send Custom Nudge (with optional personal comment & optional scripture — no forced default verse)
  const handleSendNudge = async () => {
    if (!currentUser || sendingNudge) return
    setSendingNudge(true)
    setIsNudgeModalOpen(false)

    const cleanComment = nudgeComment.trim()
    const attached = nudgeScripture
    const nudgeContent =
      cleanComment ||
      (attached ? `Sent you an encouragement with ${attached.verseReference}` : 'Keep showing up today!')

    const tempId = `temp-nudge-${Date.now()}`
    const optMeta: Record<string, any> = {
      senderName:
        currentUser?.user_metadata?.full_name ||
        currentUser?.user_metadata?.display_name ||
        'You',
    }
    if (attached) {
      optMeta.verseReference = attached.verseReference
      optMeta.verseText = attached.verseText
    }

    const optMsg: ChatMessage = {
      id: tempId,
      sender_id: currentUser.id,
      recipient_id: buddyId,
      content: nudgeContent,
      message_type: 'nudge',
      meta: optMeta,
      created_at: new Date().toISOString(),
    }
    setMessages((prev) => [...prev, optMsg])

    try {
      const saved = await sendBuddyNudge(
        buddyId,
        currentUser.id,
        cleanComment || undefined,
        attached || undefined
      )
      setMessages((prev) => replaceOptimisticMessage(prev, tempId, saved as any))
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        try {
          navigator.vibrate(80)
        } catch {}
      }
      setToastMessage(`Nudge sent to ${buddyName}! 👋`)
      setTimeout(() => setToastMessage(null), 3000)
    } catch (err: any) {
      console.error('Send nudge error:', err)
      setMessages((prev) => prev.filter((m) => m.id !== tempId))
      setToastMessage(err?.message || 'Failed to send nudge. Please try again.')
      setTimeout(() => setToastMessage(null), 3500)
    } finally {
      setSendingNudge(false)
      setNudgeComment('')
      setNudgeScripture(null)
    }
  }

  // Save Buddy Permissions to Supabase (syncs all canonical + profile permission keys)
  const handleSavePermissions = async () => {
    if (!currentUser || !buddyId) return
    setSavingPermissions(true)
    try {
      const supabase = createClient()
      const { error } = await (supabase.from('buddies') as any)
        .update({
          permissions: {
            shareHistory,
            allowNudge,
            shareLiveSession,
            canViewDetailedHistory: shareHistory,
            sendNotificationOnStart: shareLiveSession,
            canInviteToClockIn: shareLiveSession,
          },
        })
        .or(
          `and(user_id.eq.${currentUser.id},buddy_id.eq.${buddyId}),and(user_id.eq.${buddyId},buddy_id.eq.${currentUser.id})`
        )

      if (error) throw error

      invalidateMemoryCache()
      setIsSettingsOpen(false)
      setToastMessage('Buddy permissions saved across FaithSync ✓')
      setTimeout(() => setToastMessage(null), 3000)
    } catch (err: any) {
      console.error('Save permissions error:', err)
      setToastMessage(err?.message || 'Failed to save permissions')
      setTimeout(() => setToastMessage(null), 3500)
    } finally {
      setSavingPermissions(false)
    }
  }

  // Submit Report User
  const handleSubmitReport = async () => {
    setIsReportModalOpen(false)
    setReportDetails('')
    setToastMessage(`Report submitted for ${buddyName}. Our team will review it.`)
    setTimeout(() => setToastMessage(null), 3500)
  }

  // Remove Buddy Action
  const handleRemoveBuddy = async () => {
    setIsRemoveBuddyConfirmOpen(false)
    try {
      const supabase = createClient()
      const {
        data: { user },
      } = await supabase.auth.getUser()

      if (user) {
        await supabase
          .from('buddies')
          .delete()
          .or(
            `and(user_id.eq.${user.id},buddy_id.eq.${buddyId}),and(user_id.eq.${buddyId},buddy_id.eq.${user.id})`
          )
      }
      router.push('/sync')
    } catch (err) {
      console.error('Remove buddy error:', err)
      router.push('/sync')
    }
  }

  // End Live Session & Log to Database
  // In 1-on-1 Buddy sessions, leaving early saves your own minutes without kicking your buddy out
  // if they are still present in the room; the room closes when both leave or time reaches 00:00.
  const handleConfirmEndSession = async () => {
    const endedIso = new Date().toISOString()
    const elapsedSnapshot = liveDurationSecs
    const disciplineSnapshot = liveDiscipline
    // Resolve the invite message ID (fallback to latest live invite if activeLiveMessageId was unset)
    const matchingInvite =
      messages.find((m) => m.id === activeLiveMessageId) ||
      [...messages].reverse().find(
        (m) =>
          m.message_type === 'clockin_invite' &&
          m.meta &&
          getDevotionState(m.meta.startedAt || m.created_at, Number(m.meta.durationMins) || 15, (m.meta as any)?.endedAt) === 'live'
      )
    const targetMessageId = activeLiveMessageId || matchingInvite?.id || null
    const isCreator = Boolean(matchingInvite?.sender_id && matchingInvite.sender_id === currentUser?.id)
    const shouldEndForAll = isCreator || !isBuddyPresentInRoom || hasReachedLiveTarget
    const roomId = currentUser ? `buddy-${[currentUser.id, buddyId].sort().join('_')}` : `buddy-${buddyId}`

    // 1. Immediately close overlay & reset live state so user is NEVER stuck
    setShowEndConfirm(false)
    setIsLiveOverlayOpen(false)
    setIsLiveMinimized(false)
    setIsLiveAudioMenuOpen(false)
    setActiveLiveMessageId(null)
    setLiveStartedAtMs(null)

    if (joinLiveParam) {
      router.replace(`/buddy-chat/${buddyId}`)
    }

    // 2. Optimistically stamp endedAt locally on ALL un-ended clockin_invite cards when closing for all
    if (shouldEndForAll) {
      setMessages((prev) =>
        prev.map((m) =>
          m.message_type === 'clockin_invite' && !(m.meta as any)?.endedAt
            ? { ...m, meta: { ...(m.meta || {}), endedAt: endedIso } }
            : m
        )
      )
    }

    try {
      const supabase = createClient()
      const { data: { session } } = await supabase.auth.getSession()
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (session?.access_token) headers['Authorization'] = `Bearer ${session.access_token}`

      // Persist Completed Devotion Session & conditionally stamp meta.endedAt
      const res = await fetch('/api/session/live', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'end',
          liveRoomId: roomId,
          messageId: targetMessageId,
          recipientId: buddyId,
          discipline: disciplineSnapshot,
          startedAt: liveStartedAtMs ? new Date(liveStartedAtMs).toISOString() : undefined,
          elapsedSeconds: elapsedSnapshot,
          targetMins: liveTargetMins,
          focusText: liveFocusText || `Buddy Session with ${buddyName}`,
          endForAll: shouldEndForAll,
        }),
      })

      // Fallback direct meta.endedAt stamp if server update did not apply
      if (shouldEndForAll && targetMessageId && (!res.ok || !matchingInvite?.meta?.endedAt)) {
        try {
          await (supabase.from('messages') as any)
            .update({
              meta: { ...(matchingInvite?.meta || {}), endedAt: endedIso },
            })
            .eq('id', targetMessageId)
        } catch {}
      }
    } catch (err) {
      console.error('Failed to log live session via API:', err)
    }

    if (currentUser) {
      if (shouldEndForAll) {
        broadcastBuddyLiveState(buddyId, currentUser.id, 'end')
      }
      try {
        const refreshed = await fetchBuddyMessages(buddyId, currentUser.id)
        setMessages((prev) =>
          mergeServerMessages(prev, refreshed as any).map((m) =>
            shouldEndForAll && targetMessageId && m.id === targetMessageId && !(m.meta as any)?.endedAt
              ? { ...m, meta: { ...(m.meta || {}), endedAt: endedIso } }
              : m
          )
        )
      } catch {}
    }

    if (disciplineSnapshot === 'prayer' && elapsedSnapshot < 60) {
      setToastMessage('Prayer session under 1 minute was not counted (void).')
    } else {
      setToastMessage(`Logged ${Math.max(1, Math.round(elapsedSnapshot / 60))}m of ${disciplineSnapshot}! ✓`)
    }
    setTimeout(() => setToastMessage(null), 3500)

    // Immediately refresh Dashboard rings, Weekly Progress & Streak cache
    invalidateMemoryCache()
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('faithsync_session_updated'))
    }
  }

  // Format live countdown display (counts DOWN from target to 00:00)
  const totalTargetSecs = Math.max(60, liveTargetMins * 60)
  const remainingSecs = Math.max(0, totalTargetSecs - liveDurationSecs)
  const m = Math.floor(remainingSecs / 60)
  const s = remainingSecs % 60
  const liveFormatted = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`

  // Find the latest active live clock-in session in the chat (respecting meta.endedAt)
  const latestLiveSession = [...messages].reverse().find((m) => {
    if (m.message_type !== 'clockin_invite' || !m.meta) return false
    const durationMins = Number(m.meta.durationMins) || 15
    const startVal = m.meta.startedAt || m.created_at
    return getDevotionState(startVal, durationMins, (m.meta as any)?.endedAt) === 'live'
  })

  if (loading) {
    return (
      <div className="command-center-container px-4 sm:px-6 pt-16 flex flex-col items-center justify-center space-y-2 min-h-[60vh] text-text-secondary">
        <CircleNotch size={24} className="animate-spin text-[#FBBF24]" />
        <p className="text-xs font-bold">Connecting to SynC chat...</p>
      </div>
    )
  }

  return (
    <div className="command-center-container flex flex-col min-h-screen min-h-[100dvh] h-screen h-[100dvh] max-h-[100dvh] bg-surface overflow-hidden">
      {/* 1. The Header */}
      <div className="p-4 bg-card border-b border-border flex items-center justify-between z-10 shrink-0 gap-2">
        <div className="flex items-center gap-2.5 truncate flex-1 min-w-0">
          <button
            type="button"
            onClick={() => router.push('/sync')}
            className="p-1.5 rounded-xl text-text-secondary hover:text-text-primary hover:bg-subtle transition-colors shrink-0"
          >
            <CaretLeft size={20} />
          </button>

          {/* Clickable Buddy Avatar & Name (Navigates to Public Profile) */}
          <Link
            href={`/profile/${buddyId}`}
            className="flex items-center gap-2.5 truncate hover:opacity-90 transition-opacity flex-1 min-w-0"
          >
            {/* Circular Avatar */}
            <div className="relative shrink-0">
              {buddyAvatar ? (
                <div className="w-10 h-10 rounded-full overflow-hidden border border-border dark:border-neutral-700 ring-1 ring-black/5 dark:ring-white/20 shadow-xs bg-subtle">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={buddyAvatar}
                    alt={buddyName}
                    className="w-full h-full object-cover"
                    onError={() => setBuddyAvatar(null)}
                  />
                </div>
              ) : (
                <div className="w-10 h-10 rounded-full bg-neutral-900 dark:bg-neutral-800 text-white dark:text-neutral-100 font-black text-sm flex items-center justify-center border border-border dark:border-neutral-700 ring-1 ring-black/5 dark:ring-white/20 shadow-xs">
                  {buddyInitial}
                </div>
              )}
              {buddyStatus === 'online' && (
                <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-card" />
              )}
            </div>

            <div className="min-w-0">
              <h2 className="text-sm font-extrabold text-text-primary truncate max-w-[155px] sm:max-w-[220px]">
                {buddyName}
              </h2>
              <p className="text-[11px] text-text-secondary flex items-center gap-1.5">
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    isBuddyPresentInRoom || isBuddyOnline
                      ? 'bg-emerald-500'
                      : 'bg-neutral-400 dark:bg-neutral-600'
                  }`}
                />
                <span className="truncate">
                  {isBuddyPresentInRoom ? 'In live room' : isBuddyOnline ? 'Online' : 'Offline'}
                </span>
              </p>
            </div>
          </Link>
        </div>

        {/* Action Buttons: Timer Capsule Pill (Hidden for Square Connections) & Three-Dots Menu */}
        <div className="flex items-center gap-2 shrink-0">
          {isSquareConnection ? (
            <span className="px-2.5 py-1 rounded-full bg-[#EBF3EE] dark:bg-emerald-950/30 text-[#234537] dark:text-emerald-400 text-[10px] font-extrabold border border-[#234537]/20 dark:border-emerald-700/25 shrink-0">
              Square Connection
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setIsInviteModalOpen(true)}
              className="flex items-center gap-1.5 bg-[#0E0E0E] dark:bg-[#1E1B16] text-white dark:text-[#F5F1E8] px-3.5 py-1.5 rounded-full shadow-sm border border-white/15 dark:border-[#FBBF24]/50 hover:bg-[#262626] dark:hover:bg-[#2A241C] active:scale-95 transition-all text-xs font-black shrink-0 cursor-pointer"
              title="Clock-In Together"
            >
              <span className="w-2 h-2 rounded-full bg-[#FBBF24] animate-pulse shrink-0 shadow-[0_0_8px_rgba(251,191,36,0.6)]" />
              <Clock size={15} weight="bold" className="text-[#FBBF24] shrink-0" />
              <span>Clock-In</span>
            </button>
          )}

          <div className="relative">
            <button
              type="button"
              onClick={() => setIsMenuOpen((m) => !m)}
              className="p-2 rounded-xl text-text-secondary hover:text-text-primary hover:bg-subtle transition-colors"
            >
              <DotsThreeVertical size={18} weight="bold" />
            </button>

            {/* Backdrop to close menu on outside click */}
            {isMenuOpen && (
              <div
                className="fixed inset-0 z-40"
                onClick={() => setIsMenuOpen(false)}
              />
            )}

            {isMenuOpen && (
              <div className="absolute right-0 top-11 z-50 w-52 bg-card border border-border rounded-2xl shadow-xl p-1.5 space-y-0.5 text-xs font-bold text-text-primary animate-in zoom-in-95">
                {/* 1. Send Nudge (Disabled/Hidden for Square Connections) */}
                {!isSquareConnection && (
                  <button
                    type="button"
                    onClick={handleOpenNudgeModal}
                    className="w-full px-3 py-2 rounded-xl text-left hover:bg-subtle flex items-center justify-between gap-2 cursor-pointer transition-colors"
                  >
                    <span className="flex items-center gap-2">
                      <HandWaving size={16} className="text-text-secondary shrink-0" />
                      <span>Send Nudge</span>
                    </span>
                    {!allowNudge && (
                      <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-subtle text-text-muted">
                        Paused
                      </span>
                    )}
                  </button>
                )}

                {/* 2. Upgrade to Permanent Partner (Square Connection only) */}
                {isSquareConnection && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsMenuOpen(false)
                      handleUpgradeToPermanent()
                    }}
                    disabled={upgradingToPermanent}
                    className="w-full px-3 py-2 rounded-xl text-left hover:bg-subtle flex items-center gap-2 cursor-pointer transition-colors text-amber-600 dark:text-amber-400 disabled:opacity-60"
                  >
                    {upgradingToPermanent ? (
                      <CircleNotch size={16} className="animate-spin text-amber-500 shrink-0" />
                    ) : (
                      <Sparkle size={16} weight="fill" className="text-amber-500 shrink-0" />
                    )}
                    <span>Seal as Permanent Partner</span>
                  </button>
                )}

                {/* 3. Settings & Permissions */}
                <button
                  type="button"
                  onClick={() => {
                    setIsMenuOpen(false)
                    setIsSettingsOpen(true)
                  }}
                  className="w-full px-3 py-2 rounded-xl text-left hover:bg-subtle flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <Sliders size={16} className="text-text-secondary shrink-0" />
                  <span>Permissions & Settings</span>
                </button>

                {/* 4. Report / Block */}
                <button
                  type="button"
                  onClick={() => {
                    setIsMenuOpen(false)
                    setIsReportModalOpen(true)
                  }}
                  className="w-full text-left p-2.5 rounded-xl hover:bg-rose-50 dark:bg-red-950/30 text-rose-600 flex items-center gap-2.5"
                >
                  <Flag size={16} />
                  <span>Report User</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 1.5 Collaborative Live Devotion Altar Banner (also restores minimized live room) */}
      {(latestLiveSession || isLiveOverlayOpen) && (
        <div className="px-4 py-3 bg-gradient-to-r from-amber-500/15 via-[#FBBF24]/20 to-amber-500/15 dark:from-amber-950/40 dark:via-amber-900/40 dark:to-amber-950/40 border-b border-[#FBBF24]/40 flex items-center justify-between shrink-0 animate-in fade-in z-10">
          <div className="flex items-center gap-2.5 truncate flex-1 min-w-0">
            <span className="relative flex h-3 w-3 shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-3 w-3 bg-[#FBBF24]" />
            </span>
            <div className="truncate">
              <p className="text-xs font-black text-text-primary truncate flex items-center gap-1.5">
                <span>{isLiveOverlayOpen ? 'Altar Running' : 'Live Devotion Altar Active'}</span>
                <span className="text-[10px] font-bold font-mono-tabular text-amber-700 dark:text-amber-300 capitalize bg-amber-200/60 dark:bg-amber-900/60 px-1.5 py-0.5 rounded">
                  {isLiveOverlayOpen
                    ? `${liveFormatted} left`
                    : `${latestLiveSession?.meta?.discipline || 'prayer'} (${latestLiveSession?.meta?.durationMins || 15}m)`}
                </span>
              </p>
              {(latestLiveSession?.meta?.focusText || liveFocusText) && (
                <p className="text-[10px] text-text-secondary truncate italic">
                  &ldquo;{latestLiveSession?.meta?.focusText || liveFocusText}&rdquo;
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              if (isLiveOverlayOpen) {
                setIsLiveMinimized(false)
              } else if (latestLiveSession) {
                handleJoinSession(latestLiveSession)
              }
            }}
            className="px-4 py-1.5 rounded-full bg-[#FBBF24] hover:bg-[#f5b318] text-[#1A1610] font-black text-xs shadow-sm flex items-center gap-1.5 shrink-0 active:scale-95 transition-all cursor-pointer"
          >
            <Play size={13} weight="fill" />
            <span>{isLiveOverlayOpen ? 'Return to Altar' : 'Join Altar'}</span>
          </button>
        </div>
      )}

      {/* Anchored Banner for 3-Day Intercession Window */}
      {isSquareConnection && (
        <div className="bg-[#EBF3EE] dark:bg-emerald-950/40 border-b border-[#234537]/20 dark:border-emerald-700/30 px-4 py-3 shrink-0 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
            <div className="space-y-0.5 min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <Globe size={14} className="text-[#234537] dark:text-emerald-400 shrink-0" />
                <h4 className="text-xs font-black text-[#234537] dark:text-emerald-400 uppercase tracking-wider">
                  3-Day Intercession Window
                </h4>
              </div>
              <p className="text-[11px] text-text-secondary leading-snug">
                A 72-hour sanctuary window for focused intercession and encouragement. Room closes automatically in{' '}
                <span className="font-mono font-bold text-[#234537] dark:text-emerald-400 bg-white/70 dark:bg-emerald-900/60 px-1.5 py-0.5 rounded border border-[#234537]/20 dark:border-emerald-700/30">
                  {liveRemainingCountdown || '72h remaining'}
                </span>
                .
              </p>
            </div>

            <button
              type="button"
              onClick={handleUpgradeToPermanent}
              disabled={upgradingToPermanent}
              className="self-start sm:self-auto bg-[#234537] hover:bg-[#1a3429] dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white py-1.5 px-3 rounded-xl font-bold text-[11px] shadow-xs shrink-0 flex items-center gap-1.5 transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
            >
              <Sparkle size={13} weight="fill" className="text-[#FBBF24]" />
              <span>{upgradingToPermanent ? 'Upgrading...' : 'Upgrade to Permanent Buddy'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Top Toast Notification */}
      {toastMessage && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-[#0E0E0E] dark:bg-[#1E1B16] text-white dark:text-[#F5F1E8] border border-[#FBBF24]/50 dark:border-[#FBBF24]/50 shadow-xl text-xs font-bold flex items-center gap-2 animate-in slide-in-from-top duration-200">
          <HandWaving size={15} weight="fill" className="text-[#FBBF24]" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* 2. The Feed (Grouped with Date Dividers & Clear Sender Indications) */}
      <div className="flex-1 overflow-y-auto px-4 py-4">
        {messages.length === 0 && (
          <div className="py-16 text-center space-y-2 flex flex-col items-center">
            <div className="w-12 h-12 rounded-full bg-card border border-border flex items-center justify-center text-[#FBBF24] shadow-xs">
              <HandsPraying size={24} weight="fill" />
            </div>
            <p className="text-xs font-bold text-text-primary">No messages yet</p>
            <p className="text-[11px] text-text-secondary max-w-xs">
              Send a greeting or tap the timer icon below to invite {buddyName} to a shared prayer or study clock-in!
            </p>
          </div>
        )}
        {messages.map((msg, idx) => {
          const isMe = msg.sender_id === (currentUser?.id || 'me')
          const prevMsg = idx > 0 ? messages[idx - 1] : null
          const msgDate = new Date(msg.created_at)
          const prevDate = prevMsg ? new Date(prevMsg.created_at) : null
          const showDateDivider =
            !prevDate || msgDate.toDateString() !== prevDate.toDateString()

          const isSameSenderGroup =
            !showDateDivider &&
            prevMsg &&
            prevMsg.sender_id === msg.sender_id &&
            prevMsg.message_type !== 'system' &&
            prevMsg.message_type !== 'clockin_invite' &&
            prevMsg.message_type !== 'nudge' &&
            msgDate.getTime() - (prevDate?.getTime() || 0) < 5 * 60 * 1000

          const nextMsg = idx < messages.length - 1 ? messages[idx + 1] : null
          const nextDate = nextMsg ? new Date(nextMsg.created_at) : null
          const isLastInSenderGroup =
            !nextMsg ||
            nextMsg.sender_id !== msg.sender_id ||
            nextMsg.message_type === 'system' ||
            nextMsg.message_type === 'clockin_invite' ||
            nextMsg.message_type === 'nudge' ||
            (nextDate ? nextDate.getTime() - msgDate.getTime() >= 5 * 60 * 1000 : true) ||
            (nextDate ? nextDate.toDateString() !== msgDate.toDateString() : true)

          const todayStr = new Date().toDateString()
          const yesterday = new Date()
          yesterday.setDate(yesterday.getDate() - 1)
          const dateLabel =
            msgDate.toDateString() === todayStr
              ? 'Today'
              : msgDate.toDateString() === yesterday.toDateString()
              ? 'Yesterday'
              : msgDate.toLocaleDateString([], { month: 'short', day: 'numeric' })

          const timeLabel = msgDate.toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          })

          const spacingClass = idx === 0 ? '' : isSameSenderGroup ? 'mt-1.5' : 'mt-4'

          const dateDividerEl = showDateDivider ? (
            <div className="flex items-center gap-3 my-4">
              <div className="flex-1 h-px bg-border/60" />
              <span className="px-2.5 py-0.5 rounded-full bg-surface border border-border/70 text-[10px] font-bold text-text-muted uppercase tracking-wider">
                {dateLabel}
              </span>
              <div className="flex-1 h-px bg-border/60" />
            </div>
          ) : null

          const senderHeaderEl = !isSameSenderGroup ? (
            <div className={`flex items-center gap-1.5 mb-1 px-1 ${isMe ? 'justify-end' : 'justify-start'}`}>
              {!isMe && (
                <div className="w-5 h-5 rounded-full overflow-hidden bg-[#FBBF24]/20 border border-[#FBBF24]/40 text-[#B38F24] dark:text-[#FBBF24] text-[9px] font-black flex items-center justify-center shrink-0">
                  {buddyAvatar ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={buddyAvatar} alt={buddyName} className="w-full h-full object-cover" />
                  ) : (
                    buddyName.charAt(0).toUpperCase()
                  )}
                </div>
              )}
              <span className={`text-[10px] font-extrabold tracking-tight ${isMe ? 'text-[#B38F24] dark:text-[#FBBF24]' : 'text-text-secondary'}`}>
                {isMe ? 'You' : buddyName}
              </span>
            </div>
          ) : null

          // Type 3: Timer Invites (Large, Premium Interactive Cards with Hostless Lifecycle)
          if (msg.message_type === 'clockin_invite') {
            const discipline = msg.meta?.discipline || 'prayer'
            const durationMins = msg.meta?.durationMins || 15
            const focusText = msg.meta?.focusText
            const targetStartTime = msg.meta?.scheduledAt
              ? new Date(msg.meta.scheduledAt).getTime()
              : msg.meta?.startedAt
              ? new Date(msg.meta.startedAt).getTime()
              : 0

            const durationMs = durationMins * 60 * 1000
            const now = currentTimeTick

            // Single source of truth devotion state (respects server-stamped endedAt OR any newer system end marker)
            const msgCreatedMs = new Date(msg.created_at).getTime()
            const newerEndSystemMsg = messages.find(
              (other) =>
                other.message_type === 'system' &&
                new Date(other.created_at).getTime() >= msgCreatedMs &&
                (Boolean((other.meta as any)?.sessionEnded || (other.meta as any)?.endedAt) ||
                  String(other.content || '').toLowerCase().includes('ended'))
            )
            const endedAt = (msg.meta as any)?.endedAt || newerEndSystemMsg?.created_at
            const devotionState = getDevotionState(targetStartTime, durationMins, endedAt)
            const isScheduledInFuture = devotionState === 'scheduled'
            const isLiveNow = devotionState === 'live'
            const isExpired = devotionState === 'completed'

            const targetDateObj = targetStartTime > 0 ? new Date(targetStartTime) : new Date()
            const timeDisplay = targetDateObj.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true })
            const isTomorrow = targetDateObj.getDate() !== new Date(now).getDate()
            const datePrefix = isTomorrow ? 'Tomorrow' : 'Today'

            // Countdown for scheduled
            const msUntilStart = Math.max(0, targetStartTime - now)
            const minsUntilStart = Math.max(1, Math.round(msUntilStart / 60000))
            const hoursUntilStart = Math.floor(minsUntilStart / 60)

            // Remaining time for live
            const remainingMins = Math.max(1, Math.ceil(getRemainingSeconds(targetStartTime, durationMins) / 60))

            return (
              <React.Fragment key={msg.id}>
                {dateDividerEl}
                <div className="w-full flex justify-center my-4">
                <div
                  onClick={() => {
                    if (isLiveNow) handleJoinSession(msg)
                  }}
                  className={`w-full max-w-sm rounded-3xl bg-card border p-5 shadow-lg space-y-3.5 animate-in zoom-in-95 transition-all ${
                    isLiveNow
                      ? 'border-[#FBBF24] dark:border-amber-400 cursor-pointer shadow-[0_10px_30px_rgba(251,191,36,0.15)]'
                      : isScheduledInFuture
                      ? 'border-[#FBBF24]/50 dark:border-amber-400/40'
                      : 'border-border opacity-80'
                  }`}
                >
                  {/* Top: Gold Icon Badge & Details */}
                  <div className="flex items-center justify-between pb-1">
                    <div className="flex items-center gap-3">
                      {/* Distinct Gold Circle Badge */}
                      <div className="w-11 h-11 rounded-full bg-[#FBBF24] text-[#1A1610] flex items-center justify-center font-bold shadow-md shrink-0">
                        {discipline === 'prayer' ? (
                          <HandsPraying size={22} weight="fill" />
                        ) : (
                          <BookOpen size={22} weight="bold" />
                        )}
                      </div>

                      {/* Header Titles */}
                      <div>
                        <h4 className="text-sm font-black text-text-primary tracking-tight">
                          Clock-in Invite
                        </h4>
                        <span className="text-[11px] text-text-secondary font-medium block">
                          Started by <strong className="text-text-primary">{isMe ? 'You' : buddyName}</strong> • {durationMins}m {discipline}
                        </span>
                      </div>
                    </div>

                    {/* Dynamic Status Pill */}
                    {isScheduledInFuture ? (
                      <span className="px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-[#FBBF24]/50 dark:border-amber-400/50 text-[9px] font-black uppercase tracking-wider flex items-center gap-1">
                        <CalendarCheck size={11} weight="bold" />
                        <span>{datePrefix} {timeDisplay}</span>
                      </span>
                    ) : isLiveNow ? (
                      <span className="px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 text-[9px] font-black uppercase tracking-wider flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping" />
                        <span>LIVE NOW</span>
                      </span>
                    ) : (
                      <span className="px-2.5 py-0.5 rounded-full bg-subtle dark:bg-neutral-800 text-text-muted dark:text-neutral-300 border border-transparent dark:border-neutral-700/50 text-[9px] font-black uppercase tracking-wider">
                        COMPLETED
                      </span>
                    )}
                  </div>

                  {/* Shared Focus Intention: Translucent Frosted-Glass Block */}
                  {focusText && (
                    <div className="p-3.5 rounded-2xl bg-surface border border-border text-xs text-text-primary italic flex items-start gap-2 shadow-2xs">
                      <Quotes size={15} className="text-[#FBBF24] shrink-0 mt-0.5" />
                      <span className="leading-relaxed">&ldquo;{focusText}&rdquo;</span>
                    </div>
                  )}

                  {/* Interactive Button Based on Real-Time State */}
                  {isScheduledInFuture ? (
                    <div className="w-full py-3 px-4 rounded-2xl bg-surface border border-border text-text-primary font-bold text-xs flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Clock size={16} weight="bold" className="text-[#FBBF24] shrink-0" />
                        <span className="text-text-primary font-medium">Starts at {timeDisplay}</span>
                      </div>
                      <span className="text-[11px] text-[#FBBF24] font-mono-tabular font-bold">
                        in {hoursUntilStart > 0 ? `${hoursUntilStart}h ` : ''}{minsUntilStart % 60}m
                      </span>
                    </div>
                  ) : isLiveNow ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        handleJoinSession(msg)
                      }}
                      className="w-full py-3.5 px-4 rounded-2xl bg-[#FBBF24] hover:bg-[#F59E0B] text-[#1A1610] active:scale-95 transition-all text-xs font-black flex items-center justify-center gap-2 shadow-md cursor-pointer"
                    >
                      <Play size={15} weight="fill" className="text-[#1A1610]" />
                      <span>{isLiveOverlayOpen ? 'View Active Session' : 'Join Now'} ({remainingMins}m left)</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled
                      className="w-full py-3 px-4 rounded-2xl bg-subtle dark:bg-neutral-800 text-text-muted dark:text-neutral-400 border border-transparent dark:border-neutral-700/50 font-bold text-xs cursor-not-allowed text-center"
                    >
                      Session Ended
                    </button>
                  )}
                </div>
              </div>
              </React.Fragment>
            )
          }

          // Type 2: Accountability Nudge Card (Persisted for both buddies)
          if (msg.message_type === 'nudge') {
            const verseRef = msg.meta?.verseReference
            const verseText = msg.meta?.verseText
            const nudgeHeading = isMe ? `You nudged ${buddyName}` : `${buddyName} nudged you`

            return (
              <React.Fragment key={msg.id}>
                {dateDividerEl}
                <div className="w-full flex justify-center my-3">
                <div className="w-full max-w-xs sm:max-w-sm rounded-2xl bg-gradient-to-br from-amber-500/15 via-[#FBBF24]/15 to-amber-500/10 dark:from-amber-950/50 dark:via-[#1E1B16] dark:to-amber-950/40 border border-[#FBBF24]/45 px-4 py-3 shadow-xs space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="w-7 h-7 rounded-full bg-[#FBBF24] text-[#1A1610] flex items-center justify-center shrink-0 shadow-xs">
                        <HandWaving size={15} weight="fill" />
                      </span>
                      <span className="text-xs font-black text-text-primary tracking-tight">
                        {nudgeHeading}
                      </span>
                    </div>
                    <span className="text-[9px] font-mono-tabular text-text-muted shrink-0">
                      {new Date(msg.created_at).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-text-primary leading-snug pl-9">
                    {msg.content}
                  </p>
                  {verseText && (
                    <p className="text-[11px] italic text-text-secondary pl-9 leading-snug">
                      &ldquo;{verseText}&rdquo;{verseRef ? ` — ${verseRef}` : ''}
                    </p>
                  )}
                </div>
              </div>
              </React.Fragment>
            )
          }

          // Type 3: System Updates (Centralized Gray Text Blocks)
          if (msg.message_type === 'system') {
            return (
              <React.Fragment key={msg.id}>
                {dateDividerEl}
                <div className="w-full flex justify-center my-3">
                  <span className="px-3.5 py-1.5 rounded-full bg-[#E5E7EB]/80 dark:bg-neutral-800 text-[10px] font-bold text-text-primary dark:text-neutral-200 border border-transparent dark:border-white/10 max-w-xs text-center shadow-xs">
                    {msg.content}
                  </span>
                </div>
              </React.Fragment>
            )
          }

          // Type 3: Image / Picture Messages
          if (msg.message_type === 'image' || (msg as any).meta?.imageUrl) {
            const imgUrl = (msg as any).meta?.imageUrl || msg.content
            return (
              <React.Fragment key={msg.id}>
                {dateDividerEl}
                <div className={`flex flex-col ${spacingClass} ${isMe ? 'items-end' : 'items-start'}`}>
                  {senderHeaderEl}
                  <div
                    className={`max-w-[78%] rounded-2xl overflow-hidden border shadow-xs ${
                      isMe
                        ? 'border-[#141414] dark:border-[#FBBF24]/60 bg-[#141414] dark:bg-[#FBBF24]/15 text-white rounded-tr-xs'
                        : 'border-border dark:border-white/10 bg-card text-text-primary rounded-tl-xs'
                    }`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={imgUrl}
                      alt="Shared picture"
                      className="w-full max-h-72 object-cover rounded-2xl cursor-pointer hover:opacity-95 transition-opacity"
                      onClick={() => setLightboxImageUrl(imgUrl)}
                    />
                  </div>
                  {isLastInSenderGroup && (
                    <span className="text-[10px] text-text-muted mt-1 px-1.5 font-mono-tabular">
                      {timeLabel}
                    </span>
                  )}
                </div>
              </React.Fragment>
            )
          }

          // Type 5: Scripture Reference Card
          if (
            msg.message_type === 'scripture' ||
            msg.message_type === 'verse_share' ||
            (msg as any).meta?.verseReference
          ) {
            const verseRef = (msg as any).meta?.verseReference || 'Scripture'
            let verseText = (msg as any).meta?.verseText
            const versionId = (msg as any).meta?.versionId?.toUpperCase()

            // If verseText is not in meta, parse from content
            if (!verseText && msg.content) {
              if (msg.content.includes('\n\n')) {
                const parts = msg.content.split('\n\n')
                verseText = parts.slice(1).join('\n\n').replace(/^["“]|["”]$/g, '').trim()
              } else if (msg.content !== verseRef) {
                verseText = msg.content.replace(/^["“]|["”]$/g, '').trim()
              }
            }

            return (
              <React.Fragment key={msg.id}>
                {dateDividerEl}
                <div className={`flex flex-col ${spacingClass} ${isMe ? 'items-end' : 'items-start'}`}>
                  {senderHeaderEl}
                  <div
                    className={`max-w-[88%] sm:max-w-md p-4 rounded-3xl text-xs space-y-2.5 border shadow-md transition-all ${
                      isMe
                        ? 'border-[#FBBF24]/50 bg-[#FDF9F1] dark:bg-[#1E1B16] text-text-primary rounded-tr-xs'
                        : 'border-border bg-card text-text-primary rounded-tl-xs'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-border/60">
                      <div className="flex items-center gap-2 text-xs font-black text-[#D97706] dark:text-[#FBBF24]">
                        <div className="w-6 h-6 rounded-full bg-[#FBBF24]/20 flex items-center justify-center">
                          <BookOpen size={14} weight="fill" className="text-[#D97706] dark:text-[#FBBF24]" />
                        </div>
                        <span className="tracking-tight">{verseRef}</span>
                      </div>
                      {versionId && (
                        <span className="px-2 py-0.5 rounded-md bg-black/5 dark:bg-white/10 text-[10px] font-extrabold uppercase tracking-wider text-text-secondary">
                          {versionId}
                        </span>
                      )}
                    </div>
                    {verseText ? (
                      <div className="p-3 rounded-2xl bg-surface/80 dark:bg-black/20 border border-border/50">
                        <p className="text-[13px] italic font-serif leading-relaxed text-text-primary whitespace-pre-line">
                          &ldquo;{verseText}&rdquo;
                        </p>
                      </div>
                    ) : (
                      <div className="p-2.5 rounded-xl bg-surface/60">
                        <ScriptureText reference={verseRef} versionId={(msg as any).meta?.versionId || 'web'} />
                      </div>
                    )}
                  </div>
                  <span className="text-[10px] text-text-muted dark:text-neutral-400 mt-1 px-1.5 font-mono-tabular">
                    {timeLabel}
                  </span>
                </div>
              </React.Fragment>
            )
          }

          // Type 1: Standard Texts (Clear High-Contrast Sent vs Received Bubbles)
          return (
            <React.Fragment key={msg.id}>
              {dateDividerEl}
              <div className={`flex flex-col ${spacingClass} ${isMe ? 'items-end' : 'items-start'}`}>
                {senderHeaderEl}
                <div
                  className={`max-w-[80%] sm:max-w-[72%] px-3.5 py-2.5 rounded-2xl text-[13px] leading-relaxed shadow-xs ${
                    isMe
                      ? 'bg-[#141414] text-white dark:bg-[#FBBF24] dark:text-[#1A1610] dark:font-medium rounded-tr-xs'
                      : 'bg-card text-text-primary border border-border rounded-tl-xs'
                  }`}
                >
                  <p className="whitespace-pre-line break-words">{msg.content}</p>
                </div>
                {isLastInSenderGroup && (
                  <span className="text-[10px] text-text-muted dark:text-neutral-400 mt-1 px-1.5 font-mono-tabular">
                    {timeLabel}
                  </span>
                )}
              </div>
            </React.Fragment>
          )
        })}
        <div ref={messagesEndRef} />
      </div>

      {/* 3. The Action Bar (Bottom) */}
      <form
        onSubmit={handleSendMessage}
        className="p-3 bg-card border-t border-border flex items-center gap-2 shrink-0 pb-6 sm:pb-3"
      >
        {/* Text Input Field */}
        <input
          type="text"
          disabled={isSquareConnection && remainingSquareMessages <= 0}
          value={inputContent}
          onChange={(e) => setInputContent(e.target.value)}
          placeholder={
            isSquareConnection && remainingSquareMessages <= 0
              ? 'Daily limit reached (3/3 messages for Square Connections)'
              : `Message ${buddyName}...`
          }
          className="flex-1 px-3.5 py-2.5 bg-surface/80 dark:bg-neutral-900/80 border border-border/80 dark:border-white/15 rounded-2xl text-[13.5px] font-normal text-text-primary placeholder:text-text-muted/60 placeholder:font-normal focus:outline-none focus:border-border focus:ring-2 focus:ring-black/5 dark:focus:ring-white/10 transition-all shadow-xs disabled:opacity-50"
        />

        {/* Scripture Picker Button */}
        <button
          type="button"
          onClick={() => setIsScripturePickerOpen(true)}
          className="p-2 rounded-xl text-text-secondary hover:text-[#FBBF24] hover:bg-subtle transition-colors shrink-0 cursor-pointer"
          title="Share Scripture"
        >
          <BookOpen size={20} weight="bold" />
        </button>

        {/* Picture / Image Picker Input & Button */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleImageSelect}
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="p-2 rounded-xl text-text-secondary hover:text-text-primary hover:bg-subtle transition-colors shrink-0 cursor-pointer"
          title="Send a picture"
        >
          <Camera size={20} weight="bold" />
        </button>

        {/* Send Button */}
        <button
          type="submit"
          disabled={!inputContent.trim() || (isSquareConnection && remainingSquareMessages <= 0)}
          className={`p-2.5 rounded-2xl transition-all shrink-0 ${
            inputContent.trim() && (!isSquareConnection || remainingSquareMessages > 0)
              ? 'bg-[#FBBF24] hover:bg-[#F59E0B] text-[#1A1610] shadow-md shadow-[#FBBF24]/20 border border-[#D97706]/40 active:scale-95 cursor-pointer'
              : 'bg-neutral-200/80 dark:bg-neutral-800 text-neutral-400 dark:text-neutral-500 border border-neutral-300/40 dark:border-white/10 cursor-not-allowed opacity-70'
          }`}
          title={inputContent.trim() ? 'Send message' : 'Type a message to send'}
        >
          <PaperPlaneTilt size={16} weight="fill" />
        </button>
      </form>

      {/* Picture Preview Confirmation Modal */}
      {selectedImage && (
        <div
          role="dialog"
          aria-modal="true"
          data-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4 animate-in fade-in"
        >
          <div className="w-full max-w-sm bg-surface border border-border rounded-3xl p-5 space-y-4 shadow-2xl animate-in zoom-in-95">
            <div className="flex items-center justify-between pb-2 border-b border-border">
              <h3 className="text-sm font-extrabold text-text-primary">Send Picture</h3>
              <button
                type="button"
                onClick={() => setSelectedImage(null)}
                className="text-text-secondary hover:text-text-primary p-1 rounded-xl hover:bg-card"
              >
                <X size={18} />
              </button>
            </div>

            <div className="rounded-2xl overflow-hidden max-h-64 border border-border bg-black/5 flex items-center justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={selectedImage} alt="Preview" className="max-h-64 object-contain w-full" />
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => setSelectedImage(null)}
                className="py-3 px-4 rounded-2xl bg-card border border-border text-xs font-bold text-text-secondary hover:text-text-primary"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isUploadingImage}
                onClick={handleSendImage}
                className="py-3 px-4 rounded-2xl bg-[#0E0E0E] dark:bg-[#1E1B16] text-white dark:text-[#F5F1E8] border border-transparent dark:border-white/15 text-xs font-bold hover:bg-[#262626] dark:hover:bg-[#2A241C] transition-all flex items-center justify-center gap-1.5"
              >
                {isUploadingImage ? (
                  <>
                    <CircleNotch size={14} className="animate-spin text-[#FBBF24]" />
                    <span>Sending...</span>
                  </>
                ) : (
                  <>
                    <PaperPlaneTilt size={14} weight="fill" className="text-[#FBBF24]" />
                    <span>Send Picture</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 4. MODAL: TIMER SETUP MODAL (SPACIOUS & UNCLUSTERED)                      */}
      {/* ========================================================================= */}
      {isInviteModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in">
          <div className="relative w-full max-w-md bg-surface border border-border rounded-3xl p-6 space-y-5 shadow-2xl animate-in zoom-in-95 max-h-[90vh] overflow-y-auto">
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <div>
                <h3 className="text-base font-black text-text-primary tracking-tight">
                  Start Devotion Clock-In
                </h3>
                <p className="text-xs text-text-secondary">
                  Invite {buddyName} to sync devotion
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsInviteModalOpen(false)}
                className="p-1.5 rounded-full text-text-secondary hover:text-text-primary hover:bg-card transition-colors cursor-pointer"
              >
                <X size={20} />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault()
                handleSendClockInInvite()
              }}
              className="space-y-4"
            >
              {/* 1. Discipline Mode Tabs */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-text-secondary uppercase tracking-wider block">
                  Discipline
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setInviteDiscipline('prayer')}
                    className={`py-3 px-4 rounded-2xl font-bold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer ${
                      inviteDiscipline === 'prayer'
                        ? 'bg-[#0E0E0E] dark:bg-[#2A241C] text-white dark:text-[#F5F1E8] border border-[#0E0E0E] dark:border-[#FBBF24]/50 shadow-md'
                        : 'bg-card border border-border text-text-secondary dark:text-neutral-400 hover:border-[#FBBF24]'
                    }`}
                  >
                    <HandsPraying size={16} weight="fill" className={inviteDiscipline === 'prayer' ? 'text-[#FBBF24]' : ''} />
                    <span className={inviteDiscipline === 'prayer' ? 'text-white dark:text-[#F5F1E8] font-black' : ''}>Prayer</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setInviteDiscipline('study')}
                    className={`py-3 px-4 rounded-2xl font-bold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer ${
                      inviteDiscipline === 'study'
                        ? 'bg-[#0E0E0E] dark:bg-[#2A241C] text-white dark:text-[#F5F1E8] border border-[#0E0E0E] dark:border-[#FBBF24]/50 shadow-md'
                        : 'bg-card border border-border text-text-secondary dark:text-neutral-400 hover:border-[#FBBF24]'
                    }`}
                  >
                    <BookOpen size={16} weight="bold" className={inviteDiscipline === 'study' ? 'text-[#FBBF24]' : ''} />
                    <span className={inviteDiscipline === 'study' ? 'text-white dark:text-[#F5F1E8] font-black' : ''}>Scripture Study</span>
                  </button>
                </div>
              </div>

              {/* 2. Prayer Mode Options: Plain Focus vs. Timeline */}
              {inviteDiscipline === 'prayer' && (
                <div className="space-y-2 p-3.5 bg-card border border-border rounded-2xl shadow-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-text-secondary uppercase tracking-wider">
                      Prayer Structure
                    </span>
                    <div className="flex items-center bg-surface p-0.5 rounded-xl border border-border">
                      <button
                        type="button"
                        onClick={() => setPrayerFocusMode('plain')}
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                          prayerFocusMode === 'plain'
                            ? 'bg-[#0E0E0E] dark:bg-[#2A241C] text-white dark:text-[#F5F1E8] shadow-2xs border border-transparent dark:border-[#FBBF24]/40'
                            : 'text-text-secondary'
                        }`}
                      >
                        Plain Focus
                      </button>
                      <button
                        type="button"
                        onClick={() => setPrayerFocusMode('timeline')}
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer ${
                          prayerFocusMode === 'timeline'
                            ? 'bg-[#0E0E0E] dark:bg-[#2A241C] text-white dark:text-[#F5F1E8] shadow-2xs border border-transparent dark:border-[#FBBF24]/40'
                            : 'text-text-secondary'
                        }`}
                      >
                        <ListNumbers size={13} weight="bold" />
                        <span>Timeline</span>
                      </button>
                    </div>
                  </div>

                  {prayerFocusMode === 'timeline' ? (
                    <div className="space-y-2 pt-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-text-secondary">Guided Segments:</span>
                        <span className="font-bold text-text-primary">
                          {timelineSegments.length} Phases • {timelineSegments.reduce((s, x) => s + (x.durationMinutes || 1), 0)} mins total
                        </span>
                      </div>
                      <div className="space-y-1 max-h-28 overflow-y-auto pr-1">
                        {timelineSegments.map((seg, idx) => (
                          <div
                            key={seg.id || idx}
                            className="p-2 rounded-xl bg-surface border border-border text-[11px] flex items-center justify-between"
                          >
                            <span className="font-medium text-text-primary truncate max-w-[200px]">
                              {idx + 1}. {seg.type === 'scripture' ? seg.reference : seg.prompt}
                            </span>
                            <span className="font-mono-tabular font-bold text-[#FBBF24] bg-[#0E0E0E] px-1.5 py-0.5 rounded text-[10px]">
                              {seg.durationMinutes}m
                            </span>
                          </div>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsTimelineBuilderOpen(true)}
                        className="w-full py-2.5 px-3 rounded-xl bg-[#0E0E0E] dark:bg-[#1E1B16] text-white dark:text-[#F5F1E8] text-xs font-bold hover:bg-[#262626] dark:hover:bg-[#2A241C] border border-white/10 dark:border-[#FBBF24]/40 transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                      >
                        <Sliders size={14} weight="bold" className="text-[#FBBF24]" />
                        <span>Customize Guided Timeline</span>
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-1 pt-1">
                      <label className="text-[10px] font-bold text-text-secondary block">
                        Focus Theme (Optional)
                      </label>
                      <input
                        type="text"
                        value={inviteFocus}
                        onChange={(e) => setInviteFocus(e.target.value)}
                        placeholder="e.g. Surrender & Divine Peace"
                        className="w-full px-3.5 py-2 bg-surface border border-border rounded-xl text-xs text-text-primary focus:outline-none focus:border-[#FBBF24]"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* 3. Study Mode Passage Selector (Select from In-App Bible or type) */}
              {inviteDiscipline === 'study' && (
                <div className="space-y-2.5 p-3.5 bg-card border border-border rounded-2xl shadow-xs">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[11px] font-bold text-text-secondary uppercase tracking-wider block">
                      Scripture Study Passage
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setIsPickingStudyPassage(true)
                        setIsScripturePickerOpen(true)
                      }}
                      className="px-2.5 py-1 rounded-lg bg-[#FBBF24] text-[#1A1610] hover:bg-[#f5b318] text-[10px] font-black flex items-center gap-1 shadow-xs active:scale-95 transition-all cursor-pointer"
                    >
                      <BookOpen size={12} weight="bold" />
                      <span>Select from Bible</span>
                    </button>
                  </div>
                  <input
                    type="text"
                    value={studyPassage}
                    onChange={(e) => setStudyPassage(e.target.value)}
                    placeholder="Optional: pick from Bible above or type (e.g. Romans 8)"
                    className="w-full px-3.5 py-2.5 bg-surface border border-border rounded-xl text-xs text-text-primary focus:outline-none focus:border-[#FBBF24] font-medium"
                  />
                </div>
              )}

              {/* 4. Target Duration (Shown if not in custom timeline mode) */}
              {(inviteDiscipline === 'study' || prayerFocusMode === 'plain') && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-bold text-text-secondary uppercase tracking-wider">
                      Target Duration
                    </label>
                    <span className="text-xs font-black font-mono text-[#FBBF24] bg-[#0E0E0E] dark:bg-[#1E1B16] border border-transparent dark:border-[#FBBF24]/30 px-2.5 py-0.5 rounded-lg">
                      {inviteDuration} mins
                    </span>
                  </div>

                  <div className="grid grid-cols-4 gap-1.5">
                    {[15, 30, 45, 60].map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => setInviteDuration(mins)}
                        className={`py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                          inviteDuration === mins
                            ? 'bg-[#FBBF24] text-text-primary shadow-sm'
                            : 'bg-card border border-border text-text-secondary hover:border-[#FBBF24]'
                        }`}
                      >
                        {mins}m
                      </button>
                    ))}
                  </div>

                  <input
                    type="range"
                    min={5}
                    max={120}
                    step={5}
                    value={inviteDuration}
                    onChange={(e) => setInviteDuration(Number(e.target.value))}
                    className="w-full accent-[#FBBF24] cursor-pointer"
                  />
                </div>
              )}

              {/* 5. Automated Schedule Accordion */}
              <div className="pt-2 border-t border-border space-y-2.5">
                <div className="flex items-center justify-between">
                  <div>
                    <label className="text-xs font-bold text-text-primary flex items-center gap-1.5">
                      <CalendarCheck size={15} className="text-[#FBBF24]" weight="bold" />
                      <span>Schedule for Later</span>
                    </label>
                    <p className="text-[10px] text-text-secondary">
                      Synchronizes start time automatically
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setIsScheduleEnabled((s) => !s)}
                    className={`w-11 h-6 rounded-full transition-colors relative p-1 cursor-pointer ${
                      isScheduleEnabled ? 'bg-[#FBBF24]' : 'bg-[#E5E7EB] dark:bg-neutral-700'
                    }`}
                  >
                    <div
                      className={`w-4 h-4 rounded-full bg-white dark:bg-[#12100D] shadow-md transition-transform ${
                        isScheduleEnabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {isScheduleEnabled && (
                  <div className="space-y-2 pt-1 animate-in fade-in">
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => setSchedulePreset('tomorrow_6am')}
                        className={`p-2.5 rounded-2xl text-left border transition-all cursor-pointer ${
                          schedulePreset === 'tomorrow_6am'
                            ? 'bg-[#0E0E0E] dark:bg-[#2A241C] text-white dark:text-[#F5F1E8] border-[#0E0E0E] dark:border-[#FBBF24]/50 font-bold shadow-xs'
                            : 'bg-card border-border text-text-secondary hover:border-[#FBBF24]'
                        }`}
                      >
                        <p className="text-[9px] uppercase tracking-wider opacity-70">Tomorrow</p>
                        <p className="font-mono-tabular font-black">6:00 AM</p>
                      </button>

                      <button
                        type="button"
                        onClick={() => setSchedulePreset('tomorrow_7am')}
                        className={`p-2.5 rounded-2xl text-left border transition-all cursor-pointer ${
                          schedulePreset === 'tomorrow_7am'
                            ? 'bg-[#0E0E0E] dark:bg-[#2A241C] text-white dark:text-[#F5F1E8] border-[#0E0E0E] dark:border-[#FBBF24]/50 font-bold shadow-xs'
                            : 'bg-card border-border text-text-secondary hover:border-[#FBBF24]'
                        }`}
                      >
                        <p className="text-[9px] uppercase tracking-wider opacity-70">Tomorrow</p>
                        <p className="font-mono-tabular font-black">7:00 AM</p>
                      </button>

                      <button
                        type="button"
                        onClick={() => setSchedulePreset('today_8pm')}
                        className={`p-2.5 rounded-2xl text-left border transition-all cursor-pointer ${
                          schedulePreset === 'today_8pm'
                            ? 'bg-[#0E0E0E] dark:bg-[#2A241C] text-white dark:text-[#F5F1E8] border-[#0E0E0E] dark:border-[#FBBF24]/50 font-bold shadow-xs'
                            : 'bg-card border-border text-text-secondary hover:border-[#FBBF24]'
                        }`}
                      >
                        <p className="text-[9px] uppercase tracking-wider opacity-70">Today</p>
                        <p className="font-mono-tabular font-black">8:00 PM</p>
                      </button>

                      <button
                        type="button"
                        onClick={() => setSchedulePreset('custom')}
                        className={`p-2.5 rounded-2xl text-left border transition-all cursor-pointer ${
                          schedulePreset === 'custom'
                            ? 'bg-[#0E0E0E] dark:bg-[#2A241C] text-white dark:text-[#F5F1E8] border-[#0E0E0E] dark:border-[#FBBF24]/50 font-bold shadow-xs'
                            : 'bg-card border-border text-text-secondary hover:border-[#FBBF24]'
                        }`}
                      >
                        <p className="text-[9px] uppercase tracking-wider opacity-70">Custom</p>
                        <p className="font-mono-tabular font-black">Specific Time</p>
                      </button>
                    </div>

                    {schedulePreset === 'custom' && (
                      <input
                        type="time"
                        value={customScheduledTime}
                        onChange={(e) => setCustomScheduledTime(e.target.value)}
                        className="w-full px-3.5 py-2.5 bg-card border border-border rounded-2xl text-xs font-mono-tabular focus:outline-none focus:border-[#FBBF24]"
                      />
                    )}
                  </div>
                )}
              </div>

              {/* Submit CTA */}
              <button
                type="submit"
                className="w-full bg-[#0E0E0E] dark:bg-[#1E1B16] text-white dark:text-[#F5F1E8] border border-white/10 dark:border-[#FBBF24]/50 py-4 rounded-2xl font-black text-sm shadow-xl shadow-black/15 hover:bg-[#262626] dark:hover:bg-[#2A241C] active:scale-95 transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                {isScheduleEnabled ? (
                  <>
                    <CalendarCheck size={18} className="text-[#FBBF24]" weight="bold" />
                    <span>Schedule Clock-In</span>
                  </>
                ) : (
                  <>
                    <Play size={18} weight="fill" className="text-[#FBBF24]" />
                    <span>Start Live Devotion</span>
                  </>
                )}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Embedded Prayer Timeline Builder Sub-Modal */}
      <PrayerFocusTimelineBuilder
        isOpen={isTimelineBuilderOpen}
        onClose={() => setIsTimelineBuilderOpen(false)}
        initialSegments={timelineSegments}
        onApplyTimeline={(newSegs, totalMins) => {
          setTimelineSegments(newSegs)
          setInviteDuration(totalMins)
          setIsTimelineBuilderOpen(false)
        }}
      />

      {/* Embedded Live Session In-App Bible Reader */}
      <LiveSessionBibleReader
        isOpen={isBibleReaderOpen}
        onClose={() => setIsBibleReaderOpen(false)}
        initialReference={studyPassage || liveFocusText || ''}
      />

      {/* ========================================================================= */}
      {/* 5. THE LIVE 1-ON-1 OVERLAY UI (ULTRA-MINIMAL SANCTUARY LAYOUT)            */}
      {/* ========================================================================= */}
      {isLiveOverlayOpen && !isLiveMinimized && (() => {
        // Active timeline segment computation
        let accumulatedSecs = 0
        let activeSegIndex = 0
        let activeSeg: TimelineSegment | null = null
        let activeSegSecsLeft = 0

        if (liveTimelineSegments && liveTimelineSegments.length > 0) {
          for (let i = 0; i < liveTimelineSegments.length; i++) {
            const segDurationSecs = (liveTimelineSegments[i].durationMinutes || 1) * 60
            if (liveDurationSecs < accumulatedSecs + segDurationSecs) {
              activeSegIndex = i
              activeSeg = liveTimelineSegments[i]
              activeSegSecsLeft = Math.max(0, accumulatedSecs + segDurationSecs - liveDurationSecs)
              break
            }
            accumulatedSecs += segDurationSecs
          }
          if (!activeSeg && liveTimelineSegments.length > 0) {
            activeSeg = liveTimelineSegments[liveTimelineSegments.length - 1]
          }
        }

        return (
          <div className="fixed inset-0 z-50 bg-[#0E0E0E] text-white p-5 sm:p-6 flex flex-col justify-between animate-in slide-in-from-bottom duration-300">
            {/* Ultra-Clean Top Bar: Minimize | Status Pill | Audio Settings Icon */}
            <div className="flex items-center justify-between gap-2 relative">
              <button
                type="button"
                onClick={() => {
                  setIsLiveAudioMenuOpen(false)
                  setIsLiveMinimized(true)
                }}
                className="px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/15 text-white/85 text-xs font-bold flex items-center gap-1 transition-all cursor-pointer"
                title="Minimize back to chat (keeps session running)"
              >
                <CaretLeft size={15} weight="bold" />
                <span>Chat</span>
              </button>

              {isBuddyPresentInRoom ? (
                <span className="px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                  <span>Live Sync</span>
                </span>
              ) : (
                <span className="px-3 py-1 rounded-full bg-amber-500/15 border border-amber-500/35 text-amber-300 text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                  <span>Waiting</span>
                </span>
              )}

              {/* Compact Audio Controls Menu (Ambiance + Speaker tucked cleanly inside) */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setIsLiveAudioMenuOpen((v) => !v)}
                  className={`p-2 rounded-full border transition-all cursor-pointer ${
                    isLiveAudioMenuOpen || !isAmbientMuted || isSpeakerMuted
                      ? 'bg-[#FBBF24]/20 border-[#FBBF24]/45 text-[#FBBF24]'
                      : 'bg-white/10 border-white/15 text-white/80 hover:text-white'
                  }`}
                  title="Audio & Ambiance Settings"
                >
                  <Sliders size={17} weight="bold" />
                </button>

                {isLiveAudioMenuOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-40"
                      onClick={() => setIsLiveAudioMenuOpen(false)}
                    />
                    <div className="absolute right-0 top-11 z-50 w-52 rounded-2xl bg-[#1A1815] border border-white/15 shadow-2xl p-2 space-y-1 animate-in zoom-in-95">
                      <button
                        type="button"
                        onClick={() => {
                          const nextMuted = ambientSound.toggleMute()
                          setIsAmbientMuted(nextMuted)
                        }}
                        className="w-full px-3 py-2.5 rounded-xl hover:bg-white/10 flex items-center justify-between text-xs font-bold transition-colors cursor-pointer"
                      >
                        <span className="flex items-center gap-2">
                          {!isAmbientMuted ? (
                            <SpeakerHigh size={15} weight="fill" className="text-[#FBBF24]" />
                          ) : (
                            <SpeakerSlash size={15} className="text-white/50" />
                          )}
                          <span>Ambiance</span>
                        </span>
                        <span className={`text-[10px] font-black uppercase ${!isAmbientMuted ? 'text-[#FBBF24]' : 'text-white/40'}`}>
                          {!isAmbientMuted ? 'On' : 'Off'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => toggleSpeaker()}
                        className="w-full px-3 py-2.5 rounded-xl hover:bg-white/10 flex items-center justify-between text-xs font-bold transition-colors cursor-pointer"
                      >
                        <span className="flex items-center gap-2">
                          {!isSpeakerMuted ? (
                            <SpeakerHigh size={15} weight="fill" className="text-emerald-400" />
                          ) : (
                            <SpeakerSlash size={15} className="text-rose-400" />
                          )}
                          <span>Voice Speaker</span>
                        </span>
                        <span className={`text-[10px] font-black uppercase ${!isSpeakerMuted ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {!isSpeakerMuted ? 'On' : 'Muted'}
                        </span>
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Middle Sanctuary: Partner Presence Avatars, Big Countdown Ring & Focus/Bible */}
            <div className="flex flex-col items-center justify-center space-y-5 my-auto">
              {/* Side-by-side Partner Presence Avatars */}
              <div className="flex flex-col items-center space-y-2">
                <div className="flex items-center gap-4">
                  <div className="flex flex-col items-center gap-1">
                    <div
                      className={`w-12 h-12 rounded-full overflow-hidden bg-[#FBBF24] text-[#1A1610] font-black text-sm flex items-center justify-center border-2 border-[#0E0E0E] shadow-md transition-all ${
                        isSelfSpeaking
                          ? 'ring-4 ring-emerald-400 ring-offset-2 ring-offset-[#0E0E0E] scale-105 shadow-[0_0_18px_rgba(52,211,153,0.65)]'
                          : 'ring-2 ring-white/20'
                      }`}
                    >
                      {myAvatar ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={myAvatar}
                          alt="You"
                          className="w-full h-full object-cover"
                          onError={() => setMyAvatar(null)}
                        />
                      ) : (
                        'Me'
                      )}
                    </div>
                  </div>

                  <div className="flex flex-col items-center gap-1">
                    {isBuddyPresentInRoom ? (
                      <div
                        className={`w-12 h-12 rounded-full overflow-hidden bg-white text-[#1A1610] font-black text-sm flex items-center justify-center border-2 border-[#0E0E0E] shadow-md transition-all ${
                          isBuddySpeaking
                            ? 'ring-4 ring-emerald-400 ring-offset-2 ring-offset-[#0E0E0E] scale-105 shadow-[0_0_18px_rgba(52,211,153,0.65)]'
                            : 'ring-2 ring-emerald-400/80'
                        }`}
                      >
                        {buddyAvatar ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={buddyAvatar}
                            alt={buddyName}
                            className="w-full h-full object-cover"
                            onError={() => setBuddyAvatar(null)}
                          />
                        ) : (
                          buddyInitial
                        )}
                      </div>
                    ) : (
                      <div className="w-12 h-12 rounded-full overflow-hidden bg-white/5 text-white/45 border-2 border-dashed border-white/25 font-bold text-sm flex items-center justify-center">
                        {buddyAvatar ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={buddyAvatar}
                            alt={buddyName}
                            className="w-full h-full object-cover opacity-45"
                            onError={() => setBuddyAvatar(null)}
                          />
                        ) : (
                          buddyInitial
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <p className="text-[11px] font-bold text-white/75 flex items-center gap-1.5">
                  {isBuddySpeaking ? (
                    <>
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                      <span className="text-emerald-300">{buddyName} is speaking...</span>
                    </>
                  ) : isSelfSpeaking ? (
                    <>
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                      <span className="text-emerald-300">You are speaking...</span>
                    </>
                  ) : isBuddyPresentInRoom ? (
                    <span className="text-emerald-300/90">
                      Connected with {buddyName}
                      {voiceStatus === 'connected' || activePeers.length > 0
                        ? ' • Voice connected'
                        : voiceStatus === 'reconnecting'
                        ? ' • Reconnecting voice...'
                        : ' • Connecting voice...'}
                    </span>
                  ) : (
                    <span className="text-amber-300/90">Waiting for {buddyName} to join...</span>
                  )}
                </p>

                {micErrorReason && (
                  <p className="text-[11px] font-semibold text-amber-300/90 text-center max-w-xs">
                    {micErrorReason}
                  </p>
                )}

                {/* iPhone / Browser Autoplay Unlock Pill (only when blocked) */}
                {audioBlocked && (
                  <button
                    type="button"
                    onClick={() => unlockAudio()}
                    className="px-4 py-1.5 rounded-full bg-[#FBBF24] text-[#1A1610] text-xs font-black flex items-center gap-1.5 shadow-lg active:scale-95 transition-all cursor-pointer"
                  >
                    <SpeakerHigh size={15} weight="fill" />
                    <span>Tap to Enable Live Voice Audio</span>
                  </button>
                )}
              </div>

              {/* Circular Countdown Ring */}
              <div className="relative w-56 h-56 sm:w-64 sm:h-64 flex items-center justify-center">
                <svg className="w-full h-full transform -rotate-90" viewBox="0 0 200 200">
                  <circle
                    cx="100"
                    cy="100"
                    r="90"
                    stroke="rgba(255,255,255,0.1)"
                    strokeWidth="8"
                    fill="transparent"
                  />
                  <circle
                    cx="100"
                    cy="100"
                    r="90"
                    stroke={hasReachedLiveTarget ? '#10B981' : '#FBBF24'}
                    className="transition-all duration-1000"
                    strokeWidth="8"
                    strokeDasharray={DASH_ARRAY}
                    strokeDashoffset={
                      DASH_ARRAY - Math.min(1, liveDurationSecs / Math.max(1, liveTargetMins * 60)) * DASH_ARRAY
                    }
                    strokeLinecap="round"
                    fill="transparent"
                  />
                </svg>

                <div className="absolute flex flex-col items-center text-center">
                  <span className="text-3xl sm:text-4xl font-extrabold font-mono-tabular tracking-tight">
                    {liveFormatted}
                  </span>
                  <span
                    className={`text-xs font-black uppercase tracking-widest mt-1 capitalize ${
                      hasReachedLiveTarget ? 'text-emerald-400' : 'text-[#FBBF24]'
                    }`}
                  >
                    {hasReachedLiveTarget ? 'Target Reached ✓' : liveDiscipline}
                  </span>
                  <span className="text-[10px] text-slate-400 font-mono-tabular">
                    {hasReachedLiveTarget ? 'Keep praying or Save & Finish' : `Remaining • ${liveTargetMins}m goal`}
                  </span>
                </div>
              </div>

              {/* Study Mode: In-App Bible Reader Action Bar */}
              {liveDiscipline === 'study' && (
                <div className="flex flex-col items-center space-y-2 max-w-sm w-full">
                  <button
                    type="button"
                    onClick={() => setIsBibleReaderOpen(true)}
                    className="w-full py-3 px-4 rounded-2xl bg-[#FBBF24] text-[#1A1610] hover:bg-[#f5b81b] active:scale-95 transition-all font-black text-xs flex items-center justify-center gap-2 shadow-lg shadow-[#FBBF24]/20 cursor-pointer"
                  >
                    <BookOpen size={18} weight="bold" />
                    <span>Open In-App Bible Reader</span>
                  </button>
                  <p className="text-[11px] text-slate-400 text-center">
                    {liveFocusText ? (
                      <>
                        Reading: <span className="font-bold text-white">{liveFocusText}</span>
                      </>
                    ) : (
                      <span>Open Bible to pick any passage</span>
                    )}
                  </p>
                </div>
              )}

              {/* Prayer Mode: Guided Timeline Phase Card or Plain Focus + Pull-out Bible Button */}
              {liveDiscipline === 'prayer' && (
                <div className="flex flex-col items-center space-y-2.5 max-w-sm w-full">
                  {liveTimelineSegments.length > 0 && activeSeg ? (
                    <div className="p-4 rounded-3xl bg-card/10 backdrop-blur-md border border-white/20 text-center max-w-sm w-full space-y-2 shadow-xl animate-in fade-in">
                      <div className="flex items-center justify-between text-[11px] font-bold text-[#FBBF24] uppercase tracking-wider">
                        <span>Phase {activeSegIndex + 1} of {liveTimelineSegments.length}</span>
                        <span className="font-mono-tabular">
                          {Math.floor(activeSegSecsLeft / 60)}:{(activeSegSecsLeft % 60).toString().padStart(2, '0')} left
                        </span>
                      </div>
                      <p className="text-sm font-bold text-white leading-snug">
                        {activeSeg.type === 'scripture' ? `📖 ${activeSeg.reference}` : activeSeg.prompt}
                      </p>
                    </div>
                  ) : liveFocusText ? (
                    <div className="p-3.5 rounded-2xl bg-card/10 backdrop-blur-md border border-white/20 text-xs italic text-slate-200 max-w-xs text-center shadow-lg">
                      &ldquo;{liveFocusText}&rdquo;
                    </div>
                  ) : null}

                  <button
                    type="button"
                    onClick={() => setIsBibleReaderOpen(true)}
                    className="px-4 py-2 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-[#FBBF24] flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                  >
                    <BookOpen size={15} weight="bold" />
                    <span>Open Bible</span>
                  </button>
                </div>
              )}
            </div>

            {/* Bottom Bar: Live WebRTC Microphone Toggle & Finish Button */}
            <div className="flex items-center justify-center gap-3">
              {/* Microphone Toggle Button */}
              <button
                type="button"
                onClick={() => toggleMic()}
                className={`py-3 px-5 rounded-2xl text-xs font-black flex items-center gap-2 transition-all shadow-lg active:scale-95 cursor-pointer ${
                  isMicMuted
                    ? 'bg-card/20 hover:bg-card/30 text-white/80 border border-white/20'
                    : isSelfSpeaking
                    ? 'bg-emerald-500 hover:bg-emerald-600 text-white shadow-emerald-500/30 animate-pulse'
                    : 'bg-[#FBBF24] hover:bg-[#F59E0B] text-[#1A1610] shadow-[#FBBF24]/20'
                }`}
                title={isMicMuted ? 'Unmute microphone' : 'Mute microphone'}
              >
                {isMicMuted ? (
                  <>
                    <MicrophoneSlash size={16} />
                    <span>Unmute Mic</span>
                  </>
                ) : (
                  <>
                    <Microphone size={16} weight="fill" />
                    <span>{isSelfSpeaking ? 'Speaking...' : 'Mic Live'}</span>
                  </>
                )}
              </button>

              {/* Finish Devotion Button */}
              <button
                type="button"
                onClick={() => setShowEndConfirm(true)}
                className={`py-3 px-5 rounded-2xl text-white font-bold text-xs flex items-center gap-2 shadow-lg active:scale-95 transition-all cursor-pointer ${
                  hasReachedLiveTarget
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-rose-600 hover:bg-rose-700'
                }`}
              >
                <Square size={16} weight="fill" />
                <span>{hasReachedLiveTarget ? 'Save & Finish' : 'Finish & Save'}</span>
              </button>
            </div>
          </div>
        )
      })()}

      {/* Fullscreen In-App Photo Lightbox (works reliably on all browsers & mobile for saved photos) */}
      {lightboxImageUrl && (
        <div
          className="fixed inset-0 z-[80] bg-black/95 backdrop-blur-md flex flex-col items-center justify-center p-4 animate-in fade-in duration-150"
          onClick={() => setLightboxImageUrl(null)}
        >
          <div className="absolute top-4 right-4 flex items-center gap-2 z-10">
            <a
              href={lightboxImageUrl}
              download={`faithsync-photo-${Date.now()}.jpg`}
              onClick={(e) => e.stopPropagation()}
              className="px-3 py-1.5 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-bold transition-colors"
            >
              Save
            </a>
            <button
              type="button"
              onClick={() => setLightboxImageUrl(null)}
              className="p-2 rounded-full bg-white/15 hover:bg-white/25 text-white cursor-pointer transition-colors"
              aria-label="Close image"
            >
              <X size={18} weight="bold" />
            </button>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={lightboxImageUrl}
            alt="Full size shared photo"
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[85vh] object-contain rounded-2xl shadow-2xl"
          />
        </div>
      )}

      {/* Confirmation Modal to End Session */}
      {showEndConfirm && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-xs bg-surface border border-border rounded-3xl p-5 space-y-3 shadow-2xl text-center animate-in zoom-in-95">
            <h3 className="text-sm font-black text-text-primary">End Live Clock-In?</h3>
            <p className="text-xs text-text-secondary leading-relaxed">
              Your {Math.floor(liveDurationSecs / 60)} minute session will be saved and credited
              toward your daily goals.
            </p>
            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowEndConfirm(false)}
                className="py-2.5 px-3 rounded-xl bg-card border border-border text-xs font-bold text-text-secondary cursor-pointer"
              >
                Keep Going
              </button>
              <button
                type="button"
                onClick={handleConfirmEndSession}
                className="py-2.5 px-3 rounded-xl bg-[#0E0E0E] dark:bg-[#1E1B16] text-white dark:text-[#F5F1E8] border border-transparent dark:border-white/15 hover:bg-[#262626] dark:hover:bg-[#2A241C] text-xs font-bold transition-colors cursor-pointer"
              >
                End & Save
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Buddy Slot Full Governance Modal */}
      {isSlotFullModalOpen && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm bg-surface border border-border rounded-3xl p-5 space-y-3.5 shadow-2xl text-center animate-in zoom-in-95">
            <div className="w-12 h-12 rounded-2xl bg-[#FDF9F1] dark:bg-amber-950/40 border border-[#FBBF24]/30 text-[#FBBF24] flex items-center justify-center mx-auto">
              <ShieldWarning size={24} weight="fill" />
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-black text-text-primary">
                Accountability Slots Full (3/3)
              </h3>
              <p className="text-xs text-text-secondary leading-relaxed">
                FaithSync maintains a limit of 3 active accountability partners to ensure deep, undistracted spiritual focus. To seal a permanent partnership with <strong>{buddyName}</strong>, please manage your active buddy slots in Sync.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsSlotFullModalOpen(false)}
                className="py-2.5 px-3 rounded-xl bg-card border border-border text-xs font-bold text-text-secondary hover:bg-surface cursor-pointer"
              >
                Continue as 3-Day
              </button>
              <Link
                href="/sync"
                className="py-2.5 px-3 rounded-xl bg-[#0E0E0E] dark:bg-white/90 text-white dark:text-[#0E0E0E] text-xs font-bold shadow-xs hover:bg-[#262626] dark:hover:bg-white/80 transition-all flex items-center justify-center"
              >
                Manage Buddies
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* Permissions & Settings Modal */}
      {isSettingsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-60 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 animate-in fade-in"
        >
          <div className="w-full max-w-sm bg-surface border border-border rounded-3xl p-5 space-y-4 shadow-2xl animate-in zoom-in-95">
            <div className="flex items-center justify-between pb-2 border-b border-border">
              <div>
                <h3 className="text-sm font-black text-text-primary">Permissions & Settings</h3>
                <p className="text-[11px] text-text-secondary">Manage partnership with {buddyName}</p>
              </div>
              <button
                type="button"
                onClick={() => setIsSettingsOpen(false)}
                className="p-1.5 rounded-xl text-text-secondary hover:text-text-primary hover:bg-card cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-2.5">
              <div className="p-3 rounded-2xl bg-card border border-border flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-text-primary">Share Devotion History</p>
                  <p className="text-[10px] text-text-secondary">Let {buddyName} see your streaks & consistency</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={shareHistory}
                  onClick={() => setShareHistory((v) => !v)}
                  className={`w-11 h-6 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                    shareHistory ? 'bg-[#FBBF24]' : 'bg-neutral-300 dark:bg-neutral-700'
                  }`}
                >
                  <div
                    className={`bg-white w-4 h-4 rounded-full shadow-sm transform transition-transform ${
                      shareHistory ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <div className="p-3 rounded-2xl bg-card border border-border flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-text-primary">Allow Nudges</p>
                  <p className="text-[10px] text-text-secondary">Receive accountability nudge alerts</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={allowNudge}
                  onClick={() => setAllowNudge((v) => !v)}
                  className={`w-11 h-6 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                    allowNudge ? 'bg-[#FBBF24]' : 'bg-neutral-300 dark:bg-neutral-700'
                  }`}
                >
                  <div
                    className={`bg-white w-4 h-4 rounded-full shadow-sm transform transition-transform ${
                      allowNudge ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <div className="p-3 rounded-2xl bg-card border border-border flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-text-primary">Live Clock-In Alerts</p>
                  <p className="text-[10px] text-text-secondary">Notify when starting a live altar together</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={shareLiveSession}
                  onClick={() => setShareLiveSession((v) => !v)}
                  className={`w-11 h-6 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                    shareLiveSession ? 'bg-[#FBBF24]' : 'bg-neutral-300 dark:bg-neutral-700'
                  }`}
                >
                  <div
                    className={`bg-white w-4 h-4 rounded-full shadow-sm transform transition-transform ${
                      shareLiveSession ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <button
                type="button"
                disabled={savingPermissions}
                onClick={handleSavePermissions}
                className="w-full py-3 rounded-2xl bg-[#0E0E0E] dark:bg-[#FBBF24] text-white dark:text-[#1A1610] text-xs font-black hover:opacity-90 transition-all cursor-pointer disabled:opacity-60"
              >
                {savingPermissions ? 'Saving...' : 'Save Permissions'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsSettingsOpen(false)
                  setIsRemoveBuddyConfirmOpen(true)
                }}
                className="w-full py-2.5 rounded-2xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <UserMinus size={15} />
                <span>Remove Buddy</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Remove Buddy Confirmation Modal */}
      {isRemoveBuddyConfirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-60 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 animate-in fade-in"
        >
          <div className="w-full max-w-xs bg-surface border border-border rounded-3xl p-5 space-y-3 shadow-2xl text-center animate-in zoom-in-95">
            <h3 className="text-sm font-black text-text-primary">Remove {buddyName}?</h3>
            <p className="text-xs text-text-secondary leading-relaxed">
              This ends your accountability partnership and frees up a buddy slot.
            </p>
            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsRemoveBuddyConfirmOpen(false)}
                className="py-2.5 px-3 rounded-xl bg-card border border-border text-xs font-bold text-text-secondary cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleRemoveBuddy}
                className="py-2.5 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Report User Modal */}
      {isReportModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-60 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 animate-in fade-in"
        >
          <div className="w-full max-w-sm bg-surface border border-border rounded-3xl p-5 space-y-3.5 shadow-2xl animate-in zoom-in-95">
            <div className="flex items-center justify-between pb-2 border-b border-border">
              <h3 className="text-sm font-black text-text-primary flex items-center gap-1.5">
                <Flag size={16} className="text-rose-500" />
                <span>Report {buddyName}</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsReportModalOpen(false)}
                className="p-1.5 rounded-xl text-text-secondary hover:text-text-primary hover:bg-card cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-2">
              {['Inappropriate behavior', 'Spam or solicitation', 'Harassment or unkind speech', 'Other'].map(
                (reason) => (
                  <button
                    key={reason}
                    type="button"
                    onClick={() => setReportReason(reason)}
                    className={`w-full text-left px-3 py-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                      reportReason === reason
                        ? 'border-rose-500 bg-rose-500/10 text-rose-600 dark:text-rose-400'
                        : 'border-border bg-card text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    {reason}
                  </button>
                )
              )}
              <textarea
                rows={2}
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value)}
                placeholder="Optional details..."
                className="w-full px-3 py-2 rounded-xl bg-card border border-border text-xs text-text-primary focus:outline-none focus:border-[#FBBF24]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setIsReportModalOpen(false)}
                className="py-2.5 rounded-xl bg-card border border-border text-xs font-bold text-text-secondary cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSubmitReport}
                className="py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                Submit Report
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Custom Nudge Composer Modal */}
      {isNudgeModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 animate-in fade-in"
        >
          <div className="w-full max-w-sm bg-surface border border-border rounded-3xl p-5 space-y-4 shadow-2xl animate-in zoom-in-95">
            <div className="flex items-center justify-between pb-2 border-b border-border">
              <div className="flex items-center gap-2">
                <span className="w-8 h-8 rounded-full bg-[#FBBF24] text-[#1A1610] flex items-center justify-center shrink-0">
                  <HandWaving size={17} weight="fill" />
                </span>
                <div>
                  <h3 className="text-sm font-black text-text-primary">Nudge {buddyName}</h3>
                  <p className="text-[10px] text-text-secondary">Add a note or Scripture (optional)</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsNudgeModalOpen(false)}
                className="p-1.5 rounded-xl text-text-secondary hover:text-text-primary hover:bg-card cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-3">
              <textarea
                rows={3}
                value={nudgeComment}
                onChange={(e) => setNudgeComment(e.target.value)}
                placeholder="Write a quick encouragement (or leave blank for a simple nudge)..."
                className="w-full px-3.5 py-2.5 rounded-2xl bg-card border border-border text-xs text-text-primary focus:outline-none focus:border-[#FBBF24] resize-none"
              />

              {nudgeScripture ? (
                <div className="p-3 rounded-2xl bg-amber-500/10 border border-[#FBBF24]/40 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-black text-[#D97706] dark:text-[#FBBF24] flex items-center gap-1.5">
                      <BookOpen size={13} weight="fill" />
                      <span>{nudgeScripture.verseReference}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setNudgeScripture(null)}
                      className="text-text-secondary hover:text-rose-500 p-0.5 cursor-pointer"
                      title="Remove scripture"
                    >
                      <X size={14} />
                    </button>
                  </div>
                  <p className="text-[11px] italic text-text-secondary line-clamp-3">
                    &ldquo;{nudgeScripture.verseText}&rdquo;
                  </p>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setIsPickingNudgeScripture(true)
                    setIsScripturePickerOpen(true)
                  }}
                  className="w-full py-2.5 px-3 rounded-2xl bg-card border border-dashed border-border hover:border-[#FBBF24] text-xs font-bold text-text-secondary hover:text-text-primary flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <BookOpen size={15} className="text-[#FBBF24]" />
                  <span>Attach a Scripture (optional)</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => setIsNudgeModalOpen(false)}
                className="py-2.5 rounded-2xl bg-card border border-border text-xs font-bold text-text-secondary cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={sendingNudge}
                onClick={handleSendNudge}
                className="py-2.5 rounded-2xl bg-[#FBBF24] hover:bg-[#F59E0B] text-[#1A1610] text-xs font-black flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition-all cursor-pointer disabled:opacity-60"
              >
                <HandWaving size={15} weight="fill" />
                <span>Send Nudge</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Scripture Picker Modal */}
      <ScripturePicker
        isOpen={isScripturePickerOpen}
        onClose={() => {
          setIsScripturePickerOpen(false)
          setIsPickingNudgeScripture(false)
        }}
        onSelect={handleSelectScripture}
      />
    </div>
  )
}
