import { SupabaseClient } from '@supabase/supabase-js'

export interface DispatchNotificationParams {
  supabase: SupabaseClient
  senderId?: string
  senderName?: string
  targetUserIds: string[]
  type: string
  title: string
  message: string
  url?: string
  icon?: string
}

export function getPushIconUrl(type?: string, icon?: string): string {
  if (
    icon === 'fire' ||
    icon === 'flame' ||
    type === 'streak_milestone' ||
    type === 'buddy_clockin_completed' ||
    type === 'group_clockin_completed' ||
    type === 'streak_at_risk'
  ) {
    return '/assets/fire.svg'
  }
  if (
    icon === 'clock' ||
    icon === 'timer' ||
    type === 'timer_invite' ||
    type === 'clockin_invite' ||
    type === 'buddy_clockin_started' ||
    type === 'group_clockin_started' ||
    type === 'daily_reminder'
  ) {
    return '/assets/icon-timer-active.svg'
  }
  if (
    icon === 'chat_circle' ||
    icon === 'quotes' ||
    type === 'buddy_message' ||
    type === 'group_message' ||
    type === 'square_comment'
  ) {
    return '/assets/icon-sync-active.svg'
  }
  if (
    icon === 'hands_praying' ||
    type === 'intercession_connected' ||
    type === 'prayer_request'
  ) {
    return '/assets/hand-prayer.svg'
  }
  if (
    icon === 'sparkle' ||
    type === 'intercession_completed' ||
    type === 'buddy_accepted'
  ) {
    return '/assets/icon-sparkles.svg'
  }
  return '/assets/logo.png'
}

/**
 * Resiliently inserts in-app notification rows regardless of whether the live
 * Supabase `public.notifications` table uses `read` or `is_read`, or omits
 * optional `sender_id` / `title` columns.
 */
async function insertInAppNotifications(
  supabase: SupabaseClient,
  targetUserIds: string[],
  params: {
    senderId?: string
    type: string
    title: string
    message: string
    routeUrl: string
    notifIcon: string
  }
) {
  const { senderId, type, title, message, routeUrl, notifIcon } = params

  // Attempt 1: Canonical live schema (matches database.types.ts: user_id, type, text, icon_type, read, route_url)
  const canonicalRows = targetUserIds.map((tId) => ({
    user_id: tId,
    type,
    text: message,
    icon_type: notifIcon,
    read: false,
    route_url: routeUrl,
  }))

  const first = await (supabase.from('notifications') as any).insert(canonicalRows)
  if (!first.error) return { ok: true }

  const errMsg = String(first.error?.message || '').toLowerCase()

  // Attempt 2: Extended schema (is_read, title, sender_id)
  if (errMsg.includes('read') || errMsg.includes('column')) {
    const extendedRows = targetUserIds.map((tId) => ({
      user_id: tId,
      sender_id: senderId || null,
      type,
      title,
      text: message,
      icon_type: notifIcon,
      is_read: false,
      route_url: routeUrl,
    }))
    const second = await (supabase.from('notifications') as any).insert(extendedRows)
    if (!second.error) return { ok: true }
  }

  // Attempt 3: Minimal universal fallback (relies on DB default for read/is_read, safe type if CHECK constraint rejects custom type)
  const isCheckViolation =
    first.error?.code === '23514' || errMsg.includes('check constraint')
  const safeType = isCheckViolation ? 'nudge' : type
  const minimalRows = targetUserIds.map((tId) => ({
    user_id: tId,
    type: safeType,
    text: message,
    icon_type: notifIcon,
    route_url: routeUrl,
  }))

  const third = await (supabase.from('notifications') as any).insert(minimalRows)
  if (!third.error) return { ok: true }

  console.error('In-app notification insert failed across all fallbacks:', {
    firstError: first.error?.message,
    thirdError: third.error?.message,
  })
  return { ok: false, error: third.error }
}

function getPreferenceKeyForNotificationType(type: string): string | null {
  switch (type) {
    case 'nudge':
      return 'notifBuddyNudges'
    case 'buddy_clockin_completed':
      return 'notifBuddyClockins'
    case 'buddy_clockin_started':
    case 'clockin_invite':
    case 'timer_invite':
      return 'notifBuddyLiveSessions'
    case 'buddy_scheduled_clockin':
      return 'notifBuddyScheduled'
    case 'group_message':
    case 'group_clockin_started':
    case 'group_clockin_completed':
    case 'group_invite':
    case 'group_session':
    case 'wave':
      return 'notifGroupActivity'
    case 'square_comment':
    case 'square_reaction':
      return 'notifSquareComments'
    case 'intercession_connected':
    case 'intercession_completed':
    case 'square_connect_request':
    case 'square_connect_accepted':
    case 'buddy_upgraded':
      return 'notifIntercessions'
    case 'streak_at_risk':
    case 'streak_milestone':
      return 'notifStreakReminders'
    case 'daily_reminder':
      return 'notifDailyReminders'
    default:
      return null
  }
}

