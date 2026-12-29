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
    port: { label: "Host name or IP address", placeholder: "server01" },
    eventlog: { label: "Log name", placeholder: "System" },
    largefiles: { label: "Folder path", placeholder: "C:\\Users" },
    disk: { label: "Drive letter, or leave blank for all drives", placeholder: "C" },
    process: { label: "Process name, or leave blank for top CPU", placeholder: "chrome" },
    uptime: { label: "Computer name, or leave blank for this PC", placeholder: "" }
  };
  function buildPowerShellCommand(taskName, rawValue, rawPort) {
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
        var host = v, portText = rawPort === null || rawPort === undefined ? "" : String(rawPort).trim();
        if (!portText && /\s/.test(v)) {
          var parts = v.split(/\s+/);
          if (parts.length === 2) { host = parts[0]; portText = parts[1]; }
        }
        if (!host) return need("a host name or IP address in the Host box, like server01");
        if (/\s/.test(host)) return { error: "Host box: enter one host name or IP address, with no spaces. Pick the port from the Port dropdown." };
        if (!portText) return { error: "Pick a port from the Port dropdown, or choose Custom port and type a number." };
        var portCheck = parseWholeNumber(portText, 1, 65535, "Port");
        if (portCheck.error) return { error: "Port must be a whole number between 1 and 65535. Check the Port dropdown or the custom port box." };
        return { command: "Test-NetConnection -ComputerName " + psQuote(host) + " -Port " + portCheck.value };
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
  function wifiQrPayload(ssid, password, security, hidden) {
    function escWifi(s) {
      return String(s).replace(/([\\;,:"'])/g, "\\$1");
    }
    var sec = security === "open" ? "nopass" : (security === "WEP" ? "WEP" : "WPA");
    var out = "WIFI:T:" + sec + ";S:" + escWifi(ssid) + ";";
    if (sec !== "nopass") out += "P:" + escWifi(password) + ";";
    if (hidden) out += "H:true;";
    return out + ";";
  }

  /* ---------- IP converter and range expander ---------- */
  function ipConvert(input) {
    var text = String(input === null || input === undefined ? "" : input).trim();
    if (!text) return { error: "Enter an IPv4 address, a decimal number, a hex value like 0xC0A80101, or binary." };
    var n = null, kind = "";
    var asIp = ipToInt(text);
    if (asIp !== null) { n = asIp; kind = "IPv4 address"; }
    else if (/^0x[0-9a-fA-F]{1,8}$/.test(text)) { n = parseInt(text, 16) >>> 0; kind = "Hexadecimal"; }
    else if (/^[01]{8}(\.[01]{8}){3}$/.test(text)) {
      n = text.split(".").reduce(function (acc, part) { return acc * 256 + parseInt(part, 2); }, 0) >>> 0;
      kind = "Binary octets";
    } else if (/^[01]{32}$/.test(text)) { n = parseInt(text, 2) >>> 0; kind = "32-bit binary"; }
    else if (/^\d{1,10}$/.test(text)) {
      var dec = Number(text);
      if (dec > 4294967295) return { error: "That decimal number is larger than 4294967295, the biggest IPv4 value." };
      n = dec >>> 0; kind = "Decimal";
    } else if (/^::ffff:/i.test(text)) {
      var tail = text.slice(7);
      var tailIp = ipToInt(tail);
      if (tailIp !== null) { n = tailIp; kind = "IPv6 mapped address"; }
      else if (/^[0-9a-fA-F]{1,4}:[0-9a-fA-F]{1,4}$/.test(tail)) {
        var hp = tail.split(":");
        n = ((parseInt(hp[0], 16) << 16) | parseInt(hp[1], 16)) >>> 0;
        kind = "IPv6 mapped address";
      }
    }
    if (n === null) {
      return { error: "That does not look like an IPv4 address, decimal (0 to 4294967295), hex (0x followed by up to 8 hex digits), dotted binary, 32-bit binary, or an IPv6 mapped address like ::ffff:192.168.1.1." };
    }
    var octets = [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
    var hex = n.toString(16).toUpperCase().padStart(8, "0");
    return {
      inputKind: kind,
      ipv4: octets.join("."),
      decimal: String(n),
      hex: "0x" + hex,
      hexOctets: octets.map(function (o) { return o.toString(16).toUpperCase().padStart(2, "0"); }).join(":"),
      binary: octets.map(function (o) { return o.toString(2).padStart(8, "0"); }).join("."),
      binaryFlat: n.toString(2).padStart(32, "0"),
      ipv6Mapped: "::ffff:" + octets.join("."),
      ipv6MappedHex: "::ffff:" + hex.slice(0, 4).toLowerCase() + ":" + hex.slice(4).toLowerCase(),
      reverseDns: octets.slice().reverse().join(".") + ".in-addr.arpa",
      isPrivate: /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(octets.join(".")),
      isLoopback: octets[0] === 127,
      isLinkLocal: octets[0] === 169 && octets[1] === 254,
      isMulticast: octets[0] >= 224 && octets[0] <= 239
    };
  }
  function ipRangeToCidrs(startText, endText) {
    var start = ipToInt(String(startText || "").trim());
    var end = ipToInt(String(endText || "").trim());
    if (start === null || end === null) {
      return { error: "Enter both addresses as IPv4, for example 192.168.1.10 and 192.168.1.200." };
    }
    if (end < start) {
      return { error: "The end address is before the start address. Swap them, or check for a typing mistake." };
    }
    var blocks = [];
    var cur = start;
    while (cur <= end) {
      /* Largest aligned block starting at cur. */
      var maxSize = cur === 0 ? 4294967296 : (cur & -cur) >>> 0;
      if (maxSize === 0) maxSize = 4294967296;
      var remaining = end - cur + 1;
      while (maxSize > remaining) maxSize /= 2;
      var prefix = 32 - Math.log2(maxSize);
      blocks.push({
        cidr: intToIp(cur) + "/" + prefix,
        network: intToIp(cur),
        broadcast: intToIp((cur + maxSize - 1) >>> 0),
        prefix: prefix,
        addresses: maxSize
      });
      cur += maxSize;
      if (blocks.length > 64) break;
    }
    return { blocks: blocks, totalAddresses: end - start + 1,
      start: intToIp(start), end: intToIp(end) };
  }

  /* ---------- MAC vendor lookup (common OUI subset) ----------
     A curated subset of well known manufacturer prefixes. It is not
     the full IEEE registry, so an unknown result only means the
     prefix is not in this list. */
  var MAC_VENDORS = {
    "00000C":"Cisco","000142":"Cisco","000143":"Cisco","000163":"Cisco","000196":"Cisco",
    "0002B9":"Cisco","0003E3":"Cisco","000427":"Cisco","00049A":"Cisco","0005DC":"Cisco",
    "000628":"Cisco","0007B3":"Cisco","000821":"Cisco","000A8A":"Cisco","000B45":"Cisco",
    "000B46":"Cisco","000BBE":"Cisco","000C30":"Cisco","000C31":"Cisco","000C85":"Cisco",
    "000C86":"Cisco","000D28":"Cisco","000D29":"Cisco","000DBC":"Cisco","000DBD":"Cisco",
    "000E38":"Cisco","000E39":"Cisco","000E83":"Cisco","000E84":"Cisco","000ED7":"Cisco",
    "000ED8":"Cisco","000F23":"Cisco","000F24":"Cisco","000F34":"Cisco","000F35":"Cisco",
    "000F8F":"Cisco","000F90":"Cisco","000FF7":"Cisco","000FF8":"Cisco","001011":"Cisco",
    "001012":"Cisco","00107B":"Cisco","00107C":"Cisco","0010F6":"Cisco","0010F7":"Cisco",
    "00111B":"Cisco","00111C":"Cisco","00115C":"Cisco","00115D":"Cisco","001192":"Cisco",
    "001193":"Cisco","0011BB":"Cisco","0011BC":"Cisco","0011FF":"Cisco","001200":"Cisco",
    "001243":"Cisco","001244":"Cisco","00127F":"Cisco","001280":"Cisco","0012D9":"Cisco",
    "0012DA":"Cisco","001317":"Cisco","001318":"Cisco","00135F":"Cisco","001360":"Cisco",
    "0013C3":"Cisco","0013C4":"Cisco","001419":"Cisco","00141A":"Cisco","00146A":"Cisco",
    "00146B":"Cisco","0014A8":"Cisco","0014A9":"Cisco","0014F1":"Cisco","0014F2":"Cisco",
    "00152B":"Cisco","00152C":"Cisco","001562":"Cisco","001563":"Cisco","0015C6":"Cisco",
    "0015C7":"Cisco","0015FA":"Cisco","0015FB":"Cisco","00162A":"Cisco","001647":"Cisco",
    "001648":"Cisco","0016C7":"Cisco","0016C8":"Cisco","001709":"Cisco","00170A":"Cisco",
    "00175A":"Cisco","00175B":"Cisco","001794":"Cisco","001795":"Cisco","0017DF":"Cisco",
    "0017E0":"Cisco","001818":"Cisco","001819":"Cisco","001868":"Cisco","001869":"Cisco",
    "0018BA":"Cisco","0018BB":"Cisco","0018EF":"Cisco","0018F0":"Cisco","00192F":"Cisco",
    "001930":"Cisco","001956":"Cisco","001957":"Cisco","0019AA":"Cisco","0019AB":"Cisco",
    "0019E7":"Cisco","0019E8":"Cisco","001A2F":"Cisco","001A30":"Cisco","001AA1":"Cisco",
    "001AA2":"Cisco","001AE2":"Cisco","001AE3":"Cisco","001B0C":"Cisco","001B0D":"Cisco",
    "001B53":"Cisco","001B54":"Cisco","001BD4":"Cisco","001BD5":"Cisco","001C0E":"Cisco",
    "001C0F":"Cisco","001C57":"Cisco","001C58":"Cisco","001CB0":"Cisco","001CB1":"Cisco",
    "001CF6":"Cisco","001CF7":"Cisco","001D45":"Cisco","001D46":"Cisco","001D70":"Cisco",
    "001D71":"Cisco","001DA1":"Cisco","001DA2":"Cisco","001DE5":"Cisco","001DE6":"Cisco",
    "001E13":"Cisco","001E14":"Cisco","001E49":"Cisco","001E4A":"Cisco","001E7A":"Cisco",
    "001E7B":"Cisco","001EBD":"Cisco","001EBE":"Cisco","001EF6":"Cisco","001EF7":"Cisco",
    "001F26":"Cisco","001F27":"Cisco","001F6C":"Cisco","001F6D":"Cisco","001F9D":"Cisco",
    "001F9E":"Cisco","001FCA":"Cisco","001FCB":"Cisco","00200B":"Cisco","00200C":"Cisco",
    "002055":"Cisco","002056":"Cisco","002097":"Cisco","002098":"Cisco","0020D8":"Cisco",
    "0020D9":"Cisco","0021A0":"Cisco","0021A1":"Cisco","0021D7":"Cisco","0021D8":"Cisco",
    "002214":"Cisco","002215":"Cisco","002255":"Cisco","002256":"Cisco","002290":"Cisco",
    "002291":"Cisco","0022BD":"Cisco","0022BE":"Cisco","0022FA":"Cisco","0022FB":"Cisco",
    "002304":"Cisco","002305":"Cisco","002333":"Cisco","002334":"Cisco","00235D":"Cisco",
    "00235E":"Cisco","002398":"Cisco","002399":"Cisco","0023AC":"Cisco","0023AD":"Cisco",
    "0023EB":"Cisco","0023EC":"Cisco","00241B":"Cisco","00241C":"Cisco",
    "002455":"Cisco","002497":"Cisco","002498":"Cisco","0024C3":"Cisco","0024C4":"Cisco",
    "0024F7":"Cisco","0024F8":"Cisco","00252F":"Cisco","002530":"Cisco","002545":"Cisco",
    "002546":"Cisco","002583":"Cisco","002584":"Cisco","0025B4":"Cisco","0025B5":"Cisco",
    "0025EC":"Cisco","0025ED":"Cisco","002612":"Cisco","002613":"Cisco","002650":"Cisco",
    "002651":"Cisco","002698":"Cisco","002699":"Cisco","0026CA":"Cisco","0026CB":"Cisco",
    "000393":"Apple","000A27":"Apple","000A95":"Apple","001124":"Apple","001451":"Apple",
    "0016CB":"Apple","0017F2":"Apple","0019E3":"Apple","001B63":"Apple","001CB3":"Apple",
    "001D4F":"Apple","001E52":"Apple","001F5B":"Apple","001FF3":"Apple","0021E9":"Apple",
    "002241":"Apple","002312":"Apple","002332":"Apple","00236C":"Apple","0023DF":"Apple",
    "002436":"Apple","002500":"Apple","00254B":"Apple","0025BC":"Apple","002608":"Apple",
    "00264A":"Apple","0026B0":"Apple","0026BB":"Apple","3C0754":"Apple","402CF4":"Apple",
    "000C29":"VMware","005056":"VMware","000569":"VMware","001C14":"VMware",
    "080027":"Oracle VirtualBox","001C42":"Parallels","00163E":"Xen virtual machine",
    "525400":"QEMU or KVM virtual machine","00155D":"Microsoft Hyper-V",
    "0003FF":"Microsoft","000D3A":"Microsoft","00125A":"Microsoft","0017FA":"Microsoft",
    "001DD8":"Microsoft","002248":"Microsoft","0025AE":"Microsoft","281878":"Microsoft",
    "6045BD":"Microsoft","7C1E52":"Microsoft","985FD3":"Microsoft","BC8385":"Microsoft",
    "C83F26":"Microsoft",
    "B827EB":"Raspberry Pi Foundation","DCA632":"Raspberry Pi Foundation","E45F01":"Raspberry Pi Foundation",
    "00065B":"Dell","000874":"Dell","000BDB":"Dell","000D56":"Dell","001143":"Dell",
    "00123F":"Dell","001372":"Dell","001422":"Dell","0015C5":"Dell","001606":"Dell",
    "00188B":"Dell","0019B9":"Dell","001AA0":"Dell","001C23":"Dell","001D09":"Dell",
    "001E4F":"Dell","001F1F":"Dell","002170":"Dell","00219B":"Dell","002219":"Dell",
    "0023AE":"Dell","0024E8":"Dell","002564":"Dell","0026B9":"Dell","180373":"Dell",
    "1866DA":"Dell","3417EB":"Dell","44A842":"Dell","549F35":"Dell","5C260A":"Dell",
    "74867A":"Dell","782BCB":"Dell","842B2B":"Dell","90B11C":"Dell","A4BADB":"Dell",
    "B083FE":"Dell","BC305B":"Dell","C81F66":"Dell","D067E5":"Dell","D4AE52":"Dell",
    "E0DB55":"Dell","F01FAF":"Dell","F8BC12":"Dell",
    "0001E6":"HP","0002A5":"HP","0004EA":"HP","000802":"HP","00087D":"HP","000A57":"HP",
    "000BCD":"HP","000D9D":"HP","000E7F":"HP","001083":"HP","00110A":"HP","001279":"HP",
    "001321":"HP","001438":"HP","001560":"HP","001635":"HP","001708":"HP","001871":"HP",
    "0018FE":"HP","0019BB":"HP","001A4B":"HP","001B78":"HP","001CC4":"HP","001E0B":"HP",
    "001F29":"HP","00215A":"HP","002264":"HP","00237D":"HP","002481":"HP","0025B3":"HP",
    "002655":"HP","2C59E5":"HP","3CD92B":"HP","5C8A38":"HP","645106":"HP","6C3BE5":"HP",
    "705A0F":"HP","78E7D1":"HP","80C16E":"HP","9457A5":"HP","9C8E99":"HP","A0481C":"HP",
    "B4B52F":"HP","C8CBB8":"HP","D89D67":"HP","E4115B":"HP","EC8EB5":"HP","F4CE46":"HP",
    "0002B3":"Intel","000347":"Intel","000423":"Intel","000CF1":"Intel","000E0C":"Intel",
    "001111":"Intel","0012F0":"Intel","001320":"Intel","0013CE":"Intel","0013E8":"Intel",
    "001517":"Intel","0015B7":"Intel","0015F2":"Intel","00163F":"Intel","001676":"Intel",
    "0016EA":"Intel","0016EB":"Intel","0016F0":"Intel","0017C4":"Intel","0017C5":"Intel",
    "0018DE":"Intel","0018F8":"Intel","00191D":"Intel","001921":"Intel","0019D1":"Intel",
    "001A4D":"Intel","001B21":"Intel","001B38":"Intel","001B77":"Intel","001CBE":"Intel",
    "001CC0":"Intel","001E64":"Intel","001E65":"Intel",
    "001E67":"Intel","001F3B":"Intel","001F3C":"Intel","001F3F":"Intel",
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    "00E04C":"Realtek","001018":"Broadcom","00037F":"Qualcomm Atheros",
    "000AEB":"TP-Link","001478":"TP-Link","0019E0":"TP-Link","001D0F":"TP-Link",
    "002127":"TP-Link","0023CD":"TP-Link","002586":"TP-Link","002719":"TP-Link",
    "10FEED":"TP-Link","14CC20":"TP-Link","18A6F7":"TP-Link","1C3BF3":"TP-Link",
    "30B5C2":"TP-Link","50C7BF":"TP-Link","54C80F":"TP-Link","60E327":"TP-Link",
    "647002":"TP-Link","6C5AB0":"TP-Link","74DA38":"TP-Link","90F652":"TP-Link",
    "98DAC4":"TP-Link","A0F3C1":"TP-Link","AC84C6":"TP-Link","B04E26":"TP-Link",
    "C025E9":"TP-Link","C46E1F":"TP-Link","D807B6":"TP-Link","E005C5":"TP-Link",
    "E894F6":"TP-Link","EC086B":"TP-Link","EC172F":"TP-Link","F4EC38":"TP-Link",
    "F81A67":"TP-Link","FCD733":"TP-Link",
    "00095B":"Netgear","000FB5":"Netgear","00146C":"Netgear","00184D":"Netgear",
    "001B2F":"Netgear","001E2A":"Netgear","00223F":"Netgear","0024B2":"Netgear",
    "0026F2":"Netgear","04A151":"Netgear","100C6B":"Netgear","200CC8":"Netgear",
    "204E7F":"Netgear","28C68E":"Netgear","2C3033":"Netgear","30469A":"Netgear",
    "3C3786":"Netgear","405D82":"Netgear","4494FC":"Netgear","4C60DE":"Netgear",
    "6CB0CE":"Netgear","744401":"Netgear","841B5E":"Netgear","8C3BAD":"Netgear",
    "9C3DCF":"Netgear","A00460":"Netgear","A040A0":"Netgear","A42BB0":"Netgear",
    "B07FB9":"Netgear","B0B98A":"Netgear","C03F0E":"Netgear","C0FFD4":"Netgear",
    "CC40D0":"Netgear","E0469A":"Netgear","E091F5":"Netgear","E4F4C6":"Netgear",
    "F87394":"Netgear",
    "00156D":"Ubiquiti","002722":"Ubiquiti","0418D6":"Ubiquiti","18E829":"Ubiquiti",
    "24A43C":"Ubiquiti","44D9E7":"Ubiquiti","68D79A":"Ubiquiti","7483C2":"Ubiquiti",
    "788A20":"Ubiquiti","802AA8":"Ubiquiti","B4FBE4":"Ubiquiti","D021F9":"Ubiquiti",
    "DC9FDB":"Ubiquiti","E063DA":"Ubiquiti","F09FC2":"Ubiquiti","F492BF":"Ubiquiti",
    "FCECDA":"Ubiquiti",
    "000C42":"MikroTik","18FD74":"MikroTik","2CC81B":"MikroTik","488F5A":"MikroTik",
    "4C5E0C":"MikroTik","64D154":"MikroTik","6C3B6B":"MikroTik","744D28":"MikroTik",
    "789A18":"MikroTik","8868DD":"MikroTik","B869F4":"MikroTik","C4AD34":"MikroTik",
    "CC2DE0":"MikroTik","D401C3":"MikroTik","DC2C6E":"MikroTik","E48D8C":"MikroTik",
    "000B86":"Aruba","001A1E":"Aruba","186472":"Aruba","204C03":"Aruba","24DEC6":"Aruba",
    "40E3D6":"Aruba","6CF37F":"Aruba","84D47E":"Aruba","94B40F":"Aruba","9C1C12":"Aruba",
    "ACA31E":"Aruba","B45D50":"Aruba","D0C789":"Aruba","D8C7C8":"Aruba","F05C19":"Aruba",
    "001392":"Ruckus","001D2E":"Ruckus","002482":"Ruckus","2C5D93":"Ruckus",
    "58B633":"Ruckus","6CAAB3":"Ruckus","743E2B":"Ruckus","84183A":"Ruckus",
    "94F665":"Ruckus","AC6706":"Ruckus","C08ADE":"Ruckus","C4108A":"Ruckus",
    "D468BA":"Ruckus","EC8CA2":"Ruckus",
    "0007AB":"Samsung","000918":"Samsung","001247":"Samsung","001377":"Samsung",
    "0015B9":"Samsung","001632":"Samsung","00166B":"Samsung","0016DB":"Samsung",
    "0017C9":"Samsung","0017D5":"Samsung","0018AF":"Samsung","001A8A":"Samsung",
    "001B98":"Samsung","001C43":"Samsung","001D25":"Samsung","001DF6":"Samsung",
    "001E7D":"Samsung","001EE1":"Samsung","001FCC":"Samsung","001FCD":"Samsung",
    "002119":"Samsung","00214C":"Samsung","0021D1":"Samsung","0021D2":"Samsung",
    "002339":"Samsung","00233A":"Samsung","0023D6":"Samsung","0023D7":"Samsung",
    "002454":"Samsung","002490":"Samsung","002491":"Samsung","0024E9":"Samsung",
    "002566":"Samsung","002567":"Samsung","002637":"Samsung","00265D":"Samsung",
    "3C5AB4":"Google","546009":"Google","94EB2C":"Google","F4F5D8":"Google","F88FCA":"Google",
    "00FC8B":"Amazon","0C47C9":"Amazon","34D270":"Amazon","40B4CD":"Amazon",
    "44650D":"Amazon","4CEFC0":"Amazon","6854FD":"Amazon","747548":"Amazon",
    "78E103":"Amazon","84D6D0":"Amazon","A002DC":"Amazon","AC63BE":"Amazon",
    "B47C9C":"Amazon","CC9EA2":"Amazon","F0272D":"Amazon","FCA183":"Amazon","FC65DE":"Amazon",
    "240AC4":"Espressif","246F28":"Espressif","30AEA4":"Espressif","3C71BF":"Espressif",
    "545AA6":"Espressif","5CCF7F":"Espressif","600194":"Espressif","68C63A":"Espressif",
    "7C9EBD":"Espressif","840D8E":"Espressif","84F3EB":"Espressif","8CAAB5":"Espressif",
    "9097D5":"Espressif","94B97E":"Espressif","A4CF12":"Espressif","AC67B2":"Espressif",
    "B4E62D":"Espressif","BCDDC2":"Espressif","C44F33":"Espressif","CC50E3":"Espressif",
    "D8A01D":"Espressif","DC4F22":"Espressif","E09806":"Espressif","E868E7":"Espressif",
    "ECFABC":"Espressif","F008D1":"Espressif","F4CFA2":"Espressif",
    "000E58":"Sonos","347E5C":"Sonos","48A6B8":"Sonos","542A1B":"Sonos",
    "5CAAFD":"Sonos","7828CA":"Sonos","949F3E":"Sonos","B8E937":"Sonos","F0F6C1":"Sonos",
    "00061B":"Lenovo","00096B":"Lenovo","000D60":"Lenovo","0012FE":"Lenovo",
    "001641":"Lenovo","001A6B":"Lenovo",
    "001C25":"Lenovo","001D72":"Lenovo","001E37":"Lenovo",
    "001F16":"Lenovo","002186":"Lenovo","002243":"Lenovo",
    "002318":"Lenovo","00247E":"Lenovo","0025D3":"Lenovo","00262D":"Lenovo",
    "28D244":"Lenovo","3C970E":"Lenovo","4437E6":"Lenovo","485A3F":"Lenovo",
    "54EE75":"Lenovo","5CF938":"Lenovo","606BBD":"Lenovo","68F728":"Lenovo",
    "6C8814":"Lenovo","70723C":"Lenovo","782B46":"Lenovo","80FA5B":"Lenovo",
    "8C1645":"Lenovo","90004E":"Lenovo","98FA9B":"Lenovo","A0369F":"Lenovo",
    "A48CDB":"Lenovo","AC7BA1":"Lenovo","B4B676":"Lenovo","C85B76":"Lenovo",
    "CC3D82":"Lenovo","D43D7E":"Lenovo","E09467":"Lenovo","E4A7A0":"Lenovo",
    "EC2E98":"Lenovo","F0DEF1":"Lenovo","F85971":"Lenovo"
  };
  function macVendorLookup(input) {
    var bytes = parseMac(String(input || "").trim());
    if (!bytes) {
      return { error: "Enter a MAC address with 12 hex digits, in colon, hyphen, Cisco dotted or plain style." };
    }
    var f = formatMac(bytes);
    var oui = f.plain.slice(0, 6).toUpperCase();
    var vendor = MAC_VENDORS[oui] || null;
    var note = "";
    if (f.locallyAdministered) {
      note = "This address is locally administered, so the prefix was set by software (a virtual machine, a container, or privacy randomisation on a phone or laptop) and does not identify a manufacturer. " +
        (oui === "024200" || f.plain.indexOf("0242") === 0
          ? "The 02:42 start is the pattern Docker uses for container interfaces."
          : "That is why vendor lookup often fails on modern phones and laptops.");
    } else if (!vendor) {
      note = "This prefix is not in the common-vendor list built into this page. That does not mean the address is fake. The full IEEE registry has far more prefixes than any single page should carry.";
    }
    return {
      mac: f.colon.toUpperCase(), oui: oui.replace(/(..)(..)(..)/, "$1:$2:$3"),
      vendor: vendor, known: !!vendor,
      type: (f.multicast ? "Multicast" : "Unicast") + ", " +
        (f.locallyAdministered ? "locally administered" : "globally administered"),
      note: note,
      tableSize: Object.keys(MAC_VENDORS).length
    };
  }

  /* ---------- YAML subset parser and emitter ----------
     Supports the YAML most config files use: nested mappings, lists,
     lists of mappings, plain/quoted scalars, numbers, booleans, null,
     flow lists and maps, block scalars (| and >), and comments.
     Anchors, aliases, tags, merge keys and multiple documents are
     rejected with a clear message instead of being guessed at. */
  function yamlError(line, message) {
    return { error: "Line " + line + ": " + message };
  }
  function yamlStripComment(text) {
    var inS = false, inD = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (inS) { if (c === "'") inS = false; }
      else if (inD) { if (c === "\\") i++; else if (c === '"') inD = false; }
      else if (c === "'") inS = true;
      else if (c === '"') inD = true;
      else if (c === "#" && (i === 0 || /\s/.test(text[i - 1]))) return text.slice(0, i).replace(/\s+$/, "");
    }
    return text.replace(/\s+$/, "");
  }
  function yamlScalar(text, line) {
    var t = text.trim();
    if (t === "" || t === "~" || /^(null|Null|NULL)$/.test(t)) return { value: null };
    if (/^(true|True|TRUE)$/.test(t)) return { value: true };
    if (/^(false|False|FALSE)$/.test(t)) return { value: false };
    if (/^[&*!|>@`]/.test(t) || /<<\s*:/.test(t)) {
      return yamlError(line, "anchors, aliases, tags and merge keys are not supported by this converter. Replace them with the plain value first.");
    }
    if (t[0] === '"') {
      try { return { value: JSON.parse(t) }; }
      catch (e) { return yamlError(line, "that double quoted string is not closed or has a bad escape."); }
    }
    if (t[0] === "'") {
      if (t.length < 2 || t[t.length - 1] !== "'") return yamlError(line, "that single quoted string is not closed.");
      return { value: t.slice(1, -1).replace(/''/g, "'") };
    }
    if (t[0] === "[" || t[0] === "{") return yamlFlow(t, line);
    if (/^-?(0|[1-9]\d*)$/.test(t)) return { value: Number(t) };
    if (/^-?(\d+\.\d*|\.\d+|\d+)([eE][-+]?\d+)$/.test(t) || /^-?\d+\.\d+$/.test(t)) return { value: Number(t) };
    if (/^0x[0-9a-fA-F]+$/.test(t)) return { value: parseInt(t, 16) };
    if (/^0o[0-7]+$/.test(t)) return { value: parseInt(t.slice(2), 8) };
    if (/^[-+]?\.(inf|Inf|INF)$/.test(t) || /^\.(nan|NaN|NAN)$/.test(t)) {
      return yamlError(line, "infinity and NaN have no JSON equivalent, so they cannot be converted.");
    }
    return { value: t };
  }
  function yamlFlow(text, line) {
    /* Flow collections: [a, b] and {k: v}. Split on top level commas. */
    var open = text[0], close = open === "[" ? "]" : "}";
    if (text[text.length - 1] !== close) {
      return yamlError(line, "that flow " + (open === "[" ? "list" : "map") + " is not closed on the same line. Multi line flow collections are not supported.");
    }
    var inner = text.slice(1, -1).trim();
    if (!inner) return { value: open === "[" ? [] : {} };
    var parts = [], depth = 0, inS = false, inD = false, start = 0;
    for (var i = 0; i < inner.length; i++) {
      var c = inner[i];
      if (inS) { if (c === "'") inS = false; }
      else if (inD) { if (c === "\\") i++; else if (c === '"') inD = false; }
      else if (c === "'") inS = true;
      else if (c === '"') inD = true;
      else if (c === "[" || c === "{") depth++;
      else if (c === "]" || c === "}") depth--;
      else if (c === "," && depth === 0) { parts.push(inner.slice(start, i)); start = i + 1; }
    }
    parts.push(inner.slice(start));
    if (open === "[") {
      var arr = [];
      for (var a = 0; a < parts.length; a++) {
        var item = yamlScalar(parts[a], line);
        if (item.error) return item;
        arr.push(item.value);
      }
      return { value: arr };
    }
    var obj = {};
    for (var b = 0; b < parts.length; b++) {
      var kv = yamlSplitKey(parts[b]);
      if (!kv) return yamlError(line, "expected key: value inside the flow map.");
      var val = yamlScalar(kv[1], line);
      if (val.error) return val;
      obj[kv[0]] = val.value;
    }
    return { value: obj };
  }
  function yamlSplitKey(text) {
    /* Returns [key, rest] when text starts with a mapping key. */
    var t = text.replace(/^\s+/, "");
    if (!t) return null;
    if (t[0] === '"' || t[0] === "'") {
      var quote = t[0], i = 1;
      while (i < t.length) {
        if (quote === '"' && t[i] === "\\") { i += 2; continue; }
        if (t[i] === quote) {
          if (quote === "'" && t[i + 1] === "'") { i += 2; continue; }
          break;
        }
        i++;
      }
      if (i >= t.length) return null;
      var after = t.slice(i + 1);
      var m = after.match(/^\s*:(?:\s+(.*)|\s*)$/);
      if (!m) return null;
      var keyParsed = yamlScalar(t.slice(0, i + 1), 0);
      if (keyParsed.error) return null;
      return [String(keyParsed.value), m[1] === undefined ? "" : m[1]];
    }
    var depth = 0, inS = false, inD = false;
    for (var j = 0; j < t.length; j++) {
      var c = t[j];
      if (inS) { if (c === "'") inS = false; }
      else if (inD) { if (c === "\\") j++; else if (c === '"') inD = false; }
      else if (c === "'") inS = true;
      else if (c === '"') inD = true;
      else if (c === "[" || c === "{") depth++;
      else if (c === "]" || c === "}") depth--;
      else if (c === ":" && depth === 0 && (j === t.length - 1 || /\s/.test(t[j + 1]))) {
        var key = t.slice(0, j).trim();
        if (!key) return null;
        if (key === "<<") return ["<<", t.slice(j + 1).trim()];
        return [key, t.slice(j + 1).trim()];
      }
    }
    return null;
  }
  function parseYaml(text) {
    var rawLines = String(text === null || text === undefined ? "" : text).split(/\r\n|\r|\n/);
    var lines = [];
    for (var i = 0; i < rawLines.length; i++) {
      var raw = rawLines[i];
      if (/\t/.test(raw.replace(/"[^"]*"|'[^']*'/g, ""))) {
        return yamlError(i + 1, "tabs are not allowed for YAML indentation. Replace them with spaces.");
      }
      var stripped = yamlStripComment(raw);
      if (!stripped.trim()) continue;
      if (/^---(\s|$)/.test(stripped.trim())) {
        if (lines.length) return yamlError(i + 1, "multiple YAML documents (---) are not supported. Convert one document at a time.");
        continue;
      }
      if (/^\.\.\.(\s|$)/.test(stripped.trim())) continue;
      var indent = stripped.match(/^ */)[0].length;
      lines.push({ indent: indent, text: stripped.slice(indent), line: i + 1, raw: raw });
    }
    if (!lines.length) return { error: "Paste some YAML first." };
    var pos = 0;
    function peek() { return pos < lines.length ? lines[pos] : null; }
    function parseBlock(minIndent) {
      var first = peek();
      if (!first || first.indent < minIndent) return { value: null };
      var indent = first.indent;
      if (first.text === "-" || first.text.indexOf("- ") === 0) return parseList(indent);
      if (yamlSplitKey(first.text)) return parseMap(indent);
      /* A lone scalar document. */
      pos++;
      var scalar = yamlScalar(first.text, first.line);
      if (scalar.error) return scalar;
      var extra = peek();
      if (extra && extra.indent >= indent) {
        return yamlError(extra.line, "unexpected content after a plain value. Check the indentation.");
      }
      return scalar;
    }
    function parseMap(indent) {
      var obj = {};
      while (true) {
        var cur = peek();
        if (!cur || cur.indent < indent) break;
        if (cur.indent > indent) {
          return yamlError(cur.line, "this line is indented more than the keys above it. Line the keys up in the same column.");
        }
        var kv = yamlSplitKey(cur.text);
        if (!kv) return yamlError(cur.line, "expected a key followed by a colon, like name: value.");
        if (kv[0] === "<<") {
          return yamlError(cur.line, "merge keys (<<) and anchors are not supported by this converter. Replace them with the plain values first.");
        }
        pos++;
        var rest = kv[1];
        if (rest === "|" || rest === ">" || /^[|>][+-]?\d*$/.test(rest)) {
          var block = parseBlockScalar(cur, rest);
          if (block.error) return block;
          obj[kv[0]] = block.value;
        } else if (rest !== "") {
          if (/^[&*!]/.test(rest)) {
            return yamlError(cur.line, "anchors, aliases and tags are not supported by this converter. Replace them with the plain value first.");
          }
          var scalar = yamlScalar(rest, cur.line);
          if (scalar.error) return scalar;
          obj[kv[0]] = scalar.value;
        } else {
          var next = peek();
          if (!next || next.indent < indent ||
              (next.indent === indent && !(next.text === "-" || next.text.indexOf("- ") === 0))) {
            obj[kv[0]] = null;
          } else if (next.indent === indent) {
            /* A list may sit at the same indent as its parent key. */
            var listVal = parseList(indent);
            if (listVal.error) return listVal;
            obj[kv[0]] = listVal.value;
          } else {
            var nested = parseBlock(indent + 1);
            if (nested.error) return nested;
            obj[kv[0]] = nested.value;
          }
        }
      }
      return { value: obj };
    }
    function parseList(indent) {
      var arr = [];
      while (true) {
        var cur = peek();
        if (!cur || cur.indent !== indent) break;
        if (!(cur.text === "-" || cur.text.indexOf("- ") === 0)) break;
        var itemText = cur.text === "-" ? "" : cur.text.slice(2);
        var itemIndent = indent + 2;
        if (itemText === "") {
          pos++;
          var next = peek();
          if (!next || next.indent <= indent) arr.push(null);
          else {
            var nested = parseBlock(indent + 1);
            if (nested.error) return nested;
            arr.push(nested.value);
          }
        } else if (yamlSplitKey(itemText)) {
          /* List of mappings: rewrite this line as a map line at itemIndent. */
          lines[pos] = { indent: itemIndent, text: itemText, line: cur.line, raw: cur.raw };
          var mapVal = parseMap(itemIndent);
          if (mapVal.error) return mapVal;
          arr.push(mapVal.value);
        } else if (itemText === "-" || itemText.indexOf("- ") === 0) {
          lines[pos] = { indent: itemIndent, text: itemText, line: cur.line, raw: cur.raw };
          var listVal = parseList(itemIndent);
          if (listVal.error) return listVal;
          arr.push(listVal.value);
        } else {
          pos++;
          if (itemText === "|" || itemText === ">" || /^[|>][+-]?\d*$/.test(itemText)) {
            var block = parseBlockScalar(cur, itemText);
            if (block.error) return block;
            arr.push(block.value);
          } else {
            var scalar = yamlScalar(itemText, cur.line);
            if (scalar.error) return scalar;
            arr.push(scalar.value);
          }
        }
      }
      return { value: arr };
    }
    function parseBlockScalar(parentLine, indicator) {
      /* Consume following lines from the raw source by line number so
         blank lines and comment-looking text inside the block survive. */
      var folded = indicator[0] === ">";
      var chomp = indicator.indexOf("-") !== -1 ? "strip"
        : indicator.indexOf("+") !== -1 ? "keep" : "clip";
      var collected = [];
      var blockIndent = null;
      var startLine = parentLine.line; /* 1 based; rawLines index = line */
      var idx = startLine;
      /* Skip ahead in the parsed-lines stream past consumed block lines. */
      var lastConsumedLine = parentLine.line;
      while (idx < rawLines.length) {
        var raw = rawLines[idx];
        if (!raw.trim()) { collected.push(""); idx++; lastConsumedLine = idx; continue; }
        var ind = raw.match(/^ */)[0].length;
        if (blockIndent === null) {
          if (ind <= parentLine.indent) break;
          blockIndent = ind;
        }
        if (ind < blockIndent) break;
        collected.push(raw.slice(blockIndent));
        idx++;
        lastConsumedLine = idx;
      }
      while (peek() && peek().line <= lastConsumedLine) pos++;
      while (collected.length && collected[collected.length - 1] === "") collected.pop();
      var body;
      if (folded) {
        body = collected.join("\n").replace(/([^\n])\n(?=[^\n])/g, "$1 ");
      } else {
        body = collected.join("\n");
      }
      if (chomp === "clip" && body) body += "\n";
      if (chomp === "keep" && body) body += "\n";
      return { value: body };
    }
    var result = parseBlock(0);
    if (result.error) return result;
    var leftover = peek();
    if (leftover) {
      return yamlError(leftover.line, "this line does not line up with the structure above it. Check the indentation.");
    }
    return result;
  }
  function yamlNeedsQuotes(s) {
    if (s === "") return true;
    if (/^\s|\s$/.test(s)) return true;
    if (/^(true|false|null|~|yes|no|on|off)$/i.test(s)) return true;
    if (/^-?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(s)) return true;
    if (/:(\s|$)|\s#|[\[\]{}&*!|>'"%@`,]/.test(s)) return true;
    if (/^[-?:]($|\s)/.test(s)) return true;
    if (/[\n\r\t]/.test(s)) return true;
    return false;
  }
  function toYaml(value, indent) {
    indent = indent || 0;
    var pad = "  ".repeat(indent);
    if (value === null || value === undefined) return "null";
    if (typeof value === "boolean" || typeof value === "number") return String(value);
    if (typeof value === "string") {
      if (value.indexOf("\n") !== -1 && !/[\t]/.test(value)) {
        var lines = value.replace(/\n$/, "").split("\n");
        return "|\n" + lines.map(function (l) { return pad + "  " + l; }).join("\n");
      }
      return yamlNeedsQuotes(value) ? JSON.stringify(value) : value;
    }
    if (Array.isArray(value)) {
      if (!value.length) return "[]";
      return value.map(function (item) {
        if (item !== null && typeof item === "object") {
          var rendered = toYaml(item, indent + 1);
          var renderedLines = rendered.split("\n");
          renderedLines[0] = pad + "- " + renderedLines[0].replace(/^\s+/, "");
          return renderedLines.join("\n");
        }
        return pad + "- " + toYaml(item, indent + 1);
      }).join("\n");
    }
    var keys = Object.keys(value);
    if (!keys.length) return "{}";
    return keys.map(function (key) {
      var v = value[key];
      var renderedKey = yamlNeedsQuotes(key) ? JSON.stringify(key) : key;
      if (v !== null && typeof v === "object") {
        if (Array.isArray(v) && !v.length) return pad + renderedKey + ": []";
        if (!Array.isArray(v) && !Object.keys(v).length) return pad + renderedKey + ": {}";
        if (Array.isArray(v)) {
          return pad + renderedKey + ":\n" + toYaml(v, indent);
        }
        return pad + renderedKey + ":\n" + toYaml(v, indent + 1);
      }
      if (typeof v === "string" && v.indexOf("\n") !== -1) {
        return pad + renderedKey + ": " + toYaml(v, indent);
      }
      return pad + renderedKey + ": " + toYaml(v, indent + 1);
    }).join("\n");
  }
  function yamlToJson(text) {
    var parsed = parseYaml(text);
    if (parsed.error) return parsed;
    return { value: parsed.value, json: JSON.stringify(parsed.value, null, 2) };
  }
  function jsonToYaml(text) {
    var value;
    try { value = JSON.parse(String(text || "")); }
    catch (e) { return { error: "That is not valid JSON. " + e.message }; }
    return { value: value, yaml: toYaml(value, 0) + "\n" };
  }

  /* ---------- JSON to CSV ---------- */
  function csvEscape(value, delimiter) {
    var s = value === null || value === undefined ? "" : String(value);
    if (typeof value === "string" && /^\s*[=+\-@\t\r]/.test(s)) s = "'" + s;
    if (s.indexOf(delimiter) !== -1 || /["\n\r]/.test(s)) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }
  function flattenObject(obj, prefix, out) {
    Object.keys(obj).forEach(function (key) {
      var path = prefix ? prefix + "." + key : key;
      var v = obj[key];
      if (v !== null && typeof v === "object" && !Array.isArray(v)) {
        flattenObject(v, path, out);
      } else if (Array.isArray(v)) {
        out[path] = v.map(function (item) {
          return item !== null && typeof item === "object" ? JSON.stringify(item) : String(item === null ? "" : item);
        }).join("; ");
      } else {
        out[path] = v;
      }
    });
    return out;
  }
  function jsonToCsv(text, options) {
    options = options || {};
    var delimiter = options.delimiter || ",";
    var flatten = options.flatten !== false;
    var value;
    try { value = JSON.parse(String(text || "")); }
    catch (e) { return { error: "That is not valid JSON. " + e.message }; }
    var rowsIn;
    if (Array.isArray(value)) rowsIn = value;
    else if (value !== null && typeof value === "object") rowsIn = [value];
    else return { error: "CSV needs a JSON array of objects, or a single object. A lone " +
      (value === null ? "null" : typeof value) + " has no columns." };
    if (!rowsIn.length) return { error: "That array is empty, so there are no rows or columns to write." };
    var flatRows = rowsIn.map(function (row) {
      if (row === null || typeof row !== "object" || Array.isArray(row)) {
        return { value: row };
      }
      if (flatten) return flattenObject(row, "", {});
      var out = {};
      Object.keys(row).forEach(function (key) {
        var v = row[key];
        out[key] = v !== null && typeof v === "object" ? JSON.stringify(v) : v;
      });
      return out;
    });
    var headers = [];
    flatRows.forEach(function (row) {
      Object.keys(row).forEach(function (key) {
        if (headers.indexOf(key) === -1) headers.push(key);
      });
    });
    var lines = [headers.map(function (h) { return csvEscape(h, delimiter); }).join(delimiter)];
    flatRows.forEach(function (row) {
      lines.push(headers.map(function (h) {
        return csvEscape(Object.prototype.hasOwnProperty.call(row, h) ? row[h] : "", delimiter);
      }).join(delimiter));
    });
    return { csv: lines.join("\n") + "\n", headers: headers, rowCount: flatRows.length };
  }

  /* ---------- List converter ---------- */
  function convertList(text, options) {
    options = options || {};
    var raw = String(text === null || text === undefined ? "" : text);
    var items;
    if (options.splitBy === "comma") items = raw.split(",");
    else if (options.splitBy === "semicolon") items = raw.split(";");
    else if (options.splitBy === "tab") items = raw.split("\t");
    else items = raw.split(/\r\n|\r|\n/);
    if (options.trim !== false) items = items.map(function (s) { return s.trim(); });
    if (options.removeEmpty !== false) items = items.filter(function (s) { return s !== ""; });
    if (options.caseMode === "lower") items = items.map(function (s) { return s.toLowerCase(); });
    else if (options.caseMode === "upper") items = items.map(function (s) { return s.toUpperCase(); });
    else if (options.caseMode === "title") {
      items = items.map(function (s) {
        return s.toLowerCase().replace(/\b\w/g, function (c) { return c.toUpperCase(); });
      });
    }
    if (options.dedupe) {
      var seen = {}, deduped = [];
      items.forEach(function (s) {
        var key = options.dedupeCaseInsensitive ? s.toLowerCase() : s;
        if (!seen[key]) { seen[key] = true; deduped.push(s); }
      });
      items = deduped;
    }
    if (options.sort === "asc" || options.sort === "desc") {
      var numeric = items.every(function (s) { return /^-?\d+(\.\d+)?$/.test(s); });
      items = items.slice().sort(function (a, b) {
        var cmp = numeric ? Number(a) - Number(b)
          : a.toLowerCase().localeCompare(b.toLowerCase());
        return options.sort === "asc" ? cmp : -cmp;
      });
    }
    if (options.reverse) items = items.slice().reverse();
    var prefix = options.prefix || "", suffix = options.suffix || "";
    if (options.quote) { prefix = '"' + prefix; suffix = suffix + '"'; }
    var decorated = items.map(function (s) { return prefix + s + suffix; });
    var joiner = options.joinBy === "comma" ? ", "
      : options.joinBy === "commaNoSpace" ? ","
      : options.joinBy === "semicolon" ? "; "
      : options.joinBy === "space" ? " "
      : options.joinBy === "tab" ? "\t"
      : "\n";
    return { items: items, output: decorated.join(joiner), count: items.length };
  }

  /* ---------- URL parser and Outlook SafeLink decoder ---------- */
  function parseUrlParts(input) {
    var text = String(input === null || input === undefined ? "" : input).trim();
    if (!text) return { error: "Paste a URL first." };
    var candidate = text;
    if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate)) candidate = "https://" + candidate;
    var url;
    try { url = new URL(candidate); }
    catch (e) {
      return { error: "That does not parse as a URL. Check for spaces or missing parts, and include the host, like example.com/path." };
    }
    var params = [];
    url.searchParams.forEach(function (value, key) { params.push([key, value]); });
    var isSafelink = /(^|\.)safelinks\.protection\.outlook\.com$/i.test(url.hostname);
    var original = null;
    if (isSafelink) {
      original = url.searchParams.get("url");
    }
    var warnings = [];
    if (url.username || url.password) {
      warnings.push("This URL contains a username or password before the host. That is a classic phishing trick: the real host is " + url.hostname + ", not the text before the @ sign.");
    }
    if (/^xn--/i.test(url.hostname) || url.hostname.split(".").some(function (p) { return /^xn--/i.test(p); })) {
      warnings.push("The host uses punycode (xn--), which can hide look-alike letters from another alphabet. Check the real domain carefully before signing in.");
    }
    if (url.protocol === "http:") {
      warnings.push("This link uses plain http, so anything you type on that page can be read in transit. Prefer the https version.");
    }
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(url.hostname)) {
      warnings.push("The host is a raw IP address instead of a name. Legitimate sign-in pages rarely do this.");
    }
    return {
      href: url.href, protocol: url.protocol.replace(/:$/, ""),
      host: url.host, hostname: url.hostname,
      port: url.port || "(default for " + url.protocol.replace(/:$/, "") + ")",
      path: url.pathname || "/",
      query: url.search ? url.search.slice(1) : "",
      params: params,
      hash: url.hash ? url.hash.slice(1) : "",
      username: url.username || "", hasPassword: !!url.password,
      origin: url.origin,
      isSafelink: isSafelink,
      safelinkOriginal: original,
      warnings: warnings
    };
  }

  /* ---------- User agent parser ---------- */
  function parseUserAgent(ua) {
    var text = String(ua === null || ua === undefined ? "" : ua).trim();
    if (!text) return { error: "Paste a user agent string, or use the button to read this device." };
    var browser = "Unknown browser", browserVersion = "";
    var rules = [
      [/Edg(?:e|A|iOS)?\/([\d.]+)/, "Microsoft Edge"],
      [/OPR\/([\d.]+)/, "Opera"],
      [/SamsungBrowser\/([\d.]+)/, "Samsung Internet"],
      [/YaBrowser\/([\d.]+)/, "Yandex Browser"],
      [/Vivaldi\/([\d.]+)/, "Vivaldi"],
      [/Brave\/([\d.]+)/, "Brave"],
      [/CriOS\/([\d.]+)/, "Chrome on iOS"],
      [/FxiOS\/([\d.]+)/, "Firefox on iOS"],
      [/Chrome\/([\d.]+)/, "Google Chrome"],
      [/Chromium\/([\d.]+)/, "Chromium"],
      [/Firefox\/([\d.]+)/, "Mozilla Firefox"],
      [/Version\/([\d.]+).*Safari\//, "Apple Safari"],
      [/MSIE ([\d.]+)/, "Internet Explorer"],
      [/Trident\/.*rv:([\d.]+)/, "Internet Explorer"]
    ];
    for (var i = 0; i < rules.length; i++) {
      var m = text.match(rules[i][0]);
      if (m) { browser = rules[i][1]; browserVersion = m[1]; break; }
    }
    var os = "Unknown operating system", osVersion = "";
    var win = text.match(/Windows NT ([\d.]+)/);
    var winNames = { "10.0": "Windows 10 or 11", "6.3": "Windows 8.1", "6.2": "Windows 8",
      "6.1": "Windows 7", "6.0": "Windows Vista", "5.1": "Windows XP" };
    var android = text.match(/Android[ /]([\d.]+)?/);
    var ios = text.match(/(?:iPhone|iPad|iPod).*OS ([\d_]+)/);
    var mac = text.match(/Mac OS X ([\d_]+)/);
    if (win) { os = winNames[win[1]] || "Windows"; osVersion = "NT " + win[1]; }
    else if (android) { os = "Android"; osVersion = android[1] || ""; }
    else if (ios) { os = /iPad/.test(text) ? "iPadOS" : "iOS"; osVersion = ios[1].replace(/_/g, "."); }
    else if (/CrOS/.test(text)) { os = "ChromeOS"; }
    else if (mac) { os = "macOS"; osVersion = mac[1].replace(/_/g, "."); }
    else if (/Linux/.test(text)) { os = "Linux"; }
    var device = "Desktop or laptop";
    if (/iPhone|iPod/.test(text)) device = "iPhone";
    else if (/iPad/.test(text)) device = "iPad";
    else if (/Android/.test(text)) device = /Mobile/.test(text) ? "Android phone" : "Android tablet";
    else if (/Mobile|webOS|BlackBerry|IEMobile|Opera Mini/i.test(text)) device = "Mobile device";
    else if (/Tablet/i.test(text)) device = "Tablet";
    var engine = "";
    if (/AppleWebKit\/([\d.]+)/.test(text)) engine = "WebKit " + text.match(/AppleWebKit\/([\d.]+)/)[1];
    if (/Gecko\/\d/.test(text) && /Firefox\//.test(text)) engine = "Gecko";
    if (browser === "Google Chrome" || browser === "Microsoft Edge" || browser === "Opera") {
      engine = engine ? engine + " (Blink)" : "Blink";
    }
    return {
      browser: browser, browserVersion: browserVersion,
      os: os, osVersion: osVersion, device: device, engine: engine,
      isMobile: device !== "Desktop or laptop",
      isBot: /bot|crawler|spider|slurp|bingpreview|facebookexternalhit/i.test(text)
    };
  }

  /* ---------- Text statistics and case conversion ---------- */
  function textStats(text) {
    var s = String(text === null || text === undefined ? "" : text);
    var words = s.trim() ? s.trim().split(/\s+/) : [];
    var sentences = (s.match(/[^.!?]+[.!?]+/g) || []).length;
    if (s.trim() && sentences === 0) sentences = 1;
    var paragraphs = s.trim() ? s.trim().split(/\n\s*\n/).filter(function (p) { return p.trim(); }).length : 0;
    var lines = s === "" ? 0 : s.split(/\r\n|\r|\n/).length;
    var charsNoSpaces = s.replace(/\s/g, "").length;
    var bytes = utf8Bytes(s).length;
    var readingMinutes = words.length / 200;
    var speakingMinutes = words.length / 130;
    function timeLabel(minutes) {
      if (!words.length) return "0 seconds";
      var seconds = Math.round(minutes * 60);
      if (seconds < 60) return seconds + (seconds === 1 ? " second" : " seconds");
      var mins = Math.floor(seconds / 60), secs = seconds % 60;
      return mins + (mins === 1 ? " minute" : " minutes") +
        (secs ? " " + secs + (secs === 1 ? " second" : " seconds") : "");
    }
    var freq = {};
    words.forEach(function (w) {
      var key = w.toLowerCase().replace(/^[^a-z0-9']+|[^a-z0-9']+$/g, "");
      if (key) freq[key] = (freq[key] || 0) + 1;
    });
    var topWords = Object.keys(freq).map(function (k) { return [k, freq[k]]; })
      .sort(function (a, b) { return b[1] - a[1] || a[0].localeCompare(b[0]); })
      .slice(0, 8);
    return {
      characters: s.length, charactersNoSpaces: charsNoSpaces,
      words: words.length, sentences: sentences, paragraphs: paragraphs,
      lines: lines, bytes: bytes,
      averageWordLength: words.length ? Math.round(charsNoSpaces / words.length * 10) / 10 : 0,
      readingTime: timeLabel(readingMinutes),
      speakingTime: timeLabel(speakingMinutes),
      topWords: topWords
    };
  }
  function caseConvert(text) {
    var s = String(text === null || text === undefined ? "" : text);
    function wordsOf(str) {
      return str
        .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
        .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
        .split(/[^A-Za-z0-9]+/)
        .filter(Boolean)
        .map(function (w) { return w.toLowerCase(); });
    }
    var words = wordsOf(s);
    function cap(w) { return w.charAt(0).toUpperCase() + w.slice(1); }
    return {
      upper: s.toUpperCase(),
      lower: s.toLowerCase(),
      title: s.toLowerCase().replace(/\b\w/g, function (c) { return c.toUpperCase(); }),
      sentence: s.toLowerCase().replace(/(^\s*\w|[.!?]\s+\w)/g, function (c) { return c.toUpperCase(); }),
      camel: words.map(function (w, i) { return i === 0 ? w : cap(w); }).join(""),
      pascal: words.map(cap).join(""),
      snake: words.join("_"),
      kebab: words.join("-"),
      constant: words.join("_").toUpperCase(),
      dot: words.join("."),
      alternating: s.split("").map(function (c, i) {
        return i % 2 ? c.toUpperCase() : c.toLowerCase();
      }).join(""),
      reversed: s.split("").reverse().join("")
    };
  }

  /* ---------- Docker run to Compose converter ---------- */
  function shellSplit(command) {
    var tokens = [], cur = "", inS = false, inD = false, has = false;
    var s = String(command || "");
    for (var i = 0; i < s.length; i++) {
      var c = s[i];
      if (inS) {
        if (c === "'") inS = false;
        else cur += c;
      } else if (inD) {
        if (c === '"') inD = false;
        else if (c === "\\" && i + 1 < s.length && '"\\$`'.indexOf(s[i + 1]) !== -1) cur += s[++i];
        else cur += c;
      } else if (c === "'") { inS = true; has = true; }
      else if (c === '"') { inD = true; has = true; }
      else if (c === "\\" && i + 1 < s.length) { cur += s[++i]; has = true; }
      else if (/\s/.test(c)) {
        if (has || cur) { tokens.push(cur); cur = ""; has = false; }
      } else { cur += c; has = true; }
    }
    if (inS || inD) return { error: "There is an unclosed quote in that command." };
    if (has || cur) tokens.push(cur);
    return { tokens: tokens };
  }
  function yamlQuoteIfNeeded(s) {
    return yamlNeedsQuotes(String(s)) ? JSON.stringify(String(s)) : String(s);
  }
  function dockerRunToCompose(command) {
    var text = String(command || "").trim().replace(/\\\r?\n/g, " ");
    if (!text) return { error: "Paste a docker run command first." };
    var split = shellSplit(text);
    if (split.error) return split;
    var tokens = split.tokens;
    if (tokens[0] === "sudo") tokens = tokens.slice(1);
    if (tokens[0] !== "docker" || tokens[1] !== "run") {
      return { error: "That does not start with docker run. Paste the full command, for example docker run -d --name web -p 8080:80 nginx." };
    }
    tokens = tokens.slice(2);
    var service = { ports: [], volumes: [], environment: [], extraHosts: [] };
    var warnings = [];
    var image = null, commandArgs = [];
    var valueFlags = {
      "-p": "ports", "--publish": "ports",
      "-v": "volumes", "--volume": "volumes",
      "-e": "environment", "--env": "environment",
      "--name": "name", "--restart": "restart",
      "--network": "network", "--net": "network",
      "-w": "workingDir", "--workdir": "workingDir",
      "-u": "user", "--user": "user",
      "--entrypoint": "entrypoint", "--hostname": "hostname",
      "--add-host": "extraHosts", "--label": "labels", "-l": "labels",
      "--env-file": "envFile", "--platform": "platform",
      "--memory": "memory", "-m": "memory", "--cpus": "cpus",
      "--pull": "pull", "--log-driver": "logDriver"
    };
    var boolFlags = {
      "-d": "detached", "--detach": "detached",
      "-i": "stdinOpen", "--interactive": "stdinOpen",
      "-t": "tty", "--tty": "tty",
      "--privileged": "privileged", "--read-only": "readOnly",
      "--rm": "rm"
    };
    service.labels = [];
    for (var i = 0; i < tokens.length; i++) {
      var tok = tokens[i];
      if (image) { commandArgs.push(tok); continue; }
      if (tok === "--") { continue; }
      if (tok[0] !== "-") { image = tok; continue; }
      var eq = tok.indexOf("=");
      var flag = eq !== -1 && tok.indexOf("--") === 0 ? tok.slice(0, eq) : tok;
      var inlineValue = eq !== -1 && tok.indexOf("--") === 0 ? tok.slice(eq + 1) : null;
      /* Combined short booleans like -dit. */
      if (/^-[a-z]+$/.test(tok) && tok.length > 2 &&
          tok.slice(1).split("").every(function (ch) { return boolFlags["-" + ch]; })) {
        tok.slice(1).split("").forEach(function (ch) { service[boolFlags["-" + ch]] = true; });
        continue;
      }
      if (boolFlags[flag]) { service[boolFlags[flag]] = true; continue; }
      if (valueFlags[flag]) {
        var value = inlineValue !== null ? inlineValue : tokens[++i];
        if (value === undefined) return { error: "The flag " + flag + " needs a value after it." };
        var field = valueFlags[flag];
        if (Array.isArray(service[field])) service[field].push(value);
        else service[field] = value;
        continue;
      }
      /* Unknown flag: warn and try to skip its value if it looks like one. */
      warnings.push("The flag " + flag + " is not converted. Check the Compose equivalent and add it by hand. If it took a value, that value may be mistaken for the image name, so check the result.");
    }
    if (!image) return { error: "No image name found. A docker run command ends with the image, like nginx or postgres:16." };
    var serviceName = service.name || image.split("/").pop().split(":")[0].replace(/[^a-zA-Z0-9_-]/g, "-") || "app";
    var lines = ["services:", "  " + serviceName + ":", "    image: " + yamlQuoteIfNeeded(image)];
    if (service.name) lines.push("    container_name: " + yamlQuoteIfNeeded(service.name));
    if (commandArgs.length) {
      lines.push("    command: " + commandArgs.map(function (a) {
        return /[\s"']/.test(a) ? JSON.stringify(a) : a;
      }).join(" "));
    }
    if (service.entrypoint) lines.push("    entrypoint: " + yamlQuoteIfNeeded(service.entrypoint));
    if (service.ports.length) {
      lines.push("    ports:");
      service.ports.forEach(function (p) { lines.push("      - " + JSON.stringify(p)); });
    }
    if (service.volumes.length) {
      lines.push("    volumes:");
      service.volumes.forEach(function (v) { lines.push("      - " + yamlQuoteIfNeeded(v)); });
    }
    if (service.environment.length) {
      lines.push("    environment:");
      service.environment.forEach(function (env) {
        var eqAt = env.indexOf("=");
        if (eqAt === -1) lines.push("      - " + yamlQuoteIfNeeded(env));
        else lines.push("      " + yamlQuoteIfNeeded(env.slice(0, eqAt)) + ": " +
          yamlQuoteIfNeeded(env.slice(eqAt + 1)));
      });
    }
    if (service.envFile) lines.push("    env_file:\n      - " + yamlQuoteIfNeeded(service.envFile));
    if (service.restart) lines.push("    restart: " + yamlQuoteIfNeeded(service.restart));
    if (service.network) {
      if (service.network === "host" || service.network === "none") {
        lines.push("    network_mode: " + service.network);
      } else {
        lines.push("    networks:\n      - " + yamlQuoteIfNeeded(service.network));
        warnings.push("The network " + service.network + " must already exist, or be declared under a top level networks section. Compose will not create an external network for you.");
      }
    }
    if (service.workingDir) lines.push("    working_dir: " + yamlQuoteIfNeeded(service.workingDir));
    if (service.user) lines.push("    user: " + yamlQuoteIfNeeded(service.user));
    if (service.hostname) lines.push("    hostname: " + yamlQuoteIfNeeded(service.hostname));
    if (service.privileged) lines.push("    privileged: true");
    if (service.readOnly) lines.push("    read_only: true");
    if (service.stdinOpen) lines.push("    stdin_open: true");
    if (service.tty) lines.push("    tty: true");
    if (service.extraHosts.length) {
      lines.push("    extra_hosts:");
      service.extraHosts.forEach(function (h) { lines.push("      - " + yamlQuoteIfNeeded(h)); });
    }
    if (service.labels.length) {
      lines.push("    labels:");
      service.labels.forEach(function (l) { lines.push("      - " + yamlQuoteIfNeeded(l)); });
    }
    if (service.platform) lines.push("    platform: " + yamlQuoteIfNeeded(service.platform));
    if (service.pull) lines.push("    pull_policy: " + yamlQuoteIfNeeded(service.pull));
    if (service.memory || service.cpus) {
      lines.push("    deploy:\n      resources:\n        limits:");
      if (service.memory) lines.push("          memory: " + yamlQuoteIfNeeded(service.memory));
      if (service.cpus) lines.push("          cpus: " + JSON.stringify(String(service.cpus)));
    }
    if (service.rm) {
      warnings.push("--rm has no Compose equivalent. Containers started with docker compose up are removed with docker compose down.");
    }
    if (service.detached) {
      warnings.push("-d has no Compose file equivalent. Run docker compose up -d to start it in the background.");
    }
    if (service.logDriver) {
      warnings.push("--log-driver " + service.logDriver + " was not converted. Add a logging section by hand if you still need it.");
    }
    return { yaml: lines.join("\n") + "\n", serviceName: serviceName,
      image: image, warnings: warnings };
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
    searchZones: searchZones, tzAbbreviation: tzAbbreviation, qrEncode: qrEncode, qrSvgString: qrSvgString, wifiQrPayload: wifiQrPayload, ipConvert: ipConvert, ipRangeToCidrs: ipRangeToCidrs, macVendorLookup: macVendorLookup, MAC_VENDORS: MAC_VENDORS, parseYaml: parseYaml, toYaml: toYaml, yamlToJson: yamlToJson, jsonToYaml: jsonToYaml, jsonToCsv: jsonToCsv, convertList: convertList, parseUrlParts: parseUrlParts, parseUserAgent: parseUserAgent, textStats: textStats, caseConvert: caseConvert, dockerRunToCompose: dockerRunToCompose, shellSplit: shellSplit };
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
      var cell = p[2] ? p[1] : esc(p[1]);
      var cls = p[2] ? ' class="binary-cell"' : "";
      return "<tr><th scope=\"row\">" + esc(p[0]) + "</th><td" + cls + ">" + cell + "</td></tr>";
    }).join("") + "</tbody></table></div>";
  }
  function binaryOctets(value) {
    return '<span class="binary-octets">' + String(value).split(".").map(function (o) {
      return '<span class="octet">' + esc(o) + "</span>";
    }).join(".") + "</span>";
  }
  function fmt(n) { return Number(n).toLocaleString("en-IN"); }

  var tool = document.querySelector("[data-tool]");
  if (!tool) return;
  var kind = tool.getAttribute("data-tool"); document.querySelectorAll("form").forEach(function(f){if(f.id!=="contactForm"&&!f.classList.contains("search-box"))f.addEventListener("submit",function(e){e.preventDefault()})});

  if (kind === "subnet") {
    var run = function () {
      var ip = $("subnetIp").value.trim();
      var custom = $("subnetPrefix").value === "custom";
      $("subnetCustomWrap").hidden = !custom;
      var cidrText = custom ? $("subnetCidr").value.trim().replace(/^\//, "") : $("subnetPrefix").value;
      var cidr = /^\d{1,2}$/.test(cidrText) ? Number(cidrText) : maskToCidr(cidrText);
      var out = $("subnetOut");
      var r = cidr === null ? null : subnetCalc(ip, cidr);
      if (!r) {
        out.innerHTML = '<p class="form-error">Check the IP address box first: enter a valid IPv4 address like 192.168.1.10. Then check the prefix: pick one from the dropdown, or use Custom with 24, /24, or a mask like 255.255.255.0. Octets with leading zeros like 010 are rejected, write 10 instead.</p>';
        return;
      }
      out.innerHTML = rows([
        ["IP address", r.ip + " /" + r.cidr + (r.isPrivate ? " (private range)" : "")],
        ["Network address", r.network], ["Broadcast address", r.broadcast],
        ["First usable host", r.firstHost], ["Last usable host", r.lastHost],
        ["Usable hosts", fmt(r.usableHosts)], ["Total addresses", fmt(r.totalAddresses)],
        ["Subnet mask", r.netmask], ["Wildcard mask", r.wildcard],
        ["IP in binary", binaryOctets(r.ipBinary), true], ["Mask in binary", binaryOctets(r.maskBinary), true],
        ["Network in binary", binaryOctets(r.networkBinary), true]
      ]) + (r.cidr === 31 ? '<p class="muted" style="margin-top:12px">On a /31 point-to-point link both addresses are usable endpoints, one for each end of the link. The broadcast row above is the second endpoint here, not a reserved broadcast address.</p>' : "") + '<p style="margin-top:14px">Copy network' + copyBtn(r.network, "network address") +
        " broadcast" + copyBtn(r.broadcast, "broadcast address") +
        " host range" + copyBtn(r.firstHost + " to " + r.lastHost, "usable host range") + "</p>";
    };
    $("subnetForm").addEventListener("submit", function (e) { e.preventDefault(); run(); });
    var subnetLastPrefix = $("subnetPrefix").value;
    $("subnetPrefix").addEventListener("change", function () {
      // Entering Custom starts from the prefix just selected, not a stale
      // value left in the custom box from an earlier visit to it.
      if ($("subnetPrefix").value === "custom" && subnetLastPrefix !== "custom") {
        $("subnetCidr").value = subnetLastPrefix;
      }
      subnetLastPrefix = $("subnetPrefix").value;
      run();
    });
    ["subnetIp", "subnetCidr"].forEach(function (id) {
      $(id).addEventListener("input", run); $(id).addEventListener("change", run);
    });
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
          '<textarea rows="2" readonly autocomplete="off" autocapitalize="none" autocorrect="off" aria-label="Generated password ' + (i + 1) +
          '" id="pwItem' + i + '">' + esc(pw) + '</textarea>' +
          '<button class="btn btn-ghost-dark" type="button" data-pw-copy="' + i + '" aria-label="Copy generated password ' + (i + 1) + '">Copy</button></div>';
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
          $("pwRequireEach").checked = false;
          // A PIN needs every digit available, so clear digit exclusions.
          $("pwExclude").value = $("pwExclude").value.replace(/[0-9]/g, "");
        } else if (preset === "memorable") {
          setMode("passphrase");
          $("pwWords").value = 6;
          $("pwSeparator").value = "-";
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
    var pwStale = function () {
      updatePoolPreview();
      if (pwCurrent.length) {
        $("pwMeta").textContent = "Options changed. Press Generate new password to make a fresh password with these settings. The password above still uses the old settings.";
      }
    };
    ["pw-lower", "pw-upper", "pw-digits", "pw-symbols", "pwRequireEach",
     "pwCapitalize", "pwAddNumber"].forEach(function (id) {
      if ($(id)) $(id).addEventListener("change", pwStale);
    });
    ["pwExclude", "pwCustom", "pwLength", "pwWords", "pwCount", "pwSeparator"].forEach(function (id) {
      if ($(id)) $(id).addEventListener("input", pwStale);
      if ($(id)) $(id).addEventListener("change", pwStale);
    });
    $("pwForm").addEventListener("submit", function (e) { e.preventDefault(); generate(); });
    $("pwRegenerate").addEventListener("click", generate);
    $("pwCopyAll").addEventListener("click", function () {
      if (!pwCurrent.length) { $("pwMeta").textContent = "Generate a password first, then copy."; return; }
      copyText(pwCurrent.join("\n"), $("pwCopyAll"), $("pwOut"));
    });
    $("pwDownload").addEventListener("click", function () {
      if (!pwCurrent.length) {
        $("pwMeta").textContent = "Generate a password first, then download.";
        return;
      }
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
    var PS_EXAMPLES = {
      service: ["Spooler", "wuauserv", "BITS"], restart: ["Spooler", "wuauserv"],
      ping: ["8.8.8.8", "server01"], eventlog: ["System", "Application", "Security"],
      largefiles: ["C:\\Users", "C:\\Windows\\Temp"], disk: ["C", "D"],
      process: ["chrome", "Outlook"], uptime: ["server01"]
    };
    // Each task owns its value. Switching tasks must never carry a value
    // with a different meaning across (Spooler is not a drive letter).
    // A task remembers its own last value for this session only.
    var PS_DEFAULTS = {
      service: "Spooler", restart: "Spooler", ping: "8.8.8.8",
      eventlog: "System", largefiles: "C:\\Users", disk: "",
      process: "", uptime: ""
    };
    var psState = {};
    Object.keys(PS_DEFAULTS).forEach(function (k) { psState[k] = PS_DEFAULTS[k]; });
    var psCurrentTask = $("psTask").value;
    var psPortValue = function () {
      return $("psPortSelect").value === "custom" ? $("psPortCustom").value : $("psPortSelect").value;
    };
    var buildPs = function () {
      var taskName = $("psTask").value;
      var task = PS_TASKS[taskName];
      var isPort = taskName === "port";
      $("psValueWrap").hidden = isPort;
      $("psPortWrap").hidden = !isPort;
      $("psCustomPortWrap").hidden = $("psPortSelect").value !== "custom";
      $("psLabel").textContent = task.label;
      $("psValue").placeholder = task.placeholder ? "For example " + task.placeholder : "Leave blank for this PC";
      var chips = $("psExamples");
      chips.innerHTML = (PS_EXAMPLES[taskName] || []).map(function (ex) {
        return '<button type="button" class="chip" data-ps-example="' + esc(ex) + '">' + esc(ex) + "</button>";
      }).join("");
      chips.querySelectorAll("[data-ps-example]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          $("psValue").value = btn.getAttribute("data-ps-example");
          psState[$("psTask").value] = $("psValue").value;
          buildPs();
        });
      });
      var result = isPort
        ? buildPowerShellCommand(taskName, $("psHost").value, psPortValue())
        : buildPowerShellCommand(taskName, $("psValue").value);
      var out = $("psOut"), msg = $("psMsg"), copyBtnEl = $("psCopy");
      if (result.error) {
        out.textContent = "Your command will appear here once the boxes above are filled in.";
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
    $("psTask").addEventListener("change", function () {
      if (psCurrentTask !== "port") psState[psCurrentTask] = $("psValue").value;
      psCurrentTask = $("psTask").value;
      if (psCurrentTask !== "port") $("psValue").value = psState[psCurrentTask];
      buildPs();
    });
    ["psValue", "psHost", "psPortSelect", "psPortCustom"].forEach(function (id) {
      $(id).addEventListener("input", buildPs);
      $(id).addEventListener("change", buildPs);
    });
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
        out.innerHTML = '<p class="form-error">One of the five boxes above is not valid. Check each labelled box. That expression is not valid. Each field takes whole numbers in range, a range like 1-5, a list like 1,3,5 with no empty items, a step like */15 or 5/15, or * for every. Decimals, negatives and out of range numbers are not allowed.</p>';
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
    fields.forEach(function (id) { $(id).addEventListener("input", function () {
      if (cronPaste && document.activeElement !== cronPaste) cronPaste.value = "";
      runCron();
    }); });
    var cronPaste = $("cronPaste");
    if (cronPaste) cronPaste.addEventListener("input", function () {
      var parts = cronPaste.value.trim().split(/\s+/);
      if (parts.length === 5) {
        fields.forEach(function (id, i) { $(id).value = parts[i]; });
        runCron();
      } else if (cronPaste.value.trim()) {
        if (cronCopyBtn) cronCopyBtn.disabled = true;
        $("cronOut").innerHTML = '<p class="form-error">Paste box: a cron expression has 5 parts, like 0 9 * * 1-5 (minute, hour, day of month, month, day of week). The expression above still shows the five boxes, not this paste.</p>';
      }
    });
    document.querySelectorAll("[data-cron-preset]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var parts = btn.getAttribute("data-cron-preset").split(" ");
        if (cronPaste) cronPaste.value = "";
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
      var fname = ($("chmodFile") && $("chmodFile").value.trim()) || "filename";
      $("chmodCmd").textContent = "chmod " + r.octal + " " + fname;
    };
    boxes.forEach(function (b) { b.addEventListener("change", runChmod); });
    if ($("chmodFile")) $("chmodFile").addEventListener("input", runChmod);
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
    var jsonMode = "format";
    var process = function (mode) {
      jsonMode = mode;
      var input = $("jsonIn").value;
      var out = $("jsonOut"), msg = $("jsonMsg");
      if (!input.trim()) { msg.textContent = "Paste some JSON first."; msg.className = "form-error"; out.value = ""; return; }
      var result = parseJsonLocated(input);
      if (result.error) {
        out.value = "";
        var cleanError = String(result.error)
          .replace(/\s+in JSON at position \d+(?:\s*\(line \d+ column \d+\))?/i, "")
          .replace(/\s+at position \d+(?:\s*\(line \d+ column \d+\))?/i, "")
          .replace(/\s*\(?line \d+ column \d+\)?/i, "")
          .trim();
        var where = result.location
          ? " Near line " + result.location.line + ", column " + result.location.column + "."
          : "";
        var contextHtml = "";
        if (result.location && typeof result.location.position === "number") {
          var pos = result.location.position;
          var lineStart = input.lastIndexOf("\n", Math.max(0, pos - 1)) + 1;
          var lineEnd = input.indexOf("\n", pos);
          if (lineEnd === -1) lineEnd = input.length;
          var lineText = input.slice(lineStart, lineEnd);
          var col = Math.min(pos - lineStart, lineText.length);
          var before = lineText.slice(Math.max(0, col - 40), col);
          var bad = lineText.slice(col, col + 1) || " ";
          var after = lineText.slice(col + 1, col + 41);
          contextHtml = '<pre class="json-error-context" aria-label="JSON error context">' +
            esc(before) + "<mark>" + esc(bad) + "</mark>" + esc(after) + "</pre>";
          try {
            var ta = $("jsonIn");
            ta.setSelectionRange(pos, Math.min(pos + 1, input.length));
          } catch (e) {}
        }
        msg.innerHTML = "Invalid JSON: " + esc(cleanError) + esc(where) +
          " Check that spot for a trailing comma, single quotes, an unquoted key or a missing comma or bracket." +
          ' <a href="#guide-why-json-breaks">Why JSON breaks</a>, <a href="json-diff.html">compare two JSON documents</a>, or <a href="json-schema-validator.html">validate against a schema</a>.' +
          contextHtml;
        msg.className = "form-error";
        return;
      }
      var data = result.data;
      var ind = $("jsonIndent") ? $("jsonIndent").value : "2";
      out.value = mode === "minify" ? JSON.stringify(data) : JSON.stringify(data, null, ind === "tab" ? "\t" : Number(ind));
      var warnings = result.warnings || [];
      msg.textContent = "Valid JSON. Top level is " + jsonTypeLabel(data) + "." +
        (warnings.length ? " Warning: " + warnings.join(" ") : "");
      msg.className = warnings.length ? "form-error" : "form-success";
    };
    $("jsonFormat").addEventListener("click", function () { process("format"); });
    $("jsonMinify").addEventListener("click", function () { process("minify"); });
    if ($("jsonClear")) $("jsonClear").addEventListener("click", function () {
      $("jsonIn").value = ""; $("jsonOut").value = ""; $("jsonMsg").textContent = "Cleared. Paste JSON or load the sample.";
      $("jsonMsg").className = "muted"; $("jsonIn").focus();
    });
    var jsonTimer = null;
    $("jsonIn").addEventListener("input", function () {
      clearTimeout(jsonTimer);
      jsonTimer = setTimeout(function () { if ($("jsonIn").value.trim()) process(jsonMode); }, 400);
    });
    if ($("jsonIndent")) $("jsonIndent").addEventListener("change", function () { process("format"); });
    $("jsonSample").addEventListener("click", function () {
      $("jsonIn").value = '{"name":"NoteDesk","tools":["subnet","cron"],"free":true}';
      process("format");
    });
    process("format");
  }

  if (kind === "dns") {
    var dnsSeq = 0;
    /* Homepage preview can carry a domain across: ?domain=example.com */
    try {
      var dnsParam = new URLSearchParams(window.location.search).get("domain");
      if (dnsParam && $("dnsName")) $("dnsName").value = dnsParam;
    } catch (e) {}
    var dnsStale = function () {
      dnsSeq++;
      var b = $("dnsSubmit"); if (b) { b.disabled = false; b.textContent = "Look up"; }
      $("dnsOut").innerHTML = '<p class="muted">Domain or record type changed. Press Look up to see ' +
        esc($("dnsType").value) + " records for the name in the box.</p>";
    };
    $("dnsName").addEventListener("input", dnsStale);
    var dnsHintUpdate = function () {
      var t = $("dnsType").value, hint = $("dnsHint");
      if (!hint) return;
      hint.textContent = t === "PTR"
        ? "PTR is a reverse lookup: enter a reverse name like 4.4.8.8.in-addr.arpa, not a normal domain."
        : t === "SRV"
        ? "SRV names look like _sip._tcp.example.com: service, protocol, then domain."
        : "";
    };
    $("dnsType").addEventListener("change", function () { dnsHintUpdate(); dnsStale(); });
    dnsHintUpdate();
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
      var dnsBtn = $("dnsSubmit"); if (dnsBtn) { dnsBtn.disabled = true; dnsBtn.textContent = "Looking up..."; }
      fetch("https://cloudflare-dns.com/dns-query?name=" + encodeURIComponent(name) + "&type=" + type,
        { headers: { accept: "application/dns-json" } })
        .then(function (r) { if (!r.ok) throw new Error("resolver returned " + r.status); return r.json(); })
        .then(function (data) {
          var b1 = $("dnsSubmit"); if (b1) { b1.disabled = false; b1.textContent = "Look up"; }
          if (seq !== dnsSeq) return; // a newer submission wins
          var answers = (data.Answer || []).filter(function (a) { return a.data !== undefined; });
          if (!answers.length) {
            var info = dnsResponseMessage(data, type, name);
            out.innerHTML = '<p class="' + (info.kind === "nodata" ? "" : "form-error") + '">' +
              esc(info.message) + "</p>";
            return;
          }
          out.innerHTML = '<h2 class="result-head">' + esc(type) + " records for " + esc(name) + '</h2><div class="table-scroll"><table class="result-table"><thead><tr><th scope="col">Name</th><th scope="col">TTL</th><th scope="col">Value</th><th scope="col">Copy</th></tr></thead><tbody>' +
            answers.map(function (a) {
              var value = type === "TXT" ? stripTxtQuotes(a.data) : a.data;
              return "<tr><td>" + esc(a.name) + "</td><td>" + esc(a.TTL) + "s</td><td>" + esc(value) + "</td><td>" + copyBtn(value, type + " record value") + "</td></tr>";
            }).join("") + "</tbody></table></div>" +
            (checked.hadTrailingDot ? '<p class="muted">The trailing dot was accepted and removed for the lookup. It means the name is fully qualified.</p>' : "");
        })
        .catch(function (err) {
          var b2 = $("dnsSubmit"); if (b2) { b2.disabled = false; b2.textContent = "Look up"; }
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
      var q = input.value.trim();
      var shown = 0;
      rowsEls.forEach(function (row) {
        var hit;
        if (/^\d+$/.test(q)) {
          var first = row.querySelector("td");
          hit = first && first.textContent.trim() === q;
        } else hit = searchMatches(q, row.textContent);
        row.style.display = hit ? "" : "none";
        if (hit) shown++;
      });
      count.textContent = shown + " of " + rowsEls.length + " ports shown" +
        (shown === 0 ? ". No ports match that search. Try a port number like 443, or a word like mail, DNS or SQL, or clear the search box." : "");
    };
    input.addEventListener("input", filter);
    document.querySelectorAll("[data-search-chip]").forEach(function (btn) {
      btn.addEventListener("click", function () { input.value = btn.getAttribute("data-search-chip"); filter(); input.focus(); });
    });
    filter();
  }

  if (kind === "raid") {
    var runRaid = function () {
      var raidSizeGb = Number($("raidSize").value) * ($("raidUnit") && $("raidUnit").value === "TB" ? 1000 : 1);
      var r = raidCalc($("raidLevel").value, $("raidDisks").value, raidSizeGb);
      var out = $("raidOut");
      if (r.error) { out.innerHTML = '<p class="form-error">' + esc(r.error) + "</p>"; return; }
      function tb(gb) { return gb >= 1000 ? " (" + (gb / 1000).toFixed(2) + " TB)" : ""; }
      out.innerHTML = rows([
        ["Usable capacity", fmt(r.usableGB) + " GB" + tb(r.usableGB)],
        ["Raw capacity", fmt(r.rawGB) + " GB" + tb(r.rawGB)],
        ["Storage efficiency", r.efficiency + "%"],
        ["Disks that can fail", String(r.faultTolerance)]
      ]) + '<p class="' + (r.warning ? "form-warn" : "") + '">' + esc(r.note) + "</p>" +
        '<p>Copy result' + copyBtn("Usable " + fmt(r.usableGB) + " GB, raw " + fmt(r.rawGB) + " GB, efficiency " + r.efficiency + " percent", "RAID result") + "</p>";
    };
    ["raidLevel", "raidDisks", "raidSize", "raidUnit"].forEach(function (id) { $(id).addEventListener("input", runRaid); $(id).addEventListener("change", runRaid); });
    runRaid();
  }

  if (kind === "bandwidth") {
    var runBw = function () {
      var r = transferCalc(Number($("bwSize").value), $("bwSizeUnit").value,
        Number($("bwSpeed").value), $("bwSpeedUnit").value);
      var out = $("bwOut");
      if (!r) { out.innerHTML = '<p class="form-error">Check the File size and Speed boxes: enter a realistic file size and a speed above zero. Extremely large values are rejected instead of showing a nonsense time.</p>'; return; }
      out.innerHTML = rows([
        ["Estimated time", r.human],
        ["In seconds", fmt(Math.round(r.seconds))],
        ["Note", "Real transfers are usually slower. Overhead, Wi-Fi and disk speed all add time."]
      ]);
    };
    ["bwSize", "bwSizeUnit", "bwSpeed", "bwSpeedUnit"].forEach(function (id) { $(id).addEventListener("input", runBw); $(id).addEventListener("change", runBw); });
    document.querySelectorAll("[data-bw-speed]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var v = Number(btn.getAttribute("data-bw-speed"));
        if (v >= 1000) { $("bwSpeed").value = v / 1000; $("bwSpeedUnit").value = "Gbps"; }
        else { $("bwSpeed").value = v; $("bwSpeedUnit").value = "Mbps"; }
        runBw();
      });
    });
    runBw();
  }

  if (kind === "uuid") {
    var uuidBase = [];
    var renderUuid = function () {
      var fmtMode = $("uuidFormat") ? $("uuidFormat").value : "standard";
      $("uuidOut").value = uuidBase.map(function (u) {
        if (fmtMode === "upper") return u.toUpperCase();
        if (fmtMode === "nohyphen") return u.replace(/-/g, "");
        if (fmtMode === "braces") return "{" + u + "}";
        return u;
      }).join("\n");
    };
    var runUuid = function () {
      var check = parseWholeNumber($("uuidCount").value, 1, 100, "UUID count");
      var msg = $("uuidMsg");
      if (check.error) {
        msg.textContent = check.error;
        msg.className = "form-error";
        $("uuidOut").value = "";
        uuidBase = [];
        return;
      }
      var count = check.value;
      uuidBase = [];
      for (var i = 0; i < count; i++) uuidBase.push(uuidV4());
      renderUuid();
      msg.textContent = count + (count === 1 ? " UUID" : " UUIDs") + " generated.";
      msg.className = "form-success";
    };
    $("uuidForm").addEventListener("submit", function (e) { e.preventDefault(); runUuid(); });
    if ($("uuidCount")) $("uuidCount").addEventListener("change", runUuid);
    // Format switch reformats the same UUIDs, it does not generate new ones.
    if ($("uuidFormat")) $("uuidFormat").addEventListener("change", renderUuid);
    runUuid();
  }

  if (kind === "encoding") {
    var mode = "base64";
    var encAction = "encode";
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
      // Re-run in the new mode so the output never belongs to the old tab.
      if (typeof runEncoding === "function") runEncoding(encAction);
      tabs.forEach(function (tab, i) { tab.tabIndex = tab.getAttribute("data-encoding-tab") === mode ? 0 : -1; });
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
      encAction = action;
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
    if ($("encSwap")) $("encSwap").addEventListener("click", function () {
      if ($("encOutput").value) { $("encInput").value = $("encOutput").value; runEncoding(encAction === "encode" ? "decode" : "encode"); }
    });
    if ($("encClear")) $("encClear").addEventListener("click", function () {
      $("encInput").value = ""; $("encOutput").value = ""; $("encMsg").textContent = "Cleared."; $("encMsg").className = "muted"; $("encInput").focus();
    });
    var encTimer = null;
    $("encInput").addEventListener("input", function () {
      clearTimeout(encTimer);
      encTimer = setTimeout(function () {
        if ($("encInput").value.trim()) runEncoding(encAction);
        else { $("encOutput").value = ""; $("encMsg").textContent = ""; }
      }, 350);
    });
    $("encEncode").addEventListener("click", function () { runEncoding("encode"); });
    $("encDecode").addEventListener("click", function () { runEncoding("decode"); });
    setMode("base64");
    runEncoding("encode");
  }

  if (kind === "timestamp") {
    var copyRows = function (pairs) {
      return '<div class="table-scroll"><table class="result-table"><tbody>' + pairs.map(function (p) {
        return "<tr><th scope=\"row\">" + esc(p[0]) + "</th><td>" + esc(p[1]) +
          '</td><td><button class="btn btn-ghost-dark" type="button" data-ts-copy="' +
          esc(p[1]) + '" aria-label="Copy ' + esc(p[0]) + '">Copy</button></td></tr>';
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
      else $("tsEpochOut").innerHTML = "";
    });
    var tsSetNow = function () {
      $("tsEpoch").value = String(Math.floor(Date.now() / 1000));
      $("tsUnit").value = "seconds";
      runEpoch();
    };
    $("tsNow").addEventListener("click", tsSetNow);
    var tsTimer = null;
    $("tsEpoch").addEventListener("input", function () {
      clearTimeout(tsTimer);
      tsTimer = setTimeout(function () {
        if ($("tsEpoch").value.trim()) runEpoch();
        else $("tsEpochOut").innerHTML = "";
      }, 350);
    });
    tsSetNow();
    var runDate = function () {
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
    };
    $("tsDateForm").addEventListener("submit", function (e) { e.preventDefault(); runDate(); });
    $("tsDate").addEventListener("input", runDate);
    $("tsDate").addEventListener("change", runDate);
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
      count.textContent = shown + " of " + rowEls.length + " " + noun + " shown" +
        (shown === 0 ? ". No match for that search. Try a shorter word or a number, or use Show all." : "");
    };
    input.addEventListener("input", filter);
    document.querySelectorAll("[data-search-chip]").forEach(function (btn) {
      btn.addEventListener("click", function () { input.value = btn.getAttribute("data-search-chip"); filter(); input.focus(); });
    });
    filter();
  }

  if (kind === "httpstatus") {
    wireSearch("httpSearch", "httpCount", "data-http-row", "data-http-section", "status codes");
  }

  if (kind === "eventids") {
    wireSearch("eventSearch", "eventCount", "data-event-row", null, "events");
  }

  if (kind === "diff") {
    var runDiff = function () {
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
    };
    $("diffCompare").addEventListener("click", runDiff);
    if ($("diffSwap")) $("diffSwap").addEventListener("click", function () {
      var t = $("diffOriginal").value; $("diffOriginal").value = $("diffChanged").value; $("diffChanged").value = t; runDiff();
    });
    if ($("diffClear")) $("diffClear").addEventListener("click", function () {
      $("diffOriginal").value = ""; $("diffChanged").value = ""; $("diffOut").innerHTML = "";
      $("diffIgnoreWs").checked = false;
      $("diffMsg").textContent = "Cleared. Paste the first version and the changed version."; $("diffMsg").className = "muted";
    });
    if ($("diffCopy")) $("diffCopy").addEventListener("click", function () {
      copyText($("diffOut").textContent.trim(), $("diffCopy"));
    });
    ["diffOriginal", "diffChanged", "diffIgnoreWs"].forEach(function (id) {
      $(id).addEventListener("input", runDiff); $(id).addEventListener("change", runDiff);
    });
    runDiff();
  }

  function copyBtn(text, label) {
    var name = label ? "Copy " + label : "Copy";
    return ' <button class="btn btn-ghost-dark copy-btn" type="button" aria-label="' + esc(name) +
      '" data-copy-text="' + esc(text) + '">Copy</button>';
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
    function makeZonePicker(inputId, listId, hiddenId, initialZone, onChange) {
      var input = $(inputId), list = $(listId), hidden = $(hiddenId);
      var results = [], active = -1, selectedLabel = "";
      function setZone(info, silent) {
        var changed = hidden.value !== info.zone;
        hidden.value = info.zone;
        input.value = info.label;
        selectedLabel = info.label;
        close();
        if (changed && !silent && onChange) onChange();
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
          input.value = selectedLabel;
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
      input.addEventListener("blur", function () {
        setTimeout(function () {
          // Partial typed text must not sit beside a different hidden zone.
          if (input.value !== selectedLabel) input.value = selectedLabel;
          close();
        }, 120);
      });
      setZone(zoneInfo(initialZone), true);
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
          if (chosen) { setZone(chosen, true); return hidden.value; }
          return "";
        },
        set: function (zone) { setZone(zoneInfo(zone)); },
        value: function () { return hidden.value; }
      };
    }

    var localZone = "Asia/Kolkata";
    try { localZone = Intl.DateTimeFormat().resolvedOptions().timeZone || localZone; } catch (e) {}
    var wcRecompute = function () {
      var f = $("wcForm");
      if (f && $("wcWhen").value) {
        if (f.requestSubmit) f.requestSubmit();
        else f.dispatchEvent(new Event("submit", { cancelable: true }));
      }
    };
    var fromPicker = makeZonePicker("wcFromInput", "wcFromList", "wcFrom", localZone, wcRecompute);
    var toPicker = makeZonePicker("wcToInput", "wcToList", "wcTo", "America/Chicago", wcRecompute);
    var swapBtn = $("wcSwap");
    if (swapBtn) swapBtn.addEventListener("click", function () {
      var a = fromPicker.resolve(), b = toPicker.resolve();
      if (!a || !b) {
        $("wcOut").innerHTML = '<p class="form-error">Choose both time zones from the list before swapping. ' +
          "Typed text is used when it matches exactly, like CST or Chicago, but partial text with several matches needs a pick from the list.</p>";
        return;
      }
      fromPicker.set(b); toPicker.set(a);
      $("wcForm").requestSubmit ? $("wcForm").requestSubmit() : $("wcForm").dispatchEvent(new Event("submit", { cancelable: true }));
    });

    var setNow = function () {
      // The entered time is read as wall time in the From zone, so
      // "current time" must be the current wall time in that zone.
      var pad = function (n) { return String(n).padStart(2, "0"); };
      var w = wallPartsInZone(new Date(), fromPicker.value());
      $("wcWhen").value = w.y + "-" + pad(w.mo) + "-" + pad(w.d) +
        "T" + pad(w.h) + ":" + pad(w.mi) + ":" + pad(w.s);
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
      ]) + '<p style="margin-top:14px">Copy result' + copyBtn(sentence, "converted time") + "</p>";
    });
    $("wcNow").addEventListener("click", function () {
      $("wcForm").requestSubmit ? $("wcForm").requestSubmit() : $("wcForm").dispatchEvent(new Event("submit", { cancelable: true }));
    });
    $("wcWhen").addEventListener("change", function () {
      $("wcForm").requestSubmit ? $("wcForm").requestSubmit() : $("wcForm").dispatchEvent(new Event("submit", { cancelable: true }));
    });
    if ($("wcForm").requestSubmit) $("wcForm").requestSubmit();
  }
  if (kind === "cert") {
    if ($("certFile")) $("certFile").addEventListener("change", function () {
      var file = $("certFile").files && $("certFile").files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        $("certPem").value = String(reader.result || "");
        $("certForm").requestSubmit ? $("certForm").requestSubmit() : $("certForm").dispatchEvent(new Event("submit", { cancelable: true }));
      };
      reader.readAsText(file);
      $("certFile").value = "";
    });
    $("certPem").addEventListener("input", function () {
      $("certOut").innerHTML = '<p class="muted">Certificate text changed. Press Check expiry to see the result for the text now in the box.</p>';
    });
    $("certHost").addEventListener("input", function () {
      $("certHostOut").innerHTML = '<p class="muted">Host name changed. Press Show commands to see commands for the host now in the box.</p>';
    });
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
        '<p style="margin-top:14px">Copy step 1' + copyBtn(fetchCmd, "OpenSSL step 1 command") + " step 2" + copyBtn(datesCmd, "OpenSSL step 2 command") +
        " step 3" + copyBtn(checkCmd, "OpenSSL step 3 command") + "</p>" +
        '<p class="muted">You can also open ' + esc(host) + ".pem and paste its contents into the checker above.</p>";
    });
  }
  if (kind === "jwt") {
    var runJwt = function () {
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
        (lines.length ? rows(lines) : "") +
        '<p style="margin-top:14px">Copy header' + copyBtn(JSON.stringify(r.header, null, 2), "JWT header") +
        " payload" + copyBtn(JSON.stringify(p, null, 2), "JWT payload") + "</p>";
    };
    $("jwtForm").addEventListener("submit", function (e) { e.preventDefault(); runJwt(); });
    var jwtTimer = null;
    $("jwtInput").addEventListener("input", function () {
      clearTimeout(jwtTimer);
      jwtTimer = setTimeout(function () {
        if ($("jwtInput").value.trim()) runJwt();
        else $("jwtOut").innerHTML = '<p class="muted">Paste a JWT above and its header and payload will appear here.</p>';
      }, 350);
    });
    if ($("jwtExample")) $("jwtExample").addEventListener("click", function () {
      var b64 = function (o) { return btoa(JSON.stringify(o)).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_"); };
      var now = Math.floor(Date.now() / 1000);
      $("jwtInput").value = b64({ alg: "HS256", typ: "JWT" }) + "." +
        b64({ sub: "1234567890", name: "Example User", iat: now, exp: now + 3600 }) + ".example-signature-not-verified";
      runJwt();
    });
  }
  if (kind === "hash") {
    var hashSeq = 0;
    var runHash = function () {
      var seq = ++hashSeq;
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
          if (seq !== hashSeq) return;
          out.innerHTML = emptyWarning + rows(algos.map(function (a, i) {
            var hex = Array.prototype.map.call(new Uint8Array(bufs[i]),
              function (b) { return b.toString(16).padStart(2, "0"); }).join("");
            return [a, hex];
          })) + '<p style="margin-top:14px">' + algos.map(function (a, i) {
            var hex = Array.prototype.map.call(new Uint8Array(bufs[i]),
              function (b) { return b.toString(16).padStart(2, "0"); }).join("");
            return "Copy " + a + copyBtn(hex, a + " hash");
          }).join(" ") + "</p>";
        })
        .catch(function () {
          if (seq !== hashSeq) return;
          out.innerHTML = '<p class="form-error">Hashing failed in this browser. Try a shorter input.</p>';
        });
    };
    $("hashForm").addEventListener("submit", function (e) { e.preventDefault(); runHash(); });
    var hashTimer = null;
    $("hashInput").addEventListener("input", function () {
      clearTimeout(hashTimer); hashTimer = setTimeout(runHash, 300);
    });
    runHash();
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
    var eaStale = function () {
      eaSeq++;
      $("eaOut").innerHTML = '<p class="muted">Domain or selector changed. Press Check records to see results for the values now in the boxes.</p>';
    };
    document.querySelectorAll("[data-selector-chip]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        $("eaSelector").value = btn.getAttribute("data-selector-chip");
        eaStale();
        $("eaSelector").focus();
      });
    });
    $("eaDomain").addEventListener("input", eaStale);
    $("eaSelector").addEventListener("input", eaStale);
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
            (r.record ? '<pre class="code-block">' + esc(r.record) + "</pre><p>Copy " + title + " record" + copyBtn(r.record, title + " record") + "</p>" : "");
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
    var rxSeq = 0;
    var runRegex = function () {
      var text = $("rxText").value, out = $("rxOut");
      var seq = ++rxSeq;
      var render = function (r) {
      if (seq !== rxSeq) return;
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
        (r.matches.length > 50 ? '<p class="muted">Showing the first 50 matches in the list. All are highlighted above.</p>' : "") +
        '<p style="margin-top:14px">Copy all matches' + copyBtn(r.matches.map(function (m) { return m.match; }).join("\n"), "all regex matches") + "</p>";
      };
      try {
        var src = "var regexTest=" + regexTest.toString() + ";onmessage=function(e){postMessage(regexTest(e.data[0],e.data[1],e.data[2]))}";
        var worker = new Worker(URL.createObjectURL(new Blob([src], { type: "text/javascript" })));
        var timer = setTimeout(function () { worker.terminate(); if (seq === rxSeq) out.innerHTML = '<p class="form-error">That pattern took too long and was stopped. It may cause catastrophic backtracking. Simplify nested quantifiers and try again.</p>'; }, 1500);
        worker.onmessage = function (e) { clearTimeout(timer); worker.terminate(); render(e.data); };
        worker.onerror = function () { clearTimeout(timer); worker.terminate(); render(regexTest($("rxPattern").value, $("rxFlags").value, text)); };
        worker.postMessage([$("rxPattern").value, $("rxFlags").value, text]);
      } catch (e) { render(regexTest($("rxPattern").value, $("rxFlags").value, text)); }
    };
    $("rxForm").addEventListener("submit", function (e) { e.preventDefault(); runRegex(); });
    var syncRxFlags = function () {
      var flags = "";
      document.querySelectorAll("[data-rx-flag]").forEach(function (box) { if (box.checked) flags += box.getAttribute("data-rx-flag"); });
      var extra = $("rxFlags").value.split("").filter(function (c) { return "dyv".indexOf(c) !== -1 && flags.indexOf(c) === -1; }).join("");
      $("rxFlags").value = flags + extra;
    };
    document.querySelectorAll("[data-rx-flag]").forEach(function (box) {
      box.addEventListener("change", function () { syncRxFlags(); runRegex(); });
    });
    var RX_EXAMPLES = {
      date: ["(\\d{4})-(\\d{2})-(\\d{2})", "Backup finished 2026-12-23, next run 2026-12-24."],
      email: ["[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}", "Contact support@example.com or admin@notedeskapp.com for help."],
      ip: ["\\b(?:\\d{1,3}\\.){3}\\d{1,3}\\b", "Server 10.0.0.5 talked to 192.168.1.10 and 8.8.8.8."]
    };
    document.querySelectorAll("[data-rx-example]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var ex = RX_EXAMPLES[btn.getAttribute("data-rx-example")];
        if (ex) {
          $("rxPattern").value = ex[0]; $("rxText").value = ex[1];
          $("rxFlags").value = "g";
          document.querySelectorAll("[data-rx-flag]").forEach(function (box) {
            box.checked = box.getAttribute("data-rx-flag") === "g";
          });
          runRegex();
        }
      });
    });
    $("rxFlags").addEventListener("input", function () {
      document.querySelectorAll("[data-rx-flag]").forEach(function (box) {
        box.checked = $("rxFlags").value.indexOf(box.getAttribute("data-rx-flag")) !== -1;
      });
    });
    var rxTimer = null;
    ["rxPattern", "rxFlags", "rxText"].forEach(function (id) {
      $(id).addEventListener("input", function () { clearTimeout(rxTimer); rxTimer = setTimeout(runRegex, 300); });
    });
    runRegex();
  }

  if (kind === "cidr") {
    var runCidr = function () {
      var out = $("cidrOut");
      var a = parseCidr($("cidrA").value), b = parseCidr($("cidrB").value);
      if (!a || !b) {
        out.innerHTML = '<p class="form-error">' + (!a ? "First network box: " : "Second network box: ") +
          'enter a network like 10.0.0.0/16, or a plain IP like 10.0.5.42 in the second box. Octets with leading zeros like 010 are rejected, because some tools read them as octal.</p>';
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
        rows([describe("First network", a), describe("Second network", b)]) +
        '<p style="margin-top:14px">Copy verdict' + copyBtn(verdict, "CIDR verdict") + "</p>";
    };
    $("cidrForm").addEventListener("submit", function (e) { e.preventDefault(); runCidr(); });
    ["cidrA", "cidrB"].forEach(function (id) { $(id).addEventListener("input", runCidr); });
    runCidr();
  }

  if (kind === "mac") {
    var runMac = function () {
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
      ]) + '<p style="margin-top:14px">Copy colon' + copyBtn(f.colon, "colon MAC address") + " hyphen" + copyBtn(f.hyphen, "hyphen MAC address") +
        " Cisco" + copyBtn(f.cisco, "Cisco MAC address") + " plain" + copyBtn(f.plain, "plain hex MAC address") + "</p>";
    };
    $("macForm").addEventListener("submit", function (e) { e.preventDefault(); runMac(); });
    $("macInput").addEventListener("input", runMac);
    runMac();
    var macGenBase = [];
    var renderMacGen = function () {
      if (!macGenBase.length) return;
      var mode2 = $("macGenFormat") ? $("macGenFormat").value : "colon";
      var list = macGenBase.map(function (bytes) {
        var fm = formatMac(bytes);
        return fm[mode2] || fm.colon;
      });
      $("macGenOut").innerHTML = '<pre class="code-block">' + esc(list.join("\n")) + "</pre>" +
        '<p style="margin-top:14px">Copy all' + copyBtn(list.join("\n"), "all generated MAC addresses") + "</p>";
    };
    if ($("macGenFormat")) $("macGenFormat").addEventListener("change", renderMacGen);
    $("macCount").addEventListener("input", function () {
      if (macGenBase.length) {
        macGenBase = [];
        $("macGenOut").innerHTML = '<p class="muted">Count changed. Press Generate to make a fresh list with the new count.</p>';
      }
    });
    $("macGenForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var check = parseWholeNumber($("macCount").value, 1, 100, "MAC count");
      if (check.error) {
        macGenBase = [];
        $("macGenOut").innerHTML = '<p class="form-error">' + esc(check.error) + "</p>";
        return;
      }
      var count = check.value;
      macGenBase = [];
      for (var i = 0; i < count; i++) {
        var rand = new Uint8Array(6);
        crypto.getRandomValues(rand);
        macGenBase.push(randomMacBytes(rand));
      }
      renderMacGen();
    });
  }

  /* ---------- New tool batch wiring ---------- */
  function downloadBlob(content, filename, type) {
    var blob = content instanceof Blob ? content : new Blob([content], { type: type || "text/plain" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }
  function renderQrInto(boxId, qr, fg, bg) {
    var box = $(boxId);
    if (!box) return;
    box.innerHTML = qrSvgString(qr, fg, bg, 10);
    var svg = box.querySelector("svg");
    if (svg) {
      svg.style.maxWidth = "320px";
      svg.style.width = "100%";
      svg.style.height = "auto";
      svg.setAttribute("role", "img");
      svg.setAttribute("aria-label", "Generated QR code");
    }
  }
  function qrDownloadPng(qr, fg, bg, pixelSize, filename) {
    var border = 4;
    var scale = Math.max(1, Math.floor(pixelSize / (qr.size + border * 2)));
    var dim = (qr.size + border * 2) * scale;
    var canvas = document.createElement("canvas");
    canvas.width = dim; canvas.height = dim;
    var ctx = canvas.getContext("2d");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, dim, dim);
    ctx.fillStyle = fg;
    qr.modules.forEach(function (row, y) {
      row.forEach(function (m, x) {
        if (m) ctx.fillRect((x + border) * scale, (y + border) * scale, scale, scale);
      });
    });
    if (canvas.toBlob) {
      canvas.toBlob(function (blob) { if (blob) downloadBlob(blob, filename); }, "image/png");
    }
  }
  function wireQrTool(kindName) {
    var isWifi = kindName === "wifiqr";
    var prefix = isWifi ? "wifiQr" : "qr";
    var current = null;
    var touched = false;
    var setDownloads = function (enabled) {
      [prefix + "Png", prefix + "Svg"].forEach(function (id) { if ($(id)) $(id).disabled = !enabled; });
    };
    var run = function () {
      var out = $(prefix + "Out"), meta = $(prefix + "Meta");
      var text, level = $(prefix + "Level").value;
      if (isWifi) {
        var ssid = $("wifiSsid").value;
        var security = $("wifiSecurity").value;
        var password = $("wifiPassword").value;
        if (!ssid.trim() || (security !== "open" && !password)) {
          $(prefix + "Box").innerHTML = "";
          out.innerHTML = touched
            ? '<p class="form-error">' + (!ssid.trim()
              ? "Network name box: enter the WiFi network name (SSID) exactly as it appears, including capitals."
              : "WiFi password box: enter the password, or choose Open network if there is no password.") + "</p>"
            : '<p class="muted">Enter your network name and WiFi password above and the QR code will appear here.</p>';
          meta.textContent = ""; current = null; setDownloads(false); return;
        }
        text = wifiQrPayload(ssid, password, security, $("wifiHidden").checked);
      } else {
        text = $("qrText").value;
      }
      var qr = qrEncode(text, level);
      if (qr.error) {
        $(prefix + "Box").innerHTML = "";
        out.innerHTML = '<p class="form-error">' + esc(qr.error) + "</p>";
        meta.textContent = ""; current = null; setDownloads(false); return;
      }
      current = qr; setDownloads(true);
      renderQrInto(prefix + "Box", qr, $(prefix + "Fg").value, $(prefix + "Bg").value);
      out.innerHTML = "";
      var lum = function (hex) {
        var n = parseInt(String(hex).replace("#", ""), 16);
        if (isNaN(n)) return 0;
        var r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
        return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      };
      var contrastWarn = Math.abs(lum($(prefix + "Fg").value) - lum($(prefix + "Bg").value)) < 0.35
        ? " Warning: code and background colours are too similar and scanners may fail. Use a dark code on a light background." : "";
      meta.textContent = contrastWarn + "Version " + qr.version + " code, " + qr.size + " by " + qr.size +
        " modules, error correction level " + qr.level + ", " + qr.byteLength +
        " bytes encoded. Generated on this device. Nothing was sent anywhere." +
        (isWifi ? " Anyone who scans this code can join the network, so treat the image like the password itself." : "");
    };
    $(prefix + "Form").addEventListener("submit", function (e) { e.preventDefault(); touched = true; run(); });
    if (!isWifi) $(prefix + "Form").addEventListener("input", function () { touched = true; });
    [prefix + "Level", prefix + "Fg", prefix + "Bg"].forEach(function (id) {
      $(id).addEventListener("input", run);
      $(id).addEventListener("change", run);
    });
    if (isWifi) {
      ["wifiSsid", "wifiPassword", "wifiSecurity", "wifiHidden"].forEach(function (id) {
        $(id).addEventListener("input", function () { touched = true; run(); });
        $(id).addEventListener("change", function () { touched = true; run(); });
      });
      var wifiSyncSecurity = function () {
        var open = $("wifiSecurity").value === "open";
        $("wifiPasswordWrap").hidden = open;
        if (open) {
          // Do not retain a password behind an open-network selection.
          $("wifiPassword").value = "";
          if ($("wifiShowPw")) $("wifiShowPw").checked = false;
          $("wifiPassword").type = "password";
        }
      };
      $("wifiSecurity").addEventListener("change", wifiSyncSecurity);
      if ($("wifiShowPw")) $("wifiShowPw").addEventListener("change", function () {
        $("wifiPassword").type = $("wifiShowPw").checked ? "text" : "password";
      });
      // Sync restored browser state before first run.
      $("wifiPasswordWrap").hidden = $("wifiSecurity").value === "open";
      if ($("wifiShowPw")) $("wifiPassword").type = $("wifiShowPw").checked ? "text" : "password";
    } else {
      $("qrText").addEventListener("input", run);
    }
    $(prefix + "Png").addEventListener("click", function () {
      if (!current) { run(); if (!current) return; }
      qrDownloadPng(current, $(prefix + "Fg").value, $(prefix + "Bg").value,
        Number($(prefix + "Size").value), isWifi ? "wifi-qr.png" : "qr-code.png");
    });
    $(prefix + "Svg").addEventListener("click", function () {
      if (!current) { run(); if (!current) return; }
      var scale = Math.max(1, Math.round(Number($(prefix + "Size").value) / (current.size + 8)));
      downloadBlob(qrSvgString(current, $(prefix + "Fg").value, $(prefix + "Bg").value, scale),
        isWifi ? "wifi-qr.svg" : "qr-code.svg", "image/svg+xml");
    });
    /* Homepage preview can carry text across: ?text=https://example.com */
    if (!isWifi) {
      try {
        var qrParam = new URLSearchParams(window.location.search).get("text");
        if (qrParam && $("qrText")) $("qrText").value = qrParam;
      } catch (e) {}
    }
    run();
  }
  if (kind === "qr") wireQrTool("qr");
  if (kind === "wifiqr") wireQrTool("wifiqr");

  if (kind === "ipconvert") {
    var runIpConvert = function () {
      var out = $("ipConvOut");
      var r = ipConvert($("ipConvInput").value);
      if (r.error) { out.innerHTML = '<p class="form-error">' + esc(r.error) + "</p>"; return; }
      var flags = [];
      if (r.isPrivate) flags.push("private range");
      if (r.isLoopback) flags.push("loopback");
      if (r.isLinkLocal) flags.push("link local");
      if (r.isMulticast) flags.push("multicast");
      out.innerHTML = rows([
        ["Read as", r.inputKind],
        ["IPv4 address", r.ipv4 + (flags.length ? " (" + flags.join(", ") + ")" : "")],
        ["Decimal", r.decimal],
        ["Hexadecimal", r.hex],
        ["Hex octets", r.hexOctets],
        ["Binary", r.binary],
        ["IPv6 mapped", r.ipv6Mapped],
        ["IPv6 mapped, hex form", r.ipv6MappedHex],
        ["Reverse DNS name", r.reverseDns]
      ]) + '<p style="margin-top:14px">Copy IPv4' + copyBtn(r.ipv4, "IPv4 address") +
        " decimal" + copyBtn(r.decimal, "decimal IP value") + " hex" + copyBtn(r.hex, "hex IP value") +
        " binary" + copyBtn(r.binary, "binary IP value") + " reverse DNS" + copyBtn(r.reverseDns, "reverse DNS name") + "</p>";
    };
    $("ipConvForm").addEventListener("submit", function (e) { e.preventDefault(); runIpConvert(); });
    $("ipConvInput").addEventListener("input", runIpConvert);
    document.querySelectorAll("[data-ip-example]").forEach(function (btn) {
      btn.addEventListener("click", function () { $("ipConvInput").value = btn.getAttribute("data-ip-example"); runIpConvert(); });
    });
    runIpConvert();
  }

  if (kind === "iprange") {
    var runIpRange = function () {
      var out = $("ipRangeOut");
      var r = ipRangeToCidrs($("ipRangeStart").value, $("ipRangeEnd").value);
      if (r.error) { out.innerHTML = '<p class="form-error">' + esc(r.error) + "</p>"; return; }
      var list = r.blocks.map(function (b) { return b.cidr; }).join("\n");
      out.innerHTML = '<p style="margin-bottom:12px">Copy CIDR list' + copyBtn(list, "CIDR list") + "</p>" +
        "<p><strong>" + fmt(r.totalAddresses) + " addresses</strong> from " +
        esc(r.start) + " to " + esc(r.end) + ", covered exactly by " + r.blocks.length +
        (r.blocks.length === 1 ? " CIDR block:" : " CIDR blocks:") + "</p>" +
        rows(r.blocks.map(function (b) {
          return [b.cidr, b.network + " to " + b.broadcast + ", " + fmt(b.addresses) + " addresses"];
        }));
    };
    $("ipRangeForm").addEventListener("submit", function (e) { e.preventDefault(); runIpRange(); });
    ["ipRangeStart", "ipRangeEnd"].forEach(function (id) {
      $(id).addEventListener("input", runIpRange);
    });
    if ($("ipRangeSwap")) $("ipRangeSwap").addEventListener("click", function () {
      var t = $("ipRangeStart").value; $("ipRangeStart").value = $("ipRangeEnd").value; $("ipRangeEnd").value = t; runIpRange();
    });
    runIpRange();
  }

  if (kind === "macvendor") {
    var runMacVendor = function () {
      var out = $("macVendorOut");
      var r = macVendorLookup($("macVendorInput").value);
      if (r.error) { out.innerHTML = '<p class="form-error">' + esc(r.error) + "</p>"; return; }
      var verdict = r.known
        ? '<p class="form-success">Manufacturer: ' + esc(r.vendor) + "</p>"
        : '<p class="form-warn">Manufacturer not in the built-in list for prefix ' + esc(r.oui) + ". That can be normal for newer, virtual or locally administered addresses.</p>";
      out.innerHTML = verdict + rows([
        ["MAC address", r.mac],
        ["OUI prefix (first 3 bytes)", r.oui],
        ["Manufacturer", r.vendor || "Unknown from this list"],
        ["Address type", r.type],
        ["Prefixes in this list", fmt(r.tableSize) + " common manufacturer prefixes"]
      ]) + '<p style="margin-top:14px">Copy MAC' + copyBtn(r.mac, "MAC address") +
        " OUI prefix" + copyBtn(r.oui, "OUI prefix") +
        (r.vendor ? " manufacturer" + copyBtn(r.vendor, "manufacturer name") : "") + "</p>" +
        (r.note ? '<p class="muted" style="margin-top:12px">' + esc(r.note) + "</p>" : "");
    };
    $("macVendorForm").addEventListener("submit", function (e) { e.preventDefault(); runMacVendor(); });
    $("macVendorInput").addEventListener("input", runMacVendor);
    document.querySelectorAll("[data-macv-example]").forEach(function (btn) {
      btn.addEventListener("click", function () { $("macVendorInput").value = btn.getAttribute("data-macv-example"); runMacVendor(); });
    });
    runMacVendor();
  }

  if (kind === "yamljson") {
    var yamlDirection = "yaml2json";
    var setYamlDirection = function (dir) {
      yamlDirection = dir;
      $("yamlInputLabel").textContent = dir === "yaml2json" ? "YAML input" : "JSON input";
      $("yamlOutputLabel").textContent = dir === "yaml2json" ? "JSON output" : "YAML output";
      document.querySelectorAll("[data-yaml-dir]").forEach(function (btn) {
        btn.setAttribute("aria-pressed", btn.getAttribute("data-yaml-dir") === dir ? "true" : "false");
      });
    };
    var runYaml = function () {
      var out = $("yamlOutput"), msg = $("yamlMsg");
      var result = yamlDirection === "yaml2json"
        ? yamlToJson($("yamlInput").value)
        : jsonToYaml($("yamlInput").value);
      if (result.error) {
        out.value = "";
        msg.textContent = result.error;
        msg.className = "form-error";
        return;
      }
      out.value = yamlDirection === "yaml2json" ? result.json : result.yaml;
      msg.textContent = "Converted on this device. Nothing was sent anywhere.";
      msg.className = "muted";
    };
    var yamlDefault = $("yamlInput").value;
    var switchYaml = function (dir) {
      if (dir === yamlDirection) return;
      if ($("yamlOutput").value) {
        $("yamlInput").value = $("yamlOutput").value;
      } else if (!$("yamlInput").value.trim() || $("yamlInput").value === yamlDefault) {
        // Only replace an empty or untouched example. Invalid user text
        // is preserved and re-read in the new direction, never discarded.
        $("yamlInput").value = dir === "json2yaml"
          ? '{\n  "server": {\n    "host": "example.com",\n    "ports": [80, 443],\n    "tls": true\n  }\n}'
          : "server:\n  host: example.com\n  ports:\n    - 80\n    - 443\n  tls: true";
        yamlDefault = $("yamlInput").value;
      }
      setYamlDirection(dir);
      runYaml();
    };
    document.querySelectorAll("[data-yaml-dir]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        switchYaml(btn.getAttribute("data-yaml-dir"));
      });
    });
    $("yamlSwap").addEventListener("click", function () {
      switchYaml(yamlDirection === "yaml2json" ? "json2yaml" : "yaml2json");
    });
    $("yamlForm").addEventListener("submit", function (e) { e.preventDefault(); runYaml(); });
    $("yamlInput").addEventListener("input", runYaml);
    $("yamlDownload").addEventListener("click", function () {
      if (!$("yamlOutput").value) {
        $("yamlMsg").textContent = "Convert something first, then download the result.";
        $("yamlMsg").className = "form-warn";
        return;
      }
      downloadBlob($("yamlOutput").value,
        yamlDirection === "yaml2json" ? "converted.json" : "converted.yaml",
        yamlDirection === "yaml2json" ? "application/json" : "text/yaml");
    });
    setYamlDirection("yaml2json");
    runYaml();
  }

  if (kind === "jsoncsv") {
    var lastCsv = "";
    var runJsonCsv = function () {
      var out = $("jsonCsvOutput"), msg = $("jsonCsvMsg");
      var delimiter = $("jsonCsvDelimiter").value === "tab" ? "\t" : $("jsonCsvDelimiter").value;
      var result = jsonToCsv($("jsonCsvInput").value, {
        delimiter: delimiter,
        flatten: $("jsonCsvFlatten").checked
      });
      if (result.error) {
        out.value = ""; lastCsv = "";
        msg.textContent = "JSON input box: " + String(result.error).replace(/^JSON parse error:\s*/i, "this is not valid JSON yet. Check for missing quotes, commas or brackets. Detail: ");
        msg.className = "form-error";
        return;
      }
      lastCsv = result.csv;
      out.value = result.csv;
      msg.textContent = result.rowCount + (result.rowCount === 1 ? " row, " : " rows, ") +
        result.headers.length + " columns: " + result.headers.join(", ") + ".";
      msg.className = "muted";
    };
    $("jsonCsvForm").addEventListener("submit", function (e) { e.preventDefault(); runJsonCsv(); });
    ["jsonCsvInput", "jsonCsvDelimiter", "jsonCsvFlatten"].forEach(function (id) {
      $(id).addEventListener("input", runJsonCsv);
      $(id).addEventListener("change", runJsonCsv);
    });
    $("jsonCsvDownload").addEventListener("click", function () {
      if (lastCsv) downloadBlob(lastCsv, "converted.csv", "text/csv");
      else { $("jsonCsvMsg").textContent = "Convert valid JSON first, then download the CSV."; $("jsonCsvMsg").className = "form-warn"; }
    });
    runJsonCsv();
  }

  if (kind === "listconv") {
    var runList = function () {
      var result = convertList($("listInput").value, {
        splitBy: $("listSplit").value,
        joinBy: $("listJoin").value,
        sort: $("listSort").value,
        caseMode: $("listCase").value,
        dedupe: $("listDedupe").checked,
        dedupeCaseInsensitive: $("listDedupeCi").checked,
        reverse: $("listReverse").checked,
        trim: $("listTrim").checked,
        removeEmpty: $("listRemoveEmpty").checked,
        quote: $("listQuote").checked,
        prefix: $("listPrefix").value,
        suffix: $("listSuffix").value
      });
      $("listOutput").value = result.output;
      $("listCount").textContent = result.count === 0
        ? "No items yet. Paste your list in the box above, one item per line, or tap a preset."
        : result.count + (result.count === 1 ? " item" : " items") + " in the result.";
    };
    $("listForm").addEventListener("submit", function (e) { e.preventDefault(); runList(); });
    ["listInput","listSplit","listJoin","listSort","listCase","listDedupe","listDedupeCi",
     "listReverse","listTrim","listRemoveEmpty","listQuote","listPrefix","listSuffix"].forEach(function (id) {
      $(id).addEventListener("input", runList);
      $(id).addEventListener("change", runList);
    });
    document.querySelectorAll("[data-list-preset]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var preset = btn.getAttribute("data-list-preset");
        // A preset resets every option, so earlier sort, case, dedupe,
        // reverse or trim choices cannot leak into the preset result.
        $("listSplit").value = "newline";
        $("listSort").value = "none";
        $("listCase").value = "none";
        $("listDedupe").checked = true;
        $("listDedupeCi").checked = false;
        $("listReverse").checked = false;
        $("listTrim").checked = true;
        $("listRemoveEmpty").checked = true;
        $("listQuote").checked = preset === "ps";
        $("listJoin").value = "comma";
        $("listPrefix").value = preset === "sql" ? "'" : "";
        $("listSuffix").value = preset === "sql" ? "'" : "";
        if (preset === "sql") $("listCount").textContent = "SQL preset set. Your result below is ready to paste inside IN ( ).";
        runList();
        if (preset === "sql") $("listCount").textContent += " Paste it inside IN ( ) in your query.";
        if (preset === "ps") $("listCount").textContent += " Paste it after @() style array syntax, for example $servers = @( result ).";
      });
    });
    $("listDownload").addEventListener("click", function () {
      if ($("listOutput").value) downloadBlob($("listOutput").value + "\n", "list.txt");
      else $("listCount").textContent = "Add items to the list first, then download.";
    });
    runList();
  }

  if (kind === "urlparse") {
    var runUrlParse = function () {
      var out = $("urlOut");
      var r = parseUrlParts($("urlInput").value);
      if (r.error) { out.innerHTML = '<p class="form-error">' + esc(r.error) + "</p>"; return; }
      var html = "";
      if (r.isSafelink && r.safelinkOriginal) {
        html += '<p class="form-success">This is an Outlook SafeLink. The original address it points to is:</p>' +
          '<pre class="code-block">' + esc(r.safelinkOriginal) + "</pre>" +
          '<p style="margin-top:10px">Copy original' + copyBtn(r.safelinkOriginal, "original URL") + "</p>" +
          '<p class="muted">Check that original host carefully before opening it. SafeLinks scanning does not make a bad site safe, it only rewrites the link.</p>';
      } else if (r.isSafelink) {
        html += '<p class="form-error">This looks like an Outlook SafeLink, but it has no url parameter to decode.</p>';
      }
      r.warnings.forEach(function (w) {
        html += '<p class="form-warn">' + esc(w) + "</p>";
      });
      html += '<p style="margin-bottom:12px">Copy host' + copyBtn(r.host, "URL host") +
        " full URL" + copyBtn(r.href, "full URL") + "</p>";
      html += rows([
        ["Full URL", r.href],
        ["Protocol", r.protocol],
        ["Host", r.host],
        ["Hostname", r.hostname],
        ["Port", r.port],
        ["Path", r.path],
        ["Query string", r.query || "(none)"],
        ["Fragment (#)", r.hash || "(none)"],
        ["Username in URL", r.username || "(none)"]
      ]);
      if (r.params.length) {
        html += "<h3>Query parameters</h3>" + rows(r.params.map(function (p) {
          return [p[0], p[1]];
        })) + '<p style="margin-top:14px">' + r.params.map(function (p) {
          return "Copy " + esc(p[0]) + copyBtn(p[1], "value of " + p[0]);
        }).join(" ") + "</p>";
      }
      out.innerHTML = html;
    };
    $("urlForm").addEventListener("submit", function (e) { e.preventDefault(); runUrlParse(); });
    $("urlInput").addEventListener("input", runUrlParse);
    runUrlParse();
  }

  if (kind === "useragent") {
    var runUa = function () {
      var out = $("uaOut");
      var r = parseUserAgent($("uaInput").value);
      if (r.error) { out.innerHTML = '<p class="form-error">' + esc(r.error) + "</p>"; return; }
      var unknownUa = /unknown/i.test(r.browser) && /unknown/i.test(r.os);
      var summary = unknownUa
        ? "Unknown browser and operating system. This does not look like a standard browser user agent string. Check it was copied in full."
        : r.browser + (r.browserVersion ? " " + r.browserVersion : "") + " on " + r.os +
          (r.osVersion ? " " + r.osVersion : "") + ", " + String(r.device).toLowerCase() +
          (r.isBot ? ", looks like a bot" : "");
      out.innerHTML = '<p class="' + (unknownUa ? "form-warn" : "form-success") + '">' + esc(summary) + "</p>" + rows([
        ["Browser", r.browser + (r.browserVersion ? " " + r.browserVersion : "")],
        ["Operating system", r.os + (r.osVersion ? " (" + r.osVersion + ")" : "")],
        ["Device type", unknownUa ? "Unknown" : r.device],
        ["Rendering engine", r.engine || "Not identified"],
        ["Looks like a bot", r.isBot ? "Yes" : "No"]
      ]) + '<p style="margin-top:14px">Copy summary' + copyBtn(summary, "user agent summary") + "</p>";
    };
    $("uaForm").addEventListener("submit", function (e) { e.preventDefault(); runUa(); });
    $("uaInput").addEventListener("input", function () {
      $("uaDeviceOut").innerHTML = "";
      runUa();
    });
    var UA_EXAMPLES = {
      android: "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
      iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1",
      bot: "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"
    };
    document.querySelectorAll("[data-ua-example]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        $("uaInput").value = UA_EXAMPLES[btn.getAttribute("data-ua-example")] || "";
        $("uaDeviceOut").innerHTML = "";
        runUa();
      });
    });
    $("uaMine").addEventListener("click", function () {
      $("uaInput").value = navigator.userAgent;
      runUa();
      var tz = "";
      try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) {}
      $("uaDeviceOut").innerHTML = "<h3>This device, read locally</h3>" + rows([
        ["Screen", window.screen.width + " by " + window.screen.height +
          " (pixel ratio " + (window.devicePixelRatio || 1) + ")"],
        ["Browser window", window.innerWidth + " by " + window.innerHeight],
        ["Language", navigator.language || "Unknown"],
        ["Time zone", tz || "Unknown"],
        ["Touch points", String(navigator.maxTouchPoints || 0)],
        ["Online", navigator.onLine ? "Yes" : "No"]
      ]) + '<p class="muted">Read from your browser on this page only. Nothing is sent or stored.</p>';
    });
    runUa();
  }

  if (kind === "texttools") {
    var runText = function () {
      var value = $("textInput").value;
      var s = textStats(value);
      $("textStatsOut").innerHTML = rows([
        ["Words", fmt(s.words)],
        ["Characters", fmt(s.characters)],
        ["Characters without spaces", fmt(s.charactersNoSpaces)],
        ["Sentences", fmt(s.sentences)],
        ["Paragraphs", fmt(s.paragraphs)],
        ["Lines", fmt(s.lines)],
        ["Size as UTF-8", fmt(s.bytes) + " bytes"],
        ["Average word length", s.averageWordLength + " characters"],
        ["Reading time", s.readingTime + " (about 200 words a minute)"],
        ["Speaking time", s.speakingTime + " (about 130 words a minute)"]
      ]) + (s.topWords.length
        ? "<h3>Most used words</h3>" + rows(s.topWords.map(function (w) {
            return [w[0], w[1] + (w[1] === 1 ? " time" : " times")];
          }))
        : "");
      var c = caseConvert(value);
      var cases = [
        ["UPPERCASE", c.upper], ["lowercase", c.lower],
        ["Title Case", c.title], ["Sentence case", c.sentence],
        ["camelCase", c.camel], ["PascalCase", c.pascal],
        ["snake_case", c.snake], ["kebab-case", c.kebab],
        ["CONSTANT_CASE", c.constant], ["dot.case", c.dot]
      ];
      $("textCaseOut").innerHTML = (value.trim() ? "" : '<p class="muted">Type or paste text above and every case version will appear here.</p>') +
        cases.map(function (entry, i) {
          var id = "textCase" + i;
          return '<div class="form-group"><label for="' + id + '">' + esc(entry[0]) + "</label>" +
            '<div class="search-row"><textarea id="' + id + '" rows="2" readonly autocapitalize="none" autocorrect="off">' +
            esc(entry[1]) + "</textarea>" + copyBtn(entry[1], entry[0] + " version") + "</div></div>";
        }).join("");
    };
    $("textForm").addEventListener("submit", function (e) { e.preventDefault(); runText(); });
    $("textInput").addEventListener("input", runText);
    runText();
  }

  if (kind === "docker") {
    var runDocker = function () {
      var out = $("dockerOutput"), msg = $("dockerMsg");
      var result = dockerRunToCompose($("dockerInput").value);
      var svcOverride = $("dockerService") ? $("dockerService").value.trim() : "";
      if (!result.error && svcOverride) {
        if (!/^[A-Za-z0-9_.-]+$/.test(svcOverride)) {
          out.value = "";
          msg.innerHTML = '<span class="form-error">Service name box: use only letters, numbers, dots, dashes and underscores, with no spaces.</span>';
          return;
        }
        result.yaml = result.yaml.replace(/^ {2}[^:\n]+:/m, "  " + svcOverride + ":");
      }
      if (result.error) {
        out.value = "";
        msg.innerHTML = '<span class="form-error">' + esc(result.error) + "</span>";
        return;
      }
      out.value = result.yaml;
      msg.innerHTML = result.warnings.length
        ? result.warnings.map(function (w) {
            return '<span class="form-warn" style="display:block">' + esc(w) + "</span>";
          }).join("")
        : '<span class="muted">Converted on this device. Save it as compose.yaml, then run docker compose up -d.</span>';
    };
    $("dockerForm").addEventListener("submit", function (e) { e.preventDefault(); runDocker(); });
    $("dockerInput").addEventListener("input", runDocker);
    if ($("dockerService")) $("dockerService").addEventListener("input", runDocker);
    var DOCKER_EXAMPLES = {
      nginx: "docker run -d --name web -p 8080:80 nginx:1.27",
      postgres: "docker run -d --name db -e POSTGRES_PASSWORD=change-me -v pgdata:/var/lib/postgresql/data -p 5432:5432 postgres:16",
      redis: "docker run -d --name cache -p 6379:6379 redis:7"
    };
    document.querySelectorAll("[data-docker-example]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        $("dockerInput").value = DOCKER_EXAMPLES[btn.getAttribute("data-docker-example")] || "";
        if ($("dockerService")) $("dockerService").value = "";
        runDocker();
      });
    });
    $("dockerDownload").addEventListener("click", function () {
      if ($("dockerOutput").value) downloadBlob($("dockerOutput").value, "compose.yaml", "text/yaml");
      else $("dockerMsg").innerHTML = '<span class="form-warn">Convert a docker run command first, then download compose.yaml.</span>';
    });
    runDocker();
  }

  document.querySelectorAll("[data-copy-text]").forEach(function (btn) {
    var txt = btn.getAttribute("data-copy-text") || "";
    if (txt && !btn.getAttribute("aria-label")) btn.setAttribute("aria-label", "Copy " + txt);
  });

  if ($("cheatSearch")) {
    var cheatRows = Array.prototype.slice.call(document.querySelectorAll(".tool-panel table tbody tr"));
    var cheatHeads = Array.prototype.slice.call(document.querySelectorAll(".tool-panel h2, .tool-panel h3"));
    var runCheatFilter = function () {
      var q = $("cheatSearch").value.trim().toLowerCase();
      var shown = 0;
      cheatRows.forEach(function (row) {
        var hit = !q || row.textContent.toLowerCase().indexOf(q) !== -1;
        row.hidden = !hit;
        if (hit) shown++;
      });
      document.querySelectorAll(".tool-panel table").forEach(function (table) {
        var any = Array.prototype.some.call(table.querySelectorAll("tbody tr"), function (r) { return !r.hidden; });
        table.hidden = !any;
        var wrap = table.closest ? table.closest(".table-scroll") : null;
        if (wrap) wrap.hidden = !any;
      });
      cheatHeads.forEach(function (head) {
        var el = head.nextElementSibling, any = false;
        while (el && !/^(H2|H3)$/.test(el.tagName)) {
          if (el.tagName === "TABLE" && !el.hidden) any = true;
          if (el.querySelector && el.querySelector("table:not([hidden])")) any = true;
          el = el.nextElementSibling;
        }
        head.hidden = q ? !any : false;
      });
      if ($("cheatCount")) {
        $("cheatCount").textContent = q
          ? shown + " matching " + (shown === 1 ? "entry" : "entries") + (shown === 0 ? ". No match. Try a shorter word." : ".")
          : cheatRows.length + " entries. Type above to filter.";
      }
    };
    $("cheatSearch").addEventListener("input", runCheatFilter);
    runCheatFilter();
  }
})();
