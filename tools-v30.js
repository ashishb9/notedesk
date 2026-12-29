/* NoteDesk Version 30 tools (Batch 1): age, SIP, FD/RD, compound
   interest, income tax, salary in hand, HRA, BMI, number to words,
   GSTIN and IFSC format checks, working days, time duration.
   Everything runs locally in the browser. Finance results are
   estimates for general information, not tax or financial advice.
   Pure functions are exposed on window.NoteDeskV30 for tests. */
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
    document.querySelectorAll("[data-copy-target]").forEach(function (btn) {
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


  /* ---------- shared helpers ---------- */
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function inr(n) {
    if (!isFinite(n)) return "-";
    var neg = n < 0;
    var v = Math.abs(Math.round(n)).toLocaleString("en-IN");
    return (neg ? "-" : "") + "₹" + v;
  }
  function num(n, digits) {
    if (!isFinite(n)) return "-";
    return Number(n).toLocaleString("en-IN", {
      minimumFractionDigits: digits || 0,
      maximumFractionDigits: digits == null ? 2 : digits
    });
  }
  function $(id) { return document.getElementById(id); }
  function val(id) { var el = $(id); return el ? el.value : ""; }
  function nval(id) { return Number(val(id)); }
  function err(out, msg) {
    out.innerHTML = '<p class="form-error">' + esc(msg) + "</p>";
  }
  function bind(ids, fn) {
    ids.forEach(function (id) {
      var el = $(id);
      if (!el) return;
      el.addEventListener("input", fn);
      el.addEventListener("change", fn);
    });
    fn();
  }
  function parseDateUTC(text) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text || "").trim());
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3];
    var dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
    return dt;
  }
  function fmtDateUTC(dt) {
    return dt.toLocaleDateString("en-IN", {
      day: "numeric", month: "short", year: "numeric", timeZone: "UTC"
    });
  }
  var WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

  /* ---------- age ---------- */
  function ageCalc(dobText, onText) {
    var dob = parseDateUTC(dobText), on = parseDateUTC(onText);
    if (!dob) return { error: "Enter a valid date of birth." };
    if (!on) return { error: "Enter a valid date to calculate age on." };
    if (on < dob) return { error: "The calculate-on date is before the date of birth." };
    var years = on.getUTCFullYear() - dob.getUTCFullYear();
    var months = on.getUTCMonth() - dob.getUTCMonth();
    var days = on.getUTCDate() - dob.getUTCDate();
    if (days < 0) {
      months -= 1;
      var prevMonthDays = new Date(Date.UTC(on.getUTCFullYear(), on.getUTCMonth(), 0)).getUTCDate();
      days += prevMonthDays;
    }
    if (months < 0) { years -= 1; months += 12; }
    var totalDays = Math.round((on - dob) / 86400000);
    // Next birthday: same month/day, next year if already passed.
    // 29 Feb birthdays fall on 1 Mar in non-leap years in this tool.
    function birthdayIn(year) {
      var b = new Date(Date.UTC(year, dob.getUTCMonth(), dob.getUTCDate()));
      return b;
    }
    var next = birthdayIn(on.getUTCFullYear());
    if (next <= on) next = birthdayIn(on.getUTCFullYear() + 1);
    var daysToNext = Math.round((next - on) / 86400000);
    return {
      years: years, months: months, days: days,
      totalDays: totalDays,
      totalMonths: years * 12 + months,
      totalWeeks: Math.floor(totalDays / 7),
      bornWeekday: WEEKDAYS[dob.getUTCDay()],
      nextBirthday: next, daysToNextBirthday: daysToNext,
      turningAge: next.getUTCFullYear() - dob.getUTCFullYear()
    };
  }

  /* ---------- SIP ---------- */
  function sipCalc(monthly, annualRatePct, years, stepUpPct) {
    monthly = Number(monthly); annualRatePct = Number(annualRatePct);
    years = Number(years); stepUpPct = Number(stepUpPct || 0);
    if (!(monthly > 0) || monthly > 1e9) return { error: "Enter a monthly SIP amount above zero." };
    if (!(annualRatePct >= -50 && annualRatePct <= 60)) return { error: "Enter an expected yearly return from -50 to 60 percent." };
    if (!(years > 0 && years <= 60)) return { error: "Enter a duration above zero and up to 60 years." };
    if (!(stepUpPct >= 0 && stepUpPct <= 100)) return { error: "Yearly step-up must be from 0 to 100 percent." };
    var months = Math.round(years * 12);
    var i = annualRatePct / 1200;
    var balance = 0, invested = 0, deposit = monthly, yearly = [];
    for (var m = 1; m <= months; m++) {
      balance += deposit;              // deposit at start of month
      invested += deposit;
      balance *= (1 + i);              // one month of assumed growth
      if (m % 12 === 0 || m === months) {
        yearly.push({ year: Math.ceil(m / 12), invested: invested, value: balance });
        deposit *= (1 + stepUpPct / 100);
      }
    }
    return {
      months: months, invested: invested, value: balance,
      gain: balance - invested, yearly: yearly,
      finalMonthly: deposit / (1 + stepUpPct / 100)
    };
  }

  /* ---------- FD and RD ---------- */
  function fdCalc(principal, annualRatePct, months, compoundsPerYear) {
    principal = Number(principal); annualRatePct = Number(annualRatePct);
    months = Number(months); compoundsPerYear = Number(compoundsPerYear);
    if (!(principal > 0) || principal > 1e12) return { error: "Enter a deposit amount above zero." };
    if (!(annualRatePct >= 0 && annualRatePct <= 30)) return { error: "Enter a yearly rate from 0 to 30 percent." };
    if (!(months >= 1 && months <= 600)) return { error: "Enter a tenure from 1 month to 50 years." };
    if ([1, 2, 4, 12].indexOf(compoundsPerYear) === -1) return { error: "Choose a compounding frequency." };
    var years = months / 12;
    var maturity = principal * Math.pow(1 + annualRatePct / (100 * compoundsPerYear), compoundsPerYear * years);
    return { invested: principal, maturity: maturity, interest: maturity - principal, months: months };
  }
  function rdCalc(monthly, annualRatePct, months) {
    monthly = Number(monthly); annualRatePct = Number(annualRatePct); months = Number(months);
    if (!(monthly > 0) || monthly > 1e9) return { error: "Enter a monthly RD amount above zero." };
    if (!(annualRatePct >= 0 && annualRatePct <= 30)) return { error: "Enter a yearly rate from 0 to 30 percent." };
    if (!(months >= 1 && months <= 600)) return { error: "Enter a tenure from 1 month to 50 years." };
    // Product method approximation: deposit at start of each month,
    // interest accrues monthly on the balance and is credited to the
    // balance every quarter, as banks commonly do.
    var balance = 0, accrued = 0, invested = 0;
    for (var m = 1; m <= months; m++) {
      balance += monthly;
      invested += monthly;
      accrued += balance * annualRatePct / 1200;
      if (m % 3 === 0 || m === months) { balance += accrued; accrued = 0; }
    }
    return { invested: invested, maturity: balance, interest: balance - invested, months: months };
  }

  /* ---------- compound interest ---------- */
  function compoundCalc(principal, annualRatePct, years, compoundsPerYear) {
    principal = Number(principal); annualRatePct = Number(annualRatePct);
    years = Number(years); compoundsPerYear = Number(compoundsPerYear);
    if (!(principal > 0) || principal > 1e12) return { error: "Enter a principal above zero." };
    if (!(annualRatePct >= -50 && annualRatePct <= 100)) return { error: "Enter a yearly rate from -50 to 100 percent." };
    if (!(years > 0 && years <= 100)) return { error: "Enter a time period above zero and up to 100 years." };
    if ([1, 2, 4, 12, 365].indexOf(compoundsPerYear) === -1) return { error: "Choose a compounding frequency." };
    var amount = principal * Math.pow(1 + annualRatePct / (100 * compoundsPerYear), compoundsPerYear * years);
    var simple = principal * (1 + annualRatePct * years / 100);
    var ear = (Math.pow(1 + annualRatePct / (100 * compoundsPerYear), compoundsPerYear) - 1) * 100;
    var yearly = [];
    var wholeYears = Math.min(Math.floor(years), 50);
    for (var y = 1; y <= wholeYears; y++) {
      yearly.push({
        year: y,
        amount: principal * Math.pow(1 + annualRatePct / (100 * compoundsPerYear), compoundsPerYear * y)
      });
    }
    return {
      amount: amount, interest: amount - principal,
      simpleAmount: simple, simpleInterest: simple - principal,
      effectiveAnnualRate: ear, yearly: yearly
    };
  }

  /* ---------- income tax, FY 2025-26 (AY 2026-27), salary only ---------- */
  var NEW_SLABS = [
    [400000, 0], [800000, 0.05], [1200000, 0.10], [1600000, 0.15],
    [2000000, 0.20], [2400000, 0.25], [Infinity, 0.30]
  ];
  var OLD_SLABS = [
    [250000, 0], [500000, 0.05], [1000000, 0.20], [Infinity, 0.30]
  ];
  function slabTax(taxable, slabs) {
    var tax = 0, prev = 0, rows = [];
    for (var i = 0; i < slabs.length; i++) {
      var cap = slabs[i][0], rate = slabs[i][1];
      if (taxable > prev) {
        var inSlab = Math.min(taxable, cap) - prev;
        var slabAmount = inSlab * rate;
        tax += slabAmount;
        rows.push({ from: prev, to: cap === Infinity ? null : cap, rate: rate * 100, inSlab: inSlab, tax: slabAmount });
      }
      prev = cap;
    }
    return { tax: tax, rows: rows };
  }
  function regimeTax(taxable, slabs, rebateLimit, rebateMax, marginalReliefAt) {
    var s = slabTax(taxable, slabs);
    var rebate = 0, marginalRelief = 0, taxAfter = s.tax;
    if (taxable <= rebateLimit) {
      rebate = Math.min(s.tax, rebateMax);
      taxAfter = s.tax - rebate;
    } else if (marginalReliefAt && taxable > marginalReliefAt) {
      // Marginal relief: tax before cess is capped at the income
      // above the rebate limit, so a small excess does not cost more
      // than the excess itself.
      var capped = Math.min(s.tax, taxable - marginalReliefAt);
      if (capped < s.tax) { marginalRelief = s.tax - capped; taxAfter = capped; }
    }
    var cess = taxAfter * 0.04;
    return {
      taxable: taxable, slabTax: s.tax, rows: s.rows,
      rebate: rebate, marginalRelief: marginalRelief,
      taxBeforeCess: taxAfter, cess: cess, total: taxAfter + cess
    };
  }
  function incomeTaxCalc(grossSalary, oldRegimeDeductions) {
    grossSalary = Number(grossSalary);
    oldRegimeDeductions = Number(oldRegimeDeductions || 0);
    if (!(grossSalary >= 0) || grossSalary > 1e10) return { error: "Enter a gross yearly salary of zero or more." };
    if (!(oldRegimeDeductions >= 0) || oldRegimeDeductions > 1e10) return { error: "Old regime deductions cannot be negative." };
    var newTaxable = Math.max(0, grossSalary - 75000);
    var oldTaxable = Math.max(0, grossSalary - 50000 - oldRegimeDeductions);
    var nw = regimeTax(newTaxable, NEW_SLABS, 1200000, 60000, 1200000);
    var old = regimeTax(oldTaxable, OLD_SLABS, 500000, 12500, 0);
    nw.standardDeduction = Math.min(75000, grossSalary);
    old.standardDeduction = Math.min(50000, grossSalary);
    old.otherDeductions = oldRegimeDeductions;
    return {
      grossSalary: grossSalary, newRegime: nw, oldRegime: old,
      better: nw.total <= old.total ? "new" : "old",
      difference: Math.abs(nw.total - old.total)
    };
  }

  /* ---------- salary in hand ---------- */
  function salaryInHandCalc(monthlyGross, pf, professionalTax, tds, otherDeductions) {
    var parts = [monthlyGross, pf, professionalTax, tds, otherDeductions].map(Number);
    if (parts.some(function (n) { return !(n >= 0) || n > 1e9; })) {
      return { error: "Enter amounts of zero or more. Use monthly figures." };
    }
    var deductions = parts[1] + parts[2] + parts[3] + parts[4];
    if (deductions > parts[0]) return { error: "Total deductions are more than the monthly gross salary." };
    var inHand = parts[0] - deductions;
    return {
      monthlyGross: parts[0], deductions: deductions,
      monthlyInHand: inHand, yearlyInHand: inHand * 12,
      yearlyGross: parts[0] * 12
    };
  }

  /* ---------- HRA exemption (old regime) ---------- */
  function hraCalc(basicAnnual, daAnnual, hraReceivedAnnual, rentAnnual, isMetro) {
    var parts = [basicAnnual, daAnnual, hraReceivedAnnual, rentAnnual].map(Number);
    if (parts.some(function (n) { return !(n >= 0) || n > 1e10; })) {
      return { error: "Enter yearly amounts of zero or more." };
    }
    var salary = parts[0] + parts[1];
    var limitA = parts[2];
    var limitB = Math.max(0, parts[3] - 0.10 * salary);
    var limitC = (isMetro ? 0.50 : 0.40) * salary;
    var exempt = Math.min(limitA, limitB, limitC);
    return {
      salaryForHra: salary, actualHra: limitA,
      rentMinusTenPercent: limitB, percentOfSalary: limitC,
      percentUsed: isMetro ? 50 : 40,
      exempt: exempt, taxableHra: Math.max(0, parts[2] - exempt)
    };
  }

  /* ---------- BMI ---------- */
  function bmiCalc(weightKg, heightCm) {
    weightKg = Number(weightKg); heightCm = Number(heightCm);
    if (!(weightKg > 0 && weightKg <= 1000)) return { error: "Enter a weight above zero." };
    if (!(heightCm >= 50 && heightCm <= 300)) return { error: "Enter a height between 50 and 300 cm." };
    var m = heightCm / 100;
    var bmi = weightKg / (m * m);
    var category;
    if (bmi < 18.5) category = "Underweight";
    else if (bmi < 25) category = "Healthy weight";
    else if (bmi < 30) category = "Overweight";
    else category = "Obesity";
    return {
      bmi: bmi, category: category,
      healthyMinKg: 18.5 * m * m, healthyMaxKg: 24.9 * m * m
    };
  }

  /* ---------- number to words, Indian system ---------- */
  var ONES = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine",
    "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen",
    "Eighteen", "Nineteen"];
  var TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  function twoDigitWords(n) {
    if (n < 20) return ONES[n];
    return TENS[Math.floor(n / 10)] + (n % 10 ? " " + ONES[n % 10] : "");
  }
  function threeDigitWords(n) {
    var h = Math.floor(n / 100), rest = n % 100;
    var out = h ? ONES[h] + " Hundred" : "";
    if (rest) out += (out ? " " : "") + twoDigitWords(rest);
    return out;
  }
  function indianWords(n) {
    n = Math.floor(n);
    if (n === 0) return "Zero";
    if (n >= 10000000) {
      var crore = Math.floor(n / 10000000), restC = n % 10000000;
      return indianWords(crore) + " Crore" + (restC ? " " + indianWords(restC) : "");
    }
    var parts = [];
    var lakh = Math.floor(n / 100000); n %= 100000;
    var thousand = Math.floor(n / 1000); n %= 1000;
    if (lakh) parts.push(twoDigitWords(lakh) + " Lakh");
    if (thousand) parts.push(twoDigitWords(thousand) + " Thousand");
    if (n) parts.push(threeDigitWords(n));
    return parts.join(" ");
  }
  function numberToWords(amount, asRupees) {
    var n = Number(amount);
    if (!isFinite(n)) return { error: "Enter a number, for example 1234567.89." };
    if (Math.abs(n) >= 1e15) return { error: "That number is too large for this tool. Keep it below 1,00,00,00,00,00,000." };
    var negative = n < 0;
    var abs = Math.abs(n);
    var whole = Math.floor(abs);
    var paise = Math.round((abs - whole) * 100);
    if (paise === 100) { whole += 1; paise = 0; }
    var words = indianWords(whole);
    if (asRupees) {
      words = words + (whole === 1 ? " Rupee" : " Rupees");
      if (paise) words += " and " + indianWords(paise) + (paise === 1 ? " Paisa" : " Paise");
      words += " Only";
    } else if (paise) {
      words += " Point " + String(paise).padStart(2, "0").split("").map(function (d) {
        return ONES[Number(d)];
      }).join(" ");
    }
    if (negative) words = "Minus " + words;
    return { words: words, whole: whole, paise: paise };
  }

  /* ---------- GSTIN format and checksum ---------- */
  var GST_STATES = {
    "01": "Jammu and Kashmir", "02": "Himachal Pradesh", "03": "Punjab",
    "04": "Chandigarh", "05": "Uttarakhand", "06": "Haryana", "07": "Delhi",
    "08": "Rajasthan", "09": "Uttar Pradesh", "10": "Bihar", "11": "Sikkim",
    "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur",
    "15": "Mizoram", "16": "Tripura", "17": "Meghalaya", "18": "Assam",
    "19": "West Bengal", "20": "Jharkhand", "21": "Odisha",
    "22": "Chhattisgarh", "23": "Madhya Pradesh", "24": "Gujarat",
    "26": "Dadra and Nagar Haveli and Daman and Diu", "27": "Maharashtra",
    "29": "Karnataka", "30": "Goa", "31": "Lakshadweep", "32": "Kerala",
    "33": "Tamil Nadu", "34": "Puducherry", "35": "Andaman and Nicobar Islands",
    "36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh",
    "97": "Other Territory", "99": "Centre Jurisdiction"
  };
  function gstinCheckChar(first14) {
    var chars = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    var factor = 2, sum = 0;
    for (var i = first14.length - 1; i >= 0; i--) {
      var value = chars.indexOf(first14[i]);
      if (value === -1) return null;
      var addend = factor * value;
      factor = factor === 2 ? 1 : 2;
      addend = Math.floor(addend / 36) + (addend % 36);
      sum += addend;
    }
    return chars[(36 - (sum % 36)) % 36];
  }
  function gstinValidate(input) {
    var s = String(input || "").trim().toUpperCase().replace(/[\s-]/g, "");
    var problems = [];
    if (!s) return { valid: false, problems: ["Enter a GSTIN to check."] };
    if (s.length !== 15) problems.push("A GSTIN has 15 characters. This has " + s.length + ".");
    if (!/^[0-9]{2}/.test(s)) problems.push("The first two characters must be the numeric state code.");
    var stateCode = s.slice(0, 2);
    var stateName = GST_STATES[stateCode] || null;
    if (/^[0-9]{2}$/.test(stateCode) && !stateName) {
      problems.push("State code " + stateCode + " is not a recognised GST state code.");
    }
    var pan = s.slice(2, 12);
    if (s.length >= 12 && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) {
      problems.push("Characters 3 to 12 must be a PAN in the form ABCDE1234F.");
    }
    if (s.length >= 13 && !/^[1-9A-Z]$/.test(s[12])) {
      problems.push("Character 13 (entity code) must be 1 to 9 or A to Z.");
    }
    if (s.length >= 14 && s[13] !== "Z") {
      problems.push("Character 14 is normally the letter Z.");
    }
    var expectedCheck = s.length === 15 ? gstinCheckChar(s.slice(0, 14)) : null;
    var checksumOk = expectedCheck !== null && s[14] === expectedCheck;
    if (s.length === 15 && expectedCheck && !checksumOk) {
      problems.push("Checksum mismatch. The last character should be " + expectedCheck + " for the first 14 characters, so one character is probably typed wrong.");
    }
    return {
      valid: problems.length === 0, gstin: s, problems: problems,
      stateCode: stateCode, stateName: stateName, pan: pan,
      entityCode: s[12] || "", checkChar: s[14] || "",
      expectedCheckChar: expectedCheck, checksumOk: checksumOk
    };
  }

  /* ---------- IFSC format ---------- */
  function ifscValidate(input) {
    var s = String(input || "").trim().toUpperCase().replace(/[\s-]/g, "");
    var problems = [];
    if (!s) return { valid: false, problems: ["Enter an IFSC to check."] };
    if (s.length !== 11) problems.push("An IFSC has 11 characters. This has " + s.length + ".");
    if (s.length >= 4 && !/^[A-Z]{4}$/.test(s.slice(0, 4))) {
      problems.push("The first four characters must be letters, the bank code.");
    }
    if (s.length >= 5 && s[4] !== "0") {
      problems.push("The fifth character must be the digit 0. It is kept for future use.");
    }
    if (s.length === 11 && !/^[A-Z0-9]{6}$/.test(s.slice(5))) {
      problems.push("The last six characters (branch code) must be letters or digits.");
    }
    return {
      valid: problems.length === 0, ifsc: s, problems: problems,
      bankCode: s.slice(0, 4), branchCode: s.slice(5)
    };
  }

  /* ---------- working days ---------- */
  function workingDaysCalc(startText, endText, excludeSaturday, excludeSunday, holidaysText) {
    var start = parseDateUTC(startText), end = parseDateUTC(endText);
    if (!start) return { error: "Enter a valid start date." };
    if (!end) return { error: "Enter a valid end date." };
    if (end < start) return { error: "The end date is before the start date." };
    var totalDays = Math.round((end - start) / 86400000) + 1;
    if (totalDays > 36600) return { error: "That range is over 100 years. Shorten it." };
    var holidaySet = {}, holidayLines = 0, badHolidays = [];
    String(holidaysText || "").split(/[\n,;]+/).forEach(function (line) {
      var t = line.trim();
      if (!t) return;
      holidayLines += 1;
      if (parseDateUTC(t)) holidaySet[t] = true;
      else badHolidays.push(t);
    });
    var weekendDays = 0, holidayDays = 0, working = 0;
    for (var i = 0; i < totalDays; i++) {
      var d = new Date(start.getTime() + i * 86400000);
      var dow = d.getUTCDay();
      var isWeekend = (dow === 6 && excludeSaturday) || (dow === 0 && excludeSunday);
      var iso = d.toISOString().slice(0, 10);
      if (isWeekend) weekendDays += 1;
      else if (holidaySet[iso]) holidayDays += 1;
      else working += 1;
    }
    return {
      totalDays: totalDays, weekendDays: weekendDays,
      holidayDays: holidayDays, workingDays: working,
      holidaysEntered: holidayLines, badHolidays: badHolidays,
      start: start, end: end
    };
  }

  /* ---------- time duration ---------- */
  function durationParts(totalSeconds) {
    var sign = totalSeconds < 0 ? -1 : 1;
    var s = Math.abs(Math.round(totalSeconds));
    return {
      sign: sign,
      days: Math.floor(s / 86400),
      hours: Math.floor((s % 86400) / 3600),
      minutes: Math.floor((s % 3600) / 60),
      seconds: s % 60,
      totalSeconds: sign * s,
      totalMinutes: sign * s / 60,
      totalHours: sign * s / 3600
    };
  }
  function durationBetween(startText, endText, breakMinutes) {
    var start = new Date(startText), end = new Date(endText);
    if (isNaN(start) || isNaN(end)) return { error: "Enter a valid start and end date and time." };
    breakMinutes = Number(breakMinutes || 0);
    if (!(breakMinutes >= 0)) return { error: "Break minutes cannot be negative." };
    var grossSeconds = (end - start) / 1000;
    if (grossSeconds < 0) return { error: "The end is before the start. Swap them or fix the dates." };
    var netSeconds = grossSeconds - breakMinutes * 60;
    if (netSeconds < 0) return { error: "The break is longer than the whole duration." };
    return {
      gross: durationParts(grossSeconds),
      net: durationParts(netSeconds),
      breakMinutes: breakMinutes
    };
  }
  function addDuration(startText, days, hours, minutes, subtract) {
    var start = new Date(startText);
    if (isNaN(start)) return { error: "Enter a valid start date and time." };
    var parts = [days, hours, minutes].map(Number);
    if (parts.some(function (n) { return !(n >= 0); })) {
      return { error: "Days, hours and minutes to add must be zero or more." };
    }
    var deltaMs = ((parts[0] * 24 + parts[1]) * 60 + parts[2]) * 60000;
    if (subtract) deltaMs = -deltaMs;
    return { result: new Date(start.getTime() + deltaMs), deltaMinutes: deltaMs / 60000 };
  }
  function durationText(p) {
    var bits = [];
    if (p.days) bits.push(p.days + (p.days === 1 ? " day" : " days"));
    if (p.hours) bits.push(p.hours + (p.hours === 1 ? " hour" : " hours"));
    if (p.minutes) bits.push(p.minutes + (p.minutes === 1 ? " minute" : " minutes"));
    if (p.seconds || !bits.length) bits.push(p.seconds + (p.seconds === 1 ? " second" : " seconds"));
    return bits.join(", ");
  }

  /* expose pure functions for tests */
  var api = {
    ageCalc: ageCalc, sipCalc: sipCalc, fdCalc: fdCalc, rdCalc: rdCalc,
    compoundCalc: compoundCalc, incomeTaxCalc: incomeTaxCalc,
    salaryInHandCalc: salaryInHandCalc, hraCalc: hraCalc, bmiCalc: bmiCalc,
    numberToWords: numberToWords, indianWords: indianWords,
    gstinValidate: gstinValidate, gstinCheckChar: gstinCheckChar,
    ifscValidate: ifscValidate, workingDaysCalc: workingDaysCalc,
    durationBetween: durationBetween, addDuration: addDuration,
    durationParts: durationParts
  };
  if (typeof window !== "undefined") window.NoteDeskV30 = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof document === "undefined") return;

  /* ---------- page wiring, each guarded by element presence ---------- */
  function resultBox(html) { return '<div class="result-box">' + html + "</div>"; }
  function table(rows) {
    return '<table class="result-table">' + rows.map(function (r) {
      return "<tr><th>" + r[0] + "</th><td>" + r[1] + "</td></tr>";
    }).join("") + "</table>";
  }
  function todayISO() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") +
      "-" + String(d.getDate()).padStart(2, "0");
  }

  /* age */
  if ($("ageOut")) {
    if (!$("ageOn").value) $("ageOn").value = todayISO();
    bind(["ageDob", "ageOn"], function () {
      var out = $("ageOut");
      var r = ageCalc(val("ageDob"), val("ageOn"));
      if (r.error) return err(out, r.error);
      out.innerHTML = resultBox(
        "<p><strong>Age: " + r.years + " years, " + r.months + " months, " + r.days + " days</strong></p>" +
        table([
          ["Total days lived", num(r.totalDays, 0)],
          ["Total months", num(r.totalMonths, 0) + " months and " + r.days + " days"],
          ["Total weeks", num(r.totalWeeks, 0) + " full weeks"],
          ["Day of week born", esc(r.bornWeekday)],
          ["Next birthday", esc(fmtDateUTC(r.nextBirthday)) + " (turning " + r.turningAge + ")"],
          ["Days to next birthday", num(r.daysToNextBirthday, 0)]
        ]) +
        '<p class="muted">Calculated date to date. If the birthday is 29 February, this tool treats 1 March as the birthday in non-leap years.</p>');
    });
  }

  /* SIP */
  if ($("sipOut")) {
    bind(["sipMonthly", "sipRate", "sipYears", "sipStepUp"], function () {
      var out = $("sipOut");
      var r = sipCalc(nval("sipMonthly"), nval("sipRate"), nval("sipYears"), nval("sipStepUp"));
      if (r.error) return err(out, r.error);
      var rows = r.yearly.map(function (y) {
        return "<tr><th>Year " + y.year + "</th><td>" + esc(inr(y.invested)) +
          "</td><td>" + esc(inr(y.value)) + "</td></tr>";
      }).join("");
      out.innerHTML = resultBox(
        "<p><strong>Estimated value: " + esc(inr(r.value)) + "</strong></p>" +
        table([
          ["Total invested", esc(inr(r.invested)) + " over " + r.months + " months"],
          ["Estimated gain", esc(inr(r.gain))],
          ["Final monthly SIP", esc(inr(r.finalMonthly))]
        ]) +
        '<table class="result-table"><tr><th>Period</th><th>Invested so far</th><th>Estimated value</th></tr>' +
        rows + "</table>" +
        '<p class="muted">Assumes the same return every month and a deposit at the start of each month. Mutual fund returns are not guaranteed and vary with markets. This is an estimate for general information, not financial advice.</p>');
    });
  }

  /* FD / RD */
  if ($("fdrdOut")) {
    bind(["fdrdMode", "fdPrincipal", "fdRate", "fdTenure", "fdTenureUnit", "fdCompounding",
      "rdMonthly", "rdRate", "rdTenure", "rdTenureUnit"], function () {
      var out = $("fdrdOut");
      var mode = val("fdrdMode");
      $("fdFields").hidden = mode !== "fd";
      $("rdFields").hidden = mode !== "rd";
      var r;
      if (mode === "fd") {
        var months = val("fdTenureUnit") === "years" ? Math.round(nval("fdTenure") * 12) : Math.round(nval("fdTenure"));
        r = fdCalc(nval("fdPrincipal"), nval("fdRate"), months, nval("fdCompounding"));
      } else {
        var rMonths = val("rdTenureUnit") === "years" ? Math.round(nval("rdTenure") * 12) : Math.round(nval("rdTenure"));
        r = rdCalc(nval("rdMonthly"), nval("rdRate"), rMonths);
      }
      if (r.error) return err(out, r.error);
      out.innerHTML = resultBox(
        "<p><strong>Maturity amount: " + esc(inr(r.maturity)) + "</strong></p>" +
        table([
          ["Total deposited", esc(inr(r.invested))],
          ["Interest earned", esc(inr(r.interest))],
          ["Tenure", r.months + " months"]
        ]) +
        '<p class="muted">' + (mode === "fd"
          ? "Uses A = P(1 + r/n) to the power nt with the compounding you chose. "
          : "Deposit at the start of each month, interest accrued monthly and credited quarterly. ") +
        "Bank and post office rates, senior citizen rates and premature withdrawal rules vary. Interest is taxable as per your slab. This is an estimate for general information, not financial advice. Verify the rate with your bank.</p>");
    });
  }

  /* compound interest */
  if ($("ciOut")) {
    bind(["ciPrincipal", "ciRate", "ciYears", "ciCompounding"], function () {
      var out = $("ciOut");
      var r = compoundCalc(nval("ciPrincipal"), nval("ciRate"), nval("ciYears"), nval("ciCompounding"));
      if (r.error) return err(out, r.error);
      var rows = r.yearly.map(function (y) {
        return "<tr><th>Year " + y.year + "</th><td>" + esc(inr(y.amount)) + "</td></tr>";
      }).join("");
      out.innerHTML = resultBox(
        "<p><strong>Amount: " + esc(inr(r.amount)) + "</strong></p>" +
        table([
          ["Interest earned", esc(inr(r.interest))],
          ["Effective yearly rate", num(r.effectiveAnnualRate) + "%"],
          ["With simple interest instead", esc(inr(r.simpleAmount)) + " (interest " + esc(inr(r.simpleInterest)) + ")"]
        ]) +
        (rows ? '<table class="result-table"><tr><th>Period</th><th>Balance</th></tr>' + rows + "</table>" : "") +
        '<p class="muted">Formula: A = P(1 + r/n) to the power nt. Assumes a fixed rate for the whole period. This is an estimate for general information, not financial advice.</p>');
    });
  }

  /* income tax */
  if ($("taxOut")) {
    bind(["taxGross", "taxOldDeductions"], function () {
      var out = $("taxOut");
      var r = incomeTaxCalc(nval("taxGross"), nval("taxOldDeductions"));
      if (r.error) return err(out, r.error);
      function regimeRows(label, g, extra) {
        var rows = [["Taxable income", esc(inr(g.taxable))]];
        g.rows.forEach(function (s) {
          rows.push([
            "Slab " + esc(inr(s.from)) + (s.to ? " to " + esc(inr(s.to)) : " and above") + " at " + s.rate + "%",
            esc(inr(s.tax)) + " on " + esc(inr(s.inSlab))
          ]);
        });
        if (g.rebate) rows.push(["Less rebate under section 87A", "-" + esc(inr(g.rebate))]);
        if (g.marginalRelief) rows.push(["Less marginal relief", "-" + esc(inr(g.marginalRelief))]);
        rows.push(["Add health and education cess at 4%", esc(inr(g.cess))]);
        rows.push(["<strong>" + label + " total tax</strong>", "<strong>" + esc(inr(g.total)) + "</strong>"]);
        return "<h3>" + label + "</h3><p>" + extra + "</p>" + table(rows);
      }
      out.innerHTML = resultBox(
        "<p><strong>" + (r.better === "new" ? "New regime" : "Old regime") +
        " is lower by " + esc(inr(r.difference)) + " on these inputs.</strong></p>" +
        table([
          ["New regime tax", esc(inr(r.newRegime.total))],
          ["Old regime tax", esc(inr(r.oldRegime.total))],
          ["Take home before other deductions, new regime", esc(inr(r.grossSalary - r.newRegime.total)) + " a year"],
          ["Take home before other deductions, old regime", esc(inr(r.grossSalary - r.oldRegime.total)) + " a year"]
        ]) +
        regimeRows("New regime", r.newRegime,
          "Gross salary " + esc(inr(r.grossSalary)) + " less standard deduction " +
          esc(inr(r.newRegime.standardDeduction)) + ".") +
        regimeRows("Old regime", r.oldRegime,
          "Gross salary " + esc(inr(r.grossSalary)) + " less standard deduction " +
          esc(inr(r.oldRegime.standardDeduction)) + " and your deductions " +
          esc(inr(r.oldRegime.otherDeductions)) + ".") +
        '<p class="muted">FY 2025-26 (AY 2026-27), salary income only, individual below 60. Surcharge on very high incomes, special rate income such as capital gains, and rounding of tax payable are not included, so high incomes will be understated. This is an estimate for general information, not tax advice. Verify with a chartered accountant or the Income Tax Department before filing or choosing a regime.</p>');
    });
  }

  /* salary in hand */
  if ($("salOut")) {
    bind(["salGross", "salPf", "salPt", "salTds", "salOther"], function () {
      var out = $("salOut");
      var r = salaryInHandCalc(nval("salGross"), nval("salPf"), nval("salPt"), nval("salTds"), nval("salOther"));
      if (r.error) return err(out, r.error);
      out.innerHTML = resultBox(
        "<p><strong>In hand: " + esc(inr(r.monthlyInHand)) + " a month</strong></p>" +
        table([
          ["Monthly gross salary", esc(inr(r.monthlyGross))],
          ["Total monthly deductions", esc(inr(r.deductions))],
          ["Yearly gross salary", esc(inr(r.yearlyGross))],
          ["Yearly in hand", esc(inr(r.yearlyInHand))]
        ]) +
        '<p class="muted">CTC is not the same as gross salary. Employer PF, gratuity and yearly bonus are usually inside CTC but not in monthly gross, so subtract them before using this. Actual payslip deductions vary by employer and state. This is an estimate for general information, not financial or tax advice.</p>');
    });
  }

  /* HRA */
  if ($("hraOut")) {
    bind(["hraBasic", "hraDa", "hraReceived", "hraRent", "hraCity"], function () {
      var out = $("hraOut");
      var r = hraCalc(nval("hraBasic"), nval("hraDa"), nval("hraReceived"), nval("hraRent"), val("hraCity") === "metro");
      if (r.error) return err(out, r.error);
      out.innerHTML = resultBox(
        "<p><strong>HRA exempt from tax: " + esc(inr(r.exempt)) + " a year</strong></p>" +
        table([
          ["Actual HRA received", esc(inr(r.actualHra))],
          ["Rent paid minus 10% of basic plus DA", esc(inr(r.rentMinusTenPercent))],
          [r.percentUsed + "% of basic plus DA", esc(inr(r.percentOfSalary))],
          ["Exempt amount, lowest of the three", esc(inr(r.exempt))],
          ["Taxable HRA", esc(inr(r.taxableHra))]
        ]) +
        '<p class="muted">HRA exemption is available only under the old tax regime, and only if you actually pay rent and do not own the house you live in. Metro means Delhi, Mumbai, Kolkata or Chennai for this rule. This is an estimate for general information, not tax advice. Verify with a chartered accountant or the Income Tax Department.</p>');
    });
  }

  /* BMI */
  if ($("bmiOut")) {
    bind(["bmiUnit", "bmiWeightKg", "bmiHeightCm", "bmiWeightLb", "bmiHeightFt", "bmiHeightIn"], function () {
      var out = $("bmiOut");
      var imperial = val("bmiUnit") === "imperial";
      $("bmiMetricFields").hidden = imperial;
      $("bmiImperialFields").hidden = !imperial;
      var kg, cm;
      if (imperial) {
        kg = nval("bmiWeightLb") * 0.45359237;
        cm = (nval("bmiHeightFt") * 12 + nval("bmiHeightIn")) * 2.54;
      } else {
        kg = nval("bmiWeightKg");
        cm = nval("bmiHeightCm");
      }
      var r = bmiCalc(kg, cm);
      if (r.error) return err(out, r.error);
      out.innerHTML = resultBox(
        "<p><strong>BMI: " + num(r.bmi, 1) + " (" + esc(r.category) + ")</strong></p>" +
        table([
          ["Weight used", num(kg, 1) + " kg"],
          ["Height used", num(cm, 1) + " cm"],
          ["Healthy weight range for this height", num(r.healthyMinKg, 1) + " kg to " + num(r.healthyMaxKg, 1) + " kg"]
        ]) +
        '<p class="muted">Adult categories: below 18.5 underweight, 18.5 to 24.9 healthy, 25 to 29.9 overweight, 30 and above obesity. BMI does not measure body fat directly and can mislead for athletes, pregnant people, older adults and children. This is general information, not medical advice. Talk to a doctor about your health.</p>');
    });
  }

  /* number to words */
  if ($("ntwOut")) {
    bind(["ntwAmount", "ntwRupees"], function () {
      var out = $("ntwOut");
      var raw = val("ntwAmount").replace(/,/g, "").trim();
      var r = numberToWords(raw === "" ? NaN : Number(raw), $("ntwRupees").checked);
      if (r.error) return err(out, r.error);
      out.innerHTML = resultBox(
        "<p><strong>" + esc(r.words) + "</strong></p>" +
        '<p class="muted">Indian system: thousand, lakh, crore. Check the words against the digits before writing them on a cheque or document.</p>');
    });
  }

  /* GSTIN */
  if ($("gstinOut")) {
    bind(["gstinInput"], function () {
      var out = $("gstinOut");
      if (!val("gstinInput").trim()) {
        out.innerHTML = '<p class="muted">Type or paste a GSTIN. The check runs in your browser.</p>';
        return;
      }
      var r = gstinValidate(val("gstinInput"));
      var rows = [
        ["GSTIN checked", esc(r.gstin)],
        ["State code", esc(r.stateCode) + (r.stateName ? " (" + esc(r.stateName) + ")" : "")],
        ["PAN inside it", esc(r.pan)],
        ["Entity code", esc(r.entityCode || "-")],
        ["Checksum character", esc(r.checkChar || "-") +
          (r.expectedCheckChar ? " (expected " + esc(r.expectedCheckChar) + ")" : "")]
      ];
      out.innerHTML = resultBox(
        (r.valid
          ? '<p class="form-success"><strong>Format and checksum look correct.</strong></p>'
          : '<p class="form-error"><strong>Not a valid GSTIN format.</strong></p><ul>' +
            r.problems.map(function (p) { return "<li>" + esc(p) + "</li>"; }).join("") + "</ul>") +
        table(rows) +
        '<p class="muted">This checks format and the checksum digit only. It does not check that the GSTIN exists, is active, or belongs to the person who gave it to you. Verify on the official GST portal before paying or claiming input tax credit.</p>');
    });
  }

  /* IFSC */
  if ($("ifscOut")) {
    bind(["ifscInput"], function () {
      var out = $("ifscOut");
      if (!val("ifscInput").trim()) {
        out.innerHTML = '<p class="muted">Type or paste an IFSC. The check runs in your browser.</p>';
        return;
      }
      var r = ifscValidate(val("ifscInput"));
      out.innerHTML = resultBox(
        (r.valid
          ? '<p class="form-success"><strong>Format looks correct.</strong></p>'
          : '<p class="form-error"><strong>Not a valid IFSC format.</strong></p><ul>' +
            r.problems.map(function (p) { return "<li>" + esc(p) + "</li>"; }).join("") + "</ul>") +
        table([
          ["IFSC checked", esc(r.ifsc)],
          ["Bank code, first 4 letters", esc(r.bankCode || "-")],
          ["Fifth character", "0 (reserved)"],
          ["Branch code, last 6", esc(r.branchCode || "-")]
        ]) +
        '<p class="muted">This checks format only. It does not check that the branch exists or that the code is current after bank mergers. Confirm the IFSC with your bank, passbook or cheque leaf before transferring money.</p>');
    });
  }

  /* working days */
  if ($("wdOut")) {
    if (!$("wdStart").value || !$("wdEnd").value) {
      var now = new Date();
      var first = new Date(now.getFullYear(), now.getMonth(), 1);
      var last = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      function iso(d) {
        return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") +
          "-" + String(d.getDate()).padStart(2, "0");
      }
      if (!$("wdStart").value) $("wdStart").value = iso(first);
      if (!$("wdEnd").value) $("wdEnd").value = iso(last);
    }
    bind(["wdStart", "wdEnd", "wdSat", "wdSun", "wdHolidays"], function () {
      var out = $("wdOut");
      var r = workingDaysCalc(val("wdStart"), val("wdEnd"),
        $("wdSat").checked, $("wdSun").checked, val("wdHolidays"));
      if (r.error) return err(out, r.error);
      out.innerHTML = resultBox(
        "<p><strong>Working days: " + num(r.workingDays, 0) + "</strong></p>" +
        table([
          ["Period", esc(fmtDateUTC(r.start)) + " to " + esc(fmtDateUTC(r.end)) + ", both days included"],
          ["Total calendar days", num(r.totalDays, 0)],
          ["Weekend days excluded", num(r.weekendDays, 0)],
          ["Holidays excluded", num(r.holidayDays, 0) + " of " + num(r.holidaysEntered, 0) + " entered"]
        ]) +
        (r.badHolidays.length
          ? '<p class="form-error">These holiday lines were not valid YYYY-MM-DD dates and were ignored: ' +
            esc(r.badHolidays.join(", ")) + "</p>"
          : "") +
        '<p class="muted">Holidays that fall on an excluded weekend are not subtracted twice. Public holidays vary by state and employer, so enter the list that applies to you.</p>');
    });
  }

  /* time duration */
  if ($("tdOut")) {
    function localInputValue(d) {
      function p(n) { return String(n).padStart(2, "0"); }
      return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) +
        "T" + p(d.getHours()) + ":" + p(d.getMinutes());
    }
    if (!$("tdStart").value) {
      var t = new Date(); t.setHours(9, 0, 0, 0);
      $("tdStart").value = localInputValue(t);
    }
    if (!$("tdEnd").value) {
      var e = new Date(); e.setHours(17, 30, 0, 0);
      $("tdEnd").value = localInputValue(e);
    }
    if (!$("tdAddStart").value) $("tdAddStart").value = $("tdStart").value;
    bind(["tdMode", "tdStart", "tdEnd", "tdBreak", "tdAddStart", "tdAddDays",
      "tdAddHours", "tdAddMinutes", "tdAddDirection"], function () {
      var out = $("tdOut");
      var mode = val("tdMode");
      $("tdBetweenFields").hidden = mode !== "between";
      $("tdAddFields").hidden = mode !== "add";
      if (mode === "between") {
        var r = durationBetween(val("tdStart"), val("tdEnd"), nval("tdBreak"));
        if (r.error) return err(out, r.error);
        out.innerHTML = resultBox(
          "<p><strong>Duration: " + esc(durationText(r.net)) + "</strong>" +
          (r.breakMinutes ? " after a " + num(r.breakMinutes, 0) + " minute break" : "") + "</p>" +
          table([
            ["Gross duration", esc(durationText(r.gross))],
            ["Total hours", num(r.net.totalHours) + " hours"],
            ["Total minutes", num(r.net.totalMinutes, 0) + " minutes"],
            ["Total seconds", num(r.net.totalSeconds, 0) + " seconds"]
          ]) +
          '<p class="muted">Uses your device time zone. For overnight shifts, set the end date to the next day.</p>');
      } else {
        var a = addDuration(val("tdAddStart"), nval("tdAddDays"), nval("tdAddHours"),
          nval("tdAddMinutes"), val("tdAddDirection") === "subtract");
        if (a.error) return err(out, a.error);
        out.innerHTML = resultBox(
          "<p><strong>Result: " + esc(a.result.toLocaleString("en-IN", {
            weekday: "short", day: "numeric", month: "short", year: "numeric",
            hour: "numeric", minute: "2-digit"
          })) + "</strong></p>" +
          table([["Change applied", num(Math.abs(a.deltaMinutes), 0) + " minutes " +
            (a.deltaMinutes < 0 ? "earlier" : "later")]]) +
          '<p class="muted">Uses your device time zone.</p>');
      }
    });
  }
})();
