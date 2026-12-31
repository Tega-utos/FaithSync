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
} from '@phosphor-icons/react'

export interface SavedMusicTrack {
  id: string
  label: string
  provider: 'youtube' | 'spotify'
  originalUrl: string
  embedUrl: string
}

const STORAGE_KEY = 'faithsync_study_music_v1'

const CURATED_PRESETS: SavedMusicTrack[] = [
  {
    id: 'preset-soaking-piano',
    label: 'Soaking Prayer Piano (YT)',
    provider: 'youtube',
    originalUrl: 'https://www.youtube.com/watch?v=jfKfPfyJRdk',
    embedUrl: 'https://www.youtube.com/embed/jfKfPfyJRdk?rel=0&modestbranding=1',
  },
  {
    id: 'preset-spotify-worship',
    label: 'Peaceful Worship (Spotify)',
    provider: 'spotify',
    originalUrl: 'https://open.spotify.com/playlist/37i9dQZF1DXcbAIldMQMIs',
    embedUrl: 'https://open.spotify.com/embed/playlist/37i9dQZF1DXcbAIldMQMIs?utm_source=generator&theme=0',
  },
  {
    id: 'preset-spotify-piano',
    label: 'Peaceful Piano (Spotify)',
    provider: 'spotify',
    originalUrl: 'https://open.spotify.com/playlist/37i9dQZF1DX4sWSpwq3LiO',
    embedUrl: 'https://open.spotify.com/embed/playlist/37i9dQZF1DX4sWSpwq3LiO?utm_source=generator&theme=0',
  },
]

export function parseMusicUrl(rawUrl: string): {
  provider: 'youtube' | 'spotify'
  embedUrl: string
  defaultLabel: string
} | null {
  const trimmed = rawUrl.trim()
  if (!trimmed) return null

  let urlObj: URL
  try {
    urlObj = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`)
  } catch {
    return null
  }

  const host = urlObj.hostname.toLowerCase()

  // 1. YouTube & YouTube Music
  if (
    host.includes('youtube.com') ||
    host.includes('youtu.be') ||
    host.includes('music.youtube.com')
  ) {
    const listId = urlObj.searchParams.get('list')
    const videoId =
      urlObj.searchParams.get('v') ||
      (host.includes('youtu.be') ? urlObj.pathname.replace(/^\//, '').split('/')[0] : null) ||
      (urlObj.pathname.startsWith('/embed/') ? urlObj.pathname.split('/')[2] : null)

    if (videoId) {
      const listSuffix = listId ? `&list=${encodeURIComponent(listId)}` : ''
      return {
        provider: 'youtube',
        embedUrl: `https://www.youtube.com/embed/${encodeURIComponent(videoId)}?rel=0&modestbranding=1${listSuffix}`,
        defaultLabel: host.includes('music.') ? 'YouTube Music Track' : 'YouTube Worship Track',
      }
    }

    if (listId) {
      return {
        provider: 'youtube',
        embedUrl: `https://www.youtube.com/embed/videoseries?list=${encodeURIComponent(listId)}&rel=0&modestbranding=1`,
        defaultLabel: host.includes('music.') ? 'YouTube Music Playlist' : 'YouTube Playlist',
      }
    }
  }

  // 2. Spotify (tracks, albums, playlists, episodes)
  if (host.includes('spotify.com')) {
    const parts = urlObj.pathname.split('/').filter(Boolean)
    // Handle optional locale segment like /intl-en/playlist/...
    const cleanParts = parts[0]?.startsWith('intl-') ? parts.slice(1) : parts
    const kind = cleanParts[0]
    const id = cleanParts[1]

    if (id && ['track', 'album', 'playlist', 'episode', 'show'].includes(kind)) {
      return {
        provider: 'spotify',
        embedUrl: `https://open.spotify.com/embed/${kind}/${encodeURIComponent(id)}?utm_source=generator&theme=0`,
        defaultLabel: `Spotify ${kind.charAt(0).toUpperCase() + kind.slice(1)}`,
      }
    }
  }

  return null
}

interface StudyMusicPlayerProps {
  isOpen: boolean
  onClose: () => void
  darkOverlay?: boolean
}

