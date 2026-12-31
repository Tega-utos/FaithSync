'use client'

import React, { useState, useEffect } from 'react'
import {
  BookOpen,
  MagnifyingGlass,
  CaretLeft,
  CaretRight,
  X,
  CircleNotch,
  Check,
  BookmarkSimple,
} from '@phosphor-icons/react'
import {
  getChapter,
  getVerse,
  BIBLE_VERSIONS,
  ScriptureChapterResult,
} from '@/lib/scripture'

export interface LiveSessionBibleReaderProps {
  initialReference?: string
  isOpen: boolean
  onClose: () => void
  onVerseSelect?: (ref: string, verseText?: string) => void
}

const FULL_BIBLE_BOOKS: Array<{ name: string; chapters: number }> = [
  // Old Testament (39 books)
  { name: 'Genesis', chapters: 50 },
  { name: 'Exodus', chapters: 40 },
  { name: 'Leviticus', chapters: 27 },
  { name: 'Numbers', chapters: 36 },
  { name: 'Deuteronomy', chapters: 34 },
  { name: 'Joshua', chapters: 24 },
  { name: 'Judges', chapters: 21 },
  { name: 'Ruth', chapters: 4 },
  { name: '1 Samuel', chapters: 31 },
  { name: '2 Samuel', chapters: 24 },
  { name: '1 Kings', chapters: 22 },
  { name: '2 Kings', chapters: 25 },
  { name: '1 Chronicles', chapters: 29 },
  { name: '2 Chronicles', chapters: 36 },
  { name: 'Ezra', chapters: 10 },
  { name: 'Nehemiah', chapters: 13 },
  { name: 'Esther', chapters: 10 },
  { name: 'Job', chapters: 42 },
  { name: 'Psalms', chapters: 150 },
  { name: 'Proverbs', chapters: 31 },
  { name: 'Ecclesiastes', chapters: 12 },
  { name: 'Song of Solomon', chapters: 8 },
  { name: 'Isaiah', chapters: 66 },
  { name: 'Jeremiah', chapters: 52 },
  { name: 'Lamentations', chapters: 5 },
  { name: 'Ezekiel', chapters: 48 },
  { name: 'Daniel', chapters: 12 },
  { name: 'Hosea', chapters: 14 },
  { name: 'Joel', chapters: 3 },
  { name: 'Amos', chapters: 9 },
  { name: 'Obadiah', chapters: 1 },
  { name: 'Jonah', chapters: 4 },
  { name: 'Micah', chapters: 7 },
  { name: 'Nahum', chapters: 3 },
  { name: 'Habakkuk', chapters: 3 },
  { name: 'Zephaniah', chapters: 3 },
  { name: 'Haggai', chapters: 2 },
  { name: 'Zechariah', chapters: 14 },
  { name: 'Malachi', chapters: 4 },
  // New Testament (27 books)
  { name: 'Matthew', chapters: 28 },
  { name: 'Mark', chapters: 16 },
  { name: 'Luke', chapters: 24 },
  { name: 'John', chapters: 21 },
  { name: 'Acts', chapters: 28 },
  { name: 'Romans', chapters: 16 },
  { name: '1 Corinthians', chapters: 16 },
  { name: '2 Corinthians', chapters: 13 },
  { name: 'Galatians', chapters: 6 },
  { name: 'Ephesians', chapters: 6 },
  { name: 'Philippians', chapters: 4 },
  { name: 'Colossians', chapters: 4 },
  { name: '1 Thessalonians', chapters: 5 },
  { name: '2 Thessalonians', chapters: 3 },
  { name: '1 Timothy', chapters: 6 },
  { name: '2 Timothy', chapters: 4 },
  { name: 'Titus', chapters: 3 },
  { name: 'Philemon', chapters: 1 },
  { name: 'Hebrews', chapters: 13 },
  { name: 'James', chapters: 5 },
  { name: '1 Peter', chapters: 5 },
  { name: '2 Peter', chapters: 3 },
  { name: '1 John', chapters: 5 },
  { name: '2 John', chapters: 1 },
  { name: '3 John', chapters: 1 },
  { name: 'Jude', chapters: 1 },
  { name: 'Revelation', chapters: 22 },
]

