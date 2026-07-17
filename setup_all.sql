-- ============================================================
-- GUIGUI v4 — إصلاح نهائي لمشكلتَي:
-- 1) Could not find the table 'public.stories' in the schema cache
-- 2) Could not find a relationship between 'posts' and 'reactions' in the schema cache
--
-- شغّل الملف كاملًا مرة واحدة من لوحة قاعدة البيانات → SQL Editor.
-- آمن للتشغيل أكثر من مرة.
-- بعد التنفيذ: انتظر 30-60 ثانية ثم أعد فتح التطبيق.
-- ============================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

-- ============ أدوار آمنة منفصلة ============
DO $$ BEGIN
  CREATE TYPE public.app_role AS ENUM ('admin', 'moderator', 'user');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  created_at timestamptz DEFAULT now(),
  UNIQUE (user_id, role)
);
GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role = _role
  )
$$;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO anon, authenticated, service_role;

DROP POLICY IF EXISTS p_roles_select_self ON public.user_roles;
CREATE POLICY p_roles_select_self ON public.user_roles
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS p_roles_admin_all ON public.user_roles;
CREATE POLICY p_roles_admin_all ON public.user_roles
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- ============ التأكد من جدول المنشورات والأعمدة المطلوبة ============
CREATE TABLE IF NOT EXISTS public.posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  content text DEFAULT '',
  image_url text,
  shared_from uuid REFERENCES public.posts(id) ON DELETE SET NULL,
  is_hidden boolean DEFAULT false,
  created_at timestamptz DEFAULT now()
);
ALTER TABLE public.posts ADD COLUMN IF NOT EXISTS video_url text;
CREATE INDEX IF NOT EXISTS posts_created_idx ON public.posts(created_at DESC);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.posts TO authenticated;
GRANT SELECT ON public.posts TO anon;
GRANT ALL ON public.posts TO service_role;
ALTER TABLE public.posts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_posts_select ON public.posts;
CREATE POLICY p_posts_select ON public.posts FOR SELECT USING (true);
DROP POLICY IF EXISTS p_posts_insert ON public.posts;
CREATE POLICY p_posts_insert ON public.posts FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS p_posts_update ON public.posts;
CREATE POLICY p_posts_update ON public.posts FOR UPDATE TO authenticated
  USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'))
  WITH CHECK (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'));
DROP POLICY IF EXISTS p_posts_delete ON public.posts;
CREATE POLICY p_posts_delete ON public.posts FOR DELETE TO authenticated
  USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'));

-- ============ التعليقات/الإعجابات fallback للتوافق ============
CREATE TABLE IF NOT EXISTS public.likes (
  post_id uuid NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz DEFAULT now(),
  PRIMARY KEY (post_id, user_id)
);
GRANT SELECT, INSERT, DELETE ON public.likes TO authenticated;
GRANT SELECT ON public.likes TO anon;
GRANT ALL ON public.likes TO service_role;
ALTER TABLE public.likes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_likes_select ON public.likes;
CREATE POLICY p_likes_select ON public.likes FOR SELECT USING (true);
DROP POLICY IF EXISTS p_likes_insert ON public.likes;
CREATE POLICY p_likes_insert ON public.likes FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS p_likes_delete ON public.likes;
CREATE POLICY p_likes_delete ON public.likes FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  content text NOT NULL,
  is_hidden boolean DEFAULT false,
  created_at timestamptz DEFAULT now()
);
CREATE INDEX IF NOT EXISTS comments_post_idx ON public.comments(post_id, created_at);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.comments TO authenticated;
GRANT SELECT ON public.comments TO anon;
GRANT ALL ON public.comments TO service_role;
ALTER TABLE public.comments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_comments_select ON public.comments;
CREATE POLICY p_comments_select ON public.comments FOR SELECT USING (true);
DROP POLICY IF EXISTS p_comments_insert ON public.comments;
CREATE POLICY p_comments_insert ON public.comments FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS p_comments_update ON public.comments;
CREATE POLICY p_comments_update ON public.comments FOR UPDATE TO authenticated
  USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'))
  WITH CHECK (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'));
DROP POLICY IF EXISTS p_comments_delete ON public.comments;
CREATE POLICY p_comments_delete ON public.comments FOR DELETE TO authenticated
  USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'));

-- ============ جدول الرياكتات + علاقة posts ↔ reactions ============
DO $$ BEGIN
  CREATE TYPE public.reaction_type AS ENUM ('like', 'love', 'haha', 'sad');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.reactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid REFERENCES public.posts(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  type public.reaction_type NOT NULL DEFAULT 'like',
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.reactions ADD COLUMN IF NOT EXISTS id uuid DEFAULT gen_random_uuid();
ALTER TABLE public.reactions ADD COLUMN IF NOT EXISTS post_id uuid;
ALTER TABLE public.reactions ADD COLUMN IF NOT EXISTS user_id uuid;
ALTER TABLE public.reactions ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.reactions ADD COLUMN IF NOT EXISTS type public.reaction_type NOT NULL DEFAULT 'like';

DELETE FROM public.reactions r
WHERE r.post_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public.posts p WHERE p.id = r.post_id);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.reactions'::regclass
      AND contype = 'f'
      AND confrelid = 'public.posts'::regclass
  ) THEN
    ALTER TABLE public.reactions
      ADD CONSTRAINT reactions_post_id_fkey
      FOREIGN KEY (post_id) REFERENCES public.posts(id) ON DELETE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.reactions'::regclass
      AND contype = 'f'
      AND confrelid = 'auth.users'::regclass
  ) THEN
    ALTER TABLE public.reactions
      ADD CONSTRAINT reactions_user_id_fkey
      FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS reactions_post_user_unique ON public.reactions(post_id, user_id);
