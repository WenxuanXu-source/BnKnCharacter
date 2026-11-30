import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { ko, vi } from '../assets/js/i18n-extra.js';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const json = (p) => JSON.parse(read(p));

const meta = json('data/meta.json');
assert.match(meta.unicodeVersion, /^\d+\.\d+/);
assert.equal(meta.counts.characters, 102999, 'expected Unicode 18.0 character count');
assert.ok(meta.counts.withIds > 80000);
assert.ok(meta.counts.withVariants > 10000);
assert.equal(meta.blocks.length, meta.counts.blocks);

let overlap = null;
for (let i = 1; i < meta.blocks.length; i++) {
  if (meta.blocks[i].start <= meta.blocks[i - 1].end) overlap = [meta.blocks[i - 1], meta.blocks[i]];
}
assert.equal(overlap, null, 'block ranges must not overlap');
assert.ok(meta.blocks.some((b) => b.name === 'CJK Unified Ideographs Extension J'));

const search = json('data/search.json');
assert.equal(search.cps.length, meta.counts.characters);
const ids = search.ids.split('\u001f');
assert.equal(ids.length, search.cps.length);
const index = new Map(search.cps.map((cp, i) => [cp, i]));
assert.ok(index.has(0x6728));
assert.equal(ids[index.get(0x6c90)], '⿰氵木');

const readings = json('data/readings.json');
assert.ok(Object.keys(readings).length > 40000, 'readings should cover most CJK characters');
assert.deepEqual(readings['4E00'].p, ['yī']);
assert.deepEqual(readings['4E00'].z, ['ㄧ']);
assert.ok(readings['6728'].p.includes('mù'));
assert.ok(readings['6728'].z.includes('ㄇㄨˋ'));
assert.ok(readings['6728'].k?.length);

assert.ok(Object.keys(ko).length > 400, 'Korean dictionary should be complete');
assert.ok(Object.keys(vi).length > 400, 'Vietnamese dictionary should be complete');
for (const key of ['nav.studio', 'studio.title', 'similar.title', 'char.pinyin', 'export.sizeCheck']) {
  assert.ok(ko[key], 'Korean key missing: ' + key);
  assert.ok(vi[key], 'Vietnamese key missing: ' + key);
}

const radicals = json('data/radicals.json');
assert.ok(radicals.length >= 214);
assert.equal(radicals.find((r) => r.n === 75)?.unified, '木');

const components = json('data/components.json');
assert.ok(components.common.includes('亻'));
assert.ok(components.common.includes('氵'));
assert.ok(components.rare.length > 100);
assert.ok(components.strokes.length > 20);

const coverage = json('data/font-coverage.json');
function covers(font, cp) {
  const r = coverage.fonts[font].ranges;
  let lo = 0, hi = r.length / 2 - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cp < r[mid * 2]) hi = mid - 1;
    else if (cp > r[mid * 2 + 1]) lo = mid + 1;
    else return true;
  }
  return false;
}
for (const font of ['simhei', 'simsun', 'kaiti', 'fangsong', 'pmingliu']) {
  assert.equal(covers(font, 0x6728), true, `${font} should cover 木`);
  assert.equal(covers(font, 0x20000), false, `${font} should not cover U+20000`);
}

assert.deepEqual(json('data/public-glyphs.json'), []);
assert.ok(read('index.html').includes('character.wenxuanxu.uk'));
assert.ok(read('assets/js/app.js').includes('Wenxuan Xu’s Character'));
assert.ok(read('assets/js/app.js').includes('character.wenxuanxu.uk'));
assert.ok(read('CNAME').trim() === 'character.wenxuanxu.uk');
for (const f of ['assets/js/app.js', 'assets/js/studio.js', 'assets/js/strokeStudio.js', 'assets/js/glyphEditor.js', 'assets/js/outline.js', 'assets/js/i18n-extra.js', 'assets/css/styles.css', 'assets/css/studio.css', 'assets/vendor/hanzilookup.min.js', 'assets/vendor/mmah.json', 'data/meta.json', 'data/search.json', 'data/readings.json', 'data/font-coverage.json']) {
  assert.ok(fs.existsSync(path.join(root, f)), `missing ${f}`);
}

// every IDS string should be a well-formed IDS tree
const ARITY = new Map([...'⿰⿱⿴⿵⿶⿷⿸⿹⿺⿻⿼⿽'].map((c) => [c, 2]));
for (const c of ['⿲', '⿳']) ARITY.set(c, 3);
for (const c of ['⿾', '⿿']) ARITY.set(c, 1);
function validIds(text) {
  const chars = [...text];
  let i = 0;
  function parse() {
    if (i >= chars.length) return false;
    const ch = chars[i++];
    const arity = ARITY.get(ch);
    if (!arity) return true;
    for (let k = 0; k < arity; k++) if (!parse()) return false;
    return true;
  }
  return parse() && i === chars.length;
}
let invalid = 0;
for (const s of ids) if (s && !validIds(s)) invalid++;
assert.equal(invalid, 0, 'all bundled IDS strings should parse');

console.log(`OK · Unicode ${meta.unicodeVersion} · ${meta.counts.characters} characters · ${meta.counts.withIds} IDS · ${meta.counts.withVariants} variants`);
console.log(`OK · ${radicals.length} radicals · ${components.common.length + components.rare.length} components · ${meta.blocks.length} blocks`);
console.log('OK · font coverage reference and asset references');
