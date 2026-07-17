// profile.js — الملف الشخصي
(function () {
  "use strict";

  const { supabase, timeAgo, escapeHtml, uploadImage, toast } = window.Guigu;
  const { buildNavbar } = window.GuiguCommon;

  async function main() {
    const ctx = await buildNavbar("profile");
    if (!ctx) return;
    const { user } = ctx;

    const cardEl = document.getElementById("profile-card");
    const postsEl = document.getElementById("my-posts");

    async function loadProfile() {
      let { data: profile, error } = await supabase.from("profiles").select("*").eq("id", user.id).maybeSingle();
      if (error) {
        cardEl.innerHTML = `<div class="empty">تعذّر تحميل الملف: ${escapeHtml(error.message)}</div>`;
        return;
      }
      if (!profile) {
        const displayName = user.user_metadata?.display_name || (user.email || "مستخدم").split("@")[0];
        await supabase.from("profiles").insert({ id: user.id, display_name: displayName });
        const result = await supabase.from("profiles").select("*").eq("id", user.id).maybeSingle();
        profile = result.data || { display_name: displayName, bio: "", avatar_url: null };
      }
      const initial = (profile.display_name || "?")[0].toUpperCase();
      cardEl.innerHTML = `
        <div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap">
          <div class="avatar" style="width:80px;height:80px;font-size:32px">
            ${profile.avatar_url ? `<img src="${escapeHtml(profile.avatar_url)}" alt="الصورة الشخصية">` : initial}
          </div>
          <div style="flex:1;min-width:200px">
            <input class="input" id="name" value="${escapeHtml(profile.display_name || "")}" />
            <textarea class="input" id="bio" placeholder="نبذة عنك…" style="margin-top:8px">${escapeHtml(profile.bio || "")}</textarea>
          </div>
        </div>
        <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap">
          <label class="file-label">📷 تغيير الصورة
            <input type="file" id="avatar-file" accept="image/*" />
          </label>
          <button class="btn primary" id="save-btn">حفظ التغييرات</button>
          <button class="btn ghost" id="admin-claim">👑 المطالبة بدور الأدمن (أول مرة فقط)</button>
        </div>
      `;

      document.getElementById("avatar-file").onchange = async (event) => {
        const file = event.target.files[0];
        if (!file) return;
        try {
          const url = await uploadImage("avatars", file, user.id);
          const { error: updateError } = await supabase.from("profiles").update({ avatar_url: url }).eq("id", user.id);
          if (updateError) throw updateError;
          toast("تم تحديث الصورة", "success");
          loadProfile();
        } catch (error) {
          toast(error.message, "error");
        }
      };

      document.getElementById("save-btn").onclick = async () => {
        const display_name = document.getElementById("name").value.trim() || "مستخدم";
        const bio = document.getElementById("bio").value.trim();
        const { error: updateError } = await supabase.from("profiles").update({ display_name, bio }).eq("id", user.id);
        if (updateError) toast(updateError.message, "error");
        else toast("تم الحفظ ✅", "success");
      };

      document.getElementById("admin-claim").onclick = async () => {
        const { data, error: rpcError } = await supabase.rpc("claim_first_admin");
        if (rpcError) return toast(rpcError.message, "error");
        if (data === "ok") {
          toast("🎉 أنت الآن الأدمن! أعد تحميل الصفحة.", "success");
          setTimeout(() => location.reload(), 1500);
        } else if (data === "already_exists") {
          toast("هناك أدمن بالفعل. تواصل معه لمنحك الصلاحية.", "error");
        } else {
          toast("خطأ: " + data, "error");
        }
      };
    }

    async function loadPosts() {
      const { data, error } = await supabase
        .from("posts")
        .select("*")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false });
      if (error) {
        postsEl.innerHTML = `<div class="empty">${escapeHtml(error.message)}</div>`;
        return;
      }
      postsEl.innerHTML = (data || []).length === 0
        ? '<div class="empty">لا توجد منشورات بعد</div>'
        : data.map((post) => `
          <div class="card">
            <div style="color:var(--muted);font-size:12px">${timeAgo(post.created_at)}</div>
            <div class="post-content">${escapeHtml(post.content)}</div>
            ${post.image_url ? `<img class="post-image" src="${escapeHtml(post.image_url)}" alt="صورة المنشور">` : ""}
            <div style="margin-top:8px"><button class="btn ghost" data-del="${post.id}">حذف</button></div>
          </div>`).join("");
      postsEl.querySelectorAll("[data-del]").forEach((btn) => {
        btn.onclick = async () => {
          if (!confirm("حذف؟")) return;
          const { error: deleteError } = await supabase.from("posts").delete().eq("id", btn.dataset.del);
          if (deleteError) return toast(deleteError.message, "error");
          loadPosts();
        };
      });
    }

    await loadProfile();
    await loadPosts();
  }

  main().catch((error) => {
    console.error(error);
    const cardEl = document.getElementById("profile-card");
    if (cardEl) cardEl.innerHTML = `<div class="empty">تعذّر تشغيل الصفحة: ${window.Guigu.escapeHtml(error.message)}</div>`;
  });
})();
