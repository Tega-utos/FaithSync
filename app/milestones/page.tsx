'use client'

import React, { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  CaretLeft,
  Trophy,
  Fire,
  BookOpen,
  Sparkle,
  Lock,
  HandsPraying,
  CircleNotch,
  ShareNetwork,
  Crown,
  CheckCircle,
} from '@phosphor-icons/react'
import { useMilestonesData } from '@/features/milestones/hooks/useMilestonesData'
import { createClient } from '@/lib/supabase/client'

interface StreakBadgeConfig {
  id: string
  targetDays: number
  title: string
  description: string
  icon: React.ElementType
}

const STREAK_BADGES: StreakBadgeConfig[] = [
  {
    id: '3_day_streak',
    targetDays: 3,
    title: '3-Day Fire Starter',
    description: 'Meet your daily prayer & study targets for 3 consecutive days',
    icon: Fire,
  },
  {
    id: '7_day_streak',
    targetDays: 7,
    title: '7-Day Faithful Walk',
    description: 'One full week of unbroken daily consistency before God',
    icon: Trophy,
  },
  {
    id: '14_day_streak',
    targetDays: 14,
    title: '14-Day Overcomer',
    description: 'Two consecutive weeks of showing up daily in prayer & the Word',
    icon: Sparkle,
  },
  {
    id: '30_day_streak',
    targetDays: 30,
    title: '30-Day Altar Keeper',
    description: 'A full month of unbroken spiritual devotion and discipline',
    icon: Trophy,
  },
  {
    id: '100_day_streak',
    targetDays: 100,
    title: '100-Day Champion',
    description: 'Reach a triple-digit streak in your daily walk with Christ',
    icon: Fire,
  },
  {
    id: '365_day_streak',
    targetDays: 365,
    title: '365-Day Pillar',
    description: 'One complete year of unbroken daily prayer and Scripture study',
    icon: Crown,
  },
]

function formatDuration(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60)
  const mins = totalMinutes % 60
  if (hours > 0) {
    return `${hours}h${mins > 0 ? ` ${mins}m` : ''}`
  }
  return `${mins}m`
}

