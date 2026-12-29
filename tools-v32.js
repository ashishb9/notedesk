/* NoteDesk Batch 3 tools (Version 32 file, assets still ?v=29).
   Everything runs locally in the browser. No input is uploaded.
   Pure helpers are exposed as window.NoteDeskV32 and, under Node,
   module.exports, so they can be unit tested without a DOM.
   User data is only ever written with textContent or textarea value,
   never innerHTML. Inputs are capped to keep the tab responsive. */
(function () {
  "use strict";
  /* Shared page guard (Version 38): tool forms never submit to a server,
     and copy buttons work without loading the full tools.js bundle. */
  if (typeof document !== "undefined") {
    document.querySelectorAll("form").forEach(function (f) {
      if (f.id !== "contactForm" && !f.classList.contains("search-box")) {
        f.addEventListener("submit", function (e) { e.preventDefault(); });
      }
    });
    document.querySelectorAll("[data-copy-target]").forEach(function (btn) {
      if (btn.dataset.ndCopyBound) return;
      btn.dataset.ndCopyBound = "1";
      btn.addEventListener("click", function () {
        var el = document.getElementById(btn.getAttribute("data-copy-target"));
        if (!el) return;
        var text = el.value !== undefined && el.tagName !== "DIV" ? el.value : el.textContent.trim();
        var done = function () {
          var old = btn.textContent; btn.textContent = "Copied";
          setTimeout(function () { btn.textContent = old; }, 1600);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(done, function () {});
        }
      });
    });
  }

  if (typeof window !== "undefined" && window.NoteDeskV32) return;

  var MAX_TEXT = 1000000;
  var MAX_LINES = 100000;
  var MAX_PATTERN = 500;
  var MAX_URLS = 10000;
  var MAX_ROWS = 50000;
  var MAX_COLS = 200;
  var MAX_FILE_BYTES = 64 * 1024 * 1024;
  var AES_ITERATIONS = 600000;

  function assertText(text, label) {
    text = String(text == null ? "" : text);
    if (text.length > MAX_TEXT) {
      throw new Error((label || "Input") + " is too large. Keep it under " +
        MAX_TEXT.toLocaleString("en-IN") + " characters and split it into parts.");
    }
    return text;
  }
  function clamp(n, lo, hi, fallback) {
    n = Number(n);
    if (!isFinite(n)) n = fallback;
    return Math.min(hi, Math.max(lo, n));
  }
  function escHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function escXml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c];
    });
  }
  function oneLine(s) { return String(s == null ? "" : s).replace(/[\r\n]+/g, " ").trim(); }

  /* ---------- lines ---------- */
  function splitLines(text) {
    text = assertText(text, "Text");
    var lines = text.split(/\r\n|\r|\n/);
    if (lines.length > MAX_LINES) throw new Error("Too many lines. Keep it under " + MAX_LINES.toLocaleString("en-IN") + " lines.");
    return lines;
  }
  function dedupeLines(text, opts) {
    opts = opts || {};
    var lines = splitLines(text);
    var seen = Object.create(null), out = [], removed = 0, emptyRemoved = 0;
    var prepared = lines.map(function (line) { return opts.trim ? line.trim() : line; });
    if (opts.keepLast) {
      var lastIndex = Object.create(null);
      prepared.forEach(function (line, i) {
        var key = opts.ignoreCase ? line.toLowerCase() : line;
        lastIndex[key] = i;
      });
      prepared.forEach(function (line, i) {
        if (opts.removeEmpty && line === "") { emptyRemoved++; return; }
        var key = opts.ignoreCase ? line.toLowerCase() : line;
        if (lastIndex[key] === i) out.push(line); else removed++;
      });
    } else {
      prepared.forEach(function (line) {
        if (opts.removeEmpty && line === "") { emptyRemoved++; return; }
        var key = opts.ignoreCase ? line.toLowerCase() : line;
        if (Object.prototype.hasOwnProperty.call(seen, key)) { removed++; return; }
        seen[key] = true; out.push(line);
      });
    }
    return { text: out.join("\n"), linesIn: lines.length, linesOut: out.length,
      duplicatesRemoved: removed, emptyRemoved: emptyRemoved };
  }
  function sortLines(text, opts) {
    opts = opts || {};
    var lines = splitLines(text).map(function (l) { return opts.trim ? l.trim() : l; });
    if (opts.removeEmpty) lines = lines.filter(function (l) { return l !== ""; });
    var direction = opts.direction || "asc";
    if (direction === "shuffle") {
      var rng = mulberry32(opts.seed == null ? Math.floor(Math.random() * 1e9) : opts.seed);
      for (var i = lines.length - 1; i > 0; i--) {
        var j = Math.floor(rng() * (i + 1));
        var t = lines[i]; lines[i] = lines[j]; lines[j] = t;
      }
    } else if (direction === "length-asc" || direction === "length-desc") {
      var sign = direction === "length-asc" ? 1 : -1;
      lines = lines.map(function (l, idx) { return { l: l, idx: idx }; })
        .sort(function (a, b) { return sign * (a.l.length - b.l.length) || a.idx - b.idx; })
        .map(function (x) { return x.l; });
    } else {
      var collator = null;
      try {
        collator = new Intl.Collator(undefined, {
          numeric: !!opts.numeric, sensitivity: opts.ignoreCase ? "base" : "variant"
        });
      } catch (e) { collator = null; }
      lines.sort(function (a, b) {
        var r = collator ? collator.compare(a, b) : (a < b ? -1 : a > b ? 1 : 0);
        return direction === "desc" ? -r : r;
      });
    }
    return { text: lines.join("\n"), linesOut: lines.length };
  }

  /* ---------- find and replace ---------- */
  function escapeRegExp(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
  function findReplace(text, pattern, replacement, opts) {
    opts = opts || {};
    text = assertText(text, "Text");
    pattern = String(pattern == null ? "" : pattern);
    replacement = String(replacement == null ? "" : replacement);
    if (!pattern) throw new Error("Enter something to find first.");
    if (pattern.length > MAX_PATTERN) throw new Error("The search pattern is too long. Keep it under " + MAX_PATTERN + " characters.");
    if (replacement.length > 10000) throw new Error("The replacement text is too long.");
    var flags = String(opts.flags == null ? "g" : opts.flags).split("").filter(function (f, i, a) {
      return "gimsuy".indexOf(f) !== -1 && a.indexOf(f) === i;
    }).join("");
    var source = opts.literal ? escapeRegExp(pattern) : pattern;
    if (!opts.literal && /\([^)]*[+*][^)]*\)\s*(?:[+*]|\{\d)/.test(pattern)) {
      throw new Error("That pattern nests a repeat inside a repeat, which can hang the browser on long text. Simplify it and try again on a copy.");
    }
    var re, countRe;
    try {
      re = new RegExp(source, flags);
      countRe = new RegExp(source, flags.indexOf("g") === -1 ? flags + "g" : flags);
    } catch (e) {
      throw new Error("That regular expression is not valid: " + e.message);
    }
    var matches = text.match(countRe);
    var count = matches ? matches.length : 0;
    var out = opts.literal
      ? text.replace(re, function () { return replacement; })
      : text.replace(re, replacement);
    return { text: out, count: count, replaced: flags.indexOf("g") === -1 ? Math.min(count, 1) : count };
  }

  /* ---------- slug ---------- */
  var TRANSLIT = { "ß": "ss", "æ": "ae", "œ": "oe", "ø": "o", "đ": "d", "ł": "l", "þ": "th", "ð": "d" };
  function slugify(text, opts) {
    opts = opts || {};
    var sep = opts.separator === "_" ? "_" : "-";
    var maxLength = Math.floor(clamp(opts.maxLength, 0, 500, 0));
    return splitLines(text).map(function (line) {
      var s = line.trim().replace(/&/g, " and ");
      s = s.split("").map(function (ch) { return TRANSLIT[ch.toLowerCase()] || ch; }).join("");
      if (s.normalize) s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      s = s.toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, sep);
      s = s.replace(new RegExp("^" + escapeRegExp(sep) + "+|" + escapeRegExp(sep) + "+$", "g"), "");
      s = s.replace(new RegExp(escapeRegExp(sep) + "{2,}", "g"), sep);
      if (maxLength > 0 && s.length > maxLength) {
        s = s.slice(0, maxLength).replace(new RegExp(escapeRegExp(sep) + "+$"), "");
      }
      return s;
    }).join("\n");
  }

  /* ---------- lorem ipsum ---------- */
  function mulberry32(seed) {
    var a = (Number(seed) || 0) >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  var LOREM_WORDS = ("lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor " +
    "incididunt ut labore et dolore magna aliqua enim ad minim veniam quis nostrud exercitation " +
    "ullamco laboris nisi aliquip ex ea commodo consequat duis aute irure in reprehenderit voluptate " +
    "velit esse cillum fugiat nulla pariatur excepteur sint occaecat cupidatat non proident sunt culpa " +
    "qui officia deserunt mollit anim id est laborum perspiciatis unde omnis iste natus error voluptatem " +
    "accusantium doloremque laudantium totam rem aperiam eaque ipsa quae ab illo inventore veritatis quasi " +
    "architecto beatae vitae dicta explicabo nemo enim ipsam voluptatem quia voluptas aspernatur odit aut " +
    "fugit consequuntur magni dolores eos ratione sequi nesciunt neque porro quisquam numquam eius modi").split(" ");
  function loremIpsum(count, unit, opts) {
    opts = opts || {};
    count = Math.floor(clamp(count, 1, unit === "words" ? 5000 : unit === "sentences" ? 500 : 100, 3));
    var rng = mulberry32(opts.seed == null ? Math.floor(Math.random() * 1e9) : opts.seed);
    function word() { return LOREM_WORDS[Math.floor(rng() * LOREM_WORDS.length)]; }
    function sentence(first) {
      var n = 6 + Math.floor(rng() * 10), words = [];
      for (var i = 0; i < n; i++) words.push(word());
      if (first && opts.startWithLorem !== false) {
        words = ["lorem", "ipsum", "dolor", "sit", "amet"].concat(words.slice(5));
      }
      var s = words.join(" ");
      return s.charAt(0).toUpperCase() + s.slice(1) + ".";
    }
    if (unit === "words") {
      var words = [];
      for (var i = 0; i < count; i++) words.push(word());
      if (opts.startWithLorem !== false && count >= 5) {
        words = ["lorem", "ipsum", "dolor", "sit", "amet"].concat(words.slice(5));
      }
      return words.join(" ");
    }
    if (unit === "sentences") {
      var sentences = [];
      for (var s2 = 0; s2 < count; s2++) sentences.push(sentence(s2 === 0));
      return sentences.join(" ");
    }
    var paras = [];
    for (var p = 0; p < count; p++) {
      var n2 = 3 + Math.floor(rng() * 4), ss = [];
      for (var k = 0; k < n2; k++) ss.push(sentence(p === 0 && k === 0));
      paras.push(ss.join(" "));
    }
    return paras.join("\n\n");
  }

  /* ---------- code minify and format (basic, conservative) ----------
     These never rename anything. JavaScript keeps its line breaks, so
     automatic semicolon insertion cannot change meaning. Always test
     minified code before using it anywhere that matters. */
  function scanCode(text, lang) {
    /* Returns tokens: {t: "code"|"string"|"comment"|"regex", v} */
    var tokens = [], i = 0, buf = "", prevSig = "";
    function flush() { if (buf) { tokens.push({ t: "code", v: buf }); buf = ""; } }
    while (i < text.length) {
      var c = text[i], next = text[i + 1] || "";
      if (c === '"' || c === "'" || (lang === "js" && c === "`")) {
        flush();
        var q = c, j = i + 1;
        while (j < text.length) {
          if (text[j] === "\\") { j += 2; continue; }
          if (lang === "js" && q === "`" && text[j] === "$" && text[j + 1] === "{") {
            var depth = 1; j += 2;
            while (j < text.length && depth > 0) {
              if (text[j] === "{") depth++;
              else if (text[j] === "}") depth--;
              j++;
            }
            continue;
          }
          if (text[j] === q) { j++; break; }
          if (q !== "`" && text[j] === "\n") break;
          j++;
        }
        tokens.push({ t: "string", v: text.slice(i, j) });
        prevSig = q; i = j; continue;
      }
      if (lang === "css" && c === "/" && next === "*") {
        flush();
        var endCss = text.indexOf("*/", i + 2);
        endCss = endCss === -1 ? text.length : endCss + 2;
        tokens.push({ t: "comment", v: text.slice(i, endCss) });
        i = endCss; continue;
      }
      if (lang === "js" && c === "/" && next === "/") {
        flush();
        var endLine = text.indexOf("\n", i);
        endLine = endLine === -1 ? text.length : endLine;
        tokens.push({ t: "comment", v: text.slice(i, endLine) });
        i = endLine; continue;
      }
      if (lang === "js" && c === "/" && next === "*") {
        flush();
        var endBlock = text.indexOf("*/", i + 2);
        endBlock = endBlock === -1 ? text.length : endBlock + 2;
        tokens.push({ t: "comment", v: text.slice(i, endBlock) });
        i = endBlock; continue;
      }
      if (lang === "js" && c === "/" && !/[A-Za-z0-9_$)\]}]/.test(prevSig)) {
        /* Likely a regex literal. Copy it untouched. */
        var k = i + 1, inClass = false, ok = false;
        while (k < text.length) {
          var rc = text[k];
          if (rc === "\\") { k += 2; continue; }
          if (rc === "[") inClass = true;
          else if (rc === "]") inClass = false;
          else if (rc === "/" && !inClass) { ok = true; k++; break; }
          else if (rc === "\n") break;
          k++;
        }
        if (ok) {
          while (k < text.length && /[a-z]/i.test(text[k])) k++;
          flush();
          tokens.push({ t: "regex", v: text.slice(i, k) });
          prevSig = "/"; i = k; continue;
        }
      }
      buf += c;
      if (!/\s/.test(c)) prevSig = c;
      i++;
    }
    flush();
    return tokens;
  }
  function minifyCss(text) {
    var tokens = scanCode(text, "css");
    var out = "", depth = 0;
    tokens.forEach(function (tok) {
      if (tok.t === "comment") {
        if (tok.v.indexOf("/*!") === 0) out += tok.v; /* keep licence comments */
        return;
      }
      if (tok.t === "string") { out += tok.v; return; }
      var v = tok.v.replace(/\s+/g, " ");
      var res = "";
      for (var i = 0; i < v.length; i++) {
        var c = v[i];
        if (c === "(") depth++;
        if (c === ")") depth = Math.max(0, depth - 1);
        if (c === " ") {
          var before = res.slice(-1), after = v[i + 1] || "";
          if (!before || !after) continue;
          if ("{}:;,(".indexOf(before) !== -1) continue;
          if ("{}:;,)".indexOf(after) !== -1) continue;
          if (depth === 0 && (">+~".indexOf(before) !== -1 || ">+~".indexOf(after) !== -1)) continue;
          res += " ";
        } else res += c;
      }
      out += res;
    });
    return out.replace(/;}/g, "}").trim();
  }
  function formatCss(text) {
    var min = minifyCss(text);
    var tokens = scanCode(min, "css"), out = "", indent = 0, line = "", contexts = [];
    function pushLine() { if (line.trim()) out += "  ".repeat(indent) + line.trim() + "\n"; line = ""; }
    tokens.forEach(function (tok) {
      if (tok.t !== "code") { line += tok.v; return; }
      for (var i = 0; i < tok.v.length; i++) {
        var c = tok.v[i];
        if (c === "{") {
          var prelude = line.trim();
          contexts.push(/^@(media|supports|layer|container|keyframes|document)\b/i.test(prelude) ? "rules" : "decl");
          line += " {"; pushLine(); indent++;
        }
        else if (c === "}") {
          if (line.trim() && contexts[contexts.length - 1] === "decl" && !/;$/.test(line.trim())) line += ";";
          pushLine(); contexts.pop();
          indent = Math.max(0, indent - 1); line = "}"; pushLine();
        }
        else if (c === ";") { line += ";"; pushLine(); }
        else if (c === ":" && contexts[contexts.length - 1] === "decl") line += ": ";
        else if (c === "," && contexts[contexts.length - 1] === "rules") line += ", ";
        else line += c;
      }
    });
    pushLine();
    return out.trim();
  }
  function minifyJs(text) {
    var tokens = scanCode(text, "js");
    var out = "";
    tokens.forEach(function (tok) {
      if (tok.t === "comment") {
        if (tok.v.indexOf("/*!") === 0) out += tok.v + "\n";
        else if (tok.v.indexOf("//") === 0) out += "\n";
        else out += " ";
        return;
      }
      if (tok.t !== "code") { out += tok.v; return; }
      out += tok.v.split("\n").map(function (line) {
        return line.replace(/[ \t]+/g, " ").trim();
      }).join("\n");
    });
    return out.split("\n").map(function (l) { return l.trim(); })
      .filter(function (l, idx, a) { return l !== "" || (idx > 0 && a[idx - 1] !== ""); })
      .join("\n").trim();
  }
  function formatJs(text) {
    var tokens = scanCode(text, "js"), out = "", indent = 0, line = "";
    function pushLine() { if (line.trim()) out += "  ".repeat(Math.max(0, indent)) + line.trim() + "\n"; line = ""; }
    tokens.forEach(function (tok) {
      if (tok.t === "comment") { line += " " + tok.v + " "; if (tok.v.indexOf("//") === 0) pushLine(); return; }
      if (tok.t !== "code") { line += tok.v; return; }
      var paren = 0;
      for (var i = 0; i < tok.v.length; i++) {
        var c = tok.v[i];
        if (c === "(" || c === "[") paren++;
        if (c === ")" || c === "]") paren = Math.max(0, paren - 1);
        if (c === "{") { line += " {"; pushLine(); indent++; }
        else if (c === "}") { pushLine(); indent = Math.max(0, indent - 1); line = "}"; }
        else if (line === "}" && /[A-Za-z_$]/.test(c)) { pushLine(); line += c; }
        else if (c === ";" && paren === 0) { line += ";"; pushLine(); }
        else if (c === "\n") { if (line.trim() && !/[{;,(]$/.test(line.trim())) pushLine(); else line += " "; }
        else line += c;
      }
    });
    pushLine();
    return out.trim();
  }
  var HTML_PRESERVE = /<(pre|textarea|script|style)\b[\s\S]*?<\/\1\s*>/gi;
  function minifyHtml(text) {
    var parts = [], last = 0, m;
    HTML_PRESERVE.lastIndex = 0;
    function shrink(chunk) {
      return chunk.replace(/<!--(?!\[if)[\s\S]*?-->/g, "")
        .replace(/>\s+</g, "><")
        .replace(/[ \t]{2,}/g, " ")
        .replace(/\n\s*\n/g, "\n");
    }
    while ((m = HTML_PRESERVE.exec(text)) !== null) {
      parts.push(shrink(text.slice(last, m.index)));
      parts.push(m[0]);
      last = m.index + m[0].length;
    }
    parts.push(shrink(text.slice(last)));
    return parts.join("").trim();
  }
  var HTML_VOID = { area: 1, base: 1, br: 1, col: 1, embed: 1, hr: 1, img: 1, input: 1,
    link: 1, meta: 1, param: 1, source: 1, track: 1, wbr: 1 };
  function formatHtml(text) {
    var preserved = [];
    var work = text.replace(HTML_PRESERVE, function (block) {
      preserved.push(block);
      return "\u0001" + (preserved.length - 1) + "\u0002";
    });
    var chunks = work.replace(/>\s+</g, "><").split(/(<[^>]+>)/).filter(function (c) { return c.trim() !== ""; });
    var out = [], indent = 0;
    chunks.forEach(function (chunk) {
      var tag = chunk.match(/^<\/?([a-zA-Z0-9-]+)/);
      if (tag && chunk.indexOf("</") === 0) indent = Math.max(0, indent - 1);
      var restored = chunk.replace(/\u0001(\d+)\u0002/g, function (_, n) { return preserved[Number(n)]; });
      out.push("  ".repeat(indent) + restored.trim());
      if (tag && chunk.indexOf("</") !== 0 && !/\/>$/.test(chunk) &&
          !HTML_VOID[tag[1].toLowerCase()] && chunk.indexOf("<!") !== 0) indent++;
    });
    return out.join("\n").trim();
  }
  function codeTool(text, lang, mode) {
    text = assertText(text, "Code");
    if (!text.trim()) throw new Error("Paste some code first.");
    if (["html", "css", "js"].indexOf(lang) === -1) throw new Error("Choose HTML, CSS or JavaScript.");
    var out;
    if (mode === "format") out = lang === "html" ? formatHtml(text) : lang === "css" ? formatCss(text) : formatJs(text);
    else out = lang === "html" ? minifyHtml(text) : lang === "css" ? minifyCss(text) : minifyJs(text);
    return { text: out, bytesIn: text.length, bytesOut: out.length,
      savedPercent: text.length ? Math.round((1 - out.length / text.length) * 1000) / 10 : 0 };
  }

  /* ---------- colour helpers ---------- */
  function parseHex(hex) {
    var s = String(hex || "").trim().replace(/^#/, "");
    if (/^[0-9a-fA-F]{3}$/.test(s)) s = s.split("").map(function (c) { return c + c; }).join("");
    if (!/^[0-9a-fA-F]{6}$/.test(s)) throw new Error("Enter a hex colour like #0e7c7b.");
    return { r: parseInt(s.slice(0, 2), 16), g: parseInt(s.slice(2, 4), 16), b: parseInt(s.slice(4, 6), 16) };
  }
  function rgbToHex(r, g, b) {
    function h(n) { return Math.round(clamp(n, 0, 255, 0)).toString(16).padStart(2, "0"); }
    return "#" + h(r) + h(g) + h(b);
  }
  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, h = 0, s = 0;
    if (max !== min) {
      var d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
      else if (max === g) h = ((b - r) / d + 2) * 60;
      else h = ((r - g) / d + 4) * 60;
    }
    return { h: h, s: s * 100, l: l * 100 };
  }
  function hslToHex(h, s, l) {
    h = ((h % 360) + 360) % 360; s = clamp(s, 0, 100, 0) / 100; l = clamp(l, 0, 100, 50) / 100;
    var c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
    var rgb = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] :
      h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    return rgbToHex((rgb[0] + m) * 255, (rgb[1] + m) * 255, (rgb[2] + m) * 255);
  }
  function colorPalette(baseHex, scheme, count) {
    var rgb = parseHex(baseHex), hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
    count = Math.floor(clamp(count, 2, 12, 5));
    var hues = {
      analogous: [0, 30, 60, -30, -60, 90, -90, 15, -15, 45, -45, 75],
      complementary: [0, 180, 30, 210, -30, 150, 60, 240, -60, 120, 90, 270],
      triadic: [0, 120, 240, 30, 150, 270, -30, 90, 210, 60, 180, 300],
      tetradic: [0, 90, 180, 270, 45, 135, 225, 315, 30, 120, 210, 300],
      split: [0, 150, 210, 30, 180, -30, 120, 240, 60, 90, 270, 300]
    };
    var colors = [], i;
    if (scheme === "monochrome" || scheme === "shades" || scheme === "tints") {
      for (i = 0; i < count; i++) {
        var t = count === 1 ? 0.5 : i / (count - 1);
        var light = scheme === "shades" ? hsl.l * (1 - t * 0.75)
          : scheme === "tints" ? hsl.l + (96 - hsl.l) * t
          : 18 + t * 68;
        colors.push(hslToHex(hsl.h, hsl.s, light));
      }
    } else {
      var offsets = hues[scheme] || hues.analogous;
      for (i = 0; i < count; i++) {
        colors.push(hslToHex(hsl.h + offsets[i % offsets.length], hsl.s, hsl.l));
      }
    }
    return colors;
  }
  function gradientCss(opts) {
    opts = opts || {};
    var type = ["linear", "radial", "conic"].indexOf(opts.type) !== -1 ? opts.type : "linear";
    var stops = (opts.stops || []).filter(function (s) { return s && s.color; }).map(function (s) {
      var rgb = parseHex(s.color);
      return { hex: rgbToHex(rgb.r, rgb.g, rgb.b), pos: Math.round(clamp(s.pos, 0, 100, 0)) };
    }).sort(function (a, b) { return a.pos - b.pos; });
    if (stops.length < 2) throw new Error("A gradient needs at least two colours.");
    var stopText = stops.map(function (s) { return s.hex + " " + s.pos + "%"; }).join(", ");
    var value;
    if (type === "linear") value = "linear-gradient(" + Math.round(clamp(opts.angle, 0, 360, 90)) + "deg, " + stopText + ")";
    else if (type === "radial") value = "radial-gradient(circle, " + stopText + ")";
    else value = "conic-gradient(from " + Math.round(clamp(opts.angle, 0, 360, 0)) + "deg, " + stopText + ")";
    return { value: value, css: "background: " + value + ";" };
  }
  function boxShadowCss(opts) {
    opts = opts || {};
    var rgb = parseHex(opts.color || "#000000");
    var alpha = Math.round(clamp(opts.opacity, 0, 100, 25)) / 100;
    function px(n, lo, hi) { return Math.round(clamp(n, lo, hi, 0)) + "px"; }
    var value = (opts.inset ? "inset " : "") +
      px(opts.x, -200, 200) + " " + px(opts.y, -200, 200) + " " +
      px(opts.blur, 0, 300) + " " + px(opts.spread, -100, 100) +
      " rgba(" + rgb.r + ", " + rgb.g + ", " + rgb.b + ", " + alpha + ")";
    return { value: value, css: "box-shadow: " + value + ";" };
  }
  function borderRadiusCss(opts) {
    opts = opts || {};
    var unit = opts.unit === "%" ? "%" : "px";
    var max = unit === "%" ? 100 : 500;
    var v = ["tl", "tr", "br", "bl"].map(function (k) {
      return Math.round(clamp(opts[k], 0, max, 0)) + unit;
    });
    var value;
    if (v[0] === v[1] && v[1] === v[2] && v[2] === v[3]) value = v[0];
    else if (v[0] === v[2] && v[1] === v[3]) value = v[0] + " " + v[1];
    else if (v[1] === v[3]) value = v[0] + " " + v[1] + " " + v[2];
    else value = v.join(" ");
    return { value: value, css: "border-radius: " + value + ";" };
  }

  /* ---------- site generators ---------- */
  function validHttpUrl(url, label) {
    url = oneLine(url);
    if (!url) return "";
    var parsed;
    try { parsed = new URL(url); } catch (e) { throw new Error(label + " is not a valid URL. Include https:// at the start."); }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      throw new Error(label + " must start with https:// or http://.");
    }
    return parsed.href;
  }
  function metaTags(opts) {
    opts = opts || {};
    var title = oneLine(opts.title), desc = oneLine(opts.description);
    if (!title) throw new Error("Enter a page title first.");
    var url = validHttpUrl(opts.url, "Page URL");
    var image = validHttpUrl(opts.image, "Image URL");
    var site = oneLine(opts.siteName), author = oneLine(opts.author), keywords = oneLine(opts.keywords);
    var type = ["website", "article", "product"].indexOf(opts.type) !== -1 ? opts.type : "website";
    var card = opts.twitterCard === "summary" ? "summary" : "summary_large_image";
    var robots = ["index, follow", "noindex, follow", "index, nofollow", "noindex, nofollow"]
      .indexOf(opts.robots) !== -1 ? opts.robots : "index, follow";
    var warnings = [];
    if (title.length > 60) warnings.push("Title is " + title.length + " characters. Search results often cut titles near 60.");
    if (desc && (desc.length < 70 || desc.length > 160)) {
      warnings.push("Description is " + desc.length + " characters. Around 120 to 160 usually reads best in search results.");
    }
    if (!desc) warnings.push("No description. Search engines will pick their own snippet, which may not read well.");
    if (!url) warnings.push("No page URL, so canonical and og:url tags were left out.");
    if (!image) warnings.push("No image URL, so social previews will have no picture.");
    var lines = [];
    lines.push("<title>" + escHtml(title) + "</title>");
    if (desc) lines.push('<meta name="description" content="' + escHtml(desc) + '">');
    if (keywords) lines.push('<meta name="keywords" content="' + escHtml(keywords) + '">');
    if (author) lines.push('<meta name="author" content="' + escHtml(author) + '">');
    lines.push('<meta name="robots" content="' + robots + '">');
    if (url) lines.push('<link rel="canonical" href="' + escHtml(url) + '">');
    lines.push('<meta property="og:type" content="' + type + '">');
    if (site) lines.push('<meta property="og:site_name" content="' + escHtml(site) + '">');
    lines.push('<meta property="og:title" content="' + escHtml(title) + '">');
    if (desc) lines.push('<meta property="og:description" content="' + escHtml(desc) + '">');
    if (url) lines.push('<meta property="og:url" content="' + escHtml(url) + '">');
    if (image) lines.push('<meta property="og:image" content="' + escHtml(image) + '">');
    lines.push('<meta name="twitter:card" content="' + card + '">');
    lines.push('<meta name="twitter:title" content="' + escHtml(title) + '">');
    if (desc) lines.push('<meta name="twitter:description" content="' + escHtml(desc) + '">');
    if (image) lines.push('<meta name="twitter:image" content="' + escHtml(image) + '">');
    return { text: lines.join("\n"), warnings: warnings };
  }
  function robotsTxt(opts) {
    opts = opts || {};
    var agent = oneLine(opts.userAgent) || "*";
    if (!/^[A-Za-z0-9_.*-]+$/.test(agent)) throw new Error("User-agent should be * or a crawler name like Googlebot, with no spaces.");
    function paths(value, label) {
      return splitLines(value || "").map(function (p) { return p.trim(); })
        .filter(Boolean).map(function (p) {
          if (p[0] !== "/" && p[0] !== "*") throw new Error(label + " path \"" + p + "\" should start with / .");
          if (/[\r\n]/.test(p)) throw new Error(label + " paths must be one per line.");
          return p;
        });
    }
    var disallow = paths(opts.disallow, "Disallow");
    var allow = paths(opts.allow, "Allow");
    var lines = ["User-agent: " + agent];
    allow.forEach(function (p) { lines.push("Allow: " + p); });
    if (disallow.length) disallow.forEach(function (p) { lines.push("Disallow: " + p); });
    else lines.push("Disallow:");
    var delay = opts.crawlDelay === "" || opts.crawlDelay == null ? null
      : Math.floor(clamp(opts.crawlDelay, 0, 3600, 0));
    if (delay !== null && delay > 0) lines.push("Crawl-delay: " + delay);
    var sitemap = validHttpUrl(opts.sitemap, "Sitemap URL");
    if (sitemap) lines.push("", "Sitemap: " + sitemap);
    return { text: lines.join("\n") + "\n" };
  }
  function sitemapXml(urlText, opts) {
    opts = opts || {};
    var raw = splitLines(urlText).map(function (l) { return l.trim(); }).filter(Boolean);
    if (!raw.length) throw new Error("Paste at least one full page URL, one per line.");
    if (raw.length > MAX_URLS) throw new Error("Keep it under " + MAX_URLS.toLocaleString("en-IN") + " URLs per sitemap file here. Larger sites should split sitemaps.");
    var seen = Object.create(null), urls = [], duplicates = 0;
    raw.forEach(function (u) {
      var clean = validHttpUrl(u, "URL \"" + u.slice(0, 60) + "\"");
      if (seen[clean]) { duplicates++; return; }
      seen[clean] = true; urls.push(clean);
    });
    var lastmod = oneLine(opts.lastmod);
    if (lastmod && !/^\d{4}-\d{2}-\d{2}$/.test(lastmod)) throw new Error("Last modified should be a date like 2026-12-30, or left blank.");
    var freq = ["", "always", "hourly", "daily", "weekly", "monthly", "yearly", "never"]
      .indexOf(opts.changefreq) !== -1 ? opts.changefreq : "";
    var priority = opts.priority === "" || opts.priority == null ? null
      : Math.round(clamp(opts.priority, 0, 1, 0.8) * 10) / 10;
    var lines = ['<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'];
    urls.forEach(function (u) {
      lines.push("  <url>");
      lines.push("    <loc>" + escXml(u) + "</loc>");
      if (lastmod) lines.push("    <lastmod>" + lastmod + "</lastmod>");
      if (freq) lines.push("    <changefreq>" + freq + "</changefreq>");
      if (priority !== null) lines.push("    <priority>" + priority.toFixed(1) + "</priority>");
      lines.push("  </url>");
    });
    lines.push("</urlset>");
    return { text: lines.join("\n") + "\n", count: urls.length, duplicatesRemoved: duplicates };
  }

  /* ---------- CSV and JSON ---------- */
  function detectDelimiter(text) {
    var firstLine = String(text || "").split(/\r\n|\r|\n/)[0] || "";
    var candidates = [",", ";", "\t", "|"], best = ",", bestCount = -1;
    candidates.forEach(function (d) {
      var count = 0, inQuotes = false;
      for (var i = 0; i < firstLine.length; i++) {
        if (firstLine[i] === '"') inQuotes = !inQuotes;
        else if (firstLine[i] === d && !inQuotes) count++;
      }
      if (count > bestCount) { bestCount = count; best = d; }
    });
    return best;
  }
  function parseCsv(text, delimiter) {
    text = assertText(text, "CSV");
    delimiter = delimiter && delimiter !== "auto" ? delimiter : detectDelimiter(text);
    if (delimiter === "tab") delimiter = "\t";
    if ([",", ";", "\t", "|"].indexOf(delimiter) === -1) throw new Error("Choose a delimiter: comma, semicolon, tab or pipe.");
    var rows = [], row = [], cell = "", inQuotes = false, i = 0;
    function endCell() { row.push(cell); cell = ""; }
    function endRow() {
      endCell();
      rows.push(row); row = [];
      if (rows.length > MAX_ROWS) throw new Error("Too many rows. Keep it under " + MAX_ROWS.toLocaleString("en-IN") + " rows.");
      if (rows[rows.length - 1].length > MAX_COLS) throw new Error("Too many columns. Keep it under " + MAX_COLS + " columns.");
    }
    while (i < text.length) {
      var c = text[i];
      if (inQuotes) {
        if (c === '"') {
          if (text[i + 1] === '"') { cell += '"'; i += 2; continue; }
          inQuotes = false; i++; continue;
        }
        cell += c; i++; continue;
      }
      if (c === '"' && cell === "") { inQuotes = true; i++; continue; }
      if (c === delimiter) { endCell(); i++; continue; }
      if (c === "\r") { if (text[i + 1] === "\n") i++; endRow(); i++; continue; }
      if (c === "\n") { endRow(); i++; continue; }
      cell += c; i++;
    }
    if (inQuotes) throw new Error("A quoted field is never closed. Check for a missing double quote.");
    if (cell !== "" || row.length) endRow();
    return { rows: rows, delimiter: delimiter };
  }
  function stringifyCsv(rows, delimiter) {
    delimiter = delimiter === "tab" ? "\t" : (delimiter || ",");
    return rows.map(function (row) {
      return row.map(function (cell) {
        var s = cell == null ? "" : String(cell);
        return /["\r\n]/.test(s) || s.indexOf(delimiter) !== -1
          ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(delimiter);
    }).join("\n") + (rows.length ? "\n" : "");
  }
  function cleanCsv(text, opts) {
    opts = opts || {};
    var parsed = parseCsv(text, opts.delimiter || "auto");
    var rows = parsed.rows, rowsIn = rows.length;
    if (opts.trim !== false) rows = rows.map(function (r) { return r.map(function (c) { return c.trim(); }); });
    var emptyRemoved = 0;
    if (opts.removeEmptyRows !== false) {
      rows = rows.filter(function (r) {
        var empty = r.every(function (c) { return c === ""; });
        if (empty) emptyRemoved++;
        return !empty;
      });
    }
    var width = rows.reduce(function (m, r) { return Math.max(m, r.length); }, 0);
    var raggedFixed = 0;
    rows = rows.map(function (r) {
      if (r.length < width) { raggedFixed++; return r.concat(new Array(width - r.length).fill("")); }
      return r;
    });
    if (opts.removeEmptyColumns && width > 0) {
      var keep = [];
      for (var col = 0; col < width; col++) {
        if (rows.some(function (r) { return r[col] !== ""; })) keep.push(col);
      }
      if (keep.length && keep.length < width) {
        rows = rows.map(function (r) { return keep.map(function (c) { return r[c]; }); });
        width = keep.length;
      }
    }
    if (opts.normalizeHeaders && rows.length) {
      rows[0] = rows[0].map(function (h, idx) {
        var clean = h.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
        return clean || ("column_" + (idx + 1));
      });
    }
    var duplicatesRemoved = 0;
    if (opts.removeDuplicateRows) {
      var seen = Object.create(null), start = opts.hasHeader ? 1 : 0, kept = rows.slice(0, start);
      rows.slice(start).forEach(function (r) {
        var key = JSON.stringify(r);
        if (seen[key]) { duplicatesRemoved++; return; }
        seen[key] = true; kept.push(r);
      });
      rows = kept;
    }
    var outDelimiter = opts.outputDelimiter && opts.outputDelimiter !== "same"
      ? opts.outputDelimiter : parsed.delimiter;
    return { text: stringifyCsv(rows, outDelimiter), rows: rows, rowsIn: rowsIn,
      rowsOut: rows.length, columns: width, delimiter: parsed.delimiter,
      emptyRemoved: emptyRemoved, duplicatesRemoved: duplicatesRemoved, raggedFixed: raggedFixed };
  }
  function setKey(obj, key, value) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") {
      Object.defineProperty(obj, key, { value: value, enumerable: true, writable: true, configurable: true });
    } else obj[key] = value;
  }
  function csvToJson(text, opts) {
    opts = opts || {};
    var cleaned = cleanCsv(text, { delimiter: opts.delimiter || "auto", trim: opts.trim !== false,
      removeEmptyRows: true, hasHeader: true });
    var rows = cleaned.rows;
    if (!rows.length) throw new Error("No CSV rows found.");
    var data;
    if (opts.hasHeader === false) data = rows;
    else {
      var headers = rows[0].map(function (h, i) { return h.trim() || ("column_" + (i + 1)); });
      data = rows.slice(1).map(function (r) {
        var obj = {};
        headers.forEach(function (h, i) {
          var v = r[i] == null ? "" : r[i];
          if (opts.inferTypes) {
            if (/^-?\d+$/.test(v) && Math.abs(Number(v)) <= Number.MAX_SAFE_INTEGER) v = Number(v);
            else if (/^-?\d+\.\d+$/.test(v)) v = Number(v);
            else if (v === "true" || v === "false") v = v === "true";
            else if (v === "") v = null;
          }
          setKey(obj, h, v);
        });
        return obj;
      });
    }
    return { text: JSON.stringify(data, null, 2), count: data.length, delimiter: cleaned.delimiter };
  }
  function jsonToCsv(text, opts) {
    opts = opts || {};
    text = assertText(text, "JSON");
    var data;
    try { data = JSON.parse(text); } catch (e) { throw new Error("That JSON is not valid: " + e.message); }
    if (!Array.isArray(data)) throw new Error("JSON to CSV needs a JSON array, like [{\"name\":\"Asha\"},{\"name\":\"Ravi\"}].");
    if (data.length > MAX_ROWS) throw new Error("Too many records. Keep it under " + MAX_ROWS.toLocaleString("en-IN") + ".");
    if (!data.length) return { text: "", count: 0 };
    var rows;
    if (data.every(function (r) { return Array.isArray(r); })) {
      rows = data.map(function (r) {
        return r.map(function (v) { return v != null && typeof v === "object" ? JSON.stringify(v) : v; });
      });
    } else if (data.every(function (r) { return r != null && typeof r === "object" && !Array.isArray(r); })) {
      var keys = [];
      data.forEach(function (r) {
        Object.keys(r).forEach(function (k) { if (keys.indexOf(k) === -1) keys.push(k); });
      });
      if (keys.length > MAX_COLS) throw new Error("Too many fields. Keep it under " + MAX_COLS + " columns.");
      rows = [keys].concat(data.map(function (r) {
        return keys.map(function (k) {
          var v = r[k];
          return v != null && typeof v === "object" ? JSON.stringify(v) : (v == null ? "" : v);
        });
      }));
    } else {
      throw new Error("Use an array of objects or an array of arrays. Mixed or plain values have no clear columns.");
    }
    return { text: stringifyCsv(rows, opts.delimiter || ","), count: data.length };
  }

  /* ---------- XML to JSON ---------- */
  function decodeEntities(s) {
    return s.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, function (whole, body) {
      if (body[0] === "#") {
        var code = body[1] === "x" || body[1] === "X"
          ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
        if (!isFinite(code) || code < 0 || code > 0x10FFFF) throw new Error("Invalid character reference " + whole + ".");
        return String.fromCodePoint(code);
      }
      var map = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
      if (!Object.prototype.hasOwnProperty.call(map, body)) {
        throw new Error("Unknown entity &" + body + ";. Custom entities are not expanded here, for safety.");
      }
      return map[body];
    });
  }
  function xmlToJson(text, opts) {
    opts = opts || {};
    text = assertText(text, "XML");
    if (/<!DOCTYPE[^>]*\[/i.test(text) || /<!ENTITY/i.test(text)) {
      throw new Error("This XML declares custom entities. They are not expanded here, because entity expansion is a known attack. Remove the DOCTYPE entity declarations and try again.");
    }
    var attrPrefix = opts.attrPrefix == null ? "@" : String(opts.attrPrefix);
    var textKey = opts.textKey || "#text";
    var pos = 0, nodes = 0;
    function fail(msg) { throw new Error(msg + " (near character " + (pos + 1) + ")."); }
    function skipMisc() {
      for (;;) {
        while (pos < text.length && /\s/.test(text[pos])) pos++;
        if (text.startsWith("<?", pos)) {
          var endPi = text.indexOf("?>", pos);
          if (endPi === -1) fail("Unclosed processing instruction");
          pos = endPi + 2; continue;
        }
        if (text.startsWith("<!--", pos)) {
          var endComment = text.indexOf("-->", pos);
          if (endComment === -1) fail("Unclosed comment");
          pos = endComment + 3; continue;
        }
        if (text.slice(pos, pos + 9).toUpperCase() === "<!DOCTYPE") {
          var endDoc = text.indexOf(">", pos);
          if (endDoc === -1) fail("Unclosed DOCTYPE");
          pos = endDoc + 1; continue;
        }
        break;
      }
    }
    function parseElement(depth) {
      if (depth > 100) fail("XML is nested too deeply");
      if (++nodes > 50000) fail("XML has too many elements");
      if (text[pos] !== "<") fail("Expected an element");
      pos++;
      var nameMatch = /^[A-Za-z_][A-Za-z0-9_.:-]*/.exec(text.slice(pos));
      if (!nameMatch) fail("Invalid element name");
      var name = nameMatch[0];
      pos += name.length;
      var obj = {}, hasAttrs = false;
      for (;;) {
        while (pos < text.length && /\s/.test(text[pos])) pos++;
        if (text.startsWith("/>", pos)) {
          pos += 2;
          return { name: name, value: hasAttrs ? obj : null };
        }
        if (text[pos] === ">") { pos++; break; }
        var attrMatch = /^[A-Za-z_][A-Za-z0-9_.:-]*/.exec(text.slice(pos));
        if (!attrMatch) fail("Invalid attribute in <" + name + ">");
        var attrName = attrMatch[0];
        pos += attrName.length;
        while (/\s/.test(text[pos] || "")) pos++;
        if (text[pos] !== "=") fail("Attribute " + attrName + " needs a quoted value");
        pos++;
        while (/\s/.test(text[pos] || "")) pos++;
        var quote = text[pos];
        if (quote !== '"' && quote !== "'") fail("Attribute " + attrName + " needs a quoted value");
        var endQuote = text.indexOf(quote, pos + 1);
        if (endQuote === -1) fail("Unclosed attribute " + attrName);
        setKey(obj, attrPrefix + attrName, decodeEntities(text.slice(pos + 1, endQuote)));
        hasAttrs = true;
        pos = endQuote + 1;
      }
      var children = {}, textParts = [], hasChildren = false;
      for (;;) {
        if (pos >= text.length) fail("Unclosed element <" + name + ">");
        if (text.startsWith("</", pos)) {
          var closeMatch = /^<\/([A-Za-z_][A-Za-z0-9_.:-]*)\s*>/.exec(text.slice(pos));
          if (!closeMatch) fail("Invalid closing tag");
          if (closeMatch[1] !== name) fail("Closing tag </" + closeMatch[1] + "> does not match <" + name + ">");
          pos += closeMatch[0].length;
          break;
        }
        if (text.startsWith("<!--", pos) || text.startsWith("<?", pos)) { skipMisc(); continue; }
        if (text.startsWith("<![CDATA[", pos)) {
          var endCdata = text.indexOf("]]>", pos);
          if (endCdata === -1) fail("Unclosed CDATA section");
          textParts.push(text.slice(pos + 9, endCdata));
          pos = endCdata + 3; continue;
        }
        if (text[pos] === "<") {
          var child = parseElement(depth + 1);
          hasChildren = true;
          if (Object.prototype.hasOwnProperty.call(children, child.name)) {
            if (!Array.isArray(children[child.name])) children[child.name] = [children[child.name]];
            children[child.name].push(child.value);
          } else setKey(children, child.name, child.value);
          continue;
        }
        var nextTag = text.indexOf("<", pos);
        if (nextTag === -1) fail("Unclosed element <" + name + ">");
        textParts.push(decodeEntities(text.slice(pos, nextTag)));
        pos = nextTag;
      }
      var textValue = textParts.join("").trim();
      if (!hasChildren && !hasAttrs) return { name: name, value: textValue === "" ? null : textValue };
      Object.keys(children).forEach(function (k) { setKey(obj, k, children[k]); });
      if (textValue !== "") setKey(obj, textKey, textValue);
      return { name: name, value: obj };
    }
    skipMisc();
    if (pos >= text.length) throw new Error("Paste some XML first.");
    var root = parseElement(0);
    skipMisc();
    if (pos < text.length) fail("Extra content after the root element");
    var result = {};
    setKey(result, root.name, root.value);
    return { text: JSON.stringify(result, null, 2), data: result };
  }

  /* ---------- password strength (local estimate only) ---------- */
  var COMMON_PASSWORDS = ["password", "123456", "123456789", "12345678", "12345", "123123",
    "qwerty", "abc123", "football", "monkey", "letmein", "dragon", "master", "sunshine",
    "iloveyou", "princess", "welcome", "shadow", "superman", "michael", "ninja", "mustang",
    "password1", "admin", "login", "passw0rd", "starwars", "whatever", "freedom", "trustno1",
    "india", "cricket", "sachin", "mumbai", "delhi", "hyderabad", "chennai", "bangalore",
    "kumar", "sharma", "rahul", "priya", "ananya", "ganesh", "krishna", "computer", "internet"];
  function passwordStrength(password) {
    password = String(password == null ? "" : password);
    if (password.length > 256) throw new Error("That is longer than 256 characters. Shorten it for this check.");
    var feedback = [], warnings = [];
    if (!password) return { score: 0, label: "Empty", entropyBits: 0, feedback: ["Type a password to check it."], warnings: [] };
    var pool = 0;
    if (/[a-z]/.test(password)) pool += 26;
    if (/[A-Z]/.test(password)) pool += 26;
    if (/[0-9]/.test(password)) pool += 10;
    if (/[^A-Za-z0-9\s]/.test(password)) pool += 33;
    if (/\s/.test(password)) pool += 1;
    var entropy = pool ? password.length * Math.log2(pool) : 0;
    var lower = password.toLowerCase();
    var common = COMMON_PASSWORDS.some(function (w) { return lower.indexOf(w) !== -1; });
    if (common) { entropy *= 0.35; warnings.push("It contains a very common word or name that guessing lists try early."); }
    if (/(.)\1{2,}/.test(password)) { entropy *= 0.8; warnings.push("Repeated characters like aaa add little strength."); }
    if (/(012|123|234|345|456|567|678|789|abc|bcd|cde|qwe|wer|asd|zxc)/i.test(password)) {
      entropy *= 0.8; warnings.push("Sequences like 123, abc or qwe are guessed quickly.");
    }
    if (/(19|20)\d\d/.test(password)) { entropy *= 0.9; warnings.push("A year is easy to guess if it is a birth or joining year."); }
    if (/^[A-Z][a-z]+\d{1,4}[!@#$%^&*]?$/.test(password)) {
      entropy *= 0.7; warnings.push("Capital word plus digits plus one symbol is a pattern crackers try first.");
    }
    entropy = Math.round(entropy);
    if (password.length < 12) feedback.push("Use at least 12 characters. Longer beats complicated.");
    else if (password.length < 16) feedback.push("Good length. Sixteen or more characters is stronger still for important accounts.");
    else feedback.push("Length is doing most of the work here, which is what you want.");
    if (!/[A-Z]/.test(password) || !/[a-z]/.test(password)) feedback.push("Mixing upper and lower case helps a little.");
    if (!/[0-9]/.test(password)) feedback.push("Adding digits helps a little.");
    if (!/[^A-Za-z0-9]/.test(password)) feedback.push("A symbol or a space between words helps a little.");
    feedback.push("Use a different password on every site, and turn on two factor authentication where offered.");
    var score = entropy < 28 ? 0 : entropy < 45 ? 1 : entropy < 65 ? 2 : entropy < 90 ? 3 : 4;
    var labels = ["Very weak", "Weak", "Fair", "Strong", "Very strong"];
    var guesses = Math.pow(2, Math.max(entropy - 1, 0));
    var secondsOffline = guesses / 1e10;
    function crackTime(sec) {
      if (sec < 1) return "under a second";
      if (sec < 60) return Math.round(sec) + " seconds";
      if (sec < 3600) return Math.round(sec / 60) + " minutes";
      if (sec < 86400) return Math.round(sec / 3600) + " hours";
      if (sec < 31557600) return Math.round(sec / 86400) + " days";
      var years = sec / 31557600;
      if (years < 1000) return Math.round(years) + " years";
      if (years < 1e6) return Math.round(years / 1000) + " thousand years";
      if (years < 1e9) return Math.round(years / 1e6) + " million years";
      return "far longer than anyone would wait";
    }
    return { score: score, label: labels[score], entropyBits: entropy,
      length: password.length, crackTimeOffline: crackTime(secondsOffline),
      feedback: feedback, warnings: warnings };
  }

  /* ---------- checksum and AES helpers ---------- */
  function bytesToHex(buffer) {
    var bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    return Array.prototype.map.call(bytes, function (b) {
      return b.toString(16).padStart(2, "0");
    }).join("");
  }
  function bytesToBase64(bytes) {
    var bin = "";
    for (var i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    if (typeof btoa !== "undefined") return btoa(bin);
    return Buffer.from(bytes).toString("base64");
  }
  function base64ToBytes(b64) {
    var clean = String(b64 || "").replace(/\s+/g, "");
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean) || clean.length % 4 === 1) {
      throw new Error("That encrypted text is damaged. Copy the whole block exactly as it was produced.");
    }
    if (typeof atob !== "undefined") {
      var bin = atob(clean), bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return bytes;
    }
    return new Uint8Array(Buffer.from(clean, "base64"));
  }
  function subtle() {
    var c = typeof crypto !== "undefined" ? crypto : null;
    if (!c || !c.subtle) {
      throw new Error("This browser does not offer WebCrypto here. Open the page over https in a current browser.");
    }
    return c;
  }
  function digestHex(buffer, algorithm) {
    var allowed = ["SHA-256", "SHA-384", "SHA-512"];
    if (allowed.indexOf(algorithm) === -1) algorithm = "SHA-256";
    return subtle().subtle.digest(algorithm, buffer).then(bytesToHex);
  }
  function deriveAesKey(password, salt, iterations) {
    var enc = new TextEncoder();
    return subtle().subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveKey"])
      .then(function (material) {
        return subtle().subtle.deriveKey(
          { name: "PBKDF2", salt: salt, iterations: iterations, hash: "SHA-256" },
          material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
      });
  }
  function aesEncrypt(text, password) {
    text = assertText(text, "Text");
    if (!text) return Promise.reject(new Error("Enter the text to encrypt first."));
    if (!password) return Promise.reject(new Error("Enter a password. Without it the text cannot be recovered later."));
    var c = subtle();
    var salt = c.getRandomValues(new Uint8Array(16));
    var iv = c.getRandomValues(new Uint8Array(12));
    return deriveAesKey(password, salt, AES_ITERATIONS).then(function (key) {
      return c.subtle.encrypt({ name: "AES-GCM", iv: iv }, key, new TextEncoder().encode(text));
    }).then(function (cipher) {
      return JSON.stringify({
        notedesk: "aes-gcm-1", kdf: "PBKDF2-SHA-256", iterations: AES_ITERATIONS,
        salt: bytesToBase64(salt), iv: bytesToBase64(iv),
        data: bytesToBase64(new Uint8Array(cipher))
      }, null, 2);
    });
  }
  function aesDecrypt(envelopeText, password) {
    if (!password) return Promise.reject(new Error("Enter the password that was used to encrypt this text."));
    var env;
    try { env = JSON.parse(String(envelopeText || "").trim()); }
    catch (e) { return Promise.reject(new Error("Paste the whole encrypted block, including the braces. It is a small JSON block, not just the scrambled text.")); }
    if (!env || env.notedesk !== "aes-gcm-1" || !env.salt || !env.iv || !env.data) {
      return Promise.reject(new Error("That block was not produced by this tool, or part of it is missing."));
    }
    var iterations = Number(env.iterations);
    if (!Number.isInteger(iterations) || iterations < 100000 || iterations > 2000000) {
      return Promise.reject(new Error("That block claims an unsafe number of password rounds, so it was not opened."));
    }
    var salt, iv, data;
    try { salt = base64ToBytes(env.salt); iv = base64ToBytes(env.iv); data = base64ToBytes(env.data); }
    catch (e) { return Promise.reject(e); }
    if (salt.length !== 16 || iv.length !== 12 || data.length < 17) {
      return Promise.reject(new Error("That encrypted block is damaged or incomplete."));
    }
    if (data.length > MAX_TEXT + 1024) return Promise.reject(new Error("That encrypted block is too large for this tool."));
    return deriveAesKey(password, salt, iterations).then(function (key) {
      return subtle().subtle.decrypt({ name: "AES-GCM", iv: iv }, key, data);
    }).then(function (plain) {
      return new TextDecoder().decode(plain);
    }).catch(function (e) {
      if (e && /damaged|unsafe|password/i.test(e.message || "")) throw e;
      throw new Error("Could not decrypt. The password is wrong, or the encrypted block was changed or copied incompletely. There is no recovery option.");
    });
  }

  var api = {
    MAX_TEXT: MAX_TEXT, MAX_LINES: MAX_LINES, MAX_FILE_BYTES: MAX_FILE_BYTES,
    AES_ITERATIONS: AES_ITERATIONS,
    dedupeLines: dedupeLines, sortLines: sortLines, findReplace: findReplace,
    slugify: slugify, loremIpsum: loremIpsum, codeTool: codeTool,
    minifyCss: minifyCss, formatCss: formatCss, minifyJs: minifyJs, formatJs: formatJs,
    minifyHtml: minifyHtml, formatHtml: formatHtml,
    parseHex: parseHex, hslToHex: hslToHex, colorPalette: colorPalette,
    gradientCss: gradientCss, boxShadowCss: boxShadowCss, borderRadiusCss: borderRadiusCss,
    metaTags: metaTags, robotsTxt: robotsTxt, sitemapXml: sitemapXml,
    parseCsv: parseCsv, stringifyCsv: stringifyCsv, cleanCsv: cleanCsv,
    csvToJson: csvToJson, jsonToCsv: jsonToCsv, xmlToJson: xmlToJson,
    passwordStrength: passwordStrength, bytesToHex: bytesToHex,
    bytesToBase64: bytesToBase64, base64ToBytes: base64ToBytes,
    digestHex: digestHex, aesEncrypt: aesEncrypt, aesDecrypt: aesDecrypt
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof window !== "undefined") window.NoteDeskV32 = api;
  if (typeof document === "undefined") return;

  /* ---------- browser wiring ---------- */
  function $(id) { return document.getElementById(id); }
  function val(id) { var el = $(id); return el ? el.value : ""; }
  function checked(id) { var el = $(id); return !!(el && el.checked); }
  function setMsg(id, text, ok) {
    var el = $(id);
    if (!el) return;
    el.textContent = text || "";
    el.className = ok === true ? "form-success" : ok === false ? "form-error" : "muted";
  }
  function setOut(id, text) { var el = $(id); if (el) el.value = text; }
  function runSafe(msgId, fn) {
    try { fn(); } catch (e) { setMsg(msgId, e.message || String(e), false); }
  }
  function bind(ids, event, fn) {
    ids.forEach(function (id) {
      var el = $(id);
      if (el) el.addEventListener(event, fn);
    });
  }
  function downloadText(filename, text, type) {
    var blob = new Blob([text], { type: type || "text/plain;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }
  document.querySelectorAll("[data-v32-copy]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var el = $(btn.getAttribute("data-v32-copy"));
      if (!el) return;
      var text = el.value !== undefined ? el.value : el.textContent;
      var done = function () {
        var old = btn.textContent;
        btn.textContent = "Copied";
        setTimeout(function () { btn.textContent = old; }, 1600);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, function () { el.select(); document.execCommand("copy"); done(); });
      } else { el.focus(); el.select(); document.execCommand("copy"); done(); }
    });
  });
  document.querySelectorAll("[data-v32-download]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var el = $(btn.getAttribute("data-v32-download"));
      if (!el || !el.value) return;
      downloadText(btn.getAttribute("data-v32-filename") || "notedesk-result.txt", el.value,
        btn.getAttribute("data-v32-type") || "text/plain;charset=utf-8");
    });
  });
  document.querySelectorAll("[data-v32-file]").forEach(function (input) {
    input.addEventListener("change", function () {
      var file = input.files && input.files[0];
      var msgId = input.getAttribute("data-v32-file-msg");
      if (!file) return;
      if (/\.(xlsx|xls|xlsm|xlsb|ods)$/i.test(file.name)) {
        setMsg(msgId, "That is an Excel workbook file. This build converts CSV and JSON only, so export the sheet as CSV in Excel first, then load that CSV here. Renaming the file will not work.", false);
        input.value = "";
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        setMsg(msgId, "That file is over 5 MB. Split it or paste a smaller part.", false);
        input.value = "";
        return;
      }
      file.text().then(function (text) {
        var target = $(input.getAttribute("data-v32-file"));
        if (target) {
          target.value = text;
          target.dispatchEvent(new Event("input", { bubbles: true }));
        }
        setMsg(msgId, "Loaded " + file.name + " locally. Nothing was uploaded.", true);
      }).catch(function () { setMsg(msgId, "That file could not be read as text.", false); });
    });
  });
  function syncPair(rangeId, numId, onChange) {
    var range = $(rangeId), num = $(numId);
    if (!range || !num) return;
    range.addEventListener("input", function () { num.value = range.value; onChange(); });
    num.addEventListener("input", function () { range.value = num.value; onChange(); });
  }
  function syncColor(colorId, hexId, onChange) {
    var color = $(colorId), hex = $(hexId);
    if (!color || !hex) return;
    color.addEventListener("input", function () { hex.value = color.value; onChange(); });
    hex.addEventListener("input", function () {
      if (/^#[0-9a-fA-F]{6}$/.test(hex.value.trim())) color.value = hex.value.trim();
      onChange();
    });
  }

  var main = document.querySelector("main[data-tool]");
  var kind = main ? main.getAttribute("data-tool") : "";

  if (kind === "v32-dedupe") {
    var runDedupe = function () {
      runSafe("ddMsg", function () {
        var r = dedupeLines(val("ddInput"), { trim: checked("ddTrim"),
          ignoreCase: checked("ddIgnoreCase"), removeEmpty: checked("ddRemoveEmpty"),
          keepLast: checked("ddKeepLast") });
        setOut("ddOutput", r.text);
        setMsg("ddMsg", r.linesIn + " lines in, " + r.linesOut + " lines out. Removed " +
          r.duplicatesRemoved + " duplicate" + (r.duplicatesRemoved === 1 ? "" : "s") +
          (r.emptyRemoved ? " and " + r.emptyRemoved + " empty line(s)" : "") + ".", true);
      });
    };
    bind(["ddInput", "ddTrim", "ddIgnoreCase", "ddRemoveEmpty", "ddKeepLast"], "input", runDedupe);
    bind(["ddRun"], "click", runDedupe);
    runDedupe();
  }

  if (kind === "v32-sort") {
    var runSort = function () {
      runSafe("sortMsg", function () {
        var r = sortLines(val("sortInput"), { direction: val("sortDirection"),
          numeric: checked("sortNumeric"), ignoreCase: checked("sortIgnoreCase"),
          trim: checked("sortTrim"), removeEmpty: checked("sortRemoveEmpty") });
        setOut("sortOutput", r.text);
        setMsg("sortMsg", "Sorted " + r.linesOut + " lines.", true);
      });
    };
    bind(["sortInput", "sortDirection", "sortNumeric", "sortIgnoreCase", "sortTrim", "sortRemoveEmpty"], "input", runSort);
    bind(["sortRun"], "click", runSort);
    runSort();
  }

  if (kind === "v32-findreplace") {
    var runFr = function () {
      runSafe("frMsg", function () {
        var flags = (checked("frFlagG") ? "g" : "") + (checked("frFlagI") ? "i" : "") +
          (checked("frFlagM") ? "m" : "") + (checked("frFlagS") ? "s" : "") +
          (checked("frFlagU") ? "u" : "");
        var r = findReplace(val("frInput"), val("frFind"), val("frReplace"),
          { flags: flags, literal: checked("frLiteral") });
        setOut("frOutput", r.text);
        setMsg("frMsg", r.count === 0 ? "No matches found."
          : "Found " + r.count + " match" + (r.count === 1 ? "" : "es") +
            ", replaced " + r.replaced + ".", r.count > 0);
      });
    };
    bind(["frInput", "frFind", "frReplace", "frLiteral", "frFlagG", "frFlagI", "frFlagM", "frFlagS", "frFlagU"], "input", runFr);
    bind(["frRun"], "click", runFr);
    runFr();
  }

  if (kind === "v32-slug") {
    var runSlug = function () {
      runSafe("slugMsg", function () {
        setOut("slugOutput", slugify(val("slugInput"),
          { separator: val("slugSeparator"), maxLength: val("slugMax") }));
        setMsg("slugMsg", "One slug per line. Check names with accents before using them in live URLs.", true);
      });
    };
    bind(["slugInput", "slugSeparator", "slugMax"], "input", runSlug);
    bind(["slugRun"], "click", runSlug);
    runSlug();
  }

  if (kind === "v32-lorem") {
    var runLorem = function () {
      runSafe("loremMsg", function () {
        var text = loremIpsum(val("loremCount"), val("loremUnit"),
          { startWithLorem: checked("loremStart") });
        setOut("loremOutput", text);
        setMsg("loremMsg", "Generated " + text.split(/\s+/).filter(Boolean).length + " words of placeholder text.", true);
      });
    };
    bind(["loremCount", "loremUnit", "loremStart"], "input", runLorem);
    bind(["loremRun"], "click", runLorem);
    runLorem();
  }

  if (kind === "v32-code") {
    var samples = {
      css: "/* Header styles */\n.site-header {\n  color: #ffffff;\n  background: #062a2a;\n  padding: 16px 24px;\n}\n.site-header a { color: #7de3d0; text-decoration: none; }",
      html: "<!DOCTYPE html>\n<html lang=\"en\">\n  <head>\n    <title>Example</title>\n  </head>\n  <body>\n    <!-- main heading -->\n    <h1>Hello</h1>\n    <p>Some text.</p>\n  </body>\n</html>",
      js: "// Greet the visitor\nfunction greet(name) {\n  const message = \"Hello, \" + name;\n  console.log(message);\n  return message;\n}\n\ngreet(\"NoteDesk\");"
    };
    var lastSample = samples.css;
    var runCode = function () {
      runSafe("codeMsg", function () {
        var r = codeTool(val("codeInput"), val("codeLang"), val("codeMode"));
        setOut("codeOutput", r.text);
        setMsg("codeMsg", val("codeMode") === "format"
          ? "Formatted. " + r.bytesIn + " characters in, " + r.bytesOut + " out."
          : "Minified. " + r.bytesIn + " characters in, " + r.bytesOut + " out (" +
            r.savedPercent + "% smaller). Test the result before using it live.", true);
      });
    };
    $("codeLang").addEventListener("change", function () {
      if (val("codeInput") === lastSample || !val("codeInput").trim()) {
        $("codeInput").value = samples[val("codeLang")];
        lastSample = samples[val("codeLang")];
      }
      runCode();
    });
    bind(["codeInput", "codeMode"], "input", runCode);
    bind(["codeRun"], "click", runCode);
    runCode();
  }

  if (kind === "v32-palette") {
    var runPalette = function () {
      runSafe("palMsg", function () {
        var colors = colorPalette(val("palBaseHex") || val("palBase"), val("palScheme"), val("palCount"));
        if ($("palCountVal")) $("palCountVal").textContent = String(colors.length);
        var wrap = $("palSwatches");
        wrap.textContent = "";
        colors.forEach(function (hex, i) {
          var btn = document.createElement("button");
          btn.type = "button";
          btn.className = "btn btn-ghost-dark";
          btn.style.backgroundColor = hex;
          btn.style.color = "#ffffff";
          btn.style.textShadow = "0 1px 3px rgba(0,0,0,.8)";
          btn.style.minHeight = "72px";
          btn.textContent = hex;
          btn.setAttribute("aria-label", "Copy colour " + hex);
          btn.addEventListener("click", function () {
            if (navigator.clipboard) navigator.clipboard.writeText(hex);
            setMsg("palMsg", "Copied " + hex + ".", true);
          });
          wrap.appendChild(btn);
          void i;
        });
        setOut("palOutput", colors.join("\n") + "\n\n:root {\n" + colors.map(function (hex, i) {
          return "  --color-" + (i + 1) + ": " + hex + ";";
        }).join("\n") + "\n}");
        setMsg("palMsg", colors.length + " colours. Click a swatch to copy its hex value. Check text contrast before using any pair.", true);
      });
    };
    syncColor("palBase", "palBaseHex", runPalette);
    bind(["palScheme", "palCount"], "input", runPalette);
    runPalette();
  }

  if (kind === "v32-gradient") {
    var runGradient = function () {
      runSafe("gradMsg", function () {
        var stops = [
          { color: val("gradColor1"), pos: val("gradPos1") },
          { color: val("gradColor2"), pos: val("gradPos2") }
        ];
        if (checked("gradUseThird")) stops.push({ color: val("gradColor3"), pos: val("gradPos3") });
        var r = gradientCss({ type: val("gradType"), angle: val("gradAngleNum"), stops: stops });
        $("gradPreview").style.background = r.value;
        setOut("gradOutput", ".gradient {\n  " + r.css + "\n}");
        setMsg("gradMsg", "Preview updated. Put a solid fallback colour before the gradient in real CSS.", true);
      });
    };
    syncPair("gradAngle", "gradAngleNum", runGradient);
    bind(["gradType", "gradColor1", "gradPos1", "gradColor2", "gradPos2",
      "gradColor3", "gradPos3", "gradUseThird"], "input", runGradient);
    runGradient();
  }

  if (kind === "v32-shadow") {
    var runShadow = function () {
      runSafe("shMsg", function () {
        var r = boxShadowCss({ x: val("shXNum"), y: val("shYNum"), blur: val("shBlurNum"),
          spread: val("shSpreadNum"), color: val("shColorHex") || val("shColor"),
          opacity: val("shOpacityNum"), inset: checked("shInset") });
        $("shPreview").style.boxShadow = r.value;
        setOut("shOutput", ".card {\n  " + r.css + "\n}");
        setMsg("shMsg", "Preview updated.", true);
      });
    };
    syncPair("shX", "shXNum", runShadow);
    syncPair("shY", "shYNum", runShadow);
    syncPair("shBlur", "shBlurNum", runShadow);
    syncPair("shSpread", "shSpreadNum", runShadow);
    syncPair("shOpacity", "shOpacityNum", runShadow);
    syncColor("shColor", "shColorHex", runShadow);
    bind(["shInset"], "input", runShadow);
    runShadow();
  }

  if (kind === "v32-radius") {
    var corners = [["brTl", "brTlNum"], ["brTr", "brTrNum"], ["brBr", "brBrNum"], ["brBl", "brBlNum"]];
    var runRadius = function (source) {
      runSafe("brMsg", function () {
        if (checked("brLink") && source) {
          var v = $(source).value;
          corners.forEach(function (pair) { $(pair[0]).value = v; $(pair[1]).value = v; });
        }
        var r = borderRadiusCss({ tl: val("brTlNum"), tr: val("brTrNum"),
          br: val("brBrNum"), bl: val("brBlNum"), unit: val("brUnit") });
        $("brPreview").style.borderRadius = r.value;
        setOut("brOutput", ".box {\n  " + r.css + "\n}");
        setMsg("brMsg", "Preview updated. Corner order is top-left, top-right, bottom-right, bottom-left.", true);
      });
    };
    corners.forEach(function (pair) {
      $(pair[0]).addEventListener("input", function () { $(pair[1]).value = $(pair[0]).value; runRadius(pair[0]); });
      $(pair[1]).addEventListener("input", function () { $(pair[0]).value = $(pair[1]).value; runRadius(pair[1]); });
    });
    bind(["brUnit", "brLink"], "input", function () { runRadius(null); });
    runRadius(null);
  }

  if (kind === "v32-meta") {
    var runMeta = function () {
      if ($("metaDescCount")) {
        $("metaDescCount").textContent = val("metaDesc").trim().length + " characters";
      }
      runSafe("metaMsg", function () {
        var r = metaTags({ title: val("metaTitle"), description: val("metaDesc"),
          url: val("metaUrl"), image: val("metaImage"), siteName: val("metaSite"),
          author: val("metaAuthor"), keywords: val("metaKeywords"), type: val("metaType"),
          twitterCard: val("metaCard"), robots: val("metaRobots") });
        setOut("metaOutput", r.text);
        setMsg("metaMsg", r.warnings.length ? r.warnings.join(" ") : "Tags ready to paste into the page head.",
          r.warnings.length ? null : true);
      });
    };
    bind(["metaTitle", "metaDesc", "metaUrl", "metaImage", "metaSite", "metaAuthor",
      "metaKeywords", "metaType", "metaCard", "metaRobots"], "input", runMeta);
    bind(["metaRun"], "click", runMeta);
    runMeta();
  }

  if (kind === "v32-robots") {
    var runRobots = function () {
      runSafe("robMsg", function () {
        var r = robotsTxt({ userAgent: val("robAgent"), disallow: val("robDisallow"),
          allow: val("robAllow"), sitemap: val("robSitemap"), crawlDelay: val("robDelay") });
        setOut("robOutput", r.text);
        setMsg("robMsg", "Save this as robots.txt at the root of the domain. It is a request to crawlers, not a security control.", true);
      });
    };
    bind(["robAgent", "robDisallow", "robAllow", "robSitemap", "robDelay"], "input", runRobots);
    bind(["robRun"], "click", runRobots);
    runRobots();
  }

  if (kind === "v32-sitemap") {
    var runSitemap = function () {
      runSafe("smMsg", function () {
        var r = sitemapXml(val("smUrls"), { lastmod: val("smLastmod"),
          changefreq: val("smFreq"), priority: val("smPriority") });
        setOut("smOutput", r.text);
        setMsg("smMsg", r.count + " URLs in the sitemap" +
          (r.duplicatesRemoved ? ", " + r.duplicatesRemoved + " duplicate(s) removed" : "") +
          ". Save as sitemap.xml and submit it in Search Console.", true);
      });
    };
    bind(["smUrls", "smLastmod", "smFreq", "smPriority"], "input", runSitemap);
    bind(["smRun"], "click", runSitemap);
    runSitemap();
  }

  if (kind === "v32-csvcleaner") {
    var runCsvClean = function () {
      runSafe("csvcMsg", function () {
        var r = cleanCsv(val("csvcInput"), { delimiter: val("csvcDelimiter"),
          outputDelimiter: val("csvcOutputDelimiter"), trim: checked("csvcTrim"),
          removeEmptyRows: checked("csvcEmptyRows"), removeEmptyColumns: checked("csvcEmptyCols"),
          removeDuplicateRows: checked("csvcDedupe"), hasHeader: checked("csvcHeader"),
          normalizeHeaders: checked("csvcNormalize") });
        setOut("csvcOutput", r.text);
        var delimName = { ",": "comma", ";": "semicolon", "\t": "tab", "|": "pipe" }[r.delimiter];
        setMsg("csvcMsg", r.rowsIn + " rows in, " + r.rowsOut + " rows and " + r.columns +
          " columns out. Detected delimiter: " + delimName + ". Removed " + r.emptyRemoved +
          " empty row(s) and " + r.duplicatesRemoved + " duplicate row(s)" +
          (r.raggedFixed ? ", padded " + r.raggedFixed + " short row(s)" : "") + ".", true);
      });
    };
    bind(["csvcInput", "csvcDelimiter", "csvcOutputDelimiter", "csvcTrim", "csvcEmptyRows",
      "csvcEmptyCols", "csvcDedupe", "csvcHeader", "csvcNormalize"], "input", runCsvClean);
    bind(["csvcRun"], "click", runCsvClean);
    runCsvClean();
  }

  if (kind === "v32-excel") {
    var runExcel = function () {
      runSafe("xlMsg", function () {
        var mode = val("xlMode"), r;
        if (mode === "csv-json") {
          r = csvToJson(val("xlInput"), { hasHeader: checked("xlHeader"), inferTypes: checked("xlInfer") });
          setOut("xlOutput", r.text);
          setMsg("xlMsg", "Converted " + r.count + " CSV row(s) to JSON. Delimiter detected: " +
            ({ ",": "comma", ";": "semicolon", "\t": "tab", "|": "pipe" }[r.delimiter]) + ".", true);
        } else if (mode === "json-csv") {
          r = jsonToCsv(val("xlInput"), {});
          setOut("xlOutput", r.text);
          setMsg("xlMsg", "Converted " + r.count + " JSON record(s) to CSV. Open it in Excel or Sheets, then save as .xlsx there if you need a workbook.", true);
        } else {
          r = cleanCsv(val("xlInput"), { delimiter: "auto", outputDelimiter: ",",
            trim: true, removeEmptyRows: true, hasHeader: checked("xlHeader") });
          setOut("xlOutput", r.text);
          setMsg("xlMsg", "Normalised to comma CSV: " + r.rowsOut + " rows, " + r.columns + " columns.", true);
        }
      });
    };
    $("xlMode").addEventListener("change", function () {
      var samples = {
        "csv-json": "name,city,visits\nAsha,Hyderabad,12\nRavi,Kochi,7",
        "json-csv": "[{\"name\":\"Asha\",\"city\":\"Hyderabad\",\"visits\":12},{\"name\":\"Ravi\",\"city\":\"Kochi\",\"visits\":7}]",
        "csv-csv": "name;city;visits\nAsha;Hyderabad;12\nRavi;Kochi;7"
      };
      var current = val("xlInput").trim();
      var known = Object.keys(samples).some(function (k) { return samples[k] === current; });
      if (known || !current) $("xlInput").value = samples[val("xlMode")];
      runExcel();
    });
    bind(["xlInput", "xlHeader", "xlInfer"], "input", runExcel);
    bind(["xlRun"], "click", runExcel);
    $("xlDownload").addEventListener("click", function () {
      if (!val("xlOutput")) return;
      var isJson = val("xlMode") === "csv-json";
      downloadText(isJson ? "converted.json" : "converted.csv", val("xlOutput"),
        isJson ? "application/json;charset=utf-8" : "text/csv;charset=utf-8");
    });
    runExcel();
  }

  if (kind === "v32-xmljson") {
    var runXml = function () {
      runSafe("xmlMsg", function () {
        var r = xmlToJson(val("xmlInput"), { attrPrefix: val("xmlAttr"), textKey: val("xmlTextKey") || "#text" });
        setOut("xmlOutput", r.text);
        setMsg("xmlMsg", "Converted. Repeated elements became arrays, attributes keep their prefix.", true);
      });
    };
    bind(["xmlInput", "xmlAttr", "xmlTextKey"], "input", runXml);
    bind(["xmlRun"], "click", runXml);
    runXml();
  }

  if (kind === "v32-checksum") {
    $("sumRun").addEventListener("click", function () {
      var files = Array.prototype.slice.call($("sumFile").files || []);
      if (!files.length) { setMsg("sumMsg", "Choose at least one file first.", false); return; }
      if (files.length > 20) { setMsg("sumMsg", "Choose at most 20 files at a time.", false); return; }
      var total = files.reduce(function (s, f) { return s + f.size; }, 0);
      if (total > MAX_FILE_BYTES) {
        setMsg("sumMsg", "Those files total over 64 MB. Hash them in smaller batches, or use a command line tool for very large files.", false);
        return;
      }
      var algo = val("sumAlgo");
      setMsg("sumMsg", "Hashing locally with " + algo + "...", null);
      $("sumRun").disabled = true;
      Promise.all(files.map(function (file) {
        return file.arrayBuffer().then(function (buf) {
          return digestHex(buf, algo).then(function (hex) {
            return { name: file.name, size: file.size, hex: hex };
          });
        });
      })).then(function (results) {
        setOut("sumOutput", results.map(function (r) {
          return r.hex + "  " + r.name + " (" + r.size.toLocaleString("en-IN") + " bytes, " + algo + ")";
        }).join("\n"));
        var expected = val("sumExpected").trim().toLowerCase().replace(/\s+/g, "");
        if (expected) {
          if (results.length !== 1) {
            setMsg("sumMsg", "Hashes ready. Expected-hash comparison works with one file at a time.", null);
          } else if (expected === results[0].hex) {
            setMsg("sumMsg", "Match. The file hash equals the expected hash.", true);
          } else {
            setMsg("sumMsg", "No match. The file hash differs from the expected hash. The file may be corrupted, changed, or the wrong download.", false);
          }
        } else {
          setMsg("sumMsg", "Done. " + results.length + " file(s) hashed locally. Nothing was uploaded.", true);
        }
      }).catch(function (e) {
        setMsg("sumMsg", e.message || "Hashing failed in this browser.", false);
      }).then(function () { $("sumRun").disabled = false; });
    });
  }

  if (kind === "v32-aes") {
    bind(["aesShow"], "input", function () {
      $("aesPassword").type = checked("aesShow") ? "text" : "password";
      if ($("aesConfirm")) $("aesConfirm").type = checked("aesShow") ? "text" : "password";
    });
    $("aesEncryptBtn").addEventListener("click", function () {
      if (val("aesConfirm") && val("aesConfirm") !== val("aesPassword")) {
        setMsg("aesMsg", "The two passwords do not match. Fix that before encrypting, or you may lock yourself out.", false);
        return;
      }
      if (val("aesPassword").length < 12) {
        setMsg("aesMsg", "Use a password of at least 12 characters, ideally a passphrase you store in a password manager. If you lose it, the text is gone for good.", false);
        return;
      }
      $("aesEncryptBtn").disabled = true;
      setMsg("aesMsg", "Encrypting locally. The password stretching step takes a moment on purpose...", null);
      aesEncrypt(val("aesInput"), val("aesPassword")).then(function (out) {
        setOut("aesOutput", out);
        setMsg("aesMsg", "Encrypted. Save the whole block and store the password separately, ideally in a password manager. Anyone with both can read the text.", true);
      }).catch(function (e) {
        setMsg("aesMsg", e.message || "Encryption failed.", false);
      }).then(function () { $("aesEncryptBtn").disabled = false; });
    });
    $("aesDecryptBtn").addEventListener("click", function () {
      $("aesDecryptBtn").disabled = true;
      setMsg("aesMsg", "Decrypting locally...", null);
      aesDecrypt(val("aesInput"), val("aesPassword")).then(function (out) {
        setOut("aesOutput", out);
        setMsg("aesMsg", "Decrypted. Clear this page when you are done if anyone else uses this device.", true);
      }).catch(function (e) {
        setOut("aesOutput", "");
        setMsg("aesMsg", e.message || "Decryption failed.", false);
      }).then(function () { $("aesDecryptBtn").disabled = false; });
    });
    $("aesClear").addEventListener("click", function () {
      ["aesInput", "aesOutput", "aesPassword", "aesConfirm"].forEach(function (id) {
        if ($(id)) $(id).value = "";
      });
      setMsg("aesMsg", "Cleared from this page. Copies you saved elsewhere are not affected.", true);
    });
  }

  if (kind === "v32-pwstrength") {
    bind(["pw2Show"], "input", function () {
      $("pw2Input").type = checked("pw2Show") ? "text" : "password";
    });
    var runPw = function () {
      runSafe("pw2Msg", function () {
        var r = passwordStrength(val("pw2Input"));
        var bar = $("pw2Bar");
        if (bar) {
          bar.style.width = (r.score * 25) + "%";
          bar.style.backgroundColor = ["#c0392b", "#e67e22", "#d4ac0d", "#229954", "#117a65"][r.score];
        }
        setMsg("pw2Msg", val("pw2Input")
          ? r.label + ". About " + r.entropyBits + " bits of estimated entropy, " + r.length +
            " characters. Rough offline cracking time at ten billion guesses a second: " +
            r.crackTimeOffline + ". This is an estimate, not a guarantee."
          : "Type a password to check it. It is scored in this tab only and is not sent anywhere.",
          val("pw2Input") ? r.score >= 3 : null);
        var list = $("pw2Feedback");
        list.textContent = "";
        r.warnings.concat(r.feedback).forEach(function (item) {
          var li = document.createElement("li");
          li.textContent = item;
          list.appendChild(li);
        });
        setOut("pw2Output", val("pw2Input")
          ? "Strength: " + r.label + " (" + r.score + " of 4)\nEstimated entropy: " + r.entropyBits +
            " bits\nLength: " + r.length + " characters\nRough offline crack time: " + r.crackTimeOffline
          : "");
      });
    };
    bind(["pw2Input"], "input", runPw);
    runPw();
  }
})();
