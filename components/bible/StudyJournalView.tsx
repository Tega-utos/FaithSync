'use client'

import React, { useMemo, useState } from 'react'
import {
  MagnifyingGlass,
  NotePencil,
  Highlighter,
  Trash,
  BookOpen,
  Plus,
  X,
  Check,
} from '@phosphor-icons/react'
import {
  BibleHighlight,
  BibleStudyNote,
  HIGHLIGHT_PALETTE,
  HighlightColor,
} from '@/features/bible/services/studyService'

interface StudyJournalViewProps {
  notes: BibleStudyNote[]
  highlights: BibleHighlight[]
  currentBook: string
  currentChapter: number
  onOpenPassage: (book: string, chapter: number) => void
  onAddNote: (note: {
    book: string
    chapter: number
    verse?: number
    reference: string
    verseText?: string
    content: string
  }) => void
  onUpdateNote: (id: string, content: string) => void
  onDeleteNote: (id: string) => void
  onRemoveHighlight: (id: string) => void
}

export function StudyJournalView({
  notes,
  highlights,
  currentBook,
  currentChapter,
  onOpenPassage,
  onAddNote,
  onUpdateNote,
  onDeleteNote,
  onRemoveHighlight,
}: StudyJournalViewProps) {
  const [searchQuery, setSearchQuery] = useState('')
  const [filterType, setFilterType] = useState<'all' | 'notes' | 'highlights'>('all')
  const [colorFilter, setColorFilter] = useState<HighlightColor | 'all'>('all')

  // Quick Add General Study Note Modal/Inline state
  const [isComposing, setIsComposing] = useState(false)
  const [newNoteText, setNewNoteText] = useState('')

  // Inline Edit Note state
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null)
  const [editingText, setEditingText] = useState('')

  const q = searchQuery.trim().toLowerCase()

  const filteredNotes = useMemo(() => {
    if (filterType === 'highlights') return []
    return notes.filter((n) => {
      if (!q) return true
      return (
        n.content.toLowerCase().includes(q) ||
        n.reference.toLowerCase().includes(q) ||
        n.book.toLowerCase().includes(q) ||
        (n.verseText || '').toLowerCase().includes(q)
      )
    })
  }, [notes, filterType, q])

  const filteredHighlights = useMemo(() => {
    if (filterType === 'notes') return []
    return highlights.filter((h) => {
      if (colorFilter !== 'all' && h.color !== colorFilter) return false
      if (!q) return true
      const ref = `${h.book} ${h.chapter}:${h.verse}`.toLowerCase()
      return ref.includes(q) || h.text.toLowerCase().includes(q)
    })
  }, [highlights, filterType, colorFilter, q])

  const combinedFeed = useMemo(() => {
    const items: Array<
      | { kind: 'note'; createdAt: string; data: BibleStudyNote }
      | { kind: 'highlight'; createdAt: string; data: BibleHighlight }
    > = [
      ...filteredNotes.map((n) => ({ kind: 'note' as const, createdAt: n.createdAt, data: n })),
      ...filteredHighlights.map((h) => ({ kind: 'highlight' as const, createdAt: h.createdAt, data: h })),
    ]
    return items.sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    )
  }, [filteredNotes, filteredHighlights])

  const handleSaveNewNote = () => {
    if (!newNoteText.trim()) return
    onAddNote({
      book: currentBook,
      chapter: currentChapter,
      reference: `${currentBook} ${currentChapter}`,
      content: newNoteText.trim(),
    })
    setNewNoteText('')
    setIsComposing(false)
  }

  return (
    <div className="space-y-4 animate-in fade-in duration-200">
      {/* Search Bar + New Note Button */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <MagnifyingGlass
            size={15}
            className="absolute left-3.5 top-1/2 -translate-y-1/2 text-text-muted"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search saved notes, verses, or books..."
            className="w-full pl-9 pr-8 py-2.5 rounded-2xl bg-card border border-border text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:border-[#FBBF24] transition-all"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-text-muted hover:text-text-primary cursor-pointer"
              aria-label="Clear search"
            >
              <X size={13} />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => setIsComposing((prev) => !prev)}
          className="px-3.5 py-2.5 rounded-2xl bg-[#141414] dark:bg-[#FBBF24] text-white dark:text-[#1A1610] text-xs font-extrabold flex items-center gap-1.5 shrink-0 shadow-xs hover:opacity-90 transition-all cursor-pointer"
        >
          <Plus size={14} weight="bold" />
          <span className="hidden xs:inline">New Note</span>
        </button>
      </div>

      {/* Inline New Note Box */}
      {isComposing && (
        <div className="rounded-3xl bg-card border border-[#FBBF24]/50 p-4 space-y-3 shadow-sm animate-in zoom-in-95 duration-150">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black text-[#B38F24] dark:text-[#FBBF24]">
              New Note • {currentBook} {currentChapter}
            </span>
            <button
              type="button"
              onClick={() => setIsComposing(false)}
              className="p-1 text-text-muted hover:text-text-primary cursor-pointer"
            >
              <X size={14} />
            </button>
          </div>
          <textarea
            rows={3}
            value={newNoteText}
            onChange={(e) => setNewNoteText(e.target.value)}
            placeholder="Write what stood out to you in this passage..."
            className="w-full p-3 rounded-2xl bg-surface border border-border text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:border-[#FBBF24] resize-none"
            autoFocus
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsComposing(false)}
              className="px-3 py-1.5 rounded-xl bg-surface border border-border text-xs font-bold text-text-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSaveNewNote}
              disabled={!newNoteText.trim()}
              className="px-4 py-1.5 rounded-xl bg-[#FBBF24] text-[#1A1610] text-xs font-black disabled:opacity-40 cursor-pointer"
            >
              Save Note
            </button>
          </div>
        </div>
      )}

      {/* Filter Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {[
            { id: 'all', label: `All (${notes.length + highlights.length})` },
            { id: 'notes', label: `Notes (${notes.length})` },
            { id: 'highlights', label: `Highlights (${highlights.length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterType(tab.id as any)}
              className={`px-3 py-1.5 rounded-full text-[11px] font-bold transition-all cursor-pointer ${
                filterType === tab.id
                  ? 'bg-[#141414] text-white dark:bg-[#FBBF24] dark:text-[#1A1610]'
                  : 'bg-card border border-border text-text-secondary hover:border-[#FBBF24]/50'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Highlight Color Filter */}
        {filterType !== 'notes' && highlights.length > 0 && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setColorFilter('all')}
              className={`px-2 py-1 rounded-full text-[10px] font-bold cursor-pointer ${
                colorFilter === 'all'
                  ? 'bg-subtle text-text-primary'
                  : 'text-text-muted hover:text-text-primary'
              }`}
            >
              All colors
            </button>
            {(Object.keys(HIGHLIGHT_PALETTE) as HighlightColor[]).map((color) => (
              <button
                key={color}
                type="button"
                onClick={() => setColorFilter(colorFilter === color ? 'all' : color)}
                title={`${HIGHLIGHT_PALETTE[color].label} (${HIGHLIGHT_PALETTE[color].meaning})`}
                className={`w-5 h-5 rounded-full ${HIGHLIGHT_PALETTE[color].swatch} transition-transform cursor-pointer ${
                  colorFilter === color ? 'ring-2 ring-offset-2 ring-text-primary scale-110' : 'opacity-70 hover:opacity-100'
                }`}
              />
            ))}
          </div>
        )}
      </div>

      {/* Combined Journal Feed */}
      {combinedFeed.length === 0 ? (
        <div className="rounded-3xl bg-card border border-border py-12 px-5 text-center space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-[#FBBF24]/15 text-[#FBBF24] flex items-center justify-center mx-auto">
            <NotePencil size={22} weight="bold" />
          </div>
          <p className="text-sm font-black text-text-primary">
            {q ? 'No matching notes or highlights' : 'Your Study Journal is ready'}
          </p>
          <p className="text-xs text-text-secondary max-w-xs mx-auto leading-relaxed">
            {q
              ? 'Try another keyword or clear your search filter.'
              : 'Tap any verse in the Bible Reader to highlight it or jot down a personal study note.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {combinedFeed.map((entry) => {
            if (entry.kind === 'note') {
              const note = entry.data
              const isEditing = editingNoteId === note.id
              return (
                <div
                  key={note.id}
                  className="rounded-3xl bg-card border border-border p-4 space-y-2.5 shadow-2xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenPassage(note.book, note.chapter)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[#FBBF24]/15 text-[#926B0B] dark:text-[#FBBF24] text-[11px] font-black hover:bg-[#FBBF24]/25 transition-colors cursor-pointer"
                    >
                      <BookOpen size={12} weight="bold" />
                      <span>{note.reference}</span>
                    </button>

                    <div className="flex items-center gap-1.5">
                      {note.isSessionReflection && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 text-[9px] font-black uppercase tracking-wider">
                          Study Reflection
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setEditingNoteId(note.id)
                          setEditingText(note.content)
                        }}
                        className="p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-subtle cursor-pointer"
                        title="Edit note"
                      >
                        <NotePencil size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteNote(note.id)}
                        className="p-1.5 rounded-lg text-text-muted hover:text-rose-500 hover:bg-subtle cursor-pointer"
                        title="Delete note"
                      >
                        <Trash size={13} />
                      </button>
                    </div>
                  </div>

                  {note.verseText && (
                    <p className="text-xs italic font-serif text-text-secondary bg-surface px-3 py-2 rounded-xl border border-border/60 leading-relaxed">
                      &ldquo;{note.verseText}&rdquo;
                    </p>
                  )}

                  {isEditing ? (
                    <div className="space-y-2">
                      <textarea
                        rows={3}
                        value={editingText}
                        onChange={(e) => setEditingText(e.target.value)}
                        className="w-full p-2.5 rounded-xl bg-surface border border-[#FBBF24] text-xs text-text-primary focus:outline-none resize-none"
                      />
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingNoteId(null)}
                          className="px-2.5 py-1 rounded-lg text-[11px] font-bold text-text-secondary cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (editingText.trim()) onUpdateNote(note.id, editingText.trim())
                            setEditingNoteId(null)
                          }}
                          className="px-3 py-1 rounded-lg bg-[#FBBF24] text-[#1A1610] text-[11px] font-black flex items-center gap-1 cursor-pointer"
                        >
                          <Check size={12} weight="bold" />
                          <span>Save</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-text-primary leading-relaxed whitespace-pre-line">
                      {note.content}
                    </p>
                  )}

                  <p className="text-[10px] font-mono text-text-muted">
                    {new Date(note.createdAt).toLocaleDateString([], {
                      month: 'short',
                      day: 'numeric',
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                  </p>
                </div>
              )
            }

            // Highlight Card
            const hl = entry.data
            const palette = HIGHLIGHT_PALETTE[hl.color] || HIGHLIGHT_PALETTE.gold
            return (
              <div
                key={hl.id}
                className={`rounded-3xl bg-card border border-border p-4 space-y-2 shadow-2xs ${palette.borderClass}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenPassage(hl.book, hl.chapter)}
                      className="text-xs font-black text-text-primary hover:text-[#B38F24] dark:hover:text-[#FBBF24] flex items-center gap-1 cursor-pointer"
                    >
                      <Highlighter size={13} weight="fill" className="text-[#FBBF24]" />
                      <span>
                        {hl.book} {hl.chapter}:{hl.verse}
                      </span>
                    </button>
                    <span
                      className={`px-2 py-0.5 rounded-full border text-[9px] font-black uppercase tracking-wider ${palette.badgeClass}`}
                    >
                      {palette.meaning}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => onRemoveHighlight(hl.id)}
                    className="p-1.5 rounded-lg text-text-muted hover:text-rose-500 hover:bg-subtle cursor-pointer"
                    title="Remove highlight"
                  >
                    <Trash size={13} />
                  </button>
                </div>

                {hl.text && (
                  <p className="text-xs font-serif italic text-text-primary leading-relaxed">
                    &ldquo;{hl.text}&rdquo;
                  </p>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
