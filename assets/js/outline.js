/*
 * Glyph outlines for editing and vector export.
 *
 * Preferred path: read the installed font file through the Local Font Access
 * API and parse its TrueType `glyf` table, which gives exact contours.
 * Fallback: rasterise the glyph in the browser and trace the bitmap, so
 * editing still works on browsers without font-file access (Safari, Firefox).
 */
import { FONT_BY_ID, enableExactFontAccess, isExactEnabled, fontStack, ensureWebFont } from './fonts.js';

const fontCache = new Map();
const glyphCache = new Map();
document.addEventListener('bnkc-fontload', () => glyphCache.clear());

function readTag(dv, off) {
  return String.fromCharCode(dv.getUint8(off), dv.getUint8(off + 1), dv.getUint8(off + 2), dv.getUint8(off + 3));
}

function findTable(dv, base, tag) {
  const num = dv.getUint16(base + 4);
  for (let i = 0; i < num; i++) {
    const rec = base + 12 + i * 16;
    if (readTag(dv, rec) === tag) return { off: dv.getUint32(rec + 8), len: dv.getUint32(rec + 12) };
  }
  return null;
}

function parseCmap(dv, off) {
  const map = new Map();
  const n = dv.getUint16(off + 2);
  for (let i = 0; i < n; i++) {
    const rec = off + 4 + i * 8;
    const platform = dv.getUint16(rec);
    const encoding = dv.getUint16(rec + 2);
    const sub = off + dv.getUint32(rec + 4);
    if (!(platform === 3 && (encoding === 1 || encoding === 10)) && platform !== 0) continue;
    const format = dv.getUint16(sub);
    try {
      if (format === 4) {
        const segX2 = dv.getUint16(sub + 6);
        const seg = segX2 / 2;
        const endOff = sub + 14;
        const startOff = endOff + segX2 + 2;
        const deltaOff = startOff + segX2;
        const rangeOff = deltaOff + segX2;
        for (let s = 0; s < seg; s++) {
          const end = dv.getUint16(endOff + s * 2);
          const start = dv.getUint16(startOff + s * 2);
          if (start === 0xffff) continue;
          const delta = dv.getInt16(deltaOff + s * 2);
          const ro = dv.getUint16(rangeOff + s * 2);
          for (let c = start; c <= end; c++) {
            let gid;
            if (ro === 0) gid = (c + delta) & 0xffff;
            else {
              const gi = rangeOff + s * 2 + ro + (c - start) * 2;
              if (gi + 2 > dv.byteLength) continue;
              gid = dv.getUint16(gi);
              if (gid !== 0) gid = (gid + delta) & 0xffff;
            }
            if (gid) map.set(c, gid);
          }
        }
      } else if (format === 12) {
        const groups = dv.getUint32(sub + 12);
        for (let g = 0; g < groups; g++) {
          const go = sub + 16 + g * 12;
          const start = dv.getUint32(go);
          const end = Math.min(dv.getUint32(go + 4), start + 0x20000);
          const gid = dv.getUint32(go + 8);
          for (let c = start; c <= end; c++) if (gid + (c - start)) map.set(c, gid + (c - start));
        }
      }
    } catch {}
  }
  return map;
}

