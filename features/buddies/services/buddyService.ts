import { createClient } from '@/lib/supabase/client'
import { normalizeCode } from '@/lib/utils/syncCodes'
import { getMemoryCache, setMemoryCache, invalidateMemoryCache } from '@/lib/cache/clientCache'
import { getDevotionState } from '@/lib/devotionSync'
import { getChatLastReadAt } from '@/lib/utils/chatUnread'

export interface BuddyProfile {
  id: string
  displayName: string
  avatarUrl: string | null
  church: string
  buddyCode: string
}

export interface BuddyConnectionItem {
  id: string
  userId: string
  buddyId: string
  status: 'pending' | 'accepted' | 'declined' | 'blocked'
  partnerId: string
  partnerName: string
  partnerInitial: string
  partnerAvatar: string | null
  partnerChurch: string
  partnerBuddyCode: string
  isRequester: boolean
  createdAt: string
  isOnline?: boolean
  isLiveNow?: boolean
  liveDiscipline?: 'prayer' | 'study'
  liveFocusText?: string
  liveStartedAt?: string
  liveDurationMins?: number
  lastActive?: string
  lastMessage?: string
  unreadCount?: number
}

export interface BuddyChatMessage {
  id: string
  chat_id?: string | null
  sender_id: string
  recipient_id?: string | null
  sender_name?: string
  sender_initial?: string
  content: string
  created_at: string
  message_type?:
    | 'text'
    | 'clockin_invite'
    | 'nudge'
    | 'verse_share'
    | 'scripture'
    | 'image'
    | 'system'
    | 'prayer_request'
  meta?: {
    discipline?: 'prayer' | 'study'
    durationMins?: number
    focusText?: string
    startedAt?: string
    scheduledAt?: string
    isScheduled?: boolean
    imageUrl?: string
    verseReference?: string
    verseText?: string
    versionId?: string
    senderName?: string
    [key: string]: any
  }
}

/**
 * Stage 2: Search user by exact normalized Sync Code with Anti-Solo validation
 */
export async function searchUserBySyncCode(
  code: string,
  currentUserId?: string
): Promise<{ user: BuddyProfile | null; error?: string }> {
  const normalized = normalizeCode(code)
  if (!normalized) {
    return { user: null, error: 'Please enter a Sync Code.' }
  }

  const supabase = createClient()
  const cleanCore = normalized.replace(/^(FS|SYNC)[-_]?/, '')
  const possibleCodes = [
    normalized,
    cleanCore,
    `FS-${cleanCore}`,
    `FS${cleanCore}`,
    `SYNC-${cleanCore}`,
    `SYNC${cleanCore}`,
  ]

  const { data, error } = await supabase
    .from('profiles')
    .select('id, display_name, avatar_url, buddy_code')
    .in('buddy_code', possibleCodes)
    .maybeSingle()

  if (error || !data) {
    return { user: null, error: 'No believer found with this Sync Code. Please verify and try again.' }
  }

  if (currentUserId && data.id === currentUserId) {
    return { user: null, error: 'The Anti-Solo Rule: You cannot add yourself as an accountability buddy.' }
  }

  return {
    user: {
      id: data.id,
      displayName: data.display_name || 'A Believer',
      avatarUrl: data.avatar_url,
      church: 'Local Assembly',
      buddyCode: data.buddy_code || normalized,
    },
  }
}

/**
 * Stage 3: Send a buddy request by code via server API (bypasses any client RLS restrictions)
 */
export async function sendBuddyCodeConnect(
  code: string
): Promise<{ success: boolean; status?: 'pending' | 'accepted'; message?: string; error?: string }> {
  const supabase = createClient()
  const {
    data: { session },
  } = await supabase.auth.getSession()

  const userId = session?.user?.id

  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (session?.access_token) {
      headers['Authorization'] = `Bearer ${session.access_token}`
    }

    const res = await fetch('/api/buddy/connect', {
      method: 'POST',
      headers,
      body: JSON.stringify({ code, userId }),
    })
    const data = await res.json()
    if (!res.ok) {
      return { success: false, error: data.error || 'Failed to connect with buddy.' }
    }
    return { success: true, status: data.status, message: data.message }
  } catch (err: any) {
    return { success: false, error: err?.message || 'Network error while adding buddy.' }
  }
}

