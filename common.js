// common.js — الشريط العلوي والإشعارات والدوال المشتركة
(function () {
  "use strict";

  const { supabase, requireUser, timeAgo, escapeHtml, setOnline } = window.Guigu;

  async function buildNavbar(activePage) {
    const user = await requireUser();
    if (!user) return null;

    let isAdmin = false;
    try {
      const { data: roles, error } = await supabase.from("user_roles").select("role").eq("user_id", user.id);
      if (error) console.warn("roles fetch failed", error);
      isAdmin = (roles || []).some((role) => role.role === "admin");
    } catch (error) {
      console.warn("roles fetch failed", error);
    }

    const nav = document.createElement("nav");
    nav.className = "navbar";
    nav.innerHTML = `
      <div class="brand">GUIGUI</div>
      <div class="nav-links">
        <a href="index.html" class="${activePage === "home" ? "active" : ""}">الرئيسية</a>
        <a href="chat.html" class="${activePage === "chat" ? "active" : ""}">الدردشة</a>
        <a href="groups.html" class="${activePage === "groups" ? "active" : ""}">المجموعات</a>
        <a href="calls.html" class="${activePage === "calls" ? "active" : ""}">📞 المكالمات</a>
        <a href="profile.html" class="${activePage === "profile" ? "active" : ""}">حسابي</a>
        ${isAdmin ? `<a href="admin.html" class="${activePage === "admin" ? "active" : ""}" style="color:#ff7a1a">🛡️ لوحة الأدمن</a>` : ""}
        <button class="icon-btn" id="notif-btn" title="الإشعارات">🔔<span class="badge" id="notif-count" style="display:none">0</span></button>
        <button class="btn ghost" id="logout-btn">خروج</button>
      </div>
      <div class="notif-panel" id="notif-panel"></div>
    `;
    document.body.prepend(nav);

    document.getElementById("logout-btn").addEventListener("click", async () => {
      await setOnline(user.id, false);
      await supabase.auth.signOut();
      window.location.href = "login.html";
    });

    await setOnline(user.id, true);
    setInterval(() => setOnline(user.id, true), 30000);
    window.addEventListener("beforeunload", () => setOnline(user.id, false));

    setupNotifications(user.id).catch((error) => console.warn("notifications setup failed", error));
    return { user, isAdmin };
  }

  async function setupNotifications(userId) {
    const btn = document.getElementById("notif-btn");
    const panel = document.getElementById("notif-panel");
    const badge = document.getElementById("notif-count");
    if (!btn || !panel || !badge) return;

    async function load() {
      const { data, error } = await supabase
        .from("notifications")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(20);
      if (error) {
        panel.innerHTML = `<div class="empty" style="padding:20px">تعذّر تحميل الإشعارات: ${escapeHtml(error.message)}</div>`;
        return;
      }
      const unread = (data || []).filter((notification) => !notification.is_read).length;
      badge.style.display = unread > 0 ? "flex" : "none";
      badge.textContent = unread;
      panel.innerHTML = (data || []).length === 0
        ? '<div class="empty" style="padding:20px">لا توجد إشعارات</div>'
        : data.map((notification) => `
          <div class="notif-item" style="${notification.is_read ? "" : "background:rgba(255,122,26,.08)"}">
            <div>${escapeHtml(notification.message)}</div>
            <div class="t">${timeAgo(notification.created_at)}</div>
          </div>`).join("");
    }
    await load();

    btn.addEventListener("click", async (event) => {
      event.stopPropagation();
      panel.classList.toggle("show");
      if (panel.classList.contains("show")) {
        await supabase.from("notifications").update({ is_read: true }).eq("user_id", userId).eq("is_read", false);
        await load();
      }
    });
    document.addEventListener("click", (event) => {
      if (!panel.contains(event.target)) panel.classList.remove("show");
    });

    supabase.channel(`notif:${userId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` }, () => load())
      .subscribe();
  }

  async function createNotification(userId, actorId, type, message, postId = null) {
    if (!userId || userId === actorId) return;
    const { error } = await supabase.from("notifications").insert({
      user_id: userId,
      actor_id: actorId,
      type,
      message,
      post_id: postId,
    });
    if (error) console.warn("notification insert failed", error);
  }

  window.GuiguCommon = { buildNavbar, createNotification };
})();
