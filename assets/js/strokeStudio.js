import { el, clamp, uid } from './util.js';
import { recognize, makeOutline } from './stroke.js';

const SIZE = 1000;
const PAPER = '#f7f1e3';
const INK = '#14110d';
const ACCENT = '#d9862a';

const TYPES = [
  'heng', 'shu', 'pie', 'na', 'dian', 'ti', 'zhe', 'wangou', 'shugou', 'henggou',
  'hengzhe', 'shuzhe', 'piezhe', 'piedian', 'hengpie', 'hengzhegou', 'shuxiegou', 'shuwangou', 'complex'
];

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

function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
function totalLength(pts) {
  let n = 0;
  for (let i = 1; i < pts.length; i++) n += dist(pts[i - 1], pts[i]);
  return n;
}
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
function apply(m, p) { return { x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] }; }
function invert(m, p) {
  const det = m[0] * m[3] - m[1] * m[2];
  if (!det) return p;
  const x = p.x - m[4], y = p.y - m[5];
  return { x: (m[3] * x - m[2] * y) / det, y: (-m[1] * x + m[0] * y) / det };
}
function transformedBounds(stroke) {
  const m = matrixFor(stroke);
  const b = stroke.bounds;
  const cs = [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y }, { x: b.x, y: b.y + b.h }, { x: b.x + b.w, y: b.y + b.h }].map((p) => apply(m, p));
  const xs = cs.map((p) => p.x), ys = cs.map((p) => p.y);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}