function parseFont(buffer) {
  const dv = new DataView(buffer);
  if (dv.byteLength < 12) throw new Error('Font too small');
  let base = 0;
  if (readTag(dv, 0) === 'ttcf') {
    const count = dv.getUint32(8);
    if (!count) throw new Error('Empty font collection');
    base = dv.getUint32(12);
  }
  const head = findTable(dv, base, 'head');
  const maxp = findTable(dv, base, 'maxp');
  const loca = findTable(dv, base, 'loca');
  const glyf = findTable(dv, base, 'glyf');
  const hhea = findTable(dv, base, 'hhea');
  const hmtx = findTable(dv, base, 'hmtx');
  const cmap = findTable(dv, base, 'cmap');
  const cff = findTable(dv, base, 'CFF ');
  if (!head || !maxp || !loca || !glyf || !cmap) {
    throw new Error(cff ? 'CFF font (no glyf table)' : 'Unsupported font format');
  }
  const unitsPerEm = dv.getUint16(head.off + 18);
  const indexToLoc = dv.getInt16(head.off + 50);
  const numGlyphs = dv.getUint16(maxp.off + 4);
  const ascender = hhea ? dv.getInt16(hhea.off + 4) : Math.round(unitsPerEm * 0.88);
  const descender = hhea ? dv.getInt16(hhea.off + 6) : Math.round(unitsPerEm * 0.12);
  const locaOffsets = new Uint32Array(numGlyphs + 1);
  for (let i = 0; i <= numGlyphs; i++) {
    locaOffsets[i] = indexToLoc
      ? dv.getUint32(loca.off + i * 4)
      : dv.getUint16(loca.off + i * 2) * 2;
  }
  return {
    dv, base, unitsPerEm, numGlyphs, ascender, descender, locaOffsets,
    glyfOff: glyf.off, cmap: parseCmap(dv, cmap.off), hmtx: hmtx?.off ?? null
  };
}

function glyphContours(font, gid, depth = 0) {
  const { dv } = font;
  if (gid < 0 || gid >= font.numGlyphs || depth > 8) return [];
  const start = font.glyfOff + font.locaOffsets[gid];
  const end = font.glyfOff + font.locaOffsets[gid + 1];
  if (end <= start) return [];
  let p = start;
  const nContours = dv.getInt16(p);
  p += 10;
  if (nContours === 0) return [];
  if (nContours > 0) {
    const ends = [];
    for (let i = 0; i < nContours; i++) { ends.push(dv.getUint16(p)); p += 2; }
    const pts = ends[ends.length - 1] + 1;
    const insLen = dv.getUint16(p); p += 2 + insLen;
    const flags = [];
    while (flags.length < pts) {
      const f = dv.getUint8(p++);
      flags.push(f);
      if (f & 8) {
        let repeat = dv.getUint8(p++);
        while (repeat-- > 0 && flags.length < pts) flags.push(f);
      }
    }
    const xs = [];
    let x = 0;
    for (const f of flags) {
      if (f & 2) {
        const v = dv.getUint8(p++);
        x += (f & 16) ? v : -v;
      } else if (!(f & 16)) {
        x += dv.getInt16(p); p += 2;
      }
      xs.push(x);
    }
    const ys = [];
    let y = 0;
    for (const f of flags) {
      if (f & 4) {
        const v = dv.getUint8(p++);
        y += (f & 32) ? v : -v;
      } else if (!(f & 32)) {
        y += dv.getInt16(p); p += 2;
      }
      ys.push(y);
    }
    const contours = [];
    let first = 0;
    for (const last of ends) {
      const contour = [];
      for (let i = first; i <= last; i++) contour.push({ x: xs[i], y: ys[i], on: !!(flags[i] & 1) });
      contours.push(contour);
      first = last + 1;
    }
    return contours;
  }
  // composite
  const contours = [];
  let more = true;
  let q = p;
  while (more) {
    const flags = dv.getUint16(q); q += 2;
    const child = dv.getUint16(q); q += 2;
    let dx = 0, dy = 0;
    if (flags & 0x0001) {
      dx = dv.getInt16(q); dy = dv.getInt16(q + 2); q += 4;
    } else {
      dx = dv.getInt8(q); dy = dv.getInt8(q + 1); q += 2;
    }
    let a = 1, b = 0, c = 0, d = 1;
    if (flags & 0x0008) { a = d = dv.getInt16(q) / 16384; q += 2; }
    else if (flags & 0x0040) { a = dv.getInt16(q) / 16384; d = dv.getInt16(q + 2) / 16384; q += 4; }
    else if (flags & 0x0080) {
      a = dv.getInt16(q) / 16384; b = dv.getInt16(q + 2) / 16384;
      c = dv.getInt16(q + 4) / 16384; d = dv.getInt16(q + 6) / 16384; q += 8;
    }
    if (flags & 0x0002) {
      // point matching: rare in CJK; approximate by ignoring
    }
    const sub = glyphContours(font, child, depth + 1);
    for (const contour of sub) contours.push(contour.map((pt) => ({ x: a * pt.x + c * pt.y + dx, y: b * pt.x + d * pt.y + dy, on: pt.on })));
    more = !!(flags & 0x0020);
  }
  return contours;
}

