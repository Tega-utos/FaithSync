'use client'

import React, { useState, useEffect, useRef } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  CaretLeft,
  Copy,
  Check,
  PencilSimple,
  Fire,
  Trophy,
  ShareNetwork,
  Users,
  CaretRight,
  CaretDown,
  Lock,
  Bell,
  Shield,
  SignOut,
  Sparkle,
  BookOpen,
  X,
  CircleNotch,
  Church,
  Lightning,
  HandWaving,
  UserPlus,
  CalendarCheck,
  Notebook,
  HourglassMedium,
  CheckCircle,
  User,
  Quotes,
  HandsPraying,
  PaintBrush,
  ShieldCheck,
  ChatCircle,
  Clock,
} from '@phosphor-icons/react'
import { createClient } from '@/lib/supabase/client'
import { shareOrCopyCode } from '@/lib/utils/syncCodes'
import { calculateUserStreak } from '@/lib/utils/streak'
import { isSuperAdmin } from '@/lib/admin/adminAuth'
import { invalidateMemoryCache } from '@/lib/cache/clientCache'
import { ThemeToggle } from '@/components/theme/ThemeToggle'
import { updateTargetHistory } from '@/lib/utils/targetHistory'
import { getLocalDateKey } from '@/lib/utils/date'
import { registerPushSubscription } from '@/lib/notifications/webPushClient'

interface BuddyPartner {
  id: string
  connectionId: string
  name: string
  initial: string
  church?: string
  permissions: {
    canInviteToClockIn: boolean
    sendNotificationOnStart: boolean
    canViewDetailedHistory: boolean
  }
}

interface PendingBuddyRequest {
  id: string
  senderId: string
  senderName: string
  senderInitial: string
}

interface MilestoneStats {
  completedSessions: number
  totalMinutes: number
  currentStreakDays: number
  prayerMinutes: number
  studyMinutes: number
}

const BADGE_PREVIEWS = [
  {
    id: 'first_step',
    title: 'First Step',
    description: 'Complete your first verified session',
    icon: Sparkle,
    unlockedWhen: (stats: MilestoneStats) => stats.completedSessions >= 1,
  },
  {
    id: 'fire_starter',
    title: 'Fire Starter',
    description: 'Maintain a 3-day consistency streak',
    icon: Fire,
    unlockedWhen: (stats: MilestoneStats) => stats.currentStreakDays >= 3,
  },
  {
    id: '7_day_streak',
    title: '7 Day Streak',
    description: 'Consistency is key — 7 days in a row',
    icon: Trophy,
    unlockedWhen: (stats: MilestoneStats) => stats.currentStreakDays >= 7,
  },
]

