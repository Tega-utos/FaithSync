-- ==============================================================================
-- Migration: Unify Buddy Messages Schema, RLS, Nudges & Supabase Realtime
-- File: supabase/migrations/20261210000001_unify_buddy_messages_and_realtime.sql
-- Safe to run multiple times (idempotent) in the Supabase SQL Editor.
-- ==============================================================================

-- 1. Ensure buddy_chats exists with expected columns
CREATE TABLE IF NOT EXISTS public.buddy_chats (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  buddy_connection_id UUID NOT NULL UNIQUE REFERENCES public.buddies(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.buddy_chats ADD COLUMN IF NOT EXISTS last_message_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now());
ALTER TABLE public.buddy_chats ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now());
CREATE INDEX IF NOT EXISTS idx_buddy_chats_connection ON public.buddy_chats(buddy_connection_id);

-- 2. Ensure messages has recipient_id, meta, and nullable/synced chat_id
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS recipient_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS meta JSONB DEFAULT '{}'::jsonb;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS chat_id UUID;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ;

-- Make chat_id nullable so legacy or transitional inserts never fail on NOT NULL
ALTER TABLE public.messages ALTER COLUMN chat_id DROP NOT NULL;

-- Backfill recipient_id for any legacy rows that only have chat_id
UPDATE public.messages m
SET recipient_id = CASE
  WHEN b.user_id = m.sender_id THEN b.buddy_id
  ELSE b.user_id
END
FROM public.buddy_chats c
JOIN public.buddies b ON b.id = c.buddy_connection_id
WHERE m.chat_id = c.id
  AND m.recipient_id IS NULL;

-- Backfill chat_id for any rows that have sender_id + recipient_id and an existing buddy_chats row
UPDATE public.messages m
SET chat_id = c.id
FROM public.buddies b
JOIN public.buddy_chats c ON c.buddy_connection_id = b.id
WHERE m.chat_id IS NULL
  AND (
    (b.user_id = m.sender_id AND b.buddy_id = m.recipient_id)
    OR (b.user_id = m.recipient_id AND b.buddy_id = m.sender_id)
  );

-- 3. Widen message_type CHECK constraint cleanly (drops any legacy auto-named constraint)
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
      AND t.relname = 'messages'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%message_type%'
  LOOP
    EXECUTE format('ALTER TABLE public.messages DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE public.messages
  ADD CONSTRAINT messages_message_type_check
  CHECK (message_type IN ('text', 'nudge', 'clockin_invite', 'verse_share', 'scripture', 'image', 'system'));

-- 4. Keep buddy_chats.last_message_at trigger null-safe when chat_id is null
CREATE OR REPLACE FUNCTION public.handle_new_message()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.chat_id IS NOT NULL THEN
    UPDATE public.buddy_chats
    SET last_message_at = NEW.created_at,
        updated_at = NEW.created_at
    WHERE id = NEW.chat_id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 5. Indexes for fast pair and chat lookups
CREATE INDEX IF NOT EXISTS idx_messages_pair ON public.messages(sender_id, recipient_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_messages_chat_created ON public.messages(chat_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_messages_recipient ON public.messages(recipient_id);
CREATE INDEX IF NOT EXISTS idx_messages_sender ON public.messages(sender_id);

-- 6. Clean Participant-Only RLS Policies on public.messages
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Chat participants can view messages" ON public.messages;
DROP POLICY IF EXISTS "Chat participants can send messages" ON public.messages;
DROP POLICY IF EXISTS "Chat participants can update read receipts" ON public.messages;
DROP POLICY IF EXISTS "messages_select_all" ON public.messages;
DROP POLICY IF EXISTS "messages_insert_auth" ON public.messages;
DROP POLICY IF EXISTS "messages_participants_select" ON public.messages;
DROP POLICY IF EXISTS "messages_participants_insert" ON public.messages;
DROP POLICY IF EXISTS "messages_participants_update" ON public.messages;
DROP POLICY IF EXISTS "messages_sender_delete" ON public.messages;

CREATE POLICY "messages_participants_select"
  ON public.messages FOR SELECT
  TO authenticated
  USING (sender_id = auth.uid() OR recipient_id = auth.uid());

CREATE POLICY "messages_participants_insert"
  ON public.messages FOR INSERT
  TO authenticated
  WITH CHECK (
    sender_id = auth.uid()
    AND recipient_id IS NOT NULL
    AND recipient_id <> auth.uid()
  );

CREATE POLICY "messages_participants_update"
  ON public.messages FOR UPDATE
  TO authenticated
  USING (sender_id = auth.uid() OR recipient_id = auth.uid())
  WITH CHECK (sender_id = auth.uid() OR recipient_id = auth.uid());

CREATE POLICY "messages_sender_delete"
  ON public.messages FOR DELETE
  TO authenticated
  USING (sender_id = auth.uid());

-- Ensure buddy_chats RLS allows participants to view & create their buddy_chats row
ALTER TABLE public.buddy_chats ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "buddy_chats_select_all" ON public.buddy_chats;
DROP POLICY IF EXISTS "buddy_chats_insert_auth" ON public.buddy_chats;
DROP POLICY IF EXISTS "buddy_chats_participants_select" ON public.buddy_chats;
DROP POLICY IF EXISTS "buddy_chats_participants_insert" ON public.buddy_chats;

CREATE POLICY "buddy_chats_participants_select"
  ON public.buddy_chats FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.buddies b
      WHERE b.id = buddy_chats.buddy_connection_id
        AND (b.user_id = auth.uid() OR b.buddy_id = auth.uid())
    )
  );

CREATE POLICY "buddy_chats_participants_insert"
  ON public.buddy_chats FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.buddies b
      WHERE b.id = buddy_chats.buddy_connection_id
        AND (b.user_id = auth.uid() OR b.buddy_id = auth.uid())
        AND b.status = 'accepted'
    )
  );

-- 7. Enable public.messages in Supabase Realtime publication
ALTER TABLE public.messages REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
  END IF;
END $$;

-- 8. Reload PostgREST schema cache
NOTIFY pgrst, 'reload schema';
