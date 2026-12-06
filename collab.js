/*
 * Docs collaboration layer.
 *
 * Two transports are supported:
 *   1. Supabase (recommended) when PAPERDOCS_CONFIG has a URL and anon key.
 *      A single `rooms` table stores the document, presence, permissions and
 *      party state as JSON. The app polls that row and writes optimistic
 *      revision-checked updates.
 *   2. Local demo rooms using localStorage + BroadcastChannel. These work
 *      between tabs and windows in the same browser with no setup.
 *
 * The API is intentionally small so a different backend can be added later.
 */
(() => {
  "use strict";

  const CONFIG = window.PAPERDOCS_CONFIG || {};
  const SUPABASE_URL = String(CONFIG.supabaseUrl || "").replace(/\/+$/, "").replace(/\/rest\/v1$/i, "");
  const SUPABASE_KEY = String(CONFIG.supabaseAnonKey || "");
  const REMOTE = Boolean(SUPABASE_URL && SUPABASE_KEY);
  const POLL_MS = Math.max(700, Number(CONFIG.pollMs) || 1400);
  const HEARTBEAT_MS = Math.max(4000, Number(CONFIG.heartbeatMs) || 9000);

  const LOCAL_ROOMS_KEY = "paperdocs.rooms.v1";
  const IDENTITY_KEY = "paperdocs.identity.v1";
  const OWNER_TOKENS_KEY = "paperdocs.ownerTokens.v1";
  const SESSION_ID_KEY = "paperdocs.sessionId.v1";
  const CHANNEL_NAME = "paperdocs-collab.v1";
  const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const COLORS = ["#1a73e8", "#188038", "#d93025", "#f29900", "#9334e6", "#007b83", "#c5221f", "#5f6368"];

  const listeners = new Set();
  let session = null;
  let pollTimer = null;
  let heartbeatTimer = null;
  let lastHeartbeatAt = 0;
  let remoteErrorShown = false;
  let channel = null;

  /* -------------------------------------------------------------- utilities */

  function uid(prefix = "id") {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    return prefix + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
  }

  function randomCode(length = 6) {
    let out = "";
    if (window.crypto && window.crypto.getRandomValues) {
      const bytes = new Uint8Array(length);
      window.crypto.getRandomValues(bytes);
      for (let i = 0; i < length; i++) out += ALPHABET[bytes[i] % ALPHABET.length];
    } else {
      for (let i = 0; i < length; i++) out += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
    }
    return out;
  }

  function clone(value) {
    if (value == null) return value;
    try {
      return JSON.parse(JSON.stringify(value));
    } catch (error) {
      return null;
    }
  }

  function storeFor(key) {
    // In the local demo every tab is its own guest, so identity and owner
    // tokens live in sessionStorage. Remote rooms use durable localStorage.
    if (!REMOTE && (key === IDENTITY_KEY || key === OWNER_TOKENS_KEY)) {
      return window.sessionStorage;
    }
    return window.localStorage;
  }

  function readJSON(key, fallback) {
    try {
      const raw = storeFor(key).getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (error) {
      return fallback;
    }
  }

  function writeJSON(key, value) {
    try {
      storeFor(key).setItem(key, JSON.stringify(value));
      return true;
    } catch (error) {
      return false;
    }
  }

  function normalizeCode(value) {
    return String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10);
  }

  function emit(type, detail = {}) {
    const event = { type, ...detail };
    listeners.forEach((listener) => {
      try {
        listener(event);
      } catch (error) {
        console.error("Collaboration listener failed", error);
      }
    });
  }

  function on(listener) {
    if (typeof listener !== "function") return () => {};
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  /* --------------------------------------------------------------- identity */

  function loadIdentity() {
    const stored = readJSON(IDENTITY_KEY, null);
    if (stored && stored.id && stored.name) return stored;
    const id = uid("user");
    const name = "Guest " + String(Math.floor(1000 + Math.random() * 9000));
    const identity = {
      id,
      name,
      color: COLORS[Math.floor(Math.random() * COLORS.length)]
    };
    writeJSON(IDENTITY_KEY, identity);
    return identity;
  }

  let identity = loadIdentity();

  function sessionId() {
    try {
      let id = sessionStorage.getItem(SESSION_ID_KEY);
      if (!id) {
        id = uid("client");
        sessionStorage.setItem(SESSION_ID_KEY, id);
      }
      return id;
    } catch (error) {
      if (!window.__paperDocsFallbackClientId) {
        window.__paperDocsFallbackClientId = uid("client");
      }
      return window.__paperDocsFallbackClientId;
    }
  }

  const CLIENT_ID = sessionId();

  function updateProfile(name, accountId) {
    const clean = String(name || "").trim().slice(0, 60);
    const nextAccount = accountId === undefined ? (identity.accountId || "") : String(accountId || "");
    if (!clean && nextAccount === (identity.accountId || "")) return identity;
    identity = { ...identity, name: clean || identity.name, accountId: nextAccount };
    writeJSON(IDENTITY_KEY, identity);
    if (session && clean) {
      mutateCurrentRoom((room) => {
        const member = room.members.find((item) => item.id === CLIENT_ID);
        if (member) member.name = clean;
        if (room.party) {
          if (room.party.hostId === CLIENT_ID) room.party.hostAccountId = nextAccount;
          const partyMember = room.party.members.find((item) => item.id === CLIENT_ID);
          if (partyMember) {
            partyMember.name = clean || partyMember.name;
            partyMember.accountId = nextAccount;
          }
        }
      }).catch(() => {});
    }
    emit("profile", { identity });
    return identity;
  }

  /* ---------------------------------------------------------------- rooms */

  function normalizeMember(raw) {
    const member = raw && typeof raw === "object" ? raw : {};
    return {
      id: String(member.id || ""),
      name: String(member.name || "Guest").slice(0, 60),
      color: String(member.color || COLORS[0]),
      role: ["owner", "editor", "viewer"].includes(member.role) ? member.role : "editor",
      lastSeen: Number(member.lastSeen) || Date.now(),
      joinedAt: Number(member.joinedAt) || Date.now()
    };
  }

  function normalizePartyMember(raw) {
    const member = raw && typeof raw === "object" ? raw : {};
    return {
      id: String(member.id || ""),
      accountId: String(member.accountId || ""),
      name: String(member.name || "Guest").slice(0, 60),
      ready: Boolean(member.ready),
      playerIndex: Number.isFinite(Number(member.playerIndex)) ? Number(member.playerIndex) : -1,
      joinedAt: Number(member.joinedAt) || Date.now()
    };
  }

  function normalizeRemotePlay(raw) {
    if (!raw || typeof raw !== "object") return null;
    const description = (value, type) => {
      if (!value || value.type !== type || typeof value.sdp !== "string") return null;
      return { type, sdp: value.sdp.slice(0, 40000) };
    };
    return {
      requestId: String(raw.requestId || "").slice(0, 80),
      requesterId: String(raw.requesterId || "").slice(0, 100),
      mode: raw.mode === "control" ? "control" : "view",
      status: ["pending", "accepted", "declined"].includes(raw.status) ? raw.status : "pending",
      offer: description(raw.offer, "offer"),
      answer: description(raw.answer, "answer")
    };
  }

  function normalizePartyHostView(raw) {
    if (!raw || typeof raw !== "object") return null;
    if (raw.type === "game" && raw.gameId) {
      return { type: "game", gameId: String(raw.gameId).slice(0, 100) };
    }
    if (raw.type === "tab" && raw.tabId) {
      return { type: "tab", tabId: String(raw.tabId).slice(0, 100) };
    }
    return null;
  }

  function normalizeParty(raw) {
    if (!raw || typeof raw !== "object") return null;
    return {
      id: String(raw.id || uid("party")),
      gameId: String(raw.gameId || ""),
      gameName: String(raw.gameName || "Game").slice(0, 120),
      maxPlayers: raw.maxPlayers === "unlimited" || raw.maxPlayers === 0
        ? 0
        : Math.max(1, Math.min(100, Number(raw.maxPlayers) || 2)),
      hostId: String(raw.hostId || ""),
      hostAccountId: String(raw.hostAccountId || ""),
      status: raw.status === "playing" ? "playing" : "lobby",
      members: Array.isArray(raw.members) ? raw.members.map(normalizePartyMember).filter((member) => member.id) : [],
      settings: {
        pageLock: Boolean(raw.settings && raw.settings.pageLock),
        allowMemberInvites: Boolean(raw.settings && raw.settings.allowMemberInvites),
        requireJoinApproval: !raw.settings || raw.settings.requireJoinApproval !== false,
        allowScreenViewing: !raw.settings || raw.settings.allowScreenViewing !== false,
        allowRemoteControl: !raw.settings || raw.settings.allowRemoteControl !== false
      },
      hostView: normalizePartyHostView(raw.hostView),
      remotePlay: normalizeRemotePlay(raw.remotePlay),
      scores: raw.scores && typeof raw.scores === "object" ? clone(raw.scores) : {},
      game: raw.game && typeof raw.game === "object" ? clone(raw.game) : null,
      gameUpdatedBy: String(raw.gameUpdatedBy || ""),
      createdAt: Number(raw.createdAt) || Date.now(),
      updatedAt: Number(raw.updatedAt) || Date.now()
    };
  }

  function normalizeRoom(raw, code) {
    const room = raw && typeof raw === "object" ? raw : {};
    return {
      code: normalizeCode(room.code || code),
      title: String(room.title || "Shared document").slice(0, 300),
      ownerId: String(room.ownerId || ""),
      ownerToken: String(room.ownerToken || ""),
      ownerAccountId: String(room.ownerAccountId || ""),
      defaultRole: room.defaultRole === "viewer" ? "viewer" : "editor",
      members: Array.isArray(room.members) ? room.members.map(normalizeMember).filter((member) => member.id) : [],
      doc: room.doc && typeof room.doc === "object" ? clone(room.doc) : null,
      party: normalizeParty(room.party),
      revision: Math.max(1, Number(room.revision) || 1),
      updatedAt: Number(room.updatedAt) || Date.now()
    };
  }

  function memberForSelf(room, role) {
    return {
      id: CLIENT_ID,
      name: identity.name,
      color: identity.color,
      role,
      lastSeen: Date.now(),
      joinedAt: Date.now()
    };
  }

  function touchMember(room, role) {
    const token = readJSON(OWNER_TOKENS_KEY, {})[room.code];
    const isOwner = Boolean(
      (token && room.ownerToken && token === room.ownerToken) ||
      (room.ownerAccountId && identity.accountId && room.ownerAccountId === identity.accountId)
    );
    let member = room.members.find((item) => item.id === CLIENT_ID);
    if (!member) {
      member = memberForSelf(room, isOwner ? "owner" : (role || room.defaultRole));
      room.members.push(member);
    } else {
      member.name = identity.name;
      member.color = identity.color;
      member.lastSeen = Date.now();
      if (isOwner) member.role = "owner";
    }
    return member;
  }

  function activeMembers(room) {
    const cutoff = Date.now() - 45 * 1000;
    return (room.members || []).filter((member) => member.lastSeen >= cutoff || member.role === "owner");
  }

  /* --------------------------------------------------------------- local DB */

  function readLocalRooms() {
    const rooms = readJSON(LOCAL_ROOMS_KEY, {});
    if (!rooms || typeof rooms !== "object") return {};
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    let changed = false;
    Object.keys(rooms).forEach((code) => {
      if (!rooms[code] || Number(rooms[code].updatedAt) < cutoff) {
        delete rooms[code];
        changed = true;
      }
    });
    if (changed) writeJSON(LOCAL_ROOMS_KEY, rooms);
    return rooms;
  }

  function writeLocalRooms(rooms) {
    writeJSON(LOCAL_ROOMS_KEY, rooms);
    announce("rooms");
  }

  function localRoom(code) {
    const rooms = readLocalRooms();
    return rooms[code] ? normalizeRoom(rooms[code], code) : null;
  }

  function saveLocalRoom(room) {
    const rooms = readLocalRooms();
    rooms[room.code] = room;
    writeLocalRooms(rooms);
  }

  function mutateLocalRoom(code, mutator) {
    const rooms = readLocalRooms();
    const stored = rooms[code];
    if (!stored) throw new Error("This room no longer exists.");
    const room = normalizeRoom(stored, code);
    const result = mutator(room);
    if (result === false) return room;
    room.updatedAt = Date.now();
    room.revision = Math.max(1, Number(room.revision) || 1) + 1;
    rooms[code] = room;
    writeLocalRooms(rooms);
    return room;
  }

  function announce(kind, code) {
    if (!channel) return;
    try {
      channel.postMessage({ kind, code, at: Date.now(), from: CLIENT_ID });
    } catch (error) {
      // BroadcastChannel is best effort.
    }
  }

  function openChannel() {
    if (channel || typeof BroadcastChannel !== "function") return;
    try {
      channel = new BroadcastChannel(CHANNEL_NAME);
      channel.addEventListener("message", (event) => {
        if (!session || session.remote) return;
        const data = event.data || {};
        if (data.from === CLIENT_ID) return;
        if (data.code && data.code !== session.code) return;
        refreshLocalSession();
      });
    } catch (error) {
      channel = null;
    }
  }

  /* -------------------------------------------------------------- supabase */

  const remoteHeaders = {
    apikey: SUPABASE_KEY,
    Authorization: "Bearer " + SUPABASE_KEY,
    "Content-Type": "application/json",
    "Cache-Control": "no-cache"
  };

  function roomEndpoint(code) {
    return SUPABASE_URL + "/rest/v1/rooms?code=eq." + encodeURIComponent(code) + "&select=*&limit=1";
  }

  async function fetchRemoteRow(code) {
    const response = await fetch(roomEndpoint(code), {
      headers: remoteHeaders,
      cache: "no-store"
    });
    if (!response.ok) {
      throw new Error("Room lookup failed (" + response.status + ")");
    }
    const rows = await response.json();
    return Array.isArray(rows) && rows.length ? rows[0] : null;
  }

  function remoteStateFromRow(row, code) {
    const state = normalizeRoom(row && row.state, code);
    state.revision = Math.max(1, Number(row && row.revision) || state.revision || 1);
    return state;
  }

  async function insertRemoteRoom(room) {
    const response = await fetch(SUPABASE_URL + "/rest/v1/rooms", {
      method: "POST",
      headers: { ...remoteHeaders, Prefer: "return=representation" },
      body: JSON.stringify({
        code: room.code,
        state: room,
        revision: room.revision,
        owner_id: room.ownerId,
        updated_at: new Date().toISOString()
      })
    });
    if (!response.ok) {
      const text = await response.text().catch(() => "");
      const error = new Error("Could not create room (" + response.status + ")");
      error.status = response.status;
      error.body = text;
      throw error;
    }
    const rows = await response.json();
    return Array.isArray(rows) && rows.length ? rows[0] : null;
  }

  async function mutateRemoteRoom(code, mutator) {
    let lastError = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      let row;
      try {
        row = await fetchRemoteRow(code);
      } catch (error) {
        lastError = error;
        await wait(220 + attempt * 260);
        continue;
      }
      if (!row) throw new Error("This room no longer exists.");
      const room = remoteStateFromRow(row, code);
      const result = mutator(room);
      if (result === false) return room;
      room.updatedAt = Date.now();
      room.revision = Math.max(1, Number(row.revision) || 1) + 1;
      let response;
      try {
        response = await fetch(SUPABASE_URL + "/rest/v1/rooms?code=eq." + encodeURIComponent(code) + "&revision=eq." + encodeURIComponent(String(row.revision)), {
          method: "PATCH",
          headers: { ...remoteHeaders, Prefer: "return=representation" },
          body: JSON.stringify({
            state: room,
            revision: room.revision,
            updated_at: new Date().toISOString()
          })
        });
      } catch (error) {
        lastError = error;
        await wait(220 + attempt * 260);
        continue;
      }
      if (response.ok) {
        const rows = await response.json().catch(() => []);
        if (Array.isArray(rows) && rows.length) {
          return remoteStateFromRow(rows[0], code);
        }
      } else {
        lastError = new Error("Room update failed (" + response.status + ")");
      }
      await wait(180 + attempt * 240);
    }
    throw lastError || new Error("Could not update the shared room.");
  }

  function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function deleteRemoteRoom(code) {
    return fetch(SUPABASE_URL + "/rest/v1/rooms?code=eq." + encodeURIComponent(code), {
      method: "DELETE",
      headers: remoteHeaders
    });
  }

  /* --------------------------------------------------------------- sessions */

  function stopTimers() {
    clearInterval(pollTimer);
    clearInterval(heartbeatTimer);
    pollTimer = null;
    heartbeatTimer = null;
  }

  function snapshotSignature(room) {
    return {
      doc: JSON.stringify(room && room.doc),
      members: JSON.stringify(room && room.members),
      party: JSON.stringify(room && room.party)
    };
  }

  function trackRoom(room) {
    if (!session) return;
    session.room = room;
    session.signature = snapshotSignature(room);
    session.revision = room ? room.revision : 0;
  }

  function beginSession({ room, role, remote }) {
    stopTimers();
    session = {
      code: room.code,
      remote: Boolean(remote),
      role: role === "owner" || role === "viewer" ? role : "editor",
      room: null,
      signature: null,
      revision: 0
    };
    trackRoom(room);
    openChannel();
    startTimers();
    emit("sync", { room, role: session.role });
  }

  function endSession(reason = "left") {
    const old = session;
    stopTimers();
    session = null;
    if (old) emit("session-end", { reason, code: old.code });
  }

  function notifyRoom(room) {
    if (!session || !room) return;
    const signature = snapshotSignature(room);
    const previous = session.signature || {};
    const member = room.members.find((item) => item.id === CLIENT_ID);

    if (!member) {
      emit("kicked", { room });
      endSession("removed");
      return;
    }

    const docChanged = signature.doc !== previous.doc;
    const membersChanged = signature.members !== previous.members;
    const partyChanged = signature.party !== previous.party;
    const roleChanged = member.role !== session.role;

    session.room = room;
    session.signature = signature;
    session.revision = room.revision;

    if (!previous.doc) {
      emit("sync", { room, role: session.role });
      return;
    }
    if (membersChanged) emit("members", { room });
    if (docChanged) emit("doc", { room, doc: room.doc });
    if (partyChanged) emit("party", { room, party: room.party });
    if (roleChanged) {
      session.role = member.role;
      emit("role", { room, role: member.role });
    }
  }

  async function pollRemote() {
    if (!session || !session.remote) return;
    try {
      const row = await fetchRemoteRow(session.code);
      if (!row) {
        emit("closed", { room: null });
        endSession("closed");
        return;
      }
      remoteErrorShown = false;
      notifyRoom(remoteStateFromRow(row, session.code));
    } catch (error) {
      if (!remoteErrorShown) {
        remoteErrorShown = true;
        emit("offline", { message: error.message });
      }
    }
  }

  function refreshLocalSession() {
    if (!session || session.remote) return;
    const room = localRoom(session.code);
    if (!room) {
      emit("closed", { room: null });
      endSession("closed");
      return;
    }
    notifyRoom(room);
  }

  function heartbeat() {
    if (!session) return;
    if (Date.now() - lastHeartbeatAt < HEARTBEAT_MS) return;
    lastHeartbeatAt = Date.now();
    const updater = (room) => {
      const member = room.members.find((item) => item.id === CLIENT_ID);
      if (member) {
        member.lastSeen = Date.now();
        member.name = identity.name;
      }
    };
    const promise = session.remote
      ? mutateRemoteRoom(session.code, updater)
      : Promise.resolve(mutateLocalRoom(session.code, updater));
    promise.then((room) => {
      if (session && room) trackRoom(room);
    }).catch(() => {});
  }

  function startTimers() {
    lastHeartbeatAt = 0;
    const interval = session.remote ? POLL_MS : 1000;
    pollTimer = setInterval(() => {
      if (session && session.remote) pollRemote();
      else refreshLocalSession();
    }, interval);
    heartbeatTimer = setInterval(heartbeat, Math.min(HEARTBEAT_MS, interval * 2));
    setTimeout(heartbeat, 1200);
  }

  /* --------------------------------------------------------------- room API */

  async function createRoom({ doc, title, defaultRole = "editor" } = {}) {
    if (session) await leaveRoom({ silent: true });
    const codeLength = REMOTE ? 6 : 6;
    let room = null;
    if (REMOTE) {
      for (let attempt = 0; attempt < 6; attempt++) {
        const code = randomCode(codeLength);
        const ownerToken = uid("owner");
        const member = memberForSelf(null, "owner");
        room = normalizeRoom({
          code,
          title: title || (doc && doc.title) || "Shared document",
          ownerId: CLIENT_ID,
          ownerToken,
          ownerAccountId: identity.accountId || "",
          defaultRole: defaultRole === "viewer" ? "viewer" : "editor",
          members: [member],
          doc: clone(doc),
          party: null,
          revision: 1,
          updatedAt: Date.now()
        }, code);
        try {
          const row = await insertRemoteRoom(room);
          const tokens = readJSON(OWNER_TOKENS_KEY, {});
          tokens[code] = ownerToken;
          writeJSON(OWNER_TOKENS_KEY, tokens);
          const stored = row ? remoteStateFromRow(row, code) : room;
          beginSession({ room: stored, role: "owner", remote: true });
          return { room: stored, role: "owner", code };
        } catch (error) {
          if (error.status === 409 || /duplicate|unique/i.test(error.body || "")) continue;
          throw error;
        }
      }
      throw new Error("Could not create a unique room code. Try again.");
    }

    const rooms = readLocalRooms();
    let code = "";
    do {
      code = randomCode(codeLength);
    } while (rooms[code]);
    const ownerToken = uid("owner");
    room = normalizeRoom({
      code,
      title: title || (doc && doc.title) || "Shared document",
      ownerId: CLIENT_ID,
      ownerToken,
      ownerAccountId: identity.accountId || "",
      defaultRole: defaultRole === "viewer" ? "viewer" : "editor",
      members: [memberForSelf(null, "owner")],
      doc: clone(doc),
      party: null,
      revision: 1,
      updatedAt: Date.now()
    }, code);
    saveLocalRoom(room);
    const tokens = readJSON(OWNER_TOKENS_KEY, {});
    tokens[code] = ownerToken;
    writeJSON(OWNER_TOKENS_KEY, tokens);
    beginSession({ room, role: "owner", remote: false });
    return { room, role: "owner", code };
  }

  async function joinRoom(codeValue, { silent = false } = {}) {
    const code = normalizeCode(codeValue);
    if (!code || code.length < 4) throw new Error("Enter a valid room code.");
    if (session && session.code === code) {
      return { room: session.room, role: session.role, code, alreadyJoined: true };
    }
    if (session) await leaveRoom({ silent: true });

    const tokens = readJSON(OWNER_TOKENS_KEY, {});
    const ownerToken = tokens[code];

    if (REMOTE) {
      let joined = null;
      const updated = await mutateRemoteRoom(code, (room) => {
        const member = touchMember(room, ownerToken && room.ownerToken === ownerToken ? "owner" : room.defaultRole);
        joined = member;
      });
      const member = joined || updated.members.find((item) => item.id === CLIENT_ID);
      beginSession({ room: updated, role: member ? member.role : updated.defaultRole, remote: true });
      if (!silent) emit("joined", { room: updated, role: member ? member.role : updated.defaultRole });
      return { room: updated, role: member ? member.role : updated.defaultRole, code };
    }

    const room = localRoom(code);
    if (!room) throw new Error("No room found with code " + code + ".");
    const updated = mutateLocalRoom(code, (current) => {
      touchMember(current, ownerToken && current.ownerToken === ownerToken ? "owner" : current.defaultRole);
    });
    const member = updated.members.find((item) => item.id === CLIENT_ID);
    beginSession({ room: updated, role: member ? member.role : updated.defaultRole, remote: false });
    if (!silent) emit("joined", { room: updated, role: member ? member.role : updated.defaultRole });
    return { room: updated, role: member ? member.role : updated.defaultRole, code };
  }

  function resumeRoom(codeValue) {
    return joinRoom(codeValue, { silent: true });
  }

  async function leaveRoom({ silent = false } = {}) {
    if (!session) return;
    const old = session;
    const updater = (room) => {
      room.members = room.members.filter((member) => member.id !== CLIENT_ID);
      if (room.party) {
        const wasHost = room.party.hostId === CLIENT_ID;
        room.party.members = room.party.members.filter((member) => member.id !== CLIENT_ID);
        if (wasHost || room.party.members.length === 0) room.party = null;
      }
    };
    try {
      if (old.remote) await mutateRemoteRoom(old.code, updater);
      else mutateLocalRoom(old.code, updater);
    } catch (error) {
      // Leaving should always succeed locally, even when offline.
    }
    endSession("left");
    if (!silent) emit("left", { code: old.code });
  }

  async function closeRoom() {
    if (!session) return;
    if (session.role !== "owner") throw new Error("Only the owner can close this room.");
    const code = session.code;
    try {
      if (session.remote) await deleteRemoteRoom(code);
      else {
        const rooms = readLocalRooms();
        delete rooms[code];
        writeLocalRooms(rooms);
      }
    } finally {
      endSession("closed");
      emit("closed", { code });
    }
  }

  async function pushDoc(doc) {
    if (!session) return null;
    if (session.role === "viewer") return session.room;
    const updater = (room) => {
      room.title = String(doc.title || room.title || "Untitled document").slice(0, 300);
      room.doc = clone(doc);
    };
    const room = session.remote
      ? await mutateRemoteRoom(session.code, updater)
      : mutateLocalRoom(session.code, updater);
    trackRoom(room);
    return room;
  }

  function canManageRoom() {
    return Boolean(session && session.role === "owner");
  }

  async function setDefaultRole(roleValue) {
    if (!session) throw new Error("Join a shared document first.");
    if (!canManageRoom()) throw new Error("Only the owner can change access.");
    const role = roleValue === "viewer" ? "viewer" : "editor";
    const updater = (room) => {
      room.defaultRole = role;
    };
    const room = session.remote
      ? await mutateRemoteRoom(session.code, updater)
      : mutateLocalRoom(session.code, updater);
    trackRoom(room);
    return room;
  }

  async function updateMemberRole(memberId, roleValue) {
    if (!session) throw new Error("Join a shared document first.");
    if (!canManageRoom()) throw new Error("Only the owner can change permissions.");
    if (memberId === CLIENT_ID) throw new Error("You cannot change your own owner access.");
    const role = roleValue === "viewer" ? "viewer" : "editor";
    const updater = (room) => {
      const member = room.members.find((item) => item.id === memberId);
      if (member) member.role = role;
    };
    const room = session.remote
      ? await mutateRemoteRoom(session.code, updater)
      : mutateLocalRoom(session.code, updater);
    trackRoom(room);
    return room;
  }

  async function removeMember(memberId) {
    if (!session) throw new Error("Join a shared document first.");
    if (!canManageRoom()) throw new Error("Only the owner can remove people.");
    if (memberId === CLIENT_ID) throw new Error("You cannot remove yourself.");
    const updater = (room) => {
      room.members = room.members.filter((member) => member.id !== memberId);
      if (room.party) {
        room.party.members = room.party.members.filter((member) => member.id !== memberId);
      }
    };
    const room = session.remote
      ? await mutateRemoteRoom(session.code, updater)
      : mutateLocalRoom(session.code, updater);
    trackRoom(room);
    return room;
  }

  async function mutateCurrentRoom(mutator) {
    if (!session) return null;
    const room = session.remote
      ? await mutateRemoteRoom(session.code, mutator)
      : mutateLocalRoom(session.code, mutator);
    trackRoom(room);
    return room;
  }

  /* --------------------------------------------------------------- parties */

  async function startParty({ gameId, gameName, maxPlayers = 2 }) {
    if (!session) throw new Error("Share the document before starting a party.");
    if (session.role !== "owner") throw new Error("Only the document owner can start a party.");
    const updater = (room) => {
      if (room.party) throw new Error("A party is already active. End it before starting another.");
      room.party = normalizeParty({
        id: uid("party"),
        gameId,
        gameName,
        maxPlayers,
        hostId: CLIENT_ID,
        hostAccountId: identity.accountId || "",
        status: "lobby",
        members: [{
          id: CLIENT_ID,
          accountId: identity.accountId || "",
          name: identity.name,
          ready: true,
          playerIndex: 0,
          joinedAt: Date.now()
        }],
        scores: {},
        game: null,
        settings: {
          pageLock: false,
          allowMemberInvites: false,
          requireJoinApproval: true,
          allowScreenViewing: true,
          allowRemoteControl: true
        },
        hostView: null,
        remotePlay: null,
        createdAt: Date.now()
      });
    };
    const room = session.remote
      ? await mutateRemoteRoom(session.code, updater)
      : mutateLocalRoom(session.code, updater);
    trackRoom(room);
    emit("party", { room, party: room.party });
    return room.party;
  }

  async function joinParty() {
    if (!session) throw new Error("Share the document before joining a party.");
    const updater = (room) => {
      const party = room.party;
      if (!party) throw new Error("There is no active party.");
      if (party.members.some((member) => member.id === CLIENT_ID)) return;
      if (party.status !== "lobby") throw new Error("This party has already started.");
      if (party.maxPlayers > 0 && party.members.length >= party.maxPlayers) throw new Error("This party is full.");
      const used = new Set(party.members.map((member) => member.playerIndex).filter((index) => index >= 0));
      let playerIndex = 0;
      while (used.has(playerIndex)) playerIndex++;
      party.members.push({
        id: CLIENT_ID,
        accountId: identity.accountId || "",
        name: identity.name,
        ready: false,
        playerIndex,
        joinedAt: Date.now()
      });
      party.updatedAt = Date.now();
    };
    const room = session.remote
      ? await mutateRemoteRoom(session.code, updater)
      : mutateLocalRoom(session.code, updater);
    trackRoom(room);
    emit("party", { room, party: room.party });
    return room.party;
  }

  async function leaveParty() {
    if (!session) return;
    const updater = (room) => {
      const party = room.party;
      if (!party) return;
      const member = party.members.find((item) => item.id === CLIENT_ID);
      if (!member) return;
      if (party.hostId === CLIENT_ID) {
        room.party = null;
        return;
      }
      party.members = party.members.filter((item) => item.id !== CLIENT_ID);
      if (!party.members.length) room.party = null;
      party.updatedAt = Date.now();
    };
    const room = session.remote
      ? await mutateRemoteRoom(session.code, updater)
      : mutateLocalRoom(session.code, updater);
    trackRoom(room);
    emit("party", { room, party: room.party });
    return room.party;
  }

  async function setPartyReady(ready) {
    if (!session) throw new Error("Join a party first.");
    const updater = (room) => {
      const party = room.party;
      if (!party) throw new Error("There is no active party.");
      if (party.status !== "lobby") throw new Error("The party game has already started.");
      const member = party.members.find((item) => item.id === CLIENT_ID);
      if (!member) throw new Error("Join the party before changing your ready status.");
      member.ready = Boolean(ready);
      party.updatedAt = Date.now();
    };
    const room = session.remote
      ? await mutateRemoteRoom(session.code, updater)
      : mutateLocalRoom(session.code, updater);
    trackRoom(room);
    emit("party", { room, party: room.party });
    return room.party;
  }

  async function updatePartySettings(settings) {
    if (!session) throw new Error("Join a shared room first.");
    if (!canManageRoom()) throw new Error("Only the party owner can change party settings.");
    const updater = (room) => {
      const party = room.party;
      if (!party) throw new Error("There is no active party.");
      const next = settings && typeof settings === "object" ? settings : {};
      if (Object.prototype.hasOwnProperty.call(next, "maxPlayers")) {
        const limit = Number(next.maxPlayers);
        const normalizedLimit = limit === 0 ? 0 : Math.max(2, Math.min(100, Math.floor(limit) || 2));
        if (normalizedLimit > 0 && party.members.length > normalizedLimit) {
          throw new Error("The member limit cannot be lower than the current party size.");
        }
        party.maxPlayers = normalizedLimit;
      }
      if (Object.prototype.hasOwnProperty.call(next, "pageLock")) party.settings.pageLock = Boolean(next.pageLock);
      if (Object.prototype.hasOwnProperty.call(next, "allowMemberInvites")) party.settings.allowMemberInvites = Boolean(next.allowMemberInvites);
      if (Object.prototype.hasOwnProperty.call(next, "requireJoinApproval")) party.settings.requireJoinApproval = Boolean(next.requireJoinApproval);
      if (Object.prototype.hasOwnProperty.call(next, "allowScreenViewing")) party.settings.allowScreenViewing = Boolean(next.allowScreenViewing);
      if (Object.prototype.hasOwnProperty.call(next, "allowRemoteControl")) party.settings.allowRemoteControl = Boolean(next.allowRemoteControl);
      party.updatedAt = Date.now();
    };
    const room = session.remote
      ? await mutateRemoteRoom(session.code, updater)
      : mutateLocalRoom(session.code, updater);
    trackRoom(room);
    emit("party", { room, party: room.party });
    return room.party;
  }

  async function updatePartyRemotePlay(remotePlay) {
    if (!session) throw new Error("Join a shared room first.");
    const updater = (room) => {
      const party = room.party;
      if (!party || !party.members.some((member) => member.id === CLIENT_ID)) {
        throw new Error("Join the party before starting remote play.");
      }
      party.remotePlay = normalizeRemotePlay(remotePlay);
      party.updatedAt = Date.now();
    };
    const room = session.remote
      ? await mutateRemoteRoom(session.code, updater)
      : mutateLocalRoom(session.code, updater);
    trackRoom(room);
    emit("party", { room, party: room.party });
    return room.party;
  }

  async function updatePartyHostView(hostView) {
    if (!session) return null;
    if (session.role !== "owner") throw new Error("Only the party host can change the shared page.");
    const updater = (room) => {
      if (!room.party || room.party.hostId !== CLIENT_ID) {
        throw new Error("Only the party host can change the shared page.");
      }
      room.party.hostView = normalizePartyHostView(hostView);
      room.party.updatedAt = Date.now();
    };
    const room = session.remote
      ? await mutateRemoteRoom(session.code, updater)
      : mutateLocalRoom(session.code, updater);
    trackRoom(room);
    emit("party", { room, party: room.party });
    return room.party;
  }

  async function startPartyGame() {
    if (!session) throw new Error("Join a party first.");
    if (session.role !== "owner") throw new Error("Only the document owner can start the game.");
    const updater = (room) => {
      const party = room.party;
      if (!party) throw new Error("There is no active party.");
      if (party.hostId !== CLIENT_ID) throw new Error("Only the party host can start the game.");
      if (party.status !== "lobby") throw new Error("This party has already started.");
      if (party.members.length < 2) throw new Error("Wait for at least one more player to join.");
      if (!party.members.every((member) => member.ready)) throw new Error("Everyone needs to be ready first.");
      party.status = "playing";
      party.updatedAt = Date.now();
    };
    const room = session.remote
      ? await mutateRemoteRoom(session.code, updater)
      : mutateLocalRoom(session.code, updater);
    trackRoom(room);
    emit("party", { room, party: room.party });
    return room.party;
  }

  async function pushPartyGame({ partyId, gameId, game, scores }) {
    if (!session) return null;
    const activeSession = session;
    const code = activeSession.code;
    const updater = (room) => {
      const party = room.party;
      if (!party || party.id !== partyId || party.gameId !== gameId || party.status !== "playing") return false;
      if (!party.members.some((member) => member.id === CLIENT_ID)) return false;
      if (!game || typeof game !== "object" || Array.isArray(game)) return false;
      party.game = clone(game);
      if (scores && typeof scores === "object") party.scores = clone(scores);
      party.gameUpdatedBy = CLIENT_ID;
      party.updatedAt = Date.now();
    };
    const room = activeSession.remote
      ? await mutateRemoteRoom(code, updater)
      : mutateLocalRoom(code, updater);
    if (session !== activeSession) return null;
    trackRoom(room);
    return room.party;
  }

  async function endParty() {
    if (!session) return;
    if (session.role !== "owner") throw new Error("Only the document owner can end the party.");
    const updater = (room) => {
      room.party = null;
    };
    const room = session.remote
      ? await mutateRemoteRoom(session.code, updater)
      : mutateLocalRoom(session.code, updater);
    trackRoom(room);
    emit("party", { room, party: null });
    return null;
  }

  /* ---------------------------------------------------------------- public */

  window.DocsCollab = {
    clientId: CLIENT_ID,
    get identity() { return { ...identity }; },
    get isRemote() { return REMOTE; },
    get backendLabel() { return REMOTE ? "Supabase live sync" : "Local demo rooms"; },
    get session() { return session ? { code: session.code, role: session.role, remote: session.remote } : null; },
    room() { return session ? session.room : null; },
    role() { return session ? session.role : ""; },
    isInRoom() { return Boolean(session); },
    activeMembers,
    normalizeCode,
    on,
    off: (listener) => listeners.delete(listener),
    updateProfile,
    createRoom,
    joinRoom,
    resumeRoom,
    leaveRoom,
    closeRoom,
    pushDoc,
    setDefaultRole,
    updateMemberRole,
    removeMember,
    startParty,
    joinParty,
    leaveParty,
    setPartyReady,
    updatePartySettings,
    updatePartyRemotePlay,
    updatePartyHostView,
    startPartyGame,
    pushPartyGame,
    endParty,
    refresh: () => {
      if (!session) return;
      if (session.remote) pollRemote();
      else refreshLocalSession();
    }
  };

  // Refresh presence when the tab becomes visible again.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && session) {
      if (session.remote) pollRemote();
      else refreshLocalSession();
    }
  });

  window.addEventListener("beforeunload", () => {
    if (!session) return;
    // Best-effort presence removal. Room data stays available for others.
    try {
      if (!session.remote) {
        mutateLocalRoom(session.code, (room) => {
          room.members = room.members.filter((member) => member.id !== CLIENT_ID);
        });
      } else if (navigator.sendBeacon) {
        // Supabase does not accept arbitrary DELETE bodies through sendBeacon,
        // so remote presence expires naturally through the heartbeat cutoff.
      }
    } catch (error) {
      // Ignore unload races.
    }
  });
})();
