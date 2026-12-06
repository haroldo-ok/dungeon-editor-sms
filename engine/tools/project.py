#!/usr/bin/env python3
"""SMS Dungeon project files: the JSON the browser editor reads and writes.

    python3 tools/project.py export out.json      # tools/content.py -> JSON
    SMS_PROJECT=game.json python3 tools/gen.py     # build from a JSON project

A project holds exactly what content.py holds, with every texture and sprite
as rows of palette indices ("0".."f", "." = transparent).  as_content()
turns a project back into a module-like object gen.py can compile, so the
Python generator and the editor's JavaScript compiler can be checked against
each other byte for byte.
"""
import json, os, sys, types
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from art import TRANSP, PAL, DARK

HEX = "0123456789abcdef"


def pix(a):
    """numpy texture -> list of strings"""
    a = np.asarray(a)
    return ["".join("." if int(v) == TRANSP else HEX[int(v)] for v in row) for row in a]


def unpix(rows):
    return np.array([[TRANSP if c == "." else HEX.index(c) for c in r] for r in rows], dtype=int)


def _lists(v):
    """nested tuples (actions, conditions, branches) -> JSON lists"""
    return [_lists(x) for x in v] if isinstance(v, (list, tuple)) else v


def export(C, screens_text):
    P = dict(format="sms-dungeon-project", version=1)
    P["themes"] = []
    for tn, T in C.THEMES.items():
        P["themes"].append(dict(
            id=tn,
            walls=[dict(ch=ch, tex=pix(t)) for ch, t in T["walls"].items()],
            door=pix(T["door"]), locked=pix(T["locked"]), stairs=pix(T["stairs"]),
            extra=dict(ch=T["extra"][0], tex=pix(T["extra"][1])) if T.get("extra") else None,
            flats=[dict(name=n, tex=pix(t)) for n, t in T["flats"].items()],
            opens=[dict(ch=ch, floor=f, ceil=c) for ch, (f, c) in T["opens"].items()],
            sky=pix(T["sky"]), open_as=T["open_as"]))
    P["sizes"] = [dict(id=k, height=v[0], lift=v[1]) for k, v in C.SIZES.items()]
    P["monsters"] = []
    for k, m in C.MONSTERS.items():
        d = dict(id=k, name=m["name"], plural=m["plural"], group=m["group"], sprite=[pix(m["sprite"][0]), pix(m["sprite"][1])],
                 size=m["size"], hp=m["hp"], atk=m["atk"], df=m["df"], xp=m["xp"], gold=m["gold"], run=m["run"],
                 fire_weak=bool(m.get("fire_weak")), boss=bool(m.get("boss")), attack=m["attack"], death=m["death"],
                 spell=dict(m["spell"]) if m.get("spell") else None)
        P["monsters"].append(d)
    P["props"] = [dict(id=k, sprite=pix(p["sprite"]), size=p["size"], blocks=bool(p.get("blocks")),
                       shop=bool(p.get("shop")), bump=p.get("bump")) for k, p in C.PROPS.items()]
    P["npcs"] = [dict(id=k, name=n["name"], sprite=pix(n["sprite"]), size=n["size"], talk=_lists(n["talk"]))
                 for k, n in getattr(C, "NPCS", {}).items()]
    P["decor"] = [dict(id=k, sprite=pix(p["sprite"]), size=p["size"], blocks=bool(p.get("blocks")),
                       bump=p.get("bump")) for k, p in C.DECOR.items()]
    P["weapons"] = [dict(name=n, bonus=b, price=p) for n, b, p in C.WEAPONS]
    P["armors"] = [dict(name=n, bonus=b, price=p) for n, b, p in C.ARMORS]
    P["consumables"] = [dict(id=k, **c) for k, c in C.CONSUMABLES.items()]
    P["loot"] = dict(C.LOOT)
    P["player"] = json.loads(json.dumps(C.PLAYER))
    P["levels"] = []
    for L in C.LEVELS:
        P["levels"].append(dict(
            id=L["id"], name=L["name"], theme=L["theme"], music=L["music"], map=list(L["map"]),
            events=[dict(at=list(e["at"]), once=bool(e.get("once")), do=_lists(e["do"])) for e in L["events"]],
            objects=[list(o) for o in L.get("objects", [])], decor=[list(d) for d in L.get("decor", [])],
            shop=dict(L["shop"]) if L.get("shop") else None))
    P["start"] = list(C.START)
    P["text"] = dict(intro=C.TEXT["intro"], ending=list(C.TEXT["ending"]), logo=list(C.TEXT.get("logo", ["SMS", "DUNGEON"])))
    P["sounds"] = [dict(id=k, kind=s["kind"], value=s["value"], atten=s["atten"], len=s["len"], decay=s["decay"],
                        sweep=s.get("sweep", 0)) for k, s in C.SOUNDS.items()]
    P["songs"] = [dict(id=n, tempo=t, loop=l, melody=m, bass=b) for n, t, l, m, b in C.SONGS]
    P["music"] = dict(getattr(C, "MUSIC", {r: r for r in ("TITLE", "BATTLE", "BOSS", "VICTORY", "GAMEOVER", "ENDING")}))
    P["screens"] = screens_text
    # look: palettes, wall shading, font, HUD tiles, title screen
    import gen_defaults
    shade0 = list(getattr(C, "SHADE", None) or DARK)
    P["palettes"] = [dict(id=p["id"], colors=[list(c) for c in p["colors"]], shade=list(p.get("shade") or shade0)) for p in
                     getattr(C, "PALETTES", None) or [dict(id="DEFAULT", colors=PAL)]]
    for L, L0 in zip(P["levels"], C.LEVELS):
        L["palette"] = L0.get("palette", P["palettes"][0]["id"])
    P["font"] = gen_defaults.font(C)
    P["hud"] = gen_defaults.hud(C)
    T = dict(getattr(C, "TITLE", None) or dict(mode="text"))
    P["title"] = dict(mode=T["mode"], palette=T.get("palette", P["palettes"][0]["id"]),
                      image=T.get("image"), picture=T.get("picture"))
    return P


