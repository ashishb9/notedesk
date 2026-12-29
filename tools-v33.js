"use strict";
/* NoteDesk Version 33 tools (Batch 4): UPI QR, Code 128 barcode,
   WhatsApp link, GST invoice, random picker, Pomodoro, stopwatch and
   countdown, screen recorder, batch file renamer.
   Everything runs locally in the browser. Nothing typed or selected
   here is uploaded. The only optional download is the JSZip library
   code from cdnjs (pinned version with an SRI hash) when the visitor
   asks for renamed files as one ZIP; the files themselves stay here.
   The QR encoder below is the same original encoder used by the QR
   Code Generator page (tools.js does not expose it on window, so it
   is carried here unchanged rather than editing tools.js). */
(function () {

function $(id) { return document.getElementById(id); }
function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}
function inr(n) {
  return "₹" + Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function downloadBlob(blob, name) {
  var a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 800);
}
function copyText(text, btn) {
  var original = btn ? btn.textContent : "";
  function done(msg) {
    if (!btn) return;
    btn.textContent = msg;
    setTimeout(function () { btn.textContent = original; }, 1600);
  }
  if (!text) { done("Nothing to copy"); return; }
  if (typeof navigator !== "undefined" && navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(function () { done("Copied"); }, function () { done("Copy failed"); });
  } else { done("Copy failed"); }
}
function setMsg(el, text, ok) {
  if (!el) return;
  el.textContent = text || "";
  el.className = ok ? "form-success" : "form-error";
}

  /* ---------- QR code encoder (byte mode, versions 1 to 20) ----------
     Original implementation from the QR specification: UTF-8 byte mode,
     Reed-Solomon error correction over GF(256), all four EC levels,
     mask chosen by the four penalty rules. The ECC block tables below
     are the factual constants from the specification. */
  var QR_ECC_PER_BLOCK = {
    L: [7,10,15,20,26,18,20,24,30,18,20,24,26,30,22,24,28,30,28,28],
    M: [10,16,26,18,24,16,18,22,22,26,30,22,22,24,24,28,28,26,26,26],
    Q: [13,22,18,26,18,24,18,22,20,24,28,26,24,20,30,24,28,28,26,30],
    H: [17,28,22,16,22,28,26,26,24,28,24,28,22,24,24,30,28,28,26,28]
  };
  var QR_NUM_BLOCKS = {
    L: [1,1,1,1,1,2,2,2,2,4,4,4,4,4,6,6,6,6,7,8],
    M: [1,1,1,2,2,4,4,4,5,5,5,8,9,9,10,10,11,13,14,16],
    Q: [1,1,2,2,4,4,6,6,8,8,8,10,12,16,12,17,16,18,21,20],
    H: [1,1,2,4,4,4,5,6,8,8,11,11,16,16,18,16,19,21,25,25]
  };
  /* Alignment centre coordinates, indexed by version. */
  var QR_ALIGN_POS = [null,[],
    [6,18],[6,22],[6,26],[6,30],[6,34],[6,22,38],[6,24,42],[6,26,46],
    [6,28,50],[6,30,54],[6,32,58],[6,34,62],[6,26,46,66],[6,26,48,70],
    [6,26,50,74],[6,30,54,78],[6,30,56,82],[6,30,58,86],[6,34,62,90]];
  var QR_FORMAT_BITS = { L: 1, M: 0, Q: 3, H: 2 };
  var qrGfExp = null, qrGfLog = null;
  function qrGfInit() {
    if (qrGfExp) return;
    qrGfExp = new Array(512); qrGfLog = new Array(256);
    var x = 1;
    for (var i = 0; i < 255; i++) {
      qrGfExp[i] = x; qrGfLog[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11D;
    }
    for (var j = 255; j < 512; j++) qrGfExp[j] = qrGfExp[j - 255];
  }
  function qrGfMul(a, b) {
    if (!a || !b) return 0;
    return qrGfExp[qrGfLog[a] + qrGfLog[b]];
  }
  function qrRsDivisor(degree) {
    /* Generator polynomial coefficients, highest degree first, leading 1 dropped. */
    var poly = new Array(degree).fill(0);
    poly[degree - 1] = 1;
    var root = 1;
    for (var i = 0; i < degree; i++) {
      for (var j = 0; j < poly.length; j++) {
        poly[j] = qrGfMul(poly[j], root);
        if (j + 1 < poly.length) poly[j] ^= poly[j + 1];
      }
      root = qrGfMul(root, 0x02);
    }
    return poly;
  }
  function qrRsRemainder(data, divisor) {
    var result = new Array(divisor.length).fill(0);
    data.forEach(function (b) {
      var factor = b ^ result.shift();
      result.push(0);
      divisor.forEach(function (coef, i) {
        result[i] ^= qrGfMul(coef, factor);
      });
    });
    return result;
  }
  function qrTotalCodewords(version) {
    var result = (16 * version + 128) * version + 64;
    if (version >= 2) {
      var numAlign = Math.floor(version / 7) + 2;
      result -= (25 * numAlign - 10) * numAlign - 55;
      if (version >= 7) result -= 36;
    }
    return Math.floor(result / 8);
  }
  function qrDataCodewords(version, level) {
    return qrTotalCodewords(version) -
      QR_ECC_PER_BLOCK[level][version - 1] * QR_NUM_BLOCKS[level][version - 1];
  }
  function utf8Bytes(text) {
    var out = [];
    var str = String(text);
    for (var i = 0; i < str.length; i++) {
      var cp = str.codePointAt(i);
      if (cp > 0xFFFF) i++;
      if (cp < 0x80) out.push(cp);
      else if (cp < 0x800) out.push(0xC0 | (cp >> 6), 0x80 | (cp & 0x3F));
      else if (cp < 0x10000) out.push(0xE0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3F), 0x80 | (cp & 0x3F));
      else out.push(0xF0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3F), 0x80 | ((cp >> 6) & 0x3F), 0x80 | (cp & 0x3F));
    }
    return out;
  }
  function qrEncode(text, level) {
    qrGfInit();
    level = QR_ECC_PER_BLOCK[level] ? level : "M";
    var bytes = utf8Bytes(text === null || text === undefined ? "" : text);
    if (!bytes.length) return { error: "Enter some text or a URL first." };
    var version = 0, dataCw = 0;
    for (var v = 1; v <= 20; v++) {
      var capBits = qrDataCodewords(v, level) * 8;
      var headerBits = 4 + (v <= 9 ? 8 : 16);
      if (headerBits + bytes.length * 8 <= capBits) { version = v; dataCw = qrDataCodewords(v, level); break; }
    }
    if (!version) {
      var maxBytes = Math.floor((qrDataCodewords(20, level) * 8 - 20) / 8);
      return { error: "That is too long for one QR code at error correction level " + level +
        ". The limit here is about " + maxBytes + " bytes (plain ASCII letters count as one byte each). " +
        "Shorten the text or pick a lower error correction level." };
    }
    /* Bitstream: mode 0100, length, data, terminator, byte align, pads. */
    var bits = [];
    function pushBits(val, len) {
      for (var i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
    }
    pushBits(0x4, 4);
    pushBits(bytes.length, version <= 9 ? 8 : 16);
    bytes.forEach(function (b) { pushBits(b, 8); });
    var capBitsTotal = dataCw * 8;
    var terminator = Math.min(4, capBitsTotal - bits.length);
    for (var t = 0; t < terminator; t++) bits.push(0);
    while (bits.length % 8) bits.push(0);
    var padBytes = [0xEC, 0x11], padIndex = 0;
    while (bits.length < capBitsTotal) { pushBits(padBytes[padIndex % 2], 8); padIndex++; }
    var dataBytes = [];
    for (var i = 0; i < bits.length; i += 8) {
      var byte = 0;
      for (var j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
      dataBytes.push(byte);
    }
    /* Split into blocks, compute ECC, interleave. */
    var eccPerBlock = QR_ECC_PER_BLOCK[level][version - 1];
    var numBlocks = QR_NUM_BLOCKS[level][version - 1];
    var totalCw = qrTotalCodewords(version);
    var shortBlockTotal = Math.floor(totalCw / numBlocks);
    var numLong = totalCw % numBlocks;
    var divisor = qrRsDivisor(eccPerBlock);
    var blocks = [], offset = 0;
    for (var b = 0; b < numBlocks; b++) {
      var dataLen = shortBlockTotal - eccPerBlock + (b >= numBlocks - numLong ? 1 : 0);
      var blockData = dataBytes.slice(offset, offset + dataLen);
      offset += dataLen;
      blocks.push({ data: blockData, ecc: qrRsRemainder(blockData, divisor) });
    }
    var finalBytes = [];
    var maxDataLen = Math.max.apply(null, blocks.map(function (bl) { return bl.data.length; }));
    for (var k = 0; k < maxDataLen; k++) {
      blocks.forEach(function (bl) { if (k < bl.data.length) finalBytes.push(bl.data[k]); });
    }
    for (var e = 0; e < eccPerBlock; e++) {
      blocks.forEach(function (bl) { finalBytes.push(bl.ecc[e]); });
    }
    /* Build the module matrix. */
    var size = version * 4 + 17;
    var modules = [], isFunction = [];
    for (var y = 0; y < size; y++) {
      modules.push(new Array(size).fill(false));
      isFunction.push(new Array(size).fill(false));
    }
    function setFn(x, yy, dark) {
      if (x >= 0 && x < size && yy >= 0 && yy < size) {
        modules[yy][x] = !!dark;
        isFunction[yy][x] = true;
      }
    }
    /* Timing patterns. */
    for (var i2 = 0; i2 < size; i2++) {
      setFn(6, i2, i2 % 2 === 0);
      setFn(i2, 6, i2 % 2 === 0);
    }
    /* Finder patterns with separators. */
    function finder(cx, cy) {
      for (var dy = -4; dy <= 4; dy++) {
        for (var dx = -4; dx <= 4; dx++) {
          var dist = Math.max(Math.abs(dx), Math.abs(dy));
          setFn(cx + dx, cy + dy, dist !== 2 && dist !== 4);
        }
      }
    }
    finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
    /* Alignment patterns. */
    var align = QR_ALIGN_POS[version];
    align.forEach(function (ay) {
      align.forEach(function (ax) {
        var overlapsFinder =
          (ax <= 8 && ay <= 8) || (ax >= size - 9 && ay <= 8) || (ax <= 8 && ay >= size - 9);
        if (overlapsFinder) return;
        for (var dy = -2; dy <= 2; dy++) {
          for (var dx = -2; dx <= 2; dx++) {
            setFn(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
          }
        }
      });
    });
    /* Reserve format information areas (filled after mask choice). */
    function drawFormat(mask) {
      var data = (QR_FORMAT_BITS[level] << 3) | mask;
      var rem = data;
      for (var i3 = 0; i3 < 10; i3++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
      var bitsFmt = ((data << 10) | rem) ^ 0x5412;
      function bit(i4) { return ((bitsFmt >>> i4) & 1) !== 0; }
      var i5;
      for (i5 = 0; i5 <= 5; i5++) setFn(8, i5, bit(i5));
      setFn(8, 7, bit(6));
      setFn(8, 8, bit(7));
      setFn(7, 8, bit(8));
      for (i5 = 9; i5 < 15; i5++) setFn(14 - i5, 8, bit(i5));
      for (i5 = 0; i5 < 8; i5++) setFn(size - 1 - i5, 8, bit(i5));
      for (i5 = 8; i5 < 15; i5++) setFn(8, size - 15 + i5, bit(i5));
      setFn(8, size - 8, true); /* dark module */
    }
    drawFormat(0);
    /* Version information for version 7 and up. */
    if (version >= 7) {
      var remV = version;
      for (var i6 = 0; i6 < 12; i6++) remV = (remV << 1) ^ ((remV >>> 11) * 0x1F25);
      var bitsVer = (version << 12) | remV;
      for (var i7 = 0; i7 < 18; i7++) {
        var dark = ((bitsVer >>> i7) & 1) !== 0;
        setFn(size - 11 + (i7 % 3), Math.floor(i7 / 3), dark);
        setFn(Math.floor(i7 / 3), size - 11 + (i7 % 3), dark);
      }
    }
    /* Place data bits in the zigzag, skipping column 6. */
    var dataBits = [];
    finalBytes.forEach(function (byte2) {
      for (var i8 = 7; i8 >= 0; i8--) dataBits.push((byte2 >>> i8) & 1);
    });
    var bitIndex = 0;
    for (var right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (var vert = 0; vert < size; vert++) {
        for (var j2 = 0; j2 < 2; j2++) {
          var x = right - j2;
          var upward = ((right + 1) & 2) === 0;
          var yy2 = upward ? size - 1 - vert : vert;
          if (!isFunction[yy2][x]) {
            modules[yy2][x] = bitIndex < dataBits.length ? dataBits[bitIndex] === 1 : false;
            bitIndex++;
          }
        }
      }
    }
    /* Try every mask, keep the lowest penalty. */
    function maskBit(mask, x, yy3) {
      switch (mask) {
        case 0: return (x + yy3) % 2 === 0;
        case 1: return yy3 % 2 === 0;
        case 2: return x % 3 === 0;
        case 3: return (x + yy3) % 3 === 0;
        case 4: return (Math.floor(x / 3) + Math.floor(yy3 / 2)) % 2 === 0;
        case 5: { var p = x * yy3; return p % 2 + p % 3 === 0; }
        case 6: { var p2 = x * yy3; return (p2 % 2 + p2 % 3) % 2 === 0; }
        case 7: return ((x + yy3) % 2 + (x * yy3) % 3) % 2 === 0;
      }
      return false;
    }
    function applyMask(mask) {
      for (var yy4 = 0; yy4 < size; yy4++) {
        for (var x2 = 0; x2 < size; x2++) {
          if (!isFunction[yy4][x2] && maskBit(mask, x2, yy4)) {
            modules[yy4][x2] = !modules[yy4][x2];
          }
        }
      }
    }
    function penalty() {
      var score = 0, x3, y3, run, color;
      /* Rule 1: runs of five or more same-colour modules. */
      for (y3 = 0; y3 < size; y3++) {
        run = 1; color = modules[y3][0];
        for (x3 = 1; x3 < size; x3++) {
          if (modules[y3][x3] === color) run++;
          else { if (run >= 5) score += run - 2; run = 1; color = modules[y3][x3]; }
        }
        if (run >= 5) score += run - 2;
      }
      for (x3 = 0; x3 < size; x3++) {
        run = 1; color = modules[0][x3];
        for (y3 = 1; y3 < size; y3++) {
          if (modules[y3][x3] === color) run++;
          else { if (run >= 5) score += run - 2; run = 1; color = modules[y3][x3]; }
        }
        if (run >= 5) score += run - 2;
      }
      /* Rule 2: 2x2 blocks of the same colour. */
      for (y3 = 0; y3 < size - 1; y3++) {
        for (x3 = 0; x3 < size - 1; x3++) {
          var c = modules[y3][x3];
          if (c === modules[y3][x3 + 1] && c === modules[y3 + 1][x3] && c === modules[y3 + 1][x3 + 1]) score += 3;
        }
      }
      /* Rule 3: finder-like pattern with a four-module light run. */
      var patA = [1,0,1,1,1,0,1,0,0,0,0], patB = [0,0,0,0,1,0,1,1,1,0,1];
      function matchesPat(get, start) {
        var a = true, b = true;
        for (var i9 = 0; i9 < 11; i9++) {
          var val = get(start + i9) ? 1 : 0;
          if (val !== patA[i9]) a = false;
          if (val !== patB[i9]) b = false;
        }
        return a || b;
      }
      for (y3 = 0; y3 < size; y3++) {
        for (x3 = 0; x3 + 11 <= size; x3++) {
          if (matchesPat(function (xx) { return modules[y3][xx]; }, x3)) score += 40;
        }
      }
      for (x3 = 0; x3 < size; x3++) {
        for (y3 = 0; y3 + 11 <= size; y3++) {
          if (matchesPat(function (yy5) { return modules[yy5][x3]; }, y3)) score += 40;
        }
      }
      /* Rule 4: proportion of dark modules. */
      var dark = 0;
      modules.forEach(function (row) { row.forEach(function (m) { if (m) dark++; }); });
      var percent = dark * 100 / (size * size);
      var lower = Math.floor(Math.abs(percent - 50) / 5);
      score += lower * 10;
      return score;
    }
    var bestMask = 0, bestScore = Infinity;
    for (var mask = 0; mask < 8; mask++) {
      applyMask(mask);
      drawFormat(mask);
      var score = penalty();
      if (score < bestScore) { bestScore = score; bestMask = mask; }
      applyMask(mask); /* undo */
    }
    applyMask(bestMask);
    drawFormat(bestMask);
    return {
      version: version, size: size, level: level, mask: bestMask,
      byteLength: bytes.length,
      modules: modules.map(function (row) {
        return row.map(function (m) { return m ? 1 : 0; });
      })
    };
  }
  function qrSvgString(qr, fg, bg, scale) {
    if (!/^#[0-9a-f]{6}$/i.test(fg)) fg = "#000000"; if (!/^#[0-9a-f]{6}$/i.test(bg)) bg = "#ffffff";
    scale = scale || 8;
    var border = 4;
    var dim = (qr.size + border * 2) * scale;
    var path = "";
    qr.modules.forEach(function (row, y) {
      row.forEach(function (m, x) {
        if (m) path += "M" + (x + border) * scale + " " + (y + border) * scale +
          "h" + scale + "v" + scale + "h-" + scale + "z";
      });
    });
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + dim + '" height="' + dim +
      '" viewBox="0 0 ' + dim + " " + dim + '"><rect width="100%" height="100%" fill="' +
      bg + '"/><path d="' + path + '" fill="' + fg + '"/></svg>';
  }

/* ---------- UPI payload ---------- */
function upiPayload(opts) {
  opts = opts || {};
  var pa = String(opts.pa || "").trim();
  var pn = String(opts.pn || "").trim();
  if (!/^[A-Za-z0-9._\-]+@[A-Za-z][A-Za-z0-9.\-]*[A-Za-z0-9]$/.test(pa)) {
    return { error: "Enter a valid UPI ID (VPA), for example yourname@okhdfcbank or 9876543210@paytm." };
  }
  if (!pn) return { error: "Enter the payee name exactly as it should appear in the payment app." };
  var params = [["pa", pa], ["pn", pn]];
  var am = opts.am;
  if (am !== null && am !== undefined && String(am).trim() !== "") {
    var amount = Number(am);
    if (!isFinite(amount) || amount <= 0) return { error: "Amount must be more than zero, or leave it blank to let the payer type it." };
    if (amount > 10000000) return { error: "That amount looks too large for a UPI QR code. Check it and try again." };
    params.push(["am", amount.toFixed(2)]);
    params.push(["cu", "INR"]);
  }
  var tn = String(opts.tn || "").trim();
  if (tn) params.push(["tn", tn.slice(0, 80)]);
  var tr = String(opts.tr || "").trim();
  if (tr) {
    if (!/^[A-Za-z0-9.\-]{1,35}$/.test(tr)) return { error: "Transaction reference can use letters, numbers, dots and hyphens only, up to 35 characters." };
    params.push(["tr", tr]);
  }
  var mc = String(opts.mc || "").trim();
  if (mc) {
    if (!/^\d{4}$/.test(mc)) return { error: "Merchant category code (mc) is 4 digits, or leave it blank." };
    params.push(["mc", mc]);
  }
  var url = "upi://pay?" + params.map(function (p) {
    return p[0] + "=" + encodeURIComponent(p[1]);
  }).join("&");
  return { url: url, pa: pa, pn: pn };
}

/* ---------- Code 128 (subset B, own implementation) ----------
   Width table: each value 0 to 105 is six bar/space widths summing
   to 11 modules; 106 is the stop pattern summing to 13. These are
   the factual constants from the Code 128 specification. */
var CODE128_WIDTHS = [
  "212222","222122","222221","121223","121322","131222","122213","122312","132212","221213",
  "221312","231212","112232","122132","122231","113222","123122","123221","223211","221132",
  "221231","213212","223112","312131","311222","321122","321221","312212","322112","322211",
  "212123","212321","232121","111323","131123","131321","112313","132113","132311","211313",
  "231113","231311","112133","112331","132131","113123","113321","133121","313121","211331",
  "231131","213113","213311","213131","311123","311321","331121","312113","312311","332111",
  "314111","221411","431111","111224","111422","121124","121421","141122","141221","112214",
  "112412","122114","122411","142112","142211","241211","221114","413111","241112","134111",
  "111242","121142","121241","114212","124112","124211","411212","421112","421211","212141",
  "214121","412121","111143","111341","131141","114113","114311","411113","411311","113141",
  "114131","311141","411131","211412","211214","211232","2331112"
];
function code128Encode(text) {
  text = String(text == null ? "" : text);
  if (!text) return { error: "Type the text or number for the barcode first." };
  if (text.length > 80) return { error: "Keep it to 80 characters or fewer. Longer codes get too wide to scan reliably." };
  var values = [104]; /* Start B */
  for (var i = 0; i < text.length; i++) {
    var code = text.charCodeAt(i);
    if (code < 32 || code > 126) {
      return { error: "Code 128 subset B here covers plain ASCII letters, numbers and symbols (space to ~). Remove character " + (i + 1) + " and try again." };
    }
    values.push(code - 32);
  }
  var sum = 104;
  for (var j = 1; j < values.length; j++) sum += values[j] * j;
  var checksum = sum % 103;
  values.push(checksum);
  values.push(106); /* Stop */
  var bars = [], x = 0;
  values.forEach(function (v) {
    var widths = CODE128_WIDTHS[v];
    for (var k = 0; k < widths.length; k++) {
      var w = Number(widths[k]);
      if (k % 2 === 0) bars.push({ x: x, w: w });
      x += w;
    }
  });
  return { text: text, values: values, checksum: checksum, bars: bars, modules: x };
}
function code128Svg(text, opts) {
  opts = opts || {};
  var enc = code128Encode(text);
  if (enc.error) return enc;
  var moduleWidth = Math.max(1, Math.min(6, Number(opts.moduleWidth) || 2));
  var height = Math.max(30, Math.min(300, Number(opts.height) || 90));
  var quiet = 10; /* quiet zone in modules, each side */
  var width = (enc.modules + quiet * 2) * moduleWidth;
  var showText = opts.showText !== false;
  var textH = showText ? 22 : 0;
  var rects = enc.bars.map(function (b) {
    return '<rect x="' + (b.x + quiet) * moduleWidth + '" y="0" width="' + b.w * moduleWidth +
      '" height="' + height + '"/>';
  }).join("");
  var label = showText
    ? '<text x="' + width / 2 + '" y="' + (height + 16) + '" text-anchor="middle" ' +
      'font-family="monospace" font-size="14" fill="#000000">' + esc(enc.text) + "</text>"
    : "";
  var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + (height + textH) +
    '" viewBox="0 0 ' + width + " " + (height + textH) + '" role="img" aria-label="Code 128 barcode for ' +
    esc(enc.text) + '"><rect width="100%" height="100%" fill="#ffffff"/><g fill="#000000">' +
    rects + "</g>" + label + "</svg>";
  return { svg: svg, width: width, height: height + textH, checksum: enc.checksum, modules: enc.modules };
}

/* ---------- WhatsApp click to chat link ---------- */
function whatsappLink(countryCode, phone, message) {
  var cc = String(countryCode || "").replace(/\D/g, "").replace(/^0+/, "");
  var num = String(phone || "").replace(/\D/g, "");
  if (!cc) return { error: "Enter the country code, for example 91 for India." };
  if (cc.length > 4) return { error: "Country code looks too long. For India it is just 91." };
  if (num.indexOf("00") === 0) num = num.slice(2);
  if (num.charAt(0) === "0") num = num.replace(/^0+/, "");
  if (num.indexOf(cc) === 0 && num.length > 10 && cc.length + 10 <= num.length) {
    /* Number already includes the country code; do not double it. */
    num = num.slice(cc.length);
  }
  if (num.length < 6 || num.length > 12) {
    return { error: "Enter the mobile number without the country code, for example 9876543210 for India." };
  }
  var full = cc + num;
  if (full.length < 8 || full.length > 15) return { error: "That full number is not a plausible international number. Check the country code and number." };
  var url = "https://wa.me/" + full;
  var msg = String(message || "").trim();
  if (msg) url += "?text=" + encodeURIComponent(msg);
  return { url: url, full: full };
}

/* ---------- GST invoice maths ---------- */
function gstInvoiceCalc(items, place) {
  if (!Array.isArray(items) || !items.length) return { error: "Add at least one item row." };
  var rows = [], subtotal = 0, cgst = 0, sgst = 0, igst = 0;
  for (var i = 0; i < items.length; i++) {
    var it = items[i] || {};
    var qty = Number(it.qty), price = Number(it.price), rate = Number(it.rate);
    if (!isFinite(qty) || qty <= 0) return { error: "Item " + (i + 1) + ": quantity must be more than zero." };
    if (!isFinite(price) || price < 0) return { error: "Item " + (i + 1) + ": rate per unit cannot be negative." };
    if (!isFinite(rate) || rate < 0 || rate > 100) return { error: "Item " + (i + 1) + ": GST rate must be between 0 and 100 percent." };
    var taxable = qty * price;
    var tax = taxable * rate / 100;
    var row = {
      desc: String(it.desc || "").trim() || ("Item " + (i + 1)),
      hsn: String(it.hsn || "").trim(),
      qty: qty, price: price, rate: rate, taxable: taxable, tax: tax,
      cgst: 0, sgst: 0, igst: 0, total: taxable + tax
    };
    if (place === "inter") { row.igst = tax; igst += tax; }
    else { row.cgst = tax / 2; row.sgst = tax / 2; cgst += tax / 2; sgst += tax / 2; }
    subtotal += taxable;
    rows.push(row);
  }
  var taxTotal = cgst + sgst + igst;
  var grandRaw = subtotal + taxTotal;
  var grand = Math.round(grandRaw);
  return {
    rows: rows, subtotal: subtotal, cgst: cgst, sgst: sgst, igst: igst,
    taxTotal: taxTotal, grandRaw: grandRaw, grand: grand,
    roundOff: grand - grandRaw, place: place === "inter" ? "inter" : "intra"
  };
}
function amountInWordsINR(amount) {
  var n = Math.round(Math.abs(Number(amount) || 0));
  if (n === 0) return "Zero rupees only";
  var ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
    "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  var tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  function two(x) {
    if (x < 20) return ones[x];
    return tens[Math.floor(x / 10)] + (x % 10 ? " " + ones[x % 10] : "");
  }
  function three(x) {
    var h = Math.floor(x / 100), r = x % 100;
    return (h ? ones[h] + " Hundred" + (r ? " " : "") : "") + (r ? two(r) : "");
  }
  var parts = [];
  var crore = Math.floor(n / 10000000); n %= 10000000;
  var lakh = Math.floor(n / 100000); n %= 100000;
  var thousand = Math.floor(n / 1000); n %= 1000;
  if (crore) parts.push(three(crore) + " Crore");
  if (lakh) parts.push(two(lakh) + " Lakh");
  if (thousand) parts.push(two(thousand) + " Thousand");
  if (n) parts.push(three(n));
  return parts.join(" ") + " rupees only";
}
function gstinLooksValid(gstin) {
  var s = String(gstin || "").trim().toUpperCase();
  if (!s) return null;
  return /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(s);
}

/* ---------- Crypto random picker ---------- */
function randomIntBelow(max, cryptoObj) {
  max = Math.floor(Number(max));
  if (!(max > 0)) return 0;
  var c = cryptoObj || (typeof crypto !== "undefined" ? crypto : null);
  if (!c || !c.getRandomValues) throw new Error("Secure random numbers are not available in this browser.");
  var limit = Math.floor(4294967296 / max) * max;
  var buf = new Uint32Array(1);
  var value;
  do { c.getRandomValues(buf); value = buf[0]; } while (value >= limit);
  return value % max;
}
function shuffled(list, cryptoObj) {
  var out = list.slice();
  for (var i = out.length - 1; i > 0; i--) {
    var j = randomIntBelow(i + 1, cryptoObj);
    var t = out[i]; out[i] = out[j]; out[j] = t;
  }
  return out;
}
function parseNameList(text) {
  return String(text || "").split(/[\n,;]+/).map(function (s) { return s.trim(); })
    .filter(function (s) { return s.length > 0; });
}
function makeTeams(names, teamCount, cryptoObj) {
  names = (names || []).filter(function (s) { return String(s).trim(); });
  teamCount = Math.floor(Number(teamCount));
  if (names.length < 2) return { error: "Add at least two names, one per line." };
  if (!(teamCount >= 2)) return { error: "Choose at least 2 teams." };
  if (teamCount > names.length) return { error: "You cannot have more teams than people. Add names or reduce the team count." };
  var mixed = shuffled(names, cryptoObj);
  var teams = [];
  for (var i = 0; i < teamCount; i++) teams.push([]);
  mixed.forEach(function (name, idx) { teams[idx % teamCount].push(name); });
  return { teams: teams };
}
function pickWinners(names, count, cryptoObj) {
  names = (names || []).filter(function (s) { return String(s).trim(); });
  count = Math.floor(Number(count));
  if (!names.length) return { error: "Add at least one name, one per line." };
  if (!(count >= 1)) return { error: "Pick at least 1 winner." };
  if (count > names.length) return { error: "You asked for more winners than names. Lower the count." };
  return { winners: shuffled(names, cryptoObj).slice(0, count) };
}

/* ---------- Time helpers ---------- */
function pad2(n) { return (n < 10 ? "0" : "") + n; }
function formatClock(totalSeconds) {
  totalSeconds = Math.max(0, Math.ceil(Number(totalSeconds) || 0));
  var h = Math.floor(totalSeconds / 3600);
  var m = Math.floor((totalSeconds % 3600) / 60);
  var s = totalSeconds % 60;
  return (h ? h + ":" + pad2(m) : pad2(m)) + ":" + pad2(s);
}
function formatStopwatch(ms) {
  ms = Math.max(0, Math.floor(Number(ms) || 0));
  var totalSeconds = Math.floor(ms / 1000);
  var h = Math.floor(totalSeconds / 3600);
  var m = Math.floor((totalSeconds % 3600) / 60);
  var s = totalSeconds % 60;
  var cs = Math.floor((ms % 1000) / 10);
  return (h ? h + ":" + pad2(m) : pad2(m)) + ":" + pad2(s) + "." + pad2(cs);
}
function pomodoroNext(phase, completedFocus, sessionsBeforeLong) {
  completedFocus = Number(completedFocus) || 0;
  sessionsBeforeLong = Math.max(2, Math.floor(Number(sessionsBeforeLong)) || 4);
  if (phase === "focus") {
    var done = completedFocus + 1;
    return { phase: done % sessionsBeforeLong === 0 ? "long" : "short", completedFocus: done };
  }
  return { phase: "focus", completedFocus: completedFocus };
}

/* ---------- Batch rename ---------- */
function sanitizeFileName(name) {
  var s = String(name || "").replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-")
    .replace(/\s+/g, " ").trim().replace(/^\.+/, "").replace(/[. ]+$/, "");
  return s || "file";
}
function renamePlan(fileNames, opts) {
  opts = opts || {};
  var pattern = String(opts.pattern == null ? "{name}-{n}" : opts.pattern);
  if (!pattern.trim()) return { error: "Type a naming pattern, for example holiday-{n} or {name}-edited." };
  var start = Math.floor(Number(opts.start));
  if (!isFinite(start) || start < 0) start = 1;
  var pad = Math.max(0, Math.min(8, Math.floor(Number(opts.pad)) || 0));
  var find = String(opts.find || "");
  var replace = String(opts.replace || "");
  var caseMode = opts.caseMode || "keep";
  var keepExt = opts.keepExt !== false;
  var used = {};
  var today = opts.date || new Date().toISOString().slice(0, 10);
  return {
    names: (fileNames || []).map(function (original, idx) {
      var name = String(original || "file");
      var dot = name.lastIndexOf(".");
      var base = dot > 0 ? name.slice(0, dot) : name;
      var ext = dot > 0 ? name.slice(dot + 1) : "";
      if (find) base = base.split(find).join(replace);
      var num = String(start + idx);
      while (num.length < pad) num = "0" + num;
      var out = pattern
        .split("{name}").join(base)
        .split("{n}").join(num)
        .split("{ext}").join(ext)
        .split("{date}").join(today);
      if (caseMode === "lower") out = out.toLowerCase();
      else if (caseMode === "upper") out = out.toUpperCase();
      else if (caseMode === "title") {
        out = out.toLowerCase().replace(/(^|[\s\-_])([a-z])/g, function (m, sep, ch) { return sep + ch.toUpperCase(); });
      }
      out = sanitizeFileName(out);
      if (keepExt && ext && out.toLowerCase().slice(-(ext.length + 1)) !== "." + ext.toLowerCase()) {
        out = out + "." + ext;
      }
      var candidate = out, suffix = 2;
      while (used[candidate.toLowerCase()]) {
        var d = candidate.lastIndexOf(".");
        candidate = d > 0
          ? candidate.slice(0, d) + "-" + suffix + candidate.slice(d)
          : candidate + "-" + suffix;
        suffix++;
      }
      used[candidate.toLowerCase()] = true;
      return candidate;
    })
  };
}

var api = {
  qrEncode: qrEncode,
  qrSvgString: qrSvgString,
  upiPayload: upiPayload,
  code128Encode: code128Encode,
  code128Svg: code128Svg,
  whatsappLink: whatsappLink,
  gstInvoiceCalc: gstInvoiceCalc,
  amountInWordsINR: amountInWordsINR,
  gstinLooksValid: gstinLooksValid,
  randomIntBelow: randomIntBelow,
  shuffled: shuffled,
  parseNameList: parseNameList,
  makeTeams: makeTeams,
  pickWinners: pickWinners,
  formatClock: formatClock,
  formatStopwatch: formatStopwatch,
  pomodoroNext: pomodoroNext,
  sanitizeFileName: sanitizeFileName,
  renamePlan: renamePlan
};
if (typeof window !== "undefined") window.NoteDeskV33 = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
if (typeof document === "undefined") return;

var main = document.querySelector("main[data-tool]");
var kind = main ? main.getAttribute("data-tool") : "";
document.querySelectorAll("form").forEach(function (f) {
  f.addEventListener("submit", function (e) { e.preventDefault(); });
});

/* ---------- UPI QR wiring ---------- */
if (kind === "upiqr" && $("upiPa")) {
  var currentQr = null, currentPayload = "";
  var runUpi = function () {
    var r = upiPayload({
      pa: $("upiPa").value, pn: $("upiPn").value, am: $("upiAm").value,
      tn: $("upiTn").value, tr: $("upiTr").value, mc: $("upiMc").value
    });
    var out = $("upiOut"), box = $("upiBox");
    if (r.error) {
      currentQr = null; currentPayload = "";
      box.innerHTML = ""; setMsg(out, r.error, false);
      $("upiPng").disabled = true; $("upiSvg").disabled = true; $("upiCopy").disabled = true;
      $("upiPayload").value = "";
      return;
    }
    var qr = qrEncode(r.url, "M");
    if (qr.error) { setMsg(out, qr.error, false); return; }
    currentQr = qr; currentPayload = r.url;
    box.innerHTML = qrSvgString(qr, "#000000", "#ffffff", 8);
    var svg = box.querySelector("svg");
    if (svg) { svg.style.maxWidth = "320px"; svg.style.width = "100%"; svg.style.height = "auto"; }
    $("upiPayload").value = r.url;
    setMsg(out, "QR ready. Scan it with any UPI app to check the name and amount before you print or share it.", true);
    $("upiPng").disabled = false; $("upiSvg").disabled = false; $("upiCopy").disabled = false;
  };
  ["upiPa", "upiPn", "upiAm", "upiTn", "upiTr", "upiMc"].forEach(function (id) {
    $(id).addEventListener("input", runUpi);
  });
  $("upiCopy").addEventListener("click", function () { copyText(currentPayload, this); });
  $("upiSvg").addEventListener("click", function () {
    if (!currentQr) return;
    downloadBlob(new Blob([qrSvgString(currentQr, "#000000", "#ffffff", 16)], { type: "image/svg+xml" }), "upi-qr.svg");
  });
  $("upiPng").addEventListener("click", function () {
    if (!currentQr) return;
    var border = 4, scale = 24;
    var dim = (currentQr.size + border * 2) * scale;
    var canvas = document.createElement("canvas");
    canvas.width = dim; canvas.height = dim;
    var ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, dim, dim);
    ctx.fillStyle = "#000000";
    currentQr.modules.forEach(function (row, y) {
      row.forEach(function (m, x) {
        if (m) ctx.fillRect((x + border) * scale, (y + border) * scale, scale, scale);
      });
    });
    canvas.toBlob(function (blob) { if (blob) downloadBlob(blob, "upi-qr.png"); }, "image/png");
  });
  runUpi();
}

/* ---------- Barcode wiring ---------- */
if (kind === "barcode" && $("bcText")) {
  var currentSvg = "";
  var runBarcode = function () {
    var r = code128Svg($("bcText").value, {
      moduleWidth: Number($("bcWidth").value),
      height: Number($("bcHeight").value),
      showText: $("bcShowText").checked
    });
    var out = $("bcOut"), box = $("bcBox");
    if (r.error) {
      currentSvg = ""; box.innerHTML = ""; setMsg(out, r.error, false);
      $("bcPng").disabled = true; $("bcSvg").disabled = true;
      return;
    }
    currentSvg = r.svg;
    box.innerHTML = r.svg;
    var svg = box.querySelector("svg");
    if (svg) { svg.style.maxWidth = "100%"; svg.style.height = "auto"; }
    setMsg(out, "Code 128 (subset B) ready, " + r.modules + " modules wide including start, checksum " +
      r.checksum + " and stop. Keep the white quiet zones on both sides when you print.", true);
    $("bcPng").disabled = false; $("bcSvg").disabled = false;
  };
  ["bcText", "bcWidth", "bcHeight", "bcShowText"].forEach(function (id) {
    $(id).addEventListener("input", runBarcode);
    $(id).addEventListener("change", runBarcode);
  });
  $("bcSvg").addEventListener("click", function () {
    if (currentSvg) downloadBlob(new Blob([currentSvg], { type: "image/svg+xml" }), "barcode-code128.svg");
  });
  $("bcPng").addEventListener("click", function () {
    if (!currentSvg) return;
    var img = new Image();
    var url = URL.createObjectURL(new Blob([currentSvg], { type: "image/svg+xml" }));
    img.onload = function () {
      var canvas = document.createElement("canvas");
      canvas.width = img.width * 3; canvas.height = img.height * 3;
      var ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob(function (blob) { if (blob) downloadBlob(blob, "barcode-code128.png"); }, "image/png");
    };
    img.src = url;
  });
  runBarcode();
}

/* ---------- WhatsApp link wiring ---------- */
if (kind === "whatsapp" && $("waPhone")) {
  var runWa = function () {
    var r = whatsappLink($("waCc").value, $("waPhone").value, $("waMsg").value);
    var out = $("waOut");
    if (r.error) {
      $("waLink").value = ""; setMsg(out, r.error, false);
      $("waCopy").disabled = true; $("waOpen").removeAttribute("href");
      return;
    }
    $("waLink").value = r.url;
    $("waOpen").href = r.url;
    setMsg(out, "Link ready for +" + r.full + ". Anyone who opens it starts a chat with that number; the message is only prefilled, not sent.", true);
    $("waCopy").disabled = false;
  };
  ["waCc", "waPhone", "waMsg"].forEach(function (id) { $(id).addEventListener("input", runWa); });
  $("waCopy").addEventListener("click", function () { copyText($("waLink").value, this); });
  runWa();
}

/* ---------- GST invoice wiring ---------- */
if (kind === "gstinvoice" && $("invItems")) {
  var itemRow = function (desc, hsn, qty, price, rate) {
    var wrap = document.createElement("div");
    wrap.className = "form-group inv-row";
    wrap.innerHTML =
      '<label>Description <input class="inv-desc" type="text" value="' + esc(desc || "") + '" placeholder="For example Web design service"></label>' +
      '<label>HSN or SAC <input class="inv-hsn" type="text" value="' + esc(hsn || "") + '" placeholder="Optional"></label>' +
      '<label>Qty <input class="inv-qty" type="number" min="0" step="any" value="' + esc(qty == null ? 1 : qty) + '"></label>' +
      '<label>Rate per unit (₹) <input class="inv-price" type="number" min="0" step="any" value="' + esc(price == null ? "" : price) + '"></label>' +
      '<label>GST % <select class="inv-rate">' +
      [0, 5, 12, 18, 28].map(function (r) {
        return '<option value="' + r + '"' + (Number(rate) === r ? " selected" : "") + ">" + r + "%</option>";
      }).join("") + "</select></label>" +
      '<button class="btn btn-ghost-dark inv-remove" type="button">Remove item</button>';
    wrap.querySelector(".inv-remove").addEventListener("click", function () {
      if ($("invItems").children.length > 1) { wrap.remove(); runInvoice(); }
    });
    wrap.addEventListener("input", runInvoice);
    wrap.addEventListener("change", runInvoice);
    return wrap;
  };
  var collectItems = function () {
    return Array.prototype.map.call($("invItems").children, function (row) {
      return {
        desc: row.querySelector(".inv-desc").value,
        hsn: row.querySelector(".inv-hsn").value,
        qty: row.querySelector(".inv-qty").value,
        price: row.querySelector(".inv-price").value,
        rate: row.querySelector(".inv-rate").value
      };
    });
  };
  var runInvoice = function () {
    var place = $("invPlace").value;
    var r = gstInvoiceCalc(collectItems(), place);
    var out = $("invOut"), sheet = $("printSheet");
    if (r.error) { setMsg(out, r.error, false); sheet.innerHTML = ""; return; }
    var warn = "";
    [["Seller", $("invSellerGstin").value], ["Buyer", $("invBuyerGstin").value]].forEach(function (pair) {
      if (gstinLooksValid(pair[1]) === false) {
        warn += " " + pair[0] + " GSTIN does not match the usual 15 character pattern; check it before issuing.";
      }
    });
    setMsg(out, "Invoice preview updated." + warn, !warn);
    var rowsHtml = r.rows.map(function (row, i) {
      return "<tr><td>" + (i + 1) + "</td><td>" + esc(row.desc) + "</td><td>" + esc(row.hsn || "-") +
        "</td><td>" + row.qty + "</td><td>" + inr(row.price) + "</td><td>" + inr(row.taxable) +
        "</td><td>" + row.rate + "%</td><td>" + inr(row.total) + "</td></tr>";
    }).join("");
    var taxLines = place === "inter"
      ? "<tr><td colspan=\"7\">IGST</td><td>" + inr(r.igst) + "</td></tr>"
      : "<tr><td colspan=\"7\">CGST</td><td>" + inr(r.cgst) + "</td></tr>" +
        "<tr><td colspan=\"7\">SGST</td><td>" + inr(r.sgst) + "</td></tr>";
    sheet.innerHTML =
      "<h2>Tax Invoice</h2>" +
      "<p><strong>Invoice no:</strong> " + esc($("invNo").value || "-") +
      " &nbsp; <strong>Date:</strong> " + esc($("invDate").value || "-") +
      ($("invDue").value ? " &nbsp; <strong>Due:</strong> " + esc($("invDue").value) : "") + "</p>" +
      "<p><strong>Seller</strong><br>" + esc($("invSeller").value || "-").replace(/\n/g, "<br>") +
      ($("invSellerGstin").value ? "<br>GSTIN: " + esc($("invSellerGstin").value.toUpperCase()) : "") + "</p>" +
      "<p><strong>Buyer (bill to)</strong><br>" + esc($("invBuyer").value || "-").replace(/\n/g, "<br>") +
      ($("invBuyerGstin").value ? "<br>GSTIN: " + esc($("invBuyerGstin").value.toUpperCase()) : "") + "</p>" +
      '<div class="result-table-wrap"><table class="result-table"><thead><tr><th>#</th><th>Description</th><th>HSN/SAC</th><th>Qty</th><th>Rate</th><th>Taxable</th><th>GST</th><th>Amount</th></tr></thead><tbody>' +
      rowsHtml + "</tbody><tfoot>" +
      "<tr><td colspan=\"7\">Subtotal (taxable value)</td><td>" + inr(r.subtotal) + "</td></tr>" +
      taxLines +
      (Math.abs(r.roundOff) > 0.004
        ? "<tr><td colspan=\"7\">Round off</td><td>" + inr(r.roundOff) + "</td></tr>" : "") +
      "<tr><td colspan=\"7\"><strong>Grand total</strong></td><td><strong>" + inr(r.grand) + "</strong></td></tr>" +
      "</tfoot></table></div>" +
      "<p><strong>Amount in words:</strong> " + esc(amountInWordsINR(r.grand)) + "</p>" +
      ($("invNotes").value ? "<p>" + esc($("invNotes").value).replace(/\n/g, "<br>") + "</p>" : "") +
      "<p>Generated locally with NoteDesk. This is an estimate and a printable format, not tax advice. Confirm the GST rate, place of supply and invoice requirements for your case.</p>";
  };
  $("invItems").appendChild(itemRow("", "", 1, "", 18));
  $("invAdd").addEventListener("click", function () {
    $("invItems").appendChild(itemRow("", "", 1, "", 18));
    runInvoice();
  });
  ["invSeller", "invSellerGstin", "invBuyer", "invBuyerGstin", "invNo", "invDate", "invDue", "invPlace", "invNotes"]
    .forEach(function (id) {
      $(id).addEventListener("input", runInvoice);
      $(id).addEventListener("change", runInvoice);
    });
  if (!$("invDate").value) $("invDate").value = new Date().toISOString().slice(0, 10);
  $("invPrint").addEventListener("click", function () { window.print(); });
  runInvoice();
}

/* ---------- Random picker wiring ---------- */
if (kind === "randompicker" && $("pickNames")) {
  var syncMode = function () {
    var mode = $("pickMode").value;
    $("pickCountWrap").hidden = mode !== "winner";
    $("pickTeamsWrap").hidden = mode !== "teams";
  };
  $("pickMode").addEventListener("change", syncMode);
  syncMode();
  $("pickRun").addEventListener("click", function () {
    var names = parseNameList($("pickNames").value);
    var out = $("pickOut"), msg = $("pickMsg");
    try {
      if ($("pickMode").value === "teams") {
        var r = makeTeams(names, $("pickTeams").value);
        if (r.error) { setMsg(msg, r.error, false); out.innerHTML = ""; return; }
        setMsg(msg, "Teams shuffled with your browser secure random generator. Shuffle again for a new draw.", true);
        out.innerHTML = r.teams.map(function (team, i) {
          return "<h3>Team " + (i + 1) + " (" + team.length + ")</h3><ul class=\"plain-list\">" +
            team.map(function (n) { return "<li>" + esc(n) + "</li>"; }).join("") + "</ul>";
        }).join("");
      } else {
        var w = pickWinners(names, $("pickCount").value);
        if (w.error) { setMsg(msg, w.error, false); out.innerHTML = ""; return; }
        setMsg(msg, "Picked with your browser secure random generator, no repeats.", true);
        out.innerHTML = "<h3>" + (w.winners.length === 1 ? "Winner" : "Winners") + "</h3><ul class=\"plain-list\">" +
          w.winners.map(function (n) { return "<li><strong>" + esc(n) + "</strong></li>"; }).join("") + "</ul>";
      }
    } catch (e) {
      setMsg(msg, e.message, false);
    }
  });
}

/* ---------- Pomodoro wiring ---------- */
if (kind === "pomodoro" && $("pomoDisplay")) {
  var pomo = { phase: "focus", completed: 0, running: false, endsAt: 0, remaining: 25 * 60, timer: null };
  var pomoDurations = function () {
    return {
      focus: Math.max(1, Number($("pomoFocus").value) || 25) * 60,
      short: Math.max(1, Number($("pomoShort").value) || 5) * 60,
      long: Math.max(1, Number($("pomoLong").value) || 15) * 60
    };
  };
  var pomoLabel = { focus: "Focus", short: "Short break", long: "Long break" };
  var pomoRender = function () {
    $("pomoDisplay").textContent = formatClock(pomo.remaining);
    $("pomoPhase").textContent = pomoLabel[pomo.phase] +
      (pomo.running ? ", running" : ", paused") +
      ". Completed focus sessions: " + pomo.completed + ".";
    document.title = formatClock(pomo.remaining) + " " + pomoLabel[pomo.phase] + " | Pomodoro Timer | NoteDesk";
  };
  var pomoBeep = function () {
    if (!$("pomoSound").checked) return;
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      var ctx = new Ctx();
      [0, 0.25, 0.5].forEach(function (delay) {
        var osc = ctx.createOscillator(), gain = ctx.createGain();
        osc.frequency.value = 880;
        gain.gain.value = 0.08;
        osc.connect(gain); gain.connect(ctx.destination);
        osc.start(ctx.currentTime + delay);
        osc.stop(ctx.currentTime + delay + 0.18);
      });
    } catch (e) { /* sound is optional */ }
  };
  var pomoAdvance = function () {
    var next = pomodoroNext(pomo.phase, pomo.completed, $("pomoSessions").value);
    pomo.phase = next.phase;
    pomo.completed = next.completedFocus;
    pomo.remaining = pomoDurations()[pomo.phase];
    pomoBeep();
    if (typeof Notification !== "undefined" && Notification.permission === "granted") {
      try { new Notification("Pomodoro: " + pomoLabel[pomo.phase], { body: "Time for " + pomoLabel[pomo.phase].toLowerCase() + "." }); } catch (e) {}
    }
    if ($("pomoAuto").checked) {
      pomo.endsAt = Date.now() + pomo.remaining * 1000;
    } else {
      pomo.running = false;
      clearInterval(pomo.timer);
    }
    pomoRender();
  };
  var pomoTick = function () {
    pomo.remaining = Math.max(0, Math.round((pomo.endsAt - Date.now()) / 1000));
    if (pomo.remaining <= 0) { pomoAdvance(); return; }
    pomoRender();
  };
  $("pomoStart").addEventListener("click", function () {
    if (pomo.running) {
      pomo.remaining = Math.max(0, Math.round((pomo.endsAt - Date.now()) / 1000));
      pomo.running = false;
      clearInterval(pomo.timer);
      this.textContent = "Resume";
    } else {
      if (pomo.remaining <= 0) pomo.remaining = pomoDurations()[pomo.phase];
      pomo.endsAt = Date.now() + pomo.remaining * 1000;
      pomo.running = true;
      clearInterval(pomo.timer);
      pomo.timer = setInterval(pomoTick, 250);
      this.textContent = "Pause";
    }
    pomoRender();
  });
  $("pomoReset").addEventListener("click", function () {
    clearInterval(pomo.timer);
    pomo = { phase: "focus", completed: 0, running: false, endsAt: 0, remaining: pomoDurations().focus, timer: null };
    $("pomoStart").textContent = "Start focus";
    pomoRender();
  });
  $("pomoSkip").addEventListener("click", function () {
    var wasRunning = pomo.running;
    pomoAdvance();
    if (wasRunning && !$("pomoAuto").checked) {
      pomo.running = true;
      pomo.endsAt = Date.now() + pomo.remaining * 1000;
      clearInterval(pomo.timer);
      pomo.timer = setInterval(pomoTick, 250);
    }
    pomoRender();
  });
  ["pomoFocus", "pomoShort", "pomoLong"].forEach(function (id) {
    $(id).addEventListener("change", function () {
      if (!pomo.running) { pomo.remaining = pomoDurations()[pomo.phase]; pomoRender(); }
    });
  });
  $("pomoNotify").addEventListener("click", function () {
    var msg = $("pomoMsg");
    if (typeof Notification === "undefined") { setMsg(msg, "This browser does not support notifications. The on page timer and sound still work.", false); return; }
    Notification.requestPermission().then(function (perm) {
      setMsg(msg, perm === "granted"
        ? "Notifications on. You will get one when a phase ends, while this tab stays open."
        : "Notifications not allowed. The on page timer and sound still work.", perm === "granted");
    });
  });
  pomo.remaining = pomoDurations().focus;
  pomoRender();
}

/* ---------- Stopwatch and countdown wiring ---------- */
if (kind === "stopwatch" && $("swDisplay")) {
  var sw = { running: false, startedAt: 0, elapsed: 0, timer: null, laps: [] };
  var swNow = function () { return sw.elapsed + (sw.running ? Date.now() - sw.startedAt : 0); };
  var swRender = function () { $("swDisplay").textContent = formatStopwatch(swNow()); };
  $("swStart").addEventListener("click", function () {
    if (sw.running) {
      sw.elapsed = swNow(); sw.running = false; clearInterval(sw.timer);
      this.textContent = "Resume";
    } else {
      sw.startedAt = Date.now(); sw.running = true;
      clearInterval(sw.timer); sw.timer = setInterval(swRender, 31);
      this.textContent = "Pause";
    }
    swRender();
  });
  $("swLap").addEventListener("click", function () {
    if (!swNow()) return;
    sw.laps.push(swNow());
    var prev = sw.laps.length > 1 ? sw.laps[sw.laps.length - 2] : 0;
    var li = document.createElement("li");
    li.textContent = "Lap " + sw.laps.length + ": " + formatStopwatch(sw.laps[sw.laps.length - 1]) +
      " (split " + formatStopwatch(sw.laps[sw.laps.length - 1] - prev) + ")";
    $("swLaps").appendChild(li);
  });
  $("swReset").addEventListener("click", function () {
    clearInterval(sw.timer);
    sw = { running: false, startedAt: 0, elapsed: 0, timer: null, laps: [] };
    $("swLaps").innerHTML = "";
    $("swStart").textContent = "Start";
    swRender();
  });
  swRender();

  var cd = { running: false, endsAt: 0, remaining: 0, timer: null };
  var cdRender = function () { $("cdDisplay").textContent = formatClock(cd.remaining); };
  var cdSetFromInputs = function () {
    cd.remaining = (Math.max(0, Number($("cdHours").value) || 0) * 3600) +
      (Math.max(0, Number($("cdMinutes").value) || 0) * 60) +
      Math.max(0, Number($("cdSeconds").value) || 0);
    cdRender();
  };
  ["cdHours", "cdMinutes", "cdSeconds"].forEach(function (id) {
    $(id).addEventListener("change", function () { if (!cd.running) cdSetFromInputs(); });
  });
  $("cdStart").addEventListener("click", function () {
    var msg = $("cdMsg");
    if (cd.running) {
      cd.remaining = Math.max(0, Math.round((cd.endsAt - Date.now()) / 1000));
      cd.running = false; clearInterval(cd.timer);
      this.textContent = "Resume";
      cdRender();
      return;
    }
    if (cd.remaining <= 0) cdSetFromInputs();
    if (cd.remaining <= 0) { setMsg(msg, "Set a countdown time first, for example 5 minutes.", false); return; }
    setMsg(msg, "", true);
    cd.endsAt = Date.now() + cd.remaining * 1000;
    cd.running = true;
    this.textContent = "Pause";
    clearInterval(cd.timer);
    cd.timer = setInterval(function () {
      cd.remaining = Math.max(0, Math.round((cd.endsAt - Date.now()) / 1000));
      cdRender();
      document.title = formatClock(cd.remaining) + " countdown | Stopwatch and Countdown | NoteDesk";
      if (cd.remaining <= 0) {
        clearInterval(cd.timer); cd.running = false;
        $("cdStart").textContent = "Start countdown";
        setMsg(msg, "Time is up.", true);
        if ($("cdSound").checked) {
          try {
            var Ctx = window.AudioContext || window.webkitAudioContext;
            if (Ctx) {
              var ctx = new Ctx(), osc = ctx.createOscillator(), gain = ctx.createGain();
              osc.frequency.value = 880; gain.gain.value = 0.08;
              osc.connect(gain); gain.connect(ctx.destination);
              osc.start(); osc.stop(ctx.currentTime + 0.6);
            }
          } catch (e) {}
        }
      }
    }, 250);
  });
  $("cdReset").addEventListener("click", function () {
    clearInterval(cd.timer); cd.running = false;
    $("cdStart").textContent = "Start countdown";
    setMsg($("cdMsg"), "", true);
    cdSetFromInputs();
  });
  cdSetFromInputs();
}

/* ---------- Screen recorder wiring ---------- */
if (kind === "screenrecorder" && $("recStart")) {
  var rec = { stream: null, recorder: null, chunks: [], url: null, startedAt: 0, timer: null };
  var recMsg = $("recMsg");
  var supported = !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia &&
    typeof MediaRecorder !== "undefined");
  if (!supported) {
    setMsg(recMsg, "Screen recording is not supported in this browser. It works best in Chrome or Edge on a desktop or laptop; most phone browsers block it.", false);
    $("recStart").disabled = true;
  }
  var recStopTracks = function () {
    if (rec.stream) rec.stream.getTracks().forEach(function (t) { t.stop(); });
    rec.stream = null;
    clearInterval(rec.timer);
    $("recStart").disabled = !supported;
    $("recStop").disabled = true;
  };
  $("recStart").addEventListener("click", function () {
    if (!supported) return;
    setMsg(recMsg, "Your browser will ask what to share. Pick a tab, window or whole screen, then confirm.", true);
    navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: 30 } },
      audio: $("recAudio").checked
    }).then(function (stream) {
      rec.stream = stream;
      rec.chunks = [];
      var mime = "";
      ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"]
        .forEach(function (candidate) {
          if (!mime && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(candidate)) mime = candidate;
        });
      rec.recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      rec.recorder.ondataavailable = function (e) { if (e.data && e.data.size) rec.chunks.push(e.data); };
      rec.recorder.onstop = function () {
        var type = rec.recorder.mimeType || "video/webm";
        var blob = new Blob(rec.chunks, { type: type });
        if (rec.url) URL.revokeObjectURL(rec.url);
        rec.url = URL.createObjectURL(blob);
        var ext = type.indexOf("mp4") !== -1 ? "mp4" : "webm";
        var video = $("recPreview");
        video.src = rec.url;
        video.hidden = false;
        var link = $("recDownload");
        link.href = rec.url;
        link.download = "notedesk-screen-recording." + ext;
        link.hidden = false;
        setMsg(recMsg, "Recording ready (" + Math.max(1, Math.round(blob.size / 1024)) +
          " KB, " + ext.toUpperCase() + "). Preview it below, then download. It was never uploaded.", true);
        recStopTracks();
      };
      stream.getVideoTracks().forEach(function (track) {
        track.addEventListener("ended", function () {
          if (rec.recorder && rec.recorder.state !== "inactive") rec.recorder.stop();
        });
      });
      rec.startedAt = Date.now();
      rec.recorder.start(1000);
      $("recStart").disabled = true;
      $("recStop").disabled = false;
      $("recDownload").hidden = true;
      setMsg(recMsg, "Recording. Use Stop here, or the browser stop sharing control.", true);
      clearInterval(rec.timer);
      rec.timer = setInterval(function () {
        $("recElapsed").textContent = "Elapsed " + formatClock((Date.now() - rec.startedAt) / 1000);
      }, 500);
    }).catch(function (err) {
      var text = "Recording did not start.";
      if (err && err.name === "NotAllowedError") text = "Permission was denied or the share picker was closed. Nothing was recorded. Try again and choose a tab, window or screen.";
      else if (err && err.name === "NotFoundError") text = "No screen or window source was found to record.";
      else if (err && err.name === "NotReadableError") text = "The selected source could not be read. It may be in use or blocked by the operating system.";
      setMsg(recMsg, text, false);
      recStopTracks();
    });
  });
  $("recStop").addEventListener("click", function () {
    if (rec.recorder && rec.recorder.state !== "inactive") rec.recorder.stop();
    else recStopTracks();
  });
}