/**
 * Stage 3: Send a buddy request by User ID or auto-accept if mutual request exists
 */
export async function sendBuddyRequest(
  targetUserId: string,
  currentUserId: string
): Promise<{ success: boolean; status: 'pending' | 'accepted'; connectionId?: string; error?: string }> {
  if (targetUserId === currentUserId) {
    return { success: false, status: 'pending', error: 'You cannot connect with yourself.' }
  }

  const supabase = createClient()

  // 1. Check existing connection between the two users
  const { data: existing } = await supabase
    .from('buddies')
    .select('id, user_id, buddy_id, status')
    .or(`and(user_id.eq.${currentUserId},buddy_id.eq.${targetUserId}),and(user_id.eq.${targetUserId},buddy_id.eq.${currentUserId})`)
    .maybeSingle()

  if (existing) {
    if (existing.status === 'accepted') {
      return { success: true, status: 'accepted', connectionId: existing.id }
    }

    // If target previously sent request to current user, auto-approve!
    if (existing.status === 'pending' && existing.user_id === targetUserId) {
      const { error: updateErr } = await supabase
        .from('buddies')
        .update({ status: 'accepted' })
        .eq('id', existing.id)

      if (!updateErr) {
        return { success: true, status: 'accepted', connectionId: existing.id }
      }
    }

    return { success: true, status: 'pending', connectionId: existing.id }
  }

  // 2. Insert new pending buddy request
  const { data: inserted, error: insertErr } = await supabase
    .from('buddies')
    .insert({
      user_id: currentUserId,
      buddy_id: targetUserId,
      status: 'pending',
      permissions: {
        canInviteToClockIn: true,
        sendNotificationOnStart: true,
        shareHistory: true,
      },
    })
    .select('id, status')
    .single()

  if (insertErr || !inserted) {
    console.error('Failed to insert buddy request:', insertErr)
    return { success: false, status: 'pending', error: insertErr?.message || 'Failed to send buddy request.' }
  }

  // 3. Dispatch notification to target user
  try {
    const { data: senderProf } = await supabase
      .from('profiles')
      .select('display_name')
      .eq('id', currentUserId)
      .single()

    const senderName = senderProf?.display_name || 'A Believer'
    await supabase.from('notifications').insert({
      user_id: targetUserId,
      sender_id: currentUserId,
      type: 'buddy_request',
      title: 'New Buddy Request',
      text: `**${senderName}** sent you an accountability buddy request!`,
      route_url: '/sync',
    })
  } catch (notifErr) {
    console.error('Notification dispatch error (non-fatal):', notifErr)
  }

  return { success: true, status: 'pending', connectionId: inserted.id }
}

/**
 * Stage 5: Approve an incoming buddy request
 */
export async function approveBuddyRequest(
  connectionId: string,
  currentUserId: string
): Promise<{ success: boolean; error?: string }> {
  const supabase = createClient()
  const {
    data: { session },
  } = await supabase.auth.getSession()

  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (session?.access_token) {
      headers['Authorization'] = `Bearer ${session.access_token}`
    }

    const res = await fetch('/api/buddy/approve', {
      method: 'POST',
      headers,
      body: JSON.stringify({ connectionId, userId: currentUserId }),
    })
    const data = await res.json()
    if (res.ok && data.success) {
      return { success: true }
    }
  } catch {}

  // Fallback direct update
  const { data: updated, error } = await supabase
    .from('buddies')
    .update({ status: 'accepted' })
    .eq('id', connectionId)
    .select('id, user_id, buddy_id')
    .single()

  if (error || !updated) {
    console.error('Approve buddy error:', error)
    return { success: false, error: error?.message || 'Failed to approve buddy request.' }
  }

  // Ensure buddy_chats conversation exists
  try {
    const { data: existingChat } = await supabase
      .from('buddy_chats')
      .select('id')
      .eq('buddy_connection_id', connectionId)
      .maybeSingle()

    if (!existingChat) {
      await supabase.from('buddy_chats').insert({
        buddy_connection_id: connectionId,
      })
    }
  } catch (chatErr) {
    console.error('Chat creation error:', chatErr)
  }

  return { success: true }
}

