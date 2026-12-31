'use client'

import React, { useState, useEffect } from 'react'
import {
  MusicNotes,
  X,
  CaretDown,
  CaretUp,
  Plus,
  Trash,
  LinkSimple,
  Play,
  ClipboardText,
  ArrowSquareOut,
} from '@phosphor-icons/react'

export interface SavedWorshipTrack {
  id: string
  label: string
  originalUrl: string
  embedUrl: string
}

const STORAGE_KEY = 'faithsync_yt_worship_music_v2'

const GOSPEL_PRESETS: SavedWorshipTrack[] = [
  {
    id: 'preset-gospel-worship-1hr',
    label: 'Just You & God (Gospel Worship)',
    originalUrl: 'https://music.youtube.com/watch?v=VaeftUmH1lE',
    embedUrl: 'https://www.youtube.com/embed/VaeftUmH1lE?rel=0&modestbranding=1&playsinline=1',
  },
  {
    id: 'preset-deep-soaking-worship',
    label: 'Deep Soaking Worship',
    originalUrl: 'https://music.youtube.com/watch?v=orQ3LMou9eo',
    embedUrl: 'https://www.youtube.com/embed/orQ3LMou9eo?rel=0&modestbranding=1&playsinline=1',
  },
  {
    id: 'preset-christian-piano',
    label: 'Time Alone With God (Piano)',
    originalUrl: 'https://music.youtube.com/watch?v=pHKpiNpol04',
    embedUrl: 'https://www.youtube.com/embed/pHKpiNpol04?rel=0&modestbranding=1&playsinline=1',
  },
  {
    id: 'preset-peaceful-christian-study',
    label: 'Peaceful Christian Instrumental',
    originalUrl: 'https://music.youtube.com/watch?v=lFCMjmTg2RY',
    embedUrl: 'https://www.youtube.com/embed/lFCMjmTg2RY?rel=0&modestbranding=1&playsinline=1',
  },
]

export function parseYouTubeMusicUrl(rawUrl: string): {
  embedUrl: string
  defaultLabel: string
  cleanUrl: string
} | null {
  const trimmed = rawUrl.trim()
  if (!trimmed) return null

  // Extract the first URL even if mobile Share copied extra text around the link
  const urlMatch = trimmed.match(/https?:\/\/[^\s]+/i)
  const candidate = urlMatch ? urlMatch[0] : trimmed

  let urlObj: URL
  try {
    urlObj = new URL(candidate.startsWith('http') ? candidate : `https://${candidate}`)
  } catch {
    return null
  }

  const host = urlObj.hostname.toLowerCase()
  const pathParts = urlObj.pathname.split('/').filter(Boolean)

  if (
    host.includes('youtube.com') ||
    host.includes('youtu.be') ||
    host.includes('music.youtube.com')
  ) {
    const rawListId = urlObj.searchParams.get('list')
    // YouTube embed breaks on auto-generated radio/mix IDs starting with RD
    const safeListId = rawListId && !rawListId.startsWith('RD') ? rawListId : null

    const videoId =
      urlObj.searchParams.get('v') ||
      (host.includes('youtu.be') ? pathParts[0] : null) ||
      (['embed', 'live', 'shorts', 'v'].includes(pathParts[0]) ? pathParts[1] : null)

    if (videoId) {
      const listSuffix = safeListId ? `&list=${encodeURIComponent(safeListId)}` : ''
      return {
        embedUrl: `https://www.youtube.com/embed/${encodeURIComponent(videoId)}?rel=0&modestbranding=1&playsinline=1${listSuffix}`,
        defaultLabel: 'My Worship Track',
        cleanUrl: urlObj.toString(),
      }
    }

    if (rawListId) {
      return {
        embedUrl: `https://www.youtube.com/embed/videoseries?list=${encodeURIComponent(rawListId)}&rel=0&modestbranding=1&playsinline=1`,
        defaultLabel: 'My Worship Playlist',
        cleanUrl: urlObj.toString(),
      }
    }
  }

  return null
}

interface YouTubeMusicPlayerProps {
  isOpen: boolean
  onClose: () => void
  darkOverlay?: boolean
}

