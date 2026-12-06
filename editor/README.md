# SMS Dungeon Editor

A browser-only editor for making first-person dungeon crawlers for the Sega Master System, on top of the SMS Dungeon engine. Everything runs in the page: there's no server and no compiler. It loads, edits, validates, previews, play-tests and exports `.sms` ROMs.

Open `index.html` in any modern browser (Chrome, Edge, Firefox or Safari). Your work is saved automatically in the browser. **Save project** downloads it as a `.json` file, and **Open…** loads one back.

## What you can edit

| Tab | |
|---|---|
| **Game** | the title screen: a text logo, an image logo (64×48, see-through pixels) over the turning view, or a full-screen picture. **Import picture** converts any image: it picks the best 16 SMS colours (or uses one of your palettes), can dither, and merges similar 8×8 tiles to fit the 384-tile limit. Also intro and ending texts, start position, the hero's stats and level-up gains, the XP curve, HEAL and FIRE spells |
| **Levels** | add, duplicate, reorder and delete levels (up to 12). Paint the 16×16 map: each cell is a wall, door, locked door, stairs, secret wall, extra wall, or open space with its own **floor** and **ceiling** (or open sky). Place monster groups, people, props and scenery. Write events with the same script editor as NPC dialogue: messages, items, keys, gold, healing, teleports, stairs, taking objects, opening walls, sounds and winning, plus dialogue, questions, conditions and quest flags. Set each level's name, texture set, music and merchant. A live first-person preview shows the exact view the console draws, and **Play from here** starts the game at the selected cell. |
| **Texture sets** | add, duplicate and delete sets (up to 12). Each set has up to 4 walls, a door, a locked door, stairs, an optional extra wall, up to 5 floor/ceiling textures and a sky, plus the open cell types (floor + ceiling pairs). |
| **Monsters** | sprite (idle and attack; the hit flash is generated), size, HP, attack, defence, XP, gold, flee chance, fire weakness, boss, special attack, and all battle texts |
| **People** | NPCs: name, sprite, size, and a talk script built from nested blocks. SAY shows a page of dialogue, ASK asks YES/NO with actions for each answer, and IF branches on a quest flag, an item count, keys or gold (or NOT of these). SET/CLEAR change quest flags; PAY, TAKEITEM, SHOP and TAKE (the NPC leaves) handle the rest. **Try the conversation** plays the script as the game would, in the game's font, with editable flags, items, keys and gold so you can reach every branch. The quest-flag table shows which scripts set and test each flag (click to jump there), renames a flag everywhere, and marks flags that are tested but never set. |
| **Props / Scenery** | sprites, size, solid or not, merchant, bump message |
| **Items** | weapons and armour (up to 8 each), consumables (up to 3), battle loot |
| **Sounds** | the 8 engine sound effects plus up to 8 of your own: tone or noise, pitch, volume, length, fade, pitch sweep, with ▶ preview |
| **Music** | up to 32 two-voice songs on a clickable piano roll or as note text, with live PSG playback; choose the title, battle, boss, victory, defeat and ending songs |
| **Palettes** | up to 8 palettes of 16 colours picked from the Master System's 64. Each level picks one in its properties, and so does the title. Each palette has its own shading map (what each slot turns into on east/west walls), editable per slot or picked automatically from that palette. A texture set used with two palettes costs 2 extra ROM banks. |
| **Font & HUD** | redraw any of the 46 characters (7×7), choose the text and shadow colours, and import or export the whole font as a PNG sheet. Edit the background tile and the 8 frame pieces that draw every box; "mirror" builds all pieces from one. |
| **Screens** | the literal text on the explore, battle, status, ending and title screens, previewed with the game's real tiles |

The pixel editor (pencil, line, rectangle, fill, picker, mirror, rotate, wrap-scroll, copy/paste) works with the 16-colour SMS palette. **Import PNG** matches any image to the palette (magenta or alpha = transparent in sprites), and **Export PNG** saves the current image.

Every change is checked as you go. The bar at the bottom shows the problems (unreachable cells, stairs into walls, texts that don't fit the message box, engine limits…); click one to jump to it. **Export ROM** builds the `.sms` file. **▶ Play** runs it in the built-in Master System emulator (arrows; Z or Space = button 1; X = button 2; Enter = pause; gamepads and touch work too). Battery saves are kept in the browser.

## How it works

- `src/compiler.js` is a port of the engine's content compiler (`tools/gen.py`). It turns the project JSON into content banks 24 and up: content tables, text, maps, music, sprites and textures. The engine banks 0–23 (code and camera tables) are embedded once, gzipped. For the same project, the output is byte-identical to the Python generator; `test/compare.js` checks this.
- `src/render3d.js` is the first-person preview. It walks the compiled bank data like the Z80 renderer does, so it's pixel-identical to the reference renderer that the engine's tests compare against the emulator.
- `wasm/smscore.c` is a small Master System (Z80, VDP, PSG, mapper, cartridge RAM) compiled to WebAssembly with clang. The Z80 core is superzazu's (MIT).
- `src/psg.js` previews music and sound effects by stepping the engine's own music driver and sound-effect envelopes frame by frame.

## Building

```sh
# the engine (needs SDCC + devkitSMS): produces dungeon.sms, dungeon.noi, gen/layout.json
make -C ../engine
# the WebAssembly emulator
clang --target=wasm32 -O2 -nostdlib -ffreestanding -Iwasm/include -fvisibility=hidden \
  -Wl,--no-entry -Wl,--export-dynamic -Wl,--initial-memory=8388608 -Wl,--max-memory=8388608 \
  -Wl,--strip-all -o wasm/smscore.wasm wasm/smscore.c wasm/z80.c
# the sample project and the single-file editor
(cd ../engine && python3 tools/project.py export ../editor/default.json)
python3 build.py ../engine index.html
```

Tests: `node test/compare.js default.json ../engine/gen/layout.json ../engine/dungeon.sms ../engine/dungeon.sms` (byte-identical ROM), `node test/negative.js` (broken content is rejected), and the Playwright scripts in `test/` (`ui.py`, `interact.py`, `scenario.py`, `npc_ui.py`, `looks_ui.py`) drive the editor in a headless browser.
