import { $, $$, el, esc, toast, svgIcon, uid, clamp, confirmDialog, storage, cpHex } from './util.js';
import { t, strokeLabel } from './i18n.js';
import { openOutputPanel } from './outputModal.js';

const SIZE = 1000;
const PAPER = '#fbf7ee';

const TYPES = [
  { id: 'heng', family: 'h' }, { id: 'shu', family: 'v' }, { id: 'pie', family: 'd' }, { id: 'na', family: 'd' },
  { id: 'dian', family: 'd' }, { id: 'ti', family: 'd' }, { id: 'zhe', family: 'm' }, { id: 'wangou', family: 'v' },
  { id: 'shugou', family: 'v' }, { id: 'henggou', family: 'h' }, { id: 'hengzhe', family: 'm' },
  { id: 'shuzhe', family: 'm' }, { id: 'piezhe', family: 'm' }, { id: 'piedian', family: 'm' },
  { id: 'hengpie', family: 'm' }, { id: 'hengzhegou', family: 'm' }, { id: 'shuxiegou', family: 'v' },
  { id: 'shuwangou', family: 'v' }, { id: 'complex', family: 'm' }
];
const TYPE_BY_ID = new Map(TYPES.map((x) => [x.id, x]));

const STYLE = {
  simhei: { h: 1.0, v: 1.0, d: 0.95, flare: 0.0, round: 0.08, serif: false, brush: false },
  simsun: { h: 0.55, v: 1.0, d: 0.8, flare: 0.75, round: 0.0, serif: true, brush: false },
  kaiti: { h: 0.8, v: 0.98, d: 0.82, flare: 0.22, round: 0.5, serif: false, brush: true },
  fangsong: { h: 0.6, v: 0.84, d: 0.68, flare: 0.38, round: 0.05, serif: false, brush: false },
  pmingliu: { h: 0.45, v: 0.96, d: 0.74, flare: 0.85, round: 0.0, serif: true, brush: false }
};
const FONT_ORDER = ['simhei', 'simsun', 'kaiti', 'fangsong', 'pmingliu'];

/* ---------------------------------------------------------------- geometry helpers */
function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
function lerp(a, b, t) { return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }; }
function totalLength(points) {
  let n = 0;
  for (let i = 1; i < points.length; i++) n += dist(points[i - 1], points[i]);
  return n;
}
function resample(points, step) {
  if (points.length < 2) return points.slice();
  const out = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const d = dist(a, b);
    if (d < 1e-6) continue;
    let cursor = step;
    while (cursor < d) {
      out.push(lerp(a, b, cursor / d));
      cursor += step;
    }
    out.push(b);
  }
  return out;
}
function rdp(points, eps) {
  if (points.length <= 2) return points.slice();
  const first = points[0], last = points[points.length - 1];
  let maxD = 0, idx = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const d = distToSegment(points[i], first, last);
    if (d > maxD) { maxD = d; idx = i; }
  }
  if (maxD > eps) {
    const left = rdp(points.slice(0, idx + 1), eps);
    const right = rdp(points.slice(idx), eps);
    return left.slice(0, -1).concat(right);
  }
  return [first, last];
}
function distToSegment(p, a, b) {
  const l2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
  if (!l2) return dist(p, a);
  let t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / l2;
  t = clamp(t, 0, 1);
  return Math.hypot(p.x - (a.x + t * (b.x - a.x)), p.y - (a.y + t * (b.y - a.y)));
}
function segDir(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  if (Math.abs(dx) > 1.7 * Math.abs(dy)) return dx >= 0 ? 'R' : 'L';
  if (Math.abs(dy) > 1.7 * Math.abs(dx)) return dy >= 0 ? 'D' : 'U';
  if (dx >= 0) return dy >= 0 ? 'DR' : 'UR';
  return dy >= 0 ? 'DL' : 'UL';
}
function isH(d) { return d === 'R' || d === 'L'; }
function isV(d) { return d === 'D' || d === 'U'; }
function isDown(d) { return d === 'DL' || d === 'DR' || d === 'D'; }