function contoursToPath(contours, transform) {
  const fmt = (v) => Math.round(v * 1000) / 1000;
  const parts = [];
  for (const contour of contours) {
    if (contour.length < 2) continue;
    const pts = contour.map((p) => transform(p));
    let start = pts.findIndex((p) => p.on);
    let ordered;
    if (start < 0) {
      const last = pts[pts.length - 1];
      const first = pts[0];
      ordered = [{ x: (last.x + first.x) / 2, y: (last.y + first.y) / 2, on: true }, ...pts];
    } else {
      ordered = [...pts.slice(start), ...pts.slice(0, start)];
    }
    let d = `M ${fmt(ordered[0].x)} ${fmt(ordered[0].y)}`;
    const seq = ordered.slice(1).concat([{ ...ordered[0], on: true }]);
    let k = 0;
    while (k < seq.length) {
      const cur = seq[k];
      if (cur.on) {
        d += ` L ${fmt(cur.x)} ${fmt(cur.y)}`;
        k++;
      } else {
        const next = seq[k + 1];
        if (!next) break;
        if (next.on) {
          d += ` Q ${fmt(cur.x)} ${fmt(cur.y)} ${fmt(next.x)} ${fmt(next.y)}`;
          k += 2;
        } else {
          d += ` Q ${fmt(cur.x)} ${fmt(cur.y)} ${fmt((cur.x + next.x) / 2)} ${fmt((cur.y + next.y) / 2)}`;
          k++;
        }
      }
    }
    d += ' Z';
    parts.push(d);
  }
  return parts;
}

/* ---------------------------------------------------------------- tracing fallback */
function rasterContours(ch, fontId, bold) {
  const side = 768;
  const canvas = document.createElement('canvas');
  canvas.width = side;
  canvas.height = side;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.clearRect(0, 0, side, side);
  ctx.fillStyle = '#000';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `${bold ? '700' : '400'} ${Math.round(side * 0.9)}px ${fontStack(fontId, 'serif')}`;
  ctx.fillText(ch, side / 2, side / 2);
  const data = ctx.getImageData(0, 0, side, side).data;
  const alpha = new Uint8Array(side * side);
  for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
  const loops = traceAlphaMask(alpha, side, side).map((loop) => loop.map((p) => ({ x: p.x / side, y: p.y / side })));
  return orientLoops(loops)
    .map((loop) => rdp(loop, 0.0006))
    .filter((loop) => loop.length >= 4);
}

/**
 * Marching-squares contour extraction for an alpha mask (0-255).
 * Returns closed loops in pixel coordinates.
 */
