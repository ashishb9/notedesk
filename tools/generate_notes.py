#!/usr/bin/env python3
"""Generate one static page per note from notes.json, plus sitemap.xml.

Usage: python3 tools/generate_notes.py
Run from the repository root after editing notes.json, then commit the
generated files in notes/ and the updated sitemap.xml.
"""
import html
import json
import math
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = "https://notedeskapp.com"
CATEGORIES = {
    "windows": "Windows and System",
    "linux": "Linux and Commands",
    "web": "Web Development",
    "dev": "Dev Tools and Setup",
    "productivity": "Productivity",
    "cybersecurity": "Cybersecurity",
}


def slugify(title):
    slug = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")
    return slug or "note"


def plain(text):
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", text)).strip()


def reading_minutes(note):
    words = len(plain(note["problem"]).split())
    for fix in note.get("fixes", []):
        words += len(plain(fix["title"]).split())
        for step in fix["steps"]:
            words += len(plain(step).split())
    return max(1, math.ceil(words / 180))


def commands_in(fix):
    cmds = []
    for step in fix["steps"]:
        for code in re.findall(r"<code>(.*?)</code>", step, re.S):
            text = html.unescape(plain(code)).strip()
            # Only surface things that look like commands, not inline terms.
            if text and (" " in text or "/" in text or text.endswith((".exe", ".sh"))):
                if text not in cmds:
                    cmds.append(text)
    return cmds


# Related notes are scored, not taken as the first few in the category.
# Each note becomes a keyword vector: title and any tags/keywords fields
# weigh most, then the problem text, fix titles and steps. Rare keywords
# weigh more than common ones (inverse document frequency), and cosine
# similarity keeps long notes from winning just by mentioning more words.
# A small bonus goes to notes in the same category and to notes sharing a
# topic below, so cross-category matches (for example DNS and Wi-Fi) can
# still surface. Ties break towards the newer note, then by title, so the
# output is deterministic and newer notes are never shut out.
STOPWORDS = set(
    "the a an and or to of in on for with you your is are be will can how "
    "using use used if it this that from by as at not no do does when then "
    "than into over after before every each like via per working error "
    "issue cannot advanced setting method step click select".split()
)
TOPIC_KEYWORDS = {
    "network": set("dns network wifi internet hostname port vpn wireguard "
                   "wireshark nmap packet router ethernet tcp udp firewall "
                   "subnet ping connectivity".split()),
    "remote": set("ssh remoting remote vpn wireguard winrm session".split()),
    "windows": set("windows powershell registry dism sfc profile bsod "
                   "microsoft".split()),
    "linux": set("linux apt systemd bash shell ubuntu debian chmod root "
                 "wsl".split()),
    "git": set("git commit branch rebase hook push merge repository".split()),
    "web": set("website web css html javascript webpack cors api http "
               "layout mobile browser".split()),
    "security": set("encryption key password vulnerability secure vpn "
                    "firewall denied permission".split()),
    "automation": set("script automate automation hook alias powershell "
                      "repetitive".split()),
    "performance": set("slow startup performance disk speed boot".split()),
    "service": set("service systemd stopping".split()),
    "cors": set("cors origin header preflight browser api fetch".split()),
    "markdown": set("markdown documentation readme table syntax".split()),
    "disk": set("disk space du df storage cleanup inode".split()),
    "mobile": set("mobile layout responsive viewport css width".split()),
}


def keywords(text):
    words = []
    for word in re.findall(r"[a-z0-9]+", plain(text).lower()):
        if word in STOPWORDS or len(word) < 3:
            continue
        if len(word) > 4 and word.endswith("ies"):
            word = word[:-3] + "y"
        elif len(word) > 4 and word.endswith("s") and not word.endswith("ss"):
            word = word[:-1]
        words.append(word)
    return words


def note_keyword_weights(note):
    weights = {}

    def add(text, weight):
        for word in set(keywords(text)):
            weights[word] = max(weights.get(word, 0), weight)

    add(note["title"], 5)
    for field in ("tags", "keywords"):
        value = note.get(field) or []
        if isinstance(value, str):
            value = [value]
        for item in value:
            add(str(item), 5)
    add(note["problem"], 3)
    for fix in note.get("fixes", []):
        add(fix["title"], 2)
        for step in fix["steps"]:
            add(step, 1)
    return weights


