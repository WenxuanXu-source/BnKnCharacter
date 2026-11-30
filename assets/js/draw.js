import { $, $$, el, esc, toast, svgIcon, uid, clamp, confirmDialog, storage } from './util.js';
import { t } from './i18n.js';
import { buildTextModel, buildIdsModel, renderModelToCanvas } from './glyph.js';
import { openOutputPanel } from './outputModal.js';

const SIZE = 1000;
const PAPER = '#fbf7ee';

function readState() {
  try { return JSON.parse(sessionStorage.getItem('bnkc-draw-state') || 'null'); } catch { return null; }
}
function writeState(s) {
  try { sessionStorage.setItem('bnkc-draw-state', JSON.stringify(s)); } catch {}
}

function mid(a, b) { return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }
function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

function smoothPath(points) {
  if (!points.length) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  if (points.length === 2) return `M ${points[0].x} ${points[0].y} L ${points[1].x} ${points[1].y}`;
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const m = mid(points[i], points[i + 1]);
    d += ` Q ${points[i].x} ${points[i].y} ${m.x} ${m.y}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last.x} ${last.y}`;
  return d;
}

function decimate(points, min = 18) {
  if (points.length < 3) return points;
  const out = [points[0]];
  for (const p of points.slice(1, -1)) if (dist(p, out[out.length - 1]) >= min) out.push(p);
  out.push(points[points.length - 1]);
  return out;
}

function arcFromBend(start, end, bend) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy);
  if (len < 3 || Math.abs(bend) < 4) {
    return { d: `M ${start.x} ${start.y} L ${end.x} ${end.y}`, points: [start, end] };
  }
  const mx = (start.x + end.x) / 2;
  const my = (start.y + end.y) / 2;
  const nx = -dy / len;
  const ny = dx / len;
  const cx3 = mx + nx * bend;
  const cy3 = my + ny * bend;
  const b = start;
  const c = end;
  const a = { x: cx3, y: cy3 };
  const dA = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  if (Math.abs(dA) < 1e-6) return { d: `M ${start.x} ${start.y} L ${end.x} ${end.y}`, points: [start, end] };
  const ux = ((a.x * a.x + a.y * a.y) * (b.y - c.y) + (b.x * b.x + b.y * b.y) * (c.y - a.y) + (c.x * c.x + c.y * c.y) * (a.y - b.y)) / dA;
  const uy = ((a.x * a.x + a.y * a.y) * (c.x - b.x) + (b.x * b.x + b.y * b.y) * (a.x - c.x) + (c.x * c.x + c.y * c.y) * (b.x - a.x)) / dA;
  const r = Math.hypot(a.x - ux, a.y - uy);
  const a0 = Math.atan2(start.y - uy, start.x - ux);
  const a1 = Math.atan2(end.y - uy, end.x - ux);
  const am = Math.atan2(a.y - uy, a.x - ux);
  const sweep = Math.sign(Math.sin(am - a0)) >= 0 ? 1 : 0;
  const pts = [];
  let delta = a1 - a0;
  if (sweep === 1) { while (delta < 0) delta += Math.PI * 2; }
  else { while (delta > 0) delta -= Math.PI * 2; }
  for (let i = 0; i <= 32; i++) {
    const ang = a0 + (delta * i) / 32;
    pts.push({ x: ux + r * Math.cos(ang), y: uy + r * Math.sin(ang) });
  }
  return { d: `M ${start.x} ${start.y} A ${r} ${r} 0 0 ${sweep} ${end.x} ${end.y}`, points: pts };
}

function objectPoints(o) { return o.points || []; }

function objectBounds(o) {
  const pts = objectPoints(o);
  if (!pts.length) return { x: 0, y: 0, w: 1, h: 1 };
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  const pad = (o.width || 12) / 2;
  return { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2 };
}

function matrixFor(o) {
  const b = objectBounds(o);
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const tr = o.transform || { tx: 0, ty: 0, scale: 1, rotate: 0 };
  const rad = (tr.rotate || 0) * Math.PI / 180;
  const s = tr.scale || 1;
  const cos = Math.cos(rad) * s;
  const sin = Math.sin(rad) * s;
  const e = cx + (tr.tx || 0) - (cos * cx - sin * cy);
  const f = cy + (tr.ty || 0) - (sin * cx + cos * cy);
  return [cos, sin, -sin, cos, e, f];
}

