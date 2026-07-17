// chat.js — الدردشة الخاصة
(function () {
  "use strict";

  const { supabase, timeAgo, escapeHtml, fetchProfiles, toast } = window.Guigu;
  const { buildNavbar, createNotification } = window.GuiguCommon;

  async function main() {
    const ctx = await buildNavbar("chat");
    if (!ctx) return;
    const { user } = ctx;

    const userListEl = document.getElementById("user-list");
    const headerEl = document.getElementById("chat-header");
    const messagesEl = document.getElementById("messages");
    const formEl = document.getElementById("chat-form");
    const inputEl = document.getElementById("msg-input");

    let activePeer = null;
    let msgChannel = null;

    async function loadUsers() {
      const { data, error } = await supabase
        .from("profiles")
        .select("id, display_name, avatar_url, is_online, last_seen")
        .neq("id", user.id)
        .order("is_online", { ascending: false });
      if (error) {
        userListEl.innerHTML = `<div class="empty" style="padding:20px">${escapeHtml(error.message)}</div>`;
        return;
      }
      userListEl.innerHTML = (data || []).length === 0
        ? '<div class="empty" style="padding:20px">لا يوجد مستخدمون آخرون بعد</div>'
        : data.map((profile) => {
          const initial = (profile.display_name || "?")[0].toUpperCase();
          const avatar = profile.avatar_url ? `<img src="${escapeHtml(profile.avatar_url)}" alt="">` : initial;
          return `
            <div class="chat-user" data-user-id="${profile.id}" data-name="${escapeHtml(profile.display_name)}">
              <div class="avatar">${avatar}</div>
              <div style="flex:1">
                <div style="font-weight:600">${escapeHtml(profile.display_name)}</div>
                <div style="font-size:12px;color:var(--muted)">${profile.is_online ? "متصل الآن" : timeAgo(profile.last_seen)}</div>
              </div>
              <div class="status-dot ${profile.is_online ? "online" : ""}"></div>
            </div>`;
        }).join("");
      userListEl.querySelectorAll(".chat-user").forEach((el) => {
        el.onclick = () => openChat(el.dataset.userId, el.dataset.name);
      });
    }

    async function openChat(peerId, peerName) {
      activePeer = peerId;
      document.querySelectorAll(".chat-user").forEach((el) => el.classList.toggle("active", el.dataset.userId === peerId));
      headerEl.textContent = `الدردشة مع ${peerName}`;
      formEl.style.display = "flex";
      await loadMessages();

      if (msgChannel) supabase.removeChannel(msgChannel);
      msgChannel = supabase.channel(`dm:${user.id}:${peerId}`)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, (payload) => {
          const message = payload.new;
          if ((message.sender_id === user.id && message.receiver_id === peerId) ||
              (message.sender_id === peerId && message.receiver_id === user.id)) {
            appendMessage(message);
          }
        })
        .subscribe();
    }

    async function loadMessages() {
      const { data, error } = await supabase
        .from("messages")
        .select("*")
        .or(`and(sender_id.eq.${user.id},receiver_id.eq.${activePeer}),and(sender_id.eq.${activePeer},receiver_id.eq.${user.id})`)
        .order("created_at", { ascending: true })
        .limit(200);
      messagesEl.innerHTML = "";
      if (error) {
        messagesEl.innerHTML = `<div class="empty">${escapeHtml(error.message)}</div>`;
        return;
      }
      (data || []).forEach(appendMessage);
    }

    function appendMessage(message) {
      const mine = message.sender_id === user.id;
      const div = document.createElement("div");
      div.className = "msg" + (mine ? " mine" : "");
      div.innerHTML = `<div>${escapeHtml(message.content)}</div><div class="t">${timeAgo(message.created_at)}</div>`;
      messagesEl.appendChild(div);
      messagesEl.scrollTop = messagesEl.scrollHeight;
    }

    formEl.onsubmit = async (event) => {
      event.preventDefault();
      const content = inputEl.value.trim();
      if (!content || !activePeer) return;
      inputEl.value = "";
      const { error } = await supabase.from("messages").insert({ sender_id: user.id, receiver_id: activePeer, content });
      if (error) return toast(error.message, "error");
      await createNotification(activePeer, user.id, "message", "لديك رسالة جديدة 💬");
    };

    await loadUsers();
    supabase.channel("profiles-online")
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "profiles" }, () => loadUsers())
      .subscribe();
  }

  main().catch((error) => {
    console.error(error);
    const messagesEl = document.getElementById("messages");
    if (messagesEl) messagesEl.innerHTML = `<div class="empty">تعذّر تشغيل الدردشة: ${window.Guigu.escapeHtml(error.message)}</div>`;
  });
})();