export async function dispatchServerNotification({
  supabase,
  senderId,
  senderName,
  targetUserIds,
  type,
  title,
  message,
  url,
  icon,
}: DispatchNotificationParams) {
  let uniqueTargets = Array.from(new Set((targetUserIds || []).filter(Boolean)))
  if (uniqueTargets.length === 0) return { success: true, count: 0, inAppSaved: false, pushSent: 0 }

  // Respect each recipient's per-category Notification Preferences (Profile -> Notifications)
  const prefKey = getPreferenceKeyForNotificationType(type)
  if (prefKey) {
    try {
      const { data: targetProfiles } = await (supabase.from('profiles') as any)
        .select('id, preferences')
        .in('id', uniqueTargets)

      if (Array.isArray(targetProfiles) && targetProfiles.length > 0) {
        const mutedIds = new Set<string>()
        targetProfiles.forEach((p: any) => {
          const prefs = p?.preferences || {}
          if (prefs[prefKey] === false) {
            mutedIds.add(p.id)
          }
        })
        if (mutedIds.size > 0) {
          uniqueTargets = uniqueTargets.filter((id) => !mutedIds.has(id))
        }
      }
    } catch {}
  }

  if (uniqueTargets.length === 0) {
    return { success: true, count: 0, inAppSaved: false, pushSent: 0 }
  }

  const routeUrl = url || '/sync'
  const notifIcon = icon || 'bell'
  const pushIconUrl = getPushIconUrl(type, notifIcon)

  // 1. Insert In-App Notifications (resilient across schema variants)
  let inAppSaved = false
  try {
    const res = await insertInAppNotifications(supabase, uniqueTargets, {
      senderId,
      type,
      title,
      message,
      routeUrl,
      notifIcon,
    })
    inAppSaved = res.ok
  } catch (dbErr) {
    console.error('In-app notification insert exception:', dbErr)
  }

  // 2. Dispatch Web Push (uses SECURITY DEFINER RPC so sender can reach recipient push_subscriptions across RLS)
  let pushSent = 0
  try {
    let subscriptions: any[] | null = null

    try {
      const { data: rpcSubs, error: rpcErr } = await (supabase as any).rpc(
        'get_push_subscriptions_for_users',
        { target_ids: uniqueTargets }
      )
      if (!rpcErr && Array.isArray(rpcSubs)) {
        subscriptions = rpcSubs
      }
    } catch {}

    if (!subscriptions) {
      const { data: directSubs } = await ((supabase as any).from('push_subscriptions'))
        .select('id, user_id, endpoint, p256dh, auth_key, auth')
        .in('user_id', uniqueTargets)
      subscriptions = directSubs || []
    }

    const vapidPublic = process.env.VAPID_PUBLIC_KEY || process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
    const vapidPrivate = process.env.VAPID_PRIVATE_KEY

    if (subscriptions && subscriptions.length > 0 && vapidPublic && vapidPrivate) {
      try {
        const webpush = await import('web-push')
        webpush.default.setVapidDetails(
          process.env.VAPID_SUBJECT || 'mailto:support@faithsync.app',
          vapidPublic,
          vapidPrivate
        )

        const payload = JSON.stringify({
          title,
          body: message,
          icon: pushIconUrl,
          badge: '/assets/fs-icon-192.png',
          url: routeUrl,
          tag: `${type}-${Date.now()}`,
          data: {
            url: routeUrl,
            type,
            icon: pushIconUrl,
          },
        })

        const expiredSubIds: string[] = []

        await Promise.allSettled(
          subscriptions.map(async (sub: any) => {
            const authVal = sub.auth_key || sub.auth
            if (!sub.endpoint || !sub.p256dh || !authVal) return
            try {
              await webpush.default.sendNotification(
                {
                  endpoint: sub.endpoint,
                  keys: {
                    p256dh: sub.p256dh,
                    auth: authVal,
                  },
                },
                payload
              )
              pushSent += 1
            } catch (pushErr: any) {
              if (pushErr?.statusCode === 410 || pushErr?.statusCode === 404) {
                if (sub.id) expiredSubIds.push(sub.id)
              }
            }
          })
        )

        if (expiredSubIds.length > 0) {
          await ((supabase as any).from('push_subscriptions'))
            .delete()
            .in('id', expiredSubIds)
        }
      } catch (webPushErr) {
        console.log('web-push execution note:', webPushErr)
      }
    }
  } catch (pushLookupErr) {
    console.error('Push lookup note:', pushLookupErr)
  }

  return { success: true, count: uniqueTargets.length, inAppSaved, pushSent }
}
