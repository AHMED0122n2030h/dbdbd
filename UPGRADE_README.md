# GUIGUI — دليل التشغيل الكامل

## المزايا في هذه الحزمة
- ✅ **رفع الفيديوهات** (حتى 100MB) من صفحة الرئيسية
- ✅ **4 رياكتات** مثل فيسبوك: 👍 ❤️ 😂 😢
- ✅ **الستوري** (صورة أو فيديو) تختفي تلقائيًا بعد 24 ساعة
- ✅ **لوحة أدمن** مع تحكم كامل بالمنشورات/الأعضاء/التعليقات/المجموعات/البلاغات
- ✅ **لون المنصة**: أزرق + أبيض + كتابة سوداء

## خطوات التشغيل (مرة واحدة)

### 1) شغّل السكربت الموحّد في Supabase
افتح **Supabase → SQL Editor** ثم شغّل الملف:
```
setup_all.sql
```
هذا يعالج كل الأخطاء السابقة:
- `permission denied for function has_role` ← يعيد إنشاء الدالة مع الصلاحيات
- `Could not find the table 'public.stories'` ← ينشئ جدول الستوري
- ينشئ جدول `reactions` وعمود `video_url` في `posts`
- ينشئ buckets: `post-images` و `post-videos` (عامة)

> لو أول مرة تنشئ المشروع، شغّل أولًا `supabase_setup.sql` ثم `setup_all.sql`.

### 2) امنح نفسك صلاحية أدمن
داخل SQL Editor:
```sql
INSERT INTO public.user_roles (user_id, role)
SELECT id, 'admin' FROM auth.users WHERE email = 'YOUR_EMAIL@example.com'
ON CONFLICT DO NOTHING;
```

### 3) افتح التطبيق
- `index.html` = الصفحة الرئيسية (ستوري + منشورات + فيديو + رياكتات).
- `admin-login.html` = دخول لوحة الأدمن (بحساب Supabase يملك صلاحية `admin`).

## ملاحظة حول رسالة «أنت في وضع العرض فقط»
هذه ليست خطأ — لوحة الأدمن **تتطلب دخولك بحساب أدمن**. للحذف/التعديل/الحظر:
1. سجّل الخروج.
2. ادخل عبر `admin-login.html` بحساب أضفت له صلاحية `admin` في الخطوة 2 أعلاه.

## بنية الملفات المهمة
- `index.html` + `feed_v2.js` + `stories.js` → الواجهة الجديدة
- `style.css` → ثيم أزرق/أبيض/أسود
- `setup_all.sql` → سكربت واحد يجهّز كل شيء

