'use client'

import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import {
  CaretLeft,
  CaretRight,
  BookOpen,
  MagnifyingGlass,
  Copy,
  ShareNetwork,
  BookmarkSimple,
  Check,
  X,
  HandsPraying,
  CircleNotch,
  Play,
  Pause,
  Stop,
  NotePencil,
  House,
  MusicNotes,
} from '@phosphor-icons/react'
import { useTimer, TimerSessionData } from '@/context/TimerContext'
import { SessionSummaryModal } from '@/components/session/SessionSummaryModal'
import { StudyMusicPlayer } from '@/components/audio/StudyMusicPlayer'
import { BIBLE_VERSIONS, getChapter, getVerse, setUserPreferredBibleVersion } from '@/lib/scripture'
import {
  BibleBookmark,
  BibleHighlight,
  BibleStudyNote,
  DEFAULT_LAST_READ,
  HIGHLIGHT_PALETTE,
  HighlightColor,
  LastReadPosition,
  StudyHistoryEntry,
  loadBibleStudyState,
  persistBibleStudyData,
} from '@/features/bible/services/studyService'
import { StudyHomeView } from '@/components/bible/StudyHomeView'
import { StudyJournalView } from '@/components/bible/StudyJournalView'
import { StudyBookmarksView } from '@/components/bible/StudyBookmarksView'

