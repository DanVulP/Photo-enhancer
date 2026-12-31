# Photo darkroom for Windows

An Electron window around the editor. The editor's files are bundled, and later versions come from this repository's `main` branch.

Build: `npm ci`, `python3 prepare.py <repo folder> origin/main`, `npm run dist`. The installer lands in `dist/`.
Optional: `res/links.json` with `{"claude": "<address>"}` adds an "Ask Claude" button.
A change to the editor needs no new installer. A change to this folder does.
