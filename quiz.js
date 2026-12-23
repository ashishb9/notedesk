/* One question at a time quizzes. Data lives in a JSON block on each page. */
(function () {
  "use strict";
  var dataEl = document.getElementById("quizData");
  var mount = document.getElementById("quizMount");
  if (!dataEl || !mount) return;
  var quiz = JSON.parse(dataEl.textContent);
  var index = 0, score = 0, answered = false;

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function render() {
    if (index >= quiz.questions.length) {
      var pct = Math.round((score / quiz.questions.length) * 100);
      var line = pct >= 80 ? "Solid. You know this area well."
        : pct >= 50 ? "Decent base. The explanations above are worth a second look."
        : "Good place to start. Read the explanations and try again.";
      mount.innerHTML =
        '<div class="progress-wrap" aria-hidden="true"><div class="progress-bar" style="width:100%"></div></div>' +
        '<p class="kicker">Result</p><h2>You scored ' + score + " of " + quiz.questions.length + " (" + pct + "%)</h2>" +
        "<p>" + line + "</p>" +
        '<div class="tree-actions"><button class="btn btn-primary" type="button" data-quiz-restart>Try again</button>' +
        '<a class="btn btn-ghost-dark" href="../quiz.html">All quizzes</a></div>';
      mount.querySelector("[data-quiz-restart]").addEventListener("click", function () {
        index = 0; score = 0; answered = false; render();
      });
      return;
    }
    var q = quiz.questions[index];
    var pct = Math.round((index / quiz.questions.length) * 100);
    mount.innerHTML =
      '<div class="progress-wrap" aria-hidden="true"><div class="progress-bar" style="width:' + pct + '%"></div></div>' +
      '<p class="kicker">Question ' + (index + 1) + " of " + quiz.questions.length + " · Score " + score + "</p>" +
      "<h2>" + esc(q.question) + "</h2>" +
      '<div class="quiz-options">' + q.options.map(function (opt, i) {
        return '<button class="quiz-option" type="button" data-quiz-option="' + i + '">' + esc(opt) + "</button>";
      }).join("") + "</div>" +
      '<div data-quiz-feedback aria-live="polite"></div>';
    mount.querySelectorAll("[data-quiz-option]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        if (answered) return;
        answered = true;
        var picked = Number(btn.getAttribute("data-quiz-option"));
        var correct = picked === q.answer;
        if (correct) score++;
        mount.querySelectorAll("[data-quiz-option]").forEach(function (b, i) {
          b.disabled = true;
          if (i === q.answer) b.classList.add("correct");
          else if (i === picked) b.classList.add("wrong");
        });
        var fb = mount.querySelector("[data-quiz-feedback]");
        fb.innerHTML = '<div class="callout"><p><strong>' + (correct ? "Correct." : "Not quite.") +
          "</strong> " + esc(q.explanation) + "</p></div>" +
          '<div class="tree-actions"><button class="btn btn-primary" type="button" data-quiz-next>' +
          (index + 1 === quiz.questions.length ? "See result" : "Next question") + "</button></div>";
        fb.querySelector("[data-quiz-next]").addEventListener("click", function () {
          index++; answered = false; render();
        });
      });
    });
  }
  render();
})();
