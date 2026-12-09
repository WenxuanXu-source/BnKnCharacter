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
for (const key of ['nav.studio', 'nav.bang', 'studio.title', 'similar.title', 'char.pinyin', 'export.sizeCheck', 'wd.title', 'wd.kangxi']) {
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

const bangLib = json('data/bang-components.json');
assert.equal(bangLib.schema, 1);
const bangKeys = Object.keys(bangLib.components);
assert.equal(bangKeys.length, bangLib.total, 'bang total should count components');
assert.ok(bangLib.total > 9000, 'component library should be exhaustive');
assert.ok(bangLib.roots > 80000, 'roots should count decomposed source characters');
assert.ok(bangKeys.every((k) => [...k].length === 1), 'bang components must be single characters');
for (const [ch, v] of Object.entries(bangLib.components)) {
  assert.ok(Array.isArray(v) && v.length === 2, `bad bang entry: ${ch}`);
}
assert.ok(bangLib.components['一'][0] > 40000, '一 should be the most frequent component');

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
for (const f of ['assets/js/app.js', 'assets/js/bang.js', 'assets/js/studio.js', 'assets/js/strokeStudio.js', 'assets/js/glyphEditor.js', 'assets/js/outline.js', 'assets/js/i18n-extra.js', 'assets/css/styles.css', 'assets/css/studio.css', 'assets/css/bang.css', 'assets/css/bang-fonts.css', 'assets/fonts/bang-a.woff2', 'assets/fonts/bang-b.woff2', 'assets/fonts/bang-c.woff2', 'assets/fonts/bang-d.woff2', 'assets/vendor/hanzilookup.min.js', 'assets/vendor/mmah.json', 'data/meta.json', 'data/search.json', 'data/readings.json', 'data/bang-components.json', 'data/font-coverage.json']) {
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

/* ---------------------------------------------------------------- word data (字源/訓詁) */
const wdIndex = json('data/worddata/index.json');
assert.equal(wdIndex.schema, 1);
assert.equal(wdIndex.sources.length, 22, 'expected 22 attributed sources');
assert.ok(wdIndex.counts.chars > 20000, 'word data should cover most common characters');
assert.ok(Array.isArray(wdIndex.scriptOrder) && wdIndex.scriptOrder.includes('oracle'));
for (const id of ['shuowen', 'duan', 'seal', 'yupian', 'guangyun', 'kangxi', 'erya', 'shiming', 'fangyan', 'xichuan', 'leipian', 'jijun', 'longkan', 'hongwu', 'yunhui', 'wujing', 'ganlu', 'piya', 'eryayi']) {
  assert.ok(wdIndex.sources.some((s) => s.id === id), `missing source ${id}`);
}

for (const page of fs.readdirSync(path.join(root, 'data/worddata'))) {
  if (!/^[0-9a-f]{4}\.json$/.test(page)) continue;
  const base = parseInt(page.slice(0, 4), 16);
  const shard = json(`data/worddata/${page}`);
  for (const [ch, e] of Object.entries(shard)) {
    const cp = ch.codePointAt(0);
    assert.ok(cp >= base && cp <= base + 0xff, `${ch} must live in shard ${page}`);
    if (e.sw) assert.ok(e.sw.exp, `${ch} shuowen entry should have explanation`);
    if (e.sw?.sealimg) assert.ok(fs.existsSync(path.join(root, `assets/seal/${e.sw.sealimg}.png`)), `missing seal png for ${ch}`);
    if (e.swv?.sealimg) assert.ok(fs.existsSync(path.join(root, `assets/seal/${e.swv.sealimg}.png`)), `missing variant seal png for ${ch}`);
    if (e.gl) {
      for (const [script, arr] of Object.entries(e.gl)) {
        assert.ok(['oracle', 'bronze', 'seal', 'bigseal', 'silk', 'slip', 'ancient', 'clerical', 'liushutong', 'kaishu'].includes(script), `unknown script ${script}`);
        for (const rec of arr) assert.ok(fs.existsSync(path.join(root, `assets/glyphs/${rec.f}`)), `missing glyph ${rec.f}`);
      }
    }
    if (e.dicts?.guangyun) {
      for (const r of e.dicts.guangyun) assert.ok(r.rh && r.tone, `${ch} guangyun entry needs rhyme+tone`);
    }
  }
}
const wdYi = json('data/worddata/4e00.json');
assert.ok(wdYi['一']?.sw?.exp.includes('惟初太始'), '一 should carry the Shuowen definition');
const wdTian = json('data/worddata/5900.json');
assert.ok(wdTian['天']?.sw?.duan?.length, '天 should include Duan Yucai commentary');
assert.ok(wdTian['天']?.dicts?.yupian?.length, '天 should appear in Yupian');

console.log(`OK · Unicode ${meta.unicodeVersion} · ${meta.counts.characters} characters · ${meta.counts.withIds} IDS · ${meta.counts.withVariants} variants`);
console.log(`OK · ${radicals.length} radicals · ${components.common.length + components.rare.length} components · ${meta.blocks.length} blocks`);
console.log('OK · font coverage reference and asset references');
