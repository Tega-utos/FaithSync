import { createClient } from '@/lib/supabase/client'
import { normalizeCode, generateUnambiguousCode } from '@/lib/utils/syncCodes'
import { getMemoryCache, setMemoryCache } from '@/lib/cache/clientCache'
import { getDevotionState } from '@/lib/devotionSync'
import { getChatLastReadAt } from '@/lib/utils/chatUnread'

export interface GroupItem {
  id: string
  name: string
  category: string
  church: string
  code?: string
  guidelines?: string
  memberCount: number
  isLive: boolean
  activeTimeToday: string
  lastMessage?: string
  unreadCount?: number
}

export interface GroupChatMessage {
  id: string
  sender_id: string
  sender_name: string
  sender_initial: string
  content: string
  created_at: string
  message_type?: 'text' | 'clockin_invite' | 'nudge' | 'system' | 'image' | 'scripture'
  meta?: {
    discipline?: 'prayer' | 'study'
    durationMins?: number
    focusText?: string
    startedAt?: string
    scheduledAt?: string
    endedAt?: string
    isScheduled?: boolean
    [key: string]: any
  }
}

export async function fetchGroups(forceFresh = false): Promise<GroupItem[]> {
  const cacheKey = 'public_groups_list'
  if (!forceFresh) {
    const cached = getMemoryCache<GroupItem[]>(cacheKey, 90_000)
    if (cached) return cached
  }

  const supabase = createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString()

  try {
    const [groupsRes, membersRes, recentGroupMsgsRes] = await Promise.all([
      supabase
        .from('groups')
        .select('id, name, category, church, code, guidelines, is_private, created_by, created_at')
        .order('created_at', { ascending: false }),
      supabase.from('group_members').select('group_id, user_id'),
      (supabase.from('group_messages') as any)
        .select('id, group_id, sender_id, content, message_type, meta, created_at')
        .order('created_at', { ascending: false })
        .limit(250),
    ])

    if (groupsRes.error || !groupsRes.data) {
      if (groupsRes.error) console.error('fetchGroups error:', groupsRes.error)
      return []
    }

    const memberCounts = new Map<string, number>()
    const myGroupIds = new Set<string>()
    if (membersRes.data) {
      membersRes.data.forEach((m: any) => {
        if (m.group_id) {
          memberCounts.set(m.group_id, (memberCounts.get(m.group_id) || 0) + 1)
          if (user && m.user_id === user.id) {
            myGroupIds.add(m.group_id)
          }
        }
      })
    }

    const now = Date.now()
    const twoHoursMs = 2 * 60 * 60 * 1000
    const allRecentMsgs: any[] = recentGroupMsgsRes?.data || []

    // Track latest system "ended" marker per group so ended group clock-ins ALWAYS clear LIVE
    const latestEndedByGroup = new Map<string, number>()
    allRecentMsgs.forEach((m: any) => {
      if (!m.group_id || m.message_type !== 'system') return
      const isEndMarker =
        Boolean(m.meta?.sessionEnded || m.meta?.endedAt) ||
        String(m.content || '').toLowerCase().includes('ended')
      if (!isEndMarker) return
      const ts = new Date(m.created_at).getTime()
      if (ts > (latestEndedByGroup.get(m.group_id) || 0)) {
        latestEndedByGroup.set(m.group_id, ts)
      }
    })

    const activeGroupIds = new Set<string>()
    const latestMsgByGroup = new Map<string, any>()
    const unreadByGroup = new Map<string, number>()

    allRecentMsgs.forEach((m: any) => {
      if (!m.group_id) return
      if (!latestMsgByGroup.has(m.group_id)) {
        latestMsgByGroup.set(m.group_id, m)
      }

      const createdMs = new Date(m.created_at).getTime()

      // Count unread messages from other group members
      if (user && m.sender_id && m.sender_id !== user.id && m.message_type !== 'system') {
        const lastReadMs = getChatLastReadAt(`group:${m.group_id}`)
        if (lastReadMs > 0 && createdMs > lastReadMs) {
          unreadByGroup.set(m.group_id, (unreadByGroup.get(m.group_id) || 0) + 1)
        }
      }

      // Check genuinely active, un-ended group clockin_invite
      if (m.message_type === 'clockin_invite' && m.meta && now - createdMs <= twoHoursMs) {
        if (m.meta.endedAt) return
        if ((latestEndedByGroup.get(m.group_id) || 0) >= createdMs) return
        const startMs = m.meta.scheduledAt
          ? new Date(m.meta.scheduledAt).getTime()
          : m.meta.startedAt
          ? new Date(m.meta.startedAt).getTime()
          : createdMs
        const durationMins = Number(m.meta.durationMins) || 15
        if (now >= startMs && now < startMs + durationMins * 60 * 1000) {
          activeGroupIds.add(m.group_id)
        }
      }
    })

    const formatGroupPreview = (msg: any): string => {
      if (!msg) return 'Fellowship altar ready — invite the group to clock in'
      const type = msg.message_type || 'text'
      if (type === 'clockin_invite') {
        const disc = msg.meta?.discipline === 'study' ? 'Scripture Study' : 'Prayer'
        const mins = Number(msg.meta?.durationMins) || 30
        const startRef = msg.meta?.scheduledAt || msg.meta?.startedAt || msg.created_at
        const state = getDevotionState(startRef, mins, msg.meta?.endedAt)
        if (state === 'live') return `⏱️ Live ${mins}m ${disc} cohort in progress`
        if (state === 'scheduled') return `📅 Scheduled ${mins}m ${disc} cohort`
        return `✓ Completed ${mins}m ${disc} cohort`
      }
      if (type === 'scripture' || type === 'verse_share') {
        return `📖 Shared ${msg.meta?.verseReference || 'Scripture'}`
      }
      if (type === 'image') return '📷 Shared a photo'
      return msg.content || 'Fellowship update'
    }

    // Only return groups the current user actually belongs to (joining requires a Group Sync Code)
    const filtered = groupsRes.data.filter(
      (g: any) => myGroupIds.has(g.id) || (user && g.created_by === user.id)
    )
    const result = filtered.map((g: any) => ({
      id: g.id,
      name: g.name,
      category: g.category,
      church: g.church || 'Local Assembly',
      code: g.code || `SYNC-${g.id.slice(0, 6).toUpperCase()}`,
      guidelines: g.guidelines,
      memberCount: memberCounts.get(g.id) || 1,
      isLive: activeGroupIds.has(g.id),
      activeTimeToday: '30m',
      lastMessage: formatGroupPreview(latestMsgByGroup.get(g.id)),
      unreadCount: unreadByGroup.get(g.id) || 0,
    }))

    setMemoryCache(cacheKey, result)
    return result
  } catch (err) {
    console.error('fetchGroups unexpected error:', err)
    return []
  }
}

