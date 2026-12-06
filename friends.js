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
  let selectedSection = "friends";
  let searchTimer = null;
  let snapshotVersion = 0;
  let searchVersion = 0;
  const delegatedContainers = new WeakSet();

  function auth() {
    return window.PaperDocsAuth || null;
  }

  function signedInClient() {
    const account = auth();
    if (!account || !account.configured || !account.client) {
      throw new Error("Friend features need the Supabase setup from supabase.sql.");
    }
    if (!account.user) throw new Error("Sign in to use Friends.");
    return { client: account.client, user: account.user };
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
    const [friendRows, incomingRows, outgoingRows, incomingPartyRows, outgoingPartyRows] = await Promise.all([
      client.from("friendships").select("friend_id,created_at").eq("user_id", user.id).order("created_at", { ascending: false }),
      client.from("friend_requests").select("id,sender_id,recipient_id,created_at").eq("recipient_id", user.id).eq("status", "pending").order("created_at", { ascending: false }),
      client.from("friend_requests").select("id,sender_id,recipient_id,created_at").eq("sender_id", user.id).eq("status", "pending").order("created_at", { ascending: false }),
      client.from("party_invites").select("id,sender_id,recipient_id,room_code,party_id,game_id,game_name,created_at").eq("recipient_id", user.id).eq("status", "pending").order("created_at", { ascending: false }),
      client.from("party_invites").select("id,sender_id,recipient_id,room_code,party_id,game_id,game_name,created_at").eq("sender_id", user.id).eq("status", "pending").order("created_at", { ascending: false })
    ]);
    const friends = unwrap(friendRows);
    const incoming = unwrap(incomingRows);
    const outgoing = unwrap(outgoingRows);
    const incomingParties = unwrap(incomingPartyRows);
    const outgoingParties = unwrap(outgoingPartyRows);
    const profileMap = await profilesFor(client, [
      ...friends.map((row) => row.friend_id),
      ...incoming.map((row) => row.sender_id),
      ...outgoing.map((row) => row.recipient_id),
      ...incomingParties.map((row) => row.sender_id),
      ...outgoingParties.map((row) => row.recipient_id)
    ]);
    return {
      friends: friends.map((row) => ({ ...profileMap.get(row.friend_id), id: row.friend_id, createdAt: row.created_at })),
      incoming: incoming.map((row) => ({ ...profileMap.get(row.sender_id), id: row.id, userId: row.sender_id, createdAt: row.created_at })),
      outgoing: outgoing.map((row) => ({ ...profileMap.get(row.recipient_id), id: row.id, userId: row.recipient_id, createdAt: row.created_at })),
      incomingParties: incomingParties.map((row) => ({ ...profileMap.get(row.sender_id), ...row, username: profileMap.get(row.sender_id)?.username || "A friend" })),
      outgoingParties: outgoingParties.map((row) => ({ ...profileMap.get(row.recipient_id), ...row, username: profileMap.get(row.recipient_id)?.username || "A friend" }))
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
    const { client } = signedInClient();
    const result = await client.rpc("send_party_invite", {
      p_target_id: targetId,
      p_room_code: roomCode,
      p_party_id: partyId
    });
    if (result.error) unwrap(result);
    return result.data;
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

  function createUserRow(profile, actionLabel, action, id) {
    const row = create("div", "friend-row");
    row.appendChild(avatarNode(profile));
    const copy = create("div", "friend-row-copy");
    copy.appendChild(create("strong", "", profile.username || "Unnamed profile"));
    copy.appendChild(create("span", "", "Docs profile"));
    row.appendChild(copy);
    if (actionLabel) row.appendChild(button(actionLabel, "hub-button", action, id || profile.id));
    return row;
  }

  function renderFriendsList(snapshot) {
    const list = activeContainer.querySelector("#friendsList");
    if (!list) return;
    list.replaceChildren();
    if (selectedSection === "friends") {
      if (!snapshot.friends.length) {
        list.appendChild(create("p", "hub-empty", "No friends yet. Search for a display name above to send a request."));
      }
      snapshot.friends.forEach((friend) => {
        const row = createUserRow(friend, "Remove", "remove", friend.id);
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
        ...snapshot.outgoingParties.map((invite) => ({ ...invite, incoming: false }))
      ];
      if (!all.length) {
        list.appendChild(create("p", "hub-empty", "Party invitations from friends will appear here."));
      }
      all.forEach((invite) => {
        const row = create("div", "friend-row party-invite-row");
        row.appendChild(avatarNode(invite));
        const copy = create("div", "friend-row-copy");
        copy.appendChild(create("strong", "", invite.incoming
          ? invite.username + " invited you to " + (invite.game_name || "a party")
          : "Invite sent to " + invite.username));
        copy.appendChild(create("span", "", invite.incoming ? "Join their party when you're ready." : "Waiting for a response"));
        row.appendChild(copy);
        if (invite.incoming) {
          const actions = create("div", "friend-row-actions");
          actions.append(button("Join party", "hub-button primary", "accept-party", invite.id));
          actions.append(button("Decline", "hub-button", "decline-party", invite.id));
          row.appendChild(actions);
        }
        row.dataset.roomCode = invite.room_code || "";
        row.dataset.partyId = invite.party_id || "";
        row.dataset.gameId = invite.game_id || "";
        list.appendChild(row);
      });
    }
  }

  async function refreshSnapshot() {
    const version = ++snapshotVersion;
    try {
      setStatus("Loading your friends…");
      const snapshot = await loadSnapshot();
      if (version !== snapshotVersion) return snapshot;
      renderFriendsList(snapshot);
      setStatus("");
      return snapshot;
    } catch (error) {
      if (version !== snapshotVersion) return null;
      renderFriendsList({ friends: [], incoming: [], outgoing: [], incomingParties: [], outgoingParties: [] });
      setStatus(error.message || "Could not load Friends.", true);
      return null;
    }
  }

  async function runAction(action, id, row, control) {
    if (control) control.disabled = true;
    try {
      if (action === "accept-request") await respondFriendRequest(id, true);
      else if (action === "decline-request") await respondFriendRequest(id, false);
      else if (action === "remove") {
        if (!window.confirm("Remove this friend?")) return;
        await removeFriend(id);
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
      }
      await refreshSnapshot();
    } catch (error) {
      setStatus(error.message || "That action could not be completed.", true);
    } finally {
      if (control && control.isConnected) control.disabled = false;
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
    snapshotVersion += 1;
    searchVersion += 1;
    activeContainer = container;
    joinInviteHandler = options.onJoinPartyInvite || null;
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
      '<div><p class="hub-eyebrow">YOUR COMMUNITY</p><h1>Friends</h1><p>Find people by their Docs display name and invite them to play together.</p></div></header>' +
      '<section class="hub-card friend-search-card"><label for="friendSearchInput">Find a friend</label>' +
      '<div class="friend-search-row"><input id="friendSearchInput" type="search" maxlength="24" placeholder="Search display names" autocomplete="off">' +
      '<button class="hub-button primary" type="button" id="friendSearchBtn">Search</button></div>' +
      '<div id="friendSearchResults" class="friend-list friend-search-results"></div></section>' +
      '<section class="hub-card friend-list-card"><div class="hub-card-heading"><div><p class="hub-eyebrow">YOUR PEOPLE</p><h2>Connections</h2></div>' +
      '<button class="hub-icon-button" type="button" id="friendsRefresh" aria-label="Refresh Friends" title="Refresh"><span class="mi" aria-hidden="true">refresh</span></button></div>' +
      '<div class="hub-tabs" role="tablist" aria-label="Friend sections">' +
      '<button type="button" data-friend-section="friends" role="tab" aria-selected="true">Friends</button>' +
      '<button type="button" data-friend-section="requests" role="tab" aria-selected="false">Requests</button>' +
      '<button type="button" data-friend-section="invites" role="tab" aria-selected="false">Party invites</button></div>' +
      '<p class="hub-status" id="friendsStatus" role="status" aria-live="polite"></p><div id="friendsList" class="friend-list"></div></section>' +
      '<p class="hub-footnote">Friend features require the latest <code>supabase.sql</code> schema and a signed-in account.</p></div>';
    bindPageEvents(container);
    container.querySelector("#friendsRefresh").addEventListener("click", refreshSnapshot);
    container.querySelectorAll("[data-friend-section]").forEach((tab) => {
      tab.classList.toggle("selected", tab.dataset.friendSection === selectedSection);
    });
    refreshSnapshot();
  }

  window.PaperDocsFriends = {
    render,
    loadSnapshot,
    getFriends: async () => (await loadSnapshot()).friends,
    sendPartyInvite,
    respondPartyInvite,
    refresh: refreshSnapshot
  };
})();
