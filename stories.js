// stories.js — ستوري تنتهي بعد 24 ساعة (صور/فيديو) مع fallback عند عدم تجهيز الجدول
(function () {
  "use strict";
  const { supabase, escapeHtml, toast, fetchProfiles } = window.Guigu;

  function isMissingStoriesTable(error) {
    return error && (error.code === "PGRST205" || /public\.stories|schema cache/i.test(error.message || ""));
  }

  async function uploadStoryMedia(file, userId) {
    const ext = (file.name.split(".").pop() || "bin").toLowerCase();
    const isVideo = file.type.startsWith("video/");
    const bucket = isVideo ? "post-videos" : "post-images";
    const path = `stories/${userId}/${Date.now()}.${ext}`;
    const { error } = await supabase.storage.from(bucket).upload(path, file, {
      cacheControl: "3600", upsert: false, contentType: file.type,
    });
    if (error) throw error;
    const { data } = supabase.storage.from(bucket).getPublicUrl(path);
    return { url: data.publicUrl, kind: isVideo ? "video" : "image" };
  }

  async function loadStories(currentUserId) {
    const bar = document.getElementById("stories-bar");
    if (!bar) return;
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const { data, error } = await supabase.from("stories")
      .select("*").gte("created_at", since).order("created_at", { ascending: false });
    if (error) {
      if (isMissingStoriesTable(error)) {
        bar.innerHTML = "";
        bar.style.display = "none";
        console.warn("Stories table is not ready. Run fix_database_v4.sql once.");
        return;
      }
      bar.innerHTML = `<div class="empty" style="padding:14px">تعذّر تحميل الستوري: ${escapeHtml(error.message)}</div>`;
      return;
    }
    bar.style.display = "flex";
    const stories = data || [];
    const byUser = new Map();
    stories.forEach((s) => {
      if (!byUser.has(s.user_id)) byUser.set(s.user_id, []);
      byUser.get(s.user_id).push(s);
    });
    const profiles = await fetchProfiles([...byUser.keys()]);

    const addBtn = `
      <div class="story-item" id="story-add">
        <label class="story-thumb add" title="أضف ستوري">
          <input type="file" accept="image/*,video/*" id="story-file" style="display:none" />
          +
        </label>
        <div class="story-name">ستوري جديد</div>
      </div>`;

    const items = [...byUser.entries()].map(([uid, arr]) => {
      const p = profiles.get(uid) || { display_name: "مستخدم" };
      const first = arr[0];
      const initial = (p.display_name || "?")[0].toUpperCase();
      const thumb = first.kind === "image"
        ? `<img src="${escapeHtml(first.media_url)}" alt="">`
        : (first.kind === "video" ? `<video src="${escapeHtml(first.media_url)}" muted></video>` : `<div>${initial}</div>`);
      return `
        <div class="story-item" data-user="${uid}">
          <div class="story-thumb">${thumb}</div>
          <div class="story-name">${escapeHtml(p.display_name || "مستخدم")}</div>
        </div>`;
    }).join("");

    bar.innerHTML = addBtn + items;

    document.getElementById("story-file").onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      if (file.size > 50 * 1024 * 1024) return toast("الحد الأقصى 50MB", "error");
      try {
        toast("جارٍ رفع الستوري…", "success");
        const { url, kind } = await uploadStoryMedia(file, currentUserId);
        const { error } = await supabase.from("stories").insert({
          user_id: currentUserId, media_url: url, kind,
        });
        if (error) throw error;
        toast("تم النشر ✅", "success");
        e.target.value = "";
        await loadStories(currentUserId);
      } catch (err) {
        toast(err.message || "فشل الرفع", "error");
      }
    };

    bar.querySelectorAll("[data-user]").forEach((el) => {
      el.onclick = () => openViewer(byUser.get(el.dataset.user), profiles.get(el.dataset.user));
    });
  }

  function openViewer(items, profile) {
    const viewer = document.getElementById("story-viewer");
    const frame = document.getElementById("story-frame");
    const cap = document.getElementById("story-caption");
    let i = 0;
    function show() {
      const s = items[i];
      if (!s) return close();
      const tag = s.kind === "video"
        ? `<video src="${escapeHtml(s.media_url)}" autoplay playsinline controls></video>`
        : `<img src="${escapeHtml(s.media_url)}" alt="">`;
      frame.innerHTML = tag;
      cap.textContent = `${profile?.display_name || "مستخدم"} — ${i + 1}/${items.length}`;
      if (s.kind !== "video") {
        clearTimeout(show._t);
        show._t = setTimeout(next, 5000);
      } else {
        frame.querySelector("video").onended = next;
      }
    }
    function next() { i++; if (i >= items.length) close(); else show(); }
    function close() {
      clearTimeout(show._t);
      viewer.classList.remove("show");
      frame.innerHTML = "";
    }
    document.getElementById("story-close").onclick = close;
    frame.onclick = next;
    viewer.classList.add("show");
    show();
  }

  async function init() {
    const { data } = await supabase.auth.getUser();
    if (!data?.user) return;
    await loadStories(data.user.id);
  }
  window.addEventListener("load", () => init().catch((e) => console.warn("stories init failed", e)));
})();