function distToSegment(p, a, b) {
  const l2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
  if (!l2) return dist(p, a);
  let t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / l2;
  t = clamp(t, 0, 1);
  return Math.hypot(p.x - (a.x + t * (b.x - a.x)), p.y - (a.y + t * (b.y - a.y)));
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

function makeStroke(type, raw, styleId, width, bold) {
  const out = makeOutline(type, raw, styleId, width * (bold ? 1.18 : 1));
  return {
    id: uid('sz'), type, raw, width, styleId, bold,
    transform: { tx: 0, ty: 0, sx: 1, sy: 1, rotate: 0 },
    d: out.d, bounds: out.bounds, centerline: out.centerline
  };
}
function rebuild(stroke, styleId, bold) {
  stroke.styleId = styleId;
  stroke.bold = bold;
  const out = makeOutline(stroke.type, stroke.raw, styleId, stroke.width * (bold ? 1.18 : 1));
  stroke.d = out.d;
  stroke.bounds = out.bounds;
  stroke.centerline = out.centerline;
}

let hzPromise = null;
function loadRecognizer() {
  if (hzPromise) return hzPromise;
  hzPromise = new Promise((resolve, reject) => {
    if (window.HanziLookup) { resolve(window.HanziLookup); return; }
    const s = document.createElement('script');
    s.src = 'assets/vendor/hanzilookup.min.js';
    s.onload = () => {
      if (!window.HanziLookup) { reject(new Error('HanziLookup unavailable')); return; }
      window.HanziLookup.init('mmah', 'assets/vendor/mmah.json', (ok) => ok ? resolve(window.HanziLookup) : reject(new Error('Handwriting data failed')));
    };
    s.onerror = () => reject(new Error('Handwriting library failed'));
    document.head.append(s);
  });
  return hzPromise;
}

export function mountStrokeStudio({ host, toolsHost, kind, fontId, bold, onResult, onCandidates, t, initialStrokes = null }) {
  let styleId = fontId;
  let isBold = bold;
  let tool = 'pen';
  let width = 34;
  let strokes = [];
  let ink = [];
  let selected = null;
  let draft = null;
  let drag = null;
  let raf = 0;
  let recognizeTimer = 0;
  let destroyed = false;
  let lastCandidates = [];

  host.innerHTML = `<canvas></canvas>`;
  toolsHost.innerHTML = `
    <div class="stroke-studio-tools">
      <button type="button" data-stool="pen" class="is-active">${t('draw.pen')}</button>
      <button type="button" data-stool="free">${t('studio.freehand')}</button>
      <button type="button" data-stool="select">${t('draw.select')}</button>
      ${kind === 'stroke' ? '<button type="button" data-stool="palette">' + t('studio.strokeLibrary') + '</button>' : ''}
      <button type="button" data-sundo title="Ctrl+Z">${t('common.undo')}</button>
      <button type="button" data-sredo>${t('common.redo')}</button>
      <button type="button" data-sclear>${t('common.clear')}</button>
      <span class="sep"></span>
      <label style="display:flex;align-items:center;gap:4px">${t('common.width')}<input type="range" min="8" max="80" value="${width}" data-swidth></label>
      <select data-stype>${TYPES.map((id) => `<option value="${id}">${t('strokes.' + id)}</option>`).join('')}</select>
      <button type="button" data-sdelete>${t('common.delete')}</button>
      <span class="hint" data-scount></span>
      ${kind === 'handwrite' ? `<button type="button" data-recognize>${t('handwrite.recognize')}</button>` : ''}
    </div>
    <div class="stroke-palette" data-palette hidden></div>
  `;
  const canvas = host.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const paletteBox = toolsHost.querySelector('[data-palette]');
  const typeSel = toolsHost.querySelector('[data-stype]');

  function buildPalette() {
    if (!paletteBox) return;
    paletteBox.innerHTML = '';
    for (const id of TYPES) {
      const s = makeStroke(id, TEMPLATES[id].map(([x, y]) => ({ x, y })), styleId, 34, isBold);
      const b = document.createElement('button');
      b.type = 'button';
      b.title = t('strokes.' + id);
      b.innerHTML = `<svg viewBox="0 0 1000 1000" aria-hidden="true"><path d="${s.d}" fill="#14110d" fill-rule="nonzero"/></svg>`;
      b.addEventListener('click', () => {
        const stroke = makeStroke(id, TEMPLATES[id].map(([x, y]) => ({ x, y })), styleId, width, isBold);
        snapshot();
        strokes.push(stroke);
        selected = stroke.id;
        tool = 'select';
        syncTools();
        clearTimeout(recognizeTimer);
        recognizeTimer = setTimeout(runRecognition, 650);
        update(true);
      });
      paletteBox.append(b);
    }
  }

  function persistToHistory(h) { h.push(serialize()); if (h.length > 40) h.shift(); }
  const history = [];
  const future = [];
  function serialize() {
    return JSON.stringify(strokes.map((s) => ({ id: s.id, type: s.type, raw: s.raw, width: s.width, transform: s.transform })));
  }
  function restore(json) {
    strokes = JSON.parse(json).map((s) => {
      const st = makeStroke(s.type, s.raw, styleId, s.width, isBold);
      st.id = s.id;
      st.transform = s.transform;
      return st;
    });
    selected = null;
    update(true);
  }
  function snapshot() {
    persistToHistory(history);
    future.length = 0;
  }
  function undo() { const p = history.pop(); if (!p) return; future.push(serialize()); restore(p); }
  function redo() { const n = future.pop(); if (!n) return; history.push(serialize()); restore(n); }

  function schedule() { if (!raf) raf = requestAnimationFrame(render); }
  function render() {
    raf = 0;
    const px = canvas.width;
    if (!px) return;
    const s = px / SIZE;
    ctx.setTransform(s, 0, 0, s, 0, 0);
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.strokeStyle = 'rgba(120,96,58,.28)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(8, 8, SIZE - 16, SIZE - 16);
    ctx.setLineDash([10, 8]);
    ctx.beginPath(); ctx.moveTo(SIZE / 2, 8); ctx.lineTo(SIZE / 2, SIZE - 8); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(8, SIZE / 2); ctx.lineTo(SIZE - 8, SIZE / 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(8, 8); ctx.lineTo(SIZE - 8, SIZE - 8); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(SIZE - 8, 8); ctx.lineTo(8, SIZE - 8); ctx.stroke();
    ctx.setLineDash([]);
    for (const st of strokes) {
      ctx.save();
      ctx.transform(...matrixFor(st));
      ctx.fillStyle = INK;
      ctx.fill(new Path2D(st.d), 'nonzero');
      ctx.restore();
    }
    if (draft) {
      ctx.strokeStyle = 'rgba(217,134,42,.8)';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(draft[0].x, draft[0].y);
      for (const p of draft.slice(1)) ctx.lineTo(p.x, p.y);
      ctx.stroke();
    }
    const countEl = toolsHost.querySelector('[data-scount]');
    if (countEl) countEl.textContent = `${strokes.length} ${t('common.strokes')}`;
    const sel = strokes.find((x) => x.id === selected);
    if (sel && tool === 'select') {
      const b = transformedBounds(sel);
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
  }

  function handles(b) {
    return [
      { name: 'rotate', x: b.x + b.w / 2, y: b.y - 42 },
      { name: 'nw', x: b.x, y: b.y }, { name: 'ne', x: b.x + b.w, y: b.y },
      { name: 'sw', x: b.x, y: b.y + b.h }, { name: 'se', x: b.x + b.w, y: b.y + b.h }
    ];
  }

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    const rect = host.getBoundingClientRect();
    const size = Math.max(240, Math.min(rect.width, rect.height, 1000));
    canvas.style.width = size + 'px';
    canvas.style.height = size + 'px';
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    render();
  }

  function point(e) {
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * SIZE, y: ((e.clientY - r.top) / r.height) * SIZE };
  }

  function pathBoundsOf(d) {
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

  function hit(p) {
    for (let i = strokes.length - 1; i >= 0; i--) {
      const s = strokes[i];
      const local = invert(matrixFor(s), p);
      const b = s.bounds;
      if (local.x < b.x - 14 || local.x > b.x + b.w + 14 || local.y < b.y - 14 || local.y > b.y + b.h + 14) continue;
      for (let j = 1; j < s.centerline.length; j++) {
        if (distToSegment(local, s.centerline[j - 1], s.centerline[j]) <= Math.max(s.width * 0.8, 22)) return s;
      }
    }
    return null;
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    try { canvas.setPointerCapture(e.pointerId); } catch {}
    const p = point(e);
    if (tool === 'select') {
      const sel = strokes.find((x) => x.id === selected);
      if (sel) {
        const b = transformedBounds(sel);
        const h = handles(b).find((hh) => Math.hypot(hh.x - p.x, hh.y - p.y) < 26);
        if (h) {
          snapshot();
          drag = {
            mode: h.name === 'rotate' ? 'rotate' : 'scale', start: p, stroke: sel,
            init: { ...sel.transform }, center: { x: b.x + b.w / 2, y: b.y + b.h / 2 },
            radius: Math.hypot(p.x - (b.x + b.w / 2), p.y - (b.y + b.h / 2))
          };
          return;
        }
      }
      const h = hit(p);
      if (h) {
        snapshot();
        selected = h.id;
        const b = transformedBounds(h);
        drag = { mode: 'move', start: p, stroke: h, init: { ...h.transform }, center: { x: b.x + b.w / 2, y: b.y + b.h / 2 } };
        syncInspector();
        schedule();
      } else selected = null;
      return;
    }
    draft = [p];
    schedule();
  });

  canvas.addEventListener('pointermove', (e) => {
    const p = point(e);
    if (tool === 'pen' || tool === 'free') {
      if (!draft) return;
      if (dist(draft[draft.length - 1], p) < 2) return;
      draft.push(p);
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

  function finishStroke(free = false) {
    if (!draft) return;
    const raw = draft;
    draft = null;
    if (raw.length < 2 || totalLength(raw) < 14) { schedule(); return; }
    let stroke;
    if (free) {
      const d = ribbon(raw, Math.max(6, width));
      const b = pathBoundsOf(d);
      stroke = {
        id: uid('sz'), type: 'complex', raw, width, styleId, bold: isBold,
        transform: { tx: 0, ty: 0, sx: 1, sy: 1, rotate: 0 },
        d, bounds: b, centerline: raw, free: true
      };
    } else {
      const rec = recognize(raw);
      stroke = makeStroke(rec.type, raw, styleId, width, isBold);
    }
    snapshot();
    strokes.push(stroke);
    selected = stroke.id;
    ink.push(raw);
    clearTimeout(recognizeTimer);
    recognizeTimer = setTimeout(runRecognition, 650);
    syncInspector();
    update(true);
  }

  canvas.addEventListener('pointerup', () => {
    if (tool === 'pen') finishStroke(false);
    else if (tool === 'free') finishStroke(true);
    else { drag = null; update(); }
  });
  canvas.addEventListener('pointercancel', () => { draft = null; drag = null; schedule(); });

  function buildModel() {
    if (!strokes.length) return null;
    const paths = strokes.map((s) => ({ d: s.d, fill: 'currentColor', matrix: matrixFor(s) }));
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const s of strokes) {
      const b = transformedBounds(s);
      x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y);
      x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h);
    }
    return { paths, bounds: { x: x0, y: y0, w: Math.max(x1 - x0, 1), h: Math.max(y1 - y0, 1) } };
  }

  function update(full = false) {
    schedule();
    const model = buildModel();
    onResult?.(model, t(kind === 'handwrite' ? 'nav.handwrite' : 'nav.stroke'));
    if (full) { /* hook for future */ }
  }

  async function runRecognition() {
    let source = [];
    if (ink.length) source = ink;
    else if (strokes.length) {
      source = strokes.map((s) => s.centerline.map((p) => {
        const q = apply(matrixFor(s), p);
        return { x: q.x, y: q.y };
      }));
    }
    if (!source.length) return;
    try {
      const HZ = await loadRecognizer();
      const strokes360 = source.map((s) => s.map((p) => [p.x * 0.36, p.y * 0.36]));
      const analyzed = new HZ.AnalyzedCharacter(strokes360);
      const matches = await new Promise((resolve) => new HZ.Matcher('mmah').match(analyzed, 24, resolve));
      lastCandidates = matches.map((m) => m.character).filter(Boolean);
      onCandidates?.(lastCandidates);
    } catch (err) {
      console.warn('stroke recognition unavailable', err);
      onCandidates?.([]);
    }
  }

  function syncTools() {
    toolsHost.querySelectorAll('[data-stool]').forEach((b) => b.classList.toggle('is-active', b.dataset.stool === tool));
    if (paletteBox) paletteBox.hidden = tool !== 'palette';
    const count = toolsHost.querySelector('[data-scount]');
    if (count) count.textContent = `${strokes.length} ${t('common.strokes')}`;
  }
  if (initialStrokes) {
    try {
      strokes = JSON.parse(initialStrokes).map((rec) => {
        const st = makeStroke(rec.type, rec.raw, styleId, rec.width, isBold);
        st.id = rec.id;
        st.transform = rec.transform || st.transform;
        return st;
      });
    } catch {}
  }

  function syncInspector() {
    const s = strokes.find((x) => x.id === selected);
    typeSel.value = s ? s.type : 'heng';
    typeSel.disabled = !s;
  }

  toolsHost.querySelectorAll('[data-stool]').forEach((b) => b.addEventListener('click', () => {
    tool = b.dataset.stool === 'palette' ? 'palette' : b.dataset.stool;
    syncTools();
    if (tool === 'palette') buildPalette();
  }));
  toolsHost.querySelector('[data-sundo]').addEventListener('click', undo);
  toolsHost.querySelector('[data-sredo]').addEventListener('click', redo);
  toolsHost.querySelector('[data-sclear]').addEventListener('click', () => {
    snapshot();
    strokes = []; ink = []; selected = null;
    update(true);
    onCandidates?.([]);
  });
  toolsHost.querySelector('[data-swidth]').addEventListener('input', (e) => {
    width = Number(e.target.value);
    const s = strokes.find((x) => x.id === selected);
    if (s) { s.width = width; rebuild(s, styleId, isBold); update(true); }
  });
  toolsHost.querySelector('[data-sdelete]').addEventListener('click', () => {
    if (!selected) return;
    snapshot();
    strokes = strokes.filter((s) => s.id !== selected);
    selected = null;
    update(true);
  });
  typeSel.addEventListener('change', () => {
    const s = strokes.find((x) => x.id === selected);
    if (!s) return;
    snapshot();
    s.type = typeSel.value;
    if (s.type !== 'complex' && !s.raw) s.raw = TEMPLATES[s.type].map(([x, y]) => ({ x, y }));
    rebuild(s, styleId, isBold);
    update(true);
  });
  toolsHost.querySelector('[data-recognize]')?.addEventListener('click', runRecognition);

  function onKey(e) {
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (e.ctrlKey && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (e.key === 'Delete' || e.key === 'Backspace') {
      if (!selected) return;
      e.preventDefault();
      snapshot();
      strokes = strokes.filter((s) => s.id !== selected);
      selected = null;
      update(true);
    }
  }
  document.addEventListener('keydown', onKey);
  const ro = new ResizeObserver(() => resize());
  ro.observe(host);
  resize();
  syncTools();
  if (strokes.length) update(true);

  return {
    kind,
    getStrokes() { return serialize(); },
    destroy() {
      destroyed = true;
      document.removeEventListener('keydown', onKey);
      ro.disconnect();
      clearTimeout(recognizeTimer);
      if (raf) cancelAnimationFrame(raf);
    },
    setFont(id, b) {
      styleId = id;
      isBold = b;
      for (const s of strokes) rebuild(s, id, b);
      if (tool === 'palette') buildPalette();
      update(true);
    },
    clear() { strokes = []; ink = []; update(true); }
  };
}
