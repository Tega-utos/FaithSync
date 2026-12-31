import { createClient } from '@/lib/supabase/client'
import { invalidateMemoryCache } from '@/lib/cache/clientCache'
import { calculateUserStreak } from '@/lib/utils/streak'

export type HighlightColor = 'gold' | 'sage' | 'amber' | 'rose'

export const HIGHLIGHT_PALETTE: Record<
  HighlightColor,
  {
    label: string
    meaning: string
    swatch: string
    bgClass: string
    borderClass: string
    badgeClass: string
  }
> = {
  gold: {
    label: 'Gold',
    meaning: 'Promise',
    swatch: 'bg-[#FBBF24]',
    bgClass: 'bg-[#FBBF24]/20 dark:bg-[#FBBF24]/20',
    borderClass: 'border-l-[3px] border-[#FBBF24]',
    badgeClass: 'bg-[#FBBF24]/20 text-[#926B0B] dark:text-[#FBBF24] border-[#FBBF24]/40',
  },
  sage: {
    label: 'Sage',
    meaning: 'Action',
    swatch: 'bg-emerald-500',
    bgClass: 'bg-emerald-500/15 dark:bg-emerald-500/20',
    borderClass: 'border-l-[3px] border-emerald-500',
    badgeClass: 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/35',
  },
  amber: {
    label: 'Amber',
    meaning: 'Key Truth',
    swatch: 'bg-orange-400',
    bgClass: 'bg-orange-400/15 dark:bg-orange-400/20',
    borderClass: 'border-l-[3px] border-orange-400',
    badgeClass: 'bg-orange-400/15 text-orange-800 dark:text-orange-300 border-orange-400/35',
  },
  rose: {
    label: 'Rose',
    meaning: 'Prayer',
    swatch: 'bg-rose-400',
    bgClass: 'bg-rose-400/15 dark:bg-rose-400/20',
    borderClass: 'border-l-[3px] border-rose-400',
    badgeClass: 'bg-rose-400/15 text-rose-800 dark:text-rose-300 border-rose-400/35',
  },
}

export interface BibleHighlight {
  id: string
  book: string
  chapter: number
  verse: number
  text: string
  color: HighlightColor
  version: string
  createdAt: string
}

export interface BibleBookmark {
  id: string
  book: string
  chapter: number
  verse?: number
  text?: string
  label?: string
  version: string
  createdAt: string
}

export interface BibleStudyNote {
  id: string
  book: string
  chapter: number
  verse?: number
  reference: string
  verseText?: string
  content: string
  isSessionReflection?: boolean
  sessionMinutes?: number
  createdAt: string
  updatedAt: string
}

export interface LastReadPosition {
  book: string
  chapter: number
  version: string
  updatedAt: string
}

export interface StudyHistoryEntry {
  id: string
  startedAt: string
  endedAt: string | null
  durationSeconds: number
  targetDurationSeconds: number
  isComplete: boolean
  reflection: string | null
}

export interface PersistedBibleStudyPayload {
  highlights: BibleHighlight[]
  bookmarks: BibleBookmark[]
  notes: BibleStudyNote[]
  lastRead: LastReadPosition
}

export interface BibleStudyState extends PersistedBibleStudyPayload {
  dailyStudyTargetMins: number
  todayStudyMins: number
  studyHistory: StudyHistoryEntry[]
  preferredVersion: string
}

const LOCAL_STORAGE_KEY = 'faithsync_bible_study_v1'

export const DEFAULT_LAST_READ: LastReadPosition = {
  book: 'Romans',
  chapter: 8,
  version: 'web',
  updatedAt: new Date(0).toISOString(),
}

export function readLocalStudyCache(): Partial<PersistedBibleStudyPayload> | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY)
    if (!raw) return null
    return JSON.parse(raw)
  } catch {
    return null
  }
}

export function writeLocalStudyCache(payload: PersistedBibleStudyPayload) {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(payload))
  } catch {}
}

