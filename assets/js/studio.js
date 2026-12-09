import { $, el, toast, svgIcon, cpHex, isSingleChar, confirmDialog } from './util.js';
import { t, strokeLabel } from './i18n.js';
import {
  IDC, IDC_BY_OP, makeLeaf, makeOp, parseIds, serializeIds, nodeComplete, leafChars,
  findFirstEmpty, nodeAt, setNodeAt, countFilled, loadComponents, loadSearch, loadMeta,
  lookupChar, similarChars, loadReadings, recordAt, searchChars
} from './data.js';
import { FONTS, preferredFont, rememberFontChoice, fontStackCss, ensureLocalFonts, ensureWebFont, getFontState } from './fonts.js';
import { buildTextModel, modelToSvg, intrinsicSize } from './glyph.js';
import { openOutputPanel } from './outputModal.js';
import { mountStrokeStudio } from './strokeStudio.js';
import { mountResultEditor } from './glyphEditor.js';

const GAP = 0;
const SESSION_KEY = 'bnkc-studio-state';

const SHAPES = [
  { key: 'whole', op: null, name: '全' },
  { key: '⿰' }, { key: '⿱' }, { key: '⿲' }, { key: '⿳' },
  { key: '⿴' }, { key: '⿵' }, { key: '⿶' }, { key: '⿷' },
  { key: '⿸' }, { key: '⿹' }, { key: '⿺' }, { key: '⿼' }, { key: '⿽' },
  { key: '⿻' }, { key: '⿾' }, { key: '⿿' }
];

const SPOTS = {
  center: [0.23, 0.23], bottom: [0.23, 0.44], top: [0.23, 0.02], right: [0.46, 0.23],
  left: [0.02, 0.23], 'bottom-right': [0.46, 0.44], 'bottom-left': [0.02, 0.44],
  'top-right': [0.46, 0.02], 'top-left': [0.02, 0.02]
};

/* ---------------------------------------------------------------- geometry */
function sharesFor(children, axis, fontId, bold) {
  const sizes = children.map((c) => intrinsicSize(c, fontId, bold));
  const raw = sizes.map((s) => Math.max(0.05, axis === 'w' ? s.w : s.h));
  const n = raw.length;
  const maxShare = n === 2 ? 0.82 : n === 3 ? 0.6 : 0.4;
  let weights = raw.map((v) => Math.min(maxShare, Math.max(n === 2 ? 0.18 : 0.12, v)));
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  return weights.map((v) => v / total);
}

function layoutBoxes(node, box, path, out, fontId = 'simsun', bold = false) {
  out.push({ node, box, path: [...path] });
  if (!node || node.type !== 'op') return;
  const info = IDC_BY_OP.get(node.op);
  if (!info) return;
  const { x, y, w, h } = box;
  if (info.layout === 'lr' || info.layout === 'lr3') {
    const shares = sharesFor(node.children, 'w', fontId, bold);
    let cursor = x;
    node.children.forEach((child, i) => {
      const cw = w * shares[i];
      layoutBoxes(child, { x: cursor, y, w: cw, h }, [...path, i], out, fontId, bold);
      cursor += cw;
    });
  } else if (info.layout === 'tb' || info.layout === 'tb3') {
    const shares = sharesFor(node.children, 'h', fontId, bold);
    let cursor = y;
    node.children.forEach((child, i) => {
      const chh = h * shares[i];
      layoutBoxes(child, { x, y: cursor, w, h: chh }, [...path, i], out, fontId, bold);
      cursor += chh;
    });
  } else if (info.layout === 'surround') {
    const size = 0.54;
    const [ix, iy] = SPOTS[info.pos] || SPOTS.center;
    layoutBoxes(node.children[0], { x, y, w, h }, [...path, 0], out, fontId, bold);
    layoutBoxes(node.children[1], { x: x + ix * w, y: y + iy * h, w: w * size, h: h * size }, [...path, 1], out, fontId, bold);
  } else if (info.layout === 'overlay') {
    const inset = 0.05;
    layoutBoxes(node.children[0], { x, y, w, h }, [...path, 0], out, fontId, bold);
    layoutBoxes(node.children[1], { x: x + inset * w, y: y + inset * h, w: w * (1 - 2 * inset), h: h * (1 - 2 * inset) }, [...path, 1], out, fontId, bold);
  } else {
    layoutBoxes(node.children[0], { x, y, w, h }, [...path, 0], out, fontId, bold);
  }
}

export function buildPartialModel(node, { fontId = 'simsun', bold = false } = {}) {
  const boxes = [];
  layoutBoxes(node, { x: 0, y: 0, w: 1, h: 1 }, [], boxes, fontId, bold);
  const runs = [];
  for (const b of boxes) {
    if (b.node?.type === 'leaf' && b.node.ch) runs.push({ ch: b.node.ch, box: { ...b.box }, transform: transformFor(node, b.path) });
  }
  return {
    kind: 'ids',
    source: { kind: 'ids', ids: serializeIds(node) },
    fontId,
    bold,
    root: node,
    runs,
    leaves: [...new Set(runs.map((r) => r.ch))]
  };
}

function transformFor(root, path) {
  let node = root;
  let transform = 'none';
  for (const i of path) {
    if (!node || node.type !== 'op') break;
    const info = IDC_BY_OP.get(node.op);
    if (info?.layout === 'mirror') transform = 'mirror';
    if (info?.layout === 'rotate') transform = 'rotate';
    node = node.children[i];
  }
  return transform;
}

