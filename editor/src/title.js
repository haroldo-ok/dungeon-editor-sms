/* The title screen: a text logo or an image over the slowly turning view, or
   a full-screen picture (256x192, 16 colours of its own, at most 384 tiles). */
(function () {
  "use strict";
  const App = window.App, LAY = App.LAY;
  const HEX = "0123456789abcdef";
  const SMS64 = []; for (let r = 0; r < 4; r++) for (let g = 0; g < 4; g++) for (let b = 0; b < 4; b++) SMS64.push([r, g, b]);
  const rgbCss = c => `rgb(${c[0] * 85},${c[1] * 85},${c[2] * 85})`;
  const ui = { palMode: "auto", dither: false, fit: "cover" };

  function loadImage(file) {
    return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
  }
  function pixelsOf(img, w, hh, fit, transparent) {
    const c = document.createElement("canvas"); c.width = w; c.height = hh;
    const x = c.getContext("2d");
    x.imageSmoothingEnabled = img.width > w * 1.5;
    if (fit === "stretch") x.drawImage(img, 0, 0, w, hh);
    else {
      const s = fit === "cover" ? Math.max(w / img.width, hh / img.height) : Math.min(w / img.width, hh / img.height);
      const dw = img.width * s, dh = img.height * s;
      if (!transparent) { x.fillStyle = "#000"; x.fillRect(0, 0, w, hh); }
      x.drawImage(img, (w - dw) / 2, (hh - dh) / 2, dw, dh);
    }
    return x.getImageData(0, 0, w, hh).data;
  }
  const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  /* 16 of the 64 SMS colours for an image: most used, then a few k-means rounds */
  function autoPalette(data) {
    const n = data.length / 4, cnt = new Array(64).fill(0), near = new Uint8Array(n);
    const rgb64 = SMS64.map(c => c.map(v => v * 85));
    for (let i = 0; i < n; i++) {
      const p = [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]];
      let best = 0, bd = 1e9; rgb64.forEach((c, j) => { const d = d2(p, c); if (d < bd) { bd = d; best = j; } });
      near[i] = best; cnt[best]++;
    }
    let pal = cnt.map((c, j) => [c, j]).filter(x => x[0]).sort((a, b) => b[0] - a[0]).slice(0, 16).map(x => x[1]);
    for (let round = 0; round < 4; round++) {                 // refine within the 64 colours
      const sum = pal.map(() => [0, 0, 0, 0]);
      for (let j = 0; j < 64; j++) if (cnt[j]) {
        let bi = 0, bd = 1e9; pal.forEach((q, k) => { const d = d2(rgb64[j], rgb64[q]); if (d < bd) { bd = d; bi = k; } });
        for (let t = 0; t < 3; t++) sum[bi][t] += rgb64[j][t] * cnt[j]; sum[bi][3] += cnt[j];
      }
      pal = pal.map((q, k) => {
        if (!sum[k][3]) return q;
        const m = [0, 1, 2].map(t => sum[k][t] / sum[k][3]);
        let best = q, bd = 1e9; rgb64.forEach((c, j) => { const d = d2(m, c); if (d < bd) { bd = d; best = j; } });
        return best;
      });
      pal = [...new Set(pal)];
    }
    pal.sort((a, b) => (SMS64[a][0] * .3 + SMS64[a][1] * .59 + SMS64[a][2] * .11) - (SMS64[b][0] * .3 + SMS64[b][1] * .59 + SMS64[b][2] * .11));
    while (pal.length < 16) pal.push(0);
    return pal.map(j => SMS64[j].slice());
  }
  /* image -> palette indices, optionally Floyd-Steinberg dithered; alpha < 128 -> '.' when transparent */
  function quantize(data, w, hh, colors, dither, transparent) {
    const P = colors.map(c => c.map(v => v * 85)), buf = Float32Array.from(data), rows = [];
    for (let y = 0; y < hh; y++) {
      let r = "";
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4;
        if (transparent && (data[o + 3] < 128 || (data[o] > 200 && data[o + 1] < 60 && data[o + 2] > 200))) { r += "."; continue; }
        const p = [buf[o], buf[o + 1], buf[o + 2]];
        let bi = 0, bd = 1e9; P.forEach((c, k) => { const d = d2(p, c); if (d < bd) { bd = d; bi = k; } });
        r += HEX[bi];
        if (dither) {
          const e = [0, 1, 2].map(t => p[t] - P[bi][t]);
          const add = (dx, dy, f) => { const xx = x + dx, yy = y + dy; if (xx < 0 || xx >= w || yy >= hh) return; const q = (yy * w + xx) * 4; for (let t = 0; t < 3; t++) buf[q + t] += e[t] * f; };
          add(1, 0, 7 / 16); add(-1, 1, 3 / 16); add(0, 1, 5 / 16); add(1, 1, 1 / 16);
        }
      }
      rows.push(r);
    }
    return rows;
  }
  /* merge the most alike 8x8 tiles until the picture fits in `max` tiles */
  function reduceTiles(rows, max) {
    const px = rows.map(r => Array.from(r));
    const key = t => t.join("");
    const cells = [], uniq = new Map();
    for (let ty = 0; ty < 24; ty++) for (let tx = 0; tx < 32; tx++) {
      const t = []; for (let y = 0; y < 8; y++) t.push(px[ty * 8 + y].slice(tx * 8, tx * 8 + 8).join(""));
      const k = key(t);
      if (!uniq.has(k)) uniq.set(k, { t, n: 0 });
      uniq.get(k).n++; cells.push(k);
    }
    if (uniq.size <= max) return { rows, before: uniq.size, after: uniq.size };
    const U = [...uniq.values()], N = U.length, flat = U.map(u => u.t.join(""));
    const pairs = [];
    for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) {
      let d = 0; const a = flat[i], b = flat[j];
      for (let k = 0; k < 64; k++) if (a.charCodeAt(k) !== b.charCodeAt(k)) d++;
      pairs.push(d * 4096 + i * 0 + 0, i, j);
    }
    const idx = []; for (let p = 0; p < pairs.length; p += 3) idx.push(p);
    idx.sort((p, q) => pairs[p] - pairs[q]);
    const parent = U.map((_, i) => i), find = i => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
    let groups = N;
    for (const p of idx) {
      if (groups <= max) break;
      const a = find(pairs[p + 1]), b = find(pairs[p + 2]);
      if (a === b) continue;
      if (U[a].n >= U[b].n) { parent[b] = a; U[a].n += U[b].n; } else { parent[a] = b; U[b].n += U[a].n; }
      groups--;
    }
    const rep = new Map(); U.forEach((u, i) => rep.set(key(u.t), U[find(i)].t));
    const out = px.map(r => r.slice());
    cells.forEach((k, c) => { const t = rep.get(k), tx = c % 32, ty = Math.floor(c / 32); for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) out[ty * 8 + y][tx * 8 + x] = t[y][x]; });
    return { rows: out.map(r => r.join("")), before: N, after: groups };
  }
  App.titleTools = { autoPalette, quantize, reduceTiles };

  function tileCount(pic) { try { return DCC.pictureBlob(pic, c => c.map(([r, g, b]) => r | (g << 2) | (b << 4))).ntiles; } catch (e) { return 0; } }

  App.titleCard = function (pv, titleCellWall) {
    const P = App.P, TI = P.title, pals = App.pals();
    const modeBtn = (m, label) => h("button", { class: "small" + (TI.mode === m ? " primary" : ""), onclick: () => App.commit(P => {
      P.title.mode = m;
      if (m === "image" && !P.title.image) P.title.image = Array.from({ length: 48 }, () => ".".repeat(64));
      if (m === "picture" && !P.title.picture) P.title.picture = { colors: App.deep(App.palById(P.title.palette).colors), rows: Array.from({ length: 192 }, () => "a".repeat(256)) };
    }) }, label);
    const card = h("div", { class: "card" }, h("h3", {}, "Title screen"),
      h("div", { class: "row", style: { marginBottom: "10px" } }, modeBtn("text", "Text logo"), modeBtn("image", "Image logo"), modeBtn("picture", "Full-screen picture")));
    if (TI.mode !== "picture") card.append(h("div", { class: "row", style: { marginBottom: "8px" } }, h("label", {}, "Palette"),
      App.sel_(TI.palette, pals.map(p => p.id), (P, v) => { P.title.palette = v; })));
    if (TI.mode === "text") {
      card.append(h("div", { class: "form" },
        ...App.field("Logo line 1", App.text((P.text.logo || [])[0] || "", (P, v) => { P.text.logo[0] = v; }, { max: 10 })),
        ...App.field("Logo line 2", App.text((P.text.logo || [])[1] || "", (P, v) => { if (v) P.text.logo[1] = v; else P.text.logo.splice(1); }, { max: 10, ph: "(optional)" }))),
        h("div", { style: { marginTop: "10px" } }, pv),
        h("div", { class: "hint" }, "The letters are the game's font (Font & HUD tab), doubled in height."));
    } else if (TI.mode === "image") {
      const file = h("input", { type: "file", accept: "image/*", style: "display:none", onchange: async e => {
        const f = e.target.files[0]; if (!f) return; e.target.value = "";
        const img = await loadImage(f);
        const rows = quantize(pixelsOf(img, 64, 48, ui.fit === "cover" ? "fit" : ui.fit, true), 64, 48, App.palById(TI.palette).colors, ui.dither, true);
        App.commit(P => { P.title.image = rows; });
      } });
      card.append(h("div", { class: "row", style: { marginBottom: "8px" } },
        h("button", { class: "small", onclick: () => file.click() }, "Import image…"), file,
        App.check(ui.dither, () => { ui.dither = !ui.dither; }, "dither"),
        h("span", { class: "hint" }, "64×48, drawn over the turning view at double size; transparent (or magenta) pixels let the view show through. Colours come from the title palette.")),
        h("div", { class: "row", style: { alignItems: "flex-start", gap: "14px" } },
          Pix.editor({ LAY, rows: TI.image, transparent: true, scale: 6, name: "title_image", onCommit: r => App.commit(P => { P.title.image = r; }) }),
          pv));
    } else {
      const pic = TI.picture, n = tileCount(pic);
      const file = h("input", { type: "file", accept: "image/*", style: "display:none", onchange: async e => {
        const f = e.target.files[0]; if (!f) return; e.target.value = "";
        toast("Converting…");
        const img = await loadImage(f), data = pixelsOf(img, 256, 192, ui.fit);
        const colors = ui.palMode === "auto" ? autoPalette(data) : App.deep(App.palById(ui.palMode).colors);
        let rows = quantize(data, 256, 192, colors, ui.dither, false);
        const red = reduceTiles(rows, LAY.title.max_tiles);
        rows = red.rows;
        App.commit(P => { P.title.picture = { colors, rows }; });
        toast(red.before > red.after ? `Picture converted: ${red.before} different tiles merged down to ${red.after}` : `Picture converted: ${red.after} different tiles`);
      } });
      const swatches = h("div", { class: "palslots small" }, pic.colors.map((c, i) => h("div", { class: "pslot" },
        h("div", { class: "big", style: { background: rgbCss(c) }, title: "slot " + i, onclick: e => {
          const close = App.popup(e.currentTarget, App.smsColorPicker(c, nc => { close(); App.commit(P => { P.title.picture.colors[i] = nc; }); }));
        } }))));
      card.append(
        h("div", { class: "row", style: { marginBottom: "8px" } },
          h("button", { class: "small primary", onclick: () => file.click() }, "Import picture…"), file,
          h("label", {}, "colours"), h("select", { onchange: e => { ui.palMode = e.target.value; } },
            [h("option", { value: "auto", selected: ui.palMode === "auto" || null }, "best 16 for the image"), ...pals.map(p => h("option", { value: p.id, selected: ui.palMode === p.id || null }, "palette " + p.id))]),
          h("select", { onchange: e => { ui.fit = e.target.value; } }, [["cover", "fill (crop)"], ["fit", "fit (bars)"], ["stretch", "stretch"]].map(([v, t]) => h("option", { value: v, selected: ui.fit === v || null }, t))),
          App.check(ui.dither, () => { ui.dither = !ui.dither; }, "dither")),
        h("div", { class: "row", style: { marginBottom: "8px" } }, h("span", { class: "hint" }, "Picture colours (click to change):"), swatches,
          h("select", { onchange: e => { if (e.target.value) App.commit(P => { P.title.picture.colors = App.deep(App.palById(e.target.value).colors); }); } },
            [h("option", { value: "" }, "copy a palette…"), ...pals.map(p => h("option", { value: p.id }, p.id))])),
        h("div", { class: "row", style: { marginBottom: "8px" } },
          h("span", { class: "pill" + (n > LAY.title.max_tiles ? " warn" : "") }, `${n} / ${LAY.title.max_tiles} tiles`),
          n > LAY.title.max_tiles ? h("button", { class: "small", onclick: () => App.commit(P => { P.title.picture.rows = reduceTiles(P.title.picture.rows, LAY.title.max_tiles).rows; }) }, "Merge similar tiles to fit") : null,
          h("span", { class: "hint" }, "Repeated 8×8 tiles, mirrored ones included, are stored once. The picture fills the screen; put “press 1” in it yourself. Music: the title song.")),
        Pix.editor({ LAY, rows: pic.rows, transparent: false, scale: 3, name: "title_picture", onCommit: r => App.commit(P => { P.title.picture.rows = r; }) }));
    }
    if (TI.mode !== "picture") card.append(h("div", { class: "hint" }, "The title turns slowly around cell 9,9 of the starting level", titleCellWall ? h("span", { class: "pill warn" }, " that cell is a wall right now") : "",
      ". The text under the view is on the Screens tab."));
    return card;
  };
})();