export async function loadBibleStudyState(): Promise<{
  userId: string | null
  state: BibleStudyState
}> {
  const local = readLocalStudyCache()
  const fallbackState: BibleStudyState = {
    highlights: Array.isArray(local?.highlights) ? local!.highlights : [],
    bookmarks: Array.isArray(local?.bookmarks) ? local!.bookmarks : [],
    notes: Array.isArray(local?.notes) ? local!.notes : [],
    lastRead: local?.lastRead || DEFAULT_LAST_READ,
    dailyStudyTargetMins: 15,
    todayStudyMins: 0,
    studyHistory: [],
    preferredVersion: local?.lastRead?.version || 'web',
  }

  try {
    const supabase = createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return { userId: null, state: fallbackState }
    }

    const [profileRes, sessionsRes] = await Promise.all([
      supabase
        .from('profiles')
        .select('preferred_bible_version, preferences')
        .eq('id', user.id)
        .maybeSingle(),
      (supabase.from('sessions') as any)
        .select('id, type, duration_seconds, target_duration_seconds, is_complete, reflection, started_at, ended_at')
        .eq('user_id', user.id)
        .in('type', ['study', 'word'])
        .order('started_at', { ascending: false })
        .limit(40),
    ])

    const prefs = (profileRes.data?.preferences as any) || {}
    const stored: Partial<PersistedBibleStudyPayload> = prefs.bible_study || {}
    const preferredVersion =
      profileRes.data?.preferred_bible_version ||
      stored.lastRead?.version ||
      fallbackState.preferredVersion ||
      'web'

    // Migrate legacy preferences.bible_highlights ({ "Romans_8": [1, 28] }) if needed
    let highlights: BibleHighlight[] = Array.isArray(stored.highlights)
      ? stored.highlights
      : fallbackState.highlights

    if (highlights.length === 0 && prefs.bible_highlights && typeof prefs.bible_highlights === 'object') {
      const migrated: BibleHighlight[] = []
      for (const [key, verseNums] of Object.entries(prefs.bible_highlights)) {
        if (!Array.isArray(verseNums)) continue
        const parts = key.split('_')
        const chapter = Number(parts.pop())
        const book = parts.join('_')
        if (!book || !Number.isFinite(chapter)) continue
        for (const v of verseNums) {
          if (typeof v === 'number') {
            migrated.push({
              id: `hl-${book}-${chapter}-${v}`,
              book,
              chapter,
              verse: v,
              text: '',
              color: 'gold',
              version: preferredVersion,
              createdAt: new Date().toISOString(),
            })
          }
        }
      }
      if (migrated.length > 0) highlights = migrated
    }

    const bookmarks: BibleBookmark[] = Array.isArray(stored.bookmarks)
      ? stored.bookmarks
      : fallbackState.bookmarks

    const notes: BibleStudyNote[] = Array.isArray(stored.notes)
      ? stored.notes
      : fallbackState.notes

    const lastRead: LastReadPosition = stored.lastRead?.book
      ? stored.lastRead
      : { ...fallbackState.lastRead, version: preferredVersion }

    const dailyStudyTargetMins =
      Number(
        prefs?.studyTarget ||
        prefs?.wordTarget ||
        prefs?.targets?.study ||
        prefs?.targets?.study_minutes ||
        prefs?.targets?.word_minutes
      ) || 15

    const startOfToday = new Date()
    startOfToday.setHours(0, 0, 0, 0)
    const startOfTodayMs = startOfToday.getTime()

    const studyRows = sessionsRes.data || []
    let todayStudySecs = 0
    const studyHistory: StudyHistoryEntry[] = studyRows.map((s: any) => {
      const secs = Number(s.duration_seconds) || 0
      if (s.started_at && new Date(s.started_at).getTime() >= startOfTodayMs) {
        todayStudySecs += secs
      }
      return {
        id: s.id,
        startedAt: s.started_at,
        endedAt: s.ended_at || null,
        durationSeconds: secs,
        targetDurationSeconds: Number(s.target_duration_seconds) || dailyStudyTargetMins * 60,
        isComplete: Boolean(s.is_complete),
        reflection: s.reflection || null,
      }
    })

    const nextPayload: PersistedBibleStudyPayload = {
      highlights,
      bookmarks,
      notes,
      lastRead,
    }
    writeLocalStudyCache(nextPayload)

    return {
      userId: user.id,
      state: {
        ...nextPayload,
        dailyStudyTargetMins,
        todayStudyMins: Math.floor(todayStudySecs / 60),
        studyHistory,
        preferredVersion,
      },
    }
  } catch (err) {
    console.warn('loadBibleStudyState fallback:', err)
    return { userId: null, state: fallbackState }
  }
}

