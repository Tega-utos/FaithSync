import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { calculateUserStreak } from '@/lib/utils/streak'

export async function POST(req: Request) {
  try {
    const body = await req.json()
    const {
      sessionId,
      type,
      durationSeconds,
      targetDurationSeconds,
      startedAt,
      reflection,
      verseReference,
      focusType,
      focusText,
      focusTimeline,
      timelineEvents,
      sharedToSquare,
      isGroupSession,
    } = body

    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    // 1. Exact Active Duration Verification (never count paused time, never exceed wall clock)
    const startTimeMs = new Date(startedAt || Date.now()).getTime()
    const nowMs = Date.now()
    const calculatedElapsed = Math.max(0, Math.floor((nowMs - startTimeMs) / 1000))
    const reportedDuration = typeof durationSeconds === 'number' && durationSeconds >= 0 ? Math.floor(durationSeconds) : calculatedElapsed
    const finalDuration = Math.min(reportedDuration, calculatedElapsed + 5)
    const resolvedType = type || 'prayer'

    // Void Rule: Prayer sessions under 1 minute (< 60s) are NOT counted
    if (resolvedType === 'prayer' && finalDuration < 60) {
      if (sessionId) {
        try {
          await (supabase.from('sessions') as any).delete().eq('id', sessionId).eq('user_id', user.id)
        } catch {}
      }
      return NextResponse.json({
        success: true,
        voided: true,
        sessionId: null,
        durationSeconds: finalDuration,
        message: 'Prayer sessions under 1 minute are not counted.',
      })
    }

    // Strict Completion Rule: Only complete if duration meets or exceeds target
    const isComplete = finalDuration >= (targetDurationSeconds || 0) && (targetDurationSeconds || 0) > 0

    let savedSessionId = sessionId
    const sessionRecord = {
      user_id: user.id,
      type: type || 'prayer',
      duration_seconds: finalDuration,
      target_duration_seconds: targetDurationSeconds || finalDuration,
      is_complete: isComplete,
      reflection: reflection || null,
      verse_reference: verseReference || null,
      focus_type: focusType || focusText || null,
      focus_timeline: focusTimeline || (Array.isArray(timelineEvents) ? timelineEvents : null),
      shared_to_square: Boolean(sharedToSquare),
      started_at: new Date(startTimeMs).toISOString(),
      ended_at: new Date(nowMs).toISOString(),
    }

    if (sessionId) {
      const { data, error } = await (supabase.from('sessions') as any)
        .upsert({ id: sessionId, ...sessionRecord })
        .select('id')
        .maybeSingle()
      if (error) throw error
      savedSessionId = data?.id || sessionId
    } else {
      const { data, error } = await (supabase.from('sessions') as any)
        .insert(sessionRecord)
        .select('id')
        .maybeSingle()
      if (error) throw error
      savedSessionId = data?.id
    }

    // 2. Personal Prayer & Study Targets (ONLY credited for Solo and 1-on-1 Buddy Clock-Ins, NOT Group Clock-Ins)
    const durationMins = Math.floor(finalDuration / 60)
    if (durationMins > 0 && !isGroupSession) {
      try {
        const { data: currentStats } = await (supabase
          .from('user_stats') as any)
          .select('total_devotion_mins, prayer_mins_today, study_mins_today, total_sessions')
          .eq('user_id', user.id)
          .maybeSingle()

        if (currentStats) {
          const updatePayload: any = {
            total_devotion_mins: (currentStats.total_devotion_mins || 0) + durationMins,
            total_sessions: (currentStats.total_sessions || 0) + 1,
            updated_at: new Date().toISOString(),
          }
          if (type === 'prayer') {
            updatePayload.prayer_mins_today = (currentStats.prayer_mins_today || 0) + durationMins
          } else {
            updatePayload.study_mins_today = (currentStats.study_mins_today || 0) + durationMins
          }
          await (supabase.from('user_stats') as any).update(updatePayload).eq('user_id', user.id)
        }
      } catch (statsErr) {
        console.error('Failed to update user_stats:', statsErr)
      }
    }

    // 3. Recalculate Consecutive Streak (Only for Solo & Buddy Clock-In)
    let updatedStreak = 0
    if (!isGroupSession) {
      try {
        updatedStreak = await calculateUserStreak(user.id, supabase)
        // Sync updated streak to user_stats and profiles
        await Promise.allSettled([
          (supabase.from('user_stats') as any)
            .update({ current_streak: updatedStreak, updated_at: new Date().toISOString() })
            .eq('user_id', user.id),
          (supabase.from('profiles') as any)
            .update({ streak_count: updatedStreak })
            .eq('id', user.id),
        ])
      } catch (streakErr) {
        console.warn('Failed to calculate/sync user streak:', streakErr)
      }
    }

    // 4. Share to Square if requested
    if (sharedToSquare && reflection?.trim()) {
      await (supabase.from('square_posts') as any).insert({
        user_id: user.id,
        content: reflection.trim(),
        post_type: type === 'prayer' ? 'prayer' : 'reflection',
        verse_reference: verseReference || null,
        scripture_reference: verseReference || null,
      })
    }

    // 5. Notify Accountability Buddies or Group Cohort on Clock-In (In-app notification + Push alert)
    if (isComplete) {
      try {
        const { data: senderProfile } = await supabase
          .from('profiles')
          .select('display_name')
          .eq('id', user.id)
          .maybeSingle()

        const senderName = senderProfile?.display_name || user.user_metadata?.full_name || 'Your Partner'
        const disciplineLabel = type === 'prayer' ? 'Prayer' : 'Scripture Study'
        const { dispatchServerNotification } = await import('@/lib/notifications/pushDispatcher')

        if (isGroupSession && body.groupId) {
          const [{ data: grp }, { data: members }] = await Promise.all([
            (supabase.from('groups') as any)
              .select('name')
              .eq('id', body.groupId)
              .maybeSingle(),
            (supabase.from('group_members') as any)
              .select('user_id')
              .eq('group_id', body.groupId)
              .neq('user_id', user.id),
          ])

          const groupName = grp?.name || 'Fellowship Group'
          const memberIds = (members || []).map((m: any) => m.user_id).filter(Boolean)

          if (memberIds.length > 0) {
            await dispatchServerNotification({
              supabase,
              senderId: user.id,
              senderName,
              targetUserIds: memberIds,
              type: 'group_clockin_completed',
              title: `${senderName} Completed Altar`,
              message: `🕊️ ${senderName} completed ${durationMins}m of ${disciplineLabel} in ${groupName}!`,
              url: `/group-chat/${body.groupId}`,
              icon: 'fire',
            })
          }
        } else if (!isGroupSession) {
          const { data: buddyRows } = await (supabase
            .from('buddies') as any)
            .select('user_id, buddy_id, connection_type')
            .or(`user_id.eq.${user.id},buddy_id.eq.${user.id}`)
            .eq('status', 'accepted')

          if (buddyRows && buddyRows.length > 0) {
            const partnerIds = buddyRows
              .filter((b: any) => b.connection_type !== 'square')
              .map((b: any) => (b.user_id === user.id ? b.buddy_id : b.user_id))

            const { data: partnerProfiles } = partnerIds.length > 0
              ? await (supabase.from('profiles') as any)
                  .select('id, preferences')
                  .in('id', partnerIds)
              : { data: [] }

            const allowedPartnerIds: string[] = []
            ;(partnerProfiles || []).forEach((p: any) => {
              const prefs = p?.preferences || {}
              if (prefs.notifBuddyClockins !== false) {
                allowedPartnerIds.push(p.id)
              }
            })

            if (allowedPartnerIds.length > 0) {
              const { data: senderProf } = await (supabase.from('profiles') as any)
                .select('preferences')
                .eq('id', user.id)
                .maybeSingle()
              const shareMyStreak = senderProf?.preferences?.publicStreak !== false

              await dispatchServerNotification({
                supabase,
                senderId: user.id,
                senderName,
                targetUserIds: allowedPartnerIds,
                type: 'buddy_clockin_completed',
                title: `${senderName} — Devotion Completed`,
                message: `🎉 ${senderName} completed ${durationMins}m of ${disciplineLabel}!${
                  shareMyStreak && updatedStreak > 0 ? ` Streak: ${updatedStreak} days 🔥` : ''
                }`,
                url: `/buddy-chat/${user.id}`,
                icon: 'fire',
              })
            }
          }
        }
      } catch (notifErr) {
        console.error('Clock-in complete notification error:', notifErr)
      }
    }

    return NextResponse.json({
      success: true,
      sessionId: savedSessionId,
      isComplete,
      durationSeconds: finalDuration,
      streakCount: updatedStreak,
    })
  } catch (error: any) {
    console.error('Session complete error:', error)
    return NextResponse.json(
      { error: error?.message || 'Failed to complete session' },
      { status: 500 }
    )
  }
}
