# GUIGUI — نسخة مُحدَّثة (Google Login + Admin Panel مستقلة)

## الإضافات الجديدة فى هذه النسخة

1. **الدخول بواسطة Google (Gmail)** — زر جديد فى `login.html`.
2. **بدون كود تحقق فى التسجيل** — بعد إنشاء الحساب يتم تسجيل الدخول تلقائيًا.
   > يشترط تعطيل تأكيد البريد من Supabase مرّة واحدة: Authentication → Providers → Email → **Confirm email = OFF**
3. **لوحة أدمن مستقلة** — يتم الدخول إليها من رابط صغير فى **فوتر** كل صفحة (النقطة الصغيرة `·`)، أو مباشرة عبر `admin-login.html`.
   - **اسم المستخدم:** `admin`
   - **كلمة المرور:** `guigui-admin-2026` (يمكنك تغييرها داخل ملف `admin-login.html`)
   - بعد الدخول تتحكم فى: البلاغات، المنشورات، المستخدمين، إرسال إشعار جماعى.

## إعداد Google OAuth فى Supabase

1. افتح Supabase → **Authentication → Providers → Google → Enable**.
2. من Google Cloud Console أنشئ OAuth Client (Web application).
3. أضف Redirect URI الظاهر فى Supabase (شكله: `https://<project>.supabase.co/auth/v1/callback`).
4. الصق Client ID و Client Secret فى Supabase واحفظ.
5. تأكد أن Site URL و Redirect URLs فى Supabase تسمح بدومين موقعك (أو `http://127.0.0.1:5500` أثناء التجربة).

## تعطيل تأكيد البريد (لتفعيل «بدون كود تحقق»)

Supabase → **Authentication → Providers → Email → Confirm email = OFF**.

## الملفات الجديدة/المُعدَّلة

| ملف | الحالة | الوظيفة |
|---|---|---|
| `login.html` | مُعدّل | زر Google |
| `auth.js` | مُعدّل | Google + تسجيل دخول تلقائى بعد التسجيل |
| `admin-login.html` | **جديد** | صفحة دخول الأدمن باسم مستخدم/كلمة سر |
| `admin.html` | مُعدّل | يدعم وضع الأدمن المستقل (bypass) |
| `index.html` / `chat.html` / `groups.html` / `profile.html` | مُعدّل | إضافة فوتر يحوى رابطًا خفيًا للأدمن |

باقى الملفات (`supabase_setup.sql`, `supabase-client.js`, `feed.js`, `chat.js`, `groups.js`, `profile.js`, `common.js`, `admin.js`, `style.css`) **بدون تغيير**.

## طريقة التشغيل

افتح `login.html` عبر Live Server (يُفضّل عدم استخدام `file://` مع Google OAuth). سجّل حسابًا أو ادخل بجوجل، ثم استمتع بالمنشورات والدردشة والمجموعات والتعليقات والتفاعلات.

للدخول للوحة الأدمن: انزل لأسفل أى صفحة → اضغط النقطة `·` فى الفوتر → أدخل `admin` وكلمة المرور.
