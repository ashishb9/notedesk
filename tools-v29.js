/* NoteDesk Version 29 tools: IPv6 planner, JSON diff, JSON schema
   validation, and opt-in local handoff between data tools.
   Everything runs locally. Handoff uses sessionStorage only after the
   visitor presses Send, and the receiving tool only loads after the
   visitor presses Load. Nothing is sent to a server. */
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
    var ndMain = document.querySelector("main[data-tool]");
    var ndKind = ndMain ? ndMain.getAttribute("data-tool") : "";
    (ndKind === "jsondiff" || ndKind === "jsonschema" ? document.querySelectorAll("[data-copy-target]") : []).forEach(function (btn) {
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


  /* ---------- IPv6 ---------- */
  function parseIPv6(text) {
    var s = String(text || "").trim().toLowerCase();
    if (!s) return null;
    var zone = s.indexOf("%");
    if (zone !== -1) s = s.slice(0, zone);
    if (s.indexOf(".") !== -1) {
      var lastColon = s.lastIndexOf(":");
      if (lastColon === -1) return null;
      var v4 = s.slice(lastColon + 1).split(".");
      if (v4.length !== 4) return null;
      var nums = v4.map(Number);
      if (nums.some(function (n) { return !Number.isInteger(n) || n < 0 || n > 255; })) return null;
      s = s.slice(0, lastColon + 1) +
        ((nums[0] << 8) | nums[1]).toString(16) + ":" +
        ((nums[2] << 8) | nums[3]).toString(16);
    }
    var halves = s.split("::");
    if (halves.length > 2) return null;
    function part(p) {
      if (p === "") return [];
      var groups = p.split(":");
      for (var i = 0; i < groups.length; i++) {
        if (!/^[0-9a-f]{1,4}$/.test(groups[i])) return null;
      }
      return groups.map(function (g) { return parseInt(g, 16); });
    }
    var left = part(halves[0]);
    if (left === null) return null;
    var groups;
    if (halves.length === 2) {
      var right = part(halves[1]);
      if (right === null || left.length + right.length > 7) return null;
      groups = left.concat(new Array(8 - left.length - right.length).fill(0), right);
    } else {
      if (left.length !== 8) return null;
      groups = left;
    }
    var value = 0n;
    groups.forEach(function (g) { value = (value << 16n) | BigInt(g); });
    return value;
  }
  function formatIPv6(value) {
    var groups = [];
    for (var i = 7; i >= 0; i--) groups.push(Number((value >> BigInt(i * 16)) & 0xffffn));
    var bestStart = -1, bestLen = 0, curStart = -1, curLen = 0;
    groups.forEach(function (g, i) {
      if (g === 0) { if (curStart === -1) { curStart = i; curLen = 1; } else curLen++; }
      else { curStart = -1; curLen = 0; }
      if (curLen > bestLen) { bestLen = curLen; bestStart = curStart; }
    });
    var hex = groups.map(function (g) { return g.toString(16); });
    if (bestLen < 2) return hex.join(":");
    return hex.slice(0, bestStart).join(":") + "::" + hex.slice(bestStart + bestLen).join(":");
  }
  function ipv6Plan(addressText, prefix, newPrefix, count) {
    var addr = parseIPv6(addressText);
    if (addr === null) return { error: "That is not a valid IPv6 address. Try something like 2001:db8:abcd::1." };
    prefix = Number(prefix); newPrefix = Number(newPrefix); count = Number(count);
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > 128) return { error: "Prefix must be a whole number from 0 to 128." };
    if (!Number.isInteger(newPrefix) || newPrefix < prefix || newPrefix > 128) return { error: "New prefix must be between the current prefix and 128." };
    if (!Number.isInteger(count) || count < 1 || count > 256) return { error: "Show between 1 and 256 subnets." };
    var hostBits = BigInt(128 - prefix);
    var mask = prefix === 0 ? 0n : ((1n << BigInt(prefix)) - 1n) << hostBits;
    var network = addr & mask;
    var last = network | ((1n << hostBits) - 1n);
    var subnetBits = newPrefix - prefix;
    var totalSubnets = 1n << BigInt(subnetBits);
    var subnetSize = 1n << BigInt(128 - newPrefix);
    var rows = [];
    var show = Math.min(count, Number(totalSubnets > 256n ? 256n : totalSubnets));
    for (var i = 0; i < show; i++) {
      var start = network + BigInt(i) * subnetSize;
      rows.push({
        cidr: formatIPv6(start) + "/" + newPrefix,
        first: formatIPv6(start),
        last: formatIPv6(start + subnetSize - 1n)
      });
    }
    var type = "Global unicast";
    if ((addr >> 120n) === 0xffn) type = "Multicast";
    else if ((addr >> 118n) === 0x3fan) type = "Link local";
    else if ((addr >> 121n) === 0x7en) type = "Unique local";
    else if (addr === 1n) type = "Loopback";
    else if (addr === 0n) type = "Unspecified";
    else if ((addr >> 96n) === 0x20010db8n) type = "Documentation (example range)";
    return {
      network: formatIPv6(network) + "/" + prefix,
      first: formatIPv6(network), last: formatIPv6(last),
      expanded: formatIPv6(addr), type: type,
      addresses: (1n << hostBits).toString(),
      subnetBits: subnetBits, totalSubnets: totalSubnets.toString(),
      rows: rows, truncated: totalSubnets > BigInt(show)
    };
  }

  /* ---------- JSON structural diff ---------- */
  function jsonType(v) {
    if (v === null) return "null";
    if (Array.isArray(v)) return "array";
    return typeof v;
  }
  function shortVal(v) {
    var s = JSON.stringify(v);
    if (s === undefined) s = String(v);
    return s.length > 90 ? s.slice(0, 87) + "..." : s;
  }
  function diffJson(a, b, path, out) {
    path = path || "$"; out = out || [];
    if (out.length >= 500) return out;
    var ta = jsonType(a), tb = jsonType(b);
    if (ta !== tb) { out.push({ path: path, kind: "type changed", from: shortVal(a), to: shortVal(b) }); return out; }
    if (ta === "object") {
      var keys = {};
      Object.keys(a).forEach(function (k) { keys[k] = true; });
      Object.keys(b).forEach(function (k) { keys[k] = true; });
      Object.keys(keys).sort().forEach(function (k) {
        var p = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k) ? path + "." + k : path + "[" + JSON.stringify(k) + "]";
        if (!Object.prototype.hasOwnProperty.call(a, k)) out.push({ path: p, kind: "added", to: shortVal(b[k]) });
        else if (!Object.prototype.hasOwnProperty.call(b, k)) out.push({ path: p, kind: "removed", from: shortVal(a[k]) });
        else diffJson(a[k], b[k], p, out);
      });
      return out;
    }
    if (ta === "array") {
      var n = Math.max(a.length, b.length);
      for (var i = 0; i < n; i++) {
        if (i >= a.length) out.push({ path: path + "[" + i + "]", kind: "added", to: shortVal(b[i]) });
        else if (i >= b.length) out.push({ path: path + "[" + i + "]", kind: "removed", from: shortVal(a[i]) });
        else diffJson(a[i], b[i], path + "[" + i + "]", out);
      }
      return out;
    }
    if (a !== b) out.push({ path: path, kind: "changed", from: shortVal(a), to: shortVal(b) });
    return out;
  }

  /* ---------- JSON schema subset ---------- */
  function schemaErrors(data, schema, path, root, out, depth) {
    path = path || "$"; root = root || schema; out = out || []; depth = depth || 0;
    if (out.length >= 200 || depth > 60) return out;
    if (schema === true || schema === undefined) return out;
    if (schema === false) { out.push(path + ": not allowed here."); return out; }
    if (typeof schema !== "object" || schema === null || Array.isArray(schema)) {
      out.push(path + ": schema at this point is not an object."); return out;
    }
    if (typeof schema.$ref === "string") {
      var m = schema.$ref.match(/^#\/(\$defs|definitions)\/([^/]+)$/);
      if (!m) { out.push(path + ": only local $defs references are supported, not " + schema.$ref + "."); return out; }
      var target = root[m[1]] && root[m[1]][decodeURIComponent(m[2].replace(/~1/g, "/").replace(/~0/g, "~"))];
      if (!target) { out.push(path + ": reference " + schema.$ref + " was not found in the schema."); return out; }
      return schemaErrors(data, target, path, root, out, depth + 1);
    }
    if (schema.const !== undefined && JSON.stringify(data) !== JSON.stringify(schema.const)) {
      out.push(path + ": must equal " + shortVal(schema.const) + ".");
    }
    if (Array.isArray(schema.enum) && !schema.enum.some(function (e) { return JSON.stringify(e) === JSON.stringify(data); })) {
      out.push(path + ": must be one of " + schema.enum.map(shortVal).join(", ") + ".");
    }
    var types = schema.type ? (Array.isArray(schema.type) ? schema.type : [schema.type]) : null;
    if (types) {
      var actual = jsonType(data);
      var ok = types.some(function (t) {
        return t === actual || (t === "integer" && actual === "number" && Number.isInteger(data)) ||
          (t === "number" && actual === "number");
      });
      if (!ok) { out.push(path + ": expected " + types.join(" or ") + ", found " + actual + "."); return out; }
    }
    if (typeof data === "number") {
      if (schema.minimum !== undefined && data < schema.minimum) out.push(path + ": must be at least " + schema.minimum + ".");
      if (schema.maximum !== undefined && data > schema.maximum) out.push(path + ": must be at most " + schema.maximum + ".");
      if (schema.exclusiveMinimum !== undefined && data <= schema.exclusiveMinimum) out.push(path + ": must be greater than " + schema.exclusiveMinimum + ".");
      if (schema.exclusiveMaximum !== undefined && data >= schema.exclusiveMaximum) out.push(path + ": must be less than " + schema.exclusiveMaximum + ".");
      if (schema.multipleOf && Math.abs(data / schema.multipleOf - Math.round(data / schema.multipleOf)) > 1e-9) {
        out.push(path + ": must be a multiple of " + schema.multipleOf + ".");
      }
    }
    if (typeof data === "string") {
      if (schema.minLength !== undefined && data.length < schema.minLength) out.push(path + ": must be at least " + schema.minLength + " characters.");
      if (schema.maxLength !== undefined && data.length > schema.maxLength) out.push(path + ": must be at most " + schema.maxLength + " characters.");
      if (schema.pattern) {
        try { if (!new RegExp(schema.pattern).test(data)) out.push(path + ": does not match pattern " + schema.pattern + "."); }
        catch (e) { out.push(path + ": schema pattern is not a valid regular expression."); }
      }
      if (schema.format === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data)) out.push(path + ": is not a valid email address.");
      if (schema.format === "uri" || schema.format === "url") {
        try { new URL(data); } catch (e) { out.push(path + ": is not a valid URL."); }
      }
      if (schema.format === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(data)) out.push(path + ": must be a date like 2026-12-30.");
      if (schema.format === "date-time" && isNaN(Date.parse(data))) out.push(path + ": must be a date and time value.");
    }
    if (Array.isArray(data)) {
      if (schema.minItems !== undefined && data.length < schema.minItems) out.push(path + ": must have at least " + schema.minItems + " items.");
      if (schema.maxItems !== undefined && data.length > schema.maxItems) out.push(path + ": must have at most " + schema.maxItems + " items.");
      if (schema.uniqueItems) {
        var seen = {};
        data.forEach(function (item) {
          var key = JSON.stringify(item);
          if (seen[key]) out.push(path + ": items must be unique, " + shortVal(item) + " repeats.");
          seen[key] = true;
        });
      }
      if (schema.items) data.forEach(function (item, i) {
        schemaErrors(item, schema.items, path + "[" + i + "]", root, out, depth + 1);
      });
    }
    if (jsonType(data) === "object") {
      (schema.required || []).forEach(function (k) {
        if (!Object.prototype.hasOwnProperty.call(data, k)) out.push(path + ": missing required property " + JSON.stringify(k) + ".");
      });
      var props = schema.properties || {};
      Object.keys(data).forEach(function (k) {
        var p = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k) ? path + "." + k : path + "[" + JSON.stringify(k) + "]";
        if (props[k]) schemaErrors(data[k], props[k], p, root, out, depth + 1);
        else if (schema.additionalProperties === false) out.push(p + ": additional property is not allowed.");
        else if (schema.additionalProperties && typeof schema.additionalProperties === "object") {
          schemaErrors(data[k], schema.additionalProperties, p, root, out, depth + 1);
        }
      });
      if (schema.minProperties !== undefined && Object.keys(data).length < schema.minProperties) out.push(path + ": must have at least " + schema.minProperties + " properties.");
      if (schema.maxProperties !== undefined && Object.keys(data).length > schema.maxProperties) out.push(path + ": must have at most " + schema.maxProperties + " properties.");
    }
    ["allOf", "anyOf", "oneOf"].forEach(function (kw) {
      if (!Array.isArray(schema[kw])) return;
      var results = schema[kw].map(function (sub) { return schemaErrors(data, sub, path, root, [], depth + 1); });
      if (kw === "allOf") results.forEach(function (r) { r.forEach(function (e) { out.push(e); }); });
      if (kw === "anyOf" && !results.some(function (r) { return r.length === 0; })) out.push(path + ": does not match any of the anyOf schemas.");
      if (kw === "oneOf") {
        var passes = results.filter(function (r) { return r.length === 0; }).length;
        if (passes !== 1) out.push(path + ": must match exactly one oneOf schema, it matches " + passes + ".");
      }
    });
    if (schema.not && schemaErrors(data, schema.not, path, root, [], depth + 1).length === 0) {
      out.push(path + ": must not match the not schema.");
    }
    return out;
  }

  var api = { parseIPv6: parseIPv6, formatIPv6: formatIPv6, ipv6Plan: ipv6Plan,
    diffJson: diffJson, schemaErrors: schemaErrors };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof document === "undefined") return;

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s).replace(/[&<>\"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  var main = document.querySelector("main[data-tool]");
  var kind = main ? main.getAttribute("data-tool") : "";

  /* ---------- opt-in local handoff ---------- */
  var HANDOFF_KEY = "notedesk-handoff";
  var HANDOFF_TARGETS = {
    json: { label: "JSON Formatter", href: "json-formatter.html", input: "jsonIn" },
    yaml: { label: "YAML and JSON Converter", href: "yaml-json-converter.html", input: "yamlInput" },
    csv: { label: "CSV to JSON Converter", href: "csv-to-json-converter.html", input: "csvInput" },
    jsoncsv: { label: "JSON to CSV Converter", href: "json-to-csv-converter.html", input: "jsonCsvInput" },
    jsondiff: { label: "JSON Diff", href: "json-diff.html", input: "diffLeft" },
    jsonschema: { label: "JSON Schema Validator", href: "json-schema-validator.html", input: "schemaData" }
  };
  function currentHandoffFormat() {
    return { json: "json", yamljson: "yaml", jsoncsv: "csv", csvjson: "json",
      jsondiff: "json", jsonschema: "json" }[kind] || null;
  }
  function currentOutputText() {
    var ids = { json: "jsonOut", yamljson: "yamlOutput", jsoncsv: "jsonCsvOutput",
      csvjson: "csvOutput", jsondiff: "diffOut", jsonschema: "schemaOut" };
    var el = ids[kind] && $(ids[kind]);
    return el ? (el.value !== undefined ? el.value : el.textContent) : "";
  }
  function wireHandoff() {
    var panel = document.querySelector(".tool-panel");
    if (!panel || !currentHandoffFormat()) return;
    var box = document.createElement("div");
    box.className = "handoff-box";
    var options = Object.keys(HANDOFF_TARGETS)
      .filter(function (k) { return HANDOFF_TARGETS[k].href !== location.pathname.split("/").pop(); })
      .map(function (k) { return '<option value="' + k + '">' + esc(HANDOFF_TARGETS[k].label) + "</option>"; })
      .join("");
    box.innerHTML = '<h2 class="handoff-title">Send result to another tool</h2>' +
      '<p class="muted">Optional. Only when you press Send, the result above is kept in this browser tab session and offered on the next tool. Nothing is uploaded.</p>' +
      '<div class="handoff-row"><label for="handoffTarget">Destination</label>' +
      '<select id="handoffTarget">' + options + "</select>" +
      '<button class="btn btn-ghost-dark" type="button" id="handoffSend">Send result</button></div>' +
      '<p class="muted" id="handoffMsg" aria-live="polite"></p>';
    panel.appendChild(box);
    $("handoffSend").addEventListener("click", function () {
      var text = currentOutputText();
      var msg = $("handoffMsg");
      if (!text || !text.trim()) { msg.textContent = "Run the tool first, there is no result to send yet."; return; }
      if (text.length > 500000) { msg.textContent = "That result is too large to hand off in the browser. Download or copy it instead."; return; }
      var target = HANDOFF_TARGETS[$("handoffTarget").value];
      try {
        sessionStorage.setItem(HANDOFF_KEY, JSON.stringify({
          format: currentHandoffFormat(), text: text,
          from: document.title.replace(" | NoteDesk", ""), target: $("handoffTarget").value
        }));
      } catch (e) { msg.textContent = "This browser blocked session storage, so handoff is unavailable. Copy the result instead."; return; }
      location.href = target.href;
    });
    var incoming = null;
    try { incoming = JSON.parse(sessionStorage.getItem(HANDOFF_KEY) || "null"); } catch (e) {}
    var myKey = Object.keys(HANDOFF_TARGETS).filter(function (k) {
      return HANDOFF_TARGETS[k].href === location.pathname.split("/").pop();
    })[0];
    if (incoming && incoming.target === myKey && incoming.text) {
      var banner = document.createElement("div");
      banner.className = "callout handoff-banner";
      banner.innerHTML = "<p>Data was sent here from " + esc(incoming.from || "another tool") +
        " (" + esc(incoming.format || "text") + ", " + incoming.text.length + " characters). " +
        "It is only in this tab session.</p>" +
        '<div class="tree-actions"><button class="btn btn-primary" type="button" id="handoffLoad">Load it into this tool</button>' +
        '<button class="btn btn-ghost-dark" type="button" id="handoffDiscard">Discard</button></div>';
      panel.insertBefore(banner, panel.firstChild.nextSibling);
      $("handoffLoad").addEventListener("click", function () {
        var input = $(HANDOFF_TARGETS[myKey].input);
        if (input) {
          input.value = incoming.text;
          input.dispatchEvent(new Event("input", { bubbles: true }));
          input.focus();
        }
        try { sessionStorage.removeItem(HANDOFF_KEY); } catch (e) {}
        banner.remove();
      });
      $("handoffDiscard").addEventListener("click", function () {
        try { sessionStorage.removeItem(HANDOFF_KEY); } catch (e) {}
        banner.remove();
      });
    }
  }

  /* ---------- IPv6 planner wiring ---------- */
  if (kind === "ipv6") {
    var runV6 = function () {
      var r = ipv6Plan($("v6Addr").value, $("v6Prefix").value, $("v6NewPrefix").value, $("v6Count").value);
      var out = $("v6Out"), msg = $("v6Msg");
      if (r.error) { msg.textContent = r.error; msg.className = "form-error"; out.innerHTML = ""; return; }
      msg.textContent = "Plan ready. " + r.totalSubnets + " subnets of /" + $("v6NewPrefix").value +
        " fit inside " + r.network + (r.truncated ? ", showing the first " + r.rows.length + "." : ".");
      msg.className = "form-success";
      var html = '<div class="result-table-wrap"><table class="result-table"><tbody>' +
        "<tr><th>Network</th><td><code>" + esc(r.network) + "</code></td></tr>" +
        "<tr><th>First address</th><td><code>" + esc(r.first) + "</code></td></tr>" +
        "<tr><th>Last address</th><td><code>" + esc(r.last) + "</code></td></tr>" +
        "<tr><th>Address type</th><td>" + esc(r.type) + "</td></tr>" +
        "<tr><th>Addresses in prefix</th><td>" + esc(r.addresses) + "</td></tr>" +
        "<tr><th>Subnet bits borrowed</th><td>" + r.subnetBits + "</td></tr></tbody></table></div>";
      html += '<h2 class="handoff-title">Subnets</h2><div class="result-table-wrap"><table class="result-table">' +
        "<thead><tr><th>Subnet</th><th>First</th><th>Last</th></tr></thead><tbody>" +
        r.rows.map(function (row) {
          return "<tr><td><code>" + esc(row.cidr) + "</code></td><td><code>" + esc(row.first) +
            "</code></td><td><code>" + esc(row.last) + "</code></td></tr>";
        }).join("") + "</tbody></table></div>";
      out.innerHTML = html;
    };
    ["v6Addr", "v6Prefix", "v6NewPrefix", "v6Count"].forEach(function (id) {
      $(id).addEventListener("input", runV6);
    });
    $("v6Sample").addEventListener("click", function () {
      $("v6Addr").value = "2001:db8:abcd::1"; $("v6Prefix").value = "48";
      $("v6NewPrefix").value = "64"; $("v6Count").value = "8"; runV6();
    });
    runV6();
  }

  /* ---------- JSON diff wiring ---------- */
  if (kind === "jsondiff") {
    var runDiff = function () {
      var msg = $("diffMsg"), out = $("diffOut");
      var a, b;
      try { a = JSON.parse($("diffLeft").value); }
      catch (e) { msg.textContent = "Left JSON is invalid: " + e.message; msg.className = "form-error"; out.value = ""; return; }
      try { b = JSON.parse($("diffRight").value); }
      catch (e) { msg.textContent = "Right JSON is invalid: " + e.message; msg.className = "form-error"; out.value = ""; return; }
      var changes = diffJson(a, b);
      if (!changes.length) {
        msg.textContent = "No structural differences. Key order and formatting do not count.";
        msg.className = "form-success"; out.value = "Identical structure and values."; return;
      }
      msg.textContent = changes.length + (changes.length === 1 ? " difference" : " differences") + " found.";
      msg.className = "form-success";
      out.value = changes.map(function (c) {
        if (c.kind === "added") return "+ " + c.path + " added: " + c.to;
        if (c.kind === "removed") return "- " + c.path + " removed: " + c.from;
        return "~ " + c.path + " " + c.kind + ": " + c.from + " -> " + c.to;
      }).join("\n");
    };
    $("diffRun").addEventListener("click", runDiff);
    $("diffSwap").addEventListener("click", function () {
      var t = $("diffLeft").value; $("diffLeft").value = $("diffRight").value;
      $("diffRight").value = t; runDiff();
    });
    runDiff();
  }

  /* ---------- JSON schema wiring ---------- */
  if (kind === "jsonschema") {
    var runSchema = function () {
      var msg = $("schemaMsg"), out = $("schemaOut");
      var data, schema;
      try { data = JSON.parse($("schemaData").value); }
      catch (e) { msg.textContent = "Data JSON is invalid: " + e.message; msg.className = "form-error"; out.value = ""; return; }
      try { schema = JSON.parse($("schemaInput").value); }
      catch (e) { msg.textContent = "Schema JSON is invalid: " + e.message; msg.className = "form-error"; out.value = ""; return; }
      var errors = schemaErrors(data, schema);
      if (!errors.length) {
        msg.textContent = "Valid. The data matches the schema checks this tool supports.";
        msg.className = "form-success"; out.value = "Valid against the schema.";
      } else {
        msg.textContent = errors.length + (errors.length === 1 ? " problem" : " problems") + " found.";
        msg.className = "form-error";
        out.value = errors.map(function (e, i) { return (i + 1) + ". " + e; }).join("\n");
      }
    };
    $("schemaRun").addEventListener("click", runSchema);
    runSchema();
  }

  wireHandoff();
})();
