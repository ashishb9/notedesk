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
      if (parts[i].length > 1 && parts[i][0] === "0") return null; // leading zeros are ambiguous (octal in some tools)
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
    var text = String(field === null || field === undefined ? "" : field).trim();
    if (!text) return null;
    var values = {};
    var parts = text.split(",");
    for (var i = 0; i < parts.length; i++) {
      var part = parts[i].trim();
      if (!part) return null; // empty list item, as in 1,,2
      var step = 1, range = part;
      if (part.indexOf("/") !== -1) {
        var sp = part.split("/");
        if (sp.length !== 2 || !sp[0] || !/^\d+$/.test(sp[1])) return null;
        range = sp[0]; step = Number(sp[1]);
        if (step < 1) return null;
      }
      var lo, hi;
      if (range === "*") { lo = min; hi = max; }
      else if (/^\d+-\d+$/.test(range)) {
        var rp = range.split("-"); lo = Number(rp[0]); hi = Number(rp[1]);
      } else if (/^\d+$/.test(range)) {
        lo = Number(range);
        // N/step means N through the field maximum, so 5/15 in minutes is 5,20,35,50.
        hi = part.indexOf("/") !== -1 ? max : lo;
      } else return null;
      if (lo < min || lo > max || hi < min || hi > max || lo > hi) return null;
      for (var v = lo; v <= hi; v += step) values[v] = true;
    }
    var out = Object.keys(values).map(Number).sort(function (a, b) { return a - b; });
    return out.length ? out : null;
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
    dow.sort(function (a, b) { return a - b; });
    // A day field starting with * (including */1 and */2) counts as
    // unrestricted for the day-of-month/day-of-week OR rule, matching
    // Vixie cron. The step values still apply, combined with AND.
    return { minute: minute, hour: hour, dom: dom, month: month, dow: dow,
      domRestricted: f[2].charAt(0) !== "*", dowRestricted: f[4].charAt(0) !== "*" };
  }
  var CRON_MONTH_DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  var CRON_MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July",
    "August", "September", "October", "November", "December"];
  function cronWarnings(expr) {
    var c = parseCron(expr);
    if (!c) return [];
    var warnings = [];
    // With both day fields restricted cron uses OR, so an impossible date can
    // still run on the matching weekday. Only warn when the date must match.
    if (c.domRestricted && !c.dowRestricted) {
      var possible = c.month.some(function (m) {
        return c.dom.some(function (d) { return d <= CRON_MONTH_DAYS[m - 1]; });
      });
      if (!possible) {
        var monthText = c.month.map(function (m) { return CRON_MONTH_NAMES[m - 1]; }).join(", ");
        var maxDay = Math.max.apply(null, c.month.map(function (m) { return CRON_MONTH_DAYS[m - 1]; }));
        warnings.push("This can never run: day " + c.dom.join(", ") + " does not exist in " +
          monthText + " (at most " + maxDay + " days). Check the day of month and month fields.");
      }
    }
    return warnings;
  }
  function cronMatches(c, d) {
    if (c.minute.indexOf(d.getMinutes()) === -1) return false;
    if (c.hour.indexOf(d.getHours()) === -1) return false;
    if (c.month.indexOf(d.getMonth() + 1) === -1) return false;
    var domOk = c.dom.indexOf(d.getDate()) !== -1;
    var dowOk = c.dow.indexOf(d.getDay()) !== -1;
    if (c.domRestricted && c.dowRestricted) return domOk || dowOk;
    // Otherwise both must match. A plain * matches every day, while */2
    // still limits to its step days.
    return domOk && dowOk;
  }
  function cronNext(expr, count, from) {
    var c = parseCron(expr);
    if (!c) return null;
    var wanted = Math.max(0, Math.floor(Number(count) || 0));
    var out = [];
    var start = new Date((from || new Date()).getTime());
    start.setSeconds(0, 0);
    var earliest = start.getTime() + 60000;
    var firstDay = new Date(earliest);
    // Walk day by day (not minute by minute) so rare dates such as Feb 29 can
    // list 5 leap year occurrences. 40 years is far beyond any real schedule.
    for (var offset = 0; offset < 366 * 40 && out.length < wanted; offset++) {
      var day = new Date(firstDay.getFullYear(), firstDay.getMonth(), firstDay.getDate() + offset, 12, 0, 0, 0);
      if (c.month.indexOf(day.getMonth() + 1) === -1) continue;
      var domOk = c.dom.indexOf(day.getDate()) !== -1;
      var dowOk = c.dow.indexOf(day.getDay()) !== -1;
      var dayOk = c.domRestricted && c.dowRestricted ? (domOk || dowOk) : (domOk && dowOk);
      if (!dayOk) continue;
      for (var hi = 0; hi < c.hour.length && out.length < wanted; hi++) {
        for (var mi = 0; mi < c.minute.length && out.length < wanted; mi++) {
          var cand = new Date(day.getFullYear(), day.getMonth(), day.getDate(), c.hour[hi], c.minute[mi], 0, 0);
          // Skip local times that do not exist on a spring-forward day.
          if (cand.getHours() !== c.hour[hi] || cand.getMinutes() !== c.minute[mi]) continue;
          if (cand.getTime() >= earliest) out.push(cand);
        }
      }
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
    var stepOf = function (field) {
      var m = String(field).match(/^\*\/(\d+)$/);
      return m ? Number(m[1]) : null;
    };
    var domStep = stepOf(f[2]), dowStep = stepOf(f[4]), monthStep = stepOf(f[3]);
    var domText = c.domRestricted ? "on day " + list(c.dom) + " of the month"
      : domStep && domStep > 1 ? "on every " + domStep + " days of the month, starting on day 1"
      : "";
    var dowText = c.dowRestricted ? "on " + list(c.dow, days)
      : dowStep && dowStep > 1 ? "on every " + dowStep + " days of the week, starting on Sunday (" + list(c.dow, days) + ")"
      : "";
    var monthText = f[3] === "*" || monthStep === 1 ? ""
      : monthStep && monthStep > 1 ? "in every " + monthStep + " months, starting in January (" + list(c.month, months) + ")"
      : "in " + list(c.month, months);
    if (c.domRestricted && c.dowRestricted) {
      return time + ", when either the day of month (" + list(c.dom) +
        ") or the weekday (" + list(c.dow, days) + ") matches" +
        (monthText ? ", " + monthText : "");
    }
    var parts = [time];
    if (domText) parts.push(domText);
    if (monthText) parts.push(monthText);
    if (dowText) parts.push(dowText);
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

  function parseWholeNumber(value, min, max, label) {
    var text = String(value === null || value === undefined ? "" : value).trim();
    var name = label || "Value";
    if (!/^\d+$/.test(text)) {
      return { error: name + " must be a whole number between " + min + " and " + max + "." };
    }
    var n = Number(text);
    if (n < min || n > max) {
      return { error: name + " must be a whole number between " + min + " and " + max + "." };
    }
    return { value: n };
  }
  function raidCalc(level, disks, sizeGB) {
    level = String(level);
    var diskCheck = parseWholeNumber(disks, 1, 1000, "Disk count");
    if (diskCheck.error) return { error: diskCheck.error };
    disks = diskCheck.value; sizeGB = Number(sizeGB);
    if (!isFinite(sizeGB) || sizeGB <= 0) return { error: "Enter a disk size above zero." };
    var usableDisks, tolerance, note;
    if (level === "0") { usableDisks = disks; tolerance = 0;
      note = disks === 1
        ? "Warning: a single disk is not really RAID 0. There is no striping benefit and no redundancy, so one failure loses everything."
        : "Striped, no redundancy. One disk failure loses the array."; }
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
      faultTolerance: tolerance, note: note,
      warning: level === "0" && disks === 1 ? note : null
    };
  }

  function transferCalc(size, sizeUnit, speed, speedUnit) {
    var sizeBits = { KB: 8e3, MB: 8e6, GB: 8e9, TB: 8e12, KiB: 8192, MiB: 8388608,
      GiB: 8589934592, TiB: 8796093022208 };
    var speedBits = { Kbps: 1e3, Mbps: 1e6, Gbps: 1e9, "KB/s": 8e3, "MB/s": 8e6, "GB/s": 8e9,
      "KiB/s": 8192, "MiB/s": 8388608, "GiB/s": 8589934592 };
    size = Number(size); speed = Number(speed);
    // Reject Infinity and absurd magnitudes instead of printing nonsense
    // times. The caps are far beyond any real file or link.
    if (!isFinite(size) || !isFinite(speed) || size <= 0 || speed <= 0 ||
        size > 1e15 || speed > 1e15 || !sizeBits[sizeUnit] || !speedBits[speedUnit]) return null;
    var seconds = (size * sizeBits[sizeUnit]) / (speed * speedBits[speedUnit]);
    if (!isFinite(seconds) || seconds > 1e15) return null;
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


  /* ---------- Password and passphrase generation ---------- */
  var PASSWORD_SETS = {
    lower: "abcdefghijklmnopqrstuvwxyz",
    upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
    digits: "0123456789",
    symbols: "!@#$%^&*()-_=+[]{}<>?"
  };
  var PASSWORD_AMBIGUOUS = "0O1lI";
  var PASSWORD_SHELL_UNFRIENDLY = "`$\\\"'!;&|<>()[]{}*?~#%^";
  var PASSPHRASE_WORDS = [
      "apple", "river", "stone", "cloud", "tiger", "ocean", "lemon", "garden",
      "window", "bridge", "silver", "forest", "market", "pencil", "rocket", "velvet",
      "harbor", "meadow", "thunder", "crystal", "breeze", "canyon", "desert", "ember",
      "falcon", "glacier", "harvest", "island", "jungle", "kettle", "lagoon", "magnet",
      "nectar", "orchard", "pebble", "quartz", "rainbow", "saddle", "timber", "umbrella",
      "valley", "walnut", "yellow", "zephyr", "anchor", "beacon", "cactus", "dolphin",
      "eagle", "feather", "granite", "horizon", "ivory", "jacket", "koala", "lantern",
      "marble", "needle", "olive", "palace", "quiver", "ribbon", "sapphire", "temple",
      "unicorn", "violet", "waterfall", "xenon", "yogurt", "zinnia", "almond", "bamboo",
      "cedar", "dagger", "eclipse", "fabric", "garnet", "hammock", "indigo", "jasmine",
      "kelp", "lighthouse", "mango", "nutmeg", "opal", "papaya", "quince", "raven",
      "sunflower", "topaz", "urban", "vanilla", "willow", "yarn", "zenith", "apricot",
      "birch", "comet", "dune", "elm", "flint", "grape", "hazel", "iris",
      "juniper", "kiwi", "lilac", "maple", "pearl", "quill", "rosewood", "sorrel",
      "tulip", "ursula", "vine", "wisteria", "yarrow", "zelda", "amber", "basalt",
      "cobalt", "dahlia", "emerald", "fjord", "heather", "ironwood", "jasper", "kraken",
      "linden", "onyx", "poppy", "rowan", "sage", "thistle", "umber", "verbena",
      "wren", "yew", "zinc", "alder", "briar", "clover", "damson", "elder",
      "fig", "grove", "holly", "jonquil", "kudzu", "laurel", "mint", "nettle",
      "oak", "pine", "reed", "sedge", "tansy", "upland", "vetch", "woodbine",
      "acorn", "basil", "chestnut", "fennel", "ginger", "hemlock", "jojoba", "kale",
      "lavender", "marjoram", "oregano", "parsley", "quassia", "rosemary", "tarragon", "ursinia",
      "wormwood", "atlas", "boreal", "cirrus", "delta", "equinox", "flora", "gale",
      "halo", "ion", "jetstream", "karma", "lumen", "monsoon", "nebula", "orbit",
      "pulsar", "quasar", "solstice", "tempest", "umbra", "vortex", "whirlwind", "xylem",
      "yield", "aurora", "cascade", "drift", "frost", "glade", "hail", "inlet",
      "jetty", "knoll", "ledge", "mist", "narrows", "oasis", "plateau", "quarry",
      "reef", "shoal", "tide", "undertow", "vale", "wake", "yard", "zeal"
  ];
  function randomUint32() {
    var buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return buf[0];
  }
  function randomIntBelow(n, nextUint32) {
    // Rejection sampling: redraw values in the incomplete final block so
    // every result from 0 to n-1 is equally likely. Plain modulo would bias
    // small results when 2^32 is not a multiple of n.
    n = Math.floor(Number(n));
    if (!isFinite(n) || n < 1 || n > 4294967296) throw new Error("randomIntBelow needs a whole number from 1 to 4294967296.");
    if (n === 1) return 0;
    var limit = Math.floor(4294967296 / n) * n;
    var draw = typeof nextUint32 === "function" ? nextUint32 : randomUint32;
    var value;
    do { value = draw() >>> 0; } while (value >= limit);
    return value % n;
  }
  function clampWhole(value, min, max, fallback) {
    var n = Number(value);
    if (!isFinite(n)) n = fallback;
    n = Math.round(n);
    return Math.min(max, Math.max(min, n));
  }
  function buildPasswordPool(options) {
    var opts = options || {};
    var exclude = {};
    String(opts.exclude || "").split("").forEach(function (c) { exclude[c] = true; });
    var sets = [];
    ["lower", "upper", "digits", "symbols"].forEach(function (name) {
      if (!opts[name]) return;
      var chars = PASSWORD_SETS[name].split("").filter(function (c) { return !exclude[c]; }).join("");
      sets.push({ name: name, chars: chars });
    });
    var customRaw = String(opts.custom || "");
    if (customRaw) {
      var seenCustom = {}, custom = "";
      customRaw.split("").forEach(function (c) {
        if (!exclude[c] && !seenCustom[c]) { seenCustom[c] = true; custom += c; }
      });
      sets.push({ name: "custom", chars: custom });
    }
    var selected = sets.filter(function (set) {
      return set.name === "custom" ? customRaw.length > 0 : !!opts[set.name];
    });
    var emptySet = selected.filter(function (set) { return !set.chars; })[0];
    var seen = {}, pool = "";
    sets.forEach(function (set) {
      set.chars.split("").forEach(function (c) {
        if (!seen[c]) { seen[c] = true; pool += c; }
      });
    });
    return { pool: pool, sets: sets, emptySet: emptySet ? emptySet.name : null };
  }
  function strengthLabel(bits) {
    if (bits < 40) return "weak";
    if (bits < 60) return "fair";
    if (bits < 80) return "strong";
    if (bits < 100) return "very strong";
    return "excellent";
  }
  function crackTimeEstimate(bits) {
    // Assumption stated to the user: an offline attacker who has the hash and
    // can try 10 billion guesses per second, needing half the space on average.
    var guessesPerSecond = 10000000000;
    var log10Seconds = (bits - 1) * Math.log10(2) - Math.log10(guessesPerSecond);
    var seconds = Math.pow(10, log10Seconds);
    var label;
    if (seconds < 1) label = "under a second";
    else if (seconds < 3600) label = "about " + Math.max(1, Math.round(seconds / 60)) + " minutes";
    else if (seconds < 86400 * 2) label = "about " + Math.round(seconds / 3600) + " hours";
    else if (seconds < 86400 * 730) label = "about " + Math.round(seconds / 86400) + " days";
    else {
      var yearsLog10 = log10Seconds - Math.log10(86400 * 365.25);
      if (yearsLog10 < 6) label = "about " + Math.round(Math.pow(10, yearsLog10)).toLocaleString("en-IN") + " years";
      else if (yearsLog10 < 10) label = "about " + Math.pow(10, yearsLog10 - 6).toFixed(1) + " million years";
      else if (yearsLog10 < 13) label = "about " + Math.pow(10, yearsLog10 - 9).toFixed(1) + " billion years";
      else label = "far longer than the age of the universe";
    }
    return { seconds: seconds, label: label, guessesPerSecond: guessesPerSecond,
      assumption: "assuming an offline attacker with the password hash trying 10 billion guesses per second, and needing half the search space on average" };
  }
  function shuffleChars(chars, nextUint32) {
    for (var i = chars.length - 1; i > 0; i--) {
      var j = randomIntBelow(i + 1, nextUint32);
      var t = chars[i]; chars[i] = chars[j]; chars[j] = t;
    }
    return chars;
  }
  function generatePassword(options, nextUint32) {
    var opts = options || {};
    if (opts.length !== undefined && String(opts.length).trim() !== "" &&
        !/^-?\d+$/.test(String(opts.length).trim())) {
      return { error: "Length must be a whole number between 4 and 128." };
    }
    var length = clampWhole(opts.length, 4, 128, 16);
    var built = buildPasswordPool(opts);
    if (!built.sets.length) {
      return { error: "Pick at least one character set, or add some custom characters." };
    }
    if (built.emptySet) {
      var names = { lower: "lowercase", upper: "uppercase", digits: "numbers",
        symbols: "symbols", custom: "custom characters" };
      return { error: "Your excluded characters remove every " + names[built.emptySet] +
        " character. Remove some exclusions or untick that set." };
    }
    if (!built.pool) return { error: "Pick at least one character set, or add some custom characters." };
    var requireEach = opts.requireEach !== false;
    if (requireEach && length < built.sets.length) {
      return { error: "Length " + length + " is too short to include one of each selected type. Use at least " +
        built.sets.length + " characters, or turn off the guarantee." };
    }
    var chars = [];
    if (requireEach) {
      built.sets.forEach(function (set) {
        chars.push(set.chars[randomIntBelow(set.chars.length, nextUint32)]);
      });
    }
    while (chars.length < length) {
      chars.push(built.pool[randomIntBelow(built.pool.length, nextUint32)]);
    }
    shuffleChars(chars, nextUint32);
    // Conservative entropy estimate. Exclusions are already reflected in
    // the pool and set sizes. When one of each type is guaranteed, those
    // picks come from their smaller sets, so count them at their set size
    // and only the remaining positions at the full pool size. This ignores
    // the extra uncertainty from shuffling positions, so it does not
    // overstate strength.
    var rawBits;
    if (requireEach) {
      rawBits = built.sets.reduce(function (sum, set) {
        return sum + Math.log(set.chars.length) / Math.log(2);
      }, 0) + (length - built.sets.length) * (Math.log(built.pool.length) / Math.log(2));
    } else {
      rawBits = length * (Math.log(built.pool.length) / Math.log(2));
    }
    var bits = Math.round(rawBits * 10) / 10;
    return { password: chars.join(""), length: length, pool: built.pool,
      poolSize: built.pool.length, entropyBits: bits, strength: strengthLabel(bits),
      crackTime: crackTimeEstimate(bits) };
  }
  function generatePasswords(options, count, nextUint32) {
    var n = clampWhole(count, 1, 50, 1);
    var out = [];
    for (var i = 0; i < n; i++) {
      var r = generatePassword(options, nextUint32);
      if (r.error) return r;
      out.push(r);
    }
    return { passwords: out, count: n };
  }
  function generatePassphrase(options, nextUint32) {
    var opts = options || {};
    var wordCount = clampWhole(opts.wordCount, 3, 12, 5);
    var separator = opts.separator === undefined ? "-" : String(opts.separator);
    var words = [];
    for (var i = 0; i < wordCount; i++) {
      var w = PASSPHRASE_WORDS[randomIntBelow(PASSPHRASE_WORDS.length, nextUint32)];
      if (opts.capitalize) w = w.charAt(0).toUpperCase() + w.slice(1);
      words.push(w);
    }
    var phrase = words.join(separator);
    var bits = wordCount * (Math.log(PASSPHRASE_WORDS.length) / Math.log(2));
    if (opts.addNumber) {
      var num = randomIntBelow(100, nextUint32);
      phrase += (separator || "") + String(num).padStart(2, "0");
      bits += Math.log(100) / Math.log(2);
    }
    bits = Math.round(bits * 10) / 10;
    return { password: phrase, words: words, wordCount: wordCount,
      poolSize: PASSPHRASE_WORDS.length, entropyBits: bits,
      strength: strengthLabel(bits), crackTime: crackTimeEstimate(bits) };
  }
  function generatePassphrases(options, count, nextUint32) {
    var n = clampWhole(count, 1, 50, 1);
    var out = [];
    for (var i = 0; i < n; i++) out.push(generatePassphrase(options, nextUint32));
    return { passwords: out, count: n };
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
    if (!clean) throw new Error("Nothing to decode. Paste a Base64 value first.");
    var hasStandard = /[+/]/.test(clean), hasUrlSafe = /[-_]/.test(clean);
    if (hasStandard && hasUrlSafe) {
      throw new Error("That mixes standard Base64 (+ and /) with Base64url (- and _). Use one alphabet.");
    }
    // Accept standard Base64 and Base64url. Padding is optional and is
    // added back here, but a length of 1 mod 4 can never be valid.
    if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(clean) || clean.replace(/=+$/, "").length % 4 === 1 ||
        (clean.indexOf("=") !== -1 && clean.length % 4 !== 0)) {
      throw new Error("That is not valid Base64 or Base64url. Check for stray characters. Padding is optional here, so missing equals signs are not the problem.");
    }
    clean = clean.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
    while (clean.length % 4 !== 0) clean += "=";
    var binary;
    try { binary = atob(clean); }
    catch (e) { throw new Error("That is not valid Base64 or Base64url. Check for stray characters."); }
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
    // Heuristic: absolute values of at least 1e10 (11 or more digits) are
    // read as milliseconds, smaller values as seconds. That covers
    // millisecond timestamps from April 1970 onward and before September
    // 1969, plus current 13 digit millisecond values, while current
    // 10 digit second values stay seconds. Values near the epoch are
    // genuinely ambiguous (for example -86400000 could be a day before
    // 1970 in milliseconds or a 1967 date in seconds), so the unit picker
    // is the way to be exact there.
    return Math.abs(Number(value)) >= 1e10 ? "milliseconds" : "seconds";
  }
  function epochToParts(value, unit) {
    var n = Number(value);
    if (!isFinite(n)) return null;
    var used = unit === "seconds" || unit === "milliseconds" ? unit : detectEpochUnit(n);
    var rawMs = used === "milliseconds" ? n : n * 1000;
    var ms = Math.round(rawMs);
    var d = new Date(ms);
    if (isNaN(d.getTime())) return null;
    var hasFraction = Math.floor(Math.abs(n)) !== Math.abs(n);
    var note = "";
    var autoDetected = unit !== "seconds" && unit !== "milliseconds";
    if (autoDetected && n < 0) {
      note = "Auto-detected as " + used + " from its size (absolute values of at least 10000000000 are read as milliseconds, smaller values as seconds). For dates near 1970 that guess can be wrong, so pick the unit yourself if the date looks off.";
    }
    if (hasFraction && used === "seconds") {
      note = (note ? note + " " : "") + "The fractional part was kept and converted to milliseconds.";
    } else if (hasFraction && used === "milliseconds") {
      note = (note ? note + " " : "") + "Dates here hold whole milliseconds, so the fraction of a millisecond was rounded to the nearest millisecond.";
    }
    return {
      unit: used, milliseconds: ms, seconds: ms / 1000,
      hasFraction: hasFraction, note: note,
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
    var leftText = Array.isArray(a) ? null : String(a === null || a === undefined ? "" : a);
    var rightText = Array.isArray(b) ? null : String(b === null || b === undefined ? "" : b);
    var leftTrailing = leftText === null ? null : /\n$/.test(leftText.replace(/\r\n/g, "\n"));
    var rightTrailing = rightText === null ? null : /\n$/.test(rightText.replace(/\r\n/g, "\n"));
    var trailingDiffers = leftTrailing !== null && rightTrailing !== null && leftTrailing !== rightTrailing;
    // Only count a trailing newline difference on its own when the lines
    // are otherwise identical. Empty text versus a single newline is
    // already one added empty line, so counting the terminator too would
    // double count it.
    var trailingCounted = trailingDiffers && added === 0 && removed === 0;
    if (trailingCounted) {
      ops.push({ type: rightTrailing ? "add" : "remove", trailingNewline: true,
        text: rightTrailing
          ? "(trailing newline added at the end of the changed text)"
          : "(trailing newline removed from the end of the changed text)" });
      if (rightTrailing) added++; else removed++;
    }
    return { ops: ops, added: added, removed: removed, unchanged: unchanged,
      trailingNewline: { left: leftTrailing, right: rightTrailing, differs: trailingDiffers,
        counted: trailingCounted } };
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
  function isPlainObject(v) {
    return v !== null && typeof v === "object" && !Array.isArray(v);
  }
  function decodeJwt(token) {
    var parts = String(token).trim().split(".");
    if (parts.length !== 3) return { error: "A JWT has three parts separated by dots. This has " + parts.length + "." };
    var header, payload;
    try {
      header = JSON.parse(b64UrlDecodeText(parts[0]));
      payload = JSON.parse(b64UrlDecodeText(parts[1]));
    } catch (e) {
      return { error: "Could not decode this token. The header or payload is not valid base64url JSON." };
    }
    if (!isPlainObject(header)) {
      return { error: "The JWT header decoded to " + (header === null ? "null" : Array.isArray(header) ? "an array" : "a " + typeof header) +
        ", not a JSON object. A valid JWT header must be an object like {\"alg\":\"HS256\"}." };
    }
    if (!isPlainObject(payload)) {
      return { error: "The JWT payload decoded to " + (payload === null ? "null" : Array.isArray(payload) ? "an array" : "a " + typeof payload) +
        ", not a JSON object. A valid JWT payload (claims) must be an object." };
    }
    return { header: header, payload: payload, signaturePresent: parts[2].length > 0 };
  }
  function jwtTimeClaim(value) {
    // Returns {seconds, date, note} or {error} for exp/iat/nbf style claims.
    if (value === undefined) return null;
    var note = "";
    var seconds;
    if (typeof value === "number") seconds = value;
    else if (typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value.trim())) {
      seconds = Number(value);
      note = "This claim is a string, but the JWT standard expects a number (seconds since the epoch). It was read as a number here. The issuer should fix this.";
    } else {
      return { error: "This claim is " + (value === null ? "null" : "a " + typeof value) +
        ", not a number of seconds since the epoch, so it cannot be read as a date." };
    }
    if (!isFinite(seconds)) return { error: "This claim is not a finite number, so it cannot be read as a date." };
    if (Math.abs(seconds) > 8640000000000) {
      return { error: "This value (" + seconds + ") is far outside the range of real dates. " +
        "It may be in milliseconds or nanoseconds instead of seconds, or simply wrong. No date is shown because it would be meaningless." };
    }
    var date = new Date(seconds * 1000);
    if (isNaN(date.getTime())) {
      return { error: "This value (" + seconds + ") is outside the range of dates that can be shown." };
    }
    var year = date.getUTCFullYear();
    var text = year > 9999 || year < 0
      ? "Year " + year + " (far outside normal token lifetimes, check the units)"
      : date.toUTCString();
    if (seconds > 4102444800 && !note) {
      note = "That is after the year 2100, which is unusual for a token. Check whether the issuer used milliseconds instead of seconds.";
    }
    return { seconds: seconds, date: date, text: text, note: note };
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
  function pemBlocks(pem) {
    return String(pem || "").match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g) || [];
  }
  function parseCertificates(pem) {
    var blocks = pemBlocks(pem);
    if (!blocks.length) {
      return [{ error: "No PEM certificate block found. Paste the text including the BEGIN CERTIFICATE and END CERTIFICATE lines." }];
    }
    return blocks.map(function (block, i) {
      var r = parseCertificate(block);
      r.index = i;
      return r;
    });
  }
  function formatIpv6(bytes) {
    var groups = [];
    for (var i = 0; i < 16; i += 2) groups.push(bytes[i] * 256 + bytes[i + 1]);
    // Compress the longest run of two or more zero groups as ::
    var bestStart = -1, bestLen = 0, runStart = -1, runLen = 0;
    for (var g = 0; g < 8; g++) {
      if (groups[g] === 0) {
        if (runStart === -1) { runStart = g; runLen = 1; } else runLen++;
        if (runLen > bestLen) { bestStart = runStart; bestLen = runLen; }
      } else { runStart = -1; runLen = 0; }
    }
    var hex = groups.map(function (v) { return v.toString(16); });
    if (bestLen < 2) return hex.join(":");
    var left = hex.slice(0, bestStart).join(":");
    var right = hex.slice(bestStart + bestLen).join(":");
    return left + "::" + right;
  }
  function certExpiryLabel(notAfter, now) {
    var diffMs = new Date(notAfter).getTime() - new Date(now).getTime();
    var dayMs = 86400000;
    if (diffMs >= 0) {
      var days = Math.floor(diffMs / dayMs);
      if (days === 0) {
        var hours = Math.floor(diffMs / 3600000);
        return hours <= 0 ? "expires in under an hour"
          : "expires in " + hours + (hours === 1 ? " hour" : " hours") + ", less than 1 day remaining";
      }
      return days + (days === 1 ? " day" : " days") + " remaining";
    }
    var agoDays = Math.floor(-diffMs / dayMs);
    if (agoDays === 0) {
      var agoHours = Math.floor(-diffMs / 3600000);
      return agoHours <= 0 ? "expired under an hour ago"
        : "expired " + agoHours + (agoHours === 1 ? " hour" : " hours") + " ago, less than 1 day ago";
    }
    return "expired " + agoDays + (agoDays === 1 ? " day" : " days") + " ago";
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
              else if (b.length === 16) sans.push(formatIpv6(b));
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
    var validFlags = "dgimsuvy";
    var cleanFlags = "", invalid = [], duplicates = [];
    String(flags || "").split("").forEach(function (f) {
      if (validFlags.indexOf(f) === -1) { if (invalid.indexOf(f) === -1) invalid.push(f); }
      else if (cleanFlags.indexOf(f) !== -1) { if (duplicates.indexOf(f) === -1) duplicates.push(f); }
      else cleanFlags += f;
    });
    if (invalid.length) {
      return { error: "Invalid flag" + (invalid.length === 1 ? "" : "s") + ": " + invalid.join(", ") +
        ". Valid flags are d, g, i, m, s, u, v and y. Nothing was tested, so no flag is silently dropped." };
    }
    if (duplicates.length) {
      return { error: "Duplicate flag" + (duplicates.length === 1 ? "" : "s") + ": " + duplicates.join(", ") +
        ". Each flag may appear once." };
    }
    var re;
    try { re = new RegExp(pattern, cleanFlags); }
    catch (e) { return { error: "Invalid pattern or flag combination: " + e.message }; }
    var matches = [], m, guard = 0;
    if (cleanFlags.indexOf("g") === -1) {
      m = re.exec(text);
      if (m) matches.push({ match: m[0], index: m.index, groups: m.slice(1),
        namedGroups: m.groups ? Object.assign({}, m.groups) : null });
    } else {
      while ((m = re.exec(text)) !== null && guard < 1000) {
        matches.push({ match: m[0], index: m.index, groups: m.slice(1),
          namedGroups: m.groups ? Object.assign({}, m.groups) : null });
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
    var terms = rec.split(/\s+/).slice(1);
    var allMech = null, redirect = null, unknown = [], malformed = [], dnsLookups = 0;
    // Mechanisms that cause a DNS lookup and count toward the SPF limit
    // of 10. Nested include and redirect targets add their own lookups,
    // which this single record check cannot see.
    var lookupMechs = { include: 1, a: 1, mx: 1, ptr: 1, exists: 1 };
    var knownMechs = { all: 1, ip4: 1, ip6: 1, a: 1, mx: 1, ptr: 1, exists: 1, include: 1 };
    terms.forEach(function (term) {
      var mod = term.match(/^([a-z][a-z0-9_-]*)=(.*)$/i);
      if (mod && !/^[+\-~?]/.test(term)) {
        var modName = mod[1].toLowerCase();
        if (modName === "redirect") { redirect = mod[2]; dnsLookups++; }
        else if (modName === "exp") { /* explanation modifier, not a mechanism */ }
        // Unknown modifiers are ignored by receivers under RFC 7208, so
        // they are not flagged as unknown mechanisms.
        return;
      }
      var m = term.match(/^([+\-~?]?)([a-z][a-z0-9]*)(.*)$/i);
      if (!m || !knownMechs[m[2].toLowerCase()]) { unknown.push(term); return; }
      var name = m[2].toLowerCase(), rest = m[3] || "";
      if (lookupMechs[name]) dnsLookups++;
      if (name === "all") {
        if (rest) malformed.push(term); else allMech = m[1] || "";
      } else if ((name === "include" || name === "exists") && !/^:.+/.test(rest)) {
        malformed.push(term);
      } else if ((name === "ip4" || name === "ip6") && !/^:.+/.test(rest)) {
        malformed.push(term);
      } else if ((name === "a" || name === "mx" || name === "ptr") && rest && !/^[:/].+/.test(rest)) {
        malformed.push(term);
      }
    });
    var problems = [];
    if (unknown.length) {
      problems.push("unknown mechanism" + (unknown.length === 1 ? "" : "s") + " " +
        unknown.join(", ") + ". Receivers may treat the whole record as a permanent error (permerror). " +
        "Known mechanisms are all, ip4, ip6, a, mx, ptr, exists and include, plus the redirect and exp modifiers");
    }
    if (malformed.length) {
      problems.push("malformed term" + (malformed.length === 1 ? "" : "s") + " " + malformed.join(", ") +
        ", which receivers may treat as a permanent error (permerror)");
    }
    if (dnsLookups > 10) {
      problems.push(dnsLookups + " DNS lookups in this record alone, over the SPF limit of 10. " +
        "Receivers return permerror and SPF fails. Nested include and redirect records add more lookups on top of this count, so flatten or remove mechanisms");
    }
    var problemText = problems.length ? " Problem: " + problems.join("; ") + "." : "";
    var lookupNote = !problems.length && dnsLookups > 0
      ? " This record alone uses " + dnsLookups + " of the 10 allowed DNS lookups, and nested include or redirect records add more."
      : "";
    if (allMech === "" || allMech === "+") {
      return { status: "warn", detail: "SPF " + (allMech === "" ? "ends with a bare all, which means the same as +all" : "ends with +all") +
        ". That lets any server in the world send as this domain and defeats the purpose. Use -all or ~all." + problemText, record: rec, dnsLookups: dnsLookups };
    }
    if (problems.length) {
      var base = allMech === "-" ? "SPF ends with -all, which would be good on its own, but it cannot be relied on here."
        : allMech === "~" ? "SPF ends with ~all (soft fail), but it cannot be relied on here."
        : redirect ? "SPF delegates to redirect=" + redirect + ", but it cannot be relied on here."
        : "SPF is present, but it cannot be relied on here.";
      return { status: "warn", detail: base + problemText, record: rec, dnsLookups: dnsLookups };
    }
    if (allMech === "-") return { status: "pass", detail: "SPF present and ends with -all, so unlisted servers fail. Good." + lookupNote, record: rec, dnsLookups: dnsLookups };
    if (allMech === "~") return { status: "pass", detail: "SPF present and ends with ~all (soft fail). Acceptable, -all is stricter once you are sure the list is complete." + lookupNote, record: rec, dnsLookups: dnsLookups };
    if (allMech === "?") return { status: "warn", detail: "SPF ends with ?all (neutral), so receivers get no useful instruction for unlisted servers. Use -all or ~all.", record: rec, dnsLookups: dnsLookups };
    if (redirect) {
      return { status: "pass", detail: "SPF uses redirect=" + redirect + ", which delegates the whole policy to that domain. That is valid, as long as " + redirect + " publishes a good SPF record." + lookupNote, record: rec, dnsLookups: dnsLookups };
    }
    return { status: "warn", detail: "SPF present but has no all mechanism and no redirect, so receivers may treat unlisted servers as neutral.", record: rec, dnsLookups: dnsLookups };
  }
  function parseTagRecord(rec) {
    var tags = {};
    String(rec).split(";").forEach(function (part) {
      var eq = part.indexOf("=");
      if (eq === -1) return;
      var name = part.slice(0, eq).trim().toLowerCase();
      if (name && tags[name] === undefined) tags[name] = part.slice(eq + 1).trim();
    });
    return tags;
  }
  function assessDmarc(records) {
    var dm = (records || []).filter(function (r) { return /^v=DMARC1(\s|;|$)/i.test(r.trim()); });
    if (!dm.length) return { status: "missing", detail: "No DMARC record found at _dmarc. Receivers get no instruction for mail that fails SPF or DKIM, and you get no reports." };
    if (dm.length > 1) {
      return { status: "warn", detail: "More than one DMARC record found at _dmarc. That is invalid, and receivers may ignore DMARC entirely. Keep exactly one record.", record: dm.join("  |  ") };
    }
    var rec = dm[0].trim();
    var tags = parseTagRecord(rec);
    if (!tags.p) return { status: "warn", detail: "DMARC record found but no p= policy tag, so it is not valid.", record: rec };
    var p = tags.p.toLowerCase();
    var pct = null, pctInvalid = false;
    if (tags.pct !== undefined) {
      if (/^\d+$/.test(tags.pct) && Number(tags.pct) <= 100) pct = Number(tags.pct);
      else pctInvalid = true;
    }
    if (pctInvalid) {
      return { status: "warn", detail: "DMARC pct=" + tags.pct + " is not valid. pct must be a whole number from 0 to 100, so receivers may ignore this record or treat it as pct=100. Fix pct before relying on p=" + p + ".", record: rec };
    }
    if (p === "reject" || p === "quarantine") {
      if (pct === 0) {
        return { status: "warn", detail: "DMARC policy is p=" + p + " but pct=0, so the policy applies to 0 percent of failing mail. In effect nothing is " +
          (p === "reject" ? "refused" : "quarantined") + " yet, so this is not a strong setting. Raise pct toward 100 as confidence grows.", record: rec };
      }
      if (pct !== null && pct < 100) {
        return { status: "warn", detail: "DMARC policy is p=" + p + " but only for pct=" + pct + ", so it applies to " + pct +
          " percent of failing mail and the rest is treated as if the policy were weaker. That is fine while ramping up, but it is not full protection until pct=100.", record: rec };
      }
      if (p === "reject") return { status: "pass", detail: "DMARC policy is p=reject" + (pct === 100 ? " with pct=100" : "") + ". Failing mail is refused. This is the strongest setting.", record: rec };
      return { status: "pass", detail: "DMARC policy is p=quarantine" + (pct === 100 ? " with pct=100" : "") + ". Failing mail goes to spam. Moving to p=reject is the next step.", record: rec };
    }
    if (p === "none") return { status: "warn", detail: "DMARC policy is p=none, monitor only. Reports arrive but failing mail is still delivered. Plan a move to quarantine, then reject.", record: rec };
    return { status: "warn", detail: "DMARC policy p=" + tags.p + " is not a valid value. The only valid policies are p=none, p=quarantine and p=reject, so receivers may ignore this record.", record: rec };
  }
  function assessDkim(records) {
    var dk = (records || []).filter(function (r) { return /(^|;)\s*(v=DKIM1|p=)/i.test(r); });
    if (!dk.length) return { status: "missing", detail: "No DKIM record found for that selector. Either the selector is wrong or DKIM is not set up." };
    var rec = dk.join("").trim();
    var tags = parseTagRecord(rec);
    if (tags.p === undefined) return { status: "warn", detail: "DKIM record found but no p= public key tag could be read.", record: rec };
    var key = String(tags.p).replace(/\s+/g, "");
    if (key === "") return { status: "warn", detail: "DKIM record found but the public key p= is empty, which means the key is revoked. Mail signed with it will fail.", record: rec };
    var flags = String(tags.t || "").toLowerCase().split(":").map(function (f) { return f.trim(); });
    var testing = flags.indexOf("y") !== -1;
    var keyValid = /^[A-Za-z0-9+/]+={0,2}$/.test(key) &&
      key.replace(/=+$/, "").length % 4 !== 1 &&
      (key.indexOf("=") === -1 || key.length % 4 === 0);
    if (!keyValid) {
      return { status: "warn", detail: "DKIM record found but the public key p= is not valid Base64, so receivers cannot use it and signed mail will fail verification. Republish the exact key from your mail provider, with no extra characters." +
        (testing ? " It is also in testing mode (t=y)." : ""), record: rec };
    }
    if (testing) {
      return { status: "warn", detail: "DKIM public key published, but t=y means this selector is in testing mode. Receivers may not treat failures as real failures, so do not rely on it for DMARC until t=y is removed.", record: rec };
    }
    return { status: "pass", detail: "DKIM public key published for this selector, so signed mail can be verified.", record: rec };
  }

  /* ---------- DNS names and answers ---------- */
  function validateDnsName(input) {
    var name = String(input === null || input === undefined ? "" : input).trim()
      .replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
    var hadTrailingDot = /\.$/.test(name);
    if (hadTrailingDot) name = name.slice(0, -1);
    if (!name) return { error: "Enter a domain like example.com, without https or paths." };
    var portMatch = name.match(/:([^:]*)$/);
    if (name.indexOf(":") !== -1) {
      return { error: "Remove the port" + (portMatch && portMatch[1] ? " (:" + portMatch[1] + ")" : "") +
        " and enter just the domain, like example.com. DNS and certificate checks use the domain name only, not a host and port." };
    }
    if (/[^\x00-\x7F]/.test(name)) {
      var puny = "";
      try { puny = new URL("http://" + name).hostname; } catch (e) { puny = ""; }
      return { error: "That domain contains international characters. DNS records use the punycode form starting with xn--" +
        (puny && puny !== name ? ", which for this name is " + puny : "") +
        ". Enter the punycode form instead." };
    }
    if (name.length > 253) return { error: "That name is too long to be a DNS name." };
    var labels = name.split(".");
    if (labels.length < 2) return { error: "Enter a full domain like example.com." };
    for (var i = 0; i < labels.length; i++) {
      var label = labels[i];
      if (!label) return { error: "That name has an empty part (two dots in a row, or a leading dot). Check it and try again." };
      if (label.length > 63) return { error: "One part of that name is longer than 63 characters, which DNS does not allow." };
      if (!/^[a-z0-9_-]+$/i.test(label)) return { error: "DNS names may only use letters, numbers, hyphens and underscores. Check for stray characters." };
      if (/^-|-$/.test(label)) return { error: "A part of that name starts or ends with a hyphen, which DNS does not allow." };
    }
    if (!/^[a-z]{2,}$/i.test(labels[labels.length - 1]) && !/^xn--/i.test(labels[labels.length - 1])) {
      return { error: "Enter a domain ending in a suffix like .com, .in or .org." };
    }
    return { name: name, hadTrailingDot: hadTrailingDot };
  }
  function stripTxtQuotes(data) {
    var text = String(data === null || data === undefined ? "" : data).trim();
    if (text.indexOf('"') === -1) return text;
    var parts = [], re = /"((?:[^"\\]|\\.)*)"/g, m;
    while ((m = re.exec(text)) !== null) parts.push(m[1].replace(/\\"/g, '"').replace(/\\\\/g, "\\"));
    return parts.length ? parts.join("") : text.replace(/^"|"$/g, "");
  }
  function dnsResponseMessage(data, type, name) {
    var status = data && typeof data.Status === "number" ? data.Status : null;
    if (status === 3) {
      return { kind: "nxdomain", message: name + " does not exist (NXDOMAIN). Check the spelling. This is different from a real domain with no " + type + " record." };
    }
    if (status !== null && status !== 0) {
      var names = { 1: "FORMERR (the resolver rejected the query)", 2: "SERVFAIL (the resolver failed)",
        4: "NOTIMP (not implemented)", 5: "REFUSED (the resolver refused)" };
      return { kind: "error", message: "The resolver answered " + (names[status] || "status " + status) +
        " for " + name + ". That is a lookup problem, not proof that the record is missing." };
    }
    return { kind: "nodata", message: name + " exists, but it has no " + type +
      " record. The domain may simply not publish that record type." };
  }

  /* ---------- Search matching ---------- */
  function normalizeSearchText(text) {
    return String(text === null || text === undefined ? "" : text).toLowerCase()
      .replace(/[-_/]+/g, " ").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  }
  function searchMatches(query, haystack) {
    var q = normalizeSearchText(query);
    if (!q) return true;
    var hay = normalizeSearchText(haystack);
    // People type lockout for text that says locked out, and the reverse.
    if (hay.indexOf("locked out") !== -1 && hay.indexOf("lockout") === -1) hay += " lockout";
    if (hay.indexOf("lockout") !== -1 && hay.indexOf("locked out") === -1) hay += " locked out";
    var hayTokens = hay.split(" ");
    return q.split(" ").every(function (token) {
      if (/^[1-5]xx$/.test(token)) {
        // 5xx, 4xx, 2xx and 3xx match any code in that class.
        return hayTokens.some(function (h) {
          return /^[1-5]\d\d$/.test(h) && h.charAt(0) === token.charAt(0);
        }) || hay.indexOf(token) !== -1;
      }
      return hay.indexOf(token) !== -1;
    });
  }

  /* ---------- JSON helpers ---------- */
  function jsonTypeLabel(data) {
    if (data === null) return "null";
    if (Array.isArray(data)) return "an array with " + data.length + (data.length === 1 ? " item" : " items");
    if (typeof data === "object") {
      var keys = Object.keys(data).length;
      return "an object with " + keys + (keys === 1 ? " key" : " keys");
    }
    return "a " + typeof data;
  }
  function findJsonErrorIndex(text) {
    // Small strict JSON scanner used only to locate the first syntax error
    // when the browser error message carries no position.
    var i = 0, n = text.length;
    function fail() { throw i; }
    function ws() { while (i < n && " \t\n\r".indexOf(text[i]) !== -1) i++; }
    function value() {
      ws();
      if (i >= n) fail();
      var c = text[i];
      if (c === "{") return object();
      if (c === "[") return array();
      if (c === '"') return string();
      if (c === "t") return literal("true");
      if (c === "f") return literal("false");
      if (c === "n") return literal("null");
      return number();
    }
    function literal(word) {
      for (var k = 0; k < word.length; k++) {
        if (text[i + k] !== word[k]) { i = i + k; fail(); }
      }
      i += word.length;
    }
    function string() {
      i++;
      while (i < n) {
        var c = text[i];
        if (c === '"') { i++; return; }
        if (c === "\\") {
          var esc = text[i + 1];
          if ('"\\/bfnrt'.indexOf(esc) !== -1) i += 2;
          else if (esc === "u" && /^[0-9a-fA-F]{4}$/.test(text.slice(i + 2, i + 6))) i += 6;
          else fail();
        } else if (c < " ") fail();
        else i++;
      }
      fail();
    }
    function number() {
      var m = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(text.slice(i));
      if (!m) fail();
      i += m[0].length;
    }
    function array() {
      i++; ws();
      if (text[i] === "]") { i++; return; }
      while (true) {
        value(); ws();
        if (text[i] === ",") { i++; continue; }
        if (text[i] === "]") { i++; return; }
        fail();
      }
    }
    function object() {
      i++; ws();
      if (text[i] === "}") { i++; return; }
      while (true) {
        ws();
        if (text[i] !== '"') fail();
        string(); ws();
        if (text[i] !== ":") fail();
        i++; value(); ws();
        if (text[i] === ",") { i++; continue; }
        if (text[i] === "}") { i++; return; }
        fail();
      }
    }
    try {
      value(); ws();
      return i < n ? i : -1;
    } catch (e) {
      return typeof e === "number" ? Math.min(e, n) : -1;
    }
  }
  function jsonErrorLocation(input, errorMessage) {
    var text = String(input || "");
    var pos = null;
    var m = /position (\d+)/i.exec(String(errorMessage || ""));
    if (m) pos = Number(m[1]);
    if (pos === null) {
      var lm = /line (\d+) column (\d+)/i.exec(String(errorMessage || ""));
      if (lm) {
        var lines = text.split("\n"), acc = 0;
        for (var i = 0; i < Number(lm[1]) - 1 && i < lines.length; i++) acc += lines[i].length + 1;
        pos = acc + Number(lm[2]) - 1;
      }
    }
    if (pos === null || pos > text.length) pos = findJsonErrorIndex(text);
    if (pos === null || pos < 0) return null;
    pos = Math.min(pos, text.length);
    var before = text.slice(0, pos);
    return { position: pos, line: before.split("\n").length,
      column: pos - before.lastIndexOf("\n") };
  }
  var JSON_MAX_DEPTH = 500;
  function jsonMaxDepth(text) {
    var depth = 0, max = 0, inString = false, escaped = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (c === "\\") escaped = true;
        else if (c === '"') inString = false;
      } else if (c === '"') inString = true;
      else if (c === "{" || c === "[") { depth++; if (depth > max) max = depth; }
      else if (c === "}" || c === "]") depth = Math.max(0, depth - 1);
    }
    return max;
  }
  function jsonWarnings(input) {
    // Iterative scan of already-valid JSON for duplicate object keys and
    // integer literals too large to represent exactly as a JavaScript
    // number (above 2^53 - 1 in absolute value). Such values are silently
    // rounded by JSON.parse, which matters for IDs.
    var text = String(input), warnings = [], dupKeys = [], bigInts = [];
    var stack = [], i = 0, n = text.length;
    function readString() {
      var start = i;
      i++;
      while (i < n) {
        if (text[i] === "\\") { i += 2; continue; }
        if (text[i] === '"') { i++; break; }
        i++;
      }
      try { return JSON.parse(text.slice(start, i)); }
      catch (e) { return text.slice(start + 1, i - 1); }
    }
    while (i < n) {
      var c = text[i];
      if (c === "{" ) { stack.push({ type: "object", keys: {}, expectingKey: true }); i++; }
      else if (c === "[") { stack.push({ type: "array" }); i++; }
      else if (c === "}" || c === "]") { stack.pop(); i++; }
      else if (c === ",") {
        var topComma = stack[stack.length - 1];
        if (topComma && topComma.type === "object") topComma.expectingKey = true;
        i++;
      } else if (c === ":") {
        var topColon = stack[stack.length - 1];
        if (topColon && topColon.type === "object") topColon.expectingKey = false;
        i++;
      } else if (c === '"') {
        var str = readString();
        var top = stack[stack.length - 1];
        if (top && top.type === "object" && top.expectingKey) {
          if (top.keys[str] && dupKeys.indexOf(str) === -1) dupKeys.push(str);
          top.keys[str] = true;
        }
      } else if (c === "-" || (c >= "0" && c <= "9")) {
        var m = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(text.slice(i));
        if (m) {
          var token = m[0];
          if (!m[2] && !m[3]) {
            var tooBig;
            try {
              var bi = BigInt(token);
              tooBig = bi > 9007199254740991n || bi < -9007199254740991n;
            } catch (e) {
              tooBig = Math.abs(Number(token)) > 9007199254740991;
            }
            if (tooBig && bigInts.indexOf(token) === -1) bigInts.push(token);
          }
          i += token.length;
        } else i++;
      } else i++;
    }
    if (dupKeys.length) {
      warnings.push("Duplicate key" + (dupKeys.length === 1 ? "" : "s") + " " +
        dupKeys.map(function (k) { return '"' + k + '"'; }).join(", ") +
        ". When JSON is parsed, only the last value for a repeated key is kept, so earlier values are lost in the output below.");
    }
    if (bigInts.length) {
      warnings.push("Large integer" + (bigInts.length === 1 ? "" : "s") + " " + bigInts.join(", ") +
        " cannot be represented exactly as a JavaScript number (safe range is up to 9007199254740991), so the output below may show a rounded value. Keep IDs like this as strings.");
    }
    return warnings;
  }
  function parseJsonLocated(input) {
    var text = String(input);
    if (jsonMaxDepth(text) > JSON_MAX_DEPTH) {
      return { error: "This JSON is nested more than " + JSON_MAX_DEPTH +
        " levels deep, which is beyond what this tool will format safely. Split it into smaller pieces or check whether a generator produced runaway nesting.",
        location: null };
    }
    try {
      var data = JSON.parse(text);
      return { data: data, warnings: jsonWarnings(text) };
    } catch (e) {
      if (e && (e.name === "RangeError" || /call stack|too much recursion/i.test(e.message || ""))) {
        return { error: "This JSON is nested too deeply to format here. Split it into smaller pieces.", location: null };
      }
      return { error: e.message, location: jsonErrorLocation(input, e.message) };
    }
  }

  /* ---------- PowerShell command builder ---------- */
  function psQuote(value) {
    return "'" + String(value).replace(/'/g, "''") + "'";
  }
  function psWildcardEscape(value) {
    // Several cmdlets treat -Name and -LogName values as wildcard
    // patterns, so a literal name containing *, ?, [ or ] must escape
    // them with a backtick or it can match more than the named item.
    return String(value).replace(/`/g, "``").replace(/([*?\[\]])/g, "`$1");
  }
  function psNameQuote(value) {
    return psQuote(psWildcardEscape(value));
  }
  var PS_TASKS = {
    service: { label: "Service name", placeholder: "Spooler" },
    restart: { label: "Service name", placeholder: "Spooler" },
    ping: { label: "Host name or IP", placeholder: "8.8.8.8" },
    port: { label: "Host and port, like server01 443", placeholder: "server01 443" },
    eventlog: { label: "Log name", placeholder: "System" },
    largefiles: { label: "Folder path", placeholder: "C:\\Users" },
    disk: { label: "Drive letter, or leave blank for all drives", placeholder: "C" },
    process: { label: "Process name, or leave blank for top CPU", placeholder: "chrome" },
    uptime: { label: "Computer name, or leave blank for this PC", placeholder: "" }
  };
  function buildPowerShellCommand(taskName, rawValue) {
    var task = PS_TASKS[taskName];
    if (!task) return { error: "Pick a task first." };
    var v = String(rawValue === null || rawValue === undefined ? "" : rawValue).trim();
    if (/[\r\n]/.test(v)) {
      return { error: "Remove line breaks. This builder makes one command on one line." };
    }
    var nameTasks = { service: 1, restart: 1, ping: 1, port: 1, eventlog: 1, process: 1, uptime: 1, disk: 1 };
    if (nameTasks[taskName] && v.indexOf(";") !== -1) {
      return { error: "Semicolons are not allowed in a host or name here, because in PowerShell a semicolon starts a second command. Enter just the one name." };
    }
    var need = function (what) {
      return { error: "Enter " + what + " first. The example in the box is only a placeholder, it is not used as a value." };
    };
    switch (taskName) {
      case "service":
        if (!v) return need("a service name, like Spooler");
        return { command: "Get-Service -Name " + psNameQuote(v) };
      case "restart":
        if (!v) return need("a service name, like Spooler");
        return { command: "Restart-Service -Name " + psNameQuote(v) + " -Force" };
      case "ping":
        if (!v) return need("a host name or IP, like 8.8.8.8");
        if (/\s/.test(v)) return { error: "Enter one host name or IP, with no spaces." };
        return { command: "Test-NetConnection -ComputerName " + psQuote(v) };
      case "port": {
        if (!v) return need("a host and a port, like server01 443");
        var parts = v.split(/\s+/);
        if (parts.length !== 2) return { error: "Enter a host and one port, like server01 443." };
        var portCheck = parseWholeNumber(parts[1], 1, 65535, "Port");
        if (portCheck.error) return { error: "Port must be a whole number between 1 and 65535." };
        return { command: "Test-NetConnection -ComputerName " + psQuote(parts[0]) + " -Port " + portCheck.value };
      }
      case "eventlog":
        if (!v) return need("a log name, like System");
        return { command: "Get-WinEvent -LogName " + psNameQuote(v) +
          " -MaxEvents 50 | Format-Table TimeCreated, Id, LevelDisplayName, Message -Wrap" };
      case "largefiles":
        if (!v) return need("a folder path, like C:\\Users");
        return { command: "Get-ChildItem -LiteralPath " + psQuote(v) +
          " -Recurse -File -ErrorAction SilentlyContinue | Sort-Object Length -Descending | Select-Object -First 20 FullName, @{Name='SizeMB';Expression={[math]::Round($_.Length/1MB,1)}}" };
      case "disk": {
        var drive = v.replace(/:$/, "");
        if (!drive) {
          return { command: "Get-PSDrive -PSProvider FileSystem | Select-Object Name, @{Name='UsedGB';Expression={[math]::Round($_.Used/1GB,1)}}, @{Name='FreeGB';Expression={[math]::Round($_.Free/1GB,1)}}" };
        }
        if (!/^[A-Za-z]$/.test(drive)) return { error: "Enter one drive letter like C, or leave the box blank for all drives." };
        return { command: "Get-PSDrive -Name " + psQuote(drive.toUpperCase()) +
          " | Select-Object Name, @{Name='UsedGB';Expression={[math]::Round($_.Used/1GB,1)}}, @{Name='FreeGB';Expression={[math]::Round($_.Free/1GB,1)}}" };
      }
      case "process":
        if (!v) {
          return { command: "Get-Process | Sort-Object CPU -Descending | Select-Object -First 10 Id, ProcessName, CPU, WorkingSet64" };
        }
        return { command: "Get-Process -Name " + psNameQuote(v) +
          " | Sort-Object CPU -Descending | Select-Object -First 10 Id, ProcessName, CPU, WorkingSet64" };
      case "uptime":
        if (!v) return { command: "(Get-CimInstance Win32_OperatingSystem).LastBootUpTime" };
        if (/\s/.test(v)) return { error: "Enter one computer name, with no spaces, or leave the box blank for this PC." };
        return { command: "(Get-CimInstance Win32_OperatingSystem -ComputerName " + psQuote(v) + ").LastBootUpTime" };
    }
    return { error: "Pick a task first." };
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
  function wallPartsInZone(date, zone) {
    var parts = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(date);
    var v = {};
    parts.forEach(function (part) { v[part.type] = Number(part.value); });
    return { y: v.year, mo: v.month, d: v.day, h: v.hour % 24, mi: v.minute, s: v.second };
  }
  function resolveZonedWall(wall, zone) {
    var wallUtc = Date.UTC(wall.y, wall.mo - 1, wall.d, wall.h, wall.mi, wall.s || 0);
    // Try the offsets in force around that day. A normal time has exactly one
    // candidate that formats back to the requested wall time. A spring-forward
    // gap has none, a fall-back repeat has two.
    var offsets = {};
    [-36, -12, 0, 12, 36].forEach(function (hours) {
      offsets[tzOffsetMinutes(new Date(wallUtc + hours * 3600000), zone)] = true;
    });
    var candidates = Object.keys(offsets).map(function (off) {
      return new Date(wallUtc - Number(off) * 60000);
    }).sort(function (a, b) { return a - b; });
    var exact = candidates.filter(function (cand) {
      var back = wallPartsInZone(cand, zone);
      return back.y === wall.y && back.mo === wall.mo && back.d === wall.d &&
        back.h === wall.h && back.mi === wall.mi && back.s === (wall.s || 0);
    });
    if (exact.length === 1) return { date: exact[0], status: "ok", warning: "" };
    if (exact.length > 1) {
      return { date: exact[0], status: "ambiguous",
        warning: "That local time happens twice in " + zoneInfo(zone).label +
          " because clocks go back that day. The first occurrence is shown. Add the time zone abbreviation when you share this time so nobody has to guess." };
    }
    // Gap: use the candidate whose local time is just after the requested one
    // (clocks jump forward, so 2:30 becomes 3:30 in a one hour jump).
    var after = candidates.filter(function (cand) {
      var back = wallPartsInZone(cand, zone);
      return Date.UTC(back.y, back.mo - 1, back.d, back.h, back.mi, back.s) > wallUtc;
    })[0] || candidates[candidates.length - 1];
    var shown = wallPartsInZone(after, zone);
    var pad = function (n) { return String(n).padStart(2, "0"); };
    return { date: after, status: "gap",
      warning: "That local time does not exist in " + zoneInfo(zone).label +
        " because clocks jump forward for daylight saving that day, skipping it. " +
        "The result below uses " + pad(shown.h) + ":" + pad(shown.mi) +
        " local time instead, the same distance past the jump. Pick a time outside the skipped hour if that is not what you meant." };
  }
  function zonedWallToUtc(wall, zone) {
    return resolveZonedWall(wall, zone).date;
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
    { zone: "America/Chicago", abbr: "CT", label: "CT - Central Time (Chicago)", short: "CT (Central, Chicago)", aliases: "ct cst cdt central chicago dallas houston texas usa central time central standard time central daylight time" },
    { zone: "America/Phoenix", abbr: "MST", label: "MST - Arizona Time (Phoenix, no daylight saving)", short: "MST (Phoenix, Arizona)", aliases: "phoenix arizona arizona time mst no daylight saving" },
    { zone: "America/Denver", abbr: "MT", label: "MT - Mountain Time (Denver)", short: "MT (Mountain, Denver)", aliases: "mt mst mdt mountain denver colorado salt lake city utah mountain standard time mountain daylight time" },
    { zone: "America/Los_Angeles", abbr: "PT", label: "PT - Pacific Time (Los Angeles)", short: "PT (Pacific, Los Angeles)", aliases: "pt pst pdt pacific los angeles california san francisco seattle west coast" },
    { zone: "America/Anchorage", abbr: "AKT", label: "AKT - Alaska Time (Anchorage)", short: "AKT (Alaska, Anchorage)", aliases: "akt akst akdt alaska anchorage" },
    { zone: "Pacific/Honolulu", abbr: "HST", label: "HST - Hawaii Time (Honolulu)", short: "HST (Hawaii, Honolulu)", aliases: "hst hawaii honolulu" },
    { zone: "Europe/London", abbr: "GMT/BST", label: "GMT/BST - London (United Kingdom)", short: "London time (United Kingdom)", aliases: "gmt london uk united kingdom england britain british" },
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
    { zone: "America/Mexico_City", abbr: "CST", label: "CST - Mexico City (Mexico)", short: "CST (Mexico City)", aliases: "mexico city mexico" },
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
      // CST and MST are also used outside the US, but a bare CST or MST
      // search here means US Central (Chicago) and US Mountain (Denver).
      // Searching "china" or "phoenix" still finds those zones.
      if (q === "cst" && info.zone === "America/Chicago") score += 500;
      if (q === "mst" && info.zone === "America/Denver") score += 500;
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
    subnetCalc: subnetCalc, parseCron: parseCron, parseCronField: parseCronField,
    cronNext: cronNext, cronDescribe: cronDescribe, cronWarnings: cronWarnings,
    chmodCalc: chmodCalc, raidCalc: raidCalc, parseWholeNumber: parseWholeNumber,
    transferCalc: transferCalc, humanTime: humanTime, passwordEntropy: passwordEntropy,
    PASSWORD_SETS: PASSWORD_SETS, PASSWORD_AMBIGUOUS: PASSWORD_AMBIGUOUS,
    PASSWORD_SHELL_UNFRIENDLY: PASSWORD_SHELL_UNFRIENDLY,
    PASSPHRASE_WORDS: PASSPHRASE_WORDS, randomIntBelow: randomIntBelow,
    clampWhole: clampWhole, buildPasswordPool: buildPasswordPool,
    strengthLabel: strengthLabel, crackTimeEstimate: crackTimeEstimate,
    generatePassword: generatePassword, generatePasswords: generatePasswords,
    generatePassphrase: generatePassphrase, generatePassphrases: generatePassphrases,
    makeUuid: makeUuid, uuidV4: uuidV4, base64Encode: base64Encode,
    base64Decode: base64Decode, urlEncode: urlEncode, urlDecode: urlDecode,
    detectEpochUnit: detectEpochUnit, epochToParts: epochToParts,
    splitLines: splitLines, diffLines: diffLines, parseCidr: parseCidr,
    cidrOverlap: cidrOverlap, decodeJwt: decodeJwt, jwtTimeClaim: jwtTimeClaim,
    parseCertificate: parseCertificate, parseCertificates: parseCertificates,
    formatIpv6: formatIpv6, certExpiryLabel: certExpiryLabel,
    parseMac: parseMac, formatMac: formatMac, randomMacBytes: randomMacBytes,
    regexTest: regexTest, assessSpf: assessSpf, assessDmarc: assessDmarc,
    assessDkim: assessDkim, validateDnsName: validateDnsName,
    stripTxtQuotes: stripTxtQuotes, dnsResponseMessage: dnsResponseMessage,
    normalizeSearchText: normalizeSearchText, searchMatches: searchMatches,
    jsonTypeLabel: jsonTypeLabel, jsonErrorLocation: jsonErrorLocation,
    jsonWarnings: jsonWarnings, jsonMaxDepth: jsonMaxDepth,
    parseJsonLocated: parseJsonLocated, psQuote: psQuote, PS_TASKS: PS_TASKS,
    buildPowerShellCommand: buildPowerShellCommand,
    psWildcardEscape: psWildcardEscape,
    tzOffsetMinutes: tzOffsetMinutes, zonedWallToUtc: zonedWallToUtc,
    resolveZonedWall: resolveZonedWall, wallPartsInZone: wallPartsInZone,
    offsetLabel: offsetLabel, COMMON_ZONES: COMMON_ZONES, zoneInfo: zoneInfo,
    searchZones: searchZones, tzAbbreviation: tzAbbreviation };
  if (typeof module !== "undefined" && module.exports) { module.exports = api; }
  if (typeof document === "undefined") return;

  /* ---------- browser wiring ---------- */
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function copyText(text, btn, fallbackEl) {
    var original = btn ? btn.textContent : "";
    if (text === null || text === undefined || String(text) === "") {
      if (btn) {
        btn.textContent = "Nothing to copy";
        setTimeout(function () { btn.textContent = original; }, 1800);
      }
      return;
    }
    text = String(text);
    var flash = function (label, ms) {
      if (!btn) return;
      btn.textContent = label;
      setTimeout(function () { btn.textContent = original; }, ms || 1500);
    };
    var selectFallback = function () {
      if (fallbackEl && fallbackEl.select) {
        fallbackEl.focus();
        fallbackEl.select();
        return true;
      }
      return false;
    };
    var failed = function () {
      var selected = selectFallback();
      flash(selected ? "Copy failed, text selected" : "Copy failed", 3500);
      if (btn) btn.title = "Automatic copy was blocked by the browser. " +
        (selected ? "The text is selected, press Ctrl+C (or Cmd+C) to copy it."
                  : "Select the text and copy it manually with Ctrl+C (or Cmd+C).");
    };
    var legacy = function () {
      try {
        var ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand && document.execCommand("copy");
        document.body.removeChild(ta);
        if (ok) flash("Copied"); else failed();
      } catch (e) { failed(); }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { flash("Copied"); }, legacy);
    } else legacy();
  }
  document.querySelectorAll("[data-copy-target]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var el = $(btn.getAttribute("data-copy-target"));
      if (el) copyText(el.value !== undefined && el.tagName !== "DIV" ? el.value : el.textContent.trim(), btn, el);
    });
  });
  function rows(pairs) {
    return '<div class="table-scroll"><table class="result-table"><tbody>' + pairs.map(function (p) {
      return "<tr><th scope=\"row\">" + esc(p[0]) + "</th><td>" + esc(p[1]) + "</td></tr>";
    }).join("") + "</tbody></table></div>";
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
      if (!r) { out.innerHTML = '<p class="form-error">Enter a valid IPv4 address and a prefix like 24, or a mask like 255.255.255.0. Octets with leading zeros like 010 are rejected, because some tools read them as octal. Write 10 instead.</p>'; return; }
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
    var pwHistory = [];
    var pwCurrent = [];
    var pwMode = function () {
      var checked = document.querySelector('input[name="pwMode"]:checked');
      return checked ? checked.value : "password";
    };
    var setMode = function (mode) {
      document.querySelectorAll('input[name="pwMode"]').forEach(function (radio) {
        radio.checked = radio.value === mode;
      });
      $("pwPasswordOptions").hidden = mode !== "password";
      $("pwPassphraseOptions").hidden = mode !== "passphrase";
    };
    var clampField = function (id, min, max, fallback) {
      var el = $(id);
      var value = clampWhole(el.value, min, max, fallback);
      el.value = value;
      return value;
    };
    var appendExclude = function (chars) {
      var el = $("pwExclude");
      chars.split("").forEach(function (c) {
        if (el.value.indexOf(c) === -1) el.value += c;
      });
      updatePoolPreview();
    };
    var readOptions = function () {
      return {
        length: clampField("pwLength", 4, 128, 16),
        lower: $("pw-lower").checked, upper: $("pw-upper").checked,
        digits: $("pw-digits").checked, symbols: $("pw-symbols").checked,
        exclude: $("pwExclude").value, custom: $("pwCustom").value,
        requireEach: $("pwRequireEach").checked
      };
    };
    var updatePoolPreview = function () {
      var built = buildPasswordPool({
        lower: $("pw-lower").checked, upper: $("pw-upper").checked,
        digits: $("pw-digits").checked, symbols: $("pw-symbols").checked,
        exclude: $("pwExclude").value, custom: $("pwCustom").value
      });
      $("pwPool").textContent = built.pool
        ? "Character pool (" + built.pool.length + " characters): " + built.pool
        : "Character pool is empty. Tick a character set or add custom characters.";
    };
    var renderHistory = function () {
      var wrap = $("pwHistoryWrap");
      wrap.hidden = !pwHistory.length;
      $("pwHistory").innerHTML = pwHistory.map(function (item) {
        return "<li><code>" + esc(item) + "</code></li>";
      }).join("");
    };
    var generate = function () {
      var count = clampField("pwCount", 1, 50, 1);
      var result;
      if (pwMode() === "passphrase") {
        result = generatePassphrases({
          wordCount: clampField("pwWords", 3, 12, 6),
          separator: $("pwSeparator").value,
          capitalize: $("pwCapitalize").checked,
          addNumber: $("pwAddNumber").checked
        }, count);
      } else {
        $("pwLengthRange").value = clampField("pwLength", 4, 128, 16);
        result = generatePasswords(readOptions(), count);
      }
      var err = $("pwError"), meta = $("pwMeta");
      if (result.error) {
        err.textContent = result.error;
        err.hidden = false;
        $("pwOut").value = "";
        $("pwList").innerHTML = "";
        pwCurrent = [];
        meta.textContent = "";
        $("pwMeterBar").style.width = "0%";
        return;
      }
      err.hidden = true;
      err.textContent = "";
      pwCurrent = result.passwords.map(function (r) { return r.password; });
      $("pwOut").value = pwCurrent[0];
      $("pwList").innerHTML = pwCurrent.map(function (pw, i) {
        return '<div class="search-row" style="margin-top:8px">' +
          '<input type="text" readonly autocomplete="off" aria-label="Generated password ' + (i + 1) +
          '" id="pwItem' + i + '" value="' + esc(pw) + '">' +
          '<button class="btn btn-ghost-dark" type="button" data-pw-copy="' + i + '">Copy</button></div>';
      }).join("");
      $("pwList").querySelectorAll("[data-pw-copy]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          var idx = Number(btn.getAttribute("data-pw-copy"));
          copyText(pwCurrent[idx], btn, $("pwItem" + idx));
        });
      });
      var first = result.passwords[0];
      var poolText = pwMode() === "passphrase"
        ? first.wordCount + " words from a list of " + first.poolSize + " words"
        : "a pool of " + first.poolSize + " characters";
      meta.textContent = "About " + first.entropyBits + " bits of entropy (" + first.strength +
        "), from " + poolText + ". Estimated crack time: " + first.crackTime.label + ", " +
        first.crackTime.assumption + ". Generated on this device only. Passwords are not stored or sent anywhere.";
      $("pwMeterBar").style.width = Math.min(100, Math.round(first.entropyBits / 128 * 100)) + "%";
      $("pwMeter").setAttribute("aria-label",
        "Strength " + first.strength + ", about " + first.entropyBits + " bits of entropy");
      // Newest batch first, keeping the batch in the order shown.
      pwHistory = pwCurrent.concat(pwHistory).slice(0, 20);
      renderHistory();
      updatePoolPreview();
    };
    document.querySelectorAll('input[name="pwMode"]').forEach(function (radio) {
      radio.addEventListener("change", function () { setMode(radio.value); generate(); });
    });
    document.querySelectorAll("[data-pw-preset]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var preset = btn.getAttribute("data-pw-preset");
        if (preset === "strong") {
          setMode("password");
          $("pwLength").value = 20; $("pwLengthRange").value = 20;
          ["lower", "upper", "digits", "symbols"].forEach(function (k) { $("pw-" + k).checked = true; });
          $("pwRequireEach").checked = true;
          $("pwCustom").value = "";
          $("pwExclude").value = "";
        } else if (preset === "pin") {
          setMode("password");
          $("pwLength").value = 6; $("pwLengthRange").value = 6;
          $("pw-lower").checked = false; $("pw-upper").checked = false;
          $("pw-digits").checked = true; $("pw-symbols").checked = false;
          $("pwCustom").value = "";
          // A PIN needs every digit available, so clear digit exclusions.
          $("pwExclude").value = $("pwExclude").value.replace(/[0-9]/g, "");
        } else if (preset === "memorable") {
          setMode("passphrase");
          $("pwWords").value = 6;
          $("pwCapitalize").checked = true;
          $("pwAddNumber").checked = true;
        }
        generate();
      });
    });
    $("pwExcludeAmbiguous").addEventListener("click", function () { appendExclude(PASSWORD_AMBIGUOUS); });
    $("pwExcludeShell").addEventListener("click", function () { appendExclude(PASSWORD_SHELL_UNFRIENDLY); });
    $("pwExcludeClear").addEventListener("click", function () {
      $("pwExclude").value = ""; updatePoolPreview();
    });
    // Typing in the length box must not fight the user: clearing it stays
    // cleared, and values are only clamped on blur or when generating.
    $("pwLength").addEventListener("input", function () {
      var v = $("pwLength").value.trim();
      if (/^\d+$/.test(v)) {
        var n = Number(v);
        if (n >= 4 && n <= 128) $("pwLengthRange").value = n;
      }
    });
    $("pwLength").addEventListener("blur", function () {
      $("pwLengthRange").value = clampField("pwLength", 4, 128, 16);
    });
    $("pwLengthRange").addEventListener("input", function () {
      $("pwLength").value = $("pwLengthRange").value;
    });
    $("pwCount").addEventListener("blur", function () { clampField("pwCount", 1, 50, 1); });
    $("pwWords").addEventListener("blur", function () { clampField("pwWords", 3, 12, 6); });
    ["pw-lower", "pw-upper", "pw-digits", "pw-symbols", "pwRequireEach"].forEach(function (id) {
      $(id).addEventListener("change", updatePoolPreview);
    });
    ["pwExclude", "pwCustom"].forEach(function (id) {
      $(id).addEventListener("input", updatePoolPreview);
    });
    $("pwForm").addEventListener("submit", function (e) { e.preventDefault(); generate(); });
    $("pwRegenerate").addEventListener("click", generate);
    $("pwCopyAll").addEventListener("click", function () {
      copyText(pwCurrent.join("\n"), $("pwCopyAll"), $("pwOut"));
    });
    $("pwDownload").addEventListener("click", function () {
      if (!pwCurrent.length) return;
      var blob = new Blob([pwCurrent.join("\n") + "\n"], { type: "text/plain" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = "passwords.txt";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    });
    $("pwHistoryClear").addEventListener("click", function () {
      pwHistory = [];
      renderHistory();
    });
    setMode("password");
    updatePoolPreview();
    generate();
  }

  if (kind === "powershell") {
    var buildPs = function () {
      var task = PS_TASKS[$("psTask").value];
      $("psLabel").textContent = task.label;
      $("psValue").placeholder = task.placeholder ? "For example " + task.placeholder : "Leave blank for this PC";
      var result = buildPowerShellCommand($("psTask").value, $("psValue").value);
      var out = $("psOut"), msg = $("psMsg"), copyBtnEl = $("psCopy");
      if (result.error) {
        out.textContent = "";
        msg.textContent = result.error;
        msg.className = "form-error";
        if (copyBtnEl) copyBtnEl.disabled = true;
      } else {
        out.textContent = result.command;
        msg.textContent = "";
        msg.className = "muted";
        if (copyBtnEl) copyBtnEl.disabled = false;
      }
    };
    $("psTask").addEventListener("change", function () { $("psValue").value = ""; buildPs(); });
    $("psValue").addEventListener("input", buildPs);
    buildPs();
  }

  if (kind === "cron") {
    var fields = ["cronMinute", "cronHour", "cronDom", "cronMonth", "cronDow"];
    var cronCopyBtn = document.querySelector('[data-copy-target="cronExpr"]');
    var runCron = function () {
      var values = fields.map(function (id) { return $(id).value.trim(); });
      var expr = values.map(function (v) { return v || "?"; }).join(" ");
      $("cronExpr").textContent = expr;
      var out = $("cronOut");
      if (values.some(function (v) { return !v; })) {
        if (cronCopyBtn) cronCopyBtn.disabled = true;
        out.innerHTML = '<p class="form-error">Fill in every field. Use * for every value, a number, a range like 1-5, a list like 1,3,5, or a step like */15.</p>';
        return;
      }
      var desc = cronDescribe(expr);
      if (!desc) {
        if (cronCopyBtn) cronCopyBtn.disabled = true;
        out.innerHTML = '<p class="form-error">That expression is not valid. Each field takes whole numbers in range, a range like 1-5, a list like 1,3,5 with no empty items, a step like */15 or 5/15, or * for every. Decimals, negatives and out of range numbers are not allowed.</p>';
        return;
      }
      if (cronCopyBtn) cronCopyBtn.disabled = false;
      var warnings = cronWarnings(expr);
      var next = cronNext(expr, 5);
      var html = "<p><strong>" + esc(desc) + ".</strong></p>";
      warnings.forEach(function (w) {
        html += '<p class="form-error">' + esc(w) + "</p>";
      });
      if (!next.length) {
        html += '<p class="form-error">No run times found in the next 40 years, so this schedule effectively never runs. ' +
          (warnings.length ? "See the warning above." : "Check the day of month and month combination.") + "</p>";
      } else {
        html += '<p class="muted">Next ' + next.length + " run" + (next.length === 1 ? "" : "s") +
          ", in your local time:</p><ul class=\"plain-list\">" +
          next.map(function (d) { return "<li>" + esc(d.toLocaleString()) + "</li>"; }).join("") + "</ul>";
        if (next.length < 5) {
          html += '<p class="muted">Only ' + next.length + " run" + (next.length === 1 ? "" : "s") +
            " exist in the next 40 years, which is why the list is shorter than 5.</p>";
        }
        var parsedCron = parseCron(expr);
        if (parsedCron && parsedCron.hour.some(function (h) { return h <= 2; })) {
          html += '<p class="muted">Daylight saving note: on the day clocks go back, an early morning hour repeats. ' +
            "A job set in that repeated hour may run once or twice depending on the cron implementation, and some run it only on the first pass. " +
            "This list shows each such time once. Avoid scheduling in the repeated hour if running twice would be a problem.</p>";
        }
      }
      out.innerHTML = html;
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
      if (!input.trim()) { msg.textContent = "Paste some JSON first."; msg.className = "form-error"; out.value = ""; return; }
      var result = parseJsonLocated(input);
      if (result.error) {
        out.value = "";
        var where = result.location
          ? " Near line " + result.location.line + ", column " + result.location.column + "."
          : "";
        msg.textContent = "Invalid JSON: " + result.error + where;
        msg.className = "form-error";
        return;
      }
      var data = result.data;
      out.value = mode === "minify" ? JSON.stringify(data) : JSON.stringify(data, null, 2);
      var warnings = result.warnings || [];
      msg.textContent = "Valid JSON. Top level is " + jsonTypeLabel(data) + "." +
        (warnings.length ? " Warning: " + warnings.join(" ") : "");
      msg.className = warnings.length ? "form-error" : "form-success";
    };
    $("jsonFormat").addEventListener("click", function () { process("format"); });
    $("jsonMinify").addEventListener("click", function () { process("minify"); });
    $("jsonSample").addEventListener("click", function () {
      $("jsonIn").value = '{"name":"NoteDesk","tools":["subnet","cron"],"free":true}';
      process("format");
    });
  }

  if (kind === "dns") {
    var dnsSeq = 0;
    $("dnsForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var seq = ++dnsSeq;
      var checked = validateDnsName($("dnsName").value);
      var type = $("dnsType").value;
      var out = $("dnsOut");
      if (checked.error) {
        out.innerHTML = '<p class="form-error">' + esc(checked.error) + "</p>";
        return;
      }
      var name = checked.name;
      out.innerHTML = '<p class="muted">Looking up ' + esc(type) + " records for " + esc(name) +
        " via Cloudflare DNS over HTTPS...</p>";
      fetch("https://cloudflare-dns.com/dns-query?name=" + encodeURIComponent(name) + "&type=" + type,
        { headers: { accept: "application/dns-json" } })
        .then(function (r) { if (!r.ok) throw new Error("resolver returned " + r.status); return r.json(); })
        .then(function (data) {
          if (seq !== dnsSeq) return; // a newer submission wins
          var answers = (data.Answer || []).filter(function (a) { return a.data !== undefined; });
          if (!answers.length) {
            var info = dnsResponseMessage(data, type, name);
            out.innerHTML = '<p class="' + (info.kind === "nodata" ? "" : "form-error") + '">' +
              esc(info.message) + "</p>";
            return;
          }
          out.innerHTML = '<div class="table-scroll"><table class="result-table"><thead><tr><th>Name</th><th>TTL</th><th>Value</th></tr></thead><tbody>' +
            answers.map(function (a) {
              var value = type === "TXT" ? stripTxtQuotes(a.data) : a.data;
              return "<tr><td>" + esc(a.name) + "</td><td>" + esc(a.TTL) + "s</td><td>" + esc(value) + "</td></tr>";
            }).join("") + "</tbody></table></div>" +
            (checked.hadTrailingDot ? '<p class="muted">The trailing dot was accepted and removed for the lookup. It means the name is fully qualified.</p>' : "");
        })
        .catch(function (err) {
          if (seq !== dnsSeq) return;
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
      var q = input.value;
      var shown = 0;
      rowsEls.forEach(function (row) {
        var hit = searchMatches(q, row.textContent);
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
      ]) + '<p class="' + (r.warning ? "form-error" : "") + '">' + esc(r.note) + "</p>";
    };
    ["raidLevel", "raidDisks", "raidSize"].forEach(function (id) { $(id).addEventListener("input", runRaid); });
    runRaid();
  }

  if (kind === "bandwidth") {
    var runBw = function () {
      var r = transferCalc(Number($("bwSize").value), $("bwSizeUnit").value,
        Number($("bwSpeed").value), $("bwSpeedUnit").value);
      var out = $("bwOut");
      if (!r) { out.innerHTML = '<p class="form-error">Enter a realistic file size and a speed above zero. Extremely large values are rejected instead of showing a nonsense time.</p>'; return; }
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
      var check = parseWholeNumber($("uuidCount").value, 1, 100, "UUID count");
      var msg = $("uuidMsg");
      if (check.error) {
        msg.textContent = check.error;
        msg.className = "form-error";
        $("uuidOut").value = "";
        return;
      }
      var count = check.value;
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
      if (!input || !input.trim()) {
        out.value = "";
        msg.textContent = input
          ? "That is only whitespace, so there is nothing to " + (action === "encode" ? "encode" : "decode") + ". Paste a real value."
          : "Type or paste something first.";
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
      return '<div class="table-scroll"><table class="result-table"><tbody>' + pairs.map(function (p) {
        return "<tr><th scope=\"row\">" + esc(p[0]) + "</th><td>" + esc(p[1]) +
          '</td><td><button class="btn btn-ghost-dark" type="button" data-ts-copy="' +
          esc(p[1]) + '">Copy</button></td></tr>';
      }).join("") + "</tbody></table></div>";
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
      out.innerHTML = "<p class=\"muted\">Read as " + esc(r.unit) + "." +
        (r.note ? " " + esc(r.note) : "") + "</p>" + copyRows([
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
        ["Epoch seconds", String(d.getTime() / 1000)],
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
      var q = input.value;
      var shown = 0;
      rowEls.forEach(function (row) {
        var hit = searchMatches(q, row.textContent);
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
        r.unchanged + " unchanged." +
        (r.trailingNewline && r.trailingNewline.counted
          ? " The only difference is the trailing newline at the end, shown as the last line below."
          : "");
      msg.className = "form-success";
      if (!r.ops.length) {
        out.innerHTML = '<p class="muted">Both sides are empty, so there is nothing to compare.</p>';
        return;
      }
      out.innerHTML = '<div class="diff-lines">' + r.ops.map(function (op) {
        var sign = op.type === "add" ? "+ " : op.type === "remove" ? "- " : "  ";
        var cls = op.type === "add" ? "diff-add" : op.type === "remove" ? "diff-remove" : "diff-same";
        var shown = op.text === "" && op.type !== "same" ? "(empty line)" : op.text;
        return '<div class="' + cls + '">' + esc(sign + shown) + "</div>";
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
          var q = normalizeZoneText(input.value);
          if (!q) return "";
          var found = searchZones(input.value, allZones);
          // Typed text is used only when it is an exact match (label,
          // abbreviation, alias or IANA name) or the single match.
          // Partial text with several matches must not silently pick the
          // first one, so the user has to choose from the list.
          var exact = found.filter(function (info) {
            return normalizeZoneText(info.label) === q ||
              normalizeZoneText(info.zone) === q ||
              normalizeZoneText(info.abbr).split(" ").indexOf(q) !== -1 ||
              normalizeZoneText(info.aliases).split(" ").indexOf(q) !== -1;
          });
          var chosen = null;
          if (q === "cst") chosen = exact.filter(function (i) { return i.zone === "America/Chicago"; })[0] || null;
          else if (q === "mst") chosen = exact.filter(function (i) { return i.zone === "America/Denver"; })[0] || null;
          else if (exact.length === 1) chosen = exact[0];
          else if (!exact.length && found.length === 1) chosen = found[0];
          if (chosen) { setZone(chosen); return hidden.value; }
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
      var a = fromPicker.resolve(), b = toPicker.resolve();
      if (!a || !b) {
        $("wcOut").innerHTML = '<p class="form-error">Choose both time zones from the list before swapping. ' +
          "Typed text is used when it matches exactly, like CST or Chicago, but partial text with several matches needs a pick from the list.</p>";
        return;
      }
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
      var resolved = resolveZonedWall({ y: +m[1], mo: +m[2], d: +m[3], h: +m[4], mi: +m[5], s: +(m[6] || 0) }, from);
      var instant = resolved.date;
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
      out.innerHTML = (resolved.warning
          ? '<p class="form-error">' + esc(resolved.warning) + "</p>" : "") +
        '<p class="convert-sentence">' + esc(sentence) + "</p>" + rows([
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
      var out = $("certOut");
      var results = parseCertificates($("certPem").value);
      var now = new Date();
      out.innerHTML = results.map(function (r, i) {
        var heading = results.length > 1
          ? "<h3>Certificate " + (i + 1) + " of " + results.length + "</h3>" : "";
        if (r.error) return heading + '<p class="form-error">' + esc(r.error) + "</p>";
        var status = r.notAfter < now ? "Expired" :
          r.notBefore > now ? "Not yet valid" :
          (r.notAfter - now) < 30 * 86400000 ? "Expiring soon" : "Valid";
        var cls = status === "Valid" ? "form-success" : "form-error";
        return heading + '<p class="' + cls + '">' + status + ": " +
          esc(certExpiryLabel(r.notAfter, now)) + "." + "</p>" +
          rows([
            ["Subject", r.subject || "Not set"],
            ["Issuer", r.issuer || "Not set"],
            ["Names covered (SAN)", r.sans.length ? r.sans.join(", ") : "None listed"],
            ["Issued (not before)", r.notBefore.toUTCString()],
            ["Expires (not after)", r.notAfter.toUTCString()],
            ["Serial number", r.serial]
          ]);
      }).join("") + (results.length > 1
        ? '<p class="muted">Every certificate in the pasted chain was parsed and listed above, in the order pasted.</p>'
        : "");
    });
    $("certHostForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var checked = validateDnsName($("certHost").value);
      var out = $("certHostOut");
      if (checked.error) {
        out.innerHTML = '<p class="form-error">' + esc(checked.error) + "</p>";
        return;
      }
      var host = checked.name;
      var fetchCmd = "openssl s_client -connect " + host + ":443 -servername " + host +
        " </dev/null 2>/dev/null | openssl x509 -outform PEM > " + host + ".pem";
      var datesCmd = "openssl x509 -in " + host + ".pem -noout -subject -issuer -dates";
      var checkCmd = "openssl x509 -in " + host + ".pem -noout -checkend 2592000";
      out.innerHTML = "<p>Run these in a terminal with OpenSSL. Step 1 saves the leaf certificate the server presents (not the whole chain). " +
        "Step 3 prints Certificate will not expire and exits with status 0 if the certificate is still valid in 30 days, or prints Certificate will expire and exits with a non-zero status if it expires sooner or has already expired. That exit status is what scripts should test.</p>" +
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
      var p = r.payload, nowSec = Math.floor(Date.now() / 1000), lines = [], notes = [];
      var timeRow = function (label, val) {
        var claim = jwtTimeClaim(val);
        if (!claim) return;
        if (claim.error) { notes.push(label + ": " + claim.error); return; }
        lines.push([label, claim.text + " (" + claim.seconds + ")"]);
        if (claim.note) notes.push(label + ": " + claim.note);
      };
      timeRow("Issued at (iat)", p.iat);
      timeRow("Not before (nbf)", p.nbf);
      timeRow("Expires (exp)", p.exp);
      var status = "";
      var relMinutes = function (diffSec, future) {
        var abs = Math.abs(diffSec);
        if (abs === 0) return future ? "now" : "just now";
        if (abs < 60) return (future ? "in less than a minute" : "less than a minute ago") +
          " (about " + abs + (abs === 1 ? " second" : " seconds") + ")";
        var mins = Math.floor(abs / 60);
        return future
          ? "in about " + mins + (mins === 1 ? " minute" : " minutes")
          : "about " + mins + (mins === 1 ? " minute" : " minutes") + " ago";
      };
      var expClaim = jwtTimeClaim(p.exp);
      if (expClaim && !expClaim.error) {
        // A token must not be accepted on or after its exp time.
        var expDiff = Math.round(expClaim.seconds - nowSec);
        status = expDiff <= 0
          ? '<p class="form-error">Expired ' + relMinutes(expDiff, false) + ".</p>"
          : '<p class="form-success">Not expired. It expires ' + relMinutes(expDiff, true) + ".</p>";
      }
      var nbfClaim = jwtTimeClaim(p.nbf);
      if (nbfClaim && !nbfClaim.error && nbfClaim.seconds > nowSec) {
        status += '<p class="form-error">Not yet valid: the nbf (not before) time is in the future, ' +
          relMinutes(Math.round(nbfClaim.seconds - nowSec), true) +
          ". Servers should reject this token until then, whatever its expiry says.</p>";
      }
      if (!r.header.alg)
        status += '<p class="form-error">Warning: the header has no alg value, so it does not say how the token is signed. A valid JWT header must name an algorithm. Servers should reject this.</p>';
      else if (String(r.header.alg).toLowerCase() === "none")
        status += '<p class="form-error">Warning: alg is none, meaning no signature. Servers should reject this.</p>';
      notes.forEach(function (note) {
        status += '<p class="form-error">' + esc(note) + "</p>";
      });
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
      var emptyWarning = text === ""
        ? '<p class="form-error">The input is empty, so the hashes below are for an empty string. If you meant to hash something, paste it first and run again.</p>'
        : "";
      var data = new TextEncoder().encode(text);
      var algos = ["SHA-1", "SHA-256", "SHA-384", "SHA-512"];
      out.innerHTML = '<p class="muted">Hashing...</p>';
      Promise.all(algos.map(function (a) { return crypto.subtle.digest(a, data); }))
        .then(function (bufs) {
          out.innerHTML = emptyWarning + rows(algos.map(function (a, i) {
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
            .map(function (a) { return stripTxtQuotes(a.data); });
        });
    };
    var eaSeq = 0;
    $("eaForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var seq = ++eaSeq;
      var checkedDomain = validateDnsName($("eaDomain").value.trim().replace(/^@/, ""));
      var selector = $("eaSelector").value.trim();
      var out = $("eaOut");
      if (checkedDomain.error) {
        out.innerHTML = '<p class="form-error">' + esc(checkedDomain.error) + "</p>";
        return;
      }
      var domain = checkedDomain.name;
      if (selector && !/^[a-z0-9._-]+$/i.test(selector)) {
        out.innerHTML = '<p class="form-error">Selector should be a short label like google or selector1.</p>';
        return;
      }
      out.innerHTML = '<p class="muted">Checking records for ' + esc(domain) + " via Cloudflare DNS over HTTPS...</p>";
      var jobs = [dohTxt(domain), dohTxt("_dmarc." + domain)];
      if (selector) jobs.push(dohTxt(selector + "._domainkey." + domain));
      Promise.all(jobs).then(function (res) {
        if (seq !== eaSeq) return; // a newer submission wins
        var block = function (title, r) {
          return "<h3>" + title + " " + statusBadge(r.status) + "</h3><p>" + esc(r.detail) + "</p>" +
            (r.record ? '<pre class="code-block">' + esc(r.record) + "</pre>" : "");
        };
        var html = block("SPF", assessSpf(res[0])) + block("DMARC", assessDmarc(res[1]));
        html += selector ? block("DKIM (" + esc(selector) + ")", assessDkim(res[2]))
          : "<h3>DKIM</h3><p>Not checked. Add the selector from a sent email header to check the DKIM key.</p>";
        out.innerHTML = html;
      }).catch(function () {
        if (seq !== eaSeq) return;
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
        out.innerHTML = '<p class="muted">No matches in the test text. That is a result, not an error. Check the pattern or flags if you expected a match.</p>';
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
          var groupParts = mt.groups.map(function (g, gi) {
            return "$" + (gi + 1) + "=" + (g === undefined ? "(not set)" : g);
          });
          if (mt.namedGroups) {
            Object.keys(mt.namedGroups).forEach(function (name) {
              var val = mt.namedGroups[name];
              groupParts.push(name + "=" + (val === undefined ? "(not set)" : val));
            });
          }
          var groups = groupParts.join(", ");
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
        out.innerHTML = '<p class="form-error">Enter networks like 10.0.0.0/16, or a network and a plain IP like 10.0.5.42. Octets with leading zeros like 010 are rejected, because some tools read them as octal.</p>';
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
      var check = parseWholeNumber($("macCount").value, 1, 100, "MAC count");
      if (check.error) {
        $("macGenOut").innerHTML = '<p class="form-error">' + esc(check.error) + "</p>";
        return;
      }
      var count = check.value;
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
