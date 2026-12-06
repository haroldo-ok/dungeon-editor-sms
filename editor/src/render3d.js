/* First-person preview: walks the compiled bank data exactly like the Z80
   renderer (a port of tools/simrender.py), so the editor shows the view the
   console will draw, pixel for pixel. */
(function (root) {
  "use strict";
  function render(R, LAY, rom, cx, cy, f, pose, li, opts) {
    opts = opts || {};
    const BANK = LAY.bank;
    const bank = n => R.banks[n] || rom.subarray(n * BANK, (n + 1) * BANK);
    const info = R.info, L = R.project.levels[li];
    const tn = L.theme, T = info.THEME[tn], lb = info.LEVEL_BANKS[li];
    const FB = bank(lb[0]), WB = bank(lb[1]), WB2 = bank(lb[2]);
    const CK = T.kinds, MAPL = opts.map || info.LEVEL_BYTES[li];
    const [DA0, DA1, DB0, DB1, NA] = LAY.bb;
    let objs = opts.objs;
    if (!objs) {
      objs = [];
      for (const [k, x, y] of (L.objects || [])) {
        if (Math.abs(x - cx) <= 12 && Math.abs(y - cy) <= 12) objs.push([x, y, info.KIND_CLS[k], info.KIND_FRAME[k]]);
      }
      objs = objs.slice(0, 16);
      const ahead = (dx, dy, ff) => [dy <= 0, dx >= 0, dy >= 0, dx <= 0][ff & 3];
      for (const [k, x, y] of (L.decor || [])) {
        if (objs.length >= 16) break;
        const dx = x - cx, dy = y - cy;
        if (!ahead(dx, dy, f) && !(pose >= 11 && ahead(dx, dy, f + 1))) continue;
        objs.push([x, y, info.KIND_CLS[k], info.KIND_FRAME[k]]);
      }
    }
    const P = bank(LAY.banks.pose0 + pose);
    const hb = LAY.pose_hdr, n = P[hb], sky = P[hb + 1];
    const cw = new Uint8Array(256), cf = new Uint8Array(256), cc = new Uint8Array(256);
    for (let i = 0; i < n; i++) {
      const m = MAPL[(cy * 16 + cx + P[0x500 + f * 256 + i]) & 255];
      cw[i] = CK[m]; cf[i] = CK[32 + m] + f * 2;
      const c = CK[96 + m]; cc[i] = c ? c + f * 2 : 0;
    }
    const img = new Uint8Array(64 * 48), colq = new Uint8Array(64);
    for (let x = 0; x < 64; x++) {
      const par = x & 1;
      let rp = (P[hb + 16 + 4 * x] | (P[hb + 17 + 4 * x] << 8)) - 0x8000;
      let fp = (P[hb + 18 + 4 * x] | (P[hb + 19 + 4 * x] << 8)) - 0x8000;
      let q, wt, tcs = 0;
      for (;;) {
        const ci = P[rp];
        if (ci === 0xFF) { q = P[rp + 1]; wt = 0; break; }
        if (cw[ci]) { q = P[rp + 1]; tcs = P[rp + 2]; wt = cw[ci]; break; }
        rp += 3;
      }
      const Wd = P[q];
      colq[x] = q;
      let rows = 24 - Wd, y = 47, cyr = 0;
      while (rows > 0) {
        const ci = P[fp], cnt = P[fp + 1];
        fp += 2;
        const k = Math.min(cnt, rows);
        for (let j = 0; j < k; j++) {
          const off = P[fp + j];
          img[y * 64 + x] = FB[((cf[ci] + par - 0x40) << 8) + off];
          img[cyr * 64 + x] = cc[ci] ? FB[((cc[ci] + par - 0x40) << 8) + off] : FB[0x800 + par * 1536 + ((sky + x) & 63) * 24 + cyr];
          y--; cyr++;
        }
        fp += cnt; rows -= k;
      }
      if (Wd) {
        if (wt === 0) for (let yy = 24 - Wd; yy < 24 + Wd; yy++) img[yy * 64 + x] = 0;
        else {
          const v0 = P[0x100 + q] | (P[0x200 + q] << 8), st = P[0x300 + q] | (P[0x400 + q] << 8);
          const tc = tcs & 31, shade = ((tcs >> 7) ^ f) & 1, B = wt <= 4 ? WB : WB2;
          const base = ((((wt - 1) & 3) * 2 + shade) * 2 + par) * 1024 + tc * 32;
          let acc = v0;
          for (let yy = 24 - Wd; yy < 24 + Wd; yy++) { img[yy * 64 + x] = B[base + (acc >> 8)]; acc += st; }
        }
      }
    }
    let vis = [];
    if (opts.direct) vis = opts.direct.map(([xc, q, typ, frame], i) => [q, i, xc, typ, frame]);
    else for (const [ox, oy, typ, frame] of objs) {
      const dx = ox - cx, dy = oy - cy;
      if (dx < -12 || dx > 12 || dy < -12 || dy > 12) continue;
      const [da, db] = [[dx, -dy], [dy, dx], [-dx, dy], [-dy, -dx]][f];
      if (da < DA0 || da > DA1 || db < DB0 || db > DB1) continue;
      const e = LAY.bb_off + ((db - DB0) * NA + (da - DA0)) * 2;
      let xc = P[e]; const q = P[e + 1];
      if (!q) continue;
      if (xc > 127) xc -= 256;
      vis.push([q, vis.length, xc, typ, frame]);
    }
    vis.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    for (let [q, , xc, typ, frame] of vis) {
      const t0 = LAY.scale_off + typ * 0x400;
      let top = P[t0 + q]; if (top > 127) top -= 256;
      const hgt = P[t0 + 0x100 + q], w2 = hgt >> 1, step = P[t0 + 0x200 + q] | (P[t0 + 0x300 + q] << 8);
      const dq = opts.direct ? 255 : q;
      const SB = bank(LAY.banks.sprite + (frame >> 3));
      frame &= 7;
      const x0 = xc - w2, x1 = Math.min(64, xc + w2), ys = Math.max(0, top), ye = Math.min(48, top + hgt);
      if (ys >= ye) continue;
      const v0 = ((ys - top) * step) & 0xFFFF;
      let xs = Math.max(0, x0), u = ((xs - x0) * step) & 0xFFFF;
      while (xs < x1) {
        if (colq[xs] < dq) {
          const uc = u >> 8, base = ((frame * 2 + (xs & 1)) * 1024) + (uc >> 3) * 256;
          let acc = ((((uc & 7) << 5) << 8) + v0) & 0xFFFF;
          for (let yy = ys; yy < ye; yy++) {
            const t = SB[base + (acc >> 8)];
            if (t !== 0xFF) img[yy * 64 + xs] = t;
            acc = (acc + step) & 0xFFFF;
          }
        }
        xs++; u = (u + step) & 0xFFFF;
      }
    }
    const out = new Uint8Array(64 * 48);
    for (let i = 0; i < 64 * 48; i++) out[i] = (i & 1) === 0 ? img[i] >> 4 : img[i] & 15;
    return out;
  }
  root.Render3D = { render };
})(typeof globalThis !== "undefined" ? globalThis : this);
