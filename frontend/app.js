(() => {
  "use strict";

  const API_BASE = "/api";
  const TOKEN_KEY = "sift_token";
  const THEME_KEY = "sift_theme";
  const FONT_KEY = "sift_font_size";
  const MAX_MESSAGE = 1000;

  const $ = (id) => document.getElementById(id);

  const els = {
    authView: $("auth-view"), appView: $("app-view"),
    authForm: $("auth-form"), authEmail: $("auth-email"), authPassword: $("auth-password"),
    authTitle: $("auth-title"), authSubtitle: $("auth-subtitle"),
    authTabs: Array.from(document.querySelectorAll(".auth-tab")),
    passwordHint: $("password-hint"), passwordToggle: $("password-toggle"),
    authError: $("auth-error"), authSubmit: $("auth-submit"),
    userEmail: $("user-email"), userAvatar: $("user-avatar"), accountEmail: $("account-email"),
    accountBtn: $("account-btn"), accountMenu: $("account-menu"), logoutBtn: $("logout-btn"),
    menuTriggers: Array.from(document.querySelectorAll("[data-menu-trigger]")),
    miNewResearch: $("mi-new-research"), miCopyReport: $("mi-copy-report"),
    miDownloadReport: $("mi-download-report"), miToggleLibrary: $("mi-toggle-library"),
    miLibraryLabel: $("mi-library-label"), miShortcuts: $("mi-shortcuts"),
    miApiDocs: $("mi-api-docs"), miAbout: $("mi-about"),
    themeOptions: Array.from(document.querySelectorAll("[data-theme-option]")),
    fontOptions: Array.from(document.querySelectorAll("[data-font-option]")),
    brandHome: $("brand-home"),
    sidebar: $("sidebar"), sidebarClose: $("sidebar-close"), sidebarBackdrop: $("sidebar-backdrop"),
    historySearch: $("history-search"), historySearchClear: $("history-search-clear"),
    newChatBtn: $("new-chat-btn"), conversationList: $("conversation-list"),
    historyEmpty: $("history-empty"), historyNoResults: $("history-no-results"),
    historyCount: $("history-count"),
    threadScroll: $("thread-scroll"), emptyState: $("empty-state"), messages: $("messages"),
    scrollBottomBtn: $("scroll-bottom-btn"),
    composerContextText: $("composer-context-text"), composerForm: $("composer-form"),
    composerInput: $("composer-input"), composerClear: $("composer-clear"),
    topicCount: $("topic-count"), sendBtn: $("send-btn"), composerError: $("composer-error"),
    modal: $("modal"), modalCard: document.querySelector("#modal .modal-card"),
    modalClose: $("modal-close"), modalTitle: $("modal-title"),
    modalBody: $("modal-body"), modalActions: $("modal-actions"),
    toast: $("toast"), suggestions: Array.from(document.querySelectorAll(".suggestion-card")),
  };

  const state = {
    token: localStorage.getItem(TOKEN_KEY) || "",
    user: null,
    conversations: [],
    activeConversation: null,
    messages: [],
    busy: false,
    authMode: "login",
    stageTimer: null,
    stageIndex: 0,
    toastTimer: null,
    searchQuery: "",
    renamingId: null,
    openConversationMenuId: null,
    modalBusy: false,
    modalTrigger: null,
  };

  const STAGES = [
    "Planning research queries…",
    "Searching the web with Tavily…",
    "Writing the report with Gemini…",
    "If Gemini is busy, Groq takes over…",
  ];

  const ICONS = {
    copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    download: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
    chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.8A8 8 0 1 1 21 12Z"/>',
    more: '<circle cx="5" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.5" fill="currentColor" stroke="none"/>',
    check: '<path d="M5 13l4 4L19 7"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.5 4 5.5 4 9s-1.4 6.5-4 9c-2.6-2.5-4-5.5-4-9s1.4-6.5 4-9Z"/>',
    chevron: '<path d="M6 9l6 6 6-6"/>',
    edit: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/>',
  };

  const icon = (name, size = 16, cls = "") =>
    `<svg${cls ? ` class="${cls}"` : ""} viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ""}</svg>`;

  class ApiError extends Error {
    constructor(message, status) {
      super(message);
      this.name = "ApiError";
      this.status = status;
    }
  }

  /* ---------- Small helpers ---------- */

  function showToast(message) {
    els.toast.textContent = message;
    els.toast.classList.add("is-visible");
    window.clearTimeout(state.toastTimer);
    state.toastTimer = window.setTimeout(() => els.toast.classList.remove("is-visible"), 3200);
  }

  function formatRelativeDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    const now = new Date();
    const day = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const diff = Math.round((day(now) - day(date)) / 86400000);
    if (diff === 0) return "Today";
    if (diff === 1) return "Yesterday";
    return date.toLocaleDateString(undefined, {
      month: "short", day: "numeric", year: date.getFullYear() === now.getFullYear() ? undefined : "numeric",
    });
  }

  function formatMessageTime(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  }

  function hostLabel(url) {
    try { return new URL(url).hostname.replace(/^www\./, ""); } catch (_) { return url; }
  }

  function slugify(text) {
    return (String(text || "sift-report").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "sift-report").slice(0, 60);
  }

  function errorMessage(data, status) {
    if (data && typeof data.detail === "string") return data.detail;
    if (data && Array.isArray(data.detail) && data.detail.length) {
      return data.detail.map((item) => (item && item.msg ? item.msg : String(item))).join(" ").replace(/^Value error, /, "");
    }
    if (status === 401) return "Your session ended. Sign in again.";
    if (status === 404) return "That item was not found.";
    if (status === 429) return "Too many requests. Wait a moment, then try again.";
    if (status >= 500) return "The server had a problem. Try again.";
    return "Request failed. Try again.";
  }

  async function api(path, options = {}) {
    const { skipAuthRedirect = false, ...fetchOptions } = options;
    const headers = new Headers(fetchOptions.headers || {});
    if (typeof fetchOptions.body === "string" && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    if (state.token) headers.set("Authorization", `Bearer ${state.token}`);
    let response;
    try {
      response = await fetch(API_BASE + path, { ...fetchOptions, headers });
    } catch (_) {
      throw new ApiError("Could not reach the server. Check your connection and try again.", 0);
    }
    const raw = await response.text();
    let data = null;
    if (raw) { try { data = JSON.parse(raw); } catch (_) { data = null; } }
    if (!response.ok) {
      const message = errorMessage(data, response.status);
      if (response.status === 401 && !skipAuthRedirect) sessionExpired();
      throw new ApiError(message, response.status);
    }
    return data;
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_) { /* fall through */ }
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.append(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      return ok;
    } catch (_) { return false; }
  }

  function downloadText(filename, text) {
    const blob = new Blob([text], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* ---------- Auth ---------- */

  function setAuthError(message) {
    els.authError.hidden = !message;
    els.authError.textContent = message || "";
  }

  function setPasswordVisible(visible) {
    els.authPassword.type = visible ? "text" : "password";
    els.passwordToggle.classList.toggle("is-visible", visible);
    const label = visible ? "Hide password" : "Show password";
    els.passwordToggle.setAttribute("aria-label", label);
    els.passwordToggle.title = label;
  }

  function setAuthBusy(busy) {
    els.authSubmit.disabled = busy;
    const register = state.authMode === "register";
    els.authSubmit.textContent = busy ? (register ? "Creating account…" : "Signing in…") : (register ? "Create account" : "Sign in");
  }

  function setAuthMode(mode, focus = true) {
    state.authMode = mode === "register" ? "register" : "login";
    const register = state.authMode === "register";
    els.authTabs.forEach((tab) => {
      const active = tab.dataset.mode === state.authMode;
      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-selected", String(active));
    });
    els.authTitle.textContent = register ? "Create your desk." : "Welcome back.";
    els.authSubtitle.textContent = register ? "One account for all your research threads." : "Sign in to continue your research.";
    els.passwordHint.hidden = !register;
    els.authPassword.value = "";
    els.authPassword.setAttribute("autocomplete", register ? "new-password" : "current-password");
    els.authPassword.setAttribute("placeholder", register ? "At least 8 characters" : "Your password");
    setPasswordVisible(false);
    setAuthError("");
    setAuthBusy(false);
    if (focus) els.authEmail.focus();
  }

  function clearSession() {
    state.token = "";
    state.user = null;
    state.conversations = [];
    state.activeConversation = null;
    state.messages = [];
    localStorage.removeItem(TOKEN_KEY);
  }

  function showAuth(message = "") {
    closeAllMenus();
    closeSidebar();
    stopStageTimer();
    state.busy = false;
    els.appView.hidden = true;
    els.authView.hidden = false;
    setAuthMode("login", false);
    setAuthError(message);
  }

  function sessionExpired() {
    if (!state.token) { showAuth(); return; }
    clearSession();
    resetWorkspace();
    showAuth("Your session ended. Sign in again.");
  }

  async function handleAuthSubmit(event) {
    event.preventDefault();
    if (els.authSubmit.disabled) return;
    setAuthError("");
    const email = els.authEmail.value.trim();
    const password = els.authPassword.value;
    const register = state.authMode === "register";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setAuthError("Enter a valid email address.");
      els.authEmail.focus();
      return;
    }
    if (register && password.length < 8) {
      setAuthError("Use at least 8 characters for your password.");
      els.authPassword.focus();
      return;
    }
    if (!password) {
      setAuthError("Enter your password.");
      els.authPassword.focus();
      return;
    }
    setAuthBusy(true);
    try {
      const data = await api(register ? "/auth/register" : "/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
        skipAuthRedirect: true,
      });
      state.token = data.access_token;
      state.user = data.user;
      localStorage.setItem(TOKEN_KEY, state.token);
      els.authForm.reset();
      setAuthError("");
      await enterApp(data.user);
    } catch (error) {
      setAuthError(error.message || "Could not sign you in. Try again.");
    } finally {
      setAuthBusy(false);
    }
  }

  function handleLogout() {
    closeAllMenus();
    clearSession();
    resetWorkspace();
    showAuth();
    showToast("You have been signed out.");
  }

  async function enterApp(user) {
    state.user = user;
    els.userEmail.textContent = user.email;
    els.accountEmail.textContent = user.email;
    els.userAvatar.textContent = (user.email || "S").trim().charAt(0).toUpperCase() || "S";
    await loadConversations();
    if (state.conversations.length > 0) {
      await openConversation(state.conversations[0].id, { scroll: false });
    } else {
      startNewConversation({ focus: false });
    }
    els.authView.hidden = true;
    els.appView.hidden = false;
    updateComposer();
    syncMenuState();
    window.requestAnimationFrame(() => { updateComposer(); updateScrollButton(); });
  }

  async function restoreSession() {
    if (!state.token) { showAuth(); return; }
    try {
      const user = await api("/auth/me", { skipAuthRedirect: true });
      await enterApp(user);
    } catch (_) {
      clearSession();
      resetWorkspace();
      showAuth();
    }
  }

  /* ---------- Sidebar and conversations ---------- */

  function isCompactLayout() {
    return window.matchMedia("(max-width: 980px)").matches;
  }

  function syncMenuState() {
    const latest = latestAssistantMessage();
    els.miCopyReport.disabled = !latest;
    els.miDownloadReport.disabled = !latest;
    els.miNewResearch.disabled = state.busy;
    const libOpen = isCompactLayout()
      ? els.sidebar.classList.contains("is-open")
      : !els.sidebar.classList.contains("is-collapsed");
    els.miLibraryLabel.textContent = isCompactLayout()
      ? (libOpen ? "Close library" : "Open library")
      : (libOpen ? "Hide library" : "Show library");
    const themePref = storedTheme() || "system";
    els.themeOptions.forEach((btn) => btn.setAttribute("aria-checked", String(btn.dataset.themeOption === themePref)));
    const fontPref = storedFontSize();
    els.fontOptions.forEach((btn) => btn.setAttribute("aria-checked", String(btn.dataset.fontOption === fontPref)));
  }

  function openSidebar() {
    els.sidebar.classList.add("is-open");
    els.sidebarBackdrop.hidden = false;
    syncMenuState();
  }

  function closeSidebar() {
    els.sidebar.classList.remove("is-open");
    els.sidebarBackdrop.hidden = true;
    syncMenuState();
  }

  function toggleHistory() {
    closeAllMenus();
    if (isCompactLayout()) {
      if (els.sidebar.classList.contains("is-open")) closeSidebar(); else openSidebar();
      return;
    }
    els.sidebar.classList.toggle("is-collapsed");
    syncMenuState();
    updateScrollButton();
  }

  function updateEmptyState() {
    els.emptyState.hidden = state.messages.length > 0;
  }

  function updateComposerMode() {
    const active = state.activeConversation;
    els.composerContextText.textContent = active ? `Following up in: ${active.title}` : "Starting a new research thread";
    els.composerInput.placeholder = active ? "Ask a follow-up question…" : "Enter a research topic or question…";
  }

  function clearComposerError() {
    els.composerError.hidden = true;
    els.composerError.textContent = "";
  }

  function resetWorkspace() {
    stopStageTimer();
    state.activeConversation = null;
    state.messages = [];
    state.busy = false;
    state.searchQuery = "";
    state.renamingId = null;
    state.openConversationMenuId = null;
    els.historySearch.value = "";
    els.historySearchClear.hidden = true;
    els.messages.replaceChildren();
    els.conversationList.replaceChildren();
    els.historyEmpty.hidden = true;
    els.historyNoResults.hidden = true;
    els.historyCount.textContent = "0";
    els.composerInput.value = "";
    els.composerInput.disabled = false;
    els.sendBtn.disabled = false;
    els.composerForm.classList.remove("is-disabled");
    updateComposer();
    clearComposerError();
    updateEmptyState();
    updateComposerMode();
    syncMenuState();
    closeSidebar();
    updateScrollButton();
  }

  async function loadConversations() {
    try {
      const list = await api("/conversations");
      state.conversations = Array.isArray(list) ? list : [];
      renderConversations();
    } catch (error) {
      if (error.status === 401) return;
      showToast(error.message || "Could not load your conversations.");
    }
  }

  function filteredConversations() {
    const query = state.searchQuery.trim().toLowerCase();
    if (!query) return state.conversations;
    return state.conversations.filter((item) => String(item.title || "").toLowerCase().includes(query));
  }

  function closeConversationMenus() {
    document.querySelectorAll(".conversation-menu").forEach((panel) => { panel.hidden = true; });
    document.querySelectorAll(".conversation-row.menu-open").forEach((row) => row.classList.remove("menu-open"));
    document.querySelectorAll(".conversation-more").forEach((btn) => btn.setAttribute("aria-expanded", "false"));
    state.openConversationMenuId = null;
  }

  function closeAllMenus() {
    closeTopMenus();
    closeAccountMenu();
    closeConversationMenus();
  }

  function makeMenuAction(label, iconName, extraClass, onClick) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `menu-item${extraClass ? ` ${extraClass}` : ""}`;
    btn.setAttribute("role", "menuitem");
    const iconSpan = document.createElement("span");
    iconSpan.className = "menu-icon";
    iconSpan.setAttribute("aria-hidden", "true");
    iconSpan.innerHTML = icon(iconName, 15);
    const text = document.createElement("span");
    text.className = "menu-item-text";
    const strong = document.createElement("strong");
    strong.textContent = label;
    text.append(strong);
    btn.append(iconSpan, text);
    btn.addEventListener("click", onClick);
    return btn;
  }

  function renderConversations() {
    els.conversationList.replaceChildren();
    state.openConversationMenuId = null;
    els.historyCount.textContent = String(state.conversations.length);
    const visible = filteredConversations();
    els.historyEmpty.hidden = state.conversations.length > 0;
    els.historyNoResults.hidden = !(state.conversations.length > 0 && visible.length === 0);
    const fragment = document.createDocumentFragment();

    visible.forEach((conversation) => {
      const row = document.createElement("div");
      row.className = "conversation-row";
      row.dataset.id = String(conversation.id);
      const active = state.activeConversation && state.activeConversation.id === conversation.id;
      if (active) row.classList.add("is-active");

      if (state.renamingId === conversation.id) {
        const form = document.createElement("form");
        form.className = "rename-form";
        const input = document.createElement("input");
        input.className = "rename-input";
        input.type = "text";
        input.maxLength = 120;
        input.value = conversation.title;
        input.setAttribute("aria-label", "Conversation title");
        const save = document.createElement("button");
        save.type = "submit";
        save.className = "icon-btn";
        save.setAttribute("aria-label", "Save title");
        save.title = "Save title";
        save.innerHTML = icon("check", 16);
        const cancel = document.createElement("button");
        cancel.type = "button";
        cancel.className = "icon-btn";
        cancel.setAttribute("aria-label", "Cancel rename");
        cancel.title = "Cancel";
        cancel.innerHTML = icon("x", 16);
        cancel.addEventListener("click", () => { state.renamingId = null; renderConversations(); });
        form.addEventListener("submit", (event) => {
          event.preventDefault();
          if (form.dataset.saving === "1") return;
          submitRename(conversation.id, input.value, form);
        });
        input.addEventListener("keydown", (event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            state.renamingId = null;
            renderConversations();
          }
        });
        form.append(input, save, cancel);
        row.append(form);
        window.requestAnimationFrame(() => { input.focus(); input.select(); });
      } else {
        const open = document.createElement("button");
        open.type = "button";
        open.className = "conversation-open";
        if (active) open.setAttribute("aria-current", "true");
        const title = document.createElement("span");
        title.className = "conversation-title";
        title.textContent = conversation.title;
        const meta = document.createElement("span");
        meta.className = "conversation-meta";
        meta.innerHTML = icon("chat", 12);
        const count = Number(conversation.message_count || 0);
        const metaText = document.createElement("span");
        metaText.textContent = `${count} ${count === 1 ? "message" : "messages"} · ${formatRelativeDate(conversation.updated_at)}`;
        meta.append(metaText);
        open.append(title, meta);
        open.addEventListener("click", () => openConversation(conversation.id));

        const more = document.createElement("button");
        more.type = "button";
        more.className = "conversation-more";
        more.setAttribute("aria-haspopup", "menu");
        more.setAttribute("aria-expanded", "false");
        more.setAttribute("aria-label", `Actions for ${conversation.title}`);
        more.title = "Conversation actions";
        more.innerHTML = icon("more", 17);

        const menu = document.createElement("div");
        menu.className = "conversation-menu menu-panel";
        menu.setAttribute("role", "menu");
        menu.setAttribute("aria-label", `Actions for ${conversation.title}`);
        menu.hidden = true;
        menu.addEventListener("click", (event) => event.stopPropagation());
        const renameBtn = makeMenuAction("Rename", "edit", "", (event) => {
          event.stopPropagation();
          closeConversationMenus();
          if (state.busy) { showToast("Wait for the current response to finish."); return; }
          state.renamingId = conversation.id;
          renderConversations();
        });
        const deleteBtn = makeMenuAction("Delete", "trash", "menu-item-danger", (event) => {
          event.stopPropagation();
          closeConversationMenus();
          if (state.busy) { showToast("Wait for the current response to finish."); return; }
          openDeleteModal(conversation, more);
        });
        menu.append(renameBtn, deleteBtn);
        more.addEventListener("click", (event) => {
          event.stopPropagation();
          closeTopMenus();
          closeAccountMenu();
          if (state.busy) { showToast("Wait for the current response to finish."); return; }
          const wasOpen = state.openConversationMenuId === conversation.id;
          closeConversationMenus();
          if (wasOpen) return;
          state.openConversationMenuId = conversation.id;
          row.classList.add("menu-open");
          more.setAttribute("aria-expanded", "true");
          menu.hidden = false;
        });
        row.append(open, more, menu);
      }
      fragment.append(row);
    });
    els.conversationList.append(fragment);
  }

  async function submitRename(id, value, form) {
    const title = value.trim().replace(/\s+/g, " ");
    if (!title) { showToast("Write a title first."); return; }
    if (title.length > 120) { showToast("Keep the title under 120 characters."); return; }
    form.dataset.saving = "1";
    try {
      const updated = await api(`/conversations/${id}`, { method: "PATCH", body: JSON.stringify({ title }) });
      const item = state.conversations.find((c) => c.id === id);
      if (item) Object.assign(item, updated);
      if (state.activeConversation && state.activeConversation.id === id) state.activeConversation.title = updated.title;
      state.renamingId = null;
      renderConversations();
      updateComposerMode();
      syncMenuState();
      showToast("Conversation renamed.");
    } catch (error) {
      form.dataset.saving = "";
      if (error.status === 401) return;
      if (error.status === 404) {
        state.renamingId = null;
        showToast("That conversation no longer exists.");
        await loadConversations();
        return;
      }
      showToast(error.message || "Could not rename the conversation.");
    }
  }

  async function openConversation(id, options = {}) {
    const { scroll = true } = options;
    closeConversationMenus();
    if (state.busy) {
      closeSidebar();
      showToast("Wait for the current response to finish.");
      return;
    }
    closeSidebar();
    try {
      const data = await api(`/conversations/${id}`);
      state.activeConversation = {
        id: data.id, title: data.title, updated_at: data.updated_at, message_count: data.message_count,
      };
      state.renamingId = null;
      renderMessages(Array.isArray(data.messages) ? data.messages : [], { scroll });
      updateComposerMode();
      updateComposer();
      renderConversations();
      clearComposerError();
      syncMenuState();
      updateScrollButton();
    } catch (error) {
      if (error.status === 401) return;
      if (error.status === 404) {
        showToast("That conversation no longer exists.");
        await loadConversations();
        if (state.conversations.length === 0) startNewConversation({ focus: false });
      } else {
        showToast(error.message || "Could not load the conversation.");
      }
    }
  }

  function startNewConversation(options = {}) {
    const { focus = false } = options;
    if (state.busy) { showToast("Wait for the current response to finish."); return; }
    closeSidebar();
    closeAllMenus();
    stopStageTimer();
    state.activeConversation = null;
    state.messages = [];
    state.renamingId = null;
    renderMessages([], { scroll: false });
    updateComposerMode();
    renderConversations();
    els.composerInput.value = "";
    updateComposer();
    clearComposerError();
    syncMenuState();
    if (focus) els.composerInput.focus();
  }

  async function deleteConversation(id) {
    await api(`/conversations/${id}`, { method: "DELETE" });
    const wasActive = state.activeConversation && state.activeConversation.id === id;
    state.conversations = state.conversations.filter((c) => c.id !== id);
    if (wasActive) {
      state.activeConversation = null;
      state.messages = [];
      if (state.conversations.length > 0) {
        await openConversation(state.conversations[0].id, { scroll: false });
      } else {
        renderConversations();
        startNewConversation({ focus: false });
      }
    } else {
      renderConversations();
    }
  }

  /* ---------- Report rendering ---------- */

  function providerLabel(provider) {
    if (provider === "gemini") return "Gemini";
    if (provider === "groq") return "Groq fallback";
    if (!provider) return "AI";
    return provider.charAt(0).toUpperCase() + provider.slice(1);
  }

  function latestAssistantMessage() {
    for (let i = state.messages.length - 1; i >= 0; i -= 1) {
      if (state.messages[i].role === "assistant") return state.messages[i];
    }
    return null;
  }

  function reportForDisplay(markdown) {
    return String(markdown || "").replace(/\n[ \t]*#{1,4}[ \t]*Sources[ \t]*\r?\n[\s\S]*$/i, "").trimEnd();
  }

  function renderMarkdown(markdown) {
    if (window.marked && window.DOMPurify) {
      try {
        const html = window.marked.parse(markdown, { gfm: true, breaks: false });
        return window.DOMPurify.sanitize(html, { USE_PROFILES: { html: true }, ADD_ATTR: ["target", "rel"] });
      } catch (error) { console.error("Markdown rendering failed", error); }
    }
    const fallback = document.createElement("pre");
    fallback.className = "plain-report";
    fallback.textContent = markdown;
    return fallback.outerHTML;
  }

  function enhanceLinks(container) {
    container.querySelectorAll("a").forEach((link) => {
      link.target = "_blank";
      link.rel = "noopener noreferrer nofollow";
    });
  }

  function makeBadge(text, extraClass = "") {
    const badge = document.createElement("span");
    badge.className = `badge ${extraClass}`.trim();
    badge.textContent = text;
    return badge;
  }

  function makeToolButton(label, iconName, onClick) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tool-btn";
    btn.innerHTML = `${icon(iconName, 14)}<span>${label}</span>`;
    btn.addEventListener("click", onClick);
    return btn;
  }

  function createUserMessage(message) {
    const article = document.createElement("article");
    article.className = "message message-user";
    const label = document.createElement("span");
    label.className = "message-label";
    label.textContent = message.created_at ? `You · ${formatMessageTime(message.created_at)}` : "You";
    const bubble = document.createElement("div");
    bubble.className = "user-bubble";
    bubble.textContent = message.content;
    article.append(label, bubble);
    return article;
  }

  function createSourcesBox(sources) {
    const valid = (Array.isArray(sources) ? sources : []).filter((source) => {
      if (!source || !source.url) return false;
      try { const url = new URL(source.url); return url.protocol === "http:" || url.protocol === "https:"; } catch (_) { return false; }
    });
    if (!valid.length) return null;
    const box = document.createElement("details");
    box.className = "sources-box";
    box.open = true;
    const summary = document.createElement("summary");
    summary.className = "sources-summary";
    summary.innerHTML = `${icon("globe", 15)}<span class="sources-label">Sources</span><span class="sources-count">${valid.length}</span><span class="sources-hint">Open a source in a new tab</span>${icon("chevron", 15, "sources-chevron")}`;
    const grid = document.createElement("div");
    grid.className = "sources-grid";
    valid.forEach((source, index) => {
      const card = document.createElement("a");
      card.className = "source-card";
      card.href = source.url;
      card.target = "_blank";
      card.rel = "noopener noreferrer nofollow";
      const num = document.createElement("span");
      num.className = "source-num";
      num.textContent = String(index + 1);
      const text = document.createElement("span");
      text.className = "source-text";
      const title = document.createElement("span");
      title.className = "source-title";
      title.textContent = source.title || hostLabel(source.url);
      const host = document.createElement("span");
      host.className = "source-host";
      host.textContent = hostLabel(source.url);
      text.append(title, host);
      card.append(num, text);
      grid.append(card);
    });
    box.append(summary, grid);
    return box;
  }

  function createAssistantMessage(message) {
    const article = document.createElement("article");
    article.className = "message message-assistant";
    const head = document.createElement("div");
    head.className = "message-head";
    const avatar = document.createElement("span");
    avatar.className = "message-avatar";
    avatar.textContent = "S";
    avatar.setAttribute("aria-hidden", "true");
    const author = document.createElement("span");
    author.className = "message-author";
    author.textContent = "Sift";
    head.append(avatar, author);
    if (message.provider) {
      const isGroq = message.provider !== "gemini";
      head.append(makeBadge(providerLabel(message.provider), isGroq ? "badge-groq" : "badge-gemini"));
    }
    if (message.cached) head.append(makeBadge("From cache", "badge-accent"));
    const sourceCount = Array.isArray(message.sources) ? message.sources.length : 0;
    if (sourceCount > 0) head.append(makeBadge(`${sourceCount} ${sourceCount === 1 ? "source" : "sources"}`));
    else if (message.role === "assistant") head.append(makeBadge("Model knowledge only", "badge-warn"));
    if (message.word_count) head.append(makeBadge(`${Number(message.word_count).toLocaleString()} words`));

    const tools = document.createElement("div");
    tools.className = "message-tools";
    const copyBtn = makeToolButton("Copy", "copy", async () => {
      const ok = await copyText(message.content || "");
      showToast(ok ? "Report copied as Markdown." : "Could not copy. Select the text and copy it instead.");
    });
    copyBtn.title = "Copy report as Markdown";
    const downloadBtn = makeToolButton("Download", "download", () => {
      const base = state.activeConversation && state.activeConversation.title ? state.activeConversation.title : "sift-report";
      downloadText(`${slugify(base)}.md`, message.content || "");
      showToast("Report downloaded as Markdown.");
    });
    downloadBtn.title = "Download report as a Markdown file";
    tools.append(copyBtn, downloadBtn);
    if (message.created_at) {
      const time = document.createElement("time");
      time.className = "message-time";
      time.dateTime = message.created_at;
      time.textContent = formatMessageTime(message.created_at);
      tools.append(time);
    }
    head.append(tools);

    const body = document.createElement("div");
    body.className = "report-body";
    body.innerHTML = renderMarkdown(reportForDisplay(message.content || ""));
    enhanceLinks(body);
    article.append(head, body);
    const sourcesBox = createSourcesBox(message.sources);
    if (sourcesBox) article.append(sourcesBox);
    return article;
  }

  function scrollToBottom(smooth = true) {
    window.requestAnimationFrame(() => {
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      els.threadScroll.scrollTo({ top: els.threadScroll.scrollHeight, behavior: smooth && !reduce ? "smooth" : "auto" });
    });
  }

  function updateScrollButton() {
    const el = els.threadScroll;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    els.scrollBottomBtn.hidden = !(state.messages.length > 0 && distance > 280);
  }

  function renderMessages(messages, options = {}) {
    const { scroll = true } = options;
    state.messages = Array.isArray(messages) ? messages.slice() : [];
    const fragment = document.createDocumentFragment();
    state.messages.forEach((message) => {
      fragment.append(message.role === "user" ? createUserMessage(message) : createAssistantMessage(message));
    });
    els.messages.replaceChildren(fragment);
    updateEmptyState();
    syncMenuState();
    if (scroll) scrollToBottom(false);
    window.requestAnimationFrame(updateScrollButton);
  }

  async function copyLatestReport() {
    const message = latestAssistantMessage();
    if (!message) { showToast("No report to copy yet."); return; }
    const ok = await copyText(message.content || "");
    showToast(ok ? "Latest report copied as Markdown." : "Could not copy. Select the text and copy it instead.");
  }

  function downloadLatestReport() {
    const message = latestAssistantMessage();
    if (!message) { showToast("No report to download yet."); return; }
    const base = state.activeConversation && state.activeConversation.title ? state.activeConversation.title : "sift-report";
    downloadText(`${slugify(base)}.md`, message.content || "");
    showToast("Report downloaded as Markdown.");
  }

  /* ---------- Composer and research flow ---------- */

  function showComposerError(message) {
    els.composerError.textContent = message;
    els.composerError.hidden = false;
  }

  function updateComposer() {
    const length = els.composerInput.value.length;
    els.topicCount.textContent = `${length} / ${MAX_MESSAGE}`;
    els.topicCount.classList.toggle("is-near", length > MAX_MESSAGE * 0.9);
    els.composerInput.style.height = "auto";
    els.composerInput.style.height = `${Math.min(els.composerInput.scrollHeight, 180)}px`;
    els.composerClear.hidden = length === 0 || state.busy;
    els.composerClear.disabled = state.busy;
    if (!state.busy) els.sendBtn.disabled = els.composerInput.value.trim().length === 0;
  }

  function setBusy(busy) {
    state.busy = busy;
    els.composerInput.disabled = busy;
    els.composerClear.disabled = busy;
    els.composerForm.classList.toggle("is-disabled", busy);
    els.conversationList.classList.toggle("is-busy", busy);
    els.newChatBtn.disabled = busy;
    els.sendBtn.disabled = busy || els.composerInput.value.trim().length === 0;
    els.composerClear.hidden = busy || els.composerInput.value.length === 0;
    syncMenuState();
  }

  function stopStageTimer() {
    if (state.stageTimer !== null) { window.clearInterval(state.stageTimer); state.stageTimer = null; }
  }

  function setPendingStage(pending, index) {
    const stage = pending.querySelector(".pending-stage");
    const label = pending.querySelector(".pending-step-label");
    if (stage) stage.textContent = STAGES[index];
    if (label) label.textContent = `Step ${index + 1} of ${STAGES.length}`;
    pending.querySelectorAll(".pending-bars span").forEach((bar, i) => {
      bar.classList.toggle("is-done", i < index);
      bar.classList.toggle("is-active", i === index);
    });
  }

  function startStageTimer(pending) {
    stopStageTimer();
    state.stageIndex = 0;
    setPendingStage(pending, 0);
    state.stageTimer = window.setInterval(() => {
      if (state.stageIndex < STAGES.length - 1) { state.stageIndex += 1; setPendingStage(pending, state.stageIndex); }
    }, 4500);
  }

  function createPendingAssistant() {
    const card = document.createElement("article");
    card.className = "message pending-card";
    card.setAttribute("role", "status");
    const top = document.createElement("div");
    top.className = "pending-top";
    const avatar = document.createElement("span");
    avatar.className = "pending-avatar";
    avatar.textContent = "S";
    avatar.setAttribute("aria-hidden", "true");
    const copy = document.createElement("div");
    copy.className = "pending-copy";
    const title = document.createElement("div");
    title.className = "pending-title";
    title.append(document.createTextNode("Researching"));
    const dots = document.createElement("span");
    dots.className = "typing-dots";
    dots.setAttribute("aria-hidden", "true");
    dots.innerHTML = "<span></span><span></span><span></span>";
    title.append(dots);
    const stage = document.createElement("p");
    stage.className = "pending-stage";
    stage.textContent = STAGES[0];
    copy.append(title, stage);
    top.append(avatar, copy);
    const bars = document.createElement("div");
    bars.className = "pending-bars";
    bars.setAttribute("aria-hidden", "true");
    bars.innerHTML = "<span></span><span></span><span></span><span></span>";
    const foot = document.createElement("div");
    foot.className = "pending-foot";
    const stepLabel = document.createElement("span");
    stepLabel.className = "pending-step-label";
    stepLabel.textContent = `Step 1 of ${STAGES.length}`;
    const note = document.createElement("span");
    note.textContent = "This can take a minute or two.";
    foot.append(stepLabel, note);
    card.append(top, bars, foot);
    return card;
  }

  async function sendMessage(text) {
    const message = text.trim();
    if (state.busy) return;
    clearComposerError();
    if (message.length < 3) { showComposerError("Write at least 3 characters."); els.composerInput.focus(); return; }
    if (message.length > MAX_MESSAGE) { showComposerError(`Keep your message under ${MAX_MESSAGE} characters.`); return; }
    const active = state.activeConversation;
    setBusy(true);
    els.composerInput.value = "";
    updateComposer();
    const pendingUser = createUserMessage({ content: message });
    const pendingAssistant = createPendingAssistant();
    els.messages.append(pendingUser, pendingAssistant);
    els.emptyState.hidden = true;
    scrollToBottom();
    startStageTimer(pendingAssistant);

    try {
      const data = await api("/chat", {
        method: "POST",
        body: JSON.stringify({ message, conversation_id: active ? active.id : null }),
      });
      stopStageTimer();
      pendingUser.remove();
      pendingAssistant.remove();
      state.activeConversation = data.conversation;
      state.messages.push(data.user_message, data.assistant_message);
      els.messages.append(createUserMessage(data.user_message), createAssistantMessage(data.assistant_message));
      updateEmptyState();
      updateComposerMode();
      if (state.searchQuery) {
        state.searchQuery = "";
        els.historySearch.value = "";
        els.historySearchClear.hidden = true;
      }
      await loadConversations();
      syncMenuState();
      updateScrollButton();
      scrollToBottom(true);
    } catch (error) {
      stopStageTimer();
      pendingUser.remove();
      pendingAssistant.remove();
      updateEmptyState();
      if (error.status === 401) return;
      els.composerInput.value = message;
      updateComposer();
      showComposerError(error.message || "The response could not be generated. Try again.");
      els.composerInput.focus();
    } finally {
      setBusy(false);
      updateComposer();
      window.requestAnimationFrame(updateScrollButton);
    }
  }

  function handleComposerSubmit(event) {
    event.preventDefault();
    if (state.busy) return;
    sendMessage(els.composerInput.value);
  }

  function handleComposerKeydown(event) {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      if (!state.busy) els.composerForm.requestSubmit();
    }
  }

  function applySuggestion(prompt) {
    els.composerInput.value = prompt;
    updateComposer();
    clearComposerError();
    els.composerInput.focus();
    els.composerInput.setSelectionRange(prompt.length, prompt.length);
  }

  /* ---------- Theme and text size ---------- */

  function storedTheme() {
    try {
      const value = localStorage.getItem(THEME_KEY);
      return value === "light" || value === "dark" ? value : null;
    } catch (_) { return null; }
  }

  function systemTheme() {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }

  function applyTheme(theme) {
    const next = theme === "dark" ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    const target = next === "dark" ? "light" : "dark";
    const targetLabel = target === "dark" ? "Dark" : "Light";
    document.querySelectorAll("[data-theme-toggle]").forEach((btn) => {
      const label = `Switch to ${targetLabel.toLowerCase()} theme`;
      btn.setAttribute("aria-label", label);
      btn.title = label;
    });
    document.querySelectorAll("[data-theme-label]").forEach((node) => { node.textContent = targetLabel; });
    syncMenuState();
  }

  function setThemePreference(pref) {
    if (pref === "system") {
      try { localStorage.removeItem(THEME_KEY); } catch (_) { /* ignore */ }
      applyTheme(systemTheme());
      return;
    }
    const next = pref === "dark" ? "dark" : "light";
    try { localStorage.setItem(THEME_KEY, next); } catch (_) { /* ignore */ }
    applyTheme(next);
  }

  function storedFontSize() {
    try {
      const value = localStorage.getItem(FONT_KEY);
      return value === "compact" || value === "large" ? value : "comfortable";
    } catch (_) { return "comfortable"; }
  }

  function applyFontSize(pref, persist = false) {
    const next = pref === "compact" || pref === "large" ? pref : "comfortable";
    if (next === "comfortable") document.documentElement.removeAttribute("data-font-size");
    else document.documentElement.dataset.fontSize = next;
    if (persist) {
      try {
        if (next === "comfortable") localStorage.removeItem(FONT_KEY);
        else localStorage.setItem(FONT_KEY, next);
      } catch (_) { /* ignore */ }
    }
    syncMenuState();
  }

  function initTheme() {
    applyTheme(storedTheme() || systemTheme());
    const toggle = () => {
      const current = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
      setThemePreference(current === "dark" ? "light" : "dark");
    };
    document.querySelectorAll("[data-theme-toggle]").forEach((btn) => btn.addEventListener("click", toggle));
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const follow = (event) => { if (!storedTheme()) applyTheme(event.matches ? "dark" : "light"); };
    if (typeof query.addEventListener === "function") query.addEventListener("change", follow);
  }

  /* ---------- Dropdown menus, account menu, modal ---------- */

  function menuPanelFor(trigger) {
    return document.getElementById(trigger.dataset.menuTrigger);
  }

  function closeTopMenus() {
    els.menuTriggers.forEach((trigger) => {
      const panel = menuPanelFor(trigger);
      if (!panel) return;
      panel.hidden = true;
      panel.style.left = "";
      trigger.setAttribute("aria-expanded", "false");
    });
  }

  function positionFloatingMenu(trigger, panel, gap = 8) {
    const triggerRect = trigger.getBoundingClientRect();
    const panelWidth = panel.offsetWidth || 280;
    const pad = 10;
    const left = Math.max(pad, Math.min(triggerRect.left, window.innerWidth - panelWidth - pad));
    panel.style.left = `${left - triggerRect.left}px`;
    if (gap !== 8) panel.style.top = `${gap}px`;
  }

  function positionMenuPanel(trigger, panel) {
    panel.style.left = "";
    const triggerRect = trigger.getBoundingClientRect();
    const groupRect = trigger.parentElement.getBoundingClientRect();
    const panelWidth = panel.offsetWidth || 300;
    const pad = 10;
    const leftViewport = Math.max(pad, Math.min(triggerRect.left, window.innerWidth - panelWidth - pad));
    panel.style.left = `${leftViewport - groupRect.left}px`;
  }

  function openTopMenu(trigger, options = {}) {
    const panel = menuPanelFor(trigger);
    if (!panel) return;
    closeTopMenus();
    closeAccountMenu();
    closeConversationMenus();
    panel.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    positionMenuPanel(trigger, panel);
    if (options.focusFirst) {
      const first = panel.querySelector(".menu-item:not(:disabled)");
      if (first) first.focus();
    }
  }

  function toggleTopMenu(trigger) {
    const panel = menuPanelFor(trigger);
    if (!panel) return;
    if (!panel.hidden) { closeTopMenus(); return; }
    openTopMenu(trigger);
  }

  function openAccountMenu() {
    closeTopMenus();
    closeConversationMenus();
    els.accountMenu.hidden = false;
    els.accountBtn.setAttribute("aria-expanded", "true");
  }

  function closeAccountMenu() {
    if (!els.accountMenu) return;
    els.accountMenu.hidden = true;
    els.accountBtn.setAttribute("aria-expanded", "false");
  }

  function toggleAccountMenu() {
    if (els.accountMenu.hidden) openAccountMenu(); else closeAccountMenu();
  }

  function openModal({ title, body, actions = [], trigger = null }) {
    closeAllMenus();
    state.modalTrigger = trigger || document.activeElement;
    state.modalBusy = false;
    els.modalTitle.textContent = title;
    els.modalBody.replaceChildren();
    if (typeof body === "string") els.modalBody.innerHTML = body;
    else if (body) els.modalBody.append(body);
    els.modalActions.replaceChildren();
    actions.forEach((action) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `btn ${action.variant || "btn-ghost"}`;
      btn.textContent = action.label;
      if (action.autofocus) btn.dataset.autofocus = "true";
      btn.addEventListener("click", () => action.onClick(btn));
      els.modalActions.append(btn);
    });
    els.modalActions.hidden = actions.length === 0;
    els.modal.hidden = false;
    window.requestAnimationFrame(() => {
      const target = els.modalCard.querySelector("[data-autofocus]") || els.modalClose;
      if (target) target.focus();
    });
  }

  function closeModal(options = {}) {
    if (els.modal.hidden) return;
    if (state.modalBusy && !options.force) return;
    els.modal.hidden = true;
    state.modalBusy = false;
    const trigger = state.modalTrigger;
    state.modalTrigger = null;
    if (trigger && trigger.isConnected && !trigger.closest("[hidden]")) trigger.focus();
    else if (!els.appView.hidden && !els.composerInput.disabled) els.composerInput.focus();
  }

  function openDeleteModal(conversation, trigger) {
    const body = document.createElement("div");
    const p = document.createElement("p");
    p.textContent = "This permanently deletes the conversation and all of its messages. You cannot undo this.";
    const quote = document.createElement("div");
    quote.className = "modal-quote";
    quote.textContent = conversation.title;
    body.append(p, quote);
    openModal({
      title: "Delete conversation?",
      body,
      trigger,
      actions: [
        { label: "Cancel", variant: "btn-ghost", autofocus: true, onClick: () => closeModal() },
        {
          label: "Delete", variant: "btn-danger",
          onClick: async (btn) => {
            if (state.modalBusy) return;
            state.modalBusy = true;
            btn.disabled = true;
            btn.textContent = "Deleting…";
            try {
              await deleteConversation(conversation.id);
              state.modalBusy = false;
              closeModal({ force: true });
              showToast("Conversation deleted.");
            } catch (error) {
              state.modalBusy = false;
              btn.disabled = false;
              btn.textContent = "Delete";
              if (error.status === 401) return;
              showToast(error.message || "Could not delete the conversation.");
            }
          },
        },
      ],
    });
  }

  function openShortcutsModal(trigger) {
    openModal({
      title: "Keyboard shortcuts",
      trigger,
      body: `<ul class="shortcut-list">
        <li><span>New research</span><div><kbd>Alt</kbd><kbd>N</kbd></div></li>
        <li><span>Focus the composer</span><div><kbd>Ctrl</kbd><kbd>K</kbd></div></li>
        <li><span>Show or hide the library</span><div><kbd>Ctrl</kbd><kbd>B</kbd></div></li>
        <li><span>Send message</span><div><kbd>Enter</kbd></div></li>
        <li><span>New line in the composer</span><div><kbd>Shift</kbd><kbd>Enter</kbd></div></li>
        <li><span>Close menus and dialogs</span><div><kbd>Esc</kbd></div></li>
        <li><span>Show this list</span><div><kbd>?</kbd></div></li>
      </ul>
      <p class="modal-note">On macOS, use Command instead of Ctrl where shown.</p>`,
    });
  }

  function openAboutModal(trigger) {
    openModal({
      title: "About Sift",
      trigger,
      body: `<p>Sift turns a research topic into a detailed, sourced report. It searches the web with Tavily, then asks Gemini to write the report. If Gemini is unavailable, Groq takes over.</p>
      <ul class="about-list">
        <li>Reports include a verified list of sources from the live search.</li>
        <li>Follow-up questions use the earlier conversation as context.</li>
        <li>Conversations are private to your account and saved for later.</li>
        <li>You can copy any report or download it as a Markdown file.</li>
      </ul>
      <p class="modal-note">Inline citations come from the language model. Always check an important claim against the linked source.</p>`,
    });
  }

  /* ---------- Wiring ---------- */

  function initMenus() {
    els.menuTriggers.forEach((trigger, index) => {
      const panel = menuPanelFor(trigger);
      trigger.addEventListener("click", (event) => {
        event.stopPropagation();
        toggleTopMenu(trigger);
      });
      trigger.addEventListener("keydown", (event) => {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          openTopMenu(trigger, { focusFirst: true });
        } else if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
          event.preventDefault();
          const step = event.key === "ArrowRight" ? 1 : -1;
          const next = els.menuTriggers[(index + step + els.menuTriggers.length) % els.menuTriggers.length];
          if (next) next.focus();
        }
      });
      if (!panel) return;
      panel.addEventListener("click", (event) => event.stopPropagation());
      panel.addEventListener("keydown", (event) => {
        const items = Array.from(panel.querySelectorAll(".menu-item:not(:disabled)"));
        const current = items.indexOf(document.activeElement);
        if (event.key === "ArrowDown") {
          event.preventDefault();
          items[(current + 1 + items.length) % items.length]?.focus();
        } else if (event.key === "ArrowUp") {
          event.preventDefault();
          items[(current - 1 + items.length) % items.length]?.focus();
        } else if (event.key === "Home") {
          event.preventDefault();
          items[0]?.focus();
        } else if (event.key === "End") {
          event.preventDefault();
          items[items.length - 1]?.focus();
        } else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          closeTopMenus();
          trigger.focus();
        } else if (event.key === "Tab") {
          closeTopMenus();
        }
      });
    });

    els.miNewResearch.addEventListener("click", () => { closeAllMenus(); startNewConversation({ focus: true }); });
    els.miCopyReport.addEventListener("click", () => { closeAllMenus(); copyLatestReport(); });
    els.miDownloadReport.addEventListener("click", () => { closeAllMenus(); downloadLatestReport(); });
    els.miToggleLibrary.addEventListener("click", () => { closeAllMenus(); toggleHistory(); });
    els.themeOptions.forEach((btn) => {
      btn.addEventListener("click", () => { closeAllMenus(); setThemePreference(btn.dataset.themeOption); });
    });
    els.fontOptions.forEach((btn) => {
      btn.addEventListener("click", () => { closeAllMenus(); applyFontSize(btn.dataset.fontOption, true); });
    });
    const helpTrigger = els.menuTriggers.find((t) => t.dataset.menuTrigger === "menu-help") || null;
    els.miShortcuts.addEventListener("click", () => { closeAllMenus(); openShortcutsModal(helpTrigger); });
    els.miAbout.addEventListener("click", () => { closeAllMenus(); openAboutModal(helpTrigger); });
    els.miApiDocs.addEventListener("click", () => { closeAllMenus(); });
  }

  function init() {
    initTheme();
    applyFontSize(storedFontSize(), false);

    els.authForm.addEventListener("submit", handleAuthSubmit);
    els.authTabs.forEach((tab) => {
      tab.addEventListener("click", () => { if (!els.authSubmit.disabled) setAuthMode(tab.dataset.mode); });
    });
    els.passwordToggle.addEventListener("click", () => setPasswordVisible(els.authPassword.type === "password"));
    [els.authEmail, els.authPassword].forEach((input) => input.addEventListener("input", () => { if (!els.authError.hidden) setAuthError(""); }));

    initMenus();
    els.accountBtn.addEventListener("click", (event) => { event.stopPropagation(); toggleAccountMenu(); });
    els.accountMenu.addEventListener("click", (event) => event.stopPropagation());
    els.logoutBtn.addEventListener("click", handleLogout);

    els.sidebarClose.addEventListener("click", closeSidebar);
    els.sidebarBackdrop.addEventListener("click", closeSidebar);
    els.newChatBtn.addEventListener("click", () => startNewConversation({ focus: true }));
    els.brandHome.addEventListener("click", (event) => { event.preventDefault(); startNewConversation({ focus: true }); });
    els.historySearch.addEventListener("input", () => {
      state.searchQuery = els.historySearch.value;
      state.renamingId = null;
      els.historySearchClear.hidden = state.searchQuery.length === 0;
      renderConversations();
    });
    els.historySearchClear.addEventListener("click", () => {
      state.searchQuery = "";
      els.historySearch.value = "";
      els.historySearchClear.hidden = true;
      renderConversations();
      els.historySearch.focus();
    });

    els.composerForm.addEventListener("submit", handleComposerSubmit);
    els.composerInput.addEventListener("input", () => { updateComposer(); clearComposerError(); });
    els.composerInput.addEventListener("keydown", handleComposerKeydown);
    els.composerClear.addEventListener("click", () => { els.composerInput.value = ""; updateComposer(); clearComposerError(); els.composerInput.focus(); });
    els.suggestions.forEach((button) => button.addEventListener("click", () => applySuggestion(button.dataset.prompt || "")));

    els.threadScroll.addEventListener("scroll", updateScrollButton, { passive: true });
    els.scrollBottomBtn.addEventListener("click", () => scrollToBottom(true));

    els.modalClose.addEventListener("click", () => closeModal());
    els.modal.querySelectorAll("[data-modal-close]").forEach((node) => node.addEventListener("click", () => closeModal()));
    els.modal.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeModal();
        return;
      }
      if (event.key !== "Tab") return;
      const focusables = Array.from(els.modalCard.querySelectorAll('button:not(:disabled), a[href], input:not(:disabled), [tabindex]:not([tabindex="-1"])')).filter((el) => el.offsetParent !== null);
      if (!focusables.length) { event.preventDefault(); els.modalCard.focus(); return; }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && (document.activeElement === first || !els.modalCard.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });

    document.addEventListener("click", () => closeAllMenus());
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        if (!els.modal.hidden) { closeModal(); return; }
        const openTrigger = els.menuTriggers.find((t) => { const p = menuPanelFor(t); return p && !p.hidden; });
        if (openTrigger) { closeTopMenus(); openTrigger.focus(); return; }
        if (!els.accountMenu.hidden) { closeAccountMenu(); els.accountBtn.focus(); return; }
        if (state.openConversationMenuId !== null) {
          const id = state.openConversationMenuId;
          closeConversationMenus();
          els.conversationList.querySelector(`.conversation-row[data-id="${id}"] .conversation-more`)?.focus();
          return;
        }
        if (els.sidebar.classList.contains("is-open")) closeSidebar();
        return;
      }
      if (els.appView.hidden || !els.modal.hidden) return;
      const target = event.target;
      const typing = target instanceof HTMLElement && (target.matches("input, textarea, select") || target.isContentEditable);
      if (event.altKey && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === "n") {
        event.preventDefault();
        if (!state.busy) startNewConversation({ focus: true });
        return;
      }
      if (event.key === "?" && !typing && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        openShortcutsModal(els.menuTriggers.find((t) => t.dataset.menuTrigger === "menu-help") || null);
        return;
      }
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "b") {
        event.preventDefault();
        toggleHistory();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        closeAllMenus();
        if (!els.composerInput.disabled) els.composerInput.focus();
      }
    });

    window.addEventListener("resize", () => {
      closeAllMenus();
      if (!isCompactLayout() && els.sidebar.classList.contains("is-open")) closeSidebar();
      updateComposer();
      syncMenuState();
      updateScrollButton();
    });

    updateComposer();
    updateComposerMode();
    updateEmptyState();
    updateScrollButton();
    syncMenuState();
    restoreSession();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