function parseBookAndChapter(rawRef?: string): { book: string; chapter: number } {
  if (!rawRef) return { book: 'John', chapter: 1 }
  // Match leading book name + chapter number (e.g. "1 Corinthians 13:4-8", "Psalm 23", "Hebrews 11 - Faith")
  const match = rawRef.trim().match(/^((?:[1-3]\s+)?[A-Za-z]+(?:\s+of\s+[A-Za-z]+)?)\s+(\d+)/i)
  if (match) {
    let rawBook = match[1].trim()
    const chap = Math.max(1, parseInt(match[2], 10) || 1)
    if (rawBook.toLowerCase() === 'psalm') rawBook = 'Psalms'
    const found = FULL_BIBLE_BOOKS.find(
      (b) => b.name.toLowerCase() === rawBook.toLowerCase()
    )
    if (found) {
      return { book: found.name, chapter: Math.min(chap, found.chapters) }
    }
  }
  return { book: 'John', chapter: 1 }
}

export function LiveSessionBibleReader({
  initialReference = 'John 1',
  isOpen,
  onClose,
  onVerseSelect,
}: LiveSessionBibleReaderProps) {
  const initialParsed = parseBookAndChapter(initialReference)
  const [selectedBook, setSelectedBook] = useState<string>(initialParsed.book)
  const [selectedChapter, setSelectedChapter] = useState<number>(initialParsed.chapter)
  const [searchInput, setSearchInput] = useState<string>('')
  const [selectedVersion, setSelectedVersion] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      try {
        return localStorage.getItem('faithsync_preferred_bible_version') || 'niv'
      } catch {}
    }
    return 'niv'
  })
  const [fontSize, setFontSize] = useState<'sm' | 'base' | 'lg'>('base')
  const [chapterData, setChapterData] = useState<ScriptureChapterResult | null>(null)
  const [loading, setLoading] = useState<boolean>(false)
  const [error, setError] = useState<string | null>(null)
  const [copiedRef, setCopiedRef] = useState<string | null>(null)

  const currentBookObj =
    FULL_BIBLE_BOOKS.find((b) => b.name === selectedBook) || FULL_BIBLE_BOOKS[42] // John
  const totalChapters = currentBookObj.chapters

  useEffect(() => {
    if (initialReference) {
      const parsed = parseBookAndChapter(initialReference)
      setSelectedBook(parsed.book)
      setSelectedChapter(parsed.chapter)
    }
  }, [initialReference])

  useEffect(() => {
    if (!isOpen) return

    let isMounted = true
    setLoading(true)
    setError(null)

    getChapter(selectedBook, selectedChapter, selectedVersion)
      .then((data) => {
        if (isMounted) {
          setChapterData(data)
          setLoading(false)
        }
      })
      .catch(async () => {
        // Fallback to getVerse for full chapter reference if getChapter fails
        try {
          const fallback = await getVerse(`${selectedBook} ${selectedChapter}`, selectedVersion)
          if (isMounted) {
            setChapterData({
              book: selectedBook,
              chapter: selectedChapter,
              version: selectedVersion,
              versionLabel: fallback.versionLabel || selectedVersion.toUpperCase(),
              verses: fallback.verses?.length
                ? fallback.verses
                : [{ verse: 1, text: fallback.text }],
            })
            setLoading(false)
          }
        } catch (err: any) {
          if (isMounted) {
            setError(err?.message || 'Unable to load scripture chapter.')
            setLoading(false)
          }
        }
      })

    return () => {
      isMounted = false
    }
  }, [selectedBook, selectedChapter, selectedVersion, isOpen])

  if (!isOpen) return null

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault()
    if (!searchInput.trim()) return
    const parsed = parseBookAndChapter(searchInput.trim())
    setSelectedBook(parsed.book)
    setSelectedChapter(parsed.chapter)
    setSearchInput('')
  }

  const handleCopyChapter = () => {
    if (!chapterData?.verses?.length) return
    const fullText = chapterData.verses.map((v) => `${v.verse}. ${v.text}`).join('\n')
    const refTitle = `${selectedBook} ${selectedChapter}`
    navigator.clipboard.writeText(`${refTitle} (${chapterData.versionLabel || selectedVersion.toUpperCase()}):\n${fullText}`)
    setCopiedRef(refTitle)
    setTimeout(() => setCopiedRef(null), 2500)
  }

  return (
    <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-md p-0 sm:p-4 animate-in fade-in">
      <div className="relative w-full max-w-2xl bg-surface border border-border rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col max-h-[90vh] h-full animate-in slide-in-from-bottom-6 duration-300">
        {/* Top Header */}
        <div className="flex items-center justify-between p-4 border-b border-border shrink-0 bg-card rounded-t-3xl">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#0E0E0E] text-[#FBBF24] flex items-center justify-center shadow-xs">
              <BookOpen size={18} weight="bold" />
            </div>
            <div>
              <h3 className="text-sm font-black text-text-primary tracking-tight">
                Holy Bible
              </h3>
              <p className="text-[10px] text-text-secondary font-medium">
                Full 66 Books • In-Session Reader
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Version Selector */}
            <select
              value={selectedVersion}
              onChange={(e) => setSelectedVersion(e.target.value)}
              className="px-2.5 py-1 bg-surface border border-border rounded-xl text-xs font-bold text-text-primary focus:outline-none focus:border-[#FBBF24] cursor-pointer shadow-2xs"
            >
              {BIBLE_VERSIONS.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.shortName}
                </option>
              ))}
            </select>

            {/* Font Size Toggle */}
            <div className="flex items-center bg-surface border border-border rounded-xl p-0.5 shadow-2xs">
              {(['sm', 'base', 'lg'] as const).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => setFontSize(sz)}
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-bold cursor-pointer ${
                    fontSize === sz
                      ? 'bg-[#0E0E0E] dark:bg-white/90 text-white dark:text-[#0E0E0E]'
                      : 'text-text-secondary'
                  }`}
                >
                  {sz === 'sm' ? 'A-' : sz === 'base' ? 'A' : 'A+'}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-full text-text-secondary hover:text-text-primary hover:bg-surface transition-colors cursor-pointer"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Full 66-Book + Chapter Selector & Quick Reference Search */}
        <div className="p-3.5 border-b border-border bg-card space-y-2.5 shrink-0">
          <div className="grid grid-cols-12 gap-2">
            <select
              value={selectedBook}
              onChange={(e) => {
                setSelectedBook(e.target.value)
                setSelectedChapter(1)
              }}
              className="col-span-7 px-3 py-2 bg-surface border border-border rounded-xl text-xs font-bold text-text-primary focus:outline-none focus:border-[#FBBF24] cursor-pointer"
            >
              <optgroup label="Old Testament">
                {FULL_BIBLE_BOOKS.slice(0, 39).map((b) => (
                  <option key={b.name} value={b.name}>
                    {b.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="New Testament">
                {FULL_BIBLE_BOOKS.slice(39).map((b) => (
                  <option key={b.name} value={b.name}>
                    {b.name}
                  </option>
                ))}
              </optgroup>
            </select>

            <select
              value={selectedChapter}
              onChange={(e) => setSelectedChapter(Number(e.target.value))}
              className="col-span-5 px-3 py-2 bg-surface border border-border rounded-xl text-xs font-bold text-text-primary focus:outline-none focus:border-[#FBBF24] cursor-pointer"
            >
              {Array.from({ length: totalChapters }, (_, i) => i + 1).map((ch) => (
                <option key={ch} value={ch}>
                  Chapter {ch}
                </option>
              ))}
            </select>
          </div>

          <form onSubmit={handleSearch} className="flex gap-2">
            <div className="relative flex-1">
              <MagnifyingGlass
                size={15}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-text-secondary"
              />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Jump to passage (e.g. Psalm 91, Romans 8, Isaiah 40)"
                className="w-full pl-9 pr-4 py-2 bg-surface border border-border rounded-xl text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:border-[#FBBF24]"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 bg-[#0E0E0E] dark:bg-[#FBBF24] text-white dark:text-[#1A1610] rounded-xl text-xs font-black hover:opacity-90 transition-all cursor-pointer"
            >
              Go
            </button>
          </form>
        </div>

        {/* Full Chapter Scripture Content */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4 font-serif">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-20 text-center space-y-2">
              <CircleNotch size={24} className="animate-spin text-[#FBBF24]" />
              <p className="text-xs text-text-secondary font-sans">
                Loading {selectedBook} {selectedChapter}...
              </p>
            </div>
          ) : error ? (
            <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs font-sans text-center space-y-2">
              <p className="font-bold">{error}</p>
              <p className="text-[11px] opacity-80">
                Try another chapter or switch Bible translation above.
              </p>
            </div>
          ) : chapterData ? (
            <div className="space-y-4">
              {/* Chapter Title Bar */}
              <div className="flex items-center justify-between pb-2 border-b border-border/80 font-sans">
                <div>
                  <h2 className="text-lg sm:text-xl font-black text-text-primary tracking-tight">
                    {selectedBook} {selectedChapter}
                  </h2>
                  <span className="text-[10px] font-bold text-[#FBBF24] bg-[#0E0E0E] px-2 py-0.5 rounded-md">
                    {chapterData.versionLabel || selectedVersion.toUpperCase()} • {chapterData.verses.length} verses
                  </span>
                </div>

                <button
                  type="button"
                  onClick={handleCopyChapter}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-card border border-border text-xs font-bold text-text-primary hover:border-[#FBBF24] shadow-2xs transition-all cursor-pointer"
                >
                  {copiedRef ? (
                    <>
                      <Check size={14} className="text-emerald-600" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <BookmarkSimple size={14} className="text-[#FBBF24]" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>

              {/* Full Numbered Verses */}
              <div
                className={`space-y-3 text-text-primary leading-relaxed ${
                  fontSize === 'sm'
                    ? 'text-sm'
                    : fontSize === 'lg'
                    ? 'text-lg leading-loose'
                    : 'text-base'
                }`}
              >
                {chapterData.verses.map((v) => {
                  const verseRef = `${selectedBook} ${selectedChapter}:${v.verse}`
                  return (
                    <p
                      key={v.verse}
                      onClick={() => onVerseSelect?.(verseRef, v.text)}
                      className={
                        onVerseSelect
                          ? 'hover:bg-amber-500/10 rounded-lg px-1.5 py-0.5 -mx-1.5 cursor-pointer transition-colors'
                          : ''
                      }
                    >
                      <sup className="text-[11px] font-sans font-black text-[#D97706] dark:text-[#FBBF24] mr-1.5 select-none">
                        {v.verse}
                      </sup>
                      <span>{v.text}</span>
                    </p>
                  )
                })}
              </div>
            </div>
          ) : null}
        </div>

        {/* Chapter Pagination Footer */}
        <div className="p-3 border-t border-border bg-card flex items-center justify-between shrink-0 rounded-b-none sm:rounded-b-3xl">
          <button
            type="button"
            disabled={selectedChapter <= 1}
            onClick={() => setSelectedChapter((c) => Math.max(1, c - 1))}
            className="px-3.5 py-2 rounded-xl bg-surface border border-border text-xs font-bold text-text-primary flex items-center gap-1 disabled:opacity-40 cursor-pointer hover:border-[#FBBF24] transition-colors"
          >
            <CaretLeft size={14} weight="bold" />
            <span>Prev Chapter</span>
          </button>

          <span className="text-[11px] font-bold text-text-secondary">
            {selectedBook} {selectedChapter} / {totalChapters}
          </span>

          <button
            type="button"
            disabled={selectedChapter >= totalChapters}
            onClick={() => setSelectedChapter((c) => Math.min(totalChapters, c + 1))}
            className="px-3.5 py-2 rounded-xl bg-surface border border-border text-xs font-bold text-text-primary flex items-center gap-1 disabled:opacity-40 cursor-pointer hover:border-[#FBBF24] transition-colors"
          >
            <span>Next Chapter</span>
            <CaretRight size={14} weight="bold" />
          </button>
        </div>
      </div>
    </div>
  )
}
