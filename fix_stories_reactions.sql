-- ============================================================
-- GUIGUI — إصلاح مشكلتَي: جدول stories غير موجود
-- وعدم وجود علاقة بين posts و reactions في schema cache
-- شغّل هذا الملف في Supabase → SQL Editor (آمن للتشغيل عدة مرات)
-- ملاحظة: هذا الملف مستقل ولا يعدّل أي ملف من مشروعك الأصلي.
-- ============================================================

-- تأكيد وجود جدول المنشورات (شرط أساسي لعلاقة reactions.post_id)
DO $chk$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema='public' AND table_name='posts'
  ) THEN
    RAISE EXCEPTION 'الجدول public.posts غير موجود. شغّل أولاً supabase_setup.sql ثم أعد هذا الملف.';
  END IF;
END $chk$;

-- -------- الأدوار (لازمة لسياسات الأدمن) --------
DO $$ BEGIN
  CREATE TYPE public.app_role AS ENUM ('admin','moderator','user');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  role public.app_role NOT NULL,
  UNIQUE (user_id, role)
);
GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL    ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "users read own roles" ON public.user_roles;
CREATE POLICY "users read own roles" ON public.user_roles
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $fn$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role);
$fn$;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO anon, authenticated, service_role;

-- -------- عمود الفيديو --------
ALTER TABLE public.posts ADD COLUMN IF NOT EXISTS video_url text;

-- -------- جدول التفاعلات (يحل خطأ العلاقة posts ↔ reactions) --------
DO $$ BEGIN
  CREATE TYPE public.reaction_type AS ENUM ('like','love','haha','sad');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.reactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  type public.reaction_type NOT NULL DEFAULT 'like',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (post_id, user_id)
);

-- في حال كان الجدول موجودًا بدون FK إلى posts، أضِف القيد الآن
DO $fk$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE table_schema='public' AND table_name='reactions'
      AND constraint_type='FOREIGN KEY' AND constraint_name='reactions_post_id_fkey'
  ) THEN
    ALTER TABLE public.reactions
      ADD CONSTRAINT reactions_post_id_fkey
      FOREIGN KEY (post_id) REFERENCES public.posts(id) ON DELETE CASCADE;
  END IF;
END $fk$;

CREATE INDEX IF NOT EXISTS reactions_post_idx ON public.reactions(post_id);
CREATE INDEX IF NOT EXISTS reactions_user_idx ON public.reactions(user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.reactions TO authenticated;
GRANT SELECT ON public.reactions TO anon;
GRANT ALL    ON public.reactions TO service_role;
ALTER TABLE public.reactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "reactions read all"   ON public.reactions;
DROP POLICY IF EXISTS "reactions insert own" ON public.reactions;
DROP POLICY IF EXISTS "reactions update own" ON public.reactions;
DROP POLICY IF EXISTS "reactions delete own" ON public.reactions;
CREATE POLICY "reactions read all"   ON public.reactions FOR SELECT USING (true);
CREATE POLICY "reactions insert own" ON public.reactions FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "reactions update own" ON public.reactions FOR UPDATE TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "reactions delete own" ON public.reactions FOR DELETE TO authenticated
  USING (auth.uid() = user_id OR public.has_role(auth.uid(),'admin'));

-- -------- جدول الستوري (يحل خطأ Could not find table public.stories) --------
CREATE TABLE IF NOT EXISTS public.stories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  media_url text NOT NULL,
  kind text NOT NULL DEFAULT 'image',
  caption text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stories_created_idx ON public.stories(created_at DESC);
CREATE INDEX IF NOT EXISTS stories_user_idx    ON public.stories(user_id);

GRANT SELECT, INSERT, DELETE ON public.stories TO authenticated;
GRANT SELECT ON public.stories TO anon;
GRANT ALL    ON public.stories TO service_role;
ALTER TABLE public.stories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "stories read fresh" ON public.stories;
DROP POLICY IF EXISTS "stories insert own" ON public.stories;
DROP POLICY IF EXISTS "stories delete own" ON public.stories;
CREATE POLICY "stories read fresh" ON public.stories
  FOR SELECT USING (created_at > (now() - interval '24 hours'));
CREATE POLICY "stories insert own" ON public.stories
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "stories delete own" ON public.stories
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id OR public.has_role(auth.uid(),'admin'));

CREATE OR REPLACE FUNCTION public.cleanup_expired_stories() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $fn$
  DELETE FROM public.stories WHERE created_at < (now() - interval '24 hours');
$fn$;
GRANT EXECUTE ON FUNCTION public.cleanup_expired_stories() TO authenticated;

-- -------- Storage buckets للصور/الفيديو والستوري --------
INSERT INTO storage.buckets (id, name, public) VALUES ('post-videos','post-videos', true)
ON CONFLICT (id) DO UPDATE SET public = EXCLUDED.public;
INSERT INTO storage.buckets (id, name, public) VALUES ('post-images','post-images', true)
ON CONFLICT (id) DO UPDATE SET public = EXCLUDED.public;
INSERT INTO storage.buckets (id, name, public) VALUES ('stories','stories', true)
ON CONFLICT (id) DO UPDATE SET public = EXCLUDED.public;

DROP POLICY IF EXISTS "media read public" ON storage.objects;
DROP POLICY IF EXISTS "media upload auth" ON storage.objects;
DROP POLICY IF EXISTS "media delete own"  ON storage.objects;
CREATE POLICY "media read public" ON storage.objects
  FOR SELECT USING (bucket_id IN ('post-videos','post-images','stories'));
CREATE POLICY "media upload auth" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id IN ('post-videos','post-images','stories'));
CREATE POLICY "media delete own" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id IN ('post-videos','post-images','stories') AND owner = auth.uid());

-- -------- إعادة تحميل كاش الـ schema (مهم جدًا لحل خطأ العلاقة) --------
NOTIFY pgrst, 'reload schema';
