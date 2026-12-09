import { canvasFont, fontStackCss } from './fonts.js';
import { IDC_BY_OP, parseIds, serializeIds, leafChars, nodeComplete, IDC_RE } from './data.js';
import { escapeXml, crc32, canvasToBlob } from './util.js';

export const TRADITIONAL_SIZES = [
  { id: 'chuhao', pt: 42 }, { id: 'xiaochu', pt: 36 }, { id: 'yihao', pt: 26 }, { id: 'xiaoyi', pt: 24 },
  { id: 'erhao', pt: 22 }, { id: 'xiaoer', pt: 18 }, { id: 'sanhao', pt: 16 }, { id: 'xiaosan', pt: 15 },
  { id: 'sihao', pt: 14 }, { id: 'xiaosi', pt: 12 }, { id: 'wuhao', pt: 10.5 }, { id: 'xiaowu', pt: 9 },
  { id: 'liuhao', pt: 7.5 }
];
export const PT_TO_PX = 96 / 72;

export function ptToPx(pt) { return pt * PT_TO_PX; }
export function nearestTraditional(pt) {
  let best = TRADITIONAL_SIZES[0];
  for (const s of TRADITIONAL_SIZES) if (Math.abs(s.pt - pt) < Math.abs(best.pt - pt)) best = s;
  return best;
}
export function physicalMm(px, res = 1) { return (px / res / 96) * 25.4; }

/* ---------------------------------------------------------------- layout */
// Composition regions abut: the composed glyph is one compact square.
const GAP = 0;

const inkCache = new Map();
// Measurements taken before a web subset finished loading used fallback
// metrics; drop them so the next render re-measures with the real face.
document.addEventListener('bnkc-fontload', () => inkCache.clear());
export function inkSize(ch, fontId = 'simsun', bold = false) {
  const key = `${fontId}|${bold ? 1 : 0}|${ch}`;
  const hit = inkCache.get(key);
  if (hit) return hit;
  let w = 0.9, h = 0.9;
  try {
    const ctx = ctx2d();
    ctx.font = canvasFont(fontId, 1000, bold);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    const m = ctx.measureText(ch);
    const l = m.actualBoundingBoxLeft ?? 0;
    const r = m.actualBoundingBoxRight ?? m.width;
    const a = m.actualBoundingBoxAscent ?? 800;
    const d = m.actualBoundingBoxDescent ?? 100;
    if (l + r > 10) w = (l + r) / 1000;
    if (a + d > 10) h = (a + d) / 1000;
  } catch {}
  const res = { w: Math.min(1.4, Math.max(0.08, w)), h: Math.min(1.4, Math.max(0.08, h)) };
  inkCache.set(key, res);
  return res;
}

/**
 * Natural proportions of a subtree, used to split a parent region so that
 * components abut without extreme stretching (a water radical stays narrow).
 */
export function intrinsicSize(node, fontId = 'simsun', bold = false) {
  if (!node) return { w: 0.9, h: 0.9 };
  if (node.type === 'leaf') return inkSize(node.ch || '', fontId, bold);
  const info = IDC_BY_OP.get(node.op);
  if (!info) return { w: 0.9, h: 0.9 };
  const kids = node.children.map((c) => intrinsicSize(c, fontId, bold));
  if (info.layout === 'lr' || info.layout === 'lr3') {
    return { w: kids.reduce((n, k) => n + k.w, 0), h: Math.max(...kids.map((k) => k.h)) };
  }
  if (info.layout === 'tb' || info.layout === 'tb3') {
    return { w: Math.max(...kids.map((k) => k.w)), h: kids.reduce((n, k) => n + k.h, 0) };
  }
  if (info.layout === 'overlay') {
    return { w: Math.max(...kids.map((k) => k.w)), h: Math.max(...kids.map((k) => k.h)) };
  }
  return kids[0] || { w: 0.9, h: 0.9 };
}

