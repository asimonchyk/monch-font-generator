/* Website kit: draws a font in four matching styles, splits each by script, compresses the parts to WOFF2
   and packs them with CSS, a demo page and the licence into one ZIP. Runs in a module worker (see the bottom). */
import './engine.js';
import { compress } from './vendor/woff2-encoder.mjs';

const { parse, generate } = globalThis.FontEngine;

/* ---------- scripts ----------
   [group, file name, unicode-range]. Where ranges overlap the browser takes the last matching rule, so Latin comes last.
   "big" groups are drawn from the full World pack, the others from the small pack the page has already loaded. */
export const GROUPS = {
  cyrillic: ['Cyrillic'], greek: ['Greek'],
  arabic: ['Arabic', true], hebrew: ['Hebrew', true], devanagari: ['Devanagari (Hindi)', true], bengali: ['Bengali', true], gurmukhi: ['Gurmukhi (Punjabi)', true],
  gujarati: ['Gujarati', true], tamil: ['Tamil', true], telugu: ['Telugu', true], kannada: ['Kannada', true], malayalam: ['Malayalam', true], sinhala: ['Sinhala', true],
  thai: ['Thai', true], lao: ['Lao', true], khmer: ['Khmer', true], myanmar: ['Burmese', true], georgian: ['Georgian', true], armenian: ['Armenian', true], ethiopic: ['Ethiopic (Amharic)', true]
};
const SUBSETS = [
  ['arabic', 'arabic', 'U+0600-06FF, U+0750-077F, U+0870-08FF, U+200C-200E, U+2010-2011, U+204F, U+2E41, U+FB50-FDFF, U+FE70-FEFC'],
  ['hebrew', 'hebrew', 'U+0307-0308, U+0590-05FF, U+200C-2010, U+20AA, U+25CC, U+FB1D-FB4F'],
  ['devanagari', 'devanagari', 'U+0900-097F, U+1CD0-1CF9, U+200C-200D, U+20B9, U+25CC, U+A830-A839, U+A8E0-A8FF'],
  ['bengali', 'bengali', 'U+0951-0952, U+0964-0965, U+0980-09FE, U+200C-200D, U+20B9, U+25CC'],
  ['gurmukhi', 'gurmukhi', 'U+0951-0952, U+0964-0965, U+0A01-0A76, U+200C-200D, U+20B9, U+25CC, U+262C'],
  ['gujarati', 'gujarati', 'U+0951-0952, U+0964-0965, U+0A80-0AFF, U+200C-200D, U+20B9, U+25CC'],
  ['tamil', 'tamil', 'U+0964-0965, U+0B82-0BFA, U+200C-200D, U+20B9, U+25CC'],
  ['telugu', 'telugu', 'U+0951-0952, U+0964-0965, U+0C00-0C7F, U+200C-200D, U+25CC'],
  ['kannada', 'kannada', 'U+0951-0952, U+0964-0965, U+0C80-0CF3, U+200C-200D, U+20B9, U+25CC'],
  ['malayalam', 'malayalam', 'U+0307, U+0323, U+0951-0952, U+0964-0965, U+0D00-0D7F, U+200C-200D, U+20B9, U+25CC'],
  ['sinhala', 'sinhala', 'U+0964-0965, U+0D81-0DF4, U+200C-200D, U+25CC, U+111E1-111F4'],
  ['thai', 'thai', 'U+0E01-0E5B, U+200C-200D, U+25CC'],
  ['lao', 'lao', 'U+0E81-0EDF, U+200C-200D, U+25CC'],
  ['khmer', 'khmer', 'U+1780-17FF, U+19E0-19FF, U+200C-200D, U+25CC'],
  ['myanmar', 'myanmar', 'U+1000-109F, U+200C-200D, U+25CC, U+A92E, U+A9E0-A9FE, U+AA60-AA7F'],
  ['georgian', 'georgian', 'U+0589, U+10A0-10FF, U+1C90-1CBA, U+1CBD-1CBF, U+205A, U+2D00-2D2D'],
  ['armenian', 'armenian', 'U+0308, U+0530-058F, U+2010, U+2024, U+25CC, U+FB13-FB17'],
  ['ethiopic', 'ethiopic', 'U+1200-1399, U+2D80-2DDE, U+AB01-AB2E'],
  ['cyrillic', 'cyrillic-ext', 'U+0460-052F, U+1C80-1C8A, U+20B4, U+2DE0-2DFF, U+A640-A69F, U+FE2E-FE2F'],
  ['cyrillic', 'cyrillic', 'U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116'],
  ['greek', 'greek-ext', 'U+1F00-1FFF'],
  ['greek', 'greek', 'U+0370-0377, U+037A-037F, U+0384-038A, U+038C, U+038E-03A1, U+03A3-03FF'],
  ['latin', 'vietnamese', 'U+0102-0103, U+0110-0111, U+0128-0129, U+0168-0169, U+01A0-01A1, U+01AF-01B0, U+0300-0301, U+0303-0304, U+0308-0309, U+0323, U+0329, U+1EA0-1EF9, U+20AB'],
  ['latin', 'latin-ext', 'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF'],
  ['latin', 'latin', 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD']
];
const points = range => range.split(', ').flatMap(r => { const [a, b = a] = r.slice(2).split('-').map(x => parseInt(x, 16)); return Array.from({ length: b - a + 1 }, (_, i) => a + i); });

/* ---------- four matching styles ----------
   The font on screen keeps its look and takes the slot it belongs to; the other three are derived from it. */
const STEP = .65, LEAN = 12;
export function styles(p) {
  const floor = p.finish === 'outline' ? .16 : p.finish === 'pixel' || p.finish === 'stripes' ? -.2 : -1;   // the engine draws nothing lighter
  const w = Math.max(p.weight, floor), heavy = w > .25 && w - floor >= 1 - w, leans = Math.abs(p.slant) > 1;
  const weights = heavy ? [Math.max(floor, w - STEP), w] : [w, Math.min(1, w + STEP)], slants = leans ? [0, p.slant] : [p.slant, LEAN];
  const out = [];
  for (const italic of [false, true]) for (const bold of [false, true]) out.push({
    bold, italic, css: bold ? 700 : 400, name: [bold && 'Bold', italic && 'Italic'].filter(Boolean).join(' ') || 'Regular',
    shown: bold === heavy && italic === leans, p: { ...p, weight: weights[+bold], slant: slants[+italic] }
  });
  return out;
}

/* ---------- HarfBuzz subsetter: keeps kerning, ligatures and mark positions ----------
   This build cannot use more than 65 MB of memory, so never give it a whole drawn font: outlines of some recipes are huge. */
export async function subsetter(wasm) {
  const { instance: { exports: hb } } = await WebAssembly.instantiate(wasm); hb._initialize();
  const tag = s => [...s].reduce((n, c) => n << 8 | c.charCodeAt(0), 0);
  return ttf => {
    const at = hb.malloc(ttf.length); if (!at) throw Error('This font is too large to split');
    new Uint8Array(hb.memory.buffer).set(ttf, at);
    const blob = hb.hb_blob_create(at, ttf.length, 2, 0, 0), face = hb.hb_face_create(blob, 0); hb.hb_blob_destroy(blob);
    return {
      cut(cps, keepIds) {
        const input = hb.hb_subset_input_create_or_fail(), set = hb.hb_subset_input_unicode_set(input);
        for (const c of cps) hb.hb_set_add(set, c);
        if (keepIds) hb.hb_subset_input_set_flags(input, 2);
        for (const id of [13, 14]) hb.hb_set_add(hb.hb_subset_input_set(input, 4), id);                     // licence names
        for (const f of ['tnum', 'pnum', 'lnum', 'onum', 'zero', 'case', 'sups', 'subs', 'ordn']) hb.hb_set_add(hb.hb_subset_input_set(input, 6), tag(f));
        const sub = hb.hb_subset_or_fail(face, input); hb.hb_subset_input_destroy(input);
        if (!sub) throw Error('Could not split the font');
        const b = hb.hb_face_reference_blob(sub), o = hb.hb_blob_get_data(b, 0), out = new Uint8Array(hb.memory.buffer, o, hb.hb_blob_get_length(b)).slice();
        hb.hb_blob_destroy(b); hb.hb_face_destroy(sub); return out;
      },
      free() { hb.hb_face_destroy(face); hb.free(at); }
    };
  };
}

/* Glyphs a script needs, with its ligatures and joined forms: cut the base font without renumbering and see what is left. */
function glyphsFor(base, face, cps) {
  const b = face.cut(cps, true), d = new DataView(b.buffer), t = {}, keep = new Set([0]);
  for (let i = 0; i < d.getUint16(4); i++) { const o = 12 + i * 16; t[String.fromCharCode(...b.subarray(o, o + 4))] = d.getUint32(o + 8); }
  const n = d.getUint16(t.maxp + 4), long = d.getUint16(t.head + 50), at = i => long ? d.getUint32(t.loca + i * 4) : d.getUint16(t.loca + i * 2);
  for (let g = 0; g < base.N; g++) if (base.loca[g] === base.loca[g + 1] || g < n && at(g) !== at(g + 1)) keep.add(g);   // blank glyphs stay for their widths
  return keep;
}

/* ---------- fallback font sized like the new one, so text does not jump when the font arrives ---------- */
const SAMPLE = 'the quick brown fox jumps over the lazy dog and then rests in the shade near a quiet river ';
const abc = 'abcdefghijklmnopqrstuvwxyz ', widths = l => Object.fromEntries([...abc].map((c, i) => [c, l[i]]));
const LOCAL = {
  sans: { font: 'Arial', 400: widths([556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 278]), 700: widths([556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 278]) },
  serif: { font: 'Times New Roman', 400: widths([444, 500, 444, 500, 444, 333, 500, 500, 278, 278, 500, 278, 778, 500, 500, 500, 500, 333, 389, 278, 500, 500, 722, 500, 500, 444, 250]), 700: widths([500, 556, 444, 556, 444, 333, 500, 556, 278, 333, 556, 278, 833, 556, 500, 556, 556, 444, 389, 333, 556, 500, 722, 500, 500, 444, 250]) }
};
function fallback(font, base, css) {
  let a = 0, b = 0; for (const c of SAMPLE) { a += font.adv[font.cmap.get(c.charCodeAt(0))]; b += LOCAL[base][css][c]; }
  const h = font.view('hhea'), k = a / b, pc = v => (v * 100).toFixed(2) + '%';
  return { k: pc(k), up: pc(h.getInt16(4) / 1000 / k), down: pc(-h.getInt16(6) / 1000 / k), gap: '0%' };
}

/* ---------- ZIP, stored: WOFF2 is compressed already ---------- */
const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? n >>> 1 ^ 0xEDB88320 : n >>> 1; return n; });
export function zip(files, when = new Date()) {
  const enc = new TextEncoder(), parts = [], dir = []; let at = 0, dirSize = 0;
  const time = when.getHours() << 11 | when.getMinutes() << 5 | when.getSeconds() >> 1, date = Math.max(0, when.getFullYear() - 1980) << 9 | when.getMonth() + 1 << 5 | when.getDate();
  for (const [path, body] of files) {
    const name = enc.encode(path), data = typeof body === 'string' ? enc.encode(body) : body; let c = ~0;
    for (const x of data) c = CRC[(c ^ x) & 255] ^ c >>> 8;
    const h = new DataView(new ArrayBuffer(30)), e = new DataView(new ArrayBuffer(46));
    h.setUint32(0, 0x504B0304); e.setUint32(0, 0x504B0102); e.setUint16(4, 20, true);
    for (const [v, o] of [[h, 4], [e, 6]]) {
      v.setUint16(o, 20, true); v.setUint16(o + 2, 0x800, true); v.setUint16(o + 6, time, true); v.setUint16(o + 8, date, true);
      v.setUint32(o + 10, ~c >>> 0, true); v.setUint32(o + 14, data.length, true); v.setUint32(o + 18, data.length, true); v.setUint16(o + 22, name.length, true);
    }
    e.setUint32(42, at, true); parts.push(new Uint8Array(h.buffer), name, data); dir.push(new Uint8Array(e.buffer), name);
    at += 30 + name.length + data.length; dirSize += 46 + name.length;
  }
  const z = new DataView(new ArrayBuffer(22)); z.setUint32(0, 0x504B0506); z.setUint16(8, files.length, true); z.setUint16(10, files.length, true); z.setUint32(12, dirSize, true); z.setUint32(16, at, true);
  const all = [...parts, ...dir, new Uint8Array(z.buffer)], out = new Uint8Array(at + dirSize + 22); let q = 0;
  for (const x of all) { out.set(x, q); q += x.length; }
  return out;
}