/* ---------------------------------------------------------------- recognition */
export function recognize(raw) {
  const pts = resample(raw, 6);
  const len = totalLength(pts);
  if (pts.length < 2 || len < 38) return { type: 'dian', auto: true };
  const start = pts[0], end = pts[pts.length - 1];
  const size = Math.max(end.x - start.x, end.y - start.y, 40);
  const keys = rdp(pts, Math.max(7, size * 0.07));
  const dirs = [];
  for (let i = 1; i < keys.length; i++) dirs.push(segDir(keys[i - 1], keys[i]));
  const overall = segDir(start, end);
  const mainLen = totalLength(keys);
  const lastSeg = keys.length > 1 ? dist(keys[keys.length - 2], keys[keys.length - 1]) : 0;
  const last = dirs[dirs.length - 1];
  const hook = last && (last === 'U' || last === 'UL' || last === 'UR') && lastSeg < mainLen * 0.4 && mainLen > 50;
  const dirsNoHook = hook ? dirs.slice(0, -1) : dirs;

  if (hook) {
    const base = dirsNoHook;
    if (base.length === 1 && isH(base[0])) return { type: 'henggou', auto: true };
    if (base.length === 1 && isV(base[0])) return { type: last === 'UR' ? 'shuwangou' : 'shugou', auto: true };
    if (base.length >= 2) {
      if (isH(base[0]) && isV(base[1])) return { type: 'hengzhegou', auto: true };
      if (isV(base[0]) && isH(base[1])) return { type: 'shuwangou', auto: true };
      if (isV(base[0]) && base[1].startsWith('D')) return { type: 'shuxiegou', auto: true };
      return { type: 'hengzhegou', auto: true };
    }
    return { type: isV(overall) ? 'shugou' : 'henggou', auto: true };
  }

  if (keys.length >= 3 && dirs.length >= 2) {
    const d1 = dirs[0], d2 = dirs[1], d3 = dirs[2];
    if (isH(d1) && isV(d2)) {
      if (dirs.length >= 3 && isH(d3)) return { type: 'hengzhegou', auto: true };
      return { type: 'hengzhe', auto: true };
    }
    if (isV(d1) && isH(d2)) return { type: 'shuzhe', auto: true };
    if (d1 === 'DL' && isH(d2)) return { type: 'piezhe', auto: true };
    if (isH(d1) && d2 === 'DL') return { type: 'hengpie', auto: true };
    if (d1 === 'DL' && d2 === 'DL' && dirs.length >= 2) return { type: 'piedian', auto: true };
    if (isV(d1) && (d2 === 'DR' || d2 === 'UR')) return { type: 'shuwangou', auto: true };
  }

  if (dirs.length === 2) {
    const [a, b] = dirs;
    if (isH(a) && isV(b)) return { type: 'hengzhe', auto: true };
    if (isV(a) && isH(b)) return { type: 'shuzhe', auto: true };
    if (a === 'DL' && isH(b)) return { type: 'piezhe', auto: true };
    if (isH(a) && b === 'DL') return { type: 'hengpie', auto: true };
  }

  // smooth curve ending upwards: curved hook
  let turn = 0;
  for (let i = 2; i < pts.length; i++) {
    const a1 = Math.atan2(pts[i - 1].y - pts[i - 2].y, pts[i - 1].x - pts[i - 2].x);
    const a2 = Math.atan2(pts[i].y - pts[i - 1].y, pts[i].x - pts[i - 1].x);
    let d = a2 - a1;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    turn += Math.abs(d);
  }
  if (turn > 2.4 && isV(overall)) return { type: 'wangou', auto: true };

  if (overall === 'R' || overall === 'L') return { type: 'heng', auto: true };
  if (overall === 'D' || overall === 'U') return { type: 'shu', auto: true };
  if (overall === 'DL' || overall === 'UL') return { type: 'pie', auto: true };
  if (overall === 'DR') return { type: 'na', auto: true };
  if (overall === 'UR') return { type: 'ti', auto: true };
  return { type: 'complex', auto: true };
}

/* ---------------------------------------------------------------- skeleton */
function endpoints(raw) {
  return { start: raw[0], end: raw[raw.length - 1] };
}
function keyPoints(raw, size) {
  return rdp(resample(raw, 6), Math.max(7, size * 0.07));
}
function hookEnd(end, size, type) {
  const h = Math.max(26, size * 0.16);
  if (type === 'shuwangou') return { x: end.x + h * 0.9, y: end.y - h * 0.55 };
  return { x: end.x - h * 0.75, y: end.y - h * 0.75 };
}

