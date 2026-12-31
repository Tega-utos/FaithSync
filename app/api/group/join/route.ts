import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

function extractCleanSyncCode(rawInput: string): { normalized: string; cleanCore: string } {
  let raw = (rawInput || '').trim()
  // If user pasted a share URL like https://.../welcome?ref=SYNC-ABC123
  const refMatch = raw.match(/[?&]ref=([A-Za-z0-9_-]+)/i)
  if (refMatch?.[1]) {
    raw = refMatch[1]
  } else {
    // If user pasted a full invite sentence like "Join our group with code: SYNC-ABC123"
    const tokenMatch = raw.match(/\b((?:SYNC|GRP|FS|FAITH)[-_]?[A-Z0-9]{4,10})\b/i)
    if (tokenMatch?.[1]) {
      raw = tokenMatch[1]
    }
  }

  const normalized = raw.trim().toUpperCase().replace(/^#/, '').replace(/\s+/g, '')
  const cleanCore = normalized.replace(/^(SYNC|GRP|FS|FAITH)[-_]?/, '').replace(/[^A-Z0-9]/g, '')
  return { normalized, cleanCore }
}

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient()
    const body = await req.json().catch(() => ({}))

    let user: { id: string } | null = null
    const authHeader = req.headers.get('Authorization')
    if (authHeader?.startsWith('Bearer ')) {
      const token = authHeader.replace('Bearer ', '').trim()
      const { data: tokenUser } = await supabase.auth.getUser(token)
      if (tokenUser?.user) user = tokenUser.user
    }

    if (!user) {
      const { data: cookieUser } = await supabase.auth.getUser()
      if (cookieUser?.user) user = cookieUser.user
    }

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized. Please sign in first.' }, { status: 401 })
    }

    const { normalized, cleanCore } = extractCleanSyncCode(body.code || '')
    if (!normalized || cleanCore.length < 3) {
      return NextResponse.json({ error: 'Please enter a valid Group Sync Code.' }, { status: 400 })
    }

    const possibleCodes = Array.from(
      new Set([
        normalized,
        cleanCore,
        `SYNC-${cleanCore}`,
        `SYNC${cleanCore}`,
        `GRP-${cleanCore}`,
        `GRP${cleanCore}`,
      ])
    )

    let matchedGroup: any = null

    // 1. Exact match on `code` column (canonical schema column)
    const { data: exactByCode, error: exactErr } = await (supabase.from('groups') as any)
      .select('id, name, category, church, code, guidelines, is_private')
      .in('code', possibleCodes)
      .limit(1)

    if (!exactErr && exactByCode && exactByCode.length > 0) {
      matchedGroup = exactByCode[0]
    }

    // 2. Case-insensitive ilike match on `code`
    if (!matchedGroup && cleanCore.length >= 4) {
      const { data: ilikeByCode } = await (supabase.from('groups') as any)
        .select('id, name, category, church, code, guidelines, is_private')
        .ilike('code', `%${cleanCore}%`)
        .limit(1)

      if (ilikeByCode && ilikeByCode.length > 0) {
        matchedGroup = ilikeByCode[0]
      }
    }

    // 3. Fallback for legacy groups whose `code` column is NULL (UI displays SYNC-<first 6 chars of id>)
    if (!matchedGroup && cleanCore.length >= 6) {
      const { data: allGroups } = await (supabase.from('groups') as any)
        .select('id, name, category, church, code, guidelines, is_private')
        .limit(200)

      if (Array.isArray(allGroups)) {
        const lowerCore = cleanCore.toLowerCase()
        matchedGroup =
          allGroups.find((g: any) => {
            const stored = String(g.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
            if (stored && (stored === cleanCore || stored.endsWith(cleanCore))) return true
            const idPrefix = String(g.id || '').replace(/-/g, '').toLowerCase()
            return idPrefix.startsWith(lowerCore)
          }) || null
      }
    }

    if (!matchedGroup) {
      // Helpful hint if they accidentally entered a Buddy Sync Code here
      const { data: matchingBuddy } = await (supabase.from('profiles') as any)
        .select('id, display_name')
        .ilike('buddy_code', `%${cleanCore}%`)
        .limit(1)

      if (matchingBuddy && matchingBuddy.length > 0) {
        return NextResponse.json(
          {
            error:
              'That looks like a Buddy Sync Code, not a Group Sync Code. Use "Find Buddy" to connect with a buddy!',
          },
          { status: 404 }
        )
      }

      return NextResponse.json(
        { error: 'No group found matching this Sync Code. Please verify the code and try again.' },
        { status: 404 }
      )
    }

    // 4. Check if already a member
    const { data: existingMember } = await (supabase.from('group_members') as any)
      .select('id, role')
      .eq('group_id', matchedGroup.id)
      .eq('user_id', user.id)
      .limit(1)

    if (!existingMember || existingMember.length === 0) {
      const { error: joinErr } = await (supabase.from('group_members') as any).upsert(
        {
          group_id: matchedGroup.id,
          user_id: user.id,
          role: 'member',
        },
        { onConflict: 'group_id,user_id' }
      )

      if (joinErr) {
        // Fallback plain insert in case unique constraint differs
        const { error: insertErr } = await (supabase.from('group_members') as any).insert({
          group_id: matchedGroup.id,
          user_id: user.id,
          role: 'member',
        })
        if (insertErr && !String(insertErr.message || '').toLowerCase().includes('duplicate')) {
          console.error('Group member join error:', insertErr)
          return NextResponse.json(
            { error: insertErr.message || 'Could not add you to this group.' },
            { status: 500 }
          )
        }
      }
    }

    // Backfill `code` on legacy groups if missing
    const resolvedCode =
      matchedGroup.code || `SYNC-${String(matchedGroup.id).slice(0, 6).toUpperCase()}`

    const { count: memberCount } = await (supabase.from('group_members') as any)
      .select('id', { count: 'exact', head: true })
      .eq('group_id', matchedGroup.id)

    return NextResponse.json({
      success: true,
      alreadyMember: Boolean(existingMember && existingMember.length > 0),
      group: {
        id: matchedGroup.id,
        name: matchedGroup.name,
        category: matchedGroup.category,
        church: matchedGroup.church || 'Local Assembly',
        code: resolvedCode,
        guidelines: matchedGroup.guidelines || undefined,
        memberCount: memberCount || 1,
        isLive: false,
        activeTimeToday: '0m',
      },
    })
  } catch (err: any) {
    console.error('API /api/group/join fatal error:', err)
    return NextResponse.json(
      { error: err?.message || 'An unexpected error occurred while joining group.' },
      { status: 500 }
    )
  }
}