function sharesFor(children, axis, fontId, bold) {
  const sizes = children.map((c) => intrinsicSize(c, fontId, bold));
  const raw = sizes.map((s) => Math.max(0.05, axis === 'w' ? s.w : s.h));
  const n = raw.length;
  const maxShare = n === 2 ? 0.82 : n === 3 ? 0.6 : 0.4;
  let weights = raw.map((v) => Math.min(maxShare, Math.max(n === 2 ? 0.18 : 0.12, v)));
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  weights = weights.map((v) => v / total);
  return weights;
}

function layoutNode(node, box, runs, fontId, bold) {
  if (!node) return;
  if (node.type === 'leaf') {
    runs.push({ ch: node.ch, box: { ...box }, transform: 'none' });
    return;
  }
  const info = IDC_BY_OP.get(node.op);
  if (!info) throw new Error('Unknown IDS operator: ' + node.op);
  const { x, y, w, h } = box;
  if (info.layout === 'lr' || info.layout === 'lr3') {
    const shares = sharesFor(node.children, 'w', fontId, bold);
    let cursor = x;
    node.children.forEach((child, i) => {
      const cw = w * shares[i];
      layoutNode(child, { x: cursor, y, w: cw, h }, runs, fontId, bold);
      cursor += cw;
    });
  } else if (info.layout === 'tb' || info.layout === 'tb3') {
    const shares = sharesFor(node.children, 'h', fontId, bold);
    let cursor = y;
    node.children.forEach((child, i) => {
      const chh = h * shares[i];
      layoutNode(child, { x, y: cursor, w, h: chh }, runs, fontId, bold);
      cursor += chh;
    });
  } else if (info.layout === 'surround') {
    const size = 0.54;
    const spots = {
      center: [0.23, 0.23], bottom: [0.23, 0.44], top: [0.23, 0.02], right: [0.46, 0.23],
      left: [0.02, 0.23], 'bottom-right': [0.46, 0.44], 'bottom-left': [0.02, 0.44],
      'top-right': [0.46, 0.02], 'top-left': [0.02, 0.02]
    };
    const [ix, iy] = spots[info.pos] || spots.center;
    layoutNode(node.children[0], { x, y, w, h }, runs, fontId, bold);
    layoutNode(node.children[1], { x: x + ix * w, y: y + iy * h, w: w * size, h: h * size }, runs, fontId, bold);
  } else if (info.layout === 'overlay') {
    layoutNode(node.children[0], { x, y, w, h }, runs, fontId, bold);
    const inset = 0.05;
    layoutNode(node.children[1], { x: x + inset * w, y: y + inset * h, w: w * (1 - 2 * inset), h: h * (1 - 2 * inset) }, runs, fontId, bold);
  } else if (info.layout === 'mirror' || info.layout === 'rotate') {
    const before = runs.length;
    layoutNode(node.children[0], { x, y, w, h }, runs, fontId, bold);
    for (let i = before; i < runs.length; i++) runs[i].transform = info.layout;
  }
}

export function buildTextModel(text, { fontId = 'simsun', bold = false } = {}) {
  const chars = [...String(text || '')];
  if (!chars.length) throw new Error('Empty glyph');
  if (chars.length === 1) {
    return { kind: 'text', source: { kind: 'text', text: chars[0] }, fontId, bold, runs: [{ ch: chars[0], box: { x: 0, y: 0, w: 1, h: 1 }, transform: 'none' }] };
  }
  throw new Error('Text model expects one character');
}

export function buildIdsModel(ids, { fontId = 'simsun', bold = false } = {}) {
  const node = parseIds(ids);
  if (!node) throw new Error('Invalid IDS');
  if (!nodeComplete(node)) throw new Error('Incomplete IDS');
  const runs = [];
  layoutNode(node, { x: 0, y: 0, w: 1, h: 1 }, runs, fontId, bold);
  return { kind: 'ids', source: { kind: 'ids', ids: serializeIds(node) }, fontId, bold, root: node, runs, leaves: [...new Set(leafChars(node))] };
}

