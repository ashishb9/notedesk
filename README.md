# NoteDesk

Free IT tools, step by step troubleshooters, practice quizzes and plain
troubleshooting notes. Live at https://notedeskapp.com, hosted on GitHub
Pages from the `main` branch of this repository. Static HTML, CSS and
JavaScript only, no build step.

## Site structure

- `index.html` homepage: tool grid, troubleshooters, quizzes, notes link
- `tools.html` plus `tools/*.html`: 38 tools. Subnet calculator, password
  generator (with character exclusions and a passphrase mode), PowerShell
  command builder, cron expression builder, chmod calculator, JSON
  formatter, DNS record checker, common ports reference,
  RAID calculator, bandwidth calculator, UUID generator, Base64 and URL
  encoding tools, Unix timestamp converter, HTTP status codes reference,
  Windows event ID lookup, text diff checker, world clock and time
  zone converter, certificate expiry checker, JWT decoder, hash
  generator, email authentication checker, regex tester, CIDR overlap
  checker, MAC address tools, QR and WiFi QR generators, IP converter,
  IPv4 range to CIDR, MAC vendor lookup, YAML and JSON converter, JSON
  to CSV, list converter, URL and SafeLink decoder, user agent parser,
  text statistics and case converter, Docker run to Compose converter,
  Git and regex cheatsheets. Logic lives in `tools.js`.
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

## Domain, HTTPS and www (one time user fix)

The apex domain works, but `www` and the http to https redirect need these
one time steps, in this order. They can only be done by the account owner.

1. Add the www record at Porkbun. Sign in at https://porkbun.com, open
   Domain Management, find `notedeskapp.com` and open its DNS records.
   Add a new record with exactly these values, then save it:
   - Type: `CNAME`
   - Host: `www`
   - Answer: `ashishb9.github.io`
   - TTL: leave the default
   Leave the existing apex records for `notedeskapp.com` as they are. Do
   not add `www` as an A record.
2. Confirm the custom domain in GitHub. Open the `ashishb9/notedesk`
   repository, go to Settings, then Pages. Under Custom domain it must say
   `notedeskapp.com`. If it is empty or different, type `notedeskapp.com`
   and click Save. If it already says that, leave it alone.
3. Wait for DNS and the certificate. GitHub checks the DNS records and
   provisions an HTTPS certificate for the domain. This can take a few
   minutes and sometimes longer. The Enforce HTTPS checkbox on the same
   Settings, Pages screen stays unavailable or shows a warning until the
   certificate is ready.
4. Re-toggle Enforce HTTPS once the certificate has provisioned. On
   Settings, Pages, tick Enforce HTTPS. If it was already ticked from
   before, untick it, wait a few seconds, then tick it again, so GitHub
   applies the redirect with the new certificate in place.
5. Test all three addresses. `https://notedeskapp.com` loads the site,
   and `http://notedeskapp.com`, `http://www.notedeskapp.com` and
   `https://www.notedeskapp.com` should all redirect to it. The http
   redirect follows from Enforce HTTPS, so no extra redirect rule is
   needed at Porkbun or anywhere else. If www does not resolve yet, the
   DNS change is still propagating; wait and test again before changing
   anything else.

## Analytics (optional, off by default)

Analytics uses GoatCounter, which is free and does not use cookies. Nothing
is loaded until a code is set.

1. Sign up free at https://www.goatcounter.com and create a site. You get a
   code like `notedesk` (your stats live at `https://notedesk.goatcounter.com`).
2. In `script.js`, set `GOATCOUNTER_CODE` to that code.
3. Commit and push. Page views start appearing in your GoatCounter dashboard.

## Search Console

After changes that add, remove or rename pages, resubmit the sitemap so
Google picks the new list up:

1. Open Google Search Console and select the `notedeskapp.com` property.
2. In the left menu, under Indexing, click Sitemaps.
3. In the "Add a new sitemap" box, enter `sitemap.xml` and click Submit.
   The full address is https://notedeskapp.com/sitemap.xml.
4. Check the submitted sitemaps list shows status Success. The discovered
   pages count updates after Google next reads the file, so it may lag
   behind the 81 URLs currently in `sitemap.xml`.

## Housekeeping

`img/tech-pattern.jpg` (about 1.4 MB) and `ticker.js` are no longer
referenced by any page and are safe to delete. The push route used for
site updates cannot delete files, so delete them in the GitHub web UI.
Each file is its own commit there:

1. Open the `ashishb9/notedesk` repository on GitHub.
2. Click the `img` folder, then click `tech-pattern.jpg`.
3. Click the trash icon (Delete this file) at the top right of the file
   view, then click Commit changes and confirm the commit.
4. Go back to the repository root file list and click `ticker.js`.
5. Click the trash icon (Delete this file) at the top right of the file
   view, then click Commit changes and confirm the commit.

## Monetization readiness

The site is prepared for advertising later, but no ad code is running yet.
Traffic comes first: ads on a site with no visitors earn nothing and make
tools harder to use.

Already in place:

- `privacy.html` and `terms.html`, linked from every footer, describing
  actual behaviour (browser-side tools, Cloudflare DNS lookups, Google
  Fonts, Web3Forms contact form, cookieless GoatCounter when enabled) and
  disclosing future AdSense advertising.
- `ads.txt` with a comment placeholder. After AdSense approval, replace
  the comment with the publisher line Google provides. Never invent a
  publisher ID.
- About and contact pages interlinked with privacy and terms.

AdSense application checklist (apply only when traffic is steady):

1. GoatCounter analytics enabled and showing regular real visitors.
2. Search Console showing indexed pages and growing impressions.
3. Privacy, terms, about and contact pages live and linked (done).
4. Original, useful content on every page, no broken links, https on
   both the bare domain and www.
5. Apply at google.com/adsense with notedeskapp.com, add the verification
   code Google gives you exactly where it asks, then wait for review.
6. After approval, put the real publisher line in `ads.txt`, update the
   privacy page advertising section if Google asks for specific wording,
   and add ad units in tasteful spots only: below the tool output, at the
   end of guide sections, or in the footer area. Never popups, never
   covering buttons or inputs, never above the tool itself.
7. Keep page speed and repeat visits ahead of ad density. One extra ad
   unit is not worth losing the bookmark.

See `TRAFFIC.md` for the traffic plan that has to come first.