/* ---------- Batch file renamer wiring ---------- */
if (kind === "renamer" && $("renFiles")) {
  var renFiles = [];
  var renPlan = [];
  var JSZIP_SRC = "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js";
  var JSZIP_SRI = "sha512-XMVd28F1oH/O71fzwBnV7HucLxVwtxf26XV8P4wPk26EDxuGZ91N8bsOttmnomcCD3CS5ZMRL50H0GgOHvegtg==";
  var renRender = function () {
    var msg = $("renMsg"), out = $("renOut");
    if (!renFiles.length) {
      renPlan = [];
      out.innerHTML = "";
      setMsg(msg, "Choose files to see the new names here. Files stay on this device; renaming happens when you download.", true);
      $("renZip").disabled = true;
      return;
    }
    var r = renamePlan(renFiles.map(function (f) { return f.name; }), {
      pattern: $("renPattern").value,
      start: $("renStart").value,
      pad: $("renPad").value,
      find: $("renFind").value,
      replace: $("renReplace").value,
      caseMode: $("renCase").value,
      keepExt: $("renKeepExt").checked
    });
    if (r.error) { renPlan = []; out.innerHTML = ""; setMsg(msg, r.error, false); $("renZip").disabled = true; return; }
    renPlan = r.names;
    setMsg(msg, renFiles.length + (renFiles.length === 1 ? " file" : " files") +
      " ready. Download them one by one, or as one ZIP. Originals on your device are not changed.", true);
    out.innerHTML = '<div class="result-table-wrap"><table class="result-table"><thead><tr><th>Original</th><th>New name</th><th></th></tr></thead><tbody>' +
      renFiles.map(function (f, i) {
        return "<tr><td>" + esc(f.name) + "</td><td><code>" + esc(renPlan[i]) +
          '</code></td><td><button class="btn btn-ghost-dark ren-one" type="button" data-index="' + i +
          '">Download</button></td></tr>';
      }).join("") + "</tbody></table></div>";
    out.querySelectorAll(".ren-one").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var i = Number(btn.getAttribute("data-index"));
        downloadBlob(renFiles[i], renPlan[i]);
      });
    });
    $("renZip").disabled = false;
  };
  $("renFiles").addEventListener("change", function () {
    renFiles = Array.prototype.slice.call(this.files || []);
    renRender();
  });
  ["renPattern", "renStart", "renPad", "renFind", "renReplace", "renCase", "renKeepExt"].forEach(function (id) {
    $(id).addEventListener("input", renRender);
    $(id).addEventListener("change", renRender);
  });
  var loadJsZip = function () {
    if (window.JSZip) return Promise.resolve(window.JSZip);
    return new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = JSZIP_SRC;
      s.integrity = JSZIP_SRI;
      s.crossOrigin = "anonymous";
      s.onload = function () { resolve(window.JSZip); };
      s.onerror = function () {
        reject(new Error("Could not download the ZIP library code from cdnjs. Your files were not sent anywhere; download them one by one instead."));
      };
      document.head.appendChild(s);
    });
  };
  $("renZip").addEventListener("click", function () {
    if (!renFiles.length || !renPlan.length) return;
    var btn = this;
    btn.disabled = true;
    setMsg($("renMsg"), "Building ZIP on this device. Large files can take a while and use memory.", true);
    loadJsZip().then(function (JSZip) {
      var zip = new JSZip();
      renFiles.forEach(function (f, i) { zip.file(renPlan[i], f); });
      return zip.generateAsync({ type: "blob" });
    }).then(function (blob) {
      downloadBlob(blob, "renamed-files.zip");
      setMsg($("renMsg"), "ZIP downloaded with the new names inside. Originals are unchanged.", true);
      btn.disabled = false;
    }).catch(function (err) {
      setMsg($("renMsg"), err.message || "ZIP failed. Download the files one by one instead.", false);
      btn.disabled = false;
    });
  });
  renRender();
}

})();
