#!/usr/bin/env node
/**
 * Generate reference cmap coverage for the five standard Windows CJK fonts.
 * No glyph outlines or font files are copied: only the set of code points.
 * Usage: node scripts/build-font-coverage.mjs [fontDir]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const outFile = path.resolve(here, '..', 'data', 'font-coverage.json');
const fontDir = process.argv[2] || 'C:/Windows/Fonts';

const MAP = [
  { id: 'simhei', file: 'simhei.ttf', family: 'SimHei' },
  { id: 'simsun', file: 'simsun.ttc', family: 'SimSun' },
  { id: 'kaiti', file: 'simkai.ttf', family: 'KaiTi' },
  { id: 'fangsong', file: 'simfang.ttf', family: 'FangSong' },
  { id: 'pmingliu', file: 'mingliu.ttc', family: 'PMingLiU' }
];

function readTag(dv, o) {
  return String.fromCharCode(dv.getUint8(o), dv.getUint8(o + 1), dv.getUint8(o + 2), dv.getUint8(o + 3));
}
function parseF12(dv, off, set, is13) {
  const n = dv.getUint32(off + 12);
  for (let i = 0; i < n; i++) {
    const g = off + 16 + i * 12;
    const s = dv.getUint32(g), e = dv.getUint32(g + 4), gid = dv.getUint32(g + 8);
    if (e - s > 0x20000) continue;
    if (is13) { if (gid !== 0) set.add(s); }
    else for (let c = s; c <= e; c++) if (gid + (c - s) !== 0) set.add(c);
  }
}
function parseF4(dv, off, set) {
  const segX2 = dv.getUint16(off + 6), seg = segX2 / 2;
  const endOff = off + 14, startOff = endOff + segX2 + 2, deltaOff = startOff + segX2, rangeOff = deltaOff + segX2;
  for (let i = 0; i < seg; i++) {
    const end = dv.getUint16(endOff + i * 2), start = dv.getUint16(startOff + i * 2);
    const delta = dv.getInt16(deltaOff + i * 2), ro = dv.getUint16(rangeOff + i * 2);
    if (start === 0xffff) continue;
    for (let c = start; c <= end; c++) {
      let gid;
      if (ro === 0) gid = (c + delta) & 0xffff;
      else {
        const gi = rangeOff + i * 2 + ro + (c - start) * 2;
        if (gi + 2 > dv.byteLength) continue;
        gid = dv.getUint16(gi);
        if (gid !== 0) gid = (gid + delta) & 0xffff;
      }
      if (gid !== 0) set.add(c);
    }
  }
}
function parseCmap(dv, off, set) {
  const n = dv.getUint16(off + 2);
  for (let i = 0; i < n; i++) {
    const rec = off + 4 + i * 8;
    const p = dv.getUint16(rec), e = dv.getUint16(rec + 2);
    if (!(p === 3 && (e === 1 || e === 10)) && p !== 0) continue;
    const so = off + dv.getUint32(rec + 4);
    const f = dv.getUint16(so);
    if (f === 4) parseF4(dv, so, set);
    else if (f === 12) parseF12(dv, so, set, false);
    else if (f === 13) parseF12(dv, so, set, true);
  }
}
function coverage(file) {
  const buf = fs.readFileSync(file);
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const set = new Set();
  let offsets = [0];
  if (readTag(dv, 0) === 'ttcf') {
    const n = dv.getUint32(8);
    offsets = [];
    for (let i = 0; i < n; i++) offsets.push(dv.getUint32(12 + i * 4));
  }
  for (const base of offsets) {
    const nt = dv.getUint16(base + 4);
    for (let i = 0; i < nt; i++) {
      const rec = base + 12 + i * 16;
      if (readTag(dv, rec) === 'cmap') parseCmap(dv, dv.getUint32(rec + 8), set);
    }
  }
  return set;
}
function toRanges(cps) {
  const sorted = [...cps].sort((a, b) => a - b);
  const ranges = [];
  let start = sorted[0], prev = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === prev + 1) { prev = sorted[i]; continue; }
    ranges.push([start, prev]);
    start = prev = sorted[i];
  }
  if (start != null) ranges.push([start, prev]);
  return ranges;
}

const out = { generated: new Date().toISOString(), platform: 'Windows reference fonts', fonts: {} };
for (const f of MAP) {
  const file = path.join(fontDir, f.file);
  if (!fs.existsSync(file)) { console.warn('missing', file); continue; }
  const set = coverage(file);
  const stat = fs.statSync(file);
  out.fonts[f.id] = {
    family: f.family,
    file: f.file,
    bytes: stat.size,
    codepoints: set.size,
    ranges: toRanges(set).flat()
  };
  console.log(f.id, set.size, 'codepoints', out.fonts[f.id].ranges.length / 2, 'ranges');
}
fs.writeFileSync(outFile, JSON.stringify(out));
console.log('wrote', outFile, (fs.statSync(outFile).size / 1024).toFixed(1), 'KB');
