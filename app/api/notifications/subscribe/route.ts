import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getAuthenticatedUser } from '@/lib/buddies/chatServer'

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { endpoint, keys } = body
    const subEndpoint = endpoint || body.subscription?.endpoint
    const subP256dh = keys?.p256dh || body.p256dh || body.subscription?.keys?.p256dh
    const subAuth = keys?.auth || body.auth_key || body.auth || body.subscription?.keys?.auth

    if (!subEndpoint || !subP256dh || !subAuth) {
      return NextResponse.json({ error: 'Invalid subscription payload' }, { status: 400 })
    }

    const supabase = await createClient()
    const user = await getAuthenticatedUser(req, supabase)

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const nowISO = new Date().toISOString()

    // Try unified schema (both auth_key & auth), then graceful fallbacks
    const first = await ((supabase as any).from('push_subscriptions')).upsert(
      {
        user_id: user.id,
        endpoint: subEndpoint,
        p256dh: subP256dh,
        auth_key: subAuth,
        auth: subAuth,
        updated_at: nowISO,
      },
      { onConflict: 'user_id, endpoint' }
    )

    if (first.error) {
      const second = await ((supabase as any).from('push_subscriptions')).upsert(
        {
          user_id: user.id,
          endpoint: subEndpoint,
          p256dh: subP256dh,
          auth_key: subAuth,
          updated_at: nowISO,
        },
        { onConflict: 'user_id, endpoint' }
      )

      if (second.error) {
        const third = await ((supabase as any).from('push_subscriptions')).upsert(
          {
            user_id: user.id,
            endpoint: subEndpoint,
            p256dh: subP256dh,
            auth: subAuth,
            updated_at: nowISO,
          },
          { onConflict: 'endpoint' }
        )

        if (third.error) {
          return NextResponse.json(
            { error: third.error.message || 'Failed to register push subscription' },
            { status: 500 }
          )
        }
      }
    }

    return NextResponse.json({ success: true, message: 'Push subscription registered' })
  } catch (error: any) {
    console.error('Push subscribe error:', error)
    return NextResponse.json(
      { error: error?.message || 'Failed to register push subscription' },
      { status: 500 }
    )
  }
}
