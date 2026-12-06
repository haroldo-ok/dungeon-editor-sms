/* Screens: the literal text of the explore, battle, status, ending and title
   screens (the layout itself - frames, view, minimap, fields - is the engine's). */
(function () {
  "use strict";
  const App = window.App, LAY = App.LAY;
  const SAMPLE = { n: "THE KEEP", h: "24/24", p: "06/06", l: "01", k: "0", i: "POT01 ETH00 ELX00", g: "0000", s: "A MESSAGE APPEARS HERE", u: "> FIGHT  MAGIC  ITEM  RUN", w: "L/R CHOOSE  1 OK  2 BACK", e: "A PACK OF 3 SKELETONS", x: "0000", q: "0015", a: "06", d: "02", r: "DAGGER", o: "CLOTH", f: "000", t: "00000" };

  function sections(text) {
    const secs = {}; let cur = null; const head = [];
    for (const ln of text.split("\n")) {
      const m = /^\[(\w+)\]\s*$/.exec(ln);
      if (m) { cur = m[1]; secs[cur] = []; continue; }
      if (cur === null) { head.push(ln); continue; }
      if (ln.startsWith(";")) continue;
      secs[cur].push(ln.replace(/\s+$/, ""));
    }
    for (const k in secs) { while (secs[k].length && !secs[k][secs[k].length - 1]) secs[k].pop(); while (secs[k].length < 24) secs[k].push(""); }
    return { head, secs };
  }
  function join(head, secs) {
    return head.join("\n").replace(/\n+$/, "") + "\n\n" + LAY.screen_names.map(n => `[${n}]\n` + secs[n].join("\n").replace(/\n+$/, "") + "\n").join("\n");
  }
  /* replay the engine's draw lists (hud.c draw_screen) into a 32x24 tile map */
  function tileMap(ops, nm) {
    const T0 = 1 + LAY.font.length, map = Array.from({ length: 24 }, () => new Array(32).fill(0));
    const run = list => {
      let p = 0;
      for (;;) {
        const op = list[p++];
        if (op === 1) map[list[p++]].fill(0);
        else if (op === 2) { const [x, y, n] = list.slice(p, p + 3); p += 3; for (let i = 0; i < n; i++) map[y][x + i] = 0; }
        else if (op === 3) {
          const [x0, y0, x1, y1] = list.slice(p, p + 4); p += 4;
          map[y0][x0] = T0; map[y0][x1] = T0 + 2; map[y1][x0] = T0 + 5; map[y1][x1] = T0 + 7;
          for (let i = x0 + 1; i < x1; i++) { map[y0][i] = T0 + 1; map[y1][i] = T0 + 6; }
          for (let i = y0 + 1; i < y1; i++) { map[i][x0] = T0 + 3; map[i][x1] = T0 + 4; }
        } else if (op === 4) {
          const [x, y, n] = list.slice(p, p + 3); p += 3;
          for (let i = 0; i < n; i++) { const ch = String.fromCharCode(list[p++]); map[y][x + i] = ch === " " ? 0 : 1 + LAY.font.indexOf(ch); }
        } else break;
      }
    };
    run(ops.explore);
    if (nm !== "explore") run(ops[nm]);
    for (const [f, v] of Object.entries(LAY.screen_fields[nm] || {})) {      // sample values in the live fields
      if ((f === "u" || f === "w") && nm !== "battle") continue;       // menus only appear on demand
      const [x, y, w] = v, s = (SAMPLE[f] || "").slice(0, w);
      for (let i = 0; i < w; i++) map[y][x + i] = s[i] && s[i] !== " " ? 1 + LAY.font.indexOf(s[i]) : 0;
    }
    return map;
  }
  function drawScreen(cv, nm, base, rows) {
    const g = App.good; if (!g || !g.info.SCREEN_OPS) return;
    App.drawTiles(cv, tileMap(g.info.SCREEN_OPS, nm), App.hudTilesNow());
    const vy = rows.findIndex(r => r.includes("v"));
    if (base && vy >= 0) { const vx = rows[vy].indexOf("v"), ctx = cv.getContext("2d"); ctx.imageSmoothingEnabled = false; ctx.drawImage(base, vx * 8, vy * 8, 128, 96); }
    if (rows.some(r => r.includes("m"))) {
      const my = rows.findIndex(r => r.includes("m")), mx = rows[my].indexOf("m"), ctx = cv.getContext("2d");
      const mw = rows[my].split("").filter(c => c === "m").length, mh = rows.filter(r => r.includes("m")).length;
      ctx.fillStyle = "rgba(0,0,0,.35)"; ctx.fillRect(mx * 8, my * 8, mw * 8, mh * 8);
    }
  }

  App.tabs.screens = function () {
    const P = App.P, { head, secs } = sections(P.screens);
    const nm = LAY.screen_names.includes(App.sel.screen) ? App.sel.screen : "explore";
    App.sel.screen = nm;
    const rows = secs[nm] || [];
    const base = h("canvas", { width: 64, height: 48 });
    const cv = h("canvas", { width: 256, height: 192, style: { width: "512px", maxWidth: "100%", imageRendering: "pixelated", borderRadius: "6px" } });
    const errs = (App.result && App.result.errors || []).filter(e => e.where && e.where.tab === "screens");
    const ta = h("textarea", { rows: 26, cols: 34, spellcheck: "false", style: { width: "34ch", fontSize: "13px", lineHeight: "1.25", whiteSpace: "pre", overflow: "auto" },
      onchange: e => {
        const tpl = LAY.screen_rows[nm];
        const lines = e.target.value.split("\n").slice(0, 24);
        while (lines.length < 24) lines.push("");
        // keep structural characters; upper-case text
        const fixed = lines.map((r, y) => Array.from(r.padEnd(32).slice(0, 32)).map((c, x) => {
          const t = tpl[y][x];
          const structural = q => q !== " " && !(LAY.fontset.includes(q) && q !== "|");
          if (structural(t)) return t;
          const u = c.toUpperCase();
          return LAY.fontset.includes(u) && u !== "|" ? u : " ";
        }).join("").replace(/\s+$/, ""));
        App.commit(P => { const s = sections(P.screens); s.secs[nm] = fixed; P.screens = join(s.head, s.secs); });
      } });
    ta.value = rows.join("\n");
    const g = App.good;
    const draw = () => {
      if (g) {
        const li = Math.max(0, g.project.levels.findIndex(l => l.id === P.start[0]));
        App.screen3d(base, Render3D.render(g, LAY, g.rom, P.start[1], P.start[2], P.start[3], 0, li));
      }
      drawScreen(cv, nm, base, rows);
    };
    App.onCompiled = draw;
    setTimeout(draw);
    return h("div", {},
      h("h2", {}, "Screens"),
      h("div", { class: "row", style: { marginBottom: "10px" } }, LAY.screen_names.map(n => h("button", { class: "small" + (n === nm ? " primary" : ""), onclick: () => { App.sel.screen = n; App.render(); } }, n)),
        h("span", { class: "grow" }),
        h("button", { class: "small", onclick: () => App.commit(P => { const s = sections(P.screens), d = sections(ENGINE.project.screens); s.secs[nm] = d.secs[nm]; P.screens = join(s.head, s.secs); }) }, "Reset this screen")),
      h("div", { class: "row", style: { alignItems: "flex-start", gap: "18px" } },
        h("div", {}, ta, errs.length ? h("div", { class: "hint", style: { color: "var(--bad)" } }, errs[0].message) : null),
        h("div", {}, cv,
          h("div", { class: "card", style: { marginTop: "10px", maxWidth: "512px" } },
            h("div", { class: "hint" }, "Change any text (letters, digits and ! ' + , - . / : > ?). Frames (# @), the 3D view (v), the minimap (m) and the live fields (lowercase letters: n level name, h HP, s messages, …) are fixed by the engine and stay where they are. The other screens are drawn over the explore screen, so rows left identical to it are not redrawn.")))));
  };
})();
