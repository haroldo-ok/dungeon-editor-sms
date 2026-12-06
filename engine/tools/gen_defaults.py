"""Default font and HUD tiles as project data (what tools/gen.py draws when a
project leaves them out), for tools/project.py export."""
import os, sys


def _gen_module():
    # gen.py computes the defaults at import time; reuse its functions without running it
    src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "gen.py")).read()
    start = src.index("# ----------------------------------------------------------------------------- HUD tiles + font")
    end = src.index("FONTCHARS = ")
    ns = {}
    exec(src[start:end], ns)
    fr = src[src.index("def default_frame_tiles():"):src.index("def tile_rows(")]
    from art import NAVY, TAN, BROWN, DRED, GRAY, DGRAY
    ns.update(NAVY=NAVY, TAN=TAN, BROWN=BROWN, DRED=DRED, GRAY=GRAY, DGRAY=DGRAY)
    exec(fr, ns)
    return ns


HEX = "0123456789abcdef"


def font(C):
    F = getattr(C, "FONT", None)
    if F:
        return F
    ns = _gen_module()
    return dict(glyphs={ch: [r + "0" * (7 - len(r)) for r in rows] for ch, rows in ns["FONT"].items()}, fg=15, shadow=0)


def hud(C):
    H = getattr(C, "HUD", None)
    if H:
        return H
    ns = _gen_module()
    from art import NAVY
    return dict(bg=[HEX[NAVY] * 8 for _ in range(8)],
                frame=[["".join(HEX[v] for v in row) for row in t] for t in ns["default_frame_tiles"]()])
