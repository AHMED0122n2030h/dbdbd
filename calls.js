// calls.js — مكالمات صوتية/فيديو جماعية حتى 20 مشترك
// يعتمد على WebRTC (mesh) + Supabase Realtime (broadcast) للإشارة signaling.
// لا يحتاج جداول قاعدة بيانات إضافية.

(function () {
  "use strict";

  const MAX_PEERS = 20;
  const ICE_SERVERS = [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    { urls: "stun:stun.cloudflare.com:3478" },
  ];

  const state = {
    user: null,
    myId: null,
    myName: "أنا",
    roomCode: null,
    mode: "video", // "video" | "audio"
    channel: null,
    localStream: null,
    peers: new Map(), // peerId -> { pc, name, videoEl }
    micOn: true,
    camOn: true,
  };

  const $ = (id) => document.getElementById(id);

  function genCode() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let s = "";
    for (let i = 0; i < 6; i++) s += chars[Math.floor(Math.random() * chars.length)];
    return s;
  }

  function normalizeCode(c) {
    return String(c || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  }

  function setLobbyMsg(msg, isError) {
    const el = $("lobby-msg");
    el.textContent = msg || "";
    el.style.color = isError ? "#c0392b" : "#0b5cff";
  }

  function tile(peerId, name, isSelf) {
    const grid = $("videos-grid");
    let el = document.getElementById("tile-" + peerId);
    if (el) return el;
    el = document.createElement("div");
    el.className = "video-tile";
    el.id = "tile-" + peerId;
    el.innerHTML = `
      <video autoplay playsinline ${isSelf ? "muted" : ""}></video>
      <div class="label">${escapeHtml(name || "مستخدم")}${isSelf ? " (أنت)" : ""}</div>
    `;
    grid.appendChild(el);
    return el;
  }

  function escapeHtml(s) {
    return String(s || "").replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }

  function updatePeerCount() {
    $("peer-count").textContent = String(state.peers.size + 1);
  }

  async function getMedia(mode) {
    const constraints = mode === "audio"
      ? { audio: true, video: false }
      : { audio: true, video: { width: { ideal: 640 }, height: { ideal: 480 } } };
    try {
      return await navigator.mediaDevices.getUserMedia(constraints);
    } catch (e) {
      // fallback إلى صوت فقط لو الكاميرا مرفوضة
      if (mode === "video") {
        try { return await navigator.mediaDevices.getUserMedia({ audio: true, video: false }); }
        catch (e2) { throw e2; }
      }
      throw e;
    }
  }

  function createPeer(peerId, peerName, initiator) {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });

    state.localStream.getTracks().forEach((t) => pc.addTrack(t, state.localStream));

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        state.channel.send({
          type: "broadcast",
          event: "signal",
          payload: { to: peerId, from: state.myId, kind: "ice", data: ev.candidate }
        });
      }
    };

    pc.ontrack = (ev) => {
      const el = tile(peerId, peerName, false);
      const video = el.querySelector("video");
      if (video.srcObject !== ev.streams[0]) video.srcObject = ev.streams[0];
    };

    pc.onconnectionstatechange = () => {
      if (["failed", "closed", "disconnected"].includes(pc.connectionState)) {
        // نتركها للاختفاء عند حدث leave
      }
    };

    const entry = { pc, name: peerName };
    state.peers.set(peerId, entry);
    tile(peerId, peerName, false);
    updatePeerCount();

    if (initiator) {
      (async () => {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        state.channel.send({
          type: "broadcast", event: "signal",
          payload: { to: peerId, from: state.myId, name: state.myName, kind: "offer", data: offer }
        });
      })();
    }

    return entry;
  }

  async function handleSignal(msg) {
    const { to, from, kind, data, name } = msg;
    if (to !== state.myId) return;
    if (from === state.myId) return;

    let entry = state.peers.get(from);

    if (kind === "offer") {
      if (!entry) entry = createPeer(from, name || "مستخدم", false);
      await entry.pc.setRemoteDescription(new RTCSessionDescription(data));
      const answer = await entry.pc.createAnswer();
      await entry.pc.setLocalDescription(answer);
      state.channel.send({
        type: "broadcast", event: "signal",
        payload: { to: from, from: state.myId, name: state.myName, kind: "answer", data: answer }
      });
    } else if (kind === "answer") {
      if (entry) await entry.pc.setRemoteDescription(new RTCSessionDescription(data));
    } else if (kind === "ice") {
      if (entry) {
        try { await entry.pc.addIceCandidate(new RTCIceCandidate(data)); }
        catch (e) { console.warn("ICE add failed", e); }
      }
    }
  }

  function removePeer(peerId) {
    const entry = state.peers.get(peerId);
    if (!entry) return;
    try { entry.pc.close(); } catch (e) {}
    state.peers.delete(peerId);
    const el = document.getElementById("tile-" + peerId);
    if (el) el.remove();
    updatePeerCount();
  }

  async function joinRoom(code, mode) {
    state.roomCode = code;
    state.mode = mode;
    state.myId = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random());

    try {
      state.localStream = await getMedia(mode);
    } catch (e) {
      setLobbyMsg("تعذّر الوصول إلى الميكروفون/الكاميرا: " + (e.message || e), true);
      return;
    }

    $("lobby").style.display = "none";
    $("in-call").style.display = "block";
    $("active-code").textContent = code;

    // البلاطة الخاصة بي
    const myTile = tile(state.myId, state.myName + " ✓", true);
    myTile.querySelector("video").srcObject = state.localStream;

    // قناة Realtime للإشارة
    const channel = window.supabase.channel("call:" + code, {
      config: { broadcast: { self: false }, presence: { key: state.myId } }
    });
    state.channel = channel;

    channel.on("broadcast", { event: "signal" }, ({ payload }) => handleSignal(payload));
    channel.on("broadcast", { event: "leave" }, ({ payload }) => {
      if (payload && payload.from) removePeer(payload.from);
    });

    channel.on("presence", { event: "sync" }, () => {
      const stateObj = channel.presenceState();
      const ids = Object.keys(stateObj).filter((k) => k !== state.myId);
      if (ids.length + 1 > MAX_PEERS) {
        setLobbyMsg("الغرفة ممتلئة (الحد الأقصى 20)", true);
        leaveRoom();
        return;
      }
    });

    channel.on("presence", { event: "join" }, ({ key, newPresences }) => {
      if (key === state.myId) return;
      if (state.peers.has(key)) return;
      if (state.peers.size + 1 >= MAX_PEERS) return;
      // المنضم الجديد يبادر بالعروض إلى الأقدم — قاعدة: من كان في الغرفة يرسل offer للجديد
      // نستخدم مقارنة المعرّفات لتقرير من المبادر (المعرّف الأصغر يبادر)
      const initiator = state.myId < key;
      const name = (newPresences && newPresences[0] && newPresences[0].name) || "مستخدم";
      createPeer(key, name, initiator);
    });

    channel.on("presence", { event: "leave" }, ({ key }) => {
      removePeer(key);
    });

    await channel.subscribe(async (status) => {
      if (status === "SUBSCRIBED") {
        await channel.track({ id: state.myId, name: state.myName, joined_at: Date.now() });
        setLobbyMsg("");
      }
    });
  }

  async function leaveRoom() {
    try {
      if (state.channel) {
        state.channel.send({ type: "broadcast", event: "leave", payload: { from: state.myId } });
        await state.channel.unsubscribe();
      }
    } catch (e) {}
    state.channel = null;

    for (const [id] of state.peers) removePeer(id);

    if (state.localStream) {
      state.localStream.getTracks().forEach((t) => t.stop());
      state.localStream = null;
    }
    $("videos-grid").innerHTML = "";
    $("in-call").style.display = "none";
    $("lobby").style.display = "block";
    state.roomCode = null;
  }

  function toggleMic() {
    if (!state.localStream) return;
    state.micOn = !state.micOn;
    state.localStream.getAudioTracks().forEach((t) => (t.enabled = state.micOn));
    $("toggle-mic").textContent = state.micOn ? "🎤 كتم الصوت" : "🔇 تشغيل الصوت";
  }

  function toggleCam() {
    if (!state.localStream) return;
    const vids = state.localStream.getVideoTracks();
    if (!vids.length) return;
    state.camOn = !state.camOn;
    vids.forEach((t) => (t.enabled = state.camOn));
    $("toggle-cam").textContent = state.camOn ? "📷 إيقاف الكاميرا" : "🎥 تشغيل الكاميرا";
  }

  async function init() {
    if (typeof requireUser === "function") {
      state.user = await requireUser();
      if (!state.user) return;
    }
    if (typeof mountNavbar === "function") await mountNavbar("calls");

    state.myName = (state.user && (state.user.user_metadata?.full_name || state.user.email)) || "مستخدم";

    $("create-btn").addEventListener("click", () => {
      $("room-code").value = genCode();
      setLobbyMsg("تم إنشاء كود جديد. شاركه مع الآخرين ثم اضغط دخول الغرفة.");
    });

    $("join-btn").addEventListener("click", async () => {
      const code = normalizeCode($("room-code").value);
      if (code.length < 4) { setLobbyMsg("أدخل كود صحيح (4 أحرف على الأقل).", true); return; }
      const mode = $("call-mode").value;
      await joinRoom(code, mode);
    });

    $("toggle-mic").addEventListener("click", toggleMic);
    $("toggle-cam").addEventListener("click", toggleCam);
    $("leave-btn").addEventListener("click", leaveRoom);

    window.addEventListener("beforeunload", () => {
      if (state.channel) {
        try { state.channel.send({ type: "broadcast", event: "leave", payload: { from: state.myId } }); } catch (e) {}
      }
    });

    // دعم كود مسبق في الرابط: calls.html?code=XXXX&mode=audio
    const params = new URLSearchParams(location.search);
    const pre = normalizeCode(params.get("code"));
    if (pre) {
      $("room-code").value = pre;
      if (params.get("mode") === "audio") $("call-mode").value = "audio";
      setLobbyMsg("كود جاهز — اضغط دخول الغرفة.");
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
