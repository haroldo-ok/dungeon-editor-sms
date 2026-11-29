// node test/compare.js project.json layout.json template.sms reference.sms
const fs = require("fs");
const DCC = require("../src/compiler.js");
const [pj, lj, tpl, ref] = process.argv.slice(2);
const P = JSON.parse(fs.readFileSync(pj)), L = JSON.parse(fs.readFileSync(lj));
const T = new Uint8Array(fs.readFileSync(tpl));
const t0 = Date.now();
const r = DCC.compile(P, L, T);
const ms = Date.now() - t0;
if (r.errors.length) { console.log("ERRORS:"); r.errors.forEach(e => console.log(" -", e.message)); process.exit(1); }
console.log("compiled in", ms, "ms", JSON.stringify(r.stats));
if (ref) {
  const R = new Uint8Array(fs.readFileSync(ref));
  if (R.length !== r.rom.length) { console.log("size differs", R.length, r.rom.length); }
  let bad = 0;
  for (let b = 0; b < R.length / 16384; b++) {
    let first = -1, n = 0;
    for (let i = b * 16384; i < (b + 1) * 16384; i++) if (R[i] !== r.rom[i]) { n++; if (first < 0) first = i - b * 16384; }
    if (n) { bad++; console.log(`bank ${b}: ${n} bytes differ, first at 0x${first.toString(16)}`); }
  }
  console.log(bad ? "MISMATCH" : "IDENTICAL to reference ROM");
  process.exit(bad ? 1 : 0);
}
if (process.argv[6]) fs.writeFileSync(process.argv[6], r.rom);