export function buildVectorModel(paths, bounds, { fill = '#000', viewBox = null, source = null } = {}) {
  if (!paths?.length) throw new Error('Empty vector glyph');
  return {
    kind: 'vector',
    source: source || { kind: 'vector' },
    fill,
    paths,
    bounds: bounds || { x: 0, y: 0, w: 1000, h: 1000 },
    viewBox: viewBox || { x: 0, y: 0, w: 1000, h: 1000 }
  };
}

/* ---------------------------------------------------------------- measure */
let measureCtx = null;
function ctx2d() {
  if (!measureCtx) {
    const c = document.createElement('canvas');
    c.width = 16; c.height = 16;
    measureCtx = c.getContext('2d');
  }
  return measureCtx;
}

function transformRect(rect, box, transform) {
  if (transform === 'none') return rect;
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const pts = [
    [rect.x, rect.y], [rect.x + rect.w, rect.y],
    [rect.x, rect.y + rect.h], [rect.x + rect.w, rect.y + rect.h]
  ].map(([px, py]) => {
    let nx = px, ny = py;
    if (transform === 'mirror') nx = 2 * cx - px;
    if (transform === 'rotate') { nx = 2 * cx - px; ny = 2 * cy - py; }
    return [nx, ny];
  });
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}

export function measureModel(model, size) {
  const ctx = ctx2d();
  const items = [];
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  if (model.kind === 'vector') {
    const b = model.bounds;
    left = b.x; top = b.y; right = b.x + b.w; bottom = b.y + b.h;
    return { ink: { x: left, y: top, w: right - left, h: bottom - top }, items };
  }
  for (const run of model.runs) {
    const box = { x: run.box.x * size, y: run.box.y * size, w: run.box.w * size, h: run.box.h * size };
    const fontSize = Math.min(box.w, box.h) * 1;
    ctx.font = canvasFont(model.fontId, fontSize, model.bold);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const m = ctx.measureText(run.ch);
    const asc = m.fontBoundingBoxAscent ?? fontSize * 0.88;
    const desc = m.fontBoundingBoxDescent ?? fontSize * 0.12;
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;
    const baseline = cy + (asc - desc) / 2;
    const aleft = m.actualBoundingBoxLeft ?? (m.width / 2);
    const aright = m.actualBoundingBoxRight ?? (m.width / 2);
    const aasc = m.actualBoundingBoxAscent ?? asc;
    const adesc = m.actualBoundingBoxDescent ?? desc;
    const rect = { x: cx - aleft, y: baseline - aasc, w: aleft + aright, h: aasc + adesc };
    const tRect = transformRect(rect, box, run.transform);
    items.push({ ...run, font: ctx.font, fontSize, cx, cy, baseline, rect, tRect });
    left = Math.min(left, tRect.x);
    top = Math.min(top, tRect.y);
    right = Math.max(right, tRect.x + tRect.w);
    bottom = Math.max(bottom, tRect.y + tRect.h);
  }
  if (!Number.isFinite(left)) throw new Error('No glyph ink measured');
  return { ink: { x: left, y: top, w: Math.max(right - left, 1), h: Math.max(bottom - top, 1) }, items, size };
}