/* ---------- text files ---------- */
function stylesheet(family, slug, faces, falls, base) {
  const generic = base === 'serif' ? 'serif' : 'sans-serif', local = LOCAL[base].font;
  return `/* ${family}: generated with Monch Font Generator. SIL Open Font License 1.1, see LICENSE.txt.
   Browsers download only the files whose unicode-range matches text on the page. */

${falls.map(f => `/* ${local}, resized to match while the font loads */
@font-face {
  font-family: "${family} Fallback";
  font-weight: ${f.css};
  src: local("${local}${f.css === 700 ? ' Bold' : ''}"), local("${local.replace(/ /g, '')}${f.css === 700 ? '-Bold' : ''}MT"), local("${local.replace(/ /g, '')}PS${f.css === 700 ? '-Bold' : ''}MT");
  size-adjust: ${f.k};
  ascent-override: ${f.up};
  descent-override: ${f.down};
  line-gap-override: ${f.gap};
}`).join('\n\n')}

${faces.map(f => `/* ${f.subset}, ${f.name} */
@font-face {
  font-family: "${family}";
  font-style: ${f.italic ? 'italic' : 'normal'};
  font-weight: ${f.css};
  font-display: swap;
  src: url("${f.path}") format("woff2");
  unicode-range: ${f.range};
}`).join('\n\n')}

:root {
  --font-${slug}: "${family}", "${family} Fallback", ${generic};
}
`;
}
const HELLO = { latin: 'The quick brown fox jumps over the lazy dog. 0123456789', cyrillic: 'Съешь ещё этих мягких французских булок, да выпей чаю', greek: 'Ξεσκεπάζω την ψυχοφθόρα βδελυγμία', arabic: 'مرحبا بالعالم', hebrew: 'שלום עולם', devanagari: 'नमस्ते दुनिया', bengali: 'ওহে বিশ্ব', gurmukhi: 'ਸਤਿ ਸ੍ਰੀ ਅਕਾਲ', gujarati: 'નમસ્તે દુનિયા', tamil: 'வணக்கம் உலகம்', telugu: 'నమస్కారం ప్రపంచం', kannada: 'ನಮಸ್ಕಾರ ಪ್ರಪಂಚ', malayalam: 'നമസ്കാരം ലോകം', sinhala: 'ආයුබෝවන් ලෝකය', thai: 'สวัสดีชาวโลก', lao: 'ສະບາຍດີຊາວໂລກ', khmer: 'សួស្តី​ពិភពលោក', myanmar: 'မင်္ဂလာပါ ကမ္ဘာလောက', georgian: 'გამარჯობა მსოფლიო', armenian: 'Բարեւ աշխարհ', ethiopic: 'ሰላም ልዑል' };
function demo(family, slug, groups, first) {
  const code = `<link rel="preload" href="/${slug}/${first}" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/${slug}/${slug}.css">

<style>
  body { font-family: var(--font-${slug}); }
</style>`.replace(/</g, '&lt;');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${family}</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="${slug}.css">
<style>
:root { color-scheme: light dark; }
body { font: 18px/1.5 var(--font-${slug}); max-width: 60rem; margin: auto; padding: 2rem 1rem; }
h1 { font-size: clamp(2.5rem, 10vw, 6rem); line-height: 1.1; margin: 0 0 2rem; }
.s { font-size: 1.75rem; margin: 0 0 1.5rem; }
pre { font: 14px/1.5 ui-monospace, monospace; overflow-x: auto; padding: 1rem; border: 1px solid; }
</style>
</head>
<body>
<h1>${family}</h1>
${groups.map(g => `<div class="s" dir="auto">${HELLO[g]}<br><b>${HELLO[g]}</b><br><i>${HELLO[g]}</i><br><b><i>${HELLO[g]}</i></b></div>`).join('\n')}
<h2>Add it to your site</h2>
<p>Copy the <b>${slug}</b> folder to the root of your site and add this to the page head:</p>
<pre>${code}</pre>
<p>The preload line is for text in Latin letters. For another main language, point it at that file in the fonts folder. Keep LICENSE.txt next to the fonts.</p>
</body>
</html>
`;
}
const licence = (family, notices) => `${family} was generated with Monch Font Generator (https://github.com/asimonchyk/monch-font-generator)
from these open fonts:

Noto fonts: Copyright 2022 The Noto Project Authors (https://github.com/notofonts)
Go Noto Universal (https://github.com/satbyy/go-noto-universal)
GNU Unifont (https://unifoundry.com/unifont/)

This Font Software is licensed under the SIL Open Font License, Version 1.1.

${notices.match(/```text\n([\s\S]*?)```/)[1]}`;

/* ---------- the whole kit ---------- */
/* read(path) returns an ArrayBuffer with one of this project's files; pack turns a TrueType part into WOFF2. */
export async function buildKit({ p, groups = [], read, progress = () => {}, pack = compress }) {
  const family = p.name, slug = family.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'font', want = new Set(['latin', ...groups]);
  const serif = p.base === 'serif', packs = [[serif ? 'p-serif' : 'p-world', false]]; if (groups.some(g => GROUPS[g][1])) packs.push([serif ? 'serif' : 'world', true]);
  const [open, notices, ...sources] = await Promise.all([read('vendor/harfbuzz-subset.wasm').then(subsetter), read('THIRD_PARTY_NOTICES.md').then(b => new TextDecoder().decode(b)), ...packs.map(([n]) => read('base/' + n + '.ttf'))]), bases = sources.map(parse);
  const list = styles(p), subs = SUBSETS.filter(s => want.has(s[0])), made = new Map(), falls = []; let n = 0;
  for (const [i, [, big]] of packs.entries()) {
    const base = bases[i], whole = open(new Uint8Array(sources[i]));
    for (const [, subset, range] of subs.filter(s => !!GROUPS[s[0]]?.[1] === big)) {
      const cps = points(range).filter(c => base.cmap.has(c)), keep = glyphsFor(base, whole, cps);
      for (const st of list) {
        const ttf = generate(base, st.p, { keep, layout: true, family, note: 'Style seed ' + p.seed + '.', bold: st.bold, weightClass: st.css });
        if (subset === 'latin' && !st.italic) falls.push({ css: st.css, ...fallback(parse(ttf.buffer), serif ? 'serif' : 'sans', st.css) });
        const font = open(ttf), part = font.cut(cps); font.free();
        made.set(subset + st.name, { subset, range, path: `fonts/${slug}-${subset}-${st.css}-${st.italic ? 'italic' : 'normal'}.woff2`, ...st, data: await pack(part) });
        progress(++n / (subs.length * list.length));
      }
    }
    whole.free();
  }
  const faces = subs.flatMap(s => list.map(st => made.get(s[1] + st.name))), shown = list.find(s => s.shown);
  const first = `fonts/${slug}-latin-400-normal.woff2`;
  const files = [[`${slug}.css`, stylesheet(family, slug, faces, falls, serif ? 'serif' : 'sans')], ['demo.html', demo(family, slug, ['latin', ...Object.keys(GROUPS).filter(g => want.has(g))], first)], ['LICENSE.txt', licence(family, notices)], ...faces.map(f => [f.path, f.data])];
  return { slug, shown: shown.name, files: files.map(([a, b]) => [`${slug}/${a}`, b]), fonts: faces.length, first: faces.find(f => f.path === first).data.length };
}

/* ---------- worker messages ---------- */
if (typeof WorkerGlobalScope !== 'undefined' && globalThis instanceof WorkerGlobalScope) {
  const read = async path => { const r = await fetch(new URL(path, import.meta.url)); if (!r.ok) throw Error('Could not load ' + path); return r.arrayBuffer(); };
  self.onmessage = async ({ data: q }) => {
    try {
      const kit = await buildKit({ p: q.p, groups: q.groups, read, progress: v => self.postMessage({ progress: v }) }), data = zip(kit.files);
      self.postMessage({ slug: kit.slug, shown: kit.shown, fonts: kit.fonts, first: kit.first, buf: data.buffer }, [data.buffer]);
    } catch (e) { self.postMessage({ error: String(e && e.message || e) }); }
  };
}
