import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { calculateUserStreak } from '@/lib/utils/streak'
import {
  getAuthenticatedUser,
  resolveBuddyConnectionAndChat,
  resolveSenderDisplayName,
} from '@/lib/buddies/chatServer'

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
      messageId,
      liveRoomId,
      discipline,
      targetMins,
      focusText,
      groupId,
      recipientId,
      startedAt: clientStartedAt,
      elapsedSeconds: clientElapsedSeconds,
      isGroup: bodyIsGroup,
      endForAll,
    } = body

    const isGroup = Boolean(groupId || bodyIsGroup)
    const nowMs = Date.now()
    const nowISO = new Date(nowMs).toISOString()

    // =========================================================================
    // 1. START: Persist active room in live_rooms with server timestamp
    // =========================================================================
    if (action === 'start') {
      const startDiscipline: 'prayer' | 'study' = discipline === 'study' ? 'study' : 'prayer'
      const startTargetMins = Math.max(1, Number(targetMins) || 15)
      const authoritativeStartedAt =
        clientStartedAt && Number.isFinite(new Date(clientStartedAt).getTime())
          ? new Date(clientStartedAt).toISOString()
          : nowISO

      const resolvedRoomId =
        liveRoomId ||
        (groupId
          ? `group-${groupId}`
          : recipientId
          ? `buddy-${[user.id, recipientId].sort().join('_')}`
          : `room-${user.id}-${nowMs}`)

      // Persist active room to public.live_rooms
      try {
        await (supabase.from('live_rooms') as any).upsert(
          {
            room_id: resolvedRoomId,
            group_id: groupId || null,
            host_id: user.id,
            discipline: startDiscipline,
            target_mins: startTargetMins,
            focus_text: focusText || null,
            is_active: true,
            started_at: authoritativeStartedAt,
            ended_at: null,
          },
          { onConflict: 'room_id' }
        )
      } catch (roomErr) {
        console.warn('live_rooms upsert note (non-fatal):', roomErr)
      }

      // Notify buddies or group cohort of live altar session
      if (body.notifyPartners !== false) {
        try {
          const senderName = await resolveSenderDisplayName(supabase, user)
          const disciplineLabel = startDiscipline === 'prayer' ? 'Prayer' : 'Scripture Study'
          const { dispatchServerNotification } = await import('@/lib/notifications/pushDispatcher')

          if (isGroup && groupId) {
            const [{ data: grp }, { data: members }] = await Promise.all([
              (supabase.from('groups') as any)
                .select('name')
                .eq('id', groupId)
                .maybeSingle(),
              (supabase.from('group_members') as any)
                .select('user_id')
                .eq('group_id', groupId)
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
                type: 'group_clockin_started',
                title: 'Group Altar Started',
                message: `🔥 ${senderName} started a Group Altar in ${groupName}! Tapped in for ${startTargetMins}m of ${disciplineLabel} — tap to join.`,
                url: `/group-chat/${groupId}?joinLive=true`,
                icon: 'timer',
              })
            }
          } else if (recipientId) {
            await dispatchServerNotification({
              supabase,
              senderId: user.id,
              senderName,
              targetUserIds: [recipientId],
              type: 'buddy_clockin_started',
              title: 'Live Altar Started',
              message: `🔥 ${senderName} is on the Altar! Tapped in for ${startTargetMins}m of ${disciplineLabel} — tap to join live.`,
              url: `/buddy-chat/${user.id}?joinLive=true`,
              icon: 'timer',
            })
          } else {
            const { data: buddyRows } = await (supabase.from('buddies') as any)
              .select('user_id, buddy_id, permissions')
              .or(`user_id.eq.${user.id},buddy_id.eq.${user.id}`)
              .eq('status', 'accepted')

            if (buddyRows && buddyRows.length > 0) {
              const partnerIds = buddyRows
                .filter((b: any) => (b.permissions || {}).sendNotificationOnStart !== false)
                .map((b: any) => (b.user_id === user.id ? b.buddy_id : b.user_id))

              if (partnerIds.length > 0) {
                const { data: partnerProfiles } = await (supabase.from('profiles') as any)
                  .select('id, preferences')
                  .in('id', partnerIds)

                const allowedIds = (partnerProfiles || [])
                  .filter((p: any) => p?.preferences?.notifBuddyLiveSessions ?? true)
                  .map((p: any) => p.id)

                if (allowedIds.length > 0) {
                  await dispatchServerNotification({
                    supabase,
                    senderId: user.id,
                    senderName,
                    targetUserIds: allowedIds,
                    type: 'buddy_clockin_started',
                    title: 'Live Altar Started',
                    message: `🔥 ${senderName} is on the Altar! Tapped in for ${startTargetMins}m of ${disciplineLabel} — tap to join live.`,
                    url: `/buddy-chat/${user.id}?joinLive=true`,
                    icon: 'timer',
                  })
                }
              }
            }
          }
        } catch (startNotifErr) {
          console.error('Live altar start notification note:', startNotifErr)
        }
      }

      return NextResponse.json({
        success: true,
        roomId: resolvedRoomId,
        startedAt: authoritativeStartedAt,
        serverNow: nowISO,
        targetMins: startTargetMins,
        discipline: startDiscipline,
        isActive: true,
      })
    }

    // =========================================================================
    // 2. SYNC: Server-Authoritative Wall-Clock Anchor
    // =========================================================================
    if (action === 'sync') {
      let room: any = null

      if (liveRoomId) {
        const { data } = await (supabase.from('live_rooms') as any)
          .select('*')
          .eq('room_id', liveRoomId)
          .maybeSingle()
        room = data
      }

      if (!room && groupId) {
        const { data } = await (supabase.from('live_rooms') as any)
          .select('*')
          .eq('group_id', groupId)
          .eq('is_active', true)
          .order('started_at', { ascending: false })
          .limit(1)
          .maybeSingle()
        room = data
      }

      // Also check invite message metadata so ended cards always override stale room state
      let inviteMeta: any = null
      if (messageId) {
        const table = isGroup ? 'group_messages' : 'messages'
        const { data: msg } = await (supabase.from(table) as any)
          .select('meta, created_at, sender_id')
          .eq('id', messageId)
          .maybeSingle()
        if (msg) {
          inviteMeta = { ...msg.meta, created_at: msg.created_at, sender_id: msg.sender_id }
        }
      }

      const resolvedStartedAt =
        room?.started_at ||
        inviteMeta?.startedAt ||
        inviteMeta?.scheduledAt ||
        inviteMeta?.created_at ||
        clientStartedAt ||
        nowISO

      const resolvedTargetMins = Math.max(
        1,
        Number(room?.target_mins || inviteMeta?.durationMins || targetMins || 15)
      )
      const resolvedEndedAt = room?.ended_at || inviteMeta?.endedAt || null
      const startMs = new Date(resolvedStartedAt).getTime()
      const endMs = resolvedEndedAt ? new Date(resolvedEndedAt).getTime() : null
      const effectiveNowMs = endMs && endMs < nowMs ? endMs : nowMs

      const elapsedSeconds = Math.max(0, Math.floor((effectiveNowMs - startMs) / 1000))
      const totalSeconds = resolvedTargetMins * 60
      const remainingSeconds = Math.max(0, totalSeconds - elapsedSeconds)
      const isActive =
        (room ? Boolean(room.is_active) : true) &&
        !resolvedEndedAt &&
        elapsedSeconds < totalSeconds

      return NextResponse.json({
        success: true,
        roomId: room?.room_id || liveRoomId || null,
        hostId: room?.host_id || inviteMeta?.sender_id || null,
        startedAt: resolvedStartedAt,
        serverNow: nowISO,
        endedAt: resolvedEndedAt,
        elapsedSeconds,
        remainingSeconds,
        targetMins: resolvedTargetMins,
        discipline: room?.discipline || inviteMeta?.discipline || discipline || 'prayer',
        focusText: room?.focus_text || inviteMeta?.focusText || focusText || '',
        isActive,
      })
    }

    // =========================================================================
    // 3. END: Stamp endedAt, close live_rooms, log accurate session & streak
    // =========================================================================
    if (action === 'end') {
      let inviteStartedAt: string | null = clientStartedAt || null
      let inviteDurationMins = Math.max(1, Number(targetMins) || 15)
      let inviteDiscipline: 'prayer' | 'study' = discipline === 'study' ? 'study' : 'prayer'
      let inviteFocus = focusText || ''
      let inviteMsgRow: any = null
      let roomHostId: string | null = null

      // Look up live_rooms anchor first
      if (liveRoomId) {
        const { data: room } = await (supabase.from('live_rooms') as any)
          .select('*')
          .eq('room_id', liveRoomId)
          .maybeSingle()

        if (room) {
          roomHostId = room.host_id || null
          inviteStartedAt = room.started_at || inviteStartedAt
          inviteDurationMins = Number(room.target_mins) || inviteDurationMins
          inviteDiscipline = room.discipline === 'study' ? 'study' : 'prayer'
          inviteFocus = room.focus_text || inviteFocus
        }
      }

      // Look up original clockin_invite message(s) so we can anchor time AND stamp meta.endedAt on ALL un-ended invites
      const inviteTable = isGroup ? 'group_messages' : 'messages'
      const twelveHoursAgo = new Date(nowMs - 12 * 60 * 60 * 1000).toISOString()
      let allUnendedInvites: any[] = []

      if (isGroup && groupId) {
        const { data: recentInvites } = await (supabase.from('group_messages') as any)
          .select('id, meta, message_type, content, sender_id, created_at')
          .eq('group_id', groupId)
          .eq('message_type', 'clockin_invite')
          .gte('created_at', twelveHoursAgo)
          .order('created_at', { ascending: false })
          .limit(10)
        allUnendedInvites = (recentInvites || []).filter((m: any) => !m.meta?.endedAt)
      } else if (recipientId) {
        const { data: recentInvites } = await (supabase.from('messages') as any)
          .select('id, meta, message_type, content, sender_id, created_at')
          .or(
            `and(sender_id.eq.${user.id},recipient_id.eq.${recipientId}),and(sender_id.eq.${recipientId},recipient_id.eq.${user.id})`
          )
          .eq('message_type', 'clockin_invite')
          .gte('created_at', twelveHoursAgo)
          .order('created_at', { ascending: false })
          .limit(10)
        allUnendedInvites = (recentInvites || []).filter((m: any) => !m.meta?.endedAt)
      }

      if (messageId) {
        inviteMsgRow = allUnendedInvites.find((m: any) => m.id === messageId) || null
        if (!inviteMsgRow) {
          const { data: msg } = await (supabase.from(inviteTable) as any)
            .select('id, meta, message_type, content, sender_id, created_at')
            .eq('id', messageId)
            .maybeSingle()
          if (msg) {
            inviteMsgRow = msg
            if (!msg.meta?.endedAt) allUnendedInvites.unshift(msg)
          }
        }
      } else {
        inviteMsgRow = allUnendedInvites[0] || null
      }

      // If the host/creator ends the clock-in, it ALWAYS ends for everyone immediately
      const isHostEnding = Boolean(
        (inviteMsgRow?.sender_id && inviteMsgRow.sender_id === user.id) ||
        (roomHostId && roomHostId === user.id)
      )
      const shouldEndForAll = isHostEnding || (isGroup ? Boolean(endForAll) : endForAll !== false)

      if (inviteMsgRow?.meta) {
        inviteStartedAt =
          inviteStartedAt || inviteMsgRow.meta.startedAt || inviteMsgRow.meta.scheduledAt || inviteMsgRow.created_at
        inviteDurationMins = Number(inviteMsgRow.meta.durationMins) || inviteDurationMins
        inviteDiscipline = inviteMsgRow.meta.discipline === 'study' ? 'study' : inviteDiscipline
        inviteFocus = inviteMsgRow.meta.focusText || inviteFocus
      }

      // Compute authoritative elapsed duration
      const targetDurationSeconds = inviteDurationMins * 60
      let startMs: number
      let rawElapsedSecs: number

      if (inviteStartedAt && Number.isFinite(new Date(inviteStartedAt).getTime())) {
        startMs = new Date(inviteStartedAt).getTime()
        rawElapsedSecs = Math.max(0, Math.floor((nowMs - startMs) / 1000))
      } else if (typeof clientElapsedSeconds === 'number' && clientElapsedSeconds > 0) {
        rawElapsedSecs = Math.floor(clientElapsedSeconds)
        startMs = nowMs - rawElapsedSecs * 1000
      } else {
        rawElapsedSecs = 60
        startMs = nowMs - 60000
      }

      const actualDurationSeconds = Math.min(targetDurationSeconds, Math.max(0, rawElapsedSecs))
      const actualDurationMinutes = Math.floor(actualDurationSeconds / 60)
      const isComplete = actualDurationSeconds >= targetDurationSeconds
      // Void Rule: Prayer sessions under 1 minute (< 60s) are not counted
      const isVoidPrayer = inviteDiscipline === 'prayer' && actualDurationSeconds < 60
      const isCountableSession = !isVoidPrayer && actualDurationSeconds >= 5

      // Close live_rooms & stamp meta.endedAt on invite card when ending for all
      if (shouldEndForAll) {
        if (liveRoomId) {
          try {
            const { data: updatedRooms } = await (supabase.from('live_rooms') as any)
              .update({ is_active: false, ended_at: nowISO })
              .eq('room_id', liveRoomId)
              .select('id')
            // If no live_rooms row existed yet, upsert a closed marker so sync/dashboard always know it ended
            if (!updatedRooms || updatedRooms.length === 0) {
              await (supabase.from('live_rooms') as any)
                .upsert(
                  {
                    room_id: liveRoomId,
                    host_id: user.id,
                    group_id: isGroup ? groupId : null,
                    discipline: inviteDiscipline,
                    target_mins: inviteDurationMins,
                    started_at: new Date(startMs).toISOString(),
                    ended_at: nowISO,
                    is_active: false,
                  },
                  { onConflict: 'room_id' }
                )
            }
          } catch (roomCloseErr) {
            console.warn('live_rooms close note:', roomCloseErr)
          }
        } else if (isGroup && groupId) {
          try {
            await (supabase.from('live_rooms') as any)
              .update({ is_active: false, ended_at: nowISO })
              .eq('group_id', groupId)
              .eq('is_active', true)
          } catch {}
        }

        // Stamp meta.endedAt on ALL un-ended clockin_invite cards in this chat so zero stale LIVE cards remain
        if (allUnendedInvites.length > 0) {
          await Promise.allSettled(
            allUnendedInvites.map((inv: any) =>
              (supabase.from(inviteTable) as any)
                .update({
                  meta: {
                    ...(inv.meta || {}),
                    endedAt: nowISO,
                    actualDurationMinutes,
                  },
                })
                .eq('id', inv.id)
            )
          )
        }
      }

      // Log session to public.sessions ONLY for Solo / 1-on-1 Buddy clock-ins (and NOT void <1m prayer)
      // (Group clock-ins are bonus fellowship only and do not alter personal daily targets or streaks)
      let loggedSession: any = null
      let updatedStreak = 0

      if (!isGroup && isCountableSession) {
        const { data: inserted, error: logErr } = await (supabase.from('sessions') as any)
          .insert({
            user_id: user.id,
            type: inviteDiscipline,
            duration_seconds: actualDurationSeconds,
            target_duration_seconds: targetDurationSeconds,
            is_complete: isComplete,
            reflection: inviteFocus || null,
            started_at: new Date(startMs).toISOString(),
            ended_at: nowISO,
          })
          .select()
          .single()

        if (logErr) {
          console.error('Error logging server-validated live session:', logErr)
        } else {
          loggedSession = inserted
        }

        try {
          const creditedMins = Math.max(1, Math.round(actualDurationSeconds / 60))
          const { data: currentStats } = await (supabase.from('user_stats') as any)
            .select('total_devotion_mins, prayer_mins_today, study_mins_today, total_sessions')
            .eq('user_id', user.id)
            .maybeSingle()

          updatedStreak = await calculateUserStreak(user.id, supabase)

          const statsUpdate: any = {
            current_streak: updatedStreak,
            updated_at: nowISO,
          }
          if (currentStats) {
            statsUpdate.total_devotion_mins = (currentStats.total_devotion_mins || 0) + creditedMins
            statsUpdate.total_sessions = (currentStats.total_sessions || 0) + 1
            if (inviteDiscipline === 'prayer') {
              statsUpdate.prayer_mins_today = (currentStats.prayer_mins_today || 0) + creditedMins
            } else {
              statsUpdate.study_mins_today = (currentStats.study_mins_today || 0) + creditedMins
            }
          }

          await Promise.allSettled([
            (supabase.from('user_stats') as any)
              .update(statsUpdate)
              .eq('user_id', user.id),
            (supabase.from('profiles') as any)
              .update({ streak_count: updatedStreak })
              .eq('id', user.id),
          ])
        } catch (streakErr) {
          console.warn('Failed to update streak in live session:', streakErr)
        }
      }

      // Persist a system end marker into the proper chat table ALWAYS when ending for all
      // (guarantees ended state persists even if UPDATE RLS on messages/group_messages is restricted, including <1m void prayers)
      const displayMins = Math.max(1, Math.round(actualDurationSeconds / 60))
      const disciplineLabel = inviteDiscipline === 'prayer' ? 'Prayer' : 'Scripture Study'

      if (shouldEndForAll) {
        if (isGroup && groupId) {
          try {
            await (supabase.from('group_messages') as any).insert({
              group_id: groupId,
              sender_id: user.id,
              content: isVoidPrayer
                ? 'Group prayer session ended (under 1 min — not counted).'
                : `Group fellowship ended: ${displayMins}m of ${disciplineLabel} together.`,
              message_type: 'system',
              meta: {
                sessionEnded: true,
                endedAt: nowISO,
                voided: isVoidPrayer,
                actualDurationMinutes: isVoidPrayer ? 0 : displayMins,
                discipline: inviteDiscipline,
                isComplete: isVoidPrayer ? false : isComplete,
              },
            })
          } catch (sysErr) {
            console.warn('Group system end message note:', sysErr)
          }
        } else if (recipientId) {
          try {
            const resolved = await resolveBuddyConnectionAndChat(supabase, user.id, recipientId)
            await (supabase.from('messages') as any).insert({
              chat_id: resolved.data?.chatId || null,
              sender_id: user.id,
              recipient_id: recipientId,
              content: isVoidPrayer
                ? 'Prayer session ended (under 1 min — not counted).'
                : `Session ended: Logged ${displayMins}m of ${disciplineLabel}. Credited to daily targets! ✓`,
              message_type: 'system',
              meta: {
                sessionEnded: true,
                endedAt: nowISO,
                voided: isVoidPrayer,
                actualDurationMinutes: isVoidPrayer ? 0 : displayMins,
                discipline: inviteDiscipline,
                isComplete: isVoidPrayer ? false : isComplete,
                sessionId: loggedSession?.id,
              },
            })
          } catch (sysErr) {
            console.warn('Buddy system end message note:', sysErr)
          }
        }
      }

      // Dispatch completion notifications when ending for all (skip if prayer was voided <1m)
      if (shouldEndForAll && isCountableSession) {
        try {
          const senderName = await resolveSenderDisplayName(supabase, user)
          const { dispatchServerNotification } = await import('@/lib/notifications/pushDispatcher')

          if (isGroup && groupId) {
            const [{ data: grp }, { data: members }] = await Promise.all([
              (supabase.from('groups') as any).select('name').eq('id', groupId).maybeSingle(),
              (supabase.from('group_members') as any)
                .select('user_id')
                .eq('group_id', groupId)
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
                message: `🕊️ ${senderName} completed ${displayMins}m of ${disciplineLabel} in ${groupName}!`,
                url: `/group-chat/${groupId}`,
                icon: 'fire',
              })
            }
          } else if (recipientId) {
            await dispatchServerNotification({
              supabase,
              senderId: user.id,
              senderName,
              targetUserIds: [recipientId],
              type: 'buddy_clockin_completed',
              title: `${senderName} Clocked Out!`,
              message: `🕊️ ${senderName} completed ${displayMins}m of ${disciplineLabel}!${
                updatedStreak > 0 ? ` Streak: ${updatedStreak} days 🔥` : ''
              }`,
              url: `/buddy-chat/${user.id}`,
              icon: 'fire',
            })
          }
        } catch (endNotifErr) {
          console.error('Session end notification dispatch note:', endNotifErr)
        }
      }

      return NextResponse.json({
        success: true,
        voided: isVoidPrayer,
        sessionId: loggedSession?.id || null,
        durationMinutes: isVoidPrayer ? 0 : actualDurationMinutes,
        durationSeconds: actualDurationSeconds,
        discipline: inviteDiscipline,
        isComplete: isVoidPrayer ? false : isComplete,
        streakCount: updatedStreak,
        endedAt: shouldEndForAll ? nowISO : null,
      })
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 })
  } catch (error: any) {
    console.error('Live session lifecycle error:', error)
    return NextResponse.json({ error: error.message || 'Server error' }, { status: 500 })
  }
}
