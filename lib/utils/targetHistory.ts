import { getLocalDateKey } from '@/lib/utils/date'

/**
 * Target History & Historical Consistency Engine
 * 
 * Ensures that whenever a user adjusts their daily target,
 * past days retain the targets that were in effect on those days.
 * Past completed records and streaks are never broken retroactively.
 */

export interface TargetEntry {
  effectiveFrom: string // 'YYYY-MM-DD'
  prayerTarget: number
  studyTarget: number
}

export interface DayTargetResolution {
  prayerTarget: number
  studyTarget: number
  isFixed?: boolean
}

export interface DaySessionMetrics {
  prayerMins?: number
  studyMins?: number
  recordedPrayerTarget?: number
  recordedStudyTarget?: number
  hasCompletedPrayerSession?: boolean
  hasCompletedStudySession?: boolean
}

/**
 * Resolves the prayer & study target for a given dateKey ('YYYY-MM-DD').
 * Uses historical targets if available, or recorded completed dates,
 * guaranteeing future target adjustments do not retroactively alter past records.
 */
export function getTargetsForDate(
  dateKey: string,
  prefs: any,
  defaultPrayer = 15,
  defaultStudy = 15,
  dayMetrics?: DaySessionMetrics
): DayTargetResolution {
  const todayKey = getLocalDateKey()
  const isPastDay = dateKey < todayKey

  const currentPrayer =
    Number(
      prefs?.prayerTarget ||
      prefs?.targets?.prayer ||
      prefs?.targets?.prayer_minutes ||
      defaultPrayer
    ) || 15
  const currentStudy =
    Number(
      prefs?.studyTarget ||
      prefs?.wordTarget ||
      prefs?.targets?.study ||
      prefs?.targets?.study_minutes ||
      prefs?.targets?.word_minutes ||
      defaultStudy
    ) || 15

  // TODAY (or future): ALWAYS honor the user's active configured targets
  if (!isPastDay) {
    return { prayerTarget: currentPrayer, studyTarget: currentStudy, isFixed: false }
  }

  if (!prefs) {
    return { prayerTarget: currentPrayer, studyTarget: currentStudy, isFixed: true }
  }

  // 1. Check timeline target history first (authoritative configured daily target in effect on dateKey)
  const history: TargetEntry[] = prefs.target_history || prefs.targetHistory || []
  if (history.length > 0) {
    const sorted = [...history].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))

    if (dateKey < sorted[0].effectiveFrom) {
      return {
        prayerTarget: sorted[0].prayerTarget || currentPrayer,
        studyTarget: sorted[0].studyTarget || currentStudy,
        isFixed: true,
      }
    }

    let activeEntry: TargetEntry | null = null
    for (const entry of sorted) {
      if (entry.effectiveFrom <= dateKey) {
        activeEntry = entry
      } else {
        break
      }
    }

    if (activeEntry) {
      return {
        prayerTarget: activeEntry.prayerTarget || currentPrayer,
        studyTarget: activeEntry.studyTarget || currentStudy,
        isFixed: true,
      }
    }
  }

  // 2. Check explicitly locked daily targets for that past day (never overridden by individual short session timers!)
  const lockedRecord =
    prefs.daily_targets?.[dateKey] ||
    prefs.dailyTargets?.[dateKey] ||
    prefs.completed_dates?.[dateKey] ||
    prefs.completedDates?.[dateKey] ||
    prefs.daily_targets_history?.[dateKey]

  if (lockedRecord && lockedRecord.prayerTarget && lockedRecord.studyTarget) {
    return {
      prayerTarget: lockedRecord.prayerTarget,
      studyTarget: lockedRecord.studyTarget,
      isFixed: true,
    }
  }

  // 3. Fallback for past days with no separate target_history: use the user's configured daily targets
  // (NEVER shrink to 15m from a single short session's target_duration_seconds)
  return {
    prayerTarget: currentPrayer,
    studyTarget: currentStudy,
    isFixed: true,
  }
}

/**
 * Records a new target change effective from effectiveDate.
 * Preserves past target history, daily_targets, and locked completed dates so past days retain their historical targets.
 */
export function updateTargetHistory(
  prefs: any,
  newPrayerTarget: number,
  newStudyTarget: number,
  effectiveDate: string,
  completedDatesToLock?: Record<string, { prayerTarget: number; studyTarget: number; isFixed?: boolean }>,
  dailyTargetsToLock?: Record<string, { prayerTarget: number; studyTarget: number; isFixed?: boolean }>
): any {
  const currentHistory: TargetEntry[] = [
    ...(prefs?.target_history || prefs?.targetHistory || []),
  ]

  const oldPrayer =
    prefs?.prayerTarget || prefs?.targets?.prayer || 15
  const oldStudy =
    prefs?.studyTarget || prefs?.wordTarget || prefs?.targets?.study || 15

  // If no history exists, seed initial target from the beginning of time
  if (currentHistory.length === 0) {
    currentHistory.push({
      effectiveFrom: '2020-01-01',
      prayerTarget: oldPrayer,
      studyTarget: oldStudy,
    })
  }

  // Remove any existing entry for the exact same effectiveDate
  const filtered = currentHistory.filter((h) => h.effectiveFrom !== effectiveDate)
  filtered.push({
    effectiveFrom: effectiveDate,
    prayerTarget: newPrayerTarget,
    studyTarget: newStudyTarget,
  })

  // Sort ascending
  filtered.sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))

  const completed_dates = {
    ...(prefs?.completed_dates || {}),
    ...(prefs?.completedDates || {}),
    ...(completedDatesToLock || {}),
  }

  const daily_targets = {
    ...(prefs?.daily_targets || {}),
    ...(prefs?.dailyTargets || {}),
    ...(dailyTargetsToLock || {}),
    ...completed_dates,
  }

  return {
    ...prefs,
    prayerTarget: newPrayerTarget,
    studyTarget: newStudyTarget,
    wordTarget: newStudyTarget,
    targets: {
      prayer: newPrayerTarget,
      study: newStudyTarget,
      word: newStudyTarget,
    },
    target_history: filtered,
    targetHistory: filtered,
    daily_targets,
    dailyTargets: daily_targets,
    completed_dates,
    completedDates: completed_dates,
  }
}
