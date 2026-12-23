# NoteDesk

Free IT tools, step by step troubleshooters, practice quizzes and plain
troubleshooting notes. Live at https://notedeskapp.com, hosted on GitHub
Pages from the `main` branch of this repository. Static HTML, CSS and
JavaScript only, no build step.

## Site structure

- `index.html` homepage: tool grid, troubleshooters, quizzes, notes link
- `tools.html` plus `tools/*.html`: 24 tools. Subnet calculator, password
  generator, PowerShell command builder, cron expression builder, chmod
  calculator, JSON formatter, DNS record checker, common ports reference,
  RAID calculator, bandwidth calculator, UUID generator, Base64 and URL
  encoding tools, Unix timestamp converter, HTTP status codes reference,
  Windows event ID lookup, text diff checker, world clock and time
  zone converter, certificate expiry checker, JWT decoder, hash
  generator, email authentication checker, regex tester, CIDR overlap
  checker, MAC address tools. Logic lives in `tools.js`.
- `troubleshoot.html` plus `troubleshoot/*.html`: 6 interactive yes or no
  decision trees (Wi-Fi, Outlook, slow PC, printer, PC will not turn on,
  VPN internal sites). Data is a JSON block on each page, engine in
  `troubleshoot.js`.
- `quiz.html` plus `quiz/*.html`: 5 practice quizzes (Windows Server,
  networking, application support interview, PowerShell, cybersecurity).
  Data is a JSON block on each page, engine in `quiz.js`.
- `manifest.json` and `sw.js`: installable app metadata and an offline
  service worker (network first for pages, cache first for assets, so
  tools keep working offline without trapping anyone on stale pages).
  Registered from `script.js` on https only.
- `notes.html`, `notes/*.html`, `notes.json`: the notes library. One static
  page per note, generated from `notes.json`.
- `about.html`, `contact.html`, `404.html`. The notes library has 39 notes
  and the sitemap lists 81 URLs.
- `style.css` shared styles (dark and light themes), `script.js` shared
  behaviour (theme toggle, notes index, contact form, analytics switch).
- `CNAME` tells GitHub Pages the custom domain. Do not remove it.

## Adding a note

1. Add the entry to `notes.json` following the existing shape.
2. Run `python3 tools/generate_notes.py` from the repository root. This
   regenerates every note page and `sitemap.xml` (the sitemap is built by
   scanning the repository, so tool, troubleshooter and quiz pages stay
   listed).
3. Commit `notes.json`, the generated `notes/` files and `sitemap.xml`.

## Adding a tool, troubleshooter or quiz

Copy an existing page in `tools/`, `troubleshoot/` or `quiz/`, keep the
header, footer and meta pattern, and add a card linking to it on the
matching index page (and the homepage if it earns a spot). Tool logic goes
in `tools.js` keyed by the page's `data-tool` attribute. Troubleshooters
and quizzes only need their JSON data block edited. Then run
`python3 tools/generate_notes.py` once to refresh the sitemap.

## Analytics (optional, off by default)

Analytics uses GoatCounter, which is free and does not use cookies. Nothing
is loaded until a code is set.

1. Sign up free at https://www.goatcounter.com and create a site. You get a
   code like `notedesk` (your stats live at `https://notedesk.goatcounter.com`).
2. In `script.js`, set `GOATCOUNTER_CODE` to that code.
3. Commit and push. Page views start appearing in your GoatCounter dashboard.

## Housekeeping

`img/tech-pattern.jpg` (about 1.4 MB) is no longer referenced by any page
and is safe to delete. The push route used for site updates cannot delete
files, so delete it in the GitHub web UI: open the repository, go to the
`img` folder, click `tech-pattern.jpg`, click the trash icon (Delete this
file), then Commit changes. `ticker.js` is also unused and can be deleted
the same way.
