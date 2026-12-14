import { NextResponse, NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { resolveSenderDisplayName } from '@/lib/buddies/chatServer'

async function getAuthenticatedUser(req: NextRequest | Request, supabase: any) {
  const authHeader = req.headers.get('Authorization') || req.headers.get('authorization')
  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.split(' ')[1]
    const { data: userData } = await supabase.auth.getUser(token)
    if (userData?.user) return userData.user
  }
  const { data: userData } = await supabase.auth.getUser()
  return userData?.user || null
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url)
    const groupId = searchParams.get('groupId')

    if (!groupId) {
      return NextResponse.json({ error: 'groupId is required' }, { status: 400 })
    }

    const supabase = await createClient()
    const user = await getAuthenticatedUser(req, supabase)

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { data: messages, error } = await (supabase
      .from('group_messages') as any)
      .select('id, group_id, sender_id, content, message_type, meta, created_at')
      .eq('group_id', groupId)
      .order('created_at', { ascending: true })

    if (error) throw error

    const senderIds = Array.from(new Set((messages || []).map((m: any) => m.sender_id))).filter(Boolean) as string[]
    const profileMap: Record<string, string> = {}

    if (senderIds.length > 0) {
      const { data: profiles } = await supabase
        .from('profiles')
        .select('id, display_name, username')
        .in('id', senderIds)

      ;(profiles || []).forEach((p: any) => {
        profileMap[p.id] = p.display_name || p.username || 'Member'
      })
    }

    const formatted = (messages || []).map((m: any) => {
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

    return NextResponse.json({
      success: true,
      messages: formatted,
    })
  } catch (error: any) {
    console.error('Group messages GET error:', error)
    return NextResponse.json({ error: error?.message || 'Failed to fetch group messages' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { groupId, content, messageType = 'text', meta = {} } = body

    if (!groupId || !content?.trim()) {
      return NextResponse.json({ error: 'groupId and content are required' }, { status: 400 })
    }

    const supabase = await createClient()
    const user = await getAuthenticatedUser(req, supabase)

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    // Daily anti-spam limit: max 3 Buddy/Group clock-ins per day
    if (messageType === 'clockin_invite') {
      const todayStart = new Date()
      todayStart.setHours(0, 0, 0, 0)
      const todayISO = todayStart.toISOString()

      const [buddyClockInsRes, groupClockInsRes] = await Promise.all([
        (supabase.from('messages') as any)
          .select('id', { count: 'exact', head: true })
          .eq('sender_id', user.id)
          .eq('message_type', 'clockin_invite')
          .gte('created_at', todayISO),
        (supabase.from('group_messages') as any)
          .select('id', { count: 'exact', head: true })
          .eq('sender_id', user.id)
          .eq('message_type', 'clockin_invite')
          .gte('created_at', todayISO),
      ])

      const totalToday = (buddyClockInsRes?.count || 0) + (groupClockInsRes?.count || 0)
      if (totalToday >= 3) {
        return NextResponse.json(
          { error: 'Daily clock-in limit reached (3/3 today). You can start another Buddy or Group clock-in tomorrow.' },
          { status: 429 }
        )
      }
    }

    const { data: newMsg, error: msgError } = await (supabase
      .from('group_messages') as any)
      .insert({
        group_id: groupId,
        sender_id: user.id,
        content: content.trim(),
        message_type: messageType,
        meta: meta || null,
        created_at: new Date().toISOString(),
      })
      .select()
      .single()

    if (msgError) throw msgError

    const senderName = await resolveSenderDisplayName(supabase, user)
    const formatted = {
      id: newMsg.id,
      sender_id: newMsg.sender_id,
      sender_name: senderName,
      sender_initial: senderName.charAt(0).toUpperCase(),
      content: newMsg.content,
      created_at: newMsg.created_at,
      message_type: newMsg.message_type,
      meta: newMsg.meta,
    }

    // Dispatch In-App & Web Push Notification to all other group members
    try {
      const [{ data: grp }, { data: members }] = await Promise.all([
        (supabase.from('groups') as any)
          .select('name')
          .eq('id', groupId)
          .maybeSingle(),
        (supabase.from('group_members') as any)
          .select('user_id')
          .eq('group_id', groupId)
          .neq('user_id', user.id),
      ])

      const groupName = grp?.name || 'Fellowship Group'
      const recipientIds = (members || []).map((m: any) => m.user_id).filter(Boolean)

      if (recipientIds.length > 0) {
        const { dispatchServerNotification } = await import('@/lib/notifications/pushDispatcher')
        const isClockIn = messageType === 'clockin_invite'
        const isScheduled = Boolean(meta?.isScheduled)
        const discLabel = meta?.discipline === 'study' ? 'Scripture Study' : 'Prayer'
        const mins = Number(meta?.durationMins) || 30

        await dispatchServerNotification({
          supabase,
          senderId: user.id,
          senderName,
          targetUserIds: recipientIds,
          type: isClockIn ? 'group_clockin_started' : 'group_message',
          title: isClockIn
            ? isScheduled
              ? `Group Clock-In Scheduled in ${groupName}`
              : `${senderName} started a Group Clock-In!`
            : `${senderName} in ${groupName}`,
          message: isClockIn
            ? isScheduled
              ? `📅 ${senderName} scheduled ${mins}m of ${discLabel} in ${groupName}.`
              : `🔥 Live ${mins}m ${discLabel} in ${groupName} — tap to join!`
            : content.trim().slice(0, 120),
          url: isClockIn && !isScheduled ? `/group-chat/${groupId}?joinLive=true` : `/group-chat/${groupId}`,
          icon: isClockIn ? 'timer' : 'chat_circle',
        })
      }
    } catch (notifErr) {
      console.error('Group message notification dispatch error:', notifErr)
    }

    return NextResponse.json({
      success: true,
      message: formatted,
    })
  } catch (error: any) {
    console.error('Group message POST error:', error)
    return NextResponse.json({ error: error?.message || 'Failed to send group message' }, { status: 500 })
  }
}