export function skeletonFor(type, raw) {
  const { start, end } = endpoints(raw);
  const size = Math.max(Math.abs(end.x - start.x), Math.abs(end.y - start.y), 60);
  const keys = keyPoints(raw, size);
  const family = TYPE_BY_ID.get(type)?.family || 'm';
  if (type === 'dian') {
    let dx = end.x - start.x, dy = end.y - start.y;
    let len = Math.hypot(dx, dy);
    if (len < 24) { dx = 0.62; dy = 0.78; len = 1; }
    const L = Math.max(56, len);
    return [start, { x: start.x + (dx / len) * L, y: start.y + (dy / len) * L }];
  }
  if (type === 'heng') {
    const y = (start.y + end.y) / 2;
    return [{ x: start.x, y }, { x: end.x, y }];
  }
  if (type === 'shu') {
    const x = (start.x + end.x) / 2;
    return [{ x, y: start.y }, { x, y: end.y }];
  }
  if (type === 'pie' || type === 'na' || type === 'ti') {
    const mx = (start.x + end.x) / 2;
    const my = (start.y + end.y) / 2;
    const len = Math.max(dist(start, end), 1);
    const nx = -(end.y - start.y) / len;
    const ny = (end.x - start.x) / len;
    const bow = (type === 'na' ? -1 : 1) * len * 0.06;
    return [start, { x: mx + nx * bow, y: my + ny * bow }, end];
  }
  if (type === 'hengzhe' && keys.length < 3) {
    return [start, { x: end.x, y: (start.y + end.y) / 2 }, end];
  }
  if (type === 'shuzhe' && keys.length < 3) {
    return [start, { x: (start.x + end.x) / 2, y: end.y }, end];
  }
  if (type === 'hengzhegou' && keys.length < 4) {
    return [start, { x: end.x, y: start.y }, { x: end.x, y: end.y }, hookEnd(end, size, type)];
  }
  if (type === 'shugou' && keys.length < 3) {
    return [start, end, hookEnd(end, size, type)];
  }
  if (type === 'henggou' && keys.length < 3) {
    return [start, end, hookEnd(end, size, type)];
  }
  if (type === 'shuwangou' && keys.length < 3) {
    return [start, { x: start.x, y: end.y }, hookEnd(end, size, type)];
  }
  if (type === 'wangou' && keys.length < 3) {
    const mx = (start.x + end.x) / 2 - size * 0.08;
    const my = (start.y + end.y) / 2;
    return [start, { x: mx, y: my }, end];
  }
  if (type === 'shuxiegou' && keys.length < 3) {
    return [start, end, hookEnd(end, size, type)];
  }
  if (type === 'piezhe' && keys.length < 3) {
    return [start, { x: end.x, y: end.y }, { x: end.x + size * 0.18, y: end.y }];
  }
  if (type === 'hengpie' && keys.length < 3) {
    return [start, { x: start.x + size * 0.55, y: start.y }, end];
  }
  if (type === 'piedian' && keys.length < 3) {
    return [start, end, { x: end.x + size * 0.16, y: end.y + size * 0.1 }];
  }
  if (keys.length >= 2) {
    if (family === 'v' && type.endsWith('gou') && !['shuwangou'].includes(type)) {
      const dir = segDir(keys[keys.length - 2], keys[keys.length - 1]);
      if (dir !== 'U' && dir !== 'UL') keys.push(hookEnd(end, size, type));
    }
    return keys;
  }
  return [{ x: start.x, y: start.y }, { x: end.x, y: end.y }];
}

/* ---------------------------------------------------------------- width model */
function widthAt(t, base, styleId, type, localFamily = 'd') {
  const s = STYLE[styleId] || STYLE.simsun;
  const mul = localFamily === 'h' ? s.h : localFamily === 'v' ? s.v : s.d;
  let w = base * mul;
  const endF = Math.pow(clamp((Math.abs(2 * t - 1) - 0.6) / 0.4, 0, 1), 2);
  if (localFamily === 'h' && s.flare) w *= 1 + s.flare * 0.8 * endF;
  else if (localFamily === 'v' && s.flare) w *= 1 + s.flare * 0.09 * endF;
  if (styleId === 'kaiti') w *= 0.86 + 0.16 * Math.sin(t * Math.PI);
  if (styleId === 'fangsong') w *= 0.9 + 0.1 * Math.sin(t * Math.PI);
  if (type === 'pie') w *= Math.max(0.06, 1 - 0.82 * Math.pow(t, 0.75));
  else if (type === 'na') w *= Math.max(0.08, (0.5 + 0.75 * Math.sin(Math.min(1, t * 1.25) * Math.PI)) * (1 - 0.65 * Math.pow(t, 8)));
  else if (type === 'dian') w *= Math.max(0.04, 0.25 + 0.95 * Math.sin(Math.min(1, t * 1.35) * Math.PI) - 0.55 * Math.pow(t, 3));
  else if (type === 'ti') w *= Math.max(0.05, 1 - 0.72 * t);
  else if (type.includes('gou') && t > 0.9) w *= Math.max(0.3, 1 - (t - 0.9) * 6.8);
  return Math.max(1.2, w);
}

/* ---------------------------------------------------------------- outline */
function styleCap(styleId, type, t) {
  const s = STYLE[styleId] || STYLE.simsun;
  if (t === 0) {
    if (s.round >= 0.4) return 'round';
    if (s.serif) return 'serif';
    return 'flat';
  }
  if (t === 1) {
    if (type === 'pie' || type === 'na' || type === 'ti' || type === 'dian' || type.includes('gou')) return 'point';
    if (s.round >= 0.4) return 'round';
    if (s.serif) return 'serif';
    return 'flat';
  }
  return 'flat';
}

