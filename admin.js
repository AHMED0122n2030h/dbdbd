// admin.js — لوحة تحكم الأدمن الموسّعة
(function () {
  "use strict";

  const { supabase, timeAgo, escapeHtml, toast, fetchProfiles } = window.Guigu;
  const { buildNavbar } = window.GuiguCommon;

  async function main() {
    const ctx = await buildNavbar("admin");
    if (!ctx) return;
    const { user, isAdmin, hasSbSession } = ctx;
    if (!isAdmin) {
      document.body.innerHTML = '<div class="empty" style="padding:60px">🚫 ممنوع — للأدمن فقط.</div>';
      return;
    }

    // بانر العرض فقط
    const readOnly = !hasSbSession || sessionStorage.getItem("guiguAdminReadOnly") === "1";
    if (readOnly) {
      const b = document.getElementById("ro-banner");
      if (b) b.style.display = "block";
    }
    const modeInfo = document.getElementById("mode-info");
    if (modeInfo) {
      modeInfo.textContent = hasSbSession
        ? `متصل كـ ${user?.email || user?.id} • جلسة Supabase نشطة`
        : "لا توجد جلسة Supabase — بعض العمليات ستفشل بسبب RLS";
    }

    // مساعد: تنفيذ عملية Supabase مع رسالة خطأ واضحة
    async function run(promise, okMsg) {
      const { error } = await promise;
      if (error) {
        toast(error.message + (readOnly ? " (وضع العرض فقط)" : ""), "error");
        return false;
      }
      if (okMsg) toast(okMsg, "success");
      return true;
    }

    // تبديل التبويبات
    document.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.onclick = () => {
        document.querySelectorAll("[data-tab]").forEach((b) => b.classList.toggle("active", b === btn));
        document.querySelectorAll(".tab-content").forEach((s) => { s.style.display = "none"; });
        document.getElementById("tab-" + btn.dataset.tab).style.display = "block";
        const loader = ({
          reports: loadReports, posts: loadPosts, comments: loadComments,
          messages: loadMessages, gmessages: loadGroupMessages, groups: loadGroups,
          users: loadUsers, assistants: loadAssistants,
        })[btn.dataset.tab];
        if (loader) loader();
      };
    });

    // ============ البلاغات ============
    async function loadReports() {
      const el = document.getElementById("tab-reports");
      el.innerHTML = '<div class="empty">جارٍ التحميل…</div>';
      const { data, error } = await supabase.from("reports").select("*")
        .order("created_at", { ascending: false }).limit(200);
      if (error) return el.innerHTML = `<div class="empty">${escapeHtml(error.message)}</div>`;
      const profiles = await fetchProfiles((data || []).map((r) => r.reporter_id));
      el.innerHTML = (data || []).length === 0 ? '<div class="empty">لا توجد بلاغات</div>' :
        data.map((r) => {
          const p = profiles.get(r.reporter_id);
          return `
          <div class="card">
            <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap">
              <div>
                <b>${escapeHtml(p?.display_name || "?")}</b> أبلغ عن <b>${escapeHtml(r.target_type)}</b>
                <div style="color:var(--muted);font-size:12px">${timeAgo(r.created_at)} • الحالة: ${escapeHtml(r.status)}</div>
              </div>
              <span style="font-size:12px;padding:4px 10px;border-radius:999px;background:${r.status === "pending" ? "#ff7a1a" : "#3a2614"};color:#1a1108">${escapeHtml(r.status)}</span>
            </div>
            <div style="margin-top:8px">السبب: ${escapeHtml(r.reason)}</div>
            <div class="adm-mono">Target ID: ${r.target_id}</div>
            <div class="adm-row">
              <button class="btn primary" data-hide="${r.target_id}" data-type="${r.target_type}" data-report="${r.id}">إخفاء المحتوى</button>
              <button class="btn ghost" data-delete="${r.target_id}" data-type="${r.target_type}" data-report="${r.id}">حذف نهائى</button>
              <button class="btn ghost" data-dismiss="${r.id}">تجاهل البلاغ</button>
            </div>
          </div>`;
        }).join("");

      el.querySelectorAll("[data-hide]").forEach((b) => b.onclick = async () => {
        const t = b.dataset.type === "post" ? "posts" : b.dataset.type === "comment" ? "comments" : null;
        if (!t) return toast("نوع غير مدعوم", "error");
        if (await run(supabase.from(t).update({ is_hidden: true }).eq("id", b.dataset.hide), "تم الإخفاء")) {
          await supabase.from("reports").update({ status: "resolved" }).eq("id", b.dataset.report);
          loadReports();
        }
      });
      el.querySelectorAll("[data-delete]").forEach((b) => b.onclick = async () => {
        if (!confirm("حذف نهائى؟")) return;
        const t = b.dataset.type === "post" ? "posts" : b.dataset.type === "comment" ? "comments" : b.dataset.type === "message" ? "messages" : null;
        if (!t) return;
        if (await run(supabase.from(t).delete().eq("id", b.dataset.delete), "تم الحذف")) {
          await supabase.from("reports").update({ status: "resolved" }).eq("id", b.dataset.report);
          loadReports();
        }
      });
      el.querySelectorAll("[data-dismiss]").forEach((b) => b.onclick = async () => {
        if (await run(supabase.from("reports").update({ status: "dismissed" }).eq("id", b.dataset.dismiss), "تم التجاهل"))
          loadReports();
      });
    }

    // ============ المنشورات (تعديل + إخفاء + حذف + تغيير الصورة) ============
    async function loadPosts() {
      const el = document.getElementById("tab-posts");
      el.innerHTML = `
        <div class="adm-toolbar">
          <input class="input" id="p-search" placeholder="ابحث بالمحتوى أو ID المستخدم" />
          <button class="btn ghost" id="p-refresh">تحديث</button>
        </div>
        <div id="p-list"><div class="empty">جارٍ التحميل…</div></div>`;
      const search = () => el.querySelector("#p-search").value.trim().toLowerCase();
      const render = async () => {
        const { data, error } = await supabase.from("posts").select("*")
          .order("created_at", { ascending: false }).limit(200);
        if (error) return el.querySelector("#p-list").innerHTML = `<div class="empty">${escapeHtml(error.message)}</div>`;
        const q = search();
        const rows = (data || []).filter((p) => !q || (p.content || "").toLowerCase().includes(q) || String(p.user_id).includes(q));
        const profiles = await fetchProfiles(rows.map((p) => p.user_id));
        el.querySelector("#p-list").innerHTML = rows.length === 0 ? '<div class="empty">لا توجد منشورات</div>' :
          rows.map((p) => {
            const pr = profiles.get(p.user_id);
            return `
            <div class="card" style="${p.is_hidden ? "opacity:.6" : ""}">
              <div><b>${escapeHtml(pr?.display_name || "?")}</b> · ${timeAgo(p.created_at)} ${p.is_hidden ? '· <span class="adm-warn">مخفى</span>' : ""}</div>
              <textarea class="input" data-content="${p.id}" style="margin-top:8px">${escapeHtml(p.content || "")}</textarea>
              ${p.image_url ? `<img class="post-image" src="${escapeHtml(p.image_url)}" alt="">` : ""}
              <div class="adm-inline" style="margin-top:6px">
                <input class="input" data-img="${p.id}" placeholder="رابط صورة (اتركه فارغًا لإزالة)" value="${escapeHtml(p.image_url || "")}" style="flex:1;min-width:220px">
              </div>
              <div class="adm-row">
                <button class="btn primary" data-save="${p.id}">حفظ التعديل</button>
                <button class="btn ghost" data-toggle="${p.id}" data-hidden="${p.is_hidden}">${p.is_hidden ? "إظهار" : "إخفاء"}</button>
                <button class="btn ghost" data-del="${p.id}">حذف</button>
              </div>
              <div class="adm-mono">${p.id}</div>
            </div>`;
          }).join("");

        el.querySelectorAll("[data-save]").forEach((b) => b.onclick = async () => {
          const id = b.dataset.save;
          const content = el.querySelector(`[data-content="${id}"]`).value;
          const img = el.querySelector(`[data-img="${id}"]`).value.trim() || null;
          if (await run(supabase.from("posts").update({ content, image_url: img }).eq("id", id), "تم الحفظ")) render();
        });
        el.querySelectorAll("[data-toggle]").forEach((b) => b.onclick = async () => {
          if (await run(supabase.from("posts").update({ is_hidden: b.dataset.hidden !== "true" }).eq("id", b.dataset.toggle))) render();
        });
        el.querySelectorAll("[data-del]").forEach((b) => b.onclick = async () => {
          if (!confirm("حذف المنشور نهائيًا؟")) return;
          if (await run(supabase.from("posts").delete().eq("id", b.dataset.del), "تم الحذف")) render();
        });
      };
      el.querySelector("#p-refresh").onclick = render;
      el.querySelector("#p-search").oninput = () => { clearTimeout(window.__ps); window.__ps = setTimeout(render, 250); };
      render();
    }

    // ============ التعليقات ============
    async function loadComments() {
      const el = document.getElementById("tab-comments");
      el.innerHTML = '<div class="empty">جارٍ التحميل…</div>';
      const { data, error } = await supabase.from("comments").select("*")
        .order("created_at", { ascending: false }).limit(300);
      if (error) return el.innerHTML = `<div class="empty">${escapeHtml(error.message)}</div>`;
      const profiles = await fetchProfiles((data || []).map((c) => c.user_id));
      el.innerHTML = (data || []).length === 0 ? '<div class="empty">لا توجد تعليقات</div>' :
        data.map((c) => {
          const pr = profiles.get(c.user_id);
          return `
          <div class="card" style="${c.is_hidden ? "opacity:.6" : ""}">
            <div><b>${escapeHtml(pr?.display_name || "?")}</b> · ${timeAgo(c.created_at)} ${c.is_hidden ? '· <span class="adm-warn">مخفى</span>' : ""}</div>
            <textarea class="input" data-cc="${c.id}" style="margin-top:6px">${escapeHtml(c.content)}</textarea>
            <div class="adm-mono">post: ${c.post_id}</div>
            <div class="adm-row">
              <button class="btn primary" data-csave="${c.id}">حفظ</button>
              <button class="btn ghost" data-ctog="${c.id}" data-hidden="${c.is_hidden}">${c.is_hidden ? "إظهار" : "إخفاء"}</button>
              <button class="btn ghost" data-cdel="${c.id}">حذف</button>
            </div>
          </div>`;
        }).join("");
      el.querySelectorAll("[data-csave]").forEach((b) => b.onclick = async () => {
        const content = el.querySelector(`[data-cc="${b.dataset.csave}"]`).value;
        if (await run(supabase.from("comments").update({ content }).eq("id", b.dataset.csave), "تم الحفظ")) loadComments();
      });
      el.querySelectorAll("[data-ctog]").forEach((b) => b.onclick = async () => {
        if (await run(supabase.from("comments").update({ is_hidden: b.dataset.hidden !== "true" }).eq("id", b.dataset.ctog))) loadComments();
      });
      el.querySelectorAll("[data-cdel]").forEach((b) => b.onclick = async () => {
        if (!confirm("حذف التعليق؟")) return;
        if (await run(supabase.from("comments").delete().eq("id", b.dataset.cdel), "تم الحذف")) loadComments();
      });
    }

    // ============ الرسائل الخاصة (دردشة 1-1) ============
    async function loadMessages() {
      const el = document.getElementById("tab-messages");
      el.innerHTML = '<div class="empty">جارٍ التحميل…</div>';
      // RLS يمنع قراءة رسائل الآخرين من anon/user عادى؛ الأدمن يحتاج صلاحية على المستوى الأعلى.
      const { data, error } = await supabase.from("messages").select("*")
        .order("created_at", { ascending: false }).limit(300);
      if (error) return el.innerHTML = `<div class="empty">${escapeHtml(error.message)}<br>
        ملاحظة: قراءة الرسائل الخاصة لكل المستخدمين تتطلب سياسة SELECT للأدمن على جدول messages.</div>`;
      const ids = new Set(); (data || []).forEach((m) => { ids.add(m.sender_id); ids.add(m.receiver_id); });
      const profiles = await fetchProfiles([...ids]);
      el.innerHTML = (data || []).length === 0 ? '<div class="empty">لا توجد رسائل</div>' :
        data.map((m) => {
          const s = profiles.get(m.sender_id), r = profiles.get(m.receiver_id);
          return `
          <div class="card">
            <div><b>${escapeHtml(s?.display_name || m.sender_id)}</b> → <b>${escapeHtml(r?.display_name || m.receiver_id)}</b>
              · <span style="color:var(--muted);font-size:12px">${timeAgo(m.created_at)}</span></div>
            <textarea class="input" data-mc="${m.id}" style="margin-top:6px">${escapeHtml(m.content)}</textarea>
            <div class="adm-row">
              <button class="btn primary" data-msave="${m.id}">حفظ</button>
              <button class="btn ghost" data-mdel="${m.id}">حذف</button>
            </div>
          </div>`;
        }).join("");
      el.querySelectorAll("[data-msave]").forEach((b) => b.onclick = async () => {
        const content = el.querySelector(`[data-mc="${b.dataset.msave}"]`).value;
        if (await run(supabase.from("messages").update({ content }).eq("id", b.dataset.msave), "تم الحفظ")) loadMessages();
      });
      el.querySelectorAll("[data-mdel]").forEach((b) => b.onclick = async () => {
        if (!confirm("حذف الرسالة؟")) return;
        if (await run(supabase.from("messages").delete().eq("id", b.dataset.mdel), "تم الحذف")) loadMessages();
      });
    }

    // ============ رسائل المجموعات ============
    async function loadGroupMessages() {
      const el = document.getElementById("tab-gmessages");
      el.innerHTML = '<div class="empty">جارٍ التحميل…</div>';
      const { data, error } = await supabase.from("group_messages").select("*")
        .order("created_at", { ascending: false }).limit(300);
      if (error) return el.innerHTML = `<div class="empty">${escapeHtml(error.message)}<br>
        ملاحظة: قراءة رسائل كل المجموعات تتطلب سياسة SELECT للأدمن على group_messages.</div>`;
      const profiles = await fetchProfiles((data || []).map((m) => m.user_id));
      el.innerHTML = (data || []).length === 0 ? '<div class="empty">لا توجد رسائل مجموعات</div>' :
        data.map((m) => {
          const p = profiles.get(m.user_id);
          return `
          <div class="card">
            <div><b>${escapeHtml(p?.display_name || m.user_id)}</b>
              · <span class="adm-mono">group: ${m.group_id}</span>
              · <span style="color:var(--muted);font-size:12px">${timeAgo(m.created_at)}</span></div>
            <textarea class="input" data-gc="${m.id}" style="margin-top:6px">${escapeHtml(m.content)}</textarea>
            <div class="adm-row">
              <button class="btn primary" data-gsave="${m.id}">حفظ</button>
              <button class="btn ghost" data-gdel="${m.id}">حذف</button>
            </div>
          </div>`;
        }).join("");
      el.querySelectorAll("[data-gsave]").forEach((b) => b.onclick = async () => {
        const content = el.querySelector(`[data-gc="${b.dataset.gsave}"]`).value;
        if (await run(supabase.from("group_messages").update({ content }).eq("id", b.dataset.gsave), "تم الحفظ")) loadGroupMessages();
      });
      el.querySelectorAll("[data-gdel]").forEach((b) => b.onclick = async () => {
        if (!confirm("حذف رسالة المجموعة؟")) return;
        if (await run(supabase.from("group_messages").delete().eq("id", b.dataset.gdel), "تم الحذف")) loadGroupMessages();
      });
    }

    // ============ المجموعات + الأعضاء (قائمة الأصدقاء المجمعة) ============
    async function loadGroups() {
      const el = document.getElementById("tab-groups");
      el.innerHTML = '<div class="empty">جارٍ التحميل…</div>';
      const { data: groups, error } = await supabase.from("groups").select("*")
        .order("created_at", { ascending: false });
      if (error) return el.innerHTML = `<div class="empty">${escapeHtml(error.message)}</div>`;
      const { data: members } = await supabase.from("group_members").select("*");
      const byGroup = new Map();
      (members || []).forEach((m) => {
        if (!byGroup.has(m.group_id)) byGroup.set(m.group_id, []);
        byGroup.get(m.group_id).push(m);
      });
      const allUserIds = [...new Set((members || []).map((m) => m.user_id))];
      const profiles = await fetchProfiles(allUserIds);
      el.innerHTML = (groups || []).length === 0 ? '<div class="empty">لا توجد مجموعات</div>' :
        groups.map((g) => {
          const ms = byGroup.get(g.id) || [];
          return `
          <div class="card">
            <div class="adm-inline">
              <b>${escapeHtml(g.name)}</b>
              <span class="adm-mono">${g.id}</span>
              <span style="color:var(--muted);font-size:12px">${timeAgo(g.created_at)}</span>
            </div>
            <div class="adm-inline" style="margin-top:6px">
              <input class="input" data-gname="${g.id}" value="${escapeHtml(g.name)}" style="flex:1;min-width:200px">
              <button class="btn primary" data-grename="${g.id}">إعادة تسمية</button>
              <button class="btn ghost" data-gdelgrp="${g.id}">حذف المجموعة</button>
            </div>
            <div style="margin-top:8px"><b>الأعضاء (${ms.length}):</b></div>
            <div class="adm-row">
              ${ms.map((m) => {
                const p = profiles.get(m.user_id);
                return `<span class="adm-inline" style="background:#2a1d10;padding:4px 8px;border-radius:8px">
                  ${escapeHtml(p?.display_name || m.user_id)}
                  <button class="btn ghost" data-kick="${g.id}|${m.user_id}" style="padding:2px 8px;font-size:12px">إزالة</button>
                </span>`;
              }).join("")}
            </div>
          </div>`;
        }).join("");

      el.querySelectorAll("[data-grename]").forEach((b) => b.onclick = async () => {
        const id = b.dataset.grename;
        const name = el.querySelector(`[data-gname="${id}"]`).value.trim();
        if (!name) return;
        if (await run(supabase.from("groups").update({ name }).eq("id", id), "تمت التسمية")) loadGroups();
      });
      el.querySelectorAll("[data-gdelgrp]").forEach((b) => b.onclick = async () => {
        if (!confirm("حذف المجموعة نهائيًا (سيُحذف كل رسائلها وأعضائها)؟")) return;
        if (await run(supabase.from("groups").delete().eq("id", b.dataset.gdelgrp), "تم الحذف")) loadGroups();
      });
      el.querySelectorAll("[data-kick]").forEach((b) => b.onclick = async () => {
        const [gid, uid] = b.dataset.kick.split("|");
        if (await run(supabase.from("group_members").delete().eq("group_id", gid).eq("user_id", uid), "تمت الإزالة")) loadGroups();
      });
    }

    // ============ المستخدمون (تعديل + حظر + ترقية/إزالة أدمن + حذف) ============
    async function loadUsers() {
      const el = document.getElementById("tab-users");
      el.innerHTML = `
        <div class="adm-toolbar">
          <input class="input" id="u-search" placeholder="ابحث بالاسم أو ID" />
          <button class="btn ghost" id="u-refresh">تحديث</button>
        </div>
        <div id="u-list"><div class="empty">جارٍ التحميل…</div></div>`;
      const render = async () => {
        const { data: profs, error } = await supabase.from("profiles").select("*")
          .order("created_at", { ascending: false });
        const { data: roles } = await supabase.from("user_roles").select("*");
        if (error) return el.querySelector("#u-list").innerHTML = `<div class="empty">${escapeHtml(error.message)}</div>`;
        const roleMap = new Map();
        (roles || []).forEach((r) => {
          if (!roleMap.has(r.user_id)) roleMap.set(r.user_id, []);
          roleMap.get(r.user_id).push(r.role);
        });
        const q = el.querySelector("#u-search").value.trim().toLowerCase();
        const rows = (profs || []).filter((p) => !q || (p.display_name || "").toLowerCase().includes(q) || String(p.id).includes(q));
        el.querySelector("#u-list").innerHTML = rows.map((p) => {
          const isU = (roleMap.get(p.id) || []).includes("admin");
          const banned = (p.bio || "").includes("[BANNED]");
          return `
          <div class="card" style="${banned ? "opacity:.6;border:1px solid #e74c3c" : ""}">
            <div class="adm-inline">
              <div class="avatar">${(p.display_name || "?")[0].toUpperCase()}</div>
              <div style="flex:1;min-width:220px">
                <div><b>${escapeHtml(p.display_name)}</b>
                  ${isU ? '<span style="color:#ff7a1a">👑 أدمن</span>' : ""}
                  ${banned ? '<span class="adm-warn">🚫 محظور</span>' : ""}
                </div>
                <div class="adm-mono">${p.id}</div>
                <div style="font-size:12px;color:var(--muted)">${p.is_online ? "🟢 متصل" : "⚫ غير متصل"} · انضم ${timeAgo(p.created_at)}</div>
              </div>
            </div>
            <div class="adm-inline" style="margin-top:8px">
              <input class="input" data-uname="${p.id}" value="${escapeHtml(p.display_name || "")}" placeholder="الاسم" style="flex:1;min-width:160px">
              <input class="input" data-ubio="${p.id}" value="${escapeHtml(p.bio || "")}" placeholder="النبذة" style="flex:2;min-width:200px">
              <button class="btn primary" data-usave="${p.id}">حفظ</button>
            </div>
            <div class="adm-row">
              <button class="btn ghost" data-uban="${p.id}" data-banned="${banned}">${banned ? "رفع الحظر" : "حظر المستخدم"}</button>
              ${isU
                ? `<button class="btn ghost" data-demote="${p.id}">إزالة الأدمن</button>`
                : `<button class="btn primary" data-promote="${p.id}">جعله أدمن</button>`}
              <button class="btn ghost" data-udel="${p.id}">حذف الحساب (profiles)</button>
              <button class="btn ghost" data-uposts="${p.id}">حذف كل منشوراته</button>
              <button class="btn ghost" data-ucomments="${p.id}">حذف كل تعليقاته</button>
            </div>
          </div>`;
        }).join("");

        el.querySelectorAll("[data-usave]").forEach((b) => b.onclick = async () => {
          const id = b.dataset.usave;
          const display_name = el.querySelector(`[data-uname="${id}"]`).value.trim();
          const bio = el.querySelector(`[data-ubio="${id}"]`).value;
          if (await run(supabase.from("profiles").update({ display_name, bio }).eq("id", id), "تم الحفظ")) render();
        });
        el.querySelectorAll("[data-uban]").forEach((b) => b.onclick = async () => {
          const id = b.dataset.uban;
          const isBanned = b.dataset.banned === "true";
          const bioEl = el.querySelector(`[data-ubio="${id}"]`);
          let bio = bioEl.value || "";
          bio = bio.replace(/\s*\[BANNED\]\s*/g, "").trim();
          if (!isBanned) bio = ("[BANNED] " + bio).trim();
          if (await run(supabase.from("profiles").update({ bio }).eq("id", id),
              isBanned ? "تم رفع الحظر" : "تم الحظر")) render();
        });
        el.querySelectorAll("[data-promote]").forEach((b) => b.onclick = async () => {
          if (await run(supabase.from("user_roles").insert({ user_id: b.dataset.promote, role: "admin" }), "تمت الترقية")) render();
        });
        el.querySelectorAll("[data-demote]").forEach((b) => b.onclick = async () => {
          if (b.dataset.demote === user.id && !confirm("ستفقد صلاحيات الأدمن! متأكد؟")) return;
          if (await run(supabase.from("user_roles").delete().eq("user_id", b.dataset.demote).eq("role", "admin"), "تمت الإزالة")) render();
        });
        el.querySelectorAll("[data-udel]").forEach((b) => b.onclick = async () => {
          if (!confirm("حذف سجل الملف الشخصى؟ (لن يحذف حساب المصادقة)")) return;
          if (await run(supabase.from("profiles").delete().eq("id", b.dataset.udel), "تم الحذف")) render();
        });
        el.querySelectorAll("[data-uposts]").forEach((b) => b.onclick = async () => {
          if (!confirm("حذف كل منشوراته؟")) return;
          if (await run(supabase.from("posts").delete().eq("user_id", b.dataset.uposts), "تم الحذف")) render();
        });
        el.querySelectorAll("[data-ucomments]").forEach((b) => b.onclick = async () => {
          if (!confirm("حذف كل تعليقاته؟")) return;
          if (await run(supabase.from("comments").delete().eq("user_id", b.dataset.ucomments), "تم الحذف")) render();
        });
      };
      el.querySelector("#u-refresh").onclick = render;
      el.querySelector("#u-search").oninput = () => { clearTimeout(window.__us); window.__us = setTimeout(render, 250); };
      render();
    }

    // ============ إشعار للجميع ============
    document.getElementById("bc-send").onclick = async () => {
      const msg = document.getElementById("bc-msg").value.trim();
      if (!msg) return;
      const { data: users, error } = await supabase.from("profiles").select("id");
      if (error) return toast(error.message, "error");
      const actor = user?.id;
      const rows = (users || []).map((p) => ({ user_id: p.id, actor_id: actor, type: "admin", message: "📢 " + msg }));
      const { error: e2 } = await supabase.from("notifications").insert(rows);
      if (e2) toast(e2.message, "error");
      else { toast(`أُرسل لـ ${rows.length} مستخدم`, "success"); document.getElementById("bc-msg").value = ""; }
    };

    // ============ الأدمن المساعد ============
    function getAssts() {
      try { return JSON.parse(localStorage.getItem("guiguAssistants") || "[]"); } catch { return []; }
    }
    function setAssts(list) { localStorage.setItem("guiguAssistants", JSON.stringify(list)); }
    function loadAssistants() {
      const list = document.getElementById("asst-list");
      const items = getAssts();
      list.innerHTML = items.length === 0 ? '<div class="empty">لا يوجد أدمن مساعد بعد</div>' :
        items.map((a, i) => `
          <div class="card adm-inline">
            <div style="flex:1"><b>${escapeHtml(a.u)}</b>
              <span class="adm-mono">••••••</span></div>
            <button class="btn ghost" data-asst-del="${i}">حذف</button>
          </div>`).join("");
      list.querySelectorAll("[data-asst-del]").forEach((b) => b.onclick = () => {
        const arr = getAssts();
        arr.splice(Number(b.dataset.asstDel), 1);
        setAssts(arr);
        toast("تم الحذف", "success");
        loadAssistants();
      });
    }
    document.getElementById("asst-add").onclick = () => {
      const u = document.getElementById("asst-user").value.trim();
      const p = document.getElementById("asst-pass").value;
      if (!u || !p) return toast("أدخل اسم مستخدم وكلمة سر", "error");
      if (u === "admin") return toast("لا يمكن استخدام admin كاسم مساعد", "error");
      const arr = getAssts();
      if (arr.some((a) => a.u === u)) return toast("الاسم مستخدم مسبقًا", "error");
      arr.push({ u, p });
      setAssts(arr);
      document.getElementById("asst-user").value = "";
      document.getElementById("asst-pass").value = "";
      toast("تمت الإضافة", "success");
      loadAssistants();
    };
    document.getElementById("asst-export").onclick = () => {
      document.getElementById("asst-json").value = JSON.stringify(getAssts(), null, 2);
      toast("تم التصدير فى الصندوق أدناه", "success");
    };
    document.getElementById("asst-import").onclick = () => {
      try {
        const arr = JSON.parse(document.getElementById("asst-json").value || "[]");
        if (!Array.isArray(arr)) throw new Error("must be array");
        setAssts(arr.filter((a) => a && a.u && a.p));
        toast("تم الاستيراد", "success");
        loadAssistants();
      } catch (e) { toast("JSON غير صالح", "error"); }
    };

    await loadReports();
  }

  main().catch((error) => {
    console.error(error);
    document.body.innerHTML = `<div class="empty" style="padding:60px">تعذّر تشغيل لوحة الأدمن: ${window.Guigu.escapeHtml(error.message)}</div>`;
  });
})();