def related_notes(note, notes, limit=3):
    weights = {n["id"]: note_keyword_weights(n) for n in notes}
    doc_freq = {}
    for words in weights.values():
        for word in words:
            doc_freq[word] = doc_freq.get(word, 0) + 1
    total = len(notes)
    vectors = {
        note_id: {
            word: weight * (math.log((total + 1) / (doc_freq[word] + 0.5)) + 0.5)
            for word, weight in words.items()
        }
        for note_id, words in weights.items()
    }
    norms = {
        note_id: math.sqrt(sum(value * value for value in vector.values())) or 1.0
        for note_id, vector in vectors.items()
    }

    def topics(note_id):
        # Only title, problem and fix-title keywords (weight 2 or more)
        # count towards a topic, so an incidental mention in a step does
        # not pull in unrelated notes.
        strong = {w for w, weight in weights[note_id].items() if weight >= 2}
        return {name for name, terms in TOPIC_KEYWORDS.items() if strong & terms}

    own_topics = topics(note["id"])
    scored = []
    for other in notes:
        if other["id"] == note["id"]:
            continue
        shared = set(vectors[note["id"]]) & set(vectors[other["id"]])
        score = sum(
            vectors[note["id"]][word] * vectors[other["id"]][word]
            for word in shared
        ) / (norms[note["id"]] * norms[other["id"]])
        score += 0.02 * len(own_topics & topics(other["id"]))
        if other["category"] == note["category"]:
            score += 0.015
        scored.append((round(score, 6), other))
    scored.sort(key=lambda item: (-item[0], -item[1]["id"], item[1]["title"]))
    return [other for _score, other in scored[:limit]]


def head(title, description, canonical, prefix, extra=""):
    t = html.escape(title)
    d = html.escape(description[:160])
    return f"""<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>{t}</title>
<meta name="description" content="{d}">
<link rel="canonical" href="{canonical}">
<meta property="og:type" content="article">
<meta property="og:title" content="{t}">
<meta property="og:description" content="{d}">
<meta property="og:url" content="{canonical}">
<meta property="og:image" content="{SITE}/img/favicon.png">
<meta property="og:image:width" content="960">
<meta property="og:image:height" content="960">
<meta property="og:image:alt" content="NoteDesk logo">
<meta property="og:site_name" content="NoteDesk">
<meta property="og:locale" content="en_IN">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{t}">
<meta name="twitter:description" content="{d}">
<meta name="twitter:image" content="{SITE}/img/favicon.png">
<meta name="twitter:image:alt" content="NoteDesk logo">
<link rel="icon" type="image/png" href="{prefix}img/favicon.png">
<link rel="apple-touch-icon" href="{prefix}img/favicon.png">
<link rel="manifest" href="{prefix}manifest.json">
<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#062a2a">
<meta name="theme-color" media="(prefers-color-scheme: light)" content="#f3f6f5">{extra}
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@600;700&amp;family=Inter:wght@400;600&amp;family=JetBrains+Mono:wght@400;600&amp;display=swap" rel="stylesheet">
<link rel="stylesheet" href="{prefix}style.css?v=10">
<script>try{{var t=localStorage.getItem('notedesk-theme');if(t)document.documentElement.dataset.theme=t;}}catch(e){{}}</script>
</head>
"""


def header(prefix, active=""):
    def cls(name):
        return ' class="active" aria-current="page"' if name == active else ""
    return f"""<body>
<a class="skip-link" href="#main">Skip to content</a>
<header class="site-header">
  <div class="wrap header-inner">
    <a class="brand" href="{prefix}index.html"><img class="brand-logo" src="{prefix}img/favicon.png" alt="" width="38" height="38"> NoteDesk</a>
    <nav class="site-nav" aria-label="Main">
      <a href="{prefix}tools.html"{cls('tools')}>Tools</a>
      <a href="{prefix}troubleshoot.html"{cls('troubleshoot')}>Troubleshoot</a>
      <a href="{prefix}quiz.html"{cls('quiz')}>Quizzes</a>
      <a href="{prefix}notes.html"{cls('notes')}>Notes</a>
      <a href="{prefix}about.html"{cls('about')}>About</a>
      <a href="{prefix}contact.html"{cls('contact')}>Contact</a>
    </nav>
    <button class="theme-toggle" type="button" data-theme-toggle aria-label="Toggle color theme">Theme</button>
  </div>
</header>
"""


