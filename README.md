# CostCode Studio

Walter's browser app for coding company credit card charges. It is hosted on Netlify at
https://storied-flan-8c5c2d.netlify.app and installs as a browser app.

Every push to `main` deploys automatically.

- `public/`: the app itself, published as is (`index.html` is the whole app; `manifest.webmanifest`, `icons/` make it installable; `sw.js` lets it open offline; `_redirects` passes receipt photos through from the notes app)
- `netlify/edge-functions/read-receipt.mjs` (`/api/read-receipt`): reads a receipt photo with Claude for the step 4 receipts box. It is an edge function so a slow read isn't cut off at 30 seconds; `netlify/functions/read-receipt-fn.mjs` is the same reader as a regular function, tried only if the edge one fails. Needs the `ANTHROPIC_API_KEY` environment variable set in Netlify (Site configuration > Environment variables). The key stays on Netlify's server.
- `package.json`: the function's one dependency (the Anthropic SDK)
- `netlify.toml`: publish `public/`, functions in `netlify/functions/`

Setup note: after adding or changing ANTHROPIC_API_KEY in Netlify, a new deploy is needed for the function to see it.
