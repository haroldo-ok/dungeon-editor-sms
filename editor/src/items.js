/* Items (weapons, armour, consumables, loot) and sound effects. */
(function () {
  "use strict";
  const App = window.App, LAY = App.LAY;

  function gearTable(key, label, bonusLabel) {
    const P = App.P, arr = P[key];
    return h("div", { class: "card" }, h("h3", {}, label),
      h("table", { class: "grid" },
        h("tr", {}, h("th", {}, "#"), h("th", {}, "name"), h("th", {}, bonusLabel), h("th", {}, "price"), h("th", {}, "")),
        arr.map((w, i) => h("tr", {},
          h("td", { class: "hint" }, i === 0 ? "start" : i),
          h("td", {}, App.text(w.name, (P, v) => { P[key][i].name = v; }, { max: 12 })),
          h("td", {}, App.num(w.bonus, (P, v) => { P[key][i].bonus = v; }, 0, 255)),
          h("td", {}, App.num(w.price, (P, v) => { P[key][i].price = v; }, 0, 65535, { w: "80px" })),
          h("td", {}, h("div", { class: "row tight" },
            h("button", { class: "small", disabled: i === 0 || null, onclick: () => App.commit(P => { const a = P[key], t = a[i - 1]; a[i - 1] = a[i]; a[i] = t; }) }, "↑"),
            h("button", { class: "small danger", disabled: arr.length <= 1 || null, onclick: () => App.commit(P => {
              P[key].splice(i, 1);
              for (const L of P.levels) if (L.shop) { const k = key === "weapons" ? "weapons" : "armors"; L.shop[k] = Math.min(L.shop[k], P[key].length - 1); }
            }) }, "✕")))))),
      h("div", { class: "row", style: { marginTop: "8px" } },
        h("button", { class: "small", disabled: arr.length >= 8 || null, onclick: () => App.commit(P => { const l = P[key][P[key].length - 1]; P[key].push({ name: "NEW " + (key === "weapons" ? "BLADE" : "ARMOR"), bonus: l.bonus + 2, price: l.price * 2 || 50 }); }) }, "+ Add"),
        h("span", { class: "hint" }, "Shops sell the next one up, as far as their stock allows; buying equips it at once.")));
  }

  App.tabs.items = function () {
    const P = App.P;
    const cons = P.consumables;
    const consCards = cons.map((c, i) => h("div", { class: "card", style: { marginBottom: "10px" } },
      h("div", { class: "form cols2" },
        ...App.field("Name", h("input", { type: "text", value: c.id, maxlength: 12, onchange: e => {
          const v = App.uniqueId(e.target.value, P.consumables.filter(x => x !== c).map(x => x.id));
          App.commit(P => { App.renameRefs(P, "item", c.id, v); P.consumables[i].id = v; });
        } })),
        ...App.field("HUD label", App.text(c.hud, (P, v) => { P.consumables[i].hud = v; }, { max: 3, w: "60px" })),
        ...App.field("Restores HP", App.num(c.hp, (P, v) => { P.consumables[i].hp = v; }, 0, 99), "99 = all"),
        ...App.field("Restores MP", App.num(c.mp, (P, v) => { P.consumables[i].mp = v; }, 0, 99), "99 = all"),
        ...App.field("Price", App.num(c.price, (P, v) => { P.consumables[i].price = v; }, 0, 65535, { w: "80px" })),
        ...App.field("You start with", App.num(c.start, (P, v) => { P.consumables[i].start = v; }, 0, 99)),
        ...App.field("Sound", App.sel_(c.sound, P.sounds.map(s => s.id), (P, v) => { P.consumables[i].sound = v; }))),
      h("div", { class: "form", style: { marginTop: "8px" } }, ...App.field("When used", App.text(c.use, (P, v) => { P.consumables[i].use = v; }, { fit: true }))),
      h("div", { class: "row", style: { marginTop: "8px" } },
        h("button", { class: "small danger", disabled: cons.length <= 1 || null, onclick: () => {
          const u = App.usage("item", c.id); if (u.length) return toast(`${c.id} is used by ${u.join(", ")}`, "bad");
          App.commit(P => { P.consumables.splice(i, 1); });
        } }, "Delete"),
        i === 0 ? h("span", { class: "hint" }, "the first one is drunk with UP on the map screen") : null)));
    return h("div", {},
      h("h2", {}, "Items"),
      h("div", { class: "split", style: { gridTemplateColumns: "minmax(320px,1fr) minmax(320px,1fr)" } },
        h("div", {}, gearTable("weapons", "Weapons", "attack +"), gearTable("armors", "Armour", "defence +")),
        h("div", {},
          h("div", { class: "card" }, h("h3", {}, `Consumables (${cons.length}/3)`), consCards,
            h("button", { class: "small", disabled: cons.length >= 3 || null, onclick: () => App.commit(P => {
              P.consumables.push({ id: App.uniqueId("TONIC", P.consumables.map(c => c.id)), hud: "TON", hp: 10, mp: 5, price: 15, start: 0, sound: "MAGIC", use: "YOU DRINK A TONIC." });
            }) }, "+ Add consumable")),
          h("div", { class: "card" }, h("h3", {}, "Battle loot"),
            h("div", { class: "row" }, "After a won battle, 1 in", App.num(P.loot.one_in, (P, v) => { P.loot.one_in = v; }, 1, 255), "chance of finding a",
              App.sel_(P.loot.item, cons.map(c => c.id), (P, v) => { P.loot.item = v; }))))));
  };

  // ------------------------------------------------------------------ sounds
  const WHERE = { PICKUP: "chests, keys, potions, buying", DOOR: "doors, stairs", MAGIC: "spells, inn, level up", BUMP: "walking into walls",
    STEP: "every step", HURT: "taking damage", HIT: "hitting a monster", WIN: "unused by default" };
  const NOISE = [[0, "0 · periodic, high"], [1, "1 · periodic, mid"], [2, "2 · periodic, low"], [3, "3 · periodic, channel 2 pitch"], [4, "4 · white noise, high"], [5, "5 · white noise, mid"], [6, "6 · white noise, low"], [7, "7 · white noise, channel 2 pitch"]];
  App.tabs.sounds = function () {
    const P = App.P;
    const hz = p => Math.round(3579545 / (32 * p));
    const rows = P.sounds.map((s, i) => {
      const fixed = i < LAY.sfx_fixed.length;
      const up = fn => (P, v) => fn(P.sounds[i], v);
      return h("tr", {},
        h("td", {}, h("button", { class: "small primary", title: "Play", onclick: () => PSGPreview.playSfx(s) }, "▶")),
        h("td", {}, fixed ? h("b", {}, s.id) : h("input", { type: "text", value: s.id, style: { width: "90px" }, onchange: e => {
          const v = App.uniqueId(e.target.value, P.sounds.filter(x => x !== s).map(x => x.id));
          App.commit(P => { App.renameRefs(P, "sound", s.id, v); P.sounds[i].id = v; });
        } }), h("div", { class: "hint" }, fixed ? WHERE[s.id] : "events / items")),
        h("td", {}, App.sel_(s.kind, [["tone", "tone"], ["noise", "noise"]], up((s, v) => { s.kind = v; s.value = v === "noise" ? 5 : 0x100; s.sweep = 0; }))),
        h("td", {}, s.kind === "noise" ? App.sel_(s.value, NOISE, up((s, v) => { s.value = v; }), { num: true })
          : h("div", { class: "row tight" }, App.num(s.value, up((s, v) => { s.value = v; }), 1, 1023, { w: "70px" }), h("span", { class: "hint" }, hz(s.value) + " Hz"))),
        h("td", {}, h("div", { class: "row tight" }, h("input", { type: "range", min: 0, max: 15, value: 15 - s.atten, onchange: e => App.commit(P => { P.sounds[i].atten = 15 - Number(e.target.value); }) }), h("span", { class: "hint" }, 15 - s.atten))),
        h("td", {}, App.num(s.len, up((s, v) => { s.len = v; }), 1, 255)),
        h("td", {}, App.num(s.decay, up((s, v) => { s.decay = v; }), 1, 255)),
        h("td", {}, s.kind === "tone" ? App.num(s.sweep || 0, up((s, v) => { s.sweep = v; }), -128, 127) : h("span", { class: "hint" }, "—")),
        h("td", {}, fixed ? null : h("button", { class: "small danger", onclick: () => {
          const u = App.usage("sound", s.id); if (u.length) return toast(`${s.id} is used by ${u.join(", ")}`, "bad");
          App.commit(P => { P.sounds.splice(i, 1); });
        } }, "✕")));
    });
    return h("div", {},
      h("h2", {}, "Sound effects"),
      h("div", { class: "card" },
        h("table", { class: "grid" }, h("tr", {}, ["", "name", "channel", "pitch / noise", "volume", "length (frames)", "frames per fade step", "pitch sweep / frame", ""].map(t => h("th", {}, t))), rows),
        h("div", { class: "row", style: { marginTop: "10px" } },
          h("button", { class: "small", disabled: P.sounds.length >= LAY.limits.sfx || null, onclick: () => App.commit(P => { P.sounds.push({ id: App.uniqueId("ZAP", P.sounds.map(s => s.id)), kind: "tone", value: 0x80, atten: 1, len: 20, decay: 2, sweep: 6 }); }) }, "+ Add sound"),
          h("span", { class: "hint" }, `${P.sounds.length}/${LAY.limits.sfx}. Tone effects use PSG channel 0 and noise effects the noise channel, so they never cut the music. A higher pitch value is a lower note; a positive sweep slides down.`))));
  };
})();