export default function ProfilePage() {
  const router = useRouter()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [loading, setLoading] = useState(true)
  const [displayName, setDisplayName] = useState('Believer')
  const [church, setChurch] = useState('Local Assembly')
  const [bio, setBio] = useState('Seeking first the Kingdom of God.')
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null)
  const [buddyCode, setBuddyCode] = useState('SYNC-1234')
  const [copiedCode, setCopiedCode] = useState(false)

  // Progression Stats
  const [streakDays, setStreakDays] = useState(0)
  const [squareShareCount, setSquareShareCount] = useState(0)
  const [milestoneStats, setMilestoneStats] = useState<MilestoneStats>({
    completedSessions: 0,
    totalMinutes: 0,
    currentStreakDays: 0,
    prayerMinutes: 0,
    studyMinutes: 0,
  })

  // Daily Targets
  const [prayerTarget, setPrayerTarget] = useState(15)
  const [studyTarget, setStudyTarget] = useState(15)
  const [todayPrayerMins, setTodayPrayerMins] = useState(0)
  const [todayStudyMins, setTodayStudyMins] = useState(0)
  const [prayerReminderTime, setPrayerReminderTime] = useState('07:00')
  const [studyReminderTime, setStudyReminderTime] = useState('21:00')

  // Accountability Buddies & Granular Permissions
  const [buddies, setBuddies] = useState<BuddyPartner[]>([])
  const [pendingRequests, setPendingRequests] = useState<PendingBuddyRequest[]>([])
  const [expandedBuddyId, setExpandedBuddyId] = useState<string | null>(null)
  const [nudgedWaves, setNudgedWaves] = useState<Record<string, boolean>>({})

  // Modals
  const [isEditProfileOpen, setIsEditProfileOpen] = useState(false)
  const [isEditTargetsOpen, setIsEditTargetsOpen] = useState(false)
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false)
  const [isPrivacyOpen, setIsPrivacyOpen] = useState(false)

  // Form states
  const [editName, setEditName] = useState('')
  const [editChurch, setEditChurch] = useState('')
  const [editBio, setEditBio] = useState('')
  const [tempPrayerTarget, setTempPrayerTarget] = useState(15)
  const [tempStudyTarget, setTempStudyTarget] = useState(15)
  const [uploadingAvatar, setUploadingAvatar] = useState(false)
  const [isSigningOut, setIsSigningOut] = useState(false)

  // Settings
  const [notifDailyReminders, setNotifDailyReminders] = useState(true)
  const [notifBuddyNudges, setNotifBuddyNudges] = useState(true)
  const [notifBuddyClockins, setNotifBuddyClockins] = useState(true)
  const [notifBuddyLiveSessions, setNotifBuddyLiveSessions] = useState(true)
  const [notifBuddyScheduled, setNotifBuddyScheduled] = useState(true)
  const [notifSquareComments, setNotifSquareComments] = useState(true)
  const [notifIntercessions, setNotifIntercessions] = useState(true)
  const [notifStreakReminders, setNotifStreakReminders] = useState(true)
  const [notifGroupActivity, setNotifGroupActivity] = useState(true)
  const [pushPermissionStatus, setPushPermissionStatus] = useState<string>('default')
  const [isSubscribingPush, setIsSubscribingPush] = useState(false)
  const [reviewDayOfWeek, setReviewDayOfWeek] = useState('Sunday')
  const [reviewReminderTime, setReviewReminderTime] = useState('18:00')
  const [monthReviewSchedule, setMonthReviewSchedule] = useState('last_day')
  const [monthReviewReminderTime, setMonthReviewReminderTime] = useState('19:00')
  const [publicStreak, setPublicStreak] = useState(true)
  const [publicMilestones, setPublicMilestones] = useState(true)
  const [userEmail, setUserEmail] = useState<string | null>(null)
  const [hasEmailPassword, setHasEmailPassword] = useState(true)
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false)
  const [newAccountPassword, setNewAccountPassword] = useState('')
  const [confirmAccountPassword, setConfirmAccountPassword] = useState('')
  const [savingPassword, setSavingPassword] = useState(false)
  const [passwordError, setPasswordError] = useState<string | null>(null)

  useEffect(() => {
    async function loadProfile() {
      try {
        const supabase = createClient()
        const {
          data: { user },
        } = await supabase.auth.getUser()

        if (!user) {
          router.push('/login')
          return
        }

        setUserEmail(user.email || null)
        const providers: string[] = Array.isArray(user.app_metadata?.providers)
          ? user.app_metadata.providers
          : user.identities?.map((i: any) => i.provider) || []
        setHasEmailPassword(providers.includes('email'))

        // 1. Fetch Profile
        const { data: profile } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', user.id)
          .maybeSingle()

        const resolvedName =
          profile?.display_name ||
          user.user_metadata?.full_name ||
          user.user_metadata?.display_name ||
          'Believer'
        const resolvedChurch =
          profile?.church || user.user_metadata?.church || 'Local Assembly'
        const resolvedBio =
          profile?.bio || user.user_metadata?.bio || 'Seeking the Lord daily.'

        setDisplayName(resolvedName)
        setChurch(resolvedChurch)
        setBio(resolvedBio)
        setEditName(resolvedName)
        setEditChurch(resolvedChurch)
        setEditBio(resolvedBio)
        setAvatarUrl(profile?.avatar_url || user.user_metadata?.avatar_url || null)
        
        let validBuddyCode = profile?.buddy_code
        if (!validBuddyCode) {
          const generated = user.id.replace(/-/g, '').slice(0, 6).toUpperCase()
          validBuddyCode = generated
          supabase.from('profiles').update({ buddy_code: generated }).eq('id', user.id).then(() => {})
        }
        setBuddyCode(validBuddyCode)

        const prefs = (profile?.preferences as any) || user.user_metadata?.preferences || {}
        const pT = prefs.prayerTarget || prefs.targets?.prayer || 15
        const sT = prefs.studyTarget || prefs.wordTarget || prefs.targets?.study || 15
        setPrayerTarget(pT)
        setStudyTarget(sT)
        setTempPrayerTarget(pT)
        setTempStudyTarget(sT)
        setPrayerReminderTime(prefs.prayerReminderTime || '07:00')
        setStudyReminderTime(prefs.studyReminderTime || '21:00')
        setNotifDailyReminders(prefs.notifDailyReminders ?? true)
        setNotifBuddyNudges(prefs.notifBuddyNudges ?? true)
        setNotifBuddyClockins(prefs.notifBuddyClockins ?? true)
        setNotifBuddyLiveSessions(prefs.notifBuddyLiveSessions ?? true)
        setNotifBuddyScheduled(prefs.notifBuddyScheduled ?? true)
        setNotifSquareComments(prefs.notifSquareComments ?? true)
        setNotifIntercessions(prefs.notifIntercessions ?? true)
        setNotifStreakReminders(prefs.notifStreakReminders ?? true)
        setNotifGroupActivity(prefs.notifGroupActivity ?? true)
        setReviewDayOfWeek(prefs.reviewDayOfWeek || 'Sunday')
        setReviewReminderTime(prefs.reviewReminderTime || '18:00')
        setMonthReviewSchedule(prefs.monthReviewSchedule || 'last_day')
        setMonthReviewReminderTime(prefs.monthReviewReminderTime || '19:00')
        setPublicStreak(prefs.publicStreak ?? true)
        setPublicMilestones(prefs.publicMilestones ?? true)

        // 2. Calculate Verified Sessions & Streaks
        const { data: allSessions } = await supabase
          .from('sessions')
          .select('type, duration_seconds, target_duration_seconds, is_complete, started_at, created_at, shared_to_square')
          .eq('user_id', user.id)
          .order('started_at', { ascending: false })

        if (allSessions && allSessions.length > 0) {
          const verified = allSessions.filter(
            (s) =>
              s.is_complete ||
              (s.duration_seconds > 0 &&
                s.duration_seconds >= (s.target_duration_seconds || 0))
          )

          let totalPrayerSecs = 0
          let totalStudySecs = 0
          let publicCount = 0
          const uniqueDays = new Set<string>()

          allSessions.forEach((s) => {
            if (s.shared_to_square) publicCount++
          })

          verified.forEach((s) => {
            if (s.type === 'prayer') totalPrayerSecs += s.duration_seconds
            if (s.type === 'study' || s.type === 'word') totalStudySecs += s.duration_seconds
            const dateStr = new Date(s.started_at || s.created_at).toISOString().split('T')[0]
            uniqueDays.add(dateStr)
          })

          const pMins = Math.floor(totalPrayerSecs / 60)
          const sMins = Math.floor(totalStudySecs / 60)
          const realStreak = await calculateUserStreak(user.id, supabase)
          setStreakDays(realStreak)
          setSquareShareCount(publicCount)
          setMilestoneStats({
            completedSessions: verified.length,
            totalMinutes: pMins + sMins,
            currentStreakDays: realStreak,
            prayerMinutes: pMins,
            studyMinutes: sMins,
          })
        }

        // 3. Calculate Today's Logged Minutes
        const startOfToday = new Date()
        startOfToday.setHours(0, 0, 0, 0)

        const { data: todaySessions } = await supabase
          .from('sessions')
          .select('type, duration_seconds')
          .eq('user_id', user.id)
          .gte('started_at', startOfToday.toISOString())

        if (todaySessions) {
          let pToday = 0
          let sToday = 0
          todaySessions.forEach((s) => {
            if (s.type === 'prayer') pToday += s.duration_seconds
            if (s.type === 'study' || s.type === 'word') sToday += s.duration_seconds
          })
          setTodayPrayerMins(Math.floor(pToday / 60))
          setTodayStudyMins(Math.floor(sToday / 60))
        }

        // 4. Fetch Accountability Buddies & Incoming Requests
        const { data: buddiesData } = await supabase
          .from('buddies')
          .select('id, user_id, buddy_id, status, permissions')
          .or(`user_id.eq.${user.id},buddy_id.eq.${user.id}`)

        if (buddiesData) {
          const accepted = buddiesData.filter((b) => b.status === 'accepted')
          const pending = buddiesData.filter(
            (b) => b.status === 'pending' && b.buddy_id === user.id
          )

          const partnerIds = accepted.map((b) => (b.user_id === user.id ? b.buddy_id : b.user_id))
          const senderIds = pending.map((b) => b.user_id)
          const allProfileIds = Array.from(new Set([...partnerIds, ...senderIds]))

          if (allProfileIds.length > 0) {
            const { data: profiles } = await supabase
              .from('profiles')
              .select('id, display_name, church')
              .in('id', allProfileIds)

            const profileMap = (profiles || []).reduce((acc: any, p) => {
              acc[p.id] = p
              return acc
            }, {})

            setBuddies(
              accepted.map((b) => {
                const partnerId = b.user_id === user.id ? b.buddy_id : b.user_id
                const p = profileMap[partnerId] || {}
                const rawName = p.display_name || 'Faith Buddy'
                const perm = (b.permissions as any) || {}
                return {
                  id: partnerId,
                  connectionId: b.id,
                  name: rawName,
                  initial: rawName.charAt(0).toUpperCase(),
                  church: p.church || '',
                  permissions: {
                    canInviteToClockIn: perm.canInviteToClockIn ?? true,
                    sendNotificationOnStart: perm.sendNotificationOnStart ?? true,
                    canViewDetailedHistory: perm.canViewDetailedHistory ?? false,
                  },
                }
              })
            )

            setPendingRequests(
              pending.map((req) => {
                const p = profileMap[req.user_id] || {}
                const rawName = p.display_name || 'New Believer'
                return {
                  id: req.id,
                  senderId: req.user_id,
                  senderName: rawName,
                  senderInitial: rawName.charAt(0).toUpperCase(),
                }
              })
            )
          }
        }
      } catch (err) {
        console.error('Profile load error:', err)
      } finally {
        setLoading(false)
      }
    }

    loadProfile()
  }, [router])

  // Copy & Share Buddy Code
  const handleCopyCode = async () => {
    await shareOrCopyCode({
      code: buddyCode,
      title: 'Join me on FaithSync',
      text: `Let's sync our spiritual habits on FaithSync! Add my buddy code: ${buddyCode}`,
    })
    setCopiedCode(true)
    setTimeout(() => setCopiedCode(false), 2000)
  }

  // Upload Avatar
  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    try {
      setUploadingAvatar(true)
      const supabase = createClient()
      const {
        data: { user },
      } = await supabase.auth.getUser()

      if (!user) return

      const fileExt = file.name.split('.').pop()
      const filePath = `${user.id}-${Date.now()}.${fileExt}`

      const { error: uploadError } = await supabase.storage
        .from('avatars')
        .upload(filePath, file, { upsert: true })

      if (uploadError) throw uploadError

      const { data: publicUrlData } = supabase.storage.from('avatars').getPublicUrl(filePath)
      const newAvatarUrl = publicUrlData.publicUrl

      await supabase
        .from('profiles')
        .update({ avatar_url: newAvatarUrl, updated_at: new Date().toISOString() })
        .eq('id', user.id)

      setAvatarUrl(newAvatarUrl)
    } catch (err) {
      console.error('Avatar upload failed:', err)
    } finally {
      setUploadingAvatar(false)
    }
  }

  const [toastMessage, setToastMessage] = useState<string | null>(null)

  // Open Edit Modal with Pre-filled values
  const handleOpenEditModal = () => {
    setEditName(displayName)
    setEditChurch(church)
    setEditBio(bio)
    setIsEditProfileOpen(true)
  }

  // Save Identity Modal (Optimistic UI Update + Background Sync + Toast)
  const handleSaveIdentity = async (e: React.FormEvent) => {
    e.preventDefault()

    const prevName = displayName
    const prevChurch = church
    const prevBio = bio

    const newName = editName.trim() || 'Believer'
    const newChurch = editChurch.trim() || 'Local Assembly'
    const newBio = editBio.trim() || 'Seeking first the Kingdom.'

    // 1. Immediate Local Update & Modal Close (Optimistic UI)
    setDisplayName(newName)
    setChurch(newChurch)
    setBio(newBio)
    setIsEditProfileOpen(false)
    setToastMessage('Profile updated ✓')
    setTimeout(() => setToastMessage(null), 3000)

    // 2. Multi-tier Background Database Sync (Upsert + Auth User Metadata)
    try {
      const supabase = createClient()
      const {
        data: { user },
      } = await supabase.auth.getUser()

      if (!user) return

      // Update Auth User Metadata
      await supabase.auth.updateUser({
        data: {
          display_name: newName,
          full_name: newName,
          church: newChurch,
          bio: newBio,
        },
      })

      // Upsert into profiles table
      await (supabase.from('profiles') as any).upsert({
        id: user.id,
        display_name: newName,
        church: newChurch,
        bio: newBio,
        updated_at: new Date().toISOString(),
      })
    } catch (err: any) {
      console.error('Identity update error:', err)
    }
  }

  // Open Edit Targets Modal with Current Values
  const handleOpenEditTargets = () => {
    setTempPrayerTarget(prayerTarget || 15)
    setTempStudyTarget(studyTarget || 15)
    setIsEditTargetsOpen(true)
  }

  // Save Targets Modal (Optimistic UI + Cross-Screen Local Storage + Multi-tier DB Sync)
  const handleSaveTargets = async (e: React.FormEvent) => {
    e.preventDefault()

    const finalPrayer = Math.max(1, Math.min(tempPrayerTarget || 15, 720))
    const finalStudy = Math.max(1, Math.min(tempStudyTarget || 15, 720))

    const prevPrayer = prayerTarget
    const prevStudy = studyTarget

    // 1. Immediate optimistic UI update
    setPrayerTarget(finalPrayer)
    setStudyTarget(finalStudy)
    setIsEditTargetsOpen(false)
    setToastMessage('Goals & reminders updated ✓')
    setTimeout(() => setToastMessage(null), 3000)

    // Clear stale client caches across the entire app
    invalidateMemoryCache()

    // Cross-screen reactive storage
    try {
      if (typeof window !== 'undefined') {
        localStorage.setItem(
          'faithsync_user_targets',
          JSON.stringify({
            prayerTarget: finalPrayer,
            studyTarget: finalStudy,
            wordTarget: finalStudy,
            targets: {
              prayer: finalPrayer,
              study: finalStudy,
              word: finalStudy,
            },
            prayerReminderTime,
            studyReminderTime,
          })
        )
      }
    } catch (_) {}

    // 2. Multi-tier Background sync
    try {
      const supabase = createClient()
      const {
        data: { user },
      } = await supabase.auth.getUser()

      if (!user) return

      const { data: profile } = await supabase
        .from('profiles')
        .select('preferences')
        .eq('id', user.id)
        .single()

      const prevPrefs = (profile?.preferences as any) || {}
      const todayStr = getLocalDateKey()

      // Fetch user sessions to lock in any days whose targets were already met
      const { data: pastSessions } = await supabase
        .from('sessions')
        .select('type, duration_seconds, target_duration_seconds, is_complete, started_at, created_at')
        .eq('user_id', user.id)

      const completedDatesToLock: Record<string, { prayerTarget: number; studyTarget: number; isFixed?: boolean }> = {
        ...(prevPrefs.completed_dates || {}),
        ...(prevPrefs.completedDates || {}),
      }

      const dailyTargetsToLock: Record<string, { prayerTarget: number; studyTarget: number; isFixed?: boolean }> = {
        ...(prevPrefs.daily_targets || {}),
        ...(prevPrefs.dailyTargets || {}),
        ...completedDatesToLock,
      }

      let isTodayCompleted = false

      if (pastSessions && pastSessions.length > 0) {
        const dayMap: Record<string, { prayerSecs: number; studySecs: number; pTarget: number; sTarget: number }> = {}
        pastSessions.forEach((s) => {
          const dKey = getLocalDateKey(s.started_at || s.created_at)
          if (!dayMap[dKey]) dayMap[dKey] = { prayerSecs: 0, studySecs: 0, pTarget: 0, sTarget: 0 }
          if (s.type === 'prayer') {
            dayMap[dKey].prayerSecs += s.duration_seconds || 0
            if (s.target_duration_seconds) {
              dayMap[dKey].pTarget = Math.max(dayMap[dKey].pTarget, Math.round(s.target_duration_seconds / 60))
            }
          } else if (s.type === 'study' || s.type === 'word') {
            dayMap[dKey].studySecs += s.duration_seconds || 0
            if (s.target_duration_seconds) {
              dayMap[dKey].sTarget = Math.max(dayMap[dKey].sTarget, Math.round(s.target_duration_seconds / 60))
            }
          }
        })

        Object.entries(dayMap).forEach(([dKey, d]) => {
          const pMins = Math.floor(d.prayerSecs / 60)
          const sMins = Math.floor(d.studySecs / 60)
          const effPTarget = d.pTarget || prevPrayer
          const effSTarget = d.sTarget || prevStudy
          const isComplete = pMins >= effPTarget && sMins >= effSTarget

          if (isComplete) {
            completedDatesToLock[dKey] = {
              prayerTarget: effPTarget,
              studyTarget: effSTarget,
              isFixed: true,
            }
          }

          // Lock every past day into dailyTargetsToLock so it never changes
          if (dKey < todayStr) {
            dailyTargetsToLock[dKey] = {
              prayerTarget: effPTarget,
              studyTarget: effSTarget,
              isFixed: true,
            }
          } else if (dKey === todayStr && isComplete) {
            isTodayCompleted = true
            dailyTargetsToLock[todayStr] = {
              prayerTarget: effPTarget,
              studyTarget: effSTarget,
              isFixed: true,
            }
          }
        })
      }

      // If today was already completed under the previous target,
      // lock today at previous target and start new target tomorrow.
      let effectiveDate = todayStr
      if (isTodayCompleted) {
        const tomorrow = new Date()
        tomorrow.setDate(tomorrow.getDate() + 1)
        effectiveDate = getLocalDateKey(tomorrow)
      }

      const newPrefs = updateTargetHistory(
        {
          ...prevPrefs,
          prayerReminderTime,
          studyReminderTime,
        },
        finalPrayer,
        finalStudy,
        effectiveDate,
        completedDatesToLock,
        dailyTargetsToLock
      )

      await supabase
        .from('profiles')
        .update({
          preferences: newPrefs,
          updated_at: new Date().toISOString(),
        })
        .eq('id', user.id)

      await supabase.auth.updateUser({
        data: {
          prayerTarget: finalPrayer,
          studyTarget: finalStudy,
          wordTarget: finalStudy,
          targets: {
            prayer: finalPrayer,
            study: finalStudy,
            word: finalStudy,
          },
        },
      })

      // Invalidate memory caches so Devotion Ledger reflects the update immediately
      invalidateMemoryCache('history_summaries')
      invalidateMemoryCache('home_dashboard')
      invalidateMemoryCache('user_streak')
    } catch (err) {
      console.error('Targets update error:', err)
      // Rollback on error
      setPrayerTarget(prevPrayer)
      setStudyTarget(prevStudy)
    }
  }

  // Check Push Notification Permission on modal open
  useEffect(() => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      setPushPermissionStatus(Notification.permission)
    }
  }, [isNotificationsOpen])

  // 1-Tap Enable Web Push Notifications
  const handleEnablePush = async () => {
    setIsSubscribingPush(true)
    try {
      const res = await registerPushSubscription()
      if (typeof window !== 'undefined' && 'Notification' in window) {
        setPushPermissionStatus(Notification.permission)
      }
      if (res.success) {
        setToastMessage('Push notifications enabled ✓')
        setTimeout(() => setToastMessage(null), 3500)
      } else if (res.error) {
        setToastMessage(res.error)
        setTimeout(() => setToastMessage(null), 5000)
      }
    } catch (err: any) {
      console.error('Push enable error:', err)
      setToastMessage(err?.message || 'Failed to enable push notifications')
      setTimeout(() => setToastMessage(null), 4000)
    } finally {
      setIsSubscribingPush(false)
    }
  }

  // Save Notification Preferences
  const handleSaveNotifications = async () => {
    setIsNotificationsOpen(false)
    setToastMessage('Notification preferences saved ✓')
    setTimeout(() => setToastMessage(null), 3000)

    try {
      const supabase = createClient()
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (!user) return

      const { data: profile } = await supabase
        .from('profiles')
        .select('preferences')
        .eq('id', user.id)
        .single()

      const prevPrefs = (profile?.preferences as any) || {}
      const newPrefs = {
        ...prevPrefs,
        notifDailyReminders,
        notifBuddyNudges,
        notifBuddyClockins,
        notifBuddyLiveSessions,
        notifBuddyScheduled,
        notifSquareComments,
        notifIntercessions,
        notifStreakReminders,
        notifGroupActivity,
        reviewDayOfWeek,
        reviewReminderTime,
        monthReviewSchedule,
        monthReviewReminderTime,
      }

      await supabase
        .from('profiles')
        .update({
          preferences: newPrefs,
          updated_at: new Date().toISOString(),
        })
        .eq('id', user.id)

      if (typeof window !== 'undefined') {
        localStorage.setItem('faithsync_user_notif_prefs', JSON.stringify(newPrefs))
      }
    } catch (err) {
      console.error('Failed to save notification preferences:', err)
    }
  }

  // Save Privacy Preferences
  const handleSavePrivacy = async () => {
    setIsPrivacyOpen(false)
    try {
      const supabase = createClient()
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (!user) return

      const { data: profile } = await supabase
        .from('profiles')
        .select('preferences')
        .eq('id', user.id)
        .single()

      const prevPrefs = (profile?.preferences as any) || {}
      const newPrefs = {
        ...prevPrefs,
        publicStreak,
        publicMilestones,
      }

      await supabase
        .from('profiles')
        .update({
          preferences: newPrefs,
          updated_at: new Date().toISOString(),
        })
        .eq('id', user.id)

      if (typeof window !== 'undefined') {
        localStorage.setItem('faithsync_user_privacy_prefs', JSON.stringify(newPrefs))
      }
    } catch (err) {
      console.error('Failed to save privacy settings:', err)
    }
  }

  // Nudge Buddy Action with Ripple Wave
  const handleNudgeWithWave = async (e: React.MouseEvent, buddy: BuddyPartner) => {
    e.stopPropagation()
    setNudgedWaves((prev) => ({ ...prev, [buddy.id]: true }))

    try {
      await fetch('/api/buddy/nudge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          buddyId: buddy.id,
          connectionId: buddy.connectionId,
        }),
      })
    } catch {}

    setTimeout(() => {
      setNudgedWaves((prev) => ({ ...prev, [buddy.id]: false }))
    }, 2500)
  }

  // Toggle Buddy Permission
  const handleTogglePermission = async (
    buddy: BuddyPartner,
    field: keyof BuddyPartner['permissions']
  ) => {
    const updatedPerms = {
      ...buddy.permissions,
      [field]: !buddy.permissions[field],
    }

    setBuddies((prev) =>
      prev.map((b) => (b.id === buddy.id ? { ...b, permissions: updatedPerms } : b))
    )

    try {
      const supabase = createClient()
      await supabase
        .from('buddies')
        .update({
          permissions: updatedPerms,
          updated_at: new Date().toISOString(),
        })
        .eq('id', buddy.connectionId)
    } catch (err) {
      console.error('Failed to update permission:', err)
    }
  }

  // Set or Update Account Password (enables Email + Password login for Google-registered accounts too)
  const handleSaveAccountPassword = async (e: React.FormEvent) => {
    e.preventDefault()
    setPasswordError(null)

    if (newAccountPassword.length < 6) {
      setPasswordError('Password must be at least 6 characters.')
      return
    }
    if (newAccountPassword !== confirmAccountPassword) {
      setPasswordError('Passwords do not match.')
      return
    }

    setSavingPassword(true)
    try {
      const supabase = createClient()
      const { error } = await supabase.auth.updateUser({
        password: newAccountPassword,
      })
      if (error) throw error

      setHasEmailPassword(true)
      setNewAccountPassword('')
      setConfirmAccountPassword('')
      setIsPasswordModalOpen(false)
      setToastMessage('Password saved! You can now log in with Email & Password too ✓')
      setTimeout(() => setToastMessage(null), 4000)
    } catch (err: any) {
      setPasswordError(err?.message || 'Failed to update password. Please try again.')
    } finally {
      setSavingPassword(false)
    }
  }

  // Robust Sign Out Handler
  const handleSignOut = async () => {
    if (isSigningOut) return
    setIsSigningOut(true)
    try {
      const supabase = createClient()
      await supabase.auth.signOut()
    } catch (err) {
      console.error('Sign out error:', err)
    } finally {
      if (typeof window !== 'undefined') {
        try {
          localStorage.clear()
          sessionStorage.clear()
        } catch {}
        window.location.href = '/welcome'
      }
    }
  }

  // Progress percentages
  const prayerPercent = Math.min(100, Math.round((todayPrayerMins / (prayerTarget || 15)) * 100))
  const studyPercent = Math.min(100, Math.round((todayStudyMins / (studyTarget || 15)) * 100))
  const isPrayerDone = todayPrayerMins >= prayerTarget
  const isStudyDone = todayStudyMins >= studyTarget

  const earnedBadges = BADGE_PREVIEWS.filter((b) => b.unlockedWhen(milestoneStats))

  if (loading) {
    return (
      <div className="command-center-container px-4 sm:px-6 pt-16 flex flex-col items-center justify-center space-y-2 min-h-[60vh] text-text-secondary">
        <CircleNotch size={24} className="animate-spin text-[#FBBF24]" />
        <p className="text-xs font-bold">Loading profile...</p>
      </div>
    )
  }

  return (
    <div className="command-center-container px-4 sm:px-6 pt-3 pb-28 space-y-4">
      {/* 1. Header & Back Navigation */}
      <div className="flex items-center justify-between pb-2 border-b border-border">
        <button
          type="button"
          onClick={() => router.push('/')}
          className="p-2 rounded-xl text-text-secondary hover:text-text-primary hover:bg-subtle/50 transition-colors flex items-center gap-1.5 text-xs font-bold"
        >
          <CaretLeft size={18} />
          <span>Home</span>
        </button>

        <h1 className="text-sm font-extrabold text-text-primary tracking-tight">Profile</h1>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setIsNotificationsOpen(true)}
            className="p-2 rounded-xl text-text-secondary hover:text-[#FBBF24] hover:bg-subtle/50 transition-colors relative"
            title="Push Notifications & Preferences"
          >
            <Bell size={18} weight={pushPermissionStatus === 'granted' ? 'fill' : 'regular'} className={pushPermissionStatus === 'granted' ? 'text-emerald-500' : 'text-[#FBBF24]'} />
            {pushPermissionStatus !== 'granted' && (
              <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#FBBF24] animate-ping" />
            )}
          </button>

          <button
            type="button"
            onClick={handleOpenEditModal}
            className="p-2 rounded-xl text-[#FBBF24] hover:text-text-primary transition-colors"
            title="Edit Profile"
          >
            <PencilSimple size={18} />
          </button>
        </div>
      </div>

      {/* 1. Primary Identity Card */}
      <div className="faith-card p-5 space-y-4 relative bg-card border border-border">
        <div className="flex items-center gap-4">
          {/* Dynamic Avatar with Upload & Rim Badge */}
          <div
            className="relative group cursor-pointer shrink-0"
            onClick={() => fileInputRef.current?.click()}
            title="Click to upload profile photo"
          >
            <div className="w-20 h-20 rounded-full bg-neutral-100 dark:bg-neutral-800 text-text-primary flex items-center justify-center text-2xl font-black shadow-md overflow-hidden border-2 border-border dark:border-neutral-700 ring-2 ring-[#FBBF24]/35">
              {uploadingAvatar ? (
                <CircleNotch size={24} className="animate-spin text-[#FBBF24]" />
              ) : avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={avatarUrl} alt={displayName} className="w-full h-full object-cover" />
              ) : (
                <span>{displayName.charAt(0).toUpperCase()}</span>
              )}
            </div>

            {/* Small Gold Pencil Badge on Rim */}
            <div className="absolute bottom-0 right-0 p-1.5 bg-[#FBBF24] text-black rounded-full ring-2 ring-card shadow-sm flex items-center justify-center">
              <PencilSimple size={12} weight="bold" />
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleAvatarUpload}
            />
          </div>

          {/* Editable Metadata */}
          <div
            className="flex-1 space-y-1 min-w-0 cursor-pointer"
            onClick={handleOpenEditModal}
          >
            <div className="flex items-center gap-1.5">
              <h2 className="text-base font-black text-text-primary truncate">{displayName}</h2>
            </div>

            <div className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-subtle text-text-primary text-[10px] font-bold">
              <Church size={11} className="text-[#FBBF24]" />
              <span>{church}</span>
            </div>

            <p className="text-xs text-text-secondary italic leading-snug line-clamp-2 pt-0.5">
              &ldquo;{bio}&rdquo;
            </p>
          </div>
        </div>

        {/* Sync Code Badge (1-Tap Copy) */}
        <div
          onClick={handleCopyCode}
          className="p-3 rounded-2xl bg-[#FDF9F1] dark:bg-amber-950/30 border border-[#FBBF24]/40 dark:border-amber-500/30 flex items-center justify-between cursor-pointer hover:bg-[#FDF9F1] dark:bg-amber-950/30 transition-all group"
        >
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-text-secondary">
              Your Sync Code:
            </span>
            <span className="text-xs font-black font-mono tracking-widest text-text-primary bg-card px-2.5 py-0.5 rounded-md border border-border shadow-xs">
              {buddyCode}
            </span>
          </div>

          <div className="flex items-center gap-1 text-xs font-bold text-[#FBBF24]">
            {copiedCode ? (
              <>
                <Check size={14} weight="bold" />
                <span className="text-[11px] text-emerald-600">Copied! ✓</span>
              </>
            ) : (
              <>
                <Copy size={14} />
                <span className="text-[11px] group-hover:underline">Copy</span>
              </>
            )}
          </div>
        </div>

        {/* Shared Records Shortcut */}
        <Link href="/square" className="block pt-0.5">
          <div className="p-2.5 rounded-xl bg-surface border border-border flex items-center justify-between hover:border-[#FBBF24]/40 dark:border-amber-500/30 transition-colors">
            <div className="flex items-center gap-2 text-xs font-bold text-text-primary">
              <ShareNetwork size={15} className="text-[#FBBF24]" />
              <span>{squareShareCount} Public Square Post{squareShareCount === 1 ? '' : 's'}</span>
            </div>
            <span className="text-[10px] font-extrabold text-[#FBBF24] flex items-center gap-0.5">
              View Archive <CaretRight size={12} />
            </span>
          </div>
        </Link>
      </div>

      {/* Push Notifications Quick Action Bar */}
      <div
        onClick={() => setIsNotificationsOpen(true)}
        className="p-3.5 rounded-2xl bg-card border border-border hover:border-[#FBBF24]/50 transition-all flex items-center justify-between cursor-pointer shadow-xs group"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold shrink-0 ${
            pushPermissionStatus === 'granted'
              ? 'bg-emerald-500/15 text-emerald-500 border border-emerald-500/30'
              : 'bg-[#FDF9F1] dark:bg-amber-950/30 text-[#FBBF24] border border-[#FBBF24]/40'
          }`}>
            <Bell size={18} weight="fill" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-black text-text-primary">Push Notifications</span>
              <span className={`text-[9px] font-bold px-1.5 py-0.2 rounded-full uppercase tracking-wider ${
                pushPermissionStatus === 'granted'
                  ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400'
                  : 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
              }`}>
                {pushPermissionStatus === 'granted' ? 'Active ✓' : 'Tap to Enable'}
              </span>
            </div>
            <p className="text-[10px] text-text-secondary truncate">
              {pushPermissionStatus === 'granted'
                ? 'Devotion alarms, buddy alerts & live sync active'
                : 'Get notified when your buddy clocks in or sends prayer'}
            </p>
          </div>
        </div>

        <CaretRight size={16} className="text-text-secondary group-hover:translate-x-0.5 transition-transform shrink-0" />
      </div>

      {/* 2. The Progress Hub (Streaks & Accountability) */}
      <div className="grid grid-cols-2 gap-3">
        {/* The Streak Card */}
        <div className="faith-card p-4 flex flex-col justify-between space-y-2 bg-card border border-border">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-text-secondary">
              Streak
            </span>
            <Fire size={18} weight="fill" className="text-[#234537] dark:text-emerald-400" />
          </div>
          <div>
            <p className="text-xl font-black text-text-primary font-mono-tabular">{streakDays} Days</p>
            <p className="text-[10px] text-text-secondary">Consistency is key</p>
          </div>
        </div>

        {/* Records & Milestones Shortcut */}
        <Link href="/milestones" className="block">
          <div className="faith-card p-4 flex flex-col justify-between space-y-2 bg-card border border-border hover:border-[#FBBF24]/50 transition-colors h-full">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-text-secondary">
                Milestones
              </span>
              <Trophy size={18} className="text-[#FBBF24]" />
            </div>
            <div>
              <p className="text-xs font-black text-text-primary">Trophy Room</p>
              <p className="text-[10px] text-[#FBBF24] font-bold flex items-center gap-0.5 mt-0.5">
                View trophies <CaretRight size={12} />
              </p>
            </div>
          </div>
        </Link>
      </div>

      {/* Daily Accountability Card with Visual Progress Bars */}
      <div className="faith-card p-5 space-y-4 bg-card border border-border">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-xs font-black uppercase tracking-wider text-text-primary">
              Daily Accountability
            </h3>
            <p className="text-[10px] text-text-secondary">Today&apos;s goal progress</p>
          </div>

          <button
            type="button"
            onClick={handleOpenEditTargets}
            className="text-xs font-bold text-[#FBBF24] hover:underline cursor-pointer"
          >
            Edit Targets
          </button>
        </div>

        {/* Prayer Progress Bar */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="flex items-center gap-1.5 text-text-primary">
              <HandsPraying size={14} weight="fill" className="text-[#234537] dark:text-emerald-400" />
              <span>Prayer</span>
            </span>
            <span className="font-mono-tabular text-[11px] text-text-secondary">
              {todayPrayerMins} / {prayerTarget} min
            </span>
          </div>
          <div className="w-full bg-subtle h-2.5 rounded-full overflow-hidden">
            <div
              className="bg-[#234537] dark:bg-emerald-500 h-full rounded-full transition-all duration-700"
              style={{ width: `${prayerPercent}%` }}
            />
          </div>
        </div>

        {/* Study Progress Bar */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="flex items-center gap-1.5 text-text-primary">
              <BookOpen size={14} className="text-[#FBBF24]" />
              <span>Study</span>
            </span>
            <span className="font-mono-tabular text-[11px] text-text-secondary">
              {todayStudyMins} / {studyTarget} min
            </span>
          </div>
          <div className="w-full bg-subtle h-2.5 rounded-full overflow-hidden">
            <div
              className="bg-[#FBBF24] h-full rounded-full transition-all duration-700"
              style={{ width: `${studyPercent}%` }}
            />
          </div>
        </div>
      </div>

      {/* 3. Records & Milestones Preview */}
      <div className="faith-card p-5 space-y-3 bg-card border border-border">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Trophy size={16} className="text-[#FBBF24]" />
            <h3 className="text-xs font-black uppercase tracking-wider text-text-primary">
              Badges Preview
            </h3>
          </div>

          <Link href="/milestones" className="text-xs font-bold text-[#FBBF24] hover:underline">
            View All ({earnedBadges.length}/7)
          </Link>
        </div>

        {earnedBadges.length === 0 ? (
          /* Premium Dashed Empty State */
          <Link href="/clock-in" className="block">
            <div className="p-4 rounded-2xl border-2 border-dashed border-border bg-surface/50 hover:bg-[#FDF9F1] dark:bg-amber-950/30 hover:border-[#FBBF24]/40 dark:border-amber-500/30 transition-all text-center space-y-1.5 cursor-pointer">
              <div className="w-8 h-8 rounded-full bg-[#FDF9F1] dark:bg-amber-950/30 text-[#FBBF24] flex items-center justify-center mx-auto">
                <Sparkle size={16} weight="fill" />
              </div>
              <p className="text-xs font-bold text-text-primary">
                Complete your first session to unlock a badge
              </p>
              <p className="text-[10px] text-text-secondary">Tap to start clocking in →</p>
            </div>
          </Link>
        ) : (
          <div className="grid grid-cols-3 gap-2 pt-1">
            {earnedBadges.map((badge) => {
              const IconComp = badge.icon
              return (
                <div
                  key={badge.id}
                  className="p-3 rounded-xl bg-[#0E0E0E] dark:bg-white/90 text-white dark:text-[#0E0E0E] flex flex-col items-center text-center space-y-1 shadow-sm"
                >
                  <IconComp size={20} weight="fill" className="text-[#FBBF24]" />
                  <span className="text-[10px] font-black truncate max-w-full">{badge.title}</span>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* 4. Accountability Buddy Management */}
      <div className="faith-card p-5 space-y-4 bg-card border border-border">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users size={18} className="text-[#FBBF24]" />
            <h3 className="text-xs font-black uppercase tracking-wider text-text-primary">
              Accountability Roster
            </h3>
          </div>
          <Link href="/find-buddy" className="text-xs font-bold text-[#FBBF24] hover:underline">
            + Add Buddy
          </Link>
        </div>

        {/* Incoming Requests */}
        {pendingRequests.map((req) => (
          <div
            key={req.id}
            className="p-3 rounded-2xl bg-[#FDF9F1] dark:bg-amber-950/30 border border-[#FBBF24]/35 flex items-center justify-between gap-3 animate-in fade-in"
          >
            <Link
              href={`/profile/${req.senderId}`}
              className="flex items-center gap-2.5 min-w-0 flex-1 group hover:opacity-85 transition-all"
            >
              <div className="w-8 h-8 rounded-full bg-[#FBBF24] text-[#1A1610] font-black text-xs flex items-center justify-center shrink-0">
                {req.senderInitial}
              </div>
              <div className="min-w-0 flex-1 truncate">
                <p className="text-xs font-bold text-text-primary group-hover:text-[#FBBF24] transition-colors truncate">
                  {req.senderName} <span className="text-[10px] font-normal text-text-secondary underline ml-1">Preview</span>
                </p>
                <p className="text-[10px] text-text-secondary">Sent buddy request</p>
              </div>
            </Link>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={async () => {
                  const supabase = createClient()
                  await supabase.from('buddies').update({ status: 'accepted' }).eq('id', req.id)
                  setPendingRequests((prev) => prev.filter((r) => r.id !== req.id))
                }}
                className="px-3 py-1.5 bg-[#0E0E0E] dark:bg-white/90 text-white dark:text-[#0E0E0E] rounded-xl text-xs font-bold hover:bg-[#262626] dark:hover:bg-white/80"
              >
                Approve
              </button>
              <button
                type="button"
                onClick={async () => {
                  const supabase = createClient()
                  await supabase.from('buddies').delete().eq('id', req.id)
                  setPendingRequests((prev) => prev.filter((r) => r.id !== req.id))
                }}
                className="px-2.5 py-1.5 bg-card border border-border text-text-secondary rounded-xl text-xs font-bold hover:text-[#EA2C26] dark:text-red-400"
              >
                Ignore
              </button>
            </div>
          </div>
        ))}

        {/* Active Buddy List with Accordion Permissions */}
        {buddies.length === 0 && pendingRequests.length === 0 ? (
          <div className="p-4 text-center bg-surface rounded-2xl border border-border space-y-1">
            <p className="text-xs font-semibold text-text-primary">No accountability buddies connected</p>
            <p className="text-[10px] text-text-secondary">
              Share your Buddy Code ({buddyCode}) to walk together.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {buddies.map((buddy) => {
              const isExpanded = expandedBuddyId === buddy.id
              const isWaving = nudgedWaves[buddy.id]

              return (
                <div
                  key={buddy.id}
                  className="rounded-2xl bg-surface border border-border overflow-hidden transition-all"
                >
                  <div
                    onClick={() => setExpandedBuddyId(isExpanded ? null : buddy.id)}
                    className="p-3.5 flex items-center justify-between cursor-pointer hover:bg-subtle"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-full bg-[#0E0E0E] dark:bg-white/90 text-white dark:text-[#0E0E0E] font-bold text-xs flex items-center justify-center">
                        {buddy.initial}
                      </div>
                      <div>
                        <p className="text-xs font-bold text-text-primary">{buddy.name}</p>
                        <p className="text-[10px] text-text-secondary">{buddy.church}</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={(e) => handleNudgeWithWave(e, buddy)}
                        className={`relative px-3 py-1 rounded-xl text-xs font-bold transition-all overflow-hidden flex items-center gap-1 ${
                          isWaving
                            ? 'bg-[#EA2C26] text-white'
                            : 'bg-card border border-border text-text-primary hover:border-[#FBBF24]'
                        }`}
                      >
                        {isWaving && (
                          <span className="absolute inset-0 bg-gradient-to-r from-red-600 to-rose-400 opacity-80 animate-ping" />
                        )}
                        <span className="relative z-10 flex items-center gap-1">
                          {isWaving ? (
                            'Sent! ✓'
                          ) : (
                            <>
                              <HandWaving size={13} weight="fill" className="text-[#FBBF24]" />
                              <span>Nudge</span>
                            </>
                          )}
                        </span>
                      </button>

                      <CaretDown
                        size={16}
                        className={`text-text-secondary transition-transform ${
                          isExpanded ? 'rotate-180' : ''
                        }`}
                      />
                    </div>
                  </div>

                  {/* Accordion Permissions */}
                  {isExpanded && (
                    <div className="p-3.5 bg-card border-t border-border space-y-2.5 animate-in slide-in-from-top-2 duration-200">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-text-secondary block">
                        Buddy Permissions & Sharing
                      </span>

                      <div className="flex items-center justify-between text-xs text-text-primary">
                        <span>Clock-in Together (allow session invites)</span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={buddy.permissions.canInviteToClockIn}
                          onClick={() => handleTogglePermission(buddy, 'canInviteToClockIn')}
                          className={`w-9 h-5 flex items-center rounded-full p-0.5 transition-colors duration-200 ease-in-out cursor-pointer ${
                            buddy.permissions.canInviteToClockIn ? 'bg-[#0E0E0E]' : 'bg-[#E5E7EB]'
                          }`}
                        >
                          <div
                            className={`bg-card w-4 h-4 rounded-full shadow-xs transform transition-transform duration-200 ease-in-out ${
                              buddy.permissions.canInviteToClockIn ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>

                      <div className="flex items-center justify-between text-xs text-text-primary">
                        <span>Notify on Clock-in (send push alert)</span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={buddy.permissions.sendNotificationOnStart}
                          onClick={() => handleTogglePermission(buddy, 'sendNotificationOnStart')}
                          className={`w-9 h-5 flex items-center rounded-full p-0.5 transition-colors duration-200 ease-in-out cursor-pointer ${
                            buddy.permissions.sendNotificationOnStart ? 'bg-[#0E0E0E]' : 'bg-[#E5E7EB]'
                          }`}
                        >
                          <div
                            className={`bg-card w-4 h-4 rounded-full shadow-xs transform transition-transform duration-200 ease-in-out ${
                              buddy.permissions.sendNotificationOnStart ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>

                      <div className="flex items-center justify-between text-xs text-text-primary">
                        <span>Share History (allow viewing full session log)</span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={buddy.permissions.canViewDetailedHistory}
                          onClick={() => handleTogglePermission(buddy, 'canViewDetailedHistory')}
                          className={`w-9 h-5 flex items-center rounded-full p-0.5 transition-colors duration-200 ease-in-out cursor-pointer ${
                            buddy.permissions.canViewDetailedHistory ? 'bg-[#0E0E0E]' : 'bg-[#E5E7EB]'
                          }`}
                        >
                          <div
                            className={`bg-card w-4 h-4 rounded-full shadow-xs transform transition-transform duration-200 ease-in-out ${
                              buddy.permissions.canViewDetailedHistory ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}

        {/* Find Buddy Shortcut Button */}
        <Link href="/find-buddy" className="block pt-1">
          <button
            type="button"
            className="w-full py-3 rounded-2xl border-2 border-dashed border-border hover:border-[#FBBF24] bg-card text-text-primary text-xs font-bold flex items-center justify-center gap-1.5 transition-all"
          >
            <UserPlus size={16} className="text-[#FBBF24]" />
            <span>Find & Add More Buddies</span>
          </button>
        </Link>
      </div>

      {/* 5. Reflection & Review Card */}
      <div className="faith-card p-5 space-y-3 bg-card border border-border">
        <div className="flex items-center gap-2">
          <CalendarCheck size={18} className="text-[#FBBF24]" />
          <h3 className="text-xs font-black uppercase tracking-wider text-text-primary">
            Reflection & Review
          </h3>
        </div>

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <Link href="/review-digest" className="block">
            <div className="p-3.5 rounded-2xl bg-surface border border-border hover:border-[#FBBF24]/40 dark:border-amber-500/30 transition-colors h-full space-y-1">
              <span className="text-xs font-black text-text-primary block">Weekly Review</span>
              <p className="text-[10px] text-text-secondary leading-snug">
                Growth is often clearer in reflection.
              </p>
            </div>
          </Link>

          <Link href="/monthly-reflection" className="block">
            <div className="p-3.5 rounded-2xl bg-surface border border-border hover:border-[#FBBF24]/40 dark:border-amber-500/30 transition-colors h-full space-y-1">
              <span className="text-xs font-black text-text-primary block">Monthly Reflection</span>
              <p className="text-[10px] text-text-secondary leading-snug">
                Holistic spiritual journaling and milestones.
              </p>
            </div>
          </Link>
        </div>
      </div>

      {/* Super Admin Command Center Access */}
      {isSuperAdmin(userEmail) && (
        <Link href="/admin" className="block">
          <div className="p-4 rounded-2xl bg-gradient-to-r from-amber-500/10 via-[#FBBF24]/15 to-amber-500/10 border-2 border-[#FBBF24]/40 hover:border-[#FBBF24] transition-all flex items-center justify-between shadow-md group cursor-pointer">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-[#FBBF24] text-[#1A1610] flex items-center justify-center font-bold shadow-sm">
                <ShieldCheck size={20} weight="fill" />
              </div>
              <div>
                <p className="text-xs font-black text-text-primary flex items-center gap-1.5">
                  <span>Super Admin Command Center</span>
                  <span className="px-1.5 py-0.5 rounded bg-[#FBBF24] text-[#1A1610] text-[9px] font-black uppercase tracking-wider">Root</span>
                </p>
                <p className="text-[10px] text-text-secondary">Platform vitals, square moderation, user streaks & broadcasts</p>
              </div>
            </div>
            <CaretRight size={18} className="text-[#FBBF24] group-hover:translate-x-0.5 transition-transform" />
          </div>
        </Link>
      )}

      {/* 6. App Settings & Preferences */}
      <div className="faith-card divide-y divide-border-light overflow-hidden bg-card border border-border">
        <div
          onClick={() => setIsNotificationsOpen(true)}
          className="p-4 flex items-center justify-between cursor-pointer hover:bg-surface transition-colors"
        >
          <div className="flex items-center gap-3">
            <Bell size={16} className="text-text-secondary" />
            <span className="text-xs font-bold text-text-primary">Push Notifications & Reviews</span>
          </div>
          <CaretRight size={16} className="text-text-secondary" />
        </div>

        <div className="p-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <PaintBrush size={16} className="text-text-secondary" />
            <span className="text-xs font-bold text-text-primary">Appearance</span>
          </div>
          <ThemeToggle />
        </div>

        <div
          onClick={() => {
            setPasswordError(null)
            setNewAccountPassword('')
            setConfirmAccountPassword('')
            setIsPasswordModalOpen(true)
          }}
          className="p-4 flex items-center justify-between cursor-pointer hover:bg-surface transition-colors"
        >
          <div className="flex items-center gap-3">
            <Lock size={16} className="text-text-secondary" />
            <div>
              <span className="text-xs font-bold text-text-primary block">Email & Password Login</span>
              <span className="text-[10px] text-text-secondary">
                {hasEmailPassword
                  ? 'Change your account password'
                  : 'Add a password so you can log in without Google'}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {!hasEmailPassword && (
              <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-[#FBBF24]/40 text-[9px] font-black uppercase">
                Set Password
              </span>
            )}
            <CaretRight size={16} className="text-text-secondary" />
          </div>
        </div>

        <div
          onClick={() => setIsPrivacyOpen(true)}
          className="p-4 flex items-center justify-between cursor-pointer hover:bg-surface transition-colors"
        >
          <div className="flex items-center gap-3">
            <Shield size={16} className="text-text-secondary" />
            <span className="text-xs font-bold text-text-primary">Privacy & Public Sharing</span>
          </div>
          <CaretRight size={16} className="text-text-secondary" />
        </div>

        {/* Distinct Red-Tinted Log Out Button */}
        <button
          type="button"
          onClick={handleSignOut}
          disabled={isSigningOut}
          className="w-full p-4 flex items-center justify-between cursor-pointer bg-rose-50 dark:bg-red-950/30/50 dark:bg-red-950/30 hover:bg-rose-100/70 dark:hover:bg-red-950/40 active:scale-[0.99] transition-all group text-left disabled:opacity-60"
        >
          <div className="flex items-center gap-3 text-[#EA2C26] dark:text-red-400">
            {isSigningOut ? (
              <CircleNotch size={16} className="animate-spin" />
            ) : (
              <SignOut size={16} />
            )}
            <span className="text-xs font-black">
              {isSigningOut ? 'Logging Out...' : 'Log Out'}
            </span>
          </div>
          <CaretRight size={16} className="text-[#EA2C26] dark:text-red-400" />
        </button>
      </div>

      {/* ========================================================================= */}
      {/* TOAST NOTIFICATION                                                        */}
      {/* ========================================================================= */}
      {toastMessage && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-60 px-4 py-2.5 rounded-2xl bg-[#0E0E0E] dark:bg-white/90 text-white dark:text-[#0E0E0E] border border-emerald-500 shadow-2xl flex items-center gap-2 text-xs font-black animate-in slide-in-from-top duration-300">
          <Check size={16} weight="bold" className="text-emerald-400" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODALS                                                                    */}
      {/* ========================================================================= */}

      {/* Edit Profile Modal */}
      {isEditProfileOpen && (
        <div role="dialog" aria-modal="true" data-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xl p-4">
          <div className="w-full max-w-sm bg-surface border border-border rounded-3xl p-5 space-y-4 shadow-2xl animate-in zoom-in-95">
            <div className="flex items-center justify-between pb-1 border-b border-border">
              <h3 className="text-sm font-bold text-text-primary">Edit Profile Identity</h3>
              <button onClick={() => setIsEditProfileOpen(false)} className="text-text-secondary">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveIdentity} className="space-y-3.5">
              {/* Display Name Input Wrap */}
              <div className="space-y-1">
                <label className="text-[12px] font-medium text-text-secondary block">Display Name</label>
                <div className="p-3 rounded-2xl bg-surface/70 dark:bg-neutral-900/70 border border-border/80 dark:border-white/15 flex items-center gap-3 shadow-xs focus-within:border-border focus-within:ring-2 focus-within:ring-black/5 dark:focus-within:ring-white/10 transition-all">
                  <User size={18} className="text-text-muted/70 shrink-0" />
                  <input
                    type="text"
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    placeholder="Your Name"
                    className="bg-transparent border-none outline-none text-[13.5px] text-text-primary w-full font-normal placeholder:text-text-muted/60 placeholder:font-normal"
                  />
                </div>
              </div>

              {/* Local Assembly (Church) Input Wrap */}
              <div className="space-y-1">
                <label className="text-[12px] font-medium text-text-secondary block">Local Assembly (Church)</label>
                <div className="p-3 rounded-2xl bg-surface/70 dark:bg-neutral-900/70 border border-border/80 dark:border-white/15 flex items-center gap-3 shadow-xs focus-within:border-border focus-within:ring-2 focus-within:ring-black/5 dark:focus-within:ring-white/10 transition-all">
                  <Church size={18} className="text-text-muted/70 shrink-0" />
                  <input
                    type="text"
                    value={editChurch}
                    onChange={(e) => setEditChurch(e.target.value)}
                    placeholder="e.g. Grace Assembly"
                    className="bg-transparent border-none outline-none text-[13.5px] text-text-primary w-full font-normal placeholder:text-text-muted/60 placeholder:font-normal"
                  />
                </div>
              </div>

              {/* Short Bio Input Wrap */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-[12px] font-medium text-text-secondary">Short Bio / Life Verse</label>
                  <span className="text-[10px] text-text-muted font-mono-tabular">{editBio.length}/150</span>
                </div>
                <div className="p-3 rounded-2xl bg-surface/70 dark:bg-neutral-900/70 border border-border/80 dark:border-white/15 flex items-start gap-3 shadow-xs focus-within:border-border focus-within:ring-2 focus-within:ring-black/5 dark:focus-within:ring-white/10 transition-all">
                  <Quotes size={18} className="text-text-muted/70 shrink-0 mt-0.5" />
                  <textarea
                    rows={2}
                    maxLength={150}
                    value={editBio}
                    onChange={(e) => setEditBio(e.target.value)}
                    placeholder="Standing firm in faith..."
                    className="bg-transparent border-none outline-none text-[13.5px] text-text-primary w-full font-normal placeholder:text-text-muted/60 placeholder:font-normal resize-none leading-relaxed"
                  />
                </div>
              </div>

              {/* Large Gold Save Changes Button */}
              <button
                type="submit"
                className="w-full bg-[#FBBF24] text-text-primary py-3.5 rounded-2xl font-black text-xs shadow-md hover:bg-[#F59E0B] active:scale-95 transition-all"
              >
                Save Changes
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Set / Update Account Password Modal */}
      {isPasswordModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          data-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in"
        >
          <div className="w-full max-w-sm bg-surface border border-border rounded-3xl p-5 space-y-4 shadow-2xl animate-in zoom-in-95">
            <div className="flex items-center justify-between pb-2 border-b border-border">
              <div>
                <h3 className="text-sm font-black text-text-primary">
                  {hasEmailPassword ? 'Update Account Password' : 'Enable Email & Password Login'}
                </h3>
                <p className="text-[10px] text-text-secondary">
                  {userEmail ? `For ${userEmail}` : 'Sign in anytime with email & password or Google'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsPasswordModalOpen(false)}
                className="p-1.5 rounded-xl text-text-secondary hover:text-text-primary hover:bg-card cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {passwordError && (
              <div className="p-3 rounded-2xl bg-rose-50 dark:bg-red-950/30 border border-rose-200 dark:border-rose-900/40 text-rose-700 dark:text-rose-400 text-xs font-bold">
                {passwordError}
              </div>
            )}

            <form onSubmit={handleSaveAccountPassword} className="space-y-3">
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-text-secondary block">New Password</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newAccountPassword}
                  onChange={(e) => setNewAccountPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  autoComplete="new-password"
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-card border border-border text-xs text-text-primary focus:outline-none focus:border-[#FBBF24]"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-text-secondary block">Confirm Password</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmAccountPassword}
                  onChange={(e) => setConfirmAccountPassword(e.target.value)}
                  placeholder="Re-enter your password"
                  autoComplete="new-password"
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-card border border-border text-xs text-text-primary focus:outline-none focus:border-[#FBBF24]"
                />
              </div>

              <button
                type="submit"
                disabled={savingPassword}
                className="w-full py-3.5 rounded-2xl bg-[#FBBF24] hover:bg-[#F59E0B] text-[#1A1610] font-black text-xs shadow-md active:scale-95 transition-all cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2"
              >
                {savingPassword ? (
                  <>
                    <CircleNotch size={16} className="animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <span>{hasEmailPassword ? 'Update Password' : 'Save Password for Email Login'}</span>
                )}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Edit Targets Modal */}
      {isEditTargetsOpen && (
        <div role="dialog" aria-modal="true" data-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in">
          <div className="w-full max-w-md bg-surface border border-border rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xl animate-in zoom-in-95 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-2 border-b border-border">
              <div>
                <h3 className="text-sm font-bold text-text-primary">Edit Daily Goals & Reminders</h3>
                <p className="text-[10px] text-text-secondary">Customize your daily prayer and study targets</p>
              </div>
              <button
                type="button"
                onClick={() => setIsEditTargetsOpen(false)}
                className="p-1 rounded-xl text-text-secondary hover:text-text-primary hover:bg-card transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveTargets} className="space-y-5">
              {/* 1. Prayer Goal Section */}
              <div className="p-3.5 rounded-2xl bg-card border border-border space-y-3 shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-text-primary flex items-center gap-1.5">
                    <HandsPraying size={16} weight="fill" className="text-[#234537] dark:text-emerald-400" />
                    <span>Daily Prayer Goal</span>
                  </span>

                  {/* Direct Number Input */}
                  <div className="flex items-center gap-1.5 bg-surface px-2.5 py-1 rounded-xl border border-border">
                    <input
                      type="number"
                      min={1}
                      max={720}
                      value={tempPrayerTarget}
                      onChange={(e) =>
                        setTempPrayerTarget(Math.max(1, Math.min(720, parseInt(e.target.value) || 1)))
                      }
                      className="w-12 bg-transparent text-xs font-black font-mono-tabular text-right text-text-primary outline-none"
                    />
                    <span className="text-[11px] font-bold text-text-secondary">min</span>
                  </div>
                </div>

                {/* Preset Chips */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {[10, 15, 30, 45, 60, 90].map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => setTempPrayerTarget(mins)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all active:scale-95 ${
                        tempPrayerTarget === mins
                          ? 'bg-[#234537] dark:bg-emerald-600 text-white shadow-xs'
                          : 'bg-card-hover border border-border text-text-secondary hover:border-[#234537] dark:hover:border-emerald-500'
                      }`}
                    >
                      {mins}m
                    </button>
                  ))}
                </div>

                {/* Synchronized Range Slider */}
                <input
                  type="range"
                  min={5}
                  max={120}
                  step={5}
                  value={tempPrayerTarget}
                  onChange={(e) => setTempPrayerTarget(Number(e.target.value))}
                  className="w-full accent-[#234537] dark:accent-emerald-400 bg-subtle h-2 rounded-lg cursor-pointer"
                />

                {/* Reminder Time Picker */}
                <div className="flex items-center justify-between pt-1 border-t border-border-light">
                  <label className="text-[11px] font-bold text-text-secondary">Daily Reminder:</label>
                  <input
                    type="time"
                    value={prayerReminderTime}
                    onChange={(e) => setPrayerReminderTime(e.target.value)}
                    className="px-2.5 py-1 bg-surface border border-border rounded-xl text-xs font-mono font-bold text-text-primary min-w-0 max-w-[135px] text-center focus:outline-none focus:border-[#234537] dark:focus:border-emerald-400"
                  />
                </div>
              </div>

              {/* 2. Scripture Study Goal Section */}
              <div className="p-3.5 rounded-2xl bg-card border border-border space-y-3 shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-text-primary flex items-center gap-1.5">
                    <BookOpen size={16} className="text-[#FBBF24]" weight="fill" />
                    <span>Daily Study Goal</span>
                  </span>

                  {/* Direct Number Input */}
                  <div className="flex items-center gap-1.5 bg-surface px-2.5 py-1 rounded-xl border border-border">
                    <input
                      type="number"
                      min={1}
                      max={720}
                      value={tempStudyTarget}
                      onChange={(e) =>
                        setTempStudyTarget(Math.max(1, Math.min(720, parseInt(e.target.value) || 1)))
                      }
                      className="w-12 bg-transparent text-xs font-black font-mono-tabular text-right text-text-primary outline-none"
                    />
                    <span className="text-[11px] font-bold text-text-secondary">min</span>
                  </div>
                </div>

                {/* Preset Chips */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {[10, 15, 30, 45, 60, 90].map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => setTempStudyTarget(mins)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all active:scale-95 ${
                        tempStudyTarget === mins
                          ? 'bg-[#0E0E0E] dark:bg-[#FBBF24] text-white dark:text-[#1A1610] shadow-xs'
                          : 'bg-card-hover border border-border text-text-secondary hover:border-[#FBBF24]'
                      }`}
                    >
                      {mins}m
                    </button>
                  ))}
                </div>

                {/* Synchronized Range Slider */}
                <input
                  type="range"
                  min={5}
                  max={120}
                  step={5}
                  value={tempStudyTarget}
                  onChange={(e) => setTempStudyTarget(Number(e.target.value))}
                  className="w-full accent-[#FBBF24] bg-subtle h-2 rounded-lg cursor-pointer"
                />

                {/* Reminder Time Picker */}
                <div className="flex items-center justify-between pt-1 border-t border-border-light">
                  <label className="text-[11px] font-bold text-text-secondary">Daily Reminder:</label>
                  <input
                    type="time"
                    value={studyReminderTime}
                    onChange={(e) => setStudyReminderTime(e.target.value)}
                    className="px-2.5 py-1 bg-surface border border-border rounded-xl text-xs font-mono font-bold text-text-primary min-w-0 max-w-[135px] text-center focus:outline-none focus:border-[#FBBF24]"
                  />
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setIsEditTargetsOpen(false)}
                  className="w-1/3 py-3 px-4 rounded-2xl bg-card border border-border text-xs font-bold text-text-secondary hover:text-text-primary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 bg-[#0E0E0E] dark:bg-white/90 text-white dark:text-[#0E0E0E] py-3 px-4 rounded-2xl font-bold text-xs shadow-md hover:bg-[#262626] dark:hover:bg-white/80 transition-all flex items-center justify-center gap-1.5 active:scale-95"
                >
                  <Check size={16} weight="bold" className="text-[#FBBF24]" />
                  <span>Save Daily Targets</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Notifications Modal */}
      {isNotificationsOpen && (
        <div role="dialog" aria-modal="true" data-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-surface border border-border rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xl animate-in zoom-in-95 no-scrollbar">
            <div className="flex items-center justify-between pb-2 border-b border-border">
              <div className="flex items-center gap-2">
                <Bell size={18} weight="fill" className="text-[#FBBF24]" />
                <h3 className="text-sm font-bold text-text-primary">Notification Preferences</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsNotificationsOpen(false)}
                className="text-text-secondary hover:text-text-primary p-1 rounded-xl cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Device Push Permission Status Banner */}
            <div className="p-3.5 rounded-2xl bg-card border border-border space-y-2.5 shadow-2xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className={`w-2.5 h-2.5 rounded-full ${pushPermissionStatus === 'granted' ? 'bg-emerald-500 animate-pulse' : pushPermissionStatus === 'denied' ? 'bg-rose-500' : 'bg-amber-500'}`} />
                  <span className="text-xs font-bold text-text-primary">
                    {pushPermissionStatus === 'granted'
                      ? 'Device Push Active'
                      : pushPermissionStatus === 'denied'
                      ? 'Push Blocked by Browser'
                      : 'Push Not Enabled'}
                  </span>
                </div>
                {pushPermissionStatus !== 'granted' && (
                  <button
                    type="button"
                    disabled={isSubscribingPush}
                    onClick={handleEnablePush}
                    className="px-3 py-1.5 rounded-xl bg-[#0E0E0E] dark:bg-white/90 text-white dark:text-[#0E0E0E] text-[11px] font-bold shadow-xs hover:bg-[#262626] active:scale-95 transition-all cursor-pointer disabled:opacity-50"
                  >
                    {isSubscribingPush ? 'Enabling...' : 'Enable Push'}
                  </button>
                )}
              </div>
              <p className="text-[11px] text-text-secondary leading-relaxed">
                {pushPermissionStatus === 'granted'
                  ? 'Your device is configured to receive instant devotion alarms, buddy alerts, and prayer requests.'
                  : 'Enable device push to receive alarms when off-app and get alerted when your buddy joins the altar.'}
              </p>
            </div>

            {/* Notification Sections */}
            <div className="space-y-4 text-xs">
              {/* Domain 1: Accountability & Live Sync */}
              <div className="space-y-2.5 pt-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-text-secondary flex items-center gap-1">
                  <Fire size={12} weight="fill" className="text-[#EA2C26]" />
                  <span>Accountability & Live Sync</span>
                </span>

                <div className="space-y-2 bg-card p-3 rounded-2xl border border-border">
                  {/* Buddy Live Altar Started */}
                  <div className="flex items-center justify-between py-1">
                    <div>
                      <span className="font-bold text-text-primary block">Live Altar Started</span>
                      <span className="text-[10px] text-text-secondary">Alert when buddy taps in for a live prayer/study</span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={notifBuddyLiveSessions}
                      onClick={() => setNotifBuddyLiveSessions(!notifBuddyLiveSessions)}
                      className={`w-11 h-6 flex items-center rounded-full p-1 transition-colors duration-200 ease-in-out cursor-pointer shrink-0 ${
                        notifBuddyLiveSessions ? 'bg-[#0E0E0E] dark:bg-[#234537]' : 'bg-[#E5E7EB] dark:bg-neutral-800'
                      }`}
                    >
                      <div
                        className={`bg-card w-4 h-4 rounded-full shadow-md transform transition-transform duration-200 ease-in-out ${
                          notifBuddyLiveSessions ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  {/* Notify on Buddy Devotion Completed */}
                  <div className="flex items-center justify-between py-1 border-t border-border-light">
                    <div>
                      <span className="font-bold text-text-primary block">Devotion Completed</span>
                      <span className="text-[10px] text-text-secondary">Celebratory alert when buddy hits their goal</span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={notifBuddyClockins}
                      onClick={() => setNotifBuddyClockins(!notifBuddyClockins)}
                      className={`w-11 h-6 flex items-center rounded-full p-1 transition-colors duration-200 ease-in-out cursor-pointer shrink-0 ${
                        notifBuddyClockins ? 'bg-[#0E0E0E] dark:bg-[#234537]' : 'bg-[#E5E7EB] dark:bg-neutral-800'
                      }`}
                    >
                      <div
                        className={`bg-card w-4 h-4 rounded-full shadow-md transform transition-transform duration-200 ease-in-out ${
                          notifBuddyClockins ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  {/* Buddy Nudges */}
                  <div className="flex items-center justify-between py-1 border-t border-border-light">
                    <div>
                      <span className="font-bold text-text-primary block">Buddy Encouragement Nudges</span>
                      <span className="text-[10px] text-text-secondary">Alerts when your partner nudges you to show up</span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={notifBuddyNudges}
                      onClick={() => setNotifBuddyNudges(!notifBuddyNudges)}
                      className={`w-11 h-6 flex items-center rounded-full p-1 transition-colors duration-200 ease-in-out cursor-pointer shrink-0 ${
                        notifBuddyNudges ? 'bg-[#0E0E0E] dark:bg-[#234537]' : 'bg-[#E5E7EB] dark:bg-neutral-800'
                      }`}
                    >
                      <div
                        className={`bg-card w-4 h-4 rounded-full shadow-md transform transition-transform duration-200 ease-in-out ${
                          notifBuddyNudges ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </div>

              {/* Domain 2: Community Square & 3-Day Intercession */}
              <div className="space-y-2.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-text-secondary flex items-center gap-1">
                  <ChatCircle size={12} weight="bold" className="text-sky-500" />
                  <span>Community Square & Intercession</span>
                </span>

                <div className="space-y-2 bg-card p-3 rounded-2xl border border-border">
                  {/* Square Comments */}
                  <div className="flex items-center justify-between py-1">
                    <div>
                      <span className="font-bold text-text-primary block">Reflection Comments</span>
                      <span className="text-[10px] text-text-secondary">Alert when someone encourages or comments on your post</span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={notifSquareComments}
                      onClick={() => setNotifSquareComments(!notifSquareComments)}
                      className={`w-11 h-6 flex items-center rounded-full p-1 transition-colors duration-200 ease-in-out cursor-pointer shrink-0 ${
                        notifSquareComments ? 'bg-[#0E0E0E] dark:bg-[#234537]' : 'bg-[#E5E7EB] dark:bg-neutral-800'
                      }`}
                    >
                      <div
                        className={`bg-card w-4 h-4 rounded-full shadow-md transform transition-transform duration-200 ease-in-out ${
                          notifSquareComments ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  {/* 3-Day Intercessions */}
                  <div className="flex items-center justify-between py-1 border-t border-border-light">
                    <div>
                      <span className="font-bold text-text-primary block">3-Day Intercession Match</span>
                      <span className="text-[10px] text-text-secondary">When a partner connects or concludes a prayer focus</span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={notifIntercessions}
                      onClick={() => setNotifIntercessions(!notifIntercessions)}
                      className={`w-11 h-6 flex items-center rounded-full p-1 transition-colors duration-200 ease-in-out cursor-pointer shrink-0 ${
                        notifIntercessions ? 'bg-[#0E0E0E] dark:bg-[#234537]' : 'bg-[#E5E7EB] dark:bg-neutral-800'
                      }`}
                    >
                      <div
                        className={`bg-card w-4 h-4 rounded-full shadow-md transform transition-transform duration-200 ease-in-out ${
                          notifIntercessions ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </div>

              {/* Domain 3: Daily Devotion & Streaks */}
              <div className="space-y-2.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-text-secondary flex items-center gap-1">
                  <Clock size={12} weight="bold" className="text-[#FBBF24]" />
                  <span>Daily Habits & Streaks</span>
                </span>

                <div className="space-y-2 bg-card p-3 rounded-2xl border border-border">
                  {/* Evening Streak at Risk Alert */}
                  <div className="flex items-center justify-between py-1">
                    <div>
                      <span className="font-bold text-text-primary block">8:30 PM Streak at Risk Warning</span>
                      <span className="text-[10px] text-text-secondary">Nudge before midnight if 0 minutes logged today</span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={notifStreakReminders}
                      onClick={() => setNotifStreakReminders(!notifStreakReminders)}
                      className={`w-11 h-6 flex items-center rounded-full p-1 transition-colors duration-200 ease-in-out cursor-pointer shrink-0 ${
                        notifStreakReminders ? 'bg-[#0E0E0E] dark:bg-[#234537]' : 'bg-[#E5E7EB] dark:bg-neutral-800'
                      }`}
                    >
                      <div
                        className={`bg-card w-4 h-4 rounded-full shadow-md transform transition-transform duration-200 ease-in-out ${
                          notifStreakReminders ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  {/* Scheduled Devotion Alarms */}
                  <div className="flex items-center justify-between py-1 border-t border-border-light">
                    <div>
                      <span className="font-bold text-text-primary block">Daily Devotion Alarms</span>
                      <span className="text-[10px] text-text-secondary">Reminders at your scheduled prayer/study times</span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={notifDailyReminders}
                      onClick={() => setNotifDailyReminders(!notifDailyReminders)}
                      className={`w-11 h-6 flex items-center rounded-full p-1 transition-colors duration-200 ease-in-out cursor-pointer shrink-0 ${
                        notifDailyReminders ? 'bg-[#0E0E0E] dark:bg-[#234537]' : 'bg-[#E5E7EB] dark:bg-neutral-800'
                      }`}
                    >
                      <div
                        className={`bg-card w-4 h-4 rounded-full shadow-md transform transition-transform duration-200 ease-in-out ${
                          notifDailyReminders ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </div>

              {/* Domain 4: Group Altars */}
              <div className="space-y-2.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-text-secondary flex items-center gap-1">
                  <Users size={12} weight="bold" className="text-emerald-500" />
                  <span>Group Altars & Cohorts</span>
                </span>

                <div className="space-y-2 bg-card p-3 rounded-2xl border border-border">
                  <div className="flex items-center justify-between py-1">
                    <div>
                      <span className="font-bold text-text-primary block">Cohort Live Altars</span>
                      <span className="text-[10px] text-text-secondary">Alert when a member starts a group devotion</span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={notifGroupActivity}
                      onClick={() => setNotifGroupActivity(!notifGroupActivity)}
                      className={`w-11 h-6 flex items-center rounded-full p-1 transition-colors duration-200 ease-in-out cursor-pointer shrink-0 ${
                        notifGroupActivity ? 'bg-[#0E0E0E] dark:bg-[#234537]' : 'bg-[#E5E7EB] dark:bg-neutral-800'
                      }`}
                    >
                      <div
                        className={`bg-card w-4 h-4 rounded-full shadow-md transform transition-transform duration-200 ease-in-out ${
                          notifGroupActivity ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </div>

              {/* Weekly Review Schedule */}
              <div className="pt-2 border-t border-border space-y-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-text-secondary block">
                  Weekly Review Schedule
                </span>
                <div className="space-y-2 bg-card p-3 rounded-2xl border border-border">
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <label className="text-xs font-bold text-text-primary shrink-0">Day of Week</label>
                    <select
                      value={reviewDayOfWeek}
                      onChange={(e) => setReviewDayOfWeek(e.target.value)}
                      className="px-2.5 py-1.5 bg-surface border border-border rounded-xl text-xs font-bold text-text-primary min-w-0 max-w-[135px] truncate"
                    >
                      <option value="Sunday">Sunday</option>
                      <option value="Monday">Monday</option>
                      <option value="Friday">Friday</option>
                      <option value="Saturday">Saturday</option>
                    </select>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-border-light min-w-0">
                    <label className="text-xs font-bold text-text-primary shrink-0">Reminder Time</label>
                    <input
                      type="time"
                      value={reviewReminderTime}
                      onChange={(e) => setReviewReminderTime(e.target.value)}
                      className="px-2.5 py-1.5 bg-surface border border-border rounded-xl text-xs font-mono font-bold text-text-primary min-w-0 max-w-[135px] text-center"
                    />
                  </div>
                </div>
              </div>

              {/* Monthly Review Schedule */}
              <div className="pt-2 border-t border-border space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-text-secondary block">
                    Monthly Review Schedule
                  </span>
                  <Link
                    href="/monthly-reflection"
                    onClick={() => setIsNotificationsOpen(false)}
                    className="text-[10px] font-bold text-[#234537] dark:text-emerald-400 hover:underline flex items-center gap-0.5"
                  >
                    <span>View Reflection</span>
                    <CaretRight size={10} weight="bold" />
                  </Link>
                </div>
                <div className="space-y-2 bg-card p-3 rounded-2xl border border-border">
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <label className="text-xs font-bold text-text-primary shrink-0">Day of Month</label>
                    <select
                      value={monthReviewSchedule}
                      onChange={(e) => setMonthReviewSchedule(e.target.value)}
                      className="px-2.5 py-1.5 bg-surface border border-border rounded-xl text-xs font-bold text-text-primary min-w-0 max-w-[135px] truncate"
                    >
                      <option value="last_day">Last Day of Month</option>
                      <option value="first_day">1st of the Month</option>
                      <option value="last_sunday">Last Sunday</option>
                      <option value="day_15">15th of the Month</option>
                      <option value="day_28">28th of the Month</option>
                    </select>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-border-light min-w-0">
                    <label className="text-xs font-bold text-text-primary shrink-0">Reminder Time</label>
                    <input
                      type="time"
                      value={monthReviewReminderTime}
                      onChange={(e) => setMonthReviewReminderTime(e.target.value)}
                      className="px-2.5 py-1.5 bg-surface border border-border rounded-xl text-xs font-mono font-bold text-text-primary min-w-0 max-w-[135px] text-center"
                    />
                  </div>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleSaveNotifications}
              className="w-full bg-[#0E0E0E] dark:bg-white/90 text-white dark:text-[#0E0E0E] py-3.5 rounded-2xl font-bold text-xs shadow-md hover:bg-[#262626] dark:hover:bg-white/80 transition-all flex items-center justify-center gap-1.5 active:scale-95 cursor-pointer"
            >
              <Check size={16} weight="bold" className="text-[#FBBF24]" />
              <span>Save Notification Preferences</span>
            </button>
          </div>
        </div>
      )}

      {/* Privacy & Public Sharing Modal */}
      {isPrivacyOpen && (
        <div role="dialog" aria-modal="true" data-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in">
          <div className="w-full max-w-sm bg-surface border border-border rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xl animate-in zoom-in-95">
            <div className="flex items-center justify-between pb-1 border-b border-border">
              <h3 className="text-sm font-bold text-text-primary">Privacy & Public Sharing</h3>
              <button
                type="button"
                onClick={() => setIsPrivacyOpen(false)}
                className="p-1 rounded-xl text-text-secondary hover:text-text-primary"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-3.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-text-primary">Share Streak with Buddies</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={publicStreak}
                  onClick={() => setPublicStreak(!publicStreak)}
                  className={`w-11 h-6 flex items-center rounded-full p-1 transition-colors duration-200 ease-in-out cursor-pointer ${
                    publicStreak ? 'bg-[#0E0E0E]' : 'bg-[#E5E7EB]'
                  }`}
                >
                  <div
                    className={`bg-card w-4 h-4 rounded-full shadow-md transform transition-transform duration-200 ease-in-out ${
                      publicStreak ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center justify-between">
                <span className="font-bold text-text-primary">Share Milestones & Badges to Square</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={publicMilestones}
                  onClick={() => setPublicMilestones(!publicMilestones)}
                  className={`w-11 h-6 flex items-center rounded-full p-1 transition-colors duration-200 ease-in-out cursor-pointer ${
                    publicMilestones ? 'bg-[#0E0E0E]' : 'bg-[#E5E7EB]'
                  }`}
                >
                  <div
                    className={`bg-card w-4 h-4 rounded-full shadow-md transform transition-transform duration-200 ease-in-out ${
                      publicMilestones ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={handleSavePrivacy}
              className="w-full bg-[#0E0E0E] dark:bg-white/90 text-white dark:text-[#0E0E0E] py-3 rounded-2xl font-bold text-xs shadow-md hover:bg-[#262626] dark:hover:bg-white/80 transition-all flex items-center justify-center gap-1.5 active:scale-95"
            >
              <Check size={16} weight="bold" className="text-[#FBBF24]" />
              <span>Save Privacy Settings</span>
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