def footer(prefix):
    return f"""<footer class="site-footer">
  <div class="wrap footer-inner footer-cols">
    <div>
      <p class="footer-brand"><img class="brand-logo" src="{prefix}img/favicon.png" alt="" width="38" height="38" loading="lazy"> NoteDesk</p>
      <p class="muted">Free IT tools, step by step troubleshooters, practice quizzes and plain troubleshooting notes. No sign up. Press <kbd>/</kbd> to search.</p>
    </div>
    <nav aria-label="Footer tools"><h2 class="footer-head">Tools</h2>
      <a href="{prefix}tools.html">All tools</a><a href="{prefix}categories/networking-tools.html">Networking Tools</a><a href="{prefix}categories/windows-tools.html">Windows and System Tools</a><a href="{prefix}categories/security-tools.html">Security Tools</a><a href="{prefix}categories/developer-tools.html">Developer Tools</a><a href="{prefix}categories/productivity-tools.html">Productivity Tools</a>
    </nav>
    <nav aria-label="Footer site"><h2 class="footer-head">Site</h2>
      <a href="{prefix}troubleshoot.html">Troubleshoot</a><a href="{prefix}quiz.html">Quizzes</a><a href="{prefix}notes.html">Notes</a><a href="{prefix}changelog.html">Changelog</a><a href="{prefix}about.html">About</a><a href="{prefix}contact.html">Contact</a>
    </nav>
    <nav aria-label="Footer legal"><h2 class="footer-head">Legal</h2>
      <a href="{prefix}privacy.html">Privacy</a><a href="{prefix}terms.html">Terms</a>
      <a href="mailto:b9.ashish@gmail.com">b9.ashish@gmail.com</a>
      <a href="https://www.linkedin.com/in/ashishb9" rel="noopener">LinkedIn</a>
    </nav>
  </div>
  <div class="wrap footer-base"><p>&copy; <span data-year>2026</span> NoteDesk.</p></div>
</footer>
<button class="back-top" type="button" data-back-top aria-label="Back to top">Top</button>
<script defer src="{prefix}script.js?v=10"></script>
</body>
</html>
"""

