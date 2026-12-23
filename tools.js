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


  /* ---------- CIDR overlap ---------- */
  function parseCidr(text) {
    var m = String(text).trim().match(/^(\d{1,3}(?:\.\d{1,3}){3})(?:\/(\d{1,2}))?$/);
    if (!m) return null;
    var cidr = m[2] === undefined ? 32 : Number(m[2]);
    if (cidr > 32) return null;
    var r = subnetCalc(m[1], cidr);
    if (!r) return null;
    r.start = ipToInt(r.network); r.end = ipToInt(r.broadcast);
    r.hasPrefix = m[2] !== undefined;
    return r;
  }
  function cidrOverlap(aText, bText) {
    var a = parseCidr(aText), b = parseCidr(bText);
    if (!a || !b) return null;
    var overlap = a.start <= b.end && b.start <= a.end;
    return { a: a, b: b, overlap: overlap,
      aContainsB: a.start <= b.start && b.end <= a.end,
      bContainsA: b.start <= a.start && a.end <= b.end,
      overlapStart: overlap ? intToIp(Math.max(a.start, b.start)) : null,
      overlapEnd: overlap ? intToIp(Math.min(a.end, b.end)) : null };
  }

  /* ---------- JWT ---------- */
  function b64UrlDecodeText(s) {
    var b64 = String(s).replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    var bin = atob(b64), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder("utf-8").decode(bytes);
  }
  function decodeJwt(token) {
    var parts = String(token).trim().split(".");
    if (parts.length !== 3) return { error: "A JWT has three parts separated by dots. This has " + parts.length + "." };
    try {
      var header = JSON.parse(b64UrlDecodeText(parts[0]));
      var payload = JSON.parse(b64UrlDecodeText(parts[1]));
    } catch (e) {
      return { error: "Could not decode this token. The header or payload is not valid base64url JSON." };
    }
    return { header: header, payload: payload, signaturePresent: parts[2].length > 0 };
  }

  /* ---------- X.509 certificate (PEM) parsing ---------- */
  function pemToBytes(pem) {
    var m = String(pem).match(/-----BEGIN CERTIFICATE-----([\s\S]*?)-----END CERTIFICATE-----/);
    if (!m) return null;
    var b64 = m[1].replace(/[^A-Za-z0-9+/=]/g, "");
    try {
      var bin = atob(b64), bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return bytes;
    } catch (e) { return null; }
  }
  function derRead(bytes, pos) {
    if (pos >= bytes.length) throw new Error("unexpected end");
    var tag = bytes[pos++], lenByte = bytes[pos++];
    var len;
    if (lenByte & 0x80) {
      var n = lenByte & 0x7f;
      if (n === 0 || n > 4) throw new Error("unsupported length");
      len = 0;
      for (var i = 0; i < n; i++) len = len * 256 + bytes[pos++];
    } else len = lenByte;
    if (pos + len > bytes.length) throw new Error("truncated");
    return { tag: tag, start: pos, end: pos + len, next: pos + len };
  }
  function derChildren(bytes, node) {
    var out = [], pos = node.start;
    while (pos < node.end) { var c = derRead(bytes, pos); out.push(c); pos = c.next; }
    return out;
  }
  function oidText(bytes, node) {
    var first = bytes[node.start], parts = [Math.floor(first / 40), first % 40], val = 0;
    for (var i = node.start + 1; i < node.end; i++) {
      val = val * 128 + (bytes[i] & 0x7f);
      if (!(bytes[i] & 0x80)) { parts.push(val); val = 0; }
    }
    return parts.join(".");
  }
  function derString(bytes, node) {
    var slice = bytes.subarray(node.start, node.end);
    if (node.tag === 0x1e) { // BMPString, UTF-16BE
      var s = "";
      for (var i = 0; i + 1 < slice.length; i += 2) s += String.fromCharCode(slice[i] * 256 + slice[i + 1]);
      return s;
    }
    return new TextDecoder("utf-8").decode(slice);
  }
  var RDN_NAMES = { "2.5.4.3": "CN", "2.5.4.10": "O", "2.5.4.11": "OU", "2.5.4.6": "C",
    "2.5.4.7": "L", "2.5.4.8": "ST", "2.5.4.5": "serialNumber" };
  function nameText(bytes, node) {
    var parts = [];
    derChildren(bytes, node).forEach(function (set) {
      derChildren(bytes, set).forEach(function (pair) {
        var kv = derChildren(bytes, pair);
        if (kv.length === 2) {
          var oid = oidText(bytes, kv[0]);
          parts.push((RDN_NAMES[oid] || oid) + "=" + derString(bytes, kv[1]));
        }
      });
    });
    return parts.join(", ");
  }
  function certTime(bytes, node) {
    var s = derString(bytes, node), m;
    if (node.tag === 0x17) { // UTCTime YYMMDDHHMM[SS]
      m = s.match(/^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?(Z|[+-]\d{4})?$/);
      if (!m) return null;
      var year = Number(m[1]) < 50 ? 2000 + Number(m[1]) : 1900 + Number(m[1]);
      return applyTzOffset(Date.UTC(year, m[2] - 1, m[3], m[4], m[5], m[6] || 0), m[7]);
    }
    m = s.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?(\.\d+)?(Z|[+-]\d{4})?$/);
    if (!m) return null;
    return applyTzOffset(Date.UTC(m[1], m[2] - 1, m[3], m[4], m[5], m[6] || 0), m[8]);
  }
  function applyTzOffset(utcMs, tz) {
    if (!tz || tz === "Z") return new Date(utcMs);
    var sign = tz[0] === "+" ? 1 : -1;
    var off = (Number(tz.slice(1, 3)) * 60 + Number(tz.slice(3, 5))) * 60000;
    return new Date(utcMs - sign * off);
  }
  function parseCertificate(pem) {
    var bytes = pemToBytes(pem);
    if (!bytes) return { error: "No PEM certificate block found. Paste the text including the BEGIN CERTIFICATE and END CERTIFICATE lines." };
    try {
      var cert = derRead(bytes, 0);
      if (cert.tag !== 0x30) throw new Error("not a sequence");
      var tbs = derChildren(bytes, cert)[0];
      var fields = derChildren(bytes, tbs);
      var i = 0;
      if (fields[0].tag === 0xa0) i = 1; // version [0]
      var serialNode = fields[i];
      var serial = Array.prototype.map.call(bytes.subarray(serialNode.start, serialNode.end),
        function (b) { return b.toString(16).padStart(2, "0"); }).join(":").replace(/^00:/, "");
      var issuer = nameText(bytes, fields[i + 2]);
      var validity = derChildren(bytes, fields[i + 3]);
      var notBefore = certTime(bytes, validity[0]);
      var notAfter = certTime(bytes, validity[1]);
      var subject = nameText(bytes, fields[i + 4]);
      var sans = [];
      for (var j = i + 5; j < fields.length; j++) {
        if (fields[j].tag !== 0xa3) continue;
        var extSeq = derChildren(bytes, fields[j])[0];
        derChildren(bytes, extSeq).forEach(function (ext) {
          var parts = derChildren(bytes, ext);
          if (oidText(bytes, parts[0]) !== "2.5.29.17") return;
          var valueNode = parts[parts.length - 1]; // OCTET STRING wrapping a SEQUENCE
          var inner = derRead(bytes, valueNode.start);
          derChildren(bytes, inner).forEach(function (gn) {
            if (gn.tag === 0x82) sans.push(derString(bytes, gn)); // dNSName
            else if (gn.tag === 0x87) { // iPAddress
              var b = bytes.subarray(gn.start, gn.end);
              if (b.length === 4) sans.push(Array.prototype.join.call(b, "."));
            }
          });
        });
      }
      if (!notBefore || !notAfter) throw new Error("bad validity");
      return { subject: subject, issuer: issuer, serial: serial, sans: sans,
        notBefore: notBefore, notAfter: notAfter };
    } catch (e) {
      return { error: "Could not parse this certificate. Check that the full PEM block was pasted, without extra text inside it." };
    }
  }

  /* ---------- MAC address ---------- */
  function parseMac(text) {
    var hex = String(text).trim().replace(/[:.\-\s]/g, "");
    if (!/^[0-9a-fA-F]{12}$/.test(hex)) return null;
    var bytes = [];
    for (var i = 0; i < 12; i += 2) bytes.push(parseInt(hex.slice(i, i + 2), 16));
    return bytes;
  }
  function formatMac(bytes) {
    var h = bytes.map(function (b) { return b.toString(16).padStart(2, "0"); });
    var H = h.map(function (s) { return s.toUpperCase(); });
    return {
      colon: h.join(":"), hyphen: H.join("-"),
      cisco: [h[0] + h[1], h[2] + h[3], h[4] + h[5]].join("."),
      plain: h.join(""),
      multicast: (bytes[0] & 1) === 1,
      locallyAdministered: (bytes[0] & 2) === 2
    };
  }
  function randomMacBytes(rand) {
    var b = Array.prototype.slice.call(rand, 0, 6);
    b[0] = (b[0] & 0xfc) | 0x02; // unicast, locally administered
    return b;
  }

  /* ---------- Regex tester ---------- */
  function regexTest(pattern, flags, text) {
    if (String(text).length > 50000) return { error: "Test text is limited to 50,000 characters here. Trim it to a representative sample." };
    if (String(pattern).length > 1000) return { error: "Pattern is limited to 1,000 characters here." };
    var cleanFlags = "";
    String(flags || "").split("").forEach(function (f) {
      if ("gimsuy".indexOf(f) !== -1 && cleanFlags.indexOf(f) === -1) cleanFlags += f;
    });
    var re;
    try { re = new RegExp(pattern, cleanFlags); }
    catch (e) { return { error: "Invalid pattern: " + e.message }; }
    var matches = [], m, guard = 0;
    if (cleanFlags.indexOf("g") === -1) {
      m = re.exec(text);
      if (m) matches.push({ match: m[0], index: m.index, groups: m.slice(1) });
    } else {
      while ((m = re.exec(text)) !== null && guard < 1000) {
        matches.push({ match: m[0], index: m.index, groups: m.slice(1) });
        if (m[0] === "") re.lastIndex++;
        guard++;
      }
    }
    return { matches: matches, flags: cleanFlags, truncated: guard >= 1000 };
  }

  /* ---------- Email authentication record assessment ---------- */
  function assessSpf(records) {
    var spf = (records || []).filter(function (r) { return /^v=spf1(\s|$)/i.test(r.trim()); });
    if (!spf.length) return { status: "missing", detail: "No SPF record found. Receivers cannot verify which servers may send for this domain." };
    if (spf.length > 1) return { status: "warn", detail: "More than one SPF record found. That is invalid and can cause SPF to fail entirely. Merge them into one record.", record: spf.join("  |  ") };
    var rec = spf[0].trim();
    if (/[+\-~?]all/i.test(rec) && /\+all/i.test(rec))
      return { status: "warn", detail: "SPF ends with +all, which lets any server in the world send as this domain. That defeats the purpose. Use -all or ~all.", record: rec };
    if (/-all/i.test(rec)) return { status: "pass", detail: "SPF present and ends with -all, so unlisted servers fail. Good.", record: rec };
    if (/~all/i.test(rec)) return { status: "pass", detail: "SPF present and ends with ~all (soft fail). Acceptable, -all is stricter once you are sure the list is complete.", record: rec };
    return { status: "warn", detail: "SPF present but has no clear all mechanism at the end, so receivers may treat unlisted servers as neutral.", record: rec };
  }
  function assessDmarc(records) {
    var dm = (records || []).filter(function (r) { return /^v=DMARC1/i.test(r.trim()); });
    if (!dm.length) return { status: "missing", detail: "No DMARC record found at _dmarc. Receivers get no instruction for mail that fails SPF or DKIM, and you get no reports." };
    var rec = dm[0].trim();
    var p = (rec.match(/(?:^|;)\s*p=([a-z]+)/i) || [])[1];
    if (!p) return { status: "warn", detail: "DMARC record found but no p= policy tag, so it is not valid.", record: rec };
    p = p.toLowerCase();
    if (p === "reject") return { status: "pass", detail: "DMARC policy is p=reject. Failing mail is refused. This is the strongest setting.", record: rec };
    if (p === "quarantine") return { status: "pass", detail: "DMARC policy is p=quarantine. Failing mail goes to spam. Moving to p=reject is the next step.", record: rec };
    return { status: "warn", detail: "DMARC policy is p=none, monitor only. Reports arrive but failing mail is still delivered. Plan a move to quarantine, then reject.", record: rec };
  }
  function assessDkim(records) {
    var dk = (records || []).filter(function (r) { return /(^|;)\s*(v=DKIM1|p=)/i.test(r); });
    if (!dk.length) return { status: "missing", detail: "No DKIM record found for that selector. Either the selector is wrong or DKIM is not set up." };
    var rec = dk.join("").trim();
    var key = (rec.match(/(?:^|;)\s*p=([A-Za-z0-9+/=]*)/) || [])[1];
    if (key === "") return { status: "warn", detail: "DKIM record found but the public key p= is empty, which means the key is revoked. Mail signed with it will fail.", record: rec };
    if (!key) return { status: "warn", detail: "DKIM record found but no p= public key tag could be read.", record: rec };
    return { status: "pass", detail: "DKIM public key published for this selector, so signed mail can be verified.", record: rec };
  }

  /* ---------- Time zones ---------- */
  function tzOffsetMinutes(date, zone) {
    var parts = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(date);
    var v = {};
    parts.forEach(function (p) { v[p.type] = Number(p.value); });
    var asUtc = Date.UTC(v.year, v.month - 1, v.day, v.hour, v.minute, v.second);
    return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60000);
  }
  function zonedWallToUtc(wall, zone) {
    // wall: {y, mo, d, h, mi, s} as written in zone. Iterate to settle DST offset.
    var guess = Date.UTC(wall.y, wall.mo - 1, wall.d, wall.h, wall.mi, wall.s || 0);
    for (var i = 0; i < 3; i++) {
      var off = tzOffsetMinutes(new Date(guess), zone);
      var next = Date.UTC(wall.y, wall.mo - 1, wall.d, wall.h, wall.mi, wall.s || 0) - off * 60000;
      if (next === guess) break;
      guess = next;
    }
    return new Date(guess);
  }
  function offsetLabel(mins) {
    var sign = mins < 0 ? "-" : "+", abs = Math.abs(mins);
    return "UTC" + sign + Math.floor(abs / 60) + (abs % 60 ? ":" + String(abs % 60).padStart(2, "0") : "");
  }


  /* Friendly time zone names. People search by abbreviation (CT, IST) or
     common name (Central, India), not by IANA names (America/Chicago). */
  var COMMON_ZONES = [
    { zone: "Asia/Kolkata", abbr: "IST", label: "IST - India (Kolkata)", short: "IST (India)", aliases: "ist india kolkata calcutta indian standard time bharat" },
    { zone: "UTC", abbr: "UTC", label: "UTC - Coordinated Universal Time", short: "UTC", aliases: "utc gmt zulu coordinated universal time greenwich" },
    { zone: "America/New_York", abbr: "ET", label: "ET - Eastern Time (New York)", short: "ET (Eastern, New York)", aliases: "et est edt eastern new york nyc usa east coast" },
    { zone: "America/Chicago", abbr: "CT", label: "CT - Central Time (Chicago)", short: "CT (Central, Chicago)", aliases: "ct cst cdt central chicago dallas houston texas usa central time" },
    { zone: "America/Denver", abbr: "MT", label: "MT - Mountain Time (Denver)", short: "MT (Mountain, Denver)", aliases: "mt mst mdt mountain denver phoenix arizona colorado" },
    { zone: "America/Los_Angeles", abbr: "PT", label: "PT - Pacific Time (Los Angeles)", short: "PT (Pacific, Los Angeles)", aliases: "pt pst pdt pacific los angeles california san francisco seattle west coast" },
    { zone: "America/Anchorage", abbr: "AKT", label: "AKT - Alaska Time (Anchorage)", short: "AKT (Alaska, Anchorage)", aliases: "akt akst akdt alaska anchorage" },
    { zone: "Pacific/Honolulu", abbr: "HST", label: "HST - Hawaii Time (Honolulu)", short: "HST (Hawaii, Honolulu)", aliases: "hst hawaii honolulu" },
    { zone: "Europe/London", abbr: "GMT/BST", label: "GMT/BST - London (United Kingdom)", short: "London time (United Kingdom)", aliases: "gmt bst london uk united kingdom england britain british" },
    { zone: "Europe/Berlin", abbr: "CET/CEST", label: "CET/CEST - Central Europe (Berlin)", short: "CET/CEST (Berlin)", aliases: "cet cest berlin germany central europe paris madrid rome amsterdam" },
    { zone: "Europe/Athens", abbr: "EET/EEST", label: "EET/EEST - Eastern Europe (Athens)", short: "EET/EEST (Athens)", aliases: "eet eest athens greece eastern europe bucharest" },
    { zone: "Asia/Dubai", abbr: "GST", label: "GST - Gulf Time (Dubai)", short: "GST (Dubai)", aliases: "gst dubai uae emirates gulf abu dhabi" },
    { zone: "Asia/Karachi", abbr: "PKT", label: "PKT - Pakistan (Karachi)", short: "PKT (Pakistan, Karachi)", aliases: "pkt pakistan karachi islamabad lahore" },
    { zone: "Asia/Dhaka", abbr: "BST", label: "BST - Bangladesh (Dhaka)", short: "BST (Bangladesh, Dhaka)", aliases: "bangladesh dhaka bengal" },
    { zone: "Asia/Kathmandu", abbr: "NPT", label: "NPT - Nepal (Kathmandu)", short: "NPT (Nepal, Kathmandu)", aliases: "npt nepal kathmandu" },
    { zone: "Asia/Singapore", abbr: "SGT", label: "SGT - Singapore", short: "SGT (Singapore)", aliases: "sgt singapore" },
    { zone: "Asia/Shanghai", abbr: "CST", label: "CST - China (Shanghai)", short: "CST (China, Shanghai)", aliases: "china shanghai beijing chinese" },
    { zone: "Asia/Hong_Kong", abbr: "HKT", label: "HKT - Hong Kong", short: "HKT (Hong Kong)", aliases: "hkt hong kong" },
    { zone: "Asia/Tokyo", abbr: "JST", label: "JST - Japan (Tokyo)", short: "JST (Japan, Tokyo)", aliases: "jst japan tokyo" },
    { zone: "Asia/Seoul", abbr: "KST", label: "KST - South Korea (Seoul)", short: "KST (South Korea, Seoul)", aliases: "kst korea seoul south korea" },
    { zone: "Australia/Sydney", abbr: "AEST/AEDT", label: "AEST/AEDT - Sydney (Australia)", short: "Sydney time (Australia)", aliases: "aest aedt sydney australia melbourne canberra" },
    { zone: "Pacific/Auckland", abbr: "NZST/NZDT", label: "NZST/NZDT - Auckland (New Zealand)", short: "Auckland time (New Zealand)", aliases: "nzst nzdt auckland new zealand wellington" },
    { zone: "America/Toronto", abbr: "ET", label: "ET - Eastern Time (Toronto, Canada)", short: "ET (Eastern, Toronto)", aliases: "toronto canada eastern ontario" },
    { zone: "America/Mexico_City", abbr: "CST", label: "CST - Mexico City (Mexico)", short: "CST (Mexico City)", aliases: "mexico city mexico central" },
    { zone: "America/Sao_Paulo", abbr: "BRT", label: "BRT - Sao Paulo (Brazil)", short: "BRT (Sao Paulo, Brazil)", aliases: "brt sao paulo brazil brasilia" },
    { zone: "Africa/Johannesburg", abbr: "SAST", label: "SAST - South Africa (Johannesburg)", short: "SAST (Johannesburg)", aliases: "sast south africa johannesburg cape town" },
    { zone: "Europe/Moscow", abbr: "MSK", label: "MSK - Moscow (Russia)", short: "MSK (Moscow)", aliases: "msk moscow russia" }
  ];
  function normalizeZoneText(s) {
    return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  }
  function zoneInfo(zone) {
    for (var i = 0; i < COMMON_ZONES.length; i++) {
      if (COMMON_ZONES[i].zone === zone) return COMMON_ZONES[i];
    }
    var parts = String(zone).split("/");
    var city = parts[parts.length - 1].replace(/_/g, " ");
    var region = parts.length > 1 ? parts[0].replace(/_/g, " ") : "";
    var label = region ? city + ", " + region : city;
    return { zone: zone, abbr: "", label: label, short: label,
      aliases: normalizeZoneText(zone) };
  }
  function searchZones(query, allZones) {
    var q = normalizeZoneText(query);
    var seen = {}, pool = [];
    COMMON_ZONES.forEach(function (z) { seen[z.zone] = true; pool.push(z); });
    (allZones || []).forEach(function (z) {
      if (!seen[z]) { seen[z] = true; pool.push(zoneInfo(z)); }
    });
    if (!q) return pool.slice(0, COMMON_ZONES.length);
    var tokens = q.split(" ");
    var scored = [];
    pool.forEach(function (info, idx) {
      var label = normalizeZoneText(info.label);
      var aliases = normalizeZoneText(info.aliases);
      var abbr = normalizeZoneText(info.abbr);
      var iana = normalizeZoneText(info.zone);
      var hay = label + " " + aliases + " " + abbr + " " + iana;
      var score = 0, ok = true;
      tokens.forEach(function (t) {
        if (abbr.split(" ").indexOf(t) !== -1 || aliases.split(" ").indexOf(t) !== -1) score += 100;
        else if (label.indexOf(t) === 0) score += 80;
        else if (hay.indexOf(" " + t) !== -1) score += 60;
        else if (hay.indexOf(t) !== -1) score += 30;
        else ok = false;
      });
      if (!ok) return;
      if (idx < COMMON_ZONES.length) score += 25 - Math.min(idx, 24);
      scored.push({ info: info, score: score, idx: idx });
    });
    scored.sort(function (a, b) { return b.score - a.score || a.idx - b.idx; });
    return scored.slice(0, 30).map(function (s) { return s.info; });
  }
  function tzAbbreviation(date, zone) {
    var locales = ["en-US", "en-GB"];
    for (var l = 0; l < locales.length; l++) {
      try {
        var parts = new Intl.DateTimeFormat(locales[l], { timeZone: zone,
          timeZoneName: "short" }).formatToParts(date);
        for (var i = 0; i < parts.length; i++) {
          if (parts[i].type === "timeZoneName") {
            var v = parts[i].value;
            if (!/^GMT[+-]/.test(v) && !/^UTC[+-]/.test(v)) return v;
          }
        }
      } catch (e) {}
    }
    var abbr = zoneInfo(zone).abbr;
    if (abbr.indexOf("/") !== -1) {
      /* Pick standard or daylight variant by comparing with the January offset. */
      var jan = new Date(Date.UTC(date.getUTCFullYear(), 0, 15, 12));
      var jul = new Date(Date.UTC(date.getUTCFullYear(), 6, 15, 12));
      var dstOffset = Math.max(tzOffsetMinutes(jan, zone), tzOffsetMinutes(jul, zone));
      var southern = zone.indexOf("Australia/") === 0 || zone.indexOf("Pacific/Auckland") === 0;
      var isDst = tzOffsetMinutes(date, zone) === dstOffset &&
        tzOffsetMinutes(jan, zone) !== tzOffsetMinutes(jul, zone);
      if (southern) isDst = tzOffsetMinutes(date, zone) === dstOffset;
      return abbr.split("/")[isDst ? 1 : 0];
    }
    return abbr || offsetLabel(tzOffsetMinutes(date, zone));
  }

  var api = { ipToInt: ipToInt, intToIp: intToIp, maskToCidr: maskToCidr,
    subnetCalc: subnetCalc, parseCron: parseCron, cronNext: cronNext,
    cronDescribe: cronDescribe, chmodCalc: chmodCalc, raidCalc: raidCalc,
    transferCalc: transferCalc, humanTime: humanTime, passwordEntropy: passwordEntropy,
    makeUuid: makeUuid, uuidV4: uuidV4, base64Encode: base64Encode,
    base64Decode: base64Decode, urlEncode: urlEncode, urlDecode: urlDecode,
    detectEpochUnit: detectEpochUnit, epochToParts: epochToParts,
    splitLines: splitLines, diffLines: diffLines, parseCidr: parseCidr,
    cidrOverlap: cidrOverlap, decodeJwt: decodeJwt, parseCertificate: parseCertificate,
    parseMac: parseMac, formatMac: formatMac, randomMacBytes: randomMacBytes,
    regexTest: regexTest, assessSpf: assessSpf, assessDmarc: assessDmarc,
    assessDkim: assessDkim, tzOffsetMinutes: tzOffsetMinutes,
    zonedWallToUtc: zonedWallToUtc, offsetLabel: offsetLabel,
    COMMON_ZONES: COMMON_ZONES, zoneInfo: zoneInfo, searchZones: searchZones,
    tzAbbreviation: tzAbbreviation };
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

  function copyBtn(text) {
    return ' <button class="btn btn-ghost-dark copy-btn" type="button" data-copy-text="' +
      esc(text) + '">Copy</button>';
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest ? e.target.closest("[data-copy-text]") : null;
    if (b) copyText(b.getAttribute("data-copy-text"), b);
  });
  function statusBadge(status) {
    var label = status === "pass" ? "Looks good" : status === "warn" ? "Needs attention" : "Missing";
    return '<span class="status-badge status-' + status + '">' + label + "</span>";
  }

  if (kind === "worldclock") {
    var clockZones = ["Asia/Kolkata", "UTC", "Europe/London", "Europe/Berlin",
      "Asia/Dubai", "Asia/Singapore", "Asia/Tokyo", "Australia/Sydney",
      "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles"];
    var clocksEl = $("wcClocks");
    clocksEl.innerHTML = clockZones.map(function (z, i) {
      return '<div class="clock-card"><h3>' + esc(zoneInfo(z).label) +
        '</h3><p class="clock-time" id="wcClock' + i +
        '"></p><p class="muted" id="wcClockMeta' + i + '"></p></div>';
    }).join("");
    var tick = function () {
      var now = new Date();
      clockZones.forEach(function (z, i) {
        try {
          $("wcClock" + i).textContent = new Intl.DateTimeFormat("en-GB",
            { timeZone: z, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(now);
          $("wcClockMeta" + i).textContent = new Intl.DateTimeFormat("en-GB",
            { timeZone: z, weekday: "short", day: "numeric", month: "short" }).format(now) +
            " · " + tzAbbreviation(now, z) + " · " + offsetLabel(tzOffsetMinutes(now, z));
        } catch (e) { $("wcClock" + i).textContent = "Unavailable"; }
      });
    };
    tick();
    var timer = setInterval(tick, 1000);
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) { clearInterval(timer); timer = null; }
      else if (!timer) { tick(); timer = setInterval(tick, 1000); }
    });

    var allZones = [];
    try { allZones = Intl.supportedValuesOf("timeZone"); } catch (e) { allZones = []; }
    if (!allZones.length) allZones = COMMON_ZONES.map(function (z) { return z.zone; });
    if (allZones.indexOf("UTC") === -1) allZones.unshift("UTC");

    /* Searchable zone picker: type CT, Central, Chicago, IST, London and so on. */
    function makeZonePicker(inputId, listId, hiddenId, initialZone) {
      var input = $(inputId), list = $(listId), hidden = $(hiddenId);
      var results = [], active = -1, selectedLabel = "";
      function setZone(info) {
        hidden.value = info.zone;
        input.value = info.label;
        selectedLabel = info.label;
        close();
      }
      function close() {
        list.hidden = true;
        input.setAttribute("aria-expanded", "false");
        input.removeAttribute("aria-activedescendant");
        active = -1;
      }
      function render(query) {
        results = searchZones(query, allZones);
        active = results.length ? 0 : -1;
        var heading = normalizeZoneText(query) ? "Matching time zones" : "Common time zones";
        var html = '<li class="zone-list-heading" role="presentation">' + heading + "</li>";
        if (!results.length) {
          html += '<li class="zone-empty" role="presentation">No match. Try CT, IST, London or a city name.</li>';
        }
        html += results.map(function (info, i) {
          return '<li class="zone-option' + (i === active ? " active" : "") +
            '" role="option" id="' + listId + "-opt-" + i + '" data-index="' + i +
            '" aria-selected="' + (info.zone === hidden.value) + '">' +
            '<span class="zone-option-label">' + esc(info.label) + "</span>" +
            '<span class="zone-option-iana">' + esc(info.zone.replace(/_/g, " ")) + "</span></li>";
        }).join("");
        list.innerHTML = html;
        list.hidden = false;
        input.setAttribute("aria-expanded", "true");
        markActive();
      }
      function markActive() {
        var opts = list.querySelectorAll(".zone-option");
        opts.forEach(function (el, i) {
          el.classList.toggle("active", i === active);
          if (i === active) {
            input.setAttribute("aria-activedescendant", el.id);
            el.scrollIntoView({ block: "nearest" });
          }
        });
        if (active < 0) input.removeAttribute("aria-activedescendant");
      }
      input.addEventListener("focus", function () { render(input.value === selectedLabel ? "" : input.value); });
      input.addEventListener("input", function () { render(input.value); });
      input.addEventListener("keydown", function (e) {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          if (list.hidden) { render(input.value === selectedLabel ? "" : input.value); return; }
          active = e.key === "ArrowDown"
            ? Math.min(active + 1, results.length - 1)
            : Math.max(active - 1, 0);
          markActive();
        } else if (e.key === "Enter") {
          if (!list.hidden && active >= 0 && results[active]) {
            e.preventDefault();
            setZone(results[active]);
          }
        } else if (e.key === "Escape") {
          close();
        } else if (e.key === "Home" && !list.hidden) {
          e.preventDefault(); active = 0; markActive();
        } else if (e.key === "End" && !list.hidden) {
          e.preventDefault(); active = results.length - 1; markActive();
        }
      });
      list.addEventListener("mousedown", function (e) {
        var li = e.target.closest ? e.target.closest(".zone-option") : null;
        if (!li) return;
        e.preventDefault();
        var info = results[Number(li.getAttribute("data-index"))];
        if (info) setZone(info);
      });
      input.addEventListener("blur", function () { setTimeout(close, 120); });
      setZone(zoneInfo(initialZone));
      return {
        resolve: function () {
          if (input.value === selectedLabel && hidden.value) return hidden.value;
          var found = searchZones(input.value, allZones);
          if (found.length) { setZone(found[0]); return hidden.value; }
          return "";
        },
        set: function (zone) { setZone(zoneInfo(zone)); },
        value: function () { return hidden.value; }
      };
    }

    var localZone = "Asia/Kolkata";
    try { localZone = Intl.DateTimeFormat().resolvedOptions().timeZone || localZone; } catch (e) {}
    var fromPicker = makeZonePicker("wcFromInput", "wcFromList", "wcFrom", localZone);
    var toPicker = makeZonePicker("wcToInput", "wcToList", "wcTo", "America/Chicago");
    var swapBtn = $("wcSwap");
    if (swapBtn) swapBtn.addEventListener("click", function () {
      var a = fromPicker.value(), b = toPicker.value();
      fromPicker.set(b); toPicker.set(a);
    });

    var setNow = function () {
      var d = new Date(), pad = function (n) { return String(n).padStart(2, "0"); };
      $("wcWhen").value = d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) +
        "T" + pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds());
    };
    setNow();
    $("wcNow").addEventListener("click", setNow);
    $("wcForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var v = $("wcWhen").value, out = $("wcOut");
      var m = v.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/);
      if (!m) { out.innerHTML = '<p class="form-error">Pick a date and time first.</p>'; return; }
      var from = fromPicker.resolve(), to = toPicker.resolve();
      if (!from || !to) {
        out.innerHTML = '<p class="form-error">Choose both time zones from the list. You can search by abbreviation like CT or IST, or by city name.</p>';
        return;
      }
      var instant = zonedWallToUtc({ y: +m[1], mo: +m[2], d: +m[3], h: +m[4], mi: +m[5], s: +(m[6] || 0) }, from);
      var fmtIn = function (zone) {
        return new Intl.DateTimeFormat("en-GB", { timeZone: zone, weekday: "short",
          day: "numeric", month: "short", year: "numeric", hour: "2-digit",
          minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(instant);
      };
      var timeIn = function (zone) {
        return new Intl.DateTimeFormat("en-US", { timeZone: zone,
          hour: "numeric", minute: "2-digit", hour12: true }).format(instant);
      };
      var datePartsIn = function (zone) {
        var parts = new Intl.DateTimeFormat("en-US", { timeZone: zone,
          year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(instant);
        var v2 = {};
        parts.forEach(function (p) { v2[p.type] = Number(p.value); });
        return Date.UTC(v2.year, v2.month - 1, v2.day);
      };
      var dayDiff = Math.round((datePartsIn(to) - Date.UTC(+m[1], +m[2] - 1, +m[3])) / 86400000);
      var shift = dayDiff === -1 ? " the previous day" :
        dayDiff === 1 ? " the next day" :
        dayDiff < -1 ? " " + Math.abs(dayDiff) + " days earlier" :
        dayDiff > 1 ? " " + dayDiff + " days later" : " the same day";
      var sentence = timeIn(from) + " " + zoneInfo(from).short + " is " +
        timeIn(to) + " " + zoneInfo(to).short + shift + ".";
      out.innerHTML = '<p class="convert-sentence">' + esc(sentence) + "</p>" + rows([
        ["In " + zoneInfo(from).label, fmtIn(from) + " " + tzAbbreviation(instant, from) +
          " (" + offsetLabel(tzOffsetMinutes(instant, from)) + ")"],
        ["In " + zoneInfo(to).label, fmtIn(to) + " " + tzAbbreviation(instant, to) +
          " (" + offsetLabel(tzOffsetMinutes(instant, to)) + ")"],
        ["In UTC", instant.toISOString().replace("T", " ").replace(".000Z", " UTC")]
      ]);
    });
  }
  if (kind === "cert") {
    $("certForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var out = $("certOut"), r = parseCertificate($("certPem").value);
      if (r.error) { out.innerHTML = '<p class="form-error">' + esc(r.error) + "</p>"; return; }
      var now = new Date();
      var days = Math.floor((r.notAfter - now) / 86400000);
      var status = r.notAfter < now ? "Expired" :
        r.notBefore > now ? "Not yet valid" :
        days < 30 ? "Expiring soon" : "Valid";
      var cls = status === "Valid" ? "form-success" : "form-error";
      out.innerHTML = '<p class="' + cls + '">' + status + ": " +
        (days >= 0 ? days + " days remaining." : "expired " + Math.abs(days) + " days ago.") + "</p>" +
        rows([
          ["Subject", r.subject || "Not set"],
          ["Issuer", r.issuer || "Not set"],
          ["Names covered (SAN)", r.sans.length ? r.sans.join(", ") : "None listed"],
          ["Issued (not before)", r.notBefore.toUTCString()],
          ["Expires (not after)", r.notAfter.toUTCString()],
          ["Serial number", r.serial]
        ]);
    });
    $("certHostForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var host = $("certHost").value.trim().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/:\d+$/, "");
      var out = $("certHostOut");
      if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host)) {
        out.innerHTML = '<p class="form-error">Enter a hostname like example.com, without https or paths.</p>';
        return;
      }
      var fetchCmd = "openssl s_client -connect " + host + ":443 -servername " + host +
        " </dev/null 2>/dev/null | openssl x509 -outform PEM > " + host + ".pem";
      var datesCmd = "openssl x509 -in " + host + ".pem -noout -subject -issuer -dates";
      var checkCmd = "openssl x509 -in " + host + ".pem -noout -checkend 2592000";
      out.innerHTML = "<p>Run these in a terminal with OpenSSL. The last command succeeds silently if the certificate is valid for at least 30 more days, and prints a warning if not.</p>" +
        rows([["1. Download the certificate", fetchCmd],
              ["2. Show subject, issuer and dates", datesCmd],
              ["3. Check 30 days of validity", checkCmd]]) +
        '<p style="margin-top:14px">Copy step 1' + copyBtn(fetchCmd) + " step 2" + copyBtn(datesCmd) +
        " step 3" + copyBtn(checkCmd) + "</p>" +
        '<p class="muted">You can also open ' + esc(host) + ".pem and paste its contents into the checker above.</p>";
    });
  }

  if (kind === "jwt") {
    $("jwtForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var out = $("jwtOut"), r = decodeJwt($("jwtInput").value);
      if (r.error) { out.innerHTML = '<p class="form-error">' + esc(r.error) + "</p>"; return; }
      var p = r.payload, nowSec = Math.floor(Date.now() / 1000), lines = [];
      var timeRow = function (label, val) {
        if (typeof val !== "number") return null;
        return [label, new Date(val * 1000).toUTCString() + " (" + val + ")"];
      };
      [timeRow("Issued at (iat)", p.iat), timeRow("Not before (nbf)", p.nbf),
       timeRow("Expires (exp)", p.exp)].forEach(function (row) { if (row) lines.push(row); });
      var status = "";
      if (typeof p.exp === "number") {
        status = p.exp < nowSec
          ? '<p class="form-error">Expired ' + Math.floor((nowSec - p.exp) / 60) + " minutes ago.</p>"
          : '<p class="form-success">Not expired. Valid for about ' + Math.floor((p.exp - nowSec) / 60) + " more minutes.</p>";
      }
      if (r.header.alg && String(r.header.alg).toLowerCase() === "none")
        status += '<p class="form-error">Warning: alg is none, meaning no signature. Servers should reject this.</p>';
      out.innerHTML = status +
        '<p class="muted">Signature ' + (r.signaturePresent ? "present but not verified here" : "missing") +
        ". Decoding is not verification.</p>" +
        "<h3>Header</h3><pre class=\"code-block\">" + esc(JSON.stringify(r.header, null, 2)) + "</pre>" +
        "<h3>Payload</h3><pre class=\"code-block\">" + esc(JSON.stringify(p, null, 2)) + "</pre>" +
        (lines.length ? rows(lines) : "");
    });
  }

  if (kind === "hash") {
    $("hashForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var out = $("hashOut"), text = $("hashInput").value;
      if (!window.crypto || !crypto.subtle) {
        out.innerHTML = '<p class="form-error">Web Crypto is not available in this browser context. It needs a secure https page.</p>';
        return;
      }
      var data = new TextEncoder().encode(text);
      var algos = ["SHA-1", "SHA-256", "SHA-384", "SHA-512"];
      out.innerHTML = '<p class="muted">Hashing...</p>';
      Promise.all(algos.map(function (a) { return crypto.subtle.digest(a, data); }))
        .then(function (bufs) {
          out.innerHTML = rows(algos.map(function (a, i) {
            var hex = Array.prototype.map.call(new Uint8Array(bufs[i]),
              function (b) { return b.toString(16).padStart(2, "0"); }).join("");
            return [a, hex];
          })) + '<p style="margin-top:14px">' + algos.map(function (a, i) {
            var hex = Array.prototype.map.call(new Uint8Array(bufs[i]),
              function (b) { return b.toString(16).padStart(2, "0"); }).join("");
            return "Copy " + a + copyBtn(hex);
          }).join(" ") + "</p>";
        })
        .catch(function () {
          out.innerHTML = '<p class="form-error">Hashing failed in this browser. Try a shorter input.</p>';
        });
    });
  }

  if (kind === "emailauth") {
    var dohTxt = function (name) {
      return fetch("https://cloudflare-dns.com/dns-query?name=" + encodeURIComponent(name) + "&type=TXT",
        { headers: { accept: "application/dns-json" } })
        .then(function (r) { if (!r.ok) throw new Error("resolver " + r.status); return r.json(); })
        .then(function (data) {
          return (data.Answer || []).filter(function (a) { return a.type === 16; })
            .map(function (a) { return a.data.replace(/^"|"$/g, "").replace(/" "/g, ""); });
        });
    };
    $("eaForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var domain = $("eaDomain").value.trim().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^@/, "");
      var selector = $("eaSelector").value.trim();
      var out = $("eaOut");
      if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)) {
        out.innerHTML = '<p class="form-error">Enter a domain like example.com, without https or paths.</p>';
        return;
      }
      if (selector && !/^[a-z0-9._-]+$/i.test(selector)) {
        out.innerHTML = '<p class="form-error">Selector should be a short label like google or selector1.</p>';
        return;
      }
      out.innerHTML = '<p class="muted">Checking records for ' + esc(domain) + "...</p>";
      var jobs = [dohTxt(domain), dohTxt("_dmarc." + domain)];
      if (selector) jobs.push(dohTxt(selector + "._domainkey." + domain));
      Promise.all(jobs).then(function (res) {
        var block = function (title, r) {
          return "<h3>" + title + " " + statusBadge(r.status) + "</h3><p>" + esc(r.detail) + "</p>" +
            (r.record ? '<pre class="code-block">' + esc(r.record) + "</pre>" : "");
        };
        var html = block("SPF", assessSpf(res[0])) + block("DMARC", assessDmarc(res[1]));
        html += selector ? block("DKIM (" + esc(selector) + ")", assessDkim(res[2]))
          : "<h3>DKIM</h3><p>Not checked. Add the selector from a sent email header to check the DKIM key.</p>";
        out.innerHTML = html;
      }).catch(function () {
        out.innerHTML = '<p class="form-error">DNS lookup failed. Check your connection and try again. The records may still be fine, this only means the lookup did not complete.</p>';
      });
    });
  }

  if (kind === "regex") {
    $("rxForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var text = $("rxText").value, out = $("rxOut");
      var r = regexTest($("rxPattern").value, $("rxFlags").value, text);
      if (r.error) { out.innerHTML = '<p class="form-error">' + esc(r.error) + "</p>"; return; }
      if (!r.matches.length) {
        out.innerHTML = '<p class="form-error">No matches in the test text.</p>';
        return;
      }
      var highlighted = "", last = 0;
      r.matches.forEach(function (mt) {
        highlighted += esc(text.slice(last, mt.index)) + "<mark>" + esc(mt.match) + "</mark>";
        last = mt.index + mt.match.length;
      });
      highlighted += esc(text.slice(last));
      out.innerHTML = '<p class="form-success">' + r.matches.length + " match" +
        (r.matches.length === 1 ? "" : "es") + " found" +
        (r.truncated ? " (stopped at 1,000)" : "") + ".</p>" +
        '<pre class="code-block regex-highlight">' + highlighted + "</pre>" +
        rows(r.matches.slice(0, 50).map(function (mt, i) {
          var groups = mt.groups.map(function (g, gi) {
            return "$" + (gi + 1) + "=" + (g === undefined ? "(not set)" : g);
          }).join(", ");
          return ["Match " + (i + 1) + " at index " + mt.index,
            mt.match + (groups ? "   [" + groups + "]" : "")];
        })) +
        (r.matches.length > 50 ? '<p class="muted">Showing the first 50 matches in the list. All are highlighted above.</p>' : "");
    });
  }

  if (kind === "cidr") {
    $("cidrForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var out = $("cidrOut");
      var a = parseCidr($("cidrA").value), b = parseCidr($("cidrB").value);
      if (!a || !b) {
        out.innerHTML = '<p class="form-error">Enter networks like 10.0.0.0/16, or a network and a plain IP like 10.0.5.42.</p>';
        return;
      }
      var describe = function (label, r) {
        return [label, r.network + "/" + r.cidr + "  range " + r.network + " to " + r.broadcast +
          ", " + fmt(r.totalAddresses) + " addresses, " + fmt(r.usableHosts) + " usable hosts"];
      };
      if (!b.hasPrefix) {
        var inside = b.start >= a.start && b.start <= a.end;
        out.innerHTML = '<p class="' + (inside ? "form-success" : "form-error") + '">' +
          esc(b.ip) + (inside ? " is inside " : " is not inside ") + a.network + "/" + a.cidr + ".</p>" +
          rows([describe("Network", a), ["IP tested", b.ip]]);
        return;
      }
      var r = cidrOverlap($("cidrA").value, $("cidrB").value);
      var verdict = !r.overlap ? "No overlap. These networks are separate."
        : r.aContainsB && r.bContainsA ? "These are the same network range."
        : r.aContainsB ? "Overlap: the second network sits fully inside the first."
        : r.bContainsA ? "Overlap: the first network sits fully inside the second."
        : "Partial overlap. The shared range is " + r.overlapStart + " to " + r.overlapEnd + ".";
      out.innerHTML = '<p class="' + (r.overlap ? "form-error" : "form-success") + '">' + esc(verdict) + "</p>" +
        rows([describe("First network", a), describe("Second network", b)]);
    });
  }

  if (kind === "mac") {
    $("macForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var out = $("macOut"), bytes = parseMac($("macInput").value);
      if (!bytes) {
        out.innerHTML = '<p class="form-error">Enter a MAC address with 12 hex digits, in colon, hyphen, Cisco dotted or plain style.</p>';
        return;
      }
      var f = formatMac(bytes);
      out.innerHTML = rows([
        ["Colon style", f.colon], ["Hyphen style", f.hyphen],
        ["Cisco dotted style", f.cisco], ["Plain hex", f.plain],
        ["Type", (f.multicast ? "Multicast" : "Unicast") + ", " +
          (f.locallyAdministered ? "locally administered" : "globally administered (vendor assigned)")]
      ]) + '<p style="margin-top:14px">Copy colon' + copyBtn(f.colon) + " hyphen" + copyBtn(f.hyphen) +
        " Cisco" + copyBtn(f.cisco) + "</p>";
    });
    $("macGenForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var count = Math.min(100, Math.max(1, Number($("macCount").value) || 5));
      $("macCount").value = count;
      var list = [];
      for (var i = 0; i < count; i++) {
        var rand = new Uint8Array(6);
        crypto.getRandomValues(rand);
        list.push(formatMac(randomMacBytes(rand)).colon);
      }
      $("macGenOut").innerHTML = '<pre class="code-block">' + esc(list.join("\n")) + "</pre>" +
        '<p style="margin-top:14px">Copy all' + copyBtn(list.join("\n")) + "</p>";
    });
  }
})();
