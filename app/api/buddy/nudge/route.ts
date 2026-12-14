import { NextResponse, NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import {
  getAuthenticatedUser,
  resolveBuddyConnectionAndChat,
  resolveSenderDisplayName,
} from '@/lib/buddies/chatServer'

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient()
    const user = await getAuthenticatedUser(request, supabase)

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = await request.json()
    const {
      buddyId: rawBuddyId,
      connectionId,
      buddyConnectionId,
      content,
      verseReference,
      verseText,
    } = body
    const lookupConnId = connectionId || buddyConnectionId

    let recipientId: string | null = rawBuddyId || null

    if (!recipientId && lookupConnId) {
      const { data: connRow } = await (supabase.from('buddies') as any)
        .select('user_id, buddy_id')
        .eq('id', lookupConnId)
        .maybeSingle()

      if (connRow) {
        recipientId = connRow.user_id === user.id ? connRow.buddy_id : connRow.user_id
      }
    }

    if (!recipientId) {
      return NextResponse.json({ error: 'Missing buddy info' }, { status: 400 })
    }

    // 1. Verify accepted buddy connection, permissions & resolve/create buddy_chats.id
    const resolved = await resolveBuddyConnectionAndChat(supabase, user.id, recipientId)
    if (resolved.error || !resolved.data) {
      return NextResponse.json(
        { error: resolved.error || 'Cannot nudge this user.' },
        { status: resolved.status || 403 }
      )
    }

    const { chatId, isSquareConnection, connection } = resolved.data

    if (isSquareConnection) {
      return NextResponse.json(
        { error: 'Nudges are disabled for Square Connections.' },
        { status: 403 }
      )
    }

    if (connection?.permissions?.allowNudge === false) {
      return NextResponse.json(
        { error: 'Nudges are currently paused in this partnership’s Permissions & Settings.' },
        { status: 403 }
      )
    }

    // Daily anti-spam limit: max 2 nudges per day per user
    const todayStart = new Date()
    todayStart.setHours(0, 0, 0, 0)
    const { count: nudgesToday } = await (supabase.from('messages') as any)
      .select('id', { count: 'exact', head: true })
      .eq('sender_id', user.id)
      .eq('message_type', 'nudge')
      .gte('created_at', todayStart.toISOString())

    if ((nudgesToday || 0) >= 2) {
      return NextResponse.json(
        { error: 'Daily nudge limit reached (2/2 today). You can send more nudges tomorrow.' },
        { status: 429 }
      )
    }

    // 2. Resolve sender display name & optional comment/scripture (no forced default verse)
    const senderName = await resolveSenderDisplayName(supabase, user)
    const cleanRef = typeof verseReference === 'string' && verseReference.trim() ? verseReference.trim() : undefined
    const cleanVerseText = typeof verseText === 'string' && verseText.trim() ? verseText.trim() : undefined
    const nudgeText =
      typeof content === 'string' && content.trim()
        ? content.trim()
        : cleanRef
        ? `Sent you an encouragement with ${cleanRef}`
        : 'Keep showing up today!'

    const nudgeMeta: Record<string, any> = { senderName }
    if (cleanRef) nudgeMeta.verseReference = cleanRef
    if (cleanVerseText) nudgeMeta.verseText = cleanVerseText

    // 3. Persist genuine in-chat nudge memo in public.messages (visible to both buddies)
    const { data: newMsg, error: msgError } = await (supabase.from('messages') as any)
      .insert({
        chat_id: chatId,
        sender_id: user.id,
        recipient_id: recipientId,
        content: nudgeText,
        message_type: 'nudge',
        meta: nudgeMeta,
        created_at: new Date().toISOString(),
      })
      .select('id, chat_id, sender_id, recipient_id, content, message_type, meta, created_at')
      .single()

    if (msgError) {
      console.error('Nudge message insert error:', msgError)
      return NextResponse.json(
        { error: msgError.message || 'Failed to save nudge memo.' },
        { status: 500 }
      )
    }

    // 4. Dispatch In-App + Web Push notification to recipient
    try {
      const { dispatchServerNotification } = await import('@/lib/notifications/pushDispatcher')
      await dispatchServerNotification({
        supabase,
        senderId: user.id,
        senderName,
        targetUserIds: [recipientId],
        type: 'nudge',
        title: `${senderName} nudged you! 👋`,
        message: nudgeText,
        url: `/buddy-chat/${user.id}`,
        icon: 'hand_waving',
      })
    } catch (notifErr) {
      console.error('Nudge notification error (non-fatal):', notifErr)
    }

    return NextResponse.json({
      success: true,
      senderName,
      message: newMsg,
    })
  } catch (err: any) {
    console.error('Buddy nudge error:', err)
    return NextResponse.json(
      { error: err?.message || 'Failed to send nudge' },
      { status: 500 }
    )
  }
}