export async function persistBibleStudyData(
  userId: string | null,
  payload: PersistedBibleStudyPayload
): Promise<void> {
  writeLocalStudyCache(payload)
  if (!userId) return

  try {
    const supabase = createClient()
    const { data: prof } = await supabase
      .from('profiles')
      .select('preferences')
      .eq('id', userId)
      .maybeSingle()

    const currentPrefs = (prof?.preferences as any) || {}
    await supabase
      .from('profiles')
      .update({
        preferences: {
          ...currentPrefs,
          bible_study: payload,
        },
      })
      .eq('id', userId)
  } catch (err) {
    console.warn('persistBibleStudyData note:', err)
  }
}

export async function logTimedStudySession(params: {
  userId: string | null
  durationSeconds: number
  targetDurationSeconds: number
  startedAt: string
  endedAt: string
  chaptersRead: string[]
  reflection?: string
}): Promise<{ sessionId: string | null; creditedMins: number }> {
  const safeDuration = Math.max(1, Math.floor(params.durationSeconds))
  const creditedMins = Math.max(1, Math.round(safeDuration / 60))

  if (!params.userId) {
    return { sessionId: null, creditedMins }
  }

  const chapterSummary =
    params.chaptersRead.length > 0
      ? `Studied ${params.chaptersRead.join(', ')}`
      : 'Bible Study Session'
  const fullReflection = params.reflection?.trim()
    ? `${chapterSummary} — ${params.reflection.trim()}`
    : chapterSummary

  let sessionId: string | null = null
  try {
    const supabase = createClient()
    const isComplete = safeDuration >= params.targetDurationSeconds

    const { data: inserted } = await (supabase.from('sessions') as any)
      .insert({
        user_id: params.userId,
        type: 'study',
        duration_seconds: safeDuration,
        target_duration_seconds: params.targetDurationSeconds,
        is_complete: isComplete,
        reflection: fullReflection,
        started_at: params.startedAt,
        ended_at: params.endedAt,
      })
      .select('id')
      .maybeSingle()

    sessionId = inserted?.id || null

    // Update user_stats & streak so Dashboard rings reflect Study minutes immediately
    try {
      const { data: currentStats } = await (supabase.from('user_stats') as any)
        .select('total_devotion_mins, study_mins_today, total_sessions')
        .eq('user_id', params.userId)
        .maybeSingle()

      const updatedStreak = await calculateUserStreak(params.userId, supabase)

      if (currentStats) {
        await (supabase.from('user_stats') as any)
          .update({
            total_devotion_mins: (currentStats.total_devotion_mins || 0) + creditedMins,
            study_mins_today: (currentStats.study_mins_today || 0) + creditedMins,
            total_sessions: (currentStats.total_sessions || 0) + 1,
            current_streak: updatedStreak,
            updated_at: params.endedAt,
          })
          .eq('user_id', params.userId)
      }
    } catch {}

    invalidateMemoryCache()
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('faithsync_session_updated'))
    }
  } catch (err) {
    console.error('logTimedStudySession error:', err)
  }

  return { sessionId, creditedMins }
}