/**
 * Reject or delete a buddy request/connection
 */
export async function deleteBuddyConnection(
  connectionId: string
): Promise<{ success: boolean; error?: string }> {
  const supabase = createClient()
  const { error } = await supabase.from('buddies').delete().eq('id', connectionId)
  if (error) {
    return { success: false, error: error.message }
  }
  return { success: true }
}

export async function getMyBuddies(currentUserId: string, forceFresh = false): Promise<{
  active: BuddyConnectionItem[]
  pendingIncoming: BuddyConnectionItem[]
  pendingOutgoing: BuddyConnectionItem[]
}> {
  const cacheKey = `buddies_list_${currentUserId}`
  if (!forceFresh) {
    const cached = getMemoryCache<{
      active: BuddyConnectionItem[]
      pendingIncoming: BuddyConnectionItem[]
      pendingOutgoing: BuddyConnectionItem[]
    }>(cacheKey, 90_000)
    if (cached) return cached
  }

  const supabase = createClient()
  const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString()

  try {
    // 1. Fetch buddy connections
    const { data: buddiesRows, error: buddiesErr } = await supabase
      .from('buddies')
      .select('id, user_id, buddy_id, status, created_at')
      .or(`user_id.eq.${currentUserId},buddy_id.eq.${currentUserId}`)
      .order('created_at', { ascending: false })

    if (buddiesErr || !buddiesRows || buddiesRows.length === 0) {
      if (buddiesErr) console.error('getMyBuddies error:', buddiesErr)
      return { active: [], pendingIncoming: [], pendingOutgoing: [] }
    }

    // 2. Collect unique partner IDs
    const partnerIds = Array.from(
      new Set(
        buddiesRows.map((r: any) => (r.user_id === currentUserId ? r.buddy_id : r.user_id)).filter(Boolean)
      )
    )

    // 3. Fetch partner profiles, active sessions, live clock-in invites, and latest messages in parallel
    const [profilesRes, sessionsRes, messagesRes, recentMsgsRes] = await Promise.all([
      partnerIds.length > 0
        ? supabase.from('profiles').select('id, display_name, avatar_url, buddy_code').in('id', partnerIds)
        : Promise.resolve({ data: [] }),
      supabase
        .from('sessions')
        .select('id, user_id, type, started_at, ended_at')
        .eq('is_complete', false)
        .is('ended_at', null)
        .gte('started_at', twoHoursAgo),
      (supabase.from('messages') as any)
        .select('id, sender_id, recipient_id, content, message_type, meta, created_at')
        .or(`sender_id.eq.${currentUserId},recipient_id.eq.${currentUserId}`)
        .in('message_type', ['clockin_invite', 'system'])
        .gte('created_at', twoHoursAgo)
        .order('created_at', { ascending: true }),
      (supabase.from('messages') as any)
        .select('id, sender_id, recipient_id, content, message_type, meta, created_at')
        .or(`sender_id.eq.${currentUserId},recipient_id.eq.${currentUserId}`)
        .order('created_at', { ascending: false })
        .limit(200),
    ])

    const latestMsgByPartner = new Map<string, any>()
    const unreadByPartner = new Map<string, number>()
    if (recentMsgsRes?.data) {
      for (const m of recentMsgsRes.data) {
        const otherId = m.sender_id === currentUserId ? m.recipient_id : m.sender_id
        if (!otherId) continue
        if (!latestMsgByPartner.has(otherId)) {
          latestMsgByPartner.set(otherId, m)
        }
        if (m.sender_id === otherId && m.message_type !== 'system') {
          const lastReadMs = getChatLastReadAt(`buddy:${otherId}`)
          const createdMs = new Date(m.created_at).getTime()
          if (lastReadMs > 0 && createdMs > lastReadMs) {
            unreadByPartner.set(otherId, (unreadByPartner.get(otherId) || 0) + 1)
          }
        }
      }
    }

    const formatBuddyPreview = (msg: any): string => {
      if (!msg) return 'Altar ready — tap to check in together'
      const isMe = msg.sender_id === currentUserId
      const type = msg.message_type || 'text'

      if (type === 'clockin_invite') {
        const disc = msg.meta?.discipline === 'study' ? 'Scripture Study' : 'Prayer'
        const mins = Number(msg.meta?.durationMins) || 15
        const startRef = msg.meta?.scheduledAt || msg.meta?.startedAt || msg.created_at
        const state = getDevotionState(startRef, mins, msg.meta?.endedAt)
        if (state === 'live') {
          return isMe
            ? `⏱️ You started a ${mins}m ${disc} altar`
            : `⏱️ Live ${mins}m ${disc} in progress`
        }
        if (state === 'scheduled') {
          return `📅 Scheduled ${mins}m ${disc} together`
        }
        return `✓ Completed ${mins}m ${disc} session`
      }

      if (type === 'scripture' || type === 'verse_share') {
        const ref = msg.meta?.verseReference || 'Scripture'
        return isMe ? `📖 You shared ${ref}` : `📖 Shared ${ref}`
      }

      if (type === 'image') {
        return isMe ? '📷 You shared a photo' : '📷 Shared a photo'
      }

      if (type === 'nudge') {
        return isMe ? '👋 You nudged them to stay steady' : '👋 Nudged you to keep showing up'
      }

      if (type === 'system') {
        return msg.content || 'Accountability update'
      }

      return isMe ? `You: ${msg.content}` : msg.content
    }

    const profilesMap = new Map<string, any>()
    if (profilesRes.data) {
      profilesRes.data.forEach((p: any) => {
        if (p?.id) profilesMap.set(p.id, p)
      })
    }

    // 4. Build live users map
    const liveUsersMap = new Map<
      string,
      {
        discipline: 'prayer' | 'study'
        focusText?: string
        startedAt?: string
        durationMins?: number
      }
    >()

    // Only genuine active, un-ended Buddy clockin_invite sessions between this pair should show "Join Live"
    // (Never show "Join Live" for a buddy's private solo session or orphaned sessions row!)
    if (messagesRes.data) {
      const now = Date.now()
      const latestEndedByPartner = new Map<string, number>()
      messagesRes.data.forEach((m: any) => {
        if (m.message_type !== 'system') return
        const isEndMarker =
          Boolean(m.meta?.sessionEnded || m.meta?.endedAt) ||
          String(m.content || '').toLowerCase().includes('ended')
        if (!isEndMarker) return
        const otherId = m.sender_id === currentUserId ? m.recipient_id : m.sender_id
        const ts = new Date(m.created_at).getTime()
        if (otherId && ts > (latestEndedByPartner.get(otherId) || 0)) {
          latestEndedByPartner.set(otherId, ts)
        }
      })

      messagesRes.data.forEach((m: any) => {
        if (m.message_type !== 'clockin_invite' || !m.meta) return
        if (m.meta.endedAt) return
        const partnerId = m.sender_id === currentUserId ? m.recipient_id : m.sender_id
        if (!partnerId) return
        const createdMs = new Date(m.created_at).getTime()
        if ((latestEndedByPartner.get(partnerId) || 0) >= createdMs) return

        const startMs = m.meta.scheduledAt
          ? new Date(m.meta.scheduledAt).getTime()
          : m.meta.startedAt
          ? new Date(m.meta.startedAt).getTime()
          : createdMs
        const durationMins = Number(m.meta.durationMins) || 15
        if (now >= startMs && now < startMs + durationMins * 60 * 1000) {
          liveUsersMap.set(partnerId, {
            discipline: m.meta.discipline === 'study' ? 'study' : 'prayer',
            focusText: m.meta.focusText,
            startedAt: m.meta.startedAt || m.created_at,
            durationMins,
          })
        }
      })
    }

    const active: BuddyConnectionItem[] = []
    const pendingIncoming: BuddyConnectionItem[] = []
    const pendingOutgoing: BuddyConnectionItem[] = []

    buddiesRows.forEach((row: any) => {
      const isRequester = row.user_id === currentUserId
      const partnerId = isRequester ? row.buddy_id : row.user_id
      const partner = profilesMap.get(partnerId)
      const partnerName = partner?.display_name || 'A Believer'

      const liveInfo = liveUsersMap.get(partnerId)
      const isLive = Boolean(liveInfo)
      const liveDisc = liveInfo?.discipline || 'prayer'

      const item: BuddyConnectionItem = {
        id: row.id,
        userId: row.user_id,
        buddyId: row.buddy_id,
        status: row.status,
        partnerId,
        partnerName,
        partnerInitial: partnerName.charAt(0).toUpperCase(),
        partnerAvatar: partner?.avatar_url || null,
        partnerChurch: 'Local Assembly',
        partnerBuddyCode: partner?.buddy_code || '',
        isRequester,
        createdAt: row.created_at,
        isOnline: isLive,
        isLiveNow: isLive,
        liveDiscipline: liveDisc,
        liveFocusText: liveInfo?.focusText,
        liveStartedAt: liveInfo?.startedAt,
        liveDurationMins: liveInfo?.durationMins,
        lastActive: isLive ? 'Live now' : 'Offline',
        lastMessage: formatBuddyPreview(latestMsgByPartner.get(partnerId)),
        unreadCount: unreadByPartner.get(partnerId) || 0,
      }

      if (row.status === 'accepted') {
        active.push(item)
      } else if (row.status === 'pending') {
        if (isRequester) {
          pendingOutgoing.push(item)
        } else {
          pendingIncoming.push(item)
        }
      }
    })

    const result = { active, pendingIncoming, pendingOutgoing }
    setMemoryCache(cacheKey, result)
    return result
  } catch (err) {
    console.error('getMyBuddies unexpected error:', err)
    return { active: [], pendingIncoming: [], pendingOutgoing: [] }
  }
}

