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
import { glyphOutlines, ensureOutlineFontAccess } from './outline.js';
import { makeOutline } from './stroke.js';
import { t } from './i18n.js';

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
      <div class="gz-lib-scroll" data-lib-scroll></div>
    </div>
    <div class="gz-parts" data-parts></div>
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
  async function extract(modelToUse) {
    await ensureOutlineFontAccess().catch(() => false);
    const runs = modelToUse.runs || [];
    const out = [];
    for (let li = 0; li < runs.length; li++) {
      const run = runs[li];
      const data = await glyphOutlines(styleId, run.ch, { bold: isBold }).catch(() => null);
      if (!data) continue;
      const box = { x: run.box.x * SIZE, y: run.box.y * SIZE, w: run.box.w * SIZE, h: run.box.h * SIZE };
      let boxM;
      if (runs.length > 1 && data.paths.length) {
        // Compact composition: map this component's ink bounds onto its
        // region so neighbouring parts touch, matching the rendered result.
        let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
        for (const p of data.paths) {
          const b = pathBounds(p);
          bx0 = Math.min(bx0, b.x); by0 = Math.min(by0, b.y);
          bx1 = Math.max(bx1, b.x + b.w); by1 = Math.max(by1, b.y + b.h);
        }
        const sx = box.w / Math.max(bx1 - bx0, 1e-4);
        const sy = box.h / Math.max(by1 - by0, 1e-4);
        boxM = [sx, 0, 0, sy, box.x - bx0 * sx, box.y - by0 * sy];
      } else {
        boxM = [box.w, 0, 0, box.h, box.x, box.y];
      }
      for (const p of data.paths) {
        const b = pathBounds(p);
        out.push({
          id: uid('sk'),
          d: p,
          box: boxM,
          M: [1, 0, 0, 1, 0, 0],
          weight: isBold ? 0.014 : 0,
          leaf: li,
          char: run.ch,
          path: new Path2D(p),
          bounds: b
        });
      }
    }
    strokes = out;
    parts = runs.map((r, i) => ({ char: r.ch, leaf: i, count: out.filter((s) => s.leaf === i).length }));
    buildParts();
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
        const b = pathBounds(out.d);
        const btn = el('button', { class: 'gz-lib-btn', type: 'button', title: `${t('strokes.' + type)} · ${t(len.key)}` });
        btn.innerHTML = `<svg viewBox="0 0 1000 1000" aria-hidden="true"><path d="${out.d}" fill="#14110d" fill-rule="nonzero"/></svg>`;
        btn.addEventListener('click', () => {
          snapshot();
          const stroke = {
            id: uid('sk'), d: out.d, box: [1, 0, 0, 1, 0, 0], M: [1, 0, 0, 1, 0, 0],
            weight: 0, leaf: -1, char: '', path: new Path2D(out.d), bounds: pathBounds(out.d),
            parametric: { raw, type, width }
          };
          strokes.push(stroke);
          setSelection([stroke.id]);
        });
        row.append(btn);
      }
      box.append(row);
    }
  }

  function syncLibrary() {
    const lib = host.querySelector('[data-library]');
    lib.hidden = !libraryOpen;
    host.querySelector('[data-elib]')?.classList.toggle('is-active', libraryOpen);
    if (libraryOpen) buildLibrary();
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
  function render() {
    raf = 0;
    const dpr = window.devicePixelRatio || 1;
    const px = canvas.width;
    if (!px) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, px, px);
    ctx.fillStyle = '#f7f1e3';
    ctx.fillRect(0, 0, px, px);
    const s = px / SIZE;
    ctx.setTransform(s, 0, 0, s, 0, 0);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const st of strokes) {
      ctx.save();
      ctx.transform(...finalMatrix(st));
      ctx.fillStyle = INK;
      ctx.fill(st.path, 'nonzero');
      if (st.weight > 0) {
        ctx.strokeStyle = INK;
        ctx.lineWidth = st.weight;
        ctx.stroke(st.path);
      }
      ctx.restore();
    }
    if (selected.size) {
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
      if (local.x < b.x - 0.01 || local.x > b.x + b.w + 0.01 || local.y < b.y - 0.01 || local.y > b.y + b.h + 0.01) continue;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (ctx.isPointInPath(st.path, local.x, local.y)) return st;
      if (st.weight > 0) {
        ctx.lineWidth = st.weight + 0.01;
        if (ctx.isPointInStroke(st.path, local.x, local.y)) return st;
      }
    }
    return null;
  }

  /* ---------------------------------------------------------------- history */
  function serialize() {
    return JSON.stringify({
      strokes: strokes.map((s) => ({ id: s.id, d: s.d, box: s.box, M: s.M, weight: s.weight, leaf: s.leaf, char: s.char })),
      selected: [...selected]
    });
  }
  function restore(json) {
    const data = JSON.parse(json);
    strokes = data.strokes.map((s) => ({ ...s, path: new Path2D(s.d), bounds: pathBounds(s.d) }));
    selected = new Set(data.selected || []);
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
    if (drag.mode === 'add' || drag.mode === 'freehand') {
      drag.points.push(p);
      drag.ghost = drag.points;
      schedule();
    }
  });

  canvas.addEventListener('pointerup', () => {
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
      strokes.push({ id: uid('sk'), d: path, box: [1, 0, 0, 1, 0, 0], M: [1, 0, 0, 1, 0, 0], weight: 0, leaf: -1, char: '', path: new Path2D(path), bounds: b });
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
      strokes.push({ id: uid('sk'), d: out.d, box: [1, 0, 0, 1, 0, 0], M: [1, 0, 0, 1, 0, 0], weight: 0, leaf: -1, char: '', path: new Path2D(out.d), bounds: pathBounds(out.d), parametric: { raw, type: addType, width: addWidth } });
    }
    const added = strokes[strokes.length - 1];
    setSelection([added.id]);
  }

  /* ---------------------------------------------------------------- toolbar */
  host.querySelectorAll('[data-etool]').forEach((b) => b.addEventListener('click', () => {
    tool = b.dataset.etool;
    host.querySelectorAll('[data-etool]').forEach((x) => x.classList.toggle('is-active', x === b));
  }));
  host.querySelector('[data-elib]').addEventListener('click', () => {
    libraryOpen = !libraryOpen;
    syncLibrary();
  });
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
  }
  document.addEventListener('keydown', onKey);

  function buildVector() {
    const paths = [];
    for (const s of strokes) {
      const matrix = finalMatrix(s);
      paths.push({ d: s.d, fill: 'currentColor', matrix });
      if (s.weight > 0) paths.push({ d: s.d, fill: 'none', stroke: 'currentColor', strokeWidth: s.weight, matrix });
    }
    const b = unionBounds(strokes.map(strokeBounds));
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
