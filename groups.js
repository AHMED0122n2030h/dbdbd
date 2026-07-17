// groups.js — المجموعات والدردشة الجماعية
(function () {
  "use strict";

  const { supabase, timeAgo, escapeHtml, toast, fetchProfiles } = window.Guigu;
  const { buildNavbar } = window.GuiguCommon;

  async function main() {
    const ctx = await buildNavbar("groups");
    if (!ctx) return;
    const { user } = ctx;

    const listEl = document.getElementById("group-list");
    const headerEl = document.getElementById("group-header");
    const msgsEl = document.getElementById("group-msgs");
    const formEl = document.getElementById("group-form");
    const inputEl = document.getElementById("gmsg-input");
    const newGroupEl = document.getElementById("new-group");

    let activeGroup = null;
    let channel = null;

    document.getElementById("create-group-btn").onclick = async () => {
      const name = newGroupEl.value.trim();
      if (!name) return;
      const { data, error } = await supabase.from("groups").insert({ name, created_by: user.id }).select().maybeSingle();
      if (error) return toast(error.message, "error");
      await supabase.from("group_members").insert({ group_id: data.id, user_id: user.id });
      newGroupEl.value = "";
      await loadGroups();
    };

    async function loadGroups() {
      const { data, error } = await supabase
        .from("groups")
        .select("*, group_members(user_id)")
        .order("created_at", { ascending: false });
      if (error) {
        listEl.innerHTML = `<div class="empty" style="padding:20px">${escapeHtml(error.message)}</div>`;
        return;
      }
      listEl.innerHTML = (data || []).length === 0
        ? '<div class="empty" style="padding:20px">لا توجد مجموعات بعد</div>'
        : data.map((group) => {
          const joined = (group.group_members || []).some((member) => member.user_id === user.id);
          return `
            <div class="chat-user" data-group-id="${group.id}" data-name="${escapeHtml(group.name)}">
              <div class="avatar">${(group.name || "?")[0].toUpperCase()}</div>
              <div style="flex:1">
                <div style="font-weight:600">${escapeHtml(group.name)}</div>
                <div style="font-size:12px;color:var(--muted)">${(group.group_members || []).length} عضو</div>
              </div>
              ${joined ? '<span style="color:var(--primary);font-size:12px">✓</span>' : `<button class="btn primary" data-join="${group.id}" style="padding:4px 10px;font-size:12px">انضم</button>`}
            </div>`;
        }).join("");

      listEl.querySelectorAll("[data-join]").forEach((button) => {
        button.onclick = async (event) => {
          event.stopPropagation();
          const { error: joinError } = await supabase.from("group_members").insert({ group_id: button.dataset.join, user_id: user.id });
          if (joinError) return toast(joinError.message, "error");
          await loadGroups();
        };
      });
      listEl.querySelectorAll(".chat-user").forEach((el) => {
        el.onclick = (event) => {
          if (event.target.tagName === "BUTTON") return;
          openGroup(el.dataset.groupId, el.dataset.name);
        };
      });
    }

    async function openGroup(groupId, name) {
      activeGroup = groupId;
      headerEl.textContent = `# ${name}`;
      formEl.style.display = "flex";
      document.querySelectorAll(".chat-user").forEach((el) => el.classList.toggle("active", el.dataset.groupId === groupId));
      await loadMessages();
      if (channel) supabase.removeChannel(channel);
      channel = supabase.channel(`grp:${groupId}`)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "group_messages", filter: `group_id=eq.${groupId}` }, () => loadMessages())
        .subscribe();
    }

    async function loadMessages() {
      const { data, error } = await supabase
        .from("group_messages")
        .select("*")
        .eq("group_id", activeGroup)
        .order("created_at", { ascending: true })
        .limit(200);
      if (error) {
        msgsEl.innerHTML = `<div class="empty">${escapeHtml(error.message)} (ربما لست عضوًا)</div>`;
        return;
      }
      const profiles = await fetchProfiles((data || []).map((message) => message.user_id));
      msgsEl.innerHTML = "";
      (data || []).forEach((message) => appendMessage(message, profiles.get(message.user_id)));
    }

    function appendMessage(message, profile) {
      const mine = message.user_id === user.id;
      const name = profile?.display_name || "عضو";
      const div = document.createElement("div");
      div.className = "msg" + (mine ? " mine" : "");
      div.innerHTML = `<b style="font-size:11px;opacity:.8">${escapeHtml(name)}</b><div>${escapeHtml(message.content)}</div><div class="t">${timeAgo(message.created_at)}</div>`;
      msgsEl.appendChild(div);
      msgsEl.scrollTop = msgsEl.scrollHeight;
    }

    formEl.onsubmit = async (event) => {
      event.preventDefault();
      const content = inputEl.value.trim();
      if (!content || !activeGroup) return;
      inputEl.value = "";
      const { error } = await supabase.from("group_messages").insert({ group_id: activeGroup, user_id: user.id, content });
      if (error) toast(error.message, "error");
    };

    await loadGroups();
    supabase.channel("groups-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "groups" }, () => loadGroups())
      .on("postgres_changes", { event: "*", schema: "public", table: "group_members" }, () => loadGroups())
      .subscribe();
  }

  main().catch((error) => {
    console.error(error);
    const listEl = document.getElementById("group-list");
    if (listEl) listEl.innerHTML = `<div class="empty" style="padding:20px">تعذّر تشغيل المجموعات: ${window.Guigu.escapeHtml(error.message)}</div>`;
  });
})();
