/* SMS Dungeon content compiler (browser + node).
   A port of tools/gen.py's content checks and bank builders: project JSON in,
   ROM bytes out.  The engine (code banks 0-1 and the 22 camera-pose banks)
   never depends on content, so it ships as a fixed template and only the
   content banks are generated here.  Checked byte-for-byte against gen.py. */
(function (root) {
  "use strict";
  const HEX = "0123456789abcdef";

  function CompileError(msg, where) { this.message = msg; this.where = where || null; }

  function unpix(rows, transp) {
    return rows.map(r => Array.from(r, c => c === "." ? transp : HEX.indexOf(c)));
  }

  function compile(P, LAY, template, opts) {
    opts = opts || {};
    const errors = [];
    const err = (msg, where) => { errors.push(new CompileError(msg, where)); };
    const need = (c, msg, where) => { if (!c) err(msg, where); return !!c; };
    const BANK = LAY.bank, TRANSP = LAY.transp, CO = LAY.colors;
    const FONTSET = new Set(LAY.fontset);
    const MSG_W = LAY.msg_w;
    const LIM = LAY.limits;

    // ---------------------------------------------------------------- text checks
    function msgFits(text, w, lines) {
      let n = 0, s = text;
      while (s.length) {
        const seg = s.split("|", 1)[0];
        let cut = seg.length;
        if (cut > w) {
          cut = w;
          while (cut && seg[cut] !== " ") cut--;
          if (!cut) cut = w;
        }
        n++;
        s = s.slice(cut);
        if (s[0] === "|" || s[0] === " ") s = s.slice(1);
      }
      return n <= lines;
    }
    function checkText(text, where, w) {
      if (typeof text !== "string") { err("missing text", w || where); return false; }
      const bad = [...new Set(Array.from(text).filter(c => !FONTSET.has(c)))].sort();
      if (!need(!bad.length, `${where}: characters missing from the font: '${bad.join("")}' in "${text}"`, w)) return false;
      return need(msgFits(text, MSG_W, 2), `${where}: does not fit in 2 message lines of ${MSG_W}: "${text}"`, w);
    }
    const fontOnly = s => typeof s === "string" && Array.from(s).every(c => FONTSET.has(c) && c !== "|");

    // ---------------------------------------------------------------- screens
    const SCREEN_NAMES = LAY.screen_names, FIELDS = LAY.fields, FRAME_CH = LAY.frame_ch;
    function parseScreens(text) {
      const secs = {}; let cur = null;
      const lines = text.split("\n");
      for (let i = 0; i < lines.length; i++) {
        const ln = lines[i], no = i + 1;
        if (ln.startsWith(";")) continue;
        const m = /^\[(\w+)\]\s*$/.exec(ln);
        if (m) {
          cur = m[1];
          if (!SCREEN_NAMES.includes(cur)) throw new CompileError(`screens line ${no}: unknown screen [${cur}]`, { tab: "screens" });
          secs[cur] = []; continue;
        }
        if (cur === null) continue;
        const r = ln.replace(/\s+$/, "");
        if (r.length > 32) throw new CompileError(`screens [${cur}] line ${no}: wider than 32 tiles`, { tab: "screens", screen: cur });
        secs[cur].push(r);
      }
      for (const nm of SCREEN_NAMES) {
        if (!secs[nm]) throw new CompileError(`screens: [${nm}] is missing`, { tab: "screens" });
        const rows = secs[nm];
        while (rows.length && !rows[rows.length - 1]) rows.pop();
        if (rows.length > 24) throw new CompileError(`screens [${nm}]: more than 24 rows`, { tab: "screens", screen: nm });
        while (rows.length < 24) rows.push("");
        secs[nm] = rows.map(r => r.padEnd(32, " "));
      }
      return secs;
    }
    function screenOps(SCR, frames, nm) {
      const g = SCR[nm], e = SCR.explore, ops = [];
      const keep = row => Array.from(row).some(c => (FRAME_CH + "vm").includes(c));
      const efr = new Set(frames.explore.map(f => f.join(",")));
      const isT = c => FONTSET.has(c) && c !== " " && c !== "|";
      function textRuns(y, row) {
        let x = 0;
        while (x < 32) {
          if (isT(row[x])) {
            let x1 = x;
            while (x1 < 32 && (isT(row[x1]) || (row[x1] === " " && x1 + 1 < 32 && isT(row[x1 + 1])))) x1++;
            ops.push(4, x, y, x1 - x);
            for (let k = x; k < x1; k++) ops.push(row.charCodeAt(k));
            x = x1;
          } else x++;
        }
      }
      for (let y = 0; y < 24; y++) {
        const row = g[y];
        if (nm !== "explore" && row === e[y]) continue;
        if (!keep(row)) { ops.push(1, y); textRuns(y, row); continue; }
        if (nm !== "explore") {
          let x = 0;
          while (x < 32) {
            if (row[x] === " " && e[y][x] !== " ") {
              let x1 = x;
              while (x1 < 32 && row[x1] === " " && e[y][x1] !== " ") x1++;
              ops.push(2, x, y, x1 - x); x = x1;
            } else x++;
          }
        }
        textRuns(y, Array.from(row, c => FONTSET.has(c) ? c : " ").join(""));
      }
      for (const fr of frames[nm]) if (nm === "explore" || !efr.has(fr.join(","))) ops.push(3, fr[1], fr[2], fr[3], fr[4]);
      ops.push(0);
      return ops;
    }
    function framesOf(grid, ch) {
      const left = new Set();
      for (let y = 0; y < 24; y++) for (let x = 0; x < 32; x++) if (grid[y][x] === ch) left.add(x + "," + y);
      const out = [];
      while (left.size) {
        const first = left.values().next().value; left.delete(first);
        const st = [first], comp = new Set(st);
        while (st.length) {
          const [x, y] = st.pop().split(",").map(Number);
          for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
            const k = nx + "," + ny;
            if (left.has(k)) { left.delete(k); comp.add(k); st.push(k); }
          }
        }
        const pts = [...comp].map(k => k.split(",").map(Number));
        const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
        out.push([ch, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
      }
      return out.sort((a, b) => a[2] - b[2] || a[1] - b[1]);
    }
    let SCR;
    try {
      SCR = parseScreens(P.screens || "");
    } catch (e) { if (e instanceof CompileError) { errors.push(e); return { errors }; } throw e; }
    // only literal text may change: frames, the view, the minimap and fields stay where the engine has them
    const TPL = LAY.screen_rows;
    const structural = c => c !== " " && !(FONTSET.has(c) && c !== "|");
    for (const nm of SCREEN_NAMES) for (let y = 0; y < 24; y++) for (let x = 0; x < 32; x++) {
      const c = SCR[nm][y][x], t = TPL[nm][y][x];
      if (structural(c) || structural(t)) {
        if (c !== t) { err(`screen [${nm}] row ${y} col ${x}: only text can change here (the layout keeps '${t}')`, { tab: "screens", screen: nm, row: y }); }
      } else if (c === "|") err(`screen [${nm}] row ${y}: '|' is not allowed`, { tab: "screens", screen: nm, row: y });
    }
    if (errors.length) return { errors };
    const FRAMES = {};
    for (const nm of SCREEN_NAMES) FRAMES[nm] = FRAME_CH.split("").flatMap(ch => framesOf(SCR[nm], ch));

    // ---------------------------------------------------------------- sizes / kinds / sprites
    const SIZE_NAMES = LAY.sizes;
    const ids = a => a.map(x => x.id);
    const MON = P.monsters, PROPS = P.props, DECOR = P.decor, NPCS = P.npcs || [];
    const allK = [...ids(MON), ...ids(PROPS), ...ids(NPCS), ...ids(DECOR)];
    need(new Set(allK).size === allK.length, "monsters, props, NPCs and scenery need different ids", { tab: "monsters" });
    const KINDS = allK, NMON = MON.length, OBJKIND = {};
    KINDS.forEach((k, i) => { OBJKIND[k] = i + 1; });
    const kindDef = {};
    MON.forEach(m => { kindDef[m.id] = { t: "mon", d: m }; });
    PROPS.forEach(m => { kindDef[m.id] = { t: "prop", d: m }; });
    NPCS.forEach(m => { kindDef[m.id] = { t: "npc", d: m }; });
    DECOR.forEach(m => { kindDef[m.id] = { t: "decor", d: m }; });
    const SPRITES = [], KIND_FRAME = {}, KIND_CLS = {};
    const hurt = s => s.map(r => r.map(v => v === TRANSP ? TRANSP : CO.WHITE));
    const sprOk = (rows, where) => need(Array.isArray(rows) && rows.length === 32 && rows.every(r => r.length === 32), `${where}: sprite must be 32x32`, where);
    for (const k of KINDS) {
      const { t, d } = kindDef[k];
      const where = { tab: t === "mon" ? "monsters" : t === "prop" ? "props" : t === "npc" ? "npcs" : "decor", id: k };
      need(SIZE_NAMES.includes(d.size), `${k}: unknown size ${d.size}`, where);
      KIND_CLS[k] = Math.max(0, SIZE_NAMES.indexOf(d.size));
      KIND_FRAME[k] = SPRITES.length;
      if (t === "mon") {
        const ok = sprOk(d.sprite[0], where) & sprOk(d.sprite[1], where);
        const idle = ok ? unpix(d.sprite[0], TRANSP) : blank32(), att = ok ? unpix(d.sprite[1], TRANSP) : blank32();
        SPRITES.push(idle, att, hurt(idle));
      } else SPRITES.push(sprOk(d.sprite, where) ? unpix(d.sprite, TRANSP) : blank32());
    }
    function blank32() { return Array.from({ length: 32 }, () => new Array(32).fill(TRANSP)); }

    // ---------------------------------------------------------------- items
    const CONS = ids(P.consumables);
    need(CONS.length >= 1 && CONS.length <= 3, "1 to 3 consumables (HUD and item menu space)", { tab: "items" });
    need(CONS.includes(P.loot.item) && P.loot.one_in >= 1, "loot: pick an item and a 1-in-N chance", { tab: "items" });
    need(P.weapons.length >= 1 && P.weapons.length <= 8 && P.armors.length >= 1 && P.armors.length <= 8, "1 to 8 weapons and armours", { tab: "items" });
    for (const w of [...P.weapons, ...P.armors]) {
      need(w.name.length >= 1 && w.name.length <= 12 && fontOnly(w.name), `item name "${w.name}": 1-12 font characters`, { tab: "items" });
      need(w.bonus >= 0 && w.bonus <= 255 && w.price >= 0 && w.price <= 65535, `item ${w.name}: bonus 0-255, price 0-65535`, { tab: "items" });
    }
    const SOUND_IDS = ids(P.sounds);
    for (const c of P.consumables) {
      const where = { tab: "items", id: c.id };
      need(c.id.length >= 1 && c.id.length <= 12 && fontOnly(c.id), `consumable ${c.id}: name 1-12 font characters`, where);
      need(typeof c.hud === "string" && c.hud.length === 3 && fontOnly(c.hud), `${c.id}: HUD label must be 3 characters`, where);
      checkText(c.use, `consumable ${c.id}`, where);
      need(SOUND_IDS.includes(c.sound), `${c.id}: unknown sound`, where);
      need([c.hp, c.mp, c.start].every(v => v >= 0 && v <= 99) && c.price >= 0 && c.price <= 65535, `${c.id}: hp/mp/start 0-99, price 0-65535`, where);
    }
    const SFX_FIXED = LAY.sfx_fixed;
    need(SFX_FIXED.every((s, i) => SOUND_IDS[i] === s), `sounds must start with ${SFX_FIXED.join(" ")}`, { tab: "sounds" });
    need(SOUND_IDS.length <= LIM.sfx, `at most ${LIM.sfx} sounds`, { tab: "sounds" });
    need(new Set(SOUND_IDS).size === SOUND_IDS.length, "sound names must be unique", { tab: "sounds" });
    const SOUNDS = {}; SOUND_IDS.forEach((k, i) => { SOUNDS[k] = i; });
    for (const s of P.sounds) {
      const where = { tab: "sounds", id: s.id };
      need(s.kind === "tone" || s.kind === "noise", `sound ${s.id}: kind is tone or noise`, where);
      need(s.atten >= 0 && s.atten <= 15 && s.len >= 1 && s.len <= 255 && s.decay >= 1 && s.decay <= 255 && (s.sweep || 0) >= -128 && (s.sweep || 0) <= 127,
        `sound ${s.id}: volume 0-15, length 1-255, decay 1-255, sweep -128..127`, where);
      need(s.kind === "noise" ? s.value >= 0 && s.value <= 7 : s.value >= 1 && s.value <= 1023, `sound ${s.id}: ${s.kind === "noise" ? "noise mode 0-7" : "period 1-1023"}`, where);
    }

    // ---------------------------------------------------------------- themes
    const MC = LAY.map_codes;
    const WALL_BASE = MC.wall, DOOR_B = MC.door, LOCKED_B = MC.locked, STAIRS_B = MC.stairs, SECRET_B = MC.secret, EXTRA_B = MC.extra;
    const THEME_NAMES = ids(P.themes);
    need(THEME_NAMES.length >= 1 && THEME_NAMES.length <= LIM.themes, `1 to ${LIM.themes} texture sets`, { tab: "themes" });
    need(new Set(THEME_NAMES).size === THEME_NAMES.length, "texture set ids must be unique", { tab: "themes" });
    const THEME = {};
    const texOk = (rows, w, h, where, what) => need(Array.isArray(rows) && rows.length === h && rows.every(r => typeof r === "string" && r.length === w && /^[0-9a-f]+$/.test(r)),
      `${what} must be ${w}x${h} opaque pixels`, where);
    for (const T of P.themes) {
      const tn = T.id, where = { tab: "themes", id: tn };
      const walls = T.walls;
      if (!need(walls.length >= 1 && walls.length <= 4, `texture set ${tn}: 1 to 4 plain walls`, where)) continue;
      let ok = true;
      for (const w of walls) ok = texOk(w.tex, 32, 32, where, `texture set ${tn}: wall '${w.ch}'`) && ok;
      for (const [nm, t] of [["door", T.door], ["locked", T.locked], ["stairs", T.stairs]]) ok = texOk(t, 32, 32, where, `texture set ${tn}: ${nm}`) && ok;
      if (T.extra) ok = texOk(T.extra.tex, 32, 32, where, `texture set ${tn}: extra wall`) && ok;
      const flats = T.flats.map(f => f.name);
      need(flats.length >= 1 && flats.length <= 5, `texture set ${tn}: 1 to 5 floor/ceiling textures`, where);
      need(new Set(flats).size === flats.length, `texture set ${tn}: floor/ceiling names must be unique`, where);
      for (const f of T.flats) ok = texOk(f.tex, 16, 16, where, `texture set ${tn}: flat '${f.name}'`) && ok;
      ok = texOk(T.sky, 64, 24, where, `texture set ${tn}: sky`) && ok;
      const floors = [], ceils = [null], legend = {};
      for (const o of T.opens) {
        if (!need(flats.includes(o.floor) && (o.ceil === null || flats.includes(o.ceil)), `texture set ${tn}: open '${o.ch}' names an unknown floor/ceiling`, where)) { ok = false; continue; }
        if (!floors.includes(o.floor)) floors.push(o.floor);
        if (!ceils.includes(o.ceil)) ceils.push(o.ceil);
        legend[o.ch] = floors.indexOf(o.floor) | (ceils.indexOf(o.ceil) << 2);
      }
      need(T.opens.length >= 1, `texture set ${tn}: needs at least one open cell type`, where);
      need(floors.length <= 4 && ceils.length <= 4, `texture set ${tn}: at most 4 floors and 3 ceilings in use`, where);
      walls.forEach((w, i) => { legend[w.ch] = WALL_BASE + i; });
      Object.assign(legend, { D: DOOR_B, L: LOCKED_B, S: STAIRS_B, X: SECRET_B });
      if (T.extra) legend[T.extra.ch] = EXTRA_B;
      const chars = [...walls.map(w => w.ch), ...T.opens.map(o => o.ch), ...(T.extra ? [T.extra.ch] : [])];
      need(new Set(chars).size === chars.length && !chars.some(c => "DLSX".includes(c)) && chars.every(c => typeof c === "string" && c.length === 1 && c !== " "),
        `texture set ${tn}: map characters clash: ${chars.join(" ")}`, where);
      need(T.opens.some(o => o.ch === T.open_as), `texture set ${tn}: 'opened doors become' must be an open cell type`, where);
      if (!ok || !T.opens.length || !T.opens.some(o => o.ch === T.open_as)) continue;
      const page = name => 0x40 + 0x14 + flats.indexOf(name) * 8;
      const xw = new Array(32).fill(0), xf = new Array(32).fill(0), xc = new Array(32).fill(0);
      const oa = T.opens.find(o => o.ch === T.open_as), o_f = oa.floor, o_c = oa.ceil;
      for (let m = 0; m < 32; m++) {
        if (m < 16) {
          const fi = m & 3, ci = m >> 2;
          xf[m] = fi < floors.length ? page(floors[fi]) : page(floors[0]);
          xc[m] = (ci > 0 && ci < ceils.length) ? page(ceils[ci]) : 0;
        } else {
          const special = { [DOOR_B]: 5, [LOCKED_B]: 6, [STAIRS_B]: 7, [SECRET_B]: 1, [EXTRA_B]: 8 };
          const w = m in special ? special[m] : m - WALL_BASE + 1;
          xw[m] = (m >= DOOR_B || m - WALL_BASE < walls.length) ? w : 1;
          xf[m] = page(o_f);
          xc[m] = o_c ? page(o_c) : 0;
        }
      }
      const flatTex = {}; T.flats.forEach(f => { flatTex[f.name] = unpix(f.tex, TRANSP); });
      const common = tex => {
        const cnt = new Array(256).fill(0);
        for (const r of tex) for (const v of r) cnt[v]++;
        let best = -1, bv = 0;
        for (let v = 0; v < 256; v++) if (cnt[v] > best) { best = cnt[v]; bv = v; }
        return bv;
      };
      const mapcol = new Array(32).fill(1);
      for (let m = 0; m < 16; m++) {
        const fi = m & 3;
        mapcol[m] = fi < floors.length ? common(flatTex[floors[fi]]) : 1;
        if (mapcol[m] === 0 || mapcol[m] === 1) mapcol[m] = 2;
      }
      mapcol[DOOR_B] = 5; mapcol[LOCKED_B] = 15; mapcol[STAIRS_B] = 12;
      const wtex = walls.map(w => unpix(w.tex, TRANSP));
      const wall_a = [...wtex]; while (wall_a.length < 4) wall_a.push(wtex[0]);
      const door = unpix(T.door, TRANSP);
      const wall_b = [door, unpix(T.locked, TRANSP), unpix(T.stairs, TRANSP), T.extra ? unpix(T.extra.tex, TRANSP) : door];
      const wallset = new Set([...walls.map(w => w.ch), "D", "L", "S", "X", ...(T.extra ? [T.extra.ch] : [])]);
      THEME[tn] = { legend, kinds: [...xw, ...xf, ...new Array(32).fill(0), ...xc], open: legend[T.open_as], mapcol,
        wall_a, wall_b, flats: flats.map(n => flatTex[n]), sky: unpix(T.sky, TRANSP), walls: wallset };
    }

    // ---------------------------------------------------------------- levels
    const LEVELS = P.levels;
    const LEVEL_IDS = ids(LEVELS);
    need(LEVELS.length >= 1 && LEVELS.length <= LIM.levels, `1 to ${LIM.levels} levels`, { tab: "levels" });
    need(new Set(LEVEL_IDS).size === LEVEL_IDS.length, "level ids must be unique", { tab: "levels" });
    const SONG_NAMES = ids(P.songs);
    need(SONG_NAMES.length >= 1 && SONG_NAMES.length <= LIM.songs && new Set(SONG_NAMES).size === SONG_NAMES.length, `1 to ${LIM.songs} songs with unique names`, { tab: "music" });
    for (const r of LAY.song_roles) need(SONG_NAMES.includes(P.music[r]), `pick a song for ${r}`, { tab: "music" });
    const OPS = LAY.ops;
    const MESSAGES = [];
    const msgId = (text, where, w) => {
      checkText(text, where, w);
      if (!MESSAGES.includes(text)) MESSAGES.push(text);
      return MESSAGES.indexOf(text);
    };
    const FLAG_IDS = new Map(), FLAGS_SET = new Set(), FLAGS_TESTED = new Map();
    const flagId = (name, ew, w) => {
      if (!need(typeof name === "string" && /^[A-Z][A-Z0-9_]*$/.test(name), `${ew}: flag names are UPPERCASE words, not '${name}'`, w)) return 0;
      if (!FLAG_IDS.has(name)) FLAG_IDS.set(name, FLAG_IDS.size);
      need(FLAG_IDS.size <= LAY.max_flags, `at most ${LAY.max_flags} quest flags`, w);
      return FLAG_IDS.get(name) & 31;
    };
    /* actions -> bytecode.  IF and ASK hold action lists; their jumps are
       absolute offsets into ev_script, so `base` is where this code starts. */
    function compileActs(acts, ctx, base, top) {
      const { ew, w, m, isOpen } = ctx, code = [];
      const here = () => base + code.length, addr = v => [v & 255, (v >> 8) & 255];
      const branch = (head, yes, no) => {
        code.push(...head, 0, 0);
        const patch = code.length - 2;
        code.push(...compileActs(yes || [], ctx, here(), false));
        if (no && no.length) {
          code.push(OPS.JMP, 0, 0);
          const patch2 = code.length - 2;
          code.splice(patch, 2, ...addr(here()));
          code.push(...compileActs(no, ctx, here(), false));
          code.splice(patch2, 2, ...addr(here()));
        } else code.splice(patch, 2, ...addr(here()));
      };
      if (!Array.isArray(acts)) { err(`${ew}: actions must be a list`, w); return top ? [0] : []; }
      for (const a of acts) {
        const op = a && a[0];
        if (op === "IF") {
          let cond = a[1], yes = a[2] || [], no = a[3] || [];
          while (Array.isArray(cond) && cond[0] === "NOT") { cond = cond[1]; const t = yes; yes = no; no = t; }
          let head;
          if (!Array.isArray(cond)) { err(`${ew}: IF needs a condition`, w); continue; }
          if (cond[0] === "FLAG") { const f = flagId(cond[1], ew, w); if (!FLAGS_TESTED.has(cond[1])) FLAGS_TESTED.set(cond[1], w); head = [OPS.IFFLAG, f]; }
          else if (cond[0] === "ITEM" || cond[0] === "KEYS") {
            if (cond[0] === "ITEM") need(CONS.includes(cond[1]), `${ew}: IF on unknown item '${cond[1]}'`, w);
            const n = cond[cond.length - 1];
            need(Number.isInteger(n) && n >= 0 && n <= 255, `${ew}: IF ${cond[0]}: count 0-255`, w);
            head = [OPS.IFITEM, cond[0] === "KEYS" ? 0xFE : Math.max(0, CONS.indexOf(cond[1])), n & 255];
          } else if (cond[0] === "GOLD") { need(cond[1] >= 0 && cond[1] < 65536, `${ew}: IF GOLD: 0-65535`, w); head = [OPS.IFGOLD, ...addr(cond[1] | 0)]; }
          else { err(`${ew}: unknown condition '${cond[0]}' (FLAG, ITEM, KEYS, GOLD, NOT)`, w); continue; }
          branch(head, yes, no);
          continue;
        }
        if (op === "ASK") { branch([OPS.ASK, msgId(a[1], ew, w)], a[2] || [], a[3] || []); continue; }
        if (!need(op in OPS && !["END", "JMP", "IFFLAG", "IFITEM", "IFGOLD"].includes(op), `${ew}: unknown action ${op}`, w)) continue;
        code.push(OPS[op]);
        if (op === "MSG" || op === "SAY") code.push(msgId(a[1], ew, w));
        else if (op === "ITEM" || op === "TAKEITEM") { need(CONS.includes(a[1]), `${ew}: unknown item ${a[1]}`, w); need(a[2] >= 1 && a[2] <= 99, `${ew}: item count 1-99`, w); code.push(Math.max(0, CONS.indexOf(a[1])), a[2] & 255); }
        else if (op === "KEYS") { need(a[1] >= 1 && a[1] <= 99, `${ew}: keys 1-99`, w); code.push(a[1] & 255); }
        else if (op === "GOLD" || op === "PAY") { need(a[1] > 0 && a[1] < 65536, `${ew}: gold 1-65535`, w); code.push(a[1] & 255, (a[1] >> 8) & 255); }
        else if (op === "SET" || op === "CLEAR") { code.push(flagId(a[1], ew, w)); FLAGS_SET.add(a[1]); }
        else if (op === "TELE") {
          need(isOpen(a[1], a[2]), `${ew}: teleport target ${a[1]},${a[2]} is a wall`, w);
          code.push(a[1], a[2], a[3] & 3); ARRIVALS[ctx.li].push([a[1], a[2]]);
        } else if (op === "STAIRS") {
          const tl = LEVEL_IDS.indexOf(a[1]);
          if (need(tl >= 0, `${ew}: stairs to unknown level ${a[1]}`, w)) {
            const TL = LEVELS[tl], TT = THEME[TL.theme];
            if (TT && TL.map[a[3]] && TL.map[a[3]][a[2]] !== undefined) {
              const ch = TL.map[a[3]][a[2]];
              need(!(TT.walls.has(ch) && !"DLX".includes(ch)), `${ew}: stairs arrive in a wall (${a[1]} ${a[2]},${a[3]})`, w);
            } else err(`${ew}: stairs arrive off the map`, w);
          }
          code.push(Math.max(0, tl), a[2] & 255, a[3] & 255, a[4] & 3);
        } else if (op === "TAKE") need(ctx.objs.some(o => o[1] === ctx.x && o[2] === ctx.y), `${ew}: TAKE but no object here`, w);
        else if (op === "OPEN") {
          need(!isOpen(a[1], a[2]) && m[a[2]] && m[a[2]][a[1]] !== "S", `${ew}: OPEN target ${a[1]},${a[2]} must be a wall`, w);
          code.push(a[1], a[2]); ctx.opened.add(a[1] + "," + a[2]);
        } else if (op === "SOUND") { need(a[1] in SOUNDS, `${ew}: unknown sound ${a[1]}`, w); code.push(SOUNDS[a[1]] || 0); }
      }
      if (top) code.push(OPS.END);
      return code;
    }
    const START_L = LEVEL_IDS.indexOf(P.start[0]);
    need(START_L >= 0, "start: pick a level", { tab: "game" });
    const START = [Math.max(0, START_L), P.start[1], P.start[2], P.start[3] & 3];
    const EV_ROWS = [], EV_SCRIPT = [], EV_START = [0], LEVEL_BYTES = [], ARRIVALS = LEVELS.map(() => []), OBJ_TALK = [];
    const DECOR_ROWS = [];
    if (START_L >= 0) ARRIVALS[START_L].push([P.start[1], P.start[2]]);
    LEVELS.forEach(L => {
      for (const e of L.events) for (const a of e.do) if (a[0] === "STAIRS") {
        const ti = LEVEL_IDS.indexOf(a[1]);
        if (need(ti >= 0, `${L.id}: stairs to unknown level ${a[1]}`, { tab: "levels", level: L.id, at: e.at })) ARRIVALS[ti].push([a[2], a[3]]);
      }
    });
    LEVELS.forEach((L, li) => {
      const where = `level ${L.id}`, W = at => ({ tab: "levels", level: L.id, at });
      const TH = THEME[L.theme];
      if (!TH) { if (!THEME_NAMES.includes(L.theme)) err(`${where}: unknown texture set ${L.theme}`, W()); LEVEL_BYTES.push(new Array(256).fill(16)); EV_START.push(EV_ROWS.length); DECOR_ROWS.push([]); for (const _ of (L.objects || [])) OBJ_TALK.push(0xFFFF); return; }
      need(SONG_NAMES.includes(L.music), `${where}: unknown song ${L.music}`, W());
      need(L.name.length >= 1 && L.name.length <= 12 && fontOnly(L.name), `${where}: name 1-12 font characters`, W());
      const m = L.map;
      if (!need(m.length === 16 && m.every(r => r.length === 16), `${where}: map must be 16x16`, W())) { LEVEL_BYTES.push(new Array(256).fill(16)); EV_START.push(EV_ROWS.length); DECOR_ROWS.push([]); for (const _ of (L.objects || [])) OBJ_TALK.push(0xFFFF); return; }
      let mapOk = true;
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++)
        if (!(m[y][x] in TH.legend)) { mapOk = false; err(`${where}: map char '${m[y][x]}' at ${x},${y} is not in texture set ${L.theme}`, W([x, y])); }
      for (let i = 0; i < 16; i++) for (const [x, y] of [[i, 0], [i, 15], [0, i], [15, i]]) {
        const ch = m[y][x];
        if (!(TH.walls.has(ch) && !"DLX".includes(ch))) { err(`${where}: the border must be solid wall (${x},${y})`, W([x, y])); mapOk = false; }
      }
      const isOpen = (x, y) => x >= 0 && y >= 0 && x < 16 && y < 16 && !TH.walls.has(m[y][x]);
      LEVEL_BYTES.push(mapOk ? Array.from({ length: 256 }, (_, i) => TH.legend[m[i >> 4][i & 15]]) : new Array(256).fill(16));
      const objs = L.objects || [];
      need(objs.length <= LAY.max_vis, `${where}: at most ${LAY.max_vis} objects`, W());
      for (const [k, x, y, n] of objs) {
        need(k in OBJKIND, `${where}: unknown object kind ${k}`, W([x, y]));
        need(isOpen(x, y), `${where}: object ${k} at ${x},${y} is inside a wall`, W([x, y]));
        if (kindDef[k] && kindDef[k].t === "mon") need(n >= 1 && n <= 3, `${where}: ${k} at ${x},${y}: group size 1-3`, W([x, y]));
        else if (!Number.isInteger(n) || n < 0 || n > 255) err(`${where}: ${k} at ${x},${y}: count 0-255`, W([x, y]));
        else if (kindDef[k] && kindDef[k].t === "decor") err(`${where}: ${k} is a decoration: place it as decor`, W([x, y]));
        need(objs.filter(o => o[1] === x && o[2] === y).length === 1, `${where}: two objects at ${x},${y}`, W([x, y]));
      }
      const decor = L.decor || [];
      const solid = new Set();
      for (const [k, x, y] of decor) {
        const dk = DECOR.find(d => d.id === k);
        if (!need(!!dk, `${where}: unknown decoration ${k}`, W([x, y]))) continue;
        need(isOpen(x, y), `${where}: decoration ${k} at ${x},${y} is inside a wall`, W([x, y]));
        need(!objs.some(o => o[1] === x && o[2] === y), `${where}: decoration ${k} at ${x},${y} shares a cell with an object`, W([x, y]));
        need(decor.filter(d => d[1] === x && d[2] === y).length === 1, `${where}: two decorations at ${x},${y}`, W([x, y]));
        if (dk.blocks) {
          solid.add(x + "," + y);
          need(!L.events.some(e => e.at[0] === x && e.at[1] === y), `${where}: event at ${x},${y} under a solid ${k}`, W([x, y]));
        }
      }
      for (const [k, ox, oy] of objs) {        // merchants and people stand in the way too
        const kd = kindDef[k];
        if (kd && (kd.t === "npc" || (kd.t === "prop" && kd.d.blocks))) solid.add(ox + "," + oy);
      }
      const opened = new Set();
      for (const e of L.events) {
        const [x, y] = e.at, ew = `${where} event at ${x},${y}`, w = W([x, y]);
        need(x > 0 && x < 15 && y >= 0 && y < 16, `${ew}: off the map`, w);
        need(L.events.filter(e2 => e2.at[0] === x && e2.at[1] === y).length === 1, `${ew}: two events on one cell`, w);
        need(e.do.length >= 1, `${ew}: no actions`, w);
        const code = compileActs(e.do, { ew, w, li, m, isOpen, objs, opened, x, y }, EV_SCRIPT.length, true);
        if (m[y] && m[y][x] === "S") need(e.do.some(a => a[0] === "STAIRS"), `${ew}: an event on stairs must use STAIRS`, w);
        EV_ROWS.push([x, y, e.once ? 1 : 0, EV_SCRIPT.length]);
        EV_SCRIPT.push(...code);
      }
      EV_START.push(EV_ROWS.length);
      for (const [k, ox, oy] of objs) {          // what each person says, compiled for where they stand
        const kd = kindDef[k];
        if (kd && kd.t === "npc") {
          OBJ_TALK.push(EV_SCRIPT.length);
          EV_SCRIPT.push(...compileActs(kd.d.talk, { ew: `${where} ${k} at ${ox},${oy}`, w: { tab: "npcs", id: k, level: L.id, at: [ox, oy] }, li, m, isOpen, objs, opened, x: ox, y: oy }, EV_SCRIPT.length, true));
        } else OBJ_TALK.push(0xFFFF);
      }
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++)
        if (m[y][x] === "S") need(L.events.some(e => e.at[0] === x && e.at[1] === y), `${where}: stairs at ${x},${y} lead nowhere`, W([x, y]));
      const passable = (x, y) => x >= 0 && y >= 0 && x < 16 && y < 16 && (isOpen(x, y) || "DLX".includes(m[y][x]) || opened.has(x + "," + y)) && !solid.has(x + "," + y);
      const starts = ARRIVALS[li];
      if (need(starts.length > 0, `${where}: nothing leads here (add stairs from another level)`, W())) {
        for (const a of starts) need(!solid.has(a[0] + "," + a[1]), `${where}: you arrive at ${a} inside a solid decoration`, W(a));
        const seen = new Set(starts.map(a => a[0] + "," + a[1])), st = starts.map(a => [a[0], a[1]]);
        while (st.length) {
          const [x, y] = st.pop();
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = x + dx, ny = y + dy, k = nx + "," + ny;
            if (passable(nx, ny) && !seen.has(k)) { seen.add(k); st.push([nx, ny]); }
          }
        }
        const lost = [];
        for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (passable(x, y) && !seen.has(x + "," + y)) lost.push([x, y]);
        if (lost.length) err(`${where}: unreachable cells ${lost.slice(0, 8).map(c => c.join(",")).join(" ")}${lost.length > 8 ? " ..." : ""}` + (solid.size ? " (solid scenery, NPCs and blocking props count as walls)" : ""), W(lost[0]));
      }
      DECOR_ROWS.push(decor.filter(d => d[0] in OBJKIND).map(([k, x, y]) => [OBJKIND[k], y * 16 + x]));
      if (L.shop) {
        const sh = L.shop;
        need(sh.weapons < P.weapons.length && sh.armors < P.armors.length && sh.weapons >= 0 && sh.armors >= 0, `${where}: shop stock past the item lists`, W());
        need(sh.goods.every(g => CONS.includes(g)), `${where}: shop sells an unknown item`, W());
        need(sh.inn >= 0 && sh.inn <= 255, `${where}: inn price 0-255`, W());
      }
      if (objs.some(([k]) => kindDef[k] && kindDef[k].t === "prop" && kindDef[k].d.shop)) need(!!L.shop, `${where}: a merchant but no shop`, W());
    });
    for (const [f, w] of FLAGS_TESTED) if (!FLAGS_SET.has(f)) err(`quest flag ${f} is tested but nothing ever SETs it`, w);
    for (const n of NPCS) {
      need(typeof n.name === "string" && n.name.length >= 1 && n.name.length <= 14 && fontOnly(n.name), `NPC ${n.id}: name 1-14 font characters`, { tab: "npcs", id: n.id });
      need(Array.isArray(n.talk) && n.talk.length > 0, `NPC ${n.id}: needs a talk script`, { tab: "npcs", id: n.id });
    }
    const NEV = EV_ROWS.length;
    need(NEV <= LIM.events, `at most ${LIM.events} events in the whole game (${NEV})`, { tab: "levels" });
    const NOBJ = LEVELS.reduce((s, L) => s + (L.objects || []).length, 0);
    need(NOBJ <= LIM.objects, `at most ${LIM.objects} objects in the whole game (${NOBJ}) - decorations don't count`, { tab: "levels" });

    for (const md of MON) {
      const w = `monster ${md.id}`, where = { tab: "monsters", id: md.id };
      need(md.name.length >= 1 && md.name.length <= 14, `${w}: name 1-14 characters (battle panel)`, where);
      for (const t of [`${md.group} 3 ${md.plural}!`, `A ${md.name} APPEARS!`, `THE ${md.name} HITS YOU|FOR 99 DAMAGE`,
        `YOU HIT THE ${md.name} FOR 999!`, `FIRE BURNS THE ${md.name} FOR 999!`, `THE ${md.name} MISSES`, `THE ${md.name}${md.death}`, md.attack]) checkText(t, w, where);
      if (md.spell) {
        const sp = md.spell;
        need(sp.armor in LAY.armor_div && sp.every >= 1 && sp.rnd >= 1 && sp.every <= 255 && sp.dmg >= 0 && sp.dmg <= 255 && sp.rnd <= 255, `${w}: special attack (every >= 1, random >= 1)`, where);
        checkText(`THE ${md.name} ${sp.text} 99 DAMAGE!`, w, where);
      }
      need(md.run >= 0 && md.run <= 100, `${w}: flee chance is a percentage`, where);
      for (const st of ["hp", "atk", "df", "xp", "gold"]) need(md[st] >= (st === "hp" ? 1 : 0) && md[st] <= 255, `${w}: ${st} must be ${st === "hp" ? 1 : 0}-255`, where);
    }
    for (const p of [...PROPS, ...DECOR]) if (p.bump) msgId(p.bump, `prop / decoration ${p.id}`, { tab: PROPS.includes(p) ? "props" : "decor", id: p.id });
    const NDECOR = DECOR_ROWS.reduce((s, r) => s + r.length, 0);
    need(NDECOR <= 255, "at most 255 decorations", { tab: "levels" });
    need(KINDS.length <= LIM.kinds, `at most ${LIM.kinds} kinds (monsters + props + decorations)`, { tab: "monsters" });
    need(NMON <= LIM.monsters, `at most ${LIM.monsters} monsters`, { tab: "monsters" });
    need(SPRITES.length <= 255, "at most 255 sprite frames (3 per monster, 1 per prop/decoration)", { tab: "monsters" });

    // fields vs content
    const PL = P.player;
    const MENUS = [["MAP", "ITEM", "STATUS", "SAVE"], ["WEAPON", "ARMOR", "ITEMS", "INN"], ["BUY", "NO"],
      ["FIGHT", "MAGIC", "ITEM", "RUN"], [`HEAL ${PL.heal.mp}MP`, `FIRE ${PL.fire.mp}MP`, "BACK"],
      [...CONS, "BACK"], ["CONTINUE", "NEW GAME"], ...LEVELS.filter(L => L.shop).map(L => [...L.shop.goods, "BACK"])];
    const FIELD_MIN = Object.assign({}, LAY.field_min_static, {
      i: 6 * CONS.length - 1, n: Math.max(...LEVELS.map(L => L.name.length)),
      e: Math.max(...MON.map(m => m.name.length), 0) + 3, r: Math.max(...P.weapons.map(w => w.name.length)),
      o: Math.max(...P.armors.map(w => w.name.length)), u: Math.max(...MENUS.map(m => m.reduce((s, i) => s + 2 + String(i).length, 0)))
    });
    const FIELD_EXACT = new Set("hplkgxqadfti");
    for (const nm of SCREEN_NAMES) for (const [f, v] of Object.entries(LAY.screen_fields[nm])) {
      const w = v[2];
      if (FIELD_EXACT.has(f) ? w !== FIELD_MIN[f] : w < FIELD_MIN[f]) {
        const what = { n: "a level name", e: "a monster name", r: "a weapon name", o: "an armour name", u: "a menu (item / shop names)", i: "the number of consumables" }[f] || "content";
        err(`${what} is too long for the screen: field '${f}' on [${nm}] holds ${w}, it needs ${FIELD_MIN[f]}`, { tab: { n: "levels", e: "monsters", r: "items", o: "items", u: "items", i: "items" }[f] || "game" });
      }
    }
    checkText(P.text.intro, "intro text", { tab: "game" });
    const MAP_HELP = `MAP  L/R STEP MODE|UP DRINK ${CONS[0]}  2 EXIT`;
    checkText(MAP_HELP, "automap help (first consumable's name)", { tab: "items" });
    need(P.text.ending.length === 3, "3 ending texts", { tab: "game" });
    P.text.ending.forEach((t, i) => checkText(t, `ending text ${i + 1}`, { tab: "game" }));
    // ---------------------------------------------------------------- look
    const HX = "0123456789abcdef";
    const PALS = (P.palettes && P.palettes.length) ? P.palettes : [{ id: "DEFAULT", colors: LAY.pal }];
    const PAL_IDS = ids(PALS);
    need(PALS.length >= 1 && PALS.length <= LAY.max_palettes && new Set(PAL_IDS).size === PAL_IDS.length, `1 to ${LAY.max_palettes} palettes with unique names`, { tab: "palettes" });
    for (const p of PALS) need(Array.isArray(p.colors) && p.colors.length === 16 && p.colors.every(c => c.length === 3 && c.every(v => Number.isInteger(v) && v >= 0 && v <= 3)),
      `palette ${p.id}: 16 colours`, { tab: "palettes", id: p.id });
    const SHADE0 = P.shade || LAY.dark, PAL_SHADE = {};        // a palette without its own shading uses the old project-wide one
    for (const p of PALS) {
      const sh = p.shade || SHADE0;
      need(sh.length === 16 && sh.every(v => Number.isInteger(v) && v >= 0 && v <= 15), `palette ${p.id}: shading is 16 palette slots`, { tab: "palettes", id: p.id });
      PAL_SHADE[p.id] = sh;
    }
    for (const L of LEVELS) need(PAL_IDS.includes(L.palette || PAL_IDS[0]), `level ${L.id}: unknown palette ${L.palette}`, { tab: "levels", level: L.id });
    const FD = P.font || {};
    const GLYPHS = FD.glyphs || LAY.glyphs;
    if (FD.glyphs) {
      const want = Object.keys(LAY.glyphs).sort().join(""), got = Object.keys(FD.glyphs).sort().join("");
      need(want === got, "font: one glyph for each character", { tab: "font" });
      for (const [ch, rows] of Object.entries(FD.glyphs))
        need(rows.length === 7 && rows.every(r => r.length === 7 && /^[01]+$/.test(r)), `font glyph '${ch}': 7 rows of 7 bits`, { tab: "font", id: ch });
    }
    const FONT_FG = FD.fg === undefined ? 15 : FD.fg, FONT_SH = FD.shadow === undefined ? 0 : FD.shadow;
    need(FONT_FG >= 0 && FONT_FG <= 15 && (FONT_SH === null || (FONT_SH >= 0 && FONT_SH <= 15)), "font colours are palette slots 0-15", { tab: "font" });
    const tileOk = (rows, what) => need(Array.isArray(rows) && rows.length === 8 && rows.every(r => r.length === 8 && /^[0-9a-f]+$/.test(r)), `${what}: 8 rows of 8 palette digits`, { tab: "font" });
    const HD = P.hud || {};
    const HUD_BG = HD.bg && tileOk(HD.bg, "HUD background tile") ? unpix(HD.bg, TRANSP) : Array.from({ length: 8 }, () => new Array(8).fill(CO.NAVY));
    let FRAME = LAY.frame_default.map(t => unpix(t, TRANSP));
    if (HD.frame && need(HD.frame.length === 8, "HUD frame: 8 tiles", { tab: "font" }) && HD.frame.every(t => tileOk(t, "HUD frame tile"))) FRAME = HD.frame.map(t => unpix(t, TRANSP));
    const TI = P.title || { mode: "text" };
    need(["text", "image", "picture"].includes(TI.mode), "title: text, image or picture", { tab: "game" });
    need(PAL_IDS.includes(TI.palette || PAL_IDS[0]), "title: unknown palette", { tab: "game" });
    if (TI.mode === "image") need(Array.isArray(TI.image) && TI.image.length === 48 && TI.image.every(r => r.length === 64 && /^[0-9a-f.]+$/.test(r)), "title image: 64x48 pixels", { tab: "game" });
    if (TI.mode === "picture") need(TI.picture && Array.isArray(TI.picture.rows) && TI.picture.rows.length === 192 && TI.picture.rows.every(r => r.length === 256 && /^[0-9a-f]+$/.test(r))
      && Array.isArray(TI.picture.colors) && TI.picture.colors.length === 16, "title picture: 256x192 pixels and 16 colours", { tab: "game" });
    const logo = P.text.logo || ["SMS", "DUNGEON"];
    need(logo.length >= 1 && logo.length <= 2 && logo.every(t => t.length >= 1 && t.length <= 10 && Array.from(t).every(c => c === " " || c in GLYPHS)),
      "title logo: 1 or 2 lines of at most 10 letters/digits", { tab: "game" });
    for (const k of ["hp", "mp", "atk", "df"]) need(PL[k] >= 1 && PL[k] <= 99, `player ${k}: 1-99`, { tab: "game" });
    need(PL.keys >= 0 && PL.keys <= 9, "player keys 0-9", { tab: "game" });
    need(PL.next_xp.length >= 1 && PL.next_xp.length <= LIM.xp, `1 to ${LIM.xp} level-up steps`, { tab: "game" });
    need(PL.next_xp.every((v, i) => v >= 1 && v <= 9999 && (i === 0 || v > PL.next_xp[i - 1])), "XP steps must rise, 1-9999", { tab: "game" });
    for (const k of ["mp", "base", "per_level"]) need(PL.heal[k] >= 0 && PL.heal[k] <= 99 && PL.fire[k] >= 0 && PL.fire[k] <= 99, "spells: 0-99", { tab: "game" });
    if (START_L >= 0) {
      const L = LEVELS[START_L], TH = THEME[L.theme];
      if (TH && L.map[P.start[2]]) need(!TH.walls.has(L.map[P.start[2]][P.start[1]]), "start: you begin inside a wall", { tab: "game" });
    }
    if (errors.length) return { errors };

    // ---------------------------------------------------------------- banks
    const B = LAY.banks;
    const CONTENTBANK = B.content, DATABANK = B.data, MUSICBANK = B.music, SPRBANK = B.sprite;
    const NSPRBANK = Math.ceil(SPRITES.length / 8);
    // one floor bank per texture set; wall + door banks per (texture set, palette) a level uses,
    // because walls are pre-shaded with that palette's shading map
    const THEMEBANK0 = SPRBANK + NSPRBANK, FLOORBANK = {};
    THEME_NAMES.forEach((tn, i) => { FLOORBANK[tn] = THEMEBANK0 + i; });
    const COMBOS = [], combo = L => L.theme + "\u0000" + (L.palette || PAL_IDS[0]);
    for (const L of LEVELS) if (!COMBOS.includes(combo(L))) COMBOS.push(combo(L));
    const WALLBANK0 = THEMEBANK0 + THEME_NAMES.length;
    const LEVEL_BANKS = LEVELS.map(L => { const w = WALLBANK0 + 2 * COMBOS.indexOf(combo(L)); return [FLOORBANK[L.theme], w, w + 1]; });
    const NBANKS = WALLBANK0 + 2 * COMBOS.length;
    if (!need(NBANKS <= 256, "ROM too big (more than 4 MiB)", { tab: "themes" })) return { errors };
    const banks = {};

    // content bank
    const CF = LAY.content.fields, CT_VAR = LAY.content.var;
    const cb = new Uint8Array(BANK);
    const put = (name, vals, i0) => {
      const [off, sz, cnt] = CF[name];
      i0 = i0 || 0;
      if (i0 + vals.length > cnt) throw new Error(`${name}: ${vals.length} > ${cnt}`);
      vals.forEach((v, i) => { let o = off + (i0 + i) * sz; v = Math.trunc(v); for (let k = 0; k < sz; k++) { cb[o++] = v & 255; v = Math.floor(v / 256); } });
    };
    const put1 = (n, v) => put(n, [v]);
    const varr = [];
    const opsAll = [], starts = [];
    for (const nm of SCREEN_NAMES) { starts.push(opsAll.length); opsAll.push(...screenOps(SCR, FRAMES, nm)); }
    const scrAt = CT_VAR; varr.push(...opsAll);
    const evAt = CT_VAR + varr.length; varr.push(...EV_SCRIPT);
    const poolBase = CT_VAR + varr.length, pool = [], poolAt = new Map();
    const S = s => {
      if (!poolAt.has(s)) { poolAt.set(s, 0x8000 + poolBase + pool.length); for (const c of s) pool.push(c.charCodeAt(0)); pool.push(0); }
      return poolAt.get(s);
    };
    const scal = { magic0: 68, magic1: 67, version: 1, nlevels: LEVELS.length, nkinds: KINDS.length, nmon: NMON, ncons: CONS.length,
      nweapons: P.weapons.length, narmors: P.armors.length, start_l: START[0], start_x: START[1], start_y: START[2], start_f: START[3],
      pl_hp: PL.hp, pl_mp: PL.mp, pl_atk: PL.atk, pl_def: PL.df, pl_keys: PL.keys, lv_hp: PL.per_level.hp, lv_mp: PL.per_level.mp,
      lv_atk: PL.per_level.atk, lv_def: PL.per_level.df, max_level: PL.next_xp.length + 1, heal_mp: PL.heal.mp, heal_base: PL.heal.base,
      heal_lv: PL.heal.per_level, fire_mp: PL.fire.mp, fire_base: PL.fire.base, fire_lv: PL.fire.per_level,
      loot_item: CONS.indexOf(P.loot.item), loot_one_in: P.loot.one_in, nsfx: P.sounds.length, nsongs: P.songs.length };
    for (const [k, v] of Object.entries(scal)) put1(k, v);
    for (const r of LAY.song_roles) put1("mus_" + r.toLowerCase(), SONG_NAMES.indexOf(P.music[r]));
    put1("title_mode", TI.mode === "picture" ? 1 : 0);
    put1("title_pal", PAL_IDS.indexOf(TI.palette || PAL_IDS[0]));
    PALS.forEach((p, i) => cb.set(palBytes(p.colors), CF.pal_tab[0] + i * 16));
    put("level_pal", LEVELS.map(L => PAL_IDS.indexOf(L.palette || PAL_IDS[0])));
    put1("scr_ops", 0x8000 + scrAt); put1("ev_script", 0x8000 + evAt); put("scr_op_start", starts);
    put1("text_intro", S(P.text.intro)); put1("text_map", S(MAP_HELP));
    for (let i = 0; i < 3; i++) put1("text_ending" + i, S(P.text.ending[i]));
    put1("heal_label", S(`HEAL ${PL.heal.mp}MP`)); put1("fire_label", S(`FIRE ${PL.fire.mp}MP`));
    const AD = LAY.armor_div, KF = LAY.kf;
    MON.forEach((md, i) => {
      const sp = md.spell || { every: 0, dmg: 0, rnd: 0, armor: "full", text: "" };
      const fl = KF.monster | KF.blocks | (md.boss ? KF.boss : 0) | (md.fire_weak ? KF.fire_weak : 0);
      const ptrs = [md.name, md.plural, md.group, md.attack, md.death, sp.text].map(S);
      const rest = [md.hp, md.atk, md.df, md.xp, md.gold, KIND_FRAME[md.id], KIND_CLS[md.id], fl, md.run, sp.every, sp.dmg, sp.rnd, AD[sp.armor]];
      let o = CF.mon_tab[0] + i * LAY.content.mondef;
      for (const p of ptrs) { cb[o++] = p & 255; cb[o++] = p >> 8; }
      for (const v of rest) cb[o++] = v & 255;
    });
    const fl = [0], cl = [0], fr = [0], bu = [0xFF];
    for (const k of KINDS) {
      const { t, d } = kindDef[k];
      if (t === "mon") { fl.push(KF.monster | KF.blocks | (d.boss ? KF.boss : 0)); bu.push(0xFF); }
      else if (t === "npc") { fl.push(KF.blocks | KF.talk); bu.push(0xFF); }
      else { fl.push((d.blocks ? KF.blocks : 0) | (d.shop ? KF.shop : 0)); bu.push(d.bump ? MESSAGES.indexOf(d.bump) : 0xFF); }
      cl.push(KIND_CLS[k]); fr.push(KIND_FRAME[k]);
    }
    put("kind_flags", fl); put("kind_cls", cl); put("kind_frame", fr); put("kind_bump", bu);
    put("ev_start", EV_START);
    put("ev_x", EV_ROWS.map(r => r[0])); put("ev_y", EV_ROWS.map(r => r[1])); put("ev_once", EV_ROWS.map(r => r[2])); put("ev_code", EV_ROWS.map(r => r[3]));
    const os_ = [0], oi = [];
    for (const L of LEVELS) { for (const [k, x, y, n] of (L.objects || [])) oi.push(OBJKIND[k] + x * 256 + y * 65536 + n * 16777216); os_.push(oi.length); }
    put("obj_start", os_); put("obj_init", oi); put("obj_talk", OBJ_TALK);
    const ds = [0]; for (const r of DECOR_ROWS) ds.push(ds[ds.length - 1] + r.length);
    put("dec_start", ds); put("dec_kind", DECOR_ROWS.flat().map(r => r[0])); put("dec_cell", DECOR_ROWS.flat().map(r => r[1]));
    put("level_name", LEVELS.map(L => S(L.name))); put("level_music", LEVELS.map(L => SONG_NAMES.indexOf(L.music)));
    put("level_theme", LEVELS.map(L => THEME_NAMES.indexOf(L.theme))); put("level_open", LEVELS.map(L => THEME[L.theme].open));
    THEME_NAMES.forEach((tn, i) => {
      cb.set(THEME[tn].kinds, CF.theme_kinds[0] + i * 128);
      cb.set(THEME[tn].mapcol, CF.theme_mapcol[0] + i * 32);

    });
    LEVEL_BANKS.forEach((lb, i) => cb.set(lb, CF.level_bank[0] + i * 3));
    put("weapon_name", P.weapons.map(w => S(w.name))); put("armor_name", P.armors.map(w => S(w.name)));
    put("weapon_atk", P.weapons.map(w => w.bonus)); put("armor_def", P.armors.map(w => w.bonus));
    put("weapon_cost", P.weapons.map(w => w.price)); put("armor_cost", P.armors.map(w => w.price));
    const CV = P.consumables;
    put("cons_name", CONS.map(S)); put("cons_hud", CV.map(c => S(c.hud))); put("cons_use", CV.map(c => S(c.use)));
    put("cons_hp", CV.map(c => c.hp)); put("cons_mp", CV.map(c => c.mp)); put("cons_sfx", CV.map(c => SOUNDS[c.sound]));
    put("cons_start", CV.map(c => c.start)); put("cons_cost", CV.map(c => c.price));
    const sh = LEVELS.map(L => L.shop || { weapons: 0, armors: 0, goods: [], inn: 0 });
    put("shop_wmax", sh.map(x => x.weapons)); put("shop_amax", sh.map(x => x.armors));
    put("shop_goods", sh.map(x => x.goods.reduce((s, g) => s | (1 << CONS.indexOf(g)), 0))); put("shop_inn", sh.map(x => x.inn));
    put("next_xp", [...PL.next_xp, 0]);
    if (!need(MESSAGES.length <= LIM.messages, `at most ${LIM.messages} different messages (${MESSAGES.length})`, { tab: "levels" })) return { errors };
    put("msg_tab", MESSAGES.map(S));
    P.sounds.forEach((s, i) => {
      const v = s.value;
      cb.set([s.kind === "noise" ? 1 : 0, v & 255, v >> 8, s.atten, s.len, s.decay, (s.sweep || 0) & 255, 0], CF.sfx_tab[0] + i * 8);
    });
    varr.push(...pool);
    const ctFree = BANK - CT_VAR - varr.length;
    if (!need(ctFree >= 0, `content bank full: texts, scripts and screens use ${varr.length} of ${BANK - CT_VAR} bytes`, { tab: "levels" })) return { errors };
    cb.set(varr, CT_VAR);
    banks[CONTENTBANK] = cb;

    // data bank: logos, maps, minimap tiles
    const D = LAY.data;
    const db = new Uint8Array(BANK);
    LEVEL_BYTES.forEach((lb, i) => db.set(lb, D.maps + i * 256));
    THEME_NAMES.forEach((tn, i) => db.set(minimapTiles(LAY, THEME[tn]), D.mmt + i * 288));
    const HUDT = hudTiles(LAY, HUD_BG, GLYPHS, FONT_FG, FONT_SH, FRAME);
    db.set(HUDT.flatMap(planarTile), D.hud);
    banks[DATABANK] = db;
    const tb = new Uint8Array(BANK), TT = LAY.title;
    tb.set(logoOverlay(LAY, [["THE END", 16]], GLYPHS), TT.end);
    let ART, picTiles = 0;
    if (TI.mode === "text") ART = logoOverlay(LAY, logo.map((t, i) => [t, logo.length === 2 ? [3, 20][i] : 12]), GLYPHS);
    else if (TI.mode === "image") ART = imageRuns(TI.image);
    else {
      const pb = pictureBlob(TI.picture, palBytes);
      picTiles = pb.ntiles;
      if (!need(pb.ntiles <= TT.max_tiles, `the title picture needs ${pb.ntiles} different 8x8 tiles; the limit is ${TT.max_tiles} - simplify it (flat areas and repeats are free)`, { tab: "game" })) return { errors };
      ART = pb.bytes;
    }
    tb.set(ART, TT.art);
    banks[LAY.banks.title] = tb;

    // music bank
    const mus = buildMusic(P.songs, LAY, err);
    if (!mus) return { errors };
    banks[MUSICBANK] = mus.bank;

    // texture sets and sprites
    for (const tn of THEME_NAMES) {
      const T = THEME[tn];
      banks[FLOORBANK[tn]] = floorBank(T, BANK);
    }
    COMBOS.forEach((cmb, i) => {
      const [tn, pid] = cmb.split("\u0000"), T = THEME[tn], sh = PAL_SHADE[pid];
      banks[WALLBANK0 + 2 * i] = wallBank(T.wall_a, sh, BANK);
      banks[WALLBANK0 + 2 * i + 1] = wallBank(T.wall_b, sh, BANK);
    });
    for (let i = 0; i < NSPRBANK; i++) banks[SPRBANK + i] = spriteBank(SPRITES.slice(i * 8, i * 8 + 8), TRANSP, BANK);

    // the ROM: engine template + content banks, padded to a power of two
    let size = 2; while (size < NBANKS) size *= 2;
    const rom = new Uint8Array(size * BANK).fill(0xFF);
    if (template) rom.set(template.subarray(0, B.fixed * BANK), 0);
    for (const [k, v] of Object.entries(banks)) rom.set(v, Number(k) * BANK);
    return {
      errors, rom, banks, project: P, stats: {
        levels: LEVELS.length, themes: THEME_NAMES.length, monsters: NMON, kinds: KINDS.length, events: NEV, objects: NOBJ,
        messages: MESSAGES.length, sprites: SPRITES.length, nbanks: NBANKS, romKiB: size * 16, contentFree: ctFree,
        contentUsed: varr.length, musicBytes: mus.used, decor: NDECOR, flags: FLAG_IDS.size, npcs: NPCS.length, picTiles
      },
      info: { THEME, LEVEL_BANKS, KIND_FRAME, KIND_CLS, OBJKIND, SPRBANK, LEVEL_BYTES, MESSAGES, SPRITES, FLAGS: [...FLAG_IDS.keys()], HUDT, GLYPHS,
        SCREEN_OPS: Object.fromEntries(SCREEN_NAMES.map(nm => [nm, screenOps(SCR, FRAMES, nm)])) }
    };
  }

  // ------------------------------------------------------------------ bank builders
  function logoOverlay(LAY, lines, glyphs) {
    glyphs = glyphs || LAY.glyphs;
    const W = 64, H = 48, CO = LAY.colors;
    const fill = Array.from({ length: H }, () => new Array(W).fill(null));
    for (const [text, top] of lines) {
      const width = text.length * 6 - 1, x0 = Math.floor((W - width) / 2);
      Array.from(text).forEach((ch, ci) => {
        if (ch === " ") return;
        glyphs[ch].forEach((row, gy) => {
          for (let gx = 0; gx < row.length; gx++) {
            if (row[gx] !== "1") continue;
            for (let dy = 0; dy < 2; dy++) {
              const y = top + gy * 2 + dy, x = x0 + ci * 6 + gx, t = (gy * 2 + dy) / 13.0;
              if (y >= 0 && y < H && x >= 0 && x < W) fill[y][x] = t < 0.3 ? CO.CREAM : t < 0.65 ? CO.TAN : CO.BROWN;
            }
          }
        });
      });
    }
    const out = Array.from({ length: H }, () => new Array(W).fill(null));
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (fill[y][x] !== null)
      for (const d of [1, 2]) if (x + d < W && y + d < H) out[y + d][x + d] = CO.DRED;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (fill[y][x] !== null)
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++)
        if (x + dx >= 0 && x + dx < W && y + dy >= 0 && y + dy < H && fill[y + dy][x + dx] === null) out[y + dy][x + dx] = CO.BLACK;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (fill[y][x] !== null) out[y][x] = fill[y][x];
    const runs = [];
    for (let y = 0; y < H; y++) {
      let x = 0;
      while (x < W) {
        const c = out[y][x];
        if (c === null) { x++; continue; }
        let n = 1; while (x + n < W && out[y][x + n] === c) n++;
        runs.push(x, y, n, c); x += n;
      }
    }
    runs.push(0xFF);
    return runs;
  }

  function palBytes(colors) { return colors.map(([r, g, b]) => r | (g << 2) | (b << 4)); }

  /* HUD tiles: background, the font over it, 8 frame pieces, the target arrow */
  function hudTiles(LAY, bg, glyphs, fg, shadow, frame) {
    const out = [bg.map(r => r.slice())];
    for (const ch of LAY.font) {
      const g = bg.map(r => r.slice()), ink = bg.map(r => r.map(() => false));
      if (ch !== " ") glyphs[ch].forEach((row, y) => Array.from(row).forEach((bit, x) => {
        if (bit !== "1" || x + 1 >= 8) return;
        g[y][x + 1] = fg; ink[y][x + 1] = true;
        if (shadow !== null && y + 1 < 8 && x + 2 < 8 && !ink[y + 1][x + 2]) g[y + 1][x + 2] = shadow;
      }));
      out.push(g);
    }
    for (const t of frame) out.push(t.map(r => r.slice()));
    const C = LAY.colors;
    out.push(["01111110", "12222221", "01222210", "00122100", "00011000", "00000000", "00000000", "00000000"].map(r => Array.from(r, c => [0, C.DRED, C.WHITE][+c])));
    return out;
  }

  /* a 64x48 title image ('.' = see-through) -> stamp runs */
  function imageRuns(rows) {
    const out = [];
    rows.forEach((r, y) => {
      let x = 0;
      while (x < 64) {
        if (r[x] === ".") { x++; continue; }
        let n = 1; while (x + n < 64 && r[x + n] === r[x]) n++;
        out.push(x, y, n, "0123456789abcdef".indexOf(r[x])); x += n;
      }
    });
    out.push(0xFF);
    return out;
  }

  /* a 256x192 picture -> [tile count, palette, name table, tiles]; flipped repeats are shared */
  function pictureBlob(pic, palBytes) {
    const px = pic.rows.map(r => Array.from(r, c => "0123456789abcdef".indexOf(c)));
    const tiles = [], seen = new Map(), names = [];
    const key = t => t.map(r => r.join("")).join("/");
    for (let ty = 0; ty < 24; ty++) for (let tx = 0; tx < 32; tx++) {
      const t = []; for (let y = 0; y < 8; y++) t.push(px[ty * 8 + y].slice(tx * 8, tx * 8 + 8));
      const hf = t.map(r => r.slice().reverse()), vf = t.slice().reverse(), hv = hf.slice().reverse();
      let hit = null;
      for (const [fl, v] of [[0, t], [0x200, hf], [0x400, vf], [0x600, hv]]) { const k = key(v); if (seen.has(k)) { hit = seen.get(k) | fl; break; } }
      if (hit === null) { seen.set(key(t), tiles.length); tiles.push(t); hit = tiles.length - 1; }
      names.push(hit);
    }
    const bytes = [tiles.length & 255, tiles.length >> 8, ...palBytes(pic.colors)];
    for (const n of names) bytes.push(n & 255, n >> 8);
    for (const t of tiles) bytes.push(...planarTile(t));
    return { bytes, ntiles: tiles.length, tiles, names };
  }

  function planarTile(px) {
    const out = [];
    for (let y = 0; y < 8; y++) for (let p = 0; p < 4; p++) {
      let v = 0;
      for (let x = 0; x < 8; x++) if ((px[y][x] >> p) & 1) v |= 0x80 >> x;
      out.push(v);
    }
    return out;
  }

  function minimapTiles(LAY, T) {
    const C = LAY.colors;
    const common = (tex, avoid) => {
      const cnt = new Map();
      for (const r of tex) for (const v of r) cnt.set(v, (cnt.get(v) || 0) + 1);
      const order = [...cnt.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(e => e[0]);
      const f = order.find(o => !avoid.includes(o));
      return f === undefined ? order[0] : f;
    };
    const wc = common(T.wall_a[0], [C.NAVY, C.BLACK]);
    let fc = T.mapcol[T.open];
    if (fc === C.NAVY || fc === wc) fc = wc !== C.GRAY ? C.GRAY : C.KHAKI;
    const base = c => { const g = Array.from({ length: 8 }, () => new Array(8).fill(c)); for (let i = 0; i < 8; i++) { g[7][i] = C.BLACK; g[i][7] = C.BLACK; } return g; };
    const wall = base(wc);
    const top = [C.DGRAY, C.NAVY, C.BLACK, C.DRED, C.BROWN, C.DGREEN].includes(wc) ? C.WHITE : wc;
    wall[0] = [top, top, top, top, top, top, top, C.BLACK];
    const floor = base(fc), door = base(fc);
    for (let y = 1; y < 7; y++) {
      for (let x = 2; x < 6; x++) door[y][x] = (2 < x && x < 5) || y > 1 ? C.BROWN : C.TAN;
      door[y][1] = door[y][6] = C.DRED;
    }
    const locked = door.map(r => r.slice());
    locked[3][3] = locked[3][4] = locked[4][3] = C.CREAM;
    const stairs = base(fc);
    for (let k = 0; k < 4; k++) for (let x = 1 + k; x < 7; x++) { stairs[1 + k * 2][x] = C.WHITE; stairs[2 + k * 2 < 7 ? 2 + k * 2 : 6][x] = C.DGRAY; }
    const up = ["...##...", "..#WW#..", ".#WWWW#.", "#WWWWWW#", "##.WW.##", "...WW...", "...##...", "........"];
    const arrows = [];
    for (let f = 0; f < 4; f++) {
      const g = base(fc);
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
        const [sx, sy] = [[x, y], [y, 7 - x], [7 - x, 7 - y], [7 - y, x]][f];
        const ch = up[sy][sx];
        if (ch === "#") g[y][x] = C.DRED; else if (ch === "W") g[y][x] = C.WHITE;
      }
      arrows.push(g);
    }
    return [wall, floor, door, locked, stairs, ...arrows].flatMap(planarTile);
  }

  function worldFromCanon(lu, lv, f) {
    let x = lu, y = -lv;
    for (let i = 0; i < f; i++) { const t = x; x = -y; y = t; }
    return [x, y];
  }

  function floorBank(T, BANK) {
    const b = new Uint8Array(BANK);
    for (let p = 0; p < 4; p++) for (let x = 0; x < 256; x++) {
      const c0 = x >> 4, c1 = x & 15;
      const l = ((c0 >> p) & 1 ? 0xC0 : 0) | ((c1 >> p) & 1 ? 0x30 : 0);
      b[p * 256 + x] = l; b[(4 + p) * 256 + x] = l >> 4;
    }
    for (let par = 0; par < 2; par++) for (let col = 0; col < 64; col++) for (let row = 0; row < 24; row++) {
      const c = T.sky[row][col];
      b[0x800 + par * 1536 + col * 24 + row] = par === 0 ? (c << 4) & 255 : c;
    }
    T.flats.forEach((tex, ti) => {
      for (let f = 0; f < 4; f++) for (let par = 0; par < 2; par++) {
        const pg = 0x14 + (ti * 4 + f) * 2 + par;
        for (let iu = 0; iu < 16; iu++) for (let iv = 0; iv < 16; iv++) {
          const lu = (iu + 0.5) / 16 - 0.5, lv = (iv + 0.5) / 16 - 0.5;
          const [wx, wy] = worldFromCanon(lu, lv, f);
          const tx = Math.min(15, Math.max(0, Math.trunc((wx + 0.5) * 16)));
          const ty = Math.min(15, Math.max(0, Math.trunc((wy + 0.5) * 16)));
          const c = tex[ty][tx];
          b[pg * 256 + iu * 16 + iv] = par === 0 ? (c << 4) & 255 : c;
        }
      }
    });
    return b;
  }

  function wallBank(walls, DARK, BANK) {
    const b = new Uint8Array(BANK);
    walls.forEach((tex, t) => {
      for (let s = 0; s < 2; s++) for (let par = 0; par < 2; par++) {
        const base = ((t * 2 + s) * 2 + par) * 1024;
        for (let c = 0; c < 32; c++) for (let r = 0; r < 32; r++) {
          let col = tex[r][c];
          if (s) col = DARK[col];
          b[base + c * 32 + r] = par === 0 ? (col << 4) & 255 : col;
        }
      }
    });
    return b;
  }

  function spriteBank(frames, TRANSP, BANK) {
    const b = new Uint8Array(BANK).fill(0xFF);
    frames.forEach((spr, fi) => {
      for (let par = 0; par < 2; par++) {
        const base = (fi * 2 + par) * 1024;
        for (let c = 0; c < 32; c++) for (let r = 0; r < 32; r++) {
          const v = spr[r][c];
          b[base + c * 32 + r] = v === TRANSP ? 0xFF : (par === 0 ? (v << 4) & 255 : v);
        }
      }
    });
    return b;
  }

  // ------------------------------------------------------------------ music
  const NOTE_NAMES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  function parseNote(note) {
    if (note.length < 2 || !(note[0] in NOTE_NAMES)) return null;
    let n = NOTE_NAMES[note[0]], i = 1;
    while (i < note.length && (note[i] === "#" || note[i] === "b")) { n += note[i] === "#" ? 1 : -1; i++; }
    const oct = note.slice(i);
    if (!/^-?\d+$/.test(oct)) return null;
    return 12 * (parseInt(oct, 10) + 1) + n;
  }
  function voiceTokens(text) { return text.replace(/\|/g, " ").split(/\s+/).filter(Boolean); }
  function compileVoice(text, loop, where, LOW, err) {
    const out = [];
    for (const tok of voiceTokens(text)) {
      const parts = tok.split(":");
      if (parts.length !== 2) { err(`${where}: bad note '${tok}' (use NOTE:TICKS, e.g. C#4:2 or r:4)`, { tab: "music" }); return null; }
      const [note, ticks] = parts;
      if (!/^\d+$/.test(ticks) || +ticks < 1 || +ticks > 255) { err(`${where}: '${tok}': ticks 1-255`, { tab: "music" }); return null; }
      if (note === "r") out.push(0x40, +ticks);
      else {
        const m = parseNote(note);
        if (m === null) { err(`${where}: bad note '${tok}'`, { tab: "music" }); return null; }
        const idx = m - LOW + 1;
        if (idx < 1 || idx > 63) { err(`${where}: note out of range (A2 to B7): ${tok}`, { tab: "music" }); return null; }
        out.push(idx, +ticks);
      }
    }
    out.push(loop ? 0xFF : 0xFE);
    return out;
  }
  function voiceTicks(text) { return voiceTokens(text).filter(t => t.includes(":")).reduce((s, t) => s + (parseInt(t.split(":")[1], 10) || 0), 0); }
  function buildMusic(songs, LAY, err) {
    const BANK = LAY.bank, M = LAY.music, b = new Uint8Array(BANK);
    for (let i = 0; i < 64; i++) {
      const m = M.low_midi + i - 1, f = 440.0 * Math.pow(2, (m - 69) / 12.0);
      const p = Math.min(1023, Math.max(1, pyRound(M.clock / (32 * f))));
      b[2 * i] = p & 255; b[2 * i + 1] = p >> 8;
    }
    let pos = M.notes, ok = true;
    songs.forEach((s, i) => {
      const w = `song ${s.id}`;
      if (!(s.tempo >= 1 && s.tempo <= 255)) { err(`${w}: tempo 1-255 frames per tick`, { tab: "music", id: s.id }); ok = false; }
      const tm = voiceTicks(s.melody), tb = voiceTicks(s.bass);
      if (s.loop && tm !== tb) { err(`${w}: a looping song needs both voices the same length (${tm} vs ${tb} ticks)`, { tab: "music", id: s.id }); ok = false; }
      const ptrs = [];
      for (const v of [s.melody, s.bass]) {
        const d = compileVoice(v, s.loop, w, M.low_midi, (m, wh) => err(m, Object.assign({ id: s.id }, wh)));
        if (!d) { ok = false; return; }
        if (pos + d.length > BANK) { err("music bank full (16 KiB of notes)", { tab: "music" }); ok = false; return; }
        ptrs.push(0x8000 + pos); b.set(d, pos); pos += d.length;
      }
      const o = M.songs + i * 5;
      b.set([ptrs[0] & 255, ptrs[0] >> 8, ptrs[1] & 255, ptrs[1] >> 8, s.tempo & 255], o);
    });
    return ok ? { bank: b, used: pos - M.notes } : null;
  }
  function pyRound(x) {           // Python's round(): halves to even
    const f = Math.floor(x), d = x - f;
    if (d > 0.5) return f + 1;
    if (d < 0.5) return f;
    return f % 2 === 0 ? f : f + 1;
  }

  const api = { compile, CompileError, parseNote, voiceTokens, compileVoice, logoOverlay, unpix, planarTile, NOTE_NAMES, pictureBlob, hudTiles, imageRuns };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.DCC = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
