(function () {
  "use strict";
  var CATEGORIES = {
    windows: "Windows and System",
    linux: "Linux and Commands",
    web: "Web Development",
    dev: "Dev Tools and Setup",
    productivity: "Productivity",
    cybersecurity: "Cybersecurity"
  };
  var ICONS = { windows: "🪟", linux: "🐧", web: "🌐", dev: "🛠️", productivity: "⚡", cybersecurity: "🛡️" };
  var BLURBS = {
    windows: "Updates, profiles, printers, BSOD and system repair.",
    linux: "Permissions, services, disk, SSH and package fixes.",
    web: "CORS, layout, servers and performance debugging.",
    dev: "Docker, SSH, Node versions and Git automation.",
    productivity: "Startup, shortcuts, scripts and command line speed.",
    cybersecurity: "Encryption, Wireshark, VPN and scanning basics."
  };

  function slugify(title) {
    return title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "note";
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function plain(s) { return String(s).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(); }
  function noteUrl(note, prefix) { return (prefix || "") + "notes/" + slugify(note.title) + ".html"; }

  /* Analytics (GoatCounter, privacy friendly, no cookies).
     Set GOATCOUNTER_CODE to your GoatCounter site code to enable.
     While it is empty, nothing is loaded and no requests are made. */
  var GOATCOUNTER_CODE = "notedesk";
  if (GOATCOUNTER_CODE) {
    var gc = document.createElement("script");
    gc.async = true;
    gc.src = "https://gc.zgo.at/count.js";
    gc.setAttribute("data-goatcounter", "https://" + GOATCOUNTER_CODE + ".goatcounter.com/count");
    document.head.appendChild(gc);
  }

  /* Offline support: register the service worker on https only.
     Path is resolved from this script so subfolder pages register the root worker. */
  if ("serviceWorker" in navigator && window.location.protocol === "https:") {
    var swUrl = new URL("sw.js", (document.currentScript && document.currentScript.src) || window.location.href);
    navigator.serviceWorker.register(swUrl).catch(function () {});
  }

  /* Theme: a saved value is only honoured if it is valid. With no valid
     saved theme, follow the operating system preference. */
  (function initTheme() {
    var saved = null;
    try { saved = localStorage.getItem("notedesk-theme"); } catch (e) {}
    if (saved === "light" || saved === "dark") {
      document.documentElement.dataset.theme = saved;
    } else {
      if (saved !== null) { try { localStorage.removeItem("notedesk-theme"); } catch (e) {} }
      if (window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches) {
        document.documentElement.dataset.theme = "light";
      } else if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) {
        document.documentElement.dataset.theme = "dark";
      }
    }
  })();
  function applyThemeLabel() {
    var dark = document.documentElement.dataset.theme !== "light";
    document.querySelectorAll("[data-theme-toggle]").forEach(function (b) {
      b.textContent = dark ? "☀ Light" : "☾ Dark";
      b.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
    });
  }
  document.querySelectorAll("[data-theme-toggle]").forEach(function (b) {
    b.addEventListener("click", function () {
      var next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
      document.documentElement.dataset.theme = next;
      try { localStorage.setItem("notedesk-theme", next); } catch (e) {}
      applyThemeLabel();
    });
  });
  applyThemeLabel();

  /* Footer year and back to top */
  document.querySelectorAll("[data-year]").forEach(function (el) { el.textContent = new Date().getFullYear(); });
  var topBtn = document.querySelector("[data-back-top]");
  if (topBtn) {
    var syncTopBtn = function () {
      var show = window.scrollY > 600;
      topBtn.classList.toggle("show", show);
      /* Hidden means not focusable and not announced. */
      topBtn.tabIndex = show ? 0 : -1;
      if (show) topBtn.removeAttribute("aria-hidden");
      else topBtn.setAttribute("aria-hidden", "true");
    };
    window.addEventListener("scroll", syncTopBtn, { passive: true });
    syncTopBtn();
    topBtn.addEventListener("click", function () { window.scrollTo({ top: 0, behavior: "smooth" }); });
  }

  /* Copy buttons (note pages). Only say Copied when a copy really worked.
     On failure, try the older selection copy, then select the text and
     say so honestly instead of claiming success. */
  document.querySelectorAll("[data-copy]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var terminal = btn.closest(".terminal");
      var code = terminal ? terminal.querySelector("code") : null;
      if (!code) return;
      var reset = function () { setTimeout(function () { btn.textContent = "Copy"; }, 3000); };
      var done = function () { btn.textContent = "Copied"; reset(); };
      var fallback = function () {
        var copied = false;
        try {
          var area = document.createElement("textarea");
          area.value = code.textContent;
          area.setAttribute("readonly", "");
          area.style.position = "fixed";
          area.style.opacity = "0";
          document.body.appendChild(area);
          area.select();
          copied = !!(document.execCommand && document.execCommand("copy"));
          document.body.removeChild(area);
        } catch (e) { copied = false; }
        if (copied) { done(); return; }
        try {
          var range = document.createRange();
          range.selectNodeContents(code);
          var selection = window.getSelection();
          selection.removeAllRanges();
          selection.addRange(range);
        } catch (e) {}
        btn.textContent = "Copy failed, text selected for manual copy";
        reset();
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code.textContent).then(done, fallback);
      } else {
        fallback();
      }
    });
  });

  /* Contact form (Web3Forms, unchanged endpoint and fields) */
  var form = document.getElementById("contactForm");
  if (form) {
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var err = document.getElementById("formError");
      var ok = document.getElementById("formSuccess");
      var btn = form.querySelector("button[type=submit]");
      if (err) err.style.display = "none";
      if (btn) { btn.disabled = true; btn.textContent = "Sending..."; }
      fetch("https://api.web3forms.com/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(Object.fromEntries(new FormData(form).entries()))
      }).then(function (r) { return r.json(); }).then(function (data) {
        if (data.success) {
          form.style.display = "none";
          if (ok) { ok.style.display = "block"; if (ok.focus) ok.focus(); }
        } else { throw new Error("submit failed"); }
      }).catch(function () {
        if (err) { err.style.display = "block"; if (err.focus) err.focus(); }
        if (btn) { btn.disabled = false; btn.textContent = "Send Message"; }
      });
    });
  }

  /* Consistent line icons for tool cards (inline SVG, no icon font). */
  var ICON_PATHS = {
    "subnet-calculator": '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 10h4M7 14h7"/>',
    "password-generator": '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 4l3 3M14 7l3 3"/>',
    "powershell-command-builder": '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9l4 3-4 3M13 15h4"/>',
    "cron-expression-builder": '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    "chmod-calculator": '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    "json-formatter": '<path d="M8 4c-2 0-3 1-3 3v3c0 1-1 2-2 2 1 0 2 1 2 2v3c0 2 1 3 3 3M16 4c2 0 3 1 3 3v3c0 1 1 2 2 2-1 0-2 1-2 2v3c0 2-1 3-3 3"/>',
    "dns-lookup": '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
    "common-ports": '<path d="M9 3v6M15 3v6M6 9h12v3a6 6 0 0 1-12 0zM12 18v3"/>',
    "raid-calculator": '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v12c0 2 4 3 8 3s8-1 8-3V6M4 12c0 2 4 3 8 3s8-1 8-3"/>',
    "bandwidth-calculator": '<path d="M4 18a9 9 0 1 1 16 0"/><path d="M12 14l4-5"/><circle cx="12" cy="14" r="1.6"/>',
    "uuid-generator": '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h.01M11 10h.01M15 10h.01M7 14h10"/>',
    "encoding-tools": '<path d="M8 6l-5 6 5 6M16 6l5 6-5 6"/>',
    "timestamp-converter": '<circle cx="12" cy="12" r="9"/><path d="M12 8v4l-3 2"/>',
    "http-status-codes": '<path d="M5 4h14v16H5z"/><path d="M9 9h6M9 13h6M9 17h4"/>',
    "windows-event-ids": '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 12h16M12 4v16"/>',
    "text-diff": '<path d="M7 4v16M17 4v16M7 8h6M11 16h6"/>',
    "world-clock": '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
    "certificate-expiry-checker": '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6"/><circle cx="12" cy="17" r="2"/>',
    "jwt-decoder": '<path d="M4 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 1 0 0 4v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 1 0 0-4z"/><path d="M13 6v2M13 11v2M13 16v2"/>',
    "hash-generator": '<path d="M9 4L7 20M17 4l-2 16M4 9h17M3 15h17"/>',
    "email-authentication-checker": '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3 7l9 6 9-6"/>',
    "regex-tester": '<circle cx="11" cy="11" r="7"/><path d="M16 16l5 5"/>',
    "cidr-overlap-checker": '<circle cx="9" cy="12" r="6"/><circle cx="15" cy="12" r="6"/>',
    "mac-address-tools": '<path d="M4 4h7l9 9-7 7-9-9z"/><circle cx="8" cy="8" r="1.6"/>',
    "qr-code-generator": '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3v3h-3zM21 14v.01M14 21v.01M18 18h3v3h-3z"/>',
    "wifi-qr-code-generator": '<path d="M5 12a10 10 0 0 1 14 0M8 15a6 6 0 0 1 8 0"/><circle cx="12" cy="19" r="1.4"/><path d="M3 5h4v4H3zM17 5h4v4h-4z"/>',
    "ip-address-converter": '<path d="M7 4v13M7 4L4 7M7 4l3 3M17 20V7M17 20l3-3M17 20l-3-3"/>',
    "ipv4-range-expander": '<path d="M4 12h16M4 12l4-4M4 12l4 4M20 12l-4-4M20 12l-4 4"/>',
    "mac-vendor-lookup": '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8" cy="11" r="2"/><path d="M5 17c1-2 5-2 6 0M14 9h4M14 13h4"/>',
    "yaml-json-converter": '<path d="M7 4L3 12l4 8M17 4l4 8-4 8M13 5l-2 14"/>',
    "json-to-csv-converter": '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M10 4v16M16 4v16"/>',
    "list-converter": '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6h.01M4 12h.01M4 18h.01"/>',
    "url-parser": '<path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1.5 1.5M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7L12.5 18.5"/>',
    "user-agent-parser": '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M3 8h18M6 6h.01M9 6h.01M9 21h6M12 17v4"/>',
    "text-statistics-case-converter": '<path d="M5 19L10 5l5 14M6.5 14h7M16 19V9M16 9l3 3M19 9l-3 3"/>',
    "docker-run-to-compose": '<rect x="3" y="10" width="5" height="5"/><rect x="9" y="10" width="5" height="5"/><rect x="15" y="10" width="5" height="5"/><rect x="9" y="4" width="5" height="5"/><path d="M3 19c3 2 15 2 18-2"/>',
    "git-cheatsheet": '<circle cx="6" cy="6" r="2.5"/><circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="8" r="2.5"/><path d="M6 8.5v7M18 10.5c0 4-6 3-9 5"/>',
    "regex-cheatsheet": '<path d="M12 3v18M5 7l14 10M19 7L5 17"/>'
  };
  function toolSlug(href) {
    var m = String(href || "").match(/tools\/([a-z0-9-]+)\.html/);
    return m ? m[1] : null;
  }
  document.querySelectorAll("[data-tool-card]").forEach(function (card) {
    var slug = toolSlug(card.getAttribute("href"));
    var icon = card.querySelector(".icon");
    if (slug && icon && ICON_PATHS[slug]) {
      icon.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICON_PATHS[slug] + "</svg>";
    }
  });

  /* Favourites and recently used tools. localStorage only, no account,
     nothing leaves the browser. Clear button wipes both lists.
     Wrapped in try/catch: corrupted storage or a DOM surprise here must
     never stop the keyboard shortcut or notes search below. */
  (function initPersonal() {
  try {
  var FAV_KEY = "notedesk-favourites", RECENT_KEY = "notedesk-recent";
  var FAV_LIMIT = 12;
  function readList(key) {
    /* Validate every item: storage may hold anything (hand edited,
       written by an older version, corrupted). Only known tool slugs
       with a string title survive, de-duplicated and capped. */
    try {
      var v = JSON.parse(localStorage.getItem(key) || "[]");
      if (!Array.isArray(v)) return [];
      var seen = {}, out = [];
      v.forEach(function (t) {
        if (!t || typeof t !== "object" || Array.isArray(t)) return;
        if (typeof t.slug !== "string" || !ICON_PATHS[t.slug]) return;
        if (typeof t.title !== "string" || !t.title.trim()) return;
        if (seen[t.slug]) return;
        seen[t.slug] = true;
        out.push({ slug: t.slug, title: t.title.trim().slice(0, 120) });
      });
      return out.slice(0, FAV_LIMIT);
    } catch (e) { return []; }
  }
  function writeList(key, list) {
    try { localStorage.setItem(key, JSON.stringify(list.slice(0, FAV_LIMIT))); } catch (e) {}
  }
  /* Record a visit when on a tool page. */
  var currentSlug = toolSlug(window.location.pathname);
  if (currentSlug && ICON_PATHS[currentSlug]) {
    var titleEl = document.querySelector("h1");
    var recent = readList(RECENT_KEY).filter(function (t) { return t.slug !== currentSlug; });
    recent.unshift({ slug: currentSlug, title: titleEl ? titleEl.textContent.trim() : currentSlug });
    writeList(RECENT_KEY, recent);
  }
  function isFav(slug) { return readList(FAV_KEY).some(function (t) { return t.slug === slug; }); }
  var favMsgTimer = null;
  function showFavMessage(text) {
    var msg = document.querySelector("[data-fav-message]");
    if (!msg) {
      msg = document.createElement("div");
      msg.className = "fav-message";
      msg.setAttribute("data-fav-message", "");
      msg.setAttribute("role", "status");
      msg.setAttribute("aria-live", "polite");
      document.body.appendChild(msg);
    }
    msg.hidden = false;
    /* Set the text a tick after the live region exists so screen
       readers announce it. */
    msg.textContent = "";
    setTimeout(function () { msg.textContent = text; }, 50);
    if (favMsgTimer) clearTimeout(favMsgTimer);
    favMsgTimer = setTimeout(function () { msg.hidden = true; }, 4500);
  }
  function toggleFav(slug, title) {
    var favs = readList(FAV_KEY);
    if (favs.some(function (t) { return t.slug === slug; })) {
      favs = favs.filter(function (t) { return t.slug !== slug; });
    } else if (favs.length >= FAV_LIMIT) {
      /* Say so instead of silently dropping the oldest favourite. */
      showFavMessage("Favourites is full (" + FAV_LIMIT + " tools). Remove one with its star to save another.");
      syncFavButtons();
      return;
    } else {
      favs.unshift({ slug: slug, title: title });
    }
    writeList(FAV_KEY, favs);
    syncFavButtons(); renderPersonal();
  }
  var STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 16.9l-5.4 2.9 1.1-6.1L3.2 9.4l6.1-.8z"/></svg>';
  function syncFavButtons() {
    document.querySelectorAll("[data-fav-btn]").forEach(function (btn) {
      var on = isFav(btn.getAttribute("data-fav-btn"));
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      btn.setAttribute("aria-label", (on ? "Remove " : "Save ") + btn.getAttribute("data-fav-title") + (on ? " from" : " to") + " favourites");
    });
  }
  function makeFavButton(slug, title) {
    var btn = document.createElement("button");
    btn.type = "button"; btn.className = "fav-btn";
    btn.setAttribute("data-fav-btn", slug);
    btn.setAttribute("data-fav-title", title);
    btn.innerHTML = STAR;
    btn.addEventListener("click", function (ev) {
      ev.preventDefault(); ev.stopPropagation();
      toggleFav(slug, btn.getAttribute("data-fav-title"));
    });
    return btn;
  }
  /* The star must not be nested inside the card link (a button inside
     an anchor is invalid and breaks keyboard and screen reader use).
     Wrap the card link in a wrapper div and put the button beside it;
     CSS positions the star over the card corner. */
  document.querySelectorAll("[data-tool-card]").forEach(function (card) {
    var slug = toolSlug(card.getAttribute("href"));
    if (!slug) return;
    var parent = card.parentNode;
    if (!parent) return;
    var wrap = parent.classList && parent.classList.contains("tool-card-wrap") ? parent : null;
    if (wrap && wrap.querySelector("[data-fav-btn]")) return;
    var h = card.querySelector("h3");
    var btn = makeFavButton(slug, h ? h.textContent.trim() : slug);
    if (!wrap) {
      wrap = document.createElement("div");
      wrap.className = "tool-card-wrap";
      parent.insertBefore(wrap, card);
      wrap.appendChild(card);
    }
    wrap.appendChild(btn);
  });
  function personalCards(list, prefix) {
    return '<div class="tool-grid">' + list.map(function (t) {
      var icon = ICON_PATHS[t.slug] ? '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICON_PATHS[t.slug] + "</svg>" : "";
      return '<div class="tool-card-wrap"><a class="tool-card" href="' + prefix + "tools/" + t.slug + '.html"><span class="icon" aria-hidden="true">' +
        icon + "</span><h3>" + esc(t.title) + '</h3></a><button type="button" class="fav-btn" data-fav-btn="' + esc(t.slug) +
        '" data-fav-title="' + esc(t.title) + '">' + STAR + "</button></div>";
    }).join("") + "</div>";
  }
  function personalPrefix() {
    /* The 404 page can be served at any URL depth, so its personal
       cards need root-absolute links. Category pages sit one level down. */
    if (document.querySelector("[data-root-absolute]")) return "/";
    if (window.location.pathname.indexOf("/categories/") !== -1) return "../";
    return "";
  }
  function renderPersonal() {
    var favs = readList(FAV_KEY), rec = readList(RECENT_KEY);
    document.querySelectorAll("[data-personal]").forEach(function (section) {
      var prefix = personalPrefix();
      var favBox = section.querySelector("[data-favourites]");
      var recBox = section.querySelector("[data-recent]");
      if (favBox) favBox.innerHTML = favs.length ? '<h3 class="personal-label">Favourites</h3>' + personalCards(favs, prefix) : "";
      if (recBox) recBox.innerHTML = rec.length ? '<h3 class="personal-label">Recently used</h3>' + personalCards(rec.slice(0, 6), prefix) : "";
      section.hidden = !(favs.length || rec.length);
      /* Personal card stars are fresh DOM each render: bind them. */
      section.querySelectorAll("[data-fav-btn]").forEach(function (btn) {
        btn.addEventListener("click", function (ev) {
          ev.preventDefault(); ev.stopPropagation();
          toggleFav(btn.getAttribute("data-fav-btn"), btn.getAttribute("data-fav-title"));
        });
      });
    });
    syncFavButtons();
    /* Lets the tools page search re-filter Your tools after a render. */
    try { document.dispatchEvent(new Event("notedesk:personal-rendered")); } catch (e) {}
  }
  document.querySelectorAll("[data-clear-personal]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      try { localStorage.removeItem(FAV_KEY); localStorage.removeItem(RECENT_KEY); } catch (e) {}
      syncFavButtons(); renderPersonal();
    });
  });
  syncFavButtons(); renderPersonal();
  } catch (e) { /* Personal tools are an enhancement; never break the page. */ }
  })();
  /* The footer promises press / to search. Only keep that promise on
     pages that actually have a search box. */
  if (!document.querySelector('input[type="search"]')) {
    document.querySelectorAll(".site-footer kbd").forEach(function (kbd) {
      if (kbd.textContent.trim() !== "/") return;
      var parent = kbd.parentNode;
      if (!parent) return;
      var prev = kbd.previousSibling, next = kbd.nextSibling;
      if (prev && prev.nodeType === 3) prev.textContent = prev.textContent.replace(/\s*Press\s*$/, "");
      if (next && next.nodeType === 3) next.textContent = next.textContent.replace(/^\s*to search\./, "");
      parent.removeChild(kbd);
    });
  }

  /* Keyboard: press / to jump to search, Esc clears it. */
  document.addEventListener("keydown", function (ev) {
    var tag = (ev.target && ev.target.tagName) || "";
    var typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (ev.target && ev.target.isContentEditable);
    if (ev.key === "/" && !typing && !ev.metaKey && !ev.ctrlKey && !ev.altKey) {
      var search = document.querySelector('input[type="search"]');
      if (search) { ev.preventDefault(); search.focus(); search.select(); }
    } else if (ev.key === "Escape" && tag === "INPUT" && ev.target.type === "search") {
      ev.target.value = "";
      ev.target.dispatchEvent(new Event("input", { bubbles: true }));
      ev.target.blur();
    }
  });

  var needsNotes = document.querySelector("[data-notes-index]");
  if (!needsNotes) return;

  fetch("notes.json").then(function (r) {
    if (!r.ok) throw new Error("notes.json " + r.status);
    return r.json();
  }).then(function (notes) {
    if (!Array.isArray(notes)) throw new Error("notes.json is not a list");
    /* Old deep links: notes.html#note-<id> goes to the note page.
       Zero padded ids such as #note-01 work, and changing the hash
       while already on this page redirects too. */
    var redirectFromHash = function () {
      var hashMatch = window.location.hash.match(/^#note-0*(\d+)$/i);
      if (!hashMatch) return false;
      var target = notes.filter(function (n) { return Number(n.id) === Number(hashMatch[1]); })[0];
      if (!target) return false;
      window.location.replace(noteUrl(target));
      return true;
    };
    window.addEventListener("hashchange", redirectFromHash);
    if (redirectFromHash()) return;
    if (document.querySelector("[data-notes-index]")) renderIndex(notes);
  }).catch(function () {
    /* Keep the static no-JS list already in the page. Only show an
       error when there is no existing list to fall back on. */
    document.querySelectorAll("[data-notes-fallback]").forEach(function (el) {
      if (!el.querySelector("a")) {
        el.innerHTML = '<div class="empty-state">Notes could not be loaded. Please refresh the page.</div>';
      }
    });
    var rc = document.querySelector("[data-result-count]");
    if (rc && document.querySelector("[data-notes-fallback] a")) {
      rc.textContent = "Search is unavailable right now. The full list of notes is below.";
    }
  });

  function renderIndex(notes) {
    var params = new URLSearchParams(window.location.search);
    var activeCategory = params.get("category") || "all";
    if (activeCategory !== "all" && !CATEGORIES[activeCategory]) activeCategory = "all";
    var searchInput = document.getElementById("noteSearch");
    if (searchInput && params.get("search")) searchInput.value = params.get("search");
    var list = document.querySelector("[data-note-list]");
    var filterBox = document.querySelector("[data-filters]");
    var resultCount = document.querySelector("[data-result-count]");

    function counts() {
      var c = { all: notes.length };
      notes.forEach(function (n) { c[n.category] = (c[n.category] || 0) + 1; });
      return c;
    }
    function renderFilters(restoreFocus) {
      var c = counts();
      var keys = ["all"].concat(Object.keys(CATEGORIES));
      filterBox.innerHTML = keys.map(function (key) {
        var label = key === "all" ? "All notes" : CATEGORIES[key];
        return '<button type="button" class="filter-btn' + (key === activeCategory ? " active" : "") +
          '" data-category="' + key + '" aria-pressed="' + (key === activeCategory) + '"><span>' + label +
          '</span><span class="count">' + (c[key] || 0) + "</span></button>";
      }).join("");
      filterBox.querySelectorAll("[data-category]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          activeCategory = btn.dataset.category;
          var url = new URL(window.location.href);
          if (activeCategory === "all") url.searchParams.delete("category");
          else url.searchParams.set("category", activeCategory);
          window.history.replaceState(null, "", url);
          renderFilters(true); renderList();
        });
      });
      if (restoreFocus) {
        var activeBtn = filterBox.querySelector('[data-category="' + activeCategory + '"]');
        if (activeBtn) activeBtn.focus();
      }
    }
    /* Tokenised word-boundary search. Whole tokens only (with a light
       plural stem and a prefix allowance for tokens of 4+ characters),
       so "wi-fi" finds the WiFi note instead of every note containing
       the letters wi or fi, "c++" is a token of its own, and the word
       "note" only finds notes that actually use that word. */
    function stem(token) {
      if (token.length > 4 && /ies$/.test(token)) return token.slice(0, -3) + "y";
      if (token.length > 4 && /(ses|xes|zes|ches|shes)$/.test(token)) return token.slice(0, -2);
      if (token.length > 3 && /s$/.test(token) && !/ss$/.test(token)) return token.slice(0, -1);
      return token;
    }
    function tokensOf(text) {
      var out = [], seen = {};
      var parts = String(text).toLowerCase().match(/[a-z0-9]+[+#]*|[+#]+/g) || [];
      parts.forEach(function (t) {
        var st = stem(t);
        if (!seen[st]) { seen[st] = true; out.push(st); }
      });
      /* Hyphenated words also count joined: wi-fi in text matches wifi. */
      var joined = String(text).toLowerCase().match(/[a-z0-9]+(?:-[a-z0-9]+)+/g) || [];
      joined.forEach(function (t) {
        var st = stem(t.replace(/-/g, ""));
        if (!seen[st]) { seen[st] = true; out.push(st); }
      });
      return out;
    }
    function tokenSet(text) {
      var set = {};
      tokensOf(text).forEach(function (t) { set[t] = true; });
      return set;
    }
    function noteFields(note) {
      if (note._fields) return note._fields;
      var body = (CATEGORIES[note.category] || "") + " " +
        ((note.keywords || []).concat(note.tags || []).join(" ")) + " " +
        (note.fixes || []).map(function (f) {
          return (f.title || "") + " " + (f.steps || []).map(plain).join(" ");
        }).join(" ");
      note._fields = {
        title: tokenSet(note.title),
        problem: tokenSet(plain(note.problem)),
        body: tokenSet(body),
        titlePhrase: tokensOf(note.title).join(" ")
      };
      return note._fields;
    }
    /* Query groups: whitespace separates groups, a hyphen inside a
       group may match joined (wi-fi -> wifi) or as separate tokens. */
    function queryGroups(q) {
      return q.toLowerCase().split(/\s+/).filter(Boolean).map(function (group) {
        var parts = group.match(/[a-z0-9]+[+#]*|[+#]+/g) || [];
        return { parts: parts.map(stem), joined: stem(parts.join("")) };
      }).filter(function (g) { return g.parts.length > 0; });
    }
    function tokenHit(token, set) {
      if (set[token]) return 2; /* exact token */
      if (token.length >= 4 && !/[+#]/.test(token)) {
        for (var key in set) {
          if (key.indexOf(token) === 0) return 1; /* prefix, e.g. print -> printer */
        }
      }
      return 0;
    }
    function groupScore(group, fields) {
      /* Best field score for this group, 0 when it does not match. */
      var candidates = [group.joined].concat(group.parts.length > 1 ? [null] : []);
      var best = 0;
      candidates.forEach(function (cand) {
        var score;
        if (cand === null) {
          /* Separate parts must each match somewhere. */
          var ok = group.parts.every(function (part) {
            return tokenHit(part, fields.title) || tokenHit(part, fields.problem) || tokenHit(part, fields.body);
          });
          score = ok ? 2 : 0;
        } else {
          score = tokenHit(cand, fields.title) * 10 +
                  tokenHit(cand, fields.problem) * 4 +
                  tokenHit(cand, fields.body) * 2;
        }
        if (score > best) best = score;
      });
      return best;
    }
    function scoreNote(note, q, groups) {
      if (!q) return 0;
      var numberMatch = q.trim().match(/^(?:note\s*)?#?\s*0*(\d+)$/i);
      if (numberMatch) return Number(note.id) === Number(numberMatch[1]) ? 1000 : -1;
      if (!groups.length) return -1;
      var fields = noteFields(note);
      var total = 0;
      for (var i = 0; i < groups.length; i++) {
        var gs = groupScore(groups[i], fields);
        if (!gs) {
          /* Last chance: the whole query joined is one token, as in
             "wi fi" or "power shell". */
          var joinedAll = stem(groups.map(function (g) { return g.joined; }).join(""));
          var joinedScore = tokenHit(joinedAll, fields.title) * 10 +
                            tokenHit(joinedAll, fields.problem) * 4 +
                            tokenHit(joinedAll, fields.body) * 2;
          return joinedScore > 0 ? joinedScore : -1;
        }
        total += gs;
      }
      /* Ranking: an exact title match first, then title phrase matches. */
      var phrase = groups.map(function (g) { return g.joined; }).join(" ");
      if (fields.titlePhrase === phrase) total += 1000;
      else if (fields.titlePhrase.indexOf(phrase) === 0) total += 400;
      else if ((" " + fields.titlePhrase + " ").indexOf(" " + phrase + " ") !== -1) total += 200;
      return total;
    }
    function renderList() {
      var q = searchInput ? searchInput.value.trim() : "";
      var groups = queryGroups(q);
      var shown = notes.map(function (n) {
        return { note: n, score: scoreNote(n, q, groups) };
      }).filter(function (entry) {
        return (activeCategory === "all" || entry.note.category === activeCategory) && entry.score >= 0;
      }).sort(function (a, b) {
        return (b.score - a.score) || (Number(a.note.id) - Number(b.note.id));
      }).map(function (entry) { return entry.note; });
      if (resultCount) resultCount.textContent = shown.length + (shown.length === 1 ? " note" : " notes") + " found";
      list.innerHTML = shown.length ? shown.map(function (n) {
        return '<a class="note-row" href="' + noteUrl(n) + '"><span class="tag">' + esc(CATEGORIES[n.category] || n.category) +
          '</span><span class="tag">Note #' + n.id + "</span><h3>" + esc(n.title) + "</h3><p>" + esc(plain(n.problem)) + "</p></a>";
      }).join("") : '<div class="empty-state">No notes match that search yet. Try a shorter keyword.</div>';
    }
    if (searchInput) searchInput.addEventListener("input", function () {
      var url = new URL(window.location.href);
      var value = searchInput.value.trim();
      if (value) url.searchParams.set("search", value);
      else url.searchParams.delete("search");
      window.history.replaceState(null, "", url);
      renderList();
    });
    renderFilters(); renderList();
  }
})();