export function traceAlphaMask(alphaValues, width, height, threshold = 127) {
  const thr = threshold;
  const alpha = (x, y) => (x < 0 || y < 0 || x >= width || y >= height ? 0 : alphaValues[y * width + x]);
  const segs = [];
  const interpolate = (x1, y1, x2, y2) => {
    const a1 = alpha(x1, y1), a2 = alpha(x2, y2);
    const t = (thr - a1) / ((a2 - a1) || 1);
    return [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t];
  };
  for (let y = 0; y < height - 1; y++) {
    for (let x = 0; x < width - 1; x++) {
      const tl = alpha(x, y) > thr ? 1 : 0;
      const tr = alpha(x + 1, y) > thr ? 1 : 0;
      const br = alpha(x + 1, y + 1) > thr ? 1 : 0;
      const bl = alpha(x, y + 1) > thr ? 1 : 0;
      const idx = tl | (tr << 1) | (br << 2) | (bl << 3);
      if (idx === 0 || idx === 15) continue;
      const top = () => interpolate(x, y, x + 1, y);
      const right = () => interpolate(x + 1, y, x + 1, y + 1);
      const bottom = () => interpolate(x + 1, y + 1, x, y + 1);
      const left = () => interpolate(x, y + 1, x, y);
      switch (idx) {
        case 1: segs.push([left(), top()]); break;
        case 2: segs.push([top(), right()]); break;
        case 3: segs.push([left(), right()]); break;
        case 4: segs.push([right(), bottom()]); break;
        case 5: segs.push([left(), top()], [right(), bottom()]); break;
        case 6: segs.push([top(), bottom()]); break;
        case 7: segs.push([left(), bottom()]); break;
        case 8: segs.push([bottom(), left()]); break;
        case 9: segs.push([top(), bottom()]); break;
        case 10: segs.push([top(), right()], [bottom(), left()]); break;
        case 11: segs.push([right(), bottom()]); break;
        case 12: segs.push([right(), left()]); break;
        case 13: segs.push([top(), right()]); break;
        case 14: segs.push([left(), top()]); break;
        default: break;
      }
    }
  }
  const key = (p) => `${Math.round(p[0] * 16)},${Math.round(p[1] * 16)}`;
  const incident = new Map();
  segs.forEach((s, i) => {
    for (const p of s) {
      const k = key(p);
      if (!incident.has(k)) incident.set(k, []);
      incident.get(k).push(i);
    }
  });
  const used = new Uint8Array(segs.length);
  const loops = [];
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const pts = [segs[i][0], segs[i][1]];
    const startKey = key(segs[i][0]);
    let guard = 0;
    while (guard++ < 50000) {
      const end = pts[pts.length - 1];
      if (key(end) === startKey) break;
      const cands = incident.get(key(end)) || [];
      let next = -1;
      for (const j of cands) if (!used[j]) { next = j; break; }
      if (next < 0) break;
      used[next] = 1;
      const s = segs[next];
      pts.push(key(s[0]) === key(end) ? s[1] : s[0]);
    }
    if (pts.length >= 8 && key(pts[pts.length - 1]) === startKey) {
      loops.push(pts.slice(0, -1).map(([x, y]) => ({ x, y })));
    }
  }
  return loops;
}

function polygonArea(loop) {
  let a = 0;
  for (let i = 0; i < loop.length; i++) {
    const p = loop[i];
    const q = loop[(i + 1) % loop.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

function pointInLoop(pt, loop) {
  let inside = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const a = loop[i], b = loop[j];
    if ((a.y > pt.y) !== (b.y > pt.y) && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y || 1e-9) + a.x) inside = !inside;
  }
  return inside;
}

// Bitmap tracing returns closed boundaries without a guaranteed winding.
// Outer boundaries run clockwise, holes counter-clockwise, so the glyph fills
// with the non-zero rule and enclosed counters remain empty.
export function orientLoops(loops) {
  const depths = loops.map((loop, i) => {
    const pt = loop[0];
    let depth = 0;
    for (let j = 0; j < loops.length; j++) {
      if (i !== j && pointInLoop(pt, loops[j])) depth++;
    }
    return depth;
  });
  return loops.map((loop, i) => {
    const area = polygonArea(loop);
    const wantPositive = depths[i] % 2 === 0;
    return (area >= 0) === wantPositive ? loop : loop.slice().reverse();
  });
}

export function smoothen(points) {
  if (points.length < 6) return points;
  const out = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const n = points[(i + 1) % points.length];
    out.push({ x: p.x * 0.75 + n.x * 0.25, y: p.y * 0.75 + n.y * 0.25 });
    out.push({ x: p.x * 0.25 + n.x * 0.75, y: p.y * 0.25 + n.y * 0.75 });
  }
  return out;
}

