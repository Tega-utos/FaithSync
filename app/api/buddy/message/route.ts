import { NextResponse, NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import {
  ALLOWED_MESSAGE_TYPES,
  type BuddyMessageType,
  getAuthenticatedUser,
  resolveBuddyConnectionAndChat,
  resolveSenderDisplayName,
} from '@/lib/buddies/chatServer'

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url)
    const buddyId = searchParams.get('buddyId')

    if (!buddyId) {
      return NextResponse.json({ error: 'buddyId is required' }, { status: 400 })
    }

    const supabase = await createClient()
    const user = await getAuthenticatedUser(req, supabase)

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    // Look up existing buddy_chats.id if available so legacy chat_id-only rows are also returned
    let chatId: string | null = null
    const { data: conn } = await (supabase.from('buddies') as any)
      .select('id')
      .or(
        `and(user_id.eq.${user.id},buddy_id.eq.${buddyId}),and(user_id.eq.${buddyId},buddy_id.eq.${user.id})`
      )
      .eq('status', 'accepted')
      .maybeSingle()

    if (conn?.id) {
      const { data: chatRow } = await (supabase.from('buddy_chats') as any)
        .select('id')
        .eq('buddy_connection_id', conn.id)
        .maybeSingle()
      chatId = chatRow?.id || null
    }

    const pairFilter = chatId
      ? `chat_id.eq.${chatId},and(sender_id.eq.${user.id},recipient_id.eq.${buddyId}),and(sender_id.eq.${buddyId},recipient_id.eq.${user.id})`
      : `and(sender_id.eq.${user.id},recipient_id.eq.${buddyId}),and(sender_id.eq.${buddyId},recipient_id.eq.${user.id})`

    const { data: messages, error } = await (supabase.from('messages') as any)
      .select('id, chat_id, sender_id, recipient_id, content, message_type, meta, created_at')
      .or(pairFilter)
      .order('created_at', { ascending: true })

    if (error) throw error

    return NextResponse.json({
      success: true,
      chatId,
      messages: messages || [],
    })
  } catch (error: any) {
    console.error('Buddy messages GET error:', error)
    return NextResponse.json(
      { error: error?.message || 'Failed to fetch messages' },
      { status: 500 }
    )
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { recipientId, content, messageType = 'text', meta = {} } = body

    const trimmedContent = typeof content === 'string' ? content.trim() : ''
    if (!recipientId || !trimmedContent) {
      return NextResponse.json({ error: 'Recipient and content are required' }, { status: 400 })
    }

    if (!ALLOWED_MESSAGE_TYPES.includes(messageType as BuddyMessageType)) {
      return NextResponse.json({ error: `Unsupported message type: ${messageType}` }, { status: 400 })
    }

    const supabase = await createClient()
    const user = await getAuthenticatedUser(req, supabase)

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    // 1. Verify accepted buddy (or active Square connection) and resolve/create buddy_chats.id
    const resolved = await resolveBuddyConnectionAndChat(supabase, user.id, recipientId)
    if (resolved.error || !resolved.data) {
      return NextResponse.json(
        { error: resolved.error || 'Connection not allowed' },
        { status: resolved.status || 403 }
      )
    }

    const { chatId, isSquareConnection, connection } = resolved.data

    // Feature throttling for Square Connections (no nudges or clockin invites)
    if (isSquareConnection && (messageType === 'nudge' || messageType === 'clockin_invite')) {
      return NextResponse.json(
        { error: 'Nudges and Clock-Ins are disabled for Square Connections. Plain messaging only.' },
        { status: 403 }
      )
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

    // 3-Message Daily Limit for Square Connections
    if (isSquareConnection) {
      const todayStart = new Date()
      todayStart.setHours(0, 0, 0, 0)

      const { count } = await (supabase.from('messages') as any)
        .select('id', { count: 'exact', head: true })
        .eq('sender_id', user.id)
        .eq('recipient_id', recipientId)
        .gte('created_at', todayStart.toISOString())

      if ((count || 0) >= 3) {
        return NextResponse.json(
          { error: 'Daily limit reached (3/3 messages for Square Connections).' },
          { status: 429 }
        )
      }
    }

    // 2. Insert message with BOTH chat_id and recipient_id
    const safeMeta = meta && typeof meta === 'object' ? meta : {}
    const { data: newMsg, error: msgError } = await (supabase.from('messages') as any)
      .insert({
        chat_id: chatId,
        sender_id: user.id,
        recipient_id: recipientId,
        content: trimmedContent,
        message_type: messageType,
        meta: safeMeta,
        created_at: new Date().toISOString(),
      })
      .select('id, chat_id, sender_id, recipient_id, content, message_type, meta, created_at')
      .single()

    if (msgError) throw msgError

    // 3. Dispatch single authoritative Notification (In-App + Web Push) to Recipient
    const senderName = await resolveSenderDisplayName(supabase, user)
    let notifType = messageType === 'nudge' ? 'nudge' : 'buddy_message'
    let notifTitle = senderName
    let notifIcon = 'chat_circle'
    let notifBody = trimmedContent.slice(0, 120)

    if (messageType === 'nudge') {
      notifType = 'nudge'
      notifTitle = `${senderName} nudged you!`
      notifIcon = 'hand_waving'
      notifBody = trimmedContent || 'Keep showing up in prayer & study.'
    } else if (messageType === 'image') {
      notifBody = 'Sent you a picture 📷'
    } else if (messageType === 'scripture' || messageType === 'verse_share') {
      const ref = safeMeta?.verseReference
      notifBody = ref ? `Shared scripture: ${ref} 📖` : `Shared scripture 📖`
    } else if (messageType === 'clockin_invite') {
      if (safeMeta?.isScheduled) {
        notifType = 'buddy_scheduled_clockin'
        notifTitle = `Clock-In Scheduled with ${senderName}`
        notifIcon = 'clock'
        notifBody = `Scheduled ${safeMeta?.discipline === 'study' ? 'Scripture Study' : 'Prayer'} for ${safeMeta?.durationMins || 15} mins.`
      } else {
        notifType = 'buddy_clockin_started'
        notifTitle = `${senderName} invited you to Clock-In!`
        notifIcon = 'timer'
        notifBody = `🔥 ${senderName} tapped into the Altar for ${safeMeta?.durationMins || 15}m — tap to join live!`
      }
    }

    const shouldSkipClockInAlert =
      messageType === 'clockin_invite' &&
      (connection?.permissions?.shareLiveSession === false ||
        connection?.permissions?.sendNotificationOnStart === false)

    if (!shouldSkipClockInAlert) {
      try {
        const { dispatchServerNotification } = await import('@/lib/notifications/pushDispatcher')
        await dispatchServerNotification({
          supabase,
          senderId: user.id,
          senderName,
          targetUserIds: [recipientId],
          type: notifType,
          title: notifTitle,
          message: notifBody,
          url: `/buddy-chat/${user.id}`,
          icon: notifIcon,
        })
      } catch (notifErr) {
        console.error('Buddy message notification error (non-fatal):', notifErr)
      }
    }

    return NextResponse.json({
      success: true,
      message: newMsg,
    })
  } catch (error: any) {
    console.error('Buddy message send error:', error)
    return NextResponse.json(
      { error: error?.message || 'Failed to send message' },
      { status: 500 }
    )
  }
}
