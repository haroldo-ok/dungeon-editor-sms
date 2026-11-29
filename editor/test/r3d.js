const fs = require("fs");
require("../src/compiler.js"); require("../src/render3d.js");
const P = JSON.parse(fs.readFileSync("default.json")), L = JSON.parse(fs.readFileSync("../work/gen/layout.json"));
const T = new Uint8Array(fs.readFileSync("../work/dungeon.sms"));
const R = DCC.compile(P, L, T);
const views = JSON.parse(process.argv[2]);
const out = views.map(v => Array.from(Render3D.render(R, L, R.rom, v[0], v[1], v[2], v[3], v[4])));
fs.writeFileSync("/tmp/r3d.json", JSON.stringify(out));
