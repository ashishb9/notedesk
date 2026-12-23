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
  function depthOf(id, seen) {
    var node = tree.nodes[id];
    if (!node || node.fix) return 0;
    seen = seen || {};
    if (seen[id]) return 0;
    seen[id] = true;
    return 1 + Math.max(depthOf(node.yes, seen), depthOf(node.no, seen));
  }
  var maxDepth = Math.max(1, depthOf(tree.start));

  function render() {
    var node = tree.nodes[current];
    var step = history.length + 1;
    var pct = node.fix ? 100 : Math.min(95, Math.round((history.length / maxDepth) * 100));
    var html = '<div class="progress-wrap" aria-hidden="true"><div class="progress-bar" style="width:' + pct + '%"></div></div>';
    if (node.fix) {
      html += '<p class="kicker">Likely fix</p><h2>' + esc(node.fix.title) + "</h2>";
      if (node.fix.intro) html += "<p>" + esc(node.fix.intro) + "</p>";
      html += '<ol class="steps">' + node.fix.steps.map(function (s) {
        return "<li>" + esc(s) + "</li>";
      }).join("") + "</ol>";
      (node.fix.commands || []).forEach(function (cmd) {
        html += '<div class="terminal"><div class="terminal-bar"><span class="dot"></span><span class="dot"></span><span class="dot"></span>' +
          '<span class="terminal-title">command</span><button class="copy-btn" type="button" data-tree-copy>Copy</button></div>' +
          "<pre><code>" + esc(cmd) + "</code></pre></div>";
      });
      if (node.fix.note) html += '<div class="callout"><p>' + esc(node.fix.note) + "</p></div>";
      if (tree.relatedNote) {
        html += '<p>Related note: <a href="' + esc(tree.relatedNote.href) + '">' + esc(tree.relatedNote.title) + "</a></p>";
      }
      html += '<div class="tree-actions">' +
        (history.length ? '<button class="btn btn-ghost-dark" type="button" data-tree-back>Back</button>' : "") +
        '<button class="btn btn-primary" type="button" data-tree-restart>Start again</button></div>';
    } else {
      html += '<p class="kicker">Step ' + step + "</p><h2>" + esc(node.question) + "</h2>";
      if (node.hint) html += '<p class="muted">' + esc(node.hint) + "</p>";
      html += '<div class="tree-actions">' +
        '<button class="btn btn-primary" type="button" data-tree-yes>Yes</button>' +
        '<button class="btn btn-ghost-dark" type="button" data-tree-no>No</button>' +
        (history.length ? '<button class="btn btn-ghost-dark" type="button" data-tree-back>Back</button>' : "") +
        '<button class="btn btn-ghost-dark" type="button" data-tree-restart>Restart</button></div>';
    }
    mount.innerHTML = html;
    mount.querySelectorAll("[data-tree-copy]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var code = btn.closest(".terminal").querySelector("code");
        if (navigator.clipboard && code) {
          navigator.clipboard.writeText(code.textContent).then(function () {
            btn.textContent = "Copied";
            setTimeout(function () { btn.textContent = "Copy"; }, 1500);
          });
        }
      });
    });
    var yes = mount.querySelector("[data-tree-yes]");
    var no = mount.querySelector("[data-tree-no]");
    var back = mount.querySelector("[data-tree-back]");
    var restart = mount.querySelector("[data-tree-restart]");
    if (yes) yes.addEventListener("click", function () { history.push(current); current = node.yes; render(); });
    if (no) no.addEventListener("click", function () { history.push(current); current = node.no; render(); });
    if (back) back.addEventListener("click", function () { current = history.pop(); render(); });
    if (restart) restart.addEventListener("click", function () { history = []; current = tree.start; render(); });
  }
  render();
})();
