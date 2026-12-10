(() => {
  "use strict";

  /* ------------------------------------------------------------------ data */

  const DB_KEY = "paperdocs.db.v1";
  const UI_KEY = "paperdocs.ui.v1";
  const MAX_VERSIONS = 12;
  const MAX_RECENT_GAMES = 6;
  const VERSION_INTERVAL = 5 * 60 * 1000;

  const FONTS = [
    "Arial", "Calibri", "Cambria", "Comic Sans MS", "Courier New",
    "Garamond", "Georgia", "Impact", "Palatino", "Roboto",
    "Tahoma", "Times New Roman", "Trebuchet MS", "Verdana"
  ];

  const FONT_SIZES = Array.from({ length: 96 }, (_, index) => index + 1);

  const PALETTE = [
    "#000000", "#434343", "#666666", "#999999", "#b7b7b7", "#cccccc", "#d9d9d9", "#efefef", "#f3f3f3", "#ffffff",
    "#980000", "#ff0000", "#ff9900", "#ffff00", "#00ff00", "#00ffff", "#4a86e8", "#0000ff", "#9900ff", "#ff00ff",
    "#e6b8af", "#f4cccc", "#fce5cd", "#fff2cc", "#d9ead3", "#d0e0e3", "#c9daf8", "#cfe2f3", "#d9d2e9", "#ead1dc",
    "#dd7e6b", "#ea9999", "#f9cb9c", "#ffe599", "#b6d7a8", "#a2c4c9", "#a4c2f4", "#9fc5e8", "#b4a7d6", "#d5a6bd",
    "#cc4125", "#e06666", "#f6b26b", "#ffd966", "#93c47d", "#76a5af", "#6d9eeb", "#6fa8dc", "#8e7cc3", "#c27ba0",
    "#a61c00", "#cc0000", "#e69138", "#f1c232", "#6aa84f", "#45818e", "#3c78d8", "#3d85c6", "#674ea7", "#a64d79",
    "#85200c", "#990000", "#b45f06", "#bf9000", "#38761d", "#134f5c", "#1155cc", "#0b5394", "#351c75", "#741b47",
    "#5b0f00", "#660000", "#783f04", "#7f6000", "#274e13", "#0c343d", "#1c4587", "#073763", "#20124d", "#4c1130"
  ];

  const SPECIAL_CHARACTERS = [
    "©", "®", "™", "§", "¶", "†", "‡", "•", "…", "–", "—", "°", "±", "×", "÷", "≠", "≤", "≥", "∞", "√",
    "∑", "∏", "∫", "∂", "∆", "Ω", "µ", "π", "←", "→", "↑", "↓", "↔", "↕", "⇐", "⇒", "⇔", "★", "☆", "♥",
    "♦", "♣", "♠", "✓", "✔", "✕", "✖", "☐", "☑", "☺", "☹", "☀", "☁", "☂", "☕", "✈", "⌘", "€", "£", "¥",
    "¢", "₹", "₽", "₩", "‰", "′", "″", "‹", "›", "«", "»", "“", "”", "‘", "’", "¡", "¿", "Æ", "æ", "Œ", "œ"
  ];

  const PAPER_SIZES = {
    letter: { width: 816, height: 1056, label: "Letter (8.5 × 11 in)" },
    a4: { width: 794, height: 1123, label: "A4 (8.27 × 11.69 in)" },
    legal: { width: 816, height: 1344, label: "Legal (8.5 × 14 in)" },
    tabloid: { width: 1056, height: 1632, label: "Tabloid (11 × 17 in)" }
  };

  const DEFAULT_MARGINS = { top: 96, right: 96, bottom: 96, left: 96 };

  const FALLBACK_GAME_FOLDERS = [
    "drive-mad",
    "poly-track",
    "snow-rider",
    "gun-spin",
    "death-run-3d",
    "cookie-clicker",
    "bit-life"
  ];
  const IMAGE_EXTS = ["png", "jpg", "jpeg", "webp", "svg", "gif", "avif"];

  function titleFromFolder(slug) {
    return String(slug || "Game")
      .replace(/[-_]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/\b\w/g, (ch) => ch.toUpperCase())
      .replace(/\b3d\b/gi, "3D");
  }

  function makeGameRecord(slug, iconFile, entryFile, partyGameIds = new Set()) {
    const cleanSlug = String(slug || "").replace(/^games\//i, "").replace(/\/+$/, "").trim();
    const folder = "games/" + cleanSlug;
    const entry = folder + "/" + String(entryFile || "index.html").replace(/^\/+/, "");
    const icon = iconFile ? (folder + "/" + String(iconFile).replace(/^\/+/, "")) : (folder + "/icon.png");
    const partyMode = partyGameIds.has(cleanSlug.toLowerCase());
    return {
      id: cleanSlug,
      slug: cleanSlug,
      name: titleFromFolder(cleanSlug),
      description: "",
      folder,
      entry,
      icon,
      partyMode,
      maxPlayers: partyMode ? 2 : 1,
      players: partyMode ? "2" : "1",
      accent: "#0b57d0"
    };
  }

  let GAMES = FALLBACK_GAME_FOLDERS.map((slug) => makeGameRecord(slug, "", "index.html"));

  function gameById(id) {
    return GAMES.find((game) => game.id === id) || null;
  }

  function gameIconSrc(game) {
    return game && game.icon ? game.icon : "";
  }

  async function scanSingleGameFolder(slug, partyGameIds) {
    const folder = "games/" + slug;
    try {
      const res = await fetch(folder + "/", { cache: "no-cache" });
      if (res.ok) {
        const html = await res.text();
        const names = Array.from(html.matchAll(/href=["']([^"'?#]+)["']/gi))
          .map((m) => {
            try { return decodeURIComponent(m[1]).replace(/\/+$/, "").split("/").pop(); }
            catch (e) { return m[1].replace(/\/+$/, "").split("/").pop(); }
          })
          .filter(Boolean);
        const htmlFile = names.find((n) => /\.html?$/i.test(n) && !/^readme/i.test(n)) || "index.html";
        const imgFile = names.find((n) => new RegExp("\\.(?:" + IMAGE_EXTS.join("|") + ")$", "i").test(n)) || "";
        return makeGameRecord(slug, imgFile, htmlFile, partyGameIds);
      }
    } catch (e) {
      // Fallback when folder listing isn't available
    }
    return makeGameRecord(slug, "", "index.html", partyGameIds);
  }

  async function discoverGameFolders() {
    const slugs = new Map(FALLBACK_GAME_FOLDERS.map((slug) => [slug.toLowerCase(), slug]));
    const partyGameIds = new Set();
    try {
      const manifestUrl = new URL("games/games.json", window.location.href);
      const manifestResponse = await fetch(manifestUrl.href, { cache: "no-cache" });
      if (manifestResponse.ok) {
        const manifest = await manifestResponse.json();
        if (!manifest || !Array.isArray(manifest.games) || !Array.isArray(manifest.partyGames)) {
          throw new Error("games/games.json must define games and partyGames arrays.");
        }

        slugs.clear();
        const addIds = (ids, isPartyGame) => {
          for (const rawId of ids) {
            if (typeof rawId !== "string" || !/^[a-z0-9][a-z0-9_-]*$/i.test(rawId)) {
              console.warn("Ignoring invalid game id in games/games.json:", rawId);
              continue;
            }
            const id = rawId.trim();
            slugs.set(id.toLowerCase(), id);
            if (isPartyGame) partyGameIds.add(id.toLowerCase());
          }
        };
        addIds(manifest.games, false);
        addIds(manifest.partyGames, true);
      } else {
        console.warn("Could not load games/games.json; using the built-in game list.");
      }

      const gamesUrl = new URL("games/", window.location.href);
      const folderResponse = await fetch(gamesUrl.href, { cache: "no-cache" });
      if (folderResponse.ok) {
        const html = await folderResponse.text();
        const hrefs = Array.from(html.matchAll(/href=["']([^"'?#]+)["']/gi));
        for (const match of hrefs) {
          let target;
          try { target = new URL(match[1], gamesUrl); } catch (e) { continue; }
          if (target.origin !== gamesUrl.origin || !target.pathname.startsWith(gamesUrl.pathname)) continue;
          const childDirectory = /^([^/]+)\/$/.exec(target.pathname.slice(gamesUrl.pathname.length));
          if (!childDirectory) continue;

          let candidate;
          try { candidate = decodeURIComponent(childDirectory[1]); } catch (e) { continue; }
          const normalized = candidate.toLowerCase();
          if (!candidate || candidate.includes("\\") || normalized === "shared" || normalized === "games") continue;
          slugs.set(normalized, candidate);
        }
      }
    } catch (e) {
      console.warn("Could not load the game library configuration; using available games.", e);
    }
    return { slugs: Array.from(slugs.values()), partyGameIds };
  }

  async function refreshGameRegistry() {
    try {
      const { slugs, partyGameIds } = await discoverGameFolders();
      const loaded = await Promise.all(slugs.map((slug) => scanSingleGameFolder(slug, partyGameIds)));
      if (loaded.length) {
        GAMES = loaded;
        if (getActiveTab() && getActiveTab().type === "games") renderGamesGrid();
      }
    } catch (error) {
      console.error("Could not refresh the game library.", error);
    }
  }

  /* -------------------------------------------------------------- utilities */

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  function uid() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    return "doc-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function escapeHTML(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[char]));
  }

  function escapeAttr(value) {
    return escapeHTML(value).replace(/`/g, "&#96;");
  }

  function debounce(fn, wait) {
    let timer = null;
    return function (...args) {
      clearTimeout(timer);
      timer = setTimeout(() => fn.apply(this, args), wait);
    };
  }

  function formatRelative(timestamp) {
    if (!timestamp) return "just now";
    const diff = Date.now() - timestamp;
    if (diff < 45 * 1000) return "just now";
    if (diff < 60 * 60 * 1000) {
      const mins = Math.max(1, Math.round(diff / 60000));
      return mins + " min ago";
    }
    if (diff < 24 * 60 * 60 * 1000) {
      const hours = Math.max(1, Math.round(diff / 3600000));
      return hours + (hours === 1 ? " hour ago" : " hours ago");
    }
    if (diff < 7 * 24 * 60 * 60 * 1000) {
      const days = Math.max(1, Math.round(diff / 86400000));
      return days + (days === 1 ? " day ago" : " days ago");
    }
    return new Date(timestamp).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  }

  function formatDateTime(timestamp) {
    return new Date(timestamp).toLocaleString(undefined, {
      month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit"
    });
  }

  function formatVersionTime(timestamp) {
    const date = new Date(timestamp);
    const sameDay = date.toDateString() === new Date().toDateString();
    return (sameDay ? "Today" : date.toLocaleDateString(undefined, { month: "short", day: "numeric" })) +
      " at " + date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  }

  function formatBytes(bytes) {
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(bytes < 10240 ? 1 : 0) + " KB";
    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  }

  function slugifyFilename(value) {
    const clean = String(value || "Untitled document")
      .replace(/[\\/:*?"<>|]+/g, "")
      .replace(/\s+/g, " ")
      .trim();
    return clean || "Untitled document";
  }

  function wordCountForHTML(html) {
    const box = document.createElement("div");
    box.innerHTML = html || "";
    const text = (box.innerText || box.textContent || "").trim();
    return text ? text.split(/\s+/).filter(Boolean).length : 0;
  }

  function countWords() {
    const text = (doc.innerText || doc.textContent || "").trim();
    return text ? text.split(/\s+/).filter(Boolean).length : 0;
  }

  function countCharacters() {
    return (doc.innerText || doc.textContent || "").length;
  }

  function cleanEditorStyle(styleText, tagName) {
    const blocked = new Set([
      "position", "inset", "top", "right", "bottom", "left", "z-index",
      "transform", "translate", "rotate", "scale", "float", "clear", "font"
    ]);
    const keepSizing = ["IMG", "TABLE", "TD", "TH"].includes(tagName);
    return String(styleText || "").split(";").map((declaration) => {
      const split = declaration.indexOf(":");
      if (split === -1) return "";
      const property = declaration.slice(0, split).trim().toLowerCase();
      let value = declaration.slice(split + 1).trim();
      if (!property || !value || blocked.has(property) || property.startsWith("--")) return "";
      if (property.startsWith("margin") && /(^|[\s,])-(\d|\.\d)/.test(value)) return "";
      if ((property === "letter-spacing" || property === "word-spacing" || property === "text-indent") && /^-/.test(value)) return "";
      if (property === "vertical-align" && /^-/.test(value)) return "";
      if (!keepSizing && (property === "height" || property === "min-height" || property === "max-height")) return "";
      if (property === "line-height") {
        if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(value)) return "";
        const numeric = Number(value);
        if (!Number.isFinite(numeric) || numeric <= 0) return "";
        if (numeric < 1) value = "1";
        else if (numeric > 3) value = "3";
      }
      if (property === "font-size") {
        const numeric = parseFloat(value);
        if (!(numeric > 0)) return "";
      }
      return property + ": " + value;
    }).filter(Boolean).join("; ");
  }

  function sanitizeHTML(html) {
    const template = document.createElement("template");
    template.innerHTML = String(html || "");
    template.content.querySelectorAll("script,style,iframe,object,embed,form,input,button,textarea,select,meta,link,base,svg").forEach((el) => {
      if (el.tagName.toLowerCase() === "svg" && el.closest(".page-break")) return;
      el.remove();
    });
    template.content.querySelectorAll("*").forEach((el) => {
      Array.from(el.attributes).forEach((attr) => {
        const name = attr.name.toLowerCase();
        const value = attr.value;
        if (name.startsWith("on") || name === "srcdoc" || name === "formaction" || name === "action") {
          el.removeAttribute(attr.name);
          return;
        }
        if (name.startsWith("data-") && name !== "data-comment-id") {
          el.removeAttribute(attr.name);
          return;
        }
        if (name === "contenteditable" || name === "spellcheck" || name === "draggable" || name === "autofocus") {
          el.removeAttribute(attr.name);
          return;
        }
        if ((name === "href" || name === "src" || name === "xlink:href") && /^\s*(javascript|vbscript|data):/i.test(value)) {
          if (!(name === "src" && /^\s*data:image\//i.test(value))) {
            el.removeAttribute(attr.name);
          }
          return;
        }
        if (name === "src" && /^\s*data:text\/html/i.test(value)) {
          el.removeAttribute(attr.name);
          return;
        }
        if ((name === "srcset" || name === "poster") && /(javascript|vbscript):/i.test(value)) {
          el.removeAttribute(attr.name);
          return;
        }
        if (name === "style") {
          if (/(expression\s*\(|javascript\s*:)/i.test(value)) {
            el.removeAttribute(attr.name);
            return;
          }
          const cleaned = cleanEditorStyle(value, el.tagName);
          if (cleaned) el.setAttribute(attr.name, cleaned);
          else el.removeAttribute(attr.name);
        }
      });
    });
    return template.innerHTML;
  }

  function sanitizePastedHTML(html) {
    const template = document.createElement("template");
    template.innerHTML = sanitizeHTML(html);
    template.content.querySelectorAll(".comment-anchor").forEach((anchor) => {
      const fragment = document.createDocumentFragment();
      while (anchor.firstChild) fragment.appendChild(anchor.firstChild);
      anchor.replaceWith(fragment);
    });
    template.content.querySelectorAll("[data-comment-id]").forEach((el) => el.removeAttribute("data-comment-id"));
    template.content.querySelectorAll("[style]").forEach((el) => {
      const cleaned = cleanEditorStyle(el.getAttribute("style"), el.tagName);
      if (cleaned) el.setAttribute("style", cleaned);
      else el.removeAttribute("style");
    });
    return template.innerHTML;
  }

  function normalizeSettings(raw) {
    const settings = raw && typeof raw === "object" ? raw : {};
    const paper = PAPER_SIZES[settings.paper] ? settings.paper : "letter";
    const orientation = settings.orientation === "landscape" ? "landscape" : "portrait";
    const margins = settings.margins && typeof settings.margins === "object" ? settings.margins : {};
    const background = /^#[0-9a-f]{6}$/i.test(settings.background || "") ? settings.background : "#ffffff";
    return {
      paper,
      orientation,
      margins: {
        top: clamp(Number(margins.top) || DEFAULT_MARGINS.top, 24, 240),
        right: clamp(Number(margins.right) || DEFAULT_MARGINS.right, 24, 240),
        bottom: clamp(Number(margins.bottom) || DEFAULT_MARGINS.bottom, 24, 240),
        left: clamp(Number(margins.left) || DEFAULT_MARGINS.left, 24, 240)
      },
      background
    };
  }

  function getPageDimensions(settings = activeDoc.settings) {
    const base = PAPER_SIZES[settings.paper] || PAPER_SIZES.letter;
    const width = settings.orientation === "landscape" ? base.height : base.width;
    const height = settings.orientation === "landscape" ? base.width : base.height;
    return { width, height, base };
  }

  function normalizeComments(raw) {
    if (!Array.isArray(raw)) return [];
    return raw.filter((comment) => comment && typeof comment === "object" && typeof comment.text === "string").map((comment) => ({
      id: String(comment.id || uid()),
      text: String(comment.text).slice(0, 8000),
      author: String(comment.author || "You").slice(0, 80),
      createdAt: Number(comment.createdAt) || Date.now(),
      resolved: Boolean(comment.resolved)
    }));
  }

  function normalizeTab(raw, index = 0) {
    const tab = raw && typeof raw === "object" ? raw : {};
    return {
      id: String(tab.id || uid()),
      title: String(tab.title || ("Tab " + (index + 1))).slice(0, 300),
      html: sanitizeHTML(String(tab.html || "<p><br></p>")),
      comments: normalizeComments(tab.comments),
      type: String(tab.type || "doc")
    };
  }

  function normalizeTabs(rawTabs, fallbackHTML, fallbackComments) {
    const tabs = Array.isArray(rawTabs) ? rawTabs.filter((tab) => tab && typeof tab === "object").map((tab, index) => normalizeTab(tab, index)) : [];
    if (!tabs.length) {
      tabs.push(normalizeTab({ title: "Tab 1", html: fallbackHTML, comments: fallbackComments }, 0));
    }
    return tabs;
  }

  function normalizeDoc(raw, fallbackTitle = "Untitled document") {
    const now = Date.now();
    raw = raw && typeof raw === "object" ? raw : {};
    const tabs = normalizeTabs(raw.tabs, raw.html, raw.comments);
    const activeTab = tabs.find((tab) => tab.id === raw.activeTabId) || tabs[0];
    return {
      id: String(raw.id || uid()),
      title: String(raw.title || fallbackTitle).slice(0, 300),
      html: activeTab.html,
      starred: Boolean(raw.starred),
      folder: String(raw.folder || "My Drive").slice(0, 80),
      createdAt: Number(raw.createdAt) || now,
      updatedAt: Number(raw.updatedAt) || now,
      settings: normalizeSettings(raw.settings),
      comments: activeTab.comments,
      tabs,
      activeTabId: activeTab.id,
      roomCode: typeof raw.roomCode === "string" ? raw.roomCode : "",
      sharedRole: typeof raw.sharedRole === "string" ? raw.sharedRole : "",
      versions: Array.isArray(raw.versions) ? raw.versions.filter((v) => v && typeof v.html === "string").slice(0, MAX_VERSIONS).map((v) => {
        const versionTabs = Array.isArray(v.tabs) && v.tabs.length ? normalizeTabs(v.tabs, v.html, v.comments) : null;
        const versionTab = versionTabs ? (versionTabs.find((tab) => tab.id === v.activeTabId) || versionTabs[0]) : null;
        return {
          at: Number(v.at) || now,
          title: String(v.title || "").slice(0, 300),
          html: versionTab ? versionTab.html : sanitizeHTML(String(v.html)),
          words: Number(v.words) || wordCountForHTML(v.html),
          comments: versionTab ? versionTab.comments : normalizeComments(v.comments),
          tabs: versionTabs,
          activeTabId: versionTab ? versionTab.id : null
        };
      }) : []
    };
  }

  function makeDoc(title = "Untitled document", html = "<p><br></p>") {
    const now = Date.now();
    const tab = normalizeTab({ title: "Tab 1", html, comments: [] }, 0);
    return normalizeDoc({
      id: uid(),
      title,
      html: tab.html,
      tabs: [tab],
      activeTabId: tab.id,
      createdAt: now,
      updatedAt: now,
      settings: normalizeSettings(null),
      comments: [],
      versions: []
    }, title);
  }

  /* ------------------------------------------------------------------ refs */

  const app = $("#app");
  const doc = $("#doc");
  const page = $("#page");
  const pageScale = $("#pageScale");
  const pageStage = $(".page-stage");
  const pageScroll = $("#pageScroll");
  const canvas = $("#canvas");
  const titleInput = $("#docTitle");
  const saveState = $("#saveState");
  const saveStateIcon = $("#saveStateIcon");
  const saveStateText = $("#saveStateText");
  const starBtn = $("#starBtn");
  const rightPanel = $("#rightPanel");
  const rightPanelTitle = $("#rightPanelTitle");
  const rightPanelBody = $("#rightPanelBody");
  const outlinePanel = $("#outlinePanel");
  const outlineList = $("#outlineList");
  const tabsList = $("#tabsList");
  const popoverLayer = $("#popoverLayer");
  const dialog = $("#appDialog");
  const dialogTitle = $("#dialogTitle");
  const dialogBody = $("#dialogBody");
  const dialogFooter = $("#dialogFooter");
  const toastEl = $("#toast");
  const zoomLabel = $("#zoomLabel");
  const styleLabel = $("#styleLabel");
  const fontLabel = $("#fontLabel");
  const sizeInput = $("#sizeInput");
  const alignIcon = $("#alignIcon");
  const textColorBar = $("#textColorBar");
  const highlightBar = $("#highlightBar");
  const commentDot = $("#commentDot");
  const editingLabel = $("#editingLabel");
  const imageInput = $("#imageInput");
  const documentInput = $("#documentInput");
  const statusRuler = $("#ruler");
  const rulerScale = $("#rulerScale");
  const rulerTicks = $("#rulerTicks");
  const rulerMarginLeft = $("#rulerMarginLeft");
  const rulerMarginRight = $("#rulerMarginRight");
  const firstLineHandle = $("#firstLineHandle");
  const leftMarginHandle = $("#leftMarginHandle");
  const rightMarginHandle = $("#rightMarginHandle");
  const verticalRuler = $("#verticalRuler");
  const verticalRulerTrack = $("#verticalRulerTrack");
  const vRulerMarginTop = $("#vRulerMarginTop");
  const verticalRulerTicks = $("#verticalRulerTicks");
  const gamesView = $("#gamesView");
  const gamesGrid = $("#gamesGrid");
  const gamesRecentSection = $("#gamesRecentSection");
  const gamesRecentGrid = $("#gamesRecentGrid");
  const gamesSearch = $("#gamesSearch");
  const gamesPartyFilter = $("#gamesPartyFilter");
  const gamesEmpty = $("#gamesEmpty");
  const gamePlayer = $("#gamePlayer");
  const gameFrame = $("#gameFrame");
  const gamePlayerTitle = $("#gamePlayerTitle");
  const gameCloseBtn = $("#gameCloseBtn");
  const gameFavoriteBtn = $("#gameFavoriteBtn");
  const gameFullscreenBtn = $("#gameFullscreenBtn");
  const gamePartyBtn = $("#gamePartyBtn");
  const gamePartyBtnText = $("#gamePartyBtnText");
  const gamePartyLive = $("#gamePartyLive");
  const gamePartyLiveText = $("#gamePartyLiveText");
  const gamePartyEndBtn = $("#gamePartyEndBtn");
  const partyBar = $("#partyBar");
  const collabChip = $("#collabChip");
  const collabChipText = $("#collabChipText");
  const collabAvatars = $("#collabAvatars");
  const showOutlineBtn = $("#showOutlineBtn");
  const collapseHeaderBtn = $("#collapseHeaderBtn");
  const collapseHeaderIcon = $("#collapseHeaderIcon");

  /* ----------------------------------------------------------------- state */

  let db = null;
  let ui = {
    zoom: 100,
    zoomMode: "custom",
    showRuler: true,
    printLayout: true,
    outline: true,
    spellcheck: true,
    headerCollapsed: false,
    gameFavorites: [],
    recentGames: []
  };
  let activeDoc = null;
  let editingMode = "editing";
  let savedRange = null;
  let linkBubbleEl = null;
  let linkBubbleAnchor = null;
  let saveTimer = null;
  let saveStateTimer = null;
  let toastTimer = null;
  let activeDialog = null;
  let activePopover = null;
  let activePopoverAnchor = null;
  let pendingCommentRange = null;
  let activeCommentId = null;
  let pendingFontSize = null;
  let pendingFontRange = null;
  let paintMode = false;
  let paintStyle = null;
  let findState = { query: "", caseSensitive: false, ranges: [], index: -1, open: false };
  let suppressSave = false;
  let lastVersionAt = 0;
  let tabMenuTargetId = null;
  let draggingTabId = null;
  let commandState = { active: false, node: null, start: 0, end: 0, typed: "", args: "" };

  /* -------------------------------------------------------------- collab state */

  const collab = window.DocsCollab || null;
  const PARTY_LOBBY_GAME_ID = "party-lobby";
  let sharedDocId = null;
  let collabPushTimer = null;
  let collabApplyTimer = null;
  let applyingRemote = false;
  let lastLocalEditAt = 0;
  let pendingRemoteDoc = null;
  let activePartyGameId = null;
  let partyDialogOpen = false;
  let shareDialogOpen = false;
  let gameFrameReady = false;
  let lastGamePartySent = "";
  let partyPushTimer = null;
  let partyPushPending = null;
  let partyPushInFlight = false;
  let partySyncErrorShown = false;

  function isSharedDoc() {
    return Boolean(collab && collab.session && activeDoc && activeDoc.roomCode);
  }

  function collabRole() {
    return collab && collab.session ? collab.session.role : "";
  }

  function markLocalEdit() {
    lastLocalEditAt = Date.now();
  }

  function updateBrowserTitle(title) {
    if (window.PaperDocsPages && typeof window.PaperDocsPages.applyTabAppearance === "function") {
      window.PaperDocsPages.applyTabAppearance(title);
    } else {
      document.title = String(title || "Untitled document") + " - Docs";
    }
  }

  /* ---------------------------------------------------------------- storage */

  function migrateLegacySample(documentRecord) {
    const wasSample = documentRecord.title === "Welcome to Docs" &&
      String(documentRecord.html || "").indexOf("This is a fully working document editor") !== -1;
    if (!wasSample) return documentRecord;
    const tab = normalizeTab({ title: "Tab 1", html: "<p><br></p>" }, 0);
    documentRecord.title = "Untitled document";
    documentRecord.html = tab.html;
    documentRecord.comments = [];
    documentRecord.tabs = [tab];
    documentRecord.activeTabId = tab.id;
    documentRecord.versions = [];
    return documentRecord;
  }

  function loadDB() {
    let parsed = null;
    try {
      const raw = localStorage.getItem(DB_KEY);
      if (raw) parsed = JSON.parse(raw);
    } catch (error) {
      parsed = null;
    }

    if (!parsed || !parsed.docs || typeof parsed.docs !== "object") {
      const initial = makeDoc("Untitled document", "<p><br></p>");
      db = { version: 1, activeId: initial.id, docs: { [initial.id]: initial } };
      persistDB();
      return;
    }

    const docs = {};
    Object.keys(parsed.docs).forEach((key) => {
      const normalized = migrateLegacySample(normalizeDoc(parsed.docs[key]));
      docs[normalized.id] = normalized;
    });
    if (!Object.keys(docs).length) {
      const initial = makeDoc("Untitled document", "<p><br></p>");
      docs[initial.id] = initial;
      parsed.activeId = initial.id;
    }
    db = { version: 1, activeId: parsed.activeId && docs[parsed.activeId] ? parsed.activeId : Object.keys(docs)[0], docs };
  }

  function loadUI() {
    try {
      const parsed = JSON.parse(localStorage.getItem(UI_KEY) || "null");
      if (parsed && typeof parsed === "object") {
        ui = {
          zoom: clamp(Number(parsed.zoom) || 100, 40, 200),
          zoomMode: parsed.zoomMode === "fit" ? "fit" : "custom",
          showRuler: parsed.showRuler !== false,
          printLayout: parsed.printLayout !== false,
          outline: parsed.outline !== undefined ? Boolean(parsed.outline) : window.innerWidth >= 960,
          spellcheck: parsed.spellcheck !== false,
          headerCollapsed: Boolean(parsed.headerCollapsed),
          gameFavorites: Array.isArray(parsed.gameFavorites) ? parsed.gameFavorites.filter((id) => typeof id === "string") : [],
          recentGames: Array.isArray(parsed.recentGames)
            ? Array.from(new Set(parsed.recentGames.filter((id) => typeof id === "string"))).slice(0, MAX_RECENT_GAMES)
            : []
        };
      }
    } catch (error) {
      // Keep defaults.
    }
    if (!localStorage.getItem(UI_KEY)) {
      ui.zoom = window.innerWidth < 1040 ? 75 : 100;
      ui.zoomMode = window.innerWidth < 1040 ? "fit" : "custom";
      ui.outline = window.innerWidth >= 960;
    }
  }

  function persistDB() {
    if (!db) return;
    try {
      db.activeId = activeDoc ? activeDoc.id : db.activeId;
      localStorage.setItem(DB_KEY, JSON.stringify(db));
      updateStorageUsed();
      return true;
    } catch (error) {
      toast("This document is too large for browser storage. Try removing some images.", "error");
      return false;
    }
  }

  function persistUI() {
    try {
      localStorage.setItem(UI_KEY, JSON.stringify(ui));
    } catch (error) {
      // UI preferences are nonessential.
    }
  }

  function updateStorageUsed() {
    const el = $("#storageUsed");
    if (!el) return;
    try {
      const size = new Blob([localStorage.getItem(DB_KEY) || ""]).size;
      el.textContent = formatBytes(size);
    } catch (error) {
      el.textContent = "—";
    }
  }

  function setSaveState(mode) {
    clearTimeout(saveStateTimer);
    if (mode === "saving") {
      saveState.classList.remove("just-saved");
      saveState.classList.add("saving");
      saveStateIcon.textContent = "cloud_sync";
      saveStateText.textContent = "Saving…";
      return;
    }
    saveState.classList.remove("saving");
    saveState.classList.add("just-saved");
    saveStateIcon.textContent = "cloud_done";
    saveStateText.textContent = "Saved";
    saveStateTimer = setTimeout(() => {
      if (saveStateText.textContent === "Saved") saveStateText.textContent = "All changes saved";
      saveState.classList.remove("just-saved");
    }, 1600);
  }

  function scheduleSave() {
    if (suppressSave || !activeDoc) return;
    setSaveState("saving");
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => saveActive(), 650);
  }

  function getActiveTab(record = activeDoc) {
    if (!record) return null;
    if (!Array.isArray(record.tabs) || !record.tabs.length) {
      record.tabs = [normalizeTab({ title: "Tab 1", html: record.html, comments: record.comments }, 0)];
      record.activeTabId = record.tabs[0].id;
    }
    let tab = record.tabs.find((item) => item.id === record.activeTabId);
    if (!tab) {
      tab = record.tabs[0];
      record.activeTabId = tab.id;
    }
    return tab;
  }

  function currentComments() {
    const tab = getActiveTab();
    return tab ? (tab.comments || []) : [];
  }

  function syncActiveTabFromEditor() {
    if (!activeDoc) return null;
    const tab = getActiveTab();
    if (!tab) return null;
    tab.html = sanitizeHTML(doc.innerHTML || "<p><br></p>");
    tab.comments = tab.comments || [];
    activeDoc.html = tab.html;
    activeDoc.comments = tab.comments;
    return tab;
  }

  function applyActiveTabToEditor() {
    if (!activeDoc) return;
    const tab = getActiveTab();
    activeDoc.html = tab.html;
    activeDoc.comments = tab.comments;
    doc.innerHTML = sanitizeHTML(tab.html || "<p><br></p>");
  }

  function saveActive(options = {}) {
    if (!activeDoc) return false;
    clearTimeout(saveTimer);
    saveTimer = null;

    activeDoc.title = titleInput.value.trim() || "Untitled document";
    syncActiveTabFromEditor();
    activeDoc.updatedAt = Date.now();

    if (activeDoc.versions.length && activeDoc.versions[0].html === activeDoc.html) {
      // No changes since the latest version.
    } else if (options.snapshot || Date.now() - lastVersionAt > VERSION_INTERVAL) {
      createVersion();
    }

    persistDB();
    setSaveState("saved");
    updateBrowserTitle(activeDoc.title);
    updateCommentDot();

    if (!applyingRemote && isSharedDoc() && collabRole() !== "viewer") scheduleCollabPush();
    return true;
  }

  function collabSnapshot() {
    if (!activeDoc) return null;
    return JSON.parse(JSON.stringify({
      id: activeDoc.id,
      title: activeDoc.title,
      html: activeDoc.html,
      tabs: activeDoc.tabs,
      activeTabId: activeDoc.activeTabId,
      settings: activeDoc.settings,
      comments: activeDoc.comments,
      createdAt: activeDoc.createdAt,
      updatedAt: activeDoc.updatedAt,
      roomCode: activeDoc.roomCode || "",
      folder: activeDoc.folder || "My Drive"
    }));
  }

  function scheduleCollabPush() {
    if (!collab || !collab.session || !activeDoc || !activeDoc.roomCode) return;
    if (collabRole() === "viewer") return;
    const docId = activeDoc.id;
    clearTimeout(collabPushTimer);
    collabPushTimer = setTimeout(() => {
      if (!collab.session || !activeDoc || activeDoc.id !== docId) return;
      const snapshot = collabSnapshot();
      if (!snapshot) return;
      collab.pushDoc(snapshot).then(() => {
        if (activeDoc && activeDoc.id === docId) setSaveState("saved");
      }).catch((error) => {
        if (!window.__paperDocsCollabErrorShown) {
          window.__paperDocsCollabErrorShown = true;
          toast("Live sync is reconnecting. Your changes are saved locally.", "error");
          setTimeout(() => { window.__paperDocsCollabErrorShown = false; }, 12000);
        }
        console.warn("Collaboration push failed", error);
      });
    }, 420);
  }

  function createVersion(force = false) {
    if (!activeDoc) return;
    const html = activeDoc.html;
    const latest = activeDoc.versions[0];
    if (!force && latest && latest.html === html) return;
    if (!force && Date.now() - lastVersionAt < VERSION_INTERVAL && latest) return;
    activeDoc.versions.unshift({
      at: Date.now(),
      title: activeDoc.title,
      html,
      words: wordCountForHTML(html),
      comments: JSON.parse(JSON.stringify(activeDoc.comments || [])),
      tabs: JSON.parse(JSON.stringify(activeDoc.tabs || [])),
      activeTabId: activeDoc.activeTabId
    });
    activeDoc.versions = activeDoc.versions.slice(0, MAX_VERSIONS);
    lastVersionAt = Date.now();
    if (rightPanelTitle.textContent === "Version history") renderVersions();
  }

  /* ------------------------------------------------------------ document UI */

  function getActiveDoc() {
    return activeDoc;
  }

  function setActiveDoc(id) {
    if (!db.docs[id]) return;
    db.activeId = id;
    loadDoc(id);
  }

  function loadDoc(id) {
    const next = db.docs[id];
    if (!next) return;
    if (partyPageLockedForCurrentUser() &&
        (!collab.session || next.roomCode !== collab.session.code)) {
      toast("The party owner has locked navigation to their shared page.");
      return;
    }
    suppressSave = true;
    activeDoc = next;
    db.activeId = id;
    pendingCommentRange = null;
    activeCommentId = null;
    paintMode = false;
    pendingFontSize = null;
    pendingFontRange = null;
    lastVersionAt = (next.versions[0] && next.versions[0].at) || 0;

    const tab = getActiveTab(next);
    next.html = tab.html;
    next.comments = tab.comments;

    titleInput.value = next.title || "Untitled document";
    updateTitleWidth();
    updateStarButton();
    doc.innerHTML = sanitizeHTML(tab.html || "<p><br></p>");
    applyPageSettings();
    applyEditingMode("editing", true);
    renderTabs();
    updateOutline();
    renderComments();
    updateToolbarState();
    updateCommentDot();
    updateBrowserTitle(next.title);
    pageScroll.scrollTop = 0;
    saveStateText.textContent = "All changes saved";
    saveStateIcon.textContent = "cloud_done";
    saveState.classList.remove("saving");
    syncAllMenuChecks();
    persistDB();
    suppressSave = false;
    closeRightPanel();
    renderView();
    updateCollabUI();
  }

  function createNewDoc({ title = "Untitled document", html = "<p><br></p>", activate = true } = {}) {
    if (activeDoc && activeDoc.roomCode && collab && collab.session) {
      collab.leaveRoom({ silent: true }).catch(() => {});
      delete activeDoc.roomCode;
      delete activeDoc.sharedRole;
    }
    saveActive();
    const next = makeDoc(title, html);
    db.docs[next.id] = next;
    if (activate) {
      persistDB();
      loadDoc(next.id);
      doc.focus();
      return next;
    }
    persistDB();
    return next;
  }

  function openDocById(id) {
    if (!db.docs[id]) return;
    if (activeDoc && activeDoc.roomCode && activeDoc.id !== id && collab && collab.session) {
      collab.leaveRoom({ silent: true }).catch(() => {});
      delete activeDoc.roomCode;
      delete activeDoc.sharedRole;
    }
    saveActive();
    loadDoc(id);
    closeDialog();
    toast("Opened “" + (db.docs[id].title || "Untitled document") + "”");
  }

  function deleteDocById(id) {
    const target = db.docs[id];
    if (!target) return;
    delete db.docs[id];
    if (id === activeDoc.id) {
      const remaining = Object.values(db.docs);
      if (remaining.length) {
        activeDoc = null;
        db.activeId = remaining[0].id;
        loadDoc(remaining[0].id);
      } else {
        const fresh = makeDoc("Untitled document", "<p><br></p>");
        db.docs[fresh.id] = fresh;
        db.activeId = fresh.id;
        activeDoc = null;
        loadDoc(fresh.id);
      }
    }
    persistDB();
    toast("Moved to trash");
  }

  /* ---------------------------------------------------------- collaboration */

  function normalizeRoomCode(value) {
    return String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10);
  }

  function roomInviteLink(code) {
    return location.href.split("#")[0] + "#join=" + encodeURIComponent(code);
  }

  function initials(name) {
    const clean = String(name || "Guest").trim();
    const parts = clean.split(/\s+/).filter(Boolean);
    if (!parts.length) return "G";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function findDocByRoom(code) {
    const normalized = normalizeRoomCode(code);
    return Object.values(db.docs).find((item) => normalizeRoomCode(item.roomCode) === normalized) || null;
  }

  function applyRoomDocToLocal(room, existing) {
    const shared = room && room.doc && typeof room.doc === "object" ? room.doc : null;
    const target = existing || makeDoc(room.title || "Shared document", "<p><br></p>");
    target.roomCode = room.code;
    target.sharedRole = collabRole() || target.sharedRole || "editor";
    if (shared) {
      target.title = String(shared.title || room.title || target.title || "Shared document").slice(0, 300);
      target.tabs = normalizeTabs(shared.tabs, shared.html, shared.comments);
      const preferred = target.tabs.find((tab) => tab.id === shared.activeTabId) || target.tabs[0];
      target.activeTabId = preferred ? preferred.id : target.activeTabId;
      target.settings = normalizeSettings(shared.settings);
      const active = target.tabs.find((tab) => tab.id === target.activeTabId) || target.tabs[0];
      target.html = active ? active.html : (shared.html || "<p><br></p>");
      target.comments = active ? (active.comments || []) : (shared.comments || []);
      target.createdAt = Number(shared.createdAt) || target.createdAt;
      target.updatedAt = Number(shared.updatedAt) || Date.now();
    } else {
      target.title = room.title || target.title;
    }
    return target;
  }

  function applyRemoteRoom(room) {
    if (!room || !room.doc) return;
    const target = (sharedDocId && db.docs[sharedDocId]) || findDocByRoom(room.code);
    if (!target) return;

    const followHostPage = Boolean(
      room.party &&
      room.party.settings &&
      room.party.settings.pageLock &&
      room.party.hostId !== (collab && collab.clientId)
    );
    if (followHostPage && (!activeDoc || target.id !== activeDoc.id)) {
      db.activeId = target.id;
      loadDoc(target.id);
    }
    const isActive = Boolean(activeDoc && target.id === activeDoc.id);
    const focused = isActive && (document.activeElement === doc || document.activeElement === titleInput);
    if (focused && Date.now() - lastLocalEditAt < 1600) {
      pendingRemoteDoc = room;
      clearTimeout(collabApplyTimer);
      collabApplyTimer = setTimeout(() => {
        if (pendingRemoteDoc) applyRemoteRoom(pendingRemoteDoc);
      }, 1400);
      return;
    }

    const previousTabId = target.activeTabId;
    applyRoomDocToLocal(room, target);
    if (!followHostPage && previousTabId && (target.tabs || []).some((tab) => tab.id === previousTabId)) {
      target.activeTabId = previousTabId;
    }
    if (followHostPage && isActive) activeDoc.activeTabId = target.activeTabId;
    target.sharedRole = collabRole() || target.sharedRole;
    if (!isActive) {
      persistDB();
      updateCollabUI();
      return;
    }

    pendingRemoteDoc = null;
    applyingRemote = true;
    suppressSave = true;
    const keepTab = (target.tabs || []).find((tab) => tab.id === activeDoc.activeTabId);
    if (!keepTab) target.activeTabId = (target.tabs[0] || {}).id || target.activeTabId;

    titleInput.value = target.title || "Untitled document";
    updateTitleWidth();
    applyActiveTabToEditor();
    applyPageSettings();
    applyEditingMode(editingMode, true);
    renderTabs();
    updateOutline();
    updateToolbarState();
    updateCommentDot();
    updateStarButton();
    updateBrowserTitle(target.title);
    persistDB();
    suppressSave = false;
    applyingRemote = false;
    renderView();
    updateCollabUI();
  }

  function updateCollabUI() {
    const session = collab && collab.session ? collab.session : null;
    const room = session && collab.room ? collab.room() : null;
    const shared = Boolean(session && activeDoc && activeDoc.roomCode);

    if (collabChip) {
      collabChip.hidden = !shared;
      if (shared && room) {
        const roleLabel = session.role === "owner" ? "Owner" : session.role === "viewer" ? "Viewer" : "Editor";
        collabChipText.textContent = "Live · " + room.code;
        collabChip.title = roleLabel + " · " + (collab.isRemote ? "Cloud sync" : "Local demo sync");
      }
    }

    const shareBtn = $("#shareBtn");
    if (shareBtn) {
      const icon = shareBtn.querySelector(".share-lock");
      if (icon) icon.textContent = shared ? "group" : "lock";
      const memberCount = room ? collab.activeMembers(room).length : 1;
      shareBtn.setAttribute("data-tooltip", shared ? "Shared with " + Math.max(1, memberCount) + " people" : "Private to only me");
      shareBtn.setAttribute("aria-label", shared ? "Share settings" : "Share document");
    }

    if (collabAvatars) {
      const members = shared && room ? collab.activeMembers(room) : [];
      collabAvatars.hidden = !members.length;
      collabAvatars.innerHTML = "";
      if (members.length) {
        const shown = members.slice(0, 4);
        shown.forEach((member) => {
          const avatar = document.createElement("span");
          avatar.className = "collab-avatar";
          avatar.style.background = member.color || "#0b57d0";
          avatar.textContent = initials(member.name);
          avatar.title = member.name + (member.role === "owner" ? " (owner)" : member.role === "viewer" ? " (viewer)" : "");
          collabAvatars.appendChild(avatar);
        });
        if (members.length > shown.length) {
          const more = document.createElement("span");
          more.className = "collab-avatar more";
          more.textContent = "+" + (members.length - shown.length);
          more.title = members.slice(shown.length).map((member) => member.name).join(", ");
          collabAvatars.appendChild(more);
        }
      }
    }

    updateGamePartyControls();
  }

  function describeCollabError(error, fallback) {
    const raw = String(error && error.message || "");
    if (/permission denied|42501|\b401\b/i.test(raw)) {
      return "Supabase blocked the room. Run supabase.sql in your Supabase SQL editor so the API has table grants.";
    }
    return raw || fallback;
  }

  async function createSharedRoom(defaultRole = "editor") {
    if (!collab) throw new Error("Sharing is unavailable in this browser.");
    saveActive();
    if (activeDoc.roomCode) {
      updateCollabUI();
      return collab.room();
    }
    const result = await collab.createRoom({
      doc: collabSnapshot(),
      title: activeDoc.title,
      defaultRole
    });
    activeDoc.roomCode = result.code;
    activeDoc.sharedRole = result.role;
    sharedDocId = activeDoc.id;
    persistDB();
    updateCollabUI();
    toast("Shared room created · " + result.code);
    return result.room;
  }

  async function joinSharedRoom(codeValue, { quiet = false } = {}) {
    if (!collab) throw new Error("Sharing is unavailable in this browser.");
    const code = normalizeRoomCode(codeValue);
    if (!code) throw new Error("Enter a room code to join.");
    saveActive();
    const result = await collab.joinRoom(code);
    const existing = findDocByRoom(result.code);
    const target = applyRoomDocToLocal(result.room, existing);
    target.sharedRole = result.role;
    if (!existing) {
      target.id = uid();
      db.docs[target.id] = target;
    } else {
      db.docs[existing.id] = target;
    }
    sharedDocId = target.id;
    db.activeId = target.id;
    persistDB();
    loadDoc(target.id);
    if (!quiet) toast("Joined shared document · " + result.code);
    return target;
  }

  async function leaveSharedRoom({ quiet = false } = {}) {
    if (!collab || !collab.session) return;
    const code = collab.session.code;
    const docRecord = activeDoc;
    closeGamePlayer();
    await collab.leaveRoom().catch(() => {});
    if (docRecord) {
      delete docRecord.roomCode;
      delete docRecord.sharedRole;
    }
    sharedDocId = null;
    pendingRemoteDoc = null;
    persistDB();
    updateCollabUI();
    if (!quiet) toast("Left shared document " + code);
  }

  function flushPendingRemoteDoc() {
    if (pendingRemoteDoc) {
      const room = pendingRemoteDoc;
      pendingRemoteDoc = null;
      applyRemoteRoom(room);
    }
  }

  function detachFromRoom(reason) {
    const docRecord = activeDoc;
    if (docRecord) {
      delete docRecord.roomCode;
      delete docRecord.sharedRole;
    }
    sharedDocId = null;
    pendingRemoteDoc = null;
    closeGamePlayer();
    if (partyDialogOpen) closeDialog();
    persistDB();
    updateCollabUI();
    if (reason) toast(reason, "error");
  }

  function applyAuthIdentity(user) {
    if (!collab) return;
    if (!user) {
      collab.updateProfile("", "");
      return;
    }
    const meta = user.user_metadata && typeof user.user_metadata === "object" ? user.user_metadata : {};
    const name = String(meta.username || meta.full_name || meta.name || "").trim().slice(0, 60);
    if (name) collab.updateProfile(name, user.id);
  }

  function bindCollabEvents() {
    if (!collab) return;
    window.addEventListener("paperdocs:auth", (event) => {
      applyAuthIdentity(event.detail && event.detail.user);
    });
    if (window.PaperDocsAuth && window.PaperDocsAuth.user) applyAuthIdentity(window.PaperDocsAuth.user);
    collab.on((event) => {
      switch (event.type) {
        case "sync":
          if (event.room && activeDoc && activeDoc.roomCode === event.room.code) {
            activeDoc.sharedRole = event.role;
            if (event.room.doc) applyRemoteRoom(event.room);
          }
          updateCollabUI();
          break;
        case "doc":
          applyRemoteRoom(event.room);
          updateCollabUI();
          break;
        case "members":
          updateCollabUI();
          if (shareDialogOpen) refreshShareDialog();
          if (partyDialogOpen) refreshPartyDialog();
          break;
        case "party":
          updateCollabUI();
          handlePartyUpdate(event.room, event.party);
          break;
        case "role":
          if (activeDoc) activeDoc.sharedRole = event.role;
          applyEditingMode(event.role === "viewer" ? "viewing" : "editing", true);
          updateCollabUI();
          if (shareDialogOpen) refreshShareDialog();
          if (partyDialogOpen) refreshPartyDialog();
          toast("Your access is now " + event.role);
          break;
        case "kicked":
          detachFromRoom("You were removed from the shared document.");
          break;
        case "closed":
          detachFromRoom("The shared room was closed.");
          break;
        case "session-end":
          updateCollabUI();
          break;
        case "offline":
          if (!window.__paperDocsOfflineShown) {
            window.__paperDocsOfflineShown = true;
            toast("Live sync is offline. Changes are still saved locally.", "error");
            setTimeout(() => { window.__paperDocsOfflineShown = false; }, 15000);
          }
          break;
        default:
          break;
      }
    });
  }

  async function resumeCollabRoom() {
    if (!collab || !activeDoc || !activeDoc.roomCode) return;
    try {
      const result = await collab.resumeRoom(activeDoc.roomCode);
      sharedDocId = activeDoc.id;
      activeDoc.sharedRole = result.role;
      if (result.room && result.room.doc) applyRemoteRoom(result.room);
      updateCollabUI();
    } catch (error) {
      delete activeDoc.roomCode;
      delete activeDoc.sharedRole;
      sharedDocId = null;
      persistDB();
      updateCollabUI();
    }
  }

  function applyPageSettings() {
    if (!activeDoc) return;
    const settings = activeDoc.settings;
    const dims = getPageDimensions(settings);
    const margins = settings.margins;
    page.style.width = dims.width + "px";
    page.style.minHeight = dims.height + "px";
    doc.style.minHeight = dims.height + "px";
    $$(".app-hub-view").forEach((view) => {
      view.style.minHeight = dims.height + "px";
    });
    page.style.background = settings.background || "#ffffff";
    page.style.setProperty("--margin-top", margins.top + "px");
    page.style.setProperty("--margin-right", margins.right + "px");
    page.style.setProperty("--margin-bottom", margins.bottom + "px");
    page.style.setProperty("--margin-left", margins.left + "px");
    doc.style.paddingTop = margins.top + "px";
    doc.style.paddingRight = margins.right + "px";
    doc.style.paddingBottom = margins.bottom + "px";
    doc.style.paddingLeft = margins.left + "px";
    rulerScale.style.width = dims.width + "px";
    buildRulerTicks(dims.width, margins.left);
    positionRulerHandles();
    updateRulerWidth();
    updateVerticalRuler();
    updatePrintPageRule(dims, margins);
  }

  function updateRulerWidth() {
    if (!activeDoc) return;
    const dims = getPageDimensions(activeDoc.settings);
    const scale = (Number(ui.zoom) || 100) / 100;
    statusRuler.style.width = (dims.width * scale) + "px";
    positionRulerHandles();
    updateVerticalRuler();
  }

  function updateVerticalRuler() {
    if (!activeDoc || !verticalRulerTrack || !verticalRulerTicks) return;
    const dims = getPageDimensions(activeDoc.settings);
    const margins = activeDoc.settings.margins;
    const scale = (Number(ui.zoom) || 100) / 100;
    const pageH = Math.max(dims.height, page.offsetHeight || dims.height);
    const topOffset = 16 + 22 - (pageScroll ? pageScroll.scrollTop : 0);
    verticalRulerTrack.style.height = (pageH * scale) + "px";
    verticalRulerTrack.style.transform = "translateY(" + Math.round(topOffset) + "px)";
    if (vRulerMarginTop) vRulerMarginTop.style.height = (margins.top * scale) + "px";

    const stepPx = 24 * scale;
    const totalTicks = Math.floor(pageH / 24);
    let html = "";
    for (let i = 0; i <= totalTicks; i++) {
      const y = i * stepPx;
      const distFromMargin = (i * 24) - margins.top;
      const isMajor = Math.abs(distFromMargin % 96) < 12;
      html += '<span class="v-ruler-tick' + (isMajor ? " major" : "") + '" style="top:' + y.toFixed(1) + 'px"></span>';
      if (isMajor) {
        const inch = Math.round(Math.abs(distFromMargin) / 96);
        if (inch > 0) {
          html += '<span class="v-ruler-number" style="top:' + y.toFixed(1) + 'px">' + inch + "</span>";
        }
      }
    }
    verticalRulerTicks.innerHTML = html;
  }

  function updatePrintPageRule(dims, margins) {
    let style = $("#printPageRule");
    if (!style) {
      style = document.createElement("style");
      style.id = "printPageRule";
      document.head.appendChild(style);
    }
    const size = (dims.width / 96) + "in " + (dims.height / 96) + "in";
    const mt = (margins.top / 96) + "in";
    const mr = (margins.right / 96) + "in";
    const mb = (margins.bottom / 96) + "in";
    const ml = (margins.left / 96) + "in";
    style.textContent = "@page{size:" + size + ";margin:0}@media print{#doc{padding:" + mt + " " + mr + " " + mb + " " + ml + " !important}}";
  }

  function updateTitleWidth() {
    const value = titleInput.value || titleInput.placeholder || "Untitled document";
    const width = clamp(48 + value.length * 9.5, 148, Math.min(620, window.innerWidth * 0.54));
    titleInput.style.width = width + "px";
  }

  function updateStarButton() {
    const starred = Boolean(activeDoc && activeDoc.starred);
    starBtn.classList.toggle("is-starred", starred);
    starBtn.setAttribute("aria-label", starred ? "Remove star" : "Star document");
    const icon = starBtn.querySelector(".mi");
    if (icon) icon.textContent = starred ? "star" : "star_border";
  }

  function applyZoom(value) {
    if (value === "fit") {
      ui.zoomMode = "fit";
      const dims = getPageDimensions(activeDoc.settings);
      const available = Math.max(280, canvas.clientWidth - 106);
      ui.zoom = clamp((available / dims.width) * 100, 40, 100);
    } else {
      ui.zoomMode = "custom";
      ui.zoom = clamp(Number(value) || 100, 40, 200);
    }
    pageScale.style.zoom = ui.zoom / 100;
    rulerScale.style.zoom = ui.zoom / 100;
    zoomLabel.textContent = Math.round(ui.zoom) + "%";
    updateRulerWidth();
    syncZoomChecks();
    persistUI();
  }

  function applyUI() {
    app.classList.toggle("hide-print-layout", !ui.printLayout);
    app.classList.toggle("hide-ruler", !ui.showRuler);
    app.classList.toggle("header-collapsed", Boolean(ui.headerCollapsed));
    if (collapseHeaderIcon) collapseHeaderIcon.textContent = ui.headerCollapsed ? "keyboard_arrow_down" : "keyboard_arrow_up";
    if (collapseHeaderBtn) {
      collapseHeaderBtn.setAttribute("aria-pressed", ui.headerCollapsed ? "true" : "false");
      collapseHeaderBtn.setAttribute("data-tooltip", ui.headerCollapsed ? "Show the menus (Ctrl+Shift+F)" : "Hide the menus (Ctrl+Shift+F)");
    }
    $("#rulerDock").hidden = !ui.showRuler;
    outlinePanel.hidden = !ui.outline;
    if (showOutlineBtn) showOutlineBtn.hidden = ui.outline;
    if (ui.outline) renderTabs();
    doc.spellcheck = ui.spellcheck;
    const spellBtn = $("#spellcheckBtn");
    if (spellBtn) spellBtn.setAttribute("aria-pressed", ui.spellcheck ? "true" : "false");
    applyZoom(ui.zoomMode === "fit" ? "fit" : ui.zoom);
    syncAllMenuChecks();
    updateStorageUsed();
    updateCommentDot();
  }

  function syncZoomChecks() {
    $$('.option-item[data-zoom]').forEach((item) => {
      const value = item.dataset.zoom;
      const selected = value === "fit" ? ui.zoomMode === "fit" : ui.zoomMode === "custom" && Number(value) === Math.round(ui.zoom);
      item.classList.toggle("selected", selected);
    });
  }

  function syncAllMenuChecks() {
    syncZoomChecks();
    const flagMap = {
      "toggle-print-layout": ui.printLayout,
      "toggle-ruler": ui.showRuler,
      "toggle-outline": ui.outline,
      "toggle-spellcheck": ui.spellcheck,
      "toggle-header-collapse": Boolean(ui.headerCollapsed)
    };
    Object.keys(flagMap).forEach((action) => {
      const item = $('[data-action="' + action + '"]');
      if (item) item.classList.toggle("checked", flagMap[action]);
    });
    const commentsActive = !rightPanel.hidden && rightPanelTitle.textContent === "Comments";
    const commentsBtn = $("#commentsBtn");
    if (commentsBtn) commentsBtn.classList.toggle("is-active", commentsActive);
    $$(".companion-btn[data-companion]").forEach((btn) => {
      const mode = btn.dataset.companion;
      const titleMap = { calendar: "Calendar", keep: "Keep notes", tasks: "Tasks", contacts: "Contacts", maps: "Maps" };
      btn.classList.toggle("is-active", !rightPanel.hidden && rightPanelTitle.textContent === titleMap[mode]);
    });
  }

  function applyEditingMode(mode, quiet = false) {
    const viewerOnly = Boolean(collab && collab.session && collab.session.role === "viewer");
    if (viewerOnly) mode = "viewing";
    editingMode = mode === "viewing" ? "viewing" : "editing";
    const editable = editingMode === "editing";
    doc.contentEditable = editable ? "true" : "false";
    titleInput.readOnly = !editable;
    titleInput.classList.toggle("read-only", !editable);
    app.classList.toggle("editing-viewing", !editable);
    editingLabel.textContent = editable ? "Editing" : "Viewing";
    $$('.option-item[data-editing]').forEach((item) => {
      item.classList.toggle("selected", item.dataset.editing === editingMode);
      if (viewerOnly && item.dataset.editing === "editing") {
        item.classList.add("disabled");
        item.setAttribute("aria-disabled", "true");
      } else {
        item.classList.remove("disabled");
        item.removeAttribute("aria-disabled");
      }
    });
    if (!quiet && !editable) {
      if (window.getSelection()) window.getSelection().removeAllRanges();
      toast(viewerOnly ? "You have view-only access to this document." : "Viewing mode. Choose Editing to make changes.");
    }
  }

  function canEdit() {
    if (collab && collab.session && collab.session.role === "viewer") {
      toast("You have view-only access to this document.");
      return false;
    }
    if (editingMode !== "editing") {
      toast("Switch to Editing mode to make changes.");
      return false;
    }
    return true;
  }

  /* ------------------------------------------------------------- selection */

  function selectionInsideDoc() {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return false;
    const node = sel.anchorNode;
    return Boolean(node && (node === doc || doc.contains(node)));
  }

  function rememberSelection() {
    if (!selectionInsideDoc()) return;
    const sel = window.getSelection();
    savedRange = sel.getRangeAt(0).cloneRange();
  }

  function restoreSelection() {
    if (!savedRange || !document.contains(savedRange.commonAncestorContainer)) return false;
    if (!doc.contains(savedRange.commonAncestorContainer)) return false;
    doc.focus({ preventScroll: true });
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(savedRange);
    return true;
  }

  function getCaretElement() {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return null;
    let node = sel.anchorNode;
    if (!node) return null;
    if (node.nodeType === Node.TEXT_NODE) node = node.parentElement;
    if (!node || !doc.contains(node)) return null;
    return node;
  }

  function getCaretBlock() {
    const el = getCaretElement();
    if (!el) return doc.firstElementChild || doc;
    const block = el.closest("p,h1,h2,h3,h4,h5,h6,li,blockquote");
    if (block && block !== doc && doc.contains(block)) return block;
    const direct = el.closest("#doc > *");
    return direct || doc.firstElementChild || doc;
  }

  function getSelectedBlocks() {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || !selectionInsideDoc()) {
      const block = getCaretBlock();
      return block && block !== doc ? [block] : [];
    }
    const range = sel.getRangeAt(0);
    if (range.collapsed) {
      const block = getCaretBlock();
      return block && block !== doc ? [block] : [];
    }
    const found = new Set();
    const walker = document.createTreeWalker(doc, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue) return NodeFilter.FILTER_REJECT;
        if (!range.intersectsNode(node)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    let node = walker.nextNode();
    while (node) {
      const block = node.parentElement && node.parentElement.closest("p,h1,h2,h3,h4,h5,h6,li,blockquote,div");
      if (block && block !== doc && doc.contains(block)) found.add(block);
      node = walker.nextNode();
    }
    if (!found.size) {
      const block = getCaretBlock();
      if (block && block !== doc) found.add(block);
    }
    return Array.from(found);
  }

  function getCaretList() {
    const block = getCaretBlock();
    return block && block.closest ? block.closest("ul,ol") : null;
  }

  function queryState(command) {
    try {
      return document.queryCommandState(command);
    } catch (error) {
      return false;
    }
  }

  function currentFontName() {
    const el = getCaretElement();
    if (!el) return "Arial";
    const family = getComputedStyle(el).fontFamily || "Arial";
    const first = family.split(",")[0].replace(/["']/g, "").trim();
    const match = FONTS.find((font) => font.toLowerCase() === first.toLowerCase());
    return match || "Arial";
  }

  function currentFontSize() {
    const el = getCaretElement();
    if (!el) return 11;
    const sel = window.getSelection();
    if (pendingFontSize && isPendingFontCaret(sel)) {
      return pendingFontSize;
    }
    const px = parseFloat(getComputedStyle(el).fontSize);
    if (!px) return 11;
    return Math.round(px * 0.75 * 10) / 10;
  }

  function isPendingFontCaret(sel) {
    if (!sel || !sel.isCollapsed) return false;
    if (pendingFontRange &&
        sel.anchorNode === pendingFontRange.startContainer &&
        sel.anchorOffset === pendingFontRange.startOffset) return true;
    const el = getCaretElement();
    return Boolean(el && el.closest('font[size="7"]'));
  }

  function updateToolbarState() {
    if (!selectionInsideDoc()) return;

    ["bold", "italic", "underline", "strikeThrough", "superscript", "subscript",
      "justifyLeft", "justifyCenter", "justifyRight", "justifyFull",
      "insertUnorderedList", "insertOrderedList"].forEach((command) => {
      const active = queryState(command);
      $$('[data-command="' + command + '"]').forEach((button) => {
        button.setAttribute("aria-pressed", active ? "true" : "false");
      });
    });

    const block = getCaretBlock();
    let textStyle = "normal";
    if (block && block.classList) {
      if (block.classList.contains("doc-title")) textStyle = "title";
      else if (block.classList.contains("doc-subtitle")) textStyle = "subtitle";
      else if (/^H[1-4]$/.test(block.tagName)) textStyle = block.tagName.toLowerCase();
    }
    const styleNames = { normal: "Normal text", title: "Title", subtitle: "Subtitle", h1: "Heading 1", h2: "Heading 2", h3: "Heading 3", h4: "Heading 4" };
    styleLabel.textContent = styleNames[textStyle] || "Normal text";
    $$('.option-item[data-style]').forEach((item) => item.classList.toggle("selected", item.dataset.style === textStyle));

    const font = currentFontName();
    fontLabel.textContent = font;
    $$('.font-option[data-font]').forEach((item) => item.classList.toggle("selected", item.dataset.font === font));

    const size = Math.round(currentFontSize());
    if (sizeInput && document.activeElement !== sizeInput) {
      sizeInput.value = String(size);
    }
    $$('.size-option[data-size]').forEach((item) => item.classList.toggle("selected", Number(item.dataset.size) === size));

    if (alignIcon) {
      let alignName = "format_align_left";
      if (queryState("justifyCenter")) alignName = "format_align_center";
      else if (queryState("justifyRight")) alignName = "format_align_right";
      else if (queryState("justifyFull")) alignName = "format_align_justify";
      alignIcon.textContent = alignName;
    }

    const el = getCaretElement();
    if (el) {
      const computed = getComputedStyle(el);
      if (computed.color) textColorBar.style.background = computed.color;
      if (computed.backgroundColor && computed.backgroundColor !== "rgba(0, 0, 0, 0)") {
        highlightBar.style.background = computed.backgroundColor;
      }
    }

    const checklistButton = $('[data-action="toggle-checklist"]');
    const inChecklist = Boolean(block && block.closest && block.closest(".checklist"));
    if (checklistButton) checklistButton.classList.toggle("is-active", inChecklist);

    const paintButton = $("#paintFormatBtn");
    if (paintButton) paintButton.setAttribute("aria-pressed", paintMode ? "true" : "false");
  }

  function afterEdit() {
    updateToolbarState();
    updateOutline();
    updateCommentDot();
    scheduleSave();
  }

  function wrapSelectionWithStyle(styles = {}, className = "", dataset = null) {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || sel.isCollapsed) return false;
    const range = sel.getRangeAt(0);
    if (!doc.contains(range.commonAncestorContainer)) return false;

    const items = [];
    const walker = document.createTreeWalker(doc, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue) return NodeFilter.FILTER_REJECT;
        if (!range.intersectsNode(node)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    let node = walker.nextNode();
    while (node) {
      let start = node === range.startContainer ? range.startOffset : 0;
      let end = node === range.endContainer ? range.endOffset : node.nodeValue.length;
      if (start < end) items.push({ node, start, end });
      node = walker.nextNode();
    }
    if (!items.length) return false;

    let firstSpan = null;
    let lastSpan = null;
    items.forEach((item) => {
      let target = item.node;
      if (item.end < target.nodeValue.length) target.splitText(item.end);
      if (item.start > 0) target = target.splitText(item.start);
      const span = document.createElement("span");
      Object.keys(styles).forEach((key) => {
        span.style[key] = styles[key];
      });
      if (className) span.className = className;
      if (dataset) Object.keys(dataset).forEach((key) => span.dataset[key] = dataset[key]);
      target.parentNode.insertBefore(span, target);
      span.appendChild(target);
      if (!firstSpan) firstSpan = span;
      lastSpan = span;
    });

    if (firstSpan && lastSpan) {
      const newRange = document.createRange();
      newRange.setStart(firstSpan.firstChild || firstSpan, 0);
      const lastChild = lastSpan.lastChild || lastSpan;
      newRange.setEnd(lastChild, lastChild.nodeType === Node.TEXT_NODE ? lastChild.nodeValue.length : lastChild.childNodes.length);
      sel.removeAllRanges();
      sel.addRange(newRange);
      savedRange = newRange.cloneRange();
    }
    return true;
  }

  function convertPendingFontTags() {
    if (!pendingFontSize) return;
    const el = getCaretElement();
    const font = el && el.closest('font[size="7"]');
    if (!font) return;
    const sel = window.getSelection();
    const caretInFont = Boolean(sel && sel.isCollapsed && font.contains(sel.anchorNode));
    const span = document.createElement("span");
    span.style.fontSize = pendingFontSize + "pt";
    while (font.firstChild) span.appendChild(font.firstChild);
    font.replaceWith(span);
    if (caretInFont) {
      const range = document.createRange();
      range.selectNodeContents(span);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
      savedRange = range.cloneRange();
    }
    pendingFontSize = null;
    pendingFontRange = null;
  }

  function runCommand(command, value = null) {
    if (!canEdit()) return;
    if (!restoreSelection() && !selectionInsideDoc()) doc.focus();

    try {
      document.execCommand("styleWithCSS", false, true);
      if (command === "removeFormat") {
        clearFormatting();
        return;
      }
      document.execCommand(command, false, value);
      if (command === "insertUnorderedList" || command === "insertOrderedList") {
        const list = getCaretList();
        if (list) list.classList.remove("checklist");
      }
      afterEdit();
    } catch (error) {
      toast("That formatting command could not be applied.", "error");
    }
    closePopover();
  }

  function applyFontFamily(font) {
    if (!canEdit()) return;
    if (!restoreSelection()) return;
    try {
      document.execCommand("styleWithCSS", false, true);
      document.execCommand("fontName", false, font);
      afterEdit();
    } catch (error) {
      toast("Could not change the font.", "error");
    }
    closePopover();
  }

  function applyFontSize(size) {
    if (!canEdit()) return;
    const fontSize = Number(size);
    if (!Number.isInteger(fontSize) || fontSize < 1 || fontSize > 96) {
      toast("Choose a whole-number font size from 1 to 96.", "error");
      return;
    }
    if (!restoreSelection()) return;
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return;
    if (sel.isCollapsed) {
      try {
        document.execCommand("styleWithCSS", false, false);
        document.execCommand("fontSize", false, "7");
        pendingFontSize = fontSize;
        pendingFontRange = sel.getRangeAt(0).cloneRange();
        updateToolbarState();
        scheduleSave();
      } catch (error) {
        toast("Could not change the font size.", "error");
      }
    } else {
      const applied = wrapSelectionWithStyle({ fontSize: fontSize + "pt" });
      if (applied) {
        pendingFontSize = null;
        pendingFontRange = null;
        afterEdit();
      }
    }
    closePopover();
  }

  function applyTextStyle(style) {
    if (!canEdit()) return;
    if (!restoreSelection()) return;
    const map = { normal: "p", title: "p", subtitle: "p", h1: "h1", h2: "h2", h3: "h3", h4: "h4" };
    const tag = map[style] || "p";
    try {
      document.execCommand("styleWithCSS", false, false);
      document.execCommand("formatBlock", false, tag);
      const blocks = getSelectedBlocks();
      blocks.forEach((block) => {
        block.classList.remove("doc-title", "doc-subtitle");
        if (style === "title") block.classList.add("doc-title");
        if (style === "subtitle") block.classList.add("doc-subtitle");
      });
      afterEdit();
    } catch (error) {
      toast("Could not apply that text style.", "error");
    }
    closePopover();
  }

  function applyLineSpacing(value) {
    if (!canEdit()) return;
    const blocks = getSelectedBlocks();
    blocks.forEach((block) => {
      block.style.lineHeight = String(value);
    });
    afterEdit();
    closePopover();
  }

  function adjustParagraphSpacing(type) {
    if (!canEdit()) return;
    const blocks = getSelectedBlocks();
    blocks.forEach((block) => {
      if (type === "remove") {
        block.style.marginTop = "";
        block.style.marginBottom = "";
      } else if (type === "before") {
        const current = parseFloat(getComputedStyle(block).marginTop) || 0;
        block.style.marginTop = (current + 8) + "px";
      } else if (type === "after") {
        const current = parseFloat(getComputedStyle(block).marginBottom) || 0;
        block.style.marginBottom = (current + 8) + "px";
      }
    });
    afterEdit();
    closePopover();
  }

  function toggleChecklist() {
    if (!canEdit()) return;
    if (!restoreSelection()) return;
    const list = getCaretList();
    if (list && list.classList.contains("checklist")) {
      list.classList.remove("checklist");
      $$("li.checked", list).forEach((item) => item.classList.remove("checked"));
    } else if (list) {
      list.classList.add("checklist");
    } else {
      document.execCommand("insertUnorderedList", false, null);
      const created = getCaretList();
      if (created) created.classList.add("checklist");
    }
    afterEdit();
    closePopover();
  }

  function clearFormatting() {
    if (!canEdit()) return;
    if (!restoreSelection()) return;
    try {
      document.execCommand("removeFormat", false, null);
      document.execCommand("unlink", false, null);
      const blocks = getSelectedBlocks();
      blocks.forEach((block) => {
        block.removeAttribute("style");
        block.classList.remove("doc-title", "doc-subtitle");
      });
      afterEdit();
    } catch (error) {
      toast("Could not clear formatting.", "error");
    }
    closePopover();
  }

  function applyTextColor(mode, color) {
    if (!canEdit()) return;
    if (!restoreSelection()) return;
    try {
      document.execCommand("styleWithCSS", false, true);
      if (mode === "hiliteColor") {
        if (!document.execCommand("hiliteColor", false, color)) {
          document.execCommand("backColor", false, color);
        }
      } else {
        document.execCommand("foreColor", false, color);
      }
      if (color === "transparent") {
        const blocks = getSelectedBlocks();
        blocks.forEach((block) => block.style.backgroundColor = "");
      }
      const bar = mode === "hiliteColor" ? highlightBar : textColorBar;
      bar.style.background = color === "transparent" ? "#fbbc04" : color;
      afterEdit();
    } catch (error) {
      toast("Could not apply that color.", "error");
    }
    closePopover();
  }

  function insertHTML(html) {
    if (!canEdit()) return;
    if (!restoreSelection() && !selectionInsideDoc()) doc.focus();
    try {
      document.execCommand("insertHTML", false, html);
      afterEdit();
    } catch (error) {
      toast("Could not insert that content.", "error");
    }
  }

  /* --------------------------------------------------------------- menus UI */

  function buildFontList(filter = "") {
    const holder = $("#fontList");
    if (!holder) return;
    const selected = currentFontName();
    const needle = filter.trim().toLowerCase();
    const fonts = FONTS.filter((font) => !needle || font.toLowerCase().includes(needle));
    holder.innerHTML = fonts.map((font) => (
      '<button class="font-option' + (font === selected ? " selected" : "") + '" type="button" data-font="' +
      escapeAttr(font) + '" style="font-family:\'' + escapeAttr(font) + '\',sans-serif" role="menuitem">' +
      "<span>" + escapeHTML(font) + '</span><span class="mi">check</span></button>'
    )).join("") || '<div class="outline-empty">No matching fonts.</div>';
  }

  function buildSizeList() {
    const holder = $("#sizeList");
    if (!holder) return;
    const selected = Math.round(currentFontSize());
    holder.innerHTML = FONT_SIZES.map((size) => (
      '<button class="size-option' + (size === selected ? " selected" : "") + '" type="button" data-size="' +
      size + '">' + size + "</button>"
    )).join("");
  }

  function buildPalettes() {
    const textPalette = $("#textColorPalette");
    const highlightPalette = $("#highlightPalette");
    const markup = PALETTE.map((color) => (
      '<button class="color-swatch" type="button" data-color="' + color + '" style="--swatch:' + color +
      '" aria-label="' + color + '" title="' + color + '"></button>'
    )).join("");
    if (textPalette) textPalette.innerHTML = markup;
    if (highlightPalette) highlightPalette.innerHTML = markup;
  }

  function buildRulerTicks(width, leftMargin = 96) {
    if (!rulerTicks) return;
    const stepPx = 12; // 1/8 inch = 12px at 96dpi
    const startStep = Math.ceil(-leftMargin / stepPx);
    const endStep = Math.floor((width - leftMargin) / stepPx);
    let html = "";
    for (let i = startStep; i <= endStep; i++) {
      const left = leftMargin + i * stepPx;
      if (left < 0 || left > width) continue;
      const major = i % 8 === 0;
      const half = !major && i % 4 === 0;
      html += '<span class="ruler-tick' + (major ? " major" : "") + '" style="left:' + left + 'px' + (half ? ';height:6px' : '') + '"></span>';
      if (major && i !== 0) {
        const num = Math.abs(i / 8);
        html += '<span class="ruler-number" style="left:' + left + 'px">' + num + "</span>";
      }
    }
    rulerTicks.innerHTML = html;
  }

  function positionRulerHandles() {
    if (!activeDoc) return;
    const dims = getPageDimensions(activeDoc.settings);
    const margins = activeDoc.settings.margins;
    if (rulerMarginLeft) rulerMarginLeft.style.width = margins.left + "px";
    if (rulerMarginRight) rulerMarginRight.style.width = margins.right + "px";
    if (firstLineHandle) firstLineHandle.style.left = (margins.left - 6) + "px";
    leftMarginHandle.style.left = (margins.left - 7) + "px";
    rightMarginHandle.style.left = (dims.width - margins.right - 7) + "px";
  }

  let outlineHeadings = [];

  function updateOutline() {
    outlineHeadings = $$("h1,h2,h3,h4", doc).filter((heading) => !heading.classList.contains("doc-title"));
    if (!outlineHeadings.length) {
      outlineList.innerHTML = '<div class="outline-empty">Headings you add to the document will appear here.</div>';
      return;
    }
    outlineList.innerHTML = outlineHeadings.map((heading, index) => {
      const level = Number(heading.tagName.slice(1));
      const text = (heading.innerText || heading.textContent || "").trim() || "Untitled heading";
      return '<button class="outline-item level-' + level + '" type="button" data-outline-index="' + index +
        '" title="' + escapeAttr(text) + '">' + escapeHTML(text) + "</button>";
    }).join("");
  }

  function scrollToOutline(index) {
    const heading = outlineHeadings[index];
    if (!heading) return;
    const scrollRect = pageScroll.getBoundingClientRect();
    const rect = heading.getBoundingClientRect();
    const top = pageScroll.scrollTop + rect.top - scrollRect.top - 38;
    pageScroll.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  }

  /* ------------------------------------------------------------------- tabs */

  function renderTabs() {
    if (!activeDoc || !tabsList) return;
    const tabs = Array.isArray(activeDoc.tabs) ? activeDoc.tabs : [];
    tabsList.innerHTML = tabs.map((tab, index) => {
      const active = tab.id === activeDoc.activeTabId;
      const name = tab.type === "games" ? "Games" : (tab.title || ("Tab " + (index + 1)));
      const tabIcons = {
        help: "help",
        games: "sports_esports",
        friends: "group",
        profile: "account_circle",
        settings: "settings",
        passwords: "enhanced_encryption"
      };
      return '<div class="tab-row' + (active ? " active" : "") + '" data-tab-id="' + escapeAttr(tab.id) + '" draggable="true">' +
        '<button class="tab-main" type="button" data-tab-select="' + escapeAttr(tab.id) + '" aria-current="' + (active ? "page" : "false") + '" title="' + escapeAttr(name) + '">' +
        '<span class="mi tab-icon" aria-hidden="true">' + (tabIcons[tab.type] || (active ? "description" : "tab")) + "</span>" +
        '<span class="tab-name">' + escapeHTML(name) + "</span>" +
        "</button>" +
        '<button class="icon-btn small tab-more" type="button" data-tab-menu="' + escapeAttr(tab.id) + '" aria-label="Options for ' + escapeAttr(name) + '" data-tooltip="Tab options">' +
        '<span class="mi" aria-hidden="true">more_vert</span></button>' +
        "</div>";
    }).join("");
  }

  function nextTabTitle() {
    const used = new Set((activeDoc.tabs || []).map((tab) => tab.title));
    let number = 1;
    while (used.has("Tab " + number)) number += 1;
    return "Tab " + number;
  }

  function switchTab(tabId) {
    if (!activeDoc) return;
    const tabs = activeDoc.tabs || [];
    const target = tabs.find((tab) => tab.id === tabId);
    if (!target || target.id === activeDoc.activeTabId) return;
    if (partyPageLockedForCurrentUser()) {
      toast("The party owner has locked navigation to their current page.");
      return;
    }
    saveActive();
    activeDoc.activeTabId = target.id;
    pendingCommentRange = null;
    activeCommentId = null;
    applyActiveTabToEditor();
    updateTabs();
    updateOutline();
    renderComments();
    updateCommentDot();
    updateToolbarState();
    pageScroll.scrollTop = 0;
    persistDB();
    scheduleCollabPush();
    toast("Switched to “" + target.title + "”");
    renderView();
  }

  function updateTabs() {
    renderTabs();
  }

  function moveTab(tabId, delta) {
    if (!activeDoc) return;
    const tabs = activeDoc.tabs || [];
    const from = tabs.findIndex((tab) => tab.id === tabId);
    if (from === -1) return;
    const to = from + delta;
    if (to < 0 || to >= tabs.length) return;
    saveActive();
    const moved = tabs.splice(from, 1)[0];
    tabs.splice(to, 0, moved);
    updateTabs();
    persistDB();
    if (!applyingRemote && isSharedDoc() && collabRole() !== "viewer") scheduleCollabPush();
    toast("Tab moved " + (delta < 0 ? "up" : "down"));
  }

  function reorderTab(dragId, targetId, placeAfter) {
    if (!activeDoc || !dragId || !targetId || dragId === targetId) return;
    const tabs = activeDoc.tabs || [];
    const from = tabs.findIndex((tab) => tab.id === dragId);
    if (from === -1 || !tabs.some((tab) => tab.id === targetId)) return;
    saveActive();
    const moved = tabs.splice(from, 1)[0];
    let insertAt = tabs.findIndex((tab) => tab.id === targetId);
    if (insertAt === -1) insertAt = tabs.length;
    if (placeAfter) insertAt += 1;
    tabs.splice(insertAt, 0, moved);
    updateTabs();
    persistDB();
    if (!applyingRemote && isSharedDoc() && collabRole() !== "viewer") scheduleCollabPush();
  }

  function addTab() {
    if (!activeDoc) return;
    saveActive();
    const tab = normalizeTab({ title: nextTabTitle(), html: "<p><br></p>", comments: [] });
    activeDoc.tabs = activeDoc.tabs || [];
    activeDoc.tabs.push(tab);
    activeDoc.activeTabId = tab.id;
    pendingCommentRange = null;
    activeCommentId = null;
    applyActiveTabToEditor();
    updateTabs();
    updateOutline();
    renderComments();
    updateCommentDot();
    updateToolbarState();
    persistDB();
    doc.focus();
    toast("Tab added");
  }

  function openRenameTabDialog(tabId) {
    const tab = (activeDoc && activeDoc.tabs || []).find((item) => item.id === tabId);
    if (!tab) return;
    showDialog({
      title: "Rename tab",
      body: '<div class="form-field"><label for="tabNameInput">Tab name</label>' +
        '<input id="tabNameInput" type="text" maxlength="300" value="' + escapeAttr(tab.title) + '" autocomplete="off"></div>',
      footer: dialogFooterButtons(
        '<button class="btn text" type="button" data-tab-dialog="cancel">Cancel</button>',
        '<button class="btn primary" type="button" data-tab-dialog="save">Save</button>'
      ),
      focus: "#tabNameInput",
      onMount() {
        const input = $("#tabNameInput");
        const save = () => {
          const name = input.value.trim();
          if (!name) {
            input.focus();
            toast("Enter a tab name.", "error");
            return;
          }
          tab.title = name;
          if (tab.id === activeDoc.activeTabId) saveActive();
          updateTabs();
          persistDB();
          closeDialog();
          toast("Tab renamed");
        };
        $('[data-tab-dialog="cancel"]').addEventListener("click", closeDialog);
        $('[data-tab-dialog="save"]').addEventListener("click", save);
        input.addEventListener("keydown", (event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            save();
          }
        });
      }
    });
  }

  function duplicateTab(tabId) {
    if (!activeDoc) return;
    saveActive();
    const source = (activeDoc.tabs || []).find((tab) => tab.id === tabId);
    if (!source) return;
    const idMap = {};
    const comments = (source.comments || []).map((comment) => {
      const id = uid();
      idMap[comment.id] = id;
      return { ...comment, id, createdAt: Date.now() };
    });
    const template = document.createElement("template");
    template.innerHTML = sanitizeHTML(source.html);
    template.content.querySelectorAll("[data-comment-id]").forEach((anchor) => {
      const oldId = anchor.getAttribute("data-comment-id");
      if (idMap[oldId]) anchor.setAttribute("data-comment-id", idMap[oldId]);
    });
    const copy = normalizeTab({
      title: source.title + " copy",
      html: template.innerHTML,
      comments
    });
    activeDoc.tabs.push(copy);
    activeDoc.activeTabId = copy.id;
    pendingCommentRange = null;
    activeCommentId = null;
    applyActiveTabToEditor();
    updateTabs();
    updateOutline();
    renderComments();
    updateCommentDot();
    updateToolbarState();
    persistDB();
    doc.focus();
    toast("Tab duplicated");
  }

  function deleteTab(tabId) {
    if (!activeDoc) return;
    const tabs = activeDoc.tabs || [];
    const index = tabs.findIndex((tab) => tab.id === tabId);
    if (index === -1) return;
    if (tabs.length < 2) {
      toast("A document needs at least one tab.");
      return;
    }
    const target = tabs[index];
    const fallback = tabs[index + 1] || tabs[index - 1];
    openConfirm({
      title: "Delete tab?",
      message: "“" + target.title + "” and its content will be deleted. This can't be undone.",
      confirmLabel: "Delete",
      danger: true,
      onConfirm() {
        // Save the currently visible editor before changing the tab collection.
        // Otherwise a just-deleted tab can leave stale HTML in the document state.
        saveActive();
        const wasActive = activeDoc.activeTabId === target.id;
        activeDoc.tabs = activeDoc.tabs.filter((tab) => tab.id !== target.id);
        if (wasActive) {
          activeDoc.activeTabId = fallback.id;
        }
        // Keep the legacy document fields synchronized with the newly active tab.
        pendingCommentRange = null;
        activeCommentId = null;
        applyActiveTabToEditor();
        updateTabs();
        updateOutline();
        renderComments();
        updateCommentDot();
        updateToolbarState();
        renderView();
        persistDB();
        if (!applyingRemote && isSharedDoc() && collabRole() !== "viewer") scheduleCollabPush();
        toast("Tab deleted");
      }
    });
  }

  /* --------------------------------------------------------------- popovers */

  const MENUS_CATALOG = [
    { label: "New document", icon: "add", action: "new-doc", shortcut: "Ctrl+Shift+N" },
    { label: "Open document", icon: "folder_open", action: "open-doc", shortcut: "Ctrl+O" },
    { label: "Make a copy", icon: "content_copy", action: "make-copy" },
    { label: "Share", icon: "person_add", action: "share-doc" },
    { label: "Page setup", icon: "settings", action: "page-setup" },
    { label: "Print", icon: "print", action: "print", shortcut: "Ctrl+P" },
    { label: "Version history", icon: "history", action: "version-history" },
    { label: "Find and replace", icon: "find_in_page", action: "find", shortcut: "Ctrl+H" },
    { label: "Word count", icon: "tag", action: "word-count", shortcut: "Ctrl+Shift+C" },
    { label: "Insert table", icon: "table", action: "insert-table" },
    { label: "Insert image", icon: "image", action: "insert-image" },
    { label: "Insert link", icon: "link", action: "insert-link", shortcut: "Ctrl+K" },
    { label: "Insert comment", icon: "add_comment", action: "add-comment", shortcut: "Ctrl+Alt+M" },
    { label: "Insert date", icon: "event", action: "insert-date" },
    { label: "Insert horizontal line", icon: "horizontal_rule", action: "insert-hr" },
    { label: "Insert page break", icon: "insert_page_break", action: "insert-page-break", shortcut: "Ctrl+Enter" },
    { label: "Insert special characters", icon: "emoji_symbols", action: "insert-special" },
    { label: "Insert table of contents", icon: "toc", action: "insert-toc" },
    { label: "Bold", icon: "format_bold", command: "bold", shortcut: "Ctrl+B" },
    { label: "Italic", icon: "format_italic", command: "italic", shortcut: "Ctrl+I" },
    { label: "Underline", icon: "format_underlined", command: "underline", shortcut: "Ctrl+U" },
    { label: "Strikethrough", icon: "strikethrough_s", command: "strikeThrough", shortcut: "Alt+Shift+5" },
    { label: "Checklist", icon: "checklist", action: "toggle-checklist" },
    { label: "Bulleted list", icon: "format_list_bulleted", command: "insertUnorderedList" },
    { label: "Numbered list", icon: "format_list_numbered", command: "insertOrderedList" },
    { label: "Clear formatting", icon: "format_clear", command: "removeFormat", shortcut: "Ctrl+\\" },
    { label: "Show print layout", icon: "article", action: "toggle-print-layout" },
    { label: "Show ruler", icon: "straighten", action: "toggle-ruler" },
    { label: "Show outline & tabs", icon: "format_list_bulleted", action: "toggle-outline" },
    { label: "Compact controls (hide menus)", icon: "keyboard_arrow_up", action: "toggle-header-collapse", shortcut: "Ctrl+Shift+F" },
    { label: "Download Word (.doc)", icon: "docs", action: "download-doc" },
    { label: "Download Web page (.html)", icon: "description", action: "download-html" },
    { label: "Download Markdown (.md)", icon: "markdown", action: "download-md" },
    { label: "Download Plain text (.txt)", icon: "article", action: "download-txt" },
    { label: "UPPERCASE selection", icon: "text_fields", action: "ext-uppercase" },
    { label: "lowercase selection", icon: "text_fields", action: "ext-lowercase" },
    { label: "Title Case selection", icon: "title", action: "ext-titlecase" },
    { label: "Clean extra spaces", icon: "auto_fix_high", action: "ext-clean-spaces" },
    { label: "Keyboard shortcuts", icon: "keyboard", action: "keyboard-shortcuts", shortcut: "Ctrl+/" }
  ];

  function buildMenusSearchList(filter = "") {
    const holder = $("#menusSearchList");
    if (!holder) return;
    const needle = filter.trim().toLowerCase();
    const matches = MENUS_CATALOG.filter((item) => !needle || item.label.toLowerCase().includes(needle)).slice(0, 14);
    if (!matches.length) {
      holder.innerHTML = '<div class="menus-search-empty">No matching actions</div>';
      return;
    }
    holder.innerHTML = matches.map((item) => {
      const attr = item.action ? 'data-action="' + escapeAttr(item.action) + '"' : 'data-command="' + escapeAttr(item.command) + '"';
      return '<button class="menu-item" type="button" ' + attr + ' role="menuitem">' +
        '<span class="mi menu-icon">' + escapeHTML(item.icon) + "</span>" +
        '<span class="menu-label">' + escapeHTML(item.label) + "</span>" +
        (item.shortcut ? '<span class="menu-shortcut">' + escapeHTML(item.shortcut) + "</span>" : "") +
        "</button>";
    }).join("");
  }

  function openPopover(name, anchor) {
    if (activePopover === name && activePopoverAnchor === anchor) {
      closePopover();
      return;
    }
    rememberSelection();
    closePopover(false);
    const panel = document.getElementById(name);
    if (!panel) return;

    if (name === "styleMenu" || name === "sizeMenu" || name === "fontMenu") updateToolbarState();
    if (name === "menusSearchMenu") {
      const search = $("#menusSearchInput");
      if (search) search.value = "";
      buildMenusSearchList("");
    }
    if (name === "fontMenu") {
      const search = $("#fontSearch");
      if (search) search.value = "";
      buildFontList("");
    }
    if (name === "sizeMenu") buildSizeList();
    if (name === "accountMenu") updateStorageUsed();
    syncZoomChecks();

    popoverLayer.classList.add("open");
    popoverLayer.setAttribute("aria-hidden", "false");
    panel.classList.add("open");
    panel.style.visibility = "hidden";
    panel.style.left = "8px";
    panel.style.top = "8px";
    anchor.setAttribute("aria-expanded", "true");
    activePopover = name;
    activePopoverAnchor = anchor;
    positionPopover(panel, anchor);
    panel.style.visibility = "visible";

    if (name === "menusSearchMenu") {
      const search = $("#menusSearchInput");
      if (search) setTimeout(() => search.focus(), 10);
    }
    if (name === "fontMenu") {
      const search = $("#fontSearch");
      if (search) setTimeout(() => search.focus(), 10);
    }
    if (name === "styleMenu") {
      const block = getCaretBlock();
      let current = "normal";
      if (block && block.classList) {
        if (block.classList.contains("doc-title")) current = "title";
        else if (block.classList.contains("doc-subtitle")) current = "subtitle";
        else if (/^H[1-4]$/.test(block.tagName)) current = block.tagName.toLowerCase();
      }
      $$('.option-item[data-style]', panel).forEach((item) => item.classList.toggle("selected", item.dataset.style === current));
    }
    if (name === "sizeMenu") {
      const selected = Math.round(currentFontSize());
      $$('.size-option[data-size]', panel).forEach((item) => item.classList.toggle("selected", Number(item.dataset.size) === selected));
    }
    if (name === "fontMenu") {
      const selected = currentFontName();
      $$('.font-option[data-font]', panel).forEach((item) => item.classList.toggle("selected", item.dataset.font === selected));
    }
    if (name === "editingMenu") {
      $$('.option-item[data-editing]', panel).forEach((item) => item.classList.toggle("selected", item.dataset.editing === editingMode));
    }
  }

  function positionPopover(panel, anchor) {
    const anchorRect = anchor.getBoundingClientRect();
    const panelRect = panel.getBoundingClientRect();
    let left = anchorRect.left;
    let top = anchorRect.bottom + 3;
    if (left + panelRect.width > window.innerWidth - 8) {
      left = Math.max(8, window.innerWidth - panelRect.width - 8);
    }
    if (top + panelRect.height > window.innerHeight - 8) {
      top = Math.max(8, anchorRect.top - panelRect.height - 3);
    }
    panel.style.left = Math.round(left) + "px";
    panel.style.top = Math.round(top) + "px";
  }

  function closePopover(restore = false) {
    tabMenuTargetId = null;
    if (!activePopover) return;
    const panel = document.getElementById(activePopover);
    if (panel) {
      panel.classList.remove("open");
      panel.style.visibility = "";
    }
    if (activePopoverAnchor) activePopoverAnchor.setAttribute("aria-expanded", "false");
    activePopover = null;
    activePopoverAnchor = null;
    popoverLayer.classList.remove("open");
    popoverLayer.setAttribute("aria-hidden", "true");
    if (restore) restoreSelection();
  }

  function toast(message, type = "") {
    clearTimeout(toastTimer);
    toastEl.textContent = message;
    toastEl.classList.toggle("error", type === "error");
    toastEl.classList.add("show");
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 3000);
  }

  /* --------------------------------------------------------------- comments */

  function updateCommentDot() {
    if (!activeDoc) {
      commentDot.hidden = true;
      return;
    }
    const unresolved = currentComments().filter((comment) => !comment.resolved).length;
    commentDot.hidden = unresolved === 0;
  }

  function openRightPanel(mode = "comments") {
    const titleMap = {
      comments: "Comments",
      versions: "Version history",
      calendar: "Calendar",
      keep: "Keep notes",
      tasks: "Tasks",
      contacts: "Contacts",
      maps: "Maps"
    };
    rightPanel.hidden = false;
    rightPanelTitle.textContent = titleMap[mode] || "Comments";
    if (mode === "versions") {
      renderVersions();
    } else if (mode === "comments") {
      renderComments();
    } else {
      renderCompanionPanel(mode);
    }
    syncAllMenuChecks();
  }

  function renderCompanionPanel(mode) {
    if (mode === "keep") {
      const KEY = "paperdocs.keep.v1";
      let notes = [];
      try { notes = JSON.parse(localStorage.getItem(KEY) || "[]"); } catch (e) { notes = []; }
      const saveNotes = () => { try { localStorage.setItem(KEY, JSON.stringify(notes)); } catch (e) {} };
      const draw = () => {
        rightPanelBody.innerHTML =
          '<div class="companion-card">' +
          '<textarea class="companion-note-input" id="keepNoteInput" placeholder="Take a note…"></textarea>' +
          '<div class="comment-compose-actions"><button class="btn primary" type="button" id="keepAddBtn">Save note</button></div>' +
          '</div>' +
          (notes.length ? notes.map((n, i) => (
            '<div class="companion-note-item"><p>' + escapeHTML(n.text) + '</p>' +
            '<div class="comment-actions" style="margin-top:0">' +
            '<button type="button" data-keep-insert="' + i + '">Insert into doc</button>' +
            '<button class="danger" type="button" data-keep-del="' + i + '">Delete</button>' +
            '</div></div>'
          )).join("") : '<div class="panel-empty"><span class="mi">lightbulb</span>No notes yet.</div>');
        const inp = $("#keepNoteInput", rightPanelBody);
        $("#keepAddBtn", rightPanelBody).addEventListener("click", () => {
          const text = inp.value.trim();
          if (!text) return;
          notes.unshift({ text, at: Date.now() });
          saveNotes();
          draw();
        });
        $$('[data-keep-insert]', rightPanelBody).forEach((btn) => {
          btn.addEventListener("click", () => {
            const note = notes[Number(btn.dataset.keepInsert)];
            if (note) insertHTML("<p>" + escapeHTML(note.text).replace(/\n/g, "<br>") + "</p>");
          });
        });
        $$('[data-keep-del]', rightPanelBody).forEach((btn) => {
          btn.addEventListener("click", () => {
            notes.splice(Number(btn.dataset.keepDel), 1);
            saveNotes();
            draw();
          });
        });
      };
      draw();
      return;
    }

    if (mode === "tasks") {
      const KEY = "paperdocs.tasks.v1";
      let tasks = [];
      try { tasks = JSON.parse(localStorage.getItem(KEY) || "[]"); } catch (e) { tasks = []; }
      const saveTasks = () => { try { localStorage.setItem(KEY, JSON.stringify(tasks)); } catch (e) {} };
      const draw = () => {
        rightPanelBody.innerHTML =
          '<div class="companion-card">' +
          '<input class="companion-task-input" id="taskAddInput" type="text" placeholder="Add a task and press Enter">' +
          '</div>' +
          (tasks.length ? tasks.map((t, i) => (
            '<div class="companion-task-row' + (t.done ? " done" : "") + '">' +
            '<input type="checkbox" data-task-toggle="' + i + '"' + (t.done ? " checked" : "") + '>' +
            '<span>' + escapeHTML(t.text) + '</span>' +
            '<button class="icon-btn small" type="button" data-task-del="' + i + '" aria-label="Delete task"><span class="mi">close</span></button>' +
            '</div>'
          )).join("") : '<div class="panel-empty"><span class="mi">task_alt</span>No tasks yet.</div>');
        const inp = $("#taskAddInput", rightPanelBody);
        inp.addEventListener("keydown", (e) => {
          if (e.key === "Enter" && inp.value.trim()) {
            tasks.unshift({ text: inp.value.trim(), done: false });
            saveTasks();
            draw();
          }
        });
        $$('[data-task-toggle]', rightPanelBody).forEach((cb) => {
          cb.addEventListener("change", () => {
            const idx = Number(cb.dataset.taskToggle);
            if (tasks[idx]) tasks[idx].done = cb.checked;
            saveTasks();
            draw();
          });
        });
        $$('[data-task-del]', rightPanelBody).forEach((btn) => {
          btn.addEventListener("click", () => {
            tasks.splice(Number(btn.dataset.taskDel), 1);
            saveTasks();
            draw();
          });
        });
      };
      draw();
      return;
    }

    if (mode === "calendar") {
      const now = new Date();
      const dateStr = now.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
      const isoStr = now.toISOString().slice(0, 10);
      rightPanelBody.innerHTML =
        '<div class="companion-card">' +
        '<div style="font-size:11px;color:#5f6368;text-transform:uppercase;letter-spacing:.4px">Today</div>' +
        '<div style="font-size:16px;font-weight:500;margin:4px 0 12px">' + escapeHTML(dateStr) + '</div>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
        '<button class="btn" type="button" id="calInsertFull">Insert date</button>' +
        '<button class="btn text" type="button" id="calInsertIso">Insert ' + escapeHTML(isoStr) + '</button>' +
        '</div></div>' +
        '<div class="panel-empty"><span class="mi">calendar_today</span>Quick date tools for your local document.</div>';
      $("#calInsertFull", rightPanelBody).addEventListener("click", () => insertHTML(escapeHTML(dateStr)));
      $("#calInsertIso", rightPanelBody).addEventListener("click", () => insertHTML(escapeHTML(isoStr)));
      return;
    }

    if (mode === "contacts") {
      rightPanelBody.innerHTML =
        '<div class="companion-card">' +
        '<div class="person-row" style="padding:0"><span class="person-avatar">Y</span>' +
        '<div class="person-copy"><strong>You</strong><span>Local workspace owner</span></div></div>' +
        '</div>' +
        '<div class="panel-empty"><span class="mi">contacts</span>Everything stays private in this browser.</div>';
      return;
    }

    rightPanelBody.innerHTML = '<div class="panel-empty"><span class="mi">location_on</span>Maps integration is disabled in standalone local mode.</div>';
  }

  function closeRightPanel() {
    rightPanel.hidden = true;
    activeCommentId = null;
    syncAllMenuChecks();
  }

  function requestComment() {
    if (!canEdit()) return;
    if (!selectionInsideDoc()) restoreSelection();
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || sel.isCollapsed || !selectionInsideDoc()) {
      toast("Select text to comment on first.");
      return;
    }
    pendingCommentRange = sel.getRangeAt(0).cloneRange();
    savedRange = pendingCommentRange.cloneRange();
    activeCommentId = null;
    openRightPanel("comments");
    renderComments(true);
  }

  function renderComments(compose = false) {
    if (!activeDoc) return;
    const comments = currentComments().slice().sort((a, b) => b.createdAt - a.createdAt);
    const showCompose = compose || Boolean(pendingCommentRange);
    let html = "";

    if (showCompose) {
      html += '<div class="comment-compose">' +
        '<textarea id="commentInput" placeholder="Add a comment…" aria-label="Add a comment"></textarea>' +
        '<div class="comment-compose-actions">' +
        '<button class="btn text" type="button" data-comment-action="cancel">Cancel</button>' +
        '<button class="btn primary" type="button" id="commentSubmit" data-comment-action="submit" disabled>Comment</button>' +
        "</div></div>";
    }

    if (!comments.length && !showCompose) {
      html += '<div class="panel-empty"><span class="mi">forum</span>No comments yet.<br>Select text and use the comment button to start a conversation.</div>';
    }

    html += comments.map((comment) => {
      const isActive = comment.id === activeCommentId;
      return '<div class="comment-card' + (comment.resolved ? " resolved" : "") + (isActive ? " flash" : "") +
        '" data-comment-card="' + escapeAttr(comment.id) + '">' +
        '<div class="comment-card-head"><span class="comment-avatar">Y</span><div>' +
        '<span class="comment-author">' + escapeHTML(comment.author || "You") + "</span>" +
        '<span class="comment-time">' + escapeHTML(formatRelative(comment.createdAt)) + (comment.resolved ? " · Resolved" : "") + "</span>" +
        "</div></div>" +
        '<div class="comment-text">' + escapeHTML(comment.text) + "</div>" +
        '<div class="comment-actions">' +
        '<button type="button" data-comment-action="resolve" data-comment-id="' + escapeAttr(comment.id) + '">' +
        (comment.resolved ? "Re-open" : "Resolve") + "</button>" +
        '<button class="danger" type="button" data-comment-action="delete" data-comment-id="' + escapeAttr(comment.id) + '">Delete</button>' +
        "</div></div>";
    }).join("");

    rightPanelBody.innerHTML = html;

    const input = $("#commentInput");
    const submit = $("#commentSubmit");
    if (input) {
      input.addEventListener("input", () => {
        if (submit) submit.disabled = !input.value.trim();
      });
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          if (input.value.trim()) commitComment(input.value);
        }
        if (event.key === "Escape") {
          pendingCommentRange = null;
          renderComments();
        }
      });
      setTimeout(() => input.focus(), 30);
    }
    if (submit) submit.disabled = !(input && input.value.trim());

    $$('[data-comment-action]', rightPanelBody).forEach((button) => {
      button.addEventListener("click", () => {
        const action = button.dataset.commentAction;
        if (action === "submit") {
          if (input && input.value.trim()) commitComment(input.value);
        } else if (action === "cancel") {
          pendingCommentRange = null;
          renderComments();
        } else if (action === "resolve") {
          toggleCommentResolved(button.dataset.commentId);
        } else if (action === "delete") {
          deleteComment(button.dataset.commentId);
        }
      });
    });

    if (activeCommentId) {
      const card = rightPanelBody.querySelector('[data-comment-card="' + CSS.escape(activeCommentId) + '"]');
      if (card) {
        setTimeout(() => {
          card.scrollIntoView({ block: "nearest", behavior: "smooth" });
          setTimeout(() => card.classList.remove("flash"), 1200);
        }, 50);
      }
    }
  }

  function commitComment(text) {
    const clean = String(text || "").trim();
    if (!clean || !pendingCommentRange) return;
    if (!canEdit()) return;
    const commentId = uid();
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(pendingCommentRange);
    doc.focus({ preventScroll: true });
    const applied = wrapSelectionWithStyle({}, "comment-anchor", { commentId });
    if (!applied) {
      toast("Could not anchor the comment to that selection.", "error");
      return;
    }
    activeDoc.comments = currentComments();
    activeDoc.comments.push({
      id: commentId,
      text: clean.slice(0, 8000),
      author: "You",
      createdAt: Date.now(),
      resolved: false
    });
    pendingCommentRange = null;
    activeCommentId = commentId;
    saveActive();
    renderComments();
    updateCommentDot();
    toast("Comment added");
  }

  function toggleCommentResolved(id) {
    if (!activeDoc) return;
    const comment = currentComments().find((item) => item.id === id);
    if (!comment) return;
    comment.resolved = !comment.resolved;
    $$('[data-comment-id="' + CSS.escape(id) + '"]', doc).forEach((anchor) => {
      anchor.classList.toggle("resolved", comment.resolved);
    });
    if (comment.resolved) activeCommentId = null;
    saveActive();
    renderComments();
    updateCommentDot();
  }

  function deleteComment(id) {
    if (!activeDoc) return;
    const anchors = $$('[data-comment-id="' + CSS.escape(id) + '"]', doc);
    anchors.forEach((anchor) => {
      const fragment = document.createDocumentFragment();
      while (anchor.firstChild) fragment.appendChild(anchor.firstChild);
      anchor.replaceWith(fragment);
    });
    const tab = getActiveTab();
    tab.comments = tab.comments.filter((comment) => comment.id !== id);
    activeDoc.comments = tab.comments;
    if (activeCommentId === id) activeCommentId = null;
    saveActive();
    renderComments();
    updateCommentDot();
    toast("Comment deleted");
  }

  function focusComment(id) {
    activeCommentId = id;
    openRightPanel("comments");
    renderComments();
  }

  /* --------------------------------------------------------------- versions */

  function renderVersions() {
    if (!activeDoc) return;
    const versions = activeDoc.versions || [];
    if (!versions.length) {
      rightPanelBody.innerHTML = '<div class="panel-empty"><span class="mi">history</span>No earlier versions yet.<br>Versions are saved automatically while you edit, or you can save one now.</div>' +
        '<div style="text-align:center;padding:0 18px"><button class="btn" type="button" data-save-version>Save version now</button></div>';
    } else {
      rightPanelBody.innerHTML = '<p class="dialog-copy" style="margin-top:0">Restore a previous version of this document. Restoring creates a new version you can return to.</p>' +
        '<div class="version-list">' + versions.map((version, index) => (
          '<button class="version-item" type="button" data-version-index="' + index + '">' +
          '<span class="version-icon"><span class="mi">description</span></span>' +
          '<span class="version-copy"><strong>' + escapeHTML(formatVersionTime(version.at)) + "</strong>" +
          "<span>" + escapeHTML(version.title || "Untitled document") + " · " + Number(version.words || 0).toLocaleString() + " words</span></span>" +
          "</button>"
        )).join("") + "</div>" +
        '<div style="text-align:center;margin-top:14px"><button class="btn text" type="button" data-save-version>Save current version now</button></div>';
    }

    const saveButton = $("[data-save-version]", rightPanelBody);
    if (saveButton) {
      saveButton.addEventListener("click", () => {
        saveActive();
        createVersion(true);
        persistDB();
        renderVersions();
        toast("Version saved");
      });
    }
    $$('[data-version-index]', rightPanelBody).forEach((button) => {
      button.addEventListener("click", () => restoreVersion(Number(button.dataset.versionIndex)));
    });
  }

  function restoreVersion(index) {
    const version = activeDoc && activeDoc.versions[index];
    if (!version) return;
    openConfirm({
      title: "Restore this version?",
      message: "Your current document will be replaced with the version from " + formatVersionTime(version.at) + ". The current version is kept in history.",
      confirmLabel: "Restore",
      onConfirm: () => {
        saveActive();
        createVersion(true);
        const restoredTabs = Array.isArray(version.tabs) && version.tabs.length
          ? normalizeTabs(version.tabs, version.html, version.comments)
          : normalizeTabs(null, version.html, version.comments);
        activeDoc.tabs = restoredTabs;
        activeDoc.activeTabId = restoredTabs.some((tab) => tab.id === version.activeTabId) ? version.activeTabId : restoredTabs[0].id;
        const restoredTab = getActiveTab();
        activeDoc.html = restoredTab.html;
        activeDoc.comments = restoredTab.comments;
        activeDoc.title = version.title || activeDoc.title;
        activeDoc.updatedAt = Date.now();
        titleInput.value = activeDoc.title;
        updateTitleWidth();
        doc.innerHTML = sanitizeHTML(activeDoc.html);
        applyPageSettings();
        renderTabs();
        updateOutline();
        renderComments();
        updateToolbarState();
        updateStarButton();
        saveActive();
        persistDB();
        renderVersions();
        updateBrowserTitle(activeDoc.title);
        toast("Version restored");
      }
    });
  }

  /* ------------------------------------------------------------------ share */

  function bytesToBase64Url(bytes) {
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }

  function base64UrlToBytes(value) {
    let base64 = value.replace(/-/g, "+").replace(/_/g, "/");
    while (base64.length % 4) base64 += "=";
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  async function encodeSharePayload() {
    const payload = {
      v: 1,
      title: activeDoc.title,
      html: activeDoc.html,
      settings: activeDoc.settings,
      comments: activeDoc.comments,
      tabs: activeDoc.tabs,
      activeTabId: activeDoc.activeTabId
    };
    const bytes = new TextEncoder().encode(JSON.stringify(payload));
    if (typeof CompressionStream === "function") {
      try {
        const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip"));
        const compressed = await new Response(stream).arrayBuffer();
        return "gz." + bytesToBase64Url(new Uint8Array(compressed));
      } catch (error) {
        // Fall through to the uncompressed format.
      }
    }
    return "js." + bytesToBase64Url(bytes);
  }

  async function decodeSharePayload(value) {
    let bytes;
    if (value.startsWith("gz.")) {
      const compressed = base64UrlToBytes(value.slice(3));
      const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("gzip"));
      bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    } else if (value.startsWith("js.")) {
      bytes = base64UrlToBytes(value.slice(3));
    } else {
      throw new Error("Unknown share payload.");
    }
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  async function buildShareURL() {
    saveActive();
    const payload = await encodeSharePayload();
    return location.href.split("#")[0] + "#share=" + payload;
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (error) {
      try {
        const area = document.createElement("textarea");
        area.value = text;
        area.setAttribute("readonly", "");
        area.style.position = "fixed";
        area.style.opacity = "0";
        area.style.left = "-9999px";
        document.body.appendChild(area);
        area.select();
        const ok = document.execCommand("copy");
        area.remove();
        return ok;
      } catch (fallbackError) {
        return false;
      }
    }
  }

  async function importJoinFromHash() {
    const hash = location.hash || "";
    if (!hash.startsWith("#join=")) return false;
    const code = normalizeRoomCode(decodeURIComponent(hash.slice(6)));
    history.replaceState(null, "", location.pathname + location.search);
    if (!code) return false;
    try {
      await joinSharedRoom(code);
      return true;
    } catch (error) {
      toast(describeCollabError(error, "That room could not be joined."), "error");
      return false;
    }
  }

  async function importSharedFromHash() {
    const hash = location.hash || "";
    if (!hash.startsWith("#share=")) return false;
    try {
      const payload = await decodeSharePayload(hash.slice(7));
      if (!payload || typeof payload !== "object" || (typeof payload.html !== "string" && !Array.isArray(payload.tabs))) throw new Error("Invalid payload.");
      const imported = normalizeDoc({
        id: uid(),
        title: String(payload.title || "Shared document").slice(0, 300),
        html: payload.html,
        tabs: payload.tabs,
        activeTabId: payload.activeTabId,
        settings: payload.settings,
        comments: payload.comments,
        createdAt: Date.now(),
        updatedAt: Date.now()
      }, "Shared document");
      db.docs[imported.id] = imported;
      db.activeId = imported.id;
      persistDB();
      history.replaceState(null, "", location.pathname + location.search);
      loadDoc(imported.id);
      toast("Shared document opened as a local copy.");
      return true;
    } catch (error) {
      toast("That share link could not be opened.", "error");
      history.replaceState(null, "", location.pathname + location.search);
      return false;
    }
  }

  /* ---------------------------------------------------------------- dialogs */

  function showDialog({ title, body = "", footer = "", className = "", onMount = null, focus = null, modeless = false }) {
    rememberSelection();
    closePopover();
    activeDialog = { onMount };
    dialogTitle.textContent = title;
    dialogBody.innerHTML = body;
    dialogFooter.innerHTML = footer;
    const variants = new Set(String(className).split(/\s+/).filter(Boolean));
    dialog.classList.toggle("wide", variants.has("wide"));
    dialog.classList.toggle("share-dialog", variants.has("share-dialog"));
    dialog.classList.toggle("home-dialog", variants.has("home-dialog"));
    dialog.classList.toggle("modeless", Boolean(modeless || variants.has("modeless")));
    if (dialog.open && dialog.classList.contains("modeless") !== Boolean(modeless)) {
      if (findState.open) clearFindHighlights();
      dialog.close();
    }
    if (!dialog.open) {
      if (modeless) dialog.show();
      else dialog.showModal();
    }
    if (typeof onMount === "function") onMount();
    if (focus) {
      const target = $(focus);
      if (target) setTimeout(() => target.focus(), 20);
    }
  }

  function closeDialog() {
    if (findState.open) clearFindHighlights();
    if (dialog.open) dialog.close();
    activeDialog = null;
  }

  function dialogFooterButtons(left, right) {
    return (left || "") + '<div class="footer-right">' + (right || "") + "</div>";
  }

  function openConfirm({ title, message, confirmLabel = "OK", onConfirm, danger = false }) {
    showDialog({
      title,
      body: '<p class="dialog-copy" style="margin:6px 0 10px">' + escapeHTML(message) + "</p>",
      footer: dialogFooterButtons("",
        '<button class="btn text" type="button" data-confirm="cancel">Cancel</button>' +
        '<button class="btn ' + (danger ? "danger" : "primary") + '" type="button" data-confirm="ok">' + escapeHTML(confirmLabel) + "</button>"),
      onMount() {
        $('[data-confirm="cancel"]').addEventListener("click", closeDialog);
        $('[data-confirm="ok"]').addEventListener("click", () => {
          closeDialog();
          if (typeof onConfirm === "function") onConfirm();
        });
      }
    });
  }

  function roleLabel(role) {
    return role === "owner" ? "Owner" : role === "viewer" ? "Viewer" : "Editor";
  }

  function shareBackendHint() {
    if (!collab) return "Live sharing is unavailable in this browser.";
    return collab.isRemote
      ? "Live sync is connected to the cloud backend. Anyone with the room code can join from any device."
      : "Local demo rooms sync between tabs and windows in this browser. Add Supabase keys in config.js for cross-device sharing.";
  }

  function renderSharePeople(room, session) {
    const members = (room.members || []).slice().sort((a, b) => {
      const rank = { owner: 0, editor: 1, viewer: 2 };
      return (rank[a.role] || 3) - (rank[b.role] || 3) || a.name.localeCompare(b.name);
    });
    const isOwner = session.role === "owner";
    const now = Date.now();
    return members.map((member) => {
      const self = member.id === collab.clientId;
      const online = now - Number(member.lastSeen || 0) < 45 * 1000;
      const roleControl = isOwner && !self
        ? '<select class="role-select" data-member-role="' + escapeAttr(member.id) + '" aria-label="Permission for ' + escapeAttr(member.name) + '">' +
          '<option value="editor"' + (member.role === "editor" ? " selected" : "") + ">Editor</option>" +
          '<option value="viewer"' + (member.role === "viewer" ? " selected" : "") + ">Viewer</option>" +
          "</select>"
        : '<span class="person-role">' + roleLabel(member.role) + "</span>";
      const remove = isOwner && !self
        ? '<button class="person-remove" type="button" data-member-remove="' + escapeAttr(member.id) + '" aria-label="Remove ' + escapeAttr(member.name) + '" data-tooltip="Remove access"><span class="mi">person_remove</span></button>'
        : "";
      return '<div class="person-row">' +
        '<span class="person-avatar" style="background:' + escapeAttr(member.color || "#0b57d0") + '">' + escapeHTML(initials(member.name)) + "</span>" +
        '<div class="person-copy"><strong>' + escapeHTML(member.name) + (self ? " (you)" : "") + "</strong>" +
        "<span>" + (member.role === "owner" ? "Owner" : roleLabel(member.role)) + " · " + (online ? "Online" : "Away") + "</span></div>" +
        roleControl + remove + "</div>";
    }).join("");
  }

  function refreshShareDialog() {
    if (!shareDialogOpen || !activeDoc) return;
    if (collab && collab.session && activeDoc.roomCode) {
      openShareDialog({ preserve: true });
    }
  }


  function renderSharePartySection(room, session) {
    const party = room && room.party ? room.party : null;
    if (!party) return "";
    const isOwner = session && session.role === "owner";
    const settings = party.settings || {};
    const members = (party.members || []).map((m) => escapeHTML(m.name || "Player")).join(", ") || "No members yet";
    const maxLabel = party.maxPlayers === 0 ? "Unlimited" : String(party.maxPlayers);
    let controls = "";
    if (isOwner) {
      controls =
        '<div class="share-party-controls">' +
          '<label class="share-party-toggle"><input type="checkbox" id="sharePartyPageLock"' + (settings.pageLock ? " checked" : "") + '> Lock everyone to my page</label>' +
          '<label class="share-party-toggle"><input type="checkbox" id="sharePartyMemberInvites"' + (settings.allowMemberInvites ? " checked" : "") + '> Members can invite friends</label>' +
          '<label class="share-party-toggle"><input type="checkbox" id="sharePartyRequireApproval"' + (settings.requireJoinApproval !== false ? " checked" : "") + '> Require approval to join</label>' +
          '<button class="btn text danger-text" type="button" id="shareEndPartyBtn">End party</button>' +
        '</div>';
    }
    return (
      '<div class="menu-separator" style="margin:18px 0 10px"></div>' +
      '<h3 class="share-section-title">Party</h3>' +
      '<div class="share-party-card">' +
        '<p><strong>' + escapeHTML(party.gameName || "Party") + '</strong> · ' + escapeHTML(party.status || "lobby") + '</p>' +
        '<p class="form-hint">Members: ' + members + ' · Max players: ' + maxLabel + '</p>' +
        controls +
      '</div>'
    );
  }

  function openShareDialog({ preserve = false } = {}) {
    if (!activeDoc) return;
    saveActive();
    shareDialogOpen = true;
    const session = collab && collab.session ? collab.session : null;
    const room = session && collab.room ? collab.room() : null;
    const shared = Boolean(session && activeDoc.roomCode && room);
    let body = "";
    let footer = "";

    if (!shared) {
      body =
        '<p class="dialog-copy">Start a live room and share the code. Everyone who joins can edit the same document at the same time.</p>' +
        '<div class="share-start">' +
          '<div class="form-field"><label for="shareDefaultRole">People who join can</label>' +
            '<select id="shareDefaultRole"><option value="editor">Edit</option><option value="viewer">View only</option></select></div>' +
          '<button class="btn primary" type="button" id="createRoomBtn"><span class="mi" aria-hidden="true">group_add</span> Create room</button>' +
        "</div>" +
        '<p class="form-hint">' + escapeHTML(shareBackendHint()) + "</p>" +
        '<div class="menu-separator" style="margin:18px 0 12px"></div>' +
        '<h3 class="share-section-title">Join a room</h3>' +
        '<div class="share-link-row"><input id="joinRoomInput" type="text" placeholder="Room code, e.g. ABC123" maxlength="10" autocomplete="off" spellcheck="false">' +
        '<button class="btn" type="button" id="joinRoomBtn">Join</button></div>' +
        '<p class="form-hint">Type <code>#join CODE</code> in the document to join even faster.</p>';
      footer = dialogFooterButtons(
        '<button class="btn text" type="button" id="shareDownloadBtn">Download a copy</button>',
        '<button class="btn" type="button" data-share-done>Done</button>'
      );
    } else {
      const members = collab.activeMembers(room);
      const isOwner = session.role === "owner";
      body =
        '<div class="room-banner">' +
          '<div class="room-code-block"><span>Room code</span><strong id="roomCodeValue">' + escapeHTML(room.code) + "</strong></div>" +
          '<div class="room-banner-actions">' +
            '<button class="btn" type="button" id="copyRoomCodeBtn"><span class="mi" aria-hidden="true">tag</span> Copy code</button>' +
            '<button class="btn" type="button" id="copyInviteBtn"><span class="mi" aria-hidden="true">link</span> Copy invite link</button>' +
          "</div>" +
        "</div>" +
        '<div class="share-start" style="margin-top:14px">' +
          '<div class="form-field"><label for="shareDefaultRole">People who join can</label>' +
            '<select id="shareDefaultRole"' + (isOwner ? "" : " disabled") + ">" +
              '<option value="editor"' + (room.defaultRole !== "viewer" ? " selected" : "") + ">Edit</option>" +
              '<option value="viewer"' + (room.defaultRole === "viewer" ? " selected" : "") + ">View only</option>" +
            "</select></div>" +
          '<span class="share-status"><span class="collab-dot" aria-hidden="true"></span>' + members.length + " online · " + escapeHTML(collab.isRemote ? "Cloud sync" : "Local demo") + "</span>" +
        "</div>" +
        '<div class="menu-separator" style="margin:18px 0 10px"></div>' +
        '<h3 class="share-section-title">People with access</h3>' +
        '<div class="share-people" id="sharePeopleList">' + renderSharePeople(room, session) + "</div>" +
        renderSharePartySection(room, session) +
        '<p class="form-hint">' + escapeHTML(shareBackendHint()) + "</p>";
      footer = dialogFooterButtons(
        '<button class="btn text" type="button" id="shareDownloadBtn">Download a copy</button>' +
        (isOwner
          ? '<button class="btn text danger-text" type="button" id="closeRoomBtn">Close room</button>'
          : '<button class="btn text danger-text" type="button" id="leaveRoomBtn">Leave room</button>'),
        '<button class="btn" type="button" data-share-done>Done</button>'
      );
    }

    showDialog({
      title: "Share “" + (activeDoc.title || "Untitled document") + "”",
      className: "wide share-dialog",
      body,
      footer,
      focus: preserve ? null : (shared ? null : "#shareDefaultRole"),
      onMount() {
        shareDialogOpen = true;
        const done = $("[data-share-done]");
        if (done) done.addEventListener("click", () => {
          shareDialogOpen = false;
          closeDialog();
        });
        const download = $("#shareDownloadBtn");
        if (download) download.addEventListener("click", () => downloadAs("html"));

        if (!shared) {
          const createBtn = $("#createRoomBtn");
          const joinBtn = $("#joinRoomBtn");
          const joinInput = $("#joinRoomInput");
          const defaultRole = $("#shareDefaultRole");
          createBtn.addEventListener("click", async () => {
            createBtn.disabled = true;
            createBtn.textContent = "Creating…";
            try {
              await createSharedRoom(defaultRole.value === "viewer" ? "viewer" : "editor");
              openShareDialog({ preserve: true });
            } catch (error) {
              toast(describeCollabError(error, "Could not create a room."), "error");
              createBtn.disabled = false;
              createBtn.innerHTML = '<span class="mi" aria-hidden="true">group_add</span> Create room';
            }
          });
          const join = async () => {
            const code = normalizeRoomCode(joinInput.value);
            if (!code) {
              joinInput.focus();
              toast("Enter the room code you were given.", "error");
              return;
            }
            joinBtn.disabled = true;
            joinBtn.textContent = "Joining…";
            try {
              await joinSharedRoom(code);
              openShareDialog({ preserve: true });
            } catch (error) {
              toast(describeCollabError(error, "Could not join that room."), "error");
              joinBtn.disabled = false;
              joinBtn.textContent = "Join";
              joinInput.select();
            }
          };
          joinBtn.addEventListener("click", join);
          joinInput.addEventListener("keydown", (event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              join();
            }
          });
          joinInput.focus();
          return;
        }

        const code = room.code;
        $("#copyRoomCodeBtn").addEventListener("click", async () => {
          const ok = await copyText(code);
          toast(ok ? "Room code copied" : "Could not copy the room code", ok ? "" : "error");
        });
        $("#copyInviteBtn").addEventListener("click", async () => {
          const ok = await copyText(roomInviteLink(code));
          toast(ok ? "Invite link copied" : "Could not copy the invite link", ok ? "" : "error");
        });
        const defaultRole = $("#shareDefaultRole");
        if (defaultRole && session.role === "owner") {
          defaultRole.addEventListener("change", async () => {
            try {
              await collab.setDefaultRole(defaultRole.value);
              toast("New people will join as " + (defaultRole.value === "viewer" ? "viewers" : "editors"));
            } catch (error) {
              toast(error.message || "Could not change access.", "error");
            }
          });
        }
        $$("[data-member-role]").forEach((select) => {
          select.addEventListener("change", async () => {
            try {
              await collab.updateMemberRole(select.dataset.memberRole, select.value);
              toast("Permission updated");
            } catch (error) {
              toast(error.message || "Could not update permission.", "error");
              refreshShareDialog();
            }
          });
        });
        $$("[data-member-remove]").forEach((button) => {
          button.addEventListener("click", async () => {
            const memberId = button.dataset.memberRemove;
            const member = (room.members || []).find((item) => item.id === memberId);
            if (!member) return;
            try {
              await collab.removeMember(memberId);
              toast("Removed " + member.name);
              refreshShareDialog();
            } catch (error) {
              toast(error.message || "Could not remove that person.", "error");
            }
          });
        });
        if ($("#closeRoomBtn")) {
          $("#closeRoomBtn").addEventListener("click", () => {
            openConfirm({
              title: "Close this room?",
              message: "Everyone will be disconnected from the shared document. Your local copy stays in this browser.",
              confirmLabel: "Close room",
              danger: true,
              onConfirm: async () => {
                try {
                  await collab.closeRoom();
                } catch (error) {
                  toast(error.message || "Could not close the room.", "error");
                }
                shareDialogOpen = false;
                closeDialog();
              }
            });
          });
        }
        if ($("#leaveRoomBtn")) {
          $("#leaveRoomBtn").addEventListener("click", async () => {
            await leaveSharedRoom();
            shareDialogOpen = false;
            closeDialog();
          });
        }
        // Party settings embedded in Share
        const bindPartyToggle = (id, key, invert) => {
          const el = $(id);
          if (!el || session.role !== "owner") return;
          el.addEventListener("change", async () => {
            try {
              const value = invert ? !el.checked : el.checked;
              const patch = {};
              patch[key] = value;
              await collab.updatePartySettings(patch);
              toast("Party setting updated");
            } catch (error) {
              toast(error.message || "Could not update party settings.", "error");
              refreshShareDialog();
            }
          });
        };
        bindPartyToggle("sharePartyPageLock", "pageLock");
        bindPartyToggle("sharePartyMemberInvites", "allowMemberInvites");
        bindPartyToggle("sharePartyRequireApproval", "requireJoinApproval");
        if ($("#shareEndPartyBtn")) {
          $("#shareEndPartyBtn").addEventListener("click", async () => {
            openConfirm({
              title: "End this party?",
              message: "Everyone will leave the party. The shared document stays open.",
              confirmLabel: "End party",
              danger: true,
              onConfirm: async () => {
                try {
                  await collab.endParty();
                  toast("Party ended");
                  openShareDialog({ preserve: true });
                } catch (error) {
                  toast(error.message || "Could not end the party.", "error");
                }
              }
            });
          });
        }
      }
    });
  }

  function showDocsDialog(initialQuery = "") {
    saveActive();
    let query = initialQuery;
    showDialog({
      title: "Docs home",
      className: "wide home-dialog",
      body: '<div class="docs-home-hero">' +
        '<div class="docs-home-intro"><span class="docs-home-eyebrow">YOUR WORKSPACE</span><h3>Pick up where you left off</h3>' +
        '<p>Open a recent document or start with a blank page.</p></div>' +
        '<button class="docs-new-card" type="button" id="newDocFromDialog"><span class="mi" aria-hidden="true">add</span>' +
        '<span><strong>Blank document</strong><small>Create a new document</small></span></button>' +
        '</div><div class="docs-home-section-title"><h3>Recent documents</h3></div>' +
        '<label class="docs-home-search" for="docsSearch"><span class="mi" aria-hidden="true">search</span>' +
        '<input id="docsSearch" type="search" placeholder="Search documents" value="' + escapeAttr(initialQuery) + '"></label>' +
        '<div class="doc-list" id="docsList"></div>',
      footer: dialogFooterButtons(
        '<button class="btn text" type="button" id="uploadDocBtn">Upload file</button>',
        '<button class="btn primary" type="button" data-docs-done>Done</button>'
      ),
      focus: "#docsSearch",
      onMount() {
        const search = $("#docsSearch");
        const list = $("#docsList");
        const render = () => {
          const needle = query.trim().toLowerCase();
          const docs = Object.values(db.docs)
            .filter((item) => !needle || item.title.toLowerCase().includes(needle))
            .sort((a, b) => b.updatedAt - a.updatedAt);
          if (!docs.length) {
            list.innerHTML = '<div class="panel-empty"><span class="mi">search_off</span>No documents match “' + escapeHTML(query) + '”.</div>';
            return;
          }
          list.innerHTML = docs.map((item) => (
            '<div class="doc-row" role="button" tabindex="0" data-doc-open="' + escapeAttr(item.id) + '">' +
            '<span class="doc-row-icon"><span class="mi">description</span></span>' +
            '<span class="doc-row-copy"><strong>' + escapeHTML(item.title || "Untitled document") + "</strong>" +
            "<span>" + (item.id === activeDoc.id ? "Open now · " : "") + escapeHTML(formatRelative(item.updatedAt)) + "</span></span>" +
            '<button class="row-delete" type="button" data-doc-delete="' + escapeAttr(item.id) + '" aria-label="Delete document"><span class="mi">delete</span></button>' +
            "</div>"
          )).join("");
          $$('[data-doc-open]', list).forEach((row) => {
            const open = () => {
              const id = row.dataset.docOpen;
              if (id === activeDoc.id) {
                closeDialog();
                return;
              }
              openDocById(id);
            };
            row.addEventListener("click", (event) => {
              if (event.target.closest("[data-doc-delete]")) return;
              open();
            });
            row.addEventListener("keydown", (event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                open();
              }
            });
          });
          $$('[data-doc-delete]', list).forEach((button) => {
            button.addEventListener("click", (event) => {
              event.stopPropagation();
              const id = button.dataset.docDelete;
              const target = db.docs[id];
              if (!target) return;
              openConfirm({
                title: "Move to trash?",
                message: "“" + target.title + "” will be removed from this browser. This cannot be undone.",
                confirmLabel: "Move to trash",
                danger: true,
                onConfirm: () => {
                  deleteDocById(id);
                  showDocsDialog(query);
                }
              });
            });
          });
        };
        render();
        search.addEventListener("input", () => {
          query = search.value;
          render();
        });
        $("#uploadDocBtn").addEventListener("click", () => {
          closeDialog();
          documentInput.click();
        });
        $("#newDocFromDialog").addEventListener("click", () => {
          closeDialog();
          createNewDoc();
          toast("New document created");
        });
        $("[data-docs-done]").addEventListener("click", closeDialog);
      }
    });
  }

  function openMoveDialog() {
    const folders = ["My Drive", "Starred", "Shared with me", "School", "Projects", "Archive"];
    showDialog({
      title: "Move document",
      body: '<p class="dialog-copy">Choose a folder for “' + escapeHTML(activeDoc.title) + '”.</p>' +
        '<div class="form-field"><label for="moveFolder">Folder</label><select id="moveFolder">' +
        folders.map((folder) => '<option value="' + escapeAttr(folder) + '"' + (activeDoc.folder === folder ? " selected" : "") + ">" + escapeHTML(folder) + "</option>").join("") +
        "</select></div>",
      footer: dialogFooterButtons("", '<button class="btn text" type="button" data-move-cancel>Cancel</button><button class="btn primary" type="button" data-move-ok>Move</button>'),
      onMount() {
        $("[data-move-cancel]").addEventListener("click", closeDialog);
        $("[data-move-ok]").addEventListener("click", () => {
          const folder = $("#moveFolder").value;
          activeDoc.folder = folder;
          saveActive();
          closeDialog();
          toast("Moved to " + folder);
        });
      }
    });
  }

  function openPageSetupDialog() {
    const settings = activeDoc.settings;
    const margins = settings.margins;
    showDialog({
      title: "Page setup",
      className: "wide",
      body: '<div class="form-row">' +
        '<div class="form-field"><label for="paperSize">Paper size</label><select id="paperSize">' +
        Object.keys(PAPER_SIZES).map((key) => '<option value="' + key + '"' + (settings.paper === key ? " selected" : "") + ">" + escapeHTML(PAPER_SIZES[key].label) + "</option>").join("") +
        "</select></div>" +
        '<div class="form-field"><label for="pageOrientation">Orientation</label><select id="pageOrientation">' +
        '<option value="portrait"' + (settings.orientation === "portrait" ? " selected" : "") + ">Portrait</option>" +
        '<option value="landscape"' + (settings.orientation === "landscape" ? " selected" : "") + ">Landscape</option>" +
        "</select></div></div>" +
        '<h3 style="margin:12px 0 2px;font-size:13px;font-weight:600">Margins (inches)</h3>' +
        '<div class="form-row">' +
        '<div class="form-field"><label for="marginTop">Top</label><input id="marginTop" type="number" min="0.25" max="2.5" step="0.05" value="' + (margins.top / 96).toFixed(2) + '"></div>' +
        '<div class="form-field"><label for="marginBottom">Bottom</label><input id="marginBottom" type="number" min="0.25" max="2.5" step="0.05" value="' + (margins.bottom / 96).toFixed(2) + '"></div>' +
        '<div class="form-field"><label for="marginLeft">Left</label><input id="marginLeft" type="number" min="0.25" max="2.5" step="0.05" value="' + (margins.left / 96).toFixed(2) + '"></div>' +
        '<div class="form-field"><label for="marginRight">Right</label><input id="marginRight" type="number" min="0.25" max="2.5" step="0.05" value="' + (margins.right / 96).toFixed(2) + '"></div>' +
        "</div>" +
        '<div class="form-field"><label for="pageBackground">Page color</label><input id="pageBackground" type="color" value="' + (settings.background || "#ffffff") + '" style="width:64px;height:38px;padding:2px;border:1px solid #c4c7c5;border-radius:5px;background:#fff"></div>',
      footer: dialogFooterButtons("", '<button class="btn text" type="button" data-page-cancel>Cancel</button><button class="btn primary" type="button" data-page-ok>Apply</button>'),
      onMount() {
        $("[data-page-cancel]").addEventListener("click", closeDialog);
        $("[data-page-ok]").addEventListener("click", () => {
          const num = (id, fallback) => clamp(Number($("#" + id).value) || fallback, 0.25, 2.5);
          activeDoc.settings = normalizeSettings({
            paper: $("#paperSize").value,
            orientation: $("#pageOrientation").value,
            margins: {
              top: num("marginTop", margins.top / 96) * 96,
              right: num("marginRight", margins.right / 96) * 96,
              bottom: num("marginBottom", margins.bottom / 96) * 96,
              left: num("marginLeft", margins.left / 96) * 96
            },
            background: $("#pageBackground").value
          });
          applyPageSettings();
          applyZoom(ui.zoomMode === "fit" ? "fit" : ui.zoom);
          saveActive();
          closeDialog();
          toast("Page setup updated");
        });
      }
    });
  }

  function estimatePageCount() {
    if (!activeDoc) return 1;
    const dims = getPageDimensions(activeDoc.settings);
    return Math.max(1, Math.ceil(doc.scrollHeight / dims.height));
  }

  function openDocDetails() {
    const words = countWords();
    const chars = countCharacters();
    const size = new Blob([JSON.stringify(activeDoc.tabs && activeDoc.tabs.length ? activeDoc.tabs : activeDoc.html || "")]).size;
    const totalComments = (activeDoc.tabs || []).reduce((total, tab) => total + (tab.comments || []).length, 0);
    showDialog({
      title: "Document details",
      body: '<dl class="details-grid">' +
        "<dt>Name</dt><dd>" + escapeHTML(activeDoc.title) + "</dd>" +
        "<dt>Type</dt><dd>Document</dd>" +
        "<dt>Size</dt><dd>" + formatBytes(size) + "</dd>" +
        "<dt>Folder</dt><dd>" + escapeHTML(activeDoc.folder || "My Drive") + "</dd>" +
        "<dt>Owner</dt><dd>You (local workspace)</dd>" +
        "<dt>Created</dt><dd>" + escapeHTML(formatDateTime(activeDoc.createdAt)) + "</dd>" +
        "<dt>Last modified</dt><dd>" + escapeHTML(formatDateTime(activeDoc.updatedAt)) + "</dd>" +
        "<dt>Words</dt><dd>" + words.toLocaleString() + "</dd>" +
        "<dt>Characters</dt><dd>" + chars.toLocaleString() + "</dd>" +
        "<dt>Comments</dt><dd>" + totalComments + "</dd>" +
        "<dt>Tabs</dt><dd>" + (activeDoc.tabs || []).length + "</dd>" +
        "<dt>Versions</dt><dd>" + (activeDoc.versions || []).length + "</dd>" +
        "</dl>",
      footer: dialogFooterButtons(
        '<button class="btn text" type="button" data-details-versions>Version history</button>',
        '<button class="btn primary" type="button" data-details-close>Close</button>'
      ),
      onMount() {
        $("[data-details-close]").addEventListener("click", closeDialog);
        $("[data-details-versions]").addEventListener("click", () => {
          closeDialog();
          openRightPanel("versions");
        });
      }
    });
  }

  function openWordCount() {
    showDialog({
      title: "Word count",
      body: '<div class="word-stats">' +
        '<div class="word-stat"><strong id="wcPages">' + estimatePageCount().toLocaleString() + '</strong><span>Pages</span></div>' +
        '<div class="word-stat"><strong id="wcWords">' + countWords().toLocaleString() + '</strong><span>Words</span></div>' +
        '<div class="word-stat"><strong id="wcChars">' + countCharacters().toLocaleString() + '</strong><span>Characters</span></div>' +
        "</div>" +
        '<p class="form-hint">Page count is approximate and depends on your browser and print settings.</p>',
      footer: dialogFooterButtons("", '<button class="btn primary" type="button" data-wc-close>Close</button>'),
      onMount() {
        $("[data-wc-close]").addEventListener("click", closeDialog);
      }
    });
  }

  function normalizeLinkURL(value) {
    let url = String(value || "").trim();
    if (!url) return "";
    if (/^(javascript|vbscript|data):/i.test(url)) return null;
    if (/^(https?:|mailto:|tel:|#)/i.test(url)) return url;
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(url)) return "mailto:" + url;
    return "https://" + url;
  }


  function ensureLinkBubble() {
    if (linkBubbleEl && document.body.contains(linkBubbleEl)) return linkBubbleEl;
    const el = document.createElement("div");
    el.id = "docLinkBubble";
    el.className = "doc-link-bubble";
    el.hidden = true;
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", "Link options");
    el.innerHTML =
      '<button type="button" class="doc-link-bubble-url" id="docLinkBubbleUrl" title="Open link"></button>' +
      '<div class="doc-link-bubble-actions">' +
        '<button type="button" class="doc-link-bubble-btn" id="docLinkBubbleOpen" title="Open link" aria-label="Open link"><span class="mi" aria-hidden="true">open_in_new</span></button>' +
        '<span class="doc-link-bubble-sep" aria-hidden="true"></span>' +
        '<button type="button" class="doc-link-bubble-btn" id="docLinkBubbleEdit" title="Edit link" aria-label="Edit link"><span class="mi" aria-hidden="true">edit</span></button>' +
        '<button type="button" class="doc-link-bubble-btn" id="docLinkBubbleCopy" title="Copy link" aria-label="Copy link"><span class="mi" aria-hidden="true">content_copy</span></button>' +
        '<button type="button" class="doc-link-bubble-btn" id="docLinkBubbleRemove" title="Remove link" aria-label="Remove link"><span class="mi" aria-hidden="true">link_off</span></button>' +
      "</div>";
    document.body.appendChild(el);
    el.addEventListener("mousedown", (event) => {
      // Keep editor selection when interacting with the bubble
      event.preventDefault();
    });
    el.querySelector("#docLinkBubbleUrl").addEventListener("click", (event) => {
      event.preventDefault();
      openActiveLinkTarget();
    });
    el.querySelector("#docLinkBubbleOpen").addEventListener("click", (event) => {
      event.preventDefault();
      openActiveLinkTarget();
    });
    el.querySelector("#docLinkBubbleEdit").addEventListener("click", (event) => {
      event.preventDefault();
      const anchor = linkBubbleAnchor;
      hideLinkBubble();
      if (!anchor || !doc.contains(anchor)) return;
      // Select the link text so the dialog edits it
      try {
        const range = document.createRange();
        range.selectNodeContents(anchor);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        savedRange = range.cloneRange();
      } catch (e) { /* ignore */ }
      openLinkDialog();
    });
    el.querySelector("#docLinkBubbleCopy").addEventListener("click", async (event) => {
      event.preventDefault();
      const href = linkBubbleAnchor ? (linkBubbleAnchor.getAttribute("href") || linkBubbleAnchor.href || "") : "";
      if (!href) return;
      const ok = await copyText(href);
      toast(ok ? "Link copied" : "Could not copy the link", ok ? "" : "error");
    });
    el.querySelector("#docLinkBubbleRemove").addEventListener("click", (event) => {
      event.preventDefault();
      const anchor = linkBubbleAnchor;
      hideLinkBubble();
      if (!anchor || !doc.contains(anchor) || !canEdit()) return;
      try {
        const range = document.createRange();
        range.selectNodeContents(anchor);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        savedRange = range.cloneRange();
        document.execCommand("unlink", false, null);
        afterEdit();
        toast("Link removed");
      } catch (e) {
        // Manual unwrap
        const parent = anchor.parentNode;
        while (anchor.firstChild) parent.insertBefore(anchor.firstChild, anchor);
        parent.removeChild(anchor);
        afterEdit();
        toast("Link removed");
      }
    });
    linkBubbleEl = el;
    return el;
  }

  function openActiveLinkTarget() {
    const anchor = linkBubbleAnchor;
    if (!anchor) return;
    const href = anchor.getAttribute("href") || anchor.href;
    if (!href) return;
    window.open(href, "_blank", "noopener,noreferrer");
  }

  function positionLinkBubble(anchor) {
    const bubble = ensureLinkBubble();
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    // Measure after showing content
    bubble.hidden = false;
    const bw = bubble.offsetWidth || 280;
    const bh = bubble.offsetHeight || 44;
    let left = rect.left + rect.width / 2 - bw / 2;
    let top = rect.bottom + 8;
    left = Math.max(12, Math.min(left, window.innerWidth - bw - 12));
    if (top + bh > window.innerHeight - 8) {
      top = Math.max(8, rect.top - bh - 8);
    }
    bubble.style.left = Math.round(left) + "px";
    bubble.style.top = Math.round(top) + "px";
  }

  function showLinkBubble(anchor) {
    if (!anchor || !doc.contains(anchor)) return;
    const href = anchor.getAttribute("href") || anchor.href || "";
    if (!href) return;
    linkBubbleAnchor = anchor;
    const bubble = ensureLinkBubble();
    const urlBtn = bubble.querySelector("#docLinkBubbleUrl");
    urlBtn.textContent = href;
    urlBtn.title = "Open " + href;
    // Edit/remove only when editable
    const editable = canEdit();
    bubble.querySelector("#docLinkBubbleEdit").hidden = !editable;
    bubble.querySelector("#docLinkBubbleRemove").hidden = !editable;
    positionLinkBubble(anchor);
  }

  function hideLinkBubble() {
    if (linkBubbleEl) linkBubbleEl.hidden = true;
    linkBubbleAnchor = null;
  }

  function openLinkDialog() {
    hideLinkBubble();
    if (!canEdit()) return;
    // Preserve selection before the dialog steals focus (Google Docs style).
    if (selectionInsideDoc()) rememberSelection();
    else restoreSelection();
    const sel = window.getSelection();
    const selectedText = sel && !sel.isCollapsed ? sel.toString() : (savedRange && !savedRange.collapsed ? savedRange.toString() : "");
    let existingAnchor = null;
    try {
      const caret = getCaretElement();
      if (caret) existingAnchor = caret.closest("a");
      if (!existingAnchor && savedRange) {
        const node = savedRange.commonAncestorContainer;
        const el = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
        if (el && el.closest) existingAnchor = el.closest("a");
      }
    } catch (e) { /* ignore */ }
    const initialURL = existingAnchor ? existingAnchor.getAttribute("href") || "" : "";
    const initialText = existingAnchor ? existingAnchor.textContent : selectedText;

    showDialog({
      title: existingAnchor ? "Edit link" : "Insert link",
      body: '<div class="form-field"><label for="linkText">Text</label><input id="linkText" type="text" value="' + escapeAttr(initialText) + '" placeholder="Text to display"></div>' +
        '<div class="form-field"><label for="linkURL">Link</label><input id="linkURL" type="url" value="' + escapeAttr(initialURL) + '" placeholder="https://example.com"></div>' +
        '<p class="form-hint">Press Enter to apply. Links open in a new tab.</p>',
      footer: dialogFooterButtons(
        existingAnchor ? '<button class="btn text" type="button" id="removeLinkBtn" style="color:#b3261e">Remove link</button>' : "",
        '<button class="btn text" type="button" data-link-cancel>Cancel</button><button class="btn primary" type="button" data-link-apply>Apply</button>'
      ),
      focus: "#linkURL",
      onMount() {
        const text = $("#linkText");
        const url = $("#linkURL");
        const apply = () => {
          const raw = url.value;
          const normalized = normalizeLinkURL(raw);
          if (normalized === null) {
            toast("That link format is not allowed.", "error");
            return;
          }
          if (!normalized) {
            toast("Enter a link first.", "error");
            return;
          }
          const label = text.value.trim() || normalized;
          closeDialog();
          setTimeout(() => applyLink(normalized, label, existingAnchor, selectedText), 20);
        };
        $("[data-link-cancel]").addEventListener("click", closeDialog);
        $("[data-link-apply]").addEventListener("click", apply);
        url.addEventListener("keydown", (event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            apply();
          }
        });
        const remove = $("#removeLinkBtn");
        if (remove) {
          remove.addEventListener("click", () => {
            closeDialog();
            setTimeout(() => {
              if (!restoreSelection()) return;
              document.execCommand("unlink", false, null);
              afterEdit();
              toast("Link removed");
            }, 20);
          });
        }
      }
    });
  }

  function applyLink(url, label, existingAnchor, selectedText) {
    if (!canEdit()) return;
    doc.focus({ preventScroll: true });
    if (!restoreSelection()) {
      // Fallback: place caret at end of doc so link still inserts
      const range = document.createRange();
      range.selectNodeContents(doc);
      range.collapse(false);
      const selFallback = window.getSelection();
      selFallback.removeAllRanges();
      selFallback.addRange(range);
      savedRange = range.cloneRange();
    }
    const sel = window.getSelection();
    const anchorText = (label || url || "").trim() || url;
    const safeURL = escapeAttr(url);
    const safeLabel = escapeHTML(anchorText);

    if (existingAnchor && document.contains(existingAnchor) && doc.contains(existingAnchor)) {
      existingAnchor.setAttribute("href", url);
      existingAnchor.setAttribute("target", "_blank");
      existingAnchor.setAttribute("rel", "noopener noreferrer");
      existingAnchor.classList.add("doc-link");
      if (anchorText && anchorText !== existingAnchor.textContent) existingAnchor.textContent = anchorText;
      afterEdit();
      toast("Link updated");
      return;
    }

    // Prefer wrapping the live selection when it matches what the user selected.
    if (sel && !sel.isCollapsed && selectedText && sel.toString() === selectedText) {
      try {
        document.execCommand("styleWithCSS", false, true);
        document.execCommand("createLink", false, url);
        // Normalize any anchors created by the browser
        const anchors = [];
        if (sel.rangeCount) {
          const r = sel.getRangeAt(0);
          const root = r.commonAncestorContainer;
          const el = root.nodeType === Node.TEXT_NODE ? root.parentElement : root;
          if (el) {
            if (el.tagName === "A") anchors.push(el);
            el.querySelectorAll && el.querySelectorAll("a").forEach((a) => anchors.push(a));
            if (el.closest) {
              const parentA = el.closest("a");
              if (parentA) anchors.push(parentA);
            }
          }
        }
        const caret = getCaretElement();
        if (caret && caret.closest) {
          const a = caret.closest("a");
          if (a) anchors.push(a);
        }
        anchors.forEach((a) => {
          if (!a || !doc.contains(a)) return;
          a.setAttribute("href", url);
          a.setAttribute("target", "_blank");
          a.setAttribute("rel", "noopener noreferrer");
          a.classList.add("doc-link");
        });
        // If createLink failed silently, fall through to insertHTML
        if (anchors.length) {
          afterEdit();
          toast("Link applied");
          return;
        }
      } catch (e) {
        // fall through
      }
    }

    // Insert a fully formed Google Docs-style link
    document.execCommand(
      "insertHTML",
      false,
      '<a class="doc-link" href="' + safeURL + '" target="_blank" rel="noopener noreferrer">' + safeLabel + "</a>"
    );
    afterEdit();
    toast("Link applied");
  }

  function openTableDialog() {
    if (!canEdit()) return;
    const rows = 10;
    const cols = 10;
    let chosen = { rows: 3, cols: 3 };
    let gridHTML = "";
    for (let r = 1; r <= rows; r++) {
      for (let c = 1; c <= cols; c++) {
        gridHTML += '<button class="table-cell-choice" type="button" data-table-cell="' + r + "," + c + '" aria-label="' + r + " rows by " + c + ' columns"></button>';
      }
    }
    showDialog({
      title: "Insert table",
      body: '<p class="dialog-copy" id="tableSizeLabel">3 × 3 table</p><div class="table-size-grid" style="grid-template-columns:repeat(10,1fr)">' + gridHTML + "</div>",
      footer: dialogFooterButtons("", '<button class="btn text" type="button" data-table-cancel>Cancel</button><button class="btn primary" type="button" data-table-insert>Insert</button>'),
      onMount() {
        const cells = $$("[data-table-cell]", dialogBody);
        const label = $("#tableSizeLabel");
        const select = (r, c) => {
          chosen = { rows: r, cols: c };
          label.textContent = r + " × " + c + " table";
          cells.forEach((cell) => {
            const [cellR, cellC] = cell.dataset.tableCell.split(",").map(Number);
            cell.classList.toggle("active", cellR <= r && cellC <= c);
          });
        };
        cells.forEach((cell) => {
          const [r, c] = cell.dataset.tableCell.split(",").map(Number);
          cell.addEventListener("mouseenter", () => select(r, c));
          cell.addEventListener("focus", () => select(r, c));
          cell.addEventListener("click", () => insertTableAtSelection(r, c));
        });
        select(chosen.rows, chosen.cols);
        $("[data-table-cancel]").addEventListener("click", closeDialog);
        $("[data-table-insert]").addEventListener("click", () => insertTableAtSelection(chosen.rows, chosen.cols));
      }
    });
  }

  function insertTableAtSelection(rows, cols) {
    if (!canEdit()) return;
    const tableId = "new-table-" + uid();
    let cells = "";
    for (let r = 0; r < rows; r++) {
      cells += "<tr>";
      for (let c = 0; c < cols; c++) cells += "<td><br></td>";
      cells += "</tr>";
    }
    const html = '<table data-new-table="' + tableId + '"><tbody>' + cells + "</tbody></table><p><br></p>";
    closeDialog();
    setTimeout(() => {
      insertHTML(html);
      const table = doc.querySelector('[data-new-table="' + tableId + '"]');
      if (table) {
        table.removeAttribute("data-new-table");
        const firstCell = table.querySelector("td");
        if (firstCell) {
          const range = document.createRange();
          range.selectNodeContents(firstCell);
          range.collapse(true);
          const sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(range);
          savedRange = range.cloneRange();
          doc.focus({ preventScroll: true });
        }
      }
      toast(rows + " × " + cols + " table inserted");
    }, 30);
  }

  function openSpecialCharacters() {
    if (!canEdit()) return;
    showDialog({
      title: "Special characters",
      className: "wide",
      body: '<p class="dialog-copy">Choose a character to insert at the cursor.</p><div class="special-grid">' +
        SPECIAL_CHARACTERS.map((char) => '<button class="special-option" type="button" data-special="' + escapeAttr(char) + '">' + escapeHTML(char) + "</button>").join("") +
        "</div>",
      footer: dialogFooterButtons("", '<button class="btn text" type="button" data-special-close>Close</button>'),
      onMount() {
        $$("[data-special]", dialogBody).forEach((button) => {
          button.addEventListener("click", () => {
            const char = button.dataset.special;
            closeDialog();
            setTimeout(() => insertHTML(escapeHTML(char)), 20);
          });
        });
        $("[data-special-close]").addEventListener("click", closeDialog);
      }
    });
  }

  function openHelpDialog() {
    showDialog({
      title: "Help",
      body: '<p class="dialog-copy">Docs is a local-first document editor. It works in your browser without an account, and you can optionally sign in and share live rooms through Supabase.</p>' +
        '<h3 style="font-size:14px;margin:16px 0 4px">Good to know</h3>' +
        '<ul style="margin:0;padding-left:20px;color:#444746;font-size:13px;line-height:21px">' +
        "<li>Documents save to this browser automatically.</li>" +
        "<li>Use the Share button to create a self-contained link.</li>" +
        "<li>Download a copy before clearing browser data.</li>" +
        "<li>Version history keeps up to " + MAX_VERSIONS + " recent versions.</li>" +
        "</ul>",
      footer: dialogFooterButtons(
        '<button class="btn text" type="button" data-help-shortcuts>Keyboard shortcuts</button>',
        '<button class="btn primary" type="button" data-help-close>Close</button>'
      ),
      onMount() {
        $("[data-help-close]").addEventListener("click", closeDialog);
        $("[data-help-shortcuts]").addEventListener("click", () => { closeDialog(); openKeyboardShortcuts(); });
      }
    });
  }

  function openKeyboardShortcuts() {
    const groups = [
      ["Essentials", [["Save", "Ctrl+S"], ["Open", "Ctrl+O"], ["New document", "Ctrl+Shift+N"], ["Print", "Ctrl+P"], ["Find and replace", "Ctrl+H"], ["Word count", "Ctrl+Shift+C"]]],
      ["Formatting", [["Bold", "Ctrl+B"], ["Italic", "Ctrl+I"], ["Underline", "Ctrl+U"], ["Strikethrough", "Alt+Shift+5"], ["Insert link", "Ctrl+K"], ["Clear formatting", "Ctrl+\\"]]],
      ["Editing", [["Undo", "Ctrl+Z"], ["Redo", "Ctrl+Y"], ["Comment", "Ctrl+Alt+M"], ["Select all", "Ctrl+A"], ["Insert page break", "Ctrl+Enter"], ["Help shortcuts", "Ctrl+/"]]]
    ];
    showDialog({
      title: "Keyboard shortcuts",
      className: "wide",
      body: '<div class="shortcut-grid">' + groups.map((group) => (
        '<div class="shortcut-group"><h3>' + group[0] + "</h3>" + group[1].map((line) => (
          '<div class="shortcut-line"><span>' + line[0] + "</span><kbd>" + line[1] + "</kbd></div>"
        )).join("") + "</div>"
      )).join("") + "</div>",
      footer: dialogFooterButtons("", '<button class="btn primary" type="button" data-shortcuts-close>Done</button>'),
      onMount() {
        $("[data-shortcuts-close]").addEventListener("click", closeDialog);
      }
    });
  }

  function openAboutDialog() {
    showDialog({
      title: "About Docs",
      body: '<p class="dialog-copy" style="margin-top:4px">Docs is a standalone document editor with a familiar, distraction-free layout. It is an independent project and is not affiliated with or endorsed by Google.</p>' +
        '<p class="dialog-copy">Built with plain HTML, CSS, and JavaScript. No frameworks and no build step. Documents are stored in this browser unless you share them in a live room.</p>' +
        '<div style="display:flex;align-items:center;gap:12px;margin-top:18px;padding:14px;border-radius:12px;background:#f6f8fb">' +
        '<span class="mi" style="font-size:34px;color:#1967d2">description</span><div><strong style="font-size:13px">Docs 1.0</strong><div style="color:#5f6368;font-size:11px;margin-top:2px">Local-first document editor</div></div></div>',
      footer: dialogFooterButtons("", '<button class="btn primary" type="button" data-about-close>Close</button>'),
      onMount() {
        $("[data-about-close]").addEventListener("click", closeDialog);
      }
    });
  }

  /* ---------------------------------------------------------- find & replace */

  function supportsHighlights() {
    return typeof Highlight === "function" && window.CSS && CSS.highlights;
  }

  function applyFindHighlights() {
    if (!supportsHighlights()) return;
    CSS.highlights.delete("find-results");
    CSS.highlights.delete("find-current");
    if (findState.ranges.length) {
      try {
        CSS.highlights.set("find-results", new Highlight(...findState.ranges.slice(0, 500)));
      } catch (error) {
        // A very large result set can fail; the editor still works without highlights.
      }
    }
    const current = findState.ranges[findState.index];
    if (current) {
      try {
        CSS.highlights.set("find-current", new Highlight(current));
      } catch (error) {
        // Ignore.
      }
    }
  }

  function clearFindHighlights() {
    if (supportsHighlights()) {
      CSS.highlights.delete("find-results");
      CSS.highlights.delete("find-current");
    }
    findState.ranges = [];
    findState.index = -1;
    findState.query = "";
    findState.open = false;
  }

  function findNodeAtOffset(nodes, offset, isEnd) {
    for (let i = 0; i < nodes.length; i++) {
      const item = nodes[i];
      if (offset >= item.start && offset <= item.end) {
        if (offset === item.end && !isEnd && i < nodes.length - 1) continue;
        return { node: item.node, offset: offset - item.start };
      }
    }
    const last = nodes[nodes.length - 1];
    return last ? { node: last.node, offset: last.node.nodeValue.length } : null;
  }

  function buildFindMatches() {
    if (supportsHighlights()) {
      CSS.highlights.delete("find-results");
      CSS.highlights.delete("find-current");
    }
    findState.ranges = [];
    findState.index = -1;
    findState.open = true;
    const query = findState.query;
    if (!query) {
      updateFindCount();
      return;
    }

    const nodes = [];
    let full = "";
    let lastBlock = null;
    const walker = document.createTreeWalker(doc, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue) return NodeFilter.FILTER_REJECT;
        if (node.parentElement && node.parentElement.closest(".page-break")) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    let node = walker.nextNode();
    while (node) {
      const block = node.parentElement && node.parentElement.closest("p,h1,h2,h3,h4,h5,h6,li,td,th,blockquote");
      if (lastBlock && block !== lastBlock) full += "\n";
      const start = full.length;
      full += node.nodeValue;
      nodes.push({ node, start, end: full.length });
      lastBlock = block || doc;
      node = walker.nextNode();
    }

    const haystack = findState.caseSensitive ? full : full.toLowerCase();
    const needle = findState.caseSensitive ? query : query.toLowerCase();
    if (!needle) {
      updateFindCount();
      return;
    }
    let position = 0;
    while (position <= haystack.length && findState.ranges.length < 1000) {
      const found = haystack.indexOf(needle, position);
      if (found === -1) break;
      const start = findNodeAtOffset(nodes, found, false);
      const end = findNodeAtOffset(nodes, found + needle.length, true);
      if (start && end) {
        try {
          const range = document.createRange();
          range.setStart(start.node, start.offset);
          range.setEnd(end.node, end.offset);
          findState.ranges.push(range);
        } catch (error) {
          // Skip a range that cannot be constructed.
        }
      }
      position = found + Math.max(needle.length, 1);
    }
    findState.index = findState.ranges.length ? 0 : -1;
    applyFindHighlights();
    updateFindCount();
    focusCurrentMatch(false);
  }

  function focusCurrentMatch(smooth = true) {
    const range = findState.ranges[findState.index];
    if (!range) return;
    if (supportsHighlights()) {
      CSS.highlights.delete("find-current");
      try {
        CSS.highlights.set("find-current", new Highlight(range));
      } catch (error) {
        // Ignore.
      }
    }
    try {
      const rect = range.getBoundingClientRect();
      const view = pageScroll.getBoundingClientRect();
      if (rect.top < view.top + 90 || rect.bottom > view.bottom - 60) {
        pageScroll.scrollBy({ top: rect.top - view.top - 170, behavior: smooth ? "smooth" : "auto" });
      }
    } catch (error) {
      // Ignore.
    }
  }

  function updateFindCount() {
    const count = $("#findCount");
    if (!count) return;
    if (!findState.ranges.length) {
      count.textContent = findState.query ? "0/0" : "0/0";
    } else {
      count.textContent = (findState.index + 1) + "/" + findState.ranges.length;
    }
  }

  function stepFind(direction) {
    if (!findState.ranges.length) {
      buildFindMatches();
      return;
    }
    findState.index = (findState.index + direction + findState.ranges.length) % findState.ranges.length;
    updateFindCount();
    focusCurrentMatch();
    applyFindHighlights();
  }

  function replaceCurrentMatch() {
    if (!canEdit()) return;
    if (!findState.ranges.length) {
      toast("No matches to replace.");
      return;
    }
    const replacement = $("#replaceInput") ? $("#replaceInput").value : "";
    const range = findState.ranges[findState.index];
    const previousIndex = findState.index;
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    doc.focus({ preventScroll: true });
    if (replacement) {
      document.execCommand("insertText", false, replacement);
    } else {
      document.execCommand("delete", false, null);
    }
    afterEdit();
    buildFindMatches();
    if (findState.ranges.length) {
      findState.index = Math.min(previousIndex, findState.ranges.length - 1);
      updateFindCount();
      applyFindHighlights();
      focusCurrentMatch(false);
    }
    const findInput = $("#findInput");
    if (findInput) findInput.focus({ preventScroll: true });
  }

  function replaceAllMatches() {
    if (!canEdit()) return;
    if (!findState.ranges.length) {
      toast("No matches to replace.");
      return;
    }
    const replacement = $("#replaceInput") ? $("#replaceInput").value : "";
    const ranges = findState.ranges.slice();
    const count = ranges.length;
    const sel = window.getSelection();
    doc.focus({ preventScroll: true });
    for (let i = ranges.length - 1; i >= 0; i--) {
      const range = ranges[i];
      sel.removeAllRanges();
      sel.addRange(range);
      if (replacement) {
        document.execCommand("insertText", false, replacement);
      } else {
        document.execCommand("delete", false, null);
      }
    }
    afterEdit();
    buildFindMatches();
    toast(count.toLocaleString() + (count === 1 ? " match replaced" : " matches replaced"));
    const findInput = $("#findInput");
    if (findInput) findInput.focus({ preventScroll: true });
  }

  function openFindDialog() {
    findState.open = true;
    findState.query = "";
    findState.index = -1;
    findState.ranges = [];
    showDialog({
      title: "Find and replace",
      className: "wide",
      modeless: true,
      body: '<div class="find-bar"><input id="findInput" type="search" placeholder="Find" aria-label="Find"><span class="find-count" id="findCount">0/0</span>' +
        '<div class="find-actions"><button class="icon-btn flat" type="button" id="findPrev" aria-label="Previous match"><span class="mi">keyboard_arrow_up</span></button>' +
        '<button class="icon-btn flat" type="button" id="findNext" aria-label="Next match"><span class="mi">keyboard_arrow_down</span></button></div></div>' +
        '<div class="form-field"><label for="replaceInput">Replace with</label><input id="replaceInput" type="text" placeholder="Replacement"></div>' +
        '<label style="display:flex;align-items:center;gap:7px;color:#444746;font-size:12px;margin-top:4px"><input id="findCase" type="checkbox"> Match case</label>',
      footer: dialogFooterButtons(
        '<button class="btn text" type="button" id="replaceAllBtn">Replace all</button>',
        '<button class="btn" type="button" id="replaceBtn">Replace</button><button class="btn primary" type="button" id="findDone">Done</button>'
      ),
      focus: "#findInput",
      onMount() {
        const findInput = $("#findInput");
        const replaceInput = $("#replaceInput");
        const caseInput = $("#findCase");
        const refresh = () => {
          findState.query = findInput.value;
          findState.caseSensitive = caseInput.checked;
          buildFindMatches();
        };
        findInput.addEventListener("input", refresh);
        caseInput.addEventListener("change", refresh);
        findInput.addEventListener("keydown", (event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            stepFind(event.shiftKey ? -1 : 1);
          }
        });
        replaceInput.addEventListener("keydown", (event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            replaceCurrentMatch();
          }
        });
        $("#findNext").addEventListener("click", () => stepFind(1));
        $("#findPrev").addEventListener("click", () => stepFind(-1));
        $("#replaceBtn").addEventListener("click", replaceCurrentMatch);
        $("#replaceAllBtn").addEventListener("click", replaceAllMatches);
        $("#findDone").addEventListener("click", closeDialog);
        findInput.focus();
      }
    });
  }

  /* ---------------------------------------------------------------- download */

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function exportedDocumentHTML() {
    const margins = activeDoc.settings.margins;
    const css = [
      "html,body{margin:0;padding:0;background:#fff;color:#1f1f1f}",
      "body{font-family:Arial,'Helvetica Neue',Helvetica,sans-serif;font-size:11pt;line-height:1.15}",
      ".page-content{padding:" + (margins.top / 96) + "in " + (margins.right / 96) + "in " + (margins.bottom / 96) + "in " + (margins.left / 96) + "in;max-width:8.5in;margin:0 auto;box-sizing:border-box}",
      ".page-content p{min-height:1.15em;margin:0}",
      ".page-content h1{font-size:20pt;font-weight:400;margin:0}.page-content h2{font-size:16pt;font-weight:400;margin:0}.page-content h3{font-size:14pt;font-weight:400;margin:0}.page-content h4{font-size:12pt;margin:0}",
      ".page-content .doc-title{font-size:26pt;margin:0 0 3pt}.page-content .doc-subtitle{font-size:15pt;color:#5f6368;margin:0 0 10pt}",
      ".page-content ul,.page-content ol{margin:0;padding-left:1.65em}.page-content li{min-height:1.15em}",
      ".page-content blockquote{margin:0 0 0 40px}.page-content a{color:#1155cc}",
      ".page-content img{max-width:100%;height:auto}.page-content table{width:100%;border-collapse:collapse}.page-content td,.page-content th{border:1px solid #5f6368;padding:4px 6px;vertical-align:top}",
      ".page-content .page-break{page-break-after:always;break-after:page;height:0;overflow:hidden;color:transparent}",
      ".page-content ul.checklist{list-style:none;padding-left:0}.page-content ul.checklist li{position:relative;padding-left:28px}.page-content ul.checklist li::before{content:'☐';position:absolute;left:4px}.page-content ul.checklist li.checked::before{content:'☑'}",
      "@page{margin:0}"
    ].join("\n");
    return '<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + escapeHTML(activeDoc.title) +
      "</title><style>" + css + "</style></head><body><div class=\"page-content\">" + sanitizeHTML(doc.innerHTML) +
      "</div></body></html>";
  }

  function htmlToMarkdown(root) {
    const lines = [];
    const inline = (node) => {
      if (node.nodeType === Node.TEXT_NODE) return node.nodeValue || "";
      if (node.nodeType !== Node.ELEMENT_NODE) return "";
      const tag = node.tagName.toLowerCase();
      const inner = Array.from(node.childNodes).map(inline).join("");
      if (tag === "strong" || tag === "b") return "**" + inner + "**";
      if (tag === "em" || tag === "i") return "*" + inner + "*";
      if (tag === "del" || tag === "s" || tag === "strike") return "~~" + inner + "~~";
      if (tag === "a") return "[" + inner + "](" + (node.getAttribute("href") || "") + ")";
      if (tag === "br") return "\n";
      if (tag === "img") return "![" + (node.getAttribute("alt") || "image") + "](" + (node.getAttribute("src") || "") + ")";
      return inner;
    };
    Array.from(root.childNodes).forEach((node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        if (node.nodeValue.trim()) lines.push(node.nodeValue.trim());
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const tag = node.tagName.toLowerCase();
      if (/^h[1-6]$/.test(tag)) {
        lines.push("#".repeat(Number(tag.slice(1))) + " " + inline(node).trim());
        lines.push("");
      } else if (tag === "hr") {
        lines.push("---", "");
      } else if (tag === "ul" || tag === "ol") {
        const isCheck = node.classList.contains("checklist");
        Array.from(node.children).forEach((li, idx) => {
          const prefix = isCheck ? (li.classList.contains("checked") ? "- [x] " : "- [ ] ") : (tag === "ol" ? (idx + 1) + ". " : "- ");
          lines.push(prefix + inline(li).trim());
        });
        lines.push("");
      } else if (tag === "blockquote") {
        lines.push("> " + inline(node).trim(), "");
      } else {
        const txt = inline(node).trim();
        if (txt) lines.push(txt, "");
      }
    });
    return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  }

  function markdownToHTML(md) {
    const lines = String(md || "").split(/\r?\n/);
    let html = "";
    let inList = null;
    const closeList = () => {
      if (inList) {
        html += "</" + inList + ">";
        inList = null;
      }
    };
    const inline = (s) => escapeHTML(s)
      .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
      .replace(/\*(.+?)\*/g, "<i>$1</i>")
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
    lines.forEach((raw) => {
      const line = raw.trimEnd();
      const heading = line.match(/^(#{1,4})\s+(.*)$/);
      if (heading) {
        closeList();
        const lvl = heading[1].length;
        html += "<h" + lvl + ">" + inline(heading[2]) + "</h" + lvl + ">";
      } else if (/^[-*_]{3,}$/.test(line.trim())) {
        closeList();
        html += "<hr>";
      } else if (/^[-*]\s+\[( |x|X)\]\s+(.*)$/.test(line)) {
        const m = line.match(/^[-*]\s+\[( |x|X)\]\s+(.*)$/);
        if (inList !== "ul") { closeList(); html += '<ul class="checklist">'; inList = "ul"; }
        html += '<li' + (m[1].toLowerCase() === "x" ? ' class="checked"' : "") + ">" + inline(m[2]) + "</li>";
      } else if (/^[-*]\s+(.*)$/.test(line)) {
        if (inList !== "ul") { closeList(); html += "<ul>"; inList = "ul"; }
        html += "<li>" + inline(line.replace(/^[-*]\s+/, "")) + "</li>";
      } else if (/^\d+\.\s+(.*)$/.test(line)) {
        if (inList !== "ol") { closeList(); html += "<ol>"; inList = "ol"; }
        html += "<li>" + inline(line.replace(/^\d+\.\s+/, "")) + "</li>";
      } else if (!line.trim()) {
        closeList();
      } else {
        closeList();
        html += "<p>" + inline(line) + "</p>";
      }
    });
    closeList();
    return html || "<p><br></p>";
  }

  function downloadAs(kind) {
    saveActive();
    const base = slugifyFilename(activeDoc.title);
    if (kind === "txt") {
      downloadBlob(new Blob([doc.innerText || doc.textContent || ""], { type: "text/plain;charset=utf-8" }), base + ".txt");
    } else if (kind === "md") {
      downloadBlob(new Blob([htmlToMarkdown(doc)], { type: "text/markdown;charset=utf-8" }), base + ".md");
    } else if (kind === "doc") {
      const html = exportedDocumentHTML();
      downloadBlob(new Blob([html], { type: "application/msword" }), base + ".doc");
    } else {
      downloadBlob(new Blob([exportedDocumentHTML()], { type: "text/html;charset=utf-8" }), base + ".html");
    }
    toast("Download started");
  }

  /* ------------------------------------------------------------------ images */

  function readFileAsDataURL(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = reject;
      image.src = src;
    });
  }

  async function processImageFile(file) {
    if (!file || !file.type.startsWith("image/")) {
      toast("Choose an image file.", "error");
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      toast("That image is too large. Choose one under 12 MB.", "error");
      return;
    }
    try {
      let dataURL = await readFileAsDataURL(file);
      let displayWidth = 0;
      if (file.type !== "image/svg+xml" && file.type !== "image/gif") {
        const image = await loadImage(dataURL);
        const maxWidth = 1400;
        const scale = Math.min(1, maxWidth / image.naturalWidth);
        const width = Math.round(image.naturalWidth * scale);
        const height = Math.round(image.naturalHeight * scale);
        if (file.size > 350 * 1024 || scale < 1) {
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(image, 0, 0, width, height);
          const isPNG = file.type === "image/png";
          dataURL = canvas.toDataURL(isPNG ? "image/png" : "image/jpeg", 0.87);
        }
        const contentWidth = Math.max(120, doc.clientWidth - parseFloat(getComputedStyle(doc).paddingLeft) - parseFloat(getComputedStyle(doc).paddingRight));
        displayWidth = Math.min(image.naturalWidth, contentWidth);
      }
      const alt = escapeAttr(file.name.replace(/\.[^.]+$/, "") || "Inserted image");
      const widthStyle = displayWidth ? "width:" + Math.round(displayWidth) + "px;max-width:100%;" : "max-width:100%;";
      const html = '<img src="' + escapeAttr(dataURL) + '" alt="' + alt + '" style="' + widthStyle + '">';
      restoreSelection();
      insertHTML(html);
      toast("Image inserted");
    } catch (error) {
      toast("Could not insert that image.", "error");
    }
  }

  function chooseImage() {
    if (!canEdit()) return;
    rememberSelection();
    imageInput.value = "";
    imageInput.click();
  }

  async function importDocumentFile(file) {
    if (!file) return;
    try {
      const text = await file.text();
      const title = file.name.replace(/\.[^.]+$/, "") || "Imported document";
      let html;
      if (/\.html?$/i.test(file.name) || file.type === "text/html") {
        const parser = new DOMParser();
        const parsed = parser.parseFromString(text, "text/html");
        html = sanitizeHTML(parsed.body.innerHTML) || "<p><br></p>";
      } else if (/\.md$/i.test(file.name)) {
        html = sanitizeHTML(markdownToHTML(text));
      } else {
        html = "<p>" + escapeHTML(text).replace(/\r?\n/g, "<br>") + "</p>";
      }
      createNewDoc({ title, html });
      toast("Imported “" + file.name + "”");
    } catch (error) {
      toast("Could not import that file.", "error");
    } finally {
      documentInput.value = "";
    }
  }

  /* ----------------------------------------------------------------- actions */

  function transformSelectedText(mode) {
    if (!canEdit()) return;
    if (!selectionInsideDoc()) restoreSelection();
    const sel = window.getSelection();
    if (!sel || !selectionInsideDoc() || sel.isCollapsed) {
      toast("Select some text first.");
      return;
    }
    const text = sel.toString();
    let result = text;
    if (mode === "upper") result = text.toUpperCase();
    else if (mode === "lower") result = text.toLowerCase();
    else if (mode === "title") {
      result = text.replace(/\b\w+/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
    } else if (mode === "clean") {
      result = text.replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim();
    } else if (mode === "sort") {
      result = text.split(/\r?\n/).sort((a, b) => a.localeCompare(b)).join("\n");
    }
    document.execCommand("insertText", false, result);
    afterEdit();
  }

  function applyListStyle(spec) {
    if (!canEdit()) return;
    if (!restoreSelection() && !selectionInsideDoc()) doc.focus();
    const [tag, styleType] = spec.split(":");
    const cmd = tag === "ol" ? "insertOrderedList" : "insertUnorderedList";
    let list = getCaretList();
    if (!list || list.tagName.toLowerCase() !== tag) {
      document.execCommand("styleWithCSS", false, true);
      document.execCommand(cmd, false, null);
      list = getCaretList();
    }
    if (list) {
      list.classList.remove("checklist");
      list.style.listStyleType = styleType;
    }
    afterEdit();
    closePopover();
  }

  function handleAction(action) {
    if (!action) return;
    closePopover();
    switch (action) {
      case "new-doc":
        createNewDoc();
        closeRightPanel();
        toast("New document created");
        break;
      case "open-doc":
        showDocsDialog();
        break;
      case "make-copy": {
        saveActive();
        const copy = normalizeDoc({
          ...activeDoc,
          id: uid(),
          title: activeDoc.title + " (copy)",
          createdAt: Date.now(),
          updatedAt: Date.now(),
          versions: []
        }, activeDoc.title + " (copy)");
        db.docs[copy.id] = copy;
        persistDB();
        loadDoc(copy.id);
        toast("Copy created");
        break;
      }
      case "share-doc":
        openShareDialog();
        break;
      case "copy-share-link":
        if (collab && collab.session && activeDoc.roomCode) {
          copyText(roomInviteLink(activeDoc.roomCode)).then((ok) => {
            toast(ok ? "Invite link copied" : "Could not copy the invite link", ok ? "" : "error");
          });
        } else {
          toast("Create a room to get a live invite link.");
          openShareDialog();
        }
        break;
      case "version-history":
        saveActive();
        openRightPanel("versions");
        break;
      case "rename-doc":
        titleInput.focus();
        titleInput.select();
        break;
      case "move-doc":
        openMoveDialog();
        break;
      case "trash-doc": {
        const id = activeDoc.id;
        const title = activeDoc.title;
        openConfirm({
          title: "Move to trash?",
          message: "“" + title + "” will be removed from this browser. This cannot be undone.",
          confirmLabel: "Move to trash",
          danger: true,
          onConfirm: () => {
            deleteDocById(id);
            closeRightPanel();
          }
        });
        break;
      }
      case "download-html":
        downloadAs("html");
        break;
      case "download-txt":
        downloadAs("txt");
        break;
      case "download-md":
        downloadAs("md");
        break;
      case "download-doc":
        downloadAs("doc");
        break;
      case "print":
        saveActive();
        closeDialog();
        setTimeout(() => window.print(), 80);
        break;
      case "page-setup":
        openPageSetupDialog();
        break;
      case "doc-details":
        openDocDetails();
        break;
      case "cut":
        cutSelection();
        break;
      case "copy":
        copySelection();
        break;
      case "paste":
        pasteFromClipboard();
        break;
      case "select-all":
        selectAllDocument();
        break;
      case "find":
        openFindDialog();
        break;
      case "toggle-print-layout":
        togglePrintLayout();
        break;
      case "toggle-ruler":
        toggleRuler();
        break;
      case "toggle-outline":
        toggleOutline();
        break;
      case "toggle-header-collapse":
        toggleHeaderCollapse();
        break;
      case "toggle-spellcheck":
        toggleSpellcheck();
        break;
      case "zoom-50":
        applyZoom(50);
        break;
      case "zoom-75":
        applyZoom(75);
        break;
      case "zoom-100":
        applyZoom(100);
        break;
      case "zoom-125":
        applyZoom(125);
        break;
      case "zoom-fit":
        applyZoom("fit");
        break;
      case "fullscreen":
        toggleFullscreen();
        break;
      case "font-size-dec":
        stepFontSize(-1);
        break;
      case "font-size-inc":
        stepFontSize(1);
        break;
      case "insert-image":
        chooseImage();
        break;
      case "insert-link":
        openLinkDialog();
        break;
      case "add-comment":
        requestComment();
        break;
      case "insert-table":
        openTableDialog();
        break;
      case "insert-hr":
        insertHTML("<hr><p><br></p>");
        break;
      case "insert-date": {
        const d = new Date().toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
        insertHTML(escapeHTML(d));
        break;
      }
      case "insert-toc": {
        const headings = $$("h1,h2,h3,h4", doc).filter((h) => !h.classList.contains("doc-title"));
        if (!headings.length) {
          toast("Add headings to your document first to build a table of contents.");
          break;
        }
        const toc = headings.map((h) => {
          const lvl = Number(h.tagName.slice(1));
          const txt = (h.innerText || h.textContent || "").trim() || "Untitled";
          return '<p style="margin-left:' + ((lvl - 1) * 18) + 'px;color:#1155cc">' + escapeHTML(txt) + "</p>";
        }).join("");
        insertHTML(toc + "<p><br></p>");
        break;
      }
      case "insert-page-break":
        insertPageBreak();
        break;
      case "insert-special":
        openSpecialCharacters();
        break;
      case "word-count":
        openWordCount();
        break;
      case "save-now":
        saveActive({ snapshot: true });
        toast("Saved");
        break;
      case "clear-data":
        clearLocalData();
        break;
      case "start-call":
        showCallDialog();
        break;
      case "present-tab":
        toggleFullscreen();
        break;
      case "addons":
        openAddonsDialog();
        break;
      case "ext-uppercase":
        transformSelectedText("upper");
        break;
      case "ext-lowercase":
        transformSelectedText("lower");
        break;
      case "ext-titlecase":
        transformSelectedText("title");
        break;
      case "ext-clean-spaces":
        transformSelectedText("clean");
        break;
      case "ext-sort-lines":
        transformSelectedText("sort");
        break;
      case "help":
        openUtilityTab("help");
        break;
      case "keyboard-shortcuts":
        openKeyboardShortcuts();
        break;
      case "about":
        openAboutDialog();
        break;
      case "toggle-checklist":
        toggleChecklist();
        break;
      case "insert-checklist-sample":
        insertHTML('<ul class="checklist"><li>Item 1</li><li>Item 2</li></ul><p><br></p>');
        break;
      default:
        break;
    }
  }

  function stepFontSize(delta) {
    if (!canEdit()) return;
    if (!restoreSelection() && !selectionInsideDoc()) doc.focus();
    const cur = Math.round(currentFontSize()) || 11;
    const next = clamp(cur + delta, 1, 96);
    applyFontSize(next);
  }

  function toggleHeaderCollapse() {
    ui.headerCollapsed = !ui.headerCollapsed;
    app.classList.toggle("header-collapsed", ui.headerCollapsed);
    if (collapseHeaderIcon) collapseHeaderIcon.textContent = ui.headerCollapsed ? "keyboard_arrow_down" : "keyboard_arrow_up";
    if (collapseHeaderBtn) {
      collapseHeaderBtn.setAttribute("aria-pressed", ui.headerCollapsed ? "true" : "false");
      collapseHeaderBtn.setAttribute("data-tooltip", ui.headerCollapsed ? "Show the menus (Ctrl+Shift+F)" : "Hide the menus (Ctrl+Shift+F)");
    }
    persistUI();
    syncAllMenuChecks();
  }

  function openAddonsDialog() {
    showDialog({
      title: "Add-ons & built-in tools",
      body: '<p class="dialog-copy">This standalone build includes local text tools and companion utilities that work without external accounts:</p>' +
        '<ul style="margin:0;padding-left:20px;color:#444746;font-size:13px;line-height:22px">' +
        "<li><strong>Extensions menu:</strong> Case conversion, whitespace cleanup, line sorting, and Markdown export.</li>" +
        "<li><strong>Side panel:</strong> Local Keep notes, Tasks checklist, and Calendar date tools.</li>" +
        "<li><strong>Menus search:</strong> Press <code>Alt+/</code> or click <strong>Menus</strong> to jump to any action.</li>" +
        "</ul>",
      footer: dialogFooterButtons("", '<button class="btn primary" type="button" data-addons-close>Done</button>'),
      onMount() {
        $("[data-addons-close]").addEventListener("click", closeDialog);
      }
    });
  }

  function togglePrintLayout() {
    ui.printLayout = !ui.printLayout;
    app.classList.toggle("hide-print-layout", !ui.printLayout);
    persistUI();
    syncAllMenuChecks();
  }

  function toggleRuler() {
    ui.showRuler = !ui.showRuler;
    $("#rulerDock").hidden = !ui.showRuler;
    app.classList.toggle("hide-ruler", !ui.showRuler);
    persistUI();
    syncAllMenuChecks();
  }

  function toggleOutline() {
    ui.outline = !ui.outline;
    outlinePanel.hidden = !ui.outline;
    if (showOutlineBtn) showOutlineBtn.hidden = ui.outline;
    if (ui.outline) {
      renderTabs();
      updateOutline();
    }
    persistUI();
    syncAllMenuChecks();
  }

  function toggleSpellcheck() {
    ui.spellcheck = !ui.spellcheck;
    doc.spellcheck = ui.spellcheck;
    const spellBtn = $("#spellcheckBtn");
    if (spellBtn) spellBtn.setAttribute("aria-pressed", ui.spellcheck ? "true" : "false");
    persistUI();
    syncAllMenuChecks();
    toast(ui.spellcheck ? "Spellcheck on" : "Spellcheck off");
  }

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      if (document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(() => {
          toast("Full screen is not available in this browser.", "error");
        });
      } else {
        toast("Full screen is not available in this browser.", "error");
      }
    } else if (document.exitFullscreen) {
      document.exitFullscreen();
    }
  }

  function selectAllDocument() {
    doc.focus();
    const range = document.createRange();
    range.selectNodeContents(doc);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    savedRange = range.cloneRange();
    updateToolbarState();
  }

  async function copySelection() {
    if (!selectionInsideDoc()) restoreSelection();
    const sel = window.getSelection();
    const text = sel && selectionInsideDoc() ? sel.toString() : "";
    if (!text) {
      toast("Select some text to copy.");
      return;
    }
    const ok = await copyText(text);
    toast(ok ? "Copied" : "Could not copy text", ok ? "" : "error");
  }

  async function cutSelection() {
    if (!canEdit()) return;
    if (!selectionInsideDoc()) restoreSelection();
    const sel = window.getSelection();
    if (!sel || !selectionInsideDoc() || sel.isCollapsed) {
      toast("Select some text to cut.");
      return;
    }
    const text = sel.toString();
    const range = sel.getRangeAt(0).cloneRange();
    const ok = await copyText(text);
    if (!ok) {
      toast("Could not cut text", "error");
      return;
    }
    range.deleteContents();
    if (selectionInsideDoc()) {
      const current = window.getSelection();
      current.removeAllRanges();
      current.addRange(range);
      savedRange = range.cloneRange();
    }
    afterEdit();
    toast("Cut");
  }

  async function pasteFromClipboard() {
    if (!canEdit()) return;
    try {
      const text = await navigator.clipboard.readText();
      if (!text) return;
      restoreSelection();
      document.execCommand("insertText", false, text);
      afterEdit();
    } catch (error) {
      toast("Use Ctrl+V to paste in this browser.");
    }
  }

  function insertPageBreak() {
    if (!canEdit()) return;
    insertHTML('<div class="page-break" contenteditable="false"><span>Page break</span></div><p><br></p>');
  }

  function clearLocalData() {
    openConfirm({
      title: "Clear all local data?",
      message: "This removes every document, comment, version, and setting stored in this browser. This cannot be undone.",
      confirmLabel: "Clear everything",
      danger: true,
      onConfirm: () => {
        try {
          localStorage.removeItem(DB_KEY);
          localStorage.removeItem(UI_KEY);
        } catch (error) {
          // Reloading still resets the in-memory experience.
        }
        location.reload();
      }
    });
  }

  function togglePaintFormat() {
    if (paintMode) {
      paintMode = false;
      paintStyle = null;
      doc.style.cursor = "";
      $("#paintFormatBtn").setAttribute("aria-pressed", "false");
      toast("Paint format off");
      return;
    }
    const el = getCaretElement();
    if (!el) {
      toast("Place the cursor in formatted text first.");
      return;
    }
    const computed = getComputedStyle(el);
    paintStyle = {
      fontFamily: computed.fontFamily,
      fontSize: computed.fontSize,
      fontWeight: computed.fontWeight,
      fontStyle: computed.fontStyle,
      color: computed.color,
      textDecorationLine: computed.textDecorationLine
    };
    if (computed.backgroundColor && computed.backgroundColor !== "rgba(0, 0, 0, 0)") {
      paintStyle.backgroundColor = computed.backgroundColor;
    }
    paintMode = true;
    doc.style.cursor = "copy";
    $("#paintFormatBtn").setAttribute("aria-pressed", "true");
    toast("Paint format: select text to apply the copied style.");
  }

  function applyPaintFormat() {
    if (!paintMode || !paintStyle) return;
    if (editingMode !== "editing") {
      paintMode = false;
      paintStyle = null;
      doc.style.cursor = "";
      $("#paintFormatBtn").setAttribute("aria-pressed", "false");
      return;
    }
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !selectionInsideDoc()) return;
    const styles = paintStyle;
    paintMode = false;
    paintStyle = null;
    doc.style.cursor = "";
    $("#paintFormatBtn").setAttribute("aria-pressed", "false");
    if (wrapSelectionWithStyle(styles)) {
      afterEdit();
      toast("Formatting applied");
    }
  }

  function showCallDialog() {
    showDialog({
      title: "Start a call",
      body: '<p class="dialog-copy">Video calling needs a real-time backend. This standalone build focuses on the document editor and keeps everything local.</p>' +
        '<p class="dialog-copy">You can still share the document using the Share button or download a copy to present.</p>',
      footer: dialogFooterButtons("", '<button class="btn primary" type="button" data-call-close>Got it</button>'),
      onMount() {
        $("[data-call-close]").addEventListener("click", closeDialog);
      }
    });
  }

  /* ------------------------------------------------------------- ruler drag */

  function bindRulerDrag() {
    const handles = [
      { el: leftMarginHandle, side: "left" },
      { el: rightMarginHandle, side: "right" }
    ];

    handles.forEach(({ el, side }) => {
      el.addEventListener("pointerdown", (event) => {
        if (!activeDoc) return;
        event.preventDefault();
        const dims = getPageDimensions(activeDoc.settings);
        const margins = activeDoc.settings.margins;
        const startX = event.clientX;
        const startMargin = side === "left" ? margins.left : margins.right;
        const scale = Math.max(0.1, (Number(ui.zoom) || 100) / 100);
        el.classList.add("dragging");
        el.setPointerCapture(event.pointerId);

        const move = (moveEvent) => {
          const delta = (moveEvent.clientX - startX) / scale;
          if (side === "left") {
            activeDoc.settings.margins.left = clamp(startMargin + delta, 24, dims.width - activeDoc.settings.margins.right - 96);
          } else {
            activeDoc.settings.margins.right = clamp(startMargin - delta, 24, dims.width - activeDoc.settings.margins.left - 96);
          }
          applyPageSettings();
        };
        const end = () => {
          el.classList.remove("dragging");
          el.removeEventListener("pointermove", move);
          el.removeEventListener("pointerup", end);
          el.removeEventListener("pointercancel", end);
          saveActive();
          setSaveState("saved");
        };
        el.addEventListener("pointermove", move);
        el.addEventListener("pointerup", end);
        el.addEventListener("pointercancel", end);
      });
    });
  }

  /* ------------------------------------------------------------ table editing */

  function focusCell(cell) {
    if (!cell) return;
    const range = document.createRange();
    range.selectNodeContents(cell);
    range.collapse(true);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    savedRange = range.cloneRange();
    doc.focus({ preventScroll: true });
  }

  function moveTableCell(backward) {
    const el = getCaretElement();
    const cell = el ? el.closest("td,th") : null;
    if (!cell) return false;
    const table = cell.closest("table");
    if (!table) return false;
    const cells = Array.from(table.querySelectorAll("td,th"));
    const index = cells.indexOf(cell);
    let target = null;
    if (backward) {
      target = index > 0 ? cells[index - 1] : null;
    } else if (index < cells.length - 1) {
      target = cells[index + 1];
    } else {
      const row = cell.parentElement;
      const newRow = row.cloneNode(true);
      newRow.querySelectorAll("td,th").forEach((item) => { item.innerHTML = "<br>"; });
      row.parentElement.appendChild(newRow);
      target = newRow.querySelector("td,th");
    }
    if (!target) return true;
    focusCell(target);
    return true;
  }

  function setCaretFromPoint(x, y) {
    let range = null;
    if (document.caretRangeFromPoint) {
      range = document.caretRangeFromPoint(x, y);
    } else if (document.caretPositionFromPoint) {
      const position = document.caretPositionFromPoint(x, y);
      if (position) {
        range = document.createRange();
        range.setStart(position.offsetNode, position.offset);
        range.collapse(true);
      }
    }
    if (range && doc.contains(range.startContainer)) {
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      savedRange = range.cloneRange();
    }
  }

  /* ----------------------------------------------------------------- events */

  function handleDelegatedClick(event) {
    const trigger = event.target.closest("[data-popover]");
    if (trigger) {
      event.preventDefault();
      openPopover(trigger.dataset.popover, trigger);
      return;
    }

    const actionEl = event.target.closest("[data-action]");
    if (actionEl && actionEl.dataset.action) {
      event.preventDefault();
      handleAction(actionEl.dataset.action);
      return;
    }

    const commandEl = event.target.closest("[data-command]");
    if (commandEl && commandEl.dataset.command) {
      event.preventDefault();
      runCommand(commandEl.dataset.command);
      return;
    }

    const color = event.target.closest("[data-color]");
    if (color) {
      event.preventDefault();
      const panel = color.closest("[data-color-mode]");
      applyTextColor(panel ? panel.dataset.colorMode : "foreColor", color.dataset.color);
      return;
    }

    const colorReset = event.target.closest("[data-color-reset]");
    if (colorReset) {
      event.preventDefault();
      applyTextColor(colorReset.dataset.colorReset, colorReset.dataset.colorReset === "hiliteColor" ? "transparent" : "#000000");
      return;
    }

    const font = event.target.closest("[data-font]");
    if (font) {
      event.preventDefault();
      applyFontFamily(font.dataset.font);
      return;
    }

    const size = event.target.closest("[data-size]");
    if (size) {
      event.preventDefault();
      applyFontSize(Number(size.dataset.size));
      return;
    }

    const style = event.target.closest("[data-style]");
    if (style) {
      event.preventDefault();
      applyTextStyle(style.dataset.style);
      return;
    }

    const spacing = event.target.closest("[data-spacing]");
    if (spacing) {
      event.preventDefault();
      applyLineSpacing(Number(spacing.dataset.spacing));
      return;
    }

    const space = event.target.closest("[data-space]");
    if (space) {
      event.preventDefault();
      adjustParagraphSpacing(space.dataset.space);
      return;
    }

    const zoom = event.target.closest("[data-zoom]");
    if (zoom) {
      event.preventDefault();
      applyZoom(zoom.dataset.zoom === "fit" ? "fit" : Number(zoom.dataset.zoom));
      closePopover();
      return;
    }

    const editing = event.target.closest("[data-editing]");
    if (editing) {
      event.preventDefault();
      applyEditingMode(editing.dataset.editing);
      closePopover();
      if (editing.dataset.editing === "editing") {
        setTimeout(() => doc.focus(), 30);
      }
      return;
    }

    const listStyle = event.target.closest("[data-list-style]");
    if (listStyle) {
      event.preventDefault();
      applyListStyle(listStyle.dataset.listStyle);
      return;
    }

    if (activePopover && !event.target.closest(".popover") && !event.target.closest("[data-tab-menu]")) closePopover();
  }

  function navigatePopover(event) {
    if (!activePopover) return;
    const panel = document.getElementById(activePopover);
    if (!panel) return;
    const focusables = $$('button:not([disabled]), input:not([disabled])', panel).filter((el) => el.offsetParent !== null);
    if (!focusables.length) return;
    const current = document.activeElement;
    let index = focusables.indexOf(current);
    event.preventDefault();
    if (index === -1) {
      focusables[0].focus();
      return;
    }
    index = (index + (event.key === "ArrowDown" ? 1 : -1) + focusables.length) % focusables.length;
    focusables[index].focus();
  }

  function bindEvents() {
    document.addEventListener("click", handleDelegatedClick);

    document.addEventListener("mousedown", (event) => {
      if (event.target.closest(".toolbar, .menubar, .top-actions, .companion-rail")) rememberSelection();
    }, true);

    $("#toolbar").addEventListener("mousedown", (event) => {
      if (event.target.closest("button")) {
        rememberSelection();
        event.preventDefault();
      } else if (event.target.closest("#sizeInput")) {
        rememberSelection();
      }
    });

    document.addEventListener("selectionchange", () => {
      if (selectionInsideDoc()) {
        const sel = window.getSelection();
        if (pendingFontSize && !isPendingFontCaret(sel)) {
          pendingFontSize = null;
          pendingFontRange = null;
        }
        if (sel && sel.rangeCount) savedRange = sel.getRangeAt(0).cloneRange();
        updateToolbarState();
      }
    });

    titleInput.addEventListener("input", () => {
      if (!activeDoc) return;
      if (collab && collab.session && collab.session.role === "viewer") {
        titleInput.value = activeDoc.title;
        return;
      }
      updateTitleWidth();
      activeDoc.title = titleInput.value.trim() || "Untitled document";
      updateBrowserTitle(activeDoc.title);
      scheduleSave();
    });
    titleInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        titleInput.blur();
      } else if (event.key === "Escape") {
        titleInput.value = activeDoc.title;
        titleInput.blur();
      }
    });
    titleInput.addEventListener("blur", () => {
      if (!activeDoc) return;
      const clean = titleInput.value.trim() || "Untitled document";
      titleInput.value = clean;
      activeDoc.title = clean;
      updateTitleWidth();
      updateBrowserTitle(clean);
      saveActive();
    });

    starBtn.addEventListener("click", () => {
      if (!activeDoc) return;
      activeDoc.starred = !activeDoc.starred;
      updateStarButton();
      saveActive();
      toast(activeDoc.starred ? "Added to starred" : "Removed from starred");
    });
    $("#moveBtn").addEventListener("click", openMoveDialog);
    $("#shareBtn").addEventListener("click", openShareDialog);
    if (collabChip) collabChip.addEventListener("click", openShareDialog);
    $("#brandHome").addEventListener("click", () => showDocsDialog());

    $("#commentsBtn").addEventListener("click", () => {
      if (!rightPanel.hidden && rightPanelTitle.textContent === "Comments") {
        closeRightPanel();
      } else {
        openRightPanel("comments");
      }
    });

    $$(".companion-btn[data-companion]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mode = btn.dataset.companion;
        const titleMap = { calendar: "Calendar", keep: "Keep notes", tasks: "Tasks", contacts: "Contacts", maps: "Maps" };
        if (!rightPanel.hidden && rightPanelTitle.textContent === titleMap[mode]) {
          closeRightPanel();
        } else {
          openRightPanel(mode);
        }
      });
    });

    if (showOutlineBtn) showOutlineBtn.addEventListener("click", toggleOutline);
    $("#closeOutlineBtn").addEventListener("click", () => {
      ui.outline = false;
      outlinePanel.hidden = true;
      if (showOutlineBtn) showOutlineBtn.hidden = false;
      persistUI();
      syncAllMenuChecks();
    });
    $("#closeRightPanelBtn").addEventListener("click", closeRightPanel);
    if (collapseHeaderBtn) collapseHeaderBtn.addEventListener("click", toggleHeaderCollapse);

    if (sizeInput) {
      let dirty = false;
      const commitFontSize = () => {
        if (!dirty) return;
        dirty = false;
        const parsed = Number(sizeInput.value);
        if (!Number.isInteger(parsed) || parsed < 1 || parsed > 96) {
          sizeInput.value = String(Math.round(currentFontSize()));
          toast("Choose a whole-number font size from 1 to 96.", "error");
          return;
        }
        applyFontSize(parsed);
        sizeInput.value = String(parsed);
      };
      sizeInput.addEventListener("input", () => {
        dirty = true;
      });
      sizeInput.addEventListener("change", commitFontSize);
      sizeInput.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          commitFontSize();
          doc.focus({ preventScroll: true });
        } else if (event.key === "Escape") {
          dirty = false;
          closePopover();
          restoreSelection();
          updateToolbarState();
          doc.focus({ preventScroll: true });
        }
      });
    }

    const menusSearchInput = $("#menusSearchInput");
    if (menusSearchInput) {
      menusSearchInput.addEventListener("input", (event) => buildMenusSearchList(event.target.value));
      menusSearchInput.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          const first = $("#menusSearchList .menu-item");
          if (first) {
            event.preventDefault();
            first.click();
          }
        }
      });
    }

    outlineList.addEventListener("click", (event) => {
      const button = event.target.closest("[data-outline-index]");
      if (button) scrollToOutline(Number(button.dataset.outlineIndex));
    });

    tabsList.addEventListener("click", (event) => {
      const select = event.target.closest("[data-tab-select]");
      if (select) {
        switchTab(select.dataset.tabSelect);
        return;
      }
      const menu = event.target.closest("[data-tab-menu]");
      if (menu) {
        openPopover("tabMenu", menu);
        if (activePopover === "tabMenu") tabMenuTargetId = menu.dataset.tabMenu;
      }
    });
    tabsList.addEventListener("dblclick", (event) => {
      const select = event.target.closest("[data-tab-select]");
      if (!select) return;
      event.preventDefault();
      openRenameTabDialog(select.dataset.tabSelect);
    });
    tabsList.addEventListener("dragstart", (event) => {
      const row = event.target.closest(".tab-row");
      if (!row) return;
      draggingTabId = row.dataset.tabId;
      row.classList.add("dragging");
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = "move";
        try { event.dataTransfer.setData("text/plain", draggingTabId); } catch (error) {}
      }
    });
    tabsList.addEventListener("dragover", (event) => {
      if (!draggingTabId) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
      const row = event.target.closest(".tab-row");
      tabsList.querySelectorAll(".tab-drop-before, .tab-drop-after").forEach((item) => {
        item.classList.remove("tab-drop-before", "tab-drop-after");
      });
      if (!row || row.dataset.tabId === draggingTabId) return;
      const rect = row.getBoundingClientRect();
      const after = event.clientY > rect.top + rect.height / 2;
      row.classList.add(after ? "tab-drop-after" : "tab-drop-before");
    });
    tabsList.addEventListener("drop", (event) => {
      if (!draggingTabId) return;
      event.preventDefault();
      const row = event.target.closest(".tab-row");
      const after = Boolean(row && row.classList.contains("tab-drop-after"));
      const dragId = draggingTabId;
      draggingTabId = null;
      tabsList.querySelectorAll(".dragging, .tab-drop-before, .tab-drop-after").forEach((item) => {
        item.classList.remove("dragging", "tab-drop-before", "tab-drop-after");
      });
      if (row) {
        reorderTab(dragId, row.dataset.tabId, after);
      } else {
        const rows = tabsList.querySelectorAll(".tab-row");
        const last = rows[rows.length - 1];
        if (last) reorderTab(dragId, last.dataset.tabId, true);
      }
      renderTabs();
    });
    tabsList.addEventListener("dragend", () => {
      draggingTabId = null;
      tabsList.querySelectorAll(".dragging, .tab-drop-before, .tab-drop-after").forEach((item) => {
        item.classList.remove("dragging", "tab-drop-before", "tab-drop-after");
      });
    });
    $("#addTabBtn").addEventListener("click", addTab);
    $("#tabMenu").addEventListener("click", (event) => {
      const button = event.target.closest("[data-tab-action]");
      if (!button || !tabMenuTargetId) return;
      const action = button.dataset.tabAction;
      const targetId = tabMenuTargetId;
      closePopover();
      if (action === "rename") openRenameTabDialog(targetId);
      else if (action === "duplicate") duplicateTab(targetId);
      else if (action === "move-up") moveTab(targetId, -1);
      else if (action === "move-down") moveTab(targetId, 1);
      else if (action === "delete") deleteTab(targetId);
    });

    $("#paintFormatBtn").addEventListener("click", togglePaintFormat);
    $("#fontSearch").addEventListener("input", (event) => buildFontList(event.target.value));

    $("#dialogCloseBtn").addEventListener("click", closeDialog);
    dialog.addEventListener("close", () => {
      if (findState.open) clearFindHighlights();
      activeDialog = null;
      shareDialogOpen = false;
      partyDialogOpen = false;
    });

    doc.addEventListener("input", () => {
      convertPendingFontTags();
      updateOutline();
      updateCommentDot();
      updateToolbarState();
      detectCommand();
      scheduleSave();
    });

    doc.addEventListener("keyup", updateToolbarState);
    doc.addEventListener("mouseup", () => {
      applyPaintFormat();
      updateToolbarState();
    });

    doc.addEventListener("keydown", (event) => {
      if (commandState.active && event.key === "Escape") {
        hideCommandMenu();
        event.preventDefault();
        return;
      }
      if (commandState.active && event.key === "Enter") {
        event.preventDefault();
        const matches = COMMANDS.filter((command) => command.label.slice(1).toLowerCase().startsWith(commandState.typed.toLowerCase()));
        if (matches.length) executeCommandFromMenu(matches[0].id, commandState.args);
        else hideCommandMenu();
        doc.focus({ preventScroll: true });
        return;
      }
      if (event.key === "Escape" && paintMode) {
        paintMode = false;
        paintStyle = null;
        doc.style.cursor = "";
        $("#paintFormatBtn").setAttribute("aria-pressed", "false");
        return;
      }
      if (event.key === "Tab" && !event.ctrlKey && !event.altKey && !event.metaKey) {
        if (moveTableCell(event.shiftKey)) {
          event.preventDefault();
          return;
        }
        if (getCaretList()) {
          event.preventDefault();
          runCommand(event.shiftKey ? "outdent" : "indent");
          return;
        }
        event.preventDefault();
        insertHTML("&emsp;&emsp;");
        return;
      }
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        insertPageBreak();
        return;
      }
    });

    doc.addEventListener("paste", (event) => {
      const files = event.clipboardData ? Array.from(event.clipboardData.files || []) : [];
      const image = files.find((file) => file.type.startsWith("image/"));
      if (image) {
        event.preventDefault();
        rememberSelection();
        processImageFile(image);
        return;
      }
      const html = event.clipboardData ? event.clipboardData.getData("text/html") : "";
      if (html) {
        event.preventDefault();
        const clean = sanitizePastedHTML(html);
        document.execCommand("insertHTML", false, clean);
        afterEdit();
      }
    });

    doc.addEventListener("dragover", (event) => {
      if (event.dataTransfer && Array.from(event.dataTransfer.types || []).includes("Files")) {
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
      }
    });

    doc.addEventListener("drop", (event) => {
      const files = event.dataTransfer ? Array.from(event.dataTransfer.files || []) : [];
      const image = files.find((file) => file.type.startsWith("image/"));
      if (!image) return;
      event.preventDefault();
      setCaretFromPoint(event.clientX, event.clientY);
      rememberSelection();
      processImageFile(image);
    });

    document.addEventListener("mousedown", (event) => {
      if (!linkBubbleEl || linkBubbleEl.hidden) return;
      if (event.target.closest(".doc-link-bubble")) return;
      if (event.target.closest && event.target.closest("a") && doc.contains(event.target.closest("a"))) return;
      hideLinkBubble();
    }, true);

    doc.addEventListener("click", (event) => {
      const anchor = event.target.closest(".comment-anchor");
      if (anchor) {
        focusComment(anchor.dataset.commentId);
      }
      const link = event.target.closest("a");
      if (link && doc.contains(link) && (link.getAttribute("href") || link.href)) {
        // Ctrl/Cmd+click always opens immediately (Google Docs shortcut)
        if (event.ctrlKey || event.metaKey) {
          event.preventDefault();
          event.stopPropagation();
          hideLinkBubble();
          window.open(link.getAttribute("href") || link.href, "_blank", "noopener,noreferrer");
          return;
        }
        // Plain click: show the link popup under the text (Google Docs behavior)
        event.preventDefault();
        showLinkBubble(link);
        return;
      } else if (!event.target.closest(".doc-link-bubble")) {
        hideLinkBubble();
      }
      const checkItem = event.target.closest(".checklist > li");
      if (checkItem) {
        const rect = checkItem.getBoundingClientRect();
        if (event.clientX - rect.left < 28) {
          event.preventDefault();
          if (!canEdit()) return;
          checkItem.classList.toggle("checked");
          afterEdit();
        }
      }
    });

    imageInput.addEventListener("change", () => {
      const file = imageInput.files && imageInput.files[0];
      imageInput.value = "";
      if (file) processImageFile(file);
    });

    documentInput.addEventListener("change", () => {
      const file = documentInput.files && documentInput.files[0];
      if (file) importDocumentFile(file);
    });

    document.addEventListener("keydown", (event) => {
      if (activePopover && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
        navigatePopover(event);
        return;
      }
      if (event.key === "Escape") {
        if (linkBubbleEl && !linkBubbleEl.hidden) {
          hideLinkBubble();
          event.preventDefault();
          return;
        }
        if (activePopover) {
          closePopover();
          event.preventDefault();
          return;
        }
        if (paintMode) {
          paintMode = false;
          paintStyle = null;
          doc.style.cursor = "";
          $("#paintFormatBtn").setAttribute("aria-pressed", "false");
          return;
        }
        if (dialog.open) {
          event.preventDefault();
          closeDialog();
          return;
        }
      }

      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      const inField = event.target.matches("input, textarea, select");

      if (mod && event.shiftKey && !event.altKey && key === "n" && !inField) {
        event.preventDefault();
        createNewDoc();
        toast("New document created");
        return;
      }
      if (mod && event.altKey && key === "n") {
        event.preventDefault();
        createNewDoc();
        toast("New document created");
        return;
      }
      if (mod && event.altKey && key === "m") {
        event.preventDefault();
        requestComment();
        return;
      }
      if (mod && event.shiftKey && key === "c") {
        event.preventDefault();
        openWordCount();
        return;
      }
      if (event.altKey && !mod && key === "/") {
        event.preventDefault();
        const menusBtn = $("#menusBtn");
        if (menusBtn) openPopover("menusSearchMenu", menusBtn);
        return;
      }
      if (mod && event.shiftKey && !event.altKey) {
        if (key === "f") {
          event.preventDefault();
          toggleHeaderCollapse();
          return;
        }
        if (key === "7" && !inField) {
          event.preventDefault();
          runCommand("insertOrderedList");
          return;
        }
        if (key === "8" && !inField) {
          event.preventDefault();
          runCommand("insertUnorderedList");
          return;
        }
        if (key === "9" && !inField) {
          event.preventDefault();
          toggleChecklist();
          return;
        }
        if (key === "l" && !inField) {
          event.preventDefault();
          runCommand("justifyLeft");
          return;
        }
        if (key === "e" && !inField) {
          event.preventDefault();
          runCommand("justifyCenter");
          return;
        }
        if (key === "r" && !inField) {
          event.preventDefault();
          runCommand("justifyRight");
          return;
        }
        if (key === "j" && !inField) {
          event.preventDefault();
          runCommand("justifyFull");
          return;
        }
        if ((event.key === "," || event.key === "<") && !inField) {
          event.preventDefault();
          stepFontSize(-1);
          return;
        }
        if ((event.key === "." || event.key === ">") && !inField) {
          event.preventDefault();
          stepFontSize(1);
          return;
        }
      }
      if (mod && !event.altKey) {
        if (key === "s") {
          event.preventDefault();
          saveActive({ snapshot: true });
          toast("Saved");
          return;
        }
        if (key === "o") {
          event.preventDefault();
          showDocsDialog();
          return;
        }
        if (key === "k" && !inField) {
          event.preventDefault();
          openLinkDialog();
          return;
        }
        if (key === "p") {
          event.preventDefault();
          saveActive();
          setTimeout(() => window.print(), 40);
          return;
        }
        if (key === "f" && !event.shiftKey) {
          event.preventDefault();
          openFindDialog();
          return;
        }
        if (key === "h") {
          event.preventDefault();
          openFindDialog();
          return;
        }
        if (key === "/") {
          event.preventDefault();
          openKeyboardShortcuts();
          return;
        }
        if (key === "\\" && !inField) {
          event.preventDefault();
          clearFormatting();
          return;
        }
        if (event.key === "[" && !inField) {
          event.preventDefault();
          runCommand("outdent");
          return;
        }
        if (event.key === "]" && !inField) {
          event.preventDefault();
          runCommand("indent");
          return;
        }
      }
      if (event.altKey && event.shiftKey && event.key === "5" && !inField) {
        event.preventDefault();
        runCommand("strikeThrough");
      }
    });

    let resizeTimer = null;
    window.addEventListener("resize", () => {
      closePopover();
      updateTitleWidth();
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (ui.zoomMode === "fit") applyZoom("fit");
        updateVerticalRuler();
      }, 120);
    });

    pageScroll.addEventListener("scroll", () => {
      hideLinkBubble();
      closePopover();
      updateVerticalRuler();
    }, { passive: true });
    page.addEventListener("mousedown", (event) => {
      if (event.target === page && editingMode === "editing") {
        setTimeout(() => doc.focus({ preventScroll: true }), 0);
      }
    });
    window.addEventListener("beforeunload", () => saveActive());
    window.addEventListener("pagehide", () => saveActive());
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) saveActive();
    });
    window.addEventListener("hashchange", () => {
      if (location.hash.startsWith("#share=")) importSharedFromHash();
      else if (location.hash.startsWith("#join=")) importJoinFromHash();
    });

    gameCloseBtn.addEventListener("click", closeGamePlayer);
    gameFullscreenBtn.addEventListener("click", toggleGameFullscreen);
    if (gameFavoriteBtn) gameFavoriteBtn.addEventListener("click", toggleActiveGameFavorite);
    gamePartyBtn.addEventListener("click", async () => {
      const game = activePartyGameId ? gameById(activePartyGameId) : null;
      if (!game || !game.partyMode) return;
      if (!collab || !collab.session) {
        toast("Create a room first, then invite people to play together.");
        openShareDialog();
        return;
      }
      const party = currentParty();
      const member = partySelf(party);
      if (party && party.gameId === game.id && !member) {
        try {
          await collab.joinParty();
          toast("Joined the party");
        } catch (error) {
          toast(error.message || "Could not join the party.", "error");
        }
        renderPartyBar();
        updateGamePartyControls();
        return;
      }
      if (!party) {
        if (collab.session.role !== "owner") {
          toast("Only the document owner can start a party.");
          return;
        }
        try {
          await collab.startParty({ gameId: game.id, gameName: game.name, maxPlayers: game.maxPlayers });
          toast("Party created. Invite one friend, then start the game.");
        } catch (error) {
          toast(error.message || "Could not start the party.", "error");
        }
        renderPartyBar();
        updateGamePartyControls();
      }
    });
    gamePartyLive.addEventListener("click", openShareDialog);
    gamePartyEndBtn.addEventListener("click", async () => {
      if (!collab || !collab.session) return;
      openConfirm({
        title: "End this party?",
        message: "Everyone will return to the normal game. The document stays shared.",
        confirmLabel: "End party",
        danger: true,
        onConfirm: async () => {
          try {
            await collab.endParty();
            toast("Party ended");
          } catch (error) {
            toast(error.message || "Could not end the party.", "error");
          }
        }
      });
    });
    gameFrame.addEventListener("load", () => {
      gameFrameReady = true;
      syncPartyContext(true);
    });
    window.addEventListener("message", (event) => {
      if (!gameFrame || event.source !== gameFrame.contentWindow) return;
      const data = event.data;
      if (!data || typeof data !== "object") return;
      if (data.type === "paperdocs:ready" || data.type === "paperdocs:request-context") {
        syncPartyContext(true);
        return;
      }
      if (data.type !== "paperdocs:state") return;
      const party = currentParty();
      if (!gameFrameReady || !party || party.status !== "playing" || party.gameId !== activePartyGameId) return;
      const member = partySelf(party);
      if (!member) return;
      const payload = data.payload && typeof data.payload === "object" ? data.payload : {};
      if (!payload.state || typeof payload.state !== "object" || Array.isArray(payload.state)) return;
      partyPushPending = {
        partyId: party.id,
        gameId: party.gameId,
        game: payload.state,
        scores: payload.scores
      };
      schedulePartyPush();
    });
    document.addEventListener("fullscreenchange", () => {
      app.classList.toggle("game-fullscreen", Boolean(document.fullscreenElement));
    });
    if (gamesSearch) gamesSearch.addEventListener("input", renderGamesGrid);
    if (gamesPartyFilter) gamesPartyFilter.addEventListener("change", renderGamesGrid);
    const gamesClearRecent = $("#gamesClearRecent");
    if (gamesClearRecent) {
      gamesClearRecent.addEventListener("click", () => {
        ui.recentGames = [];
        persistUI();
        renderGamesGrid();
      });
    }
  const gamesClearSearch = $("#gamesClearSearch");
  if (gamesClearSearch) {
    gamesClearSearch.addEventListener("click", () => {
      if (!gamesSearch) return;
      gamesSearch.value = "";
      if (gamesPartyFilter) gamesPartyFilter.value = "all";
      renderGamesGrid();
      gamesSearch.focus();
    });
  }
    bindRulerDrag();
    $("#toolbar").addEventListener("mousedown", (event) => {
      if (event.target.closest("button")) event.preventDefault();
    });
  }

  /* ------------------------------------------------------------------- init */

  async function init() {
    loadDB();
    loadUI();
    activeDoc = db.docs[db.activeId] || Object.values(db.docs)[0];
    db.activeId = activeDoc.id;
    bindEvents();
    bindCollabEvents();
    buildPalettes();
    buildFontList("");
    buildSizeList();
    loadDoc(activeDoc.id);
    refreshGameRegistry();
    applyUI();
    updateStorageUsed();
    updateCollabUI();
    try {
      document.execCommand("defaultParagraphSeparator", false, "p");
    } catch (error) {
      // Older browsers may not support this command.
    }
    const joinedFromLink = await importJoinFromHash();
    if (!joinedFromLink) await resumeCollabRoom();
    await importSharedFromHash();
    updateCollabUI();
  }

  /* ------------------------------------------------------------ command palette */
  const COMMANDS = [
    { id: "help", label: "#help", detail: "Open the command reference", usage: "#help" },
    { id: "games", label: "#games", detail: "Open the Games tab", usage: "#games" },
    { id: "friends", label: "#friends", detail: "Open Profile (includes Friends)", usage: "#friends" },
    { id: "profile", label: "#profile", detail: "Open your Profile page", usage: "#profile" },
    { id: "settings", label: "#settings", detail: "Open Settings", usage: "#settings" },
    { id: "passwords", label: "#passwords", detail: "Open your encrypted password vault", usage: "#passwords" },
    { id: "share", label: "#share", detail: "Create or manage a live room", usage: "#share" },
    { id: "join", label: "#join", detail: "Join a live room by code", usage: "#join ABC123" },
    { id: "leave", label: "#leave", detail: "Leave the current live room", usage: "#leave" }
  ];

  function hideCommandMenu() {
    const panel = $("#commandMenu");
    const layer = $("#popoverLayer");
    if (panel) panel.classList.remove("open");
    if (layer) layer.classList.remove("open");
    commandState = { active: false, node: null, start: 0, end: 0, typed: "", args: "" };
    activePopover = null;
    activePopoverAnchor = null;
  }

  function showCommandMenu(rect, typed, args = "") {
    const panel = $("#commandMenu");
    const layer = $("#popoverLayer");
    const list = $("#commandList");
    if (!panel || !layer || !list) return;
    const needle = typed.toLowerCase();
    const matches = COMMANDS.filter((command) => command.label.slice(1).toLowerCase().includes(needle));
    list.innerHTML = matches.map((command) => {
      const name = command.label.slice(1);
      const index = name.toLowerCase().indexOf(needle);
      const marked = needle
        ? name.slice(0, index) + "<mark>" + name.slice(index, index + needle.length) + "</mark>" + name.slice(index + needle.length)
        : name;
      const extra = args && command.id === "join" ? ' <span class="command-arg">' + escapeHTML(args) + "</span>" : "";
      return '<button class="command-item" type="button" data-command-id="' + escapeAttr(command.id) + '" role="menuitem">' +
        '<span class="mi command-icon">terminal</span>' +
        '<span class="command-label"><span class="command-hash">#</span>' + marked + extra + '</span>' +
        '<span class="command-detail">' + escapeHTML(command.detail) + "</span>" +
        "</button>";
    }).join("") || '<div class="command-empty">No matching commands</div>';
    $$(".command-item").forEach((item) => {
      item.addEventListener("click", (event) => {
        event.preventDefault();
        executeCommandFromMenu(item.dataset.commandId, args);
      });
    });
    const panelWidth = Math.min(320, Math.max(180, window.innerWidth - 16));
    const panelLeft = Math.min(
      Math.max(8, Math.round(rect.left)),
      Math.max(8, window.innerWidth - panelWidth - 8)
    );
    panel.style.left = panelLeft + "px";
    panel.style.top = Math.round(rect.bottom + 6) + "px";
    panel.style.width = panelWidth + "px";
    panel.classList.add("open");
    layer.classList.add("open");
    commandState.active = true;
    commandState.typed = typed;
    activePopover = "commandMenu";
    activePopoverAnchor = null;
  }

  function detectCommand() {
    if (editingMode !== "editing" || !selectionInsideDoc()) { hideCommandMenu(); return; }
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) { hideCommandMenu(); return; }
    let textNode = sel.anchorNode;
    let offset = sel.anchorOffset;
    if (textNode.nodeType !== Node.TEXT_NODE) {
      const child = textNode.childNodes[offset];
      if (child && child.nodeType === Node.TEXT_NODE) { textNode = child; offset = 0; }
      else { hideCommandMenu(); return; }
    }
    const text = textNode.nodeValue || "";
    const before = text.slice(0, offset);
    const match = before.match(/(^|\s)#([a-zA-Z][a-zA-Z-]*)(?:\s+([a-zA-Z0-9-]*))?$/);
    if (!match) { hideCommandMenu(); return; }
    const typed = match[2];
    const args = match[3] || "";
    const start = match.index + match[1].length;
    const rect = sel.getRangeAt(0).getBoundingClientRect();
    showCommandMenu({ left: rect.left, bottom: rect.bottom }, typed, args);
    commandState.node = textNode;
    commandState.start = start;
    commandState.end = offset;
    commandState.args = args;
  }

  function removeTypedCommand() {
    const { node, start, end } = commandState;
    if (!node) return;
    const sel = window.getSelection();
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, end);
    sel.removeAllRanges();
    sel.addRange(range);
    document.execCommand("delete", false, null);
  }

  async function executeCommandFromMenu(commandId, argValue = "") {
    if (!commandState.active) return;
    const args = String(argValue || commandState.args || "").trim();
    removeTypedCommand();
    hideCommandMenu();
    doc.focus({ preventScroll: true });

    if (commandId === "help") {
      openUtilityTab("help");
      return;
    }
    if (commandId === "games") {
      openGamesTab();
      return;
    }
    if (["friends", "profile", "settings", "passwords"].includes(commandId)) {
      openUtilityTab(commandId === "friends" ? "profile" : commandId);
      return;
    }
    if (commandId === "share") {
      openShareDialog();
      return;
    }
    if (commandId === "join") {
      if (!args) {
        toast("Add a room code, for example #join ABC123");
        openShareDialog();
        setTimeout(() => {
          const input = $("#joinRoomInput");
          if (input) input.focus();
        }, 80);
        return;
      }
      try {
        await joinSharedRoom(args);
      } catch (error) {
        toast(describeCollabError(error, "Could not join that room."), "error");
      }
      return;
    }
    if (commandId === "leave") {
      if (!collab || !collab.session) {
        toast("You are not in a shared room.");
        return;
      }
      await leaveSharedRoom();
    }
  }

  /* ------------------------------------------------------------ special tabs */
  const UTILITY_PAGES = {
    help: { title: "Help", element: "helpView" },
    profile: { title: "Profile", element: "profileView" },
    settings: { title: "Settings", element: "settingsView" },
    passwords: { title: "Passwords", element: "passwordsView" }
  };

  function openUtilityTab(type) {
    const page = UTILITY_PAGES[type];
    if (!activeDoc || !page) return;
    if (partyPageLockedForCurrentUser()) {
      toast("The party owner has locked navigation to their current page.");
      return;
    }
    let utilityTab = (activeDoc.tabs || []).find((tab) => tab.type === type);
    if (!utilityTab) {
      saveActive();
      utilityTab = normalizeTab({ title: page.title, html: "", comments: [], type }, (activeDoc.tabs || []).length);
      activeDoc.tabs = activeDoc.tabs || [];
      activeDoc.tabs.push(utilityTab);
    }
    utilityTab.title = page.title;
    if (activeDoc.activeTabId === utilityTab.id) {
      renderView();
      return;
    }
    switchTab(utilityTab.id);
    saveActive();
  }

  async function joinPartyFromInvite(invite) {
    if (!window.PaperDocsAuth || !window.PaperDocsAuth.user) {
      throw new Error("Sign in before accepting party invitations.");
    }
    if (!collab) throw new Error("Party joining is unavailable.");
    const lobbyOnly = invite.game_id === PARTY_LOBBY_GAME_ID;
    let game = lobbyOnly ? null : gameById(invite.game_id);
    if (!lobbyOnly && !game) {
      await refreshGameRegistry();
      game = gameById(invite.game_id);
    }
    if (!lobbyOnly && !game) throw new Error("That game is no longer installed in this library.");
    if (!invite.room_code || !invite.party_id) throw new Error("This invitation is missing its party details.");
    await joinSharedRoom(invite.room_code);
    await collab.joinParty();
    try {
      await window.PaperDocsFriends.respondPartyInvite(invite.id, true);
    } catch (error) {
      await collab.leaveParty();
      throw error;
    }
    if (game) {
      openGamePlayer(game);
      toast("Joined " + game.name + " with your friend");
    } else {
      toast("Joined the party lobby");
    }
  }

  async function joinPartyFromRequest(request) {
    if (!window.PaperDocsAuth || !window.PaperDocsAuth.user) {
      throw new Error("Sign in before joining a party.");
    }
    if (!collab) throw new Error("Party joining is unavailable.");
    const lobbyOnly = request.game_id === PARTY_LOBBY_GAME_ID;
    let game = lobbyOnly ? null : gameById(request.game_id);
    if (!lobbyOnly && !game) {
      await refreshGameRegistry();
      game = gameById(request.game_id);
    }
    if (!lobbyOnly && !game) throw new Error("That game is no longer installed in this library.");
    if (!request.room_code || !request.party_id) throw new Error("This party request is missing its party details.");
    await joinSharedRoom(request.room_code);
    await collab.joinParty();
    try {
      await window.PaperDocsFriends.completePartyJoinRequest(request.id);
    } catch (error) {
      await collab.leaveParty();
      throw error;
    }
    if (game) {
      openGamePlayer(game);
      toast("Joined " + game.name + " with your friend");
    } else {
      toast("Joined the party lobby");
    }
  }

  async function ensurePartyRoom() {
    if (!collab) throw new Error("Party joining is unavailable.");
    if (!collab.session && activeDoc && activeDoc.roomCode) await resumeCollabRoom();
    if (!collab.session) {
      saveActive();
      const lobbyDocument = makeDoc("Party lobby");
      db.docs[lobbyDocument.id] = lobbyDocument;
      db.activeId = lobbyDocument.id;
      persistDB();
      loadDoc(lobbyDocument.id);
      openUtilityTab("profile");
      await createSharedRoom();
    }
    if (!collab.session || collab.session.role !== "owner") {
      throw new Error("You need to host a shared document room to create a party.");
    }
  }

  async function acceptPartyStartRequest(request) {
    if (!window.PaperDocsAuth || !window.PaperDocsAuth.user) {
      throw new Error("Sign in before accepting party requests.");
    }
    let party = currentParty();
    let startedParty = false;
    if (party) {
      if (party.status !== "lobby" || !collab.session || collab.session.role !== "owner" ||
          party.hostAccountId !== window.PaperDocsAuth.user.id) {
        throw new Error("End your current party before accepting this request.");
      }
    } else {
      await ensurePartyRoom();
      party = await collab.startParty({
        gameId: PARTY_LOBBY_GAME_ID,
        gameName: "Party lobby",
        maxPlayers: 0
      });
      startedParty = true;
    }

    try {
      await window.PaperDocsFriends.acceptPartyStartRequest(
        request.id,
        collab.session.code,
        party.id
      );
    } catch (error) {
      if (startedParty) {
        try {
          await collab.endParty();
        } catch (cleanupError) {
          console.error("Could not clean up the new party after accepting the request failed.", cleanupError);
        }
      }
      throw error;
    }
    toast("Party lobby started. Your friend can join from Party activity.");
    return true;
  }

  async function inviteFriendToParty(friendId) {
    let party = currentParty();
    let startedParty = false;
    if (party) {
      const user = window.PaperDocsAuth && window.PaperDocsAuth.user;
      const isOwner = Boolean(collab.session && collab.session.role === "owner" &&
        user && party.hostAccountId === user.id);
      const isAllowedMember = Boolean(partySelf(party) &&
        party.settings && party.settings.allowMemberInvites);
      if (party.status !== "lobby" || !collab.session || (!isOwner && !isAllowedMember)) {
        throw new Error("The party owner has disabled member invitations.");
      }
    } else {
      await ensurePartyRoom();
      party = await collab.startParty({
        gameId: PARTY_LOBBY_GAME_ID,
        gameName: "Party lobby",
        maxPlayers: 0
      });
      startedParty = true;
    }
    try {
      await window.PaperDocsFriends.sendPartyInvite(friendId, collab.session.code, party.id);
    } catch (error) {
      if (startedParty) {
        try {
          await collab.endParty();
        } catch (cleanupError) {
          console.error("Could not clean up the new party after sending the invitation failed.", cleanupError);
        }
      }
      throw error;
    }
    return true;
  }

  async function endPartyFromFriends() {
    if (!collab || !collab.session || collab.session.role !== "owner") {
      throw new Error("Only the party host can end this party.");
    }
    await collab.endParty();
    toast("Party ended");
  }

  function openPartySettingsDialog() {
    const party = currentParty();
    const user = window.PaperDocsAuth && window.PaperDocsAuth.user;
    if (!party || !collab || !collab.session || collab.session.role !== "owner" ||
        !user || party.hostAccountId !== user.id) {
      toast("Only the party owner can change party settings.", "error");
      return;
    }

    const limitOptions = [0, 2, 3, 4, 5, 8, 10, 20, 50, 100];
    if (!limitOptions.includes(party.maxPlayers)) limitOptions.push(party.maxPlayers);
    limitOptions.sort((a, b) => a - b);
    const limitOptionsHtml = limitOptions.map((limit) =>
      '<option value="' + limit + '"' + (party.maxPlayers === limit ? " selected" : "") + ">" +
        (limit === 0 ? "Unlimited" : limit + " members") + "</option>"
    ).join("");
    const settings = party.settings || {};
    const toggle = (id, title, description, checked) =>
      '<label class="settings-toggle"><input id="' + id + '" type="checkbox"' + (checked ? " checked" : "") + ">" +
      '<span class="settings-toggle-copy"><strong>' + title + "</strong><small>" + description + "</small></span></label>";
    const membersHtml = party.members.filter((member) => member.id !== collab.clientId).map((member) =>
      '<div class="party-friend-row"><strong>' + escapeHTML(member.name || "Guest") +
      '</strong><button class="hub-button danger" type="button" data-remove-party-member="' +
      escapeAttr(member.id) + '">Remove</button></div>'
    ).join("") || '<p class="hub-empty">No other members to remove.</p>';

    showDialog({
      title: "Party settings",
      className: "party-settings-dialog",
      body: '<p class="dialog-copy">Control who can join, invite, browse, and use remote play in your party.</p>' +
        '<label class="settings-label" for="partyMemberLimit">Member limit</label>' +
        '<select class="settings-select" id="partyMemberLimit">' + limitOptionsHtml + "</select>" +
        toggle("partyPageLock", "Follow my page", "Party members follow your page and cannot navigate away while locked.", settings.pageLock) +
        toggle("partyMemberInvites", "Allow members to invite", "Party members can invite their own friends.", settings.allowMemberInvites) +
        toggle("partyRequireApproval", "Approve join requests", "When off, requests are accepted automatically while the lobby is open.", settings.requireJoinApproval !== false) +
        toggle("partyAllowScreen", "Allow screen viewing", "Members can request to watch a screen you explicitly share.", settings.allowScreenViewing !== false) +
        toggle("partyAllowControl", "Allow shared controls", "Members can request shared keyboard control in supported games.", settings.allowRemoteControl !== false) +
        '<h3 class="settings-label">Party members</h3><div class="party-friend-list">' + membersHtml + "</div>" +
        (activeDoc && activeDoc.roomCode === collab.session.code
          ? ""
          : '<p class="hub-footnote">Page lock follows tabs in the shared room document. Open that document before enabling it.</p>'),
      footer: '<div class="footer-right"><button class="btn text" type="button" data-dialog-close>Cancel</button>' +
        '<button class="btn primary" type="button" id="savePartySettings">Save settings</button></div>',
      onMount() {
        dialogBody.querySelectorAll("[data-remove-party-member]").forEach((button) => {
          button.addEventListener("click", async () => {
            if (!window.confirm("Remove " + (party.members.find((member) => member.id === button.dataset.removePartyMember)?.name || "this member") + " from the room and party?")) return;
            button.disabled = true;
            try {
              await collab.removeMember(button.dataset.removePartyMember);
              openPartySettingsDialog();
            } catch (error) {
              toast(error.message || "Could not remove this party member.", "error");
              button.disabled = false;
            }
          });
        });
        const saveButton = $("#savePartySettings");
        saveButton.addEventListener("click", async () => {
          const pageLock = $("#partyPageLock").checked;
          if (pageLock && (!activeDoc || activeDoc.roomCode !== collab.session.code)) {
            toast("Open the shared room document before enabling page lock.", "error");
            return;
          }
          saveButton.disabled = true;
          try {
            if (pageLock && activeDoc && activeDoc.roomCode === collab.session.code) {
              saveActive();
              clearTimeout(collabPushTimer);
              const snapshot = collabSnapshot();
              if (snapshot) await collab.pushDoc(snapshot);
            }
            await collab.updatePartySettings({
              maxPlayers: Number($("#partyMemberLimit").value),
              pageLock,
              allowMemberInvites: $("#partyMemberInvites").checked,
              requireJoinApproval: $("#partyRequireApproval").checked,
              allowScreenViewing: $("#partyAllowScreen").checked,
              allowRemoteControl: $("#partyAllowControl").checked
            });
            if (pageLock) {
              await collab.updatePartyHostView(gamePlayer && !gamePlayer.hidden && activePartyGameId
                ? { type: "game", gameId: activePartyGameId }
                : { type: "tab", tabId: activeDoc.activeTabId });
            }
            closeDialog();
            renderPartyBar();
            updateGamePartyControls();
            updateFriendsActivity();
            toast("Party settings saved");
          } catch (error) {
            toast(error.message || "Could not save party settings.", "error");
            saveButton.disabled = false;
          }
        });
      }
    });
  }

  /* ------------------------------------------------------------ games tab */
  function openGamesTab() {
    if (!activeDoc) return;
    if (partyPageLockedForCurrentUser()) {
      toast("The party owner has locked navigation to their current page.");
      return;
    }
    let gamesTab = (activeDoc.tabs || []).find((tab) => tab.type === "games");
    if (!gamesTab) {
      saveActive();
      gamesTab = normalizeTab({ title: "Games", html: "", comments: [], type: "games" }, (activeDoc.tabs || []).length);
      activeDoc.tabs = activeDoc.tabs || [];
      activeDoc.tabs.push(gamesTab);
    }
    gamesTab.title = "Games";
    if (activeDoc.activeTabId === gamesTab.id) {
      renderView();
      return;
    }
    switchTab(gamesTab.id);
    saveActive();
  }

  function renderView() {
    const tab = getActiveTab();
    const isGames = Boolean(tab && tab.type === "games");
    const pageType = tab && tab.type || "doc";
    const isUtilityPage = Boolean(UTILITY_PAGES[pageType]);
    const isSpecialPage = isGames || isUtilityPage;
    if (gamesView) gamesView.hidden = !isGames;
    Object.entries(UTILITY_PAGES).forEach(([type, page]) => {
      const element = document.getElementById(page.element);
      if (element) element.hidden = pageType !== type;
    });
    const pageScroll = $("#pageScroll");
    const rulerDock = $("#rulerDock");
    const docEditor = $("#doc");
    if (pageScroll) pageScroll.hidden = false;
    if (rulerDock) rulerDock.hidden = !ui.showRuler || isSpecialPage;
    if (docEditor) {
      docEditor.hidden = isSpecialPage;
      docEditor.setAttribute("aria-hidden", isSpecialPage ? "true" : "false");
    }
    app.classList.toggle("games-view", isGames);
    app.classList.toggle("utility-view", isUtilityPage);
    if (isGames) renderGamesGrid();
    else if (isUtilityPage) {
      const element = document.getElementById(UTILITY_PAGES[pageType].element);
      if (pageType === "help") {
        renderHelpPage(element);
      } else if (pageType === "profile") {
        if (window.PaperDocsPages) {
          window.PaperDocsPages.render(element, "profile");
        }
        // Embed friends system inside profile
        let friendsMount = element.querySelector("#profileFriendsMount");
        if (!friendsMount) {
          friendsMount = document.createElement("div");
          friendsMount.id = "profileFriendsMount";
          friendsMount.className = "profile-friends-mount";
          element.appendChild(friendsMount);
        }
        if (window.PaperDocsFriends) {
          window.PaperDocsFriends.render(friendsMount, {
            onJoinPartyInvite: joinPartyFromInvite,
            onJoinPartyRequest: joinPartyFromRequest,
            onAcceptPartyJoinRequest: acceptPartyStartRequest,
            onInviteFriend: inviteFriendToParty,
            onEndParty: endPartyFromFriends,
            onOpenPartySettings: openPartySettingsDialog,
            activeParty: activePartyFriendContext()
          });
        }
      } else if (pageType === "passwords" && window.PaperDocsVault) {
        window.PaperDocsVault.render(element);
      } else if (window.PaperDocsPages) {
        window.PaperDocsPages.render(element, pageType);
      }
    }
    updateFriendsActivity();
  }

  function isGameFavorite(id) {
    return ui.gameFavorites.includes(id);
  }

  function updateGameFavoriteButton(game) {
    if (!gameFavoriteBtn || !game) return;
    const favorite = isGameFavorite(game.id);
    const icon = gameFavoriteBtn.querySelector(".mi");
    gameFavoriteBtn.setAttribute("aria-pressed", favorite ? "true" : "false");
    gameFavoriteBtn.setAttribute("aria-label", favorite ? "Remove " + game.name + " from favorites" : "Add " + game.name + " to favorites");
    gameFavoriteBtn.setAttribute("data-tooltip", favorite ? "Remove from favorites" : "Add to favorites");
    if (icon) icon.textContent = favorite ? "favorite" : "favorite_border";
  }

  function toggleActiveGameFavorite() {
    const game = activePartyGameId ? gameById(activePartyGameId) : null;
    if (!game) return;
    toggleGameFavorite(game);
  }

  function toggleGameFavorite(game, sourceButton = null) {
    if (isGameFavorite(game.id)) {
      ui.gameFavorites = ui.gameFavorites.filter((id) => id !== game.id);
      toast("Removed from favorites");
    } else {
      ui.gameFavorites = [...ui.gameFavorites, game.id];
      toast("Added to favorites");
    }
    persistUI();
    updateGameFavoriteButton(game);
    renderGamesGrid();
    if (sourceButton) {
      const container = sourceButton.closest(".games-recent-grid") ? gamesRecentGrid : gamesGrid;
      const buttons = container ? Array.from(container.querySelectorAll(".game-favorite-mark")) : [];
      const sameGame = buttons.find((button) => button.dataset.gameId === game.id);
      if (sameGame) sameGame.focus();
      else if (gamesSearch) gamesSearch.focus();
    }
  }

  function recordGamePlayed(game) {
    ui.recentGames = [game.id, ...ui.recentGames.filter((id) => id !== game.id)].slice(0, MAX_RECENT_GAMES);
    persistUI();
    renderGamesGrid();
  }

  function renderGameCards(container, games) {
    if (!container) return;
    container.innerHTML = "";
    games.forEach((game) => {
      const letter = game.name.slice(0, 1).toUpperCase();
      const favorite = isGameFavorite(game.id);
      const tile = document.createElement("div");
      tile.className = "game-card-wrap";
      const card = document.createElement("button");
      card.type = "button";
      card.className = "game-card";
      card.setAttribute("aria-label", "Open " + game.name);
      card.innerHTML =
        '<div class="game-icon">' +
        '<img src="' + escapeAttr(gameIconSrc(game)) + '" alt="">' +
        '<span class="game-letter">' + escapeHTML(letter) + "</span>" +
        (game.partyMode
          ? '<span class="game-party-tag" aria-label="Party game"><span class="mi" aria-hidden="true">groups</span><span>PARTY</span></span>'
          : "") +
        '<span class="game-name">' + escapeHTML(game.name) + "</span>" +
        "</div>";
      const favoriteButton = document.createElement("button");
      favoriteButton.type = "button";
      favoriteButton.className = "game-favorite-mark";
      favoriteButton.dataset.gameId = game.id;
      favoriteButton.setAttribute("aria-pressed", favorite ? "true" : "false");
      favoriteButton.setAttribute("aria-label", favorite
        ? "Remove " + game.name + " from favorites"
        : "Add " + game.name + " to favorites");
      favoriteButton.setAttribute("data-tooltip", favorite ? "Remove from favorites" : "Add to favorites");
      favoriteButton.innerHTML = '<span class="mi" aria-hidden="true">' +
        (favorite ? "favorite" : "favorite_border") + "</span>";
      favoriteButton.addEventListener("click", (event) => {
        event.stopPropagation();
        toggleGameFavorite(game, favoriteButton);
      });
      const img = card.querySelector("img");
      const letterEl = card.querySelector(".game-letter");
      const iconFallbacks = [
        game.folder + "/icon.png",
        game.folder + "/icon.jpg",
        game.folder + "/icon.jpeg",
        game.folder + "/icon.webp",
        game.folder + "/icon.svg",
        game.folder + "/icon.gif",
        game.folder + "/" + game.slug + ".png",
        game.folder + "/" + game.slug + ".jpg",
        game.folder + "/" + game.slug + ".webp",
        game.folder + "/" + game.slug + ".svg"
      ];
      let fbIndex = 0;
      img.addEventListener("error", () => {
        while (fbIndex < iconFallbacks.length) {
          const nextUrl = iconFallbacks[fbIndex++];
          if (!img.src.endsWith(nextUrl)) {
            img.src = nextUrl;
            return;
          }
        }
        img.style.display = "none";
        letterEl.style.display = "flex";
      });
      card.addEventListener("click", () => openGamePlayer(game));
      // Subtle pointer-following 3D tilt for desktop; reset cleanly on exit.
      card.addEventListener("pointermove", (event) => {
        if (event.pointerType === "touch") return;
        const rect = card.getBoundingClientRect();
        const x = (event.clientX - rect.left) / rect.width;
        const y = (event.clientY - rect.top) / rect.height;
        const tiltX = (x - 0.5) * 9;
        const tiltY = (0.5 - y) * 9;
        card.style.setProperty("--game-tilt-x", tiltX.toFixed(2) + "deg");
        card.style.setProperty("--game-tilt-y", tiltY.toFixed(2) + "deg");
      });
      tile.addEventListener("pointerleave", () => {
        card.style.setProperty("--game-tilt-x", "0deg");
        card.style.setProperty("--game-tilt-y", "0deg");
      });
      tile.append(card, favoriteButton);
      container.appendChild(tile);
    });
  }

  function renderGamesGrid() {
    if (!gamesGrid || !gamesEmpty) return;
    const filter = (gamesSearch.value || "").trim().toLowerCase();
    const partyFilter = gamesPartyFilter ? gamesPartyFilter.value : "all";
    const favorites = new Set(ui.gameFavorites);
    const list = GAMES.filter((game) => {
      const matchesSearch = !filter || game.name.toLowerCase().includes(filter) || game.id.includes(filter) || (game.description || "").toLowerCase().includes(filter);
      const matchesParty = partyFilter === "all" ||
        (partyFilter === "party" && game.partyMode) ||
        (partyFilter === "solo" && !game.partyMode) ||
        (partyFilter === "favorites" && favorites.has(game.id));
      return matchesSearch && matchesParty;
    });
    const recent = ui.recentGames.map(gameById).filter(Boolean);
    const showRecent = !filter && partyFilter === "all" && recent.length > 0;
    if (gamesRecentSection) gamesRecentSection.hidden = !showRecent;
    if (showRecent) renderGameCards(gamesRecentGrid, recent);
    else if (gamesRecentGrid) gamesRecentGrid.innerHTML = "";

    renderGameCards(gamesGrid, list);
    gamesEmpty.hidden = list.length > 0;
    if (!list.length) {
      const noFavorites = partyFilter === "favorites" && !filter;
      gamesEmpty.querySelector("p").textContent = noFavorites
        ? "No favorite games yet. Select a heart on any game to save it here."
        : "No games match your search.";
      const clearButton = gamesEmpty.querySelector(".games-clear-search");
      if (clearButton) clearButton.textContent = noFavorites ? "Show all games" : "Clear filters";
    }
  }

  function currentParty() {
    if (!collab || !collab.session || !collab.room) return null;
    const room = collab.room();
    return room && room.party ? room.party : null;
  }

  function partyPageLockedForCurrentUser() {
    const party = currentParty();
    return Boolean(
      party &&
      party.settings &&
      party.settings.pageLock &&
      collab &&
      party.hostId !== collab.clientId
    );
  }

  function activePartyFriendContext() {
    const party = currentParty();
    const user = window.PaperDocsAuth && window.PaperDocsAuth.user;
    const member = partySelf(party);
    const isOwner = Boolean(party && collab && collab.session && user &&
      collab.session.role === "owner" && party.hostAccountId === user.id);
    const canInvite = Boolean(party && member && party.settings && party.settings.allowMemberInvites);
    if (!party || party.status !== "lobby" || !collab || !collab.session || (!isOwner && !canInvite)) return null;
    return {
      roomCode: collab.session.code,
      partyId: party.id,
      isOwner,
      settings: party.settings
    };
  }

  function updateFriendsActivity() {
    if (!window.PaperDocsFriends) return;
    const activeGame = gamePlayer && !gamePlayer.hidden && activePartyGameId
      ? gameById(activePartyGameId)
      : null;
    const activeTab = getActiveTab();
    const pageType = activeTab && activeTab.type || "doc";
    const party = currentParty();
    const user = window.PaperDocsAuth && window.PaperDocsAuth.user;
    const room = collab && collab.session;
    const canAcceptRequests = Boolean(party && party.status === "lobby" && room &&
      room.role === "owner" && user && party.hostAccountId === user.id);
    if (typeof window.PaperDocsFriends.setPartyContext === "function") {
      window.PaperDocsFriends.setPartyContext(activePartyFriendContext());
    }
    const gameId = activeGame ? activeGame.id : (party ? party.gameId : "");
    const gameName = activeGame ? activeGame.name : (party ? party.gameName : "");
    const context = activeGame
      ? "Playing " + activeGame.name
      : pageType === "games"
        ? "Games"
        : (UTILITY_PAGES[pageType] && UTILITY_PAGES[pageType].title) || "Document";
    window.PaperDocsFriends.setActivity({
      context,
      gameId,
      gameName,
      partyRoomCode: canAcceptRequests ? room.code : "",
      partyId: canAcceptRequests ? party.id : "",
      partyStatus: canAcceptRequests ? party.status : ""
    });
  }

  function partySelf(party) {
    if (!party || !collab) return null;
    return (party.members || []).find((member) => member.id === collab.clientId) || null;
  }

  function partyMemberColor(party, member) {
    const room = collab && collab.session && collab.room ? collab.room() : null;
    const match = room && (room.members || []).find((item) => item.id === member.id);
    return (match && match.color) || (member.playerIndex === 0 ? "#0b57d0" : "#d93025");
  }

  function updateGamePartyControls() {
    if (!gamePartyBtn || !gamePartyLive) return;
    const game = activePartyGameId ? gameById(activePartyGameId) : null;
    const party = currentParty();
    const member = partySelf(party);
    const sameGame = Boolean(game && party && party.gameId === game.id);
    const playingOpen = Boolean(gamePlayer && !gamePlayer.hidden);
    const role = collab && collab.session ? collab.session.role : "";

    if (!playingOpen || !game || !game.partyMode) {
      gamePartyBtn.hidden = true;
      gamePartyBtn.disabled = false;
      gamePartyBtn.removeAttribute("aria-disabled");
      gamePartyBtn.title = "Play together";
      gamePartyLive.hidden = true;
      if (gamePartyEndBtn) gamePartyEndBtn.hidden = true;
      return;
    }

    gamePartyBtn.disabled = false;
    gamePartyBtn.setAttribute("aria-disabled", "false");
    gamePartyBtn.title = "Play together";
    gamePartyBtnText.textContent = "Play together";
    gamePartyBtn.hidden = true;
    gamePartyLive.hidden = true;
    if (gamePartyEndBtn) gamePartyEndBtn.hidden = true;

    if (sameGame) {
      gamePartyLive.hidden = false;
      const inLobby = party.status !== "playing";
      gamePartyLiveText.textContent = inLobby ? "Lobby · " + party.members.length + "/" + (party.maxPlayers === 0 ? "∞" : party.maxPlayers) : "Party live";
      if (!member && inLobby && (party.maxPlayers === 0 || party.members.length < party.maxPlayers)) {
        gamePartyBtn.hidden = false;
        gamePartyBtnText.textContent = "Join party";
      }
      if (role === "owner" && gamePartyEndBtn) gamePartyEndBtn.hidden = false;
    } else if (!party) {
      const canStart = !collab || !collab.session || role === "owner";
      gamePartyBtn.hidden = !canStart;
      gamePartyBtnText.textContent = "Play together";
    } else {
      gamePartyBtn.hidden = true;
    }
  }

  function partyStatusText(party, member, isOwner) {
    if (!party) return "";
    if (party.status === "playing") return "Game in progress";
    if (!member) return "Waiting to join";
    if (party.members.length < 2) return "Invite one friend to play";
    return isOwner ? "Ready to start" : "Waiting for the host to start";
  }

  function openPartyInviteDialog() {
    const party = currentParty();
    const room = collab && collab.session;
    const signedIn = Boolean(window.PaperDocsAuth && window.PaperDocsAuth.user);
    if (!party || !room) {
      toast("Start or join a party before inviting friends.", "error");
      return;
    }
    if (!signedIn) {
      toast("Sign in to invite friends directly.");
      if (window.PaperDocsAuth) window.PaperDocsAuth.open();
      return;
    }
    const member = partySelf(party);
    const canInvite = Boolean(
      party.status === "lobby" &&
      ((collab.session.role === "owner" && party.hostAccountId === window.PaperDocsAuth.user.id) ||
       (member && party.settings && party.settings.allowMemberInvites))
    );
    if (!canInvite) {
      toast("The party owner has disabled member invitations.", "error");
      return;
    }

    showDialog({
      title: "Invite a friend",
      className: "party-invite-dialog",
      body: '<p class="dialog-copy">Choose a friend to invite to ' + escapeHTML(party.gameName) + '.</p>' +
        '<div class="party-friend-list" id="partyFriendList"><p class="hub-empty">Loading friends…</p></div>' +
        '<p class="hub-status" id="partyInviteStatus" role="status" aria-live="polite"></p>',
      footer: '<button class="btn text" type="button" id="partyInviteRoomLink">Share room link instead</button>' +
        '<div class="footer-right"><button class="btn primary" type="button" data-dialog-close>Done</button></div>',
      onMount() {
        const list = $("#partyFriendList");
        const status = $("#partyInviteStatus");
        const sendInvite = async (targetId, button) => {
          button.disabled = true;
          button.textContent = "Sending…";
          status.textContent = "";
          status.classList.remove("is-error");
          try {
            await window.PaperDocsFriends.sendPartyInvite(targetId, room.code, party.id);
            button.textContent = "Invite sent";
            status.textContent = party.gameId === "chess" ? "One invitation sent. Chess parties have room for one guest." : "Party invitation sent.";
            if (party.gameId === "chess") list.querySelectorAll("button").forEach((control) => { if (control !== button) { control.disabled = true; control.textContent = "Slot reserved"; } });
          } catch (error) {
            button.disabled = false;
            button.textContent = "Invite";
            status.textContent = error.message || "Could not invite this friend.";
            status.classList.add("is-error");
          }
        };
        if (!window.PaperDocsFriends) {
          list.replaceChildren();
          list.appendChild(Object.assign(document.createElement("p"), {
            className: "hub-empty",
            textContent: "Friends are unavailable until friends.js is loaded."
          }));
          return;
        }
        window.PaperDocsFriends.getFriends().then((friends) => {
          if (!list.isConnected) return;
          list.replaceChildren();
          if (!friends.length) {
            list.appendChild(Object.assign(document.createElement("p"), {
              className: "hub-empty",
              textContent: "Add friends from #friends before inviting them."
            }));
            return;
          }
          friends.forEach((friend) => {
            const row = document.createElement("div");
            row.className = "party-friend-row";
            const avatar = document.createElement("span");
            avatar.className = "friend-avatar";
            const rawAvatar = String(friend.avatar || "");
            if (rawAvatar.startsWith("data:image/")) {
              const image = document.createElement("img");
              image.alt = "";
              image.src = rawAvatar;
              avatar.appendChild(image);
            } else {
              avatar.textContent = (friend.username || "?").slice(0, 1).toUpperCase();
            }
            const name = document.createElement("strong");
            name.textContent = friend.username || "Unnamed profile";
            const button = document.createElement("button");
            button.className = "hub-button";
            button.type = "button";
            button.textContent = "Invite";
            button.addEventListener("click", () => sendInvite(friend.id, button));
            row.append(avatar, name, button);
            list.appendChild(row);
          });
        }).catch((error) => {
          list.replaceChildren();
          list.appendChild(Object.assign(document.createElement("p"), {
            className: "hub-empty is-error",
            textContent: error.message || "Could not load your friends."
          }));
        });
        $("#partyInviteRoomLink").addEventListener("click", () => {
          closeDialog();
          openShareDialog();
        });
      }
    });
  }

  function renderPartyBar() {
    if (!partyBar) return;
    const party = currentParty();
    const game = activePartyGameId ? gameById(activePartyGameId) : null;
    const sameGame = Boolean(party && game && party.gameId === game.id);
    if (!sameGame) {
      partyBar.hidden = true;
      partyBar.innerHTML = "";
      return;
    }
    const member = partySelf(party);
    const isOwner = Boolean(collab && collab.session && collab.session.role === "owner");
    const enoughPlayers = party.members.length >= 2;
    const inLobby = party.status !== "playing";
    const people = party.members.map((item) => {
      const color = partyMemberColor(party, item);
      const self = collab && item.id === collab.clientId;
      return '<span class="party-person' + (item.ready ? " ready" : "") + '">' +
        '<span class="party-person-dot" style="background:' + escapeAttr(color) + '"></span>' +
        '<span class="party-person-name">' + escapeHTML(item.name) + (self ? " (you)" : "") + "</span>" +
        '<span class="party-person-state">' + (party.gameId === "chess" ? (item.playerIndex === 0 ? "White" : "Black") : "Joined") + "</span>" +
        "</span>";
    }).join("") || '<span class="party-person empty">No players yet</span>';

    const actions = [];
    if (!member && inLobby && (party.maxPlayers === 0 || party.members.length < party.maxPlayers)) {
      actions.push('<button class="party-action primary" type="button" data-party="join">Join party</button>');
    }
    const canInvite = Boolean(isOwner || (member && party.settings && party.settings.allowMemberInvites));
    if (isOwner && party.gameId !== "chess") actions.push('<button class="party-action" type="button" data-party="settings">Settings</button>');
    if (isOwner && inLobby) {
      actions.push('<button class="party-action primary" type="button" data-party="start"' + (enoughPlayers ? "" : " disabled") + ">Start game</button>");
    }
    const hasInviteSlot = party.maxPlayers === 0 || party.members.length < party.maxPlayers;
    if (canInvite && inLobby && hasInviteSlot) {
      actions.push('<button class="party-action" type="button" data-party="invite">Invite friend</button>');
    }
    if (isOwner) actions.push('<button class="party-action danger" type="button" data-party="end">End party</button>');

    partyBar.hidden = false;
    partyBar.innerHTML =
      '<div class="party-bar-main">' +
        '<span class="party-bar-title"><span class="party-live-dot" aria-hidden="true"></span>' + escapeHTML(party.gameName) + " party</span>" +
        '<span class="party-bar-status">' + escapeHTML(partyStatusText(party, member, isOwner)) + "</span>" +
      "</div>" +
      '<div class="party-people">' + people + "</div>" +
      '<div class="party-actions">' + actions.join("") + "</div>";

    $$("[data-party]", partyBar).forEach((button) => {
      button.addEventListener("click", async () => {
        const action = button.dataset.party;
        button.disabled = true;
        try {
          if (action === "join") {
            await collab.joinParty();
            toast("Joined the party");
          } else if (action === "ready") {
            await collab.setPartyReady(!member.ready);
          } else if (action === "start") {
            await collab.startPartyGame();
            toast("Party game started");
          } else if (action === "invite") {
            openPartyInviteDialog();
            return;
          } else if (action === "settings") {
            openPartySettingsDialog();
            return;
          } else if (action === "end") {
            await collab.endParty();
            toast("Party ended");
            return;
          }
        } catch (error) {
          toast(error.message || "That party action failed.", "error");
        }
        renderPartyBar();
        updateGamePartyControls();
        syncPartyContext();
      });
    });
    syncPartyContext();
  }

  function postToGame(type, payload) {
    if (!gameFrame || !gameFrame.contentWindow) return;
    try {
      gameFrame.contentWindow.postMessage({ type, payload }, "*");
    } catch (error) {
      // The iframe may be navigating or closed.
    }
  }

  function clearPartyPushQueue() {
    clearTimeout(partyPushTimer);
    partyPushTimer = null;
    partyPushPending = null;
    partySyncErrorShown = false;
  }

  function schedulePartyPush() {
    if (partyPushTimer || partyPushInFlight || !partyPushPending) return;
    partyPushTimer = setTimeout(async () => {
      partyPushTimer = null;
      const update = partyPushPending;
      partyPushPending = null;
      const party = currentParty();
      if (!update || !collab || !collab.session || !party ||
          party.id !== update.partyId || party.gameId !== update.gameId ||
          party.status !== "playing" || !partySelf(party)) {
        return;
      }

      partyPushInFlight = true;
      try {
        await collab.pushPartyGame(update);
        partySyncErrorShown = false;
      } catch (error) {
        console.error("Party sync failed", error);
        if (!partySyncErrorShown) {
          toast("Party sync failed. Check your connection.", "error");
          partySyncErrorShown = true;
        }
      } finally {
        partyPushInFlight = false;
        if (partyPushPending) schedulePartyPush();
      }
    }, 180);
  }

  function syncPartyContext(force = false) {
    if (!gamePlayer || gamePlayer.hidden || !gameFrameReady) return;
    const party = currentParty();
    const game = activePartyGameId ? gameById(activePartyGameId) : null;
    if (!party || !game || party.gameId !== game.id) {
      if (force || lastGamePartySent) {
        postToGame("paperdocs:party-end", null);
        lastGamePartySent = "";
      }
      return;
    }
    const member = partySelf(party);
    const room = collab.room();
    const members = party.members.map((item) => {
      const profile = (room.members || []).find((entry) => entry.id === item.id) || {};
      return {
        id: item.id,
        name: item.name,
        ready: item.ready,
        playerIndex: item.playerIndex,
        color: profile.color || (item.playerIndex === 0 ? "#0b57d0" : "#d93025")
      };
    });
    const context = {
      partyId: party.id,
      playerIndex: member ? member.playerIndex : -1,
      isHost: Boolean(collab.session && collab.session.role === "owner"),
      members,
      scores: party.scores || {},
      state: party.game || null,
      status: party.status
    };
    lastGamePartySent = party.id;
    postToGame("paperdocs:party-context", context);
    if (party.game) {
      postToGame("paperdocs:party-state", {
        state: party.game,
        scores: party.scores || {},
        members,
        playerIndex: context.playerIndex
      });
    }
  }

  function handlePartyUpdate(room, party) {
    // When the party is ended, close the game player and clear party UI for everyone.
    if (!party) {
      if (gamePlayer && !gamePlayer.hidden) {
        closeGamePlayer();
      }
      if (partyBar) {
        partyBar.hidden = true;
        partyBar.innerHTML = "";
      }
      updateGamePartyControls();
      updateFriendsActivity();
      return;
    }
    if (party && party.status === "playing" && party.gameId &&
        party.hostId !== (collab && collab.clientId)) {
      const partyGame = gameById(party.gameId);
      if (partyGame && (!gamePlayer || gamePlayer.hidden || activePartyGameId !== partyGame.id)) {
        openGamePlayer(partyGame);
      }
    }
    if (party && party.settings && party.settings.pageLock &&
        party.hostId !== (collab && collab.clientId) && party.hostView) {
      if (party.hostView.type === "game") {
        const hostGame = gameById(party.hostView.gameId);
        if (hostGame && (activePartyGameId !== hostGame.id || gamePlayer.hidden)) openGamePlayer(hostGame);
      } else if (gamePlayer && !gamePlayer.hidden) {
        closeGamePlayer();
      }
    }
    updateGamePartyControls();
    renderPartyBar();
    syncPartyContext();
    updateFriendsActivity();
  }

  function publishPartyHostView(view) {
    const party = currentParty();
    if (!party || !party.settings || !party.settings.pageLock ||
        party.hostId !== (collab && collab.clientId)) return;
    collab.updatePartyHostView(view).catch((error) => {
      console.error("Could not sync the party's locked page.", error);
      toast("The party's locked page could not be updated.", "error");
    });
  }

  function openGamePlayer(game) {
    if (!gamePlayer || !gameFrame) return;
    const previousGame = activePartyGameId;
    if (previousGame && previousGame !== game.id) {
      postToGame("paperdocs:party-end", null);
    }
    if (previousGame !== game.id) clearPartyPushQueue();
    gameFrameReady = false;
    activePartyGameId = game.id;
    lastGamePartySent = "";
    gamePlayerTitle.textContent = game.name;
    updateGameFavoriteButton(game);
    recordGamePlayed(game);
    gameFrame.src = game.entry || (game.folder + "/Code/index.html");
    gamePlayer.hidden = false;
    app.classList.add("game-playing");
    closePopover();
    closeRightPanel();
    updateGamePartyControls();
    renderPartyBar();
    updateFriendsActivity();
    publishPartyHostView({ type: "game", gameId: game.id });
    setTimeout(() => {
      try { gameFrame.focus(); } catch (error) { /* ignore */ }
      syncPartyContext(true);
    }, 120);
    toast("Opened “" + game.name + "”");
  }

  function closeGamePlayer() {
    if (!gamePlayer || !gameFrame) return;
    clearPartyPushQueue();
    postToGame("paperdocs:party-end", null);
    gamePlayer.hidden = true;
    gameFrameReady = false;
    app.classList.remove("game-playing");
    gameFrame.src = "about:blank";
    activePartyGameId = null;
    lastGamePartySent = "";
    if (activeDoc) publishPartyHostView({ type: "tab", tabId: activeDoc.activeTabId });
    updateFriendsActivity();
    if (partyBar) {
      partyBar.hidden = true;
      partyBar.innerHTML = "";
    }
    updateGamePartyControls();
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => { /* ignore */ });
    }
  }

  function toggleGameFullscreen() {
    if (!gamePlayer) return;
    if (!document.fullscreenElement) {
      gamePlayer.requestFullscreen().catch(() => { /* ignore */ });
    } else {
      document.exitFullscreen().catch(() => { /* ignore */ });
    }
  }

  function renderHelpPage(container) {
    if (!container) return;
    const shell = document.createElement("div");
    shell.className = "hub-shell help-shell";

    const hero = document.createElement("header");
    hero.className = "hub-hero";
    const icon = document.createElement("span");
    icon.className = "hub-hero-icon mi";
    icon.textContent = "help";
    icon.setAttribute("aria-hidden", "true");
    const intro = document.createElement("div");
    const eyebrow = document.createElement("p");
    eyebrow.className = "hub-eyebrow";
    eyebrow.textContent = "QUICK REFERENCE";
    const title = document.createElement("h1");
    title.textContent = "Help & commands";
    const description = document.createElement("p");
    description.textContent = "Type a command in the document and press Enter to run it. Start with # to see matching commands.";
    intro.append(eyebrow, title, description);
    hero.append(icon, intro);

    const card = document.createElement("section");
    card.className = "hub-card";
    const heading = document.createElement("h2");
    heading.textContent = "Available commands";
    const list = document.createElement("div");
    list.className = "command-help-list";
    COMMANDS.forEach((command) => {
      const row = document.createElement("div");
      row.className = "command-help-row";
      const usage = document.createElement("div");
      usage.className = "command-help-key";
      usage.textContent = command.usage || command.label;
      const detail = document.createElement("div");
      detail.className = "command-help-copy";
      detail.textContent = command.detail;
      row.append(usage, detail);
      list.appendChild(row);
    });
    card.append(heading, list);
    shell.append(hero, card);
    container.replaceChildren(shell);
  }

  window.PaperDocsGameSettings = {
    summary() {
      return { favorites: ui.gameFavorites.length, recent: ui.recentGames.length };
    },
    clearRecentlyPlayed() {
      ui.recentGames = [];
      persistUI();
      renderGamesGrid();
      return true;
    },
    clearFavorites() {
      ui.gameFavorites = [];
      persistUI();
      renderGamesGrid();
      const playingGame = GAMES.find((game) => game.name === gamePlayerTitle.textContent);
      if (playingGame) updateGameFavoriteButton(playingGame);
      return true;
    }
  };
  window.addEventListener("paperdocs:auth", () => {
    updateFriendsActivity();
    // Profile / Friends / other utility pages may have rendered before the
    // persisted Supabase session finished restoring. Refresh them so they
    // don't stay stuck on the signed-out UI.
    try {
      const tab = typeof getActiveTab === "function" ? getActiveTab() : null;
      const pageType = tab && tab.type || "";
      if (pageType && UTILITY_PAGES && UTILITY_PAGES[pageType]) {
        renderView();
      }
    } catch (error) {
      console.warn("Could not refresh utility page after auth change", error);
    }
  });

  window.addEventListener("pageshow", (event) => {
    // Returning via browser back/forward can restore a stale signed-out utility view.
    if (!event.persisted) return;
    try {
      const tab = typeof getActiveTab === "function" ? getActiveTab() : null;
      if (tab && UTILITY_PAGES && UTILITY_PAGES[tab.type]) renderView();
    } catch (error) { /* ignore */ }
  });

  window.PaperDocsOpenPage = (type) => type === "games"
    ? openGamesTab()
    : openUtilityTab(type);

  init().catch((error) => {
    console.error(error);
    toast("The editor could not start. Try reloading the page.", "error");
  });
})();