export async function fetchGroupById(groupId: string): Promise<GroupItem | null> {
  const supabase = createClient()
  const { data: g, error } = await supabase
    .from('groups')
    .select(`
      id,
      name,
      category,
      church,
      code,
      guidelines,
      is_private,
      group_members (count)
    `)
    .eq('id', groupId)
    .maybeSingle()

  if (error || !g) return null

  return {
    id: g.id,
    name: g.name,
    category: g.category,
    church: g.church || 'Local Assembly',
    code: g.code || `SYNC-${g.id.slice(0, 6).toUpperCase()}`,
    guidelines: g.guidelines || undefined,
    memberCount: (g as any).group_members?.[0]?.count || 1,
    isLive: false,
    activeTimeToday: '30m',
  }
}

export async function createGroup(data: {
  name: string
  category: string
  church?: string
  guidelines?: string
  is_private?: boolean
}): Promise<{ id: string; code: string } | null> {
  const supabase = createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) return null

  // Generate unambiguous 6-character group sync code
  const randomSuffix = generateUnambiguousCode(6, '')
  const generatedCode = `SYNC-${randomSuffix}`

  const insertPayload: any = {
    name: data.name,
    category: data.category,
    church: data.church || 'Local Assembly',
    code: generatedCode,
    invite_code: generatedCode,
    guidelines: data.guidelines || null,
    is_private: data.is_private || false,
    created_by: user.id,
  }

  const { data: newGroup, error } = await (supabase
    .from('groups') as any)
    .insert(insertPayload)
    .select('id, code, invite_code')
    .single()

  if (error || !newGroup) {
    console.error('Group create error:', error)
    return null
  }

  // Add creator as owner
  await (supabase.from('group_members') as any).insert({
    group_id: newGroup.id,
    user_id: user.id,
    role: 'owner',
  })

  return { id: newGroup.id, code: newGroup.invite_code || newGroup.code || generatedCode }
}

