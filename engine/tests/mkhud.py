#!/usr/bin/env python3
"""HUD test: the screens drawn by the game must match tools/screens.txt tile for
tile (literal text, frames, live fields), the minimap must match a model of the
rule "visited cells + the walls next to them", and solid scenery must block.
Reads the name table straight out of VRAM (tools/smstest: 'v2' width).
Writes tests/hud.txt and tests/hud_title.txt."""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
META = json.load(open(os.path.join(HERE, "..", "gen", "meta.json")))
sys.path.insert(0, os.path.join(HERE, "..", "tools"))
import content as C

FONT, T_FONT, T_BG, T_FRAME = META["font"], META["t_font"], META["t_bg"], META["t_frame"]
ROWS = META["screen_rows"]
MMX, MMY, MMW, MMH = META["minimap"]
WALL, FLOOR, DOOR, LOCKED, STAIRS = META["mm_tiles"][:5]
ARROW = META["mm_tiles"][5:9]
DX, DY = [0, 1, 0, -1], [-1, 0, 1, 0]
L = []


def nt(x, y):
    return f"0x{0x3800 + (y * 32 + x) * 2:04X}"


def expect_tile(x, y, t, why):
    L.append(f"expect {nt(x, y)} == {t} v2")


def expect_text(x, y, s):
    for i, ch in enumerate(s):
        if ch != " ":                        # gaps inside fields are left as they are
            expect_tile(x + i, y, T_FONT + FONT.index(ch), s)


def frames(grid):
    out = {}
    for ch in "#@":
        cells = {(x, y) for y in range(24) for x in range(32) if grid[y][x] == ch}
        while cells:
            st = [cells.pop()]; comp = set(st)
            while st:
                x, y = st.pop()
                for n in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                    if n in cells:
                        cells.remove(n); comp.add(n); st.append(n)
            xs, ys = [c[0] for c in comp], [c[1] for c in comp]
            x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
            for (x, y) in comp:
                piece = (0 if x == x0 else 2 if x == x1 else 1) if y == y0 else \
                        (5 if x == x0 else 7 if x == x1 else 6) if y == y1 else (3 if x == x0 else 4)
                out[(x, y)] = T_FRAME + piece
    return out


def check_screen(nm):
    """every literal and frame tile of the screen; blank tiles of the rows it redraws"""
    g, e = ROWS[nm], ROWS["explore"]
    L.append(f"echo screen [{nm}] as in screens.txt")
    fr = frames(g)
    for y in range(24):
        redrawn = nm == "explore" or g[y] != e[y]
        for x in range(32):
            ch = g[y][x]
            if (x, y) in fr:
                expect_tile(x, y, fr[(x, y)], "frame")
            elif ch in FONT and ch != " ":
                expect_tile(x, y, T_FONT + FONT.index(ch), "text")
            elif ch == " " and redrawn and not any(c in "#@vm" for c in g[y]):
                expect_tile(x, y, T_BG, "blank")


def field(nm, f):
    return META["screens"][nm]["fields"][f]


def minimap(level, px, py, pf, visited):
    m = META["maps"][level]
    cell = lambda x, y: m[y * 16 + x]
    seen = lambda x, y: (x, y) in visited
    L.append(f"echo minimap at {px},{py} facing {pf}, {len(visited)} cells visited")
    for r in range(MMH):
        for c in range(MMW):
            x, y = px - MMW // 2 + c, py - MMH // 2 + r
            if (x, y) == (px, py):
                t = ARROW[pf]
            elif not (0 <= x < 16 and 0 <= y < 16):
                t = T_BG
            elif cell(x, y) < 16:
                t = FLOOR if seen(x, y) else T_BG
            elif any(seen(x + dx, y + dy) for dx, dy in zip(DX, DY)):
                t = {20: DOOR, 21: LOCKED, 22: STAIRS}.get(cell(x, y), WALL)
            else:
                t = T_BG
            expect_tile(MMX + c, MMY + r, t, "minimap")


