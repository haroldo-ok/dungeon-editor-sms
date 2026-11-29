/* The play-test window: runs the ROM in the WebAssembly Master System. */
(function () {
  "use strict";
  const App = window.App;
  let player = null, box = null;
  App.play = async function (jump) {
    const r = App.compileNow();
    const g = r && !r.errors.length ? r : App.good;
    if (!g) { toast("Fix the problems listed at the bottom first", "bad"); return; }
    PSGPreview.stop();
    if (!box) {
      const cv = h("canvas", { class: "screen", width: 256, height: 192 });
      const btn = (lbl, bit) => h("button", { onpointerdown: e => { e.preventDefault(); player.press(bit, true); }, onpointerup: () => player.press(bit, false), onpointerleave: () => player.press(bit, false) }, lbl);
      const note = h("div", { class: "hint", id: "playnote" });
      box = h("div", { id: "player", onclick: e => { if (e.target === box) close(); } },
        h("div", { class: "box" },
          h("div", { class: "row", style: { marginBottom: "10px" } }, h("b", {}, "Play test"), note, h("span", { class: "grow", style: { flex: 1 } }),
            h("button", { class: "small", onclick: () => App.play(player.lastJump) }, "↻ Restart"),
            h("button", { class: "small", id: "mute", onclick: e => { player.muted = !player.muted; e.target.textContent = player.muted ? "🔇 Sound off" : "🔊 Sound on"; } }, "🔊 Sound on"),
            h("button", { class: "small", title: "Forget the battery save of this browser", onclick: () => { localStorage.removeItem("smsdc-sram"); toast("Battery save cleared"); } }, "Clear save"),
            h("button", { class: "small", onclick: () => App.exportRom() }, "Download .sms"),
            h("button", { class: "small", onclick: close }, "✕ Close")),
          cv,
          h("div", { class: "pad" },
            h("div", { class: "dpad" }, h("span"), btn("▲", 1), h("span"), btn("◀", 4), h("span"), btn("▶", 8), h("span"), btn("▼", 2), h("span")),
            h("div", { class: "ab" }, btn("1", 16), btn("2", 32))),
          h("div", { class: "hint", style: { marginTop: "8px" } }, "Arrows move · Z (or Space) = button 1 · X = button 2 · Enter = pause · gamepads work too")));
      document.body.append(box);
      player = new Emu.Player(cv, { wasm: ENGINE.wasm, syms: App.LAY.syms });
    }
    document.getElementById("playnote").textContent = (r && r.errors.length ? "  playing the last valid version — " : "  ") + (jump ? `from ${g.project.levels[jump.level].id} ${jump.x},${jump.y}` : "from the title screen");
    box.classList.add("show");
    player.lastJump = jump;
    await player.start(g.rom, jump ? { jump } : { sramKey: "smsdc-sram" });
    function close() { player.stop(); box.classList.remove("show"); }
    App.closePlayer = close;
  };
  document.addEventListener("keydown", e => { if (e.key === "Escape" && App.closePlayer && box && box.classList.contains("show")) App.closePlayer(); });
})();
