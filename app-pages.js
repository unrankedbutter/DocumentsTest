<<<<<<< HEAD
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
  const SETTINGS_KEY = "paperdocs.settings.v1";
  const TAB_APPEARANCES = {
    document: { title: "document", letter: "D", color: "#1a73e8" },
    classroom: { title: "Google Classroom", favicon: "https://www.gstatic.com/classroom/ic_product_classroom_32.png" },
    iready: { title: "i-Ready", favicon: "https://login.i-ready.com/favicon.ico" },
    successmaker: { title: "Savvas Realize", favicon: "https://www.savvasrealize.com/assets/favicon.png" },
    khan: { title: "Khan Academy", favicon: "https://www.khanacademy.org/favicon.ico" }
  };

  function readSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
      return {
        tabAppearance: Object.prototype.hasOwnProperty.call(TAB_APPEARANCES, saved.tabAppearance) ? saved.tabAppearance : "document",
        animatedGrid: saved.animatedGrid !== false
      };
    } catch (error) {
      return { tabAppearance: "document", animatedGrid: true };
    }
  }

  function writeSettings(settings) {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
      return true;
    } catch (error) {
      console.error("Could not save workspace settings.", error);
      return false;
    }
  }

  function applyGridMotion() {
    const settings = readSettings();
    document.documentElement.classList.toggle("hub-grid-static", !settings.animatedGrid);
  }

  function applyTabAppearance(documentTitle) {
    const appearance = readSettings().tabAppearance;
    const preset = TAB_APPEARANCES[appearance];
    document.title = appearance === "document"
      ? String(documentTitle || "Untitled document") + " - Docs"
      : preset.title;
    const favicon = document.getElementById("appFavicon");
    if (!favicon) return;
    if (appearance === "document") {
      favicon.href = "favicon.svg";
      return;
    }
    if (preset.favicon) {
      favicon.href = preset.favicon;
      return;
    }
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="' +
      preset.color + '"/><text x="32" y="44" text-anchor="middle" font-family="Arial,sans-serif" font-size="40" font-weight="700" fill="#fff">' +
      preset.letter + "</text></svg>";
    favicon.href = "data:image/svg+xml," + encodeURIComponent(svg);
  }

  function gameSummary() {
    if (window.PaperDocsGameSettings) return window.PaperDocsGameSettings.summary();
    try {
      const saved = JSON.parse(localStorage.getItem("paperdocs.ui.v1") || "{}");
      return {
        favorites: Array.isArray(saved.gameFavorites) ? saved.gameFavorites.length : 0,
        recent: Array.isArray(saved.recentGames) ? Math.min(saved.recentGames.length, 6) : 0
      };
    } catch (error) {
      return { favorites: 0, recent: 0 };
    }
  }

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
    const name = profile.username || user && user.user_metadata && user.user_metadata.username || "Your profile";
    const shell = node("div", "hub-shell profile-shell");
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
      copy.append(node("h2", "", name), node("p", "", "Signed in"));
      identity.append(copy);
      card.append(identity);
      const details = node("div", "hub-details-list");
      details.append(
        detail("Display name", name)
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

    const activity = node("section", "hub-card profile-game-card");
    const activityHeading = node("div", "hub-card-heading");
    const activityCopy = node("div");
    activityCopy.append(node("p", "hub-eyebrow", "ON THIS DEVICE"), node("h2", "", "Your game activity"));
    activityHeading.append(activityCopy);
    const stats = gameSummary();
    const statGrid = node("div", "profile-game-stats");
    statGrid.append(
      statTile("favorite", stats.favorites, "Favorites"),
      statTile("history", stats.recent, "Recently played")
    );
    activity.append(activityHeading, statGrid, node("p", "hub-footnote", "This activity stays in this browser and is not shown on your public profile."));
    activity.append(actionButton("Open Games", "sports_esports", "open-games", true));
    shell.append(activity);
    container.append(shell);
  }

  function detail(label, value) {
    const row = node("div", "hub-detail-row");
    row.append(node("span", "", label), node("strong", "", value));
    return row;
  }

  function statTile(icon, value, label) {
    const tile = node("div", "profile-stat-tile");
    const symbol = node("span", "mi", icon);
    symbol.setAttribute("aria-hidden", "true");
    tile.append(symbol, node("strong", "", String(value)), node("span", "", label));
    return tile;
  }

  function settingHeading(card, eyebrow, title, description) {
    card.append(node("p", "hub-eyebrow", eyebrow), node("h2", "", title));
    if (description) card.append(node("p", "hub-description", description));
  }

  function renderSettings(container) {
    if (!container) return;
    container.replaceChildren();
    const account = window.PaperDocsAuth;
    const user = account && account.user;
    const shell = node("div", "hub-shell settings-shell");
    shell.append(hero("tune", "MAKE IT YOURS", "Settings", "Personalize the game library and this browser workspace."));
    const grid = node("div", "settings-grid");
    const settings = readSettings();

    const appearance = node("section", "hub-card settings-card");
    settingHeading(appearance, "APPEARANCE", "Browser tab", "Choose a browser-tab title and icon preset for this app.");
    const appearanceLabel = node("label", "settings-label", "Tab appearance");
    appearanceLabel.htmlFor = "settingsTabAppearance";
    const appearanceSelect = node("select", "settings-select");
    appearanceSelect.id = "settingsTabAppearance";
    [
      ["document", "Document · Docs"],
      ["classroom", "Google Classroom"],
      ["iready", "i-Ready"],
      ["successmaker", "SuccessMaker"],
      ["khan", "Khan Academy"]
    ].forEach(([value, label]) => {
      const option = node("option", "", label);
      option.value = value;
      appearanceSelect.append(option);
    });
    appearanceSelect.value = settings.tabAppearance;
    appearance.append(appearanceLabel, appearanceSelect);
    const gridToggle = node("label", "settings-toggle");
    const gridInput = node("input");
    gridInput.type = "checkbox";
    gridInput.checked = settings.animatedGrid;
    gridInput.id = "settingsAnimatedGrid";
    const gridCopy = node("span", "settings-toggle-copy");
    gridCopy.append(node("strong", "", "Moving page grid"), node("small", "", "Use a subtle animated grid behind feature tabs and Games."));
    gridToggle.append(gridInput, gridCopy);
    const appearanceStatus = node("p", "hub-status");
    appearanceStatus.id = "settingsAppearanceStatus";
    appearanceStatus.setAttribute("role", "status");
    appearanceStatus.setAttribute("aria-live", "polite");
    appearance.append(gridToggle, appearanceStatus);
    appearanceSelect.addEventListener("change", () => {
      const next = readSettings();
      next.tabAppearance = appearanceSelect.value;
      if (!writeSettings(next)) {
        appearanceSelect.value = readSettings().tabAppearance;
        appearanceStatus.textContent = "Could not save this preference.";
        appearanceStatus.classList.add("is-error");
        return;
      }
      applyTabAppearance(document.getElementById("docTitle")?.value);
      appearanceStatus.textContent = "Tab appearance saved.";
      appearanceStatus.classList.remove("is-error");
    });
    gridInput.addEventListener("change", () => {
      const next = readSettings();
      next.animatedGrid = gridInput.checked;
      if (!writeSettings(next)) {
        gridInput.checked = readSettings().animatedGrid;
        appearanceStatus.textContent = "Could not save this preference.";
        appearanceStatus.classList.add("is-error");
        return;
      }
      applyGridMotion();
      appearanceStatus.textContent = "Page grid preference saved.";
      appearanceStatus.classList.remove("is-error");
    });

    const gameCard = node("section", "hub-card settings-card");
    settingHeading(gameCard, "GAME LIBRARY", "Your library", "Manage the activity saved locally on this device.");
    const stats = gameSummary();
    const statGrid = node("div", "settings-game-stats");
    statGrid.append(
      statTile("favorite", stats.favorites, "Favorite games"),
      statTile("history", stats.recent, "Recent games · max 6")
    );
    const gameActions = node("div", "hub-actions settings-game-actions");
    const openGames = actionButton("Browse games", "sports_esports", "open-games", true);
    const clearRecent = actionButton("Clear recent", "history", "clear-recents");
    const clearFavorites = actionButton("Clear favorites", "heart_broken", "clear-favorites");
    gameActions.append(openGames, clearRecent, clearFavorites);
    const gameStatus = node("p", "hub-status");
    gameStatus.id = "settingsGameStatus";
    gameStatus.setAttribute("role", "status");
    gameActions.append(gameStatus);
    gameCard.append(statGrid, gameActions);

    const accountCard = node("section", "hub-card settings-card");
    settingHeading(accountCard, "ACCOUNT", user ? "Connected account" : "Local workspace", user
      ? "Friend connections and invitations are linked to " + ((account && account.profile && account.profile.username) || "your account") + "."
      : "Your documents and game preferences work without signing in.");
    accountCard.append(actionButton(user ? "Manage account" : "Sign in", user ? "manage_accounts" : "login", "manage-account", true));

    const privacyCard = node("section", "hub-card settings-card settings-privacy-card");
    settingHeading(privacyCard, "PRIVACY & STORAGE", "Where your data lives", "");
    privacyCard.append(
      node("p", "hub-description", "Documents, favorites, and recently played games are saved in this browser. Shared rooms use the configured Supabase project."),
      node("p", "hub-description", "The password vault is encrypted on this device with a separate access code. Your account password can be saved there, but it never syncs.")
    );

    grid.append(appearance, gameCard, accountCard, privacyCard);
    shell.append(grid);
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
    } else if (button.dataset.pageAction === "open-games") {
      if (window.PaperDocsOpenPage) window.PaperDocsOpenPage("games");
    } else if (button.dataset.pageAction === "clear-recents" || button.dataset.pageAction === "clear-favorites") {
      const actions = window.PaperDocsGameSettings;
      const status = document.getElementById("settingsGameStatus");
      if (!actions || !status) return;
      if (button.dataset.pageAction === "clear-favorites" && !window.confirm("Remove all saved game favorites?")) return;
      const cleared = button.dataset.pageAction === "clear-recents"
        ? actions.clearRecentlyPlayed()
        : actions.clearFavorites();
      if (cleared) {
        const settingsView = document.getElementById("settingsView");
        renderSettings(settingsView);
        const nextStatus = settingsView.querySelector("#settingsGameStatus");
        if (nextStatus) nextStatus.textContent = button.dataset.pageAction === "clear-recents" ? "Recently played cleared." : "Favorites cleared.";
      }
    }
  });

  applyGridMotion();
  window.PaperDocsPages = { render, renderProfile, renderSettings, applyTabAppearance };
})();
=======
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
  const SETTINGS_KEY = "paperdocs.settings.v1";
  const TAB_APPEARANCES = {
    document: { title: "document", letter: "D", color: "#1a73e8" },
    classroom: { title: "Google Classroom", favicon: "https://www.gstatic.com/classroom/ic_product_classroom_32.png" },
    iready: { title: "i-Ready", favicon: "https://login.i-ready.com/favicon.ico" },
    successmaker: { title: "Savvas Realize", favicon: "https://www.savvasrealize.com/assets/favicon.png" },
    khan: { title: "Khan Academy", favicon: "https://www.khanacademy.org/favicon.ico" }
  };

  function readSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
      return {
        tabAppearance: Object.prototype.hasOwnProperty.call(TAB_APPEARANCES, saved.tabAppearance) ? saved.tabAppearance : "document",
        animatedGrid: saved.animatedGrid !== false
      };
    } catch (error) {
      return { tabAppearance: "document", animatedGrid: true };
    }
  }

  function writeSettings(settings) {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
      return true;
    } catch (error) {
      console.error("Could not save workspace settings.", error);
      return false;
    }
  }

  function applyGridMotion() {
    const settings = readSettings();
    document.documentElement.classList.toggle("hub-grid-static", !settings.animatedGrid);
  }

  function applyTabAppearance(documentTitle) {
    const appearance = readSettings().tabAppearance;
    const preset = TAB_APPEARANCES[appearance];
    document.title = appearance === "document"
      ? String(documentTitle || "Untitled document") + " - Docs"
      : preset.title;
    const favicon = document.getElementById("appFavicon");
    if (!favicon) return;
    if (appearance === "document") {
      favicon.href = "favicon.svg";
      return;
    }
    if (preset.favicon) {
      favicon.href = preset.favicon;
      return;
    }
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="' +
      preset.color + '"/><text x="32" y="44" text-anchor="middle" font-family="Arial,sans-serif" font-size="40" font-weight="700" fill="#fff">' +
      preset.letter + "</text></svg>";
    favicon.href = "data:image/svg+xml," + encodeURIComponent(svg);
  }

  function gameSummary() {
    if (window.PaperDocsGameSettings) return window.PaperDocsGameSettings.summary();
    try {
      const saved = JSON.parse(localStorage.getItem("paperdocs.ui.v1") || "{}");
      return {
        favorites: Array.isArray(saved.gameFavorites) ? saved.gameFavorites.length : 0,
        recent: Array.isArray(saved.recentGames) ? Math.min(saved.recentGames.length, 6) : 0
      };
    } catch (error) {
      return { favorites: 0, recent: 0 };
    }
  }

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
    const name = profile.username || user && user.user_metadata && user.user_metadata.username || "Your profile";
    const shell = node("div", "hub-shell profile-shell");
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
      copy.append(node("h2", "", name), node("p", "", "Signed in"));
      identity.append(copy);
      card.append(identity);
      const details = node("div", "hub-details-list");
      details.append(
        detail("Display name", name)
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

    const activity = node("section", "hub-card profile-game-card");
    const activityHeading = node("div", "hub-card-heading");
    const activityCopy = node("div");
    activityCopy.append(node("p", "hub-eyebrow", "ON THIS DEVICE"), node("h2", "", "Your game activity"));
    activityHeading.append(activityCopy);
    const stats = gameSummary();
    const statGrid = node("div", "profile-game-stats");
    statGrid.append(
      statTile("favorite", stats.favorites, "Favorites"),
      statTile("history", stats.recent, "Recently played")
    );
    activity.append(activityHeading, statGrid, node("p", "hub-footnote", "This activity stays in this browser and is not shown on your public profile."));
    activity.append(actionButton("Open Games", "sports_esports", "open-games", true));
    shell.append(activity);
    container.append(shell);
  }

  function detail(label, value) {
    const row = node("div", "hub-detail-row");
    row.append(node("span", "", label), node("strong", "", value));
    return row;
  }

  function statTile(icon, value, label) {
    const tile = node("div", "profile-stat-tile");
    const symbol = node("span", "mi", icon);
    symbol.setAttribute("aria-hidden", "true");
    tile.append(symbol, node("strong", "", String(value)), node("span", "", label));
    return tile;
  }

  function settingHeading(card, eyebrow, title, description) {
    card.append(node("p", "hub-eyebrow", eyebrow), node("h2", "", title));
    if (description) card.append(node("p", "hub-description", description));
  }

  function renderSettings(container) {
    if (!container) return;
    container.replaceChildren();
    const account = window.PaperDocsAuth;
    const user = account && account.user;
    const shell = node("div", "hub-shell settings-shell");
    shell.append(hero("tune", "MAKE IT YOURS", "Settings", "Personalize the game library and this browser workspace."));
    const grid = node("div", "settings-grid");
    const settings = readSettings();

    const appearance = node("section", "hub-card settings-card");
    settingHeading(appearance, "APPEARANCE", "Browser tab", "Choose a browser-tab title and icon preset for this app.");
    const appearanceLabel = node("label", "settings-label", "Tab appearance");
    appearanceLabel.htmlFor = "settingsTabAppearance";
    const appearanceSelect = node("select", "settings-select");
    appearanceSelect.id = "settingsTabAppearance";
    [
      ["document", "Document · Docs"],
      ["classroom", "Google Classroom"],
      ["iready", "i-Ready"],
      ["successmaker", "SuccessMaker"],
      ["khan", "Khan Academy"]
    ].forEach(([value, label]) => {
      const option = node("option", "", label);
      option.value = value;
      appearanceSelect.append(option);
    });
    appearanceSelect.value = settings.tabAppearance;
    appearance.append(appearanceLabel, appearanceSelect);
    const gridToggle = node("label", "settings-toggle");
    const gridInput = node("input");
    gridInput.type = "checkbox";
    gridInput.checked = settings.animatedGrid;
    gridInput.id = "settingsAnimatedGrid";
    const gridCopy = node("span", "settings-toggle-copy");
    gridCopy.append(node("strong", "", "Moving page grid"), node("small", "", "Use a subtle animated grid behind feature tabs and Games."));
    gridToggle.append(gridInput, gridCopy);
    const appearanceStatus = node("p", "hub-status");
    appearanceStatus.id = "settingsAppearanceStatus";
    appearanceStatus.setAttribute("role", "status");
    appearanceStatus.setAttribute("aria-live", "polite");
    appearance.append(gridToggle, appearanceStatus);
    appearanceSelect.addEventListener("change", () => {
      const next = readSettings();
      next.tabAppearance = appearanceSelect.value;
      if (!writeSettings(next)) {
        appearanceSelect.value = readSettings().tabAppearance;
        appearanceStatus.textContent = "Could not save this preference.";
        appearanceStatus.classList.add("is-error");
        return;
      }
      applyTabAppearance(document.getElementById("docTitle")?.value);
      appearanceStatus.textContent = "Tab appearance saved.";
      appearanceStatus.classList.remove("is-error");
    });
    gridInput.addEventListener("change", () => {
      const next = readSettings();
      next.animatedGrid = gridInput.checked;
      if (!writeSettings(next)) {
        gridInput.checked = readSettings().animatedGrid;
        appearanceStatus.textContent = "Could not save this preference.";
        appearanceStatus.classList.add("is-error");
        return;
      }
      applyGridMotion();
      appearanceStatus.textContent = "Page grid preference saved.";
      appearanceStatus.classList.remove("is-error");
    });

    const gameCard = node("section", "hub-card settings-card");
    settingHeading(gameCard, "GAME LIBRARY", "Your library", "Manage the activity saved locally on this device.");
    const stats = gameSummary();
    const statGrid = node("div", "settings-game-stats");
    statGrid.append(
      statTile("favorite", stats.favorites, "Favorite games"),
      statTile("history", stats.recent, "Recent games · max 6")
    );
    const gameActions = node("div", "hub-actions settings-game-actions");
    const openGames = actionButton("Browse games", "sports_esports", "open-games", true);
    const clearRecent = actionButton("Clear recent", "history", "clear-recents");
    const clearFavorites = actionButton("Clear favorites", "heart_broken", "clear-favorites");
    gameActions.append(openGames, clearRecent, clearFavorites);
    const gameStatus = node("p", "hub-status");
    gameStatus.id = "settingsGameStatus";
    gameStatus.setAttribute("role", "status");
    gameActions.append(gameStatus);
    gameCard.append(statGrid, gameActions);

    const accountCard = node("section", "hub-card settings-card");
    settingHeading(accountCard, "ACCOUNT", user ? "Connected account" : "Local workspace", user
      ? "Friend connections and invitations are linked to " + ((account && account.profile && account.profile.username) || "your account") + "."
      : "Your documents and game preferences work without signing in.");
    accountCard.append(actionButton(user ? "Manage account" : "Sign in", user ? "manage_accounts" : "login", "manage-account", true));

    const privacyCard = node("section", "hub-card settings-card settings-privacy-card");
    settingHeading(privacyCard, "PRIVACY & STORAGE", "Where your data lives", "");
    privacyCard.append(
      node("p", "hub-description", "Documents, favorites, and recently played games are saved in this browser. Shared rooms use the configured Supabase project."),
      node("p", "hub-description", "The password vault is encrypted on this device with a separate access code. Your account password can be saved there, but it never syncs.")
    );

    grid.append(appearance, gameCard, accountCard, privacyCard);
    shell.append(grid);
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
    } else if (button.dataset.pageAction === "open-games") {
      if (window.PaperDocsOpenPage) window.PaperDocsOpenPage("games");
    } else if (button.dataset.pageAction === "clear-recents" || button.dataset.pageAction === "clear-favorites") {
      const actions = window.PaperDocsGameSettings;
      const status = document.getElementById("settingsGameStatus");
      if (!actions || !status) return;
      if (button.dataset.pageAction === "clear-favorites" && !window.confirm("Remove all saved game favorites?")) return;
      const cleared = button.dataset.pageAction === "clear-recents"
        ? actions.clearRecentlyPlayed()
        : actions.clearFavorites();
      if (cleared) {
        const settingsView = document.getElementById("settingsView");
        renderSettings(settingsView);
        const nextStatus = settingsView.querySelector("#settingsGameStatus");
        if (nextStatus) nextStatus.textContent = button.dataset.pageAction === "clear-recents" ? "Recently played cleared." : "Favorites cleared.";
      }
    }
  });

  applyGridMotion();
  window.PaperDocsPages = { render, renderProfile, renderSettings, applyTabAppearance };
})();
>>>>>>> ca57b9e3a1d65f787735b211f47cb8e324597d31