export function YouTubeMusicPlayer({
  isOpen,
  onClose,
  darkOverlay = false,
}: YouTubeMusicPlayerProps) {
  const [savedTracks, setSavedTracks] = useState<SavedWorshipTrack[]>([])
  const [activeTrack, setActiveTrack] = useState<SavedWorshipTrack | null>(null)
  const [isCollapsed, setIsCollapsed] = useState(false)
  const [showAddForm, setShowAddForm] = useState(false)
  const [urlInput, setUrlInput] = useState('')
  const [labelInput, setLabelInput] = useState('')
  const [urlError, setUrlError] = useState<string | null>(null)

  useEffect(() => {
    if (typeof window === 'undefined') return
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (Array.isArray(parsed?.savedTracks)) setSavedTracks(parsed.savedTracks)
        if (parsed?.activeTrack) setActiveTrack(parsed.activeTrack)
      }
    } catch {}
  }, [])

  const persist = (nextSaved: SavedWorshipTrack[], nextActive: SavedWorshipTrack | null) => {
    if (typeof window === 'undefined') return
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ savedTracks: nextSaved, activeTrack: nextActive })
      )
    } catch {}
  }

  const handleSelectTrack = (track: SavedWorshipTrack) => {
    setActiveTrack(track)
    persist(savedTracks, track)
  }

  const handlePasteFromClipboard = async () => {
    setUrlError(null)
    try {
      const text = await navigator.clipboard.readText()
      if (text?.trim()) {
        setUrlInput(text.trim())
      } else {
        setUrlError('Clipboard is empty. Copy a YouTube Music link first.')
      }
    } catch {
      setUrlError('Tap inside the box and hold to paste your link.')
    }
  }

  const handleAddLink = (e: React.FormEvent) => {
    e.preventDefault()
    setUrlError(null)
    const parsed = parseYouTubeMusicUrl(urlInput)
    if (!parsed) {
      setUrlError('Paste a valid YouTube or YouTube Music song/playlist link.')
      return
    }

    const newTrack: SavedWorshipTrack = {
      id: `custom-${Date.now()}`,
      label: labelInput.trim() || parsed.defaultLabel,
      originalUrl: parsed.cleanUrl,
      embedUrl: parsed.embedUrl,
    }

    const nextSaved = [newTrack, ...savedTracks].slice(0, 12)
    setSavedTracks(nextSaved)
    setActiveTrack(newTrack)
    persist(nextSaved, newTrack)
    setUrlInput('')
    setLabelInput('')
    setShowAddForm(false)
  }

  const handleRemoveSaved = (id: string) => {
    const nextSaved = savedTracks.filter((t) => t.id !== id)
    const nextActive = activeTrack?.id === id ? null : activeTrack
    setSavedTracks(nextSaved)
    setActiveTrack(nextActive)
    persist(nextSaved, nextActive)
  }

  if (!isOpen) return null

  const currentTrack = activeTrack || savedTracks[0] || GOSPEL_PRESETS[0]

  return (
    <>
      {/* Tap outside when expanded to collapse into background pill (keeps music playing!) */}
      {!isCollapsed && (
        <div
          onClick={() => {
            setShowAddForm(false)
            setIsCollapsed(true)
          }}
          className="fixed inset-0 z-40 bg-black/25 backdrop-blur-[1px] transition-opacity"
          aria-hidden="true"
        />
      )}

      <div
        className={`fixed z-50 transition-all duration-200 border shadow-[0_20px_50px_rgba(0,0,0,0.35)] overflow-hidden ${
          isCollapsed
            ? 'bottom-20 md:bottom-5 right-3 sm:right-5 w-auto max-w-[260px] rounded-full'
            : `left-3 right-3 sm:left-auto sm:right-5 sm:w-full max-w-sm rounded-3xl flex flex-col max-h-[82dvh] ${
                showAddForm ? 'top-16 md:top-auto md:bottom-5' : 'bottom-20 md:bottom-5'
              }`
        } ${
          darkOverlay
            ? 'bg-[#181512] border-[#FBBF24]/45 text-white'
            : 'bg-surface border-border text-text-primary'
        }`}
      >
        {/* Top Bar — compact floating pill when collapsed, full header when expanded */}
        {isCollapsed ? (
          <div className="pl-2.5 pr-1.5 py-1.5 flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsCollapsed(false)}
              className="flex items-center gap-2 min-w-0 cursor-pointer"
              title="Expand YouTube Music player"
            >
              <span className="w-7 h-7 rounded-full bg-[#FBBF24] text-[#1A1610] flex items-center justify-center shrink-0 animate-pulse">
                <MusicNotes size={14} weight="fill" />
              </span>
              <span className="text-xs font-black truncate max-w-[125px]">
                {currentTrack.label}
              </span>
              <CaretUp size={13} weight="bold" className="text-[#FBBF24] shrink-0" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className={`p-1.5 rounded-full cursor-pointer transition-colors shrink-0 ${
                darkOverlay
                  ? 'hover:bg-white/10 text-white/70'
                  : 'hover:bg-subtle text-text-secondary'
              }`}
              title="Stop & close music"
            >
              <X size={13} weight="bold" />
            </button>
          </div>
        ) : (
          <div
            className={`px-3.5 py-2.5 flex items-center justify-between gap-2 border-b shrink-0 ${
              darkOverlay ? 'border-white/10' : 'border-border'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                setShowAddForm(false)
                setIsCollapsed(true)
              }}
              className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
              title="Minimize to background"
            >
              <div className="w-7 h-7 rounded-xl bg-[#FBBF24]/20 text-[#FBBF24] flex items-center justify-center shrink-0">
                <MusicNotes size={15} weight="fill" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-black truncate leading-tight">{currentTrack.label}</p>
                <p
                  className={`text-[10px] font-semibold uppercase tracking-wider ${
                    darkOverlay ? 'text-white/55' : 'text-text-muted'
                  }`}
                >
                  YouTube Music
                </p>
              </div>
            </button>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setShowAddForm((prev) => !prev)}
                className={`px-2 py-1 rounded-lg text-[10px] font-extrabold flex items-center gap-1 cursor-pointer transition-colors ${
                  darkOverlay
                    ? 'bg-white/10 hover:bg-white/15 text-[#FBBF24]'
                    : 'bg-card border border-border hover:border-[#FBBF24] text-text-primary'
                }`}
                title="Paste your own YouTube Music link"
              >
                <Plus size={11} weight="bold" />
                <span>Link</span>
              </button>

              <a
                href={currentTrack.originalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={`p-1.5 rounded-lg cursor-pointer transition-colors ${
                  darkOverlay
                    ? 'hover:bg-white/10 text-white/75'
                    : 'hover:bg-subtle text-text-secondary'
                }`}
                title="Open in YouTube Music app"
              >
                <ArrowSquareOut size={15} weight="bold" />
              </a>

              <button
                type="button"
                onClick={() => {
                  setShowAddForm(false)
                  setIsCollapsed(true)
                }}
                className="px-2 py-1 rounded-lg bg-[#FBBF24]/15 hover:bg-[#FBBF24]/25 text-[#B38F24] dark:text-[#FBBF24] text-[10px] font-extrabold flex items-center gap-0.5 cursor-pointer transition-colors"
                title="Collapse to background (keeps music playing)"
              >
                <CaretDown size={12} weight="bold" />
                <span>Hide</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className={`p-1.5 rounded-lg cursor-pointer transition-colors ${
                  darkOverlay
                    ? 'hover:bg-white/10 text-white/75'
                    : 'hover:bg-subtle text-text-secondary'
                }`}
                title="Stop & close music"
              >
                <X size={15} weight="bold" />
              </button>
            </div>
          </div>
        )}

        {/* Collapsible Body — iframe stays mounted at 1px off-screen when collapsed so sound NEVER stops on mobile or desktop */}
        <div
          className={
            isCollapsed
              ? 'fixed -bottom-10 -right-10 w-px h-px overflow-hidden opacity-0 pointer-events-none'
              : 'p-3 space-y-3 overflow-y-auto overscroll-contain'
          }
        >
        {/* Paste Custom YouTube Music Link Form */}
        {showAddForm && (
          <form
            onSubmit={handleAddLink}
            className={`p-3 rounded-2xl border space-y-2.5 ${
              darkOverlay ? 'bg-white/5 border-white/10' : 'bg-card border-border'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-[#FBBF24]">
                <LinkSimple size={13} weight="bold" />
                <span>Paste YouTube Music Link</span>
              </div>
              <button
                type="button"
                onClick={handlePasteFromClipboard}
                className="px-2.5 py-1 rounded-lg bg-[#FBBF24]/15 border border-[#FBBF24]/40 text-[#B38F24] dark:text-[#FBBF24] text-[11px] font-extrabold flex items-center gap-1 active:scale-95 transition-transform cursor-pointer"
              >
                <ClipboardText size={13} weight="bold" />
                <span>Paste</span>
              </button>
            </div>
            <input
              type="text"
              inputMode="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="Paste YouTube Music song or playlist link..."
              className={`w-full px-3 py-2.5 rounded-xl border text-base sm:text-xs focus:outline-none focus:border-[#FBBF24] ${
                darkOverlay
                  ? 'bg-black/40 border-white/15 text-white placeholder:text-white/40'
                  : 'bg-surface border-border text-text-primary placeholder:text-text-muted'
              }`}
            />
            <input
              type="text"
              value={labelInput}
              onChange={(e) => setLabelInput(e.target.value)}
              placeholder="Optional name (e.g. Morning Worship)"
              className={`w-full px-3 py-2 rounded-xl border text-base sm:text-xs focus:outline-none focus:border-[#FBBF24] ${
                darkOverlay
                  ? 'bg-black/40 border-white/15 text-white placeholder:text-white/40'
                  : 'bg-surface border-border text-text-primary placeholder:text-text-muted'
              }`}
            />
            {urlError && <p className="text-[11px] font-bold text-rose-400">{urlError}</p>}
            <div className="flex justify-end gap-1.5 pt-0.5">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="px-3 py-1.5 rounded-lg text-xs font-bold opacity-70 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-[#FBBF24] text-[#1A1610] text-xs font-black cursor-pointer"
              >
                Play &amp; Save
              </button>
            </div>
          </form>
        )}

        {/* Embedded YouTube Player (Tap Play for instant sound, stays mounted when minimized) */}
        <div
          className={
            showAddForm
              ? 'h-0 overflow-hidden opacity-0 pointer-events-none md:h-auto md:opacity-100 md:pointer-events-auto rounded-2xl bg-black border border-white/10'
              : 'rounded-2xl overflow-hidden bg-black border border-white/10'
          }
        >
          <iframe
            key={currentTrack.embedUrl}
            src={currentTrack.embedUrl}
            title={currentTrack.label}
            width="100%"
            height="175"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
            className="block border-0"
          />
        </div>

        {/* Gospel Presets & Your Saved Links */}
        <div className="space-y-1.5">
          <p
            className={`text-[10px] font-black uppercase tracking-wider px-0.5 ${
              darkOverlay ? 'text-white/50' : 'text-text-muted'
            }`}
          >
            Gospel Worship &amp; Saved Links
          </p>
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {savedTracks.map((track) => {
              const isSelected = currentTrack.id === track.id
              return (
                <div
                  key={track.id}
                  className={`inline-flex items-center gap-1 pl-2.5 pr-1 py-1 rounded-full border text-[11px] font-bold shrink-0 transition-all ${
                    isSelected
                      ? 'bg-[#FBBF24] text-[#1A1610] border-[#FBBF24]'
                      : darkOverlay
                      ? 'bg-white/10 text-white/85 border-white/15 hover:border-[#FBBF24]/60'
                      : 'bg-card text-text-primary border-border hover:border-[#FBBF24]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleSelectTrack(track)}
                    className="flex items-center gap-1 cursor-pointer"
                  >
                    <Play size={10} weight="fill" />
                    <span className="max-w-[130px] truncate">{track.label}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveSaved(track.id)}
                    className="p-0.5 rounded-full hover:bg-black/15 cursor-pointer"
                    title="Remove saved link"
                  >
                    <Trash size={10} />
                  </button>
                </div>
              )
            })}

            {GOSPEL_PRESETS.map((preset) => {
              const isSelected = currentTrack.id === preset.id
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectTrack(preset)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-bold shrink-0 transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-[#FBBF24] text-[#1A1610] border-[#FBBF24]'
                      : darkOverlay
                      ? 'bg-white/5 text-white/75 border-white/10 hover:border-[#FBBF24]/60'
                      : 'bg-card text-text-secondary border-border hover:border-[#FBBF24]'
                  }`}
                >
                  <Play size={10} weight="fill" />
                  <span>{preset.label}</span>
                </button>
              )
            })}
          </div>
        </div>
      </div>
      </div>
    </>
  )
}
