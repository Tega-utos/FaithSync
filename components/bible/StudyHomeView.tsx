'use client'

import React from 'react'
import Link from 'next/link'
import {
  BookOpen,
  Play,
  BookmarkSimple,
  Highlighter,
  NotePencil,
  Clock,
  CheckCircle,
  ArrowRight,
  Sparkle,
} from '@phosphor-icons/react'
import {
  BibleBookmark,
  BibleHighlight,
  BibleStudyNote,
  LastReadPosition,
  StudyHistoryEntry,
} from '@/features/bible/services/studyService'

interface StudyHomeViewProps {
  lastRead: LastReadPosition
  dailyStudyTargetMins: number
  todayStudyMins: number
  notes: BibleStudyNote[]
  highlights: BibleHighlight[]
  bookmarks: BibleBookmark[]
  studyHistory: StudyHistoryEntry[]
  isStudyTimerActive: boolean
  formattedTimer: string
  onResumeReading: (book: string, chapter: number, startTimer: boolean) => void
  onSwitchTab: (tab: 'home' | 'reader' | 'journal' | 'bookmarks') => void
}

export function StudyHomeView({
  lastRead,
  dailyStudyTargetMins,
  todayStudyMins,
  notes,
  highlights,
  bookmarks,
  studyHistory,
  isStudyTimerActive,
  formattedTimer,
  onResumeReading,
  onSwitchTab,
}: StudyHomeViewProps) {
  const progressPct = Math.min(100, Math.round((todayStudyMins / Math.max(1, dailyStudyTargetMins)) * 100))
  const latestNote = notes[0] || null
  const recentBookmarks = bookmarks.slice(0, 4)

  const formatSessionDate = (iso: string) => {
    try {
      const d = new Date(iso)
      const today = new Date()
      if (d.toDateString() === today.toDateString()) {
        return `Today • ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
      }
      return d.toLocaleDateString([], { month: 'short', day: 'numeric' })
    } catch {
      return 'Recently'
    }
  }

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {/* 1. Continue Studying Hero Card */}
      <div className="rounded-3xl bg-[#141414] dark:bg-[#1C1813] text-white border border-[#FBBF24]/30 p-5 sm:p-6 shadow-lg space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-[#FBBF24]">
              <BookOpen size={13} weight="fill" />
              <span>Continue Studying</span>
            </span>
            <h2 className="font-serif text-2xl sm:text-3xl font-bold tracking-tight text-white">
              {lastRead.book} {lastRead.chapter}
            </h2>
            <p className="text-xs text-white/65">
              Pick up right where you left off in the Word.
            </p>
          </div>
          {isStudyTimerActive && (
            <span className="px-2.5 py-1 rounded-full bg-[#FBBF24]/20 border border-[#FBBF24]/40 text-[#FBBF24] text-[11px] font-mono font-black flex items-center gap-1.5 shrink-0">
              <span className="w-2 h-2 rounded-full bg-[#FBBF24] animate-ping" />
              {formattedTimer}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => onResumeReading(lastRead.book, lastRead.chapter, true)}
            className="flex-1 sm:flex-none px-4 py-2.5 rounded-2xl bg-[#FBBF24] hover:bg-[#F59E0B] text-[#1A1610] text-xs font-black flex items-center justify-center gap-2 shadow-md transition-all active:scale-95 cursor-pointer"
          >
            <Play size={14} weight="fill" />
            <span>{isStudyTimerActive ? 'Return to Timed Study' : 'Resume & Start Study'}</span>
          </button>

          <button
            type="button"
            onClick={() => onResumeReading(lastRead.book, lastRead.chapter, false)}
            className="flex-1 sm:flex-none px-4 py-2.5 rounded-2xl bg-white/10 hover:bg-white/15 text-white border border-white/15 text-xs font-bold flex items-center justify-center gap-2 transition-all active:scale-95 cursor-pointer"
          >
            <BookOpen size={14} weight="bold" />
            <span>Just Read</span>
          </button>
        </div>
      </div>

      {/* 2. Today's Study Progress + Quick Sanctuary Counters */}
      <div className="rounded-3xl bg-card border border-border p-4 sm:p-5 space-y-4 shadow-2xs">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-[10px] font-black uppercase tracking-widest text-text-muted">
              Today&apos;s Study Goal
            </p>
            <p className="text-sm font-extrabold text-text-primary mt-0.5">
              {todayStudyMins} / {dailyStudyTargetMins} min
              {todayStudyMins >= dailyStudyTargetMins && (
                <span className="ml-2 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                  Target Met ✓
                </span>
              )}
            </p>
          </div>
          <span className="text-xs font-mono font-black text-[#B38F24] dark:text-[#FBBF24]">
            {progressPct}%
          </span>
        </div>

        <div className="w-full h-2 rounded-full bg-subtle overflow-hidden">
          <div
            className="h-full rounded-full bg-[#FBBF24] transition-all duration-500"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="grid grid-cols-3 gap-2 pt-1">
          <button
            type="button"
            onClick={() => onSwitchTab('journal')}
            className="p-3 rounded-2xl bg-surface border border-border/70 hover:border-[#FBBF24]/60 transition-all text-left cursor-pointer"
          >
            <NotePencil size={16} weight="bold" className="text-[#FBBF24] mb-1" />
            <p className="text-base font-black text-text-primary">{notes.length}</p>
            <p className="text-[10px] font-bold text-text-secondary">Study Notes</p>
          </button>

          <button
            type="button"
            onClick={() => onSwitchTab('journal')}
            className="p-3 rounded-2xl bg-surface border border-border/70 hover:border-[#FBBF24]/60 transition-all text-left cursor-pointer"
          >
            <Highlighter size={16} weight="bold" className="text-emerald-600 dark:text-emerald-400 mb-1" />
            <p className="text-base font-black text-text-primary">{highlights.length}</p>
            <p className="text-[10px] font-bold text-text-secondary">Highlights</p>
          </button>

          <button
            type="button"
            onClick={() => onSwitchTab('bookmarks')}
            className="p-3 rounded-2xl bg-surface border border-border/70 hover:border-[#FBBF24]/60 transition-all text-left cursor-pointer"
          >
            <BookmarkSimple size={16} weight="bold" className="text-amber-500 mb-1" />
            <p className="text-base font-black text-text-primary">{bookmarks.length}</p>
            <p className="text-[10px] font-bold text-text-secondary">Bookmarks</p>
          </button>
        </div>
      </div>

      {/* 3. Latest Study Note Preview */}
      {latestNote && (
        <div className="rounded-3xl bg-card border border-border p-4 sm:p-5 space-y-2.5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-widest text-text-muted flex items-center gap-1.5">
              <Sparkle size={12} weight="fill" className="text-[#FBBF24]" />
              <span>Latest Journal Note</span>
            </span>
            <button
              type="button"
              onClick={() => onSwitchTab('journal')}
              className="text-[11px] font-bold text-[#B38F24] dark:text-[#FBBF24] hover:underline flex items-center gap-1 cursor-pointer"
            >
              <span>Open Journal</span>
              <ArrowRight size={12} weight="bold" />
            </button>
          </div>
          <button
            type="button"
            onClick={() => onResumeReading(latestNote.book, latestNote.chapter, false)}
            className="w-full text-left p-3.5 rounded-2xl bg-surface border border-border/70 hover:border-[#FBBF24]/60 transition-all space-y-1.5 cursor-pointer"
          >
            <p className="text-xs font-extrabold text-[#B38F24] dark:text-[#FBBF24]">
              {latestNote.reference}
            </p>
            <p className="text-xs text-text-primary leading-relaxed line-clamp-3">
              {latestNote.content}
            </p>
          </button>
        </div>
      )}

      {/* 4. Recent Bookmarks Strip */}
      {recentBookmarks.length > 0 && (
        <div className="rounded-3xl bg-card border border-border p-4 sm:p-5 space-y-3 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-widest text-text-muted">
              Saved Bookmarks
            </span>
            <button
              type="button"
              onClick={() => onSwitchTab('bookmarks')}
              className="text-[11px] font-bold text-[#B38F24] dark:text-[#FBBF24] hover:underline flex items-center gap-1 cursor-pointer"
            >
              <span>View All</span>
              <ArrowRight size={12} weight="bold" />
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {recentBookmarks.map((bm) => (
              <button
                key={bm.id}
                type="button"
                onClick={() => onResumeReading(bm.book, bm.chapter, false)}
                className="px-3 py-1.5 rounded-xl bg-surface border border-border hover:border-[#FBBF24] text-xs font-bold text-text-primary flex items-center gap-1.5 transition-all cursor-pointer"
              >
                <BookmarkSimple size={13} weight="fill" className="text-[#FBBF24]" />
                <span>
                  {bm.book} {bm.chapter}
                  {bm.verse ? `:${bm.verse}` : ''}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 5. Study History (Synced with Devotion Ledger) */}
      <div className="rounded-3xl bg-card border border-border p-4 sm:p-5 space-y-3 shadow-2xs">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Clock size={14} weight="bold" className="text-[#FBBF24]" />
            <span className="text-xs font-black text-text-primary">Study History</span>
          </div>
          <Link
            href="/history"
            className="text-[11px] font-bold text-[#B38F24] dark:text-[#FBBF24] hover:underline flex items-center gap-1"
          >
            <span>Devotion Ledger</span>
            <ArrowRight size={12} weight="bold" />
          </Link>
        </div>

        {studyHistory.length === 0 ? (
          <div className="py-6 text-center space-y-1.5">
            <p className="text-xs font-bold text-text-primary">No timed study sessions yet</p>
            <p className="text-[11px] text-text-secondary max-w-xs mx-auto">
              Tap <strong>Resume &amp; Start Study</strong> above to log your first focused Bible study session.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {studyHistory.slice(0, 6).map((item) => {
              const mins = Math.max(1, Math.round(item.durationSeconds / 60))
              return (
                <div
                  key={item.id}
                  className="p-3 rounded-2xl bg-surface border border-border/60 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-extrabold text-text-primary">
                        {mins} min study
                      </span>
                      {item.isComplete && (
                        <CheckCircle size={13} weight="fill" className="text-emerald-500 shrink-0" />
                      )}
                    </div>
                    {item.reflection && (
                      <p className="text-[11px] text-text-secondary leading-snug line-clamp-2">
                        {item.reflection}
                      </p>
                    )}
                    <p className="text-[10px] font-mono text-text-muted">
                      {formatSessionDate(item.startedAt)}
                    </p>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
