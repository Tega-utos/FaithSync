'use client'

import useSWR, { mutate as globalMutate } from 'swr'
import { createClient } from '@/lib/supabase/client'
import { calculateUserStreak } from '@/lib/utils/streak'
import { getLocalDateKey } from '@/lib/utils/date'

export const MILESTONES_CACHE_KEY = 'milestones_data'

export interface MilestoneStats {
  completedSessions: number
  totalMinutes: number
  currentStreakDays: number
  longestStreakDays: number
  prayerMinutes: number
  studyMinutes: number
}

const defaultStats: MilestoneStats = {
  completedSessions: 0,
  totalMinutes: 0,
  currentStreakDays: 0,
  longestStreakDays: 0,
  prayerMinutes: 0,
  studyMinutes: 0,
}

function computeLongestConsecutiveDays(dateKeys: string[]): number {
  if (dateKeys.length === 0) return 0
  const uniqueSorted = Array.from(new Set(dateKeys)).sort()
  let longest = 1
  let run = 1

  for (let i = 1; i < uniqueSorted.length; i++) {
    const prev = new Date(`${uniqueSorted[i - 1]}T00:00:00`)
    const curr = new Date(`${uniqueSorted[i]}T00:00:00`)
    const diffDays = Math.round((curr.getTime() - prev.getTime()) / (24 * 60 * 60 * 1000))
    if (diffDays === 1) {
      run += 1
      if (run > longest) longest = run
    } else if (diffDays > 1) {
      run = 1
    }
  }
  return longest
}

export async function fetchMilestonesData(): Promise<MilestoneStats | null> {
  const supabase = createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) return null

  const [sessionsRes, profileRes, realStreak] = await Promise.all([
    supabase
      .from('sessions')
      .select('type, duration_seconds, target_duration_seconds, is_complete, started_at, created_at')
      .eq('user_id', user.id)
      .order('started_at', { ascending: false }),
    supabase
      .from('profiles')
      .select('preferences')
      .eq('id', user.id)
      .maybeSingle(),
    calculateUserStreak(user.id, supabase),
  ])

  const allSessions = (sessionsRes.data || []).filter((s: any) => s.type !== 'group')
  const prefs = (profileRes.data?.preferences as any) || {}
  const savedLongest = Number(prefs?.longest_streak_days) || 0
  const prayerTargetMins = Number(prefs?.targets?.prayer_minutes) || 15
  const studyTargetMins = Number(prefs?.targets?.study_minutes || prefs?.targets?.word_minutes) || 15

  const verifiedSessions = allSessions.filter(
    (s: any) => s.is_complete || (s.duration_seconds && s.duration_seconds > 0)
  )

  let totalPrayerSecs = 0
  let totalStudySecs = 0
  const dailyTotals: Record<string, { prayerSecs: number; studySecs: number }> = {}

  allSessions.forEach((s: any) => {
    const secs = Number(s.duration_seconds) || 0
    if (secs <= 0) return
    const dateKey = getLocalDateKey(new Date(s.started_at || s.created_at))
    if (!dailyTotals[dateKey]) {
      dailyTotals[dateKey] = { prayerSecs: 0, studySecs: 0 }
    }
    if (s.type === 'prayer') {
      totalPrayerSecs += secs
      dailyTotals[dateKey].prayerSecs += secs
    } else if (s.type === 'study' || s.type === 'word') {
      totalStudySecs += secs
      dailyTotals[dateKey].studySecs += secs
    }
  })

  // Collect all dates where the believer met their dual daily targets (plus recorded completed_dates)
  const completedDateKeys: string[] = Object.keys(prefs?.completed_dates || {})
  for (const [dateKey, totals] of Object.entries(dailyTotals)) {
    const pMins = Math.floor(totals.prayerSecs / 60)
    const sMins = Math.floor(totals.studySecs / 60)
    if (pMins >= prayerTargetMins && sMins >= studyTargetMins) {
      completedDateKeys.push(dateKey)
    }
  }

  const computedLongest = computeLongestConsecutiveDays(completedDateKeys)
  const longestStreakDays = Math.max(savedLongest, computedLongest, realStreak)

  // Persist highest-ever longest streak so earned badges are never lost
  if (longestStreakDays > savedLongest) {
    try {
      await supabase
        .from('profiles')
        .update({
          preferences: {
            ...prefs,
            longest_streak_days: longestStreakDays,
          },
        })
        .eq('id', user.id)
    } catch {}
  }

  const pMins = Math.floor(totalPrayerSecs / 60)
  const sMins = Math.floor(totalStudySecs / 60)

  return {
    completedSessions: verifiedSessions.length,
    totalMinutes: pMins + sMins,
    currentStreakDays: realStreak,
    longestStreakDays,
    prayerMinutes: pMins,
    studyMinutes: sMins,
  }
}

export function useMilestonesData() {
  const { data, error, isLoading, isValidating, mutate } = useSWR<MilestoneStats | null>(
    MILESTONES_CACHE_KEY,
    fetchMilestonesData,
    {
      revalidateOnFocus: true,
      revalidateOnReconnect: true,
      dedupingInterval: 8_000,
      keepPreviousData: true,
    }
  )

  return {
    stats: data || defaultStats,
    error,
    isLoading: isLoading && !data,
    isValidating,
    mutate,
  }
}

export function invalidateMilestonesData() {
  globalMutate(MILESTONES_CACHE_KEY)
}