export function rdp(points, eps) {
  if (points.length < 5) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let maxD = 0, idx = -1;
    const p0 = points[a], p1 = points[b];
    const dx = p1.x - p0.x, dy = p1.y - p0.y;
    const len = Math.hypot(dx, dy) || 1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs(dy * (points[i].x - p0.x) - dx * (points[i].y - p0.y)) / len;
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > eps && idx > 0) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

function loopToPath(loop) {
  if (!loop.length) return '';
  const fmt = (v) => Math.round(v * 1000) / 1000;
  return `M ${loop.map((p) => `${fmt(p.x)} ${fmt(p.y)}`).join(' L ')} Z`;
}

/* ---------------------------------------------------------------- public API */
export function outlineSupported() {
  return typeof window !== 'undefined';
}

export async function ensureOutlineFontAccess() {
  if (!isExactEnabled()) {
    try { await enableExactFontAccess(); } catch { return false; }
  }
  return isExactEnabled();
}

async function loadFontBytes(fontId) {
  const font = FONT_BY_ID.get(fontId);
  if (!font) return null;
  let list = null;
  try {
    if (!isExactEnabled()) await enableExactFontAccess();
    list = await window.queryLocalFonts();
  } catch { return null; }
  if (!list) return null;
  const norm = (s) => String(s || '').toLowerCase().replace(/[\s\-_]/g, '');
  const names = new Set(font.aliases.map(norm));
  const found = list.filter((f) => names.has(norm(f.family)) || names.has(norm(f.fullName)) || names.has(norm(f.postscriptName)));
  if (!found.length) return null;
  found.sort((a, b) => (/regular|normal/i.test(a.style) ? 0 : 1) - (/regular|normal/i.test(b.style) ? 0 : 1));
  try {
    const blob = await found[0].blob();
    return await blob.arrayBuffer();
  } catch { return null; }
}

async function getFont(fontId) {
  if (fontCache.has(fontId)) {
    const cached = fontCache.get(fontId);
    return cached instanceof Promise ? cached : cached;
  }
  const promise = (async () => {
    const buf = await loadFontBytes(fontId);
    if (!buf) return null;
    try { return parseFont(buf); } catch (err) { console.warn('outline: font parse failed', fontId, err); return null; }
  })();
  fontCache.set(fontId, promise);
  return promise;
}

function glyfResult(font, ch) {
  const gid = font.cmap.get(ch.codePointAt(0));
  if (gid == null) return null;
  const contours = glyphContours(font, gid);
  if (!contours.length) return null;
  const upem = font.unitsPerEm;
  // CJK fonts use a full-width em square; normalise to 0..1 with the
  // baseline at 0.88em so components keep their typographic position.
  const asc = 0.88 * upem;
  const paths = contoursToPath(contours, (p) => ({ x: p.x / upem, y: (asc - p.y) / upem, on: p.on }));
  return { paths, weight: 0, source: 'glyf', em: { asc: 0.88, desc: 0.12 }, gid, contours: contours.length, upem };
}

/**
 * Return the glyph as outlines in em-box coordinates (0..1 both axes).
 * `strokes` are individual contours; `source` is 'glyf' or 'trace'.
 */
export async function glyphOutlines(fontId, ch, { bold = false } = {}) {
  const key = `${fontId}|${ch}|${bold ? 1 : 0}`;
  if (glyphCache.has(key)) return glyphCache.get(key);
  const font = await getFont(fontId);
  if (font) {
    const res = glyfResult(font, ch);
    if (res) {
      glyphCache.set(key, res);
      return res;
    }
  }
  await ensureWebFont(fontId).catch(() => {});
  const loops = rasterContours(ch, fontId, bold);
  const res = {
    paths: loops.map(loopToPath).filter(Boolean),
    weight: 0,
    source: 'trace',
    em: { asc: 0.86, desc: 0.14 }
  };
  glyphCache.set(key, res);
  return res;
}

export function clearOutlineCache() {
  fontCache.clear();
  glyphCache.clear();
}