const BIBLE_BOOKS = [
  // Old Testament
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
  // New Testament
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

const FONT_SIZES = [14, 16, 18, 20, 24, 28]

type StudyTab = 'home' | 'reader' | 'journal' | 'bookmarks'

export default function BiblePage() {
  const router = useRouter()
  const { session, formattedTime, startTimer, pauseTimer, resumeTimer, stopTimer } = useTimer()

  const [activeTab, setActiveTab] = useState<StudyTab>('home')
  const [userId, setUserId] = useState<string | null>(null)
  const [studyLoaded, setStudyLoaded] = useState(false)

  // Persisted Study Sanctuary state
  const [highlights, setHighlights] = useState<BibleHighlight[]>([])
  const [bookmarks, setBookmarks] = useState<BibleBookmark[]>([])
  const [notes, setNotes] = useState<BibleStudyNote[]>([])
  const [lastRead, setLastRead] = useState<LastReadPosition>(DEFAULT_LAST_READ)
  const [dailyStudyTargetMins, setDailyStudyTargetMins] = useState(15)
  const [todayStudyMins, setTodayStudyMins] = useState(0)
  const [studyHistory, setStudyHistory] = useState<StudyHistoryEntry[]>([])

  // Reader state
  const [selectedBook, setSelectedBook] = useState('Romans')
  const [selectedChapter, setSelectedChapter] = useState(8)
  const [selectedVersion, setSelectedVersion] = useState('web')
  const [fontSizeIndex, setFontSizeIndex] = useState(2) // Default 18px
  const [verses, setVerses] = useState<{ verse: number; text: string }[]>([])
  const [loadingChapter, setLoadingChapter] = useState(true)

  // Interactive Verse Selection + Note Composer
  const [selectedVerse, setSelectedVerse] = useState<{ verse: number; text: string } | null>(null)
  const [isVerseNoteOpen, setIsVerseNoteOpen] = useState(false)
  const [verseNoteDraft, setVerseNoteDraft] = useState('')
  const [toast, setToast] = useState<string | null>(null)

  // Chapters touched during active study timer
  const [sessionChapters, setSessionChapters] = useState<string[]>([])

  // Standard Clock-In Session Summary Modal & Study Music Mini-Player
  const [showSummary, setShowSummary] = useState(false)
  const [summaryData, setSummaryData] = useState<TimerSessionData | null>(null)
  const [isMusicPlayerOpen, setIsMusicPlayerOpen] = useState(false)

  // Auto-open Music Player after returning from YouTube OAuth connect
  useEffect(() => {
    if (typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    if (params.get('yt_connected') === '1') {
      setIsMusicPlayerOpen(true)
    }
  }, [])

  // Quick Jump Search Modal
  const [isJumpModalOpen, setIsJumpModalOpen] = useState(false)
  const [jumpQuery, setJumpQuery] = useState('')
  const [jumpSearching, setJumpSearching] = useState(false)
  const [jumpError, setJumpError] = useState<string | null>(null)

  const isStudyTimerActive = session.isActive && session.discipline === 'study'
  const currentBookObj = BIBLE_BOOKS.find((b) => b.name === selectedBook) || BIBLE_BOOKS[44]
  const totalChapters = currentBookObj.chapters
  const currentFontSize = FONT_SIZES[fontSizeIndex]
  const currentVersionObj = BIBLE_VERSIONS.find((v) => v.id === selectedVersion) || BIBLE_VERSIONS[0]

  const showToast = useCallback((msg: string) => {
    setToast(msg)
    setTimeout(() => setToast(null), 2400)
  }, [])

  // Load persisted Study Sanctuary data on mount
  useEffect(() => {
    let mounted = true
    async function init() {
      const { userId: uid, state } = await loadBibleStudyState()
      if (!mounted) return
      setUserId(uid)
      setHighlights(state.highlights)
      setBookmarks(state.bookmarks)
      setNotes(state.notes)
      setLastRead(state.lastRead)
      setSelectedBook(state.lastRead.book || 'Romans')
      setSelectedChapter(state.lastRead.chapter || 8)
      setSelectedVersion(state.preferredVersion || 'web')
      setDailyStudyTargetMins(state.dailyStudyTargetMins)
      setTodayStudyMins(state.todayStudyMins)
      setStudyHistory(state.studyHistory)
      setStudyLoaded(true)
    }
    init()
    return () => {
      mounted = false
    }
  }, [])

  // If a Study timer is already running when entering /bible, switch straight to Reader
  useEffect(() => {
    if (isStudyTimerActive && activeTab === 'home') {
      setActiveTab('reader')
    }
  }, [isStudyTimerActive])

  // Persist helper
  const syncStudyState = useCallback(
    (next: {
      highlights?: BibleHighlight[]
      bookmarks?: BibleBookmark[]
      notes?: BibleStudyNote[]
      lastRead?: LastReadPosition
    }) => {
      const payload = {
        highlights: next.highlights ?? highlights,
        bookmarks: next.bookmarks ?? bookmarks,
        notes: next.notes ?? notes,
        lastRead: next.lastRead ?? lastRead,
      }
      persistBibleStudyData(userId, payload)
    },
    [userId, highlights, bookmarks, notes, lastRead]
  )

  // Fetch chapter text whenever book/chapter/version changes
  useEffect(() => {
    let cancelled = false
    async function fetchChapter() {
      setLoadingChapter(true)
      setSelectedVerse(null)
      try {
        const result = await getChapter(selectedBook, selectedChapter, selectedVersion)
        if (!cancelled) setVerses(result.verses)
      } catch (err) {
        console.error('Bible fetch error:', err)
        if (!cancelled) setVerses([])
      } finally {
        if (!cancelled) setLoadingChapter(false)
      }
    }
    fetchChapter()
    return () => {
      cancelled = true
    }
  }, [selectedBook, selectedChapter, selectedVersion])

  // Update Continue Studying position when user opens a chapter in Reader
  useEffect(() => {
    if (!studyLoaded || activeTab !== 'reader') return
    const refLabel = `${selectedBook} ${selectedChapter}`
    if (isStudyTimerActive) {
      setSessionChapters((prev) => (prev.includes(refLabel) ? prev : [...prev, refLabel]))
    }
    if (
      lastRead.book !== selectedBook ||
      lastRead.chapter !== selectedChapter ||
      lastRead.version !== selectedVersion
    ) {
      const updatedPos: LastReadPosition = {
        book: selectedBook,
        chapter: selectedChapter,
        version: selectedVersion,
        updatedAt: new Date().toISOString(),
      }
      setLastRead(updatedPos)
      syncStudyState({ lastRead: updatedPos })
    }
  }, [studyLoaded, activeTab, selectedBook, selectedChapter, selectedVersion, isStudyTimerActive])

  // Current chapter highlight & note lookup maps
  const chapterHighlightsMap = useMemo(() => {
    const map = new Map<number, BibleHighlight>()
    highlights.forEach((h) => {
      if (h.book === selectedBook && h.chapter === selectedChapter) {
        map.set(h.verse, h)
      }
    })
    return map
  }, [highlights, selectedBook, selectedChapter])

  const chapterNotedVerses = useMemo(() => {
    const set = new Set<number>()
    notes.forEach((n) => {
      if (n.book === selectedBook && n.chapter === selectedChapter && n.verse) {
        set.add(n.verse)
      }
    })
    return set
  }, [notes, selectedBook, selectedChapter])

  const isCurrentChapterBookmarked = useMemo(
    () =>
      bookmarks.some(
        (b) => b.book === selectedBook && b.chapter === selectedChapter && !b.verse
      ),
    [bookmarks, selectedBook, selectedChapter]
  )

  const selectedVerseBookmark = useMemo(() => {
    if (!selectedVerse) return null
    return (
      bookmarks.find(
        (b) =>
          b.book === selectedBook &&
          b.chapter === selectedChapter &&
          b.verse === selectedVerse.verse
      ) || null
    )
  }, [bookmarks, selectedBook, selectedChapter, selectedVerse])

  // Handlers
  const handleVersionChange = (newVer: string) => {
    setSelectedVersion(newVer)
    setUserPreferredBibleVersion(newVer)
  }

  const handleOpenPassage = (book: string, chapter: number, startStudyNow = false) => {
    setSelectedBook(book)
    setSelectedChapter(chapter)
    setActiveTab('reader')
    if (startStudyNow && !isStudyTimerActive) {
      const refLabel = `${book} ${chapter}`
      setSessionChapters([refLabel])
      startTimer('study', 'stopwatch', dailyStudyTargetMins, `Studying ${refLabel}`)
      showToast(`Study timer started • ${refLabel}`)
    }
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }

  const handleStartStudyTimer = () => {
    const refLabel = `${selectedBook} ${selectedChapter}`
    setSessionChapters([refLabel])
    startTimer('study', 'stopwatch', dailyStudyTargetMins, `Studying ${refLabel}`)
    showToast(`Study timer started • ${refLabel}`)
  }

  const handleFinishStudyTimer = () => {
    const data = stopTimer()
    const chapters =
      sessionChapters.length > 0 ? sessionChapters : [`${selectedBook} ${selectedChapter}`]
    setSummaryData({
      ...data,
      focusText: data.focusText || `Studied ${chapters.join(', ')}`,
      verseReference: chapters.join(', '),
    })
    setShowSummary(true)
    setSessionChapters([])
  }

  const refreshStudyStats = useCallback(async () => {
    const { state } = await loadBibleStudyState()
    setTodayStudyMins(state.todayStudyMins)
    setStudyHistory(state.studyHistory)
  }, [])

  const handleSetVerseHighlight = (color: HighlightColor | null) => {
    if (!selectedVerse) return
    const existing = chapterHighlightsMap.get(selectedVerse.verse)
    let nextHighlights: BibleHighlight[]

    if (!color || (existing && existing.color === color)) {
      nextHighlights = highlights.filter(
        (h) =>
          !(
            h.book === selectedBook &&
            h.chapter === selectedChapter &&
            h.verse === selectedVerse.verse
          )
      )
      showToast('Highlight removed')
    } else {
      const entry: BibleHighlight = {
        id: existing?.id || `hl-${selectedBook}-${selectedChapter}-${selectedVerse.verse}-${Date.now()}`,
        book: selectedBook,
        chapter: selectedChapter,
        verse: selectedVerse.verse,
        text: selectedVerse.text,
        color,
        version: selectedVersion,
        createdAt: new Date().toISOString(),
      }
      nextHighlights = [
        entry,
        ...highlights.filter(
          (h) =>
            !(
              h.book === selectedBook &&
              h.chapter === selectedChapter &&
              h.verse === selectedVerse.verse
            )
        ),
      ]
      showToast(`Highlighted (${HIGHLIGHT_PALETTE[color].meaning})`)
    }

    setHighlights(nextHighlights)
    syncStudyState({ highlights: nextHighlights })
  }

  const handleToggleChapterBookmark = () => {
    let nextBookmarks: BibleBookmark[]
    if (isCurrentChapterBookmarked) {
      nextBookmarks = bookmarks.filter(
        (b) => !(b.book === selectedBook && b.chapter === selectedChapter && !b.verse)
      )
      showToast('Chapter bookmark removed')
    } else {
      const bm: BibleBookmark = {
        id: `bm-${selectedBook}-${selectedChapter}-${Date.now()}`,
        book: selectedBook,
        chapter: selectedChapter,
        version: selectedVersion,
        createdAt: new Date().toISOString(),
      }
      nextBookmarks = [bm, ...bookmarks]
      showToast(`Bookmarked ${selectedBook} ${selectedChapter}`)
    }
    setBookmarks(nextBookmarks)
    syncStudyState({ bookmarks: nextBookmarks })
  }

  const handleToggleVerseBookmark = () => {
    if (!selectedVerse) return
    let nextBookmarks: BibleBookmark[]
    if (selectedVerseBookmark) {
      nextBookmarks = bookmarks.filter((b) => b.id !== selectedVerseBookmark.id)
      showToast('Bookmark removed')
    } else {
      const bm: BibleBookmark = {
        id: `bm-${selectedBook}-${selectedChapter}-${selectedVerse.verse}-${Date.now()}`,
        book: selectedBook,
        chapter: selectedChapter,
        verse: selectedVerse.verse,
        text: selectedVerse.text,
        version: selectedVersion,
        createdAt: new Date().toISOString(),
      }
      nextBookmarks = [bm, ...bookmarks]
      showToast(`Bookmarked ${selectedBook} ${selectedChapter}:${selectedVerse.verse}`)
    }
    setBookmarks(nextBookmarks)
    syncStudyState({ bookmarks: nextBookmarks })
  }

  const handleAddNote = (input: {
    book: string
    chapter: number
    verse?: number
    reference: string
    verseText?: string
    content: string
  }) => {
    const nowIso = new Date().toISOString()
    const newNote: BibleStudyNote = {
      id: `note-${Date.now()}`,
      book: input.book,
      chapter: input.chapter,
      verse: input.verse,
      reference: input.reference,
      verseText: input.verseText,
      content: input.content,
      createdAt: nowIso,
      updatedAt: nowIso,
    }
    const nextNotes = [newNote, ...notes]
    setNotes(nextNotes)
    syncStudyState({ notes: nextNotes })
    showToast('Study note saved to Journal ✓')
  }

  const handleSaveVerseNote = () => {
    if (!selectedVerse || !verseNoteDraft.trim()) return
    handleAddNote({
      book: selectedBook,
      chapter: selectedChapter,
      verse: selectedVerse.verse,
      reference: `${selectedBook} ${selectedChapter}:${selectedVerse.verse}`,
      verseText: selectedVerse.text,
      content: verseNoteDraft.trim(),
    })
    setVerseNoteDraft('')
    setIsVerseNoteOpen(false)
    setSelectedVerse(null)
  }

  const handleUpdateNote = (id: string, content: string) => {
    const nextNotes = notes.map((n) =>
      n.id === id ? { ...n, content, updatedAt: new Date().toISOString() } : n
    )
    setNotes(nextNotes)
    syncStudyState({ notes: nextNotes })
    showToast('Note updated')
  }

  const handleDeleteNote = (id: string) => {
    const nextNotes = notes.filter((n) => n.id !== id)
    setNotes(nextNotes)
    syncStudyState({ notes: nextNotes })
    showToast('Note deleted')
  }

  const handleRemoveHighlight = (id: string) => {
    const nextHighlights = highlights.filter((h) => h.id !== id)
    setHighlights(nextHighlights)
    syncStudyState({ highlights: nextHighlights })
  }

  const handleRemoveBookmark = (id: string) => {
    const nextBookmarks = bookmarks.filter((b) => b.id !== id)
    setBookmarks(nextBookmarks)
    syncStudyState({ bookmarks: nextBookmarks })
  }

  const handleCopySelectedVerse = () => {
    if (!selectedVerse) return
    const passage = `${selectedBook} ${selectedChapter}:${selectedVerse.verse} (${selectedVersion.toUpperCase()}):\n"${selectedVerse.text}"`
    navigator.clipboard.writeText(passage)
    showToast('Verse copied to clipboard')
  }

  const handleShareToSquare = () => {
    if (!selectedVerse) return
    const ref = `${selectedBook} ${selectedChapter}:${selectedVerse.verse}`
    router.push(
      `/square?compose=true&ref=${encodeURIComponent(ref)}&verse=${encodeURIComponent(selectedVerse.text)}&intent=reflection`
    )
  }

  const handleStartPrayerWithVerse = () => {
    if (!selectedVerse) return
    const ref = `${selectedBook} ${selectedChapter}:${selectedVerse.verse}`
    const params = new URLSearchParams({
      discipline: 'prayer',
      focus: ref,
      verseText: selectedVerse.text || '',
      version: selectedVersion || 'web',
      autoStart: 'true',
    })
    router.push(`/clock-in?${params.toString()}`)
  }

  const handlePrevChapter = () => {
    if (selectedChapter > 1) {
      setSelectedChapter((prev) => prev - 1)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }

  const handleNextChapter = () => {
    if (selectedChapter < totalChapters) {
      setSelectedChapter((prev) => prev + 1)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }

  const handleQuickJump = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!jumpQuery.trim()) return

    setJumpSearching(true)
    setJumpError(null)
    try {
      const parsed = await getVerse(jumpQuery.trim(), selectedVersion)
      if (parsed && parsed.verses && parsed.verses.length > 0) {
        const firstVerse = parsed.verses[0]
        const bookName = firstVerse.book_name || selectedBook
        const matchingBook = BIBLE_BOOKS.find(
          (b) => b.name.toLowerCase() === bookName.toLowerCase()
        )
        if (matchingBook) {
          setSelectedBook(matchingBook.name)
          setSelectedChapter(firstVerse.chapter)
          setActiveTab('reader')
          setIsJumpModalOpen(false)
          setJumpQuery('')
          window.scrollTo({ top: 0, behavior: 'smooth' })
        } else {
          setJumpError(`Found passage for ${bookName}, but book index could not match.`)
        }
      } else {
        setJumpError('Could not locate that scripture passage.')
      }
    } catch (err: any) {
      setJumpError(err?.message || 'Invalid scripture reference.')
    } finally {
      setJumpSearching(false)
    }
  }

  return (
    <div className="min-h-screen min-h-[100dvh] bg-[#FAF9F6] dark:bg-neutral-950 text-[#1A1A1A] dark:text-neutral-100 pb-28 relative">
      {/* Subtle Toast */}
      {toast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-[#141414] dark:bg-[#1E1B16] text-white border border-[#FBBF24]/50 shadow-xl text-xs font-bold flex items-center gap-2 animate-in slide-in-from-top duration-200">
          <Check size={14} weight="bold" className="text-[#FBBF24]" />
          <span>{toast}</span>
        </div>
      )}

      {/* Top Sticky Study Sanctuary Bar */}
      <header className="sticky top-0 z-30 bg-card/95 dark:bg-neutral-900/95 backdrop-blur-md border-b border-border dark:border-neutral-800 px-3 sm:px-6 py-2.5 shadow-xs space-y-2.5">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-2">
          {/* Back to Dashboard + 4-Tab Sanctuary Switcher */}
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => router.push('/home')}
              className="px-2.5 py-1.5 rounded-xl bg-surface border border-border hover:border-[#FBBF24] text-text-secondary hover:text-text-primary text-xs font-bold flex items-center gap-1 transition-all shrink-0 cursor-pointer mr-1"
              title="Back to Dashboard"
            >
              <CaretLeft size={15} weight="bold" className="text-[#FBBF24]" />
              <span className="hidden sm:inline">Dashboard</span>
            </button>

            {[
              { id: 'home' as StudyTab, label: 'Study Home', Icon: House },
              { id: 'reader' as StudyTab, label: 'Reader', Icon: BookOpen },
              { id: 'journal' as StudyTab, label: 'Journal', Icon: NotePencil },
              { id: 'bookmarks' as StudyTab, label: 'Bookmarks', Icon: BookmarkSimple },
            ].map(({ id, label, Icon }) => {
              const isActive = activeTab === id
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition-all shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-[#141414] text-white dark:bg-[#FBBF24] dark:text-[#1A1610] shadow-xs'
                      : 'text-text-secondary hover:text-text-primary hover:bg-subtle'
                  }`}
                >
                  <Icon size={14} weight={isActive ? 'fill' : 'bold'} />
                  <span>{label}</span>
                </button>
              )
            })}
          </div>

          {/* Built-in Study Music + Study Timer Controls */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setIsMusicPlayerOpen((prev) => !prev)}
              className={`px-2.5 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                isMusicPlayerOpen
                  ? 'bg-[#FBBF24]/20 border-[#FBBF24] text-[#B38F24] dark:text-[#FBBF24]'
                  : 'bg-surface border-border text-text-primary hover:border-[#FBBF24]/60'
              }`}
              title="YouTube Music"
            >
              <MusicNotes size={15} weight={isMusicPlayerOpen ? 'fill' : 'bold'} className="text-[#FBBF24]" />
              <span>Music</span>
            </button>

            {isStudyTimerActive ? (
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#141414] dark:bg-[#1E1B16] border border-[#FBBF24]/50 text-white shadow-sm">
                <span className="w-2 h-2 rounded-full bg-[#FBBF24] animate-ping" />
                <span className="text-xs font-mono font-black text-[#FBBF24]">
                  {formattedTime}
                </span>
                <button
                  type="button"
                  onClick={() => (session.isPaused ? resumeTimer() : pauseTimer())}
                  className="p-1 rounded-full hover:bg-white/10 text-white/85 cursor-pointer"
                  title={session.isPaused ? 'Resume Study Timer' : 'Pause Study Timer'}
                >
                  {session.isPaused ? <Play size={12} weight="fill" /> : <Pause size={12} weight="fill" />}
                </button>
                <button
                  type="button"
                  onClick={handleFinishStudyTimer}
                  className="px-2 py-0.5 rounded-full bg-[#FBBF24] hover:bg-[#F59E0B] text-[#1A1610] text-[10px] font-black flex items-center gap-1 cursor-pointer"
                >
                  <Stop size={10} weight="fill" />
                  <span>Finish</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleStartStudyTimer}
                className="px-3 py-1.5 rounded-xl bg-[#FBBF24] hover:bg-[#F59E0B] text-[#1A1610] text-xs font-black flex items-center gap-1.5 shadow-xs transition-all active:scale-95 cursor-pointer"
              >
                <Play size={12} weight="fill" />
                <span className="hidden xs:inline">Start Study</span>
                <span className="xs:hidden">Study</span>
              </button>
            )}
          </div>
        </div>

        {/* Reader Sub-Toolbar (Book, Chapter, Version, Bookmark, Jump, Font Size) */}
        {activeTab === 'reader' && (
          <div className="max-w-4xl mx-auto flex items-center justify-between gap-2 overflow-x-auto no-scrollbar pt-0.5">
            <div className="flex items-center gap-1.5 shrink-0">
              <select
                value={selectedBook}
                onChange={(e) => {
                  setSelectedBook(e.target.value)
                  setSelectedChapter(1)
                }}
                className="bg-surface border border-border rounded-xl px-2.5 py-1.5 text-xs font-bold text-text-primary focus:outline-none focus:border-[#FBBF24] cursor-pointer min-w-[96px] max-w-[136px]"
              >
                {BIBLE_BOOKS.map((b) => (
                  <option key={b.name} value={b.name}>
                    {b.name}
                  </option>
                ))}
              </select>

              <select
                value={selectedChapter}
                onChange={(e) => setSelectedChapter(Number(e.target.value))}
                className="bg-surface border border-border rounded-xl px-2 py-1.5 text-xs font-bold text-text-primary focus:outline-none focus:border-[#FBBF24] cursor-pointer font-mono"
              >
                {Array.from({ length: totalChapters }, (_, i) => i + 1).map((ch) => (
                  <option key={ch} value={ch}>
                    Ch. {ch}
                  </option>
                ))}
              </select>

              <select
                value={selectedVersion}
                onChange={(e) => handleVersionChange(e.target.value)}
                className="bg-surface border border-border rounded-xl px-2 py-1.5 text-xs font-bold text-[#B38F24] dark:text-[#FBBF24] focus:outline-none focus:border-[#FBBF24] cursor-pointer font-mono"
              >
                {BIBLE_VERSIONS.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.shortName}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleToggleChapterBookmark}
                className={`p-1.5 rounded-xl border transition-colors cursor-pointer ${
                  isCurrentChapterBookmarked
                    ? 'bg-[#FBBF24]/20 border-[#FBBF24]/50 text-[#B38F24] dark:text-[#FBBF24]'
                    : 'bg-surface border-border text-text-secondary hover:text-text-primary'
                }`}
                title={isCurrentChapterBookmarked ? 'Remove chapter bookmark' : 'Bookmark this chapter'}
              >
                <BookmarkSimple size={16} weight={isCurrentChapterBookmarked ? 'fill' : 'bold'} />
              </button>

              <button
                type="button"
                onClick={() => setIsJumpModalOpen(true)}
                className="p-1.5 rounded-xl bg-surface border border-border text-text-secondary hover:text-text-primary transition-colors cursor-pointer"
                title="Jump to Scripture Reference"
              >
                <MagnifyingGlass size={16} />
              </button>

              <div className="flex items-center gap-0.5 bg-surface border border-border rounded-xl p-0.5">
                <button
                  type="button"
                  disabled={fontSizeIndex === 0}
                  onClick={() => setFontSizeIndex((prev) => Math.max(0, prev - 1))}
                  className="px-2 py-1 text-[11px] font-bold text-text-secondary hover:text-text-primary disabled:opacity-30 cursor-pointer"
                  title="Decrease Font Size"
                >
                  A-
                </button>
                <div className="w-px h-3 bg-border" />
                <button
                  type="button"
                  disabled={fontSizeIndex === FONT_SIZES.length - 1}
                  onClick={() => setFontSizeIndex((prev) => Math.min(FONT_SIZES.length - 1, prev + 1))}
                  className="px-2 py-1 text-[11px] font-bold text-text-secondary hover:text-text-primary disabled:opacity-30 cursor-pointer"
                  title="Increase Font Size"
                >
                  A+
                </button>
              </div>
            </div>
          </div>
        )}
      </header>

      {/* Main Content Area */}
      <main className="max-w-3xl lg:max-w-4xl mx-auto px-4 sm:px-8 pt-5">
        {activeTab === 'home' && (
          <StudyHomeView
            lastRead={lastRead}
            dailyStudyTargetMins={dailyStudyTargetMins}
            todayStudyMins={todayStudyMins}
            notes={notes}
            highlights={highlights}
            bookmarks={bookmarks}
            studyHistory={studyHistory}
            isStudyTimerActive={isStudyTimerActive}
            formattedTimer={formattedTime}
            onResumeReading={handleOpenPassage}
            onSwitchTab={setActiveTab}
          />
        )}

        {activeTab === 'journal' && (
          <StudyJournalView
            notes={notes}
            highlights={highlights}
            currentBook={selectedBook}
            currentChapter={selectedChapter}
            onOpenPassage={(book, ch) => handleOpenPassage(book, ch, false)}
            onAddNote={handleAddNote}
            onUpdateNote={handleUpdateNote}
            onDeleteNote={handleDeleteNote}
            onRemoveHighlight={handleRemoveHighlight}
          />
        )}

        {activeTab === 'bookmarks' && (
          <StudyBookmarksView
            bookmarks={bookmarks}
            onOpenPassage={(book, ch) => handleOpenPassage(book, ch, false)}
            onRemoveBookmark={handleRemoveBookmark}
          />
        )}

        {activeTab === 'reader' && (
          <div className="space-y-6 animate-in fade-in duration-200">
            <div className="text-center space-y-1 pb-4 border-b border-border dark:border-neutral-800">
              <h1 className="font-serif text-2xl sm:text-3xl font-bold tracking-tight text-text-primary dark:text-neutral-100">
                {selectedBook} {selectedChapter}
              </h1>
              <p className="text-[10px] uppercase font-bold tracking-widest text-text-muted dark:text-neutral-400">
                {currentVersionObj.label} ({currentVersionObj.shortName}) • Tap any verse to highlight, bookmark, or note
              </p>
            </div>

            {loadingChapter ? (
              <div className="py-24 text-center text-xs text-text-secondary font-medium font-serif italic">
                Opening {selectedBook} {selectedChapter}...
              </div>
            ) : (
              <div
                className="font-serif leading-loose text-text-primary dark:text-neutral-200 space-y-2.5 selection:bg-[#FBBF24]/20"
                style={{ fontSize: `${currentFontSize}px` }}
              >
                {verses.map((v) => {
                  const isSelected = selectedVerse?.verse === v.verse
                  const hl = chapterHighlightsMap.get(v.verse)
                  const hlStyle = hl ? HIGHLIGHT_PALETTE[hl.color] : null
                  const hasNote = chapterNotedVerses.has(v.verse)

                  return (
                    <div
                      key={v.verse}
                      onClick={() => setSelectedVerse(isSelected ? null : v)}
                      className={`px-3 py-1.5 rounded-xl transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-[#FBBF24]/25 ring-1 ring-[#FBBF24]'
                          : hlStyle
                          ? `${hlStyle.bgClass} ${hlStyle.borderClass}`
                          : 'hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1 text-[0.65em] font-sans font-extrabold text-[#B38F24] dark:text-[#FBBF24] mr-2 align-top select-none">
                        {v.verse}
                        {hasNote && (
                          <NotePencil
                            size={11}
                            weight="fill"
                            className="text-emerald-600 dark:text-emerald-400"
                          />
                        )}
                      </span>
                      <span>{v.text}</span>
                    </div>
                  )
                })}
              </div>
            )}

            {/* Prev / Next Chapter Footer */}
            <div className="flex items-center justify-between pt-6 border-t border-border dark:border-neutral-800">
              <button
                type="button"
                disabled={selectedChapter <= 1}
                onClick={handlePrevChapter}
                className="px-4 py-2.5 rounded-2xl bg-card border border-border text-xs font-bold text-text-primary hover:border-[#FBBF24] disabled:opacity-30 flex items-center gap-1.5 transition-all cursor-pointer"
              >
                <CaretLeft size={14} weight="bold" />
                <span>Previous Chapter</span>
              </button>

              <button
                type="button"
                disabled={selectedChapter >= totalChapters}
                onClick={handleNextChapter}
                className="px-4 py-2.5 rounded-2xl bg-card border border-border text-xs font-bold text-text-primary hover:border-[#FBBF24] disabled:opacity-30 flex items-center gap-1.5 transition-all cursor-pointer"
              >
                <span>Next Chapter</span>
                <CaretRight size={14} weight="bold" />
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Tap-a-Verse Floating Action Sheet */}
      {activeTab === 'reader' && selectedVerse && !isVerseNoteOpen && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-24px)] max-w-lg bg-surface border border-[#FBBF24]/50 rounded-3xl shadow-[0_20px_50px_rgba(0,0,0,0.28)] p-4 space-y-3 animate-in slide-in-from-bottom duration-200">
          <div className="flex items-center justify-between">
            <span className="text-xs font-black text-[#B38F24] dark:text-[#FBBF24]">
              {selectedBook} {selectedChapter}:{selectedVerse.verse}
            </span>
            <button
              type="button"
              onClick={() => setSelectedVerse(null)}
              className="p-1 rounded-full text-text-muted hover:text-text-primary cursor-pointer"
            >
              <X size={15} />
            </button>
          </div>

          {/* 4 Sanctuary Highlight Color Swatches */}
          <div className="flex items-center justify-between gap-2 px-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-text-muted">
              Highlight
            </span>
            <div className="flex items-center gap-2">
              {(Object.keys(HIGHLIGHT_PALETTE) as HighlightColor[]).map((color) => {
                const activeColor = chapterHighlightsMap.get(selectedVerse.verse)?.color === color
                return (
                  <button
                    key={color}
                    type="button"
                    onClick={() => handleSetVerseHighlight(color)}
                    className={`px-2.5 py-1 rounded-full text-[10px] font-bold flex items-center gap-1.5 border transition-all cursor-pointer ${
                      activeColor
                        ? 'border-text-primary bg-card shadow-xs scale-105'
                        : 'border-border bg-card/60 hover:border-text-secondary'
                    }`}
                  >
                    <span className={`w-2.5 h-2.5 rounded-full ${HIGHLIGHT_PALETTE[color].swatch}`} />
                    <span className="text-text-primary">{HIGHLIGHT_PALETTE[color].meaning}</span>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Primary Verse Actions */}
          <div className="grid grid-cols-5 gap-1.5 pt-1">
            <button
              type="button"
              onClick={() => {
                setVerseNoteDraft('')
                setIsVerseNoteOpen(true)
              }}
              className="py-2 px-1 rounded-2xl bg-[#FBBF24] text-[#1A1610] text-[10px] font-black flex flex-col items-center gap-1 shadow-xs cursor-pointer"
            >
              <NotePencil size={15} weight="bold" />
              <span>Note</span>
            </button>

            <button
              type="button"
              onClick={handleToggleVerseBookmark}
              className={`py-2 px-1 rounded-2xl border text-[10px] font-bold flex flex-col items-center gap-1 cursor-pointer ${
                selectedVerseBookmark
                  ? 'bg-[#FBBF24]/20 border-[#FBBF24] text-[#926B0B] dark:text-[#FBBF24]'
                  : 'bg-card border-border text-text-primary'
              }`}
            >
              <BookmarkSimple size={15} weight={selectedVerseBookmark ? 'fill' : 'bold'} />
              <span>{selectedVerseBookmark ? 'Saved' : 'Bookmark'}</span>
            </button>

            <button
              type="button"
              onClick={handleCopySelectedVerse}
              className="py-2 px-1 rounded-2xl bg-card border border-border text-text-primary text-[10px] font-bold flex flex-col items-center gap-1 cursor-pointer"
            >
              <Copy size={15} />
              <span>Copy</span>
            </button>

            <button
              type="button"
              onClick={handleStartPrayerWithVerse}
              className="py-2 px-1 rounded-2xl bg-card border border-border text-text-primary text-[10px] font-bold flex flex-col items-center gap-1 cursor-pointer"
            >
              <HandsPraying size={15} weight="fill" className="text-[#FBBF24]" />
              <span>Pray</span>
            </button>

            <button
              type="button"
              onClick={handleShareToSquare}
              className="py-2 px-1 rounded-2xl bg-card border border-border text-text-primary text-[10px] font-bold flex flex-col items-center gap-1 cursor-pointer"
            >
              <ShareNetwork size={15} />
              <span>Square</span>
            </button>
          </div>
        </div>
      )}

      {/* Personal Study Note Modal (Free Note) */}
      {isVerseNoteOpen && selectedVerse && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 animate-in fade-in">
          <div className="w-full max-w-md bg-surface border border-border rounded-3xl p-5 space-y-3.5 shadow-2xl animate-in zoom-in-95">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <NotePencil size={18} weight="fill" className="text-[#FBBF24]" />
                <h3 className="text-sm font-black text-text-primary">
                  Study Note • {selectedBook} {selectedChapter}:{selectedVerse.verse}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsVerseNoteOpen(false)}
                className="p-1 text-text-muted hover:text-text-primary cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <p className="text-xs font-serif italic text-text-secondary bg-card p-3 rounded-2xl border border-border leading-relaxed">
              &ldquo;{selectedVerse.text}&rdquo;
            </p>

            <textarea
              rows={4}
              value={verseNoteDraft}
              onChange={(e) => setVerseNoteDraft(e.target.value)}
              placeholder="Write your reflection, observation, or takeaway..."
              className="w-full p-3.5 rounded-2xl bg-card border border-border text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:border-[#FBBF24] resize-none"
              autoFocus
            />

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setIsVerseNoteOpen(false)}
                className="px-4 py-2 rounded-xl bg-card border border-border text-xs font-bold text-text-secondary cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveVerseNote}
                disabled={!verseNoteDraft.trim()}
                className="px-5 py-2 rounded-xl bg-[#FBBF24] hover:bg-[#F59E0B] text-[#1A1610] text-xs font-black disabled:opacity-40 cursor-pointer"
              >
                Save to Journal
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Collapsible Study Music Mini-Player (YouTube Music & Spotify) */}
      <StudyMusicPlayer
        isOpen={isMusicPlayerOpen}
        onClose={() => setIsMusicPlayerOpen(false)}
      />

      {/* Standard Clock-In Session Summary Modal */}
      <SessionSummaryModal
        isOpen={showSummary}
        sessionData={summaryData}
        onClose={() => {
          setShowSummary(false)
          setSummaryData(null)
        }}
        onSaved={() => {
          refreshStudyStats()
        }}
      />

      {/* Quick Reference Jump Modal */}
      {isJumpModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 animate-in fade-in">
          <div className="w-full max-w-sm bg-surface border border-border rounded-3xl p-5 space-y-3.5 shadow-2xl animate-in zoom-in-95">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-text-primary flex items-center gap-2">
                <MagnifyingGlass size={16} className="text-[#FBBF24]" />
                <span>Jump to Passage</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsJumpModalOpen(false)}
                className="p-1 text-text-muted hover:text-text-primary cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleQuickJump} className="space-y-3">
              <input
                type="text"
                value={jumpQuery}
                onChange={(e) => setJumpQuery(e.target.value)}
                placeholder="e.g. Psalm 23, John 3:16, Hebrews 11"
                className="w-full px-3.5 py-2.5 rounded-2xl bg-card border border-border text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:border-[#FBBF24]"
                autoFocus
              />
              {jumpError && <p className="text-[11px] font-bold text-rose-500">{jumpError}</p>}
              <button
                type="submit"
                disabled={jumpSearching || !jumpQuery.trim()}
                className="w-full py-2.5 rounded-2xl bg-[#141414] dark:bg-[#FBBF24] text-white dark:text-[#1A1610] text-xs font-black flex items-center justify-center gap-2 disabled:opacity-40 cursor-pointer"
              >
                {jumpSearching ? <CircleNotch size={14} className="animate-spin" /> : 'Go to Passage'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