export default function MilestonesPage() {
  const router = useRouter()
  const { stats, isLoading: loading, mutate } = useMilestonesData()
  const [allowShareMilestones, setAllowShareMilestones] = useState(true)

  useEffect(() => {
    let mounted = true
    async function loadMilestonePrivacy() {
      try {
        const supabase = createClient()
        const {
          data: { user },
        } = await supabase.auth.getUser()
        if (!user || !mounted) return
        const { data: prof } = await supabase
          .from('profiles')
          .select('preferences')
          .eq('id', user.id)
          .maybeSingle()
        const prefs = (prof?.preferences as any) || {}
        if (mounted) {
          setAllowShareMilestones(prefs.publicMilestones !== false)
        }
      } catch {}
    }
    loadMilestonePrivacy()
    return () => {
      mounted = false
    }
  }, [])

  useEffect(() => {
    const handleUpdate = () => mutate()
    window.addEventListener('faithsync_session_updated', handleUpdate)
    window.addEventListener('focus', handleUpdate)
    return () => {
      window.removeEventListener('faithsync_session_updated', handleUpdate)
      window.removeEventListener('focus', handleUpdate)
    }
  }, [mutate])

  // Badges unlock permanently based on Longest Streak ever achieved
  const bestStreak = Math.max(stats.longestStreakDays, stats.currentStreakDays)
  const earnedBadges = STREAK_BADGES.filter((b) => bestStreak >= b.targetDays)
  const lockedBadges = STREAK_BADGES.filter((b) => bestStreak < b.targetDays)
  const nextBadge = lockedBadges[0] || null

  if (loading) {
    return (
      <div className="command-center-container px-4 sm:px-6 pt-12 flex flex-col items-center justify-center space-y-2 min-h-[60vh] text-text-secondary">
        <CircleNotch size={24} className="animate-spin text-[#FBBF24]" />
        <p className="text-xs font-bold">Loading records &amp; badges...</p>
      </div>
    )
  }

  return (
    <div className="command-center-container px-4 sm:px-6 pt-3 pb-28 space-y-5">
      {/* 1. Header */}
      <div className="flex items-center justify-between pb-2 border-b border-border">
        <button
          type="button"
          onClick={() => router.back()}
          className="p-2 rounded-xl text-text-secondary hover:text-text-primary hover:bg-subtle/50 transition-colors flex items-center gap-1 text-xs font-bold cursor-pointer"
        >
          <CaretLeft size={18} />
          <span>Back</span>
        </button>

        <h1 className="text-sm font-extrabold text-text-primary tracking-tight">
          Records &amp; Badges
        </h1>

        <div className="w-12" />
      </div>

      {/* 2. Personal Records Card */}
      <div className="faith-card p-5 sm:p-6 bg-card border border-border rounded-3xl shadow-sm space-y-5">
        {/* Streak Records (Current vs Longest) */}
        <div className="grid grid-cols-2 gap-3">
          <div className="p-3.5 rounded-2xl bg-[#EBF3EE] dark:bg-emerald-950/30 border border-[#234537]/20 dark:border-emerald-700/30">
            <span className="text-[10px] font-bold uppercase tracking-widest text-[#234537] dark:text-emerald-400 flex items-center gap-1 mb-1">
              <Fire size={12} weight="fill" />
              <span>Current Streak</span>
            </span>
            <div className="text-2xl sm:text-3xl font-black font-mono-tabular text-text-primary">
              {stats.currentStreakDays}{' '}
              <span className="text-xs font-bold text-text-secondary">
                {stats.currentStreakDays === 1 ? 'Day' : 'Days'}
              </span>
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-[#FDF9F1] dark:bg-amber-950/30 border border-[#FBBF24]/40">
            <span className="text-[10px] font-bold uppercase tracking-widest text-[#B38F24] dark:text-[#FBBF24] flex items-center gap-1 mb-1">
              <Crown size={12} weight="fill" />
              <span>Longest Streak</span>
            </span>
            <div className="text-2xl sm:text-3xl font-black font-mono-tabular text-[#B38F24] dark:text-[#FBBF24]">
              {bestStreak}{' '}
              <span className="text-xs font-bold text-text-secondary">
                {bestStreak === 1 ? 'Day' : 'Days'}
              </span>
            </div>
          </div>
        </div>

        {/* Lifetime Devotion Totals */}
        <div className="grid grid-cols-2 items-center pt-1 border-t border-border">
          <div className="pr-4 pt-3">
            <span className="text-[10px] font-bold uppercase tracking-widest text-text-secondary block mb-0.5">
              Total Devotion
            </span>
            <div className="text-2xl sm:text-3xl font-black font-mono-tabular tracking-tight text-text-primary">
              {formatDuration(stats.totalMinutes)}
            </div>
            <span className="text-[10px] text-text-muted font-medium">
              {stats.completedSessions} verified sessions
            </span>
          </div>

          <div className="pl-4 pt-3 border-l border-border space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 font-bold text-[#234537] dark:text-emerald-400">
                <HandsPraying size={14} weight="fill" />
                <span>Prayer</span>
              </span>
              <span className="font-mono font-black text-text-primary">
                {formatDuration(stats.prayerMinutes)}
              </span>
            </div>

            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 font-bold text-[#B38F24] dark:text-[#FBBF24]">
                <BookOpen size={14} weight="bold" />
                <span>Study</span>
              </span>
              <span className="font-mono font-black text-text-primary">
                {formatDuration(stats.studyMinutes)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 3. Next Milestone Progress Highlight */}
      {nextBadge && (
        <div className="rounded-3xl bg-[#141414] dark:bg-[#1C1813] text-white border border-[#FBBF24]/35 p-5 space-y-3 shadow-md">
          <div className="flex items-center justify-between gap-2">
            <div className="space-y-0.5">
              <span className="text-[10px] font-black uppercase tracking-widest text-[#FBBF24]">
                Next Consistency Badge
              </span>
              <h2 className="text-sm font-black tracking-tight">{nextBadge.title}</h2>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-[#FBBF24]/20 border border-[#FBBF24]/40 text-[#FBBF24] text-xs font-mono font-black">
              {Math.min(nextBadge.targetDays, stats.currentStreakDays)} / {nextBadge.targetDays} days
            </span>
          </div>

          <div className="w-full h-2.5 rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full rounded-full bg-[#FBBF24] transition-all duration-500"
              style={{
                width: `${Math.min(
                  100,
                  Math.round((stats.currentStreakDays / nextBadge.targetDays) * 100)
                )}%`,
              }}
            />
          </div>

          <p className="text-[11px] text-white/70 leading-relaxed">
            {nextBadge.targetDays - Math.min(nextBadge.targetDays, stats.currentStreakDays) === 1
              ? 'Just 1 more day of meeting your daily prayer & study targets to unlock this badge permanently!'
              : `${nextBadge.targetDays - Math.min(nextBadge.targetDays, stats.currentStreakDays)} days left on your current streak to unlock permanently.`}
          </p>
        </div>
      )}

      {/* 4. Consistency Streak Badges */}
      <div className="space-y-6 pt-1">
        {/* A. Permanently Unlocked Badges */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Trophy size={16} className="text-[#FBBF24]" />
              <h2 className="text-xs font-black uppercase tracking-wider text-text-primary">
                Unlocked Badges ({earnedBadges.length}/{STREAK_BADGES.length})
              </h2>
            </div>
            {earnedBadges.length > 0 && (
              <span className="text-[10px] font-bold text-[#FBBF24] uppercase tracking-wider flex items-center gap-1">
                <CheckCircle size={12} weight="fill" />
                <span>Kept Forever</span>
              </span>
            )}
          </div>

          {earnedBadges.length === 0 ? (
            <div className="p-6 rounded-2xl border-2 border-dashed border-border bg-card/60 text-center space-y-1.5">
              <p className="text-xs font-bold text-text-primary">No streak badges unlocked yet</p>
              <p className="text-[11px] text-text-secondary max-w-xs mx-auto">
                Meet your daily Prayer &amp; Study targets 3 days in a row to permanently unlock your first badge.
              </p>
            </div>
          ) : (
            <div className="grid gap-3">
              {earnedBadges.map((badge) => {
                const IconComponent = badge.icon
                return (
                  <div
                    key={badge.id}
                    className="p-4 rounded-2xl bg-[#0E0E0E] dark:bg-white/95 text-white dark:text-[#0E0E0E] border border-[#262626] dark:border-white/20 shadow-lg relative overflow-hidden flex items-center justify-between gap-3.5"
                  >
                    <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-[#FBBF24]/20 via-transparent to-transparent pointer-events-none" />

                    <div className="flex items-center gap-3.5 min-w-0 flex-1 relative z-10">
                      <div className="w-12 h-12 rounded-xl bg-card/10 dark:bg-black/10 border border-[#FBBF24]/40 flex items-center justify-center text-[#FBBF24] shrink-0">
                        <IconComponent size={24} weight="fill" />
                      </div>

                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-xs font-black text-white dark:text-[#0E0E0E] tracking-tight">
                            {badge.title}
                          </h3>
                          <span className="px-2 py-0.5 rounded-full bg-[#FBBF24]/20 border border-[#FBBF24]/40 text-[#FBBF24] dark:text-[#B45309] text-[9px] font-extrabold uppercase">
                            Unlocked
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-300 dark:text-neutral-700 leading-snug">
                          {badge.description}
                        </p>
                      </div>
                    </div>

                    {allowShareMilestones && (
                      <button
                        type="button"
                        onClick={() =>
                          router.push(
                            `/square?compose=true&intent=testimony&verse=${encodeURIComponent(
                              `🏆 Praise God! I unlocked the "${badge.title}" consistency milestone on FaithSync!`
                            )}`
                          )
                        }
                        className="relative z-10 p-2 rounded-xl bg-white/10 dark:bg-black/10 hover:bg-white/20 dark:hover:bg-black/20 text-white dark:text-[#0E0E0E] transition-colors shrink-0 cursor-pointer"
                        title="Share milestone to Community Square"
                      >
                        <ShareNetwork size={16} />
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* B. Upcoming Locked Badges with Progress Bars */}
        {lockedBadges.length > 0 && (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Lock size={16} className="text-text-muted" />
              <h2 className="text-xs font-black uppercase tracking-wider text-text-secondary">
                Upcoming Badges ({lockedBadges.length})
              </h2>
            </div>

            <div className="grid gap-3">
              {lockedBadges.map((badge) => {
                const progressDays = Math.min(badge.targetDays, bestStreak)
                const pct = Math.min(100, Math.round((progressDays / badge.targetDays) * 100))

                return (
                  <div
                    key={badge.id}
                    className="faith-card p-4 bg-card border border-border rounded-2xl space-y-2.5"
                  >
                    <div className="flex items-center gap-3.5">
                      <div className="w-11 h-11 rounded-xl bg-subtle border border-border flex items-center justify-center text-text-muted shrink-0">
                        <Lock size={18} />
                      </div>

                      <div className="flex-1 min-w-0 space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-xs font-extrabold text-text-primary truncate">
                            {badge.title}
                          </h3>
                          <span className="text-[10px] font-mono font-bold text-text-secondary shrink-0">
                            {progressDays} / {badge.targetDays}d
                          </span>
                        </div>
                        <p className="text-[11px] text-text-secondary leading-snug">
                          {badge.description}
                        </p>
                      </div>
                    </div>

                    <div className="w-full h-1.5 rounded-full bg-subtle overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#FBBF24]/80 transition-all duration-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
