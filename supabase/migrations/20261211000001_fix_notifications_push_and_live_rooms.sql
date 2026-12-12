-- ==============================================================================
-- Migration: Fix Buddy/Group Notifications, Cross-User Push Delivery & Live Rooms
-- File: supabase/migrations/20261211000001_fix_notifications_push_and_live_rooms.sql
-- Safe to run multiple times (idempotent) in the Supabase SQL Editor.
-- ==============================================================================

-- 1. Widen public.notifications.type CHECK constraint so buddy/group/clock-in alerts never fail
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'notifications'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%type%'
  LOOP
    EXECUTE format('ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_type_check
  CHECK (
    type IN (
      'nudge',
      'buddy_request',
      'buddy_accepted',
      'buddy_message',
      'buddy_clockin_started',
      'buddy_scheduled_clockin',
      'buddy_clockin_completed',
      'group_invite',
      'group_message',
      'group_clockin_started',
      'group_clockin_completed',
      'streak_milestone',
      'streak_at_risk',
      'digest_ready',
      'daily_reminder',
      'timer_invite',
      'clockin_invite',
      'wave',
      'intercession_connected',
      'intercession_completed',
      'prayer_request',
      'square_comment',
      'system'
    )
  );

-- 2. Clean RLS on public.notifications: any authenticated user can send alerts to a partner/group,
--    while only the recipient can view/update/delete their own notifications
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own notifications" ON public.notifications;
DROP POLICY IF EXISTS "Users can update own notifications" ON public.notifications;
DROP POLICY IF EXISTS "Users can insert notifications" ON public.notifications;
DROP POLICY IF EXISTS "Authenticated users can insert notifications" ON public.notifications;
DROP POLICY IF EXISTS "notifications_select_own" ON public.notifications;
DROP POLICY IF EXISTS "notifications_insert_auth" ON public.notifications;
DROP POLICY IF EXISTS "notifications_update_own" ON public.notifications;
DROP POLICY IF EXISTS "notifications_delete_own" ON public.notifications;

CREATE POLICY "notifications_select_own"
  ON public.notifications FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY "notifications_insert_auth"
  ON public.notifications FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() IS NOT NULL);

CREATE POLICY "notifications_update_own"
  ON public.notifications FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "notifications_delete_own"
  ON public.notifications FOR DELETE
  TO authenticated
  USING (user_id = auth.uid());

-- 3. Ensure push_subscriptions table exists with both auth_key and auth, plus SECURITY DEFINER RPC
--    so server routes can deliver Web Push to recipients without relaxing table RLS
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth_key TEXT,
  auth TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT uq_user_endpoint UNIQUE (user_id, endpoint)
);

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "users manage their own subscriptions" ON public.push_subscriptions;
CREATE POLICY "users manage their own subscriptions"
  ON public.push_subscriptions FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

ALTER TABLE public.push_subscriptions ADD COLUMN IF NOT EXISTS auth_key TEXT;
ALTER TABLE public.push_subscriptions ADD COLUMN IF NOT EXISTS auth TEXT;

UPDATE public.push_subscriptions
SET auth_key = COALESCE(auth_key, auth),
    auth = COALESCE(auth, auth_key)
WHERE auth_key IS NULL OR auth IS NULL;

CREATE OR REPLACE FUNCTION public.get_push_subscriptions_for_users(target_ids UUID[])
RETURNS TABLE (
  id UUID,
  user_id UUID,
  endpoint TEXT,
  p256dh TEXT,
  auth_key TEXT
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    ps.id,
    ps.user_id,
    ps.endpoint,
    ps.p256dh,
    COALESCE(ps.auth_key, ps.auth) AS auth_key
  FROM public.push_subscriptions ps
  WHERE ps.user_id = ANY(target_ids);
$$;

REVOKE ALL ON FUNCTION public.get_push_subscriptions_for_users(UUID[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_push_subscriptions_for_users(UUID[]) TO authenticated;

-- 4. Widen group_messages message_type & allow participants to update invite meta (endedAt)
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'group_messages'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%message_type%'
  LOOP
    EXECUTE format('ALTER TABLE public.group_messages DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE public.group_messages
  ADD CONSTRAINT group_messages_message_type_check
  CHECK (message_type IN ('text', 'nudge', 'clockin_invite', 'verse_share', 'scripture', 'image', 'system'));

DROP POLICY IF EXISTS "group_messages_update_auth" ON public.group_messages;
CREATE POLICY "group_messages_update_auth"
  ON public.group_messages FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.group_members gm
      WHERE gm.group_id = group_messages.group_id
        AND gm.user_id = auth.uid()
    )
  );

-- 5. Ensure live_rooms table exists & allows authenticated participants to start/sync/end rooms cleanly
CREATE TABLE IF NOT EXISTS public.live_rooms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id TEXT NOT NULL UNIQUE,
  group_id UUID REFERENCES public.groups(id) ON DELETE CASCADE,
  host_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  discipline TEXT NOT NULL CHECK (discipline IN ('prayer', 'study')),
  target_mins INTEGER NOT NULL DEFAULT 30,
  focus_text TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  started_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  ended_at TIMESTAMPTZ
);

ALTER TABLE public.live_rooms ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Live rooms viewable by authenticated users" ON public.live_rooms;
DROP POLICY IF EXISTS "Authenticated users can create live rooms" ON public.live_rooms;
DROP POLICY IF EXISTS "Hosts can update live rooms" ON public.live_rooms;
DROP POLICY IF EXISTS "live_rooms_select_auth" ON public.live_rooms;
DROP POLICY IF EXISTS "live_rooms_insert_auth" ON public.live_rooms;
DROP POLICY IF EXISTS "live_rooms_update_auth" ON public.live_rooms;

CREATE POLICY "live_rooms_select_auth"
  ON public.live_rooms FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "live_rooms_insert_auth"
  ON public.live_rooms FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() IS NOT NULL);

CREATE POLICY "live_rooms_update_auth"
  ON public.live_rooms FOR UPDATE
  TO authenticated
  USING (auth.uid() IS NOT NULL);

-- 0. Ensure buddies has connection_type column (safe on older schemas)
ALTER TABLE public.buddies ADD COLUMN IF NOT EXISTS connection_type TEXT DEFAULT 'sync_code';

-- 6. Enable public.group_messages in Supabase Realtime publication for live group invites & chat
ALTER TABLE public.group_messages REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'group_messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.group_messages;
  END IF;
END $$;

-- 7. Reload PostgREST schema cache
NOTIFY pgrst, 'reload schema';
