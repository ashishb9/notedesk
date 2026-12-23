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
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="{SITE}/img/favicon.png">
<meta property="og:image:alt" content="NoteDesk logo">
<link rel="icon" type="image/png" href="{prefix}img/favicon.png">
<link rel="manifest" href="{prefix}manifest.json">
<meta name="theme-color" content="#062a2a">{extra}
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;600;700&amp;family=Inter:wght@400;500;600&amp;family=JetBrains+Mono:wght@400;600&amp;display=swap" rel="stylesheet">
<link rel="stylesheet" href="{prefix}style.css">
<script>try{{var t=localStorage.getItem('notedesk-theme');if(t)document.documentElement.dataset.theme=t;}}catch(e){{}}</script>
</head>
"""


def header(prefix, active=""):
    def cls(name):
        return ' class="active"' if name == active else ""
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
  <div class="wrap footer-inner">
    <div>
      <p class="footer-brand"><img class="brand-logo" src="{prefix}img/favicon.png" alt="" width="38" height="38"> NoteDesk</p>
      <p class="muted">Free IT tools, step by step troubleshooters, practice quizzes and plain troubleshooting notes.</p>
    </div>
    <nav aria-label="Footer">
      <a href="{prefix}tools.html">Tools</a>
      <a href="{prefix}troubleshoot.html">Troubleshoot</a>
      <a href="{prefix}quiz.html">Quizzes</a>
      <a href="{prefix}notes.html">Notes</a>
      <a href="{prefix}about.html">About</a>
      <a href="{prefix}contact.html">Contact</a>
    </nav>
    <div class="footer-contact">
      <a href="mailto:b9.ashish@gmail.com">b9.ashish@gmail.com</a>
      <a href="https://www.linkedin.com/in/ashishb9" rel="noopener">LinkedIn</a>
    </div>
  </div>
  <div class="wrap footer-base"><p>&copy; <span data-year>2026</span> NoteDesk. All rights reserved.</p></div>
</footer>
<button class="back-top" type="button" data-back-top aria-label="Back to top">Top</button>
<script src="{prefix}script.js"></script>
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
    related = [n for n in notes if n["category"] == note["category"] and n["id"] != note["id"]][:3]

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
            f'        <a class="related-card" href="{slugify(n["title"])}.html"><span class="tag">{html.escape(cat)}</span><strong>{html.escape(n["title"])}</strong><span>{html.escape(plain(n["problem"]))}</span></a>'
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
    return head(f"{note['title']} | NoteDesk", plain(note["problem"]), canonical, prefix, extra) + header(prefix, "notes") + f"""<main id="main">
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
        with open(os.path.join(out_dir, slug + ".html"), "w", encoding="utf-8") as fh:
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
