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
          if (ok) ok.style.display = "block";
        } else { throw new Error("submit failed"); }
      }).catch(function () {
        if (err) err.style.display = "block";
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
    "mac-address-tools": '<path d="M4 4h7l9 9-7 7-9-9z"/><circle cx="8" cy="8" r="1.6"/>'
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
     nothing leaves the browser. Clear button wipes both lists. */
  var FAV_KEY = "notedesk-favourites", RECENT_KEY = "notedesk-recent";
  function readList(key) {
    try { var v = JSON.parse(localStorage.getItem(key) || "[]"); return Array.isArray(v) ? v : []; }
    catch (e) { return []; }
  }
  function writeList(key, list) {
    try { localStorage.setItem(key, JSON.stringify(list.slice(0, 12))); } catch (e) {}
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
  function toggleFav(slug, title) {
    var favs = readList(FAV_KEY);
    if (favs.some(function (t) { return t.slug === slug; })) {
      favs = favs.filter(function (t) { return t.slug !== slug; });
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
  document.querySelectorAll("[data-tool-card]").forEach(function (card) {
    var slug = toolSlug(card.getAttribute("href"));
    if (!slug || card.querySelector("[data-fav-btn]")) return;
    var h = card.querySelector("h3");
    var btn = document.createElement("button");
    btn.type = "button"; btn.className = "fav-btn";
    btn.setAttribute("data-fav-btn", slug);
    btn.setAttribute("data-fav-title", h ? h.textContent.trim() : slug);
    btn.innerHTML = STAR;
    btn.addEventListener("click", function (ev) {
      ev.preventDefault(); ev.stopPropagation();
      toggleFav(slug, btn.getAttribute("data-fav-title"));
    });
    card.appendChild(btn);
  });
  function personalCards(list, prefix) {
    return '<div class="tool-grid">' + list.map(function (t) {
      var icon = ICON_PATHS[t.slug] ? '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICON_PATHS[t.slug] + "</svg>" : "";
      return '<a class="tool-card" href="' + prefix + "tools/" + t.slug + '.html"><span class="icon" aria-hidden="true">' +
        icon + "</span><h3>" + esc(t.title) + "</h3></a>";
    }).join("") + "</div>";
  }
  function renderPersonal() {
    var favs = readList(FAV_KEY), rec = readList(RECENT_KEY);
    document.querySelectorAll("[data-personal]").forEach(function (section) {
      var prefix = window.location.pathname.indexOf("/categories/") !== -1 ? "../" : "";
      var favBox = section.querySelector("[data-favourites]");
      var recBox = section.querySelector("[data-recent]");
      if (favBox) favBox.innerHTML = favs.length ? '<h3 class="personal-label">Favourites</h3>' + personalCards(favs, prefix) : "";
      if (recBox) recBox.innerHTML = rec.length ? '<h3 class="personal-label">Recently used</h3>' + personalCards(rec.slice(0, 6), prefix) : "";
      section.hidden = !(favs.length || rec.length);
    });
  }
  document.querySelectorAll("[data-clear-personal]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      try { localStorage.removeItem(FAV_KEY); localStorage.removeItem(RECENT_KEY); } catch (e) {}
      syncFavButtons(); renderPersonal();
    });
  });
  syncFavButtons(); renderPersonal();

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

  fetch("notes.json").then(function (r) { return r.json(); }).then(function (notes) {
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
    document.querySelectorAll("[data-notes-fallback]").forEach(function (el) {
      el.innerHTML = '<div class="empty-state">Notes could not be loaded. Please refresh the page.</div>';
    });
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
    /* Search normalisation: case, hyphens and spaces do not matter, so
       wi-fi, wi fi and wifi all match each other. Word order does not
       matter either, and a bare number, #2 or note 2 finds that note. */
    function normalizeSearch(text) {
      return String(text).toLowerCase().replace(/[^a-z0-9]+/g, "");
    }
    function matches(note, q) {
      if (!q) return true;
      var numberMatch = q.trim().match(/^(?:note\s*)?#?\s*0*(\d+)$/i);
      if (numberMatch) return Number(note.id) === Number(numberMatch[1]);
      var hay = normalizeSearch(note.title + " " + plain(note.problem) + " " +
        (CATEGORIES[note.category] || "") + " note " + note.id + " " +
        ((note.keywords || []).concat(note.tags || []).join(" ")) + " " +
        (note.fixes || []).map(function (f) { return f.title + " " + f.steps.map(plain).join(" "); }).join(" "));
      var words = q.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
      return words.length > 0 && words.every(function (w) { return hay.indexOf(w) !== -1; });
    }
    function renderList() {
      var q = searchInput ? searchInput.value.trim() : "";
      var shown = notes.filter(function (n) {
        return (activeCategory === "all" || n.category === activeCategory) && matches(n, q);
      });
      if (resultCount) resultCount.textContent = shown.length + (shown.length === 1 ? " note" : " notes") + " found";
      list.innerHTML = shown.length ? shown.map(function (n) {
        return '<a class="note-row" href="' + noteUrl(n) + '"><span class="tag">' + esc(CATEGORIES[n.category] || n.category) +
          '</span><span class="tag">Note #' + n.id + "</span><h3>" + esc(n.title) + "</h3><p>" + esc(plain(n.problem)) + "</p></a>";
      }).join("") : '<div class="empty-state">No notes match that search yet. Try a shorter keyword.</div>';
    }
    if (searchInput) searchInput.addEventListener("input", renderList);
    renderFilters(); renderList();
  }
})();
