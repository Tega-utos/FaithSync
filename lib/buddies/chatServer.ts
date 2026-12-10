import type { NextRequest } from 'next/server'

export const ALLOWED_MESSAGE_TYPES = [
  'text',
  'nudge',
  'clockin_invite',
  'verse_share',
  'scripture',
  'image',
  'system',
] as const

export type BuddyMessageType = (typeof ALLOWED_MESSAGE_TYPES)[number]

const SQUARE_WINDOW_MS = 3 * 24 * 60 * 60 * 1000 // 72 hours

export async function getAuthenticatedUser(req: NextRequest | Request, supabase: any) {
  const authHeader = req.headers.get('Authorization') || req.headers.get('authorization')
  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.split(' ')[1]
    const { data: userData } = await supabase.auth.getUser(token)
    if (userData?.user) return userData.user
  }
  const { data: userData } = await supabase.auth.getUser()
  return userData?.user || null
}

export async function resolveSenderDisplayName(supabase: any, user: any): Promise<string> {
  try {
    const { data: profile } = await (supabase.from('profiles') as any)
      .select('display_name, full_name, username')
      .eq('id', user.id)
      .maybeSingle()

    const name =
      profile?.display_name?.trim() ||
      profile?.full_name?.trim() ||
      profile?.username?.trim() ||
      user?.user_metadata?.full_name?.trim() ||
      user?.user_metadata?.display_name?.trim() ||
      user?.user_metadata?.name?.trim()

    if (name) return name
  } catch {
    // Fall through to metadata fallback
  }

  return (
    user?.user_metadata?.full_name ||
    user?.user_metadata?.display_name ||
    user?.user_metadata?.name ||
    'Accountability Buddy'
  )
}

export interface ResolvedBuddyChat {
  connection: {
    id: string
    user_id: string
    buddy_id: string
    status: string
    connection_type?: string | null
    created_at?: string | null
    updated_at?: string | null
  }
  chatId: string
  isSquareConnection: boolean
}

export async function resolveBuddyConnectionAndChat(
  supabase: any,
  currentUserId: string,
  partnerId: string
): Promise<{ data?: ResolvedBuddyChat; error?: string; status?: number }> {
  if (!partnerId || partnerId === currentUserId) {
    return { error: 'Invalid buddy recipient.', status: 400 }
  }

  const { data: connections, error: connError } = await (supabase.from('buddies') as any)
    .select('id, user_id, buddy_id, status, connection_type, created_at, updated_at')
    .or(
      `and(user_id.eq.${currentUserId},buddy_id.eq.${partnerId}),and(user_id.eq.${partnerId},buddy_id.eq.${currentUserId})`
    )
    .order('updated_at', { ascending: false })

  if (connError) {
    console.error('Buddy connection lookup error:', connError)
    return { error: 'Failed to verify buddy connection.', status: 500 }
  }

  const connection = (connections || []).find((c: any) => c.status === 'accepted') || connections?.[0]

  if (!connection || connection.status !== 'accepted') {
    return {
      error: 'You can only message accepted accountability buddies or active Square connections.',
      status: 403,
    }
  }

  const isSquareConnection = connection.connection_type === 'square'
  if (isSquareConnection) {
    const startMs = new Date(connection.updated_at || connection.created_at || Date.now()).getTime()
    if (Number.isFinite(startMs) && Date.now() > startMs + SQUARE_WINDOW_MS) {
      return {
        error: 'This 72-hour Square Connection window has closed. Upgrade to a permanent buddy to continue messaging.',
        status: 403,
      }
    }
  }

  // Look up or create the pair's buddy_chats record
  const { data: existingChat, error: chatLookupErr } = await (supabase.from('buddy_chats') as any)
    .select('id')
    .eq('buddy_connection_id', connection.id)
    .maybeSingle()

  if (chatLookupErr) {
    console.error('Buddy chat lookup error:', chatLookupErr)
  }

  let chatId: string | null = existingChat?.id || null

  if (!chatId) {
    const { data: createdChat, error: createChatErr } = await (supabase.from('buddy_chats') as any)
      .insert({ buddy_connection_id: connection.id })
      .select('id')
      .single()

    if (createdChat?.id) {
      chatId = createdChat.id
    } else {
      // Handle race condition if another request created buddy_chats concurrently
      const { data: retryChat } = await (supabase.from('buddy_chats') as any)
        .select('id')
        .eq('buddy_connection_id', connection.id)
        .maybeSingle()

      chatId = retryChat?.id || null

      if (!chatId) {
        console.error('Failed to create buddy_chats row:', createChatErr)
        return {
          error: createChatErr?.message || 'Failed to initialize chat room for this buddy pair.',
          status: 500,
        }
      }
    }
  }

  return {
    data: {
      connection,
      chatId: chatId!,
      isSquareConnection,
    },
  }
}
