import { FONT_BY_ID, canvasFont } from './fonts.js';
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
const GAP = 0.018;

function layoutNode(node, box, runs) {
  if (!node) return;
  if (node.type === 'leaf') {
    runs.push({ ch: node.ch, box: { ...box }, transform: 'none' });
    return;
  }
  const info = IDC_BY_OP.get(node.op);
  if (!info) throw new Error('Unknown IDS operator: ' + node.op);
  const { x, y, w, h } = box;
  if (info.layout === 'lr' || info.layout === 'lr3') {
    const n = info.arity;
    const cw = (w - GAP * (n - 1)) / n;
    node.children.forEach((child, i) => layoutNode(child, { x: x + i * (cw + GAP), y, w: cw, h }, runs));
  } else if (info.layout === 'tb' || info.layout === 'tb3') {
    const n = info.arity;
    const ch = (h - GAP * (n - 1)) / n;
    node.children.forEach((child, i) => layoutNode(child, { x, y: y + i * (ch + GAP), w, h: ch }, runs));
  } else if (info.layout === 'surround') {
    const size = 0.54;
    const spots = {
      center: [0.23, 0.23], bottom: [0.23, 0.44], top: [0.23, 0.02], right: [0.46, 0.23],
      left: [0.02, 0.23], 'bottom-right': [0.46, 0.44], 'bottom-left': [0.02, 0.44],
      'top-right': [0.46, 0.02], 'top-left': [0.02, 0.02]
    };
    const [ix, iy] = spots[info.pos] || spots.center;
    layoutNode(node.children[0], { x, y, w, h }, runs);
    layoutNode(node.children[1], { x: x + ix * w, y: y + iy * h, w: w * size, h: h * size }, runs);
  } else if (info.layout === 'overlay') {
    layoutNode(node.children[0], { x, y, w, h }, runs);
    const inset = 0.05;
    layoutNode(node.children[1], { x: x + inset * w, y: y + inset * h, w: w * (1 - 2 * inset), h: h * (1 - 2 * inset) }, runs);
  } else if (info.layout === 'mirror' || info.layout === 'rotate') {
    const before = runs.length;
    layoutNode(node.children[0], { x, y, w, h }, runs);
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
  layoutNode(node, { x: 0, y: 0, w: 1, h: 1 }, runs);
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
    const fontSize = Math.min(box.w, box.h) * 0.985;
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
      if (p.stroke) {
        ctx.strokeStyle = p.stroke === 'currentColor' ? inkColor : p.stroke;
        ctx.lineWidth = p.strokeWidth || 40;
        ctx.lineCap = p.lineCap || 'round';
        ctx.lineJoin = p.lineJoin || 'round';
        ctx.stroke(path);
      } else {
        ctx.fillStyle = p.fill && p.fill !== 'currentColor' ? p.fill : inkColor;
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
  const f = FONT_BY_ID.get(model.fontId);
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
    for (const p of model.paths) {
      const mt = p.matrix ? ` transform="matrix(${p.matrix.map((n) => round(n, 6)).join(' ')})"` : '';
      if (p.stroke) {
        const stroke = p.stroke === 'currentColor' ? inkColor : p.stroke;
        parts.push(`<path d="${escapeXml(p.d)}" fill="none" stroke="${escapeXml(stroke)}" stroke-width="${p.strokeWidth || 40}" stroke-linecap="${p.lineCap || 'round'}" stroke-linejoin="${p.lineJoin || 'round'}"${mt}/>`);
      } else {
        const fill = p.fill && p.fill !== 'currentColor' ? p.fill : inkColor;
        parts.push(`<path d="${escapeXml(p.d)}" fill="${escapeXml(fill)}"${mt}/>`);
      }
    }
    parts.push('</g>');
  } else {
    parts.push(`<g transform="translate(${round(fit.targetCx, 3)} ${round(fit.targetCy, 3)}) scale(${round(fit.sx, 6)} ${round(fit.sy, 6)}) translate(${round(-fit.inkCx, 3)} ${round(-fit.inkCy, 3)})">`);
    parts.push(`<g font-family="${escapeXml(f?.family || 'SimSun')}" font-weight="${model.bold ? 700 : 400}" text-anchor="middle" fill="${escapeXml(inkColor)}">`);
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
