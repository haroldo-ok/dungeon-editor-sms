/* Sound previews: the engine's music driver (src/core.c) and sound effects
   (sfx_play/sfx_update in src/game.c) stepped once per 60 Hz frame, feeding
   an SN76489 model, rendered offline into an AudioBuffer. */
(function (root) {
  "use strict";
  const CLOCK = 3579545;
  class PSG {
    constructor(rate) {
      this.rate = rate; this.tone = [0, 0, 0]; this.vol = [15, 15, 15, 15]; this.noise = 0;
      this.cnt = [1, 1, 1, 1]; this.out = [1, 1, 1, 1]; this.lfsr = 0x8000; this.hpi = 0; this.hpo = 0;
      this.vt = []; let v = 0.25; for (let i = 0; i < 16; i++) { this.vt.push(i === 15 ? 0 : v); v *= 0.7943282; }
    }
    setTone(c, p) { this.tone[c] = p & 1023; }
    setVol(c, a) { this.vol[c] = a & 15; }
    setNoise(m) { this.noise = m & 7; this.lfsr = 0x8000; }
    render(buf, i0, n) {
      const step = CLOCK / 16 / this.rate;
      for (let i = 0; i < n; i++) {
        let s = 0;
        for (let c = 0; c < 3; c++) {
          const per = this.tone[c] || 1;
          this.cnt[c] -= step;
          while (this.cnt[c] <= 0) { this.cnt[c] += per; this.out[c] ^= 1; }
          if (this.tone[c] <= 1) this.out[c] = 1;
          s += this.out[c] ? this.vt[this.vol[c]] : -this.vt[this.vol[c]];
        }
        const r = this.noise & 3, per = r === 0 ? 16 : r === 1 ? 32 : r === 2 ? 64 : (this.tone[2] || 1);
        this.cnt[3] -= step;
        while (this.cnt[3] <= 0) {
          this.cnt[3] += per; this.out[3] ^= 1;
          if (this.out[3]) {
            const fb = (this.noise & 4) ? ((this.lfsr & 1) ^ ((this.lfsr >> 3) & 1)) : (this.lfsr & 1);
            this.lfsr = (this.lfsr >> 1) | (fb << 15);
          }
        }
        if (this.lfsr & 1) s += this.vt[this.vol[3]];
        const o = s - this.hpi + 0.995 * this.hpo; this.hpi = s; this.hpo = o;
        buf[i0 + i] = o * 0.6;
      }
    }
  }

  function periods(LAY) {
    const M = LAY.music, out = [];
    for (let i = 0; i < 64; i++) {
      const m = M.low_midi + i - 1, f = 440 * Math.pow(2, (m - 69) / 12);
      out.push(Math.min(1023, Math.max(1, Math.round(M.clock / (32 * f)))));
    }
    return out;
  }

  /* one song through the core.c driver; returns per-frame PSG commands */
  function songDriver(song, LAY) {
    const per = periods(LAY);
    const streams = [song.melody, song.bass].map(t => DCC.compileVoice(t, song.loop, "song", LAY.music.low_midi, () => { }));
    if (!streams[0] || !streams[1]) return null;
    const V = [
      { s: streams[0], p: 0, ch: 1, base: 3, floor: 9, slow: 3, wait: 1, att: 15, cnt: 0, done: false },
      { s: streams[1], p: 0, ch: 2, base: 5, floor: 9, slow: 5, wait: 1, att: 15, cnt: 0, done: false }];
    let tick = 1;
    return {
      done: () => V[0].done && V[1].done,
      frame(psg) {
        for (const v of V) if (!v.done && v.att < v.floor && ++v.cnt >= v.slow) { v.cnt = 0; v.att++; psg.setVol(v.ch, v.att); }
        if (--tick) return;
        tick = song.tempo;
        for (const v of V) {
          if (v.done || --v.wait) continue;
          let b = v.s[v.p++];
          if (b === 0xFF) { v.p = 0; b = v.s[v.p++]; }
          if (b === 0xFE) { v.done = true; psg.setVol(v.ch, 15); continue; }
          if (b === 0x40) psg.setVol(v.ch, 15);
          else { psg.setTone(v.ch, per[b]); v.att = v.base; v.cnt = 0; psg.setVol(v.ch, v.att); }
          v.wait = v.s[v.p++];
        }
      }
    };
  }

  function sfxDriver(s) {
    const st = { timer: s.len, atten: s.atten, cnt: 0, per: s.value };
    let started = false;
    return {
      done: () => started && st.timer === 0,
      frame(psg) {
        if (!started) {
          started = true;
          if (s.kind === "noise") { psg.setNoise(s.value); psg.setVol(3, s.atten); }
          else { psg.setTone(0, s.value); psg.setVol(0, s.atten); }
          return;
        }
        if (!st.timer) return;
        st.timer--;
        if (s.kind === "tone" && s.sweep) { st.per = (st.per + s.sweep) & 1023; psg.setTone(0, st.per); }
        if (++st.cnt >= s.decay) { st.cnt = 0; if (st.atten < 15) st.atten++; }
        psg.setVol(s.kind === "noise" ? 3 : 0, st.timer ? st.atten : 15);
      }
    };
  }

  function songFrames(song) {
    const tm = DCC.voiceTokens(song.melody).reduce((s, t) => s + (parseInt(t.split(":")[1], 10) || 0), 0);
    const tb = DCC.voiceTokens(song.bass).reduce((s, t) => s + (parseInt(t.split(":")[1], 10) || 0), 0);
    return Math.max(tm, tb) * song.tempo;
  }

  let ctx = null, current = null;
  function audio() {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  }
  function renderDrivers(drivers, frames, rate) {
    const psg = new PSG(rate), spf = rate / 60;
    const buf = new Float32Array(Math.ceil(frames * spf));
    let acc = 0, pos = 0;
    for (let f = 0; f < frames; f++) {
      for (const d of drivers) d.frame(psg);
      acc += spf;
      const n = Math.floor(acc); acc -= n;
      psg.render(buf, pos, Math.min(n, buf.length - pos)); pos += n;
    }
    return buf;
  }
  function play(buf, loop, onend) {
    stop();
    const c = audio(), ab = c.createBuffer(1, buf.length, c.sampleRate);
    ab.copyToChannel(buf, 0);
    const src = c.createBufferSource();
    src.buffer = ab; src.loop = !!loop; src.connect(c.destination);
    src.onended = () => { if (current && current.src === src) { current = null; if (onend) onend(); } };
    src.start();
    current = { src, t0: c.currentTime, len: buf.length / c.sampleRate, loop };
    return current;
  }
  function stop() { if (current) { try { current.src.stop(); } catch (e) { } current = null; } }
  function playSong(song, LAY, onend) {
    const c = audio(), d = songDriver(song, LAY);
    if (!d) return null;
    const frames = Math.max(1, songFrames(song)) + (song.loop ? 0 : 60);
    return play(renderDrivers([d], frames, c.sampleRate), song.loop, onend);
  }
  function playSfx(s) {
    const c = audio();
    return play(renderDrivers([sfxDriver(s)], s.len + 8, c.sampleRate), false);
  }
  function position() {
    if (!current || !ctx) return null;
    let t = ctx.currentTime - current.t0;
    if (current.loop) t %= current.len;
    return t;
  }
  root.PSGPreview = { PSG, playSong, playSfx, stop, position, songFrames, audio, periods };
})(typeof globalThis !== "undefined" ? globalThis : this);