def as_content(P):
    """a project dict -> an object with content.py's names"""
    C = types.SimpleNamespace()
    C.THEMES = {}
    for T in P["themes"]:
        d = dict(walls={w["ch"]: unpix(w["tex"]) for w in T["walls"]}, door=unpix(T["door"]), locked=unpix(T["locked"]),
                 stairs=unpix(T["stairs"]), flats={f["name"]: unpix(f["tex"]) for f in T["flats"]},
                 opens={o["ch"]: (o["floor"], o["ceil"]) for o in T["opens"]}, sky=unpix(T["sky"]), open_as=T["open_as"])
        if T.get("extra"):
            d["extra"] = (T["extra"]["ch"], unpix(T["extra"]["tex"]))
        C.THEMES[T["id"]] = d
    C.SIZES = {s["id"]: (s["height"], s["lift"]) for s in P["sizes"]}
    C.MONSTERS = {}
    for m in P["monsters"]:
        d = {k: v for k, v in m.items() if k not in ("id", "sprite", "spell")}
        d["sprite"] = (unpix(m["sprite"][0]), unpix(m["sprite"][1]))
        if m.get("spell"):
            d["spell"] = dict(m["spell"])
        C.MONSTERS[m["id"]] = d
    C.PROPS = {p["id"]: dict(sprite=unpix(p["sprite"]), size=p["size"], blocks=p["blocks"], shop=p["shop"],
                             **({"bump": p["bump"]} if p.get("bump") else {})) for p in P["props"]}
    C.NPCS = {n["id"]: dict(name=n["name"], sprite=unpix(n["sprite"]), size=n["size"], talk=n["talk"])
              for n in P.get("npcs", [])}
    C.DECOR = {p["id"]: dict(sprite=unpix(p["sprite"]), size=p["size"], blocks=p["blocks"],
                             **({"bump": p["bump"]} if p.get("bump") else {})) for p in P["decor"]}
    C.WEAPONS = [(w["name"], w["bonus"], w["price"]) for w in P["weapons"]]
    C.ARMORS = [(w["name"], w["bonus"], w["price"]) for w in P["armors"]]
    C.CONSUMABLES = {c["id"]: {k: v for k, v in c.items() if k != "id"} for c in P["consumables"]}
    C.LOOT = dict(P["loot"])
    C.PLAYER = P["player"]
    C.LEVELS = []
    for L in P["levels"]:
        d = dict(id=L["id"], name=L["name"], theme=L["theme"], music=L["music"], map=L["map"],
                 events=[dict(at=tuple(e["at"]), once=e["once"], do=[tuple(a) for a in e["do"]]) for e in L["events"]],
                 objects=[tuple(o) for o in L["objects"]], decor=[tuple(o) for o in L["decor"]])
        if L.get("shop"):
            d["shop"] = L["shop"]
        C.LEVELS.append(d)
    C.START = tuple(P["start"])
    C.TEXT = dict(P["text"])
    C.SOUNDS = {s["id"]: {k: v for k, v in s.items() if k != "id"} for s in P["sounds"]}
    C.SONGS = [(s["id"], s["tempo"], s["loop"], s["melody"], s["bass"]) for s in P["songs"]]
    C.MUSIC = dict(P["music"])
    C.SCREENS = P.get("screens")
    if P.get("palettes"):
        C.PALETTES = [dict(id=p["id"], colors=[tuple(c) for c in p["colors"]], **({"shade": list(p["shade"])} if p.get("shade") else {}))
                      for p in P["palettes"]]
    if P.get("shade"):
        C.SHADE = list(P["shade"])
    for L, L0 in zip(C.LEVELS, P["levels"]):
        if L0.get("palette"):
            L["palette"] = L0["palette"]
    if P.get("font"):
        C.FONT = P["font"]
    if P.get("hud"):
        C.HUD = P["hud"]
    if P.get("title"):
        C.TITLE = {k: v for k, v in P["title"].items() if v is not None}
    return C


if __name__ == "__main__":
    if len(sys.argv) >= 3 and sys.argv[1] == "export":
        import importlib
        C = importlib.import_module(os.environ.get("SMS_CONTENT", "content"))
        scr = open(os.environ.get("SMS_SCREENS", os.path.join(os.path.dirname(os.path.abspath(__file__)), "screens.txt"))).read()
        json.dump(export(C, scr), open(sys.argv[2], "w"), separators=(",", ":"))
        print("wrote", sys.argv[2])
    else:
        sys.exit(__doc__)
