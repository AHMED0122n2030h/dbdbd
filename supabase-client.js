// supabase-client.js — اتصال Supabase + دوال مساعدة بدون ES Modules
// هذه النسخة تعمل حتى عند فتح الملفات مباشرة من القرص file:// بدون Live Server.
(function () {
  "use strict";

  const SUPABASE_URL = "https://itrvztstigxobgfwwrio.supabase.co";
  const SUPABASE_KEY = "sb_publishable_caVMaEjqlpbQ_K8mEWnsYA_7gQcEF3F";

  function showSetupError(message) {
    const html = `<div class="empty" style="max-width:760px;margin:80px auto;padding:24px;line-height:1.9">${escapeHtml(message)}</div>`;
    if (document.body) document.body.insertAdjacentHTML("afterbegin", html);
  }

  if (!window.supabase || !window.supabase.createClient) {
    showSetupError("تعذّر تحميل مكتبة قاعدة البيانات. تأكد من اتصال الإنترنت ثم أعد فتح الصفحة.");
    throw new Error("Supabase CDN library was not loaded");
  }

  const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true },
  });

  async function requireUser(redirect = "login.html") {
    const { data } = await supabase.auth.getUser();
    if (!data || !data.user) {
      window.location.href = redirect;
      return null;
    }
    await ensureProfile(data.user);
    return data.user;
  }

  async function ensureProfile(user) {
    try {
      const displayName = user.user_metadata?.display_name || (user.email || "مستخدم").split("@")[0];
      await supabase
        .from("profiles")
        .upsert({ id: user.id, display_name: displayName }, { onConflict: "id", ignoreDuplicates: true });
    } catch (error) {
      console.warn("profile bootstrap failed", error);
    }
  }

  function timeAgo(ts) {
    if (!ts) return "الآن";
    const seconds = Math.max(0, Math.floor((Date.now() - new Date(ts).getTime()) / 1000));
    if (seconds < 60) return "الآن";
    if (seconds < 3600) return `منذ ${Math.floor(seconds / 60)} د`;
    if (seconds < 86400) return `منذ ${Math.floor(seconds / 3600)} س`;
    if (seconds < 604800) return `منذ ${Math.floor(seconds / 86400)} يوم`;
    return new Date(ts).toLocaleDateString("ar");
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (char) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    }[char]));
  }

  async function uploadImage(_bucket, file) {
    return new Promise((resolve, reject) => {
      if (!file.type.startsWith("image/")) {
        reject(new Error("اختر ملف صورة فقط"));
        return;
      }
      if (file.size > 1024 * 1024) {
        reject(new Error("حجم الصورة كبير. اختر صورة أقل من 1MB."));
        return;
      }
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("تعذّر قراءة الصورة"));
      reader.readAsDataURL(file);
    });
  }

  async function setOnline(userId, online = true) {
    try {
      await supabase
        .from("profiles")
        .update({ is_online: online, last_seen: new Date().toISOString() })
        .eq("id", userId);
    } catch (error) {
      console.warn("online status update failed", error);
    }
  }

  function toast(msg, type = "info") {
    const el = document.createElement("div");
    el.className = `toast ${type}`;
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 3500);
  }

  async function fetchProfiles(ids) {
    const uniqueIds = [...new Set((ids || []).filter(Boolean))];
    if (uniqueIds.length === 0) return new Map();
    const { data, error } = await supabase
      .from("profiles")
      .select("id, display_name, avatar_url, is_online, last_seen, created_at")
      .in("id", uniqueIds);
    if (error) {
      console.warn("profiles fetch failed", error);
      return new Map();
    }
    return new Map((data || []).map((profile) => [profile.id, profile]));
  }

  window.Guigu = {
    SUPABASE_URL,
    SUPABASE_KEY,
    supabase,
    requireUser,
    ensureProfile,
    timeAgo,
    escapeHtml,
    uploadImage,
    setOnline,
    toast,
    fetchProfiles,
  };
})();
