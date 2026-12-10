<<<<<<< HEAD
(() => {
  "use strict";

  const AVATARS = {
    sun: "🌞",
    fox: "🦊",
    panda: "🐼",
    rocket: "🚀",
    rainbow: "🌈",
    cat: "🐱"
  };
  let activeContainer = null;
  let joinInviteHandler = null;
  let joinRequestHandler = null;
  let acceptPartyRequestHandler = null;
  let inviteFriendHandler = null;
  let endPartyHandler = null;
  let partySettingsHandler = null;
  let activePartyContext = null;
  let selectedSection = "friends";
  let searchTimer = null;
  let friendsRefreshTimer = null;
  let partyCooldownTimer = null;
  let presenceTimer = null;
  let presenceUserId = "";
  let presenceErrorShown = false;
  let presenceActivity = { context: "Document", gameId: "", gameName: "", partyRoomCode: "", partyId: "", partyStatus: "" };
  let snapshotVersion = 0;
  let searchVersion = 0;
  const autoJoinRequestIds = new Set();
  const autoJoiningRequestIds = new Set();
  const delegatedContainers = new WeakSet();
  const PRESENCE_HEARTBEAT_MS = 20000;
  const PRESENCE_ONLINE_MS = 90000;
  const PARTY_ACTION_COOLDOWN_MS = 10000;
  const PARTY_ACTION_COOLDOWN_KEY = "paperdocs.partyActionCooldownUntil.v1";
  const PRESENCE_SESSION_KEY = "paperdocs.friendPresenceSession.v1";

  function auth() {
    return window.PaperDocsAuth || null;
  }

  const autoApprovedRequestIds = new Set();
  async function autoApproveRequests(snapshot) {
    if (!activePartyContext || !activePartyContext.settings ||
        activePartyContext.settings.requireJoinApproval !== false) return;
    const request = snapshot.incomingJoinRequests.find((item) =>
      item.status === "pending" && !autoApprovedRequestIds.has(item.id)
    );
    if (!request) return;

    autoApprovedRequestIds.add(request.id);
    try {
      if (request.party_id) {
        await respondPartyJoinRequest(request.id, true);
      } else if (acceptPartyRequestHandler) {
        await acceptPartyRequestHandler(request);
      }
    } catch (error) {
      autoApprovedRequestIds.delete(request.id);
      setStatus(error.message || "Could not automatically approve the party request.", true);
      return;
    }
    await refreshSnapshot({ quiet: true, skipAutoApprove: true });
  }

  function signedInClient() {
    const account = auth();
    if (!account || !account.configured || !account.client) {
      throw new Error("Friend features need the Supabase setup from supabase.sql.");
    }
    if (!account.user) throw new Error("Sign in to use Friends.");
    return { client: account.client, user: account.user };
  }

  function presenceSessionId(userId) {
    const key = PRESENCE_SESSION_KEY + "." + String(userId || "anonymous");
    try {
      let id = sessionStorage.getItem(key);
      if (!id) {
        id = crypto.randomUUID();
        sessionStorage.setItem(key, id);
      }
      return id;
    } catch (error) {
      return crypto.randomUUID();
    }
  }

  function partyCooldownRemaining() {
    try {
      return Math.max(0, Number(localStorage.getItem(PARTY_ACTION_COOLDOWN_KEY) || 0) - Date.now());
    } catch (error) {
      return 0;
    }
  }

  function updatePartyCooldownButtons() {
    if (!activeContainer) return;
    const remaining = partyCooldownRemaining();
    const seconds = Math.ceil(remaining / 1000);
    activeContainer.querySelectorAll("[data-party-cooldown-label]").forEach((control) => {
      const baseLabel = control.dataset.partyCooldownLabel;
      const busy = control.dataset.partyCooldownBusy === "true";
      control.disabled = busy || remaining > 0;
      control.textContent = remaining > 0 ? baseLabel + " (" + seconds + "s)" : baseLabel;
    });
  }

  function markPartyAction() {
    const until = Date.now() + PARTY_ACTION_COOLDOWN_MS;
    try {
      localStorage.setItem(PARTY_ACTION_COOLDOWN_KEY, String(until));
    } catch (error) {
      console.warn("Could not save the party action cooldown locally.", error);
    }
    updatePartyCooldownButtons();
    clearInterval(partyCooldownTimer);
    partyCooldownTimer = setInterval(() => {
      updatePartyCooldownButtons();
      if (!partyCooldownRemaining()) {
        clearInterval(partyCooldownTimer);
        partyCooldownTimer = null;
      }
    }, 250);
  }

  function assertPartyActionAvailable() {
    const remaining = partyCooldownRemaining();
    if (remaining > 0) {
      throw new Error("Please wait " + Math.ceil(remaining / 1000) + " seconds before sending another party request.");
    }
  }

  async function publishPresence() {
    const account = auth();
    if (!account || !account.configured || !account.client || !account.user) return;
    presenceUserId = account.user.id;
    const row = {
      session_id: presenceSessionId(account.user.id),
      user_id: account.user.id,
      context: presenceActivity.context,
      game_id: presenceActivity.gameId || null,
      game_name: presenceActivity.gameName || null,
      party_room_code: presenceActivity.partyRoomCode || null,
      party_id: presenceActivity.partyId || null,
      party_status: presenceActivity.partyStatus || null,
      updated_at: new Date().toISOString()
    };
    try {
      const result = await account.client.from("friend_presence").upsert(row, { onConflict: "session_id" });
      if (result.error) throw result.error;
    } catch (error) {
      if (!presenceErrorShown) {
        presenceErrorShown = true;
        console.warn("Could not update friend presence. Run the latest supabase.sql to enable online status.", error);
      }
      if (activeContainer) setStatus("Online status needs the latest supabase.sql schema.", true);
      return;
    }
    presenceErrorShown = false;
  }

  async function removePresence(userId = presenceUserId) {
    const account = auth();
    if (!account || !account.client || !account.user || account.user.id !== userId || !userId) return;
    try {
      const result = await account.client.from("friend_presence").delete()
        .eq("session_id", presenceSessionId(userId))
        .eq("user_id", userId);
      if (result.error) throw result.error;
    } catch (error) {
      if (!presenceErrorShown) {
        presenceErrorShown = true;
        console.warn("Could not clear this Docs tab's friend presence.", error);
      }
    }
    if (presenceUserId === userId) presenceUserId = "";
  }

  function startPresenceHeartbeat() {
    const account = auth();
    if (!account || !account.configured || !account.client || !account.user) {
      clearInterval(presenceTimer);
      presenceTimer = null;
      presenceUserId = "";
      return;
    }
    presenceUserId = account.user.id;
    if (presenceTimer) return;
    void publishPresence();
    presenceTimer = setInterval(() => void publishPresence(), PRESENCE_HEARTBEAT_MS);
  }

  function setActivity(activity = {}) {
    const next = {
      context: String(activity.context || "Document").slice(0, 60),
      gameId: String(activity.gameId || "").slice(0, 120),
      gameName: String(activity.gameName || "").slice(0, 120),
      partyRoomCode: String(activity.partyRoomCode || "").trim().toUpperCase().slice(0, 12),
      partyId: String(activity.partyId || "").slice(0, 120),
      partyStatus: String(activity.partyStatus || "").slice(0, 24)
    };
    if (Object.keys(next).every((key) => next[key] === presenceActivity[key])) return;
    presenceActivity = next;
    void publishPresence();
  }

  function unwrap(result) {
    if (result.error) {
      const error = result.error;
      if (error.code === "42P01" || error.code === "PGRST205") {
        throw new Error("Friends are not set up yet. Run the latest supabase.sql in your Supabase SQL editor.");
      }
      throw new Error(error.message || "The friend request could not be completed.");
    }
    return result.data || [];
  }

  async function profilesFor(client, ids) {
    const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
    if (!uniqueIds.length) return new Map();
    const rows = unwrap(await client.from("profiles")
      .select("id,username,avatar")
      .in("id", uniqueIds));
    return new Map(rows.map((profile) => [profile.id, profile]));
  }

  async function loadSnapshot() {
    const { client, user } = signedInClient();
    const [friendRows, incomingRows, outgoingRows, incomingPartyRows, outgoingPartyRows, incomingJoinRows, outgoingJoinRows] = await Promise.all([
      client.from("friendships").select("friend_id,created_at").eq("user_id", user.id).order("created_at", { ascending: false }),
      client.from("friend_requests").select("id,sender_id,recipient_id,created_at").eq("recipient_id", user.id).eq("status", "pending").order("created_at", { ascending: false }),
      client.from("friend_requests").select("id,sender_id,recipient_id,created_at").eq("sender_id", user.id).eq("status", "pending").order("created_at", { ascending: false }),
      client.from("party_invites").select("id,sender_id,recipient_id,room_code,party_id,game_id,game_name,created_at").eq("recipient_id", user.id).eq("status", "pending").order("created_at", { ascending: false }),
      client.from("party_invites").select("id,sender_id,recipient_id,room_code,party_id,game_id,game_name,created_at").eq("sender_id", user.id).eq("status", "pending").order("created_at", { ascending: false }),
      client.from("party_join_requests").select("id,requester_id,host_id,room_code,party_id,game_id,game_name,status,created_at").eq("host_id", user.id).eq("status", "pending").order("created_at", { ascending: false }),
      client.from("party_join_requests").select("id,requester_id,host_id,room_code,party_id,game_id,game_name,status,created_at").eq("requester_id", user.id).order("created_at", { ascending: false }).limit(20)
    ]);
    const friends = unwrap(friendRows);
    const incoming = unwrap(incomingRows);
    const outgoing = unwrap(outgoingRows);
    const incomingParties = unwrap(incomingPartyRows);
    const outgoingParties = unwrap(outgoingPartyRows);
    const incomingJoinRequests = unwrap(incomingJoinRows);
    const outgoingJoinRequests = unwrap(outgoingJoinRows);
    const friendIds = friends.map((row) => row.friend_id);
    const presenceRows = friendIds.length
      ? unwrap(await client.from("friend_presence")
        .select("user_id,context,game_id,game_name,party_room_code,party_id,party_status,updated_at")
        .in("user_id", friendIds)
        .gt("updated_at", new Date(Date.now() - PRESENCE_ONLINE_MS).toISOString())
        .order("updated_at", { ascending: false }))
      : [];
    const presenceByUser = new Map();
    presenceRows.forEach((row) => {
      if (!presenceByUser.has(row.user_id)) presenceByUser.set(row.user_id, row);
    });
    const profileMap = await profilesFor(client, [
      ...friendIds,
      ...incoming.map((row) => row.sender_id),
      ...outgoing.map((row) => row.recipient_id),
      ...incomingParties.map((row) => row.sender_id),
      ...outgoingParties.map((row) => row.recipient_id),
      ...incomingJoinRequests.map((row) => row.requester_id),
      ...outgoingJoinRequests.map((row) => row.host_id)
    ]);
    return {
      friends: friends.map((row) => ({
        ...profileMap.get(row.friend_id),
        id: row.friend_id,
        createdAt: row.created_at,
        presence: presenceByUser.get(row.friend_id) || null
      })),
      incoming: incoming.map((row) => ({ ...profileMap.get(row.sender_id), id: row.id, userId: row.sender_id, createdAt: row.created_at })),
      outgoing: outgoing.map((row) => ({ ...profileMap.get(row.recipient_id), id: row.id, userId: row.recipient_id, createdAt: row.created_at })),
      incomingParties: incomingParties.map((row) => ({ ...profileMap.get(row.sender_id), ...row, username: profileMap.get(row.sender_id)?.username || "A friend" })),
      outgoingParties: outgoingParties.map((row) => ({ ...profileMap.get(row.recipient_id), ...row, username: profileMap.get(row.recipient_id)?.username || "A friend" })),
      incomingJoinRequests: incomingJoinRequests.map((row) => ({ ...profileMap.get(row.requester_id), ...row, username: profileMap.get(row.requester_id)?.username || "A friend" })),
      outgoingJoinRequests: outgoingJoinRequests.map((row) => ({ ...profileMap.get(row.host_id), ...row, username: profileMap.get(row.host_id)?.username || "A friend" }))
    };
  }

  async function searchProfiles(value) {
    const needle = String(value || "").trim().replace(/\s+/g, " ");
    if (needle.length < 2) return [];
    const { client, user } = signedInClient();
    const rows = unwrap(await client.from("profiles")
      .select("id,username,avatar")
      .ilike("username", "%" + needle.replace(/[%_]/g, "") + "%")
      .neq("id", user.id)
      .order("username", { ascending: true })
      .limit(10));
    return rows;
  }

  async function sendFriendRequest(targetId) {
    const { client } = signedInClient();
    const result = await client.rpc("send_friend_request", { p_target_id: targetId });
    if (result.error) unwrap(result);
    return result.data;
  }

  async function respondFriendRequest(requestId, accept) {
    const { client } = signedInClient();
    const result = await client.rpc("respond_friend_request", {
      p_request_id: requestId,
      p_accept: Boolean(accept)
    });
    if (result.error) unwrap(result);
  }

  async function removeFriend(friendId) {
    const { client } = signedInClient();
    const result = await client.rpc("remove_friend", { p_friend_id: friendId });
    if (result.error) unwrap(result);
  }

  async function sendPartyInvite(targetId, roomCode, partyId) {
    assertPartyActionAvailable();
    const { client } = signedInClient();
    const result = await client.rpc("send_party_invite", {
      p_target_id: targetId,
      p_room_code: roomCode,
      p_party_id: partyId
    });
    if (result.error) unwrap(result);
    markPartyAction();
    return result.data;
  }

  async function sendPartyJoinRequest(hostId, roomCode = "", partyId = "") {
    assertPartyActionAvailable();
    const { client } = signedInClient();
    const result = await client.rpc("send_party_join_request", {
      p_host_id: hostId,
      p_room_code: roomCode || null,
      p_party_id: partyId || null
    });
    if (result.error) unwrap(result);
    markPartyAction();
    return result.data;
  }

  async function respondPartyJoinRequest(requestId, accept) {
    const { client } = signedInClient();
    const result = await client.rpc("respond_party_join_request", {
      p_request_id: requestId,
      p_accept: Boolean(accept)
    });
    if (result.error) unwrap(result);
  }

  async function acceptPartyStartRequest(requestId, roomCode, partyId) {
    const { client } = signedInClient();
    const result = await client.rpc("accept_party_start_request", {
      p_request_id: requestId,
      p_room_code: roomCode,
      p_party_id: partyId
    });
    if (result.error) unwrap(result);
  }

  async function completePartyJoinRequest(requestId) {
    const { client } = signedInClient();
    const result = await client.rpc("complete_party_join_request", {
      p_request_id: requestId
    });
    if (result.error) unwrap(result);
  }

  async function respondPartyInvite(inviteId, accept) {
    const { client } = signedInClient();
    const result = await client.rpc("respond_party_invite", {
      p_invite_id: inviteId,
      p_accept: Boolean(accept)
    });
    if (result.error) unwrap(result);
  }

  function create(tag, className = "", text = "") {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function avatarNode(profile, className = "friend-avatar") {
    const avatar = create("span", className);
    avatar.setAttribute("aria-hidden", "true");
    const value = String(profile && profile.avatar || "");
    if (value.startsWith("data:image/")) {
      const image = document.createElement("img");
      image.alt = "";
      image.src = value;
      avatar.appendChild(image);
    } else if (value.startsWith("preset:") && AVATARS[value.slice(7)]) {
      avatar.textContent = AVATARS[value.slice(7)];
    } else {
      avatar.textContent = String(profile && profile.username || "?").trim().slice(0, 1).toUpperCase() || "?";
    }
    return avatar;
  }

  function button(label, className, action, id) {
    const node = create("button", className, label);
    node.type = "button";
    if (action) node.dataset.friendAction = action;
    if (id) node.dataset.id = id;
    return node;
  }

  function setStatus(message, isError = false) {
    if (!activeContainer) return;
    const status = activeContainer.querySelector("#friendsStatus");
    if (!status) return;
    status.textContent = message || "";
    status.classList.toggle("is-error", Boolean(isError));
  }

  function friendActivityText(profile) {
    if (profile.presence === undefined) return "Docs profile";
    if (!profile.presence) return "Offline";
    const presence = profile.presence;
    if (presence.party_status === "lobby" && presence.game_name) {
      return "Online · Hosting " + presence.game_name;
    }
    if (presence.game_name) return "Online · Playing " + presence.game_name;
    return "Online · " + (presence.context || "Using Docs");
  }

  function createUserRow(profile, actionLabel, action, id) {
    const row = create("div", "friend-row");
    const avatar = avatarNode(profile);
    if (profile.presence) avatar.classList.add("is-online");
    row.appendChild(avatar);
    const copy = create("div", "friend-row-copy");
    copy.appendChild(create("strong", "", profile.username || "Unnamed profile"));
    copy.appendChild(create("span", "", friendActivityText(profile)));
    row.appendChild(copy);
    if (actionLabel) row.appendChild(button(actionLabel, "hub-button", action, id || profile.id));
    return row;
  }

  function cooldownButton(label, action, id) {
    const control = button(label, "hub-button", action, id);
    control.dataset.partyCooldownLabel = label;
    return control;
  }

  function renderFriendsList(snapshot) {
    const list = activeContainer.querySelector("#friendsList");
    if (!list) return;
    const partyBanner = activeContainer.querySelector("#friendPartyBanner");
    if (partyBanner) partyBanner.hidden = !activePartyContext;
    list.replaceChildren();
    if (selectedSection === "friends") {
      if (!snapshot.friends.length) {
        list.appendChild(create("p", "hub-empty", "No friends yet. Search for a display name above to send a request."));
      }
      snapshot.friends.forEach((friend) => {
        const row = createUserRow(friend);
        const actions = create("div", "friend-row-actions");
        row.dataset.roomCode = "";
        row.dataset.partyId = "";
        row.dataset.gameId = "";
        if (friend.presence && friend.presence.party_status === "lobby" &&
            friend.presence.party_room_code && friend.presence.party_id) {
          row.dataset.roomCode = friend.presence.party_room_code;
          row.dataset.partyId = friend.presence.party_id;
          row.dataset.gameId = friend.presence.game_id || "";
        }
        actions.append(cooldownButton("Request to join", "request-party-join", friend.id));
        const invite = cooldownButton("Invite to party", "invite-to-party", friend.id);
        if (activePartyContext && activePartyContext.roomCode && activePartyContext.partyId) {
          invite.dataset.roomCode = activePartyContext.roomCode;
          invite.dataset.partyId = activePartyContext.partyId;
        }
        actions.appendChild(invite);
        actions.append(button("Remove", "hub-button", "remove", friend.id));
        row.appendChild(actions);
        list.appendChild(row);
      });
    } else if (selectedSection === "requests") {
      if (!snapshot.incoming.length && !snapshot.outgoing.length) {
        list.appendChild(create("p", "hub-empty", "Friend requests will appear here."));
      }
      snapshot.incoming.forEach((request) => {
        const row = createUserRow(request, "", "", request.id);
        const actions = create("div", "friend-row-actions");
        actions.append(button("Accept", "hub-button primary", "accept-request", request.id));
        actions.append(button("Decline", "hub-button", "decline-request", request.id));
        row.appendChild(actions);
        list.appendChild(row);
      });
      snapshot.outgoing.forEach((request) => {
        const row = createUserRow(request, "Pending", "", request.id);
        row.classList.add("is-pending");
        list.appendChild(row);
      });
    } else {
      const all = [
        ...snapshot.incomingParties.map((invite) => ({ ...invite, incoming: true })),
        ...snapshot.outgoingParties.map((invite) => ({ ...invite, incoming: false })),
        ...snapshot.incomingJoinRequests.map((request) => ({ ...request, incoming: true, joinRequest: true })),
        ...snapshot.outgoingJoinRequests.map((request) => ({ ...request, incoming: false, joinRequest: true }))
      ];
      if (!all.length) {
        list.appendChild(create("p", "hub-empty", "Party invitations and join requests from friends will appear here."));
      }
      all.forEach((invite) => {
        const row = create("div", "friend-row party-invite-row");
        row.appendChild(avatarNode(invite));
        const copy = create("div", "friend-row-copy");
        let title;
        let detail;
        if (invite.joinRequest && invite.incoming) {
          title = invite.party_id
            ? invite.username + " wants to join your " + (invite.game_name || "party")
            : invite.username + " wants to start a party with you";
          detail = invite.party_id
            ? "Accept to let them join your party."
            : "Accept to choose a game and create a party lobby for them to join.";
        } else if (invite.joinRequest) {
          title = "Request to join " + invite.username + "'s " + (invite.game_name || "party");
          detail = invite.status === "accepted" ? "Your request was accepted." :
            invite.status === "joined" ? "You joined this party." :
            invite.status === "declined" ? "Your request was declined." : "Waiting for a response.";
        } else {
          title = invite.incoming
            ? invite.username + " invited you to " + (invite.game_name || "a party")
            : "Invite sent to " + invite.username;
          detail = invite.incoming ? "Join their party when you're ready." : "Waiting for a response.";
        }
        copy.appendChild(create("strong", "", title));
        copy.appendChild(create("span", "", detail));
        row.appendChild(copy);
        if (invite.joinRequest && invite.incoming) {
          const actions = create("div", "friend-row-actions");
          actions.append(button("Accept", "hub-button primary", "accept-party-request", invite.id));
          actions.append(button("Decline", "hub-button", "decline-party-request", invite.id));
          row.appendChild(actions);
        } else if (invite.joinRequest && !invite.incoming && invite.status === "accepted") {
          row.appendChild(button("Join party", "hub-button primary", "join-requested-party", invite.id));
        } else if (!invite.joinRequest && invite.incoming) {
          const actions = create("div", "friend-row-actions");
          actions.append(button("Join party", "hub-button primary", "accept-party", invite.id));
          actions.append(button("Decline", "hub-button", "decline-party", invite.id));
          row.appendChild(actions);
        }
        row.dataset.roomCode = invite.room_code || "";
        row.dataset.partyId = invite.party_id || "";
        row.dataset.gameId = invite.game_id || "";
        row.dataset.joinRequest = invite.joinRequest ? "true" : "false";
        list.appendChild(row);
      });
    }
    updatePartyCooldownButtons();
  }

  async function refreshSnapshot(options = {}) {
    const version = ++snapshotVersion;
    try {
      if (!options.quiet) setStatus("Loading your friends…");
      const snapshot = await loadSnapshot();
      if (version !== snapshotVersion) return snapshot;
      renderFriendsList(snapshot);
      if (!options.quiet) setStatus("");
      if (!options.skipAutoJoin) void joinAcceptedRequest(snapshot);
      if (!options.skipAutoApprove) void autoApproveRequests(snapshot);
      return snapshot;
    } catch (error) {
      if (version !== snapshotVersion) return null;
      renderFriendsList({ friends: [], incoming: [], outgoing: [], incomingParties: [], outgoingParties: [], incomingJoinRequests: [], outgoingJoinRequests: [] });
      setStatus(error.message || "Could not load Friends.", true);
      return null;
    }
  }

  async function joinAcceptedRequest(snapshot) {
    if (!joinRequestHandler) return;
    const request = snapshot.outgoingJoinRequests.find((item) =>
      item.status === "accepted" &&
      autoJoinRequestIds.has(item.id) &&
      !autoJoiningRequestIds.has(item.id)
    );
    if (!request) return;

    autoJoinRequestIds.delete(request.id);
    autoJoiningRequestIds.add(request.id);
    try {
      await joinRequestHandler(request);
    } catch (error) {
      setStatus(
        "Your request was accepted, but joining automatically failed. Use Join party to retry. " +
          (error.message || ""),
        true
      );
    } finally {
      autoJoiningRequestIds.delete(request.id);
    }
  }

  async function runAction(action, id, row, control) {
    if (control) {
      control.disabled = true;
      if (control.dataset.partyCooldownLabel) control.dataset.partyCooldownBusy = "true";
    }
    try {
      if (action === "accept-request") await respondFriendRequest(id, true);
      else if (action === "decline-request") await respondFriendRequest(id, false);
      else if (action === "remove") {
        if (!window.confirm("Remove this friend?")) return;
        await removeFriend(id);
      } else if (action === "end-party") {
        if (!endPartyHandler) throw new Error("Ending the party is unavailable.");
        await endPartyHandler();
      } else if (action === "party-settings") {
        if (!partySettingsHandler) throw new Error("Party settings are unavailable.");
        await partySettingsHandler();
      } else if (action === "decline-party") await respondPartyInvite(id, false);
      else if (action === "accept-party") {
        const inviteRow = row.closest(".party-invite-row");
        if (!joinInviteHandler) throw new Error("Party joining is unavailable.");
        await joinInviteHandler({
          id,
          room_code: inviteRow.dataset.roomCode,
          party_id: inviteRow.dataset.partyId,
          game_id: inviteRow.dataset.gameId
        });
      } else if (action === "accept-party-request") {
        const requestRow = row.closest(".party-invite-row");
        const request = {
          id,
          room_code: requestRow.dataset.roomCode,
          party_id: requestRow.dataset.partyId,
          game_id: requestRow.dataset.gameId
        };
        if (!request.party_id) {
          if (!acceptPartyRequestHandler) throw new Error("Starting a party from this request is unavailable.");
          await acceptPartyRequestHandler(request);
        } else {
          await respondPartyJoinRequest(id, true);
        }
      } else if (action === "decline-party-request") {
        await respondPartyJoinRequest(id, false);
      } else if (action === "join-requested-party") {
        const requestRow = row.closest(".party-invite-row");
        if (!joinRequestHandler) throw new Error("Party joining is unavailable.");
        await joinRequestHandler({
          id,
          room_code: requestRow.dataset.roomCode,
          party_id: requestRow.dataset.partyId,
          game_id: requestRow.dataset.gameId
        });
      }
      await refreshSnapshot();
    } catch (error) {
      setStatus(error.message || "That action could not be completed.", true);
    } finally {
      if (control && control.isConnected) {
        control.dataset.partyCooldownBusy = "false";
        control.disabled = false;
        updatePartyCooldownButtons();
      }
    }
  }

  async function runPartySendAction(action, control, row) {
    control.disabled = true;
    control.dataset.partyCooldownBusy = "true";
    try {
      if (action === "request-party-join") {
        const requestId = await sendPartyJoinRequest(control.dataset.id, row.dataset.roomCode, row.dataset.partyId);
        if (typeof requestId === "string" && requestId) autoJoinRequestIds.add(requestId);
        setStatus(row.dataset.partyId
          ? "Party join request sent. You can send another party request in 10 seconds."
          : "Party request sent. If they accept, they can create a party for you to join.");
      } else {
        if (control.dataset.roomCode && control.dataset.partyId) {
          await sendPartyInvite(control.dataset.id, control.dataset.roomCode, control.dataset.partyId);
        } else if (inviteFriendHandler) {
          const sent = await inviteFriendHandler(control.dataset.id);
          if (sent === false) return;
        } else {
          throw new Error("Start a party before inviting this friend.");
        }
        setStatus("Party invitation sent. You can send another party request in 10 seconds.");
      }
      await refreshSnapshot({ quiet: true });
    } catch (error) {
      setStatus(error.message || "Could not send the party request.", true);
    } finally {
      if (control.isConnected) {
        control.dataset.partyCooldownBusy = "false";
        updatePartyCooldownButtons();
      }
    }
  }

  function bindPageEvents(container) {
    const searchInput = container.querySelector("#friendSearchInput");
    const results = container.querySelector("#friendSearchResults");
    const search = async () => {
      const version = ++searchVersion;
      const query = searchInput.value.trim();
      results.replaceChildren();
      if (query.length < 2) {
        setStatus("Enter at least two characters to search profiles.");
        return;
      }
      try {
        setStatus("Searching profiles…");
        const users = await searchProfiles(query);
        if (version !== searchVersion) return;
        if (!users.length) results.appendChild(create("p", "hub-empty", "No profiles matched that name."));
        users.forEach((profile) => {
          const row = createUserRow(profile, "Add friend", "send-request", profile.id);
          results.appendChild(row);
        });
        setStatus("");
      } catch (error) {
        if (version !== searchVersion) return;
        setStatus(error.message || "Could not search profiles.", true);
      }
    };

    searchInput.addEventListener("input", () => {
      clearTimeout(searchTimer);
      if (searchInput.value.trim().length < 2) {
        results.replaceChildren();
        return;
      }
      searchTimer = setTimeout(search, 280);
    });
    container.querySelector("#friendSearchBtn").addEventListener("click", search);
    searchInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        search();
      }
    });

    container.querySelectorAll("[data-friend-section]").forEach((tab) => {
      tab.addEventListener("click", () => {
        selectedSection = tab.dataset.friendSection;
        container.querySelectorAll("[data-friend-section]").forEach((item) => {
          item.classList.toggle("selected", item === tab);
          item.setAttribute("aria-selected", item === tab ? "true" : "false");
        });
        refreshSnapshot();
      });
    });

    if (!delegatedContainers.has(container)) {
      delegatedContainers.add(container);
      container.addEventListener("click", async (event) => {
        const target = event.target.closest("[data-friend-action]");
        if (!target) return;
        const action = target.dataset.friendAction;
        if (action === "request-party-join" || action === "invite-to-party") {
          await runPartySendAction(action, target, target.closest(".friend-row"));
          return;
        }
        if (action === "send-request") {
          target.disabled = true;
          try {
            await sendFriendRequest(target.dataset.id);
            setStatus("Friend request sent.");
            target.textContent = "Request sent";
            await refreshSnapshot();
          } catch (error) {
            setStatus(error.message || "Could not send friend request.", true);
            target.disabled = false;
          }
          return;
        }
        await runAction(action, target.dataset.id, target.closest(".friend-row"), target);
      });
    }
  }

  function render(container, options = {}) {
    clearTimeout(searchTimer);
    clearInterval(friendsRefreshTimer);
    snapshotVersion += 1;
    searchVersion += 1;
    activeContainer = container;
    joinInviteHandler = options.onJoinPartyInvite || null;
    joinRequestHandler = options.onJoinPartyRequest || null;
    acceptPartyRequestHandler = options.onAcceptPartyJoinRequest || null;
    inviteFriendHandler = options.onInviteFriend || null;
    endPartyHandler = options.onEndParty || null;
    partySettingsHandler = options.onOpenPartySettings || null;
    activePartyContext = options.activeParty || null;
    startPresenceHeartbeat();
    if (!container) return;
    if (!auth()?.user) {
      container.innerHTML =
        '<div class="hub-shell friends-shell"><header class="hub-hero"><span class="hub-hero-icon mi" aria-hidden="true">group</span>' +
        '<div><p class="hub-eyebrow">YOUR COMMUNITY</p><h1>Friends</h1><p>Find people by their Docs display name and invite them to play.</p></div></header>' +
        '<section class="hub-card hub-signin-card"><h2>Sign in to use Friends</h2><p>Friends and party invitations sync through your Supabase account.</p>' +
        '<button class="hub-button primary" type="button" id="friendsSignIn">Sign in</button></section></div>';
      container.querySelector("#friendsSignIn").addEventListener("click", () => auth()?.open());
      return;
    }
    container.innerHTML =
      '<div class="hub-shell friends-shell"><header class="hub-hero"><span class="hub-hero-icon mi" aria-hidden="true">group</span>' +
      '<div><p class="hub-eyebrow">YOUR COMMUNITY</p><h1>Friends</h1><p>See who is online, what they are playing, and invite or request to join.</p></div></header>' +
      '<section class="hub-card friend-party-banner" id="friendPartyBanner" hidden><div><strong>Your party lobby is open</strong><span>Friends can request to join or accept your invitation.</span></div>' +
      '<div class="friend-row-actions">' +
      (activePartyContext && activePartyContext.isOwner
        ? '<button class="hub-button" type="button" data-friend-action="party-settings">Party settings</button><button class="hub-button" type="button" data-friend-action="end-party">End party</button>'
        : "") + '</div></section>' +
      '<section class="hub-card friend-search-card"><label for="friendSearchInput">Find a friend</label>' +
      '<div class="friend-search-row"><input id="friendSearchInput" type="search" maxlength="24" placeholder="Search display names" autocomplete="off">' +
      '<button class="hub-button primary" type="button" id="friendSearchBtn">Search</button></div>' +
      '<div id="friendSearchResults" class="friend-list friend-search-results"></div></section>' +
      '<section class="hub-card friend-list-card"><div class="hub-card-heading"><div><p class="hub-eyebrow">YOUR PEOPLE</p><h2>Connections</h2></div>' +
      '<button class="hub-icon-button" type="button" id="friendsRefresh" aria-label="Refresh Friends" title="Refresh"><span class="mi" aria-hidden="true">refresh</span></button></div>' +
      '<div class="hub-tabs" role="tablist" aria-label="Friend sections">' +
      '<button type="button" data-friend-section="friends" role="tab" aria-selected="true">Friends</button>' +
      '<button type="button" data-friend-section="requests" role="tab" aria-selected="false">Requests</button>' +
      '<button type="button" data-friend-section="invites" role="tab" aria-selected="false">Party activity</button></div>' +
      '<p class="hub-status" id="friendsStatus" role="status" aria-live="polite"></p><div id="friendsList" class="friend-list"></div></section>' +
      '<p class="hub-footnote">Online game and tab activity is visible only to your friends. Activity refreshes automatically. These features require the latest <code>supabase.sql</code> schema.</p></div>';
    bindPageEvents(container);
    container.querySelector("#friendsRefresh").addEventListener("click", refreshSnapshot);
    container.querySelectorAll("[data-friend-section]").forEach((tab) => {
      tab.classList.toggle("selected", tab.dataset.friendSection === selectedSection);
    });
    refreshSnapshot();
    friendsRefreshTimer = setInterval(() => {
      if (activeContainer === container && !container.hidden && document.visibilityState === "visible") {
        refreshSnapshot({ quiet: true });
      }
    }, 15000);
  }

  function setPartyContext(context) {
    const next = context && context.roomCode && context.partyId ? context : null;
    if ((activePartyContext && next && activePartyContext.roomCode === next.roomCode &&
         activePartyContext.partyId === next.partyId &&
         activePartyContext.isOwner === next.isOwner &&
         JSON.stringify(activePartyContext.settings || {}) === JSON.stringify(next.settings || {})) ||
        (!activePartyContext && !next)) return;
    activePartyContext = next;
    if (activeContainer && !activeContainer.hidden) void refreshSnapshot({ quiet: true });
  }

  window.addEventListener("paperdocs:auth", () => {
    startPresenceHeartbeat();
    if (activeContainer && !activeContainer.hidden) refreshSnapshot({ quiet: true });
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      startPresenceHeartbeat();
      if (activeContainer && !activeContainer.hidden) refreshSnapshot({ quiet: true });
    }
  });
  window.addEventListener("pagehide", () => {
    if (presenceUserId) void removePresence(presenceUserId);
  });
  window.addEventListener("pageshow", startPresenceHeartbeat);
  startPresenceHeartbeat();

  window.PaperDocsFriends = {
    render,
    setPartyContext,
    loadSnapshot,
    getFriends: async () => (await loadSnapshot()).friends,
    sendPartyInvite,
    sendPartyJoinRequest,
    respondPartyInvite,
    respondPartyJoinRequest,
    completePartyJoinRequest,
    acceptPartyStartRequest,
    setActivity,
    getPartyActionCooldownRemaining: partyCooldownRemaining,
    refresh: refreshSnapshot
  };
})();
=======
(() => {
  "use strict";

  const AVATARS = {
    sun: "🌞",
    fox: "🦊",
    panda: "🐼",
    rocket: "🚀",
    rainbow: "🌈",
    cat: "🐱"
  };
  let activeContainer = null;
  let joinInviteHandler = null;
  let joinRequestHandler = null;
  let acceptPartyRequestHandler = null;
  let inviteFriendHandler = null;
  let endPartyHandler = null;
  let partySettingsHandler = null;
  let activePartyContext = null;
  let selectedSection = "friends";
  let searchTimer = null;
  let friendsRefreshTimer = null;
  let partyCooldownTimer = null;
  let presenceTimer = null;
  let presenceUserId = "";
  let presenceErrorShown = false;
  let presenceActivity = { context: "Document", gameId: "", gameName: "", partyRoomCode: "", partyId: "", partyStatus: "" };
  let snapshotVersion = 0;
  let searchVersion = 0;
  const autoJoinRequestIds = new Set();
  const autoJoiningRequestIds = new Set();
  const delegatedContainers = new WeakSet();
  const PRESENCE_HEARTBEAT_MS = 20000;
  const PRESENCE_ONLINE_MS = 90000;
  const PARTY_ACTION_COOLDOWN_MS = 10000;
  const PARTY_ACTION_COOLDOWN_KEY = "paperdocs.partyActionCooldownUntil.v1";
  const PRESENCE_SESSION_KEY = "paperdocs.friendPresenceSession.v1";

  function auth() {
    return window.PaperDocsAuth || null;
  }

  const autoApprovedRequestIds = new Set();
  async function autoApproveRequests(snapshot) {
    if (!activePartyContext || !activePartyContext.settings ||
        activePartyContext.settings.requireJoinApproval !== false) return;
    const request = snapshot.incomingJoinRequests.find((item) =>
      item.status === "pending" && !autoApprovedRequestIds.has(item.id)
    );
    if (!request) return;

    autoApprovedRequestIds.add(request.id);
    try {
      if (request.party_id) {
        await respondPartyJoinRequest(request.id, true);
      } else if (acceptPartyRequestHandler) {
        await acceptPartyRequestHandler(request);
      }
    } catch (error) {
      autoApprovedRequestIds.delete(request.id);
      setStatus(error.message || "Could not automatically approve the party request.", true);
      return;
    }
    await refreshSnapshot({ quiet: true, skipAutoApprove: true });
  }

  function signedInClient() {
    const account = auth();
    if (!account || !account.configured || !account.client) {
      throw new Error("Friend features need the Supabase setup from supabase.sql.");
    }
    if (!account.user) throw new Error("Sign in to use Friends.");
    return { client: account.client, user: account.user };
  }

  function presenceSessionId(userId) {
    const key = PRESENCE_SESSION_KEY + "." + String(userId || "anonymous");
    try {
      let id = sessionStorage.getItem(key);
      if (!id) {
        id = crypto.randomUUID();
        sessionStorage.setItem(key, id);
      }
      return id;
    } catch (error) {
      return crypto.randomUUID();
    }
  }

  function partyCooldownRemaining() {
    try {
      return Math.max(0, Number(localStorage.getItem(PARTY_ACTION_COOLDOWN_KEY) || 0) - Date.now());
    } catch (error) {
      return 0;
    }
  }

  function updatePartyCooldownButtons() {
    if (!activeContainer) return;
    const remaining = partyCooldownRemaining();
    const seconds = Math.ceil(remaining / 1000);
    activeContainer.querySelectorAll("[data-party-cooldown-label]").forEach((control) => {
      const baseLabel = control.dataset.partyCooldownLabel;
      const busy = control.dataset.partyCooldownBusy === "true";
      control.disabled = busy || remaining > 0;
      control.textContent = remaining > 0 ? baseLabel + " (" + seconds + "s)" : baseLabel;
    });
  }

  function markPartyAction() {
    const until = Date.now() + PARTY_ACTION_COOLDOWN_MS;
    try {
      localStorage.setItem(PARTY_ACTION_COOLDOWN_KEY, String(until));
    } catch (error) {
      console.warn("Could not save the party action cooldown locally.", error);
    }
    updatePartyCooldownButtons();
    clearInterval(partyCooldownTimer);
    partyCooldownTimer = setInterval(() => {
      updatePartyCooldownButtons();
      if (!partyCooldownRemaining()) {
        clearInterval(partyCooldownTimer);
        partyCooldownTimer = null;
      }
    }, 250);
  }

  function assertPartyActionAvailable() {
    const remaining = partyCooldownRemaining();
    if (remaining > 0) {
      throw new Error("Please wait " + Math.ceil(remaining / 1000) + " seconds before sending another party request.");
    }
  }

  async function publishPresence() {
    const account = auth();
    if (!account || !account.configured || !account.client || !account.user) return;
    presenceUserId = account.user.id;
    const row = {
      session_id: presenceSessionId(account.user.id),
      user_id: account.user.id,
      context: presenceActivity.context,
      game_id: presenceActivity.gameId || null,
      game_name: presenceActivity.gameName || null,
      party_room_code: presenceActivity.partyRoomCode || null,
      party_id: presenceActivity.partyId || null,
      party_status: presenceActivity.partyStatus || null,
      updated_at: new Date().toISOString()
    };
    try {
      const result = await account.client.from("friend_presence").upsert(row, { onConflict: "session_id" });
      if (result.error) throw result.error;
    } catch (error) {
      if (!presenceErrorShown) {
        presenceErrorShown = true;
        console.warn("Could not update friend presence. Run the latest supabase.sql to enable online status.", error);
      }
      if (activeContainer) setStatus("Online status needs the latest supabase.sql schema.", true);
      return;
    }
    presenceErrorShown = false;
  }

  async function removePresence(userId = presenceUserId) {
    const account = auth();
    if (!account || !account.client || !account.user || account.user.id !== userId || !userId) return;
    try {
      const result = await account.client.from("friend_presence").delete()
        .eq("session_id", presenceSessionId(userId))
        .eq("user_id", userId);
      if (result.error) throw result.error;
    } catch (error) {
      if (!presenceErrorShown) {
        presenceErrorShown = true;
        console.warn("Could not clear this Docs tab's friend presence.", error);
      }
    }
    if (presenceUserId === userId) presenceUserId = "";
  }

  function startPresenceHeartbeat() {
    const account = auth();
    if (!account || !account.configured || !account.client || !account.user) {
      clearInterval(presenceTimer);
      presenceTimer = null;
      presenceUserId = "";
      return;
    }
    presenceUserId = account.user.id;
    if (presenceTimer) return;
    void publishPresence();
    presenceTimer = setInterval(() => void publishPresence(), PRESENCE_HEARTBEAT_MS);
  }

  function setActivity(activity = {}) {
    const next = {
      context: String(activity.context || "Document").slice(0, 60),
      gameId: String(activity.gameId || "").slice(0, 120),
      gameName: String(activity.gameName || "").slice(0, 120),
      partyRoomCode: String(activity.partyRoomCode || "").trim().toUpperCase().slice(0, 12),
      partyId: String(activity.partyId || "").slice(0, 120),
      partyStatus: String(activity.partyStatus || "").slice(0, 24)
    };
    if (Object.keys(next).every((key) => next[key] === presenceActivity[key])) return;
    presenceActivity = next;
    void publishPresence();
  }

  function unwrap(result) {
    if (result.error) {
      const error = result.error;
      if (error.code === "42P01" || error.code === "PGRST205") {
        throw new Error("Friends are not set up yet. Run the latest supabase.sql in your Supabase SQL editor.");
      }
      throw new Error(error.message || "The friend request could not be completed.");
    }
    return result.data || [];
  }

  async function profilesFor(client, ids) {
    const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
    if (!uniqueIds.length) return new Map();
    const rows = unwrap(await client.from("profiles")
      .select("id,username,avatar")
      .in("id", uniqueIds));
    return new Map(rows.map((profile) => [profile.id, profile]));
  }

  async function loadSnapshot() {
    const { client, user } = signedInClient();
    const [friendRows, incomingRows, outgoingRows, incomingPartyRows, outgoingPartyRows, incomingJoinRows, outgoingJoinRows] = await Promise.all([
      client.from("friendships").select("friend_id,created_at").eq("user_id", user.id).order("created_at", { ascending: false }),
      client.from("friend_requests").select("id,sender_id,recipient_id,created_at").eq("recipient_id", user.id).eq("status", "pending").order("created_at", { ascending: false }),
      client.from("friend_requests").select("id,sender_id,recipient_id,created_at").eq("sender_id", user.id).eq("status", "pending").order("created_at", { ascending: false }),
      client.from("party_invites").select("id,sender_id,recipient_id,room_code,party_id,game_id,game_name,created_at").eq("recipient_id", user.id).eq("status", "pending").order("created_at", { ascending: false }),
      client.from("party_invites").select("id,sender_id,recipient_id,room_code,party_id,game_id,game_name,created_at").eq("sender_id", user.id).eq("status", "pending").order("created_at", { ascending: false }),
      client.from("party_join_requests").select("id,requester_id,host_id,room_code,party_id,game_id,game_name,status,created_at").eq("host_id", user.id).eq("status", "pending").order("created_at", { ascending: false }),
      client.from("party_join_requests").select("id,requester_id,host_id,room_code,party_id,game_id,game_name,status,created_at").eq("requester_id", user.id).order("created_at", { ascending: false }).limit(20)
    ]);
    const friends = unwrap(friendRows);
    const incoming = unwrap(incomingRows);
    const outgoing = unwrap(outgoingRows);
    const incomingParties = unwrap(incomingPartyRows);
    const outgoingParties = unwrap(outgoingPartyRows);
    const incomingJoinRequests = unwrap(incomingJoinRows);
    const outgoingJoinRequests = unwrap(outgoingJoinRows);
    const friendIds = friends.map((row) => row.friend_id);
    const presenceRows = friendIds.length
      ? unwrap(await client.from("friend_presence")
        .select("user_id,context,game_id,game_name,party_room_code,party_id,party_status,updated_at")
        .in("user_id", friendIds)
        .gt("updated_at", new Date(Date.now() - PRESENCE_ONLINE_MS).toISOString())
        .order("updated_at", { ascending: false }))
      : [];
    const presenceByUser = new Map();
    presenceRows.forEach((row) => {
      if (!presenceByUser.has(row.user_id)) presenceByUser.set(row.user_id, row);
    });
    const profileMap = await profilesFor(client, [
      ...friendIds,
      ...incoming.map((row) => row.sender_id),
      ...outgoing.map((row) => row.recipient_id),
      ...incomingParties.map((row) => row.sender_id),
      ...outgoingParties.map((row) => row.recipient_id),
      ...incomingJoinRequests.map((row) => row.requester_id),
      ...outgoingJoinRequests.map((row) => row.host_id)
    ]);
    return {
      friends: friends.map((row) => ({
        ...profileMap.get(row.friend_id),
        id: row.friend_id,
        createdAt: row.created_at,
        presence: presenceByUser.get(row.friend_id) || null
      })),
      incoming: incoming.map((row) => ({ ...profileMap.get(row.sender_id), id: row.id, userId: row.sender_id, createdAt: row.created_at })),
      outgoing: outgoing.map((row) => ({ ...profileMap.get(row.recipient_id), id: row.id, userId: row.recipient_id, createdAt: row.created_at })),
      incomingParties: incomingParties.map((row) => ({ ...profileMap.get(row.sender_id), ...row, username: profileMap.get(row.sender_id)?.username || "A friend" })),
      outgoingParties: outgoingParties.map((row) => ({ ...profileMap.get(row.recipient_id), ...row, username: profileMap.get(row.recipient_id)?.username || "A friend" })),
      incomingJoinRequests: incomingJoinRequests.map((row) => ({ ...profileMap.get(row.requester_id), ...row, username: profileMap.get(row.requester_id)?.username || "A friend" })),
      outgoingJoinRequests: outgoingJoinRequests.map((row) => ({ ...profileMap.get(row.host_id), ...row, username: profileMap.get(row.host_id)?.username || "A friend" }))
    };
  }

  async function searchProfiles(value) {
    const needle = String(value || "").trim().replace(/\s+/g, " ");
    if (needle.length < 2) return [];
    const { client, user } = signedInClient();
    const rows = unwrap(await client.from("profiles")
      .select("id,username,avatar")
      .ilike("username", "%" + needle.replace(/[%_]/g, "") + "%")
      .neq("id", user.id)
      .order("username", { ascending: true })
      .limit(10));
    return rows;
  }

  async function sendFriendRequest(targetId) {
    const { client } = signedInClient();
    const result = await client.rpc("send_friend_request", { p_target_id: targetId });
    if (result.error) unwrap(result);
    return result.data;
  }

  async function respondFriendRequest(requestId, accept) {
    const { client } = signedInClient();
    const result = await client.rpc("respond_friend_request", {
      p_request_id: requestId,
      p_accept: Boolean(accept)
    });
    if (result.error) unwrap(result);
  }

  async function removeFriend(friendId) {
    const { client } = signedInClient();
    const result = await client.rpc("remove_friend", { p_friend_id: friendId });
    if (result.error) unwrap(result);
  }

  async function sendPartyInvite(targetId, roomCode, partyId) {
    assertPartyActionAvailable();
    const { client } = signedInClient();
    const result = await client.rpc("send_party_invite", {
      p_target_id: targetId,
      p_room_code: roomCode,
      p_party_id: partyId
    });
    if (result.error) unwrap(result);
    markPartyAction();
    return result.data;
  }

  async function sendPartyJoinRequest(hostId, roomCode = "", partyId = "") {
    assertPartyActionAvailable();
    const { client } = signedInClient();
    const result = await client.rpc("send_party_join_request", {
      p_host_id: hostId,
      p_room_code: roomCode || null,
      p_party_id: partyId || null
    });
    if (result.error) unwrap(result);
    markPartyAction();
    return result.data;
  }

  async function respondPartyJoinRequest(requestId, accept) {
    const { client } = signedInClient();
    const result = await client.rpc("respond_party_join_request", {
      p_request_id: requestId,
      p_accept: Boolean(accept)
    });
    if (result.error) unwrap(result);
  }

  async function acceptPartyStartRequest(requestId, roomCode, partyId) {
    const { client } = signedInClient();
    const result = await client.rpc("accept_party_start_request", {
      p_request_id: requestId,
      p_room_code: roomCode,
      p_party_id: partyId
    });
    if (result.error) unwrap(result);
  }

  async function completePartyJoinRequest(requestId) {
    const { client } = signedInClient();
    const result = await client.rpc("complete_party_join_request", {
      p_request_id: requestId
    });
    if (result.error) unwrap(result);
  }

  async function respondPartyInvite(inviteId, accept) {
    const { client } = signedInClient();
    const result = await client.rpc("respond_party_invite", {
      p_invite_id: inviteId,
      p_accept: Boolean(accept)
    });
    if (result.error) unwrap(result);
  }

  function create(tag, className = "", text = "") {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function avatarNode(profile, className = "friend-avatar") {
    const avatar = create("span", className);
    avatar.setAttribute("aria-hidden", "true");
    const value = String(profile && profile.avatar || "");
    if (value.startsWith("data:image/")) {
      const image = document.createElement("img");
      image.alt = "";
      image.src = value;
      avatar.appendChild(image);
    } else if (value.startsWith("preset:") && AVATARS[value.slice(7)]) {
      avatar.textContent = AVATARS[value.slice(7)];
    } else {
      avatar.textContent = String(profile && profile.username || "?").trim().slice(0, 1).toUpperCase() || "?";
    }
    return avatar;
  }

  function button(label, className, action, id) {
    const node = create("button", className, label);
    node.type = "button";
    if (action) node.dataset.friendAction = action;
    if (id) node.dataset.id = id;
    return node;
  }

  function setStatus(message, isError = false) {
    if (!activeContainer) return;
    const status = activeContainer.querySelector("#friendsStatus");
    if (!status) return;
    status.textContent = message || "";
    status.classList.toggle("is-error", Boolean(isError));
  }

  function friendActivityText(profile) {
    if (profile.presence === undefined) return "Docs profile";
    if (!profile.presence) return "Offline";
    const presence = profile.presence;
    if (presence.party_status === "lobby" && presence.game_name) {
      return "Online · Hosting " + presence.game_name;
    }
    if (presence.game_name) return "Online · Playing " + presence.game_name;
    return "Online · " + (presence.context || "Using Docs");
  }

  function createUserRow(profile, actionLabel, action, id) {
    const row = create("div", "friend-row");
    const avatar = avatarNode(profile);
    if (profile.presence) avatar.classList.add("is-online");
    row.appendChild(avatar);
    const copy = create("div", "friend-row-copy");
    copy.appendChild(create("strong", "", profile.username || "Unnamed profile"));
    copy.appendChild(create("span", "", friendActivityText(profile)));
    row.appendChild(copy);
    if (actionLabel) row.appendChild(button(actionLabel, "hub-button", action, id || profile.id));
    return row;
  }

  function cooldownButton(label, action, id) {
    const control = button(label, "hub-button", action, id);
    control.dataset.partyCooldownLabel = label;
    return control;
  }

  function renderFriendsList(snapshot) {
    const list = activeContainer.querySelector("#friendsList");
    if (!list) return;
    const partyBanner = activeContainer.querySelector("#friendPartyBanner");
    if (partyBanner) partyBanner.hidden = !activePartyContext;
    list.replaceChildren();
    if (selectedSection === "friends") {
      if (!snapshot.friends.length) {
        list.appendChild(create("p", "hub-empty", "No friends yet. Search for a display name above to send a request."));
      }
      snapshot.friends.forEach((friend) => {
        const row = createUserRow(friend);
        const actions = create("div", "friend-row-actions");
        row.dataset.roomCode = "";
        row.dataset.partyId = "";
        row.dataset.gameId = "";
        if (friend.presence && friend.presence.party_status === "lobby" &&
            friend.presence.party_room_code && friend.presence.party_id) {
          row.dataset.roomCode = friend.presence.party_room_code;
          row.dataset.partyId = friend.presence.party_id;
          row.dataset.gameId = friend.presence.game_id || "";
        }
        actions.append(cooldownButton("Request to join", "request-party-join", friend.id));
        const invite = cooldownButton("Invite to party", "invite-to-party", friend.id);
        if (activePartyContext && activePartyContext.roomCode && activePartyContext.partyId) {
          invite.dataset.roomCode = activePartyContext.roomCode;
          invite.dataset.partyId = activePartyContext.partyId;
        }
        actions.appendChild(invite);
        actions.append(button("Remove", "hub-button", "remove", friend.id));
        row.appendChild(actions);
        list.appendChild(row);
      });
    } else if (selectedSection === "requests") {
      if (!snapshot.incoming.length && !snapshot.outgoing.length) {
        list.appendChild(create("p", "hub-empty", "Friend requests will appear here."));
      }
      snapshot.incoming.forEach((request) => {
        const row = createUserRow(request, "", "", request.id);
        const actions = create("div", "friend-row-actions");
        actions.append(button("Accept", "hub-button primary", "accept-request", request.id));
        actions.append(button("Decline", "hub-button", "decline-request", request.id));
        row.appendChild(actions);
        list.appendChild(row);
      });
      snapshot.outgoing.forEach((request) => {
        const row = createUserRow(request, "Pending", "", request.id);
        row.classList.add("is-pending");
        list.appendChild(row);
      });
    } else {
      const all = [
        ...snapshot.incomingParties.map((invite) => ({ ...invite, incoming: true })),
        ...snapshot.outgoingParties.map((invite) => ({ ...invite, incoming: false })),
        ...snapshot.incomingJoinRequests.map((request) => ({ ...request, incoming: true, joinRequest: true })),
        ...snapshot.outgoingJoinRequests.map((request) => ({ ...request, incoming: false, joinRequest: true }))
      ];
      if (!all.length) {
        list.appendChild(create("p", "hub-empty", "Party invitations and join requests from friends will appear here."));
      }
      all.forEach((invite) => {
        const row = create("div", "friend-row party-invite-row");
        row.appendChild(avatarNode(invite));
        const copy = create("div", "friend-row-copy");
        let title;
        let detail;
        if (invite.joinRequest && invite.incoming) {
          title = invite.party_id
            ? invite.username + " wants to join your " + (invite.game_name || "party")
            : invite.username + " wants to start a party with you";
          detail = invite.party_id
            ? "Accept to let them join your party."
            : "Accept to choose a game and create a party lobby for them to join.";
        } else if (invite.joinRequest) {
          title = "Request to join " + invite.username + "'s " + (invite.game_name || "party");
          detail = invite.status === "accepted" ? "Your request was accepted." :
            invite.status === "joined" ? "You joined this party." :
            invite.status === "declined" ? "Your request was declined." : "Waiting for a response.";
        } else {
          title = invite.incoming
            ? invite.username + " invited you to " + (invite.game_name || "a party")
            : "Invite sent to " + invite.username;
          detail = invite.incoming ? "Join their party when you're ready." : "Waiting for a response.";
        }
        copy.appendChild(create("strong", "", title));
        copy.appendChild(create("span", "", detail));
        row.appendChild(copy);
        if (invite.joinRequest && invite.incoming) {
          const actions = create("div", "friend-row-actions");
          actions.append(button("Accept", "hub-button primary", "accept-party-request", invite.id));
          actions.append(button("Decline", "hub-button", "decline-party-request", invite.id));
          row.appendChild(actions);
        } else if (invite.joinRequest && !invite.incoming && invite.status === "accepted") {
          row.appendChild(button("Join party", "hub-button primary", "join-requested-party", invite.id));
        } else if (!invite.joinRequest && invite.incoming) {
          const actions = create("div", "friend-row-actions");
          actions.append(button("Join party", "hub-button primary", "accept-party", invite.id));
          actions.append(button("Decline", "hub-button", "decline-party", invite.id));
          row.appendChild(actions);
        }
        row.dataset.roomCode = invite.room_code || "";
        row.dataset.partyId = invite.party_id || "";
        row.dataset.gameId = invite.game_id || "";
        row.dataset.joinRequest = invite.joinRequest ? "true" : "false";
        list.appendChild(row);
      });
    }
    updatePartyCooldownButtons();
  }

  async function refreshSnapshot(options = {}) {
    const version = ++snapshotVersion;
    try {
      if (!options.quiet) setStatus("Loading your friends…");
      const snapshot = await loadSnapshot();
      if (version !== snapshotVersion) return snapshot;
      renderFriendsList(snapshot);
      if (!options.quiet) setStatus("");
      if (!options.skipAutoJoin) void joinAcceptedRequest(snapshot);
      if (!options.skipAutoApprove) void autoApproveRequests(snapshot);
      return snapshot;
    } catch (error) {
      if (version !== snapshotVersion) return null;
      renderFriendsList({ friends: [], incoming: [], outgoing: [], incomingParties: [], outgoingParties: [], incomingJoinRequests: [], outgoingJoinRequests: [] });
      setStatus(error.message || "Could not load Friends.", true);
      return null;
    }
  }

  async function joinAcceptedRequest(snapshot) {
    if (!joinRequestHandler) return;
    const request = snapshot.outgoingJoinRequests.find((item) =>
      item.status === "accepted" &&
      autoJoinRequestIds.has(item.id) &&
      !autoJoiningRequestIds.has(item.id)
    );
    if (!request) return;

    autoJoinRequestIds.delete(request.id);
    autoJoiningRequestIds.add(request.id);
    try {
      await joinRequestHandler(request);
    } catch (error) {
      setStatus(
        "Your request was accepted, but joining automatically failed. Use Join party to retry. " +
          (error.message || ""),
        true
      );
    } finally {
      autoJoiningRequestIds.delete(request.id);
    }
  }

  async function runAction(action, id, row, control) {
    if (control) {
      control.disabled = true;
      if (control.dataset.partyCooldownLabel) control.dataset.partyCooldownBusy = "true";
    }
    try {
      if (action === "accept-request") await respondFriendRequest(id, true);
      else if (action === "decline-request") await respondFriendRequest(id, false);
      else if (action === "remove") {
        if (!window.confirm("Remove this friend?")) return;
        await removeFriend(id);
      } else if (action === "end-party") {
        if (!endPartyHandler) throw new Error("Ending the party is unavailable.");
        await endPartyHandler();
      } else if (action === "party-settings") {
        if (!partySettingsHandler) throw new Error("Party settings are unavailable.");
        await partySettingsHandler();
      } else if (action === "decline-party") await respondPartyInvite(id, false);
      else if (action === "accept-party") {
        const inviteRow = row.closest(".party-invite-row");
        if (!joinInviteHandler) throw new Error("Party joining is unavailable.");
        await joinInviteHandler({
          id,
          room_code: inviteRow.dataset.roomCode,
          party_id: inviteRow.dataset.partyId,
          game_id: inviteRow.dataset.gameId
        });
      } else if (action === "accept-party-request") {
        const requestRow = row.closest(".party-invite-row");
        const request = {
          id,
          room_code: requestRow.dataset.roomCode,
          party_id: requestRow.dataset.partyId,
          game_id: requestRow.dataset.gameId
        };
        if (!request.party_id) {
          if (!acceptPartyRequestHandler) throw new Error("Starting a party from this request is unavailable.");
          await acceptPartyRequestHandler(request);
        } else {
          await respondPartyJoinRequest(id, true);
        }
      } else if (action === "decline-party-request") {
        await respondPartyJoinRequest(id, false);
      } else if (action === "join-requested-party") {
        const requestRow = row.closest(".party-invite-row");
        if (!joinRequestHandler) throw new Error("Party joining is unavailable.");
        await joinRequestHandler({
          id,
          room_code: requestRow.dataset.roomCode,
          party_id: requestRow.dataset.partyId,
          game_id: requestRow.dataset.gameId
        });
      }
      await refreshSnapshot();
    } catch (error) {
      setStatus(error.message || "That action could not be completed.", true);
    } finally {
      if (control && control.isConnected) {
        control.dataset.partyCooldownBusy = "false";
        control.disabled = false;
        updatePartyCooldownButtons();
      }
    }
  }

  async function runPartySendAction(action, control, row) {
    control.disabled = true;
    control.dataset.partyCooldownBusy = "true";
    try {
      if (action === "request-party-join") {
        const requestId = await sendPartyJoinRequest(control.dataset.id, row.dataset.roomCode, row.dataset.partyId);
        if (typeof requestId === "string" && requestId) autoJoinRequestIds.add(requestId);
        setStatus(row.dataset.partyId
          ? "Party join request sent. You can send another party request in 10 seconds."
          : "Party request sent. If they accept, they can create a party for you to join.");
      } else {
        if (control.dataset.roomCode && control.dataset.partyId) {
          await sendPartyInvite(control.dataset.id, control.dataset.roomCode, control.dataset.partyId);
        } else if (inviteFriendHandler) {
          const sent = await inviteFriendHandler(control.dataset.id);
          if (sent === false) return;
        } else {
          throw new Error("Start a party before inviting this friend.");
        }
        setStatus("Party invitation sent. You can send another party request in 10 seconds.");
      }
      await refreshSnapshot({ quiet: true });
    } catch (error) {
      setStatus(error.message || "Could not send the party request.", true);
    } finally {
      if (control.isConnected) {
        control.dataset.partyCooldownBusy = "false";
        updatePartyCooldownButtons();
      }
    }
  }

  function bindPageEvents(container) {
    const searchInput = container.querySelector("#friendSearchInput");
    const results = container.querySelector("#friendSearchResults");
    const search = async () => {
      const version = ++searchVersion;
      const query = searchInput.value.trim();
      results.replaceChildren();
      if (query.length < 2) {
        setStatus("Enter at least two characters to search profiles.");
        return;
      }
      try {
        setStatus("Searching profiles…");
        const users = await searchProfiles(query);
        if (version !== searchVersion) return;
        if (!users.length) results.appendChild(create("p", "hub-empty", "No profiles matched that name."));
        users.forEach((profile) => {
          const row = createUserRow(profile, "Add friend", "send-request", profile.id);
          results.appendChild(row);
        });
        setStatus("");
      } catch (error) {
        if (version !== searchVersion) return;
        setStatus(error.message || "Could not search profiles.", true);
      }
    };

    searchInput.addEventListener("input", () => {
      clearTimeout(searchTimer);
      if (searchInput.value.trim().length < 2) {
        results.replaceChildren();
        return;
      }
      searchTimer = setTimeout(search, 280);
    });
    container.querySelector("#friendSearchBtn").addEventListener("click", search);
    searchInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        search();
      }
    });

    container.querySelectorAll("[data-friend-section]").forEach((tab) => {
      tab.addEventListener("click", () => {
        selectedSection = tab.dataset.friendSection;
        container.querySelectorAll("[data-friend-section]").forEach((item) => {
          item.classList.toggle("selected", item === tab);
          item.setAttribute("aria-selected", item === tab ? "true" : "false");
        });
        refreshSnapshot();
      });
    });

    if (!delegatedContainers.has(container)) {
      delegatedContainers.add(container);
      container.addEventListener("click", async (event) => {
        const target = event.target.closest("[data-friend-action]");
        if (!target) return;
        const action = target.dataset.friendAction;
        if (action === "request-party-join" || action === "invite-to-party") {
          await runPartySendAction(action, target, target.closest(".friend-row"));
          return;
        }
        if (action === "send-request") {
          target.disabled = true;
          try {
            await sendFriendRequest(target.dataset.id);
            setStatus("Friend request sent.");
            target.textContent = "Request sent";
            await refreshSnapshot();
          } catch (error) {
            setStatus(error.message || "Could not send friend request.", true);
            target.disabled = false;
          }
          return;
        }
        await runAction(action, target.dataset.id, target.closest(".friend-row"), target);
      });
    }
  }

  function render(container, options = {}) {
    clearTimeout(searchTimer);
    clearInterval(friendsRefreshTimer);
    snapshotVersion += 1;
    searchVersion += 1;
    activeContainer = container;
    joinInviteHandler = options.onJoinPartyInvite || null;
    joinRequestHandler = options.onJoinPartyRequest || null;
    acceptPartyRequestHandler = options.onAcceptPartyJoinRequest || null;
    inviteFriendHandler = options.onInviteFriend || null;
    endPartyHandler = options.onEndParty || null;
    partySettingsHandler = options.onOpenPartySettings || null;
    activePartyContext = options.activeParty || null;
    startPresenceHeartbeat();
    if (!container) return;
    if (!auth()?.user) {
      container.innerHTML =
        '<div class="hub-shell friends-shell"><header class="hub-hero"><span class="hub-hero-icon mi" aria-hidden="true">group</span>' +
        '<div><p class="hub-eyebrow">YOUR COMMUNITY</p><h1>Friends</h1><p>Find people by their Docs display name and invite them to play.</p></div></header>' +
        '<section class="hub-card hub-signin-card"><h2>Sign in to use Friends</h2><p>Friends and party invitations sync through your Supabase account.</p>' +
        '<button class="hub-button primary" type="button" id="friendsSignIn">Sign in</button></section></div>';
      container.querySelector("#friendsSignIn").addEventListener("click", () => auth()?.open());
      return;
    }
    container.innerHTML =
      '<div class="hub-shell friends-shell"><header class="hub-hero"><span class="hub-hero-icon mi" aria-hidden="true">group</span>' +
      '<div><p class="hub-eyebrow">YOUR COMMUNITY</p><h1>Friends</h1><p>See who is online, what they are playing, and invite or request to join.</p></div></header>' +
      '<section class="hub-card friend-party-banner" id="friendPartyBanner" hidden><div><strong>Your party lobby is open</strong><span>Friends can request to join or accept your invitation.</span></div>' +
      '<div class="friend-row-actions">' +
      (activePartyContext && activePartyContext.isOwner
        ? '<button class="hub-button" type="button" data-friend-action="party-settings">Party settings</button><button class="hub-button" type="button" data-friend-action="end-party">End party</button>'
        : "") + '</div></section>' +
      '<section class="hub-card friend-search-card"><label for="friendSearchInput">Find a friend</label>' +
      '<div class="friend-search-row"><input id="friendSearchInput" type="search" maxlength="24" placeholder="Search display names" autocomplete="off">' +
      '<button class="hub-button primary" type="button" id="friendSearchBtn">Search</button></div>' +
      '<div id="friendSearchResults" class="friend-list friend-search-results"></div></section>' +
      '<section class="hub-card friend-list-card"><div class="hub-card-heading"><div><p class="hub-eyebrow">YOUR PEOPLE</p><h2>Connections</h2></div>' +
      '<button class="hub-icon-button" type="button" id="friendsRefresh" aria-label="Refresh Friends" title="Refresh"><span class="mi" aria-hidden="true">refresh</span></button></div>' +
      '<div class="hub-tabs" role="tablist" aria-label="Friend sections">' +
      '<button type="button" data-friend-section="friends" role="tab" aria-selected="true">Friends</button>' +
      '<button type="button" data-friend-section="requests" role="tab" aria-selected="false">Requests</button>' +
      '<button type="button" data-friend-section="invites" role="tab" aria-selected="false">Party activity</button></div>' +
      '<p class="hub-status" id="friendsStatus" role="status" aria-live="polite"></p><div id="friendsList" class="friend-list"></div></section>' +
      '<p class="hub-footnote">Online game and tab activity is visible only to your friends. Activity refreshes automatically. These features require the latest <code>supabase.sql</code> schema.</p></div>';
    bindPageEvents(container);
    container.querySelector("#friendsRefresh").addEventListener("click", refreshSnapshot);
    container.querySelectorAll("[data-friend-section]").forEach((tab) => {
      tab.classList.toggle("selected", tab.dataset.friendSection === selectedSection);
    });
    refreshSnapshot();
    friendsRefreshTimer = setInterval(() => {
      if (activeContainer === container && !container.hidden && document.visibilityState === "visible") {
        refreshSnapshot({ quiet: true });
      }
    }, 15000);
  }

  function setPartyContext(context) {
    const next = context && context.roomCode && context.partyId ? context : null;
    if ((activePartyContext && next && activePartyContext.roomCode === next.roomCode &&
         activePartyContext.partyId === next.partyId &&
         activePartyContext.isOwner === next.isOwner &&
         JSON.stringify(activePartyContext.settings || {}) === JSON.stringify(next.settings || {})) ||
        (!activePartyContext && !next)) return;
    activePartyContext = next;
    if (activeContainer && !activeContainer.hidden) void refreshSnapshot({ quiet: true });
  }

  window.addEventListener("paperdocs:auth", () => {
    startPresenceHeartbeat();
    if (activeContainer && !activeContainer.hidden) refreshSnapshot({ quiet: true });
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      startPresenceHeartbeat();
      if (activeContainer && !activeContainer.hidden) refreshSnapshot({ quiet: true });
    }
  });
  window.addEventListener("pagehide", () => {
    if (presenceUserId) void removePresence(presenceUserId);
  });
  window.addEventListener("pageshow", startPresenceHeartbeat);
  startPresenceHeartbeat();

  window.PaperDocsFriends = {
    render,
    setPartyContext,
    loadSnapshot,
    getFriends: async () => (await loadSnapshot()).friends,
    sendPartyInvite,
    sendPartyJoinRequest,
    respondPartyInvite,
    respondPartyJoinRequest,
    completePartyJoinRequest,
    acceptPartyStartRequest,
    setActivity,
    getPartyActionCooldownRemaining: partyCooldownRemaining,
    refresh: refreshSnapshot
  };
})();
>>>>>>> ca57b9e3a1d65f787735b211f47cb8e324597d31
