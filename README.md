# SMS Dungeon + browser editor

- `editor/index.html` is the editor. Open it in a browser: it is one self-contained file, with no server and no install. See `editor/README.md`.
- `engine/` is the SMS Dungeon source, refactored so that all content lives in ROM data banks at fixed layouts (see "Browser editor and the data-driven ROM" in `engine/README.md`). `make test` runs the original test suite, which all passes on the refactored engine.
