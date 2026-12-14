'use client'

import React, { useState, useEffect, useRef, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import {
  Bell,
  BellSlash,
  Fire,
  UserPlus,
  Smiley,
  Checks,
  X,
  CircleNotch,
  ChatCircle,
  HandsPraying,
  Sparkle,
  Users,
  HandWaving,
  Globe,
} from '@phosphor-icons/react'
import { createClient } from '@/lib/supabase/client'
import { ClockInIcon } from '@/components/icons/ClockInIcon'
import {
  type NotificationScope,
  matchesNotificationScope,
  isNotificationRead,
} from '@/lib/notifications/scopes'

export interface NotificationItem {
  id: string
  user_id: string
  type:
    | 'nudge'
    | 'buddy_request'
    | 'buddy_accepted'
    | 'buddy_upgraded'
    | 'group_invite'
    | 'timer_invite'
    | 'clockin_invite'
    | 'buddy_message'
    | 'group_message'
    | 'buddy_clockin_started'
    | 'buddy_clockin_completed'
    | 'group_clockin_started'
    | 'group_clockin_completed'
    | 'buddy_scheduled_clockin'
    | 'square_comment'
    | 'square_reaction'
    | 'square_connect_request'
    | 'square_connect_accepted'
    | 'intercession_connected'
    | 'intercession_completed'
    | 'streak_at_risk'
    | 'daily_reminder'
    | 'streak_milestone'
    | 'admin_broadcast'
    | 'digest_ready'
    | 'system'
    | 'general'
    | string
  title?: string
  text: string
  icon_type?: string
  read: boolean
  route_url?: string
  target_id?: string
  created_at: string
}

interface NotificationDropdownProps {
  isOpen: boolean
  onClose: () => void
  onUnreadCountChange?: (count: number) => void
  scope?: NotificationScope
}

export function NotificationDropdown({
  isOpen,
  onClose,
  onUnreadCountChange,
  scope = 'dashboard',
}: NotificationDropdownProps) {
  const router = useRouter()
  const dropdownRef = useRef<HTMLDivElement>(null)
  const channelSuffixRef = useRef(Math.random().toString(36).slice(2, 9))
  const onUnreadCountChangeRef = useRef(onUnreadCountChange)
  onUnreadCountChangeRef.current = onUnreadCountChange

  const [notifications, setNotifications] = useState<NotificationItem[]>([])
  const [loading, setLoading] = useState(false)
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)

  const formatRow = useCallback((n: any): NotificationItem => ({
    id: n.id,
    user_id: n.user_id,
    type: n.type || 'general',
    title: n.title || undefined,
    text: n.text || n.message || n.title || 'New notification',
    icon_type: n.icon_type,
    read: isNotificationRead(n),
    route_url: n.route_url,
    target_id: n.target_id,
    created_at: n.created_at,
  }), [])

  // Fetch scoped notifications for the authenticated user
  const fetchNotifications = useCallback(async () => {
    try {
      setLoading(true)
      const supabase = createClient()
      const {
        data: { user },
      } = await supabase.auth.getUser()

      if (!user) {
        setNotifications([])
        onUnreadCountChangeRef.current?.(0)
        return
      }

      setCurrentUserId(user.id)

      const { data: dbNotifs, error } = await supabase
        .from('notifications')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(60)

      if (error) {
        console.error('Error fetching notifications:', error)
        return
      }

      const rawScoped = (dbNotifs || [])
        .filter((n: any) => matchesNotificationScope(n, scope))
        .map(formatRow)

      // Deduplicate/supersede stale "LIVE / tap to join" alerts once a newer completion alert
      // exists for the same buddy/group chat — prevents spam saying a clock-in is still ongoing
      const latestCompletedByBaseRoute = new Map<string, number>()
      for (const item of rawScoped) {
        if (
          item.type === 'buddy_clockin_completed' ||
          item.type === 'group_clockin_completed'
        ) {
          const base = (item.route_url || '').split('?')[0]
          const ts = new Date(item.created_at).getTime()
          if (base && (!latestCompletedByBaseRoute.has(base) || ts > (latestCompletedByBaseRoute.get(base) || 0))) {
            latestCompletedByBaseRoute.set(base, ts)
          }
        }
      }

      const nowMs = Date.now()
      const scoped = rawScoped
        .filter((item) => {
          const isLiveStart =
            item.type === 'buddy_clockin_started' ||
            item.type === 'group_clockin_started' ||
            item.type === 'clockin_invite'
          if (!isLiveStart) return true
          const base = (item.route_url || '').split('?')[0]
          const completedTs = base ? latestCompletedByBaseRoute.get(base) : undefined
          const itemTs = new Date(item.created_at).getTime()
          // If the host already ended this session after this start alert, hide the stale "ongoing" spam
          if (completedTs && completedTs >= itemTs) return false
          return true
        })
        .map((item) => {
          const isLiveStart =
            item.type === 'buddy_clockin_started' ||
            item.type === 'group_clockin_started' ||
            item.type === 'clockin_invite'
          const ageMs = nowMs - new Date(item.created_at).getTime()
          // If a start alert is older than 60 mins, strip ?joinLive=true so it won't claim to be live
          if (isLiveStart && ageMs > 60 * 60 * 1000 && item.route_url?.includes('joinLive=true')) {
            return {
              ...item,
              route_url: item.route_url.split('?')[0],
            }
          }
          return item
        })
        .slice(0, 30)

      setNotifications(scoped)
      const unread = scoped.filter((n) => !n.read).length
      onUnreadCountChangeRef.current?.(unread)
    } catch (err) {
      console.error('Failed to load notifications:', err)
    } finally {
      setLoading(false)
    }
  }, [scope, formatRow])

  // Load notifications initially and whenever dropdown opens
  useEffect(() => {
    fetchNotifications()
  }, [isOpen, fetchNotifications])

  // Realtime subscription so unread badges and list update live
  useEffect(() => {
    if (!currentUserId) return

    const supabase = createClient()
    const channel = supabase
      .channel(`notifications_${scope}_${currentUserId}_${channelSuffixRef.current}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${currentUserId}`,
        },
        (payload) => {
          if (payload.eventType === 'INSERT' && payload.new) {
            const row = payload.new as any
            if (!matchesNotificationScope(row, scope)) return
            const item = formatRow(row)
            setNotifications((prev) => {
              if (prev.some((n) => n.id === item.id)) return prev
              const next = [item, ...prev].slice(0, 30)
              onUnreadCountChangeRef.current?.(next.filter((n) => !n.read).length)
              return next
            })
          } else if (payload.eventType === 'UPDATE' && payload.new) {
            const row = payload.new as any
            if (!matchesNotificationScope(row, scope)) return
            const updated = formatRow(row)
            setNotifications((prev) => {
              const next = prev.map((n) => (n.id === updated.id ? updated : n))
              onUnreadCountChangeRef.current?.(next.filter((n) => !n.read).length)
              return next
            })
          } else if (payload.eventType === 'DELETE' && payload.old) {
            const deletedId = (payload.old as any).id
            setNotifications((prev) => {
              const next = prev.filter((n) => n.id !== deletedId)
              onUnreadCountChangeRef.current?.(next.filter((n) => !n.read).length)
              return next
            })
          }
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [currentUserId, scope, formatRow])

  // Click outside to close dropdown
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        onClose()
      }
    }

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside)
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [isOpen, onClose])

  // Mark all notifications in THIS scope as read in Supabase and locally
  const handleMarkAllRead = async () => {
    const unreadIds = notifications.filter((n) => !n.read).map((n) => n.id)
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
    onUnreadCountChangeRef.current?.(0)

    if (unreadIds.length === 0) return

    try {
      const supabase = createClient()
      if (currentUserId) {
        const { error } = await (supabase.from('notifications') as any)
          .update({ read: true })
          .eq('user_id', currentUserId)
          .in('id', unreadIds)
        if (error) {
          await (supabase.from('notifications') as any)
            .update({ is_read: true })
            .eq('user_id', currentUserId)
            .in('id', unreadIds)
        }
      }
    } catch (err) {
      console.error('Error marking all read:', err)
    }
  }

  // Mark individual notification as read and route
  const handleNotificationClick = async (notif: NotificationItem) => {
    setNotifications((prev) => {
      const next = prev.map((n) => (n.id === notif.id ? { ...n, read: true } : n))
      onUnreadCountChangeRef.current?.(next.filter((n) => !n.read).length)
      return next
    })

    try {
      const supabase = createClient()
      const { error } = await (supabase.from('notifications') as any)
        .update({ read: true })
        .eq('id', notif.id)
      if (error) {
        await (supabase.from('notifications') as any)
          .update({ is_read: true })
          .eq('id', notif.id)
      }
    } catch (err) {
      console.error('Error marking notification read:', err)
    }

    onClose()

    if (notif.route_url) {
      router.push(notif.route_url)
      return
    }

    if (
      notif.type === 'timer_invite' ||
      notif.type === 'clockin_invite' ||
      notif.type === 'nudge' ||
      notif.type === 'buddy_request' ||
      notif.type === 'buddy_accepted' ||
      notif.type === 'buddy_upgraded' ||
      notif.type === 'buddy_clockin_started' ||
      notif.type === 'buddy_message'
    ) {
      router.push(notif.target_id ? `/buddy-chat/${notif.target_id}` : '/sync')
    } else if (
      notif.type === 'group_message' ||
      notif.type === 'group_invite' ||
      notif.type === 'group_clockin_started' ||
      notif.type === 'group_clockin_completed'
    ) {
      router.push(notif.target_id ? `/group-chat/${notif.target_id}` : '/sync')
    } else if (
      notif.type === 'square_reaction' ||
      notif.type === 'square_comment' ||
      notif.type === 'square_connect_request' ||
      notif.type === 'square_connect_accepted' ||
      notif.type === 'intercession_connected' ||
      notif.type === 'intercession_completed'
    ) {
      router.push('/square')
    } else if (notif.type === 'buddy_clockin_completed' || notif.type === 'streak_milestone') {
      router.push('/history')
    } else if (notif.type === 'streak_at_risk' || notif.type === 'daily_reminder') {
      router.push('/clock-in')
    } else {
      router.push('/home')
    }
  }

  const unreadCount = notifications.filter((n) => !n.read).length

  if (!isOpen) return null

  const getRelativeTime = (dateStr: string) => {
    try {
      const diffMs = Date.now() - new Date(dateStr).getTime()
      const mins = Math.floor(diffMs / 60000)
      if (mins < 1) return 'Just now'
      if (mins < 60) return `${mins}m ago`
      const hours = Math.floor(mins / 60)
      if (hours < 24) return `${hours}h ago`
      const days = Math.floor(hours / 24)
      return `${days}d ago`
    } catch {
      return 'Recently'
    }
  }

  const renderIcon = (type: NotificationItem['type'], icon_type?: string) => {
    if (
      icon_type === 'fire' ||
      icon_type === 'flame' ||
      type === 'streak_milestone' ||
      type === 'buddy_clockin_completed' ||
      type === 'group_clockin_completed' ||
      type === 'streak_at_risk'
    ) {
      return <Fire size={16} weight="fill" className="text-[#EA2C26] dark:text-red-400" />
    }
    if (
      icon_type === 'clock' ||
      type === 'timer_invite' ||
      type === 'buddy_scheduled_clockin'
    ) {
      return <ClockInIcon size={16} />
    }
    if (
      icon_type === 'timer' ||
      type === 'buddy_clockin_started' ||
      type === 'group_clockin_started' ||
      type === 'clockin_invite' ||
      type === 'daily_reminder'
    ) {
      return <ClockInIcon size={16} active={true} />
    }
    if (type === 'nudge' || icon_type === 'hand_waving') {
      return <HandWaving size={16} weight="fill" className="text-[#FBBF24]" />
    }
    if (icon_type === 'users' || type === 'group_message' || type === 'group_invite') {
      return <Users size={16} weight="bold" className="text-[#FBBF24]" />
    }
    if (
      icon_type === 'chat_circle' ||
      icon_type === 'quotes' ||
      type === 'buddy_message' ||
      type === 'square_comment'
    ) {
      return <ChatCircle size={16} weight="bold" className="text-[#234537] dark:text-emerald-400" />
    }
    if (
      icon_type === 'hands_praying' ||
      type === 'intercession_connected' ||
      type === 'square_connect_request' ||
      type === 'square_connect_accepted'
    ) {
      return <HandsPraying size={16} weight="fill" className="text-[#234537] dark:text-emerald-400" />
    }
    if (icon_type === 'sparkle' || type === 'intercession_completed' || type === 'buddy_upgraded') {
      return <Sparkle size={16} weight="fill" className="text-amber-500" />
    }
    if (icon_type === 'reaction' || type === 'square_reaction') {
      return <Smiley size={16} weight="bold" className="text-amber-600" />
    }
    if (
      type === 'buddy_request' ||
      type === 'buddy_accepted' ||
      icon_type === 'user_plus'
    ) {
      return <UserPlus size={16} weight="bold" className="text-[#234537] dark:text-emerald-400" />
    }
    return <Bell size={16} weight="fill" className="text-[#FBBF24]" />
  }

  const isSquareScope = scope === 'square'

  return (
    <>
      {/* Mobile Backdrop to prevent background touches and enable easy closing */}
      <div
        className="fixed inset-0 z-40 bg-black/30 backdrop-blur-xs sm:hidden animate-in fade-in duration-200"
        onClick={onClose}
      />

      <div
        ref={dropdownRef}
        className="fixed sm:absolute top-16 sm:top-12 left-4 sm:left-auto right-4 sm:right-0 z-50 w-auto sm:w-88 max-w-[calc(100vw-32px)] sm:max-w-sm bg-surface border border-border rounded-3xl shadow-[0_20px_50px_rgba(0,0,0,0.2)] p-4 space-y-3 animate-in zoom-in-95 duration-200"
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-2 border-b border-border">
          <div className="flex items-center gap-2">
            {isSquareScope ? (
              <Globe size={16} weight="fill" className="text-[#FBBF24]" />
            ) : (
              <Bell size={16} weight="fill" className="text-[#FBBF24]" />
            )}
            <h3 className="text-sm font-extrabold text-text-primary">
              {isSquareScope ? 'Square Notifications' : 'Notifications'}
            </h3>
            {unreadCount > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-[#EA2C26] text-white text-[10px] font-black">
                {unreadCount}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="text-[11px] font-bold text-text-secondary hover:text-text-primary flex items-center gap-1 transition-colors cursor-pointer"
              >
                <Checks size={14} weight="bold" />
                <span>Mark all read</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-full text-text-muted hover:text-text-primary transition-colors cursor-pointer"
              aria-label="Close notifications"
            >
              <X size={14} weight="bold" />
            </button>
          </div>
        </div>

        {/* Notifications List */}
        <div className="max-h-80 overflow-y-auto space-y-2 pr-1 no-scrollbar">
          {loading && notifications.length === 0 ? (
            <div className="py-8 flex flex-col items-center justify-center space-y-2 text-text-secondary">
              <CircleNotch size={20} className="animate-spin text-[#FBBF24]" />
              <p className="text-xs font-bold">Checking notifications...</p>
            </div>
          ) : notifications.length === 0 ? (
            <div className="py-8 px-4 text-center space-y-2">
              <div className="w-12 h-12 rounded-full bg-black/5 flex items-center justify-center mx-auto text-text-muted">
                <BellSlash size={22} weight="bold" />
              </div>
              <p className="text-xs font-black text-text-primary">
                {isSquareScope ? 'No Square alerts yet' : 'No notifications yet'}
              </p>
              <p className="text-[11px] text-text-secondary leading-relaxed max-w-[230px] mx-auto">
                {isSquareScope
                  ? 'Reactions, encouragements, and intercession requests on Community Square will appear here.'
                  : 'New memos, buddy & group sync messages, and clock-in alerts will appear here.'}
              </p>
            </div>
          ) : (
            notifications.map((notif) => (
              <div
                key={notif.id}
                onClick={() => handleNotificationClick(notif)}
                className={`p-3 rounded-2xl transition-all cursor-pointer flex items-start gap-3 border ${
                  notif.read
                    ? 'bg-card/60 border-border/60 opacity-80 hover:opacity-100 hover:bg-card'
                    : 'bg-card border-[#FBBF24]/50 shadow-2xs hover:border-[#FBBF24]'
                }`}
              >
                <div
                  className={`w-8 h-8 rounded-xl shrink-0 flex items-center justify-center ${
                    notif.read ? 'bg-surface' : 'bg-surface ring-1 ring-[#FBBF24]/40'
                  }`}
                >
                  {renderIcon(notif.type, notif.icon_type)}
                </div>

                <div className="flex-1 min-w-0 space-y-1">
                  {notif.title && notif.title !== notif.text && (
                    <p className="text-[11px] font-extrabold text-text-primary leading-tight">
                      {notif.title}
                    </p>
                  )}
                  <p className="text-xs text-text-primary leading-snug font-medium">
                    {notif.text}
                  </p>
                  <div className="flex items-center justify-between text-[10px] text-text-muted font-bold">
                    <span>{getRelativeTime(notif.created_at)}</span>
                    {!notif.read && (
                      <span className="w-2 h-2 rounded-full bg-[#EA2C26]" />
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </>
  )
}

export default NotificationDropdown
