-- Migration: FaithSync Bible & Study Sanctuary
-- Optional dedicated tables for highlights, bookmarks, and personal study notes
-- (App also syncs cleanly via profiles.preferences.bible_study for zero-downtime compatibility)

CREATE TABLE IF NOT EXISTS public.bible_highlights (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  book TEXT NOT NULL,
  chapter INTEGER NOT NULL,
  verse INTEGER NOT NULL,
  verse_text TEXT,
  color TEXT NOT NULL DEFAULT 'gold' CHECK (color IN ('gold', 'sage', 'amber', 'rose')),
  version TEXT DEFAULT 'web',
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE(user_id, book, chapter, verse)
);

CREATE TABLE IF NOT EXISTS public.bible_bookmarks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  book TEXT NOT NULL,
  chapter INTEGER NOT NULL,
  verse INTEGER,
  verse_text TEXT,
  label TEXT,
  version TEXT DEFAULT 'web',
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE TABLE IF NOT EXISTS public.bible_study_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  book TEXT NOT NULL,
  chapter INTEGER NOT NULL,
  verse INTEGER,
  reference TEXT NOT NULL,
  verse_text TEXT,
  content TEXT NOT NULL,
  is_session_reflection BOOLEAN NOT NULL DEFAULT FALSE,
  session_minutes INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_bible_highlights_user ON public.bible_highlights(user_id, book, chapter);
CREATE INDEX IF NOT EXISTS idx_bible_bookmarks_user ON public.bible_bookmarks(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bible_study_notes_user ON public.bible_study_notes(user_id, created_at DESC);

ALTER TABLE public.bible_highlights ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bible_bookmarks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bible_study_notes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own bible highlights" ON public.bible_highlights;
CREATE POLICY "Users manage own bible highlights"
  ON public.bible_highlights FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users manage own bible bookmarks" ON public.bible_bookmarks;
CREATE POLICY "Users manage own bible bookmarks"
  ON public.bible_bookmarks FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users manage own bible study notes" ON public.bible_study_notes;
CREATE POLICY "Users manage own bible study notes"
  ON public.bible_study_notes FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
