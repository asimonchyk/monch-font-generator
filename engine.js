/* Font engine: takes a base font and a recipe, redraws every outline, returns a new TrueType file.
   Runs in a Web Worker (see the bottom) and also on the main page as a fallback. */
(function (root) {
'use strict';

const tag = (d, o) => String.fromCharCode(d.getUint8(o), d.getUint8(o + 1), d.getUint8(o + 2), d.getUint8(o + 3));

function parse(buf) {
  const d = new DataView(buf), t = {}, n = d.getUint16(4);
  for (let i = 0; i < n; i++) {
    const o = 12 + i * 16;
    t[tag(d, o)] = new Uint8Array(buf, d.getUint32(o + 8), d.getUint32(o + 12));
  }
  const view = k => new DataView(t[k].buffer, t[k].byteOffset, t[k].byteLength);
  const N = view('maxp').getUint16(4), lv = view('loca'), loca = new Uint32Array(N + 1);
  for (let i = 0; i <= N; i++) loca[i] = lv.getUint32(i * 4);
  const hv = view('hmtx'), adv = new Uint16Array(N);
  for (let i = 0; i < N; i++) adv[i] = hv.getUint16(i * 4);
  // character map: format 12 when present
  const c = view('cmap'), cmap = new Map(), nt = c.getUint16(2);
  for (let i = 0; i < nt; i++) {
    const o = c.getUint32(4 + i * 8 + 4);
    if (c.getUint16(o) === 12) {
      const g = c.getUint32(o + 12);
      for (let j = 0; j < g; j++) {
        const a = c.getUint32(o + 16 + j * 12), b = c.getUint32(o + 20 + j * 12), s = c.getUint32(o + 24 + j * 12);
        for (let k = a; k <= b; k++) cmap.set(k, s + k - a);
      }
    }
  }
  return { t, view, N, loca, adv, cmap, flg: t.FLGS };
}

/* ---------- small helpers ---------- */
const XH = 536, CAP = 714;                       // x-height and cap height of the base design
const warpY = (y, h) => y <= 0 || y >= CAP ? y : y <= XH ? y * h : XH * h + (y - XH) * (CAP - XH * h) / (CAP - XH);
const hash = n => { n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d); n = Math.imul(n ^ (n >>> 12), 0x297a2d39); return ((n ^ (n >>> 15)) >>> 0) / 4294967296; };

/* A contour is {x:[],y:[],on:[]}; ink always lies to the right of its direction. */
const C = () => ({ x: [], y: [], on: [] });
const push = (c, x, y, on) => { c.x.push(x); c.y.push(y); c.on.push(on); };

function readGlyph(b, o, end) {
  if (end - o < 12) return [];
  const s16 = p => (b[p] << 24 >> 16) | b[p + 1], u16 = p => b[p] << 8 | b[p + 1];
  const nc = s16(o); if (nc <= 0) return [];
  let p = o + 10; const ends = [];
  for (let i = 0; i < nc; i++, p += 2) ends.push(u16(p));
  p += 2 + u16(p);
  const n = ends[nc - 1] + 1, f = new Uint8Array(n);
  for (let i = 0; i < n;) { const v = b[p++]; f[i++] = v; if (v & 8) { let r = b[p++]; while (r--) f[i++] = v; } }
  const rd = (sh, sm) => {
    const a = new Array(n); let v = 0;
    for (let i = 0; i < n; i++) {
      if (f[i] & sh) { const q = b[p++]; v += f[i] & sm ? q : -q; } else if (!(f[i] & sm)) { v += s16(p); p += 2; }
      a[i] = v;
    }
    return a;
  };
  const xs = rd(2, 16), ys = rd(4, 32), out = []; let s = 0;
  for (const e of ends) {
    if (e - s >= 2) { const c = C(); for (let i = s; i <= e; i++) push(c, xs[i], ys[i], f[i] & 1); out.push(c); }
    s = e + 1;
  }
  return out;
}

/* curves -> straight segments; steps = pieces per curve */
function flatten(c, steps) {
  const n = c.x.length, o = C(); let s = c.on.indexOf(1), px, py, start;
  if (s < 0) { px = (c.x[n - 1] + c.x[0]) / 2; py = (c.y[n - 1] + c.y[0]) / 2; start = 0; }
  else { px = c.x[s]; py = c.y[s]; start = s + 1; }
  const x0 = px, y0 = py; push(o, px, py, 1);
  const m = s < 0 ? n : n - 1;
  for (let k = 0; k < m; k++) {
    const i = (start + k) % n;
    if (c.on[i]) { px = c.x[i]; py = c.y[i]; push(o, px, py, 1); continue; }
    let ex, ey; const j = (i + 1) % n, last = k === m - 1;
    if (last) { ex = x0; ey = y0; } else if (c.on[j]) { ex = c.x[j]; ey = c.y[j]; k++; } else { ex = (c.x[i] + c.x[j]) / 2; ey = (c.y[i] + c.y[j]) / 2; }
    for (let q = 1; q <= steps; q++) {
      if (last && q === steps) break;
      const t = q / steps, u = 1 - t;
      push(o, u * u * px + 2 * u * t * c.x[i] + t * t * ex, u * u * py + 2 * u * t * c.y[i] + t * t * ey, 1);
    }
    px = ex; py = ey;
  }
  return o;
}

/* move every point along its outward normal */
function offset(c, wx, wy, grad) {
  const n = c.x.length, o = C();
  for (let i = 0; i < n; i++) {
    let a = i, b = i, dx1 = 0, dy1 = 0, dx2 = 0, dy2 = 0, l1 = 0, l2 = 0, g = n;
    do { a = a ? a - 1 : n - 1; dx1 = c.x[i] - c.x[a]; dy1 = c.y[i] - c.y[a]; l1 = Math.hypot(dx1, dy1); } while (l1 < 1.5 && --g > 0);
    g = n;
    do { b = b + 1 < n ? b + 1 : 0; dx2 = c.x[b] - c.x[i]; dy2 = c.y[b] - c.y[i]; l2 = Math.hypot(dx2, dy2); } while (l2 < 1.5 && --g > 0);
    if (!l1 || !l2) { push(o, c.x[i], c.y[i], c.on[i]); continue; }
    const ax = -dy1 / l1, ay = dx1 / l1, bx = -dy2 / l2, by = dx2 / l2;
    const k = 1 / Math.max(.42, 1 + ax * bx + ay * by), f = grad ? 1 + grad * Math.max(-1, Math.min(1, c.y[i] / 357 - 1)) : 1;
    const thin = Math.min(f, 1);                                                      // never thin past the safe limit
    push(o, c.x[i] + (ax + bx) * k * wx * (wx < 0 ? thin : f), c.y[i] + (ay + by) * k * wy * (wy < 0 ? thin : f), c.on[i]);
  }
  return o;
}

/* restyle sharp corners: round, chamfer, spur, scoop */
function corners(c, type, r, edge) {
  const n = c.x.length, o = C();
  for (let i = 0; i < n; i++) {
    const x = c.x[i], y = c.y[i];
    if (!c.on[i] || x <= 10 || x >= edge - 10) { push(o, x, y, c.on[i]); continue; }   // leave joining edges alone
    const a = i ? i - 1 : n - 1, b = i + 1 < n ? i + 1 : 0;
    let ux = c.x[a] - x, uy = c.y[a] - y, vx = c.x[b] - x, vy = c.y[b] - y;
    const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
    if (lu < 6 || lv < 6) { push(o, x, y, 1); continue; }
    ux /= lu; uy /= lu; vx /= lv; vy /= lv;
    if (ux * vx + uy * vy < -.8) { push(o, x, y, 1); continue; }                       // smooth join
    const convex = ux * vy - uy * vx > 0;
    const L = Math.min(r * (convex ? 1 : .45), lu * .46, lv * .46);
    if (type === 'spur') {
      if (!convex) { push(o, x, y, 1); continue; }
      const k = L * .5, h = Math.hypot(ux + vx, uy + vy) || 1, ox = -(ux + vx) / h, oy = -(uy + vy) / h;
      push(o, x + ux * L, y + uy * L, 1); push(o, x + ux * L * .3, y + uy * L * .3, 0);
      push(o, x + ox * k, y + oy * k, 1);
      push(o, x + vx * L * .3, y + vy * L * .3, 0); push(o, x + vx * L, y + vy * L, 1);
      continue;
    }
    push(o, x + ux * L, y + uy * L, 1);
    if (type === 'round') push(o, x, y, 0);
    else if (type === 'scoop' && convex) push(o, x + (ux + vx) * L * .95, y + (uy + vy) * L * .95, 0);
    push(o, x + vx * L, y + vy * L, 1);
  }
  return o;
}

/* break long straight sides so that they can bend */
function subdivide(c, step, soft) {
  const n = c.x.length, o = C();
  for (let i = 0; i < n; i++) {
    const j = i + 1 < n ? i + 1 : 0;
    push(o, c.x[i], c.y[i], c.on[i]);
    if (!c.on[i] || !c.on[j]) continue;
    const dx = c.x[j] - c.x[i], dy = c.y[j] - c.y[i], k = Math.min(12, Math.floor(Math.hypot(dx, dy) / step));
    for (let q = 1; q <= k; q++) push(o, c.x[i] + dx * q / (k + 1), c.y[i] + dy * q / (k + 1), soft ? 0 : 1);
  }
  return o;
}

/* keep the part of a flat contour above (dir=1) or below (dir=-1) a horizontal line */
function clip(c, y0, dir) {
  const n = c.x.length, o = C();
  for (let i = 0; i < n; i++) {
    const j = i + 1 < n ? i + 1 : 0, a = (c.y[i] - y0) * dir, b = (c.y[j] - y0) * dir;
    if (a >= 0) push(o, c.x[i], c.y[i], 1);
    if (a * b < 0) push(o, c.x[i] + (c.x[j] - c.x[i]) * a / (a - b), y0, 1);
  }
  return o.x.length > 2 ? o : null;
}

/* sample the shape on a grid; returns blocks (merged) or separate stripes */
function raster(cs, cell, stripe) {
  let y0 = 1e9, y1 = -1e9; const E = [];
  for (const c0 of cs) {
    const c = flatten(c0, 4), n = c.x.length;
    for (let i = 0; i < n; i++) {
      const j = i + 1 < n ? i + 1 : 0; y0 = Math.min(y0, c.y[i]); y1 = Math.max(y1, c.y[i]);
      if (c.y[i] !== c.y[j]) E.push(c.x[i], c.y[i], c.x[j], c.y[j]);
    }
  }
  const out = []; let open = new Map();
  const r0 = Math.floor(y0 / cell), r1 = Math.ceil(y1 / cell);
  const box = (a, b, lo, hi) => out.push({ x: [a, a, b, b], y: [lo, hi, hi, lo], on: [1, 1, 1, 1] });
  for (let r = r0; r <= r1; r++) {
    const y = (r + .5) * cell + .013, X = [];
    for (let i = 0; i < E.length; i += 4) {
      const ya = E[i + 1], yb = E[i + 3];
      if ((ya <= y) !== (yb <= y)) X.push([E[i] + (E[i + 2] - E[i]) * (y - ya) / (yb - ya), yb > ya ? 1 : -1]);
    }
    X.sort((p, q) => p[0] - q[0]);
    const runs = []; let w = 0, s = 0;
    for (const [x, k] of X) {
      if (!w) s = x; w += k;
      if (!w) {
        let a = stripe ? s : Math.round(s / cell), b = stripe ? x : Math.max(a + 1, Math.round(x / cell));
        if (!stripe && b - a < 1) b = a + 1;
        const L = runs[runs.length - 1];
        if (L && a <= L[1]) L[1] = Math.max(L[1], b); else runs.push([a, b]);
      }
    }
    if (stripe) { for (const [a, b] of runs) if (b - a > 6) box(a, b, r * cell + cell * .5 - cell * stripe / 2, r * cell + cell * .5 + cell * stripe / 2); continue; }
    const next = new Map();
    for (const [a, b] of runs) { const k = a + ':' + b; next.set(k, open.has(k) ? open.get(k) : r); open.delete(k); }
    for (const [k, r2] of open) { const [a, b] = k.split(':'); box(a * cell, b * cell, r2 * cell, r * cell + 3); }
    open = next;
  }
  for (const [k, r2] of open) { const [a, b] = k.split(':'); box(a * cell, b * cell, r2 * cell, (r1 + 1) * cell); }
  return out;
}

const reverse = c => ({ x: c.x.slice().reverse(), y: c.y.slice().reverse(), on: c.on.slice().reverse() });

/* ---------- one glyph ---------- */
function metrics(p) {
  const sx = p.width, wx = p.weight >= 0 ? p.weight * 50 : p.weight * 31;
  // contrast > 0 thins the horizontals, < 0 fattens them
  let wy = Math.max(-27, Math.min(34, wx * .72 - p.contrast * 30)), vx = Math.max(-31, Math.min(54, wx + (p.contrast > 0 ? p.contrast * 16 : p.contrast * 10)));
  if (p.finish === 'outline') { vx = Math.max(vx, 8); wy = Math.max(wy, 6); }
  if (p.finish === 'pixel' || p.finish === 'stripes') { vx = Math.max(vx, -6); wy = Math.max(wy, -4); }
  return { sx, wx: vx, wy, sl: Math.tan(p.slant * Math.PI / 180) };
}
const limit = (w, stem, gap) => w >= 0 ? Math.min(w, gap * 2 * .3) : Math.max(w, -stem * (stem < 60 ? .27 : .36));

function shape(cs, g, p, m, adv, flag, stem, gap) {
  const lgc = flag & 1, wx = limit(m.wx, stem, gap), wy = limit(m.wy, stem, gap), edge = adv * m.sx;
  const shift = adv ? wx : 0;
  const small = Math.min(1, gap / 45), out = [];
  for (let c of cs) {
    const n = c.x.length; let lo = 1e9;
    for (let i = 0; i < n; i++) {
      c.x[i] *= m.sx;
      if (c.y[i] < lo) lo = c.y[i];
      if (lgc) c.y[i] = warpY(c.y[i], p.xheight);
    }
    if (p.curves === 'faceted') c = flatten(c, 1);
    if (wx || wy) c = offset(c, wx, wy, p.balance);
    if (lgc && lo > 560 && wy > 0) for (let i = 0; i < c.y.length; i++) c.y[i] += wy * 1.3;   // keep accents clear of the letter
    if (p.corner !== 'sharp') c = corners(c, p.corner, p.cornerSize * (.35 + .65 * small), edge);
    out.push(c);
  }
  let r = out;
  if (p.wobble > 0) {
    const A = p.wobble * 30 * (.3 + .7 * small) * Math.min(1, (stem + 2 * Math.min(wx, wy)) / 75), rough = p.texture === 'rough', ph = hash(g + p.seed) * 6;
    r = r.map(c => {
      c = subdivide(c, rough ? 46 : 80, !rough);
      for (let i = 0; i < c.x.length; i++) {
        const x = c.x[i], y = c.y[i], e = adv ? Math.max(0, Math.min(1, Math.min(x + 10, edge - x + 10) / 60)) : 1;
        if (rough) { c.x[i] += (hash(i * 7 + g * 131 + p.seed) - .5) * A * 1.5 * e; c.y[i] += (hash(i * 13 + g * 97 + p.seed) - .5) * A * 1.5 * e; }
        else { c.x[i] += Math.sin(y / 74 + ph) * A * e; c.y[i] += Math.sin(x / 88 + ph * 1.7) * A * .8 * e; }
      }
      return c;
    });
  }
  if (p.finish === 'outline') {
    const t = Math.max(7, Math.min(p.line, (stem + 2 * wx) * .3));
    r = r.concat(r.map(c => reverse(offset(c, -t, -t, 0))));
  } else if (p.finish === 'pixel') r = raster(r, gap < 60 ? p.cell * .6 : p.cell, 0);
  else if (p.finish === 'stripes') r = raster(r, gap < 60 ? p.cell * .7 : p.cell, .62);
  else if (p.finish === 'cut') {
    const y = lgc ? warpY(p.cutAt, p.xheight) : p.cutAt, h = p.cutGap / 2, q = [];
    for (const c0 of r) {
      let a = 1e9, b = -1e9; for (const v of c0.y) { if (v < a) a = v; if (v > b) b = v; }
      if (a >= y || b <= y) { if (a >= y) for (let i = 0; i < c0.x.length; i++) c0.x[i] += p.cutShift; q.push(c0); continue; }
      const c = flatten(c0, 5), up = clip(c, y + h, 1), dn = clip(c, y - h, -1);
      if (up) { for (let i = 0; i < up.x.length; i++) up.x[i] += p.cutShift; q.push(up); }
      if (dn) q.push(dn);
    }
    r = q;
  }
  const sp = lgc && adv ? p.spacing : 0;
  for (const c of r) for (let i = 0; i < c.x.length; i++) c.x[i] += shift + sp / 2 + m.sl * (c.y[i] - 260);
  return { r, adv: adv ? Math.max(20, Math.round(edge + 2 * shift + sp)) : 0 };
}

/* ---------- glyph writer ---------- */
class Out {
  constructor(n) { this.b = new Uint8Array(n); this.n = 0; }
  room(k) { if (this.n + k > this.b.length) { const b = new Uint8Array(Math.max(this.b.length * 1.6 | 0, this.n + k)); b.set(this.b.subarray(0, this.n)); this.b = b; } }
}
function writeGlyph(o, cs, box) {
  const X = [], Y = [], F = [], ends = []; let x0 = 32767, y0 = 32767, x1 = -32768, y1 = -32768;
  for (const c of cs) {
    const n = c.x.length, s = X.length; let lx = null, ly = null;
    for (let i = 0; i < n; i++) {
      const x = Math.max(-16000, Math.min(16000, Math.round(c.x[i]))), y = Math.max(-16000, Math.min(16000, Math.round(c.y[i])));
      if (x === lx && y === ly && c.on[i]) { F[F.length - 1] = 1; continue; }
      X.push(x); Y.push(y); F.push(c.on[i] ? 1 : 0); lx = x; ly = y;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    if (X.length - s < 3) { X.length = Y.length = F.length = s; continue; }
    ends.push(X.length - 1);
  }
  const n = X.length; if (!n) { box[0] = 0; return 0; }
  o.room(14 + ends.length * 2 + n * 5);
  const b = o.b; let p = o.n; const w = v => { b[p++] = v >> 8 & 255; b[p++] = v & 255; };
  w(ends.length); w(x0); w(y0); w(x1); w(y1); for (const e of ends) w(e); w(0);
  let px = 0, py = 0; const dx = new Array(n), dy = new Array(n); let pf = -1, rep = 0, rp = 0;
  for (let i = 0; i < n; i++) {
    const a = dx[i] = X[i] - px, c = dy[i] = Y[i] - py; px = X[i]; py = Y[i];
    let f = F[i]; if (a === 0) f |= 16; else if (a > -256 && a < 256) f |= 2 | (a > 0 ? 16 : 0);
    if (c === 0) f |= 32; else if (c > -256 && c < 256) f |= 4 | (c > 0 ? 32 : 0);
    if (f === pf && rep < 255) { if (!rep) { b[rp] |= 8; b[p++] = 0; } b[rp + 1] = ++rep; } else { rp = p; b[p++] = f; pf = f; rep = 0; }
  }
  const put = a => { for (let i = 0; i < n; i++) { const v = a[i]; if (!v) continue; if (v > -256 && v < 256) b[p++] = v < 0 ? -v : v; else { b[p++] = v >> 8 & 255; b[p++] = v & 255; } } };
  put(dx); put(dy);
  while (p & 3) b[p++] = 0;
  o.n = p; box[0] = 1; box[1] = x0; box[2] = y0; box[3] = x1; box[4] = y1; box[5] = n; box[6] = ends.length;
  return 1;
}

/* ---------- mark and kerning positions follow the new shapes ---------- */
function fixGPOS(src, f, p, m) {
  const u = src.slice(), d = new DataView(u.buffer), done = new Set(), S16 = v => Math.max(-32768, Math.min(32767, Math.round(v)));
  const U = o => d.getUint16(o), I = o => d.getInt16(o);
  const cov = o => {
    const r = [], n = U(o + 2);
    if (U(o) === 1) for (let i = 0; i < n; i++) r.push(U(o + 4 + i * 2));
    else for (let i = 0; i < n; i++) for (let g = U(o + 4 + i * 6); g <= U(o + 6 + i * 6); g++) r.push(g);
    return r;
  };
  const anchor = (o, g, base) => {
    if (done.has(o)) return; done.add(o);
    let x = I(o + 2) * m.sx, y = I(o + 4); const l = f.flg[g * 3] & 1, wy = limit(m.wy, f.flg[g * 3 + 1], f.flg[g * 3 + 2]);
    if (l) y = warpY(y, p.xheight);
    if (base && f.adv[g]) { x += limit(m.wx, f.flg[g * 3 + 1], f.flg[g * 3 + 2]) + (l ? p.spacing / 2 : 0); if (base === 1) y += y > 300 ? 1.6 * wy : y < 100 ? -1.6 * wy : 0; }
    d.setInt16(o + 2, S16(x + m.sl * (y - 260))); d.setInt16(o + 4, S16(y));
  };
  const val = (o, fmt) => { let q = o; for (let b = 0; b < 8; b++) if (fmt >> b & 1) { if ((b === 0 || b === 2) && !done.has(q)) { done.add(q); d.setInt16(q, S16(I(q) * m.sx)); } q += 2; } return q; };
  const size = fmt => { let n = 0; for (let b = 0; b < 8; b++) n += fmt >> b & 1; return n * 2; };
  const sub = (o, type) => {
    if (done.has('s' + o)) return; done.add('s' + o);
    const fm = U(o);
    if (type === 9) return sub(o + d.getUint32(o + 4), U(o + 2));
    if (type === 1) { const v = U(o + 4); if (fm === 1) val(o + 6, v); else for (let i = 0, q = o + 8; i < U(o + 6); i++) q = val(q, v); }
    else if (type === 2) {
      const a = U(o + 4), b = U(o + 6), za = size(a), zb = size(b);
      if (fm === 1) for (let i = 0; i < U(o + 8); i++) { const s = o + U(o + 10 + i * 2), n = U(s); for (let j = 0; j < n; j++) { const q = s + 2 + j * (2 + za + zb); val(q + 2, a); val(q + 2 + za, b); } }
      else { const n = U(o + 12) * U(o + 14); for (let i = 0; i < n; i++) { const q = o + 16 + i * (za + zb); val(q, a); val(q + za, b); } }
    } else if (type === 3) { const g = cov(o + U(o + 2)); for (let i = 0; i < U(o + 4); i++) for (const k of [0, 2]) { const q = U(o + 6 + i * 4 + k); if (q) anchor(o + q, g[i], 2); } }
    else if (type >= 4 && type <= 6) {
      const mg = cov(o + U(o + 2)), bg = cov(o + U(o + 4)), k = U(o + 6), ma = o + U(o + 8), ba = o + U(o + 10);
      for (let i = 0; i < U(ma); i++) anchor(ma + U(ma + 4 + i * 4), mg[i], 0);
      if (type !== 5) for (let i = 0; i < U(ba); i++) for (let c = 0; c < k; c++) { const q = U(ba + 2 + (i * k + c) * 2); if (q) anchor(ba + q, bg[i], type === 4 ? 1 : 0); }
      else for (let i = 0; i < U(ba); i++) { const la = ba + U(ba + 2 + i * 2); for (let c = 0; c < U(la) * k; c++) { const q = U(la + 2 + c * 2); if (q) anchor(la + q, bg[i], 1); } }
    }
  };
  const L = U(8);
  for (let i = 0; i < U(L); i++) { const lk = L + U(L + 2 + i * 2); for (let j = 0; j < U(lk + 4); j++) sub(lk + U(lk + 6 + j * 2), U(lk)); }
  return u;
}

/* ---------- names ---------- */
const LICENSE = 'This Font Software is licensed under the SIL Open Font License, Version 1.1. https://openfontlicense.org';
function nameTable(family, style, note) {
  const ps = family.replace(/[^A-Za-z0-9]/g, '') + '-' + style.replace(' ', '');
  const rec = [[0, 'Generated from Noto fonts (Copyright 2022 The Noto Project Authors, https://github.com/notofonts) and other open fonts. ' + note], [1, family], [2, style], [3, ps + ';1.0'], [4, family + (style === 'Regular' ? '' : ' ' + style)], [5, 'Version 1.000'], [6, ps], [13, LICENSE], [14, 'https://openfontlicense.org']];
  let len = 0; for (const r of rec) len += r[1].length * 2;
  const b = new Uint8Array(6 + rec.length * 12 + len), d = new DataView(b.buffer); let o = 6 + rec.length * 12, q = 0;
  d.setUint16(2, rec.length); d.setUint16(4, o); const base = o;
  rec.forEach(([id, s], i) => { const p = 6 + i * 12; d.setUint16(p, 3); d.setUint16(p + 2, 1); d.setUint16(p + 4, 0x409); d.setUint16(p + 6, id); d.setUint16(p + 8, s.length * 2); d.setUint16(p + 10, q); for (let j = 0; j < s.length; j++) d.setUint16(base + q + j * 2, s.charCodeAt(j)); q += s.length * 2; });
  return b;
}

/* ---------- whole font ---------- */
function generate(f, p, opt) {
  const m = metrics(p), keep = opt.keep || null, gl = f.t.glyf, o = new Out(keep ? 1 << 18 : gl.length * 1.5 | 0);
  const loca = new Uint8Array((f.N + 1) * 4), ld = new DataView(loca.buffer), hm = new Uint8Array(f.N * 4), hd = new DataView(hm.buffer), box = new Float64Array(8);
  let X0 = 0, Y0 = 0, X1 = 0, Y1 = 0, mp = 0, mc = 0, ma = 0;
  for (let g = 0; g < f.N; g++) {
    ld.setUint32(g * 4, o.n);
    if (keep && !keep.has(g)) { hd.setUint16(g * 4, 500); continue; }
    if (opt.progress && g % 4000 === 0) opt.progress(g / f.N);
    const q = shape(readGlyph(gl, f.loca[g], f.loca[g + 1]), g, p, m, f.adv[g], f.flg[g * 3], f.flg[g * 3 + 1], f.flg[g * 3 + 2]);
    if (q.adv > ma) ma = q.adv; hd.setUint16(g * 4, q.adv);
    if (writeGlyph(o, q.r, box)) {
      hd.setInt16(g * 4 + 2, box[1]);
      if (box[1] < X0) X0 = box[1]; if (box[2] < Y0) Y0 = box[2]; if (box[3] > X1) X1 = box[3]; if (box[4] > Y1) Y1 = box[4]; if (box[5] > mp) mp = box[5]; if (box[6] > mc) mc = box[6];
    }
  }
  ld.setUint32(f.N * 4, o.n);
  const T = { cmap: f.t.cmap, glyf: o.n ? o.b.subarray(0, o.n) : new Uint8Array(4), loca, hmtx: hm }, italic = Math.abs(p.slant) > 1, bold = !!opt.bold;
  if (!keep || opt.layout) { for (const k of ['GDEF', 'GSUB']) if (f.t[k]) T[k] = f.t[k]; if (f.t.GPOS) T.GPOS = fixGPOS(f.t.GPOS, f, p, m); }
  const cp = k => { const b = f.t[k].slice(); return [b, new DataView(b.buffer)]; };
  let [b, d] = cp('head'); d.setUint32(8, 0); d.setUint16(16, 3); d.setInt16(36, X0); d.setInt16(38, Y0); d.setInt16(40, X1); d.setInt16(42, Y1); d.setUint16(44, (bold ? 1 : 0) | (italic ? 2 : 0)); d.setInt16(50, 1); T.head = b;
  [b, d] = cp('hhea'); d.setUint16(10, ma); d.setInt16(16, X1); d.setUint16(34, f.N); T.hhea = b;
  [b, d] = cp('maxp'); d.setUint16(6, mp); d.setUint16(8, mc); for (let i = 10; i < 32; i += 2) d.setUint16(i, i === 14 ? 1 : 0); T.maxp = b;
  [b, d] = cp('OS/2'); d.setUint16(4, opt.weightClass || Math.round(Math.max(1, Math.min(9, 4 + p.weight * (p.weight > 0 ? 5 : 3))) * 1) * 100); d.setUint16(8, 0); d.setUint16(62, bold || italic ? 0x80 | (bold ? 0x20 : 0) | (italic ? 1 : 0) : 0xC0); T['OS/2'] = b;
  b = new Uint8Array(32); d = new DataView(b.buffer); d.setUint32(0, 0x30000); d.setInt32(4, Math.round(-p.slant * 65536)); d.setInt16(8, -100); d.setInt16(10, 50); T.post = b;
  T.name = nameTable(opt.family || 'Generated', [bold && 'Bold', italic && 'Italic'].filter(Boolean).join(' ') || 'Regular', opt.note || '');
  // assemble
  const tags = Object.keys(T).sort((a, c) => a < c ? -1 : 1); let n = 12 + tags.length * 16; for (const k of tags) n += T[k].length + 3 & ~3;
  const out = new Uint8Array(n), D = new DataView(out.buffer), e = Math.floor(Math.log2(tags.length));
  D.setUint32(0, 0x10000); D.setUint16(4, tags.length); D.setUint16(6, 16 << e); D.setUint16(8, e); D.setUint16(10, tags.length * 16 - (16 << e));
  const sum = (a, z) => { let s = 0; for (let i = a; i < z; i += 4) s = s + D.getUint32(i) | 0; return s >>> 0; };
  let q = 12 + tags.length * 16, head = 0;
  tags.forEach((k, i) => { const r = 12 + i * 16; out.set(T[k], q); for (let j = 0; j < 4; j++) out[r + j] = k.charCodeAt(j); const z = q + (T[k].length + 3 & ~3); D.setUint32(r + 4, sum(q, z)); D.setUint32(r + 8, q); D.setUint32(r + 12, T[k].length); if (k === 'head') head = q; q = z; });
  D.setUint32(head + 8, 0xB1B0AFBA - sum(0, n) >>> 0);
  return out;
}

root.FontEngine = { parse, generate };

/* ---------- worker messages ---------- */
if (typeof WorkerGlobalScope !== 'undefined' && root instanceof WorkerGlobalScope) {
  const base = {};
  root.onmessage = ({ data: q }) => {
    try {
      if (q.do === 'load') { base[q.pack] = parse(q.buf); return root.postMessage({ id: q.id, cps: q.list ? [...base[q.pack].cmap.keys()] : null }); }
      if (q.do === 'drop') { delete base[q.pack]; return root.postMessage({ id: q.id }); }
      const f = base[q.pack]; let keep = null;
      if (q.cps) { keep = new Set([0]); for (const c of q.cps) if (f.cmap.has(c)) keep.add(f.cmap.get(c)); }
      const r = generate(f, q.p, { keep, family: q.family, note: q.note, progress: q.progress ? v => root.postMessage({ id: q.id, progress: v }) : null });
      root.postMessage({ id: q.id, buf: r.buffer }, [r.buffer]);
    } catch (e) { root.postMessage({ id: q.id, error: String(e && e.message || e) }); }
  };
}
})(typeof self !== 'undefined' ? self : globalThis);
