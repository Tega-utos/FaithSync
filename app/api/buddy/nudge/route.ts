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

    // 1. Verify accepted buddy connection (and reject Square connections)
    const resolved = await resolveBuddyConnectionAndChat(supabase, user.id, recipientId)
    if (resolved.error || !resolved.data) {
      return NextResponse.json(
        { error: resolved.error || 'Cannot nudge this user.' },
        { status: resolved.status || 403 }
      )
    }

    if (resolved.data.isSquareConnection) {
      return NextResponse.json(
        { error: 'Nudges are disabled for Square Connections.' },
        { status: 403 }
      )
    }

    // 2. Resolve sender display name
    const senderName = await resolveSenderDisplayName(supabase, user)
    const nudgeText =
      typeof content === 'string' && content.trim()
        ? content.trim()
        : 'Keep showing up in prayer & Scripture today!'

    // 3. Dispatch reliable In-App + Web Push alert WITHOUT cluttering the chat screen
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

    return NextResponse.json({
      success: true,
      senderName,
      message: nudgeText,
    })
  } catch (err: any) {
    console.error('Buddy nudge error:', err)
    return NextResponse.json(
      { error: err?.message || 'Failed to send nudge' },
      { status: 500 }
    )
  }
}
