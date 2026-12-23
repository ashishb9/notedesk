/* One question at a time quizzes. Data lives in a JSON block on each page.
   Question order and option order are shuffled at runtime on every run,
   so neither the questions nor the correct answer sit in the same place
   twice. Correctness is tracked per option, and the review follows the
   order the questions were actually asked in. */
(function () {
  "use strict";
  var dataEl = document.getElementById("quizData");
  var mount = document.getElementById("quizMount");
  if (!dataEl || !mount) return;
  var quiz = JSON.parse(dataEl.textContent);
  var index = 0, score = 0, answered = false;
  var questions = [];
  var review = [];

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function shuffle(list) {
    var out = list.slice();
    for (var i = out.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = out[i]; out[i] = out[j]; out[j] = tmp;
    }
    return out;
  }
  function prepare() {
    questions = shuffle(quiz.questions).map(function (q) {
      return {
        question: q.question,
        explanation: q.explanation,
        options: shuffle(q.options.map(function (text, i) {
          return { text: text, correct: i === q.answer };
        }))
      };
    });
    index = 0; score = 0; answered = false; review = [];
  }
  function focusHeading() {
    var heading = mount.querySelector("[data-quiz-heading]");
    if (heading) heading.focus();
  }
  function render(moveFocus) {
    if (index >= questions.length) {
      var pct = Math.round((score / questions.length) * 100);
      var line = pct >= 80 ? "Solid. You know this area well. The review below shows every explanation."
        : pct >= 50 ? "Decent base. The review below is worth a second look."
        : "Good place to start. Read the review below and try again.";
      mount.innerHTML =
        '<div class="progress-wrap" aria-hidden="true"><div class="progress-bar" style="width:100%"></div></div>' +
        '<p class="kicker">Result</p><h2 tabindex="-1" data-quiz-heading>You scored ' + score + " of " + questions.length + " (" + pct + "%)</h2>" +
        "<p>" + line + "</p>" +
        '<h3>Review</h3><ol class="steps">' + review.map(function (item) {
          return "<li><strong>" + esc(item.question) + "</strong><br>" +
            (item.correct
              ? "Your answer: " + esc(item.picked) + " (correct)."
              : "Your answer: " + esc(item.picked) + ". Correct answer: " + esc(item.answer) + ".") +
            "<br>" + esc(item.explanation) + "</li>";
        }).join("") + "</ol>" +
        '<div class="tree-actions"><button class="btn btn-primary" type="button" data-quiz-restart>Try again</button>' +
        '<a class="btn btn-ghost-dark" href="../quiz.html">All quizzes</a></div>';
      mount.querySelector("[data-quiz-restart]").addEventListener("click", function () {
        prepare(); render(true);
      });
      if (moveFocus) focusHeading();
      return;
    }
    var q = questions[index];
    var pct = Math.round((index / questions.length) * 100);
    mount.innerHTML =
      '<div class="progress-wrap" aria-hidden="true"><div class="progress-bar" style="width:' + pct + '%"></div></div>' +
      '<p class="kicker">Question ' + (index + 1) + " of " + questions.length + " · Score " + score + "</p>" +
      '<h2 tabindex="-1" data-quiz-heading>' + esc(q.question) + "</h2>" +
      '<div class="quiz-options">' + q.options.map(function (opt, i) {
        return '<button class="quiz-option" type="button" data-quiz-option="' + i + '">' + esc(opt.text) + "</button>";
      }).join("") + "</div>" +
      '<div data-quiz-feedback aria-live="polite"></div>' +
      '<div class="tree-actions"><button class="btn btn-ghost-dark" type="button" data-quiz-restart>Restart quiz</button></div>';
    mount.querySelector("[data-quiz-restart]").addEventListener("click", function () {
      prepare(); render(true);
    });
    mount.querySelectorAll("[data-quiz-option]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        if (answered) return;
        answered = true;
        var picked = Number(btn.getAttribute("data-quiz-option"));
        var correct = q.options[picked].correct;
        if (correct) score++;
        review.push({
          question: q.question,
          picked: q.options[picked].text,
          answer: q.options.filter(function (o) { return o.correct; })[0].text,
          correct: correct,
          explanation: q.explanation
        });
        mount.querySelectorAll("[data-quiz-option]").forEach(function (b, i) {
          b.disabled = true;
          if (q.options[i].correct) {
            b.classList.add("correct");
            b.insertAdjacentHTML("beforeend", '<span class="visually-hidden"> (correct answer)</span>');
          } else if (i === picked) {
            b.classList.add("wrong");
            b.insertAdjacentHTML("beforeend", '<span class="visually-hidden"> (your answer, incorrect)</span>');
          }
        });
        var fb = mount.querySelector("[data-quiz-feedback]");
        fb.innerHTML = '<div class="callout"><p><strong>' + (correct ? "Correct." : "Not quite.") +
          "</strong> " + esc(q.explanation) + "</p></div>" +
          '<div class="tree-actions"><button class="btn btn-primary" type="button" data-quiz-next>' +
          (index + 1 === questions.length ? "See result" : "Next question") + "</button></div>";
        var next = fb.querySelector("[data-quiz-next]");
        next.addEventListener("click", function () {
          index++; answered = false; render(true);
        });
        next.focus();
      });
    });
    if (moveFocus) focusHeading();
  }
  prepare();
  render(false);
})();
