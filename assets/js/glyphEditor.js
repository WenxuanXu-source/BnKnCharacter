/*
 * Stroke-level editor for a composed glyph.
 *
 * The composed glyph is converted to outlines (exact font contours when the
 * Local Font Access API is available, otherwise traced). Every contour becomes
 * an editable object: move, scale, rotate, thicken, delete; marquee-select
 * several strokes; select a whole component; add printed strokes from the
 * stroke library or draw a freehand ribbon.
 */
import { el, uid } from './util.js';
import { glyphOutlines, ensureOutlineFontAccess, traceAlphaMask, orientLoops, rdp, smoothen } from './outline.js';
import { makeOutline } from './stroke.js';
import { STROKE_LIB } from './strokeLib.js';
import { t } from './i18n.js';
import { CONFIG } from './config.js';

const SIZE = 1000;
const INK = '#14110d';
const ACCENT = '#d9862a';

const TEMPLATES = {
  heng: [[200, 480], [800, 480]],
  shu: [[500, 150], [500, 850]],
  pie: [[720, 220], [320, 800]],
  na: [[300, 250], [720, 800]],
  dian: [[440, 380], [560, 560]],
  ti: [[320, 700], [700, 500]],
  zhe: [[260, 320], [700, 320], [700, 620]],
  wangou: [[380, 240], [380, 700], [700, 660]],
  shugou: [[500, 240], [500, 740], [430, 670]],
  henggou: [[260, 380], [740, 380], [670, 310]],
  hengzhe: [[260, 340], [700, 340], [700, 640]],
  shuzhe: [[400, 240], [400, 700], [760, 700]],
  piezhe: [[380, 240], [640, 600], [800, 600]],
  piedian: [[380, 240], [640, 600], [800, 690]],
  hengpie: [[260, 380], [660, 380], [400, 740]],
  hengzhegou: [[260, 300], [740, 300], [740, 600], [670, 530]],
  shuxiegou: [[440, 240], [500, 700], [660, 780]],
  shuwangou: [[380, 200], [380, 740], [660, 790]],
  complex: [[260, 260], [740, 740]]
};
const STROKE_TYPES = Object.keys(TEMPLATES);

/* ---------------------------------------------------------------- matrices */
function mul(a, b) {
  return [
    a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]
  ];
}
function apply(m, p) { return { x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] }; }
function invert(m) {
  const det = m[0] * m[3] - m[1] * m[2] || 1;
  return [
    m[3] / det, -m[1] / det, -m[2] / det, m[0] / det,
    (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det
  ];
}
function translateMatrix(tx, ty) { return [1, 0, 0, 1, tx, ty]; }
function rotateMatrix(rad) { const c = Math.cos(rad), s = Math.sin(rad); return [c, s, -s, c, 0, 0]; }
function scaleMatrix(kx, ky) { return [kx, 0, 0, ky, 0, 0]; }
function aroundCenter(m, cx, cy) { return mul(mul(translateMatrix(cx, cy), m), translateMatrix(-cx, -cy)); }

function pathBounds(d) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const nums = String(d).match(/-?[\d.]+(?:e[-+]?\d+)?/gi) || [];
  for (let i = 0; i + 1 < nums.length; i += 2) {
    const x = Number(nums[i]), y = Number(nums[i + 1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y);
    x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  if (!Number.isFinite(x0)) return { x: 0, y: 0, w: 1, h: 1 };
  return { x: x0, y: y0, w: Math.max(x1 - x0, 0.001), h: Math.max(y1 - y0, 0.001) };
}
function unionBounds(list) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const b of list) {
    x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h);
  }
  if (!Number.isFinite(x0)) return { x: 0, y: 0, w: 1, h: 1 };
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
function ribbon(points, width) {
  if (points.length < 2) return '';
  const left = [], right = [];
  for (let i = 0; i < points.length; i++) {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];
    let tx = next.x - prev.x, ty = next.y - prev.y;
    const l = Math.hypot(tx, ty) || 1;
    tx /= l; ty /= l;
    const hw = width / 2;
    left.push({ x: points[i].x - ty * hw, y: points[i].y + tx * hw });
    right.push({ x: points[i].x + ty * hw, y: points[i].y - tx * hw });
  }
  return 'M ' + left.map((p) => `${p.x} ${p.y}`).join(' L ') + ' L ' + right.reverse().map((p) => `${p.x} ${p.y}`).join(' L ') + ' Z';
}

/* ---------------------------------------------------------------- stroke skeletons */
const STROKE_DATA_KEY = 'bnkc-stroke-data-cache-v2';
const strokeMem = new Map();
let strokeStore = null;

function readStrokeStore() {
  if (strokeStore) return strokeStore;
  try { strokeStore = JSON.parse(localStorage.getItem(STROKE_DATA_KEY) || '{}') || {}; } catch { strokeStore = {}; }
  return strokeStore;
}

function writeStrokeStore() {
  try {
    const store = readStrokeStore();
    const keys = Object.keys(store);
    if (keys.length > 180) for (const k of keys.slice(0, keys.length - 180)) delete store[k];
    localStorage.setItem(STROKE_DATA_KEY, JSON.stringify(store));
  } catch {}
}

/**
 * Per-character stroke skeletons and stroke outlines from hanzi-writer-data
 * (Make Me a Hanzi, Arphic Public Licence). Cached locally after first use.
 */
async function loadStrokeData(ch) {
  if (!ch) return null;
  if (strokeMem.has(ch)) return strokeMem.get(ch);
  const store = readStrokeStore();
  if (Object.prototype.hasOwnProperty.call(store, ch)) {
    const value = store[ch];
    if (value && typeof value === 'object' && Array.isArray(value.medians)) {
      strokeMem.set(ch, value);
      return value;
    }
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) { strokeMem.set(ch, null); return null; }
  const bases = CONFIG.hanziDataBases || [CONFIG.hanziDataBase];
  for (const base of bases) {
    try {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 4500) : 0;
      const res = await fetch(`${base}${encodeURIComponent(ch)}.json`, { signal: ctrl?.signal });
      if (timer) clearTimeout(timer);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      const medians = Array.isArray(data?.medians) ? data.medians : null;
      const strokes = Array.isArray(data?.strokes) ? data.strokes : null;
      if (!medians?.length) continue;
      const value = { medians, strokes };
      strokeMem.set(ch, value);
      store[ch] = value;
      writeStrokeStore();
      return value;
    } catch (err) {
      // try the next mirror
    }
  }
  strokeMem.set(ch, null);
  return null;
}

