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
    const { buddyId: rawBuddyId, connectionId, buddyConnectionId, content } = body
    const lookupConnId = connectionId || buddyConnectionId

    let recipientId: string | null = rawBuddyId || null

    // If caller only supplied connectionId/buddyConnectionId, derive recipientId from buddies table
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

    // 1. Verify accepted buddy connection & resolve/create buddy_chats.id
    const resolved = await resolveBuddyConnectionAndChat(supabase, user.id, recipientId)
    if (resolved.error || !resolved.data) {
      return NextResponse.json(
        { error: resolved.error || 'Cannot nudge this user.' },
        { status: resolved.status || 403 }
      )
    }

    const { chatId, isSquareConnection } = resolved.data

    if (isSquareConnection) {
      return NextResponse.json(
        { error: 'Nudges are disabled for Square Connections.' },
        { status: 403 }
      )
    }

    // 2. Resolve sender display name
    const senderName = await resolveSenderDisplayName(supabase, user)

    // 3. Persist genuine nudge message in public.messages with chat_id + recipient_id
    const nudgeText =
      typeof content === 'string' && content.trim()
        ? content.trim()
        : 'Keep showing up in prayer & Scripture today!'

    const { data: newMsg, error: msgError } = await (supabase.from('messages') as any)
      .insert({
        chat_id: chatId,
        sender_id: user.id,
        recipient_id: recipientId,
        content: nudgeText,
        message_type: 'nudge',
        meta: {
          senderName,
          verseReference: 'Hebrews 12:1',
          verseText: 'Let us run with endurance the race set before us.',
        },
        created_at: new Date().toISOString(),
      })
      .select('id, chat_id, sender_id, recipient_id, content, message_type, meta, created_at')
      .single()

    if (msgError) {
      console.error('Nudge message insert error:', msgError)
      return NextResponse.json(
        { error: msgError.message || 'Failed to save nudge message' },
        { status: 500 }
      )
    }

    // 4. Dispatch single authoritative Notification (In-App + Web Push)
    try {
      const { dispatchServerNotification } = await import('@/lib/notifications/pushDispatcher')
      await dispatchServerNotification({
        supabase,
        senderId: user.id,
        senderName,
        targetUserIds: [recipientId],
        type: 'nudge',
        title: `${senderName} nudged you!`,
        message: `👋 ${nudgeText}`,
        url: `/buddy-chat/${user.id}`,
        icon: 'hand_waving',
      })
    } catch (notifErr) {
      console.error('Nudge notification error (non-fatal):', notifErr)
    }

    return NextResponse.json({
      success: true,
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
