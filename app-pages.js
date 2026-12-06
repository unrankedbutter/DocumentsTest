(() => {
  "use strict";

  const PRESET_AVATARS = {
    sun: "🌞",
    fox: "🦊",
    panda: "🐼",
    rocket: "🚀",
    rainbow: "🌈",
    cat: "🐱"
  };

  function node(tag, className = "", text = "") {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  function actionButton(label, icon, action, primary = false) {
    const button = node("button", "hub-button" + (primary ? " primary" : ""), label);
    button.type = "button";
    button.dataset.pageAction = action;
    if (icon) {
      const symbol = node("span", "mi", icon);
      symbol.setAttribute("aria-hidden", "true");
      button.prepend(symbol);
    }
    return button;
  }

  function avatar(profile, name) {
    const element = node("div", "hub-profile-avatar");
    const value = String(profile && profile.avatar || "");
    if (value.startsWith("data:image/")) {
      const image = document.createElement("img");
      image.alt = "";
      image.src = value;
      element.appendChild(image);
    } else if (value.startsWith("preset:") && PRESET_AVATARS[value.slice(7)]) {
      element.textContent = PRESET_AVATARS[value.slice(7)];
    } else {
      element.textContent = String(name || "?").trim().slice(0, 1).toUpperCase() || "?";
    }
    return element;
  }

  function hero(icon, eyebrow, title, description) {
    const header = node("header", "hub-hero");
    const symbol = node("span", "hub-hero-icon mi", icon);
    symbol.setAttribute("aria-hidden", "true");
    const copy = node("div");
    copy.append(node("p", "hub-eyebrow", eyebrow), node("h1", "", title), node("p", "", description));
    header.append(symbol, copy);
    return header;
  }

  function openAuth(editProfile = false) {
    const account = window.PaperDocsAuth;
    if (!account) return;
    if (editProfile && account.editProfile) account.editProfile();
    else account.open();
  }

  function renderProfile(container) {
    if (!container) return;
    container.replaceChildren();
    const account = window.PaperDocsAuth;
    const user = account && account.user;
    const profile = account && account.profile || {};
    const name = profile.username || user && user.user_metadata && user.user_metadata.username ||
      user && user.email && user.email.split("@")[0] || "Your profile";
    const shell = node("div", "hub-shell");
    shell.append(hero("account_circle", "YOUR ACCOUNT", "Profile", "Your public identity in shared documents and friend features."));

    if (!user) {
      const card = node("section", "hub-card hub-signin-card");
      card.append(node("h2", "", "Your profile lives with your account"), node("p", "", "Sign in or create an account to choose a display name and picture."));
      card.append(actionButton("Sign in", "login", "signin", true));
      shell.append(card);
    } else {
      const card = node("section", "hub-card profile-summary-card");
      const identity = node("div", "hub-profile-summary");
      identity.append(avatar(profile, name));
      const copy = node("div", "hub-profile-copy");
      copy.append(node("h2", "", name), node("p", "", user.email || "Signed in"));
      identity.append(copy);
      card.append(identity);
      const details = node("div", "hub-details-list");
      details.append(
        detail("Display name", name),
        detail("Email", user.email || "Not available"),
        detail("Account", "Signed in")
      );
      card.append(details);
      const actions = node("div", "hub-actions");
      actions.append(actionButton("Edit name and picture", "edit", "edit-profile", true));
      actions.append(actionButton("Manage account", "manage_accounts", "manage-account"));
      card.append(actions);
      shell.append(card);

      const privacy = node("section", "hub-card hub-note-card");
      privacy.append(node("span", "mi", "info"), node("div", "", "Your profile name and picture are visible to people you share a document or party with."));
      shell.append(privacy);
    }
    container.append(shell);
  }

  function detail(label, value) {
    const row = node("div", "hub-detail-row");
    row.append(node("span", "", label), node("strong", "", value));
    return row;
  }

  function renderSettings(container) {
    if (!container) return;
    container.replaceChildren();
    const account = window.PaperDocsAuth;
    const user = account && account.user;
    const shell = node("div", "hub-shell");
    shell.append(hero("settings", "PREFERENCES & PRIVACY", "Settings", "Manage your account and understand where your data is stored."));

    const accountCard = node("section", "hub-card");
    const heading = node("div");
    heading.append(node("p", "hub-eyebrow", "ACCOUNT"), node("h2", "", user ? "Connected account" : "Local workspace"));
    accountCard.replaceChildren(heading);
    accountCard.append(node("p", "hub-description", user
      ? "Signed in as " + (user.email || "your account") + ". Friend connections and party invitations are tied to this account."
      : "Sign in to sync your profile, manage friends, and receive party invitations."));
    accountCard.append(actionButton(user ? "Manage account" : "Sign in", user ? "manage_accounts" : "login", "manage-account", true));

    const privacyCard = node("section", "hub-card");
    const privacyHeading = node("div");
    privacyHeading.append(node("p", "hub-eyebrow", "DATA & PRIVACY"), node("h2", "", "Your documents stay in this browser"));
    privacyCard.append(privacyHeading);
    privacyCard.append(node("p", "hub-description", "Documents are saved locally unless you explicitly create or join a shared room. Shared rooms store their content in the configured Supabase project."));
    privacyCard.append(node("p", "hub-description", "The password vault is separately encrypted on this device with a passphrase you choose. It does not contain your Docs account password and does not sync."));
    const shortcuts = node("section", "hub-card");
    const shortcutsHeading = node("div");
    shortcutsHeading.append(node("p", "hub-eyebrow", "QUICK REFERENCE"), node("h2", "", "Keyboard shortcuts"));
    shortcuts.append(shortcutsHeading);
    const list = node("div", "hub-details-list");
    list.append(
      detail("New document", "Ctrl + Shift + N"),
      detail("Open document", "Ctrl + O"),
      detail("Print", "Ctrl + P"),
      detail("Find in document", "Ctrl + F")
    );
    shortcuts.append(list);

    shell.append(accountCard, privacyCard, shortcuts);
    container.append(shell);
  }

  function render(container, type) {
    if (type === "profile") renderProfile(container);
    else if (type === "settings") renderSettings(container);
  }

  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-page-action]");
    if (!button) return;
    if (button.dataset.pageAction === "signin" || button.dataset.pageAction === "manage-account") {
      openAuth(false);
    } else if (button.dataset.pageAction === "edit-profile") {
      openAuth(true);
    }
  });

  window.PaperDocsPages = { render, renderProfile, renderSettings };
})();
