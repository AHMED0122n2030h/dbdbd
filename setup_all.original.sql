-- ============================================================
-- GUIGUI — سكربت التثبيت الكامل (SQL موحّد)
-- شغّل هذا الملف مرة واحدة في Supabase → SQL Editor
-- يشمل: has_role + الجداول + الفيديوهات + 4 رياكتات + الستوري
-- ============================================================

-- -------- الأدوار (app_role + user_roles + has_role) --------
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

-- -------- عمود الفيديو في المنشورات --------
ALTER TABLE public.posts ADD COLUMN IF NOT EXISTS video_url text;

-- -------- جدول التفاعلات (4 أنواع) --------
DO $$ BEGIN
  CREATE TYPE public.reaction_type AS ENUM ('like','love','haha','sad');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.reactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid REFERENCES public.posts(id) ON DELETE CASCADE NOT NULL,
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  type public.reaction_type NOT NULL DEFAULT 'like',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (post_id, user_id)
);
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
CREATE POLICY "reactions delete own" ON public.reactions FOR DELETE TO authenticated USING (auth.uid() = user_id OR public.has_role(auth.uid(),'admin'));

-- -------- جدول الستوري (تنتهي بعد 24 ساعة عبر الاستعلام) --------
CREATE TABLE IF NOT EXISTS public.stories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  media_url text NOT NULL,
  kind text NOT NULL DEFAULT 'image', -- image | video
  caption text,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, DELETE ON public.stories TO authenticated;
GRANT SELECT ON public.stories TO anon;
GRANT ALL    ON public.stories TO service_role;
ALTER TABLE public.stories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "stories read fresh"  ON public.stories;
DROP POLICY IF EXISTS "stories insert own"  ON public.stories;
DROP POLICY IF EXISTS "stories delete own"  ON public.stories;
CREATE POLICY "stories read fresh" ON public.stories
  FOR SELECT USING (created_at > (now() - interval '24 hours'));
CREATE POLICY "stories insert own" ON public.stories
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "stories delete own" ON public.stories
  FOR DELETE TO authenticated USING (auth.uid() = user_id OR public.has_role(auth.uid(),'admin'));

-- تنظيف تلقائي للستوري القديمة (اختياري — يعمل عند الاستعلام)
CREATE OR REPLACE FUNCTION public.cleanup_expired_stories() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $fn$
  DELETE FROM public.stories WHERE created_at < (now() - interval '24 hours');
$fn$;
GRANT EXECUTE ON FUNCTION public.cleanup_expired_stories() TO authenticated;

-- -------- Storage buckets --------
INSERT INTO storage.buckets (id, name, public)
VALUES ('post-videos','post-videos', true)
ON CONFLICT (id) DO UPDATE SET public = EXCLUDED.public;

INSERT INTO storage.buckets (id, name, public)
VALUES ('post-images','post-images', true)
ON CONFLICT (id) DO UPDATE SET public = EXCLUDED.public;

-- سياسات التخزين للفيديو
DROP POLICY IF EXISTS "videos read public"   ON storage.objects;
DROP POLICY IF EXISTS "videos upload own"    ON storage.objects;
DROP POLICY IF EXISTS "videos delete own"    ON storage.objects;
CREATE POLICY "videos read public" ON storage.objects
  FOR SELECT USING (bucket_id IN ('post-videos','post-images'));
CREATE POLICY "videos upload own" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id IN ('post-videos','post-images'));
CREATE POLICY "videos delete own" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id IN ('post-videos','post-images') AND owner = auth.uid());

-- تحديث كاش الـ schema
NOTIFY pgrst, 'reload schema';

-- ============================================================
-- بعد التشغيل: امنح نفسك صلاحية أدمن (استبدل البريد):
--   INSERT INTO public.user_roles (user_id, role)
--   SELECT id, 'admin'::public.app_role FROM auth.users WHERE email = 'you@example.com'
--   ON CONFLICT DO NOTHING;
-- ============================================================
