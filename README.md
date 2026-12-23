# NoteDesk

Personal tech reference site of Ashish B, Application Support Engineer.
Live at https://notedeskapp.com

Short, tested fixes for Windows, Linux, networking and everyday support
work. Problem first, then the fix in numbered steps. No filler.

## Structure

- `index.html` homepage
- `notes.html` searchable, filterable notes index
- `notes/<slug>.html` one generated page per note
- `notes.json` the source data for every note
- `about.html`, `contact.html`, `404.html`
- `style.css` and `script.js` shared design system and behavior
- `tools/generate_notes.py` builds note pages and `sitemap.xml`
- `img/` images (favicon, profile photo)

## Adding a note

1. Add an entry to `notes.json` with a unique `id`, `title`, `category`,
   `problem`, and `fixes` (each fix has a `title` and `steps`).
   Categories: windows, linux, web, dev, productivity, cybersecurity.
   Steps may contain simple HTML such as `<code>` and `<kbd>`.
2. Run the generator from the repository root:

   ```
   python3 tools/generate_notes.py
   ```

   This writes `notes/<slug>.html` for every note and refreshes
   `sitemap.xml`.
3. Commit `notes.json`, the generated files in `notes/`, and
   `sitemap.xml`. The homepage, index, search and topic counts update
   automatically from `notes.json`.

## Deployment

Plain static HTML, CSS and JavaScript. No build step at deploy time.
Pushing to `main` publishes the site through the existing static host.
The contact form posts to Web3Forms from the browser.

## License

See `LICENSE`.

## Analytics (optional, off by default)

Visitor counting uses GoatCounter: free for personal sites, privacy
friendly, no cookies and no consent banner needed. It is disabled
until a site code is set, and while disabled the site makes no
analytics requests at all.

To enable it:

1. Create a free account at https://www.goatcounter.com and choose a
   site code, for example `notedesk`. Your dashboard will be at
   `https://notedesk.goatcounter.com`.
2. In `script.js`, set `GOATCOUNTER_CODE` to that code:
   `var GOATCOUNTER_CODE = "notedesk";`
3. Commit and push `script.js`. Counting starts on the next page load.

## Repository tidy

`img/tech-pattern.jpg` (about 1.4 MB) and `ticker.js` are leftovers
from the previous design and are not referenced by any page. They are
safe to delete. Deletion cannot be done through the snapshot push
route, so remove them in the GitHub web UI: open the file, click the
trash icon, and commit the deletion to `main`.
