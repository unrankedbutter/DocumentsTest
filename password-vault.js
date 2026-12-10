<<<<<<< HEAD
(() => {
  "use strict";

  const ITERATIONS = 210000;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  let activeContainer = null;
  let activeUserId = "";
  let vaultKey = null;
  let vaultSalt = null;
  let entries = [];
  let pendingAccountPassword = null;
  let pendingAccountPasswordTimer = 0;
  let saveChain = Promise.resolve();
  const boundContainers = new WeakSet();

  function currentUser() {
    return window.PaperDocsAuth && window.PaperDocsAuth.user;
  }

  function storageKey(userId) {
    return "paperdocs.password-vault.v1." + encodeURIComponent(userId);
  }

  function create(tag, className = "", text = "") {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  function actionButton(label, icon, action, className = "hub-button") {
    const button = create("button", className, label);
    button.type = "button";
    button.dataset.vaultAction = action;
    if (icon) {
      const symbol = create("span", "mi", icon);
      symbol.setAttribute("aria-hidden", "true");
      button.prepend(symbol);
    }
    return button;
  }

  function showMessage(text, isError = false) {
    if (!activeContainer) return;
    const message = activeContainer.querySelector("#vaultStatus");
    if (!message) return;
    message.textContent = text || "";
    message.classList.toggle("is-error", Boolean(isError));
  }

  function toBase64(bytes) {
    let binary = "";
    bytes.forEach((value) => { binary += String.fromCharCode(value); });
    return btoa(binary);
  }

  function fromBase64(value) {
    const binary = atob(value);
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  }

  function randomBytes(length) {
    const bytes = new Uint8Array(length);
    crypto.getRandomValues(bytes);
    return bytes;
  }

  async function deriveKey(passphrase, salt) {
    const material = await crypto.subtle.importKey(
      "raw",
      encoder.encode(passphrase),
      "PBKDF2",
      false,
      ["deriveKey"]
    );
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", salt, iterations: ITERATIONS, hash: "SHA-256" },
      material,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
  }

  function readEnvelope(userId) {
    const raw = localStorage.getItem(storageKey(userId));
    if (!raw) return null;
    const envelope = JSON.parse(raw);
    if (!envelope || envelope.version !== 1 || !envelope.salt || !envelope.iv || !envelope.ciphertext) {
      throw new Error("The saved vault data is damaged or from an unsupported version.");
    }
    return envelope;
  }

  async function encryptEntries(key, salt, value) {
    const iv = randomBytes(12);
    const ciphertext = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      key,
      encoder.encode(JSON.stringify(value))
    );
    return {
      version: 1,
      salt: toBase64(salt),
      iv: toBase64(iv),
      ciphertext: toBase64(new Uint8Array(ciphertext))
    };
  }

  async function saveVault() {
    const userId = activeUserId;
    const key = vaultKey;
    const salt = vaultSalt;
    if (!userId || !key || !salt) throw new Error("Unlock the vault before saving.");
    const snapshot = entries.map((entry) => ({ ...entry }));
    saveChain = saveChain.catch(() => {}).then(async () => {
      const envelope = await encryptEntries(key, salt, snapshot);
      localStorage.setItem(storageKey(userId), JSON.stringify(envelope));
    });
    await saveChain;
  }

  async function unlock(passphrase) {
    const envelope = readEnvelope(activeUserId);
    if (!envelope) throw new Error("Create your vault before unlocking it.");
    const salt = fromBase64(envelope.salt);
    const key = await deriveKey(passphrase, salt);
    let plaintext;
    try {
      plaintext = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: fromBase64(envelope.iv) },
        key,
        fromBase64(envelope.ciphertext)
      );
    } catch (error) {
      throw new Error("That access code did not unlock this vault.");
    }
    const decoded = JSON.parse(decoder.decode(plaintext));
    if (!Array.isArray(decoded)) throw new Error("The vault contents are not valid.");
    entries = decoded.filter((entry) => entry && typeof entry === "object").map((entry) => ({
      id: String(entry.id || ""),
      kind: String(entry.kind || ""),
      title: String(entry.title || "Password"),
      username: String(entry.username || ""),
      password: String(entry.password || ""),
      website: String(entry.website || ""),
      notes: String(entry.notes || "")
    })).filter((entry) => entry.id);
    if (!entries.some((entry) => entry.kind === "account-password")) {
      entries.unshift(createAccountPasswordEntry());
    }
    vaultSalt = salt;
    vaultKey = key;
    await saveVault();
  }

  function createAccountPasswordEntry(password = "") {
    const user = currentUser();
    const profile = window.PaperDocsAuth && window.PaperDocsAuth.profile;
    const metadata = user && user.user_metadata && typeof user.user_metadata === "object" ? user.user_metadata : {};
    return {
      id: "vault-account-password",
      kind: "account-password",
      title: "Account Password",
      username: String(profile && profile.username || metadata.username || "").slice(0, 240),
      password,
      website: "",
      notes: ""
    };
  }

  function clearPendingAccountPassword() {
    clearTimeout(pendingAccountPasswordTimer);
    pendingAccountPasswordTimer = 0;
    pendingAccountPassword = null;
  }

  async function savePendingAccountPassword() {
    if (!pendingAccountPassword || !vaultKey || pendingAccountPassword.userId !== activeUserId) return null;
    const previousEntries = entries.map((entry) => ({ ...entry }));
    let accountEntry = entries.find((entry) => entry.kind === "account-password");
    if (!accountEntry) {
      accountEntry = createAccountPasswordEntry();
      entries.unshift(accountEntry);
    }
    accountEntry.username = pendingAccountPassword.username || accountEntry.username;
    accountEntry.password = pendingAccountPassword.password;
    try {
      await saveVault();
      clearPendingAccountPassword();
      return { saved: true };
    } catch (error) {
      entries = previousEntries;
      return { saved: false, error: error.message || "Could not save your account password." };
    }
  }

  function showAccountPasswordResult(result) {
    if (!result || !activeContainer) return;
    renderVault(activeContainer);
    showMessage(result.saved
      ? "Your Docs account password was saved in the encrypted vault."
      : result.error, !result.saved);
  }

  async function createVault(passphrase) {
    vaultSalt = randomBytes(16);
    vaultKey = await deriveKey(passphrase, vaultSalt);
    entries = [createAccountPasswordEntry()];
    await saveVault();
  }

  function renderHeader(shell) {
    const header = create("header", "hub-hero");
    const icon = create("span", "hub-hero-icon mi", "enhanced_encryption");
    icon.setAttribute("aria-hidden", "true");
    const copy = create("div");
    copy.append(
      create("p", "hub-eyebrow", "LOCAL & ENCRYPTED"),
      create("h1", "", "Passwords"),
      create("p", "", "A private vault for passwords you choose to save, including your Docs account password.")
    );
    header.append(icon, copy);
    shell.append(header);
  }

  function renderGate(shell, hasVault) {
    const card = create("section", "hub-card vault-gate");
    const title = hasVault ? "Open your password vault" : "Create your password vault";
    const description = hasVault
      ? "Enter your vault access code to unlock and view your saved passwords. This is separate from your Docs account password."
      : "Create a separate vault access code that you will use to unlock and view your saved passwords. Use at least 8 characters.";
    card.append(create("h2", "", title), create("p", "hub-description", description));
    const form = create("form", "vault-gate-form");
    form.noValidate = true;
    const passLabel = create("label", "", hasVault ? "Vault access code" : "Create vault access code");
    passLabel.htmlFor = "vaultPassphrase";
    const passphrase = create("input");
    passphrase.id = "vaultPassphrase";
    passphrase.type = "password";
    passphrase.autocomplete = hasVault ? "current-password" : "new-password";
    passphrase.required = true;
    passphrase.minLength = 8;
    passphrase.placeholder = hasVault ? "Enter your vault access code" : "At least 8 characters";
    form.append(passLabel, passphrase);
    let confirmation = null;
    if (!hasVault) {
      const confirmLabel = create("label", "", "Confirm vault access code");
      confirmLabel.htmlFor = "vaultPassphraseConfirm";
      confirmation = create("input");
      confirmation.id = "vaultPassphraseConfirm";
      confirmation.type = "password";
      confirmation.autocomplete = "new-password";
      confirmation.required = true;
      confirmation.minLength = 8;
      confirmation.placeholder = "Enter the vault access code again";
      form.append(confirmLabel, confirmation);
    }
    const message = create("p", "hub-status");
    message.id = "vaultStatus";
    message.setAttribute("role", "status");
    message.setAttribute("aria-live", "polite");
    const submit = create("button", "hub-button primary", hasVault ? "Unlock and show passwords" : "Create vault");
    submit.type = "submit";
    form.append(message, submit);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const value = passphrase.value;
      if (value.length < 8) {
        message.textContent = "Use an access code with at least 8 characters.";
        message.classList.add("is-error");
        return;
      }
      if (confirmation && value !== confirmation.value) {
        message.textContent = "The access codes do not match.";
        message.classList.add("is-error");
        return;
      }
      submit.disabled = true;
      submit.textContent = hasVault ? "Unlocking passwords…" : "Creating vault…";
      try {
        if (hasVault) await unlock(value);
        else await createVault(value);
        passphrase.value = "";
        if (confirmation) confirmation.value = "";
        const accountPasswordResult = await savePendingAccountPassword();
        renderVault(activeContainer);
        showAccountPasswordResult(accountPasswordResult);
      } catch (error) {
        message.textContent = error.message || "The vault could not be opened.";
        message.classList.add("is-error");
        submit.disabled = false;
        submit.textContent = hasVault ? "Unlock and show passwords" : "Create vault";
      }
    });
    card.append(form);
    shell.append(card);
  }

  function renderEntry(entry, index) {
    const card = create("article", "vault-entry");
    const top = create("div", "vault-entry-heading");
    const title = create("div", "vault-entry-title");
    title.append(create("h3", "", entry.title));
    top.append(title);
    const controls = create("div", "vault-entry-controls");
    controls.append(
      actionButton("", "edit", "rename", "hub-icon-button"),
      actionButton("", "arrow_upward", "move-up", "hub-icon-button"),
      actionButton("", "arrow_downward", "move-down", "hub-icon-button"),
      actionButton("", "delete", "delete", "hub-icon-button danger")
    );
    controls.querySelectorAll("button").forEach((button) => {
      button.dataset.entryId = entry.id;
      const label = button.dataset.vaultAction === "delete" ? "Delete " + entry.title
        : button.dataset.vaultAction === "rename" ? "Rename " + entry.title
        : button.dataset.vaultAction === "move-up" ? "Move " + entry.title + " up"
          : "Move " + entry.title + " down";
      button.setAttribute("aria-label", label);
      button.disabled = button.dataset.vaultAction === "move-up" ? index === 0
        : button.dataset.vaultAction === "move-down" ? index === entries.length - 1 : false;
    });
    top.append(controls);
    card.append(top);
    if (entry.username) {
      const username = create("p", "vault-entry-username", entry.username);
      card.append(username);
    }
    const passwordRow = create("div", "vault-password-row");
    const password = create("input", "vault-password-value");
    password.type = "password";
    password.value = entry.password;
    password.readOnly = true;
    password.autocomplete = "off";
    password.setAttribute("aria-label", entry.title + " password");
    const reveal = actionButton("Show", "visibility", "reveal", "hub-button");
    reveal.dataset.entryId = entry.id;
    reveal.setAttribute("aria-label", "Show " + entry.title + " password");
    reveal.addEventListener("click", () => {
      const showing = password.type === "text";
      password.type = showing ? "password" : "text";
      reveal.querySelector(".mi").textContent = showing ? "visibility" : "visibility_off";
      reveal.lastChild.textContent = showing ? "Show" : "Hide";
      reveal.setAttribute("aria-label", (showing ? "Show " : "Hide ") + entry.title + " password");
    });
    passwordRow.append(password, reveal);
    card.append(passwordRow);
    if (entry.kind === "account-password" && !entry.password) {
      const accountPasswordForm = create("form", "vault-account-password-form");
      accountPasswordForm.noValidate = true;
      const accountPasswordField = create("div", "vault-field");
      const accountPassword = create("input");
      accountPassword.type = "password";
      accountPassword.autocomplete = "new-password";
      accountPassword.placeholder = "Enter your Docs account password";
      accountPassword.setAttribute("aria-label", "Docs account password");
      accountPassword.required = true;
      const saveAccountPassword = create("button", "hub-button", "Save password");
      saveAccountPassword.type = "submit";
      accountPasswordField.append(accountPassword);
      accountPasswordForm.append(accountPasswordField, saveAccountPassword);
      accountPasswordForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (!accountPassword.value) return;
        const oldPassword = entry.password;
        entry.password = accountPassword.value;
        saveAccountPassword.disabled = true;
        try {
          await saveVault();
          renderVault(activeContainer);
          showMessage("Your Docs account password was saved in the encrypted vault.");
        } catch (error) {
          entry.password = oldPassword;
          showMessage(error.message || "Could not save your account password.", true);
          saveAccountPassword.disabled = false;
        }
      });
      card.append(accountPasswordForm);
      card.append(create("p", "vault-entry-helper", "A successful sign-in can fill this entry automatically."));
    }
    return card;
  }

  function renderUnlocked(shell) {
    const card = create("section", "hub-card vault-content");
    const heading = create("div", "hub-card-heading");
    const copy = create("div");
    copy.append(create("p", "hub-eyebrow", "YOUR ENTRIES"), create("h2", "", entries.length + (entries.length === 1 ? " saved password" : " saved passwords")));
    heading.append(copy, actionButton("Lock", "lock", "lock", "hub-button"));
    card.append(heading);

    const form = create("form", "vault-add-form");
    form.noValidate = true;
    form.append(create("h3", "", "Add a password"));
    const fields = create("div", "vault-form-grid");
    [
      ["title", "Name", "e.g. Email account", true],
      ["username", "Username or email", "Optional", false],
      ["password", "Password", "Enter a password", true]
    ].forEach(([name, label, placeholder, required]) => {
      const wrapper = create("div", "vault-field" + (name === "password" ? " wide" : ""));
      const fieldLabel = create("label", "", label);
      const input = create("input");
      input.name = name;
      input.type = name === "password" ? "password" : "text";
      input.placeholder = placeholder;
      input.required = required;
      input.autocomplete = "off";
      if (name === "password") input.autocomplete = "new-password";
      fieldLabel.htmlFor = "vaultAdd" + name;
      input.id = "vaultAdd" + name;
      wrapper.append(fieldLabel, input);
      fields.append(wrapper);
    });
    const saveButton = create("button", "hub-button primary", "Save password");
    saveButton.type = "submit";
    const status = create("p", "hub-status");
    status.id = "vaultStatus";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    form.append(fields, status, saveButton);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const formData = new FormData(form);
      const titleValue = String(formData.get("title") || "").trim();
      const passwordValue = String(formData.get("password") || "");
      if (!titleValue) {
        showMessage("Enter a name for this password.", true);
        return;
      }
      if (!passwordValue) {
        showMessage("Enter a password to save.", true);
        return;
      }
      saveButton.disabled = true;
      saveButton.textContent = "Saving…";
      entries.push({
        id: "vault-" + crypto.randomUUID(),
        kind: "",
        title: titleValue.slice(0, 100),
        username: String(formData.get("username") || "").trim().slice(0, 240),
        password: passwordValue,
        website: "",
        notes: ""
      });
      try {
        await saveVault();
        renderVault(activeContainer);
        showMessage("Password saved in your encrypted vault.");
      } catch (error) {
        entries.pop();
        showMessage(error.message || "Could not save this password.", true);
        saveButton.disabled = false;
        saveButton.textContent = "Save password";
      }
    });
    card.append(form);

    const list = create("div", "vault-entry-list");
    if (!entries.length) list.append(create("p", "hub-empty", "Your vault is empty. Add a password above to get started."));
    entries.forEach((entry, index) => list.append(renderEntry(entry, index)));
    card.append(list);
    shell.append(card);
  }

  async function handleEntryAction(event) {
    const button = event.target.closest("[data-vault-action]");
    if (!button || !button.dataset.entryId) return false;
    const index = entries.findIndex((entry) => entry.id === button.dataset.entryId);
    if (index < 0) return true;
    const action = button.dataset.vaultAction;
    if (action === "delete") {
      if (!window.confirm("Delete “" + entries[index].title + "” from this vault?")) return true;
      const [removed] = entries.splice(index, 1);
      try {
        await saveVault();
        renderVault(activeContainer);
        showMessage("Password deleted.");
      } catch (error) {
        entries.splice(index, 0, removed);
        showMessage(error.message || "Could not delete this password.", true);
      }
    } else if (action === "rename") {
      const previousTitle = entries[index].title;
      const nextTitle = window.prompt("Name this password:", previousTitle);
      if (nextTitle === null) return true;
      const cleanTitle = nextTitle.trim().slice(0, 100);
      if (!cleanTitle) {
        showMessage("Enter a name for this password.", true);
        return true;
      }
      entries[index].title = cleanTitle;
      try {
        await saveVault();
        renderVault(activeContainer);
        showMessage("Password name updated.");
      } catch (error) {
        entries[index].title = previousTitle;
        showMessage(error.message || "Could not rename this password.", true);
      }
    } else if (action === "move-up" || action === "move-down") {
      const target = action === "move-up" ? index - 1 : index + 1;
      if (target < 0 || target >= entries.length) return true;
      [entries[index], entries[target]] = [entries[target], entries[index]];
      try {
        await saveVault();
        renderVault(activeContainer);
      } catch (error) {
        [entries[index], entries[target]] = [entries[target], entries[index]];
        showMessage(error.message || "Could not rearrange this password.", true);
      }
    }
    return true;
  }

  function renderVault(container) {
    if (!container) return;
    activeContainer = container;
    const user = currentUser();
    const userId = user && user.id || "";
    if (userId !== activeUserId) {
      activeUserId = userId;
      if (pendingAccountPassword && pendingAccountPassword.userId !== userId) clearPendingAccountPassword();
      vaultKey = null;
      vaultSalt = null;
      entries = [];
      saveChain = Promise.resolve();
    }
    container.replaceChildren();
    const shell = create("div", "hub-shell vault-shell");
    renderHeader(shell);
    if (!user) {
      const signIn = create("section", "hub-card hub-signin-card");
      signIn.append(create("h2", "", "Sign in to open your vault"), create("p", "hub-description", "Your vault is encrypted on this device and associated with your account. After you sign in, your Docs password can be saved here using your separate vault access code."));
      const action = actionButton("Sign in", "login", "signin", "hub-button primary");
      action.addEventListener("click", () => window.PaperDocsAuth && window.PaperDocsAuth.open());
      signIn.append(action);
      shell.append(signIn);
      container.append(shell);
      return;
    }
    if (!window.crypto || !window.crypto.subtle || typeof window.crypto.randomUUID !== "function") {
      const warning = create("section", "hub-card hub-signin-card");
      warning.append(create("h2", "", "Secure encryption is unavailable"), create("p", "hub-description", "Open this app over HTTPS or localhost in a modern browser to use Web Crypto."));
      shell.append(warning);
      container.append(shell);
      return;
    }
    let envelope;
    try {
      envelope = readEnvelope(userId);
    } catch (error) {
      const warning = create("section", "hub-card hub-signin-card");
      warning.append(create("h2", "", "Vault data could not be read"), create("p", "hub-description is-error", error.message));
      shell.append(warning);
      container.append(shell);
      return;
    }
    if (!vaultKey) renderGate(shell, Boolean(envelope));
    else renderUnlocked(shell);
    const privacy = create("p", "hub-footnote", "This vault uses AES-GCM encryption in your browser. After sign-in, your Docs password is saved here encrypted when the vault is unlocked. If it is locked, the password stays in memory for up to five minutes; it is never synced. The separate vault access code is never stored. If you lose it, the encrypted entries cannot be recovered.");
    shell.append(privacy);
    container.append(shell);
    if (!boundContainers.has(container)) {
      boundContainers.add(container);
      container.addEventListener("click", async (event) => {
        const action = event.target.closest("[data-vault-action]");
        if (!action) return;
        if (action.dataset.vaultAction === "lock") {
          vaultKey = null;
          vaultSalt = null;
          entries = [];
          clearPendingAccountPassword();
          renderVault(container);
          return;
        }
        try {
          await handleEntryAction(event);
        } catch (error) {
          showMessage(error.message || "The vault action failed.", true);
        }
      });
    }
  }

  window.addEventListener("paperdocs:auth", () => {
    const user = currentUser();
    if (!user || user.id !== activeUserId) {
      if (!user || (pendingAccountPassword && pendingAccountPassword.userId !== user.id)) {
        clearPendingAccountPassword();
      }
      activeUserId = user && user.id || "";
      vaultKey = null;
      vaultSalt = null;
      entries = [];
      if (activeContainer && activeContainer.id === "passwordsView" && activeContainer.offsetParent !== null) {
        renderVault(activeContainer);
      }
    }
  });

  window.PaperDocsVault = {
    render: renderVault,
    captureAccountPassword(username, password) {
      const user = currentUser();
      if (!user || !password) return false;
      pendingAccountPassword = {
        userId: user.id,
        username: String(username || "").trim().slice(0, 240),
        password: String(password)
      };
      clearTimeout(pendingAccountPasswordTimer);
      pendingAccountPasswordTimer = setTimeout(clearPendingAccountPassword, 5 * 60 * 1000);
      if (vaultKey && activeUserId === user.id) {
        savePendingAccountPassword().then(showAccountPasswordResult);
      }
      return true;
    }
  };
})();
=======
(() => {
  "use strict";

  const ITERATIONS = 210000;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  let activeContainer = null;
  let activeUserId = "";
  let vaultKey = null;
  let vaultSalt = null;
  let entries = [];
  let pendingAccountPassword = null;
  let pendingAccountPasswordTimer = 0;
  let saveChain = Promise.resolve();
  const boundContainers = new WeakSet();

  function currentUser() {
    return window.PaperDocsAuth && window.PaperDocsAuth.user;
  }

  function storageKey(userId) {
    return "paperdocs.password-vault.v1." + encodeURIComponent(userId);
  }

  function create(tag, className = "", text = "") {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  function actionButton(label, icon, action, className = "hub-button") {
    const button = create("button", className, label);
    button.type = "button";
    button.dataset.vaultAction = action;
    if (icon) {
      const symbol = create("span", "mi", icon);
      symbol.setAttribute("aria-hidden", "true");
      button.prepend(symbol);
    }
    return button;
  }

  function showMessage(text, isError = false) {
    if (!activeContainer) return;
    const message = activeContainer.querySelector("#vaultStatus");
    if (!message) return;
    message.textContent = text || "";
    message.classList.toggle("is-error", Boolean(isError));
  }

  function toBase64(bytes) {
    let binary = "";
    bytes.forEach((value) => { binary += String.fromCharCode(value); });
    return btoa(binary);
  }

  function fromBase64(value) {
    const binary = atob(value);
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  }

  function randomBytes(length) {
    const bytes = new Uint8Array(length);
    crypto.getRandomValues(bytes);
    return bytes;
  }

  async function deriveKey(passphrase, salt) {
    const material = await crypto.subtle.importKey(
      "raw",
      encoder.encode(passphrase),
      "PBKDF2",
      false,
      ["deriveKey"]
    );
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", salt, iterations: ITERATIONS, hash: "SHA-256" },
      material,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
  }

  function readEnvelope(userId) {
    const raw = localStorage.getItem(storageKey(userId));
    if (!raw) return null;
    const envelope = JSON.parse(raw);
    if (!envelope || envelope.version !== 1 || !envelope.salt || !envelope.iv || !envelope.ciphertext) {
      throw new Error("The saved vault data is damaged or from an unsupported version.");
    }
    return envelope;
  }

  async function encryptEntries(key, salt, value) {
    const iv = randomBytes(12);
    const ciphertext = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      key,
      encoder.encode(JSON.stringify(value))
    );
    return {
      version: 1,
      salt: toBase64(salt),
      iv: toBase64(iv),
      ciphertext: toBase64(new Uint8Array(ciphertext))
    };
  }

  async function saveVault() {
    const userId = activeUserId;
    const key = vaultKey;
    const salt = vaultSalt;
    if (!userId || !key || !salt) throw new Error("Unlock the vault before saving.");
    const snapshot = entries.map((entry) => ({ ...entry }));
    saveChain = saveChain.catch(() => {}).then(async () => {
      const envelope = await encryptEntries(key, salt, snapshot);
      localStorage.setItem(storageKey(userId), JSON.stringify(envelope));
    });
    await saveChain;
  }

  async function unlock(passphrase) {
    const envelope = readEnvelope(activeUserId);
    if (!envelope) throw new Error("Create your vault before unlocking it.");
    const salt = fromBase64(envelope.salt);
    const key = await deriveKey(passphrase, salt);
    let plaintext;
    try {
      plaintext = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: fromBase64(envelope.iv) },
        key,
        fromBase64(envelope.ciphertext)
      );
    } catch (error) {
      throw new Error("That access code did not unlock this vault.");
    }
    const decoded = JSON.parse(decoder.decode(plaintext));
    if (!Array.isArray(decoded)) throw new Error("The vault contents are not valid.");
    entries = decoded.filter((entry) => entry && typeof entry === "object").map((entry) => ({
      id: String(entry.id || ""),
      kind: String(entry.kind || ""),
      title: String(entry.title || "Password"),
      username: String(entry.username || ""),
      password: String(entry.password || ""),
      website: String(entry.website || ""),
      notes: String(entry.notes || "")
    })).filter((entry) => entry.id);
    if (!entries.some((entry) => entry.kind === "account-password")) {
      entries.unshift(createAccountPasswordEntry());
    }
    vaultSalt = salt;
    vaultKey = key;
    await saveVault();
  }

  function createAccountPasswordEntry(password = "") {
    const user = currentUser();
    const profile = window.PaperDocsAuth && window.PaperDocsAuth.profile;
    const metadata = user && user.user_metadata && typeof user.user_metadata === "object" ? user.user_metadata : {};
    return {
      id: "vault-account-password",
      kind: "account-password",
      title: "Account Password",
      username: String(profile && profile.username || metadata.username || "").slice(0, 240),
      password,
      website: "",
      notes: ""
    };
  }

  function clearPendingAccountPassword() {
    clearTimeout(pendingAccountPasswordTimer);
    pendingAccountPasswordTimer = 0;
    pendingAccountPassword = null;
  }

  async function savePendingAccountPassword() {
    if (!pendingAccountPassword || !vaultKey || pendingAccountPassword.userId !== activeUserId) return null;
    const previousEntries = entries.map((entry) => ({ ...entry }));
    let accountEntry = entries.find((entry) => entry.kind === "account-password");
    if (!accountEntry) {
      accountEntry = createAccountPasswordEntry();
      entries.unshift(accountEntry);
    }
    accountEntry.username = pendingAccountPassword.username || accountEntry.username;
    accountEntry.password = pendingAccountPassword.password;
    try {
      await saveVault();
      clearPendingAccountPassword();
      return { saved: true };
    } catch (error) {
      entries = previousEntries;
      return { saved: false, error: error.message || "Could not save your account password." };
    }
  }

  function showAccountPasswordResult(result) {
    if (!result || !activeContainer) return;
    renderVault(activeContainer);
    showMessage(result.saved
      ? "Your Docs account password was saved in the encrypted vault."
      : result.error, !result.saved);
  }

  async function createVault(passphrase) {
    vaultSalt = randomBytes(16);
    vaultKey = await deriveKey(passphrase, vaultSalt);
    entries = [createAccountPasswordEntry()];
    await saveVault();
  }

  function renderHeader(shell) {
    const header = create("header", "hub-hero");
    const icon = create("span", "hub-hero-icon mi", "enhanced_encryption");
    icon.setAttribute("aria-hidden", "true");
    const copy = create("div");
    copy.append(
      create("p", "hub-eyebrow", "LOCAL & ENCRYPTED"),
      create("h1", "", "Passwords"),
      create("p", "", "A private vault for passwords you choose to save, including your Docs account password.")
    );
    header.append(icon, copy);
    shell.append(header);
  }

  function renderGate(shell, hasVault) {
    const card = create("section", "hub-card vault-gate");
    const title = hasVault ? "Open your password vault" : "Create your password vault";
    const description = hasVault
      ? "Enter your vault access code to unlock and view your saved passwords. This is separate from your Docs account password."
      : "Create a separate vault access code that you will use to unlock and view your saved passwords. Use at least 8 characters.";
    card.append(create("h2", "", title), create("p", "hub-description", description));
    const form = create("form", "vault-gate-form");
    form.noValidate = true;
    const passLabel = create("label", "", hasVault ? "Vault access code" : "Create vault access code");
    passLabel.htmlFor = "vaultPassphrase";
    const passphrase = create("input");
    passphrase.id = "vaultPassphrase";
    passphrase.type = "password";
    passphrase.autocomplete = hasVault ? "current-password" : "new-password";
    passphrase.required = true;
    passphrase.minLength = 8;
    passphrase.placeholder = hasVault ? "Enter your vault access code" : "At least 8 characters";
    form.append(passLabel, passphrase);
    let confirmation = null;
    if (!hasVault) {
      const confirmLabel = create("label", "", "Confirm vault access code");
      confirmLabel.htmlFor = "vaultPassphraseConfirm";
      confirmation = create("input");
      confirmation.id = "vaultPassphraseConfirm";
      confirmation.type = "password";
      confirmation.autocomplete = "new-password";
      confirmation.required = true;
      confirmation.minLength = 8;
      confirmation.placeholder = "Enter the vault access code again";
      form.append(confirmLabel, confirmation);
    }
    const message = create("p", "hub-status");
    message.id = "vaultStatus";
    message.setAttribute("role", "status");
    message.setAttribute("aria-live", "polite");
    const submit = create("button", "hub-button primary", hasVault ? "Unlock and show passwords" : "Create vault");
    submit.type = "submit";
    form.append(message, submit);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const value = passphrase.value;
      if (value.length < 8) {
        message.textContent = "Use an access code with at least 8 characters.";
        message.classList.add("is-error");
        return;
      }
      if (confirmation && value !== confirmation.value) {
        message.textContent = "The access codes do not match.";
        message.classList.add("is-error");
        return;
      }
      submit.disabled = true;
      submit.textContent = hasVault ? "Unlocking passwords…" : "Creating vault…";
      try {
        if (hasVault) await unlock(value);
        else await createVault(value);
        passphrase.value = "";
        if (confirmation) confirmation.value = "";
        const accountPasswordResult = await savePendingAccountPassword();
        renderVault(activeContainer);
        showAccountPasswordResult(accountPasswordResult);
      } catch (error) {
        message.textContent = error.message || "The vault could not be opened.";
        message.classList.add("is-error");
        submit.disabled = false;
        submit.textContent = hasVault ? "Unlock and show passwords" : "Create vault";
      }
    });
    card.append(form);
    shell.append(card);
  }

  function renderEntry(entry, index) {
    const card = create("article", "vault-entry");
    const top = create("div", "vault-entry-heading");
    const title = create("div", "vault-entry-title");
    title.append(create("h3", "", entry.title));
    top.append(title);
    const controls = create("div", "vault-entry-controls");
    controls.append(
      actionButton("", "edit", "rename", "hub-icon-button"),
      actionButton("", "arrow_upward", "move-up", "hub-icon-button"),
      actionButton("", "arrow_downward", "move-down", "hub-icon-button"),
      actionButton("", "delete", "delete", "hub-icon-button danger")
    );
    controls.querySelectorAll("button").forEach((button) => {
      button.dataset.entryId = entry.id;
      const label = button.dataset.vaultAction === "delete" ? "Delete " + entry.title
        : button.dataset.vaultAction === "rename" ? "Rename " + entry.title
        : button.dataset.vaultAction === "move-up" ? "Move " + entry.title + " up"
          : "Move " + entry.title + " down";
      button.setAttribute("aria-label", label);
      button.disabled = button.dataset.vaultAction === "move-up" ? index === 0
        : button.dataset.vaultAction === "move-down" ? index === entries.length - 1 : false;
    });
    top.append(controls);
    card.append(top);
    if (entry.username) {
      const username = create("p", "vault-entry-username", entry.username);
      card.append(username);
    }
    const passwordRow = create("div", "vault-password-row");
    const password = create("input", "vault-password-value");
    password.type = "password";
    password.value = entry.password;
    password.readOnly = true;
    password.autocomplete = "off";
    password.setAttribute("aria-label", entry.title + " password");
    const reveal = actionButton("Show", "visibility", "reveal", "hub-button");
    reveal.dataset.entryId = entry.id;
    reveal.setAttribute("aria-label", "Show " + entry.title + " password");
    reveal.addEventListener("click", () => {
      const showing = password.type === "text";
      password.type = showing ? "password" : "text";
      reveal.querySelector(".mi").textContent = showing ? "visibility" : "visibility_off";
      reveal.lastChild.textContent = showing ? "Show" : "Hide";
      reveal.setAttribute("aria-label", (showing ? "Show " : "Hide ") + entry.title + " password");
    });
    passwordRow.append(password, reveal);
    card.append(passwordRow);
    if (entry.kind === "account-password" && !entry.password) {
      const accountPasswordForm = create("form", "vault-account-password-form");
      accountPasswordForm.noValidate = true;
      const accountPasswordField = create("div", "vault-field");
      const accountPassword = create("input");
      accountPassword.type = "password";
      accountPassword.autocomplete = "new-password";
      accountPassword.placeholder = "Enter your Docs account password";
      accountPassword.setAttribute("aria-label", "Docs account password");
      accountPassword.required = true;
      const saveAccountPassword = create("button", "hub-button", "Save password");
      saveAccountPassword.type = "submit";
      accountPasswordField.append(accountPassword);
      accountPasswordForm.append(accountPasswordField, saveAccountPassword);
      accountPasswordForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (!accountPassword.value) return;
        const oldPassword = entry.password;
        entry.password = accountPassword.value;
        saveAccountPassword.disabled = true;
        try {
          await saveVault();
          renderVault(activeContainer);
          showMessage("Your Docs account password was saved in the encrypted vault.");
        } catch (error) {
          entry.password = oldPassword;
          showMessage(error.message || "Could not save your account password.", true);
          saveAccountPassword.disabled = false;
        }
      });
      card.append(accountPasswordForm);
      card.append(create("p", "vault-entry-helper", "A successful sign-in can fill this entry automatically."));
    }
    return card;
  }

  function renderUnlocked(shell) {
    const card = create("section", "hub-card vault-content");
    const heading = create("div", "hub-card-heading");
    const copy = create("div");
    copy.append(create("p", "hub-eyebrow", "YOUR ENTRIES"), create("h2", "", entries.length + (entries.length === 1 ? " saved password" : " saved passwords")));
    heading.append(copy, actionButton("Lock", "lock", "lock", "hub-button"));
    card.append(heading);

    const form = create("form", "vault-add-form");
    form.noValidate = true;
    form.append(create("h3", "", "Add a password"));
    const fields = create("div", "vault-form-grid");
    [
      ["title", "Name", "e.g. Email account", true],
      ["username", "Username or email", "Optional", false],
      ["password", "Password", "Enter a password", true]
    ].forEach(([name, label, placeholder, required]) => {
      const wrapper = create("div", "vault-field" + (name === "password" ? " wide" : ""));
      const fieldLabel = create("label", "", label);
      const input = create("input");
      input.name = name;
      input.type = name === "password" ? "password" : "text";
      input.placeholder = placeholder;
      input.required = required;
      input.autocomplete = "off";
      if (name === "password") input.autocomplete = "new-password";
      fieldLabel.htmlFor = "vaultAdd" + name;
      input.id = "vaultAdd" + name;
      wrapper.append(fieldLabel, input);
      fields.append(wrapper);
    });
    const saveButton = create("button", "hub-button primary", "Save password");
    saveButton.type = "submit";
    const status = create("p", "hub-status");
    status.id = "vaultStatus";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    form.append(fields, status, saveButton);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const formData = new FormData(form);
      const titleValue = String(formData.get("title") || "").trim();
      const passwordValue = String(formData.get("password") || "");
      if (!titleValue) {
        showMessage("Enter a name for this password.", true);
        return;
      }
      if (!passwordValue) {
        showMessage("Enter a password to save.", true);
        return;
      }
      saveButton.disabled = true;
      saveButton.textContent = "Saving…";
      entries.push({
        id: "vault-" + crypto.randomUUID(),
        kind: "",
        title: titleValue.slice(0, 100),
        username: String(formData.get("username") || "").trim().slice(0, 240),
        password: passwordValue,
        website: "",
        notes: ""
      });
      try {
        await saveVault();
        renderVault(activeContainer);
        showMessage("Password saved in your encrypted vault.");
      } catch (error) {
        entries.pop();
        showMessage(error.message || "Could not save this password.", true);
        saveButton.disabled = false;
        saveButton.textContent = "Save password";
      }
    });
    card.append(form);

    const list = create("div", "vault-entry-list");
    if (!entries.length) list.append(create("p", "hub-empty", "Your vault is empty. Add a password above to get started."));
    entries.forEach((entry, index) => list.append(renderEntry(entry, index)));
    card.append(list);
    shell.append(card);
  }

  async function handleEntryAction(event) {
    const button = event.target.closest("[data-vault-action]");
    if (!button || !button.dataset.entryId) return false;
    const index = entries.findIndex((entry) => entry.id === button.dataset.entryId);
    if (index < 0) return true;
    const action = button.dataset.vaultAction;
    if (action === "delete") {
      if (!window.confirm("Delete “" + entries[index].title + "” from this vault?")) return true;
      const [removed] = entries.splice(index, 1);
      try {
        await saveVault();
        renderVault(activeContainer);
        showMessage("Password deleted.");
      } catch (error) {
        entries.splice(index, 0, removed);
        showMessage(error.message || "Could not delete this password.", true);
      }
    } else if (action === "rename") {
      const previousTitle = entries[index].title;
      const nextTitle = window.prompt("Name this password:", previousTitle);
      if (nextTitle === null) return true;
      const cleanTitle = nextTitle.trim().slice(0, 100);
      if (!cleanTitle) {
        showMessage("Enter a name for this password.", true);
        return true;
      }
      entries[index].title = cleanTitle;
      try {
        await saveVault();
        renderVault(activeContainer);
        showMessage("Password name updated.");
      } catch (error) {
        entries[index].title = previousTitle;
        showMessage(error.message || "Could not rename this password.", true);
      }
    } else if (action === "move-up" || action === "move-down") {
      const target = action === "move-up" ? index - 1 : index + 1;
      if (target < 0 || target >= entries.length) return true;
      [entries[index], entries[target]] = [entries[target], entries[index]];
      try {
        await saveVault();
        renderVault(activeContainer);
      } catch (error) {
        [entries[index], entries[target]] = [entries[target], entries[index]];
        showMessage(error.message || "Could not rearrange this password.", true);
      }
    }
    return true;
  }

  function renderVault(container) {
    if (!container) return;
    activeContainer = container;
    const user = currentUser();
    const userId = user && user.id || "";
    if (userId !== activeUserId) {
      activeUserId = userId;
      if (pendingAccountPassword && pendingAccountPassword.userId !== userId) clearPendingAccountPassword();
      vaultKey = null;
      vaultSalt = null;
      entries = [];
      saveChain = Promise.resolve();
    }
    container.replaceChildren();
    const shell = create("div", "hub-shell vault-shell");
    renderHeader(shell);
    if (!user) {
      const signIn = create("section", "hub-card hub-signin-card");
      signIn.append(create("h2", "", "Sign in to open your vault"), create("p", "hub-description", "Your vault is encrypted on this device and associated with your account. After you sign in, your Docs password can be saved here using your separate vault access code."));
      const action = actionButton("Sign in", "login", "signin", "hub-button primary");
      action.addEventListener("click", () => window.PaperDocsAuth && window.PaperDocsAuth.open());
      signIn.append(action);
      shell.append(signIn);
      container.append(shell);
      return;
    }
    if (!window.crypto || !window.crypto.subtle || typeof window.crypto.randomUUID !== "function") {
      const warning = create("section", "hub-card hub-signin-card");
      warning.append(create("h2", "", "Secure encryption is unavailable"), create("p", "hub-description", "Open this app over HTTPS or localhost in a modern browser to use Web Crypto."));
      shell.append(warning);
      container.append(shell);
      return;
    }
    let envelope;
    try {
      envelope = readEnvelope(userId);
    } catch (error) {
      const warning = create("section", "hub-card hub-signin-card");
      warning.append(create("h2", "", "Vault data could not be read"), create("p", "hub-description is-error", error.message));
      shell.append(warning);
      container.append(shell);
      return;
    }
    if (!vaultKey) renderGate(shell, Boolean(envelope));
    else renderUnlocked(shell);
    const privacy = create("p", "hub-footnote", "This vault uses AES-GCM encryption in your browser. After sign-in, your Docs password is saved here encrypted when the vault is unlocked. If it is locked, the password stays in memory for up to five minutes; it is never synced. The separate vault access code is never stored. If you lose it, the encrypted entries cannot be recovered.");
    shell.append(privacy);
    container.append(shell);
    if (!boundContainers.has(container)) {
      boundContainers.add(container);
      container.addEventListener("click", async (event) => {
        const action = event.target.closest("[data-vault-action]");
        if (!action) return;
        if (action.dataset.vaultAction === "lock") {
          vaultKey = null;
          vaultSalt = null;
          entries = [];
          clearPendingAccountPassword();
          renderVault(container);
          return;
        }
        try {
          await handleEntryAction(event);
        } catch (error) {
          showMessage(error.message || "The vault action failed.", true);
        }
      });
    }
  }

  window.addEventListener("paperdocs:auth", () => {
    const user = currentUser();
    if (!user || user.id !== activeUserId) {
      if (!user || (pendingAccountPassword && pendingAccountPassword.userId !== user.id)) {
        clearPendingAccountPassword();
      }
      activeUserId = user && user.id || "";
      vaultKey = null;
      vaultSalt = null;
      entries = [];
      if (activeContainer && activeContainer.id === "passwordsView" && activeContainer.offsetParent !== null) {
        renderVault(activeContainer);
      }
    }
  });

  window.PaperDocsVault = {
    render: renderVault,
    captureAccountPassword(username, password) {
      const user = currentUser();
      if (!user || !password) return false;
      pendingAccountPassword = {
        userId: user.id,
        username: String(username || "").trim().slice(0, 240),
        password: String(password)
      };
      clearTimeout(pendingAccountPasswordTimer);
      pendingAccountPasswordTimer = setTimeout(clearPendingAccountPassword, 5 * 60 * 1000);
      if (vaultKey && activeUserId === user.id) {
        savePendingAccountPassword().then(showAccountPasswordResult);
      }
      return true;
    }
  };
})();
>>>>>>> ca57b9e3a1d65f787735b211f47cb8e324597d31
