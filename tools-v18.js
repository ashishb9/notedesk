/* NoteDesk Version 18 tools. Original code, all client side.
   Pure helpers are exported for tests. Nothing here sends data anywhere.
   Camera and microphone access only starts after an explicit button click. */
(function () {
  "use strict";

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /* ---------- Email header analyzer ---------- */
  function unfoldHeaders(raw) {
    var lines = String(raw || "").replace(/\r\n?/g, "\n").split("\n");
    var out = [];
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (!line.trim()) break; /* headers end at the first blank line */
      if (/^[ \t]/.test(line) && out.length) out[out.length - 1] += " " + line.trim();
      else out.push(line);
    }
    return out;
  }
  function headerAddress(value) {
    var text = String(value || "").trim();
    var m = text.match(/<([^<>]+)>/);
    var email = (m ? m[1] : text).trim().toLowerCase();
    var name = m ? text.slice(0, m.index).replace(/^"|"$/g, "").trim() : "";
    var domain = email.indexOf("@") !== -1 ? email.split("@").pop().replace(/[>\s]+$/g, "") : "";
    return { name: name, email: email, domain: domain, raw: text };
  }
  function parseReceived(value) {
    var text = String(value || "").trim();
    var semi = text.lastIndexOf(";");
    var dateText = semi !== -1 ? text.slice(semi + 1).trim() : "";
    var body = semi !== -1 ? text.slice(0, semi) : text;
    function grab(word) {
      var m = body.match(new RegExp("\\b" + word + "\\s+([^\\s;()]+(?:\\s*\\([^)]*\\))?)", "i"));
      return m ? m[1].trim() : "";
    }
    var date = dateText ? new Date(dateText) : null;
    return {
      from: grab("from"), by: grab("by"), with: grab("with"),
      id: grab("id"), for: grab("for"),
      date: date && !isNaN(date.getTime()) ? date : null,
      dateText: dateText, raw: text
    };
  }
  function parseEmailHeaders(raw) {
    var lines = unfoldHeaders(raw);
    var headers = {}, order = [];
    lines.forEach(function (line) {
      var at = line.indexOf(":");
      if (at < 1) return;
      var name = line.slice(0, at).trim().toLowerCase();
      var value = line.slice(at + 1).trim();
      if (!headers[name]) { headers[name] = []; order.push(name); }
      headers[name].push(value);
    });
    function first(name) { return headers[name] ? headers[name][0] : ""; }
    /* Received headers are newest first in the message. Reverse them so
       the journey reads sender to inbox, and measure each delay. */
    var hops = (headers.received || []).slice().reverse().map(parseReceived);
    hops.forEach(function (hop, i) {
      hop.delaySeconds = null;
      if (i > 0 && hop.date && hops[i - 1].date) {
        hop.delaySeconds = Math.round((hop.date.getTime() - hops[i - 1].date.getTime()) / 1000);
      }
    });
    var authText = (headers["authentication-results"] || []).join(" ");
    function authResult(kind) {
      var m = authText.match(new RegExp("\\b" + kind + "\\s*=\\s*([a-z]+)", "i"));
      return m ? m[1].toLowerCase() : "";
    }
    var from = headerAddress(first("from"));
    var replyTo = first("reply-to") ? headerAddress(first("reply-to")) : null;
    var returnPath = first("return-path") ? headerAddress(first("return-path")) : null;
    var date = first("date") ? new Date(first("date")) : null;
    var warnings = [];
    if (!lines.length) warnings.push("No headers found. Paste the full raw headers, starting with lines like From: and Subject:.");
    if (replyTo && from.domain && replyTo.domain && replyTo.domain !== from.domain) {
      warnings.push("Reply-To uses " + replyTo.domain + " but From uses " + from.domain + ". That can be legitimate for helpdesks, but check it before replying with anything sensitive.");
    }
    if (returnPath && from.domain && returnPath.domain && returnPath.domain !== from.domain) {
      warnings.push("Return-Path domain " + returnPath.domain + " differs from From domain " + from.domain + ". Mailing services often do this, so treat it as a prompt to check SPF alignment, not proof of phishing.");
    }
    ["spf", "dkim", "dmarc"].forEach(function (kind) {
      var result = authResult(kind);
      if (!result) warnings.push("No " + kind.toUpperCase() + " result in Authentication-Results. The receiving server may not have recorded one.");
      else if (result !== "pass") warnings.push(kind.toUpperCase() + " result is " + result + ", not pass. Read the full Authentication-Results line before trusting the sender.");
    });
    hops.forEach(function (hop, i) {
      if (hop.delaySeconds !== null && hop.delaySeconds > 3600) {
        warnings.push("Hop " + (i + 1) + " waited about " + Math.round(hop.delaySeconds / 60) + " minutes. Long queues can explain late delivery.");
      }
      if (hop.delaySeconds !== null && hop.delaySeconds < -300) {
        warnings.push("Hop " + (i + 1) + " has a timestamp earlier than the previous hop. Server clocks may differ, so delays around it are unreliable.");
      }
    });
    if (date && !isNaN(date.getTime()) && date.getTime() > Date.now() + 86400000) {
      warnings.push("The Date header is more than a day in the future. Check the sender clock or treat the message with care.");
    }
    return {
      headers: headers, order: order,
      from: from, to: first("to"), cc: first("cc"), subject: first("subject"),
      date: date && !isNaN(date.getTime()) ? date : null, dateText: first("date"),
      messageId: first("message-id"), replyTo: replyTo, returnPath: returnPath,
      hops: hops,
      auth: { spf: authResult("spf"), dkim: authResult("dkim"), dmarc: authResult("dmarc"), raw: authText },
      warnings: warnings
    };
  }

  /* ---------- SQL formatter ---------- */
  var SQL_KEYWORDS = ("select from where group by order by having limit offset join left right inner outer full cross on union all intersect except insert into values update set delete create table view index drop alter add column primary key foreign references not null default as and or not in is between like exists case when then else end distinct count sum avg min max coalesce cast asc desc returning with recursive over partition row_number rank").split(" ");
  function formatSql(sql, options) {
    options = options || {};
    var keywordCase = options.keywordCase || "upper";
    var indent = options.indent === "tab" ? "\t" : " ".repeat(Number(options.indent) || 2);
    var text = String(sql || "");
    if (!text.trim()) return { error: "Paste a SQL query first, then format it." };
    /* Tokenise so strings, quoted identifiers and comments are never rewritten. */
    var tokens = [], i = 0;
    while (i < text.length) {
      var rest = text.slice(i), m;
      if ((m = rest.match(/^\s+/))) { i += m[0].length; continue; }
      if ((m = rest.match(/^--.*(?:\n|$)/)) || (m = rest.match(/^\/\*[\s\S]*?\*\//))) {
        tokens.push({ type: "comment", value: m[0].trim() }); i += m[0].length; continue;
      }
      if ((m = rest.match(/^'(?:[^']|'')*'/)) || (m = rest.match(/^"(?:[^"]|"")*"/)) ||
          (m = rest.match(/^`(?:[^`]|``)*`/) ) || (m = rest.match(/^\[[^\]]*\]/))) {
        tokens.push({ type: "literal", value: m[0] }); i += m[0].length; continue;
      }
      if ((m = rest.match(/^[A-Za-z_][A-Za-z0-9_$]*/))) {
        tokens.push({ type: "word", value: m[0] }); i += m[0].length; continue;
      }
      if ((m = rest.match(/^\d+(?:\.\d+)?/))) { tokens.push({ type: "number", value: m[0] }); i += m[0].length; continue; }
      if ((m = rest.match(/^(<=|>=|<>|!=|::|\|\||.)/))) { tokens.push({ type: "symbol", value: m[0] }); i += m[0].length; continue; }
      i++;
    }
    var depth = 0, lines = [], current = "";
    function pushLine() { if (current.trim()) lines.push(indent.repeat(Math.max(0, depth)) + current.trim()); current = ""; }
    function wordAt(idx) { return tokens[idx] && tokens[idx].type === "word" ? tokens[idx].value.toLowerCase() : ""; }
    var clauseStarts = { select: 1, from: 1, where: 1, having: 1, limit: 1, offset: 1, union: 1, intersect: 1, except: 1, values: 1, set: 1, returning: 1 };
    for (var t = 0; t < tokens.length; t++) {
      var tok = tokens[t], low = tok.type === "word" ? tok.value.toLowerCase() : "";
      var pair = low + " " + wordAt(t + 1);
      if (tok.type === "comment") { pushLine(); lines.push(indent.repeat(Math.max(0, depth)) + tok.value); continue; }
      if (pair === "group by" || pair === "order by" || pair === "insert into" || pair === "delete from") {
        pushLine(); current = pair; t++; continue;
      }
      if (clauseStarts[low] && current.trim()) { pushLine(); }
      if (/(^|\s)(left|right|inner|outer|full|cross)?\s*join$/.test((current + " " + low).trim()) && low === "join") {
        /* keep join on its own line when it starts a join clause */
      }
      if (low === "join" || ((low === "left" || low === "right" || low === "inner" || low === "full" || low === "cross") && /join/.test(wordAt(t + 1) + wordAt(t + 2)))) {
        if (current.trim() && !/\b(join|left|right|inner|outer|full|cross)$/i.test(current.trim())) pushLine();
      }
      var value = tok.value;
      if (tok.type === "word" && SQL_KEYWORDS.indexOf(low) !== -1) {
        value = keywordCase === "lower" ? low : keywordCase === "keep" ? tok.value : low.toUpperCase();
      }
      if (pair === "group by" || pair === "order by") value = keywordCase === "lower" ? pair : keywordCase === "keep" ? tok.value + " " + tokens[t + 1].value : pair.toUpperCase();
      if (value === "(") { current += " ("; pushLine(); depth++; continue; }
      if (value === ")") { pushLine(); depth = Math.max(0, depth - 1); current = ")"; continue; }
      if (value === ",") { current += ","; pushLine(); continue; }
      if (value === ";") { current += ";"; pushLine(); continue; }
      if (value === ".") { current = current.replace(/\s+$/, "") + "."; continue; }
      if (current && !/[.(]$/.test(current)) current += " ";
      current += value;
    }
    pushLine();
    var out = lines.join("\n").replace(/[ \t]+$/gm, "");
    if (depth !== 0) return { error: "Parentheses do not balance. Count opening and closing brackets in the query box.", output: out };
    return { output: out + "\n", warnings: ["Formatting only changes layout and keyword case. It does not check that table or column names exist."] };
  }

  /* ---------- XML formatter ---------- */
  function formatXml(xml, options) {
    options = options || {};
    var mode = options.mode || "format";
    var indent = options.indent === "tab" ? "\t" : " ".repeat(Number(options.indent) || 2);
    var text = String(xml || "").trim();
    if (!text) return { error: "Paste XML first, then format or validate it." };
    var pos = 0, nodes = [], stack = [];
    function lineOf(p) { return text.slice(0, p).split("\n").length; }
    while (pos < text.length) {
      if (text[pos] === "<") {
        var end;
        if (text.startsWith("<!--", pos)) {
          end = text.indexOf("-->", pos + 4);
          if (end === -1) return { error: "Unclosed comment starting on line " + lineOf(pos) + "." };
          nodes.push({ type: "comment", value: text.slice(pos, end + 3), depth: stack.length });
          pos = end + 3;
        } else if (text.startsWith("<![CDATA[", pos)) {
          end = text.indexOf("]]>", pos + 9);
          if (end === -1) return { error: "Unclosed CDATA section starting on line " + lineOf(pos) + "." };
          nodes.push({ type: "text", value: text.slice(pos, end + 3), depth: stack.length });
          pos = end + 3;
        } else if (text.startsWith("<?", pos)) {
          end = text.indexOf("?>", pos + 2);
          if (end === -1) return { error: "Unclosed processing instruction starting on line " + lineOf(pos) + "." };
          nodes.push({ type: "pi", value: text.slice(pos, end + 2), depth: stack.length });
          pos = end + 2;
        } else if (/^<!DOCTYPE/i.test(text.slice(pos, pos + 9))) {
          end = text.indexOf(">", pos);
          if (end === -1) return { error: "Unclosed DOCTYPE starting on line " + lineOf(pos) + "." };
          nodes.push({ type: "doctype", value: text.slice(pos, end + 1), depth: 0 });
          pos = end + 1;
        } else {
          /* Scan to the closing bracket, respecting quoted attributes. */
          var j = pos + 1, quote = "";
          while (j < text.length) {
            var ch = text[j];
            if (quote) { if (ch === quote) quote = ""; }
            else if (ch === '"' || ch === "'") quote = ch;
            else if (ch === ">") break;
            j++;
          }
          if (j >= text.length) return { error: "Unclosed tag starting on line " + lineOf(pos) + "." };
          var rawTag = text.slice(pos, j + 1);
          var closing = /^<\//.test(rawTag);
          var selfClosing = /\/\s*>$/.test(rawTag);
          var nameMatch = rawTag.match(/^<\/?\s*([A-Za-z_][\w:.-]*)/);
          if (!nameMatch) return { error: "Invalid tag on line " + lineOf(pos) + ": " + rawTag.slice(0, 60) };
          var name = nameMatch[1];
          if (closing) {
            var expected = stack.pop();
            if (expected !== name) {
              return { error: "Line " + lineOf(pos) + ": closing tag </" + name + "> does not match " +
                (expected ? "open tag <" + expected + ">" : "any open tag") + "." };
            }
            nodes.push({ type: "close", value: rawTag, name: name, depth: stack.length });
          } else {
            nodes.push({ type: selfClosing ? "self" : "open", value: rawTag, name: name, depth: stack.length });
            if (!selfClosing) stack.push(name);
          }
          pos = j + 1;
        }
      } else {
        var next = text.indexOf("<", pos);
        if (next === -1) next = text.length;
        var chunk = text.slice(pos, next);
        if (chunk.trim()) nodes.push({ type: "text", value: chunk.trim(), depth: stack.length });
        pos = next;
      }
    }
    if (stack.length) return { error: "Unclosed tag <" + stack[stack.length - 1] + ">. Add its closing tag before the end of the document." };
    if (mode === "validate") return { output: "", message: "Valid XML structure. Tags balance and quoted attributes close properly. This does not check against a schema." };
    if (mode === "minify") {
      return { output: nodes.map(function (n) { return n.value; }).join("") };
    }
    /* Keep short text inline with its element, like <name>Web server</name>. */
    var lines = [];
    for (var k = 0; k < nodes.length; k++) {
      var n = nodes[k];
      if (n.type === "open" && nodes[k + 1] && nodes[k + 1].type === "text" &&
          nodes[k + 2] && nodes[k + 2].type === "close" && nodes[k + 1].value.length < 80) {
        lines.push(indent.repeat(n.depth) + n.value + nodes[k + 1].value + nodes[k + 2].value);
        k += 2;
      } else {
        lines.push(indent.repeat(n.depth) + n.value);
      }
    }
    return { output: lines.join("\n") + "\n" };
  }

  /* ---------- Markdown, safe subset ---------- */
  function safeUrl(url) {
    var u = String(url || "").trim(); if (u.indexOf("\\") !== -1) return "";
    if (/^(https?:\/\/|mailto:)/i.test(u)) return u;
    if (/^(\/|\.\/|\.\.\/|#)/.test(u) && !/^\/\//.test(u)) return u;
    return "";
  }
  function markdownInline(text) {
    var codes = [];
    var s = esc(text).replace(/`([^`]+)`/g, function (_, code) {
      codes.push("<code>" + code + "</code>");
      return "\u0001" + (codes.length - 1) + "\u0002";
    });
    s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, function (_, alt, url) {
      var safe = safeUrl(url.replace(/&amp;/g, "&"));
      return safe ? '<img src="' + esc(safe) + '" alt="' + alt + '" loading="lazy" referrerpolicy="no-referrer">' : alt;
    });
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (_, label, url) {
      var safe = safeUrl(url.replace(/&amp;/g, "&"));
      return safe ? '<a href="' + esc(safe) + '" rel="noopener">' + label + "</a>" : label;
    });
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
         .replace(/__([^_]+)__/g, "<strong>$1</strong>")
         .replace(/\*([^*\n]+)\*/g, "<em>$1</em>")
         .replace(/~~([^~]+)~~/g, "<del>$1</del>");
    return s.replace(/\u0001(\d+)\u0002/g, function (_, i) { return codes[Number(i)]; });
  }
  function renderMarkdown(md) {
    var lines = String(md || "").replace(/\r\n?/g, "\n").split("\n");
    var html = [], i = 0;
    function isTableSep(line) { return /^\s*\|?[\s:|-]+\|?\s*$/.test(line) && line.indexOf("-") !== -1; }
    while (i < lines.length) {
      var line = lines[i];
      if (/^```/.test(line)) {
        var buf = []; i++;
        while (i < lines.length && !/^```/.test(lines[i])) { buf.push(lines[i]); i++; }
        i++;
        html.push("<pre><code>" + esc(buf.join("\n")) + "</code></pre>");
        continue;
      }
      if (!line.trim()) { i++; continue; }
      var h = line.match(/^(#{1,6})\s+(.*)$/);
      if (h) { html.push("<h" + h[1].length + ">" + markdownInline(h[2]) + "</h" + h[1].length + ">"); i++; continue; }
      if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { html.push("<hr>"); i++; continue; }
      if (/^\s*>/.test(line)) {
        var quote = [];
        while (i < lines.length && /^\s*>/.test(lines[i])) { quote.push(lines[i].replace(/^\s*>\s?/, "")); i++; }
        html.push("<blockquote>" + renderMarkdown(quote.join("\n")) + "</blockquote>");
        continue;
      }
      if (line.indexOf("|") !== -1 && i + 1 < lines.length && isTableSep(lines[i + 1])) {
        var head = line.split("|").map(function (c) { return c.trim(); }).filter(function (c, idx, a) { return !(idx === 0 && !c) && !(idx === a.length - 1 && !c); });
        i += 2;
        var rowsHtml = [];
        while (i < lines.length && lines[i].indexOf("|") !== -1 && lines[i].trim()) {
          var cells = lines[i].split("|").map(function (c) { return c.trim(); }).filter(function (c, idx, a) { return !(idx === 0 && !c) && !(idx === a.length - 1 && !c); });
          rowsHtml.push("<tr>" + cells.map(function (c) { return "<td>" + markdownInline(c) + "</td>"; }).join("") + "</tr>");
          i++;
        }
        html.push('<div class="table-scroll"><table><thead><tr>' +
          head.map(function (c) { return "<th>" + markdownInline(c) + "</th>"; }).join("") +
          "</tr></thead><tbody>" + rowsHtml.join("") + "</tbody></table></div>");
        continue;
      }
      if (/^\s*[-*+]\s+/.test(line) || /^\s*\d+[.)]\s+/.test(line)) {
        var ordered = /^\s*\d+[.)]\s+/.test(line), items = [];
        while (i < lines.length && (/^\s*[-*+]\s+/.test(lines[i]) || /^\s*\d+[.)]\s+/.test(lines[i]))) {
          var item = lines[i].replace(/^\s*(?:[-*+]|\d+[.)])\s+/, "");
          var task = item.match(/^\[( |x|X)\]\s+(.*)$/);
          if (task) item = (task[1].toLowerCase() === "x" ? "[done] " : "[ ] ") + task[2];
          items.push("<li>" + markdownInline(item) + "</li>");
          i++;
        }
        html.push((ordered ? "<ol>" : "<ul>") + items.join("") + (ordered ? "</ol>" : "</ul>"));
        continue;
      }
      var para = [line.trim()]; i++;
      while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|```|\s*>|\s*[-*+]\s|\s*\d+[.)]\s)/.test(lines[i])) {
        para.push(lines[i].trim()); i++;
      }
      html.push("<p>" + markdownInline(para.join(" ")) + "</p>");
    }
    return html.join("\n");
  }

  /* ---------- Number bases with BigInt ---------- */
  function groupDigits(s, size) {
    var neg = s[0] === "-"; if (neg) s = s.slice(1);
    var parts = [];
    while (s.length > size) { parts.unshift(s.slice(-size)); s = s.slice(0, -size); }
    parts.unshift(s);
    return (neg ? "-" : "") + parts.join(" ");
  }
  function baseConvert(value, fromBase) {
    var text = String(value || "").trim().replace(/[\s_]+/g, "");
    var base = Number(fromBase);
    if (!text) return { error: "Enter a whole number in the value box first." };
    if ([2, 8, 10, 16].indexOf(base) === -1) return { error: "Pick binary, octal, decimal or hexadecimal as the input base." };
    var neg = false;
    if (/^[+-]/.test(text)) { neg = text[0] === "-"; text = text.slice(1); }
    if (base === 16) text = text.replace(/^0x/i, "");
    if (base === 2) text = text.replace(/^0b/i, "");
    if (base === 8) text = text.replace(/^0o/i, "");
    var valid = { 2: /^[01]+$/, 8: /^[0-7]+$/, 10: /^\d+$/, 16: /^[0-9a-fA-F]+$/ }[base];
    if (!valid.test(text)) {
      var names = { 2: "0 and 1", 8: "digits 0 to 7", 10: "digits 0 to 9", 16: "digits 0 to 9 and letters A to F" };
      return { error: "That value is not valid in base " + base + ". Use only " + names[base] + "." };
    }
    var n = 0n, bigBase = BigInt(base);
    for (var i = 0; i < text.length; i++) n = n * bigBase + BigInt(parseInt(text[i], 16));
    if (neg) n = -n;
    function signed(radix) {
      var digits = (n < 0n ? -n : n).toString(radix).toUpperCase();
      return (n < 0n ? "-" : "") + digits;
    }
    return {
      decimal: signed(10), binary: signed(2), octal: signed(8), hex: signed(16),
      binaryGrouped: groupDigits(signed(2), 4), decimalGrouped: groupDigits(signed(10), 3),
      hexGrouped: groupDigits(signed(16), 2),
      bits: n === 0n ? 1 : (n < 0n ? -n : n).toString(2).length
    };
  }

  /* ---------- CSV to JSON ---------- */
  function detectDelimiter(text) {
    var firstLine = String(text || "").split(/\r?\n/)[0] || "";
    var candidates = [",", ";", "\t", "|"], best = ",", bestCount = -1;
    candidates.forEach(function (d) {
      var count = firstLine.split(d).length - 1;
      if (count > bestCount) { bestCount = count; best = d; }
    });
    return best;
  }
  function parseCsv(text, delimiter) {
    var rows = [], row = [], field = "", quoted = false, s = String(text || "");
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (quoted) {
        if (ch === '"') {
          if (s[i + 1] === '"') { field += '"'; i++; }
          else quoted = false;
        } else field += ch;
      } else if (ch === '"' && field === "") quoted = true;
      else if (ch === delimiter) { row.push(field); field = ""; }
      else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && s[i + 1] === "\n") i++;
        row.push(field); field = "";
        if (row.length > 1 || row[0] !== "") rows.push(row);
        row = [];
      } else field += ch;
    }
    if (quoted) return { error: "A quoted field never closes. Check for a missing double quote in the CSV box." };
    row.push(field);
    if (row.length > 1 || row[0] !== "") rows.push(row);
    return { rows: rows };
  }
  function inferValue(value) {
    var v = String(value).trim();
    if (v === "") return null;
    if (/^(true|false)$/i.test(v)) return v.toLowerCase() === "true";
    if (/^-?(0|[1-9]\d*)$/.test(v) && Math.abs(Number(v)) <= Number.MAX_SAFE_INTEGER) return Number(v);
    if (/^-?\d+\.\d+$/.test(v)) return Number(v);
    return value;
  }
  function csvToJson(text, options) {
    options = options || {};
    if (!String(text || "").trim()) return { error: "Paste CSV first, then convert it." };
    var delimiter = options.delimiter && options.delimiter !== "auto" ? options.delimiter : detectDelimiter(text);
    if (delimiter === "tab") delimiter = "\t";
    var parsed = parseCsv(text, delimiter);
    if (parsed.error) return parsed;
    var rows = parsed.rows;
    if (!rows.length) return { error: "No CSV rows found. Check the delimiter choice." };
    var hasHeader = options.header !== false;
    var headers, dataRows;
    if (hasHeader) {
      headers = rows[0].map(function (h, idx) { return h.trim() || "column" + (idx + 1); });
      dataRows = rows.slice(1);
    } else {
      var width = Math.max.apply(null, rows.map(function (r) { return r.length; }));
      headers = Array.from({ length: width }, function (_, idx) { return "column" + (idx + 1); });
      dataRows = rows;
    }
    var seen = {}, dupes = [];
    headers = headers.map(function (h) {
      if (seen[h]) { dupes.push(h); seen[h]++; return h + "_" + seen[h]; }
      seen[h] = 1; return h;
    });
    var records = dataRows.map(function (r) {
      var obj = {};
      headers.forEach(function (h, idx) {
        var value = idx < r.length ? r[idx] : "";
        obj[h] = options.inferTypes ? inferValue(value) : value;
      });
      return obj;
    });
    return {
      json: JSON.stringify(records, null, 2), records: records,
      delimiter: delimiter === "\t" ? "tab" : delimiter,
      warnings: dupes.length ? ["Duplicate header names were made unique: " + dupes.join(", ") + "."] : []
    };
  }

  /* ---------- NATO phonetic ---------- */
  var NATO = { a: "Alfa", b: "Bravo", c: "Charlie", d: "Delta", e: "Echo", f: "Foxtrot", g: "Golf", h: "Hotel", i: "India", j: "Juliett", k: "Kilo", l: "Lima", m: "Mike", n: "November", o: "Oscar", p: "Papa", q: "Quebec", r: "Romeo", s: "Sierra", t: "Tango", u: "Uniform", v: "Victor", w: "Whiskey", x: "Xray", y: "Yankee", z: "Zulu",
    "0": "Zero", "1": "One", "2": "Two", "3": "Three", "4": "Four", "5": "Five", "6": "Six", "7": "Seven", "8": "Eight", "9": "Nine",
    "-": "Dash", ".": "Dot", "@": "At sign", "_": "Underscore", "/": "Slash" };
  function natoEncode(text) {
    return String(text || "").split("").map(function (ch) {
      if (ch === " ") return " / ";
      return NATO[ch.toLowerCase()] || ch;
    }).join(" ").replace(/\s+/g, " ").trim();
  }
  function natoDecode(text) {
    var reverse = {};
    Object.keys(NATO).forEach(function (k) { reverse[NATO[k].toLowerCase()] = k; });
    reverse.alpha = "a"; reverse.juliet = "j"; reverse["x-ray"] = "x"; reverse.whisky = "w";
    return String(text || "").trim().split(/[\s,]+/).filter(Boolean).map(function (word) {
      if (word === "/") return " ";
      var hit = reverse[word.toLowerCase()];
      return hit !== undefined ? hit : word;
    }).join("");
  }

  /* ---------- Dates, date-only in UTC so DST cannot shift a day ---------- */
  function parseDateOnly(value) {
    var m = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    var d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    if (d.getUTCFullYear() !== Number(m[1]) || d.getUTCMonth() !== Number(m[2]) - 1 || d.getUTCDate() !== Number(m[3])) return null;
    return d;
  }
  function formatDateOnly(d) {
    return d.toISOString().slice(0, 10);
  }
  function dateDiff(startValue, endValue) {
    var start = parseDateOnly(startValue), end = parseDateOnly(endValue);
    if (!start) return { error: "Pick a valid start date first." };
    if (!end) return { error: "Pick a valid end date." };
    var msPerDay = 86400000;
    var signedDays = Math.round((end.getTime() - start.getTime()) / msPerDay);
    var direction = signedDays >= 0 ? 1 : -1;
    var business = 0, cursor = new Date(start.getTime());
    while (cursor.getTime() !== end.getTime()) {
      cursor = new Date(cursor.getTime() + direction * msPerDay);
      var day = cursor.getUTCDay();
      if (day !== 0 && day !== 6) business += direction;
    }
    var absDays = Math.abs(signedDays);
    return {
      days: signedDays, absoluteDays: absDays,
      weeks: Math.floor(absDays / 7), remainingDays: absDays % 7,
      businessDays: business, absoluteBusinessDays: Math.abs(business),
      inclusiveDays: absDays + 1
    };
  }
  function addToDate(value, amount, unit, direction) {
    var d = parseDateOnly(value);
    if (!d) return { error: "Pick a valid start date first." };
    var n = Number(amount);
    if (!Number.isInteger(n) || n < 0 || n > 100000) return { error: "Amount box: enter a whole number from 0 to 100000." };
    var sign = direction === "subtract" ? -1 : 1;
    var out = new Date(d.getTime());
    if (unit === "days") out.setUTCDate(out.getUTCDate() + sign * n);
    else if (unit === "weeks") out.setUTCDate(out.getUTCDate() + sign * n * 7);
    else if (unit === "business") {
      var left = n;
      while (left > 0) {
        out.setUTCDate(out.getUTCDate() + sign);
        var day = out.getUTCDay();
        if (day !== 0 && day !== 6) left--;
      }
    } else if (unit === "months" || unit === "years") {
      var months = sign * n * (unit === "years" ? 12 : 1);
      var dayOfMonth = out.getUTCDate();
      out.setUTCDate(1);
      out.setUTCMonth(out.getUTCMonth() + months);
      var lastDay = new Date(Date.UTC(out.getUTCFullYear(), out.getUTCMonth() + 1, 0)).getUTCDate();
      out.setUTCDate(Math.min(dayOfMonth, lastDay));
    } else return { error: "Pick days, weeks, business days, months or years." };
    return { date: formatDateOnly(out), weekday: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][out.getUTCDay()] };
  }

  /* ---------- .gitignore generator, original templates ---------- */
  var GITIGNORE_TEMPLATES = {
    node: ["node_modules/", "npm-debug.log*", "yarn-error.log*", ".npm", "dist/", "build/", ".env", ".env.local"],
    python: ["__pycache__/", "*.py[cod]", ".venv/", "venv/", ".pytest_cache/", "*.egg-info/", ".env"],
    java: ["target/", "*.class", ".gradle/", "build/", "*.jar", "*.war"],
    dotnet: ["bin/", "obj/", "*.user", ".vs/", "TestResults/"],
    go: ["*.exe", "*.test", "*.out", "vendor/"],
    rust: ["target/", "Cargo.lock"],
    php: ["vendor/", "composer.phar", ".env"],
    react: ["build/", ".env.local", ".env.development.local", ".env.production.local"],
    nextjs: [".next/", "out/", ".env*.local", "next-env.d.ts"],
    django: ["*.pyc", "__pycache__/", "db.sqlite3", "media/", "staticfiles/", ".env"],
    vscode: [".vscode/*", "!.vscode/extensions.json", "!.vscode/settings.json"],
    jetbrains: [".idea/", "*.iml", "out/"],
    macos: [".DS_Store", "._*", ".Spotlight-V100", ".Trashes"],
    windows: ["Thumbs.db", "Desktop.ini", "$RECYCLE.BIN/", "*.lnk"],
    linux: ["*~", ".fuse_hidden*", ".Trash-*"],
    env: [".env", ".env.*", "!.env.example"],
    logs: ["*.log", "logs/"],
    coverage: ["coverage/", ".nyc_output/", "htmlcov/", ".coverage"]
  };
  function generateGitignore(selected) {
    var seen = {}, lines = ["# Generated by NoteDesk. Review before committing."];
    (selected || []).forEach(function (key) {
      var template = GITIGNORE_TEMPLATES[key];
      if (!template) return;
      lines.push("", "# " + key);
      template.forEach(function (line) {
        if (!seen[line]) { seen[line] = true; lines.push(line); }
      });
    });
    if (lines.length === 1) return { error: "Tick at least one stack, editor or operating system first." };
    return { output: lines.join("\n") + "\n" };
  }

  function faviconSnippet() {
    return [
      '<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">',
      '<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png">',
      '<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">',
      '<link rel="icon" type="image/png" sizes="192x192" href="/android-chrome-192x192.png">',
      '<link rel="icon" type="image/png" sizes="512x512" href="/android-chrome-512x512.png">'
    ].join("\n");
  }

  var api = {
    parseEmailHeaders: parseEmailHeaders, formatSql: formatSql, formatXml: formatXml,
    renderMarkdown: renderMarkdown, baseConvert: baseConvert, csvToJson: csvToJson,
    parseCsv: parseCsv, detectDelimiter: detectDelimiter, natoEncode: natoEncode,
    natoDecode: natoDecode, dateDiff: dateDiff, addToDate: addToDate,
    generateGitignore: generateGitignore, GITIGNORE_TEMPLATES: GITIGNORE_TEMPLATES,
    faviconSnippet: faviconSnippet
  };
  if (typeof module !== "undefined" && module.exports) { module.exports = api; }
  if (typeof document === "undefined") return;

  /* ---------- browser wiring ---------- */
  function $(id) { return document.getElementById(id); }
  function copyText(text, btn) {
    var original = btn ? btn.textContent : "";
    function flash(label) {
      if (!btn) return;
      btn.textContent = label;
      setTimeout(function () { btn.textContent = original; }, 1600);
    }
    if (!text) { flash("Nothing to copy"); return; }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(String(text)).then(function () { flash("Copied"); }, function () { flash("Copy failed"); });
    } else flash("Copy failed");
  }
  document.querySelectorAll("[data-copy-target]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var el = $(btn.getAttribute("data-copy-target"));
      if (el) copyText(el.value !== undefined ? el.value : el.textContent.trim(), btn);
    });
  });
  function download(content, filename, type) {
    var blob = content instanceof Blob ? content : new Blob([content], { type: type || "text/plain" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }
  function rows(pairs) {
    return '<div class="table-scroll"><table class="result-table"><tbody>' + pairs.map(function (p) {
      return '<tr><th scope="row">' + esc(p[0]) + "</th><td>" + esc(p[1]) + "</td></tr>";
    }).join("") + "</tbody></table></div>";
  }
  function showError(el, message) {
    el.innerHTML = '<p class="form-error">' + esc(message) + "</p>";
  }
  var tool = document.querySelector("[data-tool]");
  if (!tool) return;
  var kind = tool.getAttribute("data-tool");

  if (kind === "emailheaders") {
    var sample = [
      "Return-Path: <bounce@mail.example.com>",
      "Received: from mx.example.net (mx.example.net [203.0.113.10]) by inbox.example.net with ESMTPS id abc123 for <user@example.net>; Thu, 24 Dec 2026 10:05:00 +0530",
      "Received: from mail.example.com (mail.example.com [198.51.100.20]) by mx.example.net with ESMTP id def456; Thu, 24 Dec 2026 10:02:00 +0530",
      "Authentication-Results: mx.example.net; spf=pass smtp.mailfrom=example.com; dkim=pass header.d=example.com; dmarc=pass header.from=example.com",
      "From: Example Support <support@example.com>",
      "Reply-To: helpdesk@other.example",
      "To: user@example.net",
      "Subject: Your ticket update",
      "Date: Thu, 24 Dec 2026 10:01:00 +0530",
      "Message-ID: <ticket-123@example.com>"
    ].join("\n");
    var runEmail = function () {
      var out = $("emailHeaderOut");
      var r = parseEmailHeaders($("emailHeaderInput").value);
      if (!$("emailHeaderInput").value.trim()) {
        out.innerHTML = '<p class="muted">Paste raw headers above, or load the sample, and the journey will appear here. Nothing is uploaded.</p>';
        return;
      }
      var pairs = [
        ["From", r.from.raw || "Not found"], ["To", r.to || "Not found"],
        ["Subject", r.subject || "Not found"],
        ["Date", r.date ? r.date.toLocaleString() : (r.dateText || "Not found")],
        ["Message-ID", r.messageId || "Not found"],
        ["Reply-To", r.replyTo ? r.replyTo.raw : "Same as From"],
        ["Return-Path", r.returnPath ? r.returnPath.raw : "Not found"],
        ["SPF", r.auth.spf || "No result recorded"],
        ["DKIM", r.auth.dkim || "No result recorded"],
        ["DMARC", r.auth.dmarc || "No result recorded"]
      ];
      var hopsHtml = r.hops.length ? "<h3>Delivery hops, sender to inbox</h3>" + rows(r.hops.map(function (hop, idx) {
        var delay = hop.delaySeconds === null ? "first hop" :
          hop.delaySeconds < 0 ? hop.delaySeconds + " seconds, clock difference likely" :
          hop.delaySeconds < 120 ? hop.delaySeconds + " seconds" :
          Math.round(hop.delaySeconds / 60) + " minutes";
        return ["Hop " + (idx + 1), (hop.from || "unknown") + " to " + (hop.by || "unknown") +
          (hop.with ? " via " + hop.with : "") + ". Delay before this hop: " + delay + "."];
      })) : '<p class="form-warn">No Received headers found, so the delivery path cannot be traced.</p>';
      var warnHtml = r.warnings.length ? "<h3>Things to check</h3><ul class=\"plain-list\">" +
        r.warnings.map(function (w) { return "<li>" + esc(w) + "</li>"; }).join("") + "</ul>"
        : '<p class="muted">No obvious mismatches found. That supports the headers, it does not prove the message content is safe.</p>';
      out.innerHTML = rows(pairs) + hopsHtml + warnHtml;
    };
    $("emailHeaderSample").addEventListener("click", function () {
      $("emailHeaderInput").value = sample; runEmail();
    });
    $("emailHeaderClear").addEventListener("click", function () {
      $("emailHeaderInput").value = ""; runEmail(); $("emailHeaderInput").focus();
    });
    $("emailHeaderInput").addEventListener("input", runEmail);
    runEmail();
  }

  if (kind === "sql") {
    var runSql = function () {
      var r = formatSql($("sqlInput").value, {
        keywordCase: $("sqlCase").value, indent: $("sqlIndent").value
      });
      $("sqlOutput").value = r.output || "";
      $("sqlMsg").innerHTML = r.error
        ? '<span class="form-error">' + esc(r.error) + "</span>"
        : '<span class="muted">' + esc(r.warnings[0]) + "</span>";
    };
    ["sqlInput", "sqlCase", "sqlIndent"].forEach(function (id) {
      $(id).addEventListener("input", runSql); $(id).addEventListener("change", runSql);
    });
    $("sqlDownload").addEventListener("click", function () {
      if ($("sqlOutput").value) download($("sqlOutput").value, "query.sql", "text/plain");
      else $("sqlMsg").innerHTML = '<span class="form-warn">Format a query first, then download it.</span>';
    });
    runSql();
  }

  if (kind === "xml") {
    var runXml = function () {
      var r = formatXml($("xmlInput").value, { mode: $("xmlMode").value, indent: $("xmlIndent").value });
      $("xmlOutput").value = r.output || "";
      $("xmlMsg").innerHTML = r.error
        ? '<span class="form-error">' + esc(r.error) + "</span>"
        : '<span class="muted">' + esc(r.message || "XML structure looks valid. Formatted output is ready below.") + "</span>";
    };
    ["xmlInput", "xmlMode", "xmlIndent"].forEach(function (id) {
      $(id).addEventListener("input", runXml); $(id).addEventListener("change", runXml);
    });
    $("xmlDownload").addEventListener("click", function () {
      if ($("xmlOutput").value) download($("xmlOutput").value, "document.xml", "application/xml");
      else $("xmlMsg").innerHTML = '<span class="form-warn">Format XML first, then download it. Validate mode has no file output.</span>';
    });
    runXml();
  }

  if (kind === "markdown") {
    var runMd = function () {
      var value = $("mdInput").value;
      $("mdPreview").innerHTML = value.trim() ? renderMarkdown(value)
        : '<p class="muted">Write Markdown on the left and the preview appears here. Raw HTML is escaped, so scripts cannot run.</p>';
      var words = value.trim() ? value.trim().split(/\s+/).length : 0;
      $("mdCount").textContent = words + (words === 1 ? " word" : " words") + ", " + value.length + " characters. Preview is rendered locally.";
    };
    $("mdInput").addEventListener("input", runMd);
    $("mdCopyHtml").addEventListener("click", function () {
      copyText(renderMarkdown($("mdInput").value), $("mdCopyHtml"));
    });
    $("mdDownloadMd").addEventListener("click", function () { download($("mdInput").value, "document.md", "text/markdown"); });
    $("mdDownloadHtml").addEventListener("click", function () {
      download("<!DOCTYPE html>\n<html lang=\"en\"><head><meta charset=\"utf-8\"><title>Document</title></head><body>\n" +
        renderMarkdown($("mdInput").value) + "\n</body></html>\n", "document.html", "text/html");
    });
    runMd();
  }

  if (kind === "base") {
    var runBase = function () {
      var r = baseConvert($("baseInput").value, $("baseFrom").value);
      if (r.error) { showError($("baseOut"), r.error); return; }
      $("baseOut").innerHTML = rows([
        ["Decimal, base 10", r.decimalGrouped], ["Binary, base 2", r.binaryGrouped],
        ["Octal, base 8", r.octal], ["Hexadecimal, base 16", "0x" + r.hexGrouped],
        ["Bits needed", String(r.bits)]
      ]) + '<p class="muted">Copy values without grouping spaces using the buttons in the result box below.</p>';
      $("baseCopy").value = ["Decimal: " + r.decimal, "Binary: " + r.binary,
        "Octal: " + r.octal, "Hex: 0x" + r.hex].join("\n");
    };
    ["baseInput", "baseFrom"].forEach(function (id) {
      $(id).addEventListener("input", runBase); $(id).addEventListener("change", runBase);
    });
    document.querySelectorAll("[data-base-example]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var parts = btn.getAttribute("data-base-example").split(":");
        $("baseFrom").value = parts[0]; $("baseInput").value = parts[1]; runBase();
      });
    });
    runBase();
  }

  if (kind === "csvjson") {
    var runCsv = function () {
      var r = csvToJson($("csvInput").value, {
        delimiter: $("csvDelimiter").value,
        header: $("csvHeader").checked,
        inferTypes: $("csvInfer").checked
      });
      $("csvOutput").value = r.json || "";
      $("csvMsg").innerHTML = r.error
        ? '<span class="form-error">' + esc(r.error) + "</span>"
        : '<span class="muted">Converted ' + r.records.length + " records using delimiter: " +
          esc(r.delimiter) + ". " + esc((r.warnings || []).join(" ")) + "</span>";
    };
    ["csvInput", "csvDelimiter", "csvHeader", "csvInfer"].forEach(function (id) {
      $(id).addEventListener("input", runCsv); $(id).addEventListener("change", runCsv);
    });
    $("csvDownload").addEventListener("click", function () {
      if ($("csvOutput").value) download($("csvOutput").value, "data.json", "application/json");
      else $("csvMsg").innerHTML = '<span class="form-warn">Convert CSV first, then download JSON.</span>';
    });
    runCsv();
  }

  if (kind === "nato") {
    var natoState = { encode: "NoteDesk 123", decode: "November Oscar Tango Echo" };
    var natoMode = "encode";
    var runNato = function () {
      var value = $("natoInput").value;
      natoState[natoMode] = value;
      $("natoOutput").value = natoMode === "encode" ? natoEncode(value) : natoDecode(value);
      $("natoInputLabel").textContent = natoMode === "encode" ? "Text to spell out" : "NATO words to decode";
      $("natoOutputLabel").textContent = natoMode === "encode" ? "Say it like this" : "Decoded text";
    };
    $("natoMode").addEventListener("change", function () {
      natoState[natoMode] = $("natoInput").value;
      natoMode = $("natoMode").value;
      $("natoInput").value = natoState[natoMode];
      runNato();
    });
    $("natoInput").addEventListener("input", runNato);
    runNato();
  }

  if (kind === "dates") {
    var today = new Date();
    var iso = today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2, "0") + "-" + String(today.getDate()).padStart(2, "0");
    if (!$("dateStart").value) $("dateStart").value = iso;
    if (!$("dateEnd").value) $("dateEnd").value = iso;
    if (!$("dateAddStart").value) $("dateAddStart").value = iso;
    var runDates = function () {
      var diff = dateDiff($("dateStart").value, $("dateEnd").value);
      if (diff.error) showError($("dateDiffOut"), diff.error);
      else {
        $("dateDiffOut").innerHTML = rows([
          ["Calendar days between", String(diff.absoluteDays) + (diff.days < 0 ? " (end is before start)" : "")],
          ["Weeks and days", diff.weeks + " weeks, " + diff.remainingDays + " days"],
          ["Business days", String(diff.absoluteBusinessDays) + " (Monday to Friday, holidays not included)"],
          ["Counting both end dates", String(diff.inclusiveDays) + " days"]
        ]);
      }
      var added = addToDate($("dateAddStart").value, $("dateAmount").value, $("dateUnit").value, $("dateDirection").value);
      if (added.error) showError($("dateAddOut"), added.error);
      else {
        $("dateAddOut").innerHTML = rows([
          ["Result date", added.date], ["Weekday", added.weekday]
        ]) + '<p class="muted">Month and year steps clamp to the last valid day, so 31 January plus one month lands at the end of February.</p>';
      }
    };
    ["dateStart", "dateEnd", "dateAddStart", "dateAmount", "dateUnit", "dateDirection"].forEach(function (id) {
      $(id).addEventListener("input", runDates); $(id).addEventListener("change", runDates);
    });
    runDates();
  }

  if (kind === "gitignore") {
    var runGitignore = function () {
      var selected = Array.prototype.slice.call(document.querySelectorAll("[data-gitignore]:checked"))
        .map(function (box) { return box.getAttribute("data-gitignore"); });
      var r = generateGitignore(selected);
      $("gitignoreOutput").value = r.output || "";
      $("gitignoreMsg").innerHTML = r.error
        ? '<span class="form-error">' + esc(r.error) + "</span>"
        : '<span class="muted">Review the file before committing. Never commit real secrets, even with a good .gitignore.</span>';
    };
    document.querySelectorAll("[data-gitignore]").forEach(function (box) {
      box.addEventListener("change", runGitignore);
    });
    $("gitignoreDownload").addEventListener("click", function () {
      if ($("gitignoreOutput").value) download($("gitignoreOutput").value, ".gitignore", "text/plain");
      else $("gitignoreMsg").innerHTML = '<span class="form-warn">Tick at least one option first, then download.</span>';
    });
    runGitignore();
  }

  if (kind === "favicon") {
    var faviconImage = null;
    var drawFavicon = function (size) {
      var canvas = document.createElement("canvas");
      canvas.width = size; canvas.height = size;
      var ctx = canvas.getContext("2d");
      ctx.fillStyle = $("faviconBg").value;
      ctx.fillRect(0, 0, size, size);
      if ($("faviconMode").value === "image" && faviconImage) {
        var scale = Math.max(size / faviconImage.width, size / faviconImage.height);
        var w = faviconImage.width * scale, h = faviconImage.height * scale;
        ctx.drawImage(faviconImage, (size - w) / 2, (size - h) / 2, w, h);
      } else {
        ctx.fillStyle = $("faviconFg").value;
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        var text = ($("faviconText").value || "N").slice(0, 3);
        ctx.font = "700 " + Math.floor(size * (text.length > 1 ? 0.42 : 0.62)) + "px Inter, Arial, sans-serif";
        ctx.fillText(text, size / 2, size / 2 + size * 0.03);
      }
      return canvas;
    };
    var runFavicon = function () {
      var mode = $("faviconMode").value;
      $("faviconTextWrap").hidden = mode === "image";
      $("faviconImageWrap").hidden = mode !== "image";
      var preview = $("faviconPreview");
      preview.innerHTML = "";
      [64, 32, 16].forEach(function (size) {
        var c = drawFavicon(size);
        c.setAttribute("aria-label", size + " pixel preview");
        c.style.width = size + "px"; c.style.height = size + "px";
        preview.appendChild(c);
      });
      $("faviconSnippet").value = faviconSnippet();
      $("faviconMsg").textContent = mode === "image" && !faviconImage
        ? "Choose an image to preview it. The image stays on this device."
        : "Preview updates as you type. Download each size, then paste the HTML snippet into your page head.";
    };
    ["faviconMode", "faviconText", "faviconBg", "faviconFg"].forEach(function (id) {
      $(id).addEventListener("input", runFavicon); $(id).addEventListener("change", runFavicon);
    });
    $("faviconFile").addEventListener("change", function () {
      var file = $("faviconFile").files && $("faviconFile").files[0];
      if (!file) { faviconImage = null; runFavicon(); return; }
      var img = new Image();
      img.onload = function () { faviconImage = img; runFavicon(); };
      img.onerror = function () { $("faviconMsg").textContent = "That file could not be read as an image. Try a PNG or JPG."; };
      img.src = URL.createObjectURL(file);
    });
    document.querySelectorAll("[data-favicon-size]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var size = Number(btn.getAttribute("data-favicon-size"));
        var name = size === 180 ? "apple-touch-icon.png" :
          size === 192 ? "android-chrome-192x192.png" :
          size === 512 ? "android-chrome-512x512.png" : "favicon-" + size + "x" + size + ".png";
        drawFavicon(size).toBlob(function (blob) { if (blob) download(blob, name); }, "image/png");
      });
    });
    runFavicon();
  }

  if (kind === "keyboard") {
    var pressed = {}, tested = {}, lastDown = {}, chatter = [];
    var keyButtons = {};
    document.querySelectorAll("[data-key]").forEach(function (btn) {
      keyButtons[btn.getAttribute("data-key")] = btn;
    });
    var renderKeyboard = function () {
      var now = Object.keys(pressed).filter(function (k) { return pressed[k]; });
      $("keyboardOut").innerHTML = rows([
        ["Keys tested", String(Object.keys(tested).length)],
        ["Pressed right now", now.length ? now.join(", ") : "None"],
        ["Most keys held at once", String(renderKeyboard.max || 0)],
        ["Possible chatter", chatter.length ? chatter.join(", ") : "None spotted"]
      ]) + '<p class="muted">Click the test area first, then press keys. Browser and operating system shortcuts may still intercept some keys, so a missing response there is not proof of a faulty keyboard.</p>';
    };
    renderKeyboard.max = 0;
    var area = $("keyboardArea");
    area.addEventListener("keydown", function (e) {
      if (e.key !== "Tab") e.preventDefault();
      var code = e.code || e.key;
      var now = performance.now();
      if (!e.repeat && lastDown[code] && now - lastDown[code] < 45 && chatter.indexOf(code) === -1) chatter.push(code);
      if (!e.repeat) lastDown[code] = now;
      pressed[code] = true; tested[code] = true;
      var held = Object.keys(pressed).filter(function (k) { return pressed[k]; }).length;
      renderKeyboard.max = Math.max(renderKeyboard.max, held);
      if (keyButtons[code]) keyButtons[code].classList.add("key-active", "key-tested");
      $("keyboardLast").textContent = "Last key: " + e.key + " (" + code + ")";
      renderKeyboard();
    });
    area.addEventListener("keyup", function (e) {
      var code = e.code || e.key;
      pressed[code] = false;
      if (keyButtons[code]) keyButtons[code].classList.remove("key-active");
      renderKeyboard();
    });
    $("keyboardReset").addEventListener("click", function () {
      pressed = {}; tested = {}; lastDown = {}; chatter = []; renderKeyboard.max = 0;
      document.querySelectorAll("[data-key]").forEach(function (btn) { btn.classList.remove("key-active", "key-tested"); });
      $("keyboardLast").textContent = "Click here, then press keys to test them.";
      renderKeyboard(); area.focus();
    });
    renderKeyboard();
  }

  if (kind === "mouse") {
    var clicks = { left: 0, middle: 0, right: 0 }, scrolls = 0, lastClick = 0, doubles = 0;
    var moves = [];
    var renderMouse = function () {
      var rate = "Move the mouse inside the test area to estimate";
      if (moves.length > 10) {
        var span = (moves[moves.length - 1] - moves[0]) / 1000;
        if (span > 0) rate = "About " + Math.round((moves.length - 1) / span) + " move events per second in this browser";
      }
      $("mouseOut").innerHTML = rows([
        ["Left clicks", String(clicks.left)], ["Middle clicks", String(clicks.middle)],
        ["Right clicks", String(clicks.right)], ["Scroll events", String(scrolls)],
        ["Fast repeat clicks under 80 ms", String(doubles)],
        ["Polling estimate", rate]
      ]) + '<p class="muted">Browsers batch mouse events, so the polling figure is an estimate of what this page receives, not a lab measurement of the mouse. Fast repeats can be intentional double clicks, check whether they happen when you click once slowly.</p>';
    };
    var mouseArea = $("mouseArea");
    mouseArea.addEventListener("mousedown", function (e) {
      e.preventDefault();
      var now = performance.now();
      if (now - lastClick < 80) doubles++;
      lastClick = now;
      if (e.button === 0) clicks.left++;
      else if (e.button === 1) clicks.middle++;
      else if (e.button === 2) clicks.right++;
      $("mouseLast").textContent = "Last button: " + ["Left", "Middle", "Right"][e.button] || "Other";
      renderMouse();
    });
    mouseArea.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    mouseArea.addEventListener("wheel", function (e) {
      e.preventDefault(); scrolls++;
      $("mouseLast").textContent = "Last scroll: " + (e.deltaY < 0 ? "up" : "down");
      renderMouse();
    }, { passive: false });
    mouseArea.addEventListener("mousemove", function () {
      var now = performance.now();
      moves.push(now);
      while (moves.length && now - moves[0] > 2000) moves.shift();
      if (moves.length % 12 === 0) renderMouse();
    });
    $("mouseReset").addEventListener("click", function () {
      clicks = { left: 0, middle: 0, right: 0 }; scrolls = 0; doubles = 0; moves = []; lastClick = 0;
      $("mouseLast").textContent = "Click, scroll and move inside this area.";
      renderMouse();
    });
    renderMouse();
  }

  if (kind === "deadpixel") {
    var colours = [
      ["Black", "#000000"], ["White", "#ffffff"], ["Red", "#ff0000"],
      ["Green", "#00ff00"], ["Blue", "#0000ff"], ["Grey", "#808080"]
    ];
    var colourIndex = 0, frames = 0, frameStart = 0, rafId = null;
    var setColour = function () {
      var stage = $("pixelStage");
      stage.style.background = colours[colourIndex][1];
      stage.style.color = colourIndex === 0 ? "#ffffff" : "#000000";
      $("pixelLabel").textContent = colours[colourIndex][0] + " screen. Look for dots that stay a different colour. Click Next colour to continue.";
    };
    var measure = function (ts) {
      if (!frameStart) frameStart = ts;
      frames++;
      if (ts - frameStart >= 1000) {
        $("pixelRate").textContent = "Display refresh estimate: about " + frames + " frames per second in this browser.";
        frames = 0; frameStart = ts;
      }
      rafId = requestAnimationFrame(measure);
    };
    $("pixelNext").addEventListener("click", function () {
      colourIndex = (colourIndex + 1) % colours.length; setColour();
    });
    $("pixelStage").addEventListener("click", function () {
      colourIndex = (colourIndex + 1) % colours.length; setColour();
    });
    $("pixelFullscreen").addEventListener("click", function () {
      var stage = $("pixelStage");
      if (stage.requestFullscreen) stage.requestFullscreen();
      else $("pixelLabel").textContent = "Fullscreen is not available in this browser. Maximise the window and use Next colour.";
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "ArrowRight" || e.key === " ") {
        colourIndex = (colourIndex + 1) % colours.length; setColour();
      }
    });
    setColour();
    rafId = requestAnimationFrame(measure);
    window.addEventListener("pagehide", function () { if (rafId) cancelAnimationFrame(rafId); });
  }

  if (kind === "microphone") {
    var micStream = null, micContext = null, micAnalyser = null, micRaf = null;
    var recorder = null, chunks = [], recordTimer = null;
    var setMicMsg = function (text) { $("micMsg").textContent = text; };
    var stopMic = function () {
      if (micRaf) cancelAnimationFrame(micRaf);
      if (micStream) micStream.getTracks().forEach(function (t) { t.stop(); });
      if (micContext) micContext.close();
      micStream = null; micContext = null; micAnalyser = null;
      $("micLevel").style.width = "0%";
      $("micStart").disabled = false; $("micStop").disabled = true; $("micRecord").disabled = true;
    };
    var drawMic = function () {
      if (!micAnalyser) return;
      var data = new Uint8Array(micAnalyser.fftSize);
      micAnalyser.getByteTimeDomainData(data);
      var sum = 0, peak = 0;
      data.forEach(function (v) {
        var n = (v - 128) / 128;
        sum += n * n; peak = Math.max(peak, Math.abs(n));
      });
      var rms = Math.sqrt(sum / data.length);
      var pct = Math.min(100, Math.round(rms * 320));
      $("micLevel").style.width = pct + "%";
      var db = rms > 0 ? Math.round(20 * Math.log10(rms)) : -60;
      $("micReading").textContent = "Level about " + db + " dBFS, peak " + Math.round(peak * 100) + " percent. Speak normally and watch the bar move.";
      var canvas = $("micWave"), ctx = canvas.getContext("2d");
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.strokeStyle = "#2dd4bf"; ctx.lineWidth = 2; ctx.beginPath();
      data.forEach(function (v, idx) {
        var x = idx / data.length * canvas.width;
        var y = v / 255 * canvas.height;
        if (idx === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.stroke();
      micRaf = requestAnimationFrame(drawMic);
    };
    $("micStart").addEventListener("click", function () {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setMicMsg("This browser does not expose microphone access. Try a current Chrome, Edge, Firefox or Safari over HTTPS.");
        return;
      }
      setMicMsg("Waiting for microphone permission. Choose Allow in the browser prompt.");
      navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
        micStream = stream;
        micContext = new (window.AudioContext || window.webkitAudioContext)();
        var source = micContext.createMediaStreamSource(stream);
        micAnalyser = micContext.createAnalyser();
        micAnalyser.fftSize = 2048;
        source.connect(micAnalyser);
        $("micStart").disabled = true; $("micStop").disabled = false; $("micRecord").disabled = false;
        setMicMsg("Microphone is on, only in this tab. Audio is not uploaded. Press Stop when finished.");
        drawMic();
      }).catch(function (err) {
        setMicMsg(err && err.name === "NotAllowedError"
          ? "Permission was denied. Click the site settings or lock icon in the address bar, allow Microphone, then press Start again. In Teams or Windows, also check Settings, Privacy and security, Microphone."
          : "No microphone could be started. Check that a headset is connected, not muted, and selected as the Windows input device, then try again.");
      });
    });
    $("micStop").addEventListener("click", function () {
      stopMic();
      setMicMsg("Microphone stopped. The browser recording indicator should clear.");
    });
    $("micRecord").addEventListener("click", function () {
      if (!micStream || typeof MediaRecorder === "undefined") {
        setMicMsg("Recording is not supported in this browser. The live level meter still works.");
        return;
      }
      chunks = [];
      recorder = new MediaRecorder(micStream);
      recorder.ondataavailable = function (e) { if (e.data.size) chunks.push(e.data); };
      recorder.onstop = function () {
        var blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
        var audio = $("micPlayback");
        audio.src = URL.createObjectURL(blob);
        audio.hidden = false;
        setMicMsg("Recording ready below. It exists only in this tab until you leave or reload.");
        $("micRecord").disabled = false;
      };
      recorder.start();
      $("micRecord").disabled = true;
      setMicMsg("Recording for 5 seconds. Speak now.");
      recordTimer = setTimeout(function () { if (recorder && recorder.state !== "inactive") recorder.stop(); }, 5000);
    });
    window.addEventListener("pagehide", function () {
      if (recordTimer) clearTimeout(recordTimer);
      stopMic();
    });
  }

  if (kind === "webcam") {
    var camStream = null, camRaf = null, frameCount = 0, frameStart = 0;
    var setCamMsg = function (text) { $("camMsg").textContent = text; };
    var stopCam = function () {
      if (camRaf) cancelAnimationFrame(camRaf);
      if (camStream) camStream.getTracks().forEach(function (t) { t.stop(); });
      camStream = null;
      var video = $("camVideo");
      video.srcObject = null;
      $("camStart").disabled = false; $("camStop").disabled = true; $("camSnapshot").disabled = true;
    };
    var measureCam = function (ts) {
      if (!camStream) return;
      if (!frameStart) frameStart = ts;
      frameCount++;
      if (ts - frameStart >= 1000) {
        var video = $("camVideo");
        $("camReading").textContent = "Camera picture: " + (video.videoWidth || "?") + " by " +
          (video.videoHeight || "?") + " pixels, about " + frameCount + " frames per second in this browser.";
        frameCount = 0; frameStart = ts;
      }
      camRaf = requestAnimationFrame(measureCam);
    };
    $("camStart").addEventListener("click", function () {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCamMsg("This browser does not expose camera access. Try a current Chrome, Edge, Firefox or Safari over HTTPS.");
        return;
      }
      setCamMsg("Waiting for camera permission. Choose Allow in the browser prompt.");
      navigator.mediaDevices.getUserMedia({ video: true, audio: false }).then(function (stream) {
        camStream = stream;
        var video = $("camVideo");
        video.srcObject = stream;
        video.play();
        $("camStart").disabled = true; $("camStop").disabled = false; $("camSnapshot").disabled = false;
        setCamMsg("Camera is on, only in this tab. Video is not uploaded. Press Stop camera when finished.");
        camRaf = requestAnimationFrame(measureCam);
      }).catch(function (err) {
        setCamMsg(err && err.name === "NotAllowedError"
          ? "Permission was denied. Click the site settings or lock icon in the address bar, allow Camera, then press Start again. In Windows, check Settings, Privacy and security, Camera."
          : "No camera could be started. Close Teams, Zoom or other apps using it, check the privacy shutter, then try again.");
      });
    });
    $("camStop").addEventListener("click", function () {
      stopCam();
      setCamMsg("Camera stopped. The camera light should turn off.");
      $("camReading").textContent = "Resolution and frame rate will appear here after the camera starts.";
    });
    $("camMirror").addEventListener("change", function () {
      $("camVideo").style.transform = $("camMirror").checked ? "scaleX(-1)" : "";
    });
    $("camSnapshot").addEventListener("click", function () {
      var video = $("camVideo");
      if (!video.videoWidth) { setCamMsg("Start the camera first, then take a snapshot."); return; }
      var canvas = document.createElement("canvas");
      canvas.width = video.videoWidth; canvas.height = video.videoHeight;
      var ctx = canvas.getContext("2d");
      if ($("camMirror").checked) { ctx.translate(canvas.width, 0); ctx.scale(-1, 1); }
      ctx.drawImage(video, 0, 0);
      canvas.toBlob(function (blob) { if (blob) download(blob, "webcam-snapshot.png"); }, "image/png");
    });
    window.addEventListener("pagehide", stopCam);
  }
})();