export async function joinGroupByCode(rawCode: string): Promise<{ success: boolean; group?: GroupItem; error?: string }> {
  const normalized = normalizeCode(rawCode)
  if (!normalized) return { success: false, error: 'Please enter a group sync code.' }

  const supabase = createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) return { success: false, error: 'Please sign in first.' }

  try {
    const cleanCore = normalized.replace(/^(SYNC|GRP)[-_]?/, '')
    const possibleCodes = [
      normalized,
      cleanCore,
      `SYNC-${cleanCore}`,
      `SYNC${cleanCore}`,
      `GRP-${cleanCore}`,
      `GRP${cleanCore}`,
    ]

    // Exact & Prefix Lookups
    let { data: group } = await (supabase
      .from('groups') as any)
      .select('*')
      .or(
        `invite_code.eq.${normalized},code.eq.${normalized},invite_code.eq.${cleanCore},code.eq.${cleanCore},invite_code.eq.SYNC-${cleanCore},code.eq.SYNC-${cleanCore}`
      )
      .maybeSingle()

    if (!group && cleanCore.length >= 4) {
      // Fuzzy ilike fallback
      const { data: fallbackGroup } = await (supabase
        .from('groups') as any)
        .select('*')
        .or(`invite_code.ilike.%${cleanCore}%,code.ilike.%${cleanCore}%`)
        .maybeSingle()
      group = fallbackGroup
    }

    if (!group) {
      return { success: false, error: 'No group found matching this Sync Code. Please verify the code.' }
    }

    // Join the group member table
    await (supabase.from('group_members') as any).upsert(
      {
        group_id: group.id,
        user_id: user.id,
        role: 'member',
      },
      { onConflict: 'group_id,user_id' }
    )

    return {
      success: true,
      group: {
        id: group.id,
        name: group.name,
        category: group.category,
        church: group.church || 'Local Assembly',
        code: group.invite_code || group.code,
        memberCount: 1,
        isLive: false,
        activeTimeToday: '0m',
      },
    }
  } catch (err: any) {
    console.error('joinGroupByCode fatal error:', err)
    return { success: false, error: err?.message || 'Failed to join group.' }
  }
}

export async function fetchGroupMessages(groupId: string): Promise<GroupChatMessage[]> {
  const cacheKey = `faithsync_grp_msgs_${groupId}`

  // 1. Try server API route first
  try {
    const supabase = createClient()
    const { data: { session } } = await supabase.auth.getSession()

    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (session?.access_token) {
      headers['Authorization'] = `Bearer ${session.access_token}`
    }

    const res = await fetch(`/api/group/message?groupId=${encodeURIComponent(groupId)}`, {
      method: 'GET',
      headers,
    })

    if (res.ok) {
      const data = await res.json()
      if (Array.isArray(data.messages)) {
        if (typeof window !== 'undefined') {
          try {
            localStorage.setItem(cacheKey, JSON.stringify(data.messages))
          } catch (_) {}
        }
        return data.messages
      }
    }
  } catch (apiErr) {
    console.warn('Group messages server fetch note:', apiErr)
  }

  // 2. Direct client query fallback
  try {
    const supabase = createClient()
    const { data: messages, error } = await (supabase
      .from('group_messages') as any)
      .select(`
        id,
        sender_id,
        content,
        message_type,
        meta,
        created_at
      `)
      .eq('group_id', groupId)
      .order('created_at', { ascending: true })

    if (!error && Array.isArray(messages)) {
      const senderIds = Array.from(new Set(messages.map((m: any) => m.sender_id))).filter(Boolean) as string[]
      const profileMap: Record<string, string> = {}

      if (senderIds.length > 0) {
        const { data: profiles } = await supabase
          .from('profiles')
          .select('id, display_name, username')
          .in('id', senderIds)

        ;(profiles || []).forEach((p) => {
          profileMap[p.id] = p.display_name || p.username || 'Member'
        })
      }

      const formatted = messages.map((m: any) => {
        const pName = profileMap[m.sender_id] || 'Member'
        return {
          id: m.id,
          sender_id: m.sender_id,
          sender_name: pName,
          sender_initial: pName.charAt(0).toUpperCase(),
          content: m.content,
          created_at: m.created_at,
          message_type: m.message_type,
          meta: m.meta,
        }
      })

      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(cacheKey, JSON.stringify(formatted))
        } catch (_) {}
      }

      return formatted
    }
  } catch (clientErr) {
    console.warn('Group messages client fetch note:', clientErr)
  }

  // 3. Return local cache if offline or on network error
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

