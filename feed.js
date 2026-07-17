// feed.js — الصفحة الرئيسية والمنشورات
(function () {
  "use strict";

  const { supabase, timeAgo, escapeHtml, uploadImage, toast, fetchProfiles } = window.Guigu;
  const { buildNavbar, createNotification } = window.GuiguCommon;

  async function main() {
    const ctx = await buildNavbar("home");
    if (!ctx) return;
    const { user } = ctx;

    const feedEl = document.getElementById("feed");
    const contentEl = document.getElementById("post-content");
    const imageEl = document.getElementById("post-image");
    const previewEl = document.getElementById("preview");
    const publishBtn = document.getElementById("publish-btn");

    imageEl.onchange = () => {
      const file = imageEl.files[0];
      if (!file) {
        previewEl.style.display = "none";
        return;
      }
      previewEl.src = URL.createObjectURL(file);
      previewEl.style.display = "block";
    };

    publishBtn.onclick = async () => {
      const content = contentEl.value.trim();
      const file = imageEl.files[0];
      if (!content && !file) return toast("اكتب شيئًا أو أضف صورة", "error");
      publishBtn.disabled = true;
      try {
        let image_url = null;
        if (file) image_url = await uploadImage("post-images", file, user.id);
        const { error } = await supabase.from("posts").insert({ user_id: user.id, content, image_url });
        if (error) throw error;
        contentEl.value = "";
        imageEl.value = "";
        previewEl.style.display = "none";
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
      try {
        const { data: posts, error } = await supabase
          .from("posts")
          .select("*, likes(user_id), comments(id)")
          .eq("is_hidden", false)
          .order("created_at", { ascending: false })
          .limit(50);

        if (error) {
          feedEl.innerHTML = `<div class="empty">تعذّر تحميل المنشورات: ${escapeHtml(error.message)}<br><small>أعد تحميل الصفحة وحاول مرة أخرى.</small></div>`;
          return;
        }
        if (!posts || posts.length === 0) {
          feedEl.innerHTML = '<div class="empty">لا توجد منشورات بعد. كن أول من ينشر!</div>';
          return;
        }

        const profiles = await fetchProfiles(posts.map((post) => post.user_id));
        feedEl.innerHTML = posts.map((post) => renderPost(post, profiles.get(post.user_id))).join("");
        posts.forEach((post) => attachPostHandlers(post));
      } catch (error) {
        feedEl.innerHTML = `<div class="empty">خطأ في الشبكة: ${escapeHtml(error.message)}<br><small>إذا فتحت الصفحة من ملف مضغوط، فك الضغط أولًا ثم افتح login.html.</small></div>`;
      }
    }

    function renderPost(post, profile) {
      const prof = profile || { display_name: "مستخدم", avatar_url: "" };
      const liked = (post.likes || []).some((like) => like.user_id === user.id);
      const likeCount = (post.likes || []).length;
      const commentCount = (post.comments || []).length;
      const initial = (prof.display_name || "?")[0].toUpperCase();
      const avatarHTML = prof.avatar_url ? `<img src="${escapeHtml(prof.avatar_url)}" alt="">` : initial;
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
          ${post.image_url ? `<img class="post-image" src="${escapeHtml(post.image_url)}" alt="صورة المنشور">` : ""}
          <div class="post-actions">
            <button data-like class="${liked ? "liked" : ""}">${liked ? "💖" : "🤍"} <span data-like-count>${likeCount}</span></button>
            <button data-toggle-comments>💬 <span data-comment-count>${commentCount}</span></button>
            <button data-share>🔗 مشاركة</button>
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

      el.querySelector("[data-like]").onclick = async (event) => {
        const btn = event.currentTarget;
        const liked = btn.classList.contains("liked");
        const result = liked
          ? await supabase.from("likes").delete().eq("post_id", post.id).eq("user_id", user.id)
          : await supabase.from("likes").insert({ post_id: post.id, user_id: user.id });
        if (result.error) return toast(result.error.message, "error");
        if (!liked) await createNotification(post.user_id, user.id, "like", "أعجب أحدهم بمنشورك 💖", post.id);
        await loadFeed();
      };

      const commentsBox = el.querySelector("[data-comments]");
      el.querySelector("[data-toggle-comments]").onclick = () => {
        commentsBox.classList.toggle("show");
        if (commentsBox.classList.contains("show")) loadComments(post.id, el);
      };

      el.querySelector("[data-comment-form]").onsubmit = async (event) => {
        event.preventDefault();
        const input = event.target.querySelector("input");
        const content = input.value.trim();
        if (!content) return;
        const { error } = await supabase.from("comments").insert({ post_id: post.id, user_id: user.id, content });
        if (error) return toast(error.message, "error");
        await createNotification(post.user_id, user.id, "comment", "علّق أحدهم على منشورك 💬", post.id);
        input.value = "";
        await loadComments(post.id, el);
      };

      el.querySelector("[data-share]").onclick = async () => {
        const url = `${location.href.split("#")[0]}#post=${post.id}`;
        try {
          await navigator.clipboard.writeText(url);
          toast("تم نسخ الرابط 🔗", "success");
        } catch {
          toast("لم أستطع نسخ الرابط", "error");
        }
        if (confirm("هل تريد أيضًا إعادة نشر هذا المنشور على حسابك؟")) {
          const { error } = await supabase.from("posts").insert({
            user_id: user.id,
            content: post.content,
            image_url: post.image_url,
            shared_from: post.id,
          });
          if (error) return toast(error.message, "error");
          toast("تمت إعادة النشر", "success");
          await loadFeed();
        }
      };

      el.querySelector("[data-report]").onclick = async () => {
        const reason = prompt("سبب البلاغ:");
        if (!reason) return;
        const { error } = await supabase.from("reports").insert({
          reporter_id: user.id,
          target_type: "post",
          target_id: post.id,
          reason,
        });
        if (error) return toast(error.message, "error");
        toast("تم إرسال البلاغ. شكرًا لك.", "success");
      };

      const delBtn = el.querySelector("[data-delete]");
      if (delBtn) {
        delBtn.onclick = async () => {
          if (!confirm("حذف هذا المنشور نهائيًا؟")) return;
          const { error } = await supabase.from("posts").delete().eq("id", post.id);
          if (error) return toast(error.message, "error");
          await loadFeed();
        };
      }
    }

    async function loadComments(postId, el) {
      const { data, error } = await supabase
        .from("comments")
        .select("*")
        .eq("post_id", postId)
        .eq("is_hidden", false)
        .order("created_at", { ascending: true });
      const list = el.querySelector("[data-comment-list]");
      if (error) {
        list.innerHTML = `<div class="empty">${escapeHtml(error.message)}</div>`;
        return;
      }
      const profiles = await fetchProfiles((data || []).map((comment) => comment.user_id));
      list.innerHTML = (data || []).map((comment) => {
        const profile = profiles.get(comment.user_id);
        return `
          <div class="comment">
            <div class="bubble">
              <b>${escapeHtml(profile?.display_name || "مستخدم")}</b>
              <div>${escapeHtml(comment.content)}</div>
            </div>
          </div>`;
      }).join("");
    }

    await loadFeed();
    supabase.channel("public:posts")
      .on("postgres_changes", { event: "*", schema: "public", table: "posts" }, () => loadFeed())
      .on("postgres_changes", { event: "*", schema: "public", table: "likes" }, () => loadFeed())
      .on("postgres_changes", { event: "*", schema: "public", table: "comments" }, () => loadFeed())
      .subscribe();
  }

  main().catch((error) => {
    console.error(error);
    const feedEl = document.getElementById("feed");
    if (feedEl) feedEl.innerHTML = `<div class="empty">تعذّر تشغيل الصفحة: ${window.Guigu.escapeHtml(error.message)}</div>`;
  });
})();
