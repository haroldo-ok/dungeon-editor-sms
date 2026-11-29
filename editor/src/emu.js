/* In-browser Master System: the WebAssembly core (wasm/smscore.c) with
   keyboard / gamepad input, streamed audio and battery saves in localStorage. */
(function (root) {
  "use strict";
  let mod = null;
  async function load(b64) {
    if (mod) return mod;
    const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    mod = (await WebAssembly.instantiate(bin, {})).instance.exports;
    return mod;
  }

  class Player {
    constructor(canvas, opts) {
      this.cv = canvas; this.ctx = canvas.getContext("2d");
      this.img = this.ctx.createImageData(256, 192);
      this.opts = opts || {}; this.keys = 0; this.running = false; this.muted = false;
      this.onKey = this.onKey.bind(this);
    }
    async start(rom, o) {
      const E = await load(this.opts.wasm);
      this.E = E; o = o || {};
      this.stop();
      new Uint8Array(E.memory.buffer).set(rom, E.sms_rom());
      this.ac = PSGPreview.audio();
      E.sms_reset(rom.length, this.ac.sampleRate);
      this.sramKey = o.sramKey || null;
      const sram = new Uint8Array(E.memory.buffer, E.sms_sram(), 0x8000);
      sram.fill(0);
      if (this.sramKey) {
        try { const s = localStorage.getItem(this.sramKey); if (s) sram.set(Uint8Array.from(atob(s), c => c.charCodeAt(0)).subarray(0, 0x8000)); } catch (e) { }
      }
      this.jump = o.jump || null;
      if (this.jump) {
        const ram = new Uint8Array(E.memory.buffer, E.sms_ram(), 0x2000);
        // test hook: 0x5A17 at 0xDAF0 skips the title screen
        this.pokeAfterReset = () => { ram[0x1AF0] = 0x17; ram[0x1AF1] = 0x5A; };
      } else this.pokeAfterReset = null;
      this.frames = 0; this.readyAt = 0; this.acc = 0; this.last = performance.now(); this.nextAudio = 0;
      this.running = true; this.paused = false;
      window.addEventListener("keydown", this.onKey); window.addEventListener("keyup", this.onKey);
      const tick = t => {
        if (!this.running) return;
        this.raf = requestAnimationFrame(tick);
        if (this.paused) { this.last = t; return; }
        this.acc += Math.min(100, t - this.last); this.last = t;
        let n = 0;
        while (this.acc >= 1000 / 60 && n < 4) { this.acc -= 1000 / 60; this.step(); n++; }
        if (n) this.blit();
      };
      this.raf = requestAnimationFrame(tick);
    }
    sym(name) { return this.opts.syms[name] - 0xC000; }
    step() {
      const E = this.E;
      if (this.pokeAfterReset) { this.pokeAfterReset(); this.pokeAfterReset = null; }
      E.sms_set_pad(this.keys | this.pad());
      E.sms_frame();
      this.frames++;
      if (this.jump) {
        const ram = new Uint8Array(E.memory.buffer, E.sms_ram(), 0x2000);
        // once the game is idle (its first view drawn), move the hero via the debug hook
        if (ram[this.sym("game_ready")] === 1 && !this.readyAt) this.readyAt = this.frames;
        if (this.readyAt && this.frames - this.readyAt >= 40 && ram[this.sym("frames_rendered")] >= 1) {
          const j = this.jump; this.jump = null; this.readyAt = 0;
          ram[this.sym("px")] = j.x; ram[this.sym("py")] = j.y; ram[this.sym("pf")] = j.f;
          ram[this.sym("dbg_level")] = j.level;
        }
      }
      if (this.sramKey && E.sms_sram_dirty()) {
        clearTimeout(this.sramTm);
        this.sramTm = setTimeout(() => {
          try {
            const s = new Uint8Array(E.memory.buffer, E.sms_sram(), 0x8000);
            let b = ""; for (let i = 0; i < s.length; i += 4096) b += String.fromCharCode.apply(null, s.subarray(i, i + 4096));
            localStorage.setItem(this.sramKey, btoa(b));
          } catch (e) { }
        }, 300);
      }
      const n = E.sms_audio_len();
      if (n && !this.muted) {
        const ac = this.ac, buf = ac.createBuffer(1, n, ac.sampleRate);
        buf.copyToChannel(new Float32Array(E.memory.buffer, E.sms_audio(), n).slice(), 0);
        const src = ac.createBufferSource(); src.buffer = buf; src.connect(ac.destination);
        const now = ac.currentTime;
        if (this.nextAudio < now + 0.02 || this.nextAudio > now + 0.25) this.nextAudio = now + 0.06;
        src.start(this.nextAudio); this.nextAudio += n / ac.sampleRate;
      }
    }
    blit() {
      const px = new Uint8ClampedArray(this.E.memory.buffer, this.E.sms_pixels(), 256 * 192 * 4);
      this.img.data.set(px); this.ctx.putImageData(this.img, 0, 0);
    }
    pad() {
      let v = 0;
      const gps = navigator.getGamepads ? navigator.getGamepads() : [];
      for (const g of gps) {
        if (!g) continue;
        const b = i => g.buttons[i] && g.buttons[i].pressed, ax = g.axes || [];
        if (b(12) || ax[1] < -0.5) v |= 1; if (b(13) || ax[1] > 0.5) v |= 2;
        if (b(14) || ax[0] < -0.5) v |= 4; if (b(15) || ax[0] > 0.5) v |= 8;
        if (b(0) || b(2)) v |= 16; if (b(1) || b(3)) v |= 32;
        if (b(9) && !this.startHeld) { this.startHeld = true; this.E.sms_pause(); } else if (!b(9)) this.startHeld = false;
      }
      return v;
    }
    onKey(e) {
      if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      const m = { ArrowUp: 1, ArrowDown: 2, ArrowLeft: 4, ArrowRight: 8, KeyZ: 16, KeyJ: 16, Space: 16, KeyX: 32, KeyK: 32 }[e.code];
      if (e.code === "Enter" && e.type === "keydown") { this.E.sms_pause(); e.preventDefault(); return; }
      if (!m) return;
      e.preventDefault();
      if (e.type === "keydown") this.keys |= m; else this.keys &= ~m;
    }
    press(bit, on) { if (on) this.keys |= bit; else this.keys &= ~bit; }
    stop() {
      this.running = false;
      if (this.raf) cancelAnimationFrame(this.raf);
      window.removeEventListener("keydown", this.onKey); window.removeEventListener("keyup", this.onKey);
      this.keys = 0;
    }
  }
  root.Emu = { Player, load };
})(typeof globalThis !== "undefined" ? globalThis : this);