def note_page(note, notes):
    prefix = "../"
    slug = slugify(note["title"])
    canonical = f"{SITE}/notes/{slug}.html"
    cat = CATEGORIES.get(note["category"], note["category"].title())
    minutes = reading_minutes(note)
    methods = note.get("fixes", [])
    related = related_notes(note, notes)

    toc = ['<li><a href="#problem">Problem</a></li>']
    for i, fix in enumerate(methods, 1):
        toc.append(f'<li><a href="#method-{i}">{html.escape(plain(fix["title"]))}</a></li>')
    if related:
        toc.append('<li><a href="#related">Related notes</a></li>')

    sections = []
    for i, fix in enumerate(methods, 1):
        steps = "\n".join(f"          <li>{step}</li>" for step in fix["steps"])
        cmds = commands_in(fix)
        terminal = ""
        if cmds:
            body = html.escape("\n".join(cmds))
            terminal = f"""
        <div class="terminal">
          <div class="terminal-bar"><span class="dot"></span><span class="dot"></span><span class="dot"></span><span class="terminal-title">commands</span><button class="copy-btn" type="button" data-copy>Copy</button></div>
          <pre><code>{body}</code></pre>
        </div>"""
        sections.append(f"""      <section class="note-section" id="method-{i}">
        <h2><span class="section-num">{i:02d}</span> {html.escape(plain(fix['title']))}</h2>
        <ol class="steps">
{steps}
        </ol>{terminal}
      </section>""")

    related_html = ""
    if related:
        cards = "\n".join(
            f'        <a class="related-card" href="{n.get("_slug") or slugify(n["title"])}.html"><span class="tag">{html.escape(CATEGORIES.get(n["category"], n["category"].title()))}</span><strong>{html.escape(n["title"])}</strong><span>{html.escape(plain(n["problem"]))}</span></a>'
            for n in related
        )
        related_html = f"""      <section class="note-section" id="related">
        <h2>Related notes</h2>
        <div class="related-grid">
{cards}
        </div>
      </section>"""

    crumbs = {"@context": "https://schema.org", "@type": "BreadcrumbList",
              "itemListElement": [
                  {"@type": "ListItem", "position": 1, "name": "Home", "item": SITE + "/"},
                  {"@type": "ListItem", "position": 2, "name": "Notes", "item": SITE + "/notes.html"},
                  {"@type": "ListItem", "position": 3, "name": note["title"], "item": canonical}]}
    extra = "\n<script type=\"application/ld+json\">" + json.dumps(crumbs) + "</script>"
    desc = plain(note["problem"])
    if len(desc) < 70:
        desc = desc.rstrip(".") + ". Step by step fixes that work, explained in plain language."
    title = note["title"] if len(note["title"]) > 54 else note["title"] + " | NoteDesk"
    return head(title, desc, canonical, prefix, extra) + header(prefix, "notes") + f"""<main id="main">
  <section class="note-hero">
    <div class="wrap">
      <nav class="breadcrumb" aria-label="Breadcrumb"><a href="../index.html">Home</a> <span aria-hidden="true">/</span> <a href="../notes.html">Notes</a> <span aria-hidden="true">/</span> <a href="../notes.html?category={note['category']}">{html.escape(cat)}</a></nav>
      <h1>{html.escape(note['title'])}</h1>
      <p class="lede">{html.escape(plain(note['problem']))}</p>
      <div class="meta-tiles">
        <div class="meta-tile"><span>Category</span><strong>{html.escape(cat)}</strong></div>
        <div class="meta-tile"><span>Reading time</span><strong>{minutes} min</strong></div>
        <div class="meta-tile"><span>Methods</span><strong>{len(methods)}</strong></div>
        <div class="meta-tile"><span>Note</span><strong>#{note['id']}</strong></div>
      </div>
    </div>
  </section>
  <div class="wrap note-layout">
    <aside class="toc" aria-label="Contents">
      <p class="toc-title">Contents</p>
      <ul>
        {''.join(toc)}
      </ul>
      <a class="toc-back" href="../notes.html?category={note['category']}">More {html.escape(cat)} notes</a>
    </aside>
    <article class="note-body">
      <section class="note-section" id="problem">
        <h2><span class="section-num">00</span> Problem</h2>
        <div class="callout"><p>{note['problem']}</p></div>
      </section>
{chr(10).join(sections)}
{related_html}
    </article>
  </div>
</main>
""" + footer(prefix)


def main():
    with open(os.path.join(ROOT, "notes.json"), encoding="utf-8") as fh:
        notes = json.load(fh)
    out_dir = os.path.join(ROOT, "notes")
    os.makedirs(out_dir, exist_ok=True)
    seen = {}
    for note in notes:
        slug = slugify(note["title"])
        if slug in seen:
            slug = f"{slug}-{note['id']}"
        seen[slug] = note["id"]
        note["_slug"] = slug
    for note in notes:
        with open(os.path.join(out_dir, note["_slug"] + ".html"), "w", encoding="utf-8") as fh:
            fh.write(note_page(note, notes))
    # Sitemap covers every public page on disk, so tools, troubleshooters
    # and quizzes stay listed when notes are regenerated.
    priority = {"/": "1.0", "/tools.html": "0.9", "/notes.html": "0.9",
                "/troubleshoot.html": "0.8", "/quiz.html": "0.8",
                "/about.html": "0.7", "/contact.html": "0.6"}
    paths = ["/"]
    for dirpath, _dirs, files in os.walk(ROOT):
        for name in sorted(files):
            if not name.endswith(".html") or name == "404.html":
                continue
            rel = os.path.relpath(os.path.join(dirpath, name), ROOT).replace(os.sep, "/")
            if rel == "index.html":
                continue
            paths.append("/" + rel)
    urls = [(path, priority.get(path, "0.8")) for path in sorted(set(paths),
            key=lambda x: (x != "/", x))]
    lines = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    for path, priority in urls:
        lines.append(f"  <url><loc>{SITE}{path}</loc><priority>{priority}</priority></url>")
    lines.append("</urlset>")
    with open(os.path.join(ROOT, "sitemap.xml"), "w", encoding="utf-8") as fh:
        fh.write("\n".join(lines) + "\n")
    print(f"Generated {len(notes)} note pages and sitemap with {len(urls)} URLs.")


if __name__ == "__main__":
    main()