function loopSign(loop) {
  let a = 0;
  for (let i = 0; i < loop.length; i++) {
    const p = loop[i], q = loop[(i + 1) % loop.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a;
}
function circleLoop(c, r) {
  const out = [];
  const steps = 24;
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    out.push({ x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r });
  }
  return out;
}
function loopToD(loop) {
  return 'M ' + loop.map((p) => `${p.x} ${p.y}`).join(' L ') + ' Z ';
}
export function makeOutline(type, raw, styleId, baseWidth) {
  const line = skeletonFor(type, raw);
  const pts = resample(line, 4);
  if (pts.length < 2) return { d: '', bounds: { x: 0, y: 0, w: 1, h: 1 } };
  const n = pts.length;
  const left = [], right = [], taps = [];
  const total = totalLength(pts) || 1;
  let acc = 0;
  for (let i = 0; i < n; i++) {
    if (i > 0) acc += dist(pts[i - 1], pts[i]);
    const t = acc / total;
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(n - 1, i + 1)];
    let tx = next.x - prev.x, ty = next.y - prev.y;
    const tl = Math.hypot(tx, ty) || 1;
    tx /= tl; ty /= tl;
    const hw = widthAt(t, baseWidth, styleId, type, Math.abs(tx) > 1.75 * Math.abs(ty) ? 'h' : Math.abs(ty) > 1.75 * Math.abs(tx) ? 'v' : 'd') / 2;
    left.push({ x: pts[i].x - ty * hw, y: pts[i].y + tx * hw });
    right.push({ x: pts[i].x + ty * hw, y: pts[i].y - tx * hw });
    taps.push({ tx, ty, hw, t });
  }
  const loops = [];
  for (let i = 0; i < n - 1; i++) loops.push([left[i], left[i + 1], right[i + 1], right[i]]);
  // fill sharp-corner gaps with a joint disc
  for (let i = 1; i < n - 1; i++) {
    const a = Math.atan2(pts[i].y - pts[i - 1].y, pts[i].x - pts[i - 1].x);
    const b = Math.atan2(pts[i + 1].y - pts[i].y, pts[i + 1].x - pts[i].x);
    let turn = Math.abs(b - a);
    while (turn > Math.PI) turn = Math.abs(turn - Math.PI * 2);
    if (turn > 0.35) loops.push(circleLoop(pts[i], Math.max(taps[i].hw, taps[i - 1].hw) * 1.02));
  }
  const capEnd = styleCap(styleId, type, 1);
  const tEnd = { x: taps[n - 1].tx, y: taps[n - 1].ty };
  const nEnd = { x: -tEnd.y, y: tEnd.x };
  const hwEnd = taps[n - 1].hw;
  if (capEnd === 'round') loops.push(circleLoop(pts[n - 1], hwEnd));
  else if (capEnd === 'serif') {
    const e = hwEnd * 0.55, f = hwEnd * 1.15;
    loops.push([
      left[n - 1],
      { x: pts[n - 1].x + tEnd.x * e + nEnd.x * f, y: pts[n - 1].y + tEnd.y * e + nEnd.y * f },
      { x: pts[n - 1].x + tEnd.x * e - nEnd.x * f, y: pts[n - 1].y + tEnd.y * e - nEnd.y * f },
      right[n - 1]
    ]);
  }
  const capStart = styleCap(styleId, type, 0);
  const tStart = { x: -taps[0].tx, y: -taps[0].ty };
  const nStart = { x: -tStart.y, y: tStart.x };
  const hwStart = taps[0].hw;
  if (capStart === 'round') loops.push(circleLoop(pts[0], hwStart));
  else if (capStart === 'serif') {
    const e = hwStart * 0.55, f = hwStart * 1.15;
    loops.push([
      right[0],
      { x: pts[0].x + tStart.x * e - nStart.x * f, y: pts[0].y + tStart.y * e - nStart.y * f },
      { x: pts[0].x + tStart.x * e + nStart.x * f, y: pts[0].y + tStart.y * e + nStart.y * f },
      left[0]
    ]);
  }
  // keep a consistent winding so overlapping loops unite under the nonzero rule
  const target = loopSign(loops[0]) >= 0 ? 1 : -1;
  let d = '';
  const all = [];
  for (const loop of loops) {
    const ordered = loopSign(loop) * target >= 0 ? loop : loop.slice().reverse();
    d += loopToD(ordered);
    all.push(...ordered);
  }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of all) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  const pad = baseWidth * 0.7;
  return { d, bounds: { x: x0 - pad, y: y0 - pad, w: Math.max(x1 - x0 + pad * 2, 2), h: Math.max(y1 - y0 + pad * 2, 2) }, centerline: line };
}

/* ---------------------------------------------------------------- transforms */
function matrixFor(stroke) {
  const b = stroke.bounds;
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const tr = stroke.transform || { tx: 0, ty: 0, sx: 1, sy: 1, rotate: 0 };
  const rad = ((tr.rotate || 0) * Math.PI) / 180;
  const cos = Math.cos(rad), sin = Math.sin(rad);
  const a = cos * (tr.sx || 1), b2 = sin * (tr.sx || 1), c = -sin * (tr.sy || 1), dd = cos * (tr.sy || 1);
  const e = cx + (tr.tx || 0) - (a * cx + c * cy);
  const f = cy + (tr.ty || 0) - (b2 * cx + dd * cy);
  return [a, b2, c, dd, e, f];
}
function applyMatrix(m, p) { return { x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] }; }
function invertMatrix(m, p) {
  const det = m[0] * m[3] - m[1] * m[2];
  if (!det) return p;
  const x = p.x - m[4], y = p.y - m[5];
  return { x: (m[3] * x - m[2] * y) / det, y: (-m[1] * x + m[0] * y) / det };
}
function transformedBounds(stroke) {
  const m = matrixFor(stroke);
  const b = stroke.bounds;
  const cs = [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y }, { x: b.x, y: b.y + b.h }, { x: b.x + b.w, y: b.y + b.h }].map((p) => applyMatrix(m, p));
  const xs = cs.map((p) => p.x), ys = cs.map((p) => p.y);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}