/* ---------------------------------------------------------------- fit */
export function fitTransform(ink, side, opts = {}) {
  const ratio = opts.ratio ?? 0.9;
  const scaleX = opts.scaleX ?? 1;
  const scaleY = opts.scaleY ?? 1;
  const marginX = (opts.marginX ?? opts.margin ?? 0) / 100;
  const marginY = (opts.marginY ?? opts.margin ?? 0) / 100;
  const offsetX = (opts.offsetX ?? 0) * side;
  const offsetY = (opts.offsetY ?? 0) * side;
  const availX = side * Math.max(0.05, 1 - 2 * marginX) * ratio;
  const availY = side * Math.max(0.05, 1 - 2 * marginY) * ratio;
  const base = Math.min(availX / Math.max(ink.w, 0.001), availY / Math.max(ink.h, 0.001));
  const sx = base * scaleX;
  const sy = base * scaleY;
  const inkCx = ink.x + ink.w / 2;
  const inkCy = ink.y + ink.h / 2;
  const targetCx = side / 2 + offsetX;
  const targetCy = side / 2 + offsetY;
  return { sx, sy, inkCx, inkCy, targetCx, targetCy, boxW: ink.w * sx, boxH: ink.h * sy, tex: { x: targetCx - (ink.w * sx) / 2, y: targetCy - (ink.h * sy) / 2, w: ink.w * sx, h: ink.h * sy } };
}

/* ---------------------------------------------------------------- canvas */
function emScale(opts = {}) {
  const ratio = opts.ratio ?? 1;
  const marginX = (opts.marginX ?? opts.margin ?? 0) / 100;
  const marginY = (opts.marginY ?? opts.margin ?? 0) / 100;
  const scaleX = opts.scaleX ?? 1;
  const scaleY = opts.scaleY ?? 1;
  return {
    sx: ratio * Math.max(0.05, 1 - 2 * marginX) * scaleX,
    sy: ratio * Math.max(0.05, 1 - 2 * marginY) * scaleY,
    ox: (opts.offsetX ?? 0),
    oy: (opts.offsetY ?? 0)
  };
}

