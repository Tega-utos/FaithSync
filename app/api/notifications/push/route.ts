import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { dispatchServerNotification } from '@/lib/notifications/pushDispatcher'
import { getAuthenticatedUser, resolveSenderDisplayName } from '@/lib/buddies/chatServer'

async function upsertPushSubscription(
  supabase: any,
  userId: string,
  endpoint: string,
  p256dh: string,
  auth: string
) {
  const nowISO = new Date().toISOString()

  // Try saving both auth_key & auth (matches unified migration)
  const first = await supabase.from('push_subscriptions').upsert(
    {
      user_id: userId,
      endpoint,
      p256dh,
      auth_key: auth,
      auth,
      updated_at: nowISO,
    },
    { onConflict: 'user_id, endpoint' }
  )
  if (!first.error) return { ok: true }

  // Fallback 1: auth_key only
  const second = await supabase.from('push_subscriptions').upsert(
    {
      user_id: userId,
      endpoint,
      p256dh,
      auth_key: auth,
      updated_at: nowISO,
    },
    { onConflict: 'user_id, endpoint' }
  )
  if (!second.error) return { ok: true }

  // Fallback 2: auth only with endpoint conflict
  const third = await supabase.from('push_subscriptions').upsert(
    {
      user_id: userId,
      endpoint,
      p256dh,
      auth,
      updated_at: nowISO,
    },
    { onConflict: 'endpoint' }
  )
  if (!third.error) return { ok: true }

  return { ok: false, error: third.error?.message || first.error?.message }
}

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient()
    const user = await getAuthenticatedUser(req, supabase)

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = await req.json()
    const {
      action,
      targetUserId,
      targetUserIds,
      groupId,
      postId,
      notifyPermanentBuddies,
      type,
      title,
      message,
      url,
    } = body

    // 1. Web Push Subscription Registration
    if (action === 'subscribe') {
      const { endpoint, p256dh, auth, auth_key } = body
      const subEndpoint = endpoint || body.subscription?.endpoint
      const subP256dh = p256dh || body.subscription?.keys?.p256dh
      const subAuth = auth || auth_key || body.subscription?.keys?.auth

      if (!subEndpoint || !subP256dh || !subAuth) {
        return NextResponse.json({ error: 'Invalid subscription payload' }, { status: 400 })
      }

      const saved = await upsertPushSubscription(supabase, user.id, subEndpoint, subP256dh, subAuth)
      if (!saved.ok) {
        return NextResponse.json(
          { error: saved.error || 'Failed to register push subscription' },
          { status: 500 }
        )
      }

      return NextResponse.json({ success: true, message: 'Push subscription registered' })
    }

    // 2. Dispatch Push & In-App Notification (Single or Batched)
    const targets: string[] = Array.isArray(targetUserIds)
      ? [...targetUserIds]
      : targetUserId
      ? [targetUserId]
      : []

    if (targets.length === 0 && !groupId && !notifyPermanentBuddies && !postId) {
      return NextResponse.json(
        { error: 'targetUserIds, groupId, postId, or notifyPermanentBuddies required' },
        { status: 400 }
      )
    }

    // Resolve post author server-side (supports commenting on anonymous Square posts without exposing author ID to client)
    if (postId && targets.length === 0) {
      const { data: postRow } = await (supabase.from('square_posts') as any)
        .select('user_id')
        .eq('id', postId)
        .maybeSingle()

      if (postRow?.user_id && postRow.user_id !== user.id) {
        targets.push(postRow.user_id)
      }
    }

    const senderName = await resolveSenderDisplayName(supabase, user)

    let notifTitle = title || 'FaithSync Notification'
    let notifBody = message || 'You have a new devotion alert.'
    let routeUrl = url
    let notifIcon = 'bell'

    if (type === 'clockin_invite') {
      notifTitle = title || 'Clock-In Invitation'
      notifBody = message || `${senderName} invited you to join a live Clock-In session!`
      if (!routeUrl) routeUrl = `/buddy-chat/${user.id}`
      notifIcon = 'timer'
    } else if (type === 'buddy_clockin_started') {
      notifTitle = notifyPermanentBuddies ? `${senderName} — Live Altar Started` : title || 'Live Altar Started'
      notifBody = message || `🔥 ${senderName} is on the Altar! Tapped in — tap to join live.`
      if (!routeUrl) routeUrl = `/buddy-chat/${user.id}?joinLive=true`
      notifIcon = 'fire'
    } else if (type === 'buddy_clockin_completed') {
      notifTitle = notifyPermanentBuddies ? `${senderName} — Devotion Completed` : title || 'Devotion Completed'
      notifBody = message || `🎉 ${senderName} completed their devotion session!`
      if (!routeUrl) routeUrl = `/buddy-chat/${user.id}`
      notifIcon = 'fire'
    } else if (type === 'buddy_request') {
      notifTitle = title || 'Accountability Request'
      notifBody = message || `${senderName} sent you an accountability partner request.`
      if (!routeUrl) routeUrl = '/sync'
      notifIcon = 'user_plus'
    } else if (type === 'buddy_accepted') {
      notifTitle = title || 'Accountability Accepted'
      notifBody = message || `${senderName} accepted your request! You are now walking together.`
      if (!routeUrl) routeUrl = `/buddy-chat/${user.id}`
      notifIcon = 'user_plus'
    } else if (type === 'square_comment') {
      notifTitle = title || 'Reflection Encouragement'
      notifBody = message || `${senderName} commented on your reflection.`
      if (!routeUrl) routeUrl = '/square'
      notifIcon = 'chat_circle'
    } else if (type === 'intercession_connected') {
      notifTitle = title || 'Intercession Connected'
      notifBody = message || `🙏 ${senderName} joined to pray for your 3-day request.`
      if (!routeUrl) routeUrl = '/square'
      notifIcon = 'hands_praying'
    } else if (type === 'intercession_completed') {
      notifTitle = title || '3-Day Intercession Concluded'
      notifBody = message || `✨ Your 3-day prayer altar with ${senderName} has concluded.`
      if (!routeUrl) routeUrl = '/square'
      notifIcon = 'sparkle'
    } else if (type === 'streak_at_risk') {
      notifTitle = title || 'Protect Your Streak'
      notifBody = message || '🔥 Keep your altar burning! Clock in before midnight.'
      if (!routeUrl) routeUrl = '/clock-in'
      notifIcon = 'fire'
    } else if (type === 'daily_reminder') {
      notifTitle = title || 'Time for Devotion'
      notifBody = message || '🌅 Take 15 minutes to center your spirit in Scripture & Prayer.'
      if (!routeUrl) routeUrl = '/clock-in'
      notifIcon = 'timer'
    } else if (type === 'wave' || type === 'group_session' || type === 'group_clockin_started') {
      notifTitle = title || 'Live Cohort Devotion'
      notifBody = message || `${senderName} started a live session in your group!`
      if (!routeUrl) routeUrl = groupId ? `/group-chat/${groupId}?joinLive=true` : '/sync'
      notifIcon = 'fire'
    } else if (type === 'nudge') {
      notifTitle = title || 'Accountability Nudge'
      notifBody = message || `${senderName} sent you an encouragement: "Keep showing up!"`
      if (!routeUrl) routeUrl = `/buddy-chat/${user.id}`
      notifIcon = 'hands_praying'
    }

    if (!routeUrl) routeUrl = '/sync'

    // Personalize generic "Your buddy" phrasing & ensure senderName is always present for buddy completion alerts
    notifBody = notifBody.replace(/\bYour buddy\b/gi, senderName)
    if (notifyPermanentBuddies && type === 'buddy_clockin_completed' && !notifBody.includes(senderName)) {
      notifBody = `🎉 ${senderName} ${notifBody.replace(/^🎉\s*/, '').toLowerCase()}`
    }

    // If notifyPermanentBuddies is requested (e.g. personal solo clock-in start/complete),
    // resolve accepted permanent buddies (excluding 72h Square connections & respecting partnership permissions)
    if (notifyPermanentBuddies && targets.length === 0) {
      const { data: buddyRows } = await (supabase.from('buddies') as any)
        .select('user_id, buddy_id, connection_type, status, permissions')
        .or(`user_id.eq.${user.id},buddy_id.eq.${user.id}`)
        .eq('status', 'accepted')

      ;(buddyRows || []).forEach((b: any) => {
        if (b.connection_type === 'square') return
        if (
          type === 'buddy_clockin_started' &&
          (b.permissions?.shareLiveSession === false || b.permissions?.sendNotificationOnStart === false)
        ) {
          return
        }
        const partnerId = b.user_id === user.id ? b.buddy_id : b.user_id
        if (partnerId) targets.push(partnerId)
      })
    }

    // If group target, resolve group member IDs
    if (groupId && targets.length === 0) {
      const { data: members } = await (supabase.from('group_members') as any)
        .select('user_id')
        .eq('group_id', groupId)
        .neq('user_id', user.id)

      ;(members || []).forEach((m: any) => {
        if (m.user_id) targets.push(m.user_id)
      })
    }

    const result = await dispatchServerNotification({
      supabase,
      senderId: user.id,
      senderName,
      targetUserIds: targets,
      type: type || 'nudge',
      title: notifTitle,
      message: notifBody,
      url: routeUrl,
      icon: notifIcon,
    })

    return NextResponse.json({
      success: true,
      dispatchedCount: result.count,
      inAppSaved: result.inAppSaved,
      pushSent: result.pushSent,
      title: notifTitle,
      body: notifBody,
    })
  } catch (error: any) {
    console.error('Push notification error:', error)
    return NextResponse.json({ error: error.message || 'Server error' }, { status: 500 })
  }
}