function serializeWithBlanks(node) {
  if (!node) return '▢';
  if (node.type === 'leaf') return node.ch || '▢';
  return node.op + node.children.map(serializeWithBlanks).join('');
}

function firstFilled(node) {
  if (!node) return null;
  if (node.type === 'leaf') return node.ch || null;
  for (const c of node.children) {
    const found = firstFilled(c);
    if (found) return found;
  }
  return null;
}

function samePath(a, b) {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

function shapeIcon(key) {
  const rect = (x, y, w, h, cls = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx=".6" class="${cls}"/>`;
  const d = (s) => s.replace(/<rect/g, '<rect stroke-dasharray="1.6 1.4"');
  switch (key) {
    case 'whole': return d(rect(3, 3, 18, 18));
    case '⿰': return d(rect(3, 3, 8.4, 18) + rect(12.6, 3, 8.4, 18));
    case '⿱': return d(rect(3, 3, 18, 8.4) + rect(3, 12.6, 18, 8.4));
    case '⿲': return d(rect(3, 3, 5.2, 18) + rect(9.4, 3, 5.2, 18) + rect(15.8, 3, 5.2, 18));
    case '⿳': return d(rect(3, 3, 18, 5.2) + rect(3, 9.4, 18, 5.2) + rect(3, 15.8, 18, 5.2));
    case '⿴': return d(rect(3, 3, 18, 18) + rect(7.5, 7.5, 9, 9));
    case '⿵': return d(rect(3, 3, 18, 18) + rect(7.5, 11, 9, 6.5));
    case '⿶': return d(rect(3, 3, 18, 18) + rect(7.5, 6.5, 9, 6.5));
    case '⿷': return d(rect(3, 3, 18, 18) + rect(10.5, 7.5, 7, 9));
    case '⿸': return d(rect(3, 3, 18, 18) + rect(10.5, 10.5, 7, 7));
    case '⿹': return d(rect(3, 3, 18, 18) + rect(6.5, 10.5, 7, 7));
    case '⿺': return d(rect(3, 3, 18, 18) + rect(10.5, 6.5, 7, 7));
    case '⿼': return d(rect(3, 3, 18, 18) + rect(3.8, 7.5, 7, 9));
    case '⿽': return d(rect(3, 3, 18, 18) + rect(6.5, 6.5, 7, 7));
    case '⿻': return d(rect(3, 3, 14, 14) + rect(7, 7, 14, 14));
    case '⿾': return d(rect(3, 3, 18, 18)) + '<path d="M15 8h-6m0 0 2-2m-2 2 2 2" class="arr"/>';
    case '⿿': return d(rect(3, 3, 18, 18)) + '<path d="M8 12a4 4 0 1 1 2 3.4M8 12V8.6M8 12h3.4" class="arr"/>';
    default: return d(rect(3, 3, 18, 18));
  }
}

/* ---------------------------------------------------------------- mount */
export async function mount(main, params) {
  let saved = null;
  try { saved = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null'); } catch {}
  const seedIds = params?.get('ids') || '';
  const seedSeed = params?.get('seed') || '';
  let root;
  if (seedIds && parseIds(seedIds)) root = parseIds(seedIds);
  else if (seedSeed) root = makeLeaf([...seedSeed][0] || '');
  else if (saved?.root) root = saved.root;
  else root = makeLeaf('');

  const state = {
    mode: params?.get('mode') || saved?.mode || 'compose',
    root,
    selected: [],
    fontId: saved?.fontId && FONTS.some((f) => f.id === saved.fontId) ? saved.fontId : 'simsun',
    bold: !!saved?.bold,
    paletteTab: 'common',
    componentData: { common: [], rare: [], strokes: [] },
    exact: null,
    suggestions: [],
    edited: null,
    editState: null,
    editing: false
  };
  const history = [];
  const future = [];
  let strokeStudio = null;
  let editor = null;
  let strokeData = null;
  let destroyed = false;

  main.innerHTML = `
    <div class="view container studio-page">
      <div class="studio-intro">
        <div>
          <div class="eyebrow">${t('studio.eyebrow')}</div>
          <h1>${t('studio.title')}</h1>
          <p class="lede">${t('studio.lede')}</p>
        </div>
        <div class="studio-intro-links">
          <a class="btn small" href="#/search">${svgIcon('search')} ${t('nav.search')}</a>
          <a class="btn small" href="#/image">${svgIcon('image')} ${t('nav.image')}</a>
          <a class="btn small" href="#/help">${svgIcon('help')} ${t('nav.guide')}</a>
        </div>
      </div>
      <div class="studio-modes" data-modes>
        <button type="button" data-mode="compose">${svgIcon('build')} ${t('studio.modeCompose')}</button>
        <button type="button" data-mode="stroke">${svgIcon('stroke')} ${t('studio.modeStroke')}</button>
        <button type="button" data-mode="handwrite">${svgIcon('handwrite')} ${t('studio.modeHandwrite')}</button>
      </div>
      <div class="cz-layout">
        <section class="cz-main">
          <div class="cz-compose-wrap">
            <div class="cz-toolbar">
              <div class="row">
                <button class="btn small" data-undo title="Ctrl+Z">${svgIcon('undo')} ${t('builder.undo')}</button>
                <button class="btn small" data-redo title="Ctrl+Shift+Z">${svgIcon('redo')} ${t('builder.redo')}</button>
                <button class="btn small" data-clear>${svgIcon('trash')} ${t('common.clear')}</button>
              </div>
              <div class="row">
                <button class="btn small" data-up>${t('studio.selectParent')}</button>
                <span class="badge" data-path></span>
              </div>
            </div>
            <div class="cz-shapebar" data-shapes aria-label="${t('studio.shape')}"></div>
            <div class="cz-stroke-tools" data-stroke-tools hidden></div>
            <div class="cz-board-wrap">
              <div class="cz-board" data-board>
                <svg class="cz-mi" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                  <rect x=".4" y=".4" width="99.2" height="99.2"/>
                  <path d="M50 .4V99.6M.4 50H99.6M.4 .4 99.6 99.6M99.6 .4 .4 99.6"/>
                </svg>
                <div class="cz-cells" data-cells></div>
                <div class="cz-canvas-host" data-canvas-host hidden></div>
              </div>
            </div>
            <div class="cz-inputrow">
              <input class="input" data-input maxlength="4" placeholder="${t('studio.inputPlaceholder')}" autocomplete="off" spellcheck="false" aria-label="${t('studio.inputPlaceholder')}" />
              <button class="btn small primary" data-insert>${t('common.apply')}</button>
              <button class="btn small" data-decompose>${t('studio.decompose')}</button>
              <button class="btn small" data-lookup>${t('studio.lookup')}</button>
            </div>
            <div class="cz-palette" data-palette>
              <div class="cz-palette-title">${t('studio.difficult')}</div>
              <div class="tabs" data-ptabs>
                <button type="button" data-ptab="common" class="is-active">${t('builder.common')}</button>
                <button type="button" data-ptab="rare">${t('builder.rare')}</button>
                <button type="button" data-ptab="strokes">${t('builder.strokes')}</button>
              </div>
              <input class="input input-sm" data-comp-search placeholder="${t('builder.findPlaceholder')}" aria-label="${t('builder.find')}" />
              <div class="cz-comp-grid" data-comp-grid></div>
            </div>
          </div>
        </section>
        <aside class="cz-result" data-result-panel>
          <div class="cz-result-head">
            <div><div class="eyebrow">${t('studio.result')}</div><h2>${t('studio.resultTitle')}</h2></div>
            <span class="badge" data-exact-badge hidden></span>
          </div>
          <div class="cz-result-box" data-result></div>
          <div class="cz-editor-host" data-editor hidden></div>
          <div class="cz-result-meta" data-meta></div>
          <div class="cz-result-controls">
            <div class="font-tabs" data-font-tabs>
              ${FONTS.map((f) => `<button type="button" class="font-tab" data-font="${f.id}">${t('font.' + f.id)}<small>${f.en}</small></button>`).join('')}
            </div>
            <div class="row">
              <label class="check"><input type="checkbox" data-bold ${state.bold ? 'checked' : ''}> ${t('export.bold')}</label>
              <button class="btn small" data-edit>${svgIcon('edit')} ${t('studio.edit')}</button>
              <button class="btn small" data-copy-char hidden>${svgIcon('copy')} ${t('common.copy')}</button>
              <button class="btn small primary" data-output>${svgIcon('export')} ${t('export.title')}</button>
            </div>
          </div>
          <div class="cz-readings" data-readings></div>
          <div class="cz-similar">
            <div class="cz-similar-head"><h3>${t('similar.title')}</h3><span class="hint" data-sim-note></span></div>
            <div class="similar-grid cz-sim-grid" data-similar></div>
          </div>
        </aside>
      </div>
    </div>
  `;

  /* ---------------------------------------------------------------- elements */
  const board = $('[data-board]', main);
  const cells = $('[data-cells]', main);
  const canvasHost = $('[data-canvas-host]', main);
  const shapesBar = $('[data-shapes]', main);
  const strokeToolsHost = $('[data-stroke-tools]', main);
  const pathBadge = $('[data-path]', main);
  const resultBox = $('[data-result]', main);
  const editorHost = $('[data-editor]', main);
  const metaBox = $('[data-meta]', main);
  const exactBadge = $('[data-exact-badge]', main);
  const readingsBox = $('[data-readings]', main);
  const similarBox = $('[data-similar]', main);
  const simNote = $('[data-sim-note]', main);
  const input = $('[data-input]', main);
  const composeWrap = $('.cz-compose-wrap', main);

  ensureLocalFonts().then(() => { if (!destroyed) syncFontTabs(); }).catch(() => {});
  ensureWebFont(state.fontId).then((ok) => {
    if (!ok || destroyed) return;
    input.style.fontFamily = fontStackCss(state.fontId);
    renderPalette();
    scheduleResult();
  }).catch(() => {});
  const gridRO = new ResizeObserver(() => {
    board.style.setProperty('--gridpx', `${board.clientWidth || 400}px`);
  });
  gridRO.observe(board);

  /* ---------------------------------------------------------------- state helpers */
  function persist() {
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify({ root: state.root, mode: state.mode, fontId: state.fontId, bold: state.bold }));
    } catch {}
  }
  function snapshot() {
    history.push(JSON.stringify({ root: state.root, selected: state.selected }));
    if (history.length > 60) history.shift();
    future.length = 0;
    syncUndo();
  }
  function undo() {
    const prev = history.pop();
    if (!prev) return;
    future.push(JSON.stringify({ root: state.root, selected: state.selected }));
    const data = JSON.parse(prev);
    state.root = data.root;
    state.selected = data.selected || [];
    afterStructural(true);
  }
  function redo() {
    const next = future.pop();
    if (!next) return;
    history.push(JSON.stringify({ root: state.root, selected: state.selected }));
    const data = JSON.parse(next);
    state.root = data.root;
    state.selected = data.selected || [];
    afterStructural(true);
  }
  function syncUndo() {
    $('[data-undo]', main).disabled = !history.length;
    $('[data-redo]', main).disabled = !future.length;
  }

  function select(path) {
    state.selected = path;
    renderGrid();
    syncPath();
    if (state.mode === 'compose') input.focus();
  }

  function syncPath() {
    pathBadge.textContent = state.selected.length ? state.selected.join('.') : t('builder.root');
  }

  function nodeAtSel() {
    return state.selected.length ? nodeAt(state.root, state.selected) : state.root;
  }

  function afterStructural(keepSelection = false) {
    state.edited = null;
    state.editState = null;
    renderGrid();
    syncPath();
    updateResult();
    persist();
  }

  /* ---------------------------------------------------------------- grid */
  function renderGrid() {
    cells.innerHTML = '';
    const boxes = [];
    layoutBoxes(state.root, { x: 0, y: 0, w: 1, h: 1 }, [], boxes, state.fontId, state.bold);
    for (const b of boxes) {
      const cell = el('div', { class: 'cz-cell', dataset: { path: b.path.join('.') } });
      cell.style.left = `${b.box.x * 100}%`;
      cell.style.top = `${b.box.y * 100}%`;
      cell.style.width = `${b.box.w * 100}%`;
      cell.style.height = `${b.box.h * 100}%`;
      cell.style.zIndex = String(1 + b.path.length * 2);
      cell.style.setProperty('--cw', String(b.box.w));
      cell.style.setProperty('--ch', String(b.box.h));
      if (b.node?.type === 'op') {
        cell.classList.add('is-op');
        const info = IDC_BY_OP.get(b.node.op);
        const badge = el('button', { class: 'cz-op-badge', type: 'button', title: t('studio.shape') + ' · ' + b.node.op, text: b.node.op });
        badge.addEventListener('click', (e) => { e.stopPropagation(); select(b.path); });
        cell.append(badge);
        if (samePath(state.selected, b.path)) cell.classList.add('is-selected');
        cell.style.pointerEvents = 'none';
        badge.style.pointerEvents = 'auto';
      } else {
        cell.classList.add('is-leaf');
        if (b.node?.ch) {
          cell.classList.add('is-filled');
          const g = el('span', { class: 'cz-glyph', text: b.node.ch });
          g.style.fontFamily = fontStackCss(state.fontId);
          g.style.fontWeight = state.bold ? '700' : '400';
          cell.append(g);
          const close = el('button', { class: 'cz-cell-x', type: 'button', title: t('common.clear'), html: svgIcon('x') });
          close.addEventListener('click', (e) => {
            e.stopPropagation();
            snapshot();
            state.root = b.path.length ? setNodeAt(state.root, b.path, makeLeaf('')) : makeLeaf('');
            if (!b.path.length) state.selected = [];
            else state.selected = b.path;
            afterStructural(true);
          });
          cell.append(close);
        } else {
          cell.classList.add('is-empty');
          cell.append(el('span', { class: 'cz-plus', text: '+' }));
        }
        cell.addEventListener('click', (e) => {
          e.stopPropagation();
          select([...b.path]);
        });
        if (samePath(state.selected, b.path)) cell.classList.add('is-selected');
      }
      cells.append(cell);
    }
  }

  /* ---------------------------------------------------------------- shapes */
  function renderShapes() {
    shapesBar.innerHTML = '';
    const current = nodeAtSel();
    const currentOp = current?.type === 'op' ? current.op : null;
    for (const s of SHAPES) {
      const key = s.op || s.key;
      const active = s.key === 'whole' ? (!current || current.type === 'leaf') : currentOp === s.op;
      const b = el('button', { class: 'cz-shape' + (active ? ' is-active' : ''), type: 'button', title: s.op ? `${s.op} · ${t('ids.' + s.op)}` : t('studio.shapeWhole') });
      b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${shapeIcon(s.key)}</svg>`;
      b.addEventListener('click', () => applyShape(s.key));
      shapesBar.append(b);
    }
  }

  function applyShape(key) {
    snapshot();
    const path = state.selected;
    const cur = path.length ? nodeAt(state.root, path) : state.root;
    if (key === 'whole') {
      const ch = firstFilled(cur) || '';
      const leaf = makeLeaf(ch);
      state.root = path.length ? setNodeAt(state.root, path, leaf) : leaf;
      state.selected = path;
      afterStructural(true);
      return;
    }
    const info = IDC_BY_OP.get(key);
    if (!info) return;
    if (cur?.type === 'op' && cur.op === key) {
      // already this structure: just focus the first empty slot
      const rel = findFirstEmpty(cur);
      if (rel) select([...path, ...rel]);
      return;
    }
    const children = Array.from({ length: info.arity }, () => null);
    if (cur?.type === 'leaf' && cur.ch) children[0] = cur;
    else if (cur?.type === 'op') children[0] = cur;
    const node = makeOp(key, children);
    state.root = path.length ? setNodeAt(state.root, path, node) : node;
    const rel = findFirstEmpty(node);
    state.selected = [...path, ...(rel || [0])];
    afterStructural(true);
  }

  /* ---------------------------------------------------------------- insert / decompose */
  function insertChar(ch) {
    if (!ch) return;
    const chars = [...String(ch).trim()];
    if (chars.length !== 1) {
      toast(t('studio.oneChar'), 'warn');
      return;
    }
    const c = chars[0];
    const node = nodeAtSel();
    let target = state.selected;
    if (node?.type === 'op') {
      const rel = findFirstEmpty(node);
      if (!rel) { toast(t('studio.regionFull'), 'warn'); return; }
      target = [...state.selected, ...rel];
    }
    snapshot();
    state.root = target.length ? setNodeAt(state.root, target, makeLeaf(c)) : makeLeaf(c);
    state.selected = target;
    afterStructural(true);
    input.value = '';
  }

  function decompose() {
    const node = nodeAtSel();
    if (node?.type !== 'leaf' || !node.ch) { toast(t('studio.decomposeNone'), 'warn'); return; }
    const rec = lookupChar(node.ch);
    if (!rec?.ids) { toast(t('studio.decomposeNone'), 'warn'); return; }
    const parsed = parseIds(rec.ids);
    if (!parsed) { toast(t('error.ids'), 'error'); return; }
    snapshot();
    state.root = state.selected.length ? setNodeAt(state.root, state.selected, parsed) : parsed;
    state.selected = [...state.selected, 0];
    afterStructural(true);
  }

  /* ---------------------------------------------------------------- palette */
  function renderPalette() {
    const grid = $('[data-comp-grid]', main);
    grid.innerHTML = '';
    const q = $('[data-comp-search]', main).value.trim();
    if (q) {
      const hits = componentCandidatesSafe(q);
      if (!hits.length) {
        grid.innerHTML = `<span class="hint">${t('search.noResults')}</span>`;
        return;
      }
      for (const h of hits.slice(0, 180)) grid.append(compButton(h.ch, h.meta));
      return;
    }
    const list = state.paletteTab === 'strokes' ? state.componentData.strokes.map((s) => ({ ch: s.c, meta: s.name })) : state.componentData[state.paletteTab] || [];
    for (const item of list) {
      if (typeof item === 'string') grid.append(compButton(item, ''));
      else grid.append(compButton(item.ch, item.meta || ''));
    }
  }
  function componentCandidatesSafe(q) {
    const out = [];
    const seen = new Set();
    const ql = q.toLowerCase();
    const add = (ch, meta = '') => {
      if (!ch || seen.has(ch) || out.length >= 180) return;
      const cp = cpHex(ch.codePointAt(0));
      if (!(ch.includes(q) || cp.toLowerCase().includes(ql) || (meta && meta.includes(q)))) return;
      seen.add(ch);
      out.push({ ch, meta });
    };
    for (const ch of state.componentData.common) add(ch);
    for (const ch of state.componentData.rare) add(ch);
    for (const s of state.componentData.strokes || []) add(s.c, s.name);
    if (isSingleChar(q)) { add(q, ''); const rec = lookupChar(q); if (rec?.ids) for (const c of leafChars(parseIds(rec.ids) || { type: 'leaf', ch: '' })) add(c, ''); }
    return out;
  }
  function compButton(ch, meta) {
    const b = el('button', { class: 'cz-comp', type: 'button', title: ch + ' ' + cpHex(ch.codePointAt(0)) + (meta ? ' · ' + meta : '') }, [
      el('span', { class: 'g', text: ch, style: `font-family:${fontStackCss(state.fontId)}` })
    ]);
    b.addEventListener('click', () => insertChar(ch));
    return b;
  }

  /* ---------------------------------------------------------------- result */
  let resultTimer = 0;
  function scheduleResult() {
    clearTimeout(resultTimer);
    resultTimer = setTimeout(updateResult, 60);
  }

  function updateResult() {
    if (destroyed || !resultBox.isConnected) return;
    if (editor) return;
    resultBox.classList.remove('is-editing');
    resultBox.hidden = false;
    editorHost.hidden = true;
    const complete = nodeComplete(state.root);
    const filled = countFilled(state.root);
    const leafChar = state.root?.type === 'leaf' ? state.root.ch : '';
    const idsText = leafChar ? leafChar : complete ? serializeIds(state.root) : serializeWithBlanks(state.root);
    let model = null;
    try {
      if (leafChar) model = buildTextModel(leafChar, { fontId: state.fontId, bold: state.bold });
      else if (filled) model = buildPartialModel(state.root, { fontId: state.fontId, bold: state.bold });
    } catch (err) { console.warn(err); }
    if (model && model.runs.length) {
      try {
        resultBox.innerHTML = modelToSvg(model, { pt: 220, ratio: 1, fill: '#14110d', title: idsText });
      } catch (err) {
        console.error(err);
        resultBox.innerHTML = `<span class="hint">${t('error.export')}</span>`;
      }
    } else {
      resultBox.innerHTML = `<div class="cz-empty-result"><span>${t('studio.resultEmpty')}</span></div>`;
    }
    $('[data-output]', main).disabled = !(leafChar || complete);
    $('[data-edit]', main).disabled = !model || !model.runs.length;
    $('[data-copy-char]', main).hidden = !(state.exact?.char);

    // exact lookup
    let exact = null;
    if (leafChar) {
      const rec = lookupChar(leafChar);
      if (rec) exact = rec;
    } else if (complete) {
      const canon = serializeIds(parseIds(serializeIds(state.root)));
      const found = searchChars({ query: canon, mode: 'ids' });
      for (const i of found.indices.slice(0, 50)) {
        const rec = recordAt(i);
        if (rec?.ids === canon) { exact = rec; break; }
      }
    }
    state.exact = exact;
    exactBadge.hidden = !exact;
    if (exact) {
      exactBadge.innerHTML = `<a href="#/char/${exact.cp.toString(16).toUpperCase()}">${exact.char} · ${exact.cpText}</a>`;
      exactBadge.classList.add('accent');
    } else if (complete) {
      exactBadge.hidden = false;
      exactBadge.textContent = t('studio.notEncoded');
      exactBadge.classList.remove('accent');
    } else {
      exactBadge.hidden = true;
    }
    $('[data-copy-char]', main).hidden = !exact;

    const charCount = filled;
    metaBox.innerHTML = `
      <div class="cz-meta-line"><span>${t('common.ids')}</span><b>${idsText || '—'}</b></div>
      <div class="cz-meta-line"><span>${t('studio.components')}</span><b>${charCount}</b></div>
      <div class="cz-meta-line"><span>${t('common.font')}</span><b>${t('font.' + state.fontId)}${state.bold ? ' · ' + t('export.bold') : ''}${getFontState(state.fontId)?.installed === false ? ' · ' + t('common.notInstalled') : ''}</b></div>`;

    renderReadings(exact);
    renderSimilar(exact ? exact.char : (filled ? state.root : null));
  }

  async function renderReadings(exact) {
    if (!exact) { readingsBox.innerHTML = ''; return; }
    try {
      await loadReadings();
      if (!exact || destroyed) return;
      const { readingFor } = await import('./data.js');
      const r = readingFor(exact.cp);
      if (!r) { readingsBox.innerHTML = ''; return; }
      const rows = [];
      if (r.p?.length) rows.push([t('char.pinyin'), r.p.slice(0, 3).join(' · ')]);
      if (r.z?.length) rows.push([t('char.zhuyin'), r.z.slice(0, 3).join(' · ')]);
      if (r.k?.length) rows.push([t('char.korean'), r.k.slice(0, 3).join(' · ')]);
      if (r.v?.length) rows.push([t('char.vietnamese'), r.v.slice(0, 3).join(' · ')]);
      readingsBox.innerHTML = rows.map(([k, v]) => `<div class="cz-reading"><span>${k}</span><b>${v}</b></div>`).join('');
    } catch { readingsBox.innerHTML = ''; }
  }

  function renderSimilar(query) {
    similarBox.innerHTML = '';
    if (state.edited) { simNote.textContent = ''; return; }
    if (!query) { simNote.textContent = t('studio.similarHint'); return; }
    simNote.textContent = t('similar.analyzing');
    const run = () => {
      if (destroyed) return;
      let items = [];
      try { items = typeof query === 'string' ? similarChars(query, { limit: 60 }) : similarChars(query, { limit: 60 }); } catch (err) { console.error(err); }
      state.suggestions = items;
      similarBox.innerHTML = '';
      simNote.textContent = items.length ? t('similar.count', { n: items.length }) : t('similar.empty');
      for (const rec of items) {
        const b = el('button', { class: 'similar-chip', type: 'button', title: `${rec.char} ${rec.cpText}${rec.ids ? ' · ' + rec.ids : ''}` }, [
          el('span', { class: 'g', text: rec.char }),
          el('span', { class: 'c', text: rec.cpText.replace(/^U\+/, '') })
        ]);
        b.addEventListener('click', () => {
          snapshot();
          state.root = makeLeaf(rec.char);
          state.selected = [];
          afterStructural();
        });
        similarBox.append(b);
      }
    };
    if (window.requestIdleCallback) requestIdleCallback(run, { timeout: 800 });
    else setTimeout(run, 30);
  }

  /* ---------------------------------------------------------------- font / bold */
  function syncFontTabs() {
    main.querySelectorAll('[data-font]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.font === state.fontId);
      const st = getFontState(b.dataset.font);
      b.classList.toggle('is-absent', !!st && !st.installed);
      b.title = st && !st.installed ? t('common.notInstalled') : t('font.' + b.dataset.font);
    });
    input.style.fontFamily = fontStackCss(state.fontId);
  }

  function setFont(id) {
    state.fontId = id;
    state.edited = null;
    state.editState = null;
    rememberFontChoice(id);
    syncFontTabs();
    renderPalette();
    renderGrid();
    updateResult();
    persist();
    strokeStudio?.setFont?.(id, state.bold);
    editor?.setFont?.(id, state.bold);
    ensureWebFont(id).then((ok) => {
      if (!ok || destroyed) return;
      syncFontTabs();
      renderPalette();
      renderGrid();
      scheduleResult();
    }).catch(() => {});
  }

  /* ---------------------------------------------------------------- export / copy */
  function currentSource() {
    if (state.edited) return { kind: 'vector', paths: state.edited.paths, bounds: state.edited.bounds, styleBaked: true };
    if (state.root?.type === 'leaf' && state.root.ch) return { kind: 'text', text: state.root.ch };
    if (nodeComplete(state.root)) return { kind: 'ids', ids: serializeIds(state.root) };
    return null;
  }

  /* ---------------------------------------------------------------- modes */
  function setMode(mode) {
    state.mode = mode;
    main.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('is-active', b.dataset.mode === mode));
    const compose = mode === 'compose';
    composeWrap.querySelector('.cz-shapebar').hidden = !compose;
    composeWrap.querySelector('.cz-palette').hidden = !compose;
    composeWrap.querySelector('.cz-inputrow').hidden = !compose;
    board.classList.toggle('is-canvas', !compose);
    cells.hidden = !compose;
    canvasHost.hidden = compose;
    composeWrap.querySelector('.cz-toolbar').hidden = !compose;
    strokeToolsHost.hidden = compose;
    if (!compose) {
      const kind = mode === 'handwrite' ? 'handwrite' : 'stroke';
      if (strokeStudio && strokeStudio.kind !== kind) {
        try { strokeData = strokeStudio.getStrokes?.() || strokeData; } catch {}
        strokeStudio.destroy?.();
        strokeStudio = null;
      }
      if (!strokeStudio) {
        strokeStudio = mountStrokeStudio({
          host: canvasHost,
          toolsHost: strokeToolsHost,
          kind,
          fontId: state.fontId,
          bold: state.bold,
          initialStrokes: strokeData,
          onResult: (model, label) => showVectorResult(model, label),
          onCandidates: (chars) => showCandidates(chars),
          t
        });
      }
    } else {
      if (strokeStudio) { try { strokeData = strokeStudio.getStrokes?.() || strokeData; } catch {} }
      strokeStudio?.destroy?.();
      strokeStudio = null;
      renderGrid();
      updateResult();
    }
    persist();
  }

  function showVectorResult(model, label) {
    resultBox.innerHTML = '';
    if (!model) {
      resultBox.innerHTML = `<div class="cz-empty-result"><span>${t('studio.resultEmpty')}</span></div>`;
      return;
    }
    try {
      const vmodel = model.kind === 'vector' ? model : { kind: 'vector', paths: model.paths, bounds: model.bounds, source: { kind: 'vector' } };
      const svg = modelToSvg(vmodel, { pt: 220, ratio: 1, fill: '#14110d', title: label || '' });
      resultBox.innerHTML = svg;
    } catch (err) { console.error(err); }
    $('[data-output]', main).disabled = false;
    $('[data-edit]', main).disabled = true;
    $('[data-edit]', main).title = t('studio.editInPad');
    $('[data-copy-char]', main).hidden = true;
    exactBadge.hidden = true;
    metaBox.innerHTML = `<div class="cz-meta-line"><span>${t('studio.vectorResult')}</span><b>${label || ''}</b></div>`;
    readingsBox.innerHTML = '';
    renderSimilar(null);
    simNote.textContent = '';
  }

  function showCandidates(chars) {
    similarBox.innerHTML = '';
    if (!chars.length) { simNote.textContent = t('handwrite.notFound'); return; }
    const pool = [];
    const seen = new Set();
    for (const ch of chars) {
      if (!ch || seen.has(ch) || [...ch].length !== 1) continue;
      seen.add(ch);
      pool.push(ch);
    }
    const seed = pool.slice(0, 6);
    for (const ch of seed) {
      if (pool.length >= 60) break;
      try {
        for (const rec of similarChars(ch, { limit: 18 })) {
          if (pool.length >= 60) break;
          if (seen.has(rec.char)) continue;
          seen.add(rec.char);
          pool.push(rec.char);
        }
      } catch {}
    }
    simNote.textContent = t('similar.count', { n: pool.length });
    for (const ch of pool) {
      if (!ch || [...ch].length !== 1) continue;
      const rec = lookupChar(ch);
      const b = el('button', { class: 'similar-chip', type: 'button', title: rec ? `${ch} ${rec.cpText}` : ch }, [
        el('span', { class: 'g', text: ch }),
        el('span', { class: 'c', text: rec ? rec.cpText.replace(/^U\+/, '') : '—' })
      ]);
      b.addEventListener('click', () => {
        snapshot();
        state.root = makeLeaf(ch);
        state.selected = [];
        afterStructural();
        setMode('compose');
      });
      similarBox.append(b);
    }
  }

  /* ---------------------------------------------------------------- editor */
  function showEdited(v) {
    resultBox.classList.remove('is-editing');
    resultBox.hidden = false;
    editorHost.hidden = true;
    if (!v) { updateResult(); return; }
    resultBox.innerHTML = '';
    try {
      resultBox.innerHTML = modelToSvg({ kind: 'vector', paths: v.paths, bounds: v.bounds, source: { kind: 'vector' } }, { pt: 220, ratio: 1, fill: '#14110d' });
    } catch (err) { console.error(err); }
    $('[data-output]', main).disabled = false;
    $('[data-edit]', main).disabled = false;
    $('[data-copy-char]', main).hidden = true;
    exactBadge.hidden = true;
    metaBox.innerHTML = `<div class="cz-meta-line"><span>${t('studio.editedResult')}</span><b>${t('common.vector')}</b></div>`;
    readingsBox.innerHTML = '';
    similarBox.innerHTML = '';
    simNote.textContent = t('studio.editExportHint');
  }

  async function openEditor() {
    let model = null;
    if (state.root?.type === 'leaf' && state.root.ch) model = buildTextModel(state.root.ch, { fontId: state.fontId, bold: state.bold });
    else if (countFilled(state.root)) model = buildPartialModel(state.root, { fontId: state.fontId, bold: state.bold });
    if (!model || !model.runs.length) return;
    const previous = state.editState;
    resultBox.hidden = true;
    editorHost.hidden = false;
    editorHost.innerHTML = `<div class="cz-empty-result"><span class="spin-inline"></span>${t('studio.vectorizing')}</div>`;
    try {
      editor = await mountResultEditor({
        host: editorHost,
        model,
        fontId: state.fontId,
        bold: state.bold,
        initialState: previous,
        onExit: (vectorModel) => {
          state.editState = editor?.getStrokes?.() || null;
          state.edited = vectorModel;
          editor?.destroy?.();
          editor = null;
          editorHost.hidden = true;
          editorHost.innerHTML = '';
          resultBox.hidden = false;
          showEdited(vectorModel);
        },
        onExport: (vectorModel) => {
          openOutputPanel({ kind: 'vector', paths: vectorModel.paths, bounds: vectorModel.bounds, styleBaked: true }, t('studio.resultTitle'));
        }
      });
    } catch (err) {
      console.error(err);
      toast(t('error.generic'), 'error');
      editorHost.hidden = true;
      editorHost.innerHTML = '';
      resultBox.hidden = false;
      updateResult();
    }
  }

  /* ---------------------------------------------------------------- events */
  main.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
  $('[data-undo]', main).addEventListener('click', undo);
  $('[data-redo]', main).addEventListener('click', redo);
  $('[data-up]', main).addEventListener('click', () => {
    if (!state.selected.length) return;
    select(state.selected.slice(0, -1));
  });
  $('[data-clear]', main).addEventListener('click', async () => {
    if (!firstFilled(state.root) && state.root?.type !== 'op') return;
    if (await confirmDialog(t('common.clear') + '?', { okText: t('common.clear'), cancelText: t('common.cancel') })) {
      snapshot();
      state.root = makeLeaf('');
      state.selected = [];
      afterStructural();
    }
  });
  $('[data-insert]', main).addEventListener('click', () => insertChar(input.value));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); insertChar(input.value); }
  });
  input.addEventListener('input', () => {
    const chars = [...input.value];
    if (chars.length === 1) insertChar(chars[0]);
  });
  $('[data-decompose]', main).addEventListener('click', decompose);
  $('[data-lookup]', main).addEventListener('click', () => {
    if (state.exact) { location.hash = `#/char/${state.exact.cp.toString(16).toUpperCase()}`; return; }
    if (state.root?.type === 'leaf' && state.root.ch) { location.hash = `#/search?q=${encodeURIComponent(state.root.ch)}&mode=char`; return; }
    if (!nodeComplete(state.root)) { toast(t('studio.incomplete'), 'warn'); return; }
    location.hash = `#/search?q=${encodeURIComponent(serializeIds(state.root))}&mode=ids`;
  });
  $('[data-font-tabs]', main).addEventListener('click', (e) => {
    const b = e.target.closest('[data-font]');
    if (b) setFont(b.dataset.font);
  });
  $('[data-bold]', main).addEventListener('change', (e) => {
    state.bold = e.target.checked;
    state.edited = null;
    state.editState = null;
    renderGrid();
    updateResult();
    persist();
    strokeStudio?.setFont?.(state.fontId, state.bold);
    editor?.setFont?.(state.fontId, state.bold);
  });
  $('[data-output]', main).addEventListener('click', () => {
    if (editor?.exportNow) { editor.exportNow(); return; }
    const source = currentSource();
    if (!source) { toast(t('export.nothing'), 'warn'); return; }
    openOutputPanel(source, state.root?.type === 'leaf' ? state.root.ch : serializeIds(state.root), { initialFont: state.fontId });
  });
  $('[data-copy-char]', main).addEventListener('click', async () => {
    if (!state.exact) return;
    try { await navigator.clipboard.writeText(state.exact.char); toast(t('common.copied'), 'success'); } catch { toast(t('export.copyFailed'), 'error'); }
  });
  $('[data-edit]', main).addEventListener('click', openEditor);

  main.querySelector('[data-ptabs]').addEventListener('click', (e) => {
    const b = e.target.closest('[data-ptab]');
    if (!b) return;
    state.paletteTab = b.dataset.ptab;
    main.querySelectorAll('[data-ptab]').forEach((x) => x.classList.toggle('is-active', x === b));
    renderPalette();
  });
  $('[data-comp-search]', main).addEventListener('input', renderPalette);

  function onKey(e) {
    const tag = e.target?.tagName;
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable;
    if (e.ctrlKey && e.key.toLowerCase() === 'z') { if (typing) return; e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (e.key === 'Escape' && !typing) select([]);
  }
  document.addEventListener('keydown', onKey);

  try {
    const [componentData] = await Promise.all([loadComponents(), loadSearch(), loadMeta()]);
    state.componentData = componentData;
  } catch (err) {
    console.error(err);
  }
  renderShapes();
  renderPalette();
  renderGrid();
  syncPath();
  syncFontTabs();
  syncUndo();
  updateResult();
  setMode(state.mode);
  persist();

  return () => {
    destroyed = true;
    document.removeEventListener('keydown', onKey);
    gridRO.disconnect();
    strokeStudio?.destroy?.();
    editor?.destroy?.();
    persist();
  };
}
