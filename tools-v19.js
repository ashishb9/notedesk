/* NoteDesk Version 19 tool: Gamepad Tester and Calibration.
   Original code, all client side. Uses the browser Gamepad API.
   Nothing is stored or sent anywhere. The browser can measure drift
   and show a deadzone, but it cannot write calibration into the
   controller firmware. */
(function () {
  "use strict";

  /* ---------- Pure helpers, exported for tests ---------- */

  /* Radial deadzone: inside the zone the stick reads exactly centre.
     Outside, the remaining travel is rescaled so full tilt still
     reaches 1. */
  function applyDeadzone(x, y, deadzone) {
    var dz = Math.min(0.95, Math.max(0, Number(deadzone) || 0));
    var mag = Math.hypot(x, y);
    if (mag <= dz || mag === 0) return { x: 0, y: 0, magnitude: 0, inside: true };
    var scaled = Math.min(1, (mag - dz) / (1 - dz));
    return {
      x: (x / mag) * scaled,
      y: (y / mag) * scaled,
      magnitude: scaled,
      inside: false
    };
  }

  function driftVerdict(magnitude) {
    var m = Math.abs(Number(magnitude) || 0);
    if (m < 0.03) return { level: "none", text: "No meaningful drift. The stick rests close to centre." };
    if (m < 0.08) return { level: "slight", text: "Slight resting offset. A small deadzone, around 8 to 10 percent, usually hides it." };
    if (m < 0.15) return { level: "noticeable", text: "Noticeable drift. Try cleaning around the stick base and recalibrating in the maker app. A deadzone near 15 percent may mask it." };
    return { level: "severe", text: "Severe drift. A deadzone this large will hurt fine aim. Clean, recalibrate in the maker app, and consider repair or replacement if it stays." };
  }

  /* Circularity: split traced points into 16 direction sectors and
     keep the farthest radius reached in each. A healthy stick reaches
     close to 1.0 in every sector. */
  function circularitySummary(points) {
    var sectors = [];
    for (var i = 0; i < 16; i++) sectors.push(0);
    (points || []).forEach(function (p) {
      var mag = Math.hypot(p.x, p.y);
      if (mag < 0.2) return;
      var angle = Math.atan2(p.y, p.x); /* -PI to PI */
      var idx = Math.floor(((angle + Math.PI) / (2 * Math.PI)) * 16) % 16;
      if (mag > sectors[idx]) sectors[idx] = mag;
    });
    var covered = sectors.filter(function (r) { return r > 0; });
    var min = covered.length ? Math.min.apply(null, covered) : 0;
    var max = covered.length ? Math.max.apply(null, covered) : 0;
    var avg = covered.length
      ? covered.reduce(function (a, b) { return a + b; }, 0) / covered.length
      : 0;
    return {
      sectors: sectors,
      covered: covered.length,
      minRadius: min,
      maxRadius: max,
      averageRadius: avg,
      /* Roundness error: how far the average full-tilt radius sits
         from a perfect circle of radius 1. */
      errorPercent: covered.length ? Math.abs(1 - avg) * 100 : null
    };
  }

  var BUTTON_LABELS = [
    "A / Cross", "B / Circle", "X / Square", "Y / Triangle",
    "LB / L1", "RB / R1", "LT / L2", "RT / R2",
    "Back / Select", "Start / Menu", "Left stick click", "Right stick click",
    "D-pad up", "D-pad down", "D-pad left", "D-pad right",
    "Home / Guide", "Touchpad / extra"
  ];

  if (typeof module !== "undefined" && module.exports) {
    module.exports = {
      applyDeadzone: applyDeadzone,
      driftVerdict: driftVerdict,
      circularitySummary: circularitySummary,
      BUTTON_LABELS: BUTTON_LABELS
    };
  }

  if (typeof document === "undefined") return;
  var main = document.querySelector('[data-tool="gamepad"]');
  if (!main) return;

  function $(id) { return document.getElementById(id); }
  function fmt(n) { return (n >= 0 ? "+" : "") + n.toFixed(3); }
  function pct(n) { return Math.round(n * 100) + "%"; }

  var statusEl = $("gpStatus"), nameEl = $("gpName"), selectEl = $("gpSelect");
  var layoutEl = $("gpButtons"), countsEl = $("gpCounts"), outEl = $("gpOut");
  var dzSlider = $("gpDeadzone"), dzLabel = $("gpDeadzoneLabel");

  var state = {
    index: null,
    counts: {},
    wasPressed: {},
    tested: {},
    traceL: [], traceR: [],
    resting: null, /* {left:{x,y,mag}, right:{...}} after capture */
    capturing: 0,
    captureSamples: []
  };

  /* Build the visual button layout once. */
  var cells = {};
  BUTTON_LABELS.forEach(function (label, i) {
    var cell = document.createElement("div");
    cell.className = "gp-btn";
    cell.setAttribute("data-gp-button", String(i));
    cell.innerHTML = "<strong></strong><span></span>";
    cell.querySelector("strong").textContent = label;
    cell.querySelector("span").textContent = "not tested";
    layoutEl.appendChild(cell);
    cells[i] = cell;
  });

  function resetTest() {
    state.counts = {}; state.wasPressed = {}; state.tested = {};
    state.traceL = []; state.traceR = [];
    state.resting = null; state.capturing = 0; state.captureSamples = [];
    BUTTON_LABELS.forEach(function (_, i) {
      cells[i].classList.remove("gp-on", "gp-tested");
      cells[i].querySelector("span").textContent = "not tested";
    });
    $("gpDrift").textContent = "Resting drift not captured yet. Leave both sticks untouched, then press Capture resting offset.";
    renderSummary(null);
  }

  function connectedPads() {
    if (!navigator.getGamepads) return [];
    var pads = navigator.getGamepads() || [];
    var out = [];
    for (var i = 0; i < pads.length; i++) if (pads[i] && pads[i].connected) out.push(pads[i]);
    return out;
  }

  function refreshSelector(pads) {
    var current = selectEl.value;
    selectEl.innerHTML = "";
    if (!pads.length) {
      var opt = document.createElement("option");
      opt.value = ""; opt.textContent = "No controller detected yet";
      selectEl.appendChild(opt);
      selectEl.disabled = true;
      return;
    }
    pads.forEach(function (pad) {
      var o = document.createElement("option");
      o.value = String(pad.index);
      o.textContent = "Controller " + (pad.index + 1) + ": " + pad.id.slice(0, 60);
      selectEl.appendChild(o);
    });
    selectEl.disabled = pads.length < 2;
    if (current && pads.some(function (p) { return String(p.index) === current; })) {
      selectEl.value = current;
    }
    state.index = Number(selectEl.value);
  }

  selectEl.addEventListener("change", function () {
    state.index = Number(selectEl.value);
    resetTest();
  });

  function drawStick(canvas, x, y, trace, deadzone) {
    var ctx = canvas.getContext("2d");
    var w = canvas.width, h = canvas.height, cx = w / 2, cy = h / 2, r = w / 2 - 6;
    ctx.clearRect(0, 0, w, h);
    /* Outer circle and crosshair. */
    ctx.strokeStyle = "rgba(127,180,170,0.55)"; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = "rgba(127,180,170,0.25)"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(cx - r, cy); ctx.lineTo(cx + r, cy);
    ctx.moveTo(cx, cy - r); ctx.lineTo(cx, cy + r); ctx.stroke();
    /* Deadzone circle. */
    ctx.strokeStyle = "rgba(245,158,11,0.8)";
    ctx.beginPath(); ctx.arc(cx, cy, r * deadzone, 0, Math.PI * 2); ctx.stroke();
    /* Circularity trace. */
    if (trace.length > 1) {
      ctx.strokeStyle = "rgba(45,212,191,0.75)"; ctx.lineWidth = 1.5;
      ctx.beginPath();
      trace.forEach(function (p, i) {
        var px = cx + p.x * r, py = cy + p.y * r;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      ctx.stroke();
    }
    /* Current position. */
    ctx.fillStyle = "#2dd4bf";
    ctx.beginPath();
    ctx.arc(cx + x * r, cy + y * r, 6, 0, Math.PI * 2);
    ctx.fill();
  }

  function renderSummary(pad) {
    if (!pad) {
      outEl.innerHTML = "<p class=\"muted\">Connect a controller by USB or Bluetooth, then press any button. Browsers hide controllers until a button is pressed, for privacy.</p>";
      countsEl.textContent = "No button presses counted yet.";
      return;
    }
    var testedCount = Object.keys(state.tested).length;
    var circL = circularitySummary(state.traceL);
    var circR = circularitySummary(state.traceR);
    function circText(c) {
      if (!c.covered) return "Rotate the stick slowly in a full circle at full tilt.";
      return c.covered + " of 16 directions traced, average full tilt radius " +
        c.averageRadius.toFixed(2) + ", weakest direction " + c.minRadius.toFixed(2) + ".";
    }
    var rows = [
      ["Controller", pad.id],
      ["Mapping", pad.mapping === "standard" ? "Standard mapping" : "Non-standard mapping, button order may differ"],
      ["Buttons reported", String(pad.buttons.length)],
      ["Axes reported", String(pad.axes.length)],
      ["Buttons tested", testedCount + " of " + Math.min(pad.buttons.length, BUTTON_LABELS.length)],
      ["Left stick circularity", circText(circL)],
      ["Right stick circularity", circText(circR)],
      ["Vibration", pad.vibrationActuator ? "Supported by this browser and controller" : "Not exposed by this browser or controller"]
    ];
    outEl.innerHTML = "<dl class=\"preview-rows\">" + rows.map(function (r) {
      var dt = document.createElement("dt"); dt.textContent = r[0];
      var dd = document.createElement("dd"); dd.textContent = r[1];
      return "<div>" + dt.outerHTML + dd.outerHTML + "</div>";
    }).join("") + "</dl>";
    var countParts = Object.keys(state.counts).sort(function (a, b) { return a - b; })
      .map(function (i) { return BUTTON_LABELS[i] + ": " + state.counts[i]; });
    countsEl.textContent = countParts.length
      ? "Press counts. " + countParts.join(". ") + "."
      : "No button presses counted yet. Press each button once to tick it off.";
  }

  function finishCapture() {
    var n = state.captureSamples.length || 1;
    var sum = { lx: 0, ly: 0, rx: 0, ry: 0 };
    state.captureSamples.forEach(function (s) {
      sum.lx += s.lx; sum.ly += s.ly; sum.rx += s.rx; sum.ry += s.ry;
    });
    var left = { x: sum.lx / n, y: sum.ly / n };
    var right = { x: sum.rx / n, y: sum.ry / n };
    left.mag = Math.hypot(left.x, left.y);
    right.mag = Math.hypot(right.x, right.y);
    state.resting = { left: left, right: right };
    state.capturing = 0; state.captureSamples = [];
    $("gpDrift").textContent =
      "Left stick rests at X " + fmt(left.x) + ", Y " + fmt(left.y) +
      " (offset " + pct(left.mag) + "). " + driftVerdict(left.mag).text +
      " Right stick rests at X " + fmt(right.x) + ", Y " + fmt(right.y) +
      " (offset " + pct(right.mag) + "). " + driftVerdict(right.mag).text;
  }

  $("gpCapture").addEventListener("click", function () {
    if (state.index === null) {
      $("gpDrift").textContent = "Connect a controller and press any button first, then capture the resting offset.";
      return;
    }
    state.capturing = 90; /* about 1.5 seconds of frames */
    state.captureSamples = [];
    $("gpDrift").textContent = "Capturing. Keep both sticks untouched...";
  });

  $("gpReset").addEventListener("click", resetTest);

  $("gpVibrate").addEventListener("click", function () {
    var pads = connectedPads();
    var pad = pads.filter(function (p) { return p.index === state.index; })[0];
    var msg = $("gpVibrateMsg");
    if (!pad) { msg.textContent = "Connect a controller first."; return; }
    if (!pad.vibrationActuator || !pad.vibrationActuator.playEffect) {
      msg.textContent = "Vibration is not exposed for this controller in this browser. That does not prove the motors are faulty. Test rumble in a game or the maker app.";
      return;
    }
    pad.vibrationActuator.playEffect("dual-rumble", {
      duration: 600, strongMagnitude: 0.7, weakMagnitude: 0.4
    }).then(function () {
      msg.textContent = "Vibration sent for 0.6 seconds. If you felt nothing, check controller battery, Bluetooth connection and in-game vibration settings.";
    }).catch(function () {
      msg.textContent = "The browser refused the vibration request. Try again after pressing a controller button.";
    });
  });

  dzSlider.addEventListener("input", function () {
    dzLabel.textContent = dzSlider.value + "%";
  });
  dzLabel.textContent = dzSlider.value + "%";

  window.addEventListener("gamepadconnected", function () { refreshSelector(connectedPads()); });
  window.addEventListener("gamepaddisconnected", function () {
    refreshSelector(connectedPads());
    resetTest();
  });

  if (!navigator.getGamepads) {
    statusEl.textContent = "This browser does not support the Gamepad API. Try a current Chrome, Edge or Firefox on desktop.";
    selectEl.disabled = true;
    renderSummary(null);
    return;
  }

  var lastSelectorKey = "";
  function frame() {
    var pads = connectedPads();
    var key = pads.map(function (p) { return p.index + ":" + p.id; }).join("|");
    if (key !== lastSelectorKey) {
      lastSelectorKey = key;
      refreshSelector(pads);
      if (!pads.length) resetTest();
    }
    var pad = pads.filter(function (p) { return p.index === state.index; })[0] || pads[0] || null;

    if (!pad) {
      statusEl.textContent = "No controller detected. Connect by USB or Bluetooth, then press any button.";
      nameEl.textContent = "";
      drawStick($("gpStickL"), 0, 0, [], Number(dzSlider.value) / 100);
      drawStick($("gpStickR"), 0, 0, [], Number(dzSlider.value) / 100);
      requestAnimationFrame(frame);
      return;
    }
    state.index = pad.index;
    statusEl.textContent = "Controller connected.";
    nameEl.textContent = pad.id;

    var deadzone = Number(dzSlider.value) / 100;

    /* Buttons, counts and checklist. */
    pad.buttons.forEach(function (btn, i) {
      if (i >= BUTTON_LABELS.length) return;
      var pressed = !!btn.pressed;
      if (pressed && !state.wasPressed[i]) {
        state.counts[i] = (state.counts[i] || 0) + 1;
        state.tested[i] = true;
      }
      state.wasPressed[i] = pressed;
      var cell = cells[i];
      cell.classList.toggle("gp-on", pressed);
      cell.classList.toggle("gp-tested", !!state.tested[i]);
      cell.querySelector("span").textContent = pressed
        ? "pressed" + (btn.value > 0 && btn.value < 1 ? " " + pct(btn.value) : "")
        : state.tested[i] ? "tested, " + state.counts[i] + " press" + (state.counts[i] === 1 ? "" : "es") : "not tested";
    });

    /* Analog triggers. */
    [["gpTriggerL", 6], ["gpTriggerR", 7]].forEach(function (pair) {
      var btn = pad.buttons[pair[1]];
      var value = btn ? btn.value : 0;
      $(pair[0] + "Bar").style.width = pct(value);
      $(pair[0] + "Val").textContent = pct(value);
    });

    /* Sticks. */
    var lx = pad.axes[0] || 0, ly = pad.axes[1] || 0;
    var rx = pad.axes[2] || 0, ry = pad.axes[3] || 0;
    if (Math.hypot(lx, ly) > 0.2) {
      state.traceL.push({ x: lx, y: ly });
      if (state.traceL.length > 600) state.traceL.shift();
    }
    if (Math.hypot(rx, ry) > 0.2) {
      state.traceR.push({ x: rx, y: ry });
      if (state.traceR.length > 600) state.traceR.shift();
    }
    drawStick($("gpStickL"), lx, ly, state.traceL, deadzone);
    drawStick($("gpStickR"), rx, ry, state.traceR, deadzone);
    var fl = applyDeadzone(lx, ly, deadzone);
    var fr = applyDeadzone(rx, ry, deadzone);
    $("gpStickLVal").textContent =
      "Raw X " + fmt(lx) + ", Y " + fmt(ly) + ". After " + dzSlider.value +
      "% deadzone: X " + fmt(fl.x) + ", Y " + fmt(fl.y) + (fl.inside ? " (inside deadzone, reads centre)" : "");
    $("gpStickRVal").textContent =
      "Raw X " + fmt(rx) + ", Y " + fmt(ry) + ". After " + dzSlider.value +
      "% deadzone: X " + fmt(fr.x) + ", Y " + fmt(fr.y) + (fr.inside ? " (inside deadzone, reads centre)" : "");

    if (state.capturing > 0) {
      state.captureSamples.push({ lx: lx, ly: ly, rx: rx, ry: ry });
      state.capturing--;
      if (state.capturing === 0) finishCapture();
    }

    renderSummary(pad);
    requestAnimationFrame(frame);
  }

  refreshSelector(connectedPads());
  renderSummary(null);
  requestAnimationFrame(frame);
})();