/* ---------------------------------------------------------------- mount */
export async function mountResultEditor({ host, model, fontId, bold, onExit, onExport, initialState = null }) {
  let styleId = fontId;
  let isBold = bold;
  let strokes = [];
  let selected = new Set();
  let tool = 'select';
  let addType = 'heng';
  let addWidth = 30;
  let drag = null;
  let marquee = null;
  let libraryOpen = false;
  let libTab = 'param';
  let raf = 0;
  let destroyed = false;
  let parts = [];
  const history = [];
  const future = [];
  let sourceModel = model;

  host.innerHTML = '';
  host.classList.add('is-editing');
  host.innerHTML = `
    <div class="gz-toolbar">
      <button type="button" data-etool="select" class="is-active">${t('draw.select')}</button>
      <button type="button" data-etool="add">${t('studio.addStroke')}</button>
      <button type="button" data-etool="freehand">${t('studio.freehand')}</button>
      <button type="button" data-etool="cut" title="${t('studio.cutHint')}">${t('studio.cutTool')}</button>
      <button type="button" data-emerge title="${t('studio.mergeHint')}">${t('studio.mergeStrokes')}</button>
      <button type="button" data-elib>${t('studio.strokeLibrary')}</button>
      <span class="sep"></span>
      <select data-addtype>${STROKE_TYPES.map((id) => `<option value="${id}">${t('strokes.' + id)}</option>`).join('')}</select>
      <label style="display:flex;align-items:center;gap:4px">${t('common.width')}<input type="range" min="8" max="90" value="${addWidth}" data-addwidth></label>
      <span class="sep"></span>
      <label style="display:flex;align-items:center;gap:4px">${t('studio.strokeWeight')}<input type="range" min="0" max="100" value="0" data-weight></label>
      <span class="sep"></span>
      <button type="button" data-eundo>${t('common.undo')}</button>
      <button type="button" data-eredo>${t('common.redo')}</button>
      <button type="button" data-edelete>${t('common.delete')}</button>
      <button type="button" data-efinish>${t('studio.done')}</button>
    </div>
    <div class="gz-stage">
      <canvas data-ecanvas></canvas>
    </div>
    <div class="gz-library" data-library hidden>
      <div class="gz-lib-head"><span>${t('studio.strokeLibrary')}</span><span class="hint">${t('studio.libraryHint')}</span></div>
      <div class="gz-lib-tabs">
        <button type="button" data-libt="param" class="is-active">${t('studio.libParam')}</button>
        <button type="button" data-libt="glyph">${t('studio.libGlyph')}</button>
      </div>
      <div class="gz-lib-scroll" data-lib-scroll></div>
      <div class="gz-lib-scroll gz-lib-glyph" data-lib-glyph hidden></div>
    </div>
    <div class="gz-parts" data-parts></div>
    <div class="gz-split" data-split-note></div>
    <div class="gz-hint">${t('studio.editHint')}<br>${t('studio.traceNote')}</div>`;

  const stage = host.querySelector('.gz-stage');
  const canvas = host.querySelector('[data-ecanvas]');
  const ctx = canvas.getContext('2d');

  function schedule() { if (!raf) raf = requestAnimationFrame(render); }
  function resize() {
    const dpr = window.devicePixelRatio || 1;
    const rect = stage.getBoundingClientRect();
    const side = Math.max(220, Math.min(rect.width, rect.height || rect.width));
    canvas.style.width = side + 'px';
    canvas.style.height = side + 'px';
    canvas.width = Math.round(side * dpr);
    canvas.height = Math.round(side * dpr);
    render();
  }
  const ro = new ResizeObserver(() => resize());

  /* ---------------------------------------------------------------- extraction */
  let splitNoteText = '';

  function boundsOfPaths(paths) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const d of paths) {
      const b = pathBounds(d);
      x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y);
      x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h);
    }
    if (!Number.isFinite(x0)) return { x: 0, y: 0, w: 1, h: 1 };
    return { x: x0, y: y0, w: Math.max(x1 - x0, 0.001), h: Math.max(y1 - y0, 0.001) };
  }

  function mapBounds(b, m) {
    const pts = [
      apply(m, { x: b.x, y: b.y }), apply(m, { x: b.x + b.w, y: b.y }),
      apply(m, { x: b.x, y: b.y + b.h }), apply(m, { x: b.x + b.w, y: b.y + b.h })
    ];
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  }

  /**
   * hanzi-writer medians and per-stroke outlines share a y-up frame; glyph
   * outlines are y-down. Returns both the medians mapped into the ink box and
   * the affine matrix that maps stroke outline paths into the same box.
   *
   * The frame must come from the union of the stroke OUTLINES, not from the
   * median skeleton: medians are centre lines and stop half a stroke-width
   * short of the ink edge, so fitting them to the ink box shrinks and shifts
   * every stroke shape.
   */
  function medianFrame(medians, ink, shapes) {
    let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
    const add = (x0, y0, x1, y1) => {
      bx0 = Math.min(bx0, x0); by0 = Math.min(by0, y0);
      bx1 = Math.max(bx1, x1); by1 = Math.max(by1, y1);
    };
    for (const d of shapes || []) {
      try {
        const b = pathBounds(d);
        if (Number.isFinite(b.x)) add(b.x, b.y, b.x + b.w, b.y + b.h);
      } catch {}
    }
    if (!Number.isFinite(bx0)) {
      for (const m of medians) {
        for (const p of m) {
          if (!Array.isArray(p) || p.length < 2) continue;
          add(p[0], p[1], p[0], p[1]);
        }
      }
    }
    if (!Number.isFinite(bx0)) return null;
    const mw = Math.max(bx1 - bx0, 1e-4);
    const mh = Math.max(by1 - by0, 1e-4);
    const sx = ink.w / mw;
    const sy = ink.h / mh;
    const matrix = [sx, 0, 0, -sy, ink.x - bx0 * sx, ink.y + by1 * sy];
    const list = medians
      .map((m) => (Array.isArray(m) ? m : [])
        .filter((p) => Array.isArray(p) && p.length >= 2)
        .map(([x, y]) => ({ x: matrix[0] * x + matrix[4], y: matrix[3] * y + matrix[5] })))
      .filter((m) => m.length >= 2);
    return { list, matrix };
  }

  function samplePolyline(pts, step) {
    const out = [];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      const n = Math.max(1, Math.ceil(d / step));
      for (let k = 0; k < n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
    }
    if (pts.length) out.push(pts[pts.length - 1]);
    return out;
  }

  /**
   * Vector clip cells: the glyph ink is partitioned into per-stroke regions.
   *
   * The raster carries a padding margin and fits all ink strictly inside the
   * canvas, because marching squares cannot close a contour that touches the
   * border — an unpadded raster silently dropped strokes that reached the box
   * edge (the "glyph loses a stroke when edited" bug).
   *
   * Every ink pixel joins the stroke whose centre line is nearest (multi-source
   * breadth-first flood seeded along the skeletons); later strokes win distance
   * ties, mirroring paint order. After tracing, the cells are rasterised back
   * and any ink left uncovered is appended as its own cell, so no ink can be
   * lost.
   */
  const RASTER = 640;
  const RASTER_PAD = 24;

  function loopToPath(loop) {
    const fmt = (v) => Math.round(v * 100) / 100;
    return `M ${loop.map((p) => `${fmt(p.x)} ${fmt(p.y)}`).join(' L ')} Z`;
  }

  function buildCells(glyphD, medEd, boldWeight) {
    const K = medEd.length;
    if (!K) return { cells: [], residue: [] };
    const gb = pathBounds(glyphD);
    const wx = Math.min(0, gb.x), wy = Math.min(0, gb.y);
    const ww = Math.max(SIZE, gb.x + gb.w) - wx;
    const wh = Math.max(SIZE, gb.y + gb.h) - wy;
    const S = RASTER + RASTER_PAD * 2;
    const scale = RASTER / Math.max(ww, wh);
    const cx = wx + ww / 2, cy = wy + wh / 2;
    const ox = S / 2 - cx * scale;
    const oy = S / 2 - cy * scale;
    const toGlyph = (x, y) => ({ x: (x - ox) / scale, y: (y - oy) / scale });
    const canvas = document.createElement('canvas');
    canvas.width = S; canvas.height = S;
    const gctx = canvas.getContext('2d', { willReadFrequently: true });
    gctx.setTransform(scale, 0, 0, scale, ox, oy);
    gctx.fillStyle = '#000';
    const glyphPath = new Path2D(glyphD);
    gctx.fill(glyphPath, 'nonzero');
    if (boldWeight > 0) {
      gctx.strokeStyle = '#000';
      gctx.lineWidth = boldWeight;
      gctx.lineJoin = 'round';
      gctx.lineCap = 'round';
      gctx.stroke(glyphPath);
    }
    const img = gctx.getImageData(0, 0, S, S).data;
    const ink = new Uint8Array(S * S);
    let inkCount = 0;
    for (let i = 0; i < ink.length; i++) {
      const a = img[i * 4 + 3];
      ink[i] = a;
      if (a > 127) inkCount++;
    }
    if (!inkCount) return { cells: [], residue: [] };

    // multi-source BFS over the ink, seeded from every stroke's centre line:
    // each ink pixel belongs to the stroke whose skeleton is nearest, so one
    // piece per stroke keeps its natural (possibly forked) shape.
    const assign = new Int16Array(S * S).fill(-1);
    const queue = new Int32Array(S * S * 2);
    let tail = 0;
    // later strokes seed first so they win distance ties at junctions
    for (let k = K - 1; k >= 0; k--) {
      for (const p of samplePolyline(medEd[k], 2)) {
        const x = Math.round(p.x * scale + ox), y = Math.round(p.y * scale + oy);
        if (x < 0 || y < 0 || x >= S || y >= S) continue;
        const idx = y * S + x;
        if (assign[idx] < 0) { assign[idx] = k; queue[tail++] = idx; }
      }
    }
    const flood = (throughAll) => {
      let head = 0;
      while (head < tail) {
        const idx = queue[head++];
        const k = assign[idx];
        if (k < 0) continue;
        const x = idx % S;
        const y = (idx - x) / S;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= S) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= S) continue;
            const qi = ny * S + nx;
            if (assign[qi] >= 0) continue;
            if (!throughAll && ink[qi] <= 127) continue;
            assign[qi] = k;
            queue[tail++] = qi;
          }
        }
      }
    };
    flood(false);
    // detached ink that no seed reached: flood through empty space as well
    let missing = 0;
    for (let i = 0; i < S * S; i++) if (ink[i] > 127 && assign[i] < 0) missing++;
    if (missing) {
      tail = 0;
      for (let i = 0; i < S * S; i++) if (assign[i] >= 0) queue[tail++] = i;
      flood(true);
      for (let i = 0; i < S * S; i++) if (ink[i] > 127 && assign[i] < 0) assign[i] = 0;
    }

    // grow every stroke region 3px over ALL neighbours (not just opaque ink):
    // glyph paths can contain hairline seams of semi-transparent pixels that
    // would otherwise stay uncovered between two cells
    const masks = [];
    for (let k = 0; k < K; k++) masks.push(new Uint8Array(S * S));
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const idx = y * S + x;
        if (ink[idx] <= 127) continue;
        const k = assign[idx];
        if (k < 0) continue;
        const mask = masks[k];
        for (let dy = -3; dy <= 3; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= S) continue;
          for (let dx = -3; dx <= 3; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= S) continue;
            mask[ny * S + nx] = 255;
          }
        }
      }
    }

    const cells = [];
    for (let k = 0; k < K; k++) {
      const loops = traceAlphaMask(masks[k], S, S, 127);
      if (!loops.length) { cells.push(null); continue; }
      const mapped = orientLoops(loops.map((loop) => loop.map((p) => toGlyph(p.x, p.y))))
        .map((loop) => {
          const simple = rdp(loop, 1.0);
          return simple.length >= 3 ? simple : loop;
        })
        .filter((loop) => loop.length >= 3);
      if (!mapped.length) { cells.push(null); continue; }
      const d = mapped.map(loopToPath).join(' ');
      cells.push({ d, bounds: pathBounds(d) });
    }

    // safety net: rasterise the cells again and collect any uncovered ink
    const cover = document.createElement('canvas');
    cover.width = S; cover.height = S;
    const cctx = cover.getContext('2d', { willReadFrequently: true });
    cctx.setTransform(scale, 0, 0, scale, ox, oy);
    cctx.fillStyle = '#000';
    for (const c of cells) if (c) cctx.fill(new Path2D(c.d), 'nonzero');
    const cimg = cctx.getImageData(0, 0, S, S).data;
    const loose = new Uint8Array(S * S);
    let looseCount = 0;
    for (let i = 0; i < S * S; i++) {
      if (ink[i] > 127 && cimg[i * 4 + 3] <= 127) { loose[i] = 255; looseCount++; }
    }
    const residue = [];
    if (looseCount > 24) {
      const seen = new Uint8Array(S * S);
      const comps = [];
      for (let i = 0; i < S * S; i++) {
        if (!loose[i] || seen[i]) continue;
        const stack = [i];
        seen[i] = 1;
        const pix = [];
        while (stack.length) {
          const idx = stack.pop();
          pix.push(idx);
          const x = idx % S, y = (idx - x) / S;
          for (let dy = -1; dy <= 1; dy++) {
            const ny = y + dy;
            if (ny < 0 || ny >= S) continue;
            for (let dx = -1; dx <= 1; dx++) {
              const nx = x + dx;
              if (nx < 0 || nx >= S) continue;
              const qi = ny * S + nx;
              if (loose[qi] && !seen[qi]) { seen[qi] = 1; stack.push(qi); }
            }
          }
        }
        if (pix.length >= 24) comps.push(pix);
      }
      for (const pix of comps.slice(0, 40)) {
        const m = new Uint8Array(S * S);
        for (const idx of pix) {
          const x = idx % S, y = (idx - x) / S;
          for (let dy = -1; dy <= 1; dy++) {
            const ny = y + dy;
            if (ny < 0 || ny >= S) continue;
            for (let dx = -1; dx <= 1; dx++) {
              const nx = x + dx;
              if (nx < 0 || nx >= S) continue;
              m[ny * S + nx] = 255;
            }
          }
        }
        const loops = traceAlphaMask(m, S, S, 127);
        const mapped = orientLoops(loops.map((loop) => loop.map((p) => toGlyph(p.x, p.y))))
          .map((loop) => {
            const simple = rdp(loop, 1.0);
            return simple.length >= 3 ? simple : loop;
          })
          .filter((loop) => loop.length >= 3);
        if (!mapped.length) continue;
        const d = mapped.map(loopToPath).join(' ');
        residue.push({ d, bounds: pathBounds(d) });
      }
    }
    return { cells, residue };
  }

  /**
   * 青銅範本部件的切線位置（佔槽位寬度的比例），與離線 compose3.py 同算法：
   * cutGapLeft 在 42%–92% 範圍找最寬白縫取中點（刈 → 留左半）；
   * trimRightPoke 找最右側強豎列，切去其右（舟 → 去橫畫右出頭）。
   */
  function profileFraction(kind, d, box) {
    const RS = 0.5;
    const side = Math.round(SIZE * RS);
    const cv = document.createElement('canvas');
    cv.width = side;
    cv.height = side;
    const c = cv.getContext('2d', { willReadFrequently: true });
    c.setTransform(RS, 0, 0, RS, 0, 0);
    c.fillStyle = '#000';
    c.fill(new Path2D(d), 'nonzero');
    const x0 = Math.max(0, Math.ceil(box.x * RS));
    const x1 = Math.min(side - 1, Math.floor((box.x + box.w) * RS));
    const y0 = Math.max(0, Math.ceil(box.y * RS));
    const y1 = Math.min(side - 1, Math.floor((box.y + box.h) * RS));
    if (x1 <= x0 || y1 <= y0) return null;
    const w = x1 - x0 + 1;
    const h = y1 - y0 + 1;
    const data = c.getImageData(x0, y0, w, h).data;
    const cs = new Float64Array(w);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3] > 127) cs[x]++;
    }
    if (kind === 'cutGapLeft') {
      const blankThr = Math.max(1, Math.floor(h * 0.012));
      const lo = Math.floor(w * 0.42);
      const hi = Math.floor(w * 0.92);
      let best = null;
      let start = -1;
      for (let x = lo; x <= hi; x++) {
        const blank = cs[x] <= blankThr;
        if (blank && start < 0) start = x;
        if (start >= 0 && (!blank || x === hi)) {
          const end = blank ? x : x - 1;
          if (end - start + 1 >= 5 && (!best || end - start > best[1] - best[0])) best = [start, end];
          start = -1;
        }
      }
      const cut = best ? (best[0] + best[1]) / 2 : w * 0.66;
      return cut / w;
    }
    if (kind === 'trimRightPoke') {
      const thr = 0.2 * h;
      let edge = -1;
      for (let x = w - 1; x >= 0; x--) {
        if (cs[x] >= thr) { edge = x; break; }
      }
      if (edge < 0 || edge >= w - 2) return null;
      return (edge + 1) / w;
    }
    return null;
  }

  async function extract(modelToUse) {
    await ensureOutlineFontAccess().catch(() => false);
    const runs = modelToUse.runs || [];
    const strokeLists = await Promise.all(runs.map((run) => loadStrokeData(run.ch)));
    const out = [];
    const usedMedian = new Set();
    const usedOutline = new Set();
    let usedTrace = false;
    for (let li = 0; li < runs.length; li++) {
      const run = runs[li];
      const box = { x: run.box.x * SIZE, y: run.box.y * SIZE, w: run.box.w * SIZE, h: run.box.h * SIZE };
      const tight = runs.length > 1;
      const font = await glyphOutlines(styleId, run.ch, { bold: isBold }).catch(() => null);
      if (!font) continue;
      if (font.source === 'trace') usedTrace = true;
      const emB = boundsOfPaths(font.paths);
      let boxM = tight
        ? [box.w / emB.w, 0, 0, box.h / emB.h, box.x - emB.x * (box.w / emB.w), box.y - emB.y * (box.h / emB.h)]
        : [box.w, 0, 0, box.h, box.x, box.y];
      // ⿾/⿿ mirror the composed glyph about the run box centre in the
      // preview; the editor must apply the same transform or mirrored runs
      // come out different from the preview.
      const mirror = run.transform === 'mirror' || run.transform === 'rotate';
      const flipY = run.transform === 'rotate';
      if (mirror) {
        boxM = [
          -boxM[0], boxM[1], boxM[2], flipY ? -boxM[3] : boxM[3],
          2 * box.x + box.w - boxM[4],
          flipY ? 2 * box.y + box.h - boxM[5] : boxM[5]
        ];
      }
      const glyphD = font.paths.map((d) => transformD(d, boxM)).join(' ');
      const glyphInk = mapBounds(emB, boxM);
      const boldWeight = isBold && font.source === 'glyf' ? 14 : 0;
      const data = strokeLists[li];

      // 青銅範本修正（run.op）：在槽位字形上量列投影得切線，切去多餘部分，
      // 再把保留部分重貼滿槽位 —— 幾何直接烘焙進輪廓與筆畫單元，導出無需額外裁剪。
      let opD = null;
      let opM = null;
      let opCut = 0;
      if (run.op) {
        const frac = profileFraction(run.op, glyphD, box);
        if (frac && frac > 0.08 && frac < 0.995) {
          opCut = box.x + frac * box.w;
          const line = { nx: 1, ny: 0, c: opCut };
          const kept = [];
          for (const loop of flattenPath(glyphD)) {
            if (loop.length < 3) continue;
            const side = boundsSide(loopsBounds([loop]), line);
            if (side < 0) kept.push(loop);
            else if (side === 0) kept.push(...clipLoopsFor(loop, line, true));
          }
          if (kept.length) {
            const dKept = loopsToD(kept);
            const kb = pathBounds(dKept);
            if (kb.w > 2 && kb.h > 2) {
              opM = [box.w / kb.w, 0, 0, box.h / kb.h, box.x - kb.x * (box.w / kb.w), box.y - kb.y * (box.h / kb.h)];
              opD = transformD(dKept, opM);
            }
          }
        }
      }
      const finalD = opD || glyphD;
      const opPoint = opM ? (p) => ({ x: opM[0] * p.x + opM[4], y: opM[3] * p.y + opM[5] }) : null;

      let pieces = [];
      if (data?.medians?.length) {
        const frame = medianFrame(data.medians, glyphInk, data.strokes);
        if (frame) {
          let medEd = frame.list;
          if (mirror) {
            const mcx = box.x + box.w / 2;
            const mcy = box.y + box.h / 2;
            medEd = medEd.map((m) => m.map((p) => ({ x: 2 * mcx - p.x, y: flipY ? 2 * mcy - p.y : p.y })));
          }
          const { cells, residue } = buildCells(glyphD, medEd, boldWeight);
          const addCell = (cell, centerline, extra = {}) => {
            if (!cell?.d) return;
            if (opM && cell.bounds.x >= opCut - 1.5) return; // 被切去的部件（如刂）
            let clipD = cell.d;
            let bounds = cell.bounds;
            let cl = centerline;
            if (opM) {
              clipD = transformD(cell.d, opM);
              bounds = pathBounds(clipD);
              cl = centerline ? centerline.map(opPoint) : null;
            }
            pieces.push({
              id: uid('sk'), type: 'glyph', glyphD: finalD, clips: [clipD], box: [1, 0, 0, 1, 0, 0], M: [1, 0, 0, 1, 0, 0],
              weight: boldWeight, leaf: li, char: run.ch, group: uid('gs'),
              centerline: cl, width: centerline ? 34 : 0, bounds, ...extra
            });
          };
          for (let k = 0; k < medEd.length; k++) addCell(cells[k], medEd[k]);
          for (const cell of residue) addCell(cell, null, { residual: true });
          if (pieces.length) usedMedian.add(li);
        }
      }
      if (!pieces.length) {
        const b = pathBounds(finalD);
        pieces.push({
          id: uid('sk'), type: 'glyph', glyphD: finalD, clips: [], box: [1, 0, 0, 1, 0, 0], M: [1, 0, 0, 1, 0, 0],
          weight: boldWeight, leaf: li, char: run.ch, group: uid('gs'),
          centerline: null, width: 0, bounds: b
        });
        usedOutline.add(li);
      }
      out.push(...pieces);
    }
    strokes = out;
    parts = runs.map((r, i) => ({
      char: r.ch,
      leaf: i,
      count: out.filter((s) => s.leaf === i).length,
      split: usedMedian.has(i) ? 'median' : 'outline'
    }));
    buildParts();
    if (usedMedian.size && usedOutline.size) splitNoteText = t('studio.splitMixed');
    else if (usedMedian.size) splitNoteText = t('studio.splitMedians');
    else splitNoteText = t('studio.splitOutlines');
    if (usedTrace) splitNoteText += ' ' + t('studio.traceVectorNote');
    updateSplitNote();
    render();
  }

  const LENGTHS = [
    { k: 0.55, key: 'studio.short' },
    { k: 0.8, key: 'studio.medium' },
    { k: 1.1, key: 'studio.long' },
    { k: 1.45, key: 'studio.xlong' }
  ];

  function variantRaw(type, k) {
    const tpl = TEMPLATES[type] || TEMPLATES.heng;
    const xs = tpl.map((q) => q[0]), ys = tpl.map((q) => q[1]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    return tpl.map(([x, y]) => ({ x: cx + (x - cx) * k, y: cy + (y - cy) * k }));
  }

  function buildLibrary() {
    const box = host.querySelector('[data-lib-scroll]');
    if (!box) return;
    box.innerHTML = '';
    const width = addWidth * (isBold ? 1.18 : 1);
    for (const type of STROKE_TYPES) {
      const row = el('div', { class: 'gz-lib-row' });
      row.append(el('span', { class: 'gz-lib-name', text: t('strokes.' + type) }));
      for (const len of LENGTHS) {
        const raw = variantRaw(type, len.k);
        const out = makeOutline(type, raw, styleId, width);
        const btn = el('button', { class: 'gz-lib-btn', type: 'button', title: `${t('strokes.' + type)} · ${t(len.key)}` });
        btn.innerHTML = `<svg viewBox="0 0 1000 1000" aria-hidden="true"><path d="${out.d}" fill="#14110d" fill-rule="nonzero"/></svg>`;
        btn.addEventListener('click', () => {
          snapshot();
          const stroke = {
            id: uid('sk'), d: out.d, box: [1, 0, 0, 1, 0, 0], M: [1, 0, 0, 1, 0, 0],
            weight: 0, leaf: -1, char: '', group: uid('gs'), centerline: raw,
            path: new Path2D(out.d), bounds: pathBounds(out.d),
            parametric: { raw, type, width }, width
          };
          strokes.push(stroke);
          setSelection([stroke.id]);
        });
        row.append(btn);
      }
      box.append(row);
    }
  }

  /* ------------------------------------------------ real-typeface strokes */
  const glyphLibJobs = new Map();
  let glyphLibToken = 0;

  function glyphLibChar(ch) {
    const key = styleId + '|' + ch;
    if (glyphLibJobs.has(key)) return glyphLibJobs.get(key);
    const job = (async () => {
      const font = await glyphOutlines(styleId, ch).catch(() => null);
      if (!font) return null;
      const data = await loadStrokeData(ch);
      if (!data?.medians?.length) return null;
      const emB = boundsOfPaths(font.paths);
      const m = [SIZE / emB.w, 0, 0, SIZE / emB.h, -emB.x * (SIZE / emB.w), -emB.y * (SIZE / emB.h)];
      const glyphD = font.paths.map((d) => transformD(d, m)).join(' ');
      const ink = mapBounds(emB, m);
      const frame = medianFrame(data.medians, ink, data.strokes);
      if (!frame) return null;
      const { cells } = buildCells(glyphD, frame.list, 0);
      return { glyphD, cells, medEd: frame.list };
    })().catch(() => null);
    glyphLibJobs.set(key, job);
    return job;
  }

  function glyphThumb(item, k) {
    const cell = item.cells[k];
    const cv = document.createElement('canvas');
    cv.width = 80;
    cv.height = 80;
    const c = cv.getContext('2d');
    const s = 80 / SIZE;
    c.setTransform(s, 0, 0, s, 0, 0);
    c.clip(new Path2D(cell.d), 'nonzero');
    c.fillStyle = '#f7f1e3';
    c.fill(new Path2D(item.glyphD), 'nonzero');
    return cv;
  }

  function buildGlyphLibrary() {
    const box = host.querySelector('[data-lib-glyph]');
    if (!box) return;
    const token = ++glyphLibToken;
    box.innerHTML = '';
    const jobs = [];
    for (const main of STROKE_LIB.mains) {
      box.append(el('div', { class: 'gz-lib-sec', text: t('strokes.' + main) }));
      for (const sub of STROKE_LIB.subs[main]) {
        const row = el('div', { class: 'gz-lib-row' });
        row.append(el('span', { class: 'gz-lib-name', text: t('libsub.' + sub) }));
        const slots = [];
        for (const [ch, k] of STROKE_LIB.examples[sub] || []) {
          const btn = el('button', { class: 'gz-lib-btn', type: 'button', title: `${t('libsub.' + sub)} · ${ch}` });
          btn.disabled = true;
          row.append(btn);
          slots.push({ ch, k, btn });
        }
        for (let i = slots.length; i < 5; i++) row.append(el('span', { class: 'gz-lib-slot' }));
        box.append(row);
        for (const sl of slots) jobs.push(sl);
      }
    }
    let i = 0;
    const pump = async () => {
      if (token !== glyphLibToken) return;
      const batch = jobs.slice(i, i + 2);
      i += 2;
      for (const sl of batch) {
        const item = await glyphLibChar(sl.ch);
        if (token !== glyphLibToken) return;
        const cell = item?.cells?.[sl.k];
        if (!cell?.d || !sl.btn.isConnected) continue;
        sl.btn.disabled = false;
        sl.btn.append(glyphThumb(item, sl.k));
        sl.btn.addEventListener('click', () => {
          snapshot();
          const stroke = {
            id: uid('sk'), type: 'glyph', glyphD: item.glyphD, clips: [cell.d],
            box: [1, 0, 0, 1, 0, 0], M: [1, 0, 0, 1, 0, 0], weight: 0, leaf: -1,
            char: sl.ch, group: uid('gs'), centerline: item.medEd[sl.k], width: 34,
            bounds: cell.bounds
          };
          strokes.push(stroke);
          setSelection([stroke.id]);
        });
      }
      if (i < jobs.length) setTimeout(pump, 0);
    };
    pump();
  }

  function syncLibrary() {
    const lib = host.querySelector('[data-library]');
    lib.hidden = !libraryOpen;
    host.querySelector('[data-elib]')?.classList.toggle('is-active', libraryOpen);
    if (!libraryOpen) return;
    host.querySelectorAll('[data-libt]').forEach((b) => b.classList.toggle('is-active', b.dataset.libt === libTab));
    host.querySelector('[data-lib-scroll]').hidden = libTab !== 'param';
    host.querySelector('[data-lib-glyph]').hidden = libTab !== 'glyph';
    if (libTab === 'param') buildLibrary();
    else buildGlyphLibrary();
  }

  function updateSplitNote() {
    const node = host.querySelector('[data-split-note]');
    if (node) node.textContent = splitNoteText;
  }

  function buildParts() {
    const box = host.querySelector('[data-parts]');
    if (!box) return;
    box.innerHTML = '';
    for (const p of parts) {
      const b = el('button', { class: 'gz-part', type: 'button', title: p.char, text: p.char });
      b.addEventListener('click', () => {
        selected = new Set(strokes.filter((s) => s.leaf === p.leaf).map((s) => s.id));
        schedule();
      });
      box.append(b);
    }
  }

  /* ---------------------------------------------------------------- geometry */
  function finalMatrix(s) { return mul(s.box, s.M); }
  function strokeBounds(s) {
    const m = finalMatrix(s);
    const b = s.bounds;
    const cs = [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y }, { x: b.x, y: b.y + b.h }, { x: b.x + b.w, y: b.y + b.h }].map((p) => apply(m, p));
    const xs = cs.map((p) => p.x), ys = cs.map((p) => p.y);
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  }
  function selectedStrokes() { return strokes.filter((s) => selected.has(s.id)); }
  function selectionBounds() { return unionBounds(selectedStrokes().map(strokeBounds)); }
  function handles(b) {
    return [
      { name: 'rotate', x: b.x + b.w / 2, y: b.y - 40 },
      { name: 'nw', x: b.x, y: b.y }, { name: 'ne', x: b.x + b.w, y: b.y },
      { name: 'sw', x: b.x, y: b.y + b.h }, { name: 'se', x: b.x + b.w, y: b.y + b.h }
    ];
  }

  /* ---------------------------------------------------------------- render */
  function piecePart(s) {
    if (s.type === 'glyph') return { d: s.glyphD, clips: s.clips || [], weight: s.weight || 0, bounds: s.bounds };
    return { d: s.d, clips: [], weight: s.weight || 0, bounds: s.bounds };
  }
  function pieceParts(s) { return s.type === 'multi' ? (s.parts || []) : [piecePart(s)]; }

  function drawPiece(s, color = INK, alpha = 1, withWeight = true) {
    const m = finalMatrix(s);
    for (const part of pieceParts(s)) {
      const path = new Path2D(part.d);
      const clips = part.clips || [];
      const paint = (clip) => {
        ctx.save();
        ctx.transform(...m);
        ctx.globalAlpha = alpha;
        if (clip) ctx.clip(new Path2D(clip), 'nonzero');
        ctx.fillStyle = color;
        ctx.fill(path, 'nonzero');
        if (withWeight && alpha === 1 && part.weight > 0) {
          ctx.strokeStyle = color;
          ctx.lineWidth = part.weight;
          ctx.lineJoin = 'round';
          ctx.lineCap = 'round';
          ctx.stroke(path);
        }
        ctx.restore();
      };
      if (clips.length) for (const clip of clips) paint(clip);
      else paint(null);
    }
  }

  function render() {
    raf = 0;
    const px = canvas.width;
    if (!px) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, px, px);
    ctx.fillStyle = '#f7f1e3';
    ctx.fillRect(0, 0, px, px);
    const scale = px / SIZE;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const st of strokes) drawPiece(st);
    if (selected.size) {
      for (const st of selectedStrokes()) drawPiece(st, ACCENT, 0.45, false);
      const b = selectionBounds();
      ctx.save();
      ctx.strokeStyle = ACCENT;
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 6]);
      ctx.strokeRect(b.x, b.y, b.w, b.h);
      ctx.setLineDash([]);
      ctx.fillStyle = ACCENT;
      for (const h of handles(b)) { ctx.beginPath(); ctx.arc(h.x, h.y, 11, 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();
    }
    if (marquee) {
      ctx.save();
      ctx.strokeStyle = ACCENT;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(marquee.x, marquee.y, marquee.w, marquee.h);
      ctx.fillStyle = 'rgba(217,134,42,.08)';
      ctx.fillRect(marquee.x, marquee.y, marquee.w, marquee.h);
      ctx.restore();
    }
    if (drag?.ghost) {
      ctx.save();
      ctx.strokeStyle = ACCENT;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(drag.ghost[0].x, drag.ghost[0].y);
      for (const p of drag.ghost.slice(1)) ctx.lineTo(p.x, p.y);
      ctx.stroke();
      ctx.restore();
    }
  }

  function point(e) {
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * SIZE, y: ((e.clientY - r.top) / r.height) * SIZE };
  }

  function hitTest(p) {
    for (let i = strokes.length - 1; i >= 0; i--) {
      const st = strokes[i];
      const inv = invert(finalMatrix(st));
      const local = apply(inv, p);
      const b = st.bounds;
      const pad = st.centerline ? 0.05 : 0.01;
      if (local.x < b.x - pad || local.x > b.x + b.w + pad || local.y < b.y - pad || local.y > b.y + b.h + pad) continue;
      if (st.centerline?.length > 1) {
        let best = Infinity;
        for (let j = 1; j < st.centerline.length; j++) {
          const d = distToSegment(local, st.centerline[j - 1], st.centerline[j]);
          if (d < best) best = d;
        }
        const tolerance = Math.max(14, (st.width || 30) * 0.9);
        if (best <= tolerance) return st;
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      for (const part of pieceParts(st)) {
        const pb = part.bounds;
        if (pb && (local.x < pb.x - 2 || local.x > pb.x + pb.w + 2 || local.y < pb.y - 2 || local.y > pb.y + pb.h + 2)) continue;
        const path = new Path2D(part.d);
        let inside = ctx.isPointInPath(path, local.x, local.y);
        if (!inside && part.weight > 0) {
          ctx.lineWidth = part.weight + 0.01;
          inside = ctx.isPointInStroke(path, local.x, local.y);
        }
        if (!inside) continue;
        if (!part.clips || !part.clips.length) return st;
        for (const clip of part.clips) {
          if (ctx.isPointInPath(new Path2D(clip), local.x, local.y)) return st;
        }
      }
    }
    return null;
  }

  function distToSegment(p, a, b) {
    const l2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
    if (!l2) return Math.hypot(p.x - a.x, p.y - a.y);
    let t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / l2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p.x - (a.x + t * (b.x - a.x)), p.y - (a.y + t * (b.y - a.y)));
  }

  /* ---------------------------------------------------------------- cut & merge */
  function flattenPath(d) {
    const tokens = String(d).match(/[MLQCHVZ]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || [];
    const loops = [];
    let cur = null;
    let x = 0, y = 0, sx = 0, sy = 0;
    let i = 0;
    let cmd = null;
    const num = () => Number(tokens[i++]);
    const push = (px, py) => {
      if (!cur) cur = [];
      const last = cur[cur.length - 1];
      if (!last || Math.hypot(px - last.x, py - last.y) > 1e-6) cur.push({ x: px, y: py });
    };
    const quad = (x0, y0, cx, cy, x1, y1) => {
      const n = Math.max(2, Math.ceil((Math.hypot(cx - x0, cy - y0) + Math.hypot(x1 - cx, y1 - cy)) / 12));
      for (let k = 1; k <= n; k++) {
        const t = k / n, u = 1 - t;
        push(u * u * x0 + 2 * u * t * cx + t * t * x1, u * u * y0 + 2 * u * t * cy + t * t * y1);
      }
    };
    const cubic = (x0, y0, c1x, c1y, c2x, c2y, x1, y1) => {
      const n = Math.max(3, Math.ceil((Math.hypot(c1x - x0, c1y - y0) + Math.hypot(c2x - c1x, c2y - c1y) + Math.hypot(x1 - c2x, y1 - c2y)) / 12));
      for (let k = 1; k <= n; k++) {
        const t = k / n, u = 1 - t;
        const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d2 = t * t * t;
        push(a * x0 + b * c1x + c * c2x + d2 * x1, a * y0 + b * c1y + c * c2y + d2 * y1);
      }
    };
    while (i < tokens.length) {
      const tk = tokens[i];
      if (/[MLQCHVZ]/i.test(tk)) { cmd = tk.toUpperCase(); i++; }
      if (!cmd) break;
      if (cmd === 'M') {
        x = num(); y = num();
        if (cur && cur.length > 1) loops.push(cur);
        cur = [{ x, y }];
        sx = x; sy = y;
        cmd = 'L';
      } else if (cmd === 'L') {
        push(x = num(), y = num());
      } else if (cmd === 'H') {
        push(x = num(), y);
      } else if (cmd === 'V') {
        push(x, y = num());
      } else if (cmd === 'Q') {
        const cx = num(), cy = num(), nx = num(), ny = num();
        quad(x, y, cx, cy, nx, ny);
        x = nx; y = ny;
      } else if (cmd === 'C') {
        const c1x = num(), c1y = num(), c2x = num(), c2y = num(), nx = num(), ny = num();
        cubic(x, y, c1x, c1y, c2x, c2y, nx, ny);
        x = nx; y = ny;
      } else if (cmd === 'Z') {
        if (cur && cur.length > 2) loops.push(cur);
        cur = null;
        cmd = null;
        x = sx; y = sy;
      } else break;
    }
    if (cur && cur.length > 2) loops.push(cur);
    return loops;
  }

  function polyArea(loop) {
    let a = 0;
    for (let i = 0; i < loop.length; i++) {
      const p = loop[i], q = loop[(i + 1) % loop.length];
      a += p.x * q.y - q.x * p.y;
    }
    return a / 2;
  }

  function loopsBounds(loops) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const loop of loops) for (const p of loop) {
      x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
    }
    return { x: x0, y: y0, w: Math.max(x1 - x0, 0.01), h: Math.max(y1 - y0, 0.01) };
  }

  function loopsToD(loops) { return loops.map(loopToPath).join(' '); }

  function boundsSide(b, l) {
    let min = Infinity, max = -Infinity;
    for (const q of [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y }, { x: b.x, y: b.y + b.h }, { x: b.x + b.w, y: b.y + b.h }]) {
      const v = l.nx * q.x + l.ny * q.y;
      min = Math.min(min, v); max = Math.max(max, v);
    }
    if (max < l.c - 0.01) return -1;
    if (min > l.c + 0.01) return 1;
    return 0;
  }

  function clipHalf(loop, l, keepBelow) {
    const val = (p) => l.nx * p.x + l.ny * p.y - l.c;
    const inside = (p) => (keepBelow ? val(p) <= 0 : val(p) >= 0);
    const out = [];
    for (let i = 0; i < loop.length; i++) {
      const cur = loop[i];
      const prev = loop[(i + loop.length - 1) % loop.length];
      const ci = inside(cur), pi = inside(prev);
      if (ci) {
        if (!pi) {
          const dp = val(prev), dq = val(cur);
          const t = dp / (dp - dq);
          out.push({ x: prev.x + (cur.x - prev.x) * t, y: prev.y + (cur.y - prev.y) * t });
        }
        out.push(cur);
      } else if (pi) {
        const dp = val(prev), dq = val(cur);
        const t = dp / (dp - dq);
        out.push({ x: prev.x + (cur.x - prev.x) * t, y: prev.y + (cur.y - prev.y) * t });
      }
    }
    return out;
  }

  function clipLoopsFor(loop, l, keepBelow) {
    const half = clipHalf(loop, l, keepBelow);
    if (half.length < 3) return [];
    return Math.abs(polyArea(half)) < 0.5 ? [] : [half];
  }

  function localLine(st, nx, ny, c) {
    const m = finalMatrix(st);
    const lnx = m[0] * nx + m[1] * ny;
    const lny = m[2] * nx + m[3] * ny;
    const lc = c - (m[4] * nx + m[5] * ny);
    const len = Math.hypot(lnx, lny) || 1;
    return { nx: lnx / len, ny: lny / len, c: lc / len };
  }

  function pieceMeetsLine(st, l) {
    for (const part of pieceParts(st)) {
      const b = part.bounds || st.bounds;
      if (boundsSide(b, l) === 0) return true;
    }
    return false;
  }

  function splitPart(part, l) {
    if (part.clips?.length) {
      let a = [], b = [];
      for (const c of part.clips) {
        const loops = flattenPath(c);
        for (const loop of loops) {
          if (loop.length < 3) continue;
          const side = boundsSide(loopsBounds([loop]), l);
          if (side < 0) { a.push(loop); continue; }
          if (side > 0) { b.push(loop); continue; }
          a.push(...clipLoopsFor(loop, l, true));
          b.push(...clipLoopsFor(loop, l, false));
        }
      }
      if (!a.length || !b.length) return null;
      return {
        a: { d: part.d, clips: a.map(loopToPath), weight: part.weight || 0, bounds: loopsBounds(a) },
        b: { d: part.d, clips: b.map(loopToPath), weight: part.weight || 0, bounds: loopsBounds(b) }
      };
    }
    let a = [], b = [];
    for (const loop of flattenPath(part.d)) {
      if (loop.length < 3) continue;
      const side = boundsSide(loopsBounds([loop]), l);
      if (side < 0) { a.push(loop); continue; }
      if (side > 0) { b.push(loop); continue; }
      a.push(...clipLoopsFor(loop, l, true));
      b.push(...clipLoopsFor(loop, l, false));
    }
    if (!a.length || !b.length) return null;
    return {
      a: { d: loopsToD(a), clips: [], weight: part.weight || 0, bounds: loopsBounds(a) },
      b: { d: loopsToD(b), clips: [], weight: part.weight || 0, bounds: loopsBounds(b) }
    };
  }

  function splitPiece(st, l) {
    if (st.type === 'multi') {
      const aParts = [], bParts = [];
      for (const part of st.parts || []) {
        const side = boundsSide(part.bounds || loopsBounds(flattenPath(part.d)), l);
        if (side < 0) { aParts.push(part); continue; }
        if (side > 0) { bParts.push(part); continue; }
        const halves = splitPart(part, l);
        if (!halves) {
          // the bbox crosses the line but the shape itself lies on one side
          const b = part.bounds || loopsBounds(flattenPath(part.d));
          const v = l.nx * (b.x + b.w / 2) + l.ny * (b.y + b.h / 2);
          if (v <= l.c) aParts.push(part); else bParts.push(part);
          continue;
        }
        aParts.push(halves.a);
        bParts.push(halves.b);
      }
      if (!aParts.length || !bParts.length) return null;
      const mk = (parts) => ({
        ...st, id: uid('sk'), type: 'multi', parts, weight: 0,
        bounds: unionBounds(parts.map((p) => p.bounds))
      });
      return [mk(aParts), mk(bParts)];
    }
    const halves = splitPart(piecePart(st), l);
    if (!halves) return null;
    if (st.type === 'glyph') {
      const mk = (h) => ({ ...st, id: uid('sk'), clips: h.clips, bounds: h.bounds });
      return [mk(halves.a), mk(halves.b)];
    }
    const mk = (h) => ({
      ...st, id: uid('sk'), d: h.d, path: new Path2D(h.d), bounds: h.bounds,
      centerline: null, width: 0, parametric: undefined, clips: []
    });
    return [mk(halves.a), mk(halves.b)];
  }

  function performCut(a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 12) return 0;
    const nx = dy / len, ny = -dx / len;
    const c = nx * a.x + ny * a.y;
    const updates = new Map();
    for (const st of strokes) {
      const l = localLine(st, nx, ny, c);
      if (!pieceMeetsLine(st, l)) continue;
      const halves = splitPiece(st, l);
      if (!halves) continue;
      updates.set(st.id, halves);
    }
    if (!updates.size) return 0;
    snapshot();
    const next = [];
    const newSel = [];
    for (const st of strokes) {
      const halves = updates.get(st.id);
      if (!halves) { next.push(st); continue; }
      for (const half of halves) { next.push(half); newSel.push(half.id); }
    }
    strokes = next;
    setSelection(newSel);
    return updates.size;
  }

  function mergeSelected() {
    const sel = selectedStrokes();
    if (sel.length < 2) return;
    const parts = [];
    for (const st of sel) {
      const m = finalMatrix(st);
      const scale = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
      for (const part of pieceParts(st)) {
        const d = transformD(part.d, m);
        parts.push({
          d,
          clips: (part.clips || []).map((cd) => transformD(cd, m)),
          weight: (part.weight || 0) * scale,
          bounds: pathBounds(d)
        });
      }
    }
    if (!parts.length) return;
    snapshot();
    const first = sel[0];
    const merged = {
      id: uid('sk'), type: 'multi', parts, box: [1, 0, 0, 1, 0, 0], M: [1, 0, 0, 1, 0, 0],
      weight: 0, leaf: first.leaf, char: first.char, group: first.group,
      centerline: null, width: 0, bounds: unionBounds(parts.map((p) => p.bounds))
    };
    const ids = new Set(sel.map((s) => s.id));
    const idx = strokes.findIndex((s) => s.id === first.id);
    strokes = strokes.filter((s) => !ids.has(s.id));
    strokes.splice(Math.max(0, Math.min(idx, strokes.length)), 0, merged);
    setSelection([merged.id]);
  }

  /* ---------------------------------------------------------------- history */
  function serialize() {
    return JSON.stringify({
      strokes: strokes.map((s) => ({
        id: s.id, type: s.type, d: s.d, glyphD: s.glyphD, clips: s.clips, parts: s.parts, box: s.box, M: s.M,
        weight: s.weight, leaf: s.leaf, char: s.char, group: s.group, residual: s.residual,
        centerline: s.centerline, parametric: s.parametric, width: s.width, bounds: s.bounds
      })),
      selected: [...selected],
      splitNote: splitNoteText
    });
  }
  function restore(json) {
    const data = JSON.parse(json);
    strokes = data.strokes.map((s) => {
      const o = { ...s };
      if (!o.clips) o.clips = [];
      if (!o.box) o.box = [1, 0, 0, 1, 0, 0];
      if (o.type === 'multi') {
        o.parts = (o.parts || []).map((p) => ({ ...p, clips: p.clips || [], bounds: p.bounds || pathBounds(p.d) }));
        o.bounds = o.bounds || unionBounds(o.parts.map((p) => p.bounds));
      } else if (o.type === 'glyph') o.bounds = o.bounds || pathBounds(o.glyphD);
      else { o.path = new Path2D(o.d); o.bounds = pathBounds(o.d); }
      return o;
    });
    selected = new Set(data.selected || []);
    if (data.splitNote) { splitNoteText = data.splitNote; updateSplitNote(); }
    schedule();
  }
  function snapshot() {
    history.push(serialize());
    if (history.length > 30) history.shift();
    future.length = 0;
  }
  function undo() { const p = history.pop(); if (!p) return; future.push(serialize()); restore(p); }
  function redo() { const n = future.pop(); if (!n) return; history.push(serialize()); restore(n); }

  /* ---------------------------------------------------------------- selection & transform */
  function setSelection(ids) {
    selected = new Set(ids);
    schedule();
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    try { canvas.setPointerCapture(e.pointerId); } catch {}
    const p = point(e);
    if (tool === 'add' || tool === 'freehand') {
      drag = { mode: tool, start: p, points: [p], ghost: [p] };
      return;
    }
    if (tool === 'cut') {
      drag = { mode: 'cut', start: p, ghost: [p, p] };
      schedule();
      return;
    }
    if (selected.size) {
      const b = selectionBounds();
      const h = handles(b).find((hh) => Math.hypot(hh.x - p.x, hh.y - p.y) < 28);
      if (h) {
        snapshot();
        drag = {
          mode: h.name === 'rotate' ? 'rotate' : 'scale',
          start: p, center: { x: b.x + b.w / 2, y: b.y + b.h / 2 },
          radius: Math.hypot(p.x - (b.x + b.w / 2), p.y - (b.y + b.h / 2)),
          angle: Math.atan2(p.y - (b.y + b.h / 2), p.x - (b.x + b.w / 2)),
          init: selectedStrokes().map((s) => ({ id: s.id, M: [...s.M] }))
        };
        return;
      }
    }
    const st = hitTest(p);
    if (st) {
      if (e.shiftKey) {
        if (selected.has(st.id)) selected.delete(st.id); else selected.add(st.id);
        schedule();
      } else if (!selected.has(st.id)) {
        setSelection([st.id]);
      }
      snapshot();
      drag = { mode: 'move', start: p, init: selectedStrokes().map((s) => ({ id: s.id, M: [...s.M] })) };
      return;
    }
    if (!e.shiftKey) setSelection([]);
    marquee = { x: p.x, y: p.y, w: 0, h: 0, start: p };
    schedule();
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!drag && !marquee) return;
    const p = point(e);
    if (marquee) {
      marquee.w = p.x - marquee.start.x;
      marquee.h = p.y - marquee.start.y;
      schedule();
      return;
    }
    if (drag.mode === 'move') {
      const dx = p.x - drag.start.x;
      const dy = p.y - drag.start.y;
      for (const rec of drag.init) {
        const s = strokes.find((x) => x.id === rec.id);
        if (!s) continue;
        s.M = mul(translateMatrix(dx, dy), rec.M);
      }
      schedule();
      return;
    }
    if (drag.mode === 'scale') {
      const r = Math.hypot(p.x - drag.center.x, p.y - drag.center.y);
      const k = Math.max(0.2, Math.min(5, r / Math.max(drag.radius, 1)));
      for (const rec of drag.init) {
        const s = strokes.find((x) => x.id === rec.id);
        if (!s) continue;
        s.M = mul(aroundCenter(scaleMatrix(k, k), drag.center.x, drag.center.y), rec.M);
      }
      schedule();
      return;
    }
    if (drag.mode === 'rotate') {
      const a1 = Math.atan2(p.y - drag.center.y, p.x - drag.center.x);
      const delta = a1 - drag.angle;
      for (const rec of drag.init) {
        const s = strokes.find((x) => x.id === rec.id);
        if (!s) continue;
        s.M = mul(aroundCenter(rotateMatrix(delta), drag.center.x, drag.center.y), rec.M);
      }
      schedule();
      return;
    }
    if (drag.mode === 'cut') {
      drag.ghost = [drag.start, p];
      schedule();
      return;
    }
    if (drag.mode === 'add' || drag.mode === 'freehand') {
      drag.points.push(p);
      drag.ghost = drag.points;
      schedule();
    }
  });

  canvas.addEventListener('pointerup', (e) => {
    if (marquee) {
      const x0 = Math.min(marquee.x, marquee.x + marquee.w);
      const x1 = Math.max(marquee.x, marquee.x + marquee.w);
      const y0 = Math.min(marquee.y, marquee.y + marquee.h);
      const y1 = Math.max(marquee.y, marquee.y + marquee.h);
      const ids = [];
      for (const s of strokes) {
        const b = strokeBounds(s);
        if (b.x <= x1 && b.x + b.w >= x0 && b.y <= y1 && b.y + b.h >= y0) ids.push(s.id);
      }
      marquee = null;
      if (ids.length) setSelection(ids);
      return;
    }
    if (!drag) return;
    if (drag.mode === 'cut') {
      performCut(drag.start, point(e));
      drag = null;
      setTool('select');
      schedule();
      return;
    }
    if (drag.mode === 'add' || drag.mode === 'freehand') finishAdd(drag);
    drag = null;
    schedule();
  });
  canvas.addEventListener('pointercancel', () => { drag = null; marquee = null; schedule(); });

  function finishAdd(d) {
    const pts = d.points;
    if (pts.length < 2) return;
    snapshot();
    if (d.mode === 'freehand') {
      const path = ribbon(pts, Math.max(6, addWidth));
      const b = pathBounds(path);
      strokes.push({ id: uid('sk'), d: path, box: [1, 0, 0, 1, 0, 0], M: [1, 0, 0, 1, 0, 0], weight: 0, leaf: -1, char: '', group: uid('gs'), centerline: pts, width: addWidth, path: new Path2D(path), bounds: b });
    } else {
      const a = pts[0];
      const b = pts[pts.length - 1];
      const dx = Math.abs(b.x - a.x);
      const dy = Math.abs(b.y - a.y);
      const x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y);
      const w = Math.max(dx < 20 ? 80 : dx, 50);
      const h = Math.max(dy < 20 ? Math.max(50, addWidth * 3) : dy, 50);
      const tpl = TEMPLATES[addType] || TEMPLATES.heng;
      const bx0 = Math.min(...tpl.map((q) => q[0])), bx1 = Math.max(...tpl.map((q) => q[0]));
      const by0 = Math.min(...tpl.map((q) => q[1])), by1 = Math.max(...tpl.map((q) => q[1]));
      const raw = tpl.map(([x, y]) => ({ x: x0 + ((x - bx0) / (bx1 - bx0 || 1)) * w, y: y0 + ((y - by0) / (by1 - by0 || 1)) * h }));
      const out = makeOutline(addType, raw, styleId, addWidth);
      strokes.push({ id: uid('sk'), d: out.d, box: [1, 0, 0, 1, 0, 0], M: [1, 0, 0, 1, 0, 0], weight: 0, leaf: -1, char: '', group: uid('gs'), centerline: raw, width: addWidth, path: new Path2D(out.d), bounds: pathBounds(out.d), parametric: { raw, type: addType, width: addWidth } });
    }
    const added = strokes[strokes.length - 1];
    setSelection([added.id]);
  }

  /* ---------------------------------------------------------------- toolbar */
  function setTool(name) {
    tool = name;
    host.querySelectorAll('[data-etool]').forEach((x) => x.classList.toggle('is-active', x.dataset.etool === name));
  }
  host.querySelectorAll('[data-etool]').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.etool)));
  host.querySelector('[data-emerge]').addEventListener('click', mergeSelected);
  host.querySelector('[data-elib]').addEventListener('click', () => {
    libraryOpen = !libraryOpen;
    syncLibrary();
  });
  host.querySelectorAll('[data-libt]').forEach((b) => b.addEventListener('click', () => {
    libTab = b.dataset.libt;
    syncLibrary();
  }));
  host.querySelector('[data-addtype]').addEventListener('change', (e) => {
    addType = e.target.value;
    const s = selectedStrokes().find((x) => x.parametric);
    if (s) {
      snapshot();
      const b = pathBounds(s.d);
      const tpl = TEMPLATES[addType] || TEMPLATES.heng;
      const bx0 = Math.min(...tpl.map((q) => q[0])), bx1 = Math.max(...tpl.map((q) => q[0]));
      const by0 = Math.min(...tpl.map((q) => q[1])), by1 = Math.max(...tpl.map((q) => q[1]));
      const raw = tpl.map(([x, y]) => ({
        x: b.x + ((x - bx0) / (bx1 - bx0 || 1)) * b.w,
        y: b.y + ((y - by0) / (by1 - by0 || 1)) * b.h
      }));
      const out = makeOutline(addType, raw, styleId, addWidth);
      s.d = out.d;
      s.path = new Path2D(out.d);
      s.bounds = pathBounds(out.d);
      s.parametric = { raw, type: addType, width: addWidth };
      schedule();
    }
  });
  host.querySelector('[data-addwidth]').addEventListener('input', (e) => {
    addWidth = Number(e.target.value);
    if (libraryOpen) buildLibrary();
  });
  host.querySelector('[data-weight]').addEventListener('input', (e) => {
    const v = Number(e.target.value) / 100;
    for (const s of selectedStrokes()) {
      s.weight = s.box[0] === 1 ? v * 20 : v * 0.02;
      if (s.type === 'multi') for (const part of s.parts) part.weight = s.weight;
    }
    schedule();
  });
  host.querySelector('[data-eundo]').addEventListener('click', undo);
  host.querySelector('[data-eredo]').addEventListener('click', redo);
  host.querySelector('[data-edelete]').addEventListener('click', () => {
    if (!selected.size) return;
    snapshot();
    strokes = strokes.filter((s) => !selected.has(s.id));
    selected.clear();
    schedule();
  });
  host.querySelector('[data-efinish]').addEventListener('click', () => onExit?.(buildVector()));

  function onKey(e) {
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (e.ctrlKey && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (e.key === 'Delete' || e.key === 'Backspace') {
      if (!selected.size) return;
      e.preventDefault();
      snapshot();
      strokes = strokes.filter((s) => !selected.has(s.id));
      selected.clear();
      schedule();
    } else if (e.key === 'Escape') { selected.clear(); schedule(); }
    else if (e.key.startsWith('Arrow') && selected.size) {
      const step = e.shiftKey ? 10 : 1;
      const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
      const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
      if (!dx && !dy) return;
      e.preventDefault();
      snapshot();
      for (const s of selectedStrokes()) s.M = mul(translateMatrix(dx, dy), s.M);
      schedule();
    }
  }
  document.addEventListener('keydown', onKey);

  function transformD(d, m) {
    const tokens = String(d).match(/[MLQCHVZ]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || [];
    let i = 0;
    let out = '';
    let cmd = null;
    const fmt = (v) => Math.round(v * 1000) / 1000;
    while (i < tokens.length) {
      const token = tokens[i];
      if (/[MLQCHVZ]/i.test(token)) {
        cmd = token.toUpperCase();
        i++;
        if (cmd === 'Z') { out += ' Z'; cmd = null; continue; }
        if (cmd === 'H' || cmd === 'V') {
          // Rare in glyph data; treat the coordinate as one axis.
          const v = Number(tokens[i++] || 0);
          const p = cmd === 'H' ? apply(m, { x: v, y: 0 }) : apply(m, { x: 0, y: v });
          out += ` ${cmd} ${fmt(cmd === 'H' ? p.x : p.y)}`;
          continue;
        }
      }
      if (!cmd) break;
      const pairs = cmd === 'Q' ? 2 : cmd === 'C' ? 3 : 1;
      if (i + pairs * 2 > tokens.length) break;
      const pts = [];
      for (let k = 0; k < pairs; k++) {
        const q = apply(m, { x: Number(tokens[i + k * 2]), y: Number(tokens[i + k * 2 + 1]) });
        pts.push(`${fmt(q.x)} ${fmt(q.y)}`);
      }
      i += pairs * 2;
      out += ` ${cmd} ${pts.join(' ')}`;
      if (cmd === 'M') cmd = 'L';
    }
    return out.trim() || d;
  }

  function buildVector() {
    const paths = [];
    for (const st of strokes) {
      const m = finalMatrix(st);
      const scale = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
      for (const part of pieceParts(st)) {
        const weight = part.weight > 0 ? part.weight * scale : 0;
        const strokeAttrs = weight > 0
          ? { stroke: 'currentColor', strokeWidth: weight, lineCap: 'round', lineJoin: 'round' }
          : {};
        const d = transformD(part.d, m);
        const clips = (part.clips || []).map((c) => transformD(c, m));
        if (!clips.length) {
          paths.push({ d, fill: 'currentColor', ...strokeAttrs });
        } else {
          for (const clip of clips) paths.push({ d, clip, fill: 'currentColor', ...strokeAttrs });
        }
      }
    }
    const b = unionBounds([{ x: 0, y: 0, w: SIZE, h: SIZE }, ...strokes.map(strokeBounds)]);
    return { paths, bounds: b };
  }

  ro.observe(stage);
  syncLibrary();
  if (initialState) {
    try { restore(initialState); } catch { await extract(sourceModel); }
    parts = [];
    const seen = new Map();
    for (const s of strokes) {
      if (s.leaf == null || s.leaf < 0) continue;
      if (!seen.has(s.leaf)) seen.set(s.leaf, { char: s.char || '', leaf: s.leaf, count: 0 });
      seen.get(s.leaf).count++;
    }
    parts = [...seen.values()];
    buildParts();
  } else {
    await extract(sourceModel);
  }
  resize();
  schedule();

  return {
    destroy() { destroyed = true; document.removeEventListener('keydown', onKey); ro.disconnect(); if (raf) cancelAnimationFrame(raf); host.classList.remove('is-editing'); },
    getStrokes() { return serialize(); },
    async insertGlyph(ch, fontId = null) {
      const fid = fontId || styleId;
      const font = await glyphOutlines(fid, ch, { bold: isBold }).catch(() => null);
      if (!font?.paths?.length) return null;
      const emB = boundsOfPaths(font.paths);
      if (!(emB.w > 0.001 && emB.h > 0.001)) return null;
      const k = Math.min((SIZE * 0.8) / emB.w, (SIZE * 0.8) / emB.h);
      const m = [k, 0, 0, k, SIZE / 2 - k * (emB.x + emB.w / 2), SIZE / 2 - k * (emB.y + emB.h / 2)];
      const glyphD = font.paths.map((d) => transformD(d, m)).join(' ');
      const bounds = pathBounds(glyphD);
      if (!(bounds.w > 0 && bounds.h > 0)) return null;
      snapshot();
      const st = {
        id: uid('sk'), type: 'glyph', glyphD, clips: [], box: [1, 0, 0, 1, 0, 0], M: [1, 0, 0, 1, 0, 0],
        weight: isBold && font.source === 'glyf' ? 14 : 0, leaf: null, char: ch, group: uid('gs'),
        centerline: null, width: 0, bounds
      };
      strokes.push(st);
      setSelection([st.id]);
      schedule();
      return { ch, font: fid, box: { x: bounds.x / SIZE, y: bounds.y / SIZE, w: bounds.w / SIZE, h: bounds.h / SIZE } };
    },
    async setFont(id, b) {
      if (id === styleId && b === isBold) return;
      styleId = id;
      isBold = b;
      sourceModel = { ...sourceModel, fontId: id, bold: b };
      await extract(sourceModel);
      selected.clear();
      history.length = 0;
      future.length = 0;
      if (libraryOpen) buildLibrary();
      schedule();
    },
    exportNow() {
      const v = buildVector();
      onExport?.(v);
    }
  };
}
