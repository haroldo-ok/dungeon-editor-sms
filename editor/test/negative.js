// broken content must be rejected with a message that names the problem
const fs = require("fs");
require("../src/compiler.js");
const L = JSON.parse(fs.readFileSync("../work/gen/layout.json"));
const T = new Uint8Array(fs.readFileSync("../work/dungeon.sms"));
const base = JSON.parse(fs.readFileSync("default.json"));
const cases = {
  "unreachable cell": P => {        // close the only way into the keep's open cell 14,8
    const m = P.levels[0].map; m[9] = m[9].slice(0, 14) + "#" + m[9].slice(15);
  },
  "hole in the border": P => { P.levels[0].map[0] = "." + P.levels[0].map[0].slice(1); },
  "char not in texture set": P => { P.levels[0].map[1] = "#.....#==Q==W..#"; },
  "message too long": P => { P.levels[0].events[0].do[0][1] = "THIS MESSAGE IS FAR TOO LONG TO FIT IN THE TWO LINE BOX AT THE BOTTOM OF THE SCREEN"; },
  "lowercase in text": P => { P.text.intro = "find the crown"; },
  "stairs into a wall": P => { P.levels[0].events.find(e => e.do[0][0] === "STAIRS").do[0][2] = 0; },
  "stairs without event": P => { P.levels[0].events = P.levels[0].events.filter(e => e.do[0][0] !== "STAIRS"); },
  "object in a wall": P => { P.levels[0].objects.push(["SKEL", 0, 5, 1]); },
  "monster name too long": P => { P.monsters[0].name = "SKELETON WARLORD"; },
  "song voices differ": P => { P.songs[1].melody += " C4:4"; },
  "bad note": P => { P.songs[1].melody = P.songs[1].melody.replace(/^\S+:/, "H4:"); },
  "too many objects": P => { for (let i = 0; i < 30; i++) P.levels[1].objects.push(["BAT", 1 + (i % 6), 1, 1]); },
  "level nobody reaches": P => { P.levels[1].events = P.levels[1].events.filter(e => e.do[0][0] !== "STAIRS"); P.levels[0].events = P.levels[0].events.filter(e => !(e.do[0][0] === "STAIRS")); },
  "flag never set": P => { P.npcs[0].talk.unshift(["IF", ["FLAG", "DRAGON_SLAIN"], [["SAY", "HAIL, DRAGONSLAYER!"]]]); },
  "NPC cuts a level in two": P => { P.levels[0].objects.push(["GUARD", 14, 10, 1]); },
  "NPC line too long": P => { P.npcs[1].talk[0][2][0][1] = "MARA: THIS LINE OF DIALOGUE IS MUCH TOO LONG FOR THE LITTLE BOX"; },
  "bad flag name": P => { P.npcs[3].talk.push(["SET", "lower case"]); },
  "merchant without shop": P => { P.levels[3].objects.push(["MERCHANT", 13, 13, 1]); },
};
let ok = 0;
for (const [name, mut] of Object.entries(cases)) {
  const P = JSON.parse(JSON.stringify(base)); mut(P);
  const r = DCC.compile(P, L, T);
  console.log((r.errors.length ? "rejected" : "ACCEPTED!") + "  " + name.padEnd(24) + (r.errors[0] ? r.errors[0].message.slice(0, 95) : ""));
  if (r.errors.length) ok++;
}
console.log(`${ok}/${Object.keys(cases).length} rejected`);
