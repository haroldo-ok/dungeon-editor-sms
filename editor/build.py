#!/usr/bin/env python3
"""Assemble the editor into one self-contained HTML file.
usage: build.py ENGINE_DIR out.html
ENGINE_DIR is the built engine (dungeon.sms, dungeon.noi, gen/layout.json)."""
import base64, gzip, json, os, re, sys
E, OUT = sys.argv[1], sys.argv[2]
HERE = os.path.dirname(os.path.abspath(__file__))
B = 16384
lay = json.load(open(os.path.join(E, "gen/layout.json")))
rom = open(os.path.join(E, "dungeon.sms"), "rb").read()
fixed = lay["banks"]["fixed"]
template = rom[:fixed * B]
syms = {}
for m in re.finditer(r"DEF _(\w+) (0x[0-9A-Fa-f]+)", open(os.path.join(E, "dungeon.noi")).read()):
    syms[m.group(1)] = int(m.group(2), 16)
lay["syms"] = {k: syms[k] for k in ("px", "py", "pf", "level", "dbg_level", "game_ready", "ai_off", "frames_rendered")}
project = json.load(open(os.path.join(HERE, "default.json")))
wasm = open(os.path.join(HERE, "wasm/smscore.wasm"), "rb").read()
engine = dict(layout=lay, project=project,
              template=base64.b64encode(gzip.compress(template, 9, mtime=0)).decode(),
              wasm=base64.b64encode(wasm).decode())
src = lambda f: open(os.path.join(HERE, "src", f)).read()
js = "\n".join(src(f) for f in ["compiler.js", "render3d.js", "psg.js", "pixel.js", "emu.js", "app.js", "looks.js", "title.js", "script_ed.js", "npcs.js", "levels.js",
                                 "themes.js", "actors.js", "items.js", "music.js", "screens.js", "play.js"])
html = f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SMS Dungeon Editor</title>
<style>
{src("style.css")}
</style>
</head>
<body>
<script>
window.ENGINE = {json.dumps(engine, separators=(",", ":"))};
</script>
<script>
{js}
</script>
</body>
</html>
"""
open(OUT, "w").write(html)
print(f"{OUT}: {len(html) // 1024} KiB (template {len(engine['template']) // 1024} KiB b64, project {len(json.dumps(project)) // 1024} KiB)")