export function StudyMusicPlayer({
  isOpen,
  onClose,
  darkOverlay = false,
}: StudyMusicPlayerProps) {
  const [savedTracks, setSavedTracks] = useState<SavedMusicTrack[]>([])
  const [activeTrack, setActiveTrack] = useState<SavedMusicTrack | null>(null)
  const [isCollapsed, setIsCollapsed] = useState(false)
  const [urlInput, setUrlInput] = useState('')
  const [labelInput, setLabelInput] = useState('')
  const [urlError, setUrlError] = useState<string | null>(null)
  const [showAddForm, setShowAddForm] = useState(false)

  // Load saved links & last active track from localStorage
  useEffect(() => {
    if (typeof window === 'undefined') return
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (Array.isArray(parsed?.savedTracks)) {
          setSavedTracks(parsed.savedTracks)
        }
        if (parsed?.activeTrack) {
          setActiveTrack(parsed.activeTrack)
        }
      }
    } catch {}
  }, [])

  const persist = (nextSaved: SavedMusicTrack[], nextActive: SavedMusicTrack | null) => {
    if (typeof window === 'undefined') return
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ savedTracks: nextSaved, activeTrack: nextActive })
      )
    } catch {}
  }

  const handleSelectTrack = (track: SavedMusicTrack) => {
    setActiveTrack(track)
    persist(savedTracks, track)
  }

  const handleAddCustomLink = (e: React.FormEvent) => {
    e.preventDefault()
    setUrlError(null)
    const parsed = parseMusicUrl(urlInput)
    if (!parsed) {
      setUrlError('Paste a valid YouTube, YouTube Music, or Spotify link.')
      return
    }

    const newTrack: SavedMusicTrack = {
      id: `custom-${Date.now()}`,
      label: labelInput.trim() || parsed.defaultLabel,
      provider: parsed.provider,
      originalUrl: urlInput.trim(),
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

  const currentTrack = activeTrack || savedTracks[0] || CURATED_PRESETS[0]

  return (
    <div
      className={`fixed bottom-20 md:bottom-5 right-3 sm:right-5 z-50 w-[calc(100vw-24px)] max-w-sm rounded-3xl border shadow-[0_20px_50px_rgba(0,0,0,0.35)] overflow-hidden transition-all animate-in slide-in-from-bottom duration-200 ${
        darkOverlay
          ? 'bg-[#181512] border-[#FBBF24]/35 text-white'
          : 'bg-surface border-border text-text-primary'
      }`}
    >
      {/* Compact Top Bar (Always Visible) */}
      <div
        className={`px-3.5 py-2.5 flex items-center justify-between gap-2 border-b ${
          darkOverlay ? 'border-white/10' : 'border-border'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-xl bg-[#FBBF24]/20 text-[#FBBF24] flex items-center justify-center shrink-0">
            <MusicNotes size={15} weight="fill" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-black truncate leading-tight">
              {currentTrack.label}
            </p>
            <p
              className={`text-[10px] font-semibold uppercase tracking-wider ${
                darkOverlay ? 'text-white/55' : 'text-text-muted'
              }`}
            >
              {currentTrack.provider === 'spotify' ? 'Spotify' : 'YouTube Music'}
              {isCollapsed ? ' • Playing' : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className={`px-2 py-1 rounded-lg text-[10px] font-extrabold flex items-center gap-1 cursor-pointer transition-colors ${
              darkOverlay
                ? 'bg-white/10 hover:bg-white/15 text-[#FBBF24]'
                : 'bg-card border border-border hover:border-[#FBBF24] text-text-primary'
            }`}
            title="Paste YouTube Music or Spotify link"
          >
            <Plus size={11} weight="bold" />
            <span>Link</span>
          </button>

          <button
            type="button"
            onClick={() => setIsCollapsed((prev) => !prev)}
            className={`p-1.5 rounded-lg cursor-pointer transition-colors ${
              darkOverlay
                ? 'hover:bg-white/10 text-white/75'
                : 'hover:bg-subtle text-text-secondary'
            }`}
            title={isCollapsed ? 'Expand player' : 'Minimize player (keeps music playing)'}
          >
            {isCollapsed ? <CaretUp size={15} weight="bold" /> : <CaretDown size={15} weight="bold" />}
          </button>

          <button
            type="button"
            onClick={onClose}
            className={`p-1.5 rounded-lg cursor-pointer transition-colors ${
              darkOverlay
                ? 'hover:bg-white/10 text-white/75'
                : 'hover:bg-subtle text-text-secondary'
            }`}
            title="Close music player"
          >
            <X size={15} weight="bold" />
          </button>
        </div>
      </div>

      {/* Collapsible Body — iframe stays mounted when collapsed so music NEVER stops! */}
      <div className={isCollapsed ? 'h-0 overflow-hidden opacity-0 pointer-events-none' : 'p-3 space-y-3'}>
        {/* Paste Custom YouTube Music / Spotify Link Form */}
        {showAddForm && (
          <form
            onSubmit={handleAddCustomLink}
            className={`p-3 rounded-2xl border space-y-2 ${
              darkOverlay
                ? 'bg-white/5 border-white/10'
                : 'bg-card border-border'
            }`}
          >
            <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-[#FBBF24]">
              <LinkSimple size={13} weight="bold" />
              <span>Paste YouTube Music or Spotify Link</span>
            </div>
            <input
              type="text"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://music.youtube.com/... or open.spotify.com/..."
              className={`w-full px-3 py-2 rounded-xl border text-xs focus:outline-none focus:border-[#FBBF24] ${
                darkOverlay
                  ? 'bg-black/40 border-white/15 text-white placeholder:text-white/40'
                  : 'bg-surface border-border text-text-primary placeholder:text-text-muted'
              }`}
              autoFocus
            />
            <input
              type="text"
              value={labelInput}
              onChange={(e) => setLabelInput(e.target.value)}
              placeholder="Optional name (e.g. Morning Study Worship)"
              className={`w-full px-3 py-1.5 rounded-xl border text-xs focus:outline-none focus:border-[#FBBF24] ${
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
                className="px-2.5 py-1 rounded-lg text-[11px] font-bold opacity-70 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3.5 py-1 rounded-lg bg-[#FBBF24] text-[#1A1610] text-[11px] font-black cursor-pointer"
              >
                Save &amp; Load
              </button>
            </div>
          </form>
        )}

        {/* Embedded Player Frame */}
        <div className="rounded-2xl overflow-hidden bg-black/90 border border-white/10">
          <iframe
            key={currentTrack.embedUrl}
            src={currentTrack.embedUrl}
            title={currentTrack.label}
            width="100%"
            height={currentTrack.provider === 'spotify' ? '152' : '165'}
            allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
            loading="lazy"
            className="block border-0"
          />
        </div>

        {/* Saved Links & Curated Presets Strip */}
        <div className="space-y-1.5">
          <p
            className={`text-[10px] font-black uppercase tracking-wider px-0.5 ${
              darkOverlay ? 'text-white/50' : 'text-text-muted'
            }`}
          >
            Your Playlists &amp; Presets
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
                    <span className="max-w-[120px] truncate">{track.label}</span>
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

            {CURATED_PRESETS.map((preset) => {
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
  )
}
