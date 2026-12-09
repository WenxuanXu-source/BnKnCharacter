#!/usr/bin/env node
/**
 * Build the public character index from Unicode UCD + Unihan + CHISE/cjkvi IDS.
 *
 * Inputs (see scripts/fetch-data.sh): Blocks.txt, UnicodeData.txt,
 * CJKRadicals.txt, Unihan_IRGSources.txt, Unihan_Variants.txt, ids.txt.
 * Output: ../data/*.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const cache = path.join(here, 'cache');
const outDir = path.resolve(here, '..', 'data');
fs.mkdirSync(outDir, { recursive: true });

const read = (name) => fs.readFileSync(path.join(cache, name), 'utf8');
const lines = (name) => read(name).split(/\r?\n/);

function parseCp(text) {
  return parseInt(text, 16);
}
function fromCp(cp) {
  return String.fromCodePoint(cp);
}

/* ---------------------------------------------------------------- blocks */
const blockLines = lines('Blocks.txt');
let unicodeVersion = 'unknown';
for (const line of blockLines) {
  const m = line.match(/^# Blocks-([\d.]+)\.txt/);
  if (m) unicodeVersion = m[1];
}
const blocks = [];
for (const line of blockLines) {
  const m = line.match(/^([0-9A-F]+)\.\.([0-9A-F]+); (.+)$/);
  if (!m) continue;
  const name = m[3].trim();
  const isUnified = /^CJK Unified Ideographs(?: Extension [A-Z]+)?$/.test(name);
  const isCompat = /^CJK Compatibility Ideographs(?: Supplement)?$/.test(name);
  if (!isUnified && !isCompat) continue;
  let id;
  if (name === 'CJK Unified Ideographs') id = 'uro';
  else if (name === 'CJK Compatibility Ideographs') id = 'compat';
  else if (name === 'CJK Compatibility Ideographs Supplement') id = 'compat-supp';
  else id = 'ext-' + name.replace(/^CJK Unified Ideographs Extension /, '').toLowerCase();
  blocks.push({ id, name, start: parseCp(m[1]), end: parseCp(m[2]), count: 0 });
}
blocks.sort((a, b) => a.start - b.start);
const blockFor = (cp) => blocks.find((b) => cp >= b.start && cp <= b.end);

/* ---------------------------------------------------------------- Unihan */
const totalStrokes = new Map();
const radicalInfo = new Map();
for (const line of lines('Unihan_IRGSources.txt')) {
  if (!line || line[0] === '#') continue;
  const [cpText, field, ...rest] = line.split('\t');
  if (!cpText.startsWith('U+')) continue;
  const cp = parseCp(cpText.slice(2));
  const value = rest.join('\t').trim();
  if (field === 'kTotalStrokes') {
    const n = parseInt(value.split(/\s+/)[0], 10);
    if (Number.isFinite(n)) totalStrokes.set(cp, n);
  } else if (field === 'kRSUnicode') {
    const m = value.match(/(-?\d+)\.(-?\d+)/);
    if (m) radicalInfo.set(cp, { radical: Math.abs(parseInt(m[1], 10)), extra: Math.abs(parseInt(m[2], 10)) });
  }
}

/* ---------------------------------------------------------------- variants */
const variants = new Map();
for (const line of lines('Unihan_Variants.txt')) {
  if (!line || line[0] === '#') continue;
  const [cpText, field, value] = line.split('\t');
  if (!cpText?.startsWith('U+')) continue;
  if (!/^k(?:Simplified|Traditional|Semantic|Z|Specialized)Variant/.test(field)) continue;
  const cp = parseCp(cpText.slice(2));
  const targets = [...value.matchAll(/U\+([0-9A-F]{4,6})/g)].map((m) => parseCp(m[1]));
  if (!targets.length) continue;
  const list = variants.get(cp) || [];
  for (const t of targets) if (t !== cp && !list.includes(t)) list.push(t);
  variants.set(cp, list.slice(0, 16));
}

/* ---------------------------------------------------------------- IDS */
const idsMap = new Map();
const idc = /[\u2FF0-\u2FFB]/;
for (const line of lines('ids.txt')) {
  if (!line || line[0] === '#') continue;
  const parts = line.split('\t');
  if (parts.length < 3 || !parts[0].startsWith('U+')) continue;
  const cp = parseCp(parts[0].slice(2));
  let ids = parts[2].trim();
  ids = ids.replace(/\[[A-Z0-9]{1,4}\]/g, '');
  if (!ids || !idc.test(ids[0])) continue;
  if (ids.includes('&') || ids.includes('？') || ids.includes('?')) continue;
  if (ids.length > 32) continue;
  idsMap.set(cp, ids);
}

/* ---------------------------------------------------------------- characters */
const allCps = new Set([...totalStrokes.keys(), ...radicalInfo.keys(), ...idsMap.keys()]);
const charCps = [...allCps].filter((cp) => blockFor(cp)).sort((a, b) => a - b);

const cps = [];
const rads = [];
const strokes = [];
const idsList = [];
for (const cp of charCps) {
  const b = blockFor(cp);
  const r = radicalInfo.get(cp);
  const s = totalStrokes.get(cp);
  if (!r && !s) continue;
  cps.push(cp);
  rads.push(r ? r.radical : 0);
  strokes.push(s || 0);
  idsList.push(idsMap.get(cp) || '');
  b.count++;
}
const US = '\u001f';
fs.writeFileSync(
  path.join(outDir, 'search.json'),
  JSON.stringify({ v: 1, cps, rad: rads, strokes, ids: idsList.join(US) })
);

/* ---------------------------------------------------------------- radicals */
const radicalNames = new Map();
let lastCp = -1;
for (const line of lines('UnicodeData.txt')) {
  const f = line.split(';');
  if (f.length < 2) continue;
  const cp = parseCp(f[0]);
  if (f[1].endsWith(', First>')) { lastCp = cp; continue; }
  if (f[1].endsWith(', Last>')) { lastCp = -1; continue; }
  if (cp >= 0x2f00 && cp <= 0x2fd5) radicalNames.set(cp, f[1]);
  if (cp >= 0x31c0 && cp <= 0x31ef) radicalNames.set(cp, f[1]);
}
const radicals = [];
for (const line of lines('CJKRadicals.txt')) {
  if (!line || line[0] === '#') continue;
  const [numText, radicalCp, unifiedCp] = line.split(';').map((x) => x.trim());
  if (!numText) continue;
  const num = parseInt(numText, 10);
  const glyph = radicalCp ? fromCp(parseCp(radicalCp)) : '';
  const unified = unifiedCp ? fromCp(parseCp(unifiedCp)) : '';
  const strokes = unified ? totalStrokes.get(parseCp(unifiedCp)) || null : null;
  radicals.push({
    n: num,
    glyph: glyph || unified,
    unified,
    strokes,
    name: radicalCp ? radicalNames.get(parseCp(radicalCp)) || '' : ''
  });
}
radicals.sort((a, b) => a.n - b.n);
fs.writeFileSync(path.join(outDir, 'radicals.json'), JSON.stringify(radicals));

/* ---------------------------------------------------------------- components */
// Component palettes present Traditional forms only; the map is curated so that
// chars which are already standard Traditional components (干里虫儿气…) stay put.
const compTrad = JSON.parse(fs.readFileSync(path.join(here, 'component-trad.json'), 'utf8'));
const trad = (c) => (Object.prototype.hasOwnProperty.call(compTrad, c) ? compTrad[c] : c);

const curatedCommon = [
  '亻','氵','扌','忄','礻','衤','辶','艹','宀','冖','刂','阝','饣','釒','訁','糹',
  '攵','牜','犭','纟','钅','讠','衤','疒','虍','罒','皿','耂','老','臣','自','至',
  '臼','舌','舛','艮','色','艸','見','角','言','谷','豆','豕','豸','貝','赤','走',
  '足','身','車','辛','辰','辵','邑','酉','釆','里','金','長','門','阜','隶','隹',
  '雨','青','非','面','革','韋','韭','音','頁','風','飛','食','首','馬','骨','高',
  '髟','鬥','鬯','鬲','鬼','魚','鳥','鹵','鹿','麥','麻','黃','黍','黑','黹','黽',
  '鼎','鼓','鼠','鼻','齊','齒','龍','龜','龠','亅','二',
  '亠','人','儿','入','八','冂','冖','凵','刀','力','勹','匕','匚','匸','十','卜',
  '卩','厂','厶','又','口','囗','土','士','夂','夊','夕','大','女','子','尢','尸',
  '屮','山','巛','工','己','巾','干','幺','广','廴','廾','弋','弓','彐','彡','彳',
  '心','戈','戶','手','支','文','斗','斤','方','无','日','曰','月','木','欠','止',
  '歹','殳','毋','比','毛','氏','气','水','火','爪','父','爻','爿','片','牙','牛',
  '犬','玄','玉','瓜','瓦','甘','生','用','田','疋','白','皮','皿','目','矛','矢',
  '石','示','禸','禾','穴','立','竹','米','糸','缶','网','羊','羽','而','耒','耳',
  '聿','肉','臼','舟','色','艸','虍','虫','血','行','衣','襾','角','谷','豆','豕',
  '豸','貝','赤','走','足','身','車','辛','辰','辵','邑','酉','釆','里','金','長',
  '門','阜','隶','隹','雨','靑','非','面','革','韋','韭','音','頁','風','飛','食',
  '首','香','馬','骨','高','髟','鬥','鬯','鬲','鬼','魚','鳥','鹵','鹿','麥','麻',
  '黃','黍','黑','黹','黽','鼎','鼓','鼠','鼻','齊','齒','龍','龜','龠'
];
const freq = new Map();
for (const ids of idsMap.values()) {
  for (const ch of ids) {
    if (idc.test(ch)) continue;
    freq.set(ch, (freq.get(ch) || 0) + 1);
  }
}
const byFreq = [...freq.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
const common = [];
for (const c of curatedCommon) {
  const t = trad(c);
  if (!common.includes(t)) common.push(t);
}
for (const c of byFreq) {
  if (common.length >= 560) break;
  const t = trad(c);
  if (!common.includes(t)) common.push(t);
}
const special = new Set();
// Prefer the unified ideograph equivalent of each radical: the Kangxi Radicals
// block itself is not covered by the five output fonts.
for (const r of radicals) {
  const ch = r.unified || r.glyph;
  if (ch) special.add(ch);
}
for (const c of byFreq.slice(560, 980)) {
  const t = trad(c);
  if (!common.includes(t)) special.add(t);
}
const rare = [...special].filter((c) => !common.includes(c));
const strokeChars = [];
for (const [cp, name] of [...radicalNames.entries()].sort((a, b) => a[0] - b[0])) {
  if (cp >= 0x31c0 && cp <= 0x31ef) strokeChars.push({ c: fromCp(cp), cp, name });
}
fs.writeFileSync(
  path.join(outDir, 'components.json'),
  JSON.stringify({ common, rare, strokes: strokeChars })
);

/* ---------------------------------------------------------------- variants */
const variantObj = {};
for (const [cp, list] of variants) {
  if (!blockFor(cp)) continue;
  variantObj[cp.toString(16).toUpperCase()] = list.map((x) => x.toString(16).toUpperCase());
}
fs.writeFileSync(path.join(outDir, 'variants.json'), JSON.stringify(variantObj));

/* ---------------------------------------------------------------- meta */
let withIds = 0;
let withVariants = 0;
let maxStrokes = 0;
for (let i = 0; i < cps.length; i++) {
  if (idsList[i]) withIds++;
  if (variantObj[cps[i].toString(16).toUpperCase()]) withVariants++;
  if (strokes[i] > maxStrokes) maxStrokes = strokes[i];
}
const meta = {
  generated: new Date().toISOString(),
  unicodeVersion,
  counts: {
    characters: cps.length,
    withRadical: rads.filter(Boolean).length,
    withIds,
    withVariants,
    maxStrokes,
    blocks: blocks.filter((b) => b.count).length,
    components: common.length + rare.length,
    radicals: radicals.length
  },
  blocks: blocks.filter((b) => b.count),
  sources: [
    {
      name: 'Unicode Character Database (Blocks, UnicodeData, CJKRadicals)',
      version: unicodeVersion,
      url: 'https://www.unicode.org/Public/UCD/latest/ucd/',
      license: 'Unicode Terms of Use',
      licenseUrl: 'https://www.unicode.org/terms_of_use.html'
    },
    {
      name: 'Unihan Database (kRSUnicode, kTotalStrokes, variants)',
      version: unicodeVersion,
      url: 'https://www.unicode.org/Public/UCD/latest/ucd/Unihan.zip',
      license: 'Unicode Terms of Use',
      licenseUrl: 'https://www.unicode.org/terms_of_use.html'
    },
    {
      name: 'CHISE IDS Database / cjkvi-ids snapshot',
      version: 'master snapshot 2026-11-30',
      url: 'https://github.com/cjkvi/cjkvi-ids',
      license: 'GPL (CHISE-derived); see README',
      licenseUrl: 'https://github.com/cjkvi/cjkvi-ids'
    }
  ]
};
fs.writeFileSync(path.join(outDir, 'meta.json'), JSON.stringify(meta, null, 2));

const kb = (f) => (fs.statSync(path.join(outDir, f)).size / 1024).toFixed(1) + ' KB';
console.log(`Unicode ${unicodeVersion}: ${cps.length} characters, ${withIds} with IDS, ${withVariants} with variants.`);
console.log('Wrote search.json', kb('search.json'), '| variants.json', kb('variants.json'), '| components.json', kb('components.json'), '| radicals.json', kb('radicals.json'));
