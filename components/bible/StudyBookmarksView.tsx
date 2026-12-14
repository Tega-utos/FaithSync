'use client'

import React from 'react'
import { BookmarkSimple, BookOpen, Trash } from '@phosphor-icons/react'
import { BibleBookmark } from '@/features/bible/services/studyService'

interface StudyBookmarksViewProps {
  bookmarks: BibleBookmark[]
  onOpenPassage: (book: string, chapter: number) => void
  onRemoveBookmark: (id: string) => void
}

export function StudyBookmarksView({
  bookmarks,
  onOpenPassage,
  onRemoveBookmark,
}: StudyBookmarksViewProps) {
  if (bookmarks.length === 0) {
    return (
      <div className="rounded-3xl bg-card border border-border py-14 px-5 text-center space-y-2.5 animate-in fade-in duration-200">
        <div className="w-12 h-12 rounded-2xl bg-[#FBBF24]/15 text-[#FBBF24] flex items-center justify-center mx-auto">
          <BookmarkSimple size={24} weight="fill" />
        </div>
        <p className="text-sm font-black text-text-primary">No bookmarks yet</p>
        <p className="text-xs text-text-secondary max-w-xs mx-auto leading-relaxed">
          Tap the bookmark icon in the Bible Reader header to save a chapter, or tap any verse to bookmark it for quick return.
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-3 animate-in fade-in duration-200">
      {bookmarks.map((bm) => {
        const ref = `${bm.book} ${bm.chapter}${bm.verse ? `:${bm.verse}` : ''}`
        return (
          <div
            key={bm.id}
            className="rounded-3xl bg-card border border-border p-4 flex items-start justify-between gap-3 shadow-2xs hover:border-[#FBBF24]/50 transition-all"
          >
            <button
              type="button"
              onClick={() => onOpenPassage(bm.book, bm.chapter)}
              className="flex-1 text-left space-y-1.5 min-w-0 cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <BookmarkSimple size={15} weight="fill" className="text-[#FBBF24] shrink-0" />
                <span className="text-xs font-black text-text-primary">{ref}</span>
                {bm.version && (
                  <span className="px-1.5 py-0.5 rounded bg-subtle text-[9px] font-mono font-bold uppercase text-text-muted">
                    {bm.version}
                  </span>
                )}
              </div>
              {bm.text && (
                <p className="text-xs font-serif italic text-text-secondary leading-relaxed line-clamp-2">
                  &ldquo;{bm.text}&rdquo;
                </p>
              )}
              <p className="text-[10px] font-mono text-text-muted">
                Saved {new Date(bm.createdAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}
              </p>
            </button>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => onOpenPassage(bm.book, bm.chapter)}
                className="px-2.5 py-1.5 rounded-xl bg-surface border border-border hover:border-[#FBBF24] text-[11px] font-bold text-text-primary flex items-center gap-1 cursor-pointer"
              >
                <BookOpen size={12} weight="bold" />
                <span>Open</span>
              </button>
              <button
                type="button"
                onClick={() => onRemoveBookmark(bm.id)}
                className="p-1.5 rounded-xl text-text-muted hover:text-rose-500 hover:bg-subtle cursor-pointer"
                title="Remove bookmark"
              >
                <Trash size={14} />
              </button>
            </div>
          </div>
        )
      })}
    </div>
  )
}