export function renderModelToCanvas(model, opts = {}) {
  const pt = opts.pt ?? 12;
  const res = opts.res ?? 1;
  const side = opts.sidePx ?? ptToPx(pt);
  const px = Math.max(1, Math.round(side * res));
  const canvas = document.createElement('canvas');
  canvas.width = px;
  canvas.height = px;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  const inkColor = opts.fill || '#000000';
  if (opts.transparent === false) {
    ctx.fillStyle = opts.background || '#ffffff';
    ctx.fillRect(0, 0, px, px);
  }
  const measurement = measureModel(model, side);
  const useEm = model.kind !== 'vector' && (opts.fitMode ?? 'em') === 'em';
  if (useEm) {
    const t = emScale(opts);
    ctx.setTransform(res, 0, 0, res, 0, 0);
    ctx.translate(side / 2 + t.ox * side, side / 2 + t.oy * side);
    ctx.scale(t.sx, t.sy);
    ctx.translate(-side / 2, -side / 2);
    ctx.fillStyle = inkColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tight = model.kind === 'ids' && model.runs.length > 1 && (opts.tight ?? true);
    for (let i = 0; i < model.runs.length; i++) {
      const run = model.runs[i];
      const box = { x: run.box.x * side, y: run.box.y * side, w: run.box.w * side, h: run.box.h * side };
      const cx = box.x + box.w / 2;
      const cy = box.y + box.h / 2;
      const item = measurement.items[i];
      if (tight && item && item.rect.w > 0 && item.rect.h > 0) {
        const sx = box.w / item.rect.w;
        const sy = box.h / item.rect.h;
        ctx.save();
        ctx.translate(cx, cy);
        if (run.transform === 'mirror') ctx.scale(-1, 1);
        else if (run.transform === 'rotate') ctx.scale(-1, -1);
        ctx.translate(-cx, -cy);
        ctx.translate(box.x - item.rect.x * sx, box.y - item.rect.y * sy);
        ctx.scale(sx, sy);
        ctx.font = item.font;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(item.ch, item.cx, item.baseline);
        ctx.restore();
        continue;
      }
      const fontSize = Math.min(box.w, box.h);
      if (fontSize <= 0) continue;
      ctx.save();
      ctx.translate(cx, cy);
      if (run.transform === 'mirror') ctx.scale(-1, 1);
      else if (run.transform === 'rotate') ctx.scale(-1, -1);
      ctx.scale(box.w / fontSize, box.h / fontSize);
      ctx.font = canvasFont(model.fontId, fontSize, model.bold);
      ctx.fillText(run.ch, 0, 0);
      ctx.restore();
    }
    const fit = fitTransform(measurement.ink, side, { ratio: 1, scaleX: t.sx, scaleY: t.sy, offsetX: t.ox, offsetY: t.oy });
    return {
      canvas,
      measurement,
      fit,
      metrics: { side: px, res, dpi: 96 * res, pt, emPx: side, inkW: measurement.ink.w, inkH: measurement.ink.h, physicalMm: physicalMm(px, res) }
    };
  }
  const fit = fitTransform(measurement.ink, side, opts);
  ctx.setTransform(res, 0, 0, res, 0, 0);
  ctx.fillStyle = inkColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  if (model.kind === 'vector') {
    const scale = Math.min(fit.boxW / model.bounds.w, fit.boxH / model.bounds.h);
    const tx = fit.targetCx - (model.bounds.x + model.bounds.w / 2) * scale;
    const ty = fit.targetCy - (model.bounds.y + model.bounds.h / 2) * scale;
    ctx.save();
    ctx.translate(tx, ty);
    ctx.scale(scale, scale);
    for (const p of model.paths) {
      const path = new Path2D(p.d);
      ctx.save();
      if (p.matrix) ctx.transform(...p.matrix);
      if (p.clip) ctx.clip(new Path2D(p.clip), 'nonzero');
      if (p.fill && p.fill !== 'none') {
        ctx.fillStyle = p.fill === 'currentColor' ? inkColor : p.fill;
        ctx.fill(path);
      }
      if (p.stroke) {
        ctx.strokeStyle = p.stroke === 'currentColor' ? inkColor : p.stroke;
        ctx.lineWidth = p.strokeWidth || 40;
        ctx.lineCap = p.lineCap || 'round';
        ctx.lineJoin = p.lineJoin || 'round';
        ctx.stroke(path);
      }
      if (!p.fill && !p.stroke) {
        ctx.fillStyle = inkColor;
        ctx.fill(path);
      }
      ctx.restore();
    }
    ctx.restore();
  } else {
    ctx.translate(fit.targetCx, fit.targetCy);
    ctx.scale(fit.sx, fit.sy);
    ctx.translate(-fit.inkCx, -fit.inkCy);
    for (const item of measurement.items) {
      ctx.save();
      if (item.transform !== 'none') {
        ctx.translate(item.cx, item.cy);
        if (item.transform === 'mirror') ctx.scale(-1, 1);
        else if (item.transform === 'rotate') ctx.rotate(Math.PI);
        ctx.translate(-item.cx, -item.cy);
      }
      ctx.font = item.font;
      ctx.fillText(item.ch, item.cx, item.baseline);
      ctx.restore();
    }
  }
  return {
    canvas,
    measurement,
    fit,
    metrics: {
      side: px, res, dpi: 96 * res, pt,
      emPx: side,
      inkW: measurement.ink.w * fit.sx,
      inkH: measurement.ink.h * fit.sy,
      physicalMm: physicalMm(px, res)
    }
  };
}

