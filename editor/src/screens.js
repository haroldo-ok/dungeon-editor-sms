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
  function glyph(ctx, ch, x, y, col) {
    const g = LAY.glyphs[ch]; if (!g) return;
    for (let gy = 0; gy < 7; gy++) for (let gx = 0; gx < 5; gx++) if (g[gy][gx] === "1") {
      ctx.fillStyle = "#000"; ctx.fillRect(x + gx + 2, y + gy + 1, 1, 1);
    }
    for (let gy = 0; gy < 7; gy++) for (let gx = 0; gx < 5; gx++) if (g[gy][gx] === "1") { ctx.fillStyle = col; ctx.fillRect(x + gx + 1, y + gy, 1, 1); }
  }
  function drawScreen(cv, rows, name, base) {
    const ctx = cv.getContext("2d"), C = LAY.colors;
    const grid = name === "explore" ? rows : rows.map((r, y) => r);
    ctx.fillStyle = Pix.css(LAY, C.NAVY); ctx.fillRect(0, 0, 256, 192);
    const cream = Pix.css(LAY, C.CREAM);
    // underlying explore rows for screens drawn over it (identical rows are left alone)
    const eff = name === "explore" ? grid : grid.map((r, y) => r);
    for (let y = 0; y < 24; y++) for (let x = 0; x < 32; x++) {
      const ch = (eff[y] || "")[x] || " ", X = x * 8, Y = y * 8;
      if (ch === "#" || ch === "@") {
        const n = (dx, dy) => { const c = ((eff[y + dy] || "")[x + dx]); return c === ch; };
        ctx.fillStyle = Pix.css(LAY, C.BROWN);
        if (n(-1, 0) || n(1, 0)) ctx.fillRect(X, Y + 3, 8, 2);
        if (n(0, -1) || n(0, 1)) ctx.fillRect(X + 3, Y, 2, 8);
        ctx.fillStyle = Pix.css(LAY, C.TAN);
        if (n(1, 0)) ctx.fillRect(X + 4, Y + 3, 4, 1); if (n(-1, 0)) ctx.fillRect(X, Y + 3, 4, 1);
        if (n(0, 1)) ctx.fillRect(X + 3, Y + 4, 1, 4); if (n(0, -1)) ctx.fillRect(X + 3, Y, 1, 4);
      } else if (ch === "m") { ctx.fillStyle = "#30384a"; ctx.fillRect(X, Y, 8, 8); ctx.fillStyle = "#3c4659"; ctx.fillRect(X, Y, 7, 7); }
      else if (ch !== "v" && ch !== " ") {
        if (/[a-z]/.test(ch)) {
          let k = x; while (k > 0 && eff[y][k - 1] === ch) k--;
          const s = (SAMPLE[ch] || "").padEnd(32)[x - k] || " ";
          if (s !== " ") glyph(ctx, s, X, Y, Pix.css(LAY, C.KHAKI));
        } else glyph(ctx, ch, X, Y, cream);
      }
    }
    if (base) {
      const vy = eff.findIndex(r => r.includes("v"));
      if (vy >= 0) { const vx = eff[vy].indexOf("v"); ctx.imageSmoothingEnabled = false; ctx.drawImage(base, vx * 8, vy * 8, 128, 96); }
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
      oninput: e => drawScreen(cv, e.target.value.split("\n").map(r => r.toUpperCase().replace(/[^A-Z0-9 !'+,\-./:>?#@vm]/g, c => /[a-z]/.test(c) ? c : " ")), nm, base),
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
      drawScreen(cv, rows, nm, base);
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
