<<<<<<< HEAD
/*
 * Docs accounts: display-name/password auth backed by Supabase email/password.
 *
 * - Display names are mapped to internal, deterministic email aliases because
 *   Supabase Auth requires an email address for password-based accounts.
 * - The display name is also saved to the user's profile for other features.
 * - Profiles live in Supabase (`profiles` table) when it is available and fall
 *   back to this browser so the flow still works before the SQL is run.
 */
(() => {
  "use strict";

  const config = window.PAPERDOCS_CONFIG || {};
  const url = String(config.supabaseUrl || "").trim().replace(/\/+$/, "").replace(/\/rest\/v1$/i, "");
  const key = String(config.supabaseAnonKey || "").trim();
  const sdk = window.supabase;
  const client = url && key && sdk && typeof sdk.createClient === "function"
    ? sdk.createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } })
    : null;

  const API = url ? url + "/rest/v1" : "";
  const PROFILE_STORE = "paperdocs.profiles.v1";
  const NAME_STORE = "paperdocs.usernames.v1";
  const NAME_RE = /^[A-Za-z0-9](?:[A-Za-z0-9 ._'’-]{1,22})[A-Za-z0-9]$/;

  const AVATARS = [
    { id: "sun", emoji: "🌞", color: "#f9ab00", label: "Sun" },
    { id: "fox", emoji: "🦊", color: "#e8710a", label: "Fox" },
    { id: "panda", emoji: "🐼", color: "#5f6368", label: "Panda" },
    { id: "rocket", emoji: "🚀", color: "#1a73e8", label: "Rocket" },
    { id: "rainbow", emoji: "🌈", color: "#9334e6", label: "Rainbow" },
    { id: "cat", emoji: "🐱", color: "#188038", label: "Cat" }
  ];

  const $ = (id) => document.getElementById(id);
  const dialog = $("authDialog");
  const closeBtn = $("authCloseBtn");
  const form = $("authForm");
  const title = $("authTitle");
  const subtitle = $("authSubtitle");
  const message = $("authMessage");
  const submit = $("authSubmitBtn");
  const switchBtn = $("authSwitchBtn");
  const signOutBtn = $("authSignOutBtn");
  const username = $("authUsername");
  const password = $("authPassword");
  const avatarBtn = $("accountBtn");
  const userState = $("authUserState");
  const footnote = $("authFootnote");
  const welcomeToast = $("authWelcomeToast");

  const profilePanel = $("authProfilePanel");
  const profileUsername = $("profileUsername");
  const profileHint = $("profileUsernameHint");
  const profileMessage = $("profileMessage");
  const profileSaveBtn = $("profileSaveBtn");
  const profileAvatarPreview = $("profileAvatarPreview");
  const profileAvatarChoices = $("profileAvatarChoices");
  const profileAvatarFile = $("profileAvatarFile");

  const accountPanel = $("authAccountPanel");
  const accountAvatar = $("authAccountAvatar");
  const accountName = $("authAccountName");
  const accountNote = $("authAccountNote");
  const editProfileBtn = $("authEditProfileBtn");

  const popoverAvatar = $("accountPopoverAvatar");
  const popoverName = $("accountPopoverName");
  const popoverSub = $("accountPopoverSub");
  const manageBtn = $("accountManageBtn");

  let view = "signin";
  let currentUser = null;
  let currentProfile = null;
  let pendingAvatar = "preset:sun";
  let profileNote = "";
  let lastAuthKey = "";
  let sessionSerial = 0;
  let promptedForProfile = false;
  let initialSessionHandled = false;
  let welcomeToastTimer = 0;

  /* ------------------------------------------------------------- storage */

  function readJSON(storeKey, fallback) {
    try {
      const raw = localStorage.getItem(storeKey);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : fallback;
    } catch (error) {
      return fallback;
    }
  }

  function writeJSON(storeKey, value) {
    try {
      localStorage.setItem(storeKey, JSON.stringify(value));
    } catch (error) {
      // Profile storage is a convenience; ignore quota errors.
    }
  }

  function localProfile(id) {
    const profiles = readJSON(PROFILE_STORE, {});
    const entry = profiles[id];
    return entry && typeof entry === "object" ? entry : null;
  }

  function saveLocalProfile(profile) {
    if (!profile || !profile.id) return;
    const profiles = readJSON(PROFILE_STORE, {});
    profiles[profile.id] = {
      username: profile.username || "",
      avatar: profile.avatar || "",
      updatedAt: Date.now()
    };
    writeJSON(PROFILE_STORE, profiles);
  }

  function localNameOwner(name) {
    const names = readJSON(NAME_STORE, {});
    const entry = names[String(name || "").toLowerCase()];
    return entry && entry.id ? entry.id : "";
  }

  function rememberName(name, id) {
    const clean = String(name || "").trim();
    if (!clean || !id) return;
    const names = readJSON(NAME_STORE, {});
    names[clean.toLowerCase()] = { id, name: clean };
    writeJSON(NAME_STORE, names);
  }

  function forgetName(name, id) {
    const clean = String(name || "").trim();
    if (!clean || !id) return;
    const names = readJSON(NAME_STORE, {});
    const entry = names[clean.toLowerCase()];
    if (entry && entry.id === id) {
      delete names[clean.toLowerCase()];
      writeJSON(NAME_STORE, names);
    }
  }

  function nameTakenLocally(name, id) {
    const owner = localNameOwner(name);
    return Boolean(owner && owner !== id);
  }

  /* -------------------------------------------------------------- helpers */

  function cleanName(value) {
    return String(value || "").replace(/\s+/g, " ").trim().slice(0, 24);
  }

  function authAlias(name) {
    const bytes = new TextEncoder().encode(String(name || "").trim().toLowerCase());
    const localPart = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    return "user-" + localPart + "@accounts.paperdocs.invalid";
  }

  function presetFor(value) {
    const raw = String(value || "");
    if (!raw.startsWith("preset:")) return null;
    return AVATARS.find((item) => item.id === raw.slice(7)) || null;
  }

  function avatarFor(profile) {
    return String(profile && profile.avatar || "").trim();
  }

  function displayName(profile, user) {
    const meta = user && user.user_metadata && typeof user.user_metadata === "object" ? user.user_metadata : {};
    return String(
      profile && profile.username ||
      meta.username ||
      meta.full_name ||
      meta.name ||
      "You"
    ).trim();
  }

  function paintAvatar(el, avatar, fallback) {
    if (!el) return;
    el.style.backgroundImage = "";
    el.style.backgroundColor = "";
    el.style.background = "";
    el.style.backgroundSize = "";
    el.style.backgroundPosition = "";
    el.textContent = "";
    el.classList.remove("has-photo");
    const preset = presetFor(avatar);
    if (preset) {
      el.style.background = preset.color;
      el.style.color = "#fff";
      el.textContent = preset.emoji;
      return;
    }
    if (String(avatar || "").startsWith("data:image/")) {
      el.style.backgroundImage = 'url("' + avatar + '")';
      el.style.backgroundSize = "cover";
      el.style.backgroundPosition = "center";
      el.classList.add("has-photo");
      return;
    }
    el.style.background = "#0b57d0";
    el.style.color = "#fff";
    el.textContent = (String(fallback || "?").trim()[0] || "?").toUpperCase();
  }

  function setMessage(el, text, error = false, success = false) {
    if (!el) return;
    el.textContent = text || "";
    el.classList.toggle("is-error", Boolean(error));
    el.classList.toggle("is-success", Boolean(success));
  }

  function withProfileMeta(user, profile) {
    if (!user) return null;
    const meta = user.user_metadata && typeof user.user_metadata === "object" ? user.user_metadata : {};
    return {
      ...user,
      user_metadata: {
        ...meta,
        username: profile.username || meta.username || "",
        full_name: profile.username || meta.full_name || ""
      }
    };
  }

  /* -------------------------------------------------------------- network */

  async function withTimeout(promise, ms) {
    let timer = 0;
    try {
      return await Promise.race([
        promise,
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error("Request timed out")), ms);
        })
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function accessToken() {
    if (!client) return "";
    try {
      const { data } = await client.auth.getSession();
      return data && data.session ? data.session.access_token || "" : "";
    } catch (error) {
      return "";
    }
  }

  function profileHeaders(token) {
    return {
      apikey: key,
      Authorization: "Bearer " + (token || key),
      "Content-Type": "application/json",
      "Cache-Control": "no-cache"
    };
  }

  async function fetchRemoteProfile(userId, token) {
    if (!API || !token) return null;
    const response = await withTimeout(fetch(
      API + "/profiles?select=username,avatar&id=eq." + encodeURIComponent(userId) + "&limit=1",
      { headers: profileHeaders(token), cache: "no-store" }
    ), 4500);
    if (!response.ok) throw new Error("Profile lookup failed (" + response.status + ")");
    const rows = await response.json();
    return Array.isArray(rows) && rows.length ? rows[0] : null;
  }

  async function remoteNameTaken(name, userId, token) {
    if (!API) return false;
    const ownerFilter = userId ? "&id=neq." + encodeURIComponent(userId) : "";
    const response = await withTimeout(fetch(
      API + "/profiles?select=id&username_lower=eq." + encodeURIComponent(name.toLowerCase()) +
        ownerFilter + "&limit=1",
      { headers: profileHeaders(token || key), cache: "no-store" }
    ), 4500);
    if (!response.ok) throw new Error("Name lookup failed (" + response.status + ")");
    const rows = await response.json();
    return Array.isArray(rows) && rows.length > 0;
  }

  async function saveRemoteProfile(userId, name, avatar, token) {
    if (!API || !token) return { saved: false, unavailable: true };
    let response;
    try {
      response = await withTimeout(fetch(API + "/profiles?on_conflict=id", {
        method: "POST",
        headers: {
          ...profileHeaders(token),
          Prefer: "resolution=merge-duplicates,return=minimal"
        },
        body: JSON.stringify([{
          id: userId,
          username: name,
          username_lower: name.toLowerCase(),
          avatar,
          updated_at: new Date().toISOString()
        }])
      }), 6000);
    } catch (error) {
      return { saved: false, unavailable: true };
    }
    if (response.ok || response.status === 201 || response.status === 204) {
      return { saved: true };
    }
    const body = await response.text().catch(() => "");
    if (response.status === 409 || /23505|duplicate key|unique/i.test(body)) {
      return { saved: false, taken: true };
    }
    return { saved: false, unavailable: true };
  }

  /* --------------------------------------------------------------- avatars */

  function buildAvatarChoices() {
    if (!profileAvatarChoices) return;
    profileAvatarChoices.innerHTML = "";
    AVATARS.forEach((item) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "profile-avatar-choice";
      button.dataset.avatar = "preset:" + item.id;
      button.style.background = item.color;
      button.textContent = item.emoji;
      button.setAttribute("aria-label", "Use the " + item.label + " picture");
      button.addEventListener("click", () => {
        pendingAvatar = "preset:" + item.id;
        paintProfileAvatar();
      });
      profileAvatarChoices.appendChild(button);
    });
    paintProfileAvatar();
  }

  function paintProfileAvatar() {
    if (!profileAvatarPreview) return;
    const name = profileUsername ? profileUsername.value : "";
    paintAvatar(profileAvatarPreview, pendingAvatar, name || "?");
    if (profileAvatarChoices) {
      Array.from(profileAvatarChoices.children).forEach((button) => {
        button.classList.toggle("selected", button.dataset.avatar === pendingAvatar);
      });
    }
  }

  function resizeImage(file) {
    return new Promise((resolve, reject) => {
      if (!file || !/^image\//.test(file.type)) {
        reject(new Error("Choose an image file."));
        return;
      }
      if (file.size > 8 * 1024 * 1024) {
        reject(new Error("That picture is too large. Choose one under 8 MB."));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Could not read that picture."));
      reader.onload = () => {
        const image = new Image();
        image.onerror = () => reject(new Error("That picture could not be opened."));
        image.onload = () => {
          const size = 144;
          const canvas = document.createElement("canvas");
          canvas.width = size;
          canvas.height = size;
          const context = canvas.getContext("2d");
          context.fillStyle = "#ffffff";
          context.fillRect(0, 0, size, size);
          const scale = Math.max(size / image.width, size / image.height);
          const width = image.width * scale;
          const height = image.height * scale;
          context.drawImage(image, (size - width) / 2, (size - height) / 2, width, height);
          resolve(canvas.toDataURL("image/jpeg", 0.86));
        };
        image.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  /* ----------------------------------------------------------------- views */

  function profileRequired() {
    return Boolean(currentUser) && !String(currentProfile && currentProfile.username || "").trim();
  }

  function setView(next) {
    view = next;
    const isForm = next === "signin" || next === "signup";
    if (form) form.hidden = !isForm;
    if (profilePanel) profilePanel.hidden = next !== "profile";
    if (accountPanel) accountPanel.hidden = next !== "account";
    if (switchBtn) {
      switchBtn.hidden = Boolean(currentUser) || !isForm;
      switchBtn.textContent = next === "signup" ? "Already have an account? Sign in" : "Create an account";
    }
    if (signOutBtn) signOutBtn.hidden = !currentUser || (next !== "account" && next !== "profile");
    if (closeBtn) closeBtn.hidden = next === "profile" && profileRequired();
    if (footnote) footnote.hidden = next === "account" || next === "profile";

    const titles = {
      signin: ["Sign in", "Sign in to use your Docs account on other devices."],
      signup: ["Create your account", "Choose a unique display name and password."],
      profile: ["Make it yours", "Pick a name nobody else has and a profile picture."],
      account: ["Your account", "Your name and picture appear in shared documents."]
    };
    const copy = titles[next] || titles.signin;
    if (title) title.textContent = copy[0];
    if (subtitle) subtitle.textContent = copy[1];
    if (submit) submit.textContent = next === "signup" ? "Create account" : "Sign in";
    if (password) password.autocomplete = next === "signup" ? "new-password" : "current-password";

    if (userState) {
      userState.hidden = true;
      userState.textContent = "";
    }
    if (accountNote) {
      accountNote.textContent = next === "account" ? profileNote : "";
      accountNote.classList.toggle("is-success", Boolean(profileNote) && next === "account");
    }

    setTimeout(() => {
      if (!dialog || !dialog.open) return;
      if (next === "profile" && profileUsername) profileUsername.focus();
      else if (next === "signin" || next === "signup") {
        const target = username && !username.value ? username : (next === "signin" && username && username.value ? password : username);
        if (target) target.focus();
      }
    }, 40);
  }

  function showWelcomeToast() {
    if (!welcomeToast) return;
    clearTimeout(welcomeToastTimer);
    if (dialog && dialog.open) {
      welcomeToast.classList.add("in-dialog");
      dialog.insertBefore(welcomeToast, dialog.firstChild);
    } else {
      welcomeToast.classList.remove("in-dialog");
    }
    welcomeToast.hidden = false;
    welcomeToast.classList.add("visible");
    welcomeToastTimer = setTimeout(() => {
      welcomeToast.classList.remove("visible");
      welcomeToast.hidden = true;
      welcomeToast.classList.remove("in-dialog");
      const toast = $("toast");
      if (toast && welcomeToast.parentNode === dialog) toast.after(welcomeToast);
    }, 3000);
  }

  function paintChrome() {
    const name = displayName(currentProfile, currentUser);
    const avatar = avatarFor(currentProfile);
    paintAvatar(avatarBtn, avatar, currentUser ? name : "?");
    if (avatarBtn) {
      avatarBtn.title = currentUser ? name : "Sign in or manage account";
      avatarBtn.setAttribute("aria-label", currentUser ? "Account: " + name : "Sign in or manage account");
    }
    if (popoverAvatar) paintAvatar(popoverAvatar, avatar, currentUser ? name : "?");
    if (popoverName) popoverName.textContent = currentUser ? name : "You";
    if (popoverSub) popoverSub.textContent = currentUser ? "Signed in" : "Local workspace";

    if (accountAvatar) paintAvatar(accountAvatar, avatar, name);
    if (accountName) accountName.textContent = name;

    if (profileUsername && currentProfile && currentProfile.username && view === "profile") {
      profileUsername.value = currentProfile.username;
    }

    const authKey = currentUser ? currentUser.id + "|" + name + "|" + avatar : "";
    if (authKey !== lastAuthKey) {
      lastAuthKey = authKey;
      window.dispatchEvent(new CustomEvent("paperdocs:auth", { detail: { user: currentUser, profile: currentProfile } }));
    }
  }

  function prepareProfile(profile) {
    pendingAvatar = (profile && profile.avatar) || "preset:" + AVATARS[0].id;
    if (profileUsername) profileUsername.value = (profile && profile.username) || "";
    setMessage(profileMessage, "");
    if (profileHint) {
      profileHint.textContent = "3–24 characters. Letters, numbers, spaces, dots, dashes, underscores, and apostrophes.";
      profileHint.classList.remove("is-error");
    }
    buildAvatarChoices();
  }

  function authErrorMessage(error) {
    const raw = String(error && error.message || "");
    if (/already registered|already been registered|user already exists/i.test(raw)) {
      return "That display name is already taken. Try another one or sign in.";
    }
    if (/invalid login credentials/i.test(raw)) {
      return "That display name and password do not match. Check them and try again.";
    }
    if (/password.*(at least|least|6|characters)/i.test(raw)) {
      return "Use a password with at least 6 characters.";
    }
    if (/rate limit|too many/i.test(raw)) {
      return "Too many attempts. Wait a minute and try again.";
    }
    if (/signup.*disabled|signups? not allowed/i.test(raw)) {
      return "New accounts are turned off for this project. Enable Email sign-ups in Supabase.";
    }
    return raw || "Something went wrong. Try again.";
  }

  async function establishSession(session, options = {}) {
    const serial = ++sessionSerial;
    if (!session || !session.user) {
      currentUser = null;
      currentProfile = null;
      paintChrome();
      if (dialog && dialog.open) setView("signin");
      return;
    }

    const token = session.access_token || await accessToken();
    let profile = {
      username: "",
      avatar: "",
      ...(localProfile(session.user.id) || {})
    };
    const meta = session.user.user_metadata && typeof session.user.user_metadata === "object" ? session.user.user_metadata : {};
    profile.username = String(meta.username || "").trim() || profile.username || "";
    profile.avatar = profile.avatar || "";

    if (token) {
      try {
        const remote = await fetchRemoteProfile(session.user.id, token);
        if (remote) {
          profile.username = String(remote.username || "").trim() || profile.username;
          profile.avatar = String(remote.avatar || "").trim() || profile.avatar;
        } else if (profile.username) {
          const saved = await saveRemoteProfile(
            session.user.id,
            profile.username,
            profile.avatar || "preset:" + AVATARS[0].id,
            token
          );
          if (saved.taken) profile.username = "";
        }
      } catch (error) {
        // The profiles table may not exist yet. The local copy still works.
      }
    }

    if (serial !== sessionSerial) return;

    currentProfile = { username: profile.username || "", avatar: profile.avatar || "" };
    currentUser = withProfileMeta(session.user, currentProfile);
    saveLocalProfile({ id: session.user.id, ...currentProfile });
    if (currentProfile.username) rememberName(currentProfile.username, session.user.id);
    paintChrome();

    if (dialog && dialog.open) {
      if (currentProfile.username) {
        setView("account");
      } else {
        prepareProfile(currentProfile);
        setView("profile");
      }
    } else if (!currentProfile.username && !promptedForProfile && options.prompt !== false) {
      promptedForProfile = true;
      prepareProfile(currentProfile);
      if (dialog) dialog.showModal();
      setView("profile");
    }
  }

  /* ---------------------------------------------------------------- actions */

  function open() {
    if (profileMessage) setMessage(profileMessage, "");
    setMessage(message, "");
    if (!client) {
      setView("signin");
      setMessage(message, "Accounts and cross-device rooms are not configured. Add your Supabase URL and anon key to config.js, then run supabase.sql in your Supabase project.", true);
    } else if (currentUser && currentProfile && currentProfile.username) {
      setView("account");
    } else if (currentUser) {
      prepareProfile(currentProfile || {});
      setView("profile");
    } else {
      setView(view === "signup" ? "signup" : "signin");
    }
    if (dialog && !dialog.open) dialog.showModal();
  }

  if (avatarBtn) avatarBtn.addEventListener("click", () => {
    if (currentUser && currentProfile && currentProfile.username && window.PaperDocsOpenPage) {
      window.PaperDocsOpenPage("profile");
      return;
    }
    open();
  });
  if (manageBtn) manageBtn.addEventListener("click", open);
  if (closeBtn) {
    closeBtn.addEventListener("click", () => {
      if (profileRequired() && view === "profile") return;
      if (dialog) dialog.close();
    });
  }
  if (dialog) {
    dialog.addEventListener("cancel", (event) => {
      if (profileRequired() && view === "profile") {
        event.preventDefault();
        setMessage(profileMessage, "Choose a display name and picture to finish setting up your account.", true);
      }
    });
    dialog.addEventListener("click", (event) => {
      if (event.target !== dialog) return;
      if (profileRequired() && view === "profile") {
        setMessage(profileMessage, "Choose a display name and picture to finish setting up your account.", true);
        return;
      }
      dialog.close();
    });
  }

  if (switchBtn) {
    switchBtn.addEventListener("click", () => {
      setView(view === "signup" ? "signin" : "signup");
      setMessage(message, "");
    });
  }

  if (form) {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!client) {
        setMessage(message, "Add your Supabase URL and anon key to config.js first.", true);
        return;
      }
      submit.disabled = true;
      submit.textContent = view === "signup" ? "Creating…" : "Signing in…";
      setMessage(message, "");
      try {
        const name = cleanName(username.value);
        if (name.length < 3 || !NAME_RE.test(name)) {
          setMessage(message, "Use a display name between 3 and 24 characters. Start and end with a letter or number.", true);
          return;
        }
        const credentials = { email: authAlias(name), password: password.value };
        if (view === "signup") {
          try {
            if (await remoteNameTaken(name, "", "")) {
              setMessage(message, "That display name is already taken. Try another one.", true);
              return;
            }
          } catch (error) {
            // Supabase Auth's deterministic alias still enforces uniqueness if profiles are unavailable.
          }
          const result = await client.auth.signUp({
            ...credentials,
            options: { data: { username: name, full_name: name } }
          });
          if (result.error) throw result.error;
          if (result.data && result.data.session) {
            await establishSession(result.data.session, { prompt: true });
            if (window.PaperDocsVault) window.PaperDocsVault.captureAccountPassword(name, password.value);
          } else {
            setMessage(message, "Supabase is requiring email confirmation. Turn off Confirm email in Authentication → Providers → Email so display-name accounts can sign in.", true);
          }
          password.value = "";
          showWelcomeToast();
        } else {
          const result = await client.auth.signInWithPassword(credentials);
          if (result.error) throw result.error;
          await establishSession(result.data && result.data.session, { prompt: true });
          if (window.PaperDocsVault) window.PaperDocsVault.captureAccountPassword(name, password.value);
          password.value = "";
          showWelcomeToast();
        }
      } catch (error) {
        setMessage(message, authErrorMessage(error), true);
      } finally {
        submit.disabled = false;
        submit.textContent = view === "signup" ? "Create account" : "Sign in";
      }
    });
  }

  if (signOutBtn) {
    signOutBtn.addEventListener("click", async () => {
      if (!client) return;
      signOutBtn.disabled = true;
      try {
        const { error } = await client.auth.signOut();
        if (error) throw error;
        sessionSerial += 1;
        currentUser = null;
        currentProfile = null;
        pendingAvatar = "preset:sun";
        profileNote = "";
        if (username) username.value = "";
        if (password) password.value = "";
        paintChrome();
        setView("signin");
        setMessage(message, "You have signed out.", false, true);
      } catch (error) {
        setMessage(accountNote, authErrorMessage(error), true);
      } finally {
        signOutBtn.disabled = false;
      }
    });
  }

  if (editProfileBtn) {
    editProfileBtn.addEventListener("click", () => {
      prepareProfile(currentProfile || {});
      setView("profile");
    });
  }

  if (profileUsername) {
    profileUsername.addEventListener("input", () => {
      paintProfileAvatar();
      const name = cleanName(profileUsername.value);
      if (!name) {
        setMessage(profileMessage, "");
        if (profileHint) profileHint.classList.remove("is-error");
        return;
      }
      if (nameTakenLocally(name, currentUser && currentUser.id)) {
        if (profileHint) {
          profileHint.textContent = "That name is already taken. Try another one.";
          profileHint.classList.add("is-error");
        }
      } else if (profileHint) {
        profileHint.textContent = "3–24 characters. Letters, numbers, spaces, dots, dashes, underscores, and apostrophes.";
        profileHint.classList.remove("is-error");
      }
    });
  }

  if (profileAvatarFile) {
    profileAvatarFile.addEventListener("change", async () => {
      const file = profileAvatarFile.files && profileAvatarFile.files[0];
      if (!file) return;
      try {
        pendingAvatar = await resizeImage(file);
        paintProfileAvatar();
        setMessage(profileMessage, "Looking good. Save to keep it.", false, true);
      } catch (error) {
        setMessage(profileMessage, error.message || "Could not use that picture.", true);
      } finally {
        profileAvatarFile.value = "";
      }
    });
  }

  if (profilePanel) {
    profilePanel.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!currentUser) {
        setMessage(profileMessage, "Sign in first, then choose your name.", true);
        return;
      }
      const name = cleanName(profileUsername.value);
      if (name.length < 3 || name.length > 24) {
        setMessage(profileMessage, "Choose a name between 3 and 24 characters.", true);
        return;
      }
      if (!NAME_RE.test(name)) {
        setMessage(profileMessage, "Use letters, numbers, spaces, dots, dashes, underscores, or apostrophes. Start and end with a letter or number.", true);
        return;
      }
      if (nameTakenLocally(name, currentUser.id)) {
        setMessage(profileMessage, "That name is already taken. Try another one.", true);
        return;
      }

      profileSaveBtn.disabled = true;
      profileSaveBtn.textContent = "Saving…";
      setMessage(profileMessage, "");
      try {
        const token = await accessToken();
        let remoteUnavailable = !token;
        const previousName = currentProfile && currentProfile.username;
        const nameChanged = previousName && previousName.toLowerCase() !== name.toLowerCase();
        if (token) {
          try {
            if (await remoteNameTaken(name, currentUser.id, token)) {
              setMessage(profileMessage, "That name is already taken. Try another one.", true);
              return;
            }
          } catch (error) {
            remoteUnavailable = true;
          }
        }
        if (nameChanged) {
          const { data, error } = await client.auth.updateUser({
            email: authAlias(name),
            data: { username: name, full_name: name }
          });
          if (error) throw error;
          if (data && data.user) currentUser = withProfileMeta(data.user, { username: name, avatar: pendingAvatar });
        }
        if (token) {
          const avatar = pendingAvatar || "preset:sun";
          const remoteSave = await saveRemoteProfile(currentUser.id, name, avatar, token);
          if (remoteSave.taken) {
            if (nameChanged) {
              const { data, error } = await client.auth.updateUser({
                email: authAlias(previousName),
                data: { username: previousName, full_name: previousName }
              });
              if (error) {
                throw new Error("That name was just taken, and the previous sign-in name could not be restored. " + authErrorMessage(error));
              }
              if (data && data.user) currentUser = withProfileMeta(data.user, currentProfile || {});
            }
            setMessage(profileMessage, "That name was just taken. Try another one.", true);
            return;
          }
          if (!remoteSave.saved) remoteUnavailable = true;
        }

        const avatar = pendingAvatar || "preset:sun";
        currentProfile = { username: name, avatar };
        currentUser = withProfileMeta(currentUser, currentProfile);
        saveLocalProfile({ id: currentUser.id, username: name, avatar });
        if (previousName && previousName.toLowerCase() !== name.toLowerCase()) {
          forgetName(previousName, currentUser.id);
        }
        rememberName(name, currentUser.id);

        profileNote = remoteUnavailable
          ? "Saved on this device. Run supabase.sql in Supabase to sync names and pictures across devices."
          : "";
        paintChrome();
        setView("account");
      } catch (error) {
        setMessage(profileMessage, authErrorMessage(error), true);
      } finally {
        profileSaveBtn.disabled = false;
        profileSaveBtn.textContent = "Save profile";
      }
    });
  }

  /* ------------------------------------------------------------ auth state */

  if (client) {
    client.auth.getSession().then(({ data }) => {
      if (initialSessionHandled) return;
      initialSessionHandled = true;
      establishSession(data && data.session, { prompt: true });
    }).catch(() => paintChrome());

    client.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") {
        sessionSerial += 1;
        currentUser = null;
        currentProfile = null;
        paintChrome();
        if (dialog && dialog.open) setView("signin");
        return;
      }
      if (event === "INITIAL_SESSION" && !initialSessionHandled) {
        initialSessionHandled = true;
        establishSession(session, { prompt: true });
        return;
      }
      if (event === "TOKEN_REFRESHED") return;
      if (event === "USER_UPDATED") {
        if (session && session.user && currentUser && session.user.id === currentUser.id) {
          currentUser = withProfileMeta(session.user, currentProfile || {});
          paintChrome();
          return;
        }
      }
      if (session && session.user && currentUser && session.user.id === currentUser.id &&
          currentProfile && currentProfile.username && event !== "SIGNED_IN") {
        return;
      }
      establishSession(session, { prompt: event === "SIGNED_IN" || event === "INITIAL_SESSION" });
    });
  } else {
    paintChrome();
  }

  window.PaperDocsAuth = {
    get client() { return client; },
    get user() { return currentUser; },
    get profile() { return currentProfile; },
    get configured() { return Boolean(client); },
    open,
    editProfile() {
      if (!currentUser) {
        open();
        return;
      }
      prepareProfile(currentProfile || {});
      setView("profile");
      if (dialog && !dialog.open) dialog.showModal();
    }
  };
})();
=======
/*
 * Docs accounts: display-name/password auth backed by Supabase email/password.
 *
 * - Display names are mapped to internal, deterministic email aliases because
 *   Supabase Auth requires an email address for password-based accounts.
 * - The display name is also saved to the user's profile for other features.
 * - Profiles live in Supabase (`profiles` table) when it is available and fall
 *   back to this browser so the flow still works before the SQL is run.
 */
