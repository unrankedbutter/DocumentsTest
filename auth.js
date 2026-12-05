/* Supabase email/password accounts for the static GitHub Pages app. */
(() => {
  "use strict";
  const config = window.PAPERDOCS_CONFIG || {};
  const url = String(config.supabaseUrl || "").trim().replace(/\/+$/, "").replace(/\/rest\/v1$/i, "");
  const key = String(config.supabaseAnonKey || "").trim();
  const sdk = window.supabase;
  const client = url && key && sdk && typeof sdk.createClient === "function"
    ? sdk.createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } })
    : null;
  const $ = (id) => document.getElementById(id);
  const dialog = $("authDialog");
  const form = $("authForm");
  const title = $("authTitle");
  const subtitle = $("authSubtitle");
  const message = $("authMessage");
  const submit = $("authSubmitBtn");
  const switchBtn = $("authSwitchBtn");
  const signOutBtn = $("authSignOutBtn");
  const email = $("authEmail");
  const password = $("authPassword");
  const avatar = $("accountBtn");
  const userState = $("authUserState");
  let mode = "signin";
  let currentUser = null;

  function setMessage(text, error = false) {
    if (!message) return;
    message.textContent = text || "";
    message.classList.toggle("is-error", Boolean(error));
  }

  function paintUser(user) {
    const previousId = currentUser ? currentUser.id : "";
    currentUser = user || null;
    const nextId = user ? user.id : "";
    if (avatar) {
      const label = user ? (user.email || "Account").trim() : "Sign in";
      avatar.textContent = user ? (label[0] || "U").toUpperCase() : "?";
      avatar.title = user ? label : "Sign in or manage account";
      avatar.setAttribute("aria-label", user ? "Account: " + label : "Sign in or manage account");
    }
    if (userState) {
      userState.hidden = !user;
      userState.textContent = user ? "Signed in as " + (user.email || "your account") : "";
    }
    if (form) form.hidden = Boolean(user);
    if (switchBtn) switchBtn.hidden = Boolean(user);
    if (signOutBtn) signOutBtn.hidden = !user;
    if (title) title.textContent = user ? "Your account" : (mode === "signup" ? "Create your account" : "Sign in");
    if (subtitle) subtitle.textContent = user ? "Your account is ready to use with this Docs workspace." : "Sign in to use your Docs account on other devices.";
    if (submit) submit.textContent = mode === "signup" ? "Create account" : "Sign in";
    if (previousId !== nextId) {
      window.dispatchEvent(new CustomEvent("paperdocs:auth", { detail: { user: currentUser } }));
    }
  }

  function open() {
    setMessage("");
    paintUser(currentUser);
    if (dialog && !dialog.open) dialog.showModal();
    if (!client) setMessage("Accounts and cross-device rooms are not configured yet. Add your Supabase URL and anon key to config.js, then run supabase.sql in your Supabase project.", true);
  }

  if (avatar) avatar.addEventListener("click", open);
  $("authCloseBtn")?.addEventListener("click", () => dialog?.close());
  dialog?.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  switchBtn?.addEventListener("click", () => {
    mode = mode === "signin" ? "signup" : "signin";
    title.textContent = mode === "signup" ? "Create your account" : "Sign in";
    submit.textContent = mode === "signup" ? "Create account" : "Sign in";
    switchBtn.textContent = mode === "signup" ? "Already have an account? Sign in" : "Create an account";
    password.autocomplete = mode === "signup" ? "new-password" : "current-password";
    setMessage("");
  });

  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!client) {
      setMessage("Add your Supabase URL and anon key to config.js first.", true);
      return;
    }
    submit.disabled = true;
    submit.textContent = mode === "signup" ? "Creating…" : "Signing in…";
    setMessage("");
    try {
      const credentials = { email: email.value.trim(), password: password.value };
      const result = mode === "signup"
        ? await client.auth.signUp(credentials)
        : await client.auth.signInWithPassword(credentials);
      if (result.error) throw result.error;
      if (mode === "signup" && !result.data.session) {
        setMessage("Account created. Check your email to confirm it, then sign in.");
      } else {
        setMessage("You're signed in.");
        paintUser(result.data.user);
      }
    } catch (error) {
      const raw = String(error && error.message || "");
      const unconfirmed = /email not confirmed|not confirmed|confirm your email/i.test(raw);
      setMessage(unconfirmed
        ? "Please confirm your email first. Check your inbox and spam folder, then sign in again."
        : (raw || "Could not sign in."), true);
    } finally {
      submit.disabled = false;
      submit.textContent = mode === "signup" ? "Create account" : "Sign in";
    }
  });

  signOutBtn?.addEventListener("click", async () => {
    if (!client) return;
    const { error } = await client.auth.signOut();
    if (error) setMessage(error.message, true);
    else {
      mode = "signin";
      email.value = "";
      password.value = "";
      setMessage("You have signed out.");
      paintUser(null);
    }
  });

  if (client) {
    client.auth.getSession().then(({ data }) => paintUser(data.session?.user || null));
    client.auth.onAuthStateChange((_event, session) => paintUser(session?.user || null));
  } else {
    paintUser(null);
  }
  window.PaperDocsAuth = {
    get client() { return client; },
    get user() { return currentUser; },
    open
  };
})();