CREATE INDEX IF NOT EXISTS reactions_post_idx ON public.reactions(post_id);
CREATE INDEX IF NOT EXISTS reactions_user_idx ON public.reactions(user_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.reactions TO authenticated;
GRANT SELECT ON public.reactions TO anon;
GRANT ALL ON public.reactions TO service_role;
ALTER TABLE public.reactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS reactions_read_all ON public.reactions;
DROP POLICY IF EXISTS reactions_insert_own ON public.reactions;
DROP POLICY IF EXISTS reactions_update_own ON public.reactions;
DROP POLICY IF EXISTS reactions_delete_own ON public.reactions;
DROP POLICY IF EXISTS "reactions read all" ON public.reactions;
DROP POLICY IF EXISTS "reactions insert own" ON public.reactions;
DROP POLICY IF EXISTS "reactions update own" ON public.reactions;
DROP POLICY IF EXISTS "reactions delete own" ON public.reactions;
CREATE POLICY reactions_read_all ON public.reactions FOR SELECT USING (true);
CREATE POLICY reactions_insert_own ON public.reactions FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY reactions_update_own ON public.reactions FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
CREATE POLICY reactions_delete_own ON public.reactions FOR DELETE TO authenticated
  USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'));

-- ============ جدول الستوري ============
CREATE TABLE IF NOT EXISTS public.stories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  media_url text NOT NULL,
  kind text NOT NULL DEFAULT 'image',
  caption text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stories_created_idx ON public.stories(created_at DESC);
CREATE INDEX IF NOT EXISTS stories_user_idx ON public.stories(user_id);
GRANT SELECT, INSERT, DELETE ON public.stories TO authenticated;
GRANT SELECT ON public.stories TO anon;
GRANT ALL ON public.stories TO service_role;
ALTER TABLE public.stories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS stories_read_fresh ON public.stories;
DROP POLICY IF EXISTS stories_insert_own ON public.stories;
DROP POLICY IF EXISTS stories_delete_own ON public.stories;
DROP POLICY IF EXISTS "stories read fresh" ON public.stories;
DROP POLICY IF EXISTS "stories insert own" ON public.stories;
DROP POLICY IF EXISTS "stories delete own" ON public.stories;
CREATE POLICY stories_read_fresh ON public.stories
  FOR SELECT USING (created_at > (now() - interval '24 hours'));
CREATE POLICY stories_insert_own ON public.stories
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY stories_delete_own ON public.stories
  FOR DELETE TO authenticated USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'));

CREATE OR REPLACE FUNCTION public.cleanup_expired_stories()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  DELETE FROM public.stories WHERE created_at < (now() - interval '24 hours');
$$;
GRANT EXECUTE ON FUNCTION public.cleanup_expired_stories() TO authenticated, service_role;

-- ============ Storage ============
INSERT INTO storage.buckets (id, name, public) VALUES ('post-images', 'post-images', true)
ON CONFLICT (id) DO UPDATE SET public = true;
INSERT INTO storage.buckets (id, name, public) VALUES ('post-videos', 'post-videos', true)
ON CONFLICT (id) DO UPDATE SET public = true;
INSERT INTO storage.buckets (id, name, public) VALUES ('avatars', 'avatars', true)
ON CONFLICT (id) DO UPDATE SET public = true;
INSERT INTO storage.buckets (id, name, public) VALUES ('stories', 'stories', true)
ON CONFLICT (id) DO UPDATE SET public = true;

DROP POLICY IF EXISTS media_read_public_v4 ON storage.objects;
DROP POLICY IF EXISTS media_upload_auth_v4 ON storage.objects;
DROP POLICY IF EXISTS media_delete_own_v4 ON storage.objects;
CREATE POLICY media_read_public_v4 ON storage.objects
  FOR SELECT USING (bucket_id IN ('post-images', 'post-videos', 'avatars', 'stories'));
CREATE POLICY media_upload_auth_v4 ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id IN ('post-images', 'post-videos', 'avatars', 'stories'));
CREATE POLICY media_delete_own_v4 ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id IN ('post-images', 'post-videos', 'avatars', 'stories') AND owner = auth.uid());

-- ============ Realtime + schema cache reload ============
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='posts') THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.posts;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='reactions') THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.reactions;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='stories') THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.stories;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='comments') THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.comments;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='likes') THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.likes;
    END IF;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';

-- تم الإصلاح ✅
