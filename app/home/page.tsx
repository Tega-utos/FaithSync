'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  Fire,
  CaretRight,
  Check,
  Users,
  BookOpen,
  CheckCircle,
  X,
  Clock,
  Timer,
  HandsPraying,
  HandWaving,
  ShareNetwork,
  ChatCircle,
  Lock,
  ArrowRight,
} from '@phosphor-icons/react'
import { createClient } from '@/lib/supabase/client'
import { useDashboardData } from '@/features/dashboard/hooks/useDashboardData'
import { invalidateMemoryCache } from '@/lib/cache/clientCache'
import { WeeklyProgress } from '@/features/dashboard/components/WeeklyProgress'
import { getVerseOfTheDay } from '@/lib/scripture'
import { Modal } from '@/components/ui/Modal'
import { checkAndTriggerDevotionAlerts } from '@/lib/notifications/devotionScheduler'
import { ClockInIcon } from '@/components/icons/ClockInIcon'

const DASH_ARRAY = 282.74 // 2 * PI * 45

function getGreeting() {
  const hour = new Date().getHours()
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

const defaultDashboardState = {
  firstName: 'Believer',
  streakDays: 0,
  prayerMinutes: 0,
  studyMinutes: 0,
  prayerTarget: 15,
  studyTarget: 15,
  weekDots: ['pending', 'pending', 'pending', 'pending', 'pending', 'pending', 'pending'] as ('completed' | 'today' | 'missed' | 'pending')[],
  completedDaysCount: 0,
  buddies: [],
  pendingRequests: [],
  globalCount: 0,
  activeCommunityUsers: [],
}

export default function HomePage() {
  const router = useRouter()
  const { dashboard: swrDashboard, mutate } = useDashboardData()
  const dashboard = swrDashboard || defaultDashboardState

  const [nudgedState, setNudgedState] = useState<Record<string, boolean>>({})
  const [vibratingState, setVibratingState] = useState<Record<string, boolean>>({})
  const [showGatingModal, setShowGatingModal] = useState(false)

  useEffect(() => {
    async function checkOnboarding() {
      try {
        const supabase = createClient()
        const {
          data: { user },
        } = await supabase.auth.getUser()

        if (user) {
          // Check localStorage first for instant client truth
          const localDone =
            typeof window !== 'undefined' &&
            (localStorage.getItem('faithsync_onboarding_completed') === 'true' ||
              localStorage.getItem(`faithsync_onboarding_${user.id}`) === 'true')

          // Check user metadata
          const metaDone =
            user.user_metadata?.onboarding_completed === true ||
            Boolean(user.user_metadata?.prayer_target || user.user_metadata?.study_target)

          if (!localDone && !metaDone) {
            const { data: profile } = await supabase
              .from('profiles')
              .select('preferences')
              .eq('id', user.id)
              .maybeSingle()

            const profileDone =
              profile?.preferences?.onboarding_completed === true ||
              Boolean(profile?.preferences?.targets?.prayer || profile?.preferences?.targets?.study)

            if (!profileDone) {
              router.replace('/onboarding')
              return
            } else if (typeof window !== 'undefined') {
              localStorage.setItem('faithsync_onboarding_completed', 'true')
              localStorage.setItem(`faithsync_onboarding_${user.id}`, 'true')
            }
          }
        }
      } catch (err) {
        console.error('Home onboarding check error:', err)
      }
    }

    checkOnboarding()

    const handleSessionUpdate = () => {
      invalidateMemoryCache()
      mutate()
    }
    window.addEventListener('faithsync_session_updated', handleSessionUpdate)
    window.addEventListener('focus', handleSessionUpdate)

    // Realtime Supabase Channel for Instant Session & Buddy Synchronization
    let sessionChannel: any = null
    async function setupRealtimeSync() {
      try {
        const supabase = createClient()
        const { data: { user } } = await supabase.auth.getUser()
        if (user) {
          sessionChannel = supabase
            .channel(`home_live_sync_${user.id}`)
            .on(
              'postgres_changes',
              { event: '*', schema: 'public', table: 'sessions' },
              () => {
                invalidateMemoryCache()
                mutate()
              }
            )
            .on(
              'postgres_changes',
              { event: '*', schema: 'public', table: 'buddies' },
              () => {
                invalidateMemoryCache()
                mutate()
              }
            )
            .subscribe()
        }
      } catch {}
    }
    setupRealtimeSync()

    // Push Notification Permissions (The "Silent Ask")
    async function requestNotificationPermission() {
      if (typeof window !== 'undefined' && 'Notification' in window) {
        if (Notification.permission === 'default') {
          try {
            await Notification.requestPermission()
          } catch {}
        }
      }
    }
    requestNotificationPermission()

    return () => {
      window.removeEventListener('faithsync_session_updated', handleSessionUpdate)
      window.removeEventListener('focus', handleSessionUpdate)
      if (sessionChannel) {
        const supabase = createClient()
        supabase.removeChannel(sessionChannel)
      }
    }
  }, [router, mutate])

  // Devotion Reminders & Evening 8:30 PM Streak at Risk Alert Monitor (syncs real DB prefs + checks every 60s)
  useEffect(() => {
    if (!swrDashboard) return

    let active = true
    let cachedPrefs: any = null

    async function runCheck() {
      if (!active) return
      try {
        const supabase = createClient()
        const { data: { user } } = await supabase.auth.getUser()
        if (!user || !active) return

        const todayTotal = (swrDashboard.prayerMinutes || 0) + (swrDashboard.studyMinutes || 0)
        const currentStreak = swrDashboard.streakDays || 0

        if (!cachedPrefs) {
          let localPrefs: any = {}
          try {
            const raw = localStorage.getItem('faithsync_user_notif_prefs')
            if (raw) localPrefs = JSON.parse(raw)
          } catch {}

          const { data: prof } = await supabase
            .from('profiles')
            .select('preferences')
            .eq('id', user.id)
            .maybeSingle()

          cachedPrefs = { ...localPrefs, ...((prof?.preferences as any) || {}) }
          try {
            localStorage.setItem('faithsync_user_notif_prefs', JSON.stringify(cachedPrefs))
          } catch {}
        }

        checkAndTriggerDevotionAlerts({
          userId: user.id,
          preferences: cachedPrefs,
          todayTotalMins: todayTotal,
          currentStreak,
        })
      } catch (err) {
        console.error('Devotion check note:', err)
      }
    }

    runCheck()
    const intervalId = setInterval(runCheck, 60_000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') runCheck()
    }
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      active = false
      clearInterval(intervalId)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [swrDashboard])

  // Nudge Partner Handler (with 400ms Haptic Feedback Emulation)
  const handleNudge = async (e: React.MouseEvent, buddyId: string, connectionId: string) => {
    e.stopPropagation()
    setNudgedState((prev) => ({ ...prev, [buddyId]: true }))
    setVibratingState((prev) => ({ ...prev, [buddyId]: true }))

    // Haptic vibration emulation for exactly 400ms
    setTimeout(() => {
      setVibratingState((prev) => ({ ...prev, [buddyId]: false }))
    }, 400)

    try {
      await fetch('/api/buddy/nudge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          buddyId,
          connectionId,
        }),
      })
    } catch {}

    setTimeout(() => {
      setNudgedState((prev) => ({ ...prev, [buddyId]: false }))
    }, 3000)
  }

  // Request Approval / Silent Ignore Handlers
  const handleApprove = async (reqId: string) => {
    const supabase = createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    await supabase.from('buddies').update({ status: 'accepted' }).eq('id', reqId)

    const targetReq = dashboard.pendingRequests.find((r) => r.id === reqId)
    if (targetReq?.senderId && user) {
      await (supabase.from('notifications') as any).insert({
        user_id: targetReq.senderId,
        type: 'buddy_accepted',
        text: `**${user.user_metadata?.full_name || 'A Believer'}** accepted your Accountability Buddy request!`,
        route_url: `/buddy-chat/${user.id}`,
        icon_type: 'hands_praying',
      })
    }

    invalidateMemoryCache()
    mutate()
  }

  // The Silent Ignore Rule: Deletes row from database and explicitly does NOT notify sender
  const handleIgnore = async (reqId: string) => {
    const supabase = createClient()
    await supabase.from('buddies').delete().eq('id', reqId)
    invalidateMemoryCache()
    mutate()
  }

  const prayerTarget = Math.max(dashboard.prayerTarget || 15, 1)
  const studyTarget = Math.max(dashboard.studyTarget || 15, 1)
  const prayerProgress = Math.min(Math.max((dashboard.prayerMinutes || 0) / prayerTarget, 0), 1)
  const studyProgress = Math.min(Math.max((dashboard.studyMinutes || 0) / studyTarget, 0), 1)
  
  // Circumference for r=42 is 2 * PI * 42 = 263.89
  const RING_CIRCUMFERENCE = 263.89
  const prayerOffset = RING_CIRCUMFERENCE * (1 - prayerProgress)
  const studyOffset = RING_CIRCUMFERENCE * (1 - studyProgress)

  const votd = getVerseOfTheDay()
  const isDevotionComplete = Boolean(
    dashboard.isDevotionComplete ||
    ((dashboard.prayerMinutes || 0) >= prayerTarget && (dashboard.studyMinutes || 0) >= studyTarget)
  )

  const handleShareVotdToSquare = (e: React.MouseEvent) => {
    e.preventDefault()
    if (isDevotionComplete) {
      const shareUrl = `/square?compose=true&verse=${encodeURIComponent(`“${votd.text}” — ${votd.reference}`)}&ref=${encodeURIComponent(votd.reference)}&intent=record`
      router.push(shareUrl)
    } else {
      setShowGatingModal(true)
    }
  }

  return (
    <div className="command-center-container px-4 sm:px-6 lg:px-8 pt-3 pb-28">
      {/* Personalized Greeting */}
      <div className="space-y-1 pt-1 mb-5">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-primary">
          {getGreeting()},{' '}
          <span className="text-[#FBBF24] underline decoration-[#FBBF24]/30 underline-offset-4">
            {dashboard.firstName}
          </span>
        </h1>
        <p className="text-xs sm:text-sm font-medium text-text-secondary leading-relaxed">
          Your daily build-up starts here. Let&apos;s make today count.
        </p>
      </div>

      {/* Adaptive Responsive 2-Column Dashboard Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Column: Weekly Progress, Momentum Rings & Clock-In CTA */}
        <div className="lg:col-span-7 space-y-4">
          {/* 1. Weekly Progress Tracker */}
          <WeeklyProgress
            completedDaysCount={dashboard.completedDaysCount}
            weekDots={dashboard.weekDots}
          />

          {/* Today's Progress Rings & Consolidated Clock-In Action */}
          <div className="faith-card p-5 space-y-4 relative overflow-hidden">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-text-primary tracking-tight">Today&apos;s Momentum</h2>
                <p className="text-[11px] text-text-secondary">Prayer &amp; Scripture Study</p>
              </div>

              <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EBF3EE] dark:bg-emerald-950/30 border border-[#234537]/25 dark:border-emerald-700/30 text-[#234537] dark:text-emerald-400 text-xs font-extrabold shadow-2xs">
                <Fire size={14} weight="fill" className="text-[#234537] dark:text-emerald-400" />
                <span>{dashboard.streakDays} Day Streak</span>
              </div>
            </div>

            {/* Dual Animated Circular Rings (Separate Side-by-Side) */}
            <div className="grid grid-cols-2 gap-4 py-1">
              {/* 1. Prayer Ring */}
              <div className="flex flex-col items-center text-center space-y-2 p-2">
                <div className="relative w-28 h-28 flex items-center justify-center">
                  <svg className="w-full h-full -rotate-90" viewBox="0 0 100 100">
                    <circle
                      cx="50"
                      cy="50"
                      r="42"
                      stroke="currentColor"
                      className="text-neutral-200 dark:text-neutral-800"
                      strokeWidth="8"
                      fill="none"
                    />
                    <circle
                      cx="50"
                      cy="50"
                      r="42"
                      stroke="#234537"
                      className="dark:stroke-emerald-400"
                      strokeWidth="8"
                      strokeDasharray={RING_CIRCUMFERENCE}
                      strokeDashoffset={prayerOffset}
                      strokeLinecap="round"
                      fill="none"
                      style={{
                        transition: 'stroke-dashoffset 0.8s cubic-bezier(0.4, 0, 0.2, 1)',
                      }}
                    />
                  </svg>
                  <div className="absolute flex flex-col items-center">
                    <HandsPraying size={18} weight="fill" className="text-[#234537] dark:text-emerald-400 mb-0.5" />
                    <span className="text-xs font-bold text-text-primary">Prayer</span>
                  </div>
                </div>
                <span className="text-xs font-mono font-bold text-text-primary bg-surface px-2.5 py-1 rounded-lg border border-border flex items-center gap-1.5 justify-center">
                  <Clock size={13} className="text-[#234537] dark:text-emerald-400" />
                  <span>{dashboard.prayerMinutes} / {dashboard.prayerTarget} min</span>
                </span>
              </div>

              {/* 2. Study Ring */}
              <div className="flex flex-col items-center text-center space-y-2 p-2">
                <div className="relative w-28 h-28 flex items-center justify-center">
                  <svg className="w-full h-full -rotate-90" viewBox="0 0 100 100">
                    <circle
                      cx="50"
                      cy="50"
                      r="42"
                      stroke="currentColor"
                      className="text-neutral-200 dark:text-neutral-800"
                      strokeWidth="8"
                      fill="none"
                    />
                    <circle
                      cx="50"
                      cy="50"
                      r="42"
                      stroke="#FBBF24"
                      className="dark:stroke-amber-400"
                      strokeWidth="8"
                      strokeDasharray={RING_CIRCUMFERENCE}
                      strokeDashoffset={studyOffset}
                      strokeLinecap="round"
                      fill="none"
                      style={{
                        transition: 'stroke-dashoffset 0.8s cubic-bezier(0.4, 0, 0.2, 1)',
                      }}
                    />
                  </svg>
                  <div className="absolute flex flex-col items-center">
                    <BookOpen size={18} weight="fill" className="text-[#FBBF24] mb-0.5" />
                    <span className="text-xs font-bold text-text-primary">Study</span>
                  </div>
                </div>
                <span className="text-xs font-mono font-bold text-text-primary bg-surface px-2.5 py-1 rounded-lg border border-border flex items-center gap-1.5 justify-center">
                  <BookOpen size={13} weight="bold" className="text-[#FBBF24]" />
                  <span>{dashboard.studyMinutes} / {dashboard.studyTarget} min</span>
                </span>
              </div>
            </div>

            {/* Embedded 1-Tap Clock-In Action Trigger */}
            <div className="pt-2 border-t border-border/70 dark:border-white/10">
              <Link href="/clock-in" className="block group">
                <button
                  type="button"
                  className="w-full bg-[#0E0E0E] dark:bg-[#1C1813] border border-black/10 dark:border-[#FBBF24]/50 text-white dark:text-[#F5F1E8] py-3.5 px-5 rounded-2xl flex items-center justify-between font-extrabold text-sm sm:text-base shadow-md shadow-black/15 dark:shadow-[0_4px_24px_rgba(251,191,36,0.15)] group-hover:bg-[#1f1f1f] dark:group-hover:bg-[#241E18] dark:group-hover:border-[#FBBF24]/80 group-active:scale-[0.99] transition-all cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-[#FBBF24] text-[#1A1610] flex items-center justify-center shadow-xs shrink-0">
                      <ClockInIcon size={20} color="#1A1610" needleColor="#1A1610" accentTickColor="#EA2C26" strokeWidth="1.8" />
                    </div>
                    <div className="text-left">
                      <span className="tracking-tight text-white dark:text-[#F5F1E8] font-extrabold block leading-tight">
                        {isDevotionComplete ? 'Devotion Goals Complete ✓' : 'Clock In Now'}
                      </span>
                      <span className="text-[10px] font-normal text-white/70 dark:text-neutral-400 block">
                        {isDevotionComplete ? 'Tap to log extra prayer or study time' : 'Start personal or buddy altar session'}
                      </span>
                    </div>
                  </div>
                  <CaretRight size={18} className="text-[#FBBF24] group-hover:translate-x-1 transition-transform" />
                </button>
              </Link>
            </div>
          </div>
        </div>

        {/* Right Column: Verse of the Day, Accountability Buddies & Community Square */}
        <div className="lg:col-span-5 space-y-4">
          {/* Interactive Verse of the Day Card */}
          <div className="faith-card p-5 space-y-3.5 bg-card border border-border dark:border-neutral-700/80 shadow-sm relative overflow-hidden">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-[#FBBF24] animate-ping" />
                <span className="text-[11px] font-semibold uppercase tracking-wider text-text-secondary dark:text-neutral-400">
                  Verse of the Day
                </span>
              </div>
              <span className="text-xs font-mono font-medium text-amber-700 dark:text-amber-300 bg-amber-500/10 dark:bg-amber-400/15 px-2.5 py-0.5 rounded-md border border-amber-500/25 dark:border-amber-400/30">
                {votd.reference} • {votd.version || 'WEB'}
              </span>
            </div>

            <blockquote className="space-y-1.5">
              <p className="text-[14.5px] sm:text-[15.5px] font-normal text-text-primary dark:text-neutral-100 leading-relaxed">
                &ldquo;{votd.text}&rdquo;
              </p>
              {votd.theme && (
                <p className="text-xs text-text-secondary dark:text-neutral-400 font-normal">
                  Spiritual Theme: {votd.theme}
                </p>
              )}
            </blockquote>

            {/* 1-Tap Verse Actions */}
            <div className="grid grid-cols-2 gap-2 pt-1 border-t border-border dark:border-neutral-800">
              <Link
                href={`/bible?book=${encodeURIComponent(votd.book)}&chapter=${votd.chapter}`}
                className="p-2.5 rounded-xl bg-surface dark:bg-[#1E1E1E] border border-border dark:border-neutral-700 hover:border-[#FBBF24] text-text-primary dark:text-neutral-100 text-xs font-medium flex items-center justify-center gap-1.5 transition-all shadow-2xs hover:bg-subtle"
              >
                <BookOpen size={14} className="text-[#FBBF24]" weight="bold" />
                <span>Read Bible</span>
              </Link>

              <button
                type="button"
                onClick={handleShareVotdToSquare}
                className="p-2.5 rounded-xl bg-surface dark:bg-[#1E1E1E] border border-border dark:border-neutral-700 hover:border-[#FBBF24] text-text-primary dark:text-neutral-100 text-xs font-medium flex items-center justify-center gap-1.5 transition-all shadow-2xs hover:bg-subtle cursor-pointer"
              >
                <ShareNetwork size={14} className="text-[#234537] dark:text-emerald-400" weight="bold" />
                <span>Share to Square</span>
              </button>
            </div>
          </div>

          {/* Accountability Buddies Hub */}
          <div className="faith-card p-5 space-y-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users size={18} className="text-[#FBBF24]" />
                <h2 className="text-sm font-bold text-text-primary">Accountability Buddies</h2>
              </div>
              <Link href="/accountability" className="text-xs font-bold text-[#FBBF24] hover:underline">
                View All
              </Link>
            </div>

            {/* Incoming Requests */}
            {dashboard.pendingRequests.map((req) => (
              <div
                key={req.id}
                className="p-3 rounded-xl bg-[#FDF9F1] dark:bg-amber-950/30 border border-[#FBBF24]/35 flex items-center justify-between gap-3 animate-in fade-in"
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
                    onClick={() => handleApprove(req.id)}
                    className="px-2.5 py-1 bg-[#0E0E0E] dark:bg-neutral-800 text-white border border-transparent dark:border-white/15 rounded-lg text-xs font-bold hover:bg-[#262626] dark:hover:bg-neutral-700"
                  >
                    Approve
                  </button>
                  <button
                    onClick={() => handleIgnore(req.id)}
                    className="p-1 text-text-secondary hover:text-[#EA2C26] dark:text-red-400 rounded-lg"
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>
            ))}

            {/* Active Buddy List */}
            {dashboard.buddies.length === 0 && dashboard.pendingRequests.length === 0 ? (
              <div className="p-5 text-center bg-surface rounded-xl border border-border space-y-2">
                <p className="text-xs font-semibold text-text-primary">No accountability buddies yet</p>
                <p className="text-[11px] text-text-secondary">
                  Share your Buddy Code to walk and grow together.
                </p>
                <Link href="/find-buddy" className="inline-block pt-1">
                  <span className="text-xs font-bold text-[#FBBF24] underline">Add a Buddy</span>
                </Link>
              </div>
            ) : (
              <div className="space-y-2.5">
                {dashboard.buddies.map((buddy) => {
                  const isNudged = nudgedState[buddy.id]
                  const isLive = Boolean(buddy.isLiveNow)

                  return (
                    <div
                      key={buddy.id}
                      onClick={() => router.push(isLive ? `/buddy-chat/${buddy.id}?joinLive=true` : `/buddy-chat/${buddy.id}`)}
                      className={`p-3 rounded-xl border flex items-center justify-between gap-3 transition-all cursor-pointer ${
                        isLive
                          ? 'bg-rose-500/5 dark:bg-rose-950/20 border-rose-500/40 dark:border-rose-500/30 hover:border-rose-500 shadow-xs'
                          : 'bg-surface border border-border hover:border-[#FBBF24]/40 dark:border-white/15 hover:bg-subtle'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 truncate min-w-0 flex-1">
                        <div className="relative shrink-0">
                          <div
                            className={`w-8 h-8 rounded-full font-bold text-xs flex items-center justify-center shadow-2xs ${
                              isLive
                                ? 'bg-rose-600 text-white border border-rose-400'
                                : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 border border-neutral-300 dark:border-neutral-600 ring-1 ring-black/5 dark:ring-white/20'
                            }`}
                          >
                            {buddy.initial}
                          </div>
                          {isLive ? (
                            <span className="absolute -bottom-0.5 -right-0.5 flex h-2.5 w-2.5">
                              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
                              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500 ring-1 ring-card"></span>
                            </span>
                          ) : buddy.isActiveNow ? (
                            <span className="absolute bottom-0 right-0 w-2.5 h-2.5 bg-emerald-500 rounded-full ring-2 ring-card" />
                          ) : null}
                        </div>

                        <div className="truncate min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center gap-1.5 truncate">
                            <p className="text-xs font-bold text-text-primary truncate">{buddy.name}</p>
                            {isLive && (
                              <span className="px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[8.5px] font-black uppercase tracking-wider shrink-0 animate-pulse flex items-center gap-1">
                                <span className="w-1 h-1 rounded-full bg-white animate-ping" />
                                {buddy.liveDiscipline === 'study' ? 'Live Study' : 'Live Prayer'}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 text-[10px] text-text-secondary truncate">
                            {isLive ? (
                              <span className="text-rose-600 dark:text-rose-400 font-semibold truncate">
                                {buddy.liveFocusText ? `"${buddy.liveFocusText}"` : 'Clocked in now • Tap to join'}
                              </span>
                            ) : buddy.bothDone ? (
                              <span className="text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-0.5">
                                <CheckCircle size={12} weight="fill" /> Goals complete
                              </span>
                            ) : (
                              <span className="flex items-center gap-1 truncate">
                                Pending:
                                {!buddy.prayerDone && (
                                  <span className="inline-flex items-center gap-0.5 opacity-80">
                                    <HandsPraying size={11} weight="fill" className="text-[#FBBF24]" /> Prayer
                                  </span>
                                )}
                                {!buddy.studyDone && (
                                  <span className="inline-flex items-center gap-0.5 opacity-80">
                                    <BookOpen size={11} className="text-[#FBBF24]" /> Study
                                  </span>
                                )}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                        {!isLive && (
                          <button
                            onClick={(e) => handleNudge(e, buddy.id, buddy.connectionId)}
                            disabled={isNudged}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 ${
                              isNudged
                                ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-[#1A1610] animate-nudge'
                                : `bg-card border border-border text-text-primary hover:border-[#FBBF24]/60 dark:hover:border-[#FBBF24]/60 shadow-2xs ${
                                    vibratingState[buddy.id] ? 'anim-vibrate' : ''
                                  }`
                            }`}
                          >
                            {isNudged ? (
                              <>
                                <Check size={12} weight="bold" />
                                <span>Sent! ✓</span>
                              </>
                            ) : (
                              <>
                                <HandWaving size={13} weight="fill" className="text-[#FBBF24]" />
                                <span>Nudge</span>
                              </>
                            )}
                          </button>
                        )}

                        {isLive ? (
                          <Link
                            href={`/buddy-chat/${buddy.id}?joinLive=true`}
                            className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-sm flex items-center gap-1 transition-all cursor-pointer animate-pulse"
                            title={`Join Live Altar with ${buddy.name}`}
                          >
                            <Fire size={13} weight="fill" className="text-amber-300" />
                            <span>Join Live</span>
                          </Link>
                        ) : (
                          <Link
                            href={`/buddy-chat/${buddy.id}`}
                            className="px-3 py-1.5 rounded-xl bg-[#0E0E0E] dark:bg-[#1C1813] border border-transparent dark:border-[#FBBF24]/50 text-white dark:text-[#F5F1E8] text-xs font-bold shadow-2xs hover:bg-[#262626] dark:hover:bg-[#231E18] dark:hover:border-[#FBBF24]/80 flex items-center gap-1 transition-all cursor-pointer"
                            title={`SynC with ${buddy.name}`}
                          >
                            <ChatCircle size={13} weight="fill" className="text-[#FBBF24]" />
                            <span>SynC</span>
                          </Link>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* Global Community Attendance */}
          <Link href="/square" className="block group">
            <div className="faith-card p-4 flex items-center justify-between gap-4 group-hover:border-[#FBBF24]/40 dark:border-amber-500/30 transition-all cursor-pointer">
              <div className="flex items-center gap-3">
                {dashboard.activeCommunityUsers.length > 0 ? (
                  <div className="flex -space-x-2 shrink-0">
                    {dashboard.activeCommunityUsers.slice(0, 3).map((u, idx) => (
                      <div
                        key={u.id || idx}
                        className="w-7 h-7 rounded-full bg-neutral-100 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 font-bold text-[10px] flex items-center justify-center ring-2 ring-card border border-neutral-300 dark:border-neutral-700 shadow-2xs"
                      >
                        {u.initial}
                      </div>
                    ))}
                    {dashboard.globalCount > 3 && (
                      <div className="w-7 h-7 rounded-full bg-[#FBBF24] text-black font-bold text-[9px] flex items-center justify-center ring-2 ring-card shadow-2xs">
                        +{dashboard.globalCount - 3}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="w-8 h-8 rounded-full bg-[#EBF3EE] dark:bg-emerald-950/40 border border-[#234537]/25 dark:border-emerald-600/40 text-[#234537] dark:text-emerald-400 flex items-center justify-center shrink-0 shadow-2xs">
                    <Fire size={16} weight="fill" className="text-[#234537] dark:text-emerald-400" />
                  </div>
                )}

                <div>
                  <p className="text-xs font-bold text-text-primary">
                    {dashboard.globalCount} {dashboard.globalCount === 1 ? 'believer' : 'believers'} showed up today
                  </p>
                  <p className="text-[10px] text-text-secondary dark:text-neutral-400">
                    The community is stronger with you
                  </p>
                </div>
              </div>

              <CaretRight size={18} className="text-text-secondary group-hover:translate-x-1 transition-transform" />
            </div>
          </Link>
        </div>
      </div>

      {/* Devotion Gating Modal for Verse of the Day Square Share */}
      <Modal
        isOpen={showGatingModal}
        onClose={() => setShowGatingModal(false)}
        maxWidth="sm"
      >
        <div className="flex flex-col items-center text-center space-y-4 pt-1 pb-2">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-[#FBBF24]">
            <Lock size={24} weight="bold" />
          </div>

          <div className="space-y-1.5">
            <h3 className="text-base font-bold text-text-primary tracking-tight">
              Devotion Clock-In Required
            </h3>
            <p className="text-xs text-text-secondary leading-relaxed px-2">
              To keep records authentic on the Community Square, you must complete today&apos;s personal <span className="font-semibold text-text-primary">Prayer ({dashboard.prayerMinutes}/{prayerTarget}m)</span> and <span className="font-semibold text-text-primary">Study ({dashboard.studyMinutes}/{studyTarget}m)</span> targets before sharing.
            </p>
          </div>

          <div className="w-full space-y-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setShowGatingModal(false)
                router.push('/clock-in')
              }}
              className="w-full py-3 px-4 rounded-xl bg-[#0E0E0E] dark:bg-[#1C1813] border border-transparent dark:border-[#FBBF24]/50 text-white dark:text-[#F5F1E8] font-bold text-xs flex items-center justify-center gap-2 hover:bg-[#262626] dark:hover:bg-[#251E18] transition-all cursor-pointer shadow-sm"
            >
              <span>Clock In Now</span>
              <ArrowRight size={14} weight="bold" className="text-[#FBBF24]" />
            </button>

            <button
              type="button"
              onClick={() => setShowGatingModal(false)}
              className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold text-text-secondary hover:text-text-primary transition-colors cursor-pointer"
            >
              Maybe Later
            </button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
