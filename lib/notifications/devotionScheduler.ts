'use client'

import { createClient } from '@/lib/supabase/client'

/**
 * Devotion Scheduler & Evening Streak Risk Monitor
 * Checks user reminder preferences and triggers both In-App Bell notifications
 * (via /api/notifications/push) and local/Web Push notifications.
 */

export interface DevotionSchedulerOptions {
  userId: string
  preferences: {
    notifDailyReminders?: boolean
    notifStreakReminders?: boolean
    prayerReminderTime?: string // 'HH:mm' e.g. '07:00'
    studyReminderTime?: string // 'HH:mm' e.g. '21:00'
    daily_reminder_time?: string
    reminderTimes?: {
      daily?: string
      prayer?: string
      study?: string
    }
  }
  todayTotalMins: number
  currentStreak: number
}

function getLocalDateKey(now: Date): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

async function dispatchSelfReminder({
  userId,
  type,
  title,
  body,
  url,
  tag,
}: {
  userId: string
  type: 'streak_at_risk' | 'daily_reminder'
  title: string
  body: string
  url: string
  tag: string
}) {
  // 1. Always persist in-app Dashboard Bell notification + trigger Web Push via server API
  try {
    const supabase = createClient()
    const {
      data: { session },
    } = await supabase.auth.getSession()

    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (session?.access_token) {
      headers['Authorization'] = `Bearer ${session.access_token}`
    }

    fetch('/api/notifications/push', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        targetUserId: userId,
        type,
        title,
        message: body,
        url,
      }),
    }).catch(() => {})
  } catch {}

  // 2. Also fire immediate local notification when browser permission is granted
  try {
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
        navigator.serviceWorker.ready.then((reg) => {
          reg.showNotification(title, {
            body,
            icon: '/assets/fs-icon-192.png',
            badge: '/assets/fs-icon-192.png',
            tag,
            data: { url },
          } as any)
        })
      } else {
        new Notification(title, {
          body,
          icon: '/assets/fs-icon-192.png',
          tag,
        })
      }
    }
  } catch (err) {
    console.error('Local notification error:', err)
  }
}

export function checkAndTriggerDevotionAlerts({
  userId,
  preferences,
  todayTotalMins,
  currentStreak,
}: DevotionSchedulerOptions) {
  if (typeof window === 'undefined' || !userId) return

  const now = new Date()
  const todayKey = getLocalDateKey(now)
  const currentTimeMinutes = now.getHours() * 60 + now.getMinutes()

  const notifDaily = preferences?.notifDailyReminders ?? true
  const notifStreak = preferences?.notifStreakReminders ?? true

  // 1. Evening 8:30 PM (20:30 = 1230 mins) Streak at Risk Warning (any time 20:30–23:59 if 0 mins logged)
  if (notifStreak && currentTimeMinutes >= 20 * 60 + 30 && todayTotalMins === 0) {
    const streakKey = `faithsync_streak_warned_${todayKey}_${userId}`
    if (!localStorage.getItem(streakKey)) {
      localStorage.setItem(streakKey, 'true')
      const streakText = currentStreak > 0 ? `your ${currentStreak}-day streak` : 'your daily altar'
      void dispatchSelfReminder({
        userId,
        type: 'streak_at_risk',
        title: '🔥 Protect Your Streak',
        body: `You haven't clocked in today yet. Take a moment before midnight to protect ${streakText}!`,
        url: '/clock-in',
        tag: `streak-warning-${todayKey}`,
      })
    }
  }

  // 2. Daily Prayer Scheduled Devotion Alarm
  const prayerTime =
    preferences?.prayerReminderTime ||
    preferences?.reminderTimes?.prayer ||
    preferences?.daily_reminder_time ||
    '07:00'

  if (notifDaily && prayerTime) {
    const [pHour, pMin] = String(prayerTime).split(':').map(Number)
    if (!isNaN(pHour) && !isNaN(pMin)) {
      const targetTimeMins = pHour * 60 + pMin
      if (Math.abs(currentTimeMinutes - targetTimeMins) <= 15) {
        const prayerKey = `faithsync_prayer_reminded_${todayKey}_${userId}`
        if (!localStorage.getItem(prayerKey)) {
          localStorage.setItem(prayerKey, 'true')
          void dispatchSelfReminder({
            userId,
            type: 'daily_reminder',
            title: '🌅 Scheduled Prayer Time',
            body: 'Your scheduled prayer alarm is ringing. Step into the Altar and spend time with God.',
            url: '/clock-in',
            tag: `prayer-reminder-${todayKey}`,
          })
        }
      }
    }
  }

  // 3. Daily Scripture Study Scheduled Devotion Alarm
  const studyTime =
    preferences?.studyReminderTime ||
    preferences?.reminderTimes?.study ||
    '21:00'

  if (notifDaily && studyTime) {
    const [sHour, sMin] = String(studyTime).split(':').map(Number)
    if (!isNaN(sHour) && !isNaN(sMin)) {
      const targetTimeMins = sHour * 60 + sMin
      if (Math.abs(currentTimeMinutes - targetTimeMins) <= 15) {
        const studyKey = `faithsync_study_reminded_${todayKey}_${userId}`
        if (!localStorage.getItem(studyKey)) {
          localStorage.setItem(studyKey, 'true')
          void dispatchSelfReminder({
            userId,
            type: 'daily_reminder',
            title: '📖 Scheduled Scripture Study',
            body: 'Time for your scheduled Bible study. Open the Word and grow today.',
            url: '/bible',
            tag: `study-reminder-${todayKey}`,
          })
        }
      }
    }
  }
}