/* ---------------------------------------------------------------- svg */
export function modelToSvg(model, opts = {}) {
  const pt = opts.pt ?? 12;
  const side = ptToPx(pt);
  const inkColor = opts.fill || '#000000';
  const measurement = measureModel(model, side);
  const fit = fitTransform(measurement.ink, side, opts);
  const svgFamily = fontStackCss(model.fontId || 'simsun', 'serif');
  const title = opts.title || (model.kind === 'vector' ? 'Constructed glyph' : leafChars(parseIds(model.source?.ids || '') || { type: 'leaf', ch: '' }).join('') || model.source?.text || 'Glyph');
  const parts = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${round(pt, 3)}pt" height="${round(pt, 3)}pt" viewBox="0 0 ${round(side, 3)} ${round(side, 3)}">`);
  parts.push(`<title>${escapeXml(title)}</title>`);
  parts.push(`<metadata><bnkn:generator xmlns:bnkn="https://character.wenxuanxu.uk/ns">Wenxuan Xu's Character; ${escapeXml(model.kind)}; ${escapeXml(model.source?.ids || model.source?.text || '')}</bnkn:generator></metadata>`);
  if (model.kind === 'vector') {
    const scale = Math.min(fit.boxW / model.bounds.w, fit.boxH / model.bounds.h);
    const tx = fit.targetCx - (model.bounds.x + model.bounds.w / 2) * scale;
    const ty = fit.targetCy - (model.bounds.y + model.bounds.h / 2) * scale;
    parts.push(`<g transform="translate(${round(tx, 3)} ${round(ty, 3)}) scale(${round(scale, 6)})">`);
    const clipDefs = [];
    let clipSeq = 0;
    for (const p of model.paths) {
      const mt = p.matrix ? ` transform="matrix(${p.matrix.map((n) => round(n, 6)).join(' ')})"` : '';
      let clipAttr = '';
      if (p.clip) {
        const id = `bnkn-clip-${clipSeq++}`;
        clipDefs.push(`<clipPath id="${id}"><path d="${escapeXml(p.clip)}"/></clipPath>`);
        clipAttr = ` clip-path="url(#${id})"`;
      }
      const fill = p.fill === 'none' ? 'none' : p.fill === 'currentColor' || !p.fill ? (p.stroke ? 'none' : inkColor) : p.fill;
      const stroke = p.stroke ? (p.stroke === 'currentColor' ? inkColor : p.stroke) : null;
      const strokeAttr = stroke ? ` stroke="${escapeXml(stroke)}" stroke-width="${p.strokeWidth || 40}" stroke-linecap="${p.lineCap || 'round'}" stroke-linejoin="${p.lineJoin || 'round'}"` : '';
      parts.push(`<path d="${escapeXml(p.d)}" fill="${escapeXml(fill)}"${strokeAttr}${clipAttr}${mt}/>`);
    }
    if (clipDefs.length) parts.splice(parts.length - 1, 0, `<defs>${clipDefs.join('')}</defs>`);
    parts.push('</g>');
  } else if ((opts.fitMode ?? 'em') === 'em') {
    const t = emScale(opts);
    parts.push(`<g transform="translate(${round(side / 2 + t.ox * side, 3)} ${round(side / 2 + t.oy * side, 3)}) scale(${round(t.sx, 6)} ${round(t.sy, 6)}) translate(${round(-side / 2, 3)} ${round(-side / 2, 3)})">`);
    parts.push(`<g font-family="${escapeXml(svgFamily)}" font-weight="${model.bold ? 700 : 400}" fill="${escapeXml(inkColor)}">`);
    const tight = model.kind === 'ids' && model.runs.length > 1 && (opts.tight ?? true);
    for (let i = 0; i < model.runs.length; i++) {
      const run = model.runs[i];
      const box = { x: run.box.x * side, y: run.box.y * side, w: run.box.w * side, h: run.box.h * side };
      const cx = box.x + box.w / 2;
      const cy = box.y + box.h / 2;
      let mx = 1;
      let my = 1;
      if (run.transform === 'mirror') mx = -1;
      else if (run.transform === 'rotate') { mx = -1; my = -1; }
      const item = measurement.items[i];
      if (tight && item && item.rect.w > 0 && item.rect.h > 0) {
        const sx = box.w / item.rect.w;
        const sy = box.h / item.rect.h;
        parts.push(`<g transform="translate(${round(cx, 3)} ${round(cy, 3)}) scale(${round(mx, 3)} ${round(my, 3)}) translate(${round(-cx, 3)} ${round(-cy, 3)}) translate(${round(box.x - item.rect.x * sx, 3)} ${round(box.y - item.rect.y * sy, 3)}) scale(${round(sx, 6)} ${round(sy, 6)})"><text x="${round(item.cx, 3)}" y="${round(item.baseline, 3)}" font-size="${round(item.fontSize, 3)}" text-anchor="middle">${escapeXml(item.ch)}</text></g>`);
        continue;
      }
      const fontSize = Math.min(box.w, box.h);
      if (fontSize <= 0) continue;
      parts.push(`<g transform="translate(${round(cx, 3)} ${round(cy, 3)}) scale(${round((mx * box.w) / fontSize, 6)} ${round((my * box.h) / fontSize, 6)})"><text x="0" y="0" font-size="${round(fontSize, 3)}" text-anchor="middle" dominant-baseline="central">${escapeXml(run.ch)}</text></g>`);
    }
    parts.push('</g></g>');
  } else {
    parts.push(`<g transform="translate(${round(fit.targetCx, 3)} ${round(fit.targetCy, 3)}) scale(${round(fit.sx, 6)} ${round(fit.sy, 6)}) translate(${round(-fit.inkCx, 3)} ${round(-fit.inkCy, 3)})">`);
    parts.push(`<g font-family="${escapeXml(svgFamily)}" font-weight="${model.bold ? 700 : 400}" text-anchor="middle" fill="${escapeXml(inkColor)}">`);
    for (const item of measurement.items) {
      let transform = '';
      if (item.transform === 'mirror') transform = ` transform="translate(${round(item.cx * 2, 3)} 0) scale(-1 1)"`;
      else if (item.transform === 'rotate') transform = ` transform="rotate(180 ${round(item.cx, 3)} ${round(item.cy, 3)})"`;
      parts.push(`<text x="${round(item.cx, 3)}" y="${round(item.baseline, 3)}" font-size="${round(item.fontSize, 3)}"${transform}>${escapeXml(item.ch)}</text>`);
    }
    parts.push('</g></g>');
  }
  parts.push('</svg>');
  return parts.join('');
}