function applyMatrix(m, p) {
  return { x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] };
}
function invertMatrix(m, p) {
  const det = m[0] * m[3] - m[1] * m[2];
  if (!det) return p;
  const x = p.x - m[4];
  const y = p.y - m[5];
  return { x: (m[3] * x - m[2] * y) / det, y: (-m[1] * x + m[0] * y) / det };
}
function transformedBounds(o) {
  const m = matrixFor(o);
  const b = objectBounds(o);
  const corners = [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y }, { x: b.x, y: b.y + b.h }, { x: b.x + b.w, y: b.y + b.h }].map((p) => applyMatrix(m, p));
  const xs = corners.map((p) => p.x), ys = corners.map((p) => p.y);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}

export async function mount(main) {
  const restored = readState();
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  const baseChar = params.get('base') || '';
  const baseIds = params.get('baseIds') || '';
  const paramBase = baseChar ? { kind: 'text', text: baseChar } : baseIds ? { kind: 'ids', ids: baseIds } : null;
  const sameBase = JSON.stringify(paramBase) === JSON.stringify(restored?.base || null);
  const state = {
    tool: restored?.tool || 'pen',
    width: restored?.width || 26,
    grid: restored?.grid !== false,
    objects: paramBase && !sameBase ? [] : (restored?.objects || []),
    selected: null,
    showBase: restored?.showBase !== false,
    base: paramBase || restored?.base || null
  };
  const history = [];
  const future = [];
  let draft = null;
  let drag = null;
  let baseImage = null;
  let raf = 0;
  let lastListSig = '';

  main.innerHTML = `
    <div class="view container">
      <div class="page-heading">
        <div class="eyebrow">${esc(t('nav.draw'))} · SVG</div>
        <h1>${esc(t('draw.title'))}</h1>
        <p>${esc(t('draw.lede'))}</p>
      </div>
      <div class="page-body studio-grid">
        <div class="studio-main">
          <div class="studio-toolbar">
            ${[['pen', 'pen'], ['line', 'line'], ['curve', 'curve'], ['arc', 'arc'], ['select', 'select'], ['eraser', 'eraser']].map(([tool, icon]) => `<button type="button" class="tool-btn" data-tool="${tool}" title="${esc(t('draw.' + tool))}">${svgIcon(icon)}<span>${esc(t('draw.' + tool))}</span></button>`).join('')}
            <span class="toolbar-sep"></span>
            <button type="button" class="tool-btn" data-undo title="Ctrl+Z">${svgIcon('undo')}</button>
            <button type="button" class="tool-btn" data-redo title="Ctrl+Shift+Z">${svgIcon('redo')}</button>
            <button type="button" class="tool-btn" data-clear title="${esc(t('common.clear'))}">${svgIcon('trash')}</button>
            <span class="toolbar-sep"></span>
            <label class="hint" style="display:flex;align-items:center;gap:6px">${esc(t('draw.width'))} <input type="range" min="4" max="90" value="${state.width}" data-width style="width:110px"></label>
            <label class="check"><input type="checkbox" data-grid ${state.grid ? 'checked' : ''}> ${esc(t('draw.grid'))}</label>
          </div>
          <div class="studio-stage" data-stage>
            <canvas data-canvas aria-label="${esc(t('draw.title'))}"></canvas>
          </div>
          <div class="studio-foot">
            <span data-count></span>
            <span class="hint">${esc(t('draw.hint'))}</span>
            <button class="btn small primary" data-output>${svgIcon('export')} ${esc(t('draw.toOutput'))}</button>
          </div>
        </div>
        <aside class="panel">
          <div class="panel-head"><h3>${esc(t('draw.objects'))}</h3><button class="btn tiny danger" data-delete>${esc(t('common.delete'))}</button></div>
          <div class="panel-body stack-sm">
            <div class="stroke-list" data-list></div>
            ${state.base ? `<div class="notice" style="font-size:0.72rem"><strong>${esc(t('builder.reference'))}</strong><br>${esc(t('draw.baseNote'))}</div>` : ''}
            <label class="check" data-base-row ${state.base ? '' : 'hidden'}><input type="checkbox" data-show-base ${state.showBase ? 'checked' : ''}> ${esc(t('builder.preview'))}</label>
            <button class="btn" data-compare>${svgIcon('compare')} ${esc(t('char.addCompare'))}</button>
            <div class="hint">${esc(t('draw.vectorNote'))}</div>
          </div>
        </aside>
      </div>
    </div>
  `;

  const canvas = $('[data-canvas]', main);
  const ctx = canvas.getContext('2d');
  const stage = $('[data-stage]', main);
  const list = $('[data-list]', main);

  if (state.base) {
    try {
      const model = state.base.kind === 'text'
        ? buildTextModel(state.base.text, { fontId: 'simsun' })
        : buildIdsModel(state.base.ids, { fontId: 'simsun' });
      const res = renderModelToCanvas(model, { pt: 400, res: 1, ratio: 0.92, fill: '#000000' });
      const img = new Image();
      img.onload = () => { baseImage = img; schedule(); };
      img.src = res.canvas.toDataURL('image/png');
    } catch {}
  }

  function snapshot() {
    history.push(JSON.stringify({ objects: state.objects, selected: state.selected }));
    if (history.length > 80) history.shift();
    future.length = 0;
  }
  function undo() {
    const prev = history.pop();
    if (!prev) return;
    future.push(JSON.stringify({ objects: state.objects, selected: state.selected }));
    const data = JSON.parse(prev);
    state.objects = data.objects;
    state.selected = data.selected;
    persist(); render();
  }
  function redo() {
    const next = future.pop();
    if (!next) return;
    history.push(JSON.stringify({ objects: state.objects, selected: state.selected }));
    const data = JSON.parse(next);
    state.objects = data.objects;
    state.selected = data.selected;
    persist(); render();
  }
  function persist() {
    writeState({ tool: state.tool, width: state.width, grid: state.grid, objects: state.objects, base: state.base, showBase: state.showBase });
  }
  function selectedObject() { return state.objects.find((o) => o.id === state.selected) || null; }

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    const rect = stage.getBoundingClientRect();
    const size = Math.max(280, Math.min(rect.width, 1000));
    canvas.style.width = size + 'px';
    canvas.style.height = size + 'px';
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    render();
  }

  function drawObject(o, highlight = false) {
    const m = matrixFor(o);
    ctx.save();
    ctx.transform(...m);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = o.width;
    ctx.strokeStyle = highlight ? '#9a6bff' : '#111111';
    ctx.stroke(new Path2D(o.d));
    ctx.restore();
  }

  function render() {
    raf = 0;
    const dpr = window.devicePixelRatio || 1;
    const px = canvas.width;
    if (!px) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, px, px);
    const s = px / SIZE;
    ctx.setTransform(s, 0, 0, s, 0, 0);
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, SIZE, SIZE);
    if (state.grid) {
      ctx.strokeStyle = 'rgba(90,80,60,0.14)';
      ctx.lineWidth = 1;
      for (let i = 1; i < 4; i++) {
        const p = (SIZE / 4) * i;
        ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, SIZE); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(SIZE, p); ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(90,80,60,0.22)';
      ctx.beginPath(); ctx.moveTo(SIZE / 2, 0); ctx.lineTo(SIZE / 2, SIZE); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, SIZE / 2); ctx.lineTo(SIZE, SIZE / 2); ctx.stroke();
    }
    if (baseImage && state.showBase) {
      ctx.save();
      ctx.globalAlpha = 0.16;
      ctx.drawImage(baseImage, 0, 0, SIZE, SIZE);
      ctx.restore();
    }
    for (const o of state.objects) drawObject(o, o.id === state.selected);
    if (draft) drawObject(draft, true);
    const sel = selectedObject();
    if (sel && state.tool === 'select') drawSelection(sel);
    const sig = `${state.objects.length}:${state.selected}:${state.objects.map((o) => Math.round(o.width)).join(',')}`;
    if (sig !== lastListSig) { lastListSig = sig; updateList(); }
    $('[data-count]', main).textContent = `${state.objects.length} ${t('draw.objects')}`;
  }
  function schedule() { if (!raf) raf = requestAnimationFrame(render); }

  function drawSelection(o) {
    const b = transformedBounds(o);
    const m = matrixFor(o);
    ctx.save();
    ctx.strokeStyle = '#9a6bff';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.strokeRect(b.x, b.y, b.w, b.h);
    ctx.setLineDash([]);
    const handles = handlePositions(b);
    ctx.fillStyle = '#9a6bff';
    for (const h of handles) {
      ctx.beginPath(); ctx.arc(h.x, h.y, 10, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  function handlePositions(b) {
    return [
      { name: 'rotate', x: b.x + b.w / 2, y: b.y - 36 },
      { name: 'nw', x: b.x, y: b.y },
      { name: 'ne', x: b.x + b.w, y: b.y },
      { name: 'sw', x: b.x, y: b.y + b.h },
      { name: 'se', x: b.x + b.w, y: b.y + b.h }
    ];
  }

  function updateList() {
    if (!list) return;
    list.innerHTML = '';
    if (!state.objects.length) {
      list.innerHTML = `<span class="hint">${esc(t('stroke.empty'))}</span>`;
      return;
    }
    state.objects.forEach((o, i) => {
      const b = el('button', { class: 'stroke-item' + (o.id === state.selected ? ' is-selected' : ''), type: 'button' }, [
        el('span', { class: 'num', text: String(i + 1).padStart(2, '0') }),
        el('span', { class: 'type', text: t('draw.' + o.tool) }),
        el('span', { class: 'hint', text: `${Math.round(o.width)}` }),
        el('span', { class: 'swatch', style: 'background:#111' })
      ]);
      b.addEventListener('click', () => { state.selected = o.id; state.tool = 'select'; syncTools(); schedule(); persist(); });
      list.append(b);
    });
  }

  function pointFromEvent(e) {
    const rect = canvas.getBoundingClientRect();
    return { x: ((e.clientX - rect.left) / rect.width) * SIZE, y: ((e.clientY - rect.top) / rect.height) * SIZE };
  }

  function hitObject(pt) {
    for (let i = state.objects.length - 1; i >= 0; i--) {
      const o = state.objects[i];
      const m = matrixFor(o);
      const local = invertMatrix(m, pt);
      const b = objectBounds(o);
      if (local.x < b.x - 14 || local.x > b.x + b.w + 14 || local.y < b.y - 14 || local.y > b.y + b.h + 14) continue;
      const pts = objectPoints(o);
      for (let j = 1; j < pts.length; j++) {
        if (distToSegment(local, pts[j - 1], pts[j]) <= Math.max(o.width * 0.7, 14)) return o;
      }
    }
    return null;
  }
  function distToSegment(p, a, b) {
    const l2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
    if (!l2) return dist(p, a);
    let t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / l2;
    t = clamp(t, 0, 1);
    return Math.hypot(p.x - (a.x + t * (b.x - a.x)), p.y - (a.y + t * (b.y - a.y)));
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    try { canvas.setPointerCapture(e.pointerId); } catch {}
    const pt = pointFromEvent(e);
    if (state.tool === 'select' || state.tool === 'eraser') {
      const sel = selectedObject();
      if (sel && state.tool === 'select') {
        const b = transformedBounds(sel);
        const handles = handlePositions(b);
        const hit = handles.find((h) => Math.hypot(h.x - pt.x, h.y - pt.y) < 24);
        if (hit) {
          snapshot();
          const tr = sel.transform || { tx: 0, ty: 0, scale: 1, rotate: 0 };
          drag = { mode: hit.name === 'rotate' ? 'rotate' : hit.name === 'nw' || hit.name === 'ne' || hit.name === 'sw' || hit.name === 'se' ? 'scale' : 'move', start: pt, obj: sel, init: { ...tr }, center: { x: b.x + b.w / 2, y: b.y + b.h / 2 }, radius: Math.hypot(pt.x - (b.x + b.w / 2), pt.y - (b.y + b.h / 2)) };
          return;
        }
      }
      const hit = hitObject(pt);
      if (hit) {
        if (state.tool === 'eraser') {
          snapshot();
          state.objects = state.objects.filter((o) => o.id !== hit.id);
          state.selected = null;
          persist(); schedule();
          return;
        }
        state.selected = hit.id;
        state.tool = 'select';
        syncTools();
        const b = transformedBounds(hit);
        drag = { mode: 'move', start: pt, obj: hit, init: { ...(hit.transform || { tx: 0, ty: 0, scale: 1, rotate: 0 }) }, center: { x: b.x + b.w / 2, y: b.y + b.h / 2 } };
        snapshot();
        schedule(); persist();
      } else {
        state.selected = null;
        schedule();
      }
      return;
    }
    drag = { mode: 'draw', start: pt, points: [pt], tool: state.tool, bend: 0 };
    draft = { id: uid('obj'), tool: state.tool, points: [pt], width: state.width, d: `M ${pt.x} ${pt.y} L ${pt.x + 0.1} ${pt.y + 0.1}`, transform: { tx: 0, ty: 0, scale: 1, rotate: 0 } };
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const pt = pointFromEvent(e);
    if (drag.mode === 'draw') {
      const last = drag.points[drag.points.length - 1];
      if (dist(last, pt) < 2) return;
      if (drag.tool === 'line' || drag.tool === 'arc') drag.points = [drag.start, pt];
      else drag.points.push(pt);
      if (drag.tool === 'arc') {
        const dx = pt.x - drag.start.x, dy = pt.y - drag.start.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len, ny = dx / len;
        drag.bend = (pt.x - drag.start.x) * nx + (pt.y - drag.start.y) * ny;
      }
      if (drag.tool === 'pen' || drag.tool === 'curve') draft.points = [...drag.points];
      if (drag.tool === 'line') draft.points = [drag.start, pt];
      if (drag.tool === 'arc') draft.points = [drag.start, pt];
      if (drag.tool === 'curve') draft.points = drag.points;
      draft.d = drag.tool === 'arc'
        ? arcFromBend(drag.start, pt, drag.bend).d
        : drag.tool === 'line' ? `M ${drag.start.x} ${drag.start.y} L ${pt.x} ${pt.y}` : smoothPath(decimate(draft.points, 6));
      schedule();
      return;
    }
    if (!drag.obj) return;
    const tr = drag.obj.transform || { tx: 0, ty: 0, scale: 1, rotate: 0 };
    if (drag.mode === 'move') {
      tr.tx = drag.init.tx + (pt.x - drag.start.x);
      tr.ty = drag.init.ty + (pt.y - drag.start.y);
    } else if (drag.mode === 'scale') {
      const r = Math.hypot(pt.x - drag.center.x, pt.y - drag.center.y);
      tr.scale = clamp(drag.init.scale * (r / Math.max(drag.radius, 1)), 0.15, 8);
    } else if (drag.mode === 'rotate') {
      const a0 = Math.atan2(drag.start.y - drag.center.y, drag.start.x - drag.center.x);
      const a1 = Math.atan2(pt.y - drag.center.y, pt.x - drag.center.x);
      tr.rotate = drag.init.rotate + ((a1 - a0) * 180) / Math.PI;
    }
    drag.obj.transform = tr;
    schedule();
  });

  function endDrag(e) {
    if (!drag) return;
    if (drag.mode === 'draw') {
      const pts = drag.points;
      const far = pts.some((p) => dist(p, pts[0]) > 3);
      if (far) {
        snapshot();
        let obj;
        if (drag.tool === 'arc') {
          const arc = arcFromBend(drag.start, pts[pts.length - 1], drag.bend);
          obj = { id: uid('obj'), tool: 'arc', points: arc.points, width: state.width, d: arc.d, transform: { tx: 0, ty: 0, scale: 1, rotate: 0 } };
        } else if (drag.tool === 'line') {
          const end = pts[pts.length - 1];
          obj = { id: uid('obj'), tool: 'line', points: [drag.start, end], width: state.width, d: `M ${drag.start.x} ${drag.start.y} L ${end.x} ${end.y}`, transform: { tx: 0, ty: 0, scale: 1, rotate: 0 } };
        } else if (drag.tool === 'curve') {
          const dec = decimate(pts, 26);
          obj = { id: uid('obj'), tool: 'curve', points: dec, width: state.width, d: smoothPath(dec), transform: { tx: 0, ty: 0, scale: 1, rotate: 0 } };
        } else {
          const dec = decimate(pts, 3);
          obj = { id: uid('obj'), tool: 'pen', points: dec, width: state.width, d: smoothPath(dec), transform: { tx: 0, ty: 0, scale: 1, rotate: 0 } };
        }
        state.objects.push(obj);
        state.selected = obj.id;
      }
      draft = null;
      drag = null;
      persist(); schedule();
      return;
    }
    drag = null;
    persist(); schedule();
  }
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('pointerleave', (e) => { if (drag?.mode !== 'draw') return; });

  function syncTools() {
    $$('[data-tool]', main).forEach((b) => b.classList.toggle('is-active', b.dataset.tool === state.tool));
    stage.classList.toggle('is-select', state.tool === 'select' || state.tool === 'eraser');
  }
  $$('[data-tool]', main).forEach((b) => b.addEventListener('click', () => { state.tool = b.dataset.tool; syncTools(); persist(); schedule(); }));
  $('[data-width]', main).addEventListener('input', (e) => {
    state.width = Number(e.target.value);
    const sel = selectedObject();
    if (sel) { snapshot(); sel.width = state.width; }
    persist(); schedule();
  });
  $('[data-grid]', main).addEventListener('change', (e) => { state.grid = e.target.checked; persist(); schedule(); });
  $('[data-show-base]', main)?.addEventListener('change', (e) => { state.showBase = e.target.checked; persist(); schedule(); });
  $('[data-undo]', main).addEventListener('click', undo);
  $('[data-redo]', main).addEventListener('click', redo);
  $('[data-delete]', main).addEventListener('click', () => {
    if (!state.selected) return;
    snapshot();
    state.objects = state.objects.filter((o) => o.id !== state.selected);
    state.selected = null;
    persist(); schedule();
  });
  $('[data-clear]', main).addEventListener('click', async () => {
    if (!state.objects.length) return;
    if (await confirmDialog(t('common.clear') + '?', { okText: t('common.clear'), cancelText: t('common.cancel') })) {
      snapshot();
      state.objects = [];
      state.selected = null;
      persist(); schedule();
    }
  });

  function buildModel() {
    if (!state.objects.length) return null;
    const paths = state.objects.map((o) => ({
      d: o.d,
      stroke: 'currentColor',
      strokeWidth: o.width,
      matrix: matrixFor(o),
      lineCap: 'round',
      lineJoin: 'round'
    }));
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const o of state.objects) {
      const b = transformedBounds(o);
      x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y);
      x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h);
    }
    return { kind: 'vector', paths, bounds: { x: x0, y: y0, w: Math.max(x1 - x0, 1), h: Math.max(y1 - y0, 1) }, label: 'drawn glyph' };
  }

  $('[data-output]', main).addEventListener('click', () => {
    const model = buildModel();
    if (!model) { toast(t('export.nothing'), 'warn'); return; }
    const { kind, paths, bounds } = model;
    openOutputPanel({ kind, paths, bounds, styleBaked: true }, 'drawn glyph');
  });
  $('[data-compare]', main).addEventListener('click', () => {
    const model = buildModel();
    if (!model) { toast(t('export.nothing'), 'warn'); return; }
    const list = JSON.parse(storage.get('bnkc-compare', '[]') || '[]');
    list.push({ source: { kind: 'vector', paths: model.paths, bounds: model.bounds, styleBaked: true }, label: 'drawn glyph', fontId: 'simsun' });
    storage.set('bnkc-compare', JSON.stringify(list.slice(-8)));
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
      state.objects = state.objects.filter((o) => o.id !== state.selected);
      state.selected = null;
      persist(); schedule();
    } else if (e.key === 'Escape') { state.selected = null; schedule(); }
  }
  document.addEventListener('keydown', onKey);

  const ro = new ResizeObserver(() => resize());
  ro.observe(stage);
  syncTools();
  resize();
  persist();

  return () => {
    document.removeEventListener('keydown', onKey);
    ro.disconnect();
    if (raf) cancelAnimationFrame(raf);
    persist();
  };
}
