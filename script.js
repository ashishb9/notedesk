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
