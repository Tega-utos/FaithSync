'use client'

import React, { useState, useEffect, useCallback } from 'react'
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
  ArrowsClockwise,
  Playlist,
  YoutubeLogo,
  SignOut,
} from '@phosphor-icons/react'
import { createClient } from '@/lib/supabase/client'

export interface SavedMusicTrack {
  id: string
  label: string
  provider: 'youtube'
  originalUrl: string
  embedUrl: string
}

interface YouTubePlaylist {
  id: string
  title: string
  itemCount: number
  thumbnailUrl: string | null
  embedUrl: string
  originalUrl: string
}

const STORAGE_KEY = 'faithsync_study_music_v1'
const YT_CACHE_KEY = 'faithsync_yt_playlists_v1'

const CURATED_PRESETS: SavedMusicTrack[] = [
  {
    id: 'preset-gospel-worship-1hr',
    label: 'Just You & God (Gospel Worship)',
    provider: 'youtube',
    originalUrl: 'https://music.youtube.com/watch?v=VaeftUmH1lE',
    embedUrl: 'https://www.youtube.com/embed/VaeftUmH1lE?rel=0&modestbranding=1&playsinline=1',
  },
  {
    id: 'preset-deep-soaking-worship',
    label: 'Deep Soaking Worship',
    provider: 'youtube',
    originalUrl: 'https://music.youtube.com/watch?v=orQ3LMou9eo',
    embedUrl: 'https://www.youtube.com/embed/orQ3LMou9eo?rel=0&modestbranding=1&playsinline=1',
  },
  {
    id: 'preset-christian-piano',
    label: 'Time Alone With God (Piano)',
    provider: 'youtube',
    originalUrl: 'https://music.youtube.com/watch?v=pHKpiNpol04',
    embedUrl: 'https://www.youtube.com/embed/pHKpiNpol04?rel=0&modestbranding=1&playsinline=1',
  },
  {
    id: 'preset-peaceful-christian-study',
    label: 'Peaceful Christian Instrumental',
    provider: 'youtube',
    originalUrl: 'https://music.youtube.com/watch?v=lFCMjmTg2RY',
    embedUrl: 'https://www.youtube.com/embed/lFCMjmTg2RY?rel=0&modestbranding=1&playsinline=1',
  },
]

