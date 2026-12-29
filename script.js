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
    window.goatcounter = { path: location.pathname }; var gc = document.createElement("script");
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
  function resyncTheme() {
    var saved = null;
    try { saved = localStorage.getItem("notedesk-theme"); } catch (e) {}
    if (saved === "light" || saved === "dark") document.documentElement.dataset.theme = saved;
    else if (window.matchMedia) {
      document.documentElement.dataset.theme =
        window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
    }
    applyThemeLabel();
  }
  window.addEventListener("storage", function (e) {
    if (e.key === "notedesk-theme") resyncTheme();
  });
  window.addEventListener("pageshow", resyncTheme);
  if (window.matchMedia) {
    var mq = window.matchMedia("(prefers-color-scheme: light)");
    if (mq.addEventListener) mq.addEventListener("change", function () {
      var saved = null;
      try { saved = localStorage.getItem("notedesk-theme"); } catch (e) {}
      if (saved !== "light" && saved !== "dark") resyncTheme();
    });
  }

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
    "ip-address-converter": '<rect x="3" y="7" width="7" height="10" rx="2"/><rect x="14" y="7" width="7" height="10" rx="2"/><path d="M10 10h4M12 8l2 2-2 2M14 15h-4M12 13l-2 2 2 2"/>',
    "ipv4-range-expander": '<path d="M4 12h16M4 12l4-4M4 12l4 4M20 12l-4-4M20 12l-4 4"/>',
    "mac-vendor-lookup": '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8" cy="11" r="2"/><path d="M5 17c1-2 5-2 6 0M14 9h4M14 13h4"/>',
    "yaml-json-converter": '<path d="M7 4L3 12l4 8M17 4l4 8-4 8M13 5l-2 14"/>',
    "json-to-csv-converter": '<path d="M8 4c-2 0-3 1-3 3v3c0 1-1 2-2 2 1 0 2 1 2 2v3c0 2 1 3 3 3"/><path d="M13 5h8M13 10h8M13 15h8M17 5v15"/>',
    "list-converter": '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6h.01M4 12h.01M4 18h.01"/>',
    "url-parser": '<path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1.5 1.5M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7L12.5 18.5"/>',
    "user-agent-parser": '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M3 8h18M6 6h.01M9 6h.01M9 21h6M12 17v4"/>',
    "text-statistics-case-converter": '<path d="M5 19L10 5l5 14M6.5 14h7M16 19V9M16 9l3 3M19 9l-3 3"/>',
    "docker-run-to-compose": '<rect x="3" y="10" width="5" height="5"/><rect x="9" y="10" width="5" height="5"/><rect x="15" y="10" width="5" height="5"/><rect x="9" y="4" width="5" height="5"/><path d="M3 19c3 2 15 2 18-2"/>',
    "git-cheatsheet": '<circle cx="6" cy="6" r="2.5"/><circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="8" r="2.5"/><path d="M6 8.5v7M18 10.5c0 4-6 3-9 5"/>',
    "regex-cheatsheet": '<path d="M12 3v18M5 7l14 10M19 7L5 17"/>',
    "email-header-analyzer": '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3 7l9 6 9-6M7 21h10"/>',
    "sql-formatter": '<ellipse cx="12" cy="5" rx="7" ry="3"/><path d="M5 5v6c0 2 3 3 7 3s7-1 7-3V5M8 17h8M8 20h5"/>',
    "xml-formatter": '<path d="M8 6l-5 6 5 6M16 6l5 6-5 6M13 4l-2 16"/>',
    "markdown-editor": '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 15V9l3 3 3-3v6M17 9v6M15 13l2 2 2-2"/>',
    "number-base-converter": '<path d="M5 5h4l-2 14M13 5h6M16 5v14M5 12h6M13 19h6"/>',
    "csv-to-json-converter": '<rect x="3" y="4" width="10" height="16" rx="2"/><path d="M3 9h10M3 14h10M8 4v16"/><path d="M18 7c-1 0-2 1-2 2v2l-1 1 1 1v2c0 1 1 2 2 2"/>',
    "keyboard-tester": '<rect x="3" y="7" width="18" height="10" rx="2"/><path d="M7 11h.01M11 11h.01M15 11h.01M7 15h10"/>',
    "mouse-tester": '<rect x="8" y="3" width="8" height="18" rx="4"/><path d="M12 7v4"/>',
    "dead-pixel-test": '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M9 21h6M12 17v4M8 8h.01M16 12h.01"/>',
    "microphone-test": '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
    "webcam-test": '<rect x="3" y="7" width="13" height="10" rx="2"/><path d="M16 10l5-3v10l-5-3"/>',
    "favicon-generator": '<rect x="4" y="4" width="16" height="16" rx="4"/><circle cx="12" cy="12" r="3"/>',
    "gitignore-generator": '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v5h5M9 13l6 6M15 13l-6 6"/>',
    "nato-phonetic-alphabet": '<path d="M4 5h16M4 5v4M20 5v4M7 12h10M7 12v7M17 12v7M7 19h10"/>',
    "gamepad-tester": '<path d="M7 8h10a5 5 0 0 1 5 5v1a3 3 0 0 1-5.4 1.8L15 14H9l-1.6 1.8A3 3 0 0 1 2 14v-1a5 5 0 0 1 5-5z"/><path d="M8 11v4M6 13h4"/><circle cx="16" cy="11" r=".6"/><circle cx="18" cy="13" r=".6"/>',
    "what-is-my-ip": '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18"/>',
    "whois-domain-lookup": '<circle cx="11" cy="11" r="7"/><path d="M16 16l5 5M8 11h6M11 8v6"/>',
    "image-compressor": '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M3 17l5-4 4 3 3-2 6 4"/>',
    "image-resize-convert": '<rect x="3" y="3" width="13" height="13" rx="2"/><path d="M16 16h5v5M21 16l-6 6"/>',
    "pdf-merge": '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5M9 14h6M12 11v6"/>',
    "pdf-split": '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5M12 11v7"/>',
    "jpg-to-pdf": '<rect x="3" y="5" width="12" height="14" rx="2"/><circle cx="7" cy="10" r="1.6"/><path d="M15 12h6M18 9v6"/>',
    "exif-viewer-remover": '<rect x="3" y="7" width="18" height="13" rx="2"/><circle cx="12" cy="13" r="3.5"/><path d="M8 7l1.5-3h5L16 7"/>',
    "http-headers-checker": '<path d="M4 6h16M4 12h16M4 18h10"/><path d="M18 16l2 2-2 2"/>',
    "color-contrast-checker": '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z"/>',
    "unit-converter": '<path d="M4 18V6M4 18h16M7 18v-4M11 18V9M15 18v-6M19 18V6"/>',
    "percentage-calculator": '<path d="M19 5L5 19"/><circle cx="7" cy="7" r="2.5"/><circle cx="17" cy="17" r="2.5"/>',
    "emi-calculator": '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01"/>',
    "gst-calculator": '<path d="M6 3h12v18l-2-1.5L14 21l-2-1.5L10 21l-2-1.5L6 21z"/><path d="M9 8h6M9 12h6"/>',
    "speaker-test": '<path d="M4 10v4h4l6 5V5l-6 5H4z"/><path d="M17 9a4 4 0 0 1 0 6M19.5 6.5a8 8 0 0 1 0 11"/>',
    "refresh-rate-test": '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M9 21h6M12 17v4M7 10h6M13 7l3 3-3 3"/>',
    "printer-test-page": '<path d="M7 8V3h10v5"/><rect x="4" y="8" width="16" height="8" rx="2"/><path d="M7 13h10v8H7z"/>',
    "pdf-compress": '<path d="M8 3v18M16 3v18M8 8l-4 4 4 4M16 8l4 4-4 4"/>',
    "pdf-rotate": '<path d="M20 12a8 8 0 1 1-2.3-5.6M20 3v5h-5"/>',
    "pdf-extract-pages": '<rect x="3" y="5" width="12" height="14" rx="2"/><path d="M17 8h4M19 5v6M17 16h4"/>',
    "pdf-delete-pages": '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 9l6 6M15 9l-6 6"/>',
    "pdf-organize": '<rect x="3" y="3" width="8" height="8" rx="1"/><rect x="13" y="3" width="8" height="8" rx="1"/><rect x="3" y="13" width="8" height="8" rx="1"/><path d="M17 13v8M13 17h8"/>',
    "pdf-page-numbers": '<path d="M6 3h12v18H6z"/><path d="M9 17h6M10 7h1v4M14 7h2l-2 4"/>',
    "pdf-watermark": '<path d="M12 3l7 7-9 9H3v-7z"/><circle cx="8" cy="8" r="1.6"/><path d="M14 14l4 4"/>',
    "pdf-to-image": '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M5 17l5-4 3 3 3-2 3 3"/>',
    "pdf-to-text": '<path d="M5 5h14M12 5v14M8 19h8"/>',
    "pdf-metadata-editor": '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7h.01"/>',
    "pdf-crop": '<path d="M6 2v14a2 2 0 0 0 2 2h14M2 6h14a2 2 0 0 1 2 2v14"/>',
    "pdf-resize-pages": '<path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5M3 3l6 6M21 3l-6 6M3 21l6-6M21 21l-6-6"/>',
    "pdf-sign": '<path d="M4 20c4-1 5-10 7-10 1 0 0 6 2 6 3 0 4-5 7-5"/><path d="M3 21h18"/>',
    "pdf-add-text": '<path d="M5 6V4h14v2M12 4v16M9 20h6M18 15v6M15 18h6"/>',
    "pdf-header-footer": '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M5 8h14M5 16h14M9 12h6"/>',
    "pdf-n-up": '<rect x="3" y="3" width="8" height="8"/><rect x="13" y="3" width="8" height="8"/><rect x="3" y="13" width="8" height="8"/><rect x="13" y="13" width="8" height="8"/>',
    "pdf-alternate-mix": '<path d="M4 7h13M14 4l3 3-3 3M20 17H7M10 14l-3 3 3 3"/>',
    "pdf-grayscale": '<circle cx="12" cy="12" r="9"/><path d="M12 3v18a9 9 0 0 1 0-18z"/>',
    "pdf-flatten": '<path d="M4 8l8-4 8 4-8 4z"/><path d="M4 13l8 4 8-4M4 18l8 4 8-4"/>',
    "pdf-repair": '<path d="M14 6a4 4 0 0 1 5-4l-3 3 2 2 3-3a4 4 0 0 1-5 5L7 18a2.1 2.1 0 0 1-3-3z"/>',
    "html-text-to-pdf": '<path d="M8 6l-5 6 5 6M16 6l5 6-5 6M13 4l-2 16"/><path d="M18 18h4M20 16v4"/>',
    "word-to-pdf": '<path d="M4 5l2 14 3-9 3 9 2-14"/><path d="M17 8h4M19 6v12M16 18h6"/>',
    "pdf-to-word": '<path d="M5 4h14v16H5z"/><path d="M8 9l1.5 7L12 10l2.5 6L16 9"/>',
    "ipv6-subnet-planner": '<path d="M12 3v18M5 8c2 2 12 2 14 0M5 16c2-2 12-2 14 0"/><circle cx="12" cy="12" r="2.5"/>',
    "json-diff": '<path d="M8 4c-2 0-3 1-3 3v3c0 1-1 2-2 2 1 0 2 1 2 2v3c0 2 1 3 3 3"/><path d="M14 6h7M14 12h7M14 18h4M17 9l3 3-3 3"/>',
    "json-schema-validator": '<path d="M12 3l7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6z"/><path d="M9 12l2 2 4-4"/>',
    "age-calculator": '<circle cx="12" cy="8" r="4"/><path d="M5 21c1-4 4-6 7-6s6 2 7 6"/>',
    "sip-calculator": '<path d="M4 19V5M4 19h16M7 15l4-5 3 3 5-7"/>',
    "fd-rd-calculator": '<rect x="3" y="7" width="18" height="12" rx="2"/><path d="M3 11h18M7 15h4"/>',
    "compound-interest-calculator": '<path d="M5 19a8 8 0 1 1 14 0"/><path d="M12 15l4-6"/>',
    "income-tax-calculator": '<path d="M6 3h12v18H6z"/><path d="M9 8h6M9 12l2 2 4-4"/>',
    "salary-in-hand-calculator": '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M6 9h.01M18 15h.01"/>',
    "hra-calculator": '<path d="M4 11l8-7 8 7M6 10v10h12V10M10 20v-6h4v6"/>',
    "bmi-calculator": '<circle cx="12" cy="5" r="2.5"/><path d="M12 8v6M7 11h10M9 21l3-7 3 7"/>',
    "number-to-words": '<path d="M5 6h14M5 12h9M5 18h12"/>',
    "gstin-validator": '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 10h10M7 14h6M17 14l1.5 1.5L21 13"/>',
    "ifsc-validator": '<path d="M4 21V9l8-5 8 5v12M9 21v-6h6v6M4 21h16"/>',
    "working-days-calculator": '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4M7 15l2 2 4-4"/>',
    "time-duration-calculator": '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M9 2h6"/>',
    "image-cropper": '<path d="M6 2v14a2 2 0 0 0 2 2h14M2 6h14a2 2 0 0 1 2 2v14"/><path d="M9 9h6v6H9z"/>',
    "image-rotate-flip": '<path d="M4 12a8 8 0 0 1 14-5M20 12a8 8 0 0 1-14 5"/><path d="M18 3v4h-4M6 21v-4h4"/>',
    "passport-photo-maker": '<rect x="6" y="3" width="12" height="18" rx="2"/><circle cx="12" cy="10" r="3"/><path d="M8.5 18c1-2 6-2 7 0"/>',
    "color-picker-from-image": '<path d="M14 4l6 6-9 9H5v-6z"/><path d="M12 6l6 6"/>',
    "blur-image-region": '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M8 5v14M16 5v14M3 12h18"/>',
    "photo-collage-maker": '<rect x="3" y="3" width="8" height="10"/><rect x="13" y="3" width="8" height="6"/><rect x="13" y="11" width="8" height="10"/><rect x="3" y="15" width="8" height="6"/>',
    "svg-to-png": '<path d="M8 4c-3 4-3 12 0 16M16 4c3 4 3 12 0 16M12 8l-2 8M12 8l2 8"/>',
    "heic-to-jpg": '<rect x="4" y="3" width="16" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="M4 17l5-4 4 3 3-2 4 3"/>',
    "image-to-text-ocr": '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9h6M7 13h10M7 17h7"/>',
    "remove-duplicate-lines": '<path d="M8 6h12M8 12h12M8 18h7"/><path d="M4 6h.01M4 18h.01M3 10l3 3M6 10l-3 3"/>',
    "sort-lines": '<path d="M8 5h12M8 12h8M8 19h5"/><path d="M4 4v16M2 17l2 3 2-3"/>',
    "find-replace-regex": '<circle cx="10" cy="10" r="6"/><path d="M15 15l6 6M8 10h4M10 8v4"/>',
    "slug-generator": '<path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/>',
    "lorem-ipsum-generator": '<path d="M5 4h14v16H5z"/><path d="M8 9h8M8 13h8M8 17h5"/>',
    "code-minifier-formatter": '<path d="M8 6l-5 6 5 6M16 6l5 6-5 6"/>',
    "color-palette-generator": '<circle cx="12" cy="12" r="9"/><circle cx="8" cy="9" r="1.4"/><circle cx="15" cy="8" r="1.4"/><circle cx="16" cy="15" r="1.4"/>',
    "gradient-generator": '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 15c5-6 10 2 18-6"/>',
    "css-box-shadow-generator": '<rect x="4" y="4" width="13" height="13" rx="2"/><path d="M8 20h12V8"/>',
    "border-radius-generator": '<path d="M4 20V9a5 5 0 0 1 5-5h11v16z"/>',
    "meta-tag-generator": '<path d="M4 5h16v14H4z"/><path d="M4 9h16M8 13h8"/>',
    "robots-txt-generator": '<rect x="5" y="8" width="14" height="11" rx="2"/><path d="M12 8V4M9 4h6"/><circle cx="9" cy="13" r="1"/><circle cx="15" cy="13" r="1"/>',
    "sitemap-generator": '<rect x="9" y="3" width="6" height="5"/><rect x="3" y="16" width="6" height="5"/><rect x="15" y="16" width="6" height="5"/><path d="M12 8v4M6 16v-4h12v4"/>',
    "csv-cleaner": '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 16h18M9 4v16M15 4v16"/>',
    "excel-converter": '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8l8 8M16 8l-8 8"/>',
    "xml-to-json": '<path d="M7 5L3 12l4 7M17 5l4 7-4 7"/>',
    "file-checksum-generator": '<path d="M6 3h8l4 4v14H6z"/><path d="M9 14l2 2 4-4"/>',
    "aes-encrypt-decrypt": '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/><circle cx="12" cy="15" r="1.6"/>',
    "password-strength-checker": '<path d="M4 18a9 9 0 1 1 16 0"/><path d="M12 14l5-4"/>',
    "upi-qr-generator": '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3v3h-3zM20 20h.01M14 21h3"/>',
    "barcode-generator": '<path d="M4 5v14M8 5v14M11 5v14M15 5v14M18 5v14M21 5v14"/>',
    "whatsapp-link-generator": '<path d="M12 3a9 9 0 0 0-7.8 13.5L3 21l4.6-1.2A9 9 0 1 0 12 3z"/><path d="M9 9c0 4 2 6 6 6"/>',
    "gst-invoice-generator": '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h4"/>',
    "random-picker": '<rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="9" cy="9" r="1.3"/><circle cx="15" cy="15" r="1.3"/><circle cx="15" cy="9" r="1.3"/><circle cx="9" cy="15" r="1.3"/>',
    "pomodoro-timer": '<circle cx="12" cy="13" r="8"/><path d="M12 5c0-2 2-3 4-3M12 9v4l3 2"/>',
    "stopwatch-countdown": '<circle cx="12" cy="13" r="8"/><path d="M12 9v4M9 2h6M12 2v3"/>',
    "screen-recorder": '<rect x="3" y="4" width="18" height="13" rx="2"/><circle cx="12" cy="10" r="3"/><path d="M9 21h6"/>',
    "batch-file-renamer": '<path d="M6 3h8l4 4v14H6z"/><path d="M9 15h6M12 12v6"/>',
    "date-calculator": '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4M8 15h3"/>'
  };
  function toolSlug(href) {
    var m = String(href || "").match(/tools\/([a-z0-9-]+)\.html/);
    return m ? m[1] : null;
  }
  document.querySelectorAll("[data-tool-card]").forEach(function (card) {
    var slug = toolSlug(card.getAttribute("href"));
    var icon = card.querySelector(".icon");
    if (slug && icon && (Object.prototype.hasOwnProperty.call(ICON_PATHS,slug)?ICON_PATHS[slug]:"")) {
      icon.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + (Object.prototype.hasOwnProperty.call(ICON_PATHS,slug)?ICON_PATHS[slug]:"") + "</svg>";
    }
  });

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

  document.addEventListener("input",function(e){if(e.target&&e.target.type==="search"){setTimeout(function(){document.querySelectorAll("[data-cat-group]").forEach(function(g){var any=[].some.call(g.querySelectorAll("[data-tool-card]"),function(c){return c.style.display!=="none"});g.style.display=any?"":"none";});},0);}});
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


  /* Homepage split hero preview (Option C). The preview follows the
     visitor intent: typing in search, or arriving with
     ?tool=slug or ?q=words preselects that tool. No tracking is used;
     a referrer is only read for a tool slug in its path, on this device. */
  (function initHeroPreview() {
    var panel = document.querySelector("[data-tool-preview]");
    var search = document.getElementById("homeToolSearch");
    if (!panel) return;
    var titleEl = panel.querySelector("[data-preview-title]");
    var descEl = panel.querySelector("[data-preview-desc]");
    var bodyEl = panel.querySelector("[data-preview-body]");
    var openEl = panel.querySelector("[data-preview-open]");
    var iconEl = panel.querySelector("[data-preview-icon]");

    /* Catalogue comes from the All tools cards already on the page, so
       the preview can never drift from the real tool list. */
    var tools = {}, order = [];
    document.querySelectorAll("[data-tool-card]").forEach(function (card) {
      var slug = toolSlug(card.getAttribute("href"));
      if (!slug || tools[slug]) return;
      var h = card.querySelector("h3"), p = card.querySelector("p");
      tools[slug] = {
        slug: slug,
        title: h ? h.textContent.trim() : slug,
        desc: p ? p.textContent.trim() : "",
        search: ((card.getAttribute("data-search") || "") + " " + slug.replace(/-/g, " ")).toLowerCase()
      };
      order.push(slug);
    });
    if (!order.length) return;

    var SYNONYMS = {
      "lockout": "windows-event-ids", "4625": "windows-event-ids", "4740": "windows-event-ids",
      "404": "http-status-codes", "443": "common-ports", "port": "common-ports",
      "spf": "email-authentication-checker", "dkim": "email-authentication-checker", "dmarc": "email-authentication-checker",
      "ssl": "certificate-expiry-checker", "tls": "certificate-expiry-checker", "cert": "certificate-expiry-checker",
      "epoch": "timestamp-converter", "unix": "timestamp-converter",
      "wifi": "wifi-qr-code-generator", "barcode": "qr-code-generator",
      "yml": "yaml-json-converter", "excel": "json-to-csv-converter", "csv": "json-to-csv-converter",
      "safelink": "url-parser", "phishing": "url-parser",
      "oui": "mac-vendor-lookup", "vendor": "mac-vendor-lookup",
      "cidr": "subnet-calculator", "ipv6": "ipv6-subnet-planner", "ipv6 subnet": "ipv6-subnet-planner", "json diff": "json-diff", "compare json": "json-diff", "json schema": "json-schema-validator", "schema": "json-schema-validator", "netmask": "subnet-calculator", "invoice": "gst-invoice-generator", "barcode": "barcode-generator", "upi": "upi-qr-generator", "ocr": "image-to-text-ocr", "passport photo": "passport-photo-maker", "bmi": "bmi-calculator", "age": "age-calculator", "fd": "fd-rd-calculator", "sip": "sip-calculator", "income tax": "income-tax-calculator",
      "schedule": "cron-expression-builder", "crontab": "cron-expression-builder",
      "timezone": "world-clock", "time zone": "world-clock", "clock": "world-clock",
      "hash": "hash-generator", "sha256": "hash-generator", "sha": "hash-generator",
      "base64": "encoding-tools", "encode": "encoding-tools",
      "permissions": "chmod-calculator", "linux permissions": "chmod-calculator",
      "docker": "docker-run-to-compose", "git": "git-cheatsheet",
      "word count": "text-statistics-case-converter", "words": "text-statistics-case-converter",
      "headers": "email-header-analyzer", "phishing headers": "email-header-analyzer",
      "sql": "sql-formatter", "query": "sql-formatter", "xml": "xml-formatter",
      "markdown": "markdown-editor", "readme": "markdown-editor",
      "binary": "number-base-converter", "hex": "number-base-converter", "octal": "number-base-converter",
      "keyboard": "keyboard-tester", "mouse": "mouse-tester", "pixel": "dead-pixel-test",
      "mic": "microphone-test", "microphone": "microphone-test", "webcam": "webcam-test", "camera": "webcam-test",
      "favicon": "favicon-generator", "gitignore": "gitignore-generator",
      "nato": "nato-phonetic-alphabet", "phonetic": "nato-phonetic-alphabet",
      "business days": "date-calculator", "days between": "date-calculator",
      "my ip": "what-is-my-ip", "public ip": "what-is-my-ip", "what is my ip": "what-is-my-ip",
      "whois": "whois-domain-lookup", "rdap": "whois-domain-lookup", "domain lookup": "whois-domain-lookup", "registrar": "whois-domain-lookup",
      "compress image": "image-compressor",
      "image compress": "image-compressor",
      "resize image": "image-resize-convert",
      "convert image": "image-resize-convert",
      "merge pdf": "pdf-merge",
      "combine pdf": "pdf-merge",
      "split pdf": "pdf-split",
      "extract pages": "pdf-split",
      "jpg to pdf": "jpg-to-pdf",
      "image to pdf": "jpg-to-pdf",
      "exif": "exif-viewer-remover",
      "metadata": "exif-viewer-remover",
      "gps photo": "exif-viewer-remover",
      "http headers": "http-headers-checker",
      "security headers": "http-headers-checker",
      "hsts": "http-headers-checker",
      "contrast": "color-contrast-checker",
      "wcag": "color-contrast-checker",
      "unit converter": "unit-converter",
      "convert units": "unit-converter",
      "percentage": "percentage-calculator",
      "percent": "percentage-calculator",
      "emi": "emi-calculator",
      "loan": "emi-calculator",
      "gst": "gst-calculator",
      "speaker test": "speaker-test",
      "headphone test": "speaker-test",
      "refresh rate": "refresh-rate-test",
      "hz": "refresh-rate-test",
      "printer test": "printer-test-page",
      "test page": "printer-test-page",
      "pdf compress": "pdf-compress",
      "pdf rotate": "pdf-rotate",
      "pdf extract pages": "pdf-extract-pages",
      "pdf delete pages": "pdf-delete-pages",
      "pdf organize": "pdf-organize",
      "pdf page numbers": "pdf-page-numbers",
      "pdf watermark": "pdf-watermark",
      "pdf to image": "pdf-to-image",
      "pdf to text": "pdf-to-text",
      "pdf metadata editor": "pdf-metadata-editor",
      "pdf crop": "pdf-crop",
      "pdf resize pages": "pdf-resize-pages",
      "pdf sign": "pdf-sign",
      "pdf add text": "pdf-add-text",
      "pdf header footer": "pdf-header-footer",
      "pdf n up": "pdf-n-up",
      "pdf alternate mix": "pdf-alternate-mix",
      "pdf grayscale": "pdf-grayscale",
      "pdf flatten": "pdf-flatten",
      "pdf repair": "pdf-repair",
      "html text to pdf": "html-text-to-pdf",
      "compress pdf": "pdf-compress", "rotate pdf": "pdf-rotate", "pdf to jpg": "pdf-to-image", "pdf to png": "pdf-to-image", "sign pdf": "pdf-sign", "watermark pdf": "pdf-watermark", "delete pdf pages": "pdf-delete-pages", "remove pdf pages": "pdf-delete-pages", "reorder pdf": "pdf-organize", "page numbers pdf": "pdf-page-numbers",
      "word to pdf": "word-to-pdf", "word to pdf": "word-to-pdf",
      "pdf to word": "pdf-to-word", "pdf to word": "pdf-to-word",
      "gamepad": "gamepad-tester", "controller": "gamepad-tester", "drift": "gamepad-tester", "deadzone": "gamepad-tester", "xbox": "gamepad-tester", "ps5": "gamepad-tester",
    };
    var EXAMPLES = {
      "powershell-command-builder": ["Task: restart a service", "Restart-Service -Name \"Spooler\" -Force"],
      "chmod-calculator": ["Owner read/write/execute, group and others read/execute", "chmod 755 script.sh"],
      "json-formatter": ["{\"name\":\"NoteDesk\",\"free\":true}", "Formatted, validated JSON with error line and column if it breaks"],
      "common-ports": ["443", "HTTPS, TCP. The port secure websites answer on."],
      "raid-calculator": ["4 disks of 4 TB, RAID 5", "About 12 TB usable, survives 1 disk failure"],
      "bandwidth-calculator": ["10 GB file on a 100 Mbps link", "About 13 minutes 20 seconds at full speed"],
      "uuid-generator": ["Ask for 5 UUIDs", "Five random version 4 UUIDs, ready to copy"],
      "encoding-tools": ["hello world", "aGVsbG8gd29ybGQ="],
      "timestamp-converter": ["1735689600", "A readable date and time, and back again"],
      "http-status-codes": ["404", "Not Found. The server could not find that page."],
      "windows-event-ids": ["4625", "Failed logon. Check the account and source address first."],
      "text-diff": ["Two versions of a config file", "Added and removed lines, highlighted side by side"],
      "certificate-expiry-checker": ["Paste a PEM certificate", "Expiry date, days left, issuer and names covered"],
      "jwt-decoder": ["Paste a JWT", "Header and payload decoded, expiry checked, nothing sent anywhere"],
      "hash-generator": ["hello", "SHA-256: 2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"],
      "email-authentication-checker": ["example.com", "SPF, DKIM and DMARC records checked with plain verdicts"],
      "regex-tester": ["Pattern \\d+ on text with numbers", "Matches highlighted with capture groups listed"],
      "cidr-overlap-checker": ["10.0.0.0/24 and 10.0.0.128/25", "They overlap. The second sits inside the first."],
      "mac-address-tools": ["aabbccddeeff", "AA:BB:CC:DD:EE:FF and every other common style"],
      "wifi-qr-code-generator": ["Network name and password", "A QR code guests scan to join, no typing"],
      "ip-address-converter": ["192.168.1.1", "Decimal, hex, binary and IPv6 mapped forms"],
      "ipv4-range-expander": ["10.0.0.0 to 10.0.0.255", "10.0.0.0/24, one exact CIDR block"],
      "mac-vendor-lookup": ["00:1B:44:11:3A:B7", "The manufacturer behind that prefix, if it is in the table"],
      "yaml-json-converter": ["name: NoteDesk", "{\"name\": \"NoteDesk\"}"],
      "json-to-csv-converter": ["A list of user records in JSON", "A spreadsheet ready CSV download"],
      "list-converter": ["A messy list with duplicates", "Sorted, deduped and quoted the way you need it"],
      "url-parser": ["An Outlook SafeLink", "The real destination, host and parameters laid out"],
      "user-agent-parser": ["Paste a user agent string", "Browser, version, operating system and device"],
      "text-statistics-case-converter": ["Paste any text", "Word count, reading time and every case style"],
      "docker-run-to-compose": ["docker run -d -p 8080:80 nginx", "A clean compose file with ports and image mapped"],
      "git-cheatsheet": ["Undo the last commit but keep changes", "git reset --soft HEAD~1, with the safe order explained"],
      "regex-cheatsheet": ["Match an email-like pattern", "Syntax, quantifiers, groups and ready patterns"],
      "email-header-analyzer": ["Paste raw headers", "Delivery hops, delays and SPF, DKIM, DMARC verdicts"],
      "sql-formatter": ["select name from users where active = 1", "Readable clauses with keyword casing you choose"],
      "xml-formatter": ["<server><ip>10.0.0.5</ip></server>", "Formatted XML, or the exact line of a tag mismatch"],
      "markdown-editor": ["# Runbook heading", "Safe live preview, copy HTML or download the file"],
      "number-base-converter": ["Hex FF", "Decimal 255, binary 1111 1111, octal 377"],
      "csv-to-json-converter": ["name,ip rows from a spreadsheet", "JSON records with optional type inference"],
      "keyboard-tester": ["Press keys in the test area", "Visual map, rollover count and chatter hints"],
      "mouse-tester": ["Click and scroll in the test area", "Button counts and fast repeat click warnings"],
      "dead-pixel-test": ["Fullscreen solid colours", "Spot dead or stuck pixels colour by colour"],
      "microphone-test": ["Press Start and speak", "Live level, waveform and five second playback, local only"],
      "webcam-test": ["Press Start camera", "Local preview with resolution, frame rate and snapshot"],
      "favicon-generator": ["Letter N on teal", "Every PNG size plus the HTML snippet"],
      "gitignore-generator": ["Node, VS Code, Windows", "A clean .gitignore ready to download"],
      "nato-phonetic-alphabet": ["Asset ND-204", "November Delta Dash Two Zero Four"],
      "pdf-compress": '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5"/>',
    "pdf-rotate": '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5"/>',
    "pdf-extract-pages": '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5"/>',
    "pdf-delete-pages": '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5"/>',
    "pdf-organize": '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5"/>',
    "pdf-page-numbers": '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5"/>',
    "pdf-watermark": '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5"/>',
    "pdf-to-image": '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5"/>',
    "pdf-to-text": '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5"/>',
    "pdf-metadata-editor": '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5"/>',
    "pdf-crop": '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5"/>',
    "pdf-resize-pages": '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5"/>',
    "pdf-sign": '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5"/>',
    "pdf-add-text": '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5"/>',
    "pdf-header-footer": '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5"/>',
    "pdf-n-up": '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5"/>',
    "pdf-alternate-mix": '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5"/>',
    "pdf-grayscale": '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5"/>',
    "pdf-flatten": '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5"/>',
    "pdf-repair": '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5"/>',
    "html-text-to-pdf": '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5"/>',
    "word-to-pdf": '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5M9 14h6"/>',
    "pdf-to-word": '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5M9 14h6"/>',
    "date-calculator": ["Friday plus two business days", "Tuesday, weekends skipped, holidays not included"],
      "what-is-my-ip": ["Open the page", "Your public IPv4 and IPv6, ready to copy"],
      "whois-domain-lookup": ["example.com", "Registrar, expiry, status and nameservers"],
      "image-compressor": ["4 MB phone photo, 80 percent, 1920 px", "Often under 500 KB, ready for forms and email"],
      "image-resize-convert": ["400 x 400 profile photo", "Exact pixels in JPG, PNG or WebP, locally"],
      "pdf-merge": ["part1.pdf plus part2.pdf", "One PDF, pages in your chosen order, no upload"],
      "pdf-split": ["Pages 1-3, 5 of a statement", "Just those pages as a new PDF"],
      "jpg-to-pdf": ["Three signed page photos", "One A4 PDF, a page per image"],
      "exif-viewer-remover": ["Photo taken at home", "See GPS and camera data, download a clean copy"],
      "http-headers-checker": ["curl -I output pasted in", "Security headers graded present or missing"],
      "color-contrast-checker": ["Teal text on white", "Ratio with AA and AAA verdicts"],
      "unit-converter": ["500 GB", "About 465.66 GiB, the drive size gap explained"],
      "percentage-calculator": ["200 to 250", "A 25 percent increase, base shown clearly"],
      "emi-calculator": ["\u20b910 lakh, 8.5 percent, 20 years", "EMI, total interest and year by year split"],
      "gst-calculator": ["\u20b910,000 plus 18 percent", "CGST and SGST split, total \u20b911,800"],
      "speaker-test": ["Left only, then right only", "Spot swapped, mono or dead channels"],
      "refresh-rate-test": ["Measure for 3 seconds", "About 60, 120 or 144 Hz with frame times"],
      "printer-test-page": ["Colour bars and small text", "Spot clogged nozzles, banding and misalignment"],
      "pdf-compress": ["Open the tool, choose your PDF", "Result downloads locally, no upload"],
      "pdf-rotate": ["Open the tool, choose your PDF", "Result downloads locally, no upload"],
      "pdf-extract-pages": ["Open the tool, choose your PDF", "Result downloads locally, no upload"],
      "pdf-delete-pages": ["Open the tool, choose your PDF", "Result downloads locally, no upload"],
      "pdf-organize": ["Open the tool, choose your PDF", "Result downloads locally, no upload"],
      "pdf-page-numbers": ["Open the tool, choose your PDF", "Result downloads locally, no upload"],
      "pdf-watermark": ["Open the tool, choose your PDF", "Result downloads locally, no upload"],
      "pdf-to-image": ["Open the tool, choose your PDF", "Result downloads locally, no upload"],
      "pdf-to-text": ["Open the tool, choose your PDF", "Result downloads locally, no upload"],
      "pdf-metadata-editor": ["Open the tool, choose your PDF", "Result downloads locally, no upload"],
      "pdf-crop": ["Open the tool, choose your PDF", "Result downloads locally, no upload"],
      "pdf-resize-pages": ["Open the tool, choose your PDF", "Result downloads locally, no upload"],
      "pdf-sign": ["Open the tool, choose your PDF", "Result downloads locally, no upload"],
      "pdf-add-text": ["Open the tool, choose your PDF", "Result downloads locally, no upload"],
      "pdf-header-footer": ["Open the tool, choose your PDF", "Result downloads locally, no upload"],
      "pdf-n-up": ["Open the tool, choose your PDF", "Result downloads locally, no upload"],
      "pdf-alternate-mix": ["Open the tool, choose your PDF", "Result downloads locally, no upload"],
      "pdf-grayscale": ["Open the tool, choose your PDF", "Result downloads locally, no upload"],
      "pdf-flatten": ["Open the tool, choose your PDF", "Result downloads locally, no upload"],
      "pdf-repair": ["Open the tool, choose your PDF", "Result downloads locally, no upload"],
      "html-text-to-pdf": ["Open the tool, choose your PDF", "Result downloads locally, no upload"],
      "word-to-pdf": ["Choose your file", "Editable result downloads locally, layout limits stated"],
      "pdf-to-word": ["Choose your file", "Editable result downloads locally, layout limits stated"],
      "gamepad-tester": ["Press any button to connect", "Buttons, triggers, stick drift and deadzone measured live"]
    };

    function ipToInt(ip) {
      var parts = ip.split(".");
      if (parts.length !== 4) return null;
      var n = 0;
      for (var i = 0; i < 4; i++) {
        if (!/^\d{1,3}$/.test(parts[i])) return null;
        var v = Number(parts[i]);
        if (v > 255) return null;
        n = n * 256 + v;
      }
      return n;
    }
    function intToIp(n) {
      return [Math.floor(n / 16777216) % 256, Math.floor(n / 65536) % 256, Math.floor(n / 256) % 256, n % 256].join(".");
    }
    function subnetPreview() {
      bodyEl.innerHTML =
        '<div class="preview-field"><label for="previewSubnet">Try an address and prefix</label>' +
        '<input id="previewSubnet" type="text" value="10.0.0.5/26" autocomplete="off" spellcheck="false"></div>' +
        '<div class="preview-result" data-preview-result></div>';
      var input = bodyEl.querySelector("#previewSubnet");
      var out = bodyEl.querySelector("[data-preview-result]");
      var run = function () {
        var m = input.value.trim().match(/^(\d+\.\d+\.\d+\.\d+)\/(\d{1,2})$/);
        var ip = m ? ipToInt(m[1]) : null;
        var prefix = m ? Number(m[2]) : -1;
        if (ip === null || prefix < 0 || prefix > 32) {
          out.innerHTML = "<p>Use the form 10.0.0.5/26, an IPv4 address, a slash, then a prefix from 0 to 32.</p>";
          return;
        }
        var size = Math.pow(2, 32 - prefix);
        var network = Math.floor(ip / size) * size;
        var broadcast = network + size - 1;
        var hosts = prefix >= 31 ? size : size - 2;
        var mask = prefix === 0 ? 0 : 4294967296 - size;
        out.innerHTML = '<dl class="preview-rows">' +
          "<div><dt>Network</dt><dd>" + intToIp(network) + "</dd></div>" +
          "<div><dt>Broadcast</dt><dd>" + intToIp(broadcast) + "</dd></div>" +
          "<div><dt>Usable hosts</dt><dd>" + hosts.toLocaleString("en-IN") + "</dd></div>" +
          "<div><dt>Subnet mask</dt><dd>" + intToIp(mask) + "</dd></div></dl>";
      };
      input.addEventListener("input", run);
      run();
    }
    function randomPassword() {
      var chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%*?";
      var out = "";
      if (!(window.crypto && crypto.getRandomValues)) return "Unavailable in this browser";
      var limit = Math.floor(4294967296 / chars.length) * chars.length;
      while (out.length < 16) { var buf = new Uint32Array(1); crypto.getRandomValues(buf); if (buf[0] < limit) out += chars[buf[0] % chars.length]; }
      return out;
    }
    function passwordPreview() {
      bodyEl.innerHTML =
        '<div class="preview-result"><p class="preview-mono" data-preview-password></p></div>' +
        '<button class="btn btn-ghost preview-mini-btn" type="button" data-preview-regen>Generate another</button>' +
        '<p class="preview-desc">A real sample, generated on this device. The full tool adds length, character sets, presets and history.</p>';
      var el = bodyEl.querySelector("[data-preview-password]");
      el.textContent = randomPassword();
      bodyEl.querySelector("[data-preview-regen]").addEventListener("click", function () {
        el.textContent = randomPassword();
      });
    }
    function cronWords(expr) {
      var f = expr.trim().split(/\s+/);
      if (f.length !== 5) return "Cron uses 5 fields: minute, hour, day of month, month, day of week. For example 0 9 * * 1.";
      var days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
      var time = function () {
        var h = Number(f[1]), min = Number(f[0]);
        if (isNaN(h) || isNaN(min)) return null;
        var suffix = h >= 12 ? "PM" : "AM";
        var h12 = h % 12 === 0 ? 12 : h % 12;
        return h12 + ":" + (min < 10 ? "0" : "") + min + " " + suffix;
      };
      if (f.join(" ") === "* * * * *") return "Runs every minute.";
      if (/^\*\/\d+$/.test(f[0]) && f[1] === "*" && f[2] === "*" && f[3] === "*" && f[4] === "*")
        return "Runs every " + f[0].slice(2) + " minutes.";
      if (/^\d+$/.test(f[0]) && f[1] === "*" && f[2] === "*" && f[3] === "*" && f[4] === "*")
        return "Runs every hour at minute " + f[0] + ".";
      if (time() && f[2] === "*" && f[3] === "*" && f[4] === "*") return "Runs every day at " + time() + ".";
      if (time() && f[2] === "*" && f[3] === "*" && /^[0-7]$/.test(f[4]))
        return "Runs every " + days[Number(f[4])] + " at " + time() + ".";
      if (time() && /^\d+$/.test(f[2]) && f[3] === "*" && f[4] === "*")
        return "Runs on day " + f[2] + " of every month at " + time() + ".";
      return "Fields read as minute " + f[0] + ", hour " + f[1] + ", day of month " + f[2] +
        ", month " + f[3] + ", day of week " + f[4] + ". Open the builder for next run times.";
    }
    function cronPreview() {
      bodyEl.innerHTML =
        '<div class="preview-field"><label for="previewCron">Try a cron expression</label>' +
        '<input id="previewCron" type="text" value="0 9 * * 1" autocomplete="off" spellcheck="false"></div>' +
        '<div class="preview-result"><p data-preview-result></p></div>';
      var input = bodyEl.querySelector("#previewCron");
      var out = bodyEl.querySelector("[data-preview-result]");
      var run = function () { out.textContent = cronWords(input.value); };
      input.addEventListener("input", run);
      run();
    }
    function promptPreview(slug, label, placeholder, param) {
      bodyEl.innerHTML =
        '<div class="preview-field"><label for="previewPrompt">' + esc(label) + "</label>" +
        '<input id="previewPrompt" type="text" placeholder="' + esc(placeholder) + '" autocomplete="off" spellcheck="false"></div>' +
        '<p class="preview-desc">Type it here and Open tool carries it across, so the full tool starts with your input already filled in.</p>';
      var input = bodyEl.querySelector("#previewPrompt");
      input.addEventListener("input", function () {
        var v = input.value.trim();
        openEl.href = "tools/" + slug + ".html" + (v ? "?" + param + "=" + encodeURIComponent(v) : "");
      });
    }
    var clockTimer = null;
    function clockPreview() {
      var zones = [["Hyderabad", "Asia/Kolkata"], ["London", "Europe/London"], ["New York", "America/New_York"], ["Sydney", "Australia/Sydney"]];
      bodyEl.innerHTML = '<div class="preview-clocks">' + zones.map(function (z) {
        return '<div class="preview-clock"><span>' + z[0] + '</span><strong data-zone="' + z[1] + '">--:--</strong></div>';
      }).join("") + "</div>" +
        '<p class="preview-desc">Live times, updated every second. The full tool converts between any two zones.</p>';
      var tick = function () {
        bodyEl.querySelectorAll("[data-zone]").forEach(function (el) {
          try {
            el.textContent = new Intl.DateTimeFormat("en-IN", {
              hour: "numeric", minute: "2-digit", second: "2-digit", hour12: true, timeZone: el.getAttribute("data-zone")
            }).format(new Date());
          } catch (e) { el.textContent = "--:--"; }
        });
      };
      tick();
      clockTimer = setInterval(tick, 1000);
    }
    function examplePreview(slug) {
      var ex = EXAMPLES[slug];
      if (!ex) {
        bodyEl.innerHTML = '<div class="preview-result"><p>Open the tool to use it right away. It runs in your browser, with a short guide and examples on its page.</p></div>';
        return;
      }
      bodyEl.innerHTML = '<div class="preview-example">' +
        '<div class="preview-result"><span>You give it</span><p class="preview-mono">' + esc(ex[0]) + "</p></div>" +
        '<div class="preview-result"><span>You get</span><p>' + esc(ex[1]) + "</p></div></div>";
    }

    var current = null;
    var previewCache = {};
    function cachePreviewInput() {
      if (!current) return;
      var input = bodyEl.querySelector("input");
      if (input) previewCache[current] = input.value;
    }
    function restorePreviewInput(slug) {
      var input = bodyEl.querySelector("input");
      if (input && previewCache[slug] !== undefined) {
        input.value = previewCache[slug];
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }
    }
    function show(slug) {
      var tool = tools[slug];
      if (!tool || slug === current) { if (tool) current = slug; return; }
      cachePreviewInput();
      current = slug;
      if (clockTimer) { clearInterval(clockTimer); clockTimer = null; }
      titleEl.textContent = tool.title;
      descEl.textContent = tool.desc;
      openEl.href = "tools/" + slug + ".html";
      openEl.textContent = "Open " + tool.title;
      iconEl.innerHTML = (Object.prototype.hasOwnProperty.call(ICON_PATHS,slug)?ICON_PATHS[slug]:"")
        ? '<svg viewBox="0 0 24 24" aria-hidden="true">' + (Object.prototype.hasOwnProperty.call(ICON_PATHS,slug)?ICON_PATHS[slug]:"") + "</svg>" : "";
      if (slug === "subnet-calculator") subnetPreview();
      else if (slug === "password-generator") passwordPreview();
      else if (slug === "cron-expression-builder") cronPreview();
      else if (slug === "dns-lookup") promptPreview(slug, "Domain to check", "example.com", "domain");
      else if (slug === "qr-code-generator") promptPreview(slug, "Link or text for the QR code", "https://notedeskapp.com", "text");
      else if (slug === "world-clock") clockPreview();
      else examplePreview(slug);
      restorePreviewInput(slug);
    }
    function showNoMatch(query) {
      cachePreviewInput();
      current = null;
      if (clockTimer) { clearInterval(clockTimer); clockTimer = null; }
      titleEl.textContent = "No tool matches that yet";
      descEl.textContent = "Try a shorter word, like subnet, password, cron or DNS. Or browse all tools.";
      var words = query.toLowerCase().split(/[^a-z0-9]+/).filter(function (w) { return w.length >= 3; });
      var scored = order.map(function (slug) {
        var tokens = (tools[slug].title.toLowerCase() + " " + slug.replace(/-/g, " ")).split(/[^a-z0-9]+/).filter(Boolean);
        var score = 0;
        words.forEach(function (w) {
          tokens.forEach(function (t) { score = Math.max(score, 10 - editDistance(w, t)); });
        });
        return { slug: slug, score: score };
      }).filter(function (x) { return x.score >= 7; })
        .sort(function (a, b) { return b.score - a.score; }).slice(0, 3);
      var suggest = scored.length
        ? "<p>Did you mean " + scored.map(function (x) {
            return '<a href="tools/' + x.slug + '.html">' + esc(tools[x.slug].title) + "</a>";
          }).join(", ") + "?</p>"
        : "<p>Try subnet, password, cron, DNS, PDF or JSON.</p>";
      bodyEl.innerHTML = '<div class="preview-result"><p>Nothing matches "' + esc(query) + '".</p>' + suggest + "</div>";
      openEl.href = "tools.html?search=" + encodeURIComponent(query);
      openEl.textContent = "Search all tools";
      iconEl.innerHTML = "";
    }

    function editDistance(a, b) {
      if (Math.abs(a.length - b.length) > 2) return 99;
      var prev = [], i, j;
      for (j = 0; j <= b.length; j++) prev[j] = j;
      for (i = 1; i <= a.length; i++) {
        var cur = [i];
        for (j = 1; j <= b.length; j++) {
          cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1,
            prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        }
        prev = cur;
      }
      return prev[b.length];
    }
    function fuzzyHit(word, tokens) {
      if (word.length < 5) return false;
      var limit = word.length >= 8 ? 2 : 1;
      return tokens.some(function (t) {
        return Math.abs(t.length - word.length) <= limit && editDistance(word, t) <= limit;
      });
    }
    function bestMatch(query) {
      var q = String(query || "").toLowerCase().trim();
      if (!q || q.length < 2) return null;
      if (tools[q]) return q;
      var slugGuess = q.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
      if (tools[slugGuess]) return slugGuess;
      if (SYNONYMS[q] && tools[SYNONYMS[q]]) return SYNONYMS[q];
      var words = q.split(/[^a-z0-9]+/).filter(function (w) { return w.length >= 2; });
      if (!words.length) return null;
      var best = null, bestScore = 0;
      order.forEach(function (slug) {
        var tool = tools[slug];
        var tokens = (tool.title.toLowerCase() + " " + slug.replace(/-/g, " ") + " " + tool.search)
          .split(/[^a-z0-9]+/).filter(Boolean);
        var score = 0, allHit = true;
        words.forEach(function (w) {
          if (SYNONYMS[w] === slug) { score += 30; return; }
          var exact = tokens.indexOf(w) !== -1;
          var prefix = w.length >= 3 && tokens.some(function (t) { return t.indexOf(w) === 0; });
          var fuzzy = !exact && !prefix && fuzzyHit(w, tokens);
          if (!exact && !prefix && !fuzzy) { allHit = false; return; }
          score += exact ? 12 : prefix ? 6 : 3;
          if (tool.title.toLowerCase().split(/[^a-z0-9]+/).indexOf(w) !== -1) score += 8;
        });
        if (allHit && score > bestScore) { bestScore = score; best = slug; }
      });
      return best;
    }

    var initialSlug = null;
    if (search) {
      search.addEventListener("input", function () {
        var q = search.value.trim();
        if (!q) { if (initialSlug) show(initialSlug); return; }
        var match = bestMatch(q);
        if (match) show(match);
        else if (q.length >= 2) showNoMatch(q);
      });
    }

    /* Arrival intent: explicit parameters first, then a tool slug in
       the referrer path, then a daily
       rotation among popular tools so the default is never fixed. */
    var params = new URLSearchParams(window.location.search);
    var initial = null;
    var qParam = params.get("q") || params.get("search") || "";
    if (search && qParam && !search.value) search.value = qParam;
    if (search && search.value.trim()) initial = bestMatch(search.value);
    var toolParam = (params.get("tool") || "").toLowerCase();
    if (Object.prototype.hasOwnProperty.call(tools, toolParam)) initial = toolParam;
    if (!initial) initial = bestMatch(qParam);
    if (!initial && document.referrer) {
      var refSlug = toolSlug(document.referrer);
      if (refSlug && tools[refSlug]) initial = refSlug;
    }
    if (!initial) {
      var popular = ["subnet-calculator", "password-generator", "cron-expression-builder", "dns-lookup", "qr-code-generator", "world-clock"];
      var day = Math.floor(Date.now() / 86400000);
      initial = popular[day % popular.length];
    }
    initialSlug = initial;
    show(initial);
  })();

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
    if (activeCategory !== "all" && !Object.prototype.hasOwnProperty.call(CATEGORIES, activeCategory)) {
      activeCategory = "all";
      var cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete("category");
      window.history.replaceState(null, "", cleanUrl);
    }
    var searchInput = document.getElementById("noteSearch");
    if (searchInput && params.get("search") && !searchInput.value) searchInput.value = params.get("search");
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

