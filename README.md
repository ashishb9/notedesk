# NoteDesk

NoteDesk is a personal tech reference site by Ashish B, an application support engineer. It collects short, practical troubleshooting notes for Windows, Linux, PowerShell, networking, dev tools, productivity and cybersecurity, written from real support experience.

Live site: https://notedeskapp.com

## Structure

- `index.html`: homepage with topic links and featured notes
- `notes.html`: searchable, filterable list of all notes
- `notes.json`: the note data (title, category, problem, fixes)
- `about.html` and `contact.html`: about the author and a contact form
- `404.html`: custom not found page
- `style.css`: all styles, including dark and light themes
- `script.js`: theme toggle, featured notes, notes search, filters and the note modal
- `ticker.js`: homepage news ticker
- `img/`: favicon, background pattern and profile photo
- `sitemap.xml` and `robots.txt`: search engine discovery

## How to add a note

1. Open `notes.json`.
2. Add a new object to the list with a unique `id`, a `category` (one of `windows`, `linux`, `web`, `productivity`, `dev`, `cybersecurity`), a `title`, a short `problem` description, and a `fixes` list.
3. Each fix has a `title` and a `steps` list of plain text steps.
4. Check the JSON is valid before committing (for example with `python3 -m json.tool notes.json`).
5. Commit and push. The notes page and homepage pick the new note up automatically.

Notes can be linked directly with `notes.html#note-<id>`, and searched with `notes.html?search=<term>`.

## Deployment

The site is plain static HTML, CSS and JavaScript with no build step. Any static host works: publish the repository root and point the domain at it. After deploying, submit `https://notedeskapp.com/sitemap.xml` in Google Search Console so new pages get indexed.

## License

MIT. See `LICENSE`.