export function parseMusicUrl(rawUrl: string): {
  provider: 'youtube'
  embedUrl: string
  defaultLabel: string
  cleanUrl: string
} | null {
  const trimmed = rawUrl.trim()
  if (!trimmed) return null

  // Extract the first URL if mobile Share pasted extra text around the link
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

  // 1. YouTube & YouTube Music (watch, youtu.be, live, shorts, embed, playlist)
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
        provider: 'youtube',
        embedUrl: `https://www.youtube.com/embed/${encodeURIComponent(videoId)}?rel=0&modestbranding=1&playsinline=1${listSuffix}`,
        defaultLabel: host.includes('music.') ? 'YouTube Music Track' : 'YouTube Worship Track',
        cleanUrl: urlObj.toString(),
      }
    }

    if (rawListId) {
      return {
        provider: 'youtube',
        embedUrl: `https://www.youtube.com/embed/videoseries?list=${encodeURIComponent(rawListId)}&rel=0&modestbranding=1&playsinline=1`,
        defaultLabel: host.includes('music.') ? 'YouTube Music Playlist' : 'YouTube Playlist',
        cleanUrl: urlObj.toString(),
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
  const [libraryTab, setLibraryTab] = useState<'youtube' | 'links'>('youtube')

  // Connected YouTube Account Playlists
  const [ytPlaylists, setYtPlaylists] = useState<YouTubePlaylist[]>([])
  const [ytConnected, setYtConnected] = useState(false)
  const [ytLoading, setYtLoading] = useState(false)
  const [ytConnecting, setYtConnecting] = useState(false)
  const [ytMessage, setYtMessage] = useState<string | null>(null)

  const fetchYouTubePlaylists = useCallback(async (silent = false) => {
    if (!silent) setYtLoading(true)
    setYtMessage(null)
    try {
      const res = await fetch('/api/youtube/playlists', { cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (data?.connected && Array.isArray(data.playlists)) {
        setYtConnected(true)
        setYtPlaylists(data.playlists)
        try {
          localStorage.setItem(YT_CACHE_KEY, JSON.stringify(data.playlists))
        } catch {}
        if (data.playlists.length === 0) {
          setYtMessage('Connected! No playlists found on this YouTube account yet.')
        }
      } else {
        setYtConnected(false)
        if (data?.apiNotEnabled || data?.message) {
          if (!silent || data?.apiNotEnabled) {
            setYtMessage(data.message)
          }
        }
      }
    } catch {
      if (!silent) setYtMessage('Could not reach YouTube right now.')
    } finally {
      setYtLoading(false)
    }
  }, [])

  // Load saved links, cached YT playlists & last active track from localStorage
  useEffect(() => {
    if (typeof window === 'undefined') return
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (Array.isArray(parsed?.savedTracks)) {
          setSavedTracks(
            parsed.savedTracks.filter(
              (t: any) => t?.provider === 'youtube' && !String(t?.embedUrl || '').includes('jfKfPfyJRdk')
            )
          )
        }
        if (
          parsed?.activeTrack?.provider === 'youtube' &&
          parsed?.activeTrack?.id !== 'preset-soaking-piano' &&
          !String(parsed?.activeTrack?.embedUrl || '').includes('jfKfPfyJRdk')
        ) {
          setActiveTrack(parsed.activeTrack)
        }
      }
      const cachedYt = localStorage.getItem(YT_CACHE_KEY)
      if (cachedYt) {
        const parsedYt = JSON.parse(cachedYt)
        if (Array.isArray(parsedYt) && parsedYt.length > 0) {
          setYtPlaylists(parsedYt)
        }
      }
    } catch {}
  }, [])

  // Fetch live YouTube playlists whenever player opens
  useEffect(() => {
    if (!isOpen) return
    const params = new URLSearchParams(window.location.search)
    const justConnected = params.get('yt_connected') === '1'
    if (justConnected) {
      setLibraryTab('youtube')
      // Clean ?yt_connected=1 from URL bar
      params.delete('yt_connected')
      const cleanSearch = params.toString()
      const cleanUrl = `${window.location.pathname}${cleanSearch ? `?${cleanSearch}` : ''}`
      window.history.replaceState({}, '', cleanUrl)
    }
    fetchYouTubePlaylists(!justConnected)
  }, [isOpen, fetchYouTubePlaylists])

  const handleConnectYouTube = async () => {
    setYtConnecting(true)
    setYtMessage(null)
    try {
      const supabase = createClient()
      const currentPath = window.location.pathname || '/clock-in'
      const nextUrl = `${currentPath}?yt_connected=1`
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          scopes: 'https://www.googleapis.com/auth/youtube.readonly',
          redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(nextUrl)}`,
          queryParams: {
            prompt: 'consent',
          },
        },
      })
      if (error) {
        setYtMessage(error.message || 'Could not start YouTube connection.')
        setYtConnecting(false)
      }
    } catch (err: any) {
      setYtMessage(err?.message || 'Could not start YouTube connection.')
      setYtConnecting(false)
    }
  }

  const handleDisconnectYouTube = async () => {
    try {
      await fetch('/api/youtube/playlists', { method: 'DELETE' })
    } catch {}
    setYtConnected(false)
    setYtPlaylists([])
    setYtMessage(null)
    try {
      localStorage.removeItem(YT_CACHE_KEY)
    } catch {}
  }

  const handleSelectYouTubePlaylist = (pl: YouTubePlaylist) => {
    const track: SavedMusicTrack = {
      id: `yt-pl-${pl.id}`,
      label: pl.title,
      provider: 'youtube',
      originalUrl: pl.originalUrl,
      embedUrl: pl.embedUrl,
    }
    setActiveTrack(track)
    persist(savedTracks, track)
  }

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
      setUrlError('Paste a valid YouTube or YouTube Music link.')
      return
    }

    const newTrack: SavedMusicTrack = {
      id: `custom-${Date.now()}`,
      label: labelInput.trim() || parsed.defaultLabel,
      provider: parsed.provider,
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
      className={`fixed z-50 left-3 right-3 sm:left-auto sm:right-5 sm:w-full max-w-sm rounded-3xl border shadow-[0_20px_50px_rgba(0,0,0,0.35)] flex flex-col max-h-[82dvh] overflow-hidden transition-all animate-in fade-in duration-200 ${
        showAddForm
          ? 'top-16 md:top-auto md:bottom-5'
          : 'bottom-20 md:bottom-5'
      } ${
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
              YouTube Music
              {isCollapsed ? ' • Playing' : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              setIsCollapsed(false)
              setShowAddForm((prev) => !prev)
            }}
            className={`px-2 py-1 rounded-lg text-[10px] font-extrabold flex items-center gap-1 cursor-pointer transition-colors ${
              darkOverlay
                ? 'bg-white/10 hover:bg-white/15 text-[#FBBF24]'
                : 'bg-card border border-border hover:border-[#FBBF24] text-text-primary'
            }`}
            title="Paste YouTube Music link"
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
            title="Open in YouTube Music app (Premium ad-free)"
          >
            <ArrowSquareOut size={15} weight="bold" />
          </a>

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
      <div
        className={
          isCollapsed
            ? 'h-0 overflow-hidden opacity-0 pointer-events-none'
            : 'p-3 space-y-3 overflow-y-auto overscroll-contain'
        }
      >
        {/* Paste Custom YouTube Music Link Form */}
        {showAddForm && (
          <form
            onSubmit={handleAddCustomLink}
            className={`p-3 rounded-2xl border space-y-2.5 ${
              darkOverlay
                ? 'bg-white/5 border-white/10'
                : 'bg-card border-border'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-[#FBBF24]">
                <LinkSimple size={13} weight="bold" />
                <span>Add YouTube Music Link</span>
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
              placeholder="Paste YouTube Music or YouTube link..."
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
              placeholder="Optional name (e.g. Morning Study Worship)"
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
                Save &amp; Load
              </button>
            </div>
          </form>
        )}

        {/* Embedded Player Frame (stays mounted, tucked visually while typing a link on mobile) */}
        <div
          className={
            showAddForm
              ? 'h-0 overflow-hidden opacity-0 pointer-events-none md:h-auto md:opacity-100 md:pointer-events-auto rounded-2xl bg-black/90 border border-white/10'
              : 'rounded-2xl overflow-hidden bg-black/90 border border-white/10'
          }
        >
          <iframe
            key={currentTrack.embedUrl}
            src={currentTrack.embedUrl}
            title={currentTrack.label}
            width="100%"
            height="165"
            allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
            loading="lazy"
            className="block border-0"
          />
        </div>

        {/* Library Switcher: My YouTube Playlists vs Links & Presets */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div
              className={`inline-flex p-0.5 rounded-xl border ${
                darkOverlay ? 'bg-white/5 border-white/10' : 'bg-card border-border'
              }`}
            >
              <button
                type="button"
                onClick={() => setLibraryTab('youtube')}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-black flex items-center gap-1 transition-all cursor-pointer ${
                  libraryTab === 'youtube'
                    ? 'bg-[#FBBF24] text-[#1A1610]'
                    : darkOverlay
                    ? 'text-white/65 hover:text-white'
                    : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                <YoutubeLogo size={12} weight="fill" />
                <span>My YouTube</span>
              </button>
              <button
                type="button"
                onClick={() => setLibraryTab('links')}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-black flex items-center gap-1 transition-all cursor-pointer ${
                  libraryTab === 'links'
                    ? 'bg-[#FBBF24] text-[#1A1610]'
                    : darkOverlay
                    ? 'text-white/65 hover:text-white'
                    : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                <Playlist size={12} weight="bold" />
                <span>Links &amp; Presets</span>
              </button>
            </div>

            {libraryTab === 'youtube' && (ytConnected || ytPlaylists.length > 0) && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => (ytConnected ? fetchYouTubePlaylists(false) : handleConnectYouTube())}
                  disabled={ytLoading || ytConnecting}
                  className={`p-1.5 rounded-lg text-[10px] font-bold transition-colors cursor-pointer ${
                    darkOverlay ? 'hover:bg-white/10 text-white/70' : 'hover:bg-subtle text-text-secondary'
                  }`}
                  title={ytConnected ? 'Refresh YouTube playlists' : 'Reconnect YouTube to sync new playlists'}
                >
                  <ArrowsClockwise size={13} weight="bold" className={ytLoading ? 'animate-spin' : ''} />
                </button>
                <button
                  type="button"
                  onClick={handleDisconnectYouTube}
                  className={`p-1.5 rounded-lg text-[10px] font-bold transition-colors cursor-pointer ${
                    darkOverlay ? 'hover:bg-white/10 text-white/55' : 'hover:bg-subtle text-text-muted'
                  }`}
                  title="Disconnect YouTube playlists"
                >
                  <SignOut size={13} weight="bold" />
                </button>
              </div>
            )}
          </div>

          {libraryTab === 'youtube' ? (
            <div className="space-y-2">
              {ytPlaylists.length > 0 ? (
                <div className="max-h-36 overflow-y-auto space-y-1.5 pr-0.5">
                  {ytPlaylists.map((pl) => {
                    const isSelected = currentTrack.id === `yt-pl-${pl.id}`
                    return (
                      <button
                        key={pl.id}
                        type="button"
                        onClick={() => handleSelectYouTubePlaylist(pl)}
                        className={`w-full flex items-center gap-2.5 p-1.5 rounded-xl border text-left transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-[#FBBF24]/15 border-[#FBBF24] text-text-primary'
                            : darkOverlay
                            ? 'bg-white/5 border-white/10 hover:border-[#FBBF24]/50 text-white/90'
                            : 'bg-card border-border hover:border-[#FBBF24]/60 text-text-primary'
                        }`}
                      >
                        {pl.thumbnailUrl ? (
                          <img
                            src={pl.thumbnailUrl}
                            alt={pl.title}
                            className="w-10 h-10 rounded-lg object-cover shrink-0 bg-black/40"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-lg bg-[#FF0000]/15 text-[#FF0000] flex items-center justify-center shrink-0">
                            <YoutubeLogo size={18} weight="fill" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className={`text-xs font-bold truncate ${darkOverlay ? 'text-white' : 'text-text-primary'}`}>
                            {pl.title}
                          </p>
                          <p className={`text-[10px] font-semibold ${darkOverlay ? 'text-white/55' : 'text-text-muted'}`}>
                            {pl.itemCount > 0 ? `${pl.itemCount} tracks` : 'YouTube Music Playlist'}
                          </p>
                        </div>
                        <div
                          className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
                            isSelected ? 'bg-[#FBBF24] text-[#1A1610]' : 'bg-black/15 text-[#FBBF24]'
                          }`}
                        >
                          <Play size={11} weight="fill" />
                        </div>
                      </button>
                    )
                  })}
                </div>
              ) : (
                <div
                  className={`p-3 rounded-2xl border text-center space-y-2 ${
                    darkOverlay ? 'bg-white/5 border-white/10' : 'bg-card border-border'
                  }`}
                >
                  <p className={`text-[11px] font-medium leading-snug ${darkOverlay ? 'text-white/75' : 'text-text-secondary'}`}>
                    Connect your YouTube account to pick directly from your own YouTube &amp; YT Music playlists.
                  </p>
                  <button
                    type="button"
                    onClick={handleConnectYouTube}
                    disabled={ytConnecting || ytLoading}
                    className="w-full py-2 px-3 rounded-xl bg-[#FF0000] hover:bg-[#DC2626] text-white text-xs font-black flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.98] transition-all cursor-pointer disabled:opacity-60"
                  >
                    <YoutubeLogo size={16} weight="fill" />
                    <span>{ytConnecting ? 'Connecting YouTube...' : 'Connect YouTube Account'}</span>
                  </button>
                </div>
              )}

              {ytMessage && (
                <p className="text-[11px] font-semibold text-amber-500 dark:text-[#FBBF24] leading-snug px-0.5">
                  {ytMessage}
                </p>
              )}
            </div>
          ) : (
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
          )}
        </div>
      </div>
    </div>
  )
}
