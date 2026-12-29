/* Interactive yes/no troubleshooters. Data lives in a JSON block on each page. */
(function () {
  "use strict";
  var dataEl = document.getElementById("treeData");
  var mount = document.getElementById("treeMount");
  if (!dataEl || !mount) return;
  var tree = JSON.parse(dataEl.textContent);
  var history = [];
  var current = tree.start;

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  /* Longest remaining path from a node, in questions. Memoised per node
     so shared branches (the same node reached two ways) are counted
     correctly. A fix node needs no more questions. */
  var depthMemo = {};
  function depthOf(id, seen) {
    var node = tree.nodes[id];
    if (!node || node.fix) return 0;
    if (depthMemo[id] !== undefined) return depthMemo[id];
    seen = seen || {};
    if (seen[id]) return 0;
    var nextSeen = Object.assign({}, seen);
    nextSeen[id] = true;
    var depth = 1 + Math.max(depthOf(node.yes, nextSeen), depthOf(node.no, nextSeen));
    depthMemo[id] = depth;
    return depth;
  }

  function commandsHtml(commands) {
    return (commands || []).map(function (cmd) {
      return '<div class="terminal"><div class="terminal-bar"><span class="dot"></span><span class="dot"></span><span class="dot"></span>' +
        '<span class="terminal-title">command</span><button class="copy-btn" type="button" data-tree-copy>Copy</button></div>' +
        "<pre><code>" + esc(cmd) + "</code></pre></div>";
    }).join("");
  }
  function relatedHtml() {
    var related = tree.relatedNotes || (tree.relatedNote ? [tree.relatedNote] : []);
    if (!related.length) return "";
    return "<p>Related notes: " + related.map(function (note) {
      return '<a href="' + esc(note.href) + '">' + esc(note.title) + "</a>";
    }).join(" · ") + "</p>";
  }
  function copyWithFallback(btn, code) {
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
  }

  function osStepsHtml(node) {
    if (!node.osSteps) return "";
    var labels = { windows: "Windows", macos: "macOS", android: "Android", ios: "iPhone and iPad" };
    return '<div class="os-steps"><p class="tree-next">Next action: open your device type and follow those steps, then answer below.</p>' +
      Object.keys(labels).filter(function (k) { return node.osSteps[k]; }).map(function (k) {
        return "<details><summary>" + labels[k] + " steps</summary><ol class=\"steps\">" +
          node.osSteps[k].map(function (step) { return "<li>" + esc(step) + "</li>"; }).join("") +
          "</ol></details>";
      }).join("") + "</div>";
  }
  function render(moveFocus) {
    var node = current === "__unknown" ? { fix: {
      title: "No problem, check the basics first",
      steps: [
        "Check whether another device on the same network works. That splits device problems from network or service problems.",
        "Restart the device once and test again.",
        "If it still fails, go Back and answer with what you observed, or use the fixes in order below this guided check.",
        "For work or school equipment, report what you checked to your IT team instead of changing settings."
      ],
      note: "I don't know is a valid answer. Guessing can send you down the wrong path."
    } } : tree.nodes[current];
    var step = history.length + 1;
    /* Progress against the path actually taken: questions answered so far
       over answered plus the longest remaining path from here. Short
       branches therefore fill the bar in a few sensible steps instead of
       sitting near empty and then jumping to 100, and the bar never moves
       backwards because the remaining estimate only shrinks. The 10 to 95
       range keeps the first question visibly started and reserves 100 for
       reaching a fix. */
    var remaining = depthOf(current);
    var estimatedTotal = Math.max(1, history.length + remaining);
    var pct = node.fix ? 100
      : Math.round(10 + 85 * (history.length / estimatedTotal));
    var html = '<p class="tree-progress-text">' + (node.fix
      ? "Done checking. This is the likely fix."
      : "Step " + step + " of about " + estimatedTotal + ". About " + remaining +
        (remaining === 1 ? " question" : " questions") + " to go on the longest path.") + "</p>" +
      '<div class="progress-wrap" role="progressbar" aria-label="Troubleshooting progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '"><div class="progress-bar" style="width:' + pct + '%"></div></div>';
    if (node.fix) {
      html += '<p class="tree-next">Next action: work through these steps in order, testing after each one.</p>';
      html += '<p class="kicker">Likely fix</p><h2 tabindex="-1" data-tree-heading>' + esc(node.fix.title) + "</h2>";
      if (node.fix.intro) html += "<p>" + esc(node.fix.intro) + "</p>";
      html += '<ol class="steps">' + node.fix.steps.map(function (s) {
        return "<li>" + esc(s) + "</li>";
      }).join("") + "</ol>";
      html += commandsHtml(node.fix.commands);
      if (node.fix.note) html += '<div class="callout"><p>' + esc(node.fix.note) + "</p></div>";
      html += relatedHtml();
      html += '<div class="tree-actions">' +
        (history.length ? '<button class="btn btn-ghost-dark" type="button" data-tree-back>Back</button>' : "") +
        '<button class="btn btn-primary" type="button" data-tree-restart>Start again</button></div>';
    } else {
      html += '<p class="kicker">Step ' + step + '</p><h2 tabindex="-1" data-tree-heading>' + esc(node.question) + "</h2>";
      if (node.hint) html += '<p class="muted">' + esc(node.hint) + "</p>";
      html += osStepsHtml(node);
      html += commandsHtml(node.commands);
      html += '<p class="tree-next">Next action: answer Yes, No, or I don\'t know.</p>';
      html += '<div class="tree-actions">' +
        '<button class="btn btn-primary" type="button" data-tree-yes>Yes</button>' +
        '<button class="btn btn-ghost-dark" type="button" data-tree-no>No</button>' +
        '<button class="btn btn-ghost-dark" type="button" data-tree-unknown>I don\'t know</button>' +
        (history.length ? '<button class="btn btn-ghost-dark" type="button" data-tree-back>Back</button>' : "") +
        '<button class="btn btn-ghost-dark" type="button" data-tree-restart>Restart</button></div>';
    }
    mount.innerHTML = html;
    mount.querySelectorAll("[data-tree-copy]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var terminal = btn.closest(".terminal");
        var code = terminal ? terminal.querySelector("code") : null;
        if (code) copyWithFallback(btn, code);
      });
    });
    var yes = mount.querySelector("[data-tree-yes]");
    var no = mount.querySelector("[data-tree-no]");
    var unknown = mount.querySelector("[data-tree-unknown]");
    var back = mount.querySelector("[data-tree-back]");
    var restart = mount.querySelector("[data-tree-restart]");
    if (yes) yes.addEventListener("click", function () { history.push(current); current = node.yes; render(true); });
    if (no) no.addEventListener("click", function () { history.push(current); current = node.no; render(true); });
    if (unknown) unknown.addEventListener("click", function () {
      history.push(current);
      current = node.unknown && tree.nodes[node.unknown] ? node.unknown : "__unknown";
      render(true);
    });
    if (back) back.addEventListener("click", function () { current = history.pop(); render(true); });
    if (restart) restart.addEventListener("click", function () { history = []; current = tree.start; render(true); });
    if (moveFocus) {
      var heading = mount.querySelector("[data-tree-heading]");
      if (heading) heading.focus();
    }
  }
  render(false);
})();
