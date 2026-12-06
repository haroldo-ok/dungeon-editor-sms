# SMS Dungeon + Editor

- `index.html` — the browser editor, ready to open (no server needed). See `editor/README.md`. (The same file is built to `editor/out/index.html`.)
- `editor/` — editor sources; rebuild with `python3 build.py ../engine out/index.html`.
- `engine/` — the Master System engine (devkitSMS + SDCC); `make` builds `dungeon.sms`, `make test` runs the playtests. See `engine/README.md`.
