# CostCode Studio

Walter's browser app for coding company credit card charges. It is hosted on Netlify at
https://storied-flan-8c5c2d.netlify.app and installs as a browser app.

Every push to `main` deploys automatically. There is no build step: `index.html` is the whole app.

- `index.html`: the app
- `manifest.webmanifest`, `icons/`: what makes it installable
- `sw.js`: lets it open offline
- `_redirects`: passes receipt photos through from the notes app
- `netlify.toml`: tells Netlify to publish this folder as is