(() => {
  "use strict";

  const config = window.PAPERDOCS_CONFIG || {};
  const url = String(config.supabaseUrl || "").trim().replace(/\/+$/, "").replace(/\/rest\/v1$/i, "");
  const key = String(config.supabaseAnonKey || "").trim();
  const sdk = window.supabase;
  const client = url && key && sdk && typeof sdk.createClient === "function"
    ? sdk.createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } })
    : null;

  const API = url ? url + "/rest/v1" : "";
  const PROFILE_STORE = "paperdocs.profiles.v1";
  const NAME_STORE = "paperdocs.usernames.v1";
  const NAME_RE = /^[A-Za-z0-9](?:[A-Za-z0-9 ._'’-]{1,22})[A-Za-z0-9]$/;

  const AVATARS = [
    { id: "sun", emoji: "🌞", color: "#f9ab00", label: "Sun" },
    { id: "fox", emoji: "🦊", color: "#e8710a", label: "Fox" },
    { id: "panda", emoji: "🐼", color: "#5f6368", label: "Panda" },
    { id: "rocket", emoji: "🚀", color: "#1a73e8", label: "Rocket" },
    { id: "rainbow", emoji: "🌈", color: "#9334e6", label: "Rainbow" },
    { id: "cat", emoji: "🐱", color: "#188038", label: "Cat" }
  ];

  const $ = (id) => document.getElementById(id);
  const dialog = $("authDialog");
  const closeBtn = $("authCloseBtn");
  const form = $("authForm");
  const title = $("authTitle");
  const subtitle = $("authSubtitle");
  const message = $("authMessage");
  const submit = $("authSubmitBtn");
  const switchBtn = $("authSwitchBtn");
  const signOutBtn = $("authSignOutBtn");
  const username = $("authUsername");
  const password = $("authPassword");
  const avatarBtn = $("accountBtn");
  const userState = $("authUserState");
  const footnote = $("authFootnote");
  const welcomeToast = $("authWelcomeToast");

  const profilePanel = $("authProfilePanel");
  const profileUsername = $("profileUsername");
  const profileHint = $("profileUsernameHint");
  const profileMessage = $("profileMessage");
  const profileSaveBtn = $("profileSaveBtn");
  const profileAvatarPreview = $("profileAvatarPreview");
  const profileAvatarChoices = $("profileAvatarChoices");
  const profileAvatarFile = $("profileAvatarFile");

  const accountPanel = $("authAccountPanel");
  const accountAvatar = $("authAccountAvatar");
  const accountName = $("authAccountName");
  const accountNote = $("authAccountNote");
  const editProfileBtn = $("authEditProfileBtn");

  const popoverAvatar = $("accountPopoverAvatar");
  const popoverName = $("accountPopoverName");
  const popoverSub = $("accountPopoverSub");
  const manageBtn = $("accountManageBtn");

  let view = "signin";
  let currentUser = null;
  let currentProfile = null;
  let pendingAvatar = "preset:sun";
  let profileNote = "";
  let lastAuthKey = "";
  let sessionSerial = 0;
  let promptedForProfile = false;
  let initialSessionHandled = false;
  let welcomeToastTimer = 0;

  /* ------------------------------------------------------------- storage */

  function readJSON(storeKey, fallback) {
    try {
      const raw = localStorage.getItem(storeKey);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : fallback;
    } catch (error) {
      return fallback;
    }
  }

  function writeJSON(storeKey, value) {
    try {
      localStorage.setItem(storeKey, JSON.stringify(value));
    } catch (error) {
      // Profile storage is a convenience; ignore quota errors.
    }
  }

  function localProfile(id) {
    const profiles = readJSON(PROFILE_STORE, {});
    const entry = profiles[id];
    return entry && typeof entry === "object" ? entry : null;
  }

  function saveLocalProfile(profile) {
    if (!profile || !profile.id) return;
    const profiles = readJSON(PROFILE_STORE, {});
    profiles[profile.id] = {
      username: profile.username || "",
      avatar: profile.avatar || "",
      updatedAt: Date.now()
    };
    writeJSON(PROFILE_STORE, profiles);
  }

  function localNameOwner(name) {
    const names = readJSON(NAME_STORE, {});
    const entry = names[String(name || "").toLowerCase()];
    return entry && entry.id ? entry.id : "";
  }

  function rememberName(name, id) {
    const clean = String(name || "").trim();
    if (!clean || !id) return;
    const names = readJSON(NAME_STORE, {});
    names[clean.toLowerCase()] = { id, name: clean };
    writeJSON(NAME_STORE, names);
  }

  function forgetName(name, id) {
    const clean = String(name || "").trim();
    if (!clean || !id) return;
    const names = readJSON(NAME_STORE, {});
    const entry = names[clean.toLowerCase()];
    if (entry && entry.id === id) {
      delete names[clean.toLowerCase()];
      writeJSON(NAME_STORE, names);
    }
  }

  function nameTakenLocally(name, id) {
    const owner = localNameOwner(name);
    return Boolean(owner && owner !== id);
  }

  /* -------------------------------------------------------------- helpers */

  function cleanName(value) {
    return String(value || "").replace(/\s+/g, " ").trim().slice(0, 24);
  }

  function authAlias(name) {
    const bytes = new TextEncoder().encode(String(name || "").trim().toLowerCase());
    const localPart = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    return "user-" + localPart + "@accounts.paperdocs.invalid";
  }

  function presetFor(value) {
    const raw = String(value || "");
    if (!raw.startsWith("preset:")) return null;
    return AVATARS.find((item) => item.id === raw.slice(7)) || null;
  }

  function avatarFor(profile) {
    return String(profile && profile.avatar || "").trim();
  }

  function displayName(profile, user) {
    const meta = user && user.user_metadata && typeof user.user_metadata === "object" ? user.user_metadata : {};
    return String(
      profile && profile.username ||
      meta.username ||
      meta.full_name ||
      meta.name ||
      "You"
    ).trim();
  }

  function paintAvatar(el, avatar, fallback) {
    if (!el) return;
    el.style.backgroundImage = "";
    el.style.backgroundColor = "";
    el.style.background = "";
    el.style.backgroundSize = "";
    el.style.backgroundPosition = "";
    el.textContent = "";
    el.classList.remove("has-photo");
    const preset = presetFor(avatar);
    if (preset) {
      el.style.background = preset.color;
      el.style.color = "#fff";
      el.textContent = preset.emoji;
      return;
    }
    if (String(avatar || "").startsWith("data:image/")) {
      el.style.backgroundImage = 'url("' + avatar + '")';
      el.style.backgroundSize = "cover";
      el.style.backgroundPosition = "center";
      el.classList.add("has-photo");
      return;
    }
    el.style.background = "#0b57d0";
    el.style.color = "#fff";
    el.textContent = (String(fallback || "?").trim()[0] || "?").toUpperCase();
  }

  function setMessage(el, text, error = false, success = false) {
    if (!el) return;
    el.textContent = text || "";
    el.classList.toggle("is-error", Boolean(error));
    el.classList.toggle("is-success", Boolean(success));
  }

  function withProfileMeta(user, profile) {
    if (!user) return null;
    const meta = user.user_metadata && typeof user.user_metadata === "object" ? user.user_metadata : {};
    return {
      ...user,
      user_metadata: {
        ...meta,
        username: profile.username || meta.username || "",
        full_name: profile.username || meta.full_name || ""
      }
    };
  }

  /* -------------------------------------------------------------- network */

  async function withTimeout(promise, ms) {
    let timer = 0;
    try {
      return await Promise.race([
        promise,
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error("Request timed out")), ms);
        })
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function accessToken() {
    if (!client) return "";
    try {
      const { data } = await client.auth.getSession();
      return data && data.session ? data.session.access_token || "" : "";
    } catch (error) {
      return "";
    }
  }

  function profileHeaders(token) {
    return {
      apikey: key,
      Authorization: "Bearer " + (token || key),
      "Content-Type": "application/json",
      "Cache-Control": "no-cache"
    };
  }

  async function fetchRemoteProfile(userId, token) {
    if (!API || !token) return null;
    const response = await withTimeout(fetch(
      API + "/profiles?select=username,avatar&id=eq." + encodeURIComponent(userId) + "&limit=1",
      { headers: profileHeaders(token), cache: "no-store" }
    ), 4500);
    if (!response.ok) throw new Error("Profile lookup failed (" + response.status + ")");
    const rows = await response.json();
    return Array.isArray(rows) && rows.length ? rows[0] : null;
  }

  async function remoteNameTaken(name, userId, token) {
    if (!API) return false;
    const ownerFilter = userId ? "&id=neq." + encodeURIComponent(userId) : "";
    const response = await withTimeout(fetch(
      API + "/profiles?select=id&username_lower=eq." + encodeURIComponent(name.toLowerCase()) +
        ownerFilter + "&limit=1",
      { headers: profileHeaders(token || key), cache: "no-store" }
    ), 4500);
    if (!response.ok) throw new Error("Name lookup failed (" + response.status + ")");
    const rows = await response.json();
    return Array.isArray(rows) && rows.length > 0;
  }

  async function saveRemoteProfile(userId, name, avatar, token) {
    if (!API || !token) return { saved: false, unavailable: true };
    let response;
    try {
      response = await withTimeout(fetch(API + "/profiles?on_conflict=id", {
        method: "POST",
        headers: {
          ...profileHeaders(token),
          Prefer: "resolution=merge-duplicates,return=minimal"
        },
        body: JSON.stringify([{
          id: userId,
          username: name,
          username_lower: name.toLowerCase(),
          avatar,
          updated_at: new Date().toISOString()
        }])
      }), 6000);
    } catch (error) {
      return { saved: false, unavailable: true };
    }
    if (response.ok || response.status === 201 || response.status === 204) {
      return { saved: true };
    }
    const body = await response.text().catch(() => "");
    if (response.status === 409 || /23505|duplicate key|unique/i.test(body)) {
      return { saved: false, taken: true };
    }
    return { saved: false, unavailable: true };
  }

  /* --------------------------------------------------------------- avatars */

  function buildAvatarChoices() {
    if (!profileAvatarChoices) return;
    profileAvatarChoices.innerHTML = "";
    AVATARS.forEach((item) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "profile-avatar-choice";
      button.dataset.avatar = "preset:" + item.id;
      button.style.background = item.color;
      button.textContent = item.emoji;
      button.setAttribute("aria-label", "Use the " + item.label + " picture");
      button.addEventListener("click", () => {
        pendingAvatar = "preset:" + item.id;
        paintProfileAvatar();
      });
      profileAvatarChoices.appendChild(button);
    });
    paintProfileAvatar();
  }

  function paintProfileAvatar() {
    if (!profileAvatarPreview) return;
    const name = profileUsername ? profileUsername.value : "";
    paintAvatar(profileAvatarPreview, pendingAvatar, name || "?");
    if (profileAvatarChoices) {
      Array.from(profileAvatarChoices.children).forEach((button) => {
        button.classList.toggle("selected", button.dataset.avatar === pendingAvatar);
      });
    }
  }

  function resizeImage(file) {
    return new Promise((resolve, reject) => {
      if (!file || !/^image\//.test(file.type)) {
        reject(new Error("Choose an image file."));
        return;
      }
      if (file.size > 8 * 1024 * 1024) {
        reject(new Error("That picture is too large. Choose one under 8 MB."));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Could not read that picture."));
      reader.onload = () => {
        const image = new Image();
        image.onerror = () => reject(new Error("That picture could not be opened."));
        image.onload = () => {
          const size = 144;
          const canvas = document.createElement("canvas");
          canvas.width = size;
          canvas.height = size;
          const context = canvas.getContext("2d");
          context.fillStyle = "#ffffff";
          context.fillRect(0, 0, size, size);
          const scale = Math.max(size / image.width, size / image.height);
          const width = image.width * scale;
          const height = image.height * scale;
          context.drawImage(image, (size - width) / 2, (size - height) / 2, width, height);
          resolve(canvas.toDataURL("image/jpeg", 0.86));
        };
        image.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  /* ----------------------------------------------------------------- views */

  function profileRequired() {
    return Boolean(currentUser) && !String(currentProfile && currentProfile.username || "").trim();
  }

  function setView(next) {
    view = next;
    const isForm = next === "signin" || next === "signup";
    if (form) form.hidden = !isForm;
    if (profilePanel) profilePanel.hidden = next !== "profile";
    if (accountPanel) accountPanel.hidden = next !== "account";
    if (switchBtn) {
      switchBtn.hidden = Boolean(currentUser) || !isForm;
      switchBtn.textContent = next === "signup" ? "Already have an account? Sign in" : "Create an account";
    }
    if (signOutBtn) signOutBtn.hidden = !currentUser || (next !== "account" && next !== "profile");
    if (closeBtn) closeBtn.hidden = next === "profile" && profileRequired();
    if (footnote) footnote.hidden = next === "account" || next === "profile";

    const titles = {
      signin: ["Sign in", "Sign in to use your Docs account on other devices."],
      signup: ["Create your account", "Choose a unique display name and password."],
      profile: ["Make it yours", "Pick a name nobody else has and a profile picture."],
      account: ["Your account", "Your name and picture appear in shared documents."]
    };
    const copy = titles[next] || titles.signin;
    if (title) title.textContent = copy[0];
    if (subtitle) subtitle.textContent = copy[1];
    if (submit) submit.textContent = next === "signup" ? "Create account" : "Sign in";
    if (password) password.autocomplete = next === "signup" ? "new-password" : "current-password";

    if (userState) {
      userState.hidden = true;
      userState.textContent = "";
    }
    if (accountNote) {
      accountNote.textContent = next === "account" ? profileNote : "";
      accountNote.classList.toggle("is-success", Boolean(profileNote) && next === "account");
    }

    setTimeout(() => {
      if (!dialog || !dialog.open) return;
      if (next === "profile" && profileUsername) profileUsername.focus();
      else if (next === "signin" || next === "signup") {
        const target = username && !username.value ? username : (next === "signin" && username && username.value ? password : username);
        if (target) target.focus();
      }
    }, 40);
  }

  function showWelcomeToast() {
    if (!welcomeToast) return;
    clearTimeout(welcomeToastTimer);
    if (dialog && dialog.open) {
      welcomeToast.classList.add("in-dialog");
      dialog.insertBefore(welcomeToast, dialog.firstChild);
    } else {
      welcomeToast.classList.remove("in-dialog");
    }
    welcomeToast.hidden = false;
    welcomeToast.classList.add("visible");
    welcomeToastTimer = setTimeout(() => {
      welcomeToast.classList.remove("visible");
      welcomeToast.hidden = true;
      welcomeToast.classList.remove("in-dialog");
      const toast = $("toast");
      if (toast && welcomeToast.parentNode === dialog) toast.after(welcomeToast);
    }, 3000);
  }

  function paintChrome() {
    const name = displayName(currentProfile, currentUser);
    const avatar = avatarFor(currentProfile);
    paintAvatar(avatarBtn, avatar, currentUser ? name : "?");
    if (avatarBtn) {
      avatarBtn.title = currentUser ? name : "Sign in or manage account";
      avatarBtn.setAttribute("aria-label", currentUser ? "Account: " + name : "Sign in or manage account");
    }
    if (popoverAvatar) paintAvatar(popoverAvatar, avatar, currentUser ? name : "?");
    if (popoverName) popoverName.textContent = currentUser ? name : "You";
    if (popoverSub) popoverSub.textContent = currentUser ? "Signed in" : "Local workspace";

    if (accountAvatar) paintAvatar(accountAvatar, avatar, name);
    if (accountName) accountName.textContent = name;

    if (profileUsername && currentProfile && currentProfile.username && view === "profile") {
      profileUsername.value = currentProfile.username;
    }

    const authKey = currentUser ? currentUser.id + "|" + name + "|" + avatar : "";
    if (authKey !== lastAuthKey) {
      lastAuthKey = authKey;
      window.dispatchEvent(new CustomEvent("paperdocs:auth", { detail: { user: currentUser, profile: currentProfile } }));
    }
  }

  function prepareProfile(profile) {
    pendingAvatar = (profile && profile.avatar) || "preset:" + AVATARS[0].id;
    if (profileUsername) profileUsername.value = (profile && profile.username) || "";
    setMessage(profileMessage, "");
    if (profileHint) {
      profileHint.textContent = "3–24 characters. Letters, numbers, spaces, dots, dashes, underscores, and apostrophes.";
      profileHint.classList.remove("is-error");
    }
    buildAvatarChoices();
  }

  function authErrorMessage(error) {
    const raw = String(error && error.message || "");
    if (/already registered|already been registered|user already exists/i.test(raw)) {
      return "That display name is already taken. Try another one or sign in.";
    }
    if (/invalid login credentials/i.test(raw)) {
      return "That display name and password do not match. Check them and try again.";
    }
    if (/password.*(at least|least|6|characters)/i.test(raw)) {
      return "Use a password with at least 6 characters.";
    }
    if (/rate limit|too many/i.test(raw)) {
      return "Too many attempts. Wait a minute and try again.";
    }
    if (/signup.*disabled|signups? not allowed/i.test(raw)) {
      return "New accounts are turned off for this project. Enable Email sign-ups in Supabase.";
    }
    return raw || "Something went wrong. Try again.";
  }

  async function establishSession(session, options = {}) {
    const serial = ++sessionSerial;
    if (!session || !session.user) {
      currentUser = null;
      currentProfile = null;
      paintChrome();
      if (dialog && dialog.open) setView("signin");
      return;
    }

    const token = session.access_token || await accessToken();
    let profile = {
      username: "",
      avatar: "",
      ...(localProfile(session.user.id) || {})
    };
    const meta = session.user.user_metadata && typeof session.user.user_metadata === "object" ? session.user.user_metadata : {};
    profile.username = String(meta.username || "").trim() || profile.username || "";
    profile.avatar = profile.avatar || "";

    if (token) {
      try {
        const remote = await fetchRemoteProfile(session.user.id, token);
        if (remote) {
          profile.username = String(remote.username || "").trim() || profile.username;
          profile.avatar = String(remote.avatar || "").trim() || profile.avatar;
        } else if (profile.username) {
          const saved = await saveRemoteProfile(
            session.user.id,
            profile.username,
            profile.avatar || "preset:" + AVATARS[0].id,
            token
          );
          if (saved.taken) profile.username = "";
        }
      } catch (error) {
        // The profiles table may not exist yet. The local copy still works.
      }
    }

    if (serial !== sessionSerial) return;

    currentProfile = { username: profile.username || "", avatar: profile.avatar || "" };
    currentUser = withProfileMeta(session.user, currentProfile);
    saveLocalProfile({ id: session.user.id, ...currentProfile });
    if (currentProfile.username) rememberName(currentProfile.username, session.user.id);
    paintChrome();

    if (dialog && dialog.open) {
      if (currentProfile.username) {
        setView("account");
      } else {
        prepareProfile(currentProfile);
        setView("profile");
      }
    } else if (!currentProfile.username && !promptedForProfile && options.prompt !== false) {
      promptedForProfile = true;
      prepareProfile(currentProfile);
      if (dialog) dialog.showModal();
      setView("profile");
    }
  }

  /* ---------------------------------------------------------------- actions */

  function open() {
    if (profileMessage) setMessage(profileMessage, "");
    setMessage(message, "");
    if (!client) {
      setView("signin");
      setMessage(message, "Accounts and cross-device rooms are not configured. Add your Supabase URL and anon key to config.js, then run supabase.sql in your Supabase project.", true);
    } else if (currentUser && currentProfile && currentProfile.username) {
      setView("account");
    } else if (currentUser) {
      prepareProfile(currentProfile || {});
      setView("profile");
    } else {
      setView(view === "signup" ? "signup" : "signin");
    }
    if (dialog && !dialog.open) dialog.showModal();
  }

  if (avatarBtn) avatarBtn.addEventListener("click", () => {
    if (currentUser && currentProfile && currentProfile.username && window.PaperDocsOpenPage) {
      window.PaperDocsOpenPage("profile");
      return;
    }
    open();
  });
  if (manageBtn) manageBtn.addEventListener("click", open);
  if (closeBtn) {
    closeBtn.addEventListener("click", () => {
      if (profileRequired() && view === "profile") return;
      if (dialog) dialog.close();
    });
  }
  if (dialog) {
    dialog.addEventListener("cancel", (event) => {
      if (profileRequired() && view === "profile") {
        event.preventDefault();
        setMessage(profileMessage, "Choose a display name and picture to finish setting up your account.", true);
      }
    });
    dialog.addEventListener("click", (event) => {
      if (event.target !== dialog) return;
      if (profileRequired() && view === "profile") {
        setMessage(profileMessage, "Choose a display name and picture to finish setting up your account.", true);
        return;
      }
      dialog.close();
    });
  }

  if (switchBtn) {
    switchBtn.addEventListener("click", () => {
      setView(view === "signup" ? "signin" : "signup");
      setMessage(message, "");
    });
  }

  if (form) {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!client) {
        setMessage(message, "Add your Supabase URL and anon key to config.js first.", true);
        return;
      }
      submit.disabled = true;
      submit.textContent = view === "signup" ? "Creating…" : "Signing in…";
      setMessage(message, "");
      try {
        const name = cleanName(username.value);
        if (name.length < 3 || !NAME_RE.test(name)) {
          setMessage(message, "Use a display name between 3 and 24 characters. Start and end with a letter or number.", true);
          return;
        }
        const credentials = { email: authAlias(name), password: password.value };
        if (view === "signup") {
          try {
            if (await remoteNameTaken(name, "", "")) {
              setMessage(message, "That display name is already taken. Try another one.", true);
              return;
            }
          } catch (error) {
            // Supabase Auth's deterministic alias still enforces uniqueness if profiles are unavailable.
          }
          const result = await client.auth.signUp({
            ...credentials,
            options: { data: { username: name, full_name: name } }
          });
          if (result.error) throw result.error;
          if (result.data && result.data.session) {
            await establishSession(result.data.session, { prompt: true });
            if (window.PaperDocsVault) window.PaperDocsVault.captureAccountPassword(name, password.value);
          } else {
            setMessage(message, "Supabase is requiring email confirmation. Turn off Confirm email in Authentication → Providers → Email so display-name accounts can sign in.", true);
          }
          password.value = "";
          showWelcomeToast();
        } else {
          const result = await client.auth.signInWithPassword(credentials);
          if (result.error) throw result.error;
          await establishSession(result.data && result.data.session, { prompt: true });
          if (window.PaperDocsVault) window.PaperDocsVault.captureAccountPassword(name, password.value);
          password.value = "";
          showWelcomeToast();
        }
      } catch (error) {
        setMessage(message, authErrorMessage(error), true);
      } finally {
        submit.disabled = false;
        submit.textContent = view === "signup" ? "Create account" : "Sign in";
      }
    });
  }

  if (signOutBtn) {
    signOutBtn.addEventListener("click", async () => {
      if (!client) return;
      signOutBtn.disabled = true;
      try {
        const { error } = await client.auth.signOut();
        if (error) throw error;
        sessionSerial += 1;
        currentUser = null;
        currentProfile = null;
        pendingAvatar = "preset:sun";
        profileNote = "";
        if (username) username.value = "";
        if (password) password.value = "";
        paintChrome();
        setView("signin");
        setMessage(message, "You have signed out.", false, true);
      } catch (error) {
        setMessage(accountNote, authErrorMessage(error), true);
      } finally {
        signOutBtn.disabled = false;
      }
    });
  }

  if (editProfileBtn) {
    editProfileBtn.addEventListener("click", () => {
      prepareProfile(currentProfile || {});
      setView("profile");
    });
  }

  if (profileUsername) {
    profileUsername.addEventListener("input", () => {
      paintProfileAvatar();
      const name = cleanName(profileUsername.value);
      if (!name) {
        setMessage(profileMessage, "");
        if (profileHint) profileHint.classList.remove("is-error");
        return;
      }
      if (nameTakenLocally(name, currentUser && currentUser.id)) {
        if (profileHint) {
          profileHint.textContent = "That name is already taken. Try another one.";
          profileHint.classList.add("is-error");
        }
      } else if (profileHint) {
        profileHint.textContent = "3–24 characters. Letters, numbers, spaces, dots, dashes, underscores, and apostrophes.";
        profileHint.classList.remove("is-error");
      }
    });
  }

  if (profileAvatarFile) {
    profileAvatarFile.addEventListener("change", async () => {
      const file = profileAvatarFile.files && profileAvatarFile.files[0];
      if (!file) return;
      try {
        pendingAvatar = await resizeImage(file);
        paintProfileAvatar();
        setMessage(profileMessage, "Looking good. Save to keep it.", false, true);
      } catch (error) {
        setMessage(profileMessage, error.message || "Could not use that picture.", true);
      } finally {
        profileAvatarFile.value = "";
      }
    });
  }

  if (profilePanel) {
    profilePanel.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!currentUser) {
        setMessage(profileMessage, "Sign in first, then choose your name.", true);
        return;
      }
      const name = cleanName(profileUsername.value);
      if (name.length < 3 || name.length > 24) {
        setMessage(profileMessage, "Choose a name between 3 and 24 characters.", true);
        return;
      }
      if (!NAME_RE.test(name)) {
        setMessage(profileMessage, "Use letters, numbers, spaces, dots, dashes, underscores, or apostrophes. Start and end with a letter or number.", true);
        return;
      }
      if (nameTakenLocally(name, currentUser.id)) {
        setMessage(profileMessage, "That name is already taken. Try another one.", true);
        return;
      }

      profileSaveBtn.disabled = true;
      profileSaveBtn.textContent = "Saving…";
      setMessage(profileMessage, "");
      try {
        const token = await accessToken();
        let remoteUnavailable = !token;
        const previousName = currentProfile && currentProfile.username;
        const nameChanged = previousName && previousName.toLowerCase() !== name.toLowerCase();
        if (token) {
          try {
            if (await remoteNameTaken(name, currentUser.id, token)) {
              setMessage(profileMessage, "That name is already taken. Try another one.", true);
              return;
            }
          } catch (error) {
            remoteUnavailable = true;
          }
        }
        if (nameChanged) {
          const { data, error } = await client.auth.updateUser({
            email: authAlias(name),
            data: { username: name, full_name: name }
          });
          if (error) throw error;
          if (data && data.user) currentUser = withProfileMeta(data.user, { username: name, avatar: pendingAvatar });
        }
        if (token) {
          const avatar = pendingAvatar || "preset:sun";
          const remoteSave = await saveRemoteProfile(currentUser.id, name, avatar, token);
          if (remoteSave.taken) {
            if (nameChanged) {
              const { data, error } = await client.auth.updateUser({
                email: authAlias(previousName),
                data: { username: previousName, full_name: previousName }
              });
              if (error) {
                throw new Error("That name was just taken, and the previous sign-in name could not be restored. " + authErrorMessage(error));
              }
              if (data && data.user) currentUser = withProfileMeta(data.user, currentProfile || {});
            }
            setMessage(profileMessage, "That name was just taken. Try another one.", true);
            return;
          }
          if (!remoteSave.saved) remoteUnavailable = true;
        }

        const avatar = pendingAvatar || "preset:sun";
        currentProfile = { username: name, avatar };
        currentUser = withProfileMeta(currentUser, currentProfile);
        saveLocalProfile({ id: currentUser.id, username: name, avatar });
        if (previousName && previousName.toLowerCase() !== name.toLowerCase()) {
          forgetName(previousName, currentUser.id);
        }
        rememberName(name, currentUser.id);

        profileNote = remoteUnavailable
          ? "Saved on this device. Run supabase.sql in Supabase to sync names and pictures across devices."
          : "";
        paintChrome();
        setView("account");
      } catch (error) {
        setMessage(profileMessage, authErrorMessage(error), true);
      } finally {
        profileSaveBtn.disabled = false;
        profileSaveBtn.textContent = "Save profile";
      }
    });
  }

  /* ------------------------------------------------------------ auth state */

  if (client) {
    client.auth.getSession().then(({ data }) => {
      if (initialSessionHandled) return;
      initialSessionHandled = true;
      establishSession(data && data.session, { prompt: true });
    }).catch(() => paintChrome());

    client.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") {
        sessionSerial += 1;
        currentUser = null;
        currentProfile = null;
        paintChrome();
        if (dialog && dialog.open) setView("signin");
        return;
      }
      if (event === "INITIAL_SESSION" && !initialSessionHandled) {
        initialSessionHandled = true;
        establishSession(session, { prompt: true });
        return;
      }
      if (event === "TOKEN_REFRESHED") return;
      if (event === "USER_UPDATED") {
        if (session && session.user && currentUser && session.user.id === currentUser.id) {
          currentUser = withProfileMeta(session.user, currentProfile || {});
          paintChrome();
          return;
        }
      }
      if (session && session.user && currentUser && session.user.id === currentUser.id &&
          currentProfile && currentProfile.username && event !== "SIGNED_IN") {
        return;
      }
      establishSession(session, { prompt: event === "SIGNED_IN" || event === "INITIAL_SESSION" });
    });
  } else {
    paintChrome();
  }

  window.PaperDocsAuth = {
    get client() { return client; },
    get user() { return currentUser; },
    get profile() { return currentProfile; },
    get configured() { return Boolean(client); },
    open,
    editProfile() {
      if (!currentUser) {
        open();
        return;
      }
      prepareProfile(currentProfile || {});
      setView("profile");
      if (dialog && !dialog.open) dialog.showModal();
    }
  };
})();
>>>>>>> ca57b9e3a1d65f787735b211f47cb8e324597d31
