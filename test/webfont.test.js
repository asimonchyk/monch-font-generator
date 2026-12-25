'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = async f => { const b = fs.readFileSync(path.join(root, f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const kit = import('../webfont.mjs');
const recipe = {
  name: 'Testo', seed: 7, base: 'sans', weight: 0, width: 1, slant: 0, contrast: 0, xheight: 1, balance: 0, spacing: 0, wobble: 0, cornerSize: 40,
  curves: 'smooth', corner: 'sharp', texture: 'wavy', finish: 'solid', line: 24, cell: 46, cutAt: 300, cutGap: 40, cutShift: 20
};

test('the font on screen keeps its look and the other styles differ', async () => {
  const { styles } = await kit;
  for (const finish of ['solid', 'outline', 'pixel', 'stripes', 'cut']) for (const weight of [-1, -.2, .25, .3, 1]) for (const slant of [-12, 0, 1, 20]) {
    const l = styles({ ...recipe, finish, weight, slant }), shown = l.filter(s => s.shown);
    assert.equal(shown.length, 1);
    assert.equal(shown[0].p.slant, slant);
    if (finish === 'solid') assert.equal(shown[0].p.weight, weight);
    assert.ok(l[1].p.weight - l[0].p.weight > .4, `bold is too close to regular: ${finish} ${weight}`);
    assert.ok(Math.abs(l[2].p.slant - l[0].p.slant) > 1);
  }
});

test('the kit has four styles, and its CSS names every file', async () => {
  const { buildKit } = await kit, k = await buildKit({ p: recipe, groups: ['greek'], read }), files = new Map(k.files);
  const css = files.get('testo/testo.css'), urls = [...css.matchAll(/url\("([^"]+)"\)/g)].map(m => 'testo/' + m[1]);
  const fonts = [...files.keys()].filter(f => f.endsWith('.woff2'));
  assert.equal(fonts.length, 5 * 4);
  assert.deepEqual(urls.sort(), fonts.sort());
  for (const f of fonts) assert.equal(Buffer.from(files.get(f).subarray(0, 4)).toString(), 'wOF2');
  assert.match(files.get('testo/LICENSE.txt'), /SIL OPEN FONT LICENSE Version 1\.1/);
  assert.ok(files.get('testo/demo.html').includes(k.files.find(([f]) => f.endsWith('latin-400-normal.woff2'))[0]));
});

test('a design with huge outlines still fits in the subsetter', async () => {
  const { buildKit } = await kit, p = { ...recipe, weight: 1, wobble: 1, texture: 'rough', finish: 'outline', corner: 'round', curves: 'faceted' };
  const k = await buildKit({ p, groups: ['arabic', 'thai'], read, pack: async ttf => ttf });
  assert.equal(k.fonts, 5 * 4);
});

test('the page offers the scripts the kit supports', async () => {
  const { GROUPS } = await kit, html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const list = html.match(/const SCRIPTS = (\[.*\]);/)[1];
  assert.deepEqual([...list.matchAll(/\['(\w+)', '([^']+)'/g)].map(m => [m[1], m[2]]), Object.entries(GROUPS).map(([k, v]) => [k, v[0]]));
});

test('the published site includes every file the page needs', () => {
  const yml = fs.readFileSync(path.join(root, '.github/workflows/pages.yml'), 'utf8');
  for (const f of ['index.html', 'engine.js', 'webfont.mjs', 'vendor', 'base', 'THIRD_PARTY_NOTICES.md']) assert.ok(yml.includes(' ' + f + ' '), f);
});
