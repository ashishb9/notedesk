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
  var GOATCOUNTER_CODE = "";
  if (GOATCOUNTER_CODE) {
    var gc = document.createElement("script");
    gc.async = true;
    gc.src = "https://gc.zgo.at/count.js";
    gc.setAttribute("data-goatcounter", "https://" + GOATCOUNTER_CODE + ".goatcounter.com/count");
    document.head.appendChild(gc);
  }

  /* Theme */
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
    window.addEventListener("scroll", function () {
      topBtn.classList.toggle("show", window.scrollY > 600);
    }, { passive: true });
    topBtn.addEventListener("click", function () { window.scrollTo({ top: 0, behavior: "smooth" }); });
  }

  /* Copy buttons (note pages) */
  document.querySelectorAll("[data-copy]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var code = btn.closest(".terminal").querySelector("code");
      var done = function () { btn.textContent = "Copied"; setTimeout(function () { btn.textContent = "Copy"; }, 1600); };
      if (navigator.clipboard && code) { navigator.clipboard.writeText(code.textContent).then(done, done); }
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

  var needsNotes = document.querySelector("[data-home]") || document.querySelector("[data-notes-index]");
  if (!needsNotes) return;

  fetch("notes.json").then(function (r) { return r.json(); }).then(function (notes) {
    /* Old deep links: notes.html#note-<id> goes to the note page. */
    var hashMatch = window.location.hash.match(/^#note-(.+)$/);
    if (hashMatch) {
      var target = notes.filter(function (n) { return String(n.id) === hashMatch[1]; })[0];
      if (target) { window.location.replace(noteUrl(target)); return; }
    }
    if (document.querySelector("[data-home]")) renderHome(notes);
    if (document.querySelector("[data-notes-index]")) renderIndex(notes);
  }).catch(function () {
    document.querySelectorAll("[data-notes-fallback]").forEach(function (el) {
      el.innerHTML = '<div class="empty-state">Notes could not be loaded. Please refresh the page.</div>';
    });
  });

  function renderHome(notes) {
    var counts = {};
    var methods = 0;
    notes.forEach(function (n) { counts[n.category] = (counts[n.category] || 0) + 1; methods += (n.fixes || []).length; });
    var latest = notes.slice().sort(function (a, b) { return b.id - a.id; })[0];

    var stats = document.querySelector("[data-stats]");
    if (stats) {
      stats.innerHTML =
        '<div class="stat"><strong>' + notes.length + '</strong><span>field notes</span></div>' +
        '<div class="stat"><strong>' + Object.keys(counts).length + '</strong><span>topics</span></div>' +
        '<div class="stat"><strong>' + methods + '</strong><span>fix methods</span></div>' +
        '<div class="stat"><strong>100%</strong><span>from real support work</span></div>';
    }
    var latestEl = document.querySelector("[data-latest-note]");
    if (latestEl && latest) {
      latestEl.innerHTML =
        '<span class="kicker">Latest note</span><h2>' + esc(latest.title) + "</h2><p>" + esc(plain(latest.problem)) + "</p>" +
        '<p><span class="tag">' + esc(CATEGORIES[latest.category] || latest.category) + '</span><span class="tag">Note #' + latest.id + "</span></p>" +
        '<a class="btn btn-primary" href="' + noteUrl(latest) + '">Read the note</a>' +
        '<p><strong>How notes are written:</strong> problem first, then the fix in numbered steps. No filler.</p>';
    }
    var topics = document.querySelector("[data-topics]");
    if (topics) {
      topics.innerHTML = Object.keys(CATEGORIES).map(function (key) {
        return '<a class="topic-tile" href="notes.html?category=' + key + '">' +
          '<span class="icon" aria-hidden="true">' + ICONS[key] + '</span>' +
          "<h3>" + CATEGORIES[key] + "</h3><p>" + BLURBS[key] + '</p>' +
          '<span class="topic-count">' + (counts[key] || 0) + '</span> <span class="muted">notes</span></a>';
      }).join("");
    }
    var recent = document.querySelector("[data-recent]");
    if (recent) {
      recent.innerHTML = notes.slice().sort(function (a, b) { return b.id - a.id; }).slice(0, 5).map(function (n) {
        return '<a class="recent-item" href="' + noteUrl(n) + '"><span class="recent-num">#' + n.id + "</span><span><strong>" +
          esc(n.title) + "</strong><span>" + esc(CATEGORIES[n.category] || n.category) + " · " + esc(plain(n.problem)) + "</span></span></a>";
      }).join("");
    }
  }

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
    function renderFilters() {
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
          renderFilters(); renderList();
        });
      });
    }
    function matches(note, q) {
      if (!q) return true;
      var hay = (note.title + " " + plain(note.problem) + " " + (CATEGORIES[note.category] || "") + " " +
        (note.fixes || []).map(function (f) { return f.title + " " + f.steps.map(plain).join(" "); }).join(" ")).toLowerCase();
      return q.toLowerCase().split(/\s+/).every(function (w) { return hay.indexOf(w) !== -1; });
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