/* Guide contents scrollspy (tool pages). */
(function () {
  var links = document.querySelectorAll(".guide-toc a[href^='#']");
  if (!links.length || !("IntersectionObserver" in window)) return;
  var map = {};
  links.forEach(function (a) { map[a.getAttribute("href").slice(1)] = a; });
  var observer = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (!entry.isIntersecting) return;
      links.forEach(function (a) { a.classList.remove("active"); });
      var link = map[entry.target.id];
      if (link) link.classList.add("active");
    });
  }, { rootMargin: "-15% 0px -70% 0px" });
  Object.keys(map).forEach(function (id) {
    var el = document.getElementById(id);
    if (el) observer.observe(el);
  });
})();

/* Version 14: troubleshooter hub search, filters and step checklist */
(function () {
  "use strict";
  var search = document.querySelector("[data-issue-search]");
  var cards = Array.prototype.slice.call(document.querySelectorAll("[data-issue-card]"));
  if (search && cards.length) {
    var buttons = Array.prototype.slice.call(document.querySelectorAll("[data-issue-filter]"));
    var count = document.querySelector("[data-issue-count]");
    var empty = document.querySelector("[data-issue-empty]");
    var activeCat = "All";
    var hubParams = new URLSearchParams(window.location.search);
    if (hubParams.get("search") && !search.value) search.value = hubParams.get("search");
    var hubCat = hubParams.get("category");
    if (hubCat && buttons.some(function (b) { return b.getAttribute("data-issue-filter") === hubCat; })) {
      activeCat = hubCat;
      buttons.forEach(function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-issue-filter") === activeCat ? "true" : "false"); });
    }
    function syncHubUrl() {
      var url = new URL(window.location.href);
      if (search.value.trim()) url.searchParams.set("search", search.value.trim());
      else url.searchParams.delete("search");
      if (activeCat !== "All") url.searchParams.set("category", activeCat);
      else url.searchParams.delete("category");
      window.history.replaceState(null, "", url);
    }
    function apply() {
      var q = search.value.trim().toLowerCase();
      var terms = q ? q.split(/\s+/) : [];
      var shown = 0;
      cards.forEach(function (card) {
        var hay = card.getAttribute("data-search") || "";
        var okCat = activeCat === "All" || card.getAttribute("data-cat") === activeCat;
        var okQ = terms.every(function (t) { return hay.indexOf(t) !== -1; });
        var show = okCat && okQ;
        card.hidden = !show;
        if (show) shown++;
      });
      if (count) count.textContent = shown + (shown === 1 ? " troubleshooter" : " troubleshooters") + (activeCat !== "All" ? " in " + activeCat : "") + (q ? " matching your search" : "");
      if (empty) {
        empty.hidden = shown !== 0;
        if (shown === 0) empty.textContent = "No troubleshooters match" +
          (q ? ' "' + search.value.trim() + '"' : "") +
          (activeCat !== "All" ? " in " + activeCat : "") +
          ". Try fewer words, or clear the search and category.";
      }
    }
    search.addEventListener("input", function () { syncHubUrl(); apply(); });
    buttons.forEach(function (btn) {
      btn.addEventListener("click", function () {
        activeCat = btn.getAttribute("data-issue-filter");
        buttons.forEach(function (b) { b.setAttribute("aria-pressed", b === btn ? "true" : "false"); });
        syncHubUrl();
        apply();
      });
    });
    apply();
  }
  var checks = Array.prototype.slice.call(document.querySelectorAll("[data-step-check]"));
  if (checks.length) {
    var progress = document.querySelector("[data-step-progress]");
    function update() {
      var done = 0;
      checks.forEach(function (c) {
        var li = c.closest(".fix-step");
        if (li) li.classList.toggle("done", c.checked);
        if (c.checked) done++;
      });
      if (progress) progress.textContent = done + " of " + checks.length + " steps done";
    }
    checks.forEach(function (c) { c.addEventListener("change", update); });
    update();
  }
})();

/* Version 34: homepage category search filters the all tools list, typo tolerant */
(function () {
  var input = document.querySelector("[data-directory-search]");
  if (!input) return;
  var cards = Array.prototype.slice.call(document.querySelectorAll("[data-tool-card]"));
  var count = document.querySelector("[data-directory-count]");
  function dist(a, b) {
    if (Math.abs(a.length - b.length) > 2) return 99;
    var prev = [], i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      var cur = [i];
      for (j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[b.length];
  }
  function matches(card, words) {
    var hay = ((card.getAttribute("data-search") || "") + " " + card.textContent).toLowerCase();
    var tokens = hay.split(/[^a-z0-9]+/).filter(Boolean);
    return words.every(function (w) {
      if (hay.indexOf(w) !== -1) return true;
      if (w.length < 5) return false;
      var limit = w.length >= 8 ? 2 : 1;
      return tokens.some(function (t) { return dist(w, t) <= limit; });
    });
  }
  input.addEventListener("input", function () {
    var q = input.value.trim().toLowerCase();
    var words = q.split(/[^a-z0-9]+/).filter(Boolean);
    var shown = 0;
    cards.forEach(function (card) {
      var show = !words.length || matches(card, words);
      card.style.display = show ? "" : "none";
      if (show) shown++;
    });
    document.querySelectorAll("[data-cat-group]").forEach(function (g) {
      var any = Array.prototype.some.call(g.querySelectorAll("[data-tool-card]"), function (c) { return c.style.display !== "none"; });
      g.style.display = any ? "" : "none";
    });
    if (count) count.textContent = !words.length ? "" : shown ? shown + (shown === 1 ? " tool matches" : " tools match") : "No tool matches that search. Try a shorter word, like subnet, password, cron, DNS, PDF or JSON.";
  });
})();
