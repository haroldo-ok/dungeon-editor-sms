// node test/emu.js rom.sms out_prefix  -- boots a ROM in the wasm core, presses 1 on the title, walks
const fs = require("fs");
const [romf, pre] = process.argv.slice(2);
const wasm = new WebAssembly.Module(fs.readFileSync(__dirname + "/../wasm/smscore.wasm"));
const inst = new WebAssembly.Instance(wasm, {});
const E = inst.exports, mem = () => new Uint8Array(E.memory.buffer);
const rom = fs.readFileSync(romf);
mem().set(rom, E.sms_rom());
E.sms_reset(rom.length, 44100);
const shot = (name) => {
  const px = new Uint8Array(E.memory.buffer, E.sms_pixels(), 256 * 192 * 4);
  const hdr = Buffer.from("P6\n256 192\n255\n"); const out = Buffer.alloc(256 * 192 * 3);
  const cols = new Set();
  for (let i = 0; i < 256 * 192; i++) { out[i * 3] = px[i * 4]; out[i * 3 + 1] = px[i * 4 + 1]; out[i * 3 + 2] = px[i * 4 + 2]; cols.add(px[i*4]|px[i*4+1]<<8|px[i*4+2]<<16); }
  fs.writeFileSync(`${pre}_${name}.ppm`, Buffer.concat([hdr, out]));
  console.log(name, "frame", E.sms_frames(), "colours", cols.size);
};
const run = (n, pad) => { let aud = 0, peak = 0; for (let i = 0; i < n; i++) { E.sms_set_pad(pad || 0); E.sms_frame(); const a = new Float32Array(E.memory.buffer, E.sms_audio(), E.sms_audio_len()); aud += a.length; for (const v of a) peak = Math.max(peak, Math.abs(v)); } return { aud, peak }; };
let t0 = Date.now();
let r = run(240); console.log("240 frames in", Date.now() - t0, "ms; audio samples", r.aud, "peak", r.peak.toFixed(3));
shot("title");
run(4, 16); run(60);            // button 1
run(200);
shot("start");
run(10, 1); run(120);           // up: walk
shot("walk");
