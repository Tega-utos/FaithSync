import { NextResponse, type NextRequest } from 'next/server'

export interface YouTubePlaylistItem {
  id: string
  title: string
  itemCount: number
  thumbnailUrl: string | null
  embedUrl: string
  originalUrl: string
}

export async function GET(request: NextRequest) {
  const token = request.cookies.get('fs_yt_access_token')?.value

  if (!token) {
    return NextResponse.json({
      connected: false,
      needsReconnect: true,
      playlists: [],
    })
  }

  try {
    // 1. Fetch user's YouTube & YouTube Music playlists
    const plRes = await fetch(
      'https://www.googleapis.com/youtube/v3/playlists?part=snippet,contentDetails&mine=true&maxResults=25',
      {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      }
    )

    if (plRes.status === 401) {
      const res = NextResponse.json({
        connected: false,
        needsReconnect: true,
        playlists: [],
        message: 'YouTube session expired. Tap Connect YouTube to refresh your playlists.',
      })
      res.cookies.delete('fs_yt_access_token')
      return res
    }

    const plJson = await plRes.json().catch(() => ({}))

    if (!plRes.ok) {
      const apiReason = plJson?.error?.errors?.[0]?.reason || ''
      const apiMsg = plJson?.error?.message || 'Could not load YouTube playlists.'
      const isApiDisabled =
        apiReason === 'accessNotConfigured' ||
        apiMsg.toLowerCase().includes('has not been used in project') ||
        apiMsg.toLowerCase().includes('is disabled')

      const isMissingScope =
        apiReason === 'insufficientPermissions' ||
        plRes.status === 403 && !isApiDisabled

      return NextResponse.json({
        connected: false,
        needsReconnect: isMissingScope,
        apiNotEnabled: isApiDisabled,
        playlists: [],
        message: isApiDisabled
          ? 'YouTube Data API v3 is not enabled yet in Google Cloud Console.'
          : isMissingScope
          ? 'YouTube permission was not granted. Tap Connect YouTube and allow YouTube access.'
          : apiMsg,
      })
    }

    const playlists: YouTubePlaylistItem[] = (plJson.items || [])
      .filter((item: any) => item?.id && item?.snippet?.title)
      .map((item: any) => {
        const id = String(item.id)
        const thumb =
          item.snippet?.thumbnails?.medium?.url ||
          item.snippet?.thumbnails?.default?.url ||
          null
        return {
          id,
          title: String(item.snippet.title),
          itemCount: Number(item.contentDetails?.itemCount || 0),
          thumbnailUrl: thumb,
          embedUrl: `https://www.youtube.com/embed/videoseries?list=${encodeURIComponent(id)}&rel=0&modestbranding=1&playsinline=1`,
          originalUrl: `https://music.youtube.com/playlist?list=${encodeURIComponent(id)}`,
        }
      })

    // 2. Also fetch the user's "Liked Music / Liked Videos" playlist if available
    try {
      const chRes = await fetch(
        'https://www.googleapis.com/youtube/v3/channels?part=contentDetails&mine=true',
        {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        }
      )
      if (chRes.ok) {
        const chJson = await chRes.json().catch(() => ({}))
        const likesId = chJson?.items?.[0]?.contentDetails?.relatedPlaylists?.likes
        if (likesId && !playlists.some((p) => p.id === likesId)) {
          playlists.unshift({
            id: likesId,
            title: 'Liked Music & Videos',
            itemCount: 0,
            thumbnailUrl: null,
            embedUrl: `https://www.youtube.com/embed/videoseries?list=${encodeURIComponent(likesId)}&rel=0&modestbranding=1&playsinline=1`,
            originalUrl: `https://music.youtube.com/playlist?list=${encodeURIComponent(likesId)}`,
          })
        }
      }
    } catch {
      // Optional enrichment — safe to ignore
    }

    return NextResponse.json({
      connected: true,
      playlists,
    })
  } catch (err: any) {
    return NextResponse.json(
      {
        connected: false,
        playlists: [],
        message: err?.message || 'Network error reaching YouTube.',
      },
      { status: 500 }
    )
  }
}

export async function DELETE() {
  const res = NextResponse.json({ disconnected: true })
  res.cookies.delete('fs_yt_access_token')
  return res
}