/**
 * Real-time subscription to automatically refresh buddy state on changes
 */
export function subscribeToBuddyUpdates(
  currentUserId: string,
  onChange: () => void
): () => void {
  const supabase = createClient()
  const channel = supabase
    .channel(`buddies_realtime_${currentUserId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'buddies',
      },
      (payload) => {
        const record = (payload.new || payload.old) as any
        if (record && (record.user_id === currentUserId || record.buddy_id === currentUserId)) {
          onChange()
        }
      }
    )
    .subscribe()

  return () => {
    supabase.removeChannel(channel)
  }
}

/**
 * Real-time Chat Functions with Persistent Backend & Local Cache
 */
export async function fetchBuddyMessages(buddyId: string, currentUserId: string): Promise<BuddyChatMessage[]> {
  const cacheKey = `faithsync_buddy_msgs_${buddyId}`

  // 1. Try server API route first
  try {
    const supabase = createClient()
    const { data: { session } } = await supabase.auth.getSession()

    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (session?.access_token) {
      headers['Authorization'] = `Bearer ${session.access_token}`
    }

    const res = await fetch(`/api/buddy/message?buddyId=${encodeURIComponent(buddyId)}`, {
      method: 'GET',
      headers,
    })

    if (res.ok) {
      const data = await res.json()
      if (Array.isArray(data.messages)) {
        const msgs: BuddyChatMessage[] = data.messages.map((m: any) => ({
          id: m.id,
          sender_id: m.sender_id,
          content: m.content,
          message_type: m.message_type as any,
          meta: m.meta,
          created_at: m.created_at,
        }))

        if (typeof window !== 'undefined') {
          try {
            localStorage.setItem(cacheKey, JSON.stringify(msgs))
          } catch (_) {}
        }
        return msgs
      }
    }
  } catch (apiErr) {
    console.warn('Buddy messages server fetch note:', apiErr)
  }

  // 2. Direct client query fallback
  try {
    const supabase = createClient()
    const { data: messages, error } = await supabase
      .from('messages')
      .select('*')
      .or(
        `and(sender_id.eq.${currentUserId},recipient_id.eq.${buddyId}),and(sender_id.eq.${buddyId},recipient_id.eq.${currentUserId})`
      )
      .order('created_at', { ascending: true })

    if (!error && Array.isArray(messages)) {
      const msgs: BuddyChatMessage[] = messages.map((m: any) => ({
        id: m.id,
        sender_id: m.sender_id,
        content: m.content,
        message_type: m.message_type as any,
        meta: m.meta,
        created_at: m.created_at,
      }))

      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(cacheKey, JSON.stringify(msgs))
        } catch (_) {}
      }
      return msgs
    }
  } catch (clientErr) {
    console.warn('Buddy messages client fetch note:', clientErr)
  }

  // 3. Return local storage cache if offline or error
  if (typeof window !== 'undefined') {
    try {
      const cached = localStorage.getItem(cacheKey)
      if (cached) {
        return JSON.parse(cached)
      }
    } catch (_) {}
  }

  return []
}

// Registry of active, subscribed Realtime channels keyed by sorted buddy pair
const activeBuddyChannels = new Map<string, any>()

function getBuddyPairKey(userA: string, userB: string): string {
  return [userA, userB].sort().join('_')
}

async function resolveClientBuddyChatId(
  supabase: ReturnType<typeof createClient>,
  currentUserId: string,
  buddyId: string
): Promise<string> {
  const { data: connections, error: connError } = await (supabase.from('buddies') as any)
    .select('id, status')
    .or(
      `and(user_id.eq.${currentUserId},buddy_id.eq.${buddyId}),and(user_id.eq.${buddyId},buddy_id.eq.${currentUserId})`
    )

  if (connError) {
    throw new Error(connError.message || 'Failed to verify buddy connection.')
  }

  const connection = (connections || []).find((c: any) => c.status === 'accepted')
  if (!connection) {
    throw new Error('You can only message accepted accountability buddies or active Square connections.')
  }

  const { data: existingChat } = await (supabase.from('buddy_chats') as any)
    .select('id')
    .eq('buddy_connection_id', connection.id)
    .maybeSingle()

  if (existingChat?.id) return existingChat.id

  const { data: createdChat, error: createErr } = await (supabase.from('buddy_chats') as any)
    .insert({ buddy_connection_id: connection.id })
    .select('id')
    .single()

  if (createdChat?.id) return createdChat.id

  const { data: retryChat } = await (supabase.from('buddy_chats') as any)
    .select('id')
    .eq('buddy_connection_id', connection.id)
    .maybeSingle()

  if (retryChat?.id) return retryChat.id

  throw new Error(createErr?.message || 'Failed to initialize buddy chat room.')
}

function appendMessageToLocalCache(buddyId: string, msg: BuddyChatMessage) {
  if (typeof window === 'undefined') return
  const cacheKey = `faithsync_buddy_msgs_${buddyId}`
  try {
    const cached = JSON.parse(localStorage.getItem(cacheKey) || '[]')
    const updated = [...cached.filter((m: any) => m.id !== msg.id), msg]
    localStorage.setItem(cacheKey, JSON.stringify(updated))
  } catch (_) {}
}

export function broadcastBuddyMessage(
  buddyId: string,
  currentUserId: string,
  message: BuddyChatMessage
) {
  try {
    const pairKey = getBuddyPairKey(currentUserId, buddyId)
    const channel = activeBuddyChannels.get(pairKey)
    if (channel) {
      channel.send({
        type: 'broadcast',
        event: 'new_message',
        payload: { message },
      })
    }
  } catch (_) {}
}

export async function sendBuddyMessage(
  buddyId: string,
  currentUserId: string,
  content: string,
  messageType: string = 'text',
  meta?: any
): Promise<BuddyChatMessage> {
  const supabase = createClient()
  const {
    data: { session },
  } = await supabase.auth.getSession()

  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (session?.access_token) {
    headers['Authorization'] = `Bearer ${session.access_token}`
  }

  let finalMsg: BuddyChatMessage | null = null
  let apiErrorMessage: string | null = null
  let shouldFallbackToClient = false

  // 1. Try server API route first for authenticated server-side insertion & notification dispatch
  try {
    const res = await fetch('/api/buddy/message', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        recipientId: buddyId,
        content: content.trim(),
        messageType,
        meta,
      }),
    })
    const data = await res.json().catch(() => ({}))
    if (res.ok && data.message) {
      finalMsg = {
        id: data.message.id,
        chat_id: data.message.chat_id,
        sender_id: data.message.sender_id,
        recipient_id: data.message.recipient_id,
        content: data.message.content,
        message_type: data.message.message_type as any,
        meta: data.message.meta,
        created_at: data.message.created_at,
      }
    } else if (res.status >= 400 && res.status < 500) {
      // Explicit validation, permission, or rate-limit error — surface directly without bypassing
      throw new Error(data.error || 'Unable to send message.')
    } else {
      apiErrorMessage = data.error || `Server error (${res.status})`
      shouldFallbackToClient = true
    }
  } catch (apiErr: any) {
    if (apiErr instanceof Error && !shouldFallbackToClient && apiErr.message !== 'Failed to fetch') {
      // Re-throw explicit 4xx errors immediately
      if (!apiErr.message.includes('fetch')) {
        throw apiErr
      }
    }
    apiErrorMessage = apiErr?.message || 'Network error while sending message'
    shouldFallbackToClient = true
  }

  // 2. Direct client fallback insert (populates BOTH chat_id and recipient_id)
  if (!finalMsg && shouldFallbackToClient) {
    try {
      const chatId = await resolveClientBuddyChatId(supabase, currentUserId, buddyId)
      const { data: newMsg, error } = await (supabase.from('messages') as any)
        .insert({
          chat_id: chatId,
          sender_id: currentUserId,
          recipient_id: buddyId,
          content: content.trim(),
          message_type: messageType,
          meta: meta || {},
          created_at: new Date().toISOString(),
        })
        .select('id, chat_id, sender_id, recipient_id, content, message_type, meta, created_at')
        .single()

      if (error || !newMsg) {
        throw new Error(error?.message || apiErrorMessage || 'Failed to save message.')
      }

      finalMsg = {
        id: newMsg.id,
        chat_id: newMsg.chat_id,
        sender_id: newMsg.sender_id,
        recipient_id: newMsg.recipient_id,
        content: newMsg.content,
        message_type: newMsg.message_type as any,
        meta: newMsg.meta,
        created_at: newMsg.created_at,
      }
    } catch (clientErr: any) {
      console.error('Client message insert failed:', clientErr)
      throw new Error(clientErr?.message || apiErrorMessage || 'Failed to send message.')
    }
  }

  if (!finalMsg) {
    throw new Error(apiErrorMessage || 'Failed to send message.')
  }

  appendMessageToLocalCache(buddyId, finalMsg)
  broadcastBuddyMessage(buddyId, currentUserId, finalMsg)

  return finalMsg
}

/**
 * Send a persistent accountability nudge memo (saved in chat + in-app/push alert + Realtime broadcast)
 */
export async function sendBuddyNudge(
  buddyId: string,
  currentUserId: string,
  content?: string,
  scripture?: { verseReference?: string; verseText?: string }
): Promise<BuddyChatMessage> {
  const supabase = createClient()
  const {
    data: { session },
  } = await supabase.auth.getSession()

  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (session?.access_token) {
    headers['Authorization'] = `Bearer ${session.access_token}`
  }

  const res = await fetch('/api/buddy/nudge', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      buddyId,
      content,
      verseReference: scripture?.verseReference,
      verseText: scripture?.verseText,
    }),
  })

  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data.message?.id) {
    throw new Error(data.error || 'Failed to send nudge.')
  }

  const savedMsg: BuddyChatMessage = {
    id: data.message.id,
    chat_id: data.message.chat_id,
    sender_id: data.message.sender_id,
    recipient_id: data.message.recipient_id,
    content: data.message.content,
    message_type: data.message.message_type as any,
    meta: data.message.meta,
    created_at: data.message.created_at,
  }

  appendMessageToLocalCache(buddyId, savedMsg)
  broadcastBuddyMessage(buddyId, currentUserId, savedMsg)

  // Also send an instant buzz event over the active Realtime channel
  try {
    const pairKey = getBuddyPairKey(currentUserId, buddyId)
    const channel = activeBuddyChannels.get(pairKey)
    if (channel) {
      channel.send({
        type: 'broadcast',
        event: 'buddy_nudge',
        payload: {
          senderId: currentUserId,
          senderName: data.senderName || 'Your Buddy',
          message: savedMsg.content,
          timestamp: Date.now(),
        },
      })
    }
  } catch (_) {}

  return savedMsg
}

/**
 * Full CRUD real-time subscription scoped to buddy pair with active channel reuse
 */
export function subscribeToBuddyMessages(
  buddyId: string,
  currentUserId: string,
  onChange: (payload?: any) => void
): () => void {
  const supabase = createClient()
  const pairKey = getBuddyPairKey(currentUserId, buddyId)
  const channel = supabase
    .channel(`buddy_chat_${pairKey}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'messages',
      },
      (payload) => {
        const rec = (payload.new || payload.old) as any
        if (
          rec &&
          ((rec.sender_id === currentUserId && rec.recipient_id === buddyId) ||
            (rec.sender_id === buddyId && rec.recipient_id === currentUserId))
        ) {
          onChange(payload)
        }
      }
    )
    .on('broadcast', { event: 'new_message' }, (payload) => {
      onChange(payload)
    })
    .on('broadcast', { event: 'live_clockin_start' }, (payload) => {
      onChange(payload)
    })
    .on('broadcast', { event: 'live_clockin_end' }, (payload) => {
      onChange(payload)
    })
    .on('broadcast', { event: 'buddy_nudge' }, (payload) => {
      onChange(payload)
    })
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        activeBuddyChannels.set(pairKey, channel)
      }
    })

  activeBuddyChannels.set(pairKey, channel)

  return () => {
    if (activeBuddyChannels.get(pairKey) === channel) {
      activeBuddyChannels.delete(pairKey)
    }
    supabase.removeChannel(channel)
  }
}

/**
 * Broadcast live clock-in session state across pair over active subscribed channel
 */
export function broadcastBuddyLiveState(
  buddyId: string,
  currentUserId: string,
  action: 'start' | 'end',
  sessionData?: any
) {
  try {
    const pairKey = getBuddyPairKey(currentUserId, buddyId)
    const channel = activeBuddyChannels.get(pairKey)
    if (channel) {
      channel.send({
        type: 'broadcast',
        event: action === 'start' ? 'live_clockin_start' : 'live_clockin_end',
        payload: { ...sessionData, senderId: currentUserId, timestamp: Date.now() },
      })
    }
  } catch (_) {}
}

/**
 * Delete a message by ID
 */
export async function deleteBuddyMessage(messageId: string): Promise<boolean> {
  const supabase = createClient()
  const { error } = await supabase.from('messages').delete().eq('id', messageId)
  return !error
}

