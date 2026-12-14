export type NotificationScope = 'dashboard' | 'square'

export const SQUARE_NOTIFICATION_TYPES = new Set<string>([
  'square_comment',
  'square_reaction',
  'square_connect_request',
  'square_connect_accepted',
  'intercession_connected',
  'intercession_completed',
])

export function isSquareNotification(notif: {
  type?: string | null
  route_url?: string | null
}): boolean {
  const type = (notif.type || '').toLowerCase()
  if (
    SQUARE_NOTIFICATION_TYPES.has(type) ||
    type.startsWith('square_') ||
    type.startsWith('intercession_')
  ) {
    return true
  }
  const routeUrl = (notif.route_url || '').toLowerCase()
  if (routeUrl === '/square' || routeUrl.startsWith('/square?') || routeUrl.startsWith('/square/')) {
    return true
  }
  return false
}

export function matchesNotificationScope(
  notif: { type?: string | null; route_url?: string | null },
  scope: NotificationScope
): boolean {
  const isSquare = isSquareNotification(notif)
  return scope === 'square' ? isSquare : !isSquare
}

export function isNotificationRead(notif: {
  is_read?: boolean | null
  read?: boolean | null
}): boolean {
  if (typeof notif.is_read === 'boolean') return notif.is_read
  if (typeof notif.read === 'boolean') return notif.read
  return false
}