function round(n, d = 2) { const p = 10 ** d; return Math.round(n * p) / p; }

/* ---------------------------------------------------------------- png */
export function inflateDpi(blob, dpi) {
  return blob.arrayBuffer().then((buf) => {
    const bytes = new Uint8Array(buf);
    if (bytes.length < 33 || bytes[0] !== 0x89 || bytes[1] !== 0x50) return blob;
    const ppm = Math.round(dpi / 0.0254);
    const chunk = new Uint8Array(21);
    const dv = new DataView(chunk.buffer);
    dv.setUint32(0, 9);
    chunk.set([0x70, 0x48, 0x59, 0x73], 4); // pHYs
    dv.setUint32(8, ppm);
    dv.setUint32(12, ppm);
    chunk[16] = 1;
    const crcInput = chunk.slice(4, 17);
    dv.setUint32(17, crc32(crcInput));
    const out = new Uint8Array(bytes.length + chunk.length);
    out.set(bytes.slice(0, 33), 0);
    out.set(chunk, 33);
    out.set(bytes.slice(33), 33 + chunk.length);
    return new Blob([out], { type: 'image/png' });
  });
}

export async function renderPng(model, opts = {}) {
  const result = renderModelToCanvas(model, opts);
  const raw = await canvasToBlob(result.canvas, 'image/png');
  const dpi = 96 * (opts.res ?? 1);
  const blob = await inflateDpi(raw, dpi);
  return { blob, ...result };
}

/* ---------------------------------------------------------------- helpers */
export function idsFromText(text) {
  if (!text) return null;
  if (IDC_RE.test(text) && parseIds(text)) return text;
  return null;
}
export function leavesForModel(model) {
  if (model.kind === 'vector') return [];
  return model.leaves || [...new Set(model.runs.map((r) => r.ch))];
}
export function modelLabel(model) {
  if (!model) return '';
  if (model.kind === 'text') return model.source.text;
  if (model.kind === 'ids') return model.source.ids;
  return model.source?.label || 'vector';
}