/* ---------------------------------------------------------------- state helpers */
function serializable(stroke) {
  return { id: stroke.id, type: stroke.type, raw: stroke.raw, width: stroke.width, styleId: stroke.styleId, transform: stroke.transform, auto: stroke.auto };
}
function rebuild(stroke) {
  const out = makeOutline(stroke.type, stroke.raw, stroke.styleId, stroke.width);
  stroke.d = out.d;
  stroke.bounds = out.bounds;
  stroke.centerline = out.centerline;
  return stroke;
}
function makeStroke(type, raw, styleId, width, auto = true) {
  const s = { id: uid('str'), type, raw, width, styleId, transform: { tx: 0, ty: 0, sx: 1, sy: 1, rotate: 0 }, auto };
  return rebuild(s);
}

/* ---------------------------------------------------------------- mount */
export async function mount(main) {
  let saved = null;
  try { saved = JSON.parse(sessionStorage.getItem('bnkc-stroke-state') || 'null'); } catch {}
  const state = {
    styleId: saved?.styleId || 'simsun',
    width: saved?.width || 34,
    strokes: [],
    selected: null,
    tool: 'draw'
  };
  if (saved?.strokes?.length) state.strokes = saved.strokes.map((s) => rebuild({ ...s, d: '', bounds: { x: 0, y: 0, w: 1, h: 1 } }));

  main.innerHTML = `
    <div class="view container">
      <div class="page-heading">
        <div class="eyebrow">${esc(t('nav.stroke'))} · SVG</div>
        <h1>${esc(t('stroke.title'))}</h1>
        <p>${esc(t('stroke.lede'))}</p>
      </div>
      <div class="page-body studio-grid">
        <div class="studio-main">
          <div class="studio-toolbar">
            <button class="tool-btn" data-mode="draw" type="button">${svgIcon('pen')} ${esc(t('draw.pen'))}</button>
            <button class="tool-btn" data-mode="select" type="button">${svgIcon('move')} ${esc(t('draw.select'))}</button>
            <span class="toolbar-sep"></span>
            <button class="tool-btn" data-undo title="Ctrl+Z">${svgIcon('undo')}</button>
            <button class="tool-btn" data-redo title="Ctrl+Shift+Z">${svgIcon('redo')}</button>
            <button class="tool-btn" data-clear>${svgIcon('trash')} ${esc(t('common.clear'))}</button>
            <span class="toolbar-sep"></span>
            <label class="hint" style="display:flex;align-items:center;gap:6px">${esc(t('common.width'))} <input type="range" min="8" max="80" value="${state.width}" data-width style="width:110px"></label>
          </div>
          <div class="studio-stage" data-stage>
            <canvas data-canvas aria-label="${esc(t('stroke.title'))}"></canvas>
          </div>
          <div class="studio-foot">
            <span data-status>${esc(t('stroke.empty'))}</span>
            <span class="hint">${esc(t('stroke.hint'))}</span>
            <button class="btn small primary" data-output>${svgIcon('export')} ${esc(t('stroke.toOutput'))}</button>
          </div>
        </div>
        <aside class="panel">
          <div class="panel-head"><h3>${esc(t('stroke.style'))}</h3></div>
          <div class="panel-body stack-sm">
            <div class="font-choice-grid" data-styles></div>
            <button class="btn small" data-restyle>${esc(t('stroke.regenerate'))} · ${esc(t('common.all'))}</button>
            <div class="hint">${esc(t('stroke.styleNote'))}</div>
            <hr class="divider" />
            <div class="panel-head" style="padding:0;border:0"><h3>${esc(t('stroke.type'))}</h3></div>
            <select class="select stroke-type-select" data-type-select>${TYPES.map((x) => `<option value="${x.id}">${esc(strokeLabel(x.id))}</option>`).join('')}</select>
            <div class="grid-2">
              <div class="field"><label>${esc(t('common.width'))}</label><input class="input" type="number" min="8" max="90" value="${state.width}" data-sel-width></div>
              <div class="field"><label>${esc(t('stroke.length'))}</label><input class="input" type="range" min="50" max="180" value="100" data-len></div>
            </div>
            <div class="row">
              <button class="btn small" data-regen>${esc(t('stroke.regenerate'))}</button>
              <button class="btn small danger" data-delete>${esc(t('common.delete'))}</button>
            </div>
            <hr class="divider" />
            <div class="panel-head" style="padding:0;border:0"><h3>${esc(t('stroke.strokes'))}</h3></div>
            <div class="stroke-list" data-list></div>
            <button class="btn" data-compare>${svgIcon('compare')} ${esc(t('char.addCompare'))}</button>
            <div class="hint">${esc(t('stroke.editHint'))}</div>
          </div>
        </aside>
      </div>
    </div>
  `;
  main.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => { state.tool = b.dataset.mode; syncMode(); }));
  main.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('is-active', b.dataset.mode === 'draw'));

  const canvas = $('[data-canvas]', main);
  const ctx = canvas.getContext('2d');
  const stage = $('[data-stage]', main);
  const list = $('[data-list]', main);
  const statusEl = $('[data-status]', main);
  const typeSelect = $('[data-type-select]', main);
  const selWidth = $('[data-sel-width]', main);
  const lenInput = $('[data-len]', main);

  let raw = null;
  let draft = null;
  let drag = null;
  let raf = 0;
  const history = [];
  const future = [];

  function persist() {
    try {
      sessionStorage.setItem('bnkc-stroke-state', JSON.stringify({ styleId: state.styleId, width: state.width, strokes: state.strokes.map(serializable) }));
    } catch {}
  }
  function snapshot() {
    history.push(JSON.stringify(state.strokes.map(serializable)));
    if (history.length > 80) history.shift();
    future.length = 0;
  }
  function restoreHistory(json) {
    state.strokes = JSON.parse(json).map((s) => rebuild({ ...s, d: '', bounds: { x: 0, y: 0, w: 1, h: 1 } }));
    state.selected = null;
    persist();
    schedule();
    syncInspector();
  }
  function undo() {
    const prev = history.pop(); if (!prev) return;
    future.push(JSON.stringify(state.strokes.map(serializable)));
    restoreHistory(prev);
  }
  function redo() {
    const next = future.pop(); if (!next) return;
    history.push(JSON.stringify(state.strokes.map(serializable)));
    restoreHistory(next);
  }

  function selectedStroke() { return state.strokes.find((s) => s.id === state.selected) || null; }

  function schedule() { if (!raf) raf = requestAnimationFrame(render); }

  function render() {
    raf = 0;
    const px = canvas.width;
    if (!px) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, px, px);
    const s = px / SIZE;
    ctx.setTransform(s, 0, 0, s, 0, 0);
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.strokeStyle = 'rgba(90,80,60,0.13)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      const p = (SIZE / 4) * i;
      ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, SIZE); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(SIZE, p); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(90,80,60,0.2)';
    ctx.beginPath(); ctx.moveTo(SIZE / 2, 0); ctx.lineTo(SIZE / 2, SIZE); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, SIZE / 2); ctx.lineTo(SIZE, SIZE / 2); ctx.stroke();
    for (const s2 of state.strokes) {
      ctx.save();
      ctx.transform(...matrixFor(s2));
      ctx.fillStyle = '#111111';
      ctx.fill(new Path2D(s2.d), 'nonzero');
      if (s2.id === state.selected) {
        ctx.strokeStyle = '#9a6bff';
        ctx.lineWidth = 2.5;
        ctx.stroke(new Path2D(s2.d));
      }
      ctx.restore();
    }
    if (draft) {
      ctx.strokeStyle = 'rgba(154,107,255,0.75)';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(draft[0].x, draft[0].y);
      for (const p of draft.slice(1)) ctx.lineTo(p.x, p.y);
      ctx.stroke();
    }
    const sel = selectedStroke();
    if (sel && state.tool === 'select') drawSelection(sel);
    updateList();
  }

  function drawSelection(stroke) {
    const b = transformedBounds(stroke);
    ctx.save();
    ctx.strokeStyle = '#9a6bff';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.strokeRect(b.x, b.y, b.w, b.h);
    ctx.setLineDash([]);
    ctx.fillStyle = '#9a6bff';
    for (const h of handles(b)) { ctx.beginPath(); ctx.arc(h.x, h.y, 9, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  }
  function handles(b) {
    return [
      { name: 'rotate', x: b.x + b.w / 2, y: b.y - 34 },
      { name: 'nw', x: b.x, y: b.y }, { name: 'ne', x: b.x + b.w, y: b.y },
      { name: 'sw', x: b.x, y: b.y + b.h }, { name: 'se', x: b.x + b.w, y: b.y + b.h }
    ];
  }

  function updateList() {
    list.innerHTML = '';
    if (!state.strokes.length) {
      list.innerHTML = `<span class="hint">${esc(t('stroke.empty'))}</span>`;
      return;
    }
    state.strokes.forEach((s, i) => {
      const b = el('button', { class: 'stroke-item' + (s.id === state.selected ? ' is-selected' : ''), type: 'button' }, [
        el('span', { class: 'num', text: String(i + 1).padStart(2, '0') }),
        el('span', { class: 'type', text: strokeLabel(s.type) }),
        el('span', { class: 'hint', text: t('font.' + s.styleId) }),
        el('span', { class: 'swatch', style: 'background:#111' })
      ]);
      b.addEventListener('click', () => { state.selected = s.id; state.tool = 'select'; syncMode(); syncInspector(); schedule(); persist(); });
      list.append(b);
    });
  }

  function syncInspector() {
    const s = selectedStroke();
    typeSelect.value = s ? s.type : 'heng';
    typeSelect.disabled = !s;
    selWidth.value = s ? s.width : state.width;
    selWidth.disabled = !s;
    lenInput.value = s ? Math.round((s.transform?.sx || 1) * 100) : 100;
    lenInput.disabled = !s;
    $('[data-delete]', main).disabled = !s;
    $('[data-regen]', main).disabled = !s;
    statusEl.textContent = s
      ? `${t('stroke.recognized', { type: strokeLabel(s.type) })}${s.auto ? '' : ' · ' + t('stroke.manual')}`
      : (state.strokes.length ? t('stroke.editHint') : t('stroke.empty'));
  }

  function syncMode() {
    $$('[data-mode]', main).forEach((b) => b.classList.toggle('is-active', b.dataset.mode === state.tool));
    stage.classList.toggle('is-select', state.tool === 'select');
    schedule();
  }

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    const rect = stage.getBoundingClientRect();
    const size = Math.max(280, Math.min(rect.width, 1000));
    canvas.style.width = size + 'px'; canvas.style.height = size + 'px';
    canvas.width = Math.round(size * dpr); canvas.height = Math.round(size * dpr);
    render();
  }

  function pt(e) {
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * SIZE, y: ((e.clientY - r.top) / r.height) * SIZE };
  }

  function hit(p) {
    for (let i = state.strokes.length - 1; i >= 0; i--) {
      const s = state.strokes[i];
      const local = invertMatrix(matrixFor(s), p);
      const b = s.bounds;
      if (local.x < b.x - 12 || local.x > b.x + b.w + 12 || local.y < b.y - 12 || local.y > b.y + b.h + 12) continue;
      for (let j = 1; j < s.centerline.length; j++) {
        if (distToSegment(local, s.centerline[j - 1], s.centerline[j]) <= Math.max(s.width * 0.7, 18)) return s;
      }
    }
    return null;
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    try { canvas.setPointerCapture(e.pointerId); } catch {}
    const p = pt(e);
    if (state.tool === 'select') {
      const sel = selectedStroke();
      if (sel) {
        const b = transformedBounds(sel);
        const hitHandle = handles(b).find((h) => Math.hypot(h.x - p.x, h.y - p.y) < 24);
        if (hitHandle) {
          snapshot();
          const tr = sel.transform;
          drag = { mode: hitHandle.name === 'rotate' ? 'rotate' : hitHandle.name === 'move' ? 'move' : 'scale', start: p, stroke: sel, init: { ...tr }, center: { x: b.x + b.w / 2, y: b.y + b.h / 2 }, radius: Math.hypot(p.x - (b.x + b.w / 2), p.y - (b.y + b.h / 2)) };
          return;
        }
      }
      const h = hit(p);
      if (h) {
        snapshot();
        state.selected = h.id;
        const b = transformedBounds(h);
        drag = { mode: 'move', start: p, stroke: h, init: { ...h.transform }, center: { x: b.x + b.w / 2, y: b.y + b.h / 2 } };
        syncInspector(); persist();
      } else state.selected = null;
      schedule();
      return;
    }
    raw = [p];
    draft = [p];
  });

  canvas.addEventListener('pointermove', (e) => {
    const p = pt(e);
    if (state.tool === 'draw') {
      if (!raw) return;
      const last = raw[raw.length - 1];
      if (dist(last, p) < 2) return;
      raw.push(p);
      draft = raw;
      schedule();
      return;
    }
    if (!drag) return;
    const tr = drag.stroke.transform;
    if (drag.mode === 'move') {
      tr.tx = drag.init.tx + (p.x - drag.start.x);
      tr.ty = drag.init.ty + (p.y - drag.start.y);
    } else if (drag.mode === 'scale') {
      const r = Math.hypot(p.x - drag.center.x, p.y - drag.center.y);
      const k = clamp((r / Math.max(drag.radius, 1)) * drag.init.sx, 0.2, 6);
      tr.sx = k;
      tr.sy = drag.init.sy * (k / drag.init.sx);
    } else if (drag.mode === 'rotate') {
      const a0 = Math.atan2(drag.start.y - drag.center.y, drag.start.x - drag.center.x);
      const a1 = Math.atan2(p.y - drag.center.y, p.x - drag.center.x);
      tr.rotate = drag.init.rotate + ((a1 - a0) * 180) / Math.PI;
    }
    schedule();
  });

  function finishStroke() {
    if (!raw || raw.length < 2) { raw = null; draft = null; schedule(); return; }
    if (totalLength(raw) < 12) { raw = null; draft = null; schedule(); return; }
    const rec = recognize(raw);
    snapshot();
    const stroke = makeStroke(rec.type, raw, state.styleId, state.width, true);
    state.strokes.push(stroke);
    state.selected = stroke.id;
    syncInspector();
    updateList();
    raw = null; draft = null;
    persist(); schedule();
  }
  canvas.addEventListener('pointerup', () => {
    if (state.tool === 'draw') finishStroke();
    else { drag = null; persist(); }
  });
  canvas.addEventListener('pointercancel', () => { raw = null; draft = null; drag = null; schedule(); });

  /* styles */
  const styleBox = $('[data-styles]', main);
  for (const id of FONT_ORDER) {
    const b = el('button', { class: 'font-choice' + (state.styleId === id ? ' is-active' : ''), type: 'button', dataset: { style: id } }, [
      el('strong', { text: t('font.' + id) }),
      el('span', { text: { simhei: 'SimHei', simsun: 'SimSun', kaiti: 'KaiTi', fangsong: 'FangSong', pmingliu: 'PMingLiU' }[id] })
    ]);
    b.addEventListener('click', () => {
      state.styleId = id;
      $$('[data-style]', styleBox).forEach((x) => x.classList.toggle('is-active', x.dataset.style === id));
      persist();
    });
    styleBox.append(b);
  }
  $('[data-restyle]', main).addEventListener('click', () => {
    if (!state.strokes.length) return;
    snapshot();
    for (const s of state.strokes) { s.styleId = state.styleId; rebuild(s); }
    persist(); schedule(); toast(t('stroke.regenerate'), 'success');
  });
  $('[data-undo]', main).addEventListener('click', undo);
  $('[data-redo]', main).addEventListener('click', redo);
  $('[data-clear]', main).addEventListener('click', async () => {
    if (!state.strokes.length) return;
    if (await confirmDialog(t('common.clear') + '?', { okText: t('common.clear'), cancelText: t('common.cancel') })) {
      snapshot(); state.strokes = []; state.selected = null; persist(); schedule(); syncInspector();
    }
  });
  $('[data-width]', main).addEventListener('input', (e) => { state.width = Number(e.target.value); persist(); });
  selWidth.addEventListener('input', (e) => {
    const s = selectedStroke(); if (!s) return;
    s.width = Number(e.target.value);
    state.width = s.width;
    rebuild(s); persist(); schedule();
  });
  typeSelect.addEventListener('change', () => {
    const s = selectedStroke(); if (!s) return;
    snapshot();
    s.type = typeSelect.value;
    s.auto = false;
    rebuild(s);
    persist(); schedule(); syncInspector();
  });
  lenInput.addEventListener('input', (e) => {
    const s = selectedStroke(); if (!s) return;
    s.transform.sx = Number(e.target.value) / 100;
    persist(); schedule();
  });
  $('[data-regen]', main).addEventListener('click', () => {
    const s = selectedStroke(); if (!s) return;
    rebuild(s); persist(); schedule();
  });
  $('[data-delete]', main).addEventListener('click', () => {
    if (!state.selected) return;
    snapshot();
    state.strokes = state.strokes.filter((s) => s.id !== state.selected);
    state.selected = null; persist(); schedule(); syncInspector();
  });

  function buildModel() {
    if (!state.strokes.length) return null;
    const paths = state.strokes.map((s) => ({ d: s.d, fill: 'currentColor', matrix: matrixFor(s) }));
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const s of state.strokes) {
      const b = transformedBounds(s);
      x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y);
      x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h);
    }
    return { paths, bounds: { x: x0, y: y0, w: Math.max(x1 - x0, 1), h: Math.max(y1 - y0, 1) } };
  }
  $('[data-output]', main).addEventListener('click', () => {
    const model = buildModel();
    if (!model) { toast(t('export.nothing'), 'warn'); return; }
    openOutputPanel({ kind: 'vector', paths: model.paths, bounds: model.bounds, styleBaked: true }, t('stroke.title'));
  });
  $('[data-compare]', main).addEventListener('click', () => {
    const model = buildModel();
    if (!model) { toast(t('export.nothing'), 'warn'); return; }
    const arr = JSON.parse(storage.get('bnkc-compare', '[]') || '[]');
    arr.push({ source: { kind: 'vector', paths: model.paths, bounds: model.bounds, styleBaked: true }, label: t('stroke.title'), fontId: state.styleId });
    storage.set('bnkc-compare', JSON.stringify(arr.slice(-8)));
    location.hash = '#/compare';
  });

  function onKey(e) {
    const tag = e.target?.tagName;
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    if (typing) return;
    if (e.ctrlKey && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (e.key === 'Delete' || e.key === 'Backspace') {
      if (!state.selected) return;
      e.preventDefault();
      snapshot();
      state.strokes = state.strokes.filter((s) => s.id !== state.selected);
      state.selected = null; persist(); schedule(); syncInspector();
    } else if (e.key === 'Escape') { state.selected = null; state.tool = 'draw'; syncMode(); syncInspector(); schedule(); }
  }
  document.addEventListener('keydown', onKey);

  const ro = new ResizeObserver(() => resize());
  ro.observe(stage);
  resize();
  syncMode();
  syncInspector();
  persist();

  return () => {
    document.removeEventListener('keydown', onKey);
    ro.disconnect();
    if (raf) cancelAnimationFrame(raf);
    persist();
  };
}
