/* Music: songs for the engine's two-voice PSG driver.  Each voice is note
   text ("C#4:2 r:4 ...", ticks per note) edited as text or on a piano roll. */
(function () {
  "use strict";
  const App = window.App, LAY = App.LAY;
  const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const ROLE_DOC = { TITLE: "title screen", BATTLE: "battles", BOSS: "boss battles", VICTORY: "victory jingle", GAMEOVER: "defeat", ENDING: "the ending" };
  const ui = { len: 2, playing: null, raf: 0 };
  const midiName = m => NAMES[m % 12] + (Math.floor(m / 12) - 1);
  function parse(text) {
    const ev = [];
    for (const tok of DCC.voiceTokens(text)) {
      const [n, t] = tok.split(":"), ticks = parseInt(t, 10) || 1;
      ev.push({ midi: n === "r" ? null : DCC.parseNote(n), ticks });
    }
    return ev;
  }
  function serialize(ev) {
    const merged = [];
    for (const e of ev) {
      if (e.ticks <= 0) continue;
      const last = merged[merged.length - 1];
      if (e.midi === null && last && last.midi === null && last.ticks + e.ticks <= 255) last.ticks += e.ticks;
      else merged.push(Object.assign({}, e));
    }
    let out = [], t = 0;
    for (const e of merged) {
      if (t && t % 16 === 0) out.push("|");
      out.push((e.midi === null ? "r" : midiName(e.midi)) + ":" + e.ticks);
      t += e.ticks;
    }
    return out.join(" ");
  }
  const total = ev => ev.reduce((s, e) => s + e.ticks, 0);

  function roll(song, si) {
    const voices = [parse(song.melody), parse(song.bass)], V = App.sel.voice || 0;
    const all = voices.flat().filter(e => e.midi !== null).map(e => e.midi);
    const lo = Math.max(LAY.music.low_midi, Math.min(...all, 60) - 3), hi = Math.min(107, Math.max(...all, 72) + 3);
    const TW = 8, RH = 7, len = Math.max(total(voices[0]), total(voices[1])) + 32, LW = 34;
    const cv = h("canvas", { class: "roll", width: LW + len * TW, height: (hi - lo + 1) * RH });
    const ctx = cv.getContext("2d");
    function draw(playTick) {
      ctx.fillStyle = "#0c0f14"; ctx.fillRect(0, 0, cv.width, cv.height);
      for (let m = lo; m <= hi; m++) {
        const y = (hi - m) * RH;
        if ([1, 3, 6, 8, 10].includes(m % 12)) { ctx.fillStyle = "#11151c"; ctx.fillRect(LW, y, cv.width, RH); }
        if (m % 12 === 0) { ctx.fillStyle = "#98a0b0"; ctx.font = "9px system-ui"; ctx.fillText(midiName(m), 2, y + RH); ctx.fillStyle = "#1f2633"; ctx.fillRect(LW, y + RH - 1, cv.width, 1); }
      }
      for (let t = 0; t < len; t++) { ctx.fillStyle = t % 16 === 0 ? "#3a4457" : t % 4 === 0 ? "#222a37" : "#161b24"; ctx.fillRect(LW + t * TW, 0, 1, cv.height); }
      [1 - V, V].forEach(v => {
        let t = 0;
        for (const e of voices[v]) {
          if (e.midi !== null && e.midi >= lo && e.midi <= hi) {
            ctx.fillStyle = v === 0 ? (v === V ? "#e0a84f" : "#e0a84f55") : (v === V ? "#6fa8dc" : "#6fa8dc55");
            ctx.fillRect(LW + t * TW + 1, (hi - e.midi) * RH + 1, e.ticks * TW - 2, RH - 1);
          }
          t += e.ticks;
        }
        if (v === V) { ctx.fillStyle = "#e6e1d3"; ctx.fillRect(LW + t * TW, 0, 2, cv.height); }
      });
      if (playTick != null) { ctx.fillStyle = "#e0675a"; ctx.fillRect(LW + playTick * TW, 0, 2, cv.height); }
    }
    draw();
    cv.onpointerdown = e => {
      const r = cv.getBoundingClientRect();
      const t = Math.floor(((e.clientX - r.left) * cv.width / r.width - LW) / TW), m = hi - Math.floor((e.clientY - r.top) * cv.height / r.height / RH);
      if (t < 0 || m < lo || m > hi) return;
      const ev = voices[V].map(x => Object.assign({}, x));
      let start = 0, k = 0;
      while (k < ev.length && start + ev[k].ticks <= t) { start += ev[k].ticks; k++; }
      if (k === ev.length) { if (t > start) ev.push({ midi: null, ticks: t - start }); ev.push({ midi: m, ticks: ui.len }); }
      else if (ev[k].midi !== null) { if (e.shiftKey) ev[k].midi = m; else ev[k].midi = null; }
      else {
        const rest = ev[k], before = t - start, n = Math.min(ui.len, rest.ticks - before), after = rest.ticks - before - n;
        ev.splice(k, 1, ...[before ? { midi: null, ticks: before } : null, { midi: m, ticks: n }, after ? { midi: null, ticks: after } : null].filter(Boolean));
      }
      const txt = serialize(ev);
      App.commit(P => { P.songs[si][V === 0 ? "melody" : "bass"] = txt; });
    };
    cv.draw = draw;
    return cv;
  }

  App.tabs.music = function () {
    const P = App.P, si = Math.min(App.sel.song, P.songs.length - 1), S = P.songs[si];
    App.sel.song = si;
    cancelAnimationFrame(ui.raf);
    const roles = Object.entries(P.music);
    const list = App.list(P.songs, si, i => { App.sel.song = i; PSGPreview.stop(); App.render(); }, [
      h("button", { class: "small", disabled: P.songs.length >= LAY.limits.songs || null, onclick: () => App.commit(P => { P.songs.push({ id: App.uniqueId("SONG", P.songs.map(s => s.id)), tempo: 8, loop: true, melody: "C4:4 E4:4 G4:4 C5:4", bass: "C3:8 G2:8" }); App.sel.song = P.songs.length - 1; }) }, "+ New"),
      h("button", { class: "small", disabled: P.songs.length >= LAY.limits.songs || null, onclick: () => App.commit(P => { const c = App.deep(P.songs[si]); c.id = App.uniqueId(c.id, P.songs.map(s => s.id)); P.songs.splice(si + 1, 0, c); App.sel.song = si + 1; }) }, "Duplicate"),
      h("button", { class: "small danger", disabled: P.songs.length <= 1 || null, onclick: () => {
        const u = App.usage("song", S.id); if (u.length) return toast(`${S.id} is used by ${u.join(", ")}`, "bad");
        App.commit(P => { P.songs.splice(si, 1); App.sel.song = Math.max(0, si - 1); });
      } }, "Delete")],
      s => [h("div", { class: "nm" }, s.id, h("div", { class: "sub" }, (App.usage("song", s.id).join(", ") || "unused")))]);
    const voices = [parse(S.melody), parse(S.bass)], tm = total(voices[0]), tb = total(voices[1]);
    const secs = (Math.max(tm, tb) * S.tempo / 60).toFixed(1);
    const rl = roll(S, si);
    const play = () => {
      const r = PSGPreview.playSong(S, LAY, () => { cancelAnimationFrame(ui.raf); rl.draw(); });
      if (!r) return toast("Fix the notes first", "bad");
      const tick = () => { const p = PSGPreview.position(); if (p === null) return rl.draw(); rl.draw(Math.floor(p * 60 / S.tempo)); ui.raf = requestAnimationFrame(tick); };
      cancelAnimationFrame(ui.raf); ui.raf = requestAnimationFrame(tick);
    };
    const voiceEd = (v, key, label) => {
      const st = h("div", { class: "hint" });
      const chk = txt => { const errs = []; DCC.compileVoice(txt, S.loop, label, LAY.music.low_midi, m => errs.push(m)); st.textContent = errs[0] || `${total(parse(txt))} ticks`; st.style.color = errs.length ? "var(--bad)" : ""; };
      const ta = h("textarea", { rows: 3, value: S[key], oninput: e => chk(e.target.value), onchange: e => App.commit(P => { P.songs[si][key] = e.target.value.trim(); }) });
      chk(S[key]);
      const tr = d => App.commit(P => { P.songs[si][key] = serialize(parse(P.songs[si][key]).map(e => ({ midi: e.midi === null ? null : Math.max(LAY.music.low_midi, Math.min(107, e.midi + d)), ticks: e.ticks }))); });
      return h("div", { class: "voice" },
        h("div", { class: "row" }, h("button", { class: "small" + ((App.sel.voice || 0) === v ? " primary" : ""), onclick: () => { App.sel.voice = v; App.render(); } }, (App.sel.voice || 0) === v ? "editing on the roll" : "edit on the roll"),
          h("b", { style: { color: v ? "var(--info)" : "var(--accent)" } }, label), h("span", { class: "grow" }),
          h("span", { class: "hint" }, "transpose"), [-12, -1, 1, 12].map(d => h("button", { class: "small", onclick: () => tr(d) }, (d > 0 ? "+" : "") + d))),
        ta, st);
    };
    return h("div", {},
      h("h2", {}, "Music"),
      h("div", { class: "split" },
        h("div", {}, list,
          h("div", { class: "card", style: { marginTop: "12px" } }, h("h3", {}, "Songs the game plays"),
            h("div", { class: "form" }, roles.map(([r, s]) => App.field(ROLE_DOC[r] || r, App.sel_(s, P.songs.map(x => x.id), (P, v) => { P.music[r] = v; })))),
            h("div", { class: "hint", style: { marginTop: "6px" } }, "Each level picks its own song in Levels."))),
        h("div", {},
          h("div", { class: "card" },
            h("div", { class: "row" },
              h("button", { class: "primary", onclick: play }, "▶ Play"), h("button", { onclick: () => { PSGPreview.stop(); cancelAnimationFrame(ui.raf); rl.draw(); } }, "■ Stop"),
              h("span", { class: "sep" }),
              h("label", {}, "Name"), h("input", { type: "text", value: S.id, style: { width: "110px" }, onchange: e => {
                const v = App.uniqueId(e.target.value, P.songs.filter((_, i) => i !== si).map(s => s.id));
                App.commit(P => { App.renameRefs(P, "song", S.id, v); P.songs[si].id = v; });
              } }),
              h("label", {}, "Frames per tick"), App.num(S.tempo, (P, v) => { P.songs[si].tempo = v; }, 1, 255),
              App.check(S.loop, (P, v) => { P.songs[si].loop = v; }, "loops"),
              h("span", { class: "hint" }, `${secs} s · melody ${tm} / bass ${tb} ticks`),
              S.loop && tm !== tb ? h("button", { class: "small", onclick: () => App.commit(P => {
                const s = P.songs[si], d = tm - tb;
                if (d > 0) s.bass += ` r:${d}`; else s.melody += ` r:${-d}`;
              }) }, "Pad the shorter voice") : null),
            h("div", { class: "row", style: { margin: "10px 0 6px" } }, h("span", { class: "hint" }, "Click the roll to add a note of"),
              [1, 2, 3, 4, 6, 8, 12, 16].map(n => h("button", { class: "small" + (ui.len === n ? " primary" : ""), onclick: () => { ui.len = n; App.render(); } }, n)),
              h("span", { class: "hint" }, "ticks · click a note to remove it · shift+click a note to move it to that pitch")),
            h("div", { class: "rollwrap" }, rl),
            voiceEd(0, "melody", "Melody (PSG channel 1)"), voiceEd(1, "bass", "Bass (PSG channel 2)"),
            h("div", { class: "hint", style: { marginTop: "8px" } }, "Notes are NAME+octave:ticks, e.g. C4:2, F#3:4, Bb4:8; r:4 is a rest; | is only for reading. Range A2 to B7. A tick lasts “frames per tick” sixtieths of a second.")))));
  };
})();