export async function sendGroupMessage(
  groupId: string,
  content: string,
  messageType: string = 'text',
  meta?: any
): Promise<GroupChatMessage | null> {
  const cacheKey = `faithsync_grp_msgs_${groupId}`
  const supabase = createClient()
  const {
    data: { session },
  } = await supabase.auth.getSession()

  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (session?.access_token) {
    headers['Authorization'] = `Bearer ${session.access_token}`
  }

  let finalMsg: GroupChatMessage | null = null

  // 1. Try server API route first
  try {
    const res = await fetch('/api/group/message', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        groupId,
        content: content.trim(),
        messageType,
        meta,
      }),
    })

    const data = await res.json().catch(() => ({}))
    if (res.ok && data.message) {
      finalMsg = data.message
    } else if (res.status >= 400 && res.status < 500) {
      throw new Error(data.error || 'Unable to send group message.')
    }
  } catch (apiErr: any) {
    if (apiErr instanceof Error && apiErr.message && !apiErr.message.includes('fetch')) {
      throw apiErr
    }
    console.warn('Group message API route note:', apiErr)
  }

  // 2. Direct client fallback insert if API wasn't available
  if (!finalMsg) {
    try {
      const user = session?.user
      if (!user) return null

      const { data: newMsg, error } = await (supabase
        .from('group_messages') as any)
        .insert({
          group_id: groupId,
          sender_id: user.id,
          content: content.trim(),
          message_type: messageType,
          meta: meta || null,
          created_at: new Date().toISOString(),
        })
        .select('*')
        .single()

      if (!error && newMsg) {
        const pName = user.user_metadata?.full_name || user.user_metadata?.display_name || 'Me'
        finalMsg = {
          id: newMsg.id,
          sender_id: newMsg.sender_id,
          sender_name: pName,
          sender_initial: pName.charAt(0).toUpperCase(),
          content: newMsg.content,
          created_at: newMsg.created_at,
          message_type: newMsg.message_type,
          meta: newMsg.meta,
        }
      }
    } catch (clientErr) {
      console.error('Client group message insert error:', clientErr)
    }
  }

  if (finalMsg) {
    // Update local cache
    if (typeof window !== 'undefined') {
      try {
        const cached = JSON.parse(localStorage.getItem(cacheKey) || '[]')
        const updated = [...cached.filter((m: any) => m.id !== finalMsg!.id), finalMsg]
        localStorage.setItem(cacheKey, JSON.stringify(updated))
      } catch (_) {}
    }

    // Broadcast instant real-time websocket event across group members over active subscribed channel
    broadcastGroupMessage(groupId, finalMsg)

    return finalMsg
  }

  return null
}

// Registry of active subscribed Realtime channels per groupId
const activeGroupChannels = new Map<string, any>()

export function broadcastGroupMessage(groupId: string, message: GroupChatMessage) {
  try {
    const channel = activeGroupChannels.get(groupId)
    if (channel) {
      channel.send({
        type: 'broadcast',
        event: 'new_message',
        payload: { message },
      })
    }
  } catch (_) {}
}

export function broadcastGroupLiveNudge(
  groupId: string,
  payload: { id: string; senderId: string; senderName: string; emoji: string; text: string }
) {
  try {
    const channel = activeGroupChannels.get(groupId)
    if (channel) {
      channel.send({
        type: 'broadcast',
        event: 'group_live_nudge',
        payload,
      })
    }
  } catch (_) {}
}

/**
 * Full CRUD real-time subscription for group messages with active channel reuse
 */
export function subscribeToGroupMessages(
  groupId: string,
  onChange: (payload?: any) => void
): () => void {
  const supabase = createClient()
  const channel = supabase
    .channel(`group_chat_${groupId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'group_messages',
        filter: `group_id=eq.${groupId}`,
      },
      (payload) => {
        onChange(payload)
      }
    )
    .on('broadcast', { event: 'new_message' }, (payload) => {
      onChange(payload)
    })
    .on('broadcast', { event: 'group_live_start' }, (payload) => {
      onChange(payload)
    })
    .on('broadcast', { event: 'group_live_end' }, (payload) => {
      onChange(payload)
    })
    .on('broadcast', { event: 'group_live_nudge' }, (payload) => {
      onChange(payload)
    })
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        activeGroupChannels.set(groupId, channel)
      }
    })

  activeGroupChannels.set(groupId, channel)

  return () => {
    if (activeGroupChannels.get(groupId) === channel) {
      activeGroupChannels.delete(groupId)
    }
    supabase.removeChannel(channel)
  }
}

/**
 * Broadcast group live clock-in session state across all members over active subscribed channel
 */
export function broadcastGroupLiveState(
  groupId: string,
  currentUserId: string,
  action: 'start' | 'end',
  sessionData?: any
) {
  try {
    const channel = activeGroupChannels.get(groupId)
    if (channel) {
      channel.send({
        type: 'broadcast',
        event: action === 'start' ? 'group_live_start' : 'group_live_end',
        payload: { ...sessionData, senderId: currentUserId, timestamp: Date.now() },
      })
    }
  } catch (_) {}
}

/**
 * Delete a group message by ID
 */
export async function deleteGroupMessage(messageId: string): Promise<boolean> {
  const supabase = createClient()
  const { error } = await (supabase.from('group_messages') as any).delete().eq('id', messageId)
  return !error
}

