/* NoteDesk tools. All client side. Pure helpers are exported for tests. */
(function () {
  "use strict";

  /* ---------- pure helpers ---------- */
  function ipToInt(ip) {
    var parts = String(ip).trim().split(".");
    if (parts.length !== 4) return null;
    var n = 0;
    for (var i = 0; i < 4; i++) {
      if (!/^\d{1,3}$/.test(parts[i])) return null;
      var v = Number(parts[i]);
      if (v > 255) return null;
      n = n * 256 + v;
    }
    return n >>> 0;
  }
  function intToIp(n) {
    return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join(".");
  }
  function maskToCidr(mask) {
    var m = ipToInt(mask);
    if (m === null) return null;
    var bits = m.toString(2).padStart(32, "0");
    if (!/^1*0*$/.test(bits)) return null;
    return bits.indexOf("0") === -1 ? 32 : bits.indexOf("0");
  }
  function subnetCalc(ip, cidr) {
    var addr = ipToInt(ip);
    if (addr === null || cidr < 0 || cidr > 32 || Math.floor(cidr) !== cidr) return null;
    var mask = cidr === 0 ? 0 : (0xffffffff << (32 - cidr)) >>> 0;
    var network = (addr & mask) >>> 0;
    var broadcast = (network | (~mask >>> 0)) >>> 0;
    var total = Math.pow(2, 32 - cidr);
    var usable = cidr >= 31 ? total : total - 2;
    var first = cidr >= 31 ? network : (network + 1) >>> 0;
    var last = cidr >= 31 ? broadcast : (broadcast - 1) >>> 0;
    function bin(n) {
      return [24, 16, 8, 0].map(function (s) {
        return ((n >>> s) & 255).toString(2).padStart(8, "0");
      }).join(".");
    }
    return {
      ip: intToIp(addr), cidr: cidr, netmask: intToIp(mask),
      wildcard: intToIp((~mask) >>> 0), network: intToIp(network),
      broadcast: intToIp(broadcast), firstHost: intToIp(first),
      lastHost: intToIp(last), totalAddresses: total, usableHosts: usable,
      ipBinary: bin(addr), maskBinary: bin(mask), networkBinary: bin(network),
      isPrivate: /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(intToIp(addr))
    };
  }

  function parseCronField(field, min, max) {
    var values = {};
    var parts = String(field).split(",");
    for (var i = 0; i < parts.length; i++) {
      var part = parts[i].trim();
      var step = 1, range = part;
      if (part.indexOf("/") !== -1) {
        var sp = part.split("/");
        range = sp[0]; step = Number(sp[1]);
        if (!step || step < 1) return null;
      }
      var lo, hi;
      if (range === "*") { lo = min; hi = max; }
      else if (range.indexOf("-") !== -1) {
        var rp = range.split("-"); lo = Number(rp[0]); hi = Number(rp[1]);
      } else { lo = hi = Number(range); }
      if (isNaN(lo) || isNaN(hi) || lo < min || hi > max || lo > hi) return null;
      for (var v = lo; v <= hi; v += step) values[v] = true;
    }
    return Object.keys(values).map(Number).sort(function (a, b) { return a - b; });
  }
  function parseCron(expr) {
    var f = String(expr).trim().split(/\s+/);
    if (f.length !== 5) return null;
    var minute = parseCronField(f[0], 0, 59);
    var hour = parseCronField(f[1], 0, 23);
    var dom = parseCronField(f[2], 1, 31);
    var month = parseCronField(f[3], 1, 12);
    var dowRaw = parseCronField(f[4], 0, 7);
    if (!minute || !hour || !dom || !month || !dowRaw) return null;
    var dow = [];
    dowRaw.forEach(function (d) { var v = d % 7; if (dow.indexOf(v) === -1) dow.push(v); });
    return { minute: minute, hour: hour, dom: dom, month: month, dow: dow,
      domRestricted: f[2] !== "*", dowRestricted: f[4] !== "*" };
  }
  function cronMatches(c, d) {
    if (c.minute.indexOf(d.getMinutes()) === -1) return false;
    if (c.hour.indexOf(d.getHours()) === -1) return false;
    if (c.month.indexOf(d.getMonth() + 1) === -1) return false;
    var domOk = c.dom.indexOf(d.getDate()) !== -1;
    var dowOk = c.dow.indexOf(d.getDay()) !== -1;
    if (c.domRestricted && c.dowRestricted) return domOk || dowOk;
    if (c.domRestricted) return domOk;
    if (c.dowRestricted) return dowOk;
    return true;
  }
  function cronNext(expr, count, from) {
    var c = parseCron(expr);
    if (!c) return null;
    var out = [];
    var d = new Date((from || new Date()).getTime());
    d.setSeconds(0, 0);
    d = new Date(d.getTime() + 60000);
    var limit = 60 * 24 * 366 * 4;
    for (var i = 0; i < limit && out.length < count; i++) {
      if (cronMatches(c, d)) out.push(new Date(d.getTime()));
      d = new Date(d.getTime() + 60000);
    }
    return out;
  }
  function cronDescribe(expr) {
    var c = parseCron(expr);
    if (!c) return null;
    var days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    var months = ["", "January", "February", "March", "April", "May", "June", "July",
      "August", "September", "October", "November", "December"];
    function list(vals, names) {
      return vals.map(function (v) { return names ? names[v] : v; }).join(", ");
    }
    var f = String(expr).trim().split(/\s+/);
    var time;
    if (f[0] === "*" && f[1] === "*") time = "Every minute";
    else if (f[1] === "*") time = "At minute " + list(c.minute) + " of every hour";
    else if (f[0] === "*") time = "Every minute of hour " + list(c.hour);
    else time = "At " + c.hour.map(function (h) {
      return c.minute.map(function (m) {
        return String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0");
      }).join(", ");
    }).join(", ");
    var parts = [time];
    if (c.domRestricted) parts.push("on day " + list(c.dom) + " of the month");
    if (f[3] !== "*") parts.push("in " + list(c.month, months));
    if (c.dowRestricted) parts.push("on " + list(c.dow, days));
    if (c.domRestricted && c.dowRestricted) {
      return time + ", when either the day of month (" + list(c.dom) +
        ") or the weekday (" + list(c.dow, days) + ") matches" +
        (f[3] !== "*" ? ", in " + list(c.month, months) : "");
    }
    return parts.join(", ");
  }

  function chmodCalc(bits) {
    // bits: array of 9 booleans rwx rwx rwx
    var groups = [0, 1, 2].map(function (g) {
      var v = (bits[g * 3] ? 4 : 0) + (bits[g * 3 + 1] ? 2 : 0) + (bits[g * 3 + 2] ? 1 : 0);
      var sym = (bits[g * 3] ? "r" : "-") + (bits[g * 3 + 1] ? "w" : "-") + (bits[g * 3 + 2] ? "x" : "-");
      return { value: v, symbol: sym };
    });
    return {
      octal: groups.map(function (g) { return g.value; }).join(""),
      symbolic: groups.map(function (g) { return g.symbol; }).join("")
    };
  }

  function raidCalc(level, disks, sizeGB) {
    level = String(level); disks = Number(disks); sizeGB = Number(sizeGB);
    if (!disks || disks < 1 || !sizeGB || sizeGB <= 0) return { error: "Enter a disk count and a disk size above zero." };
    var usableDisks, tolerance, note;
    if (level === "0") { usableDisks = disks; tolerance = 0; note = "Striped, no redundancy. One disk failure loses the array."; }
    else if (level === "1") {
      if (disks < 2) return { error: "RAID 1 needs at least 2 disks." };
      usableDisks = 1; tolerance = disks - 1; note = "Mirrored. Every disk holds a full copy.";
    } else if (level === "5") {
      if (disks < 3) return { error: "RAID 5 needs at least 3 disks." };
      usableDisks = disks - 1; tolerance = 1; note = "Single parity. Survives one disk failure.";
    } else if (level === "6") {
      if (disks < 4) return { error: "RAID 6 needs at least 4 disks." };
      usableDisks = disks - 2; tolerance = 2; note = "Double parity. Survives two disk failures.";
    } else if (level === "10") {
      if (disks < 4 || disks % 2 !== 0) return { error: "RAID 10 needs an even number of disks, at least 4." };
      usableDisks = disks / 2; tolerance = 1;
      note = "Mirrored pairs, striped. Survives one failure per mirror pair, so sometimes more than one disk.";
    } else return { error: "Unknown RAID level." };
    return {
      rawGB: disks * sizeGB, usableGB: usableDisks * sizeGB,
      efficiency: Math.round((usableDisks / disks) * 100),
      faultTolerance: tolerance, note: note
    };
  }

  function transferCalc(size, sizeUnit, speed, speedUnit) {
    var sizeBits = { KB: 8e3, MB: 8e6, GB: 8e9, TB: 8e12, KiB: 8192, MiB: 8388608, GiB: 8589934592 };
    var speedBits = { Kbps: 1e3, Mbps: 1e6, Gbps: 1e9, "KB/s": 8e3, "MB/s": 8e6, "GB/s": 8e9 };
    if (!(size > 0) || !(speed > 0) || !sizeBits[sizeUnit] || !speedBits[speedUnit]) return null;
    var seconds = (size * sizeBits[sizeUnit]) / (speed * speedBits[speedUnit]);
    return { seconds: seconds, human: humanTime(seconds) };
  }
  function humanTime(seconds) {
    if (seconds < 1) return "under a second";
    var units = [["day", 86400], ["hour", 3600], ["minute", 60], ["second", 1]];
    var parts = [], rest = Math.round(seconds);
    units.forEach(function (u) {
      var v = Math.floor(rest / u[1]);
      if (v > 0 && parts.length < 2) { parts.push(v + " " + u[0] + (v === 1 ? "" : "s")); rest -= v * u[1]; }
    });
    return parts.join(", ") || "under a second";
  }

  function passwordEntropy(length, poolSize) {
    if (!length || poolSize < 2) return 0;
    return Math.round(length * (Math.log(poolSize) / Math.log(2)));
  }

  function makeUuid(bytes) {
    if (!bytes || bytes.length !== 16) return null;
    var b = [];
    for (var i = 0; i < 16; i++) {
      var v = Number(bytes[i]);
      if (!isFinite(v) || v < 0 || v > 255 || Math.floor(v) !== v) return null;
      b.push(v);
    }
    b[6] = (b[6] & 0x0f) | 0x40; // version 4
    b[8] = (b[8] & 0x3f) | 0x80; // variant 10xx
    var hex = b.map(function (v) { return v.toString(16).padStart(2, "0"); }).join("");
    return hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-" + hex.slice(12, 16) +
      "-" + hex.slice(16, 20) + "-" + hex.slice(20);
  }
  function uuidV4() {
    var bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return makeUuid(bytes);
  }

  function base64Encode(str) {
    var bytes;
    if (typeof TextEncoder !== "undefined") bytes = new TextEncoder().encode(String(str));
    else {
      var utf8 = unescape(encodeURIComponent(String(str)));
      bytes = new Uint8Array(utf8.length);
      for (var i = 0; i < utf8.length; i++) bytes[i] = utf8.charCodeAt(i);
    }
    var binary = "";
    for (var j = 0; j < bytes.length; j += 0x8000) {
      binary += String.fromCharCode.apply(null, bytes.subarray(j, j + 0x8000));
    }
    return btoa(binary);
  }
  function base64Decode(str) {
    var clean = String(str).replace(/\s+/g, "");
    if (!clean) return "";
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(clean) || clean.length % 4 === 1) {
      throw new Error("That is not valid Base64. Check for stray characters or missing padding.");
    }
    while (clean.length % 4 !== 0) clean += "=";
    var binary;
    try { binary = atob(clean); }
    catch (e) { throw new Error("That is not valid Base64. Check for stray characters or missing padding."); }
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    if (typeof TextDecoder !== "undefined") {
      try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
      catch (e) { throw new Error("Decoded bytes are not valid UTF-8 text. The original may not have been text."); }
    }
    try { return decodeURIComponent(escape(binary)); }
    catch (e) { throw new Error("Decoded bytes are not valid UTF-8 text. The original may not have been text."); }
  }
  function urlEncode(str) { return encodeURIComponent(String(str)); }
  function urlDecode(str) { return decodeURIComponent(String(str)); }

  function detectEpochUnit(value) {
    // Current time is about 1.7e9 in seconds and 1.7e12 in milliseconds.
    return Math.abs(Number(value)) >= 1e11 ? "milliseconds" : "seconds";
  }
  function epochToParts(value, unit) {
    var n = Number(value);
    if (!isFinite(n)) return null;
    var used = unit === "seconds" || unit === "milliseconds" ? unit : detectEpochUnit(n);
    var ms = used === "milliseconds" ? n : n * 1000;
    var d = new Date(ms);
    if (isNaN(d.getTime())) return null;
    return {
      unit: used, milliseconds: Math.round(ms), seconds: Math.round(ms / 1000),
      iso: d.toISOString(), utc: d.toUTCString(), local: d.toLocaleString()
    };
  }

  function splitLines(text) {
    var s = String(text === null || text === undefined ? "" : text);
    if (s === "") return [];
    var lines = s.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
    if (lines.length && lines[lines.length - 1] === "") lines.pop();
    return lines;
  }
  function diffLines(a, b, options) {
    var ignoreWs = !!(options && options.ignoreWhitespace);
    var left = Array.isArray(a) ? a.slice() : splitLines(a);
    var right = Array.isArray(b) ? b.slice() : splitLines(b);
    var limit = 2000;
    if (left.length > limit || right.length > limit || left.length * right.length > limit * limit) {
      return { error: "That is too much text to compare here. Keep each side to " + limit +
        " lines or fewer, or split the text into sections.",
        ops: [], added: 0, removed: 0, unchanged: 0 };
    }
    function key(line) {
      return ignoreWs ? String(line).trim().replace(/\s+/g, " ") : String(line);
    }
    var n = left.length, m = right.length;
    var lcs = [];
    for (var i = 0; i <= n; i++) lcs.push(new Array(m + 1).fill(0));
    for (var x = n - 1; x >= 0; x--) {
      for (var y = m - 1; y >= 0; y--) {
        lcs[x][y] = key(left[x]) === key(right[y])
          ? lcs[x + 1][y + 1] + 1
          : Math.max(lcs[x + 1][y], lcs[x][y + 1]);
      }
    }
    var ops = [], added = 0, removed = 0, unchanged = 0;
    var p = 0, q = 0;
    while (p < n && q < m) {
      if (key(left[p]) === key(right[q])) {
        ops.push({ type: "same", text: String(right[q]) }); unchanged++; p++; q++;
      } else if (lcs[p + 1][q] >= lcs[p][q + 1]) {
        ops.push({ type: "remove", text: String(left[p]) }); removed++; p++;
      } else {
        ops.push({ type: "add", text: String(right[q]) }); added++; q++;
      }
    }
    while (p < n) { ops.push({ type: "remove", text: String(left[p]) }); removed++; p++; }
    while (q < m) { ops.push({ type: "add", text: String(right[q]) }); added++; q++; }
    return { ops: ops, added: added, removed: removed, unchanged: unchanged };
  }

  var api = { ipToInt: ipToInt, intToIp: intToIp, maskToCidr: maskToCidr,
    subnetCalc: subnetCalc, parseCron: parseCron, cronNext: cronNext,
    cronDescribe: cronDescribe, chmodCalc: chmodCalc, raidCalc: raidCalc,
    transferCalc: transferCalc, humanTime: humanTime, passwordEntropy: passwordEntropy,
    makeUuid: makeUuid, uuidV4: uuidV4, base64Encode: base64Encode,
    base64Decode: base64Decode, urlEncode: urlEncode, urlDecode: urlDecode,
    detectEpochUnit: detectEpochUnit, epochToParts: epochToParts,
    splitLines: splitLines, diffLines: diffLines };
  if (typeof module !== "undefined" && module.exports) { module.exports = api; }
  if (typeof document === "undefined") return;

  /* ---------- browser wiring ---------- */
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function copyText(text, btn) {
    var done = function () {
      if (btn) { var old = btn.textContent; btn.textContent = "Copied"; setTimeout(function () { btn.textContent = old; }, 1500); }
    };
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(done, done);
    else done();
  }
  document.querySelectorAll("[data-copy-target]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var el = $(btn.getAttribute("data-copy-target"));
      if (el) copyText(el.value !== undefined && el.tagName !== "DIV" ? el.value : el.textContent.trim(), btn);
    });
  });
  function rows(pairs) {
    return '<table class="result-table"><tbody>' + pairs.map(function (p) {
      return "<tr><th scope=\"row\">" + esc(p[0]) + "</th><td>" + esc(p[1]) + "</td></tr>";
    }).join("") + "</tbody></table>";
  }
  function fmt(n) { return Number(n).toLocaleString("en-IN"); }

  var tool = document.querySelector("[data-tool]");
  if (!tool) return;
  var kind = tool.getAttribute("data-tool");

  if (kind === "subnet") {
    var run = function () {
      var ip = $("subnetIp").value.trim();
      var cidrText = $("subnetCidr").value.trim().replace(/^\//, "");
      var cidr = /^\d{1,2}$/.test(cidrText) ? Number(cidrText) : maskToCidr(cidrText);
      var out = $("subnetOut");
      var r = cidr === null ? null : subnetCalc(ip, cidr);
      if (!r) { out.innerHTML = '<p class="form-error">Enter a valid IPv4 address and a prefix like 24, or a mask like 255.255.255.0.</p>'; return; }
      out.innerHTML = rows([
        ["IP address", r.ip + " /" + r.cidr + (r.isPrivate ? " (private range)" : "")],
        ["Network address", r.network], ["Broadcast address", r.broadcast],
        ["First usable host", r.firstHost], ["Last usable host", r.lastHost],
        ["Usable hosts", fmt(r.usableHosts)], ["Total addresses", fmt(r.totalAddresses)],
        ["Subnet mask", r.netmask], ["Wildcard mask", r.wildcard],
        ["IP in binary", r.ipBinary], ["Mask in binary", r.maskBinary],
        ["Network in binary", r.networkBinary]
      ]);
    };
    $("subnetForm").addEventListener("submit", function (e) { e.preventDefault(); run(); });
    run();
  }

  if (kind === "password") {
    var sets = {
      lower: "abcdefghijkmnpqrstuvwxyz", upper: "ABCDEFGHJKLMNPQRSTUVWXYZ",
      digits: "23456789", symbols: "!@#$%^&*()-_=+[]{}<>?"
    };
    var ambiguous = { lower: "lo", upper: "IO", digits: "01", symbols: "" };
    var generate = function () {
      var length = Math.min(128, Math.max(4, Number($("pwLength").value) || 16));
      $("pwLength").value = length;
      var pool = "", chosen = [];
      ["lower", "upper", "digits", "symbols"].forEach(function (k) {
        if ($("pw-" + k).checked) {
          var s = sets[k] + ($("pwAmbiguous").checked ? "" : ambiguous[k]);
          pool += s; chosen.push(s);
        }
      });
      var out = $("pwOut"), meta = $("pwMeta");
      if (!pool) { out.value = ""; meta.textContent = "Pick at least one character set."; return; }
      var rand = new Uint32Array(length);
      crypto.getRandomValues(rand);
      var chars = [];
      // Guarantee one character from each chosen set, then fill, then shuffle.
      chosen.forEach(function (s, i) { chars.push(s[rand[i] % s.length]); });
      for (var i = chars.length; i < length; i++) chars.push(pool[rand[i] % pool.length]);
      var shuf = new Uint32Array(length); crypto.getRandomValues(shuf);
      for (var j = length - 1; j > 0; j--) {
        var k = shuf[j] % (j + 1); var t = chars[j]; chars[j] = chars[k]; chars[k] = t;
      }
      out.value = chars.join("");
      var bits = passwordEntropy(length, pool.length);
      var label = bits < 40 ? "weak" : bits < 60 ? "fair" : bits < 80 ? "strong" : "very strong";
      meta.textContent = "About " + bits + " bits of entropy (" + label + "), from a pool of " + pool.length + " characters. Generated on this device only, nothing is sent anywhere.";
    };
    $("pwForm").addEventListener("submit", function (e) { e.preventDefault(); generate(); });
    $("pwForm").addEventListener("input", generate);
    generate();
  }

  if (kind === "powershell") {
    var tasks = {
      service: { label: "Service name", placeholder: "Spooler", build: function (v) { return "Get-Service -Name '" + v + "'"; } },
      restart: { label: "Service name", placeholder: "Spooler", build: function (v) { return "Restart-Service -Name '" + v + "' -Force"; } },
      ping: { label: "Host name or IP", placeholder: "8.8.8.8", build: function (v) { return "Test-NetConnection -ComputerName " + v; } },
      port: { label: "Host and port, like server01 443", placeholder: "server01 443", build: function (v) {
        var p = v.split(/\s+/); return "Test-NetConnection -ComputerName " + (p[0] || "server01") + " -Port " + (p[1] || "443");
      } },
      eventlog: { label: "Log name", placeholder: "System", build: function (v) {
        return "Get-WinEvent -LogName " + v + " -MaxEvents 50 | Format-Table TimeCreated, Id, LevelDisplayName, Message -Wrap";
      } },
      largefiles: { label: "Folder path", placeholder: "C:\\Users", build: function (v) {
        return "Get-ChildItem -Path '" + v + "' -Recurse -File -ErrorAction SilentlyContinue | Sort-Object Length -Descending | Select-Object -First 20 FullName, @{Name='SizeMB';Expression={[math]::Round($_.Length/1MB,1)}}";
      } },
      disk: { label: "Drive letter, or leave blank for all", placeholder: "C", build: function (v) {
        return v ? "Get-PSDrive -Name " + v.replace(/:$/, "") + " | Select-Object Name, @{Name='UsedGB';Expression={[math]::Round($_.Used/1GB,1)}}, @{Name='FreeGB';Expression={[math]::Round($_.Free/1GB,1)}}"
          : "Get-PSDrive -PSProvider FileSystem | Select-Object Name, @{Name='UsedGB';Expression={[math]::Round($_.Used/1GB,1)}}, @{Name='FreeGB';Expression={[math]::Round($_.Free/1GB,1)}}";
      } },
      process: { label: "Process name, or leave blank for top CPU", placeholder: "chrome", build: function (v) {
        return v ? "Get-Process -Name '" + v + "' | Sort-Object CPU -Descending | Select-Object -First 10 Id, ProcessName, CPU, WorkingSet64"
          : "Get-Process | Sort-Object CPU -Descending | Select-Object -First 10 Id, ProcessName, CPU, WorkingSet64";
      } },
      uptime: { label: "Computer name, or leave blank for this PC", placeholder: "", build: function (v) {
        return v ? "(Get-CimInstance Win32_OperatingSystem -ComputerName " + v + ").LastBootUpTime"
          : "(Get-CimInstance Win32_OperatingSystem).LastBootUpTime";
      } }
    };
    var buildPs = function () {
      var task = tasks[$("psTask").value];
      $("psLabel").textContent = task.label;
      $("psValue").placeholder = task.placeholder;
      var v = $("psValue").value.trim().replace(/'/g, "''");
      $("psOut").textContent = task.build(v || task.placeholder || "");
    };
    $("psTask").addEventListener("change", function () { $("psValue").value = ""; buildPs(); });
    $("psValue").addEventListener("input", buildPs);
    buildPs();
  }

  if (kind === "cron") {
    var fields = ["cronMinute", "cronHour", "cronDom", "cronMonth", "cronDow"];
    var runCron = function () {
      var expr = fields.map(function (id) { return $(id).value.trim() || "*"; }).join(" ");
      $("cronExpr").textContent = expr;
      var desc = cronDescribe(expr);
      var out = $("cronOut");
      if (!desc) { out.innerHTML = '<p class="form-error">That expression is not valid. Each field takes a number, a range like 1-5, a list like 1,3,5, a step like */15, or * for every.</p>'; return; }
      var next = cronNext(expr, 5);
      out.innerHTML = "<p><strong>" + esc(desc) + ".</strong></p>" +
        "<p class=\"muted\">Next 5 runs, in your local time:</p><ul class=\"plain-list\">" +
        next.map(function (d) { return "<li>" + esc(d.toLocaleString()) + "</li>"; }).join("") + "</ul>";
    };
    fields.forEach(function (id) { $(id).addEventListener("input", runCron); });
    document.querySelectorAll("[data-cron-preset]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var parts = btn.getAttribute("data-cron-preset").split(" ");
        fields.forEach(function (id, i) { $(id).value = parts[i]; });
        runCron();
      });
    });
    runCron();
  }

  if (kind === "chmod") {
    var boxes = Array.prototype.slice.call(document.querySelectorAll("[data-chmod]"));
    var runChmod = function () {
      var bits = boxes.map(function (b) { return b.checked; });
      var r = chmodCalc(bits);
      $("chmodOctal").textContent = r.octal;
      $("chmodSymbolic").textContent = r.symbolic;
      $("chmodCmd").textContent = "chmod " + r.octal + " filename";
    };
    boxes.forEach(function (b) { b.addEventListener("change", runChmod); });
    document.querySelectorAll("[data-chmod-preset]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var oct = btn.getAttribute("data-chmod-preset");
        boxes.forEach(function (b, i) {
          var digit = Number(oct[Math.floor(i / 3)]);
          b.checked = !!(digit & [4, 2, 1][i % 3]);
        });
        runChmod();
      });
    });
    runChmod();
  }

  if (kind === "json") {
    var process = function (mode) {
      var input = $("jsonIn").value;
      var out = $("jsonOut"), msg = $("jsonMsg");
      if (!input.trim()) { msg.textContent = "Paste some JSON first."; out.value = ""; return; }
      try {
        var data = JSON.parse(input);
        out.value = mode === "minify" ? JSON.stringify(data) : JSON.stringify(data, null, 2);
        msg.textContent = "Valid JSON. " + (Array.isArray(data) ? "Top level is an array with " + data.length + " items."
          : data && typeof data === "object" ? "Top level is an object with " + Object.keys(data).length + " keys."
          : "Top level is a " + typeof data + ".");
        msg.className = "form-success";
      } catch (e) {
        out.value = "";
        var m = /position (\d+)/.exec(e.message);
        var where = "";
        if (m) {
          var pos = Number(m[1]);
          var before = input.slice(0, pos);
          var line = before.split("\n").length;
          var col = pos - before.lastIndexOf("\n");
          where = " Near line " + line + ", column " + col + ".";
        }
        msg.textContent = "Invalid JSON: " + e.message + where;
        msg.className = "form-error";
      }
    };
    $("jsonFormat").addEventListener("click", function () { process("format"); });
    $("jsonMinify").addEventListener("click", function () { process("minify"); });
    $("jsonSample").addEventListener("click", function () {
      $("jsonIn").value = '{"name":"NoteDesk","tools":["subnet","cron"],"free":true}';
      process("format");
    });
  }

  if (kind === "dns") {
    $("dnsForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var name = $("dnsName").value.trim().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
      var type = $("dnsType").value;
      var out = $("dnsOut");
      if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(name)) {
        out.innerHTML = '<p class="form-error">Enter a domain like example.com, without https or paths.</p>';
        return;
      }
      out.innerHTML = '<p class="muted">Looking up ' + esc(type) + " records for " + esc(name) + "...</p>";
      fetch("https://cloudflare-dns.com/dns-query?name=" + encodeURIComponent(name) + "&type=" + type,
        { headers: { accept: "application/dns-json" } })
        .then(function (r) { if (!r.ok) throw new Error("resolver returned " + r.status); return r.json(); })
        .then(function (data) {
          var answers = data.Answer || [];
          if (!answers.length) {
            out.innerHTML = "<p>No " + esc(type) + " records found for " + esc(name) +
              ". The domain may not publish that record type, or it may not exist.</p>";
            return;
          }
          out.innerHTML = '<table class="result-table"><thead><tr><th>Name</th><th>TTL</th><th>Value</th></tr></thead><tbody>' +
            answers.map(function (a) {
              return "<tr><td>" + esc(a.name) + "</td><td>" + esc(a.TTL) + "s</td><td>" + esc(a.data) + "</td></tr>";
            }).join("") + "</tbody></table>";
        })
        .catch(function (err) {
          out.innerHTML = '<p class="form-error">Lookup failed (' + esc(err.message) +
            "). Check your connection and try again. You can also run nslookup -type=" + esc(type) + " " + esc(name) + " in a terminal.</p>";
        });
    });
  }

  if (kind === "ports") {
    var input = $("portSearch");
    var rowsEls = Array.prototype.slice.call(document.querySelectorAll("[data-port-row]"));
    var count = $("portCount");
    var filter = function () {
      var q = input.value.trim().toLowerCase();
      var shown = 0;
      rowsEls.forEach(function (row) {
        var hit = !q || row.textContent.toLowerCase().indexOf(q) !== -1;
        row.style.display = hit ? "" : "none";
        if (hit) shown++;
      });
      count.textContent = shown + " of " + rowsEls.length + " ports shown";
    };
    input.addEventListener("input", filter);
    filter();
  }

  if (kind === "raid") {
    var runRaid = function () {
      var r = raidCalc($("raidLevel").value, $("raidDisks").value, $("raidSize").value);
      var out = $("raidOut");
      if (r.error) { out.innerHTML = '<p class="form-error">' + esc(r.error) + "</p>"; return; }
      function tb(gb) { return gb >= 1000 ? " (" + (gb / 1000).toFixed(2) + " TB)" : ""; }
      out.innerHTML = rows([
        ["Usable capacity", fmt(r.usableGB) + " GB" + tb(r.usableGB)],
        ["Raw capacity", fmt(r.rawGB) + " GB" + tb(r.rawGB)],
        ["Storage efficiency", r.efficiency + "%"],
        ["Disks that can fail", String(r.faultTolerance)]
      ]) + "<p>" + esc(r.note) + "</p>";
    };
    ["raidLevel", "raidDisks", "raidSize"].forEach(function (id) { $(id).addEventListener("input", runRaid); });
    runRaid();
  }

  if (kind === "bandwidth") {
    var runBw = function () {
      var r = transferCalc(Number($("bwSize").value), $("bwSizeUnit").value,
        Number($("bwSpeed").value), $("bwSpeedUnit").value);
      var out = $("bwOut");
      if (!r) { out.innerHTML = '<p class="form-error">Enter a file size and a speed above zero.</p>'; return; }
      out.innerHTML = rows([
        ["Estimated time", r.human],
        ["In seconds", fmt(Math.round(r.seconds))],
        ["Note", "Real transfers are usually slower. Overhead, Wi-Fi and disk speed all add time."]
      ]);
    };
    ["bwSize", "bwSizeUnit", "bwSpeed", "bwSpeedUnit"].forEach(function (id) { $(id).addEventListener("input", runBw); });
    runBw();
  }

  if (kind === "uuid") {
    var runUuid = function () {
      var count = Number($("uuidCount").value);
      var msg = $("uuidMsg");
      if (!count || Math.floor(count) !== count || count < 1 || count > 100) {
        msg.textContent = "Enter a whole number between 1 and 100.";
        msg.className = "form-error";
        return;
      }
      var list = [];
      for (var i = 0; i < count; i++) list.push(uuidV4());
      $("uuidOut").value = list.join("\n");
      msg.textContent = count + (count === 1 ? " UUID" : " UUIDs") + " generated.";
      msg.className = "form-success";
    };
    $("uuidForm").addEventListener("submit", function (e) { e.preventDefault(); runUuid(); });
    runUuid();
  }

  if (kind === "encoding") {
    var mode = "base64";
    var tabs = Array.prototype.slice.call(document.querySelectorAll("[data-encoding-tab]"));
    var setMode = function (next) {
      mode = next;
      tabs.forEach(function (tab) {
        var active = tab.getAttribute("data-encoding-tab") === mode;
        tab.setAttribute("aria-selected", active ? "true" : "false");
        tab.className = active ? "btn btn-primary" : "btn btn-ghost-dark";
        if (active) $("encPanel").setAttribute("aria-labelledby", tab.id);
      });
      $("encInputLabel").textContent = mode === "base64"
        ? "Text or Base64 to convert" : "Text or URL encoded value to convert";
      $("encMsg").textContent = "";
    };
    tabs.forEach(function (tab, i) {
      tab.addEventListener("click", function () { setMode(tab.getAttribute("data-encoding-tab")); });
      tab.addEventListener("keydown", function (e) {
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        e.preventDefault();
        var next = tabs[(i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
        setMode(next.getAttribute("data-encoding-tab"));
        next.focus();
      });
    });
    var runEncoding = function (action) {
      var input = $("encInput").value;
      var out = $("encOutput"), msg = $("encMsg");
      if (!input) {
        out.value = "";
        msg.textContent = "Type or paste something first.";
        msg.className = "form-error";
        return;
      }
      try {
        if (mode === "base64") {
          out.value = action === "encode" ? base64Encode(input) : base64Decode(input);
        } else {
          out.value = action === "encode" ? urlEncode(input) : urlDecode(input);
        }
        msg.textContent = (mode === "base64" ? "Base64 " : "URL ") +
          (action === "encode" ? "encoding" : "decoding") + " done.";
        msg.className = "form-success";
      } catch (e) {
        out.value = "";
        msg.textContent = mode === "url" && action === "decode"
          ? "That is not valid URL encoding. Check for a percent sign that is not followed by two hex digits."
          : e.message;
        msg.className = "form-error";
      }
    };
    $("encEncode").addEventListener("click", function () { runEncoding("encode"); });
    $("encDecode").addEventListener("click", function () { runEncoding("decode"); });
    setMode("base64");
  }

  if (kind === "timestamp") {
    var copyRows = function (pairs) {
      return '<table class="result-table"><tbody>' + pairs.map(function (p) {
        return "<tr><th scope=\"row\">" + esc(p[0]) + "</th><td>" + esc(p[1]) +
          '</td><td><button class="btn btn-ghost-dark" type="button" data-ts-copy="' +
          esc(p[1]) + '">Copy</button></td></tr>';
      }).join("") + "</tbody></table>";
    };
    var wireCopyButtons = function (container) {
      container.querySelectorAll("[data-ts-copy]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          copyText(btn.getAttribute("data-ts-copy"), btn);
        });
      });
    };
    var runEpoch = function () {
      var raw = $("tsEpoch").value.trim();
      var out = $("tsEpochOut");
      if (!/^-?\d+(\.\d+)?$/.test(raw)) {
        out.innerHTML = '<p class="form-error">Enter a number, like 1700000000 for seconds or 1700000000000 for milliseconds.</p>';
        return;
      }
      var r = epochToParts(Number(raw), $("tsUnit").value);
      if (!r) {
        out.innerHTML = '<p class="form-error">That value is outside the range a date can hold. Check the number and the unit.</p>';
        return;
      }
      out.innerHTML = "<p class=\"muted\">Read as " + esc(r.unit) + ".</p>" + copyRows([
        ["Your local time", r.local],
        ["UTC", r.utc],
        ["ISO format", r.iso],
        ["Epoch seconds", String(r.seconds)],
        ["Epoch milliseconds", String(r.milliseconds)]
      ]);
      wireCopyButtons(out);
    };
    $("tsEpochForm").addEventListener("submit", function (e) { e.preventDefault(); runEpoch(); });
    $("tsUnit").addEventListener("change", function () {
      if ($("tsEpoch").value.trim()) runEpoch();
    });
    $("tsNow").addEventListener("click", function () {
      $("tsEpoch").value = String(Math.floor(Date.now() / 1000));
      $("tsUnit").value = "seconds";
      runEpoch();
    });
    $("tsDateForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var out = $("tsDateOut");
      var value = $("tsDate").value;
      var d = value ? new Date(value) : null;
      if (!d || isNaN(d.getTime())) {
        out.innerHTML = '<p class="form-error">Pick a date and time first.</p>';
        return;
      }
      out.innerHTML = copyRows([
        ["Epoch seconds", String(Math.floor(d.getTime() / 1000))],
        ["Epoch milliseconds", String(d.getTime())],
        ["ISO format (UTC)", d.toISOString()]
      ]);
      wireCopyButtons(out);
    });
  }

  function wireSearch(inputId, countId, rowAttr, sectionAttr, noun) {
    var input = $(inputId);
    var rowEls = Array.prototype.slice.call(document.querySelectorAll("[" + rowAttr + "]"));
    var count = $(countId);
    var filter = function () {
      var q = input.value.trim().toLowerCase();
      var shown = 0;
      rowEls.forEach(function (row) {
        var hit = !q || row.textContent.toLowerCase().indexOf(q) !== -1;
        row.style.display = hit ? "" : "none";
        if (hit) shown++;
      });
      if (sectionAttr) {
        document.querySelectorAll("[" + sectionAttr + "]").forEach(function (section) {
          var any = Array.prototype.some.call(
            section.querySelectorAll("[" + rowAttr + "]"),
            function (row) { return row.style.display !== "none"; });
          section.style.display = any ? "" : "none";
        });
      }
      count.textContent = shown + " of " + rowEls.length + " " + noun + " shown";
    };
    input.addEventListener("input", filter);
    filter();
  }

  if (kind === "httpstatus") {
    wireSearch("httpSearch", "httpCount", "data-http-row", "data-http-section", "status codes");
  }

  if (kind === "eventids") {
    wireSearch("eventSearch", "eventCount", "data-event-row", null, "events");
  }

  if (kind === "diff") {
    $("diffCompare").addEventListener("click", function () {
      var r = diffLines($("diffOriginal").value, $("diffChanged").value,
        { ignoreWhitespace: $("diffIgnoreWs").checked });
      var msg = $("diffMsg"), out = $("diffOut");
      if (r.error) {
        msg.textContent = r.error;
        msg.className = "form-error";
        out.innerHTML = "";
        return;
      }
      msg.textContent = r.added + " added, " + r.removed + " removed, " +
        r.unchanged + " unchanged.";
      msg.className = "form-success";
      if (!r.ops.length) {
        out.innerHTML = '<p class="muted">Both sides are empty, so there is nothing to compare.</p>';
        return;
      }
      out.innerHTML = '<div class="diff-lines">' + r.ops.map(function (op) {
        var sign = op.type === "add" ? "+ " : op.type === "remove" ? "- " : "  ";
        var cls = op.type === "add" ? "diff-add" : op.type === "remove" ? "diff-remove" : "diff-same";
        return '<div class="' + cls + '">' + esc(sign + op.text) + "</div>";
      }).join("") + "</div>";
    });
  }
})();
