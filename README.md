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
