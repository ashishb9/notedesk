/* NoteDesk Version 31 image tools: cropper, rotate and flip, passport
   photo maker, colour picker, blur region, collage maker, SVG to PNG,
   HEIC to JPG and image to text OCR. Everything runs locally in the
   browser. HEIC and OCR download library code from a CDN on first use,
   the visitor files themselves are never uploaded. */
(function () {
  "use strict";

  /* ---------- pure helpers, exported for testing ---------- */
  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function fmtBytes(n) {
    if (n < 1024) return n + " B";
    if (n < 1048576) return (n / 1024).toFixed(1) + " KB";
    return (n / 1048576).toFixed(2) + " MB";
  }
  function baseName(name) {
    return String(name || "image").replace(/\.[^.]*$/, "").replace(/[^\w-]+/g, "-") || "image";
  }
  function extFor(mime) {
    return mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
  }
  function rgbToHex(r, g, b) {
    function h(v) { return clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0"); }
    return ("#" + h(r) + h(g) + h(b)).toUpperCase();
  }
  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
    if (max === min) return { h: 0, s: 0, l: Math.round(l * 100) };
    var d = max - min;
    var s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    var h;
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
    return { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100) };
  }
  /* Normalise a drag rectangle and optionally force an aspect ratio. */
  function cropRect(x0, y0, x1, y1, aspect, maxW, maxH) {
    var x = Math.min(x0, x1), y = Math.min(y0, y1);
    var w = Math.abs(x1 - x0), h = Math.abs(y1 - y0);
    if (aspect > 0 && w > 0 && h > 0) {
      if (w / h > aspect) w = h * aspect; else h = w / aspect;
      if (x1 < x0) x = x0 - w;
      if (y1 < y0) y = y0 - h;
    }
    x = clamp(x, 0, maxW); y = clamp(y, 0, maxH);
    w = clamp(w, 0, maxW - x); h = clamp(h, 0, maxH - y);
    return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
  }
  /* Passport sheet layout at 300 dpi. Photo is 35 by 45 mm. */
  function passportLayout(kind) {
    var pw = 413, ph = 531; /* 35mm and 45mm at 300 dpi */
    var sheetW, sheetH, cols, rows;
    if (kind === "4x6-6") { sheetW = 1800; sheetH = 1200; cols = 3; rows = 2; }
    else {
      sheetW = 2480; sheetH = 3508; /* A4 at 300 dpi */
      if (kind === "a4-4") { cols = 2; rows = 2; }
      else if (kind === "a4-12") { cols = 3; rows = 4; }
      else { cols = 4; rows = 2; }
    }
    var gapX = (sheetW - cols * pw) / (cols + 1);
    var gapY = (sheetH - rows * ph) / (rows + 1);
    if (kind === "4x6-6") { /* rotate cells to fit landscape sheet */
      var t = pw; pw = ph; ph = t;
      gapX = (sheetW - cols * pw) / (cols + 1);
      gapY = (sheetH - rows * ph) / (rows + 1);
    }
    var cells = [];
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        cells.push({ x: Math.round(gapX + c * (pw + gapX)), y: Math.round(gapY + r * (ph + gapY)), w: pw, h: ph });
      }
    }
    return { sheetW: sheetW, sheetH: sheetH, photoW: 413, photoH: 531, cells: cells, rotated: kind === "4x6-6" };
  }
  function collageLayout(count, cols, cellAspect, outW, gap) {
    if (count < 1) return null;
    if (!cols || cols < 1) cols = Math.ceil(Math.sqrt(count));
    cols = Math.min(cols, count);
    var rows = Math.ceil(count / cols);
    var cellW = (outW - gap * (cols + 1)) / cols;
    var cellH = cellW / cellAspect;
    var outH = Math.round(gap * (rows + 1) + rows * cellH);
    var cells = [];
    for (var i = 0; i < count; i++) {
      var c = i % cols, r = Math.floor(i / cols);
      cells.push({ x: Math.round(gap + c * (cellW + gap)), y: Math.round(gap + r * (cellH + gap)), w: Math.round(cellW), h: Math.round(cellH) });
    }
    return { width: outW, height: outH, cols: cols, rows: rows, cells: cells };
  }
  /* Strip scripts and event handlers from SVG text before rendering. */
  function sanitiseSvg(text) {
    var s = String(text || "");
    s = s.replace(/<script[\s\S]*?<\/script\s*>/gi, "");
    s = s.replace(/<foreignObject[\s\S]*?<\/foreignObject\s*>/gi, "");
    s = s.replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
    s = s.replace(/(href|xlink:href)\s*=\s*("|\')\s*javascript:[^"\']*\2/gi, "");
    return s;
  }
  function svgSize(text) {
    var vb = /viewBox\s*=\s*"([\d.\s,-]+)"/i.exec(text);
    if (vb) {
      var p = vb[1].trim().split(/[\s,]+/).map(Number);
      if (p.length === 4 && p[2] > 0 && p[3] > 0) return { w: p[2], h: p[3] };
    }
    var wm = /<svg[^>]*\swidth\s*=\s*"([\d.]+)/i.exec(text);
    var hm = /<svg[^>]*\sheight\s*=\s*"([\d.]+)/i.exec(text);
    if (wm && hm) return { w: Number(wm[1]), h: Number(hm[1]) };
    return { w: 300, h: 150 };
  }

  var api = {
    clamp: clamp, esc: esc, fmtBytes: fmtBytes, baseName: baseName,
    rgbToHex: rgbToHex, rgbToHsl: rgbToHsl, cropRect: cropRect,
    passportLayout: passportLayout, collageLayout: collageLayout,
    sanitiseSvg: sanitiseSvg, svgSize: svgSize
  };
  if (typeof window !== "undefined") window.NoteDeskV31 = api;
  if (typeof document === "undefined") return;

  /* ---------- browser helpers ---------- */
  function $(id) { return document.getElementById(id); }
  function download(blob, name) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 900);
  }
  function canvasBlob(canvas, mime, quality) {
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (b) {
        if (b) resolve(b); else reject(new Error("Could not create the output image."));
      }, mime, quality);
    });
  }
  var MAX_FILE = 40 * 1048576;
  var MAX_PIXELS = 60000000;
  function checkImageFile(file, maxBytes) {
    if (!file) return "Choose an image first.";
    if (file.size > (maxBytes || MAX_FILE)) {
      return file.name + " is " + fmtBytes(file.size) + ". The limit here is " +
        fmtBytes(maxBytes || MAX_FILE) + " so the browser does not run out of memory.";
    }
    return null;
  }
  function loadBitmap(file) {
    if (window.createImageBitmap) {
      return createImageBitmap(file).catch(function () { return loadViaImg(file); });
    }
    return loadViaImg(file);
  }
  function loadViaImg(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error("That file could not be read as an image. JPG, PNG, WebP and GIF work in most browsers."));
      };
      img.src = url;
    });
  }
  function guardPixels(img) {
    var w = img.width || img.naturalWidth, h = img.height || img.naturalHeight;
    if (!w || !h) throw new Error("That image has no readable size.");
    if (w * h > MAX_PIXELS) {
      throw new Error("That image is " + w + " by " + h + " pixels, over the 60 megapixel safety limit here. Resize it first with the Image Resize tool.");
    }
    return { w: w, h: h };
  }
  /* Draw img into canvas fitted to maxW display width, return scale. */
  function fitCanvas(canvas, img, maxW) {
    var d = guardPixels(img);
    var scale = Math.min(1, (maxW || 900) / d.w);
    canvas.width = Math.max(1, Math.round(d.w * scale));
    canvas.height = Math.max(1, Math.round(d.h * scale));
    return { scale: scale, w: d.w, h: d.h };
  }
  function pointerPos(canvas, ev) {
    var r = canvas.getBoundingClientRect();
    return {
      x: (ev.clientX - r.left) * canvas.width / r.width,
      y: (ev.clientY - r.top) * canvas.height / r.height
    };
  }
  function loadScript(src, integrity) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = src;
      if (integrity) { s.integrity = integrity; s.crossOrigin = "anonymous"; }
      s.onload = resolve;
      s.onerror = function () {
        reject(new Error("Could not download the library code from the CDN. Check your connection and try again. Your file was not sent anywhere."));
      };
      document.head.appendChild(s);
    });
  }
  function errOut(out, e) {
    out.innerHTML = '<p class="form-error">' + esc(e && e.message ? e.message : String(e)) + "</p>";
  }

  /* ---------- image cropper ---------- */
  (function initCrop() {
    var fileEl = $("v31CropFile");
    if (!fileEl) return;
    var canvas = $("v31CropCanvas"), out = $("v31CropOut");
    var img = null, dims = null, scale = 1, sel = null, drag = null, name = "image";
    function draw() {
      if (!img) return;
      var ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      if (sel && sel.w > 2 && sel.h > 2) {
        ctx.save();
        ctx.fillStyle = "rgba(0,0,0,0.45)";
        ctx.beginPath();
        ctx.rect(0, 0, canvas.width, canvas.height);
        ctx.rect(sel.x, sel.y, sel.w, sel.h);
        ctx.fill("evenodd");
        ctx.strokeStyle = "#2dd4bf";
        ctx.lineWidth = 2;
        ctx.strokeRect(sel.x, sel.y, sel.w, sel.h);
        ctx.restore();
        out.innerHTML = "<p>Selection: <strong>" + Math.round(sel.w / scale) + " by " +
          Math.round(sel.h / scale) + " px</strong> from a " + dims.w + " by " + dims.h + " px image.</p>";
      }
    }
    fileEl.addEventListener("change", function () {
      var file = fileEl.files[0];
      var bad = checkImageFile(file);
      if (bad) { out.innerHTML = '<p class="form-error">' + esc(bad) + "</p>"; return; }
      name = baseName(file.name);
      loadBitmap(file).then(function (bmp) {
        img = bmp;
        var fit = fitCanvas(canvas, img, 900);
        dims = fit; scale = fit.scale; sel = null;
        draw();
        out.innerHTML = "<p>Loaded <strong>" + esc(file.name) + "</strong>, " + dims.w + " by " + dims.h +
          " px. Drag on the image to select the crop area.</p>";
      }).catch(function (e) { errOut(out, e); });
    });
    canvas.addEventListener("pointerdown", function (ev) {
      if (!img) return;
      canvas.setPointerCapture(ev.pointerId);
      drag = pointerPos(canvas, ev);
    });
    canvas.addEventListener("pointermove", function (ev) {
      if (!drag || !img) return;
      var p = pointerPos(canvas, ev);
      var aspect = Number($("v31CropAspect").value) || 0;
      sel = cropRect(drag.x, drag.y, p.x, p.y, aspect, canvas.width, canvas.height);
      draw();
    });
    canvas.addEventListener("pointerup", function () { drag = null; });
    $("v31CropReset").addEventListener("click", function () {
      sel = null; draw();
      if (img) out.innerHTML = "<p>Selection cleared. Drag to select again.</p>";
    });
    $("v31CropDl").addEventListener("click", function () {
      if (!img) { out.innerHTML = '<p class="form-error">Choose an image first.</p>'; return; }
      var r = sel && sel.w > 4 && sel.h > 4
        ? { x: sel.x / scale, y: sel.y / scale, w: sel.w / scale, h: sel.h / scale }
        : { x: 0, y: 0, w: dims.w, h: dims.h };
      var c = document.createElement("canvas");
      c.width = Math.round(r.w); c.height = Math.round(r.h);
      var ctx = c.getContext("2d");
      var mime = $("v31CropFormat").value;
      if (mime === "image/jpeg") { ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, c.width, c.height); }
      ctx.drawImage(img, r.x, r.y, r.w, r.h, 0, 0, c.width, c.height);
      canvasBlob(c, mime, 0.92).then(function (blob) {
        download(blob, name + "-cropped." + extFor(mime));
        out.innerHTML = "<p><strong>Done.</strong> Cropped to " + c.width + " by " + c.height +
          " px, " + fmtBytes(blob.size) + ". Location metadata is not carried over.</p>";
      }).catch(function (e) { errOut(out, e); });
    });
  })();

  /* ---------- rotate and flip ---------- */
  (function initRotate() {
    var fileEl = $("v31RotFile");
    if (!fileEl) return;
    var canvas = $("v31RotCanvas"), out = $("v31RotOut");
    var img = null, dims = null, name = "image";
    var turns = 0, flipH = 1, flipV = 1;
    function render(target, maxW) {
      var angle = Number($("v31RotAngle").value) || 0;
      var rad = angle * Math.PI / 180;
      var swap = turns % 2 === 1;
      var bw = swap ? dims.h : dims.w, bh = swap ? dims.w : dims.h;
      var cos = Math.abs(Math.cos(rad)), sin = Math.abs(Math.sin(rad));
      var ow = Math.round(bw * cos + bh * sin), oh = Math.round(bw * sin + bh * cos);
      var scale = maxW ? Math.min(1, maxW / ow) : 1;
      target.width = Math.max(1, Math.round(ow * scale));
      target.height = Math.max(1, Math.round(oh * scale));
      var ctx = target.getContext("2d");
      ctx.fillStyle = $("v31RotBg").value;
      ctx.fillRect(0, 0, target.width, target.height);
      ctx.translate(target.width / 2, target.height / 2);
      ctx.scale(scale, scale);
      ctx.rotate(rad + turns * Math.PI / 2);
      ctx.scale(flipH, flipV);
      ctx.drawImage(img, -dims.w / 2, -dims.h / 2, dims.w, dims.h);
      return { w: ow, h: oh };
    }
    function preview() {
      if (!img) return;
      var d = render(canvas, 900);
      out.innerHTML = "<p>Output size: <strong>" + d.w + " by " + d.h + " px</strong>.</p>";
    }
    fileEl.addEventListener("change", function () {
      var file = fileEl.files[0];
      var bad = checkImageFile(file);
      if (bad) { out.innerHTML = '<p class="form-error">' + esc(bad) + "</p>"; return; }
      name = baseName(file.name);
      loadBitmap(file).then(function (bmp) {
        img = bmp; dims = guardPixels(img);
        turns = 0; flipH = 1; flipV = 1;
        $("v31RotAngle").value = 0; $("v31RotAngleVal").textContent = "0 degrees";
        preview();
      }).catch(function (e) { errOut(out, e); });
    });
    function need(fn) {
      return function () {
        if (!img) { out.innerHTML = '<p class="form-error">Choose an image first.</p>'; return; }
        fn(); preview();
      };
    }
    $("v31RotLeft").addEventListener("click", need(function () { turns = (turns + 3) % 4; }));
    $("v31RotRight").addEventListener("click", need(function () { turns = (turns + 1) % 4; }));
    $("v31RotFlipH").addEventListener("click", need(function () { flipH = -flipH; }));
    $("v31RotFlipV").addEventListener("click", need(function () { flipV = -flipV; }));
    $("v31RotReset").addEventListener("click", need(function () {
      turns = 0; flipH = 1; flipV = 1;
      $("v31RotAngle").value = 0; $("v31RotAngleVal").textContent = "0 degrees";
    }));
    $("v31RotAngle").addEventListener("input", function () {
      $("v31RotAngleVal").textContent = $("v31RotAngle").value + " degrees";
      preview();
    });
    $("v31RotBg").addEventListener("input", preview);
    $("v31RotDl").addEventListener("click", function () {
      if (!img) { out.innerHTML = '<p class="form-error">Choose an image first.</p>'; return; }
      var c = document.createElement("canvas");
      render(c, 0);
      var mime = $("v31RotFormat").value;
      canvasBlob(c, mime, 0.92).then(function (blob) {
        download(blob, name + "-rotated." + extFor(mime));
        out.innerHTML = "<p><strong>Done.</strong> " + c.width + " by " + c.height + " px, " + fmtBytes(blob.size) + ".</p>";
      }).catch(function (e) { errOut(out, e); });
    });
  })();

  /* ---------- passport photo maker ---------- */
  (function initPassport() {
    var fileEl = $("v31PassFile");
    if (!fileEl) return;
    var canvas = $("v31PassCanvas"), out = $("v31PassOut");
    var img = null, dims = null;
    var zoom = 1, offX = 0, offY = 0, drag = null;
    var PW = 413, PH = 531;
    function drawInto(ctx, x, y, w, h) {
      ctx.save();
      ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
      ctx.fillStyle = $("v31PassBg").value;
      ctx.fillRect(x, y, w, h);
      if (img) {
        var cover = Math.max(w / dims.w, h / dims.h) * zoom;
        var dw = dims.w * cover, dh = dims.h * cover;
        var dx = x + (w - dw) / 2 + offX * w;
        var dy = y + (h - dh) / 2 + offY * h;
        ctx.drawImage(img, dx, dy, dw, dh);
      }
      ctx.restore();
    }
    function preview() {
      var ctx = canvas.getContext("2d");
      drawInto(ctx, 0, 0, canvas.width, canvas.height);
      ctx.save();
      ctx.strokeStyle = "rgba(45,212,191,0.8)";
      ctx.setLineDash([6, 5]);
      ctx.strokeRect(canvas.width * 0.18, canvas.height * 0.08, canvas.width * 0.64, canvas.height * 0.78);
      ctx.restore();
    }
    preview();
    fileEl.addEventListener("change", function () {
      var file = fileEl.files[0];
      var bad = checkImageFile(file);
      if (bad) { out.innerHTML = '<p class="form-error">' + esc(bad) + "</p>"; return; }
      loadBitmap(file).then(function (bmp) {
        img = bmp; dims = guardPixels(img);
        zoom = 1; offX = 0; offY = 0;
        $("v31PassZoom").value = 100; $("v31PassZoomVal").textContent = "100%";
        preview();
        out.innerHTML = "<p>Drag to position your face inside the dashed guide, zoom so chin to crown fills most of it. Then download.</p>";
      }).catch(function (e) { errOut(out, e); });
    });
    $("v31PassZoom").addEventListener("input", function () {
      zoom = Number($("v31PassZoom").value) / 100;
      $("v31PassZoomVal").textContent = $("v31PassZoom").value + "%";
      preview();
    });
    $("v31PassBg").addEventListener("input", preview);
    canvas.addEventListener("pointerdown", function (ev) {
      if (!img) return;
      canvas.setPointerCapture(ev.pointerId);
      drag = { p: pointerPos(canvas, ev), ox: offX, oy: offY };
    });
    canvas.addEventListener("pointermove", function (ev) {
      if (!drag) return;
      var p = pointerPos(canvas, ev);
      offX = clamp(drag.ox + (p.x - drag.p.x) / canvas.width, -0.8, 0.8);
      offY = clamp(drag.oy + (p.y - drag.p.y) / canvas.height, -0.8, 0.8);
      preview();
    });
    canvas.addEventListener("pointerup", function () { drag = null; });
    function needImg() {
      if (!img) { out.innerHTML = '<p class="form-error">Choose a portrait photo first.</p>'; return false; }
      return true;
    }
    $("v31PassDlSingle").addEventListener("click", function () {
      if (!needImg()) return;
      var c = document.createElement("canvas");
      c.width = PW; c.height = PH;
      drawInto(c.getContext("2d"), 0, 0, PW, PH);
      canvasBlob(c, "image/jpeg", 0.95).then(function (blob) {
        download(blob, "passport-photo-35x45.jpg");
        out.innerHTML = "<p><strong>Done.</strong> Single photo " + PW + " by " + PH +
          " px (35 by 45 mm at 300 dpi), " + fmtBytes(blob.size) + ".</p>";
      }).catch(function (e) { errOut(out, e); });
    });
    $("v31PassDlSheet").addEventListener("click", function () {
      if (!needImg()) return;
      var kind = $("v31PassSheet").value;
      var layout = passportLayout(kind);
      var c = document.createElement("canvas");
      c.width = layout.sheetW; c.height = layout.sheetH;
      var ctx = c.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, c.width, c.height);
      layout.cells.forEach(function (cell) {
        if (layout.rotated) {
          ctx.save();
          ctx.translate(cell.x + cell.w / 2, cell.y + cell.h / 2);
          ctx.rotate(Math.PI / 2);
          drawInto(ctx, -PH / 2, -PW / 2, PH, PW);
          ctx.restore();
        } else {
          drawInto(ctx, cell.x, cell.y, cell.w, cell.h);
        }
        ctx.strokeStyle = "#cccccc";
        ctx.lineWidth = 2;
        ctx.strokeRect(cell.x, cell.y, cell.w, cell.h);
      });
      canvasBlob(c, "image/jpeg", 0.95).then(function (blob) {
        download(blob, "passport-photo-sheet-" + kind + ".jpg");
        out.innerHTML = "<p><strong>Done.</strong> Sheet with " + layout.cells.length +
          " copies, " + fmtBytes(blob.size) + ". Print at 100 percent scale, not fit to page, then cut along the light guides.</p>";
      }).catch(function (e) { errOut(out, e); });
    });
  })();

  /* ---------- colour picker from image ---------- */
  (function initColour() {
    var fileEl = $("v31ColFile");
    if (!fileEl) return;
    var canvas = $("v31ColCanvas"), out = $("v31ColOut");
    var swatchEl = $("v31ColSwatch"), paletteEl = $("v31ColPalette");
    var img = null, picked = [];
    function showColour(r, g, b, label) {
      var hex = rgbToHex(r, g, b);
      var hsl = rgbToHsl(r, g, b);
      var rgb = "rgb(" + r + ", " + g + ", " + b + ")";
      var hslS = "hsl(" + hsl.h + ", " + hsl.s + "%, " + hsl.l + "%)";
      swatchEl.innerHTML =
        '<p><span style="display:inline-block;width:44px;height:44px;border:1px solid var(--border,#888);border-radius:8px;vertical-align:middle;background:' + hex + '"></span> ' +
        "<strong>" + hex + "</strong> " + esc(label || "") + "</p>" +
        '<p><button class="btn" type="button" data-copy="' + hex + '">Copy HEX</button> ' +
        '<button class="btn" type="button" data-copy="' + rgb + '">Copy RGB</button> ' +
        '<button class="btn" type="button" data-copy="' + hslS + '">Copy HSL</button></p>' +
        '<p class="muted">' + hex + " &middot; " + rgb + " &middot; " + hslS + "</p>";
      bindCopy(swatchEl);
      if (picked.indexOf(hex) === -1) {
        picked.unshift(hex);
        picked = picked.slice(0, 12);
      }
      renderPicked();
    }
    function bindCopy(root) {
      root.querySelectorAll("[data-copy]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          var v = btn.getAttribute("data-copy");
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(v).then(function () {
              out.innerHTML = "<p>Copied <strong>" + esc(v) + "</strong>.</p>";
            }).catch(function () { out.innerHTML = "<p>Copy this value: <strong>" + esc(v) + "</strong></p>"; });
          } else {
            out.innerHTML = "<p>Copy this value: <strong>" + esc(v) + "</strong></p>";
          }
        });
      });
    }
    function renderPicked() {
      if (!picked.length) return;
      var html = '<p class="muted">Colours you picked, click to copy:</p><p>';
      picked.forEach(function (hex) {
        html += '<button class="btn" type="button" data-copy="' + hex + '" title="' + hex +
          '" style="background:' + hex + ';width:36px;height:36px;padding:0;margin:0 4px 4px 0"></button>';
      });
      paletteEl.innerHTML = html + "</p>" + (paletteEl.dataset.dominant || "");
      bindCopy(paletteEl);
    }
    function dominant() {
      var small = document.createElement("canvas");
      var d = guardPixels(img);
      var scale = Math.min(1, 120 / d.w);
      small.width = Math.max(1, Math.round(d.w * scale));
      small.height = Math.max(1, Math.round(d.h * scale));
      var ctx = small.getContext("2d");
      ctx.drawImage(img, 0, 0, small.width, small.height);
      var data;
      try { data = ctx.getImageData(0, 0, small.width, small.height).data; }
      catch (e) { return; }
      var buckets = {};
      for (var i = 0; i < data.length; i += 16) {
        if (data[i + 3] < 200) continue;
        var key = (data[i] >> 5) + "," + (data[i + 1] >> 5) + "," + (data[i + 2] >> 5);
        var b = buckets[key] || (buckets[key] = { n: 0, r: 0, g: 0, b: 0 });
        b.n++; b.r += data[i]; b.g += data[i + 1]; b.b += data[i + 2];
      }
      var top = Object.keys(buckets).map(function (k) { return buckets[k]; })
        .sort(function (a, b) { return b.n - a.n; }).slice(0, 8);
      var html = '<p class="muted">Most common colours in this image, click to copy:</p><p>';
      top.forEach(function (b) {
        var hex = rgbToHex(b.r / b.n, b.g / b.n, b.b / b.n);
        html += '<button class="btn" type="button" data-copy="' + hex + '" title="' + hex +
          '" style="background:' + hex + ';width:36px;height:36px;padding:0;margin:0 4px 4px 0"></button>';
      });
      paletteEl.dataset.dominant = html + "</p>";
      paletteEl.innerHTML = paletteEl.dataset.dominant;
      bindCopy(paletteEl);
    }
    fileEl.addEventListener("change", function () {
      var file = fileEl.files[0];
      var bad = checkImageFile(file);
      if (bad) { out.innerHTML = '<p class="form-error">' + esc(bad) + "</p>"; return; }
      loadBitmap(file).then(function (bmp) {
        img = bmp;
        fitCanvas(canvas, img, 900);
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        dominant();
        out.innerHTML = "<p>Click or tap any point in the image to pick its colour.</p>";
      }).catch(function (e) { errOut(out, e); });
    });
    canvas.addEventListener("click", function (ev) {
      if (!img) return;
      var p = pointerPos(canvas, ev);
      var x = clamp(Math.floor(p.x), 0, canvas.width - 1);
      var y = clamp(Math.floor(p.y), 0, canvas.height - 1);
      var px = canvas.getContext("2d").getImageData(x, y, 1, 1).data;
      showColour(px[0], px[1], px[2]);
    });
    var eyeBtn = $("v31ColEye");
    if (!window.EyeDropper) {
      eyeBtn.disabled = true;
      eyeBtn.textContent = "Screen eyedropper not supported in this browser";
    } else {
      eyeBtn.addEventListener("click", function () {
        new window.EyeDropper().open().then(function (res) {
          var hex = res.sRGBHex.toUpperCase();
          showColour(parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16),
            parseInt(hex.slice(5, 7), 16), "(screen eyedropper)");
        }).catch(function () { /* visitor cancelled */ });
      });
    }
  })();

  /* ---------- blur image region ---------- */
  (function initBlur() {
    var fileEl = $("v31BlurFile");
    if (!fileEl) return;
    var canvas = $("v31BlurCanvas"), out = $("v31BlurOut");
    var img = null, dims = null, scale = 1, regions = [], drag = null, current = null, name = "image";
    function applyRegion(ctx, r, sx, sy) {
      var mode = $("v31BlurMode").value;
      var strength = Number($("v31BlurStrength").value) || 16;
      var x = r.x * sx, y = r.y * sy, w = r.w * sx, h = r.h * sy;
      if (mode === "black") {
        ctx.fillStyle = "#000000";
        ctx.fillRect(x, y, w, h);
      } else if (mode === "blur" && typeof ctx.filter === "string") {
        ctx.save();
        ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
        ctx.filter = "blur(" + Math.round(strength * sx) + "px)";
        ctx.drawImage(img, 0, 0, dims.w * sx, dims.h * sy);
        ctx.restore();
      } else { /* pixelate, also the blur fallback */
        var block = Math.max(2, Math.round(strength * sx));
        var tw = Math.max(1, Math.round(w / block)), th = Math.max(1, Math.round(h / block));
        var tmp = document.createElement("canvas");
        tmp.width = tw; tmp.height = th;
        var tctx = tmp.getContext("2d");
        tctx.drawImage(img, r.x / scale, r.y / scale, r.w / scale, r.h / scale, 0, 0, tw, th);
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(tmp, 0, 0, tw, th, x, y, w, h);
        ctx.restore();
      }
    }
    function draw() {
      if (!img) return;
      var ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      regions.forEach(function (r) { applyRegion(ctx, r, 1, 1); });
      if (current && current.w > 2 && current.h > 2) {
        ctx.save();
        ctx.strokeStyle = "#2dd4bf"; ctx.lineWidth = 2;
        ctx.strokeRect(current.x, current.y, current.w, current.h);
        ctx.restore();
      }
      out.innerHTML = "<p>" + regions.length + " region" + (regions.length === 1 ? "" : "s") +
        " hidden. Drag to add another, then download.</p>";
    }
    fileEl.addEventListener("change", function () {
      var file = fileEl.files[0];
      var bad = checkImageFile(file);
      if (bad) { out.innerHTML = '<p class="form-error">' + esc(bad) + "</p>"; return; }
      name = baseName(file.name);
      loadBitmap(file).then(function (bmp) {
        img = bmp;
        var fit = fitCanvas(canvas, img, 900);
        dims = fit; scale = fit.scale; regions = [];
        draw();
      }).catch(function (e) { errOut(out, e); });
    });
    canvas.addEventListener("pointerdown", function (ev) {
      if (!img) return;
      canvas.setPointerCapture(ev.pointerId);
      drag = pointerPos(canvas, ev);
    });
    canvas.addEventListener("pointermove", function (ev) {
      if (!drag || !img) return;
      var p = pointerPos(canvas, ev);
      current = cropRect(drag.x, drag.y, p.x, p.y, 0, canvas.width, canvas.height);
      draw();
    });
    canvas.addEventListener("pointerup", function () {
      if (current && current.w > 6 && current.h > 6) regions.push(current);
      current = null; drag = null;
      draw();
    });
    $("v31BlurUndo").addEventListener("click", function () { regions.pop(); draw(); });
    $("v31BlurClear").addEventListener("click", function () { regions = []; draw(); });
    $("v31BlurMode").addEventListener("change", draw);
    $("v31BlurStrength").addEventListener("input", function () {
      $("v31BlurStrengthVal").textContent = $("v31BlurStrength").value;
      draw();
    });
    $("v31BlurDl").addEventListener("click", function () {
      if (!img) { out.innerHTML = '<p class="form-error">Choose an image first.</p>'; return; }
      if (!regions.length) { out.innerHTML = '<p class="form-error">Drag at least one rectangle over the area to hide.</p>'; return; }
      var c = document.createElement("canvas");
      c.width = dims.w; c.height = dims.h;
      var ctx = c.getContext("2d");
      var mime = $("v31BlurFormat").value;
      if (mime === "image/jpeg") { ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, c.width, c.height); }
      ctx.drawImage(img, 0, 0, dims.w, dims.h);
      var s = 1 / scale;
      regions.forEach(function (r) { applyRegion(ctx, r, s, s); });
      canvasBlob(c, mime, 0.92).then(function (blob) {
        download(blob, name + "-edited." + extFor(mime));
        out.innerHTML = "<p><strong>Done.</strong> " + regions.length + " region" +
          (regions.length === 1 ? "" : "s") + " hidden at full resolution, " + fmtBytes(blob.size) +
          ". Share this downloaded copy, not the original.</p>";
      }).catch(function (e) { errOut(out, e); });
    });
  })();

  /* ---------- photo collage maker ---------- */
  (function initCollage() {
    var fileEl = $("v31ColgFiles");
    if (!fileEl) return;
    var canvas = $("v31ColgCanvas"), out = $("v31ColgOut");
    var imgs = [];
    function render(target, outW) {
      var layout = collageLayout(imgs.length, Number($("v31ColgCols").value) || 0,
        Number($("v31ColgAspect").value) || 1, outW, Number($("v31ColgGap").value) || 0);
      if (!layout) return null;
      target.width = layout.width;
      target.height = layout.height;
      var ctx = target.getContext("2d");
      ctx.fillStyle = $("v31ColgBg").value;
      ctx.fillRect(0, 0, target.width, target.height);
      layout.cells.forEach(function (cell, i) {
        var im = imgs[i];
        var d = guardPixels(im);
        var cover = Math.max(cell.w / d.w, cell.h / d.h);
        var dw = d.w * cover, dh = d.h * cover;
        ctx.save();
        ctx.beginPath(); ctx.rect(cell.x, cell.y, cell.w, cell.h); ctx.clip();
        ctx.drawImage(im, cell.x + (cell.w - dw) / 2, cell.y + (cell.h - dh) / 2, dw, dh);
        ctx.restore();
      });
      return layout;
    }
    function preview() {
      if (!imgs.length) return;
      var layout = render(canvas, 900);
      out.innerHTML = "<p>" + imgs.length + " photos in a " + layout.cols + " by " + layout.rows +
        " grid. Download renders at " + $("v31ColgWidth").value + " px wide.</p>";
    }
    fileEl.addEventListener("change", function () {
      var files = Array.prototype.slice.call(fileEl.files || []);
      if (!files.length) return;
      if (files.length > 12) {
        out.innerHTML = '<p class="form-error">That is ' + files.length + " photos. Pick up to 12 at a time.</p>";
        return;
      }
      for (var i = 0; i < files.length; i++) {
        var bad = checkImageFile(files[i], 25 * 1048576);
        if (bad) { out.innerHTML = '<p class="form-error">' + esc(bad) + "</p>"; return; }
      }
      out.innerHTML = "<p>Loading photos...</p>";
      Promise.all(files.map(loadBitmap)).then(function (bmps) {
        imgs = bmps;
        imgs.forEach(guardPixels);
        preview();
      }).catch(function (e) { errOut(out, e); });
    });
    ["v31ColgCols", "v31ColgAspect", "v31ColgBg"].forEach(function (id) {
      $(id).addEventListener("input", preview);
      $(id).addEventListener("change", preview);
    });
    $("v31ColgGap").addEventListener("input", function () {
      $("v31ColgGapVal").textContent = $("v31ColgGap").value + " px";
      preview();
    });
    $("v31ColgDl").addEventListener("click", function () {
      if (!imgs.length) { out.innerHTML = '<p class="form-error">Choose at least one photo first.</p>'; return; }
      var c = document.createElement("canvas");
      render(c, Number($("v31ColgWidth").value) || 1600);
      var mime = $("v31ColgFormat").value;
      canvasBlob(c, mime, 0.92).then(function (blob) {
        download(blob, "collage." + extFor(mime));
        out.innerHTML = "<p><strong>Done.</strong> Collage " + c.width + " by " + c.height + " px, " + fmtBytes(blob.size) + ".</p>";
      }).catch(function (e) { errOut(out, e); });
    });
  })();

  /* ---------- SVG to PNG ---------- */
  (function initSvg() {
    var fileEl = $("v31SvgFile");
    if (!fileEl) return;
    var canvas = $("v31SvgCanvas"), out = $("v31SvgOut"), textEl = $("v31SvgText");
    var name = "image";
    fileEl.addEventListener("change", function () {
      var file = fileEl.files[0];
      if (!file) return;
      if (file.size > 2 * 1048576) {
        out.innerHTML = '<p class="form-error">That SVG is ' + fmtBytes(file.size) + ". The limit here is 2 MB.</p>";
        return;
      }
      name = baseName(file.name);
      file.text().then(function (t) {
        textEl.value = t;
        out.innerHTML = "<p>Loaded <strong>" + esc(file.name) + "</strong>. Choose a width and convert.</p>";
      }).catch(function (e) { errOut(out, e); });
    });
    $("v31SvgDl").addEventListener("click", function () {
      var raw = textEl.value.trim();
      if (!raw || raw.indexOf("<svg") === -1) {
        out.innerHTML = '<p class="form-error">Choose an SVG file or paste SVG code first.</p>';
        return;
      }
      if (raw.length > 2 * 1048576) {
        out.innerHTML = '<p class="form-error">That SVG code is over the 2 MB limit here.</p>';
        return;
      }
      var clean = sanitiseSvg(raw);
      var size = svgSize(clean);
      var outW = clamp(Math.round(Number($("v31SvgWidth").value) || 1024), 16, 8000);
      var outH = Math.max(1, Math.round(outW * size.h / size.w));
      if (outW * outH > MAX_PIXELS) {
        out.innerHTML = '<p class="form-error">That output would be ' + outW + " by " + outH +
          " px, over the safety limit. Pick a smaller width.</p>";
        return;
      }
      /* Give the SVG explicit dimensions so browsers rasterise it sharply. */
      var sized = clean.replace(/<svg([^>]*)>/i, function (m, attrs) {
        var a = attrs.replace(/\s(width|height)\s*=\s*("[^"]*"|'[^']*')/gi, "");
        return '<svg' + a + ' width="' + outW + '" height="' + outH + '">';
      });
      var url = URL.createObjectURL(new Blob([sized], { type: "image/svg+xml;charset=utf-8" }));
      var img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        canvas.width = outW; canvas.height = outH;
        var ctx = canvas.getContext("2d");
        var mime = $("v31SvgFormat").value;
        var bgMode = $("v31SvgBgMode").value;
        if (mime === "image/jpeg" || bgMode === "white") {
          ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, outW, outH);
        } else if (bgMode === "custom") {
          ctx.fillStyle = $("v31SvgBg").value; ctx.fillRect(0, 0, outW, outH);
        }
        ctx.drawImage(img, 0, 0, outW, outH);
        canvasBlob(canvas, mime, 0.95).then(function (blob) {
          download(blob, name + "." + extFor(mime));
          out.innerHTML = "<p><strong>Done.</strong> " + outW + " by " + outH + " px, " + fmtBytes(blob.size) + ".</p>";
        }).catch(function (e) { errOut(out, e); });
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        out.innerHTML = '<p class="form-error">That SVG could not be rendered. It may use external fonts or linked images, or the code may be invalid.</p>';
      };
      img.src = url;
    });
  })();

  /* ---------- HEIC to JPG ---------- */
  (function initHeic() {
    var fileEl = $("v31HeicFiles");
    if (!fileEl) return;
    var out = $("v31HeicOut");
    var libPromise = null;
    function heicLib() {
      if (window.heic2any) return Promise.resolve(window.heic2any);
      if (!libPromise) {
        libPromise = loadScript(
          "https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js",
          "sha512-VjmsArkf8Vv2yyvbXCyVxp+R3n4N2WyS1GEQ+YQxa7Hu0tx836WpY4nW9/T1W5JBmvuIsxkVH/DlHgp7NEMjDw=="
        ).then(function () {
          if (!window.heic2any) throw new Error("The HEIC decoder did not start. Try reloading the page.");
          return window.heic2any;
        });
      }
      return libPromise;
    }
    $("v31HeicQuality").addEventListener("input", function () {
      $("v31HeicQualityVal").textContent = $("v31HeicQuality").value + "%";
    });
    $("v31HeicBtn").addEventListener("click", function () {
      var files = Array.prototype.slice.call(fileEl.files || []);
      if (!files.length) { out.innerHTML = '<p class="form-error">Choose at least one HEIC photo first.</p>'; return; }
      if (files.length > 10) {
        out.innerHTML = '<p class="form-error">That is ' + files.length + " photos. Convert up to 10 at a time.</p>";
        return;
      }
      for (var i = 0; i < files.length; i++) {
        if (!/\.(heic|heif)$/i.test(files[i].name) && !/image\/hei[cf]/i.test(files[i].type || "")) {
          out.innerHTML = '<p class="form-error">' + esc(files[i].name) + " does not look like a HEIC file.</p>";
          return;
        }
        if (files[i].size > 30 * 1048576) {
          out.innerHTML = '<p class="form-error">' + esc(files[i].name) + " is " + fmtBytes(files[i].size) + ". The limit here is 30 MB per photo.</p>";
          return;
        }
      }
      var mime = $("v31HeicFormat").value;
      var quality = (Number($("v31HeicQuality").value) || 90) / 100;
      var btn = $("v31HeicBtn");
      btn.disabled = true;
      out.innerHTML = "<p>Loading the decoder and converting on this device. Large photos can take a few seconds each...</p>";
      heicLib().then(function (heic2any) {
        var results = [];
        var chain = Promise.resolve();
        files.forEach(function (file, idx) {
          chain = chain.then(function () {
            out.innerHTML = "<p>Converting " + (idx + 1) + " of " + files.length + ": <strong>" + esc(file.name) + "</strong>...</p>";
            return heic2any({ blob: file, toType: mime, quality: quality }).then(function (blob) {
              var b = Array.isArray(blob) ? blob[0] : blob;
              results.push({ name: baseName(file.name) + "." + extFor(mime), blob: b });
            });
          });
        });
        return chain.then(function () { return results; });
      }).then(function (results) {
        var html = "<p><strong>Done.</strong> " + results.length + " photo" +
          (results.length === 1 ? "" : "s") + " converted locally.</p>";
        results.forEach(function (r, i) {
          html += '<p><button class="btn btn-primary" type="button" data-heic-dl="' + i + '">Download ' +
            esc(r.name) + "</button> " + fmtBytes(r.blob.size) + "</p>";
        });
        out.innerHTML = html;
        out.querySelectorAll("[data-heic-dl]").forEach(function (b) {
          b.addEventListener("click", function () {
            var r = results[Number(b.getAttribute("data-heic-dl"))];
            download(r.blob, r.name);
          });
        });
      }).catch(function (e) {
        errOut(out, new Error((e && e.message ? e.message : "Conversion failed.") +
          " If this keeps happening, the file may be a HEIF variant this decoder cannot read. On the iPhone, Settings, Camera, Formats, Most Compatible saves future photos as JPG."));
      }).then(function () { btn.disabled = false; });
    });
  })();

  /* ---------- image to text OCR ---------- */
  (function initOcr() {
    var fileEl = $("v31OcrFile");
    if (!fileEl) return;
    var out = $("v31OcrOut"), textEl = $("v31OcrText");
    var libPromise = null;
    function tessLib() {
      if (window.Tesseract) return Promise.resolve(window.Tesseract);
      if (!libPromise) {
        libPromise = loadScript(
          "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js",
          "sha512-mpQLT7yiRJ06RkhNTYhVnvvr3c71il3h+wEI16ICc+fnFHxrBRoJrMmDJ8iBY04+U/FgTj7xah5Vbltq5pg+aQ=="
        ).then(function () {
          if (!window.Tesseract) throw new Error("The OCR engine did not start. Try reloading the page.");
          return window.Tesseract;
        });
      }
      return libPromise;
    }
    $("v31OcrBtn").addEventListener("click", function () {
      var file = fileEl.files[0];
      var bad = checkImageFile(file, 15 * 1048576);
      if (bad) { out.innerHTML = '<p class="form-error">' + esc(bad) + "</p>"; return; }
      var lang = $("v31OcrLang").value;
      var btn = $("v31OcrBtn");
      btn.disabled = true;
      out.innerHTML = "<p>Loading the OCR engine. First run downloads roughly 5 MB of engine and language data, then recognition runs on this device...</p>";
      loadBitmap(file).then(function (bmp) {
        var d = guardPixels(bmp);
        /* Downscale very large images, OCR gains nothing beyond this. */
        var scale = Math.min(1, 3000 / Math.max(d.w, d.h));
        var c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(d.w * scale));
        c.height = Math.max(1, Math.round(d.h * scale));
        var ctx = c.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(bmp, 0, 0, c.width, c.height);
        return canvasBlob(c, "image/png").then(function (blob) { return blob; });
      }).then(function (blob) {
        return tessLib().then(function (Tesseract) {
          return Tesseract.recognize(blob, lang, {
            workerPath: "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js",
            corePath: "https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.0",
            langPath: "https://cdn.jsdelivr.net/gh/tesseract-ocr/tessdata_fast@4.1.0",
            gzip: false,
            logger: function (m) {
              if (m && m.status) {
                var pct = typeof m.progress === "number" ? " " + Math.round(m.progress * 100) + "%" : "";
                out.innerHTML = "<p>" + esc(m.status) + pct + "</p>";
              }
            }
          });
        });
      }).then(function (result) {
        var text = (result && result.data && result.data.text) || "";
        textEl.value = text.trim();
        var conf = result && result.data && typeof result.data.confidence === "number"
          ? Math.round(result.data.confidence) : null;
        if (!text.trim()) {
          out.innerHTML = '<p class="form-error">No readable text found. Try a straighter, sharper, higher contrast image.</p>';
        } else {
          out.innerHTML = "<p><strong>Done.</strong>" +
            (conf !== null ? " Average confidence about " + conf + " percent." : "") +
            " Proofread numbers and names before using the text.</p>";
        }
      }).catch(function (e) {
        errOut(out, new Error((e && e.message ? e.message : "OCR failed.") +
          " Check your connection for the first run download, then try again. Your image was not uploaded."));
      }).then(function () { btn.disabled = false; });
    });
    $("v31OcrCopy").addEventListener("click", function () {
      if (!textEl.value.trim()) { out.innerHTML = '<p class="form-error">Nothing to copy yet. Extract text first.</p>'; return; }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(textEl.value).then(function () {
          out.innerHTML = "<p>Copied.</p>";
        }).catch(function () { textEl.select(); out.innerHTML = "<p>Text selected, press Ctrl+C to copy.</p>"; });
      } else {
        textEl.select();
        out.innerHTML = "<p>Text selected, press Ctrl+C to copy.</p>";
      }
    });
    $("v31OcrDl").addEventListener("click", function () {
      if (!textEl.value.trim()) { out.innerHTML = '<p class="form-error">Nothing to download yet. Extract text first.</p>'; return; }
      download(new Blob([textEl.value], { type: "text/plain;charset=utf-8" }), "extracted-text.txt");
    });
  })();
})();
