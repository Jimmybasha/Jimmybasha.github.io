# Portfolio

Personal portfolio for Ahmed Gamal, a .NET developer in Cairo.

Static site: HTML, one stylesheet, one small script that renders the project list,
one SVG favicon. No build step, no external fonts or assets, no analytics.

## Files

- `index.html` — the page
- `styles.css` — all styling
- `app.js` — renders the project list from `projects.json`
- `projects.json` — the projects, edited through the admin page
- `ahmed-gamal-cv.pdf` — the CV the site serves
- `favicon.svg` — the mark in the browser tab

## Editing projects

The project list is data. It can be edited by hand in `projects.json`, or through
the admin page, which commits the file here and lets Pages republish.
