// feed_v2.js — نسخة محسّنة: رفع فيديو + 4 رياكتات، مع fallback تلقائي لجدول likes عند عدم تجهيز reactions
(function () {
  "use strict";
  const { supabase, timeAgo, escapeHtml, uploadImage, toast, fetchProfiles } = window.Guigu;
  const { buildNavbar, createNotification } = window.GuiguCommon;

  const REACTIONS = [
    { key: "like", emoji: "👍", label: "أعجبني" },
    { key: "love", emoji: "❤️", label: "أحببته" },
    { key: "haha", emoji: "😂", label: "أضحكني" },
    { key: "sad",  emoji: "😢", label: "أحزنني" },
  ];
  let reactionsReady = true;

  function isReactionSchemaError(error) {
    return error && (
      error.code === "PGRST200" ||
      error.code === "PGRST205" ||
      /relationship between 'posts' and 'reactions'|public\.reactions|schema cache/i.test(error.message || "")
    );
  }

  async function uploadVideo(file, userId) {
    const ext = (file.name.split(".").pop() || "mp4").toLowerCase();
    const path = `${userId}/${Date.now()}.${ext}`;
    const { error } = await supabase.storage.from("post-videos").upload(path, file, {
      cacheControl: "3600", upsert: false, contentType: file.type || "video/mp4",
    });
    if (error) throw error;
    const { data } = supabase.storage.from("post-videos").getPublicUrl(path);
    return data.publicUrl;
  }

  async function fetchPosts() {
    const withReactions = await supabase
      .from("posts")
      .select("*, reactions(user_id,type), comments(id)")
      .eq("is_hidden", false)
      .order("created_at", { ascending: false })
      .limit(50);

    if (!withReactions.error) {
      reactionsReady = true;
      return withReactions;
    }

    if (!isReactionSchemaError(withReactions.error)) return withReactions;

    console.warn("Reactions relationship is not ready. Falling back to likes. Run fix_database_v4.sql once.");
    const fallback = await supabase
      .from("posts")
      .select("*, likes(user_id), comments(id)")
      .eq("is_hidden", false)
      .order("created_at", { ascending: false })
      .limit(50);

    if (!fallback.error) {
      reactionsReady = false;
      fallback.data = (fallback.data || []).map((post) => ({
        ...post,
        reactions: (post.likes || []).map((like) => ({ user_id: like.user_id, type: "like" })),
      }));
    }
    return fallback;
  }

  async function main() {
    const ctx = await buildNavbar("home");
    if (!ctx) return;
    const { user } = ctx;

    const feedEl = document.getElementById("feed");
    const contentEl = document.getElementById("post-content");
    const imageEl = document.getElementById("post-image");
    const videoEl = document.getElementById("post-video");
    const previewEl = document.getElementById("preview");
    const previewVideoEl = document.getElementById("preview-video");
    const publishBtn = document.getElementById("publish-btn");

    imageEl.onchange = () => {
      const file = imageEl.files[0];
      if (!file) { previewEl.style.display = "none"; return; }
      previewEl.src = URL.createObjectURL(file);
      previewEl.style.display = "block";
    };
    videoEl.onchange = () => {
      const file = videoEl.files[0];
      if (!file) { previewVideoEl.style.display = "none"; return; }
      if (file.size > 100 * 1024 * 1024) { toast("حجم الفيديو أكبر من 100MB", "error"); videoEl.value = ""; return; }
      previewVideoEl.src = URL.createObjectURL(file);
      previewVideoEl.style.display = "block";
    };

    publishBtn.onclick = async () => {
      const content = contentEl.value.trim();
      const imgFile = imageEl.files[0];
      const vidFile = videoEl.files[0];
      if (!content && !imgFile && !vidFile) return toast("اكتب شيئًا أو أضف صورة/فيديو", "error");
      publishBtn.disabled = true;
      try {
        let image_url = null, video_url = null;
        if (imgFile) image_url = await uploadImage("post-images", imgFile, user.id);
        if (vidFile) { toast("جارٍ رفع الفيديو…", "success"); video_url = await uploadVideo(vidFile, user.id); }
        const payload = { user_id: user.id, content, image_url };
        if (video_url) payload.video_url = video_url;
        let { error } = await supabase.from("posts").insert(payload);
        if (error && /video_url/i.test(error.message || "")) {
          delete payload.video_url;
          ({ error } = await supabase.from("posts").insert(payload));
        }
        if (error) throw error;
        contentEl.value = ""; imageEl.value = ""; videoEl.value = "";
        previewEl.style.display = "none"; previewVideoEl.style.display = "none";
        toast("تم النشر ✅", "success");
        await loadFeed();
      } catch (error) {
        toast(error.message || "تعذّر النشر", "error");
      } finally {
        publishBtn.disabled = false;
      }
    };

    async function loadFeed() {
      feedEl.innerHTML = '<div class="empty">جارٍ التحميل…</div>';
      const { data: posts, error } = await fetchPosts();
      if (error) {
        feedEl.innerHTML = `<div class="empty">تعذّر تحميل المنشورات: ${escapeHtml(error.message)}</div>`;
        return;
      }
      if (!posts || posts.length === 0) {
        feedEl.innerHTML = '<div class="empty">لا توجد منشورات بعد.</div>'; return;
      }
      const profiles = await fetchProfiles(posts.map((p) => p.user_id));
      feedEl.innerHTML = posts.map((p) => renderPost(p, profiles.get(p.user_id))).join("");
      posts.forEach(attachPostHandlers);
    }

    function renderPost(post, profile) {
      const prof = profile || { display_name: "مستخدم", avatar_url: "" };
      const reactions = post.reactions || [];
      const mine = reactions.find((r) => r.user_id === user.id);
      const counts = {};
      reactions.forEach((r) => { counts[r.type] = (counts[r.type] || 0) + 1; });
      const total = reactions.length;
      const commentCount = (post.comments || []).length;
      const initial = (prof.display_name || "?")[0].toUpperCase();
      const avatarHTML = prof.avatar_url ? `<img src="${escapeHtml(prof.avatar_url)}" alt="">` : initial;
      const availableReactions = reactionsReady ? REACTIONS : REACTIONS.slice(0, 1);

      const summary = availableReactions
        .filter((r) => counts[r.key])
        .slice(0, 3)
        .map((r) => r.emoji).join("");

      const reactionButtons = availableReactions.map((r) => `
        <button class="reaction-btn ${mine?.type === r.key ? "active" : ""}" data-react="${r.key}" title="${r.label}">
          ${r.emoji} <span>${counts[r.key] || 0}</span>
        </button>`).join("");

      return `
        <article class="card post" data-post-id="${post.id}">
          <div class="post-header">
            <div class="avatar">${avatarHTML}</div>
            <div class="post-meta">
              <div class="name">${escapeHtml(prof.display_name)}</div>
              <div class="time">${timeAgo(post.created_at)}</div>
            </div>
            <div style="flex:1"></div>
            <button class="icon-btn" data-report title="إبلاغ">⚠️</button>
            ${post.user_id === user.id ? '<button class="icon-btn" data-delete title="حذف">🗑️</button>' : ""}
          </div>
          ${post.content ? `<div class="post-content">${escapeHtml(post.content)}</div>` : ""}
          ${post.image_url ? `<img class="post-image" src="${escapeHtml(post.image_url)}" alt="صورة">` : ""}
          ${post.video_url ? `<video class="post-video" src="${escapeHtml(post.video_url)}" controls preload="metadata"></video>` : ""}
          ${total ? `<div style="padding:6px 0;color:#9aa;font-size:13px">${summary} ${total}</div>` : ""}
          <div class="post-actions reactions-bar">
            ${reactionButtons}
            <button data-toggle-comments>💬 <span>${commentCount}</span></button>
          </div>
          <div class="comments" data-comments>
            <div data-comment-list></div>
            <form class="comment-form" data-comment-form>
              <input class="input" placeholder="اكتب تعليقًا…" required />
              <button class="btn primary" type="submit">إرسال</button>
            </form>
          </div>
        </article>`;
    }

    function attachPostHandlers(post) {
      const el = feedEl.querySelector(`[data-post-id="${post.id}"]`);
      if (!el) return;

      el.querySelectorAll("[data-react]").forEach((btn) => {
        btn.onclick = async () => {
          const type = btn.dataset.react;
          const current = (post.reactions || []).find((r) => r.user_id === user.id);
          let result;
          if (!reactionsReady) {
            result = current
              ? await supabase.from("likes").delete().eq("post_id", post.id).eq("user_id", user.id)
              : await supabase.from("likes").insert({ post_id: post.id, user_id: user.id });
          } else if (current && current.type === type) {
            result = await supabase.from("reactions").delete().eq("post_id", post.id).eq("user_id", user.id);
          } else {
            result = await supabase.from("reactions")
              .upsert({ post_id: post.id, user_id: user.id, type }, { onConflict: "post_id,user_id" });
          }
          if (result.error) return toast(result.error.message, "error");
          if (!current) await createNotification(post.user_id, user.id, "reaction", "تفاعل أحدهم مع منشورك", post.id);
          await loadFeed();
        };
      });

      const commentsBox = el.querySelector("[data-comments]");
      el.querySelector("[data-toggle-comments]").onclick = () => {
        commentsBox.classList.toggle("show");
        if (commentsBox.classList.contains("show")) loadComments(post.id, el);
      };
      el.querySelector("[data-comment-form]").onsubmit = async (e) => {
        e.preventDefault();
        const input = e.target.querySelector("input");
        const content = input.value.trim();
        if (!content) return;
        const { error } = await supabase.from("comments").insert({ post_id: post.id, user_id: user.id, content });
        if (error) return toast(error.message, "error");
        await createNotification(post.user_id, user.id, "comment", "علّق أحدهم على منشورك 💬", post.id);
        input.value = "";
        await loadComments(post.id, el);
      };
      el.querySelector("[data-report]").onclick = async () => {
        const reason = prompt("سبب البلاغ:");
        if (!reason) return;
        const { error } = await supabase.from("reports").insert({
          reporter_id: user.id, target_type: "post", target_id: post.id, reason,
        });
        if (error) return toast(error.message, "error");
        toast("تم إرسال البلاغ. شكرًا لك.", "success");
      };
      const delBtn = el.querySelector("[data-delete]");
      if (delBtn) delBtn.onclick = async () => {
        if (!confirm("حذف هذا المنشور نهائيًا؟")) return;
        const { error } = await supabase.from("posts").delete().eq("id", post.id);
        if (error) return toast(error.message, "error");
        await loadFeed();
      };
    }

    async function loadComments(postId, el) {
      const { data, error } = await supabase.from("comments").select("*")
        .eq("post_id", postId).eq("is_hidden", false).order("created_at", { ascending: true });
      const list = el.querySelector("[data-comment-list]");
      if (error) { list.innerHTML = `<div class="empty">${escapeHtml(error.message)}</div>`; return; }
      const profiles = await fetchProfiles((data || []).map((c) => c.user_id));
      list.innerHTML = (data || []).map((c) => {
        const p = profiles.get(c.user_id);
        return `<div class="comment"><div class="bubble"><b>${escapeHtml(p?.display_name || "مستخدم")}</b><div>${escapeHtml(c.content)}</div></div></div>`;
      }).join("");
    }

    await loadFeed();
    supabase.channel("public:posts_v2")
      .on("postgres_changes", { event: "*", schema: "public", table: "posts" }, () => loadFeed())
      .on("postgres_changes", { event: "*", schema: "public", table: "reactions" }, () => loadFeed())
      .on("postgres_changes", { event: "*", schema: "public", table: "likes" }, () => loadFeed())
      .on("postgres_changes", { event: "*", schema: "public", table: "comments" }, () => loadFeed())
      .subscribe();
  }

  main().catch((e) => {
    console.error(e);
    const feedEl = document.getElementById("feed");
    if (feedEl) feedEl.innerHTML = `<div class="empty">تعذّر التشغيل: ${escapeHtml(e.message)}</div>`;
  });
})();