def press(btn, after=60):
    L.extend([f"hold {btn}", "run 4", "hold none", f"run {after}"])


# ---- explore screen at the start
L += ["symbols dungeon.noi", "poke 0xDAF0 23", "poke 0xDAF1 90", "waituntil game_ready == 1 3000 w1",
      "waituntil frames_rendered >= 1 600", "poke ai_off 1 w1", "run 60"]
check_screen("explore")
lv = C.LEVELS[0]
x, y, w = field("explore", "n"); expect_text(x, y, lv["name"])
x, y, w = field("explore", "h"); expect_text(x, y, f"{C.PLAYER['hp']:02d}/{C.PLAYER['hp']:02d}")
x, y, w = field("explore", "l"); expect_text(x, y, "01")
x, y, w = field("explore", "i")
expect_text(x, y, " ".join(f"{c['hud']}{c['start']:02d}" for c in C.CONSUMABLES.values()))
x, y, w = field("explore", "g"); expect_text(x, y, "0000")
L.append("screenshot shots/hud_explore.ppm")
px, py, pf = 1, 1, 2
visited = {(1, 1)}
if MMW:
    minimap(0, px, py, pf, visited)
    # ---- walk two cells south, then turn left (to face east)
    for _ in range(2):
        press("up", 80)
        py += 1
        visited.add((px, py))
    L += [f"expect py == {py} w1", "run 60"]
    minimap(0, px, py, pf, visited)
    press("left", 80)
    pf = 1
    L += ["expect pf == 1 w1", "run 30"]
    minimap(0, px, py, pf, visited)
    L.append("screenshot shots/hud_minimap.ppm")

# ---- solid scenery: walk into a tree
tree = next((d for d in lv.get("decor", []) if C.DECOR[d[0]].get("blocks")), None)
if tree:
    k, tx, ty = tree
    sx, sy = tx + 1, ty                      # stand east of it, facing west
    L += [f"echo walk into the {k} at {tx},{ty}", f"poke px {sx} w1", f"poke py {sy} w1", "poke pf 3 w1", "run 30",
          "print bumps"]
    press("up", 90)
    L += [f"expect px == {sx} w1", f"expect py == {sy} w1", "expect bumps >= 1"]
    if C.DECOR[k].get("bump"):
        x, y, w = field("explore", "s")
        expect_text(x, y, C.DECOR[k]["bump"].split("|")[0])

# ---- the status screen (pause menu: MAP ITEM STATUS SAVE)
L.append("echo pause menu -> status")
press("2", 40); press("right", 20); press("right", 20); press("1", 60)
check_screen("status")
x, y, w = field("status", "r"); expect_text(x, y, C.WEAPONS[0][0])
x, y, w = field("status", "o"); expect_text(x, y, C.ARMORS[0][0])
L.append("screenshot shots/hud_status.ppm")
press("1", 60)
L.append("echo back to exploring")
check_screen("explore")
open(os.path.join(HERE, "hud.txt"), "w").write("\n".join(L) + "\n")

# ---- the title screen (no title skip)
L = ["symbols dungeon.noi", "waituntil in_title == 1 3000 w1", "run 120"]
check_screen("title")
L.append("echo the minimap is hidden on the title")
for r in range(MMH):
    for c in range(MMW):
        if ROWS["title"][MMY + r][MMX + c] == " ":
            expect_tile(MMX + c, MMY + r, T_BG, "hidden minimap")
L += ["screenshot shots/hud_title.ppm", "hold 1", "run 4", "hold none", "waituntil game_ready == 1 3000 w1", "run 60"]
check_screen("explore")
if MMW:
    minimap(0, 1, 1, 2, {(1, 1)})
open(os.path.join(HERE, "hud_title.txt"), "w").write("\n".join(L) + "\n")
print("hud.txt, hud_title.txt")
