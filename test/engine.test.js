'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
require('../engine.js');
const { parse, generate } = globalThis.FontEngine;

const base = name => path.join(__dirname, '..', 'base', name);
const load = name => { const b = fs.readFileSync(base(name)); return parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
const recipe = {
  seed: 7, weight: 0, width: 1, slant: 0, contrast: 0, xheight: 1, balance: 0, spacing: 0, wobble: 0, cornerSize: 40,
  curves: 'smooth', corner: 'sharp', texture: 'wavy', finish: 'solid', line: 24, cell: 46, cutAt: 300, cutGap: 40, cutShift: 20
};
const world = load('p-world.ttf');

/* Checks the file structure and returns the parsed result. */
function check(out, f) {
  const d = new DataView(out.buffer, out.byteOffset, out.byteLength);
  assert.equal(d.getUint32(0), 0x10000);
  assert.equal(out.length % 4, 0);
  let sum = 0;
  for (let i = 0; i < out.length; i += 4) sum = (sum + d.getUint32(i)) >>> 0;
  assert.equal(sum, 0xB1B0AFBA, 'whole-file checksum');
  const g = parse(out.buffer);
  for (const t of ['OS/2', 'cmap', 'glyf', 'head', 'hhea', 'hmtx', 'loca', 'maxp', 'name', 'post']) assert.ok(g.t[t], 'missing table ' + t);
  assert.equal(g.N, f.N);
  assert.equal(g.loca[g.N], g.t.glyf.length);
  for (let i = 0; i < g.N; i++) assert.ok(g.loca[i] <= g.loca[i + 1], 'loca must not decrease');
  return g;
}
const sizeOf = (g, ch) => { const i = g.cmap.get(ch.codePointAt(0)); return g.loca[i + 1] - g.loca[i]; };

const variants = [
  ...['solid', 'outline', 'pixel', 'stripes', 'cut'].map(v => ['finish', v]),
  ...['round', 'chamfer', 'spur', 'scoop'].map(v => ['corner', v]),
  ['curves', 'faceted'], ['weight', -1], ['weight', 1], ['slant', 20]
];
for (const [k, v] of variants) test(`valid font for ${k} = ${v}`, () => {
  const g = check(generate(world, { ...recipe, [k]: v }, {}), world);
  for (const ch of 'aЖΩ7') assert.ok(sizeOf(g, ch) > 0, 'no outline for ' + ch);
});

for (const texture of ['wavy', 'rough']) test(`valid font with ${texture} edges`, () => {
  check(generate(world, { ...recipe, wobble: 1, texture }, {}), world);
});

test('the serif and CJK previews work', () => {
  for (const n of ['p-serif.ttf', 'p-cjk.ttf']) { const f = load(n); check(generate(f, recipe, {}), f); }
});

test('the same recipe gives the same file', () => {
  const p = { ...recipe, wobble: .5, texture: 'rough' };
  assert.deepEqual(generate(world, p, {}), generate(world, p, {}));
});

test('a subset only draws the requested glyphs', () => {
  const g = check(generate(world, recipe, { keep: new Set([0, world.cmap.get(97)]) }), world);
  assert.ok(sizeOf(g, 'a') > 0);
  assert.equal(sizeOf(g, 'b'), 0);
});

test('the name table carries the family and the licence', () => {
  const g = check(generate(world, recipe, { family: 'Testo' }), world);
  const s = Buffer.from(g.t.name).swap16().toString('utf16le');
  assert.match(s, /Testo/);
  assert.match(s, /SIL Open Font License/);
  assert.match(s, /Noto Project Authors/);
});

test('map.json covers its own character count and names existing packs', () => {
  const m = JSON.parse(fs.readFileSync(base('map.json'), 'utf8'));
  // four control characters and the unassigned U+11F3C have glyphs but are not counted as characters
  const uncounted = [0x0, 0xD, 0x1D, 0x7F, 0x11F3C];
  for (const c of uncounted) assert.ok(m.r.some(([a, b]) => c >= a && c <= b));
  assert.equal(m.r.reduce((n, [a, b]) => n + b - a + 1, 0), m.n + uncounted.length);
  assert.equal(m.c.reduce((a, b) => a + b, 0), m.n + uncounted.length);
  for (const p of m.packs) assert.ok(fs.existsSync(base(p + '.ttf')), p);
});
