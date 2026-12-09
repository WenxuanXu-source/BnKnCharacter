import { $, $$, el, esc, toast, svgIcon, copyText, cpHex, isSingleChar, storage, openModal, confirmDialog } from './util.js';
import { t, idcLabel } from './i18n.js';
import { IDC, IDC_BY_OP, parseIds, serializeIds, nodeComplete, countFilled, leafChars, findFirstEmpty, nodeAt, setNodeAt, makeLeaf, makeOp, emptyNode, loadComponents, loadRadicals, loadSearch, lookupChar, componentCandidates } from './data.js';
import { buildIdsModel, modelToSvg } from './glyph.js';
import { FONTS, preferredFont, rememberFontChoice, fontStackCss, ensureWebFont } from './fonts.js';
import { openOutputPanel } from './outputModal.js';

const SHORTCUTS = new Map([
  ['1', '⿰'], ['2', '⿱'], ['3', '⿲'], ['4', '⿳'], ['5', '⿴'], ['6', '⿵'], ['7', '⿶'],
  ['8', '⿷'], ['9', '⿸'], ['0', '⿹'], ['-', '⿺'], ['=', '⿻']
]);

export async function mount(main, params) {
  let saved = null;
  try { saved = JSON.parse(sessionStorage.getItem('bnkc-builder-state') || 'null'); } catch {}
  const seedIds = params.get('ids') || '';
  const seedChar = params.get('seed') || '';
  const signature = seedIds ? 'ids:' + seedIds : seedChar ? 'char:' + seedChar : '';
  let root;
  let selectedPath = null;
  if (saved && saved.signature === signature && saved.root) {
    root = saved.root;
    selectedPath = saved.selectedPath?.length ? saved.selectedPath : (findFirstEmpty(root) || firstLeafPath(root) || []);
  } else {
    root = emptyNode(IDC_BY_OP.get('⿰'));
    if (seedIds) {
      const node = parseIds(seedIds);
      if (node) root = node; else toast(t('error.ids'), 'error');
    } else if (seedChar) {
      if (seedIds) {}
      else if (isSingleChar(seedChar)) root = makeLeaf(seedChar);
      else {
        const node = parseIds(seedChar);
        if (node) root = node; else root = makeLeaf(seedChar);
      }
    }
    selectedPath = findFirstEmpty(root) || firstLeafPath(root) || [];
  }

  const history = [];
  const future = [];
  let activeTab = 'common';
  let fontId = saved?.fontId && FONTS.some((f) => f.id === saved.fontId) ? saved.fontId : preferredFont();
  let componentData = { common: [], rare: [], strokes: [] };
  let radicals = [];
  let destroyed = false;

  main.innerHTML = `
    <div class="view container">
      <div class="page-heading">
        <div class="eyebrow">${esc(t('nav.build'))} · IDS</div>
        <h1>${esc(t('builder.title'))}</h1>
        <p>${esc(t('builder.lede'))}</p>
      </div>
      <div class="page-body builder-grid">
        <aside class="panel">
          <div class="tabs" data-tabs>
            <button type="button" data-tab="common" class="is-active">${esc(t('builder.common'))}</button>
            <button type="button" data-tab="rare">${esc(t('builder.rare'))}</button>
            <button type="button" data-tab="strokes">${esc(t('builder.strokes'))}</button>
            <button type="button" data-tab="find">${esc(t('builder.find'))}</button>
          </div>
          <div class="panel-body">
            <div class="palette-section-title"><span>${esc(t('common.font'))}</span></div>
            <div class="font-tabs" data-bfont-tabs>
              ${FONTS.map((f) => `<button type="button" class="font-tab" data-bfont="${f.id}">${esc(t('font.' + f.id))}<small>${esc(f.en)}</small></button>`).join('')}
            </div>
            <hr class="divider" style="margin:10px 0" />
            <div data-palette-pane="common"><div class="palette-grid" data-palette-common></div></div>
            <div data-palette-pane="rare" hidden><div class="palette-grid" data-palette-rare></div></div>
            <div data-palette-pane="strokes" hidden><div class="palette-grid" data-palette-strokes></div></div>
            <div data-palette-pane="find" hidden>
              <input class="input" data-comp-search placeholder="${esc(t('builder.findPlaceholder'))}" aria-label="${esc(t('builder.find'))}" />
              <div class="hint" style="margin:6px 0">${esc(t('search.componentHint'))}</div>
              <div class="component-search-results" data-comp-results></div>
              <div class="palette-section-title"><span>${esc(t('builder.customChar'))}</span></div>
              <div class="input-group">
                <input class="input" data-custom-char maxlength="2" placeholder="字" />
                <button class="btn small" data-insert-custom>${esc(t('common.apply'))}</button>
              </div>
              <div class="hint" style="margin-top:5px">${esc(t('builder.customHint'))}</div>
            </div>
            <hr class="divider" style="margin:12px 0" />
            <div class="palette-section-title"><span>${esc(t('builder.operators'))}</span><span>ALT + KEY</span></div>
            <div class="op-grid" data-ops></div>
          </div>
        </aside>
        <section class="builder-canvas-wrap">
          <div class="builder-toolbar">
            <div class="row">
              <button class="btn small" data-undo title="Ctrl+Z">${svgIcon('undo')} ${esc(t('builder.undo'))}</button>
              <button class="btn small" data-redo title="Ctrl+Shift+Z">${svgIcon('redo')} ${esc(t('builder.redo'))}</button>
              <button class="btn small" data-delete>${svgIcon('trash')} ${esc(t('builder.deleteSlot'))}</button>
              <button class="btn small" data-clear>${esc(t('builder.clear'))}</button>
            </div>
            <div class="row">
              <span class="badge" data-selection-badge></span>
              <button class="btn small primary" data-output>${svgIcon('export')} ${esc(t('builder.toOutput'))}</button>
            </div>
          </div>
          <div class="tree-stage" data-stage></div>
          <div class="builder-hints">
            <div>${esc(t('builder.instructions'))}</div>
            <div>${esc(t('builder.previewNote'))}</div>
          </div>
        </section>
        <aside class="panel">
          <div class="panel-head"><h3>${esc(t('builder.preview'))}</h3><button class="btn tiny" data-copy-ids>${esc(t('builder.copyIds'))}</button></div>
          <div class="panel-body stack-sm">
            <div class="structural-preview" data-struct-preview></div>
            <div class="ids-text" data-ids-text></div>
            <div data-validation></div>
            <div class="hint">${esc(t('builder.previewNote'))}</div>
            <button class="btn" data-output2>${svgIcon('export')} ${esc(t('export.title'))}</button>
            <button class="btn" data-draw-base>${svgIcon('draw')} ${esc(t('nav.draw'))}</button>
            <button class="btn" data-compare>${svgIcon('compare')} ${esc(t('char.addCompare'))}</button>
          </div>
        </aside>
      </div>
    </div>
  `;

  const stage = $('[data-stage]', main);
  const idsText = $('[data-ids-text]', main);
  const validation = $('[data-validation]', main);
  const previewBox = $('[data-struct-preview]', main);
  const selBadge = $('[data-selection-badge]', main);

  function persist() {
    try {
      sessionStorage.setItem('bnkc-builder-state', JSON.stringify({ root, selectedPath, signature, fontId }));
    } catch {}
  }

  function snapshot() {
    history.push({ root: structuredClone(root), selectedPath: [...(selectedPath || [])] });
    if (history.length > 80) history.shift();
    future.length = 0;
    updateButtons();
  }

  function updateButtons() {
    const undo = $('[data-undo]', main);
    const redo = $('[data-redo]', main);
    if (undo) undo.disabled = !history.length;
    if (redo) redo.disabled = !future.length;
  }

  function currentNode() { return selectedPath ? nodeAt(root, selectedPath) : null; }

  function selectPath(path) {
    selectedPath = path;
    renderTree();
    persist();
  }

  function afterChange(nextRoot, nextSelection) {
    root = nextRoot;
    selectedPath = nextSelection ?? findFirstEmpty(root) ?? selectedPath;
    renderTree();
    persist();
  }

  function insertComponent(ch) {
    if (!ch) return;
    snapshot();
    const path = selectedPath && selectedPath.length ? selectedPath : (findFirstEmpty(root) || []);
    if (!path.length) {
      afterChange(makeLeaf(ch), []);
      return;
    }
    const current = nodeAt(root, path);
    const next = setNodeAt(root, path, makeLeaf(ch));
    const empty = findFirstEmpty(next);
    afterChange(next, empty || path);
  }

  function applyOperator(op) {
    const info = IDC_BY_OP.get(op);
    if (!info) return;
    snapshot();
    const path = selectedPath || [];
    const current = path.length ? nodeAt(root, path) : root;
    const children = Array.from({ length: info.arity }, () => null);
    if (current) children[0] = current;
    const node = makeOp(op, children);
    const emptyChild = current ? children.findIndex((c, i) => i > 0 && !c) : 0;
    const nextChild = emptyChild >= 0 ? emptyChild : 0;
    if (!path.length) {
      afterChange(node, [nextChild]);
    } else {
      const next = setNodeAt(root, path, node);
      afterChange(next, [...path, nextChild]);
    }
  }

  function deleteSelected() {
    const path = selectedPath || [];
    snapshot();
    if (!path.length) {
      afterChange(emptyNode(IDC_BY_OP.get('⿰')), [0]);
      return;
    }
    const next = setNodeAt(root, path, null);
    const parentPath = path.slice(0, -1);
    afterChange(next, parentPath.length ? parentPath : []);
  }

  function clearAll() {
    snapshot();
    afterChange(emptyNode(IDC_BY_OP.get('⿰')), [0]);
    toast(t('builder.clear'));
  }

  function undo() {
    const prev = history.pop();
    if (!prev) return;
    future.push({ root: structuredClone(root), selectedPath: [...(selectedPath || [])] });
    root = prev.root;
    selectedPath = prev.selectedPath;
    renderTree();
    persist();
    updateButtons();
  }
  function redo() {
    const next = future.pop();
    if (!next) return;
    history.push({ root: structuredClone(root), selectedPath: [...(selectedPath || [])] });
    root = next.root;
    selectedPath = next.selectedPath;
    renderTree();
    persist();
    updateButtons();
  }

  function serializeWithBlanks(node) {
    if (!node) return '▢';
    if (node.type === 'leaf') return node.ch || '▢';
    return node.op + node.children.map(serializeWithBlanks).join('');
  }

  function renderTree() {
    stage.innerHTML = '';
    const rootEl = renderNode(root, [], true);
    stage.append(rootEl);
    const complete = nodeComplete(root);
    const ids = complete ? serializeIds(root) : serializeWithBlanks(root);
    idsText.textContent = ids;
    const count = countFilled(root);
    validation.innerHTML = complete
      ? `<span class="badge ok">${esc(t('builder.idsComplete'))}</span>`
      : `<span class="badge warn">${esc(t('builder.idsInvalid'))} · ${count} / ${countLeaves(root)}</span>`;
    $('[data-output]', main).disabled = !complete;
    $('[data-output2]', main).disabled = !complete;
    $('[data-copy-ids]', main).disabled = !complete;
    selBadge.textContent = selectedPath ? `${t('builder.selected')} · ${selectedPath.join('.') || t('builder.root')}` : t('builder.emptySlot');
    if (complete) {
      try {
        const model = buildIdsModel(ids, { fontId, bold: false });
        previewBox.innerHTML = modelToSvg(model, { pt: 200, ratio: 0.94, title: ids });
      } catch (err) {
        previewBox.innerHTML = `<span class="hint">${esc(t('error.ids'))}</span>`;
      }
    } else {
      previewBox.innerHTML = `<span class="hint" style="text-align:center;padding:12px">${esc(t('builder.idsInvalid'))}</span>`;
    }
  }

  function countLeaves(node) {
    if (!node) return 2;
    if (node.type === 'leaf') return 1;
    return node.children.reduce((n, c) => n + (c ? countLeaves(c) : 1), 0);
  }

  function renderNode(node, path, isRoot = false) {
    if (!node) {
      const d = el('div', { class: 'ids-slot', role: 'button', tabindex: '0', 'aria-label': t('builder.emptySlot') });
      d.append(el('span', { class: 'slot-hint', text: '+' }));
      if (selectedPath && samePath(selectedPath, path)) d.classList.add('is-selected');
      d.addEventListener('click', (e) => { e.stopPropagation(); selectPath(path); });
      d.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectPath(path); } });
      return d;
    }
    if (node.type === 'leaf') {
      const d = el('div', { class: 'ids-slot is-filled', role: 'button', tabindex: '0' });
      d.append(el('span', { class: 'slot-glyph', text: node.ch, style: `font-family:${fontStackCss(fontId)};font-size:${Math.max(10, Math.round(46 / Math.pow(1.75, path.length)))}px` }));
      if (selectedPath && samePath(selectedPath, path)) d.classList.add('is-selected');
      d.addEventListener('click', (e) => { e.stopPropagation(); selectPath(path); });
      d.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectPath(path); } });
      return d;
    }
    const info = IDC_BY_OP.get(node.op);
    if (!info) return el('div', { class: 'ids-slot' }, '?');
    const wrap = el('div', { class: 'ids-slot is-op', role: 'group' });
    if (selectedPath && samePath(selectedPath, path)) wrap.classList.add('is-selected');
    const tree = el('div', { class: 'ids-tree' });
    if (info.layout === 'lr' || info.layout === 'lr3') tree.style.gridTemplateColumns = `repeat(${info.arity}, minmax(0, 1fr))`;
    else if (info.layout === 'tb' || info.layout === 'tb3') tree.style.gridTemplateRows = `repeat(${info.arity}, minmax(0, 1fr))`;
    else {
      tree.classList.add('layout-surround');
      if (info.layout === 'overlay') { tree.classList.remove('layout-surround'); tree.classList.add('layout-overlay'); }
      if (info.layout === 'mirror' || info.layout === 'rotate') { tree.classList.remove('layout-surround'); tree.classList.add('layout-unary'); }
    }
    node.children.forEach((child, i) => tree.append(renderNode(child, [...path, i])));
    const handle = el('button', { class: 'op-handle', type: 'button', title: idcLabel(node.op), text: node.op });
    handle.addEventListener('click', (e) => { e.stopPropagation(); selectPath(path); });
    tree.append(handle);
    wrap.append(tree);
    wrap.addEventListener('click', (e) => { if (e.target === wrap) { e.stopPropagation(); selectPath(path); } });
    return wrap;
  }

  function samePath(a, b) { return a.length === b.length && a.every((v, i) => v === b[i]); }

  function firstLeafPath(node, path = []) {
    if (!node) return null;
    if (node.type === 'leaf') return node.ch ? path : null;
    for (let i = 0; i < node.children.length; i++) {
      const found = firstLeafPath(node.children[i], [...path, i]);
      if (found) return found;
    }
    return null;
  }

  let refreshComponentSearch = null;
  function renderPalette() {
    const common = $('[data-palette-common]', main);
    const rare = $('[data-palette-rare]', main);
    const strokes = $('[data-palette-strokes]', main);
    const makeBtn = (ch, cls = '') => {
      const b = el('button', { class: 'palette-btn ' + cls, type: 'button', title: `${ch} ${cpHex(ch.codePointAt(0))}`, text: ch, style: `font-family:${fontStackCss(fontId)}` });
      b.addEventListener('click', () => insertComponent(ch));
      return b;
    };
    common.innerHTML = '';
    rare.innerHTML = '';
    strokes.innerHTML = '';
    componentData.common.forEach((c) => common.append(makeBtn(c)));
    componentData.rare.forEach((c) => rare.append(makeBtn(c)));
    componentData.strokes.forEach((s) => {
      const b = makeBtn(s.c, 'is-stroke');
      b.title = `${s.name} ${cpHex(s.cp)}`;
      strokes.append(b);
    });
  }

  function renderOps() {
    const box = $('[data-ops]', main);
    box.innerHTML = '';
    for (const info of IDC) {
      const key = [...SHORTCUTS.entries()].find(([, v]) => v === info.op)?.[0] || '';
      const b = el('button', { class: 'op-btn', type: 'button', title: `${info.op} · ${idcLabel(info.op)}${key ? ' (Alt+' + key + ')' : ''}` }, [
        el('span', { text: info.op }),
        el('small', { text: key ? 'A' + key : 'A' })
      ]);
      b.addEventListener('click', () => applyOperator(info.op));
      box.append(b);
    }
  }

  function renderComponentSearch() {
    const input = $('[data-comp-search]', main);
    const out = $('[data-comp-results]', main);
    const render = () => {
      const q = input.value.trim();
      out.innerHTML = '';
      if (!q) {
        out.innerHTML = `<span class="hint">${esc(t('builder.findPlaceholder'))}</span>`;
        return;
      }
      const hits = componentCandidates(q, 160);
      if (!hits.length) {
        out.innerHTML = `<span class="hint">${esc(t('search.noResults'))}</span>`;
        return;
      }
      for (const h of hits) {
        const b = el('button', { class: 'component-hit', type: 'button', title: `${h.ch} ${cpHex(h.ch.codePointAt(0))} ${h.meta || ''}` }, [
          el('span', { text: h.ch, style: `font-family:${fontStackCss(fontId)}` }),
          el('small', { text: h.meta || cpHex(h.ch.codePointAt(0)) })
        ]);
        b.addEventListener('click', () => insertComponent(h.ch));
        out.append(b);
      }
    };
    input.addEventListener('input', render);
    refreshComponentSearch = render;
    render();
    return input;
  }

  const searchInput = renderComponentSearch();
  $$('[data-tab]', main).forEach((btn) => btn.addEventListener('click', () => {
    activeTab = btn.dataset.tab;
    $$('[data-tab]', main).forEach((b) => b.classList.toggle('is-active', b === btn));
    $$('[data-palette-pane]', main).forEach((p) => { p.hidden = p.dataset.palettePane !== activeTab; });
    if (activeTab === 'find') setTimeout(() => searchInput.focus(), 20);
  }));

  $('[data-insert-custom]', main).addEventListener('click', () => {
    const input = $('[data-custom-char]', main);
    const chars = [...input.value.trim()];
    if (chars.length) insertComponent(chars[0]);
    input.value = '';
  });
  $('[data-custom-char]', main).addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); $('[data-insert-custom]', main).click(); }
  });

  $('[data-undo]', main).addEventListener('click', undo);
  $('[data-redo]', main).addEventListener('click', redo);
  $('[data-delete]', main).addEventListener('click', deleteSelected);
  $('[data-clear]', main).addEventListener('click', async () => {
    if (await confirmDialog(t('builder.clear') + '?', { okText: t('common.clear'), cancelText: t('common.cancel') })) clearAll();
  });
  $('[data-copy-ids]', main).addEventListener('click', async () => {
    const ok = await copyText(serializeIds(root));
    toast(ok ? t('common.copied') : t('export.copyFailed'), ok ? 'success' : 'error');
  });
  const openOutput = () => {
    if (!nodeComplete(root)) return;
    const ids = serializeIds(root);
    openOutputPanel({ kind: 'ids', ids }, ids);
  };
  $('[data-output]', main).addEventListener('click', openOutput);
  $('[data-output2]', main).addEventListener('click', openOutput);
  $('[data-draw-base]', main).addEventListener('click', () => {
    if (!nodeComplete(root)) return;
    location.hash = `#/draw?baseIds=${encodeURIComponent(serializeIds(root))}`;
  });
  $('[data-compare]', main).addEventListener('click', () => {
    if (!nodeComplete(root)) return;
    const ids = serializeIds(root);
    const list = JSON.parse(storage.get('bnkc-compare', '[]') || '[]');
    list.push({ source: { kind: 'ids', ids }, label: ids, fontId });
    storage.set('bnkc-compare', JSON.stringify(list.slice(-8)));
    location.hash = '#/compare';
  });

  function syncFontUi() {
    $$('[data-bfont]', main).forEach((b) => b.classList.toggle('is-active', b.dataset.bfont === fontId));
    const custom = $('[data-custom-char]', main);
    if (custom) custom.style.fontFamily = fontStackCss(fontId);
  }

  $$('[data-bfont]', main).forEach((b) => b.addEventListener('click', () => {
    if (fontId === b.dataset.bfont) return;
    fontId = b.dataset.bfont;
    rememberFontChoice(fontId);
    syncFontUi();
    renderPalette();
    refreshComponentSearch?.();
    renderTree();
    persist();
    ensureWebFont(fontId).then((ok) => {
      if (!ok || destroyed) return;
      renderPalette();
      refreshComponentSearch?.();
      renderTree();
    }).catch(() => {});
  }));

  function onKeydown(e) {
    const tag = e.target?.tagName;
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable;
    if (e.ctrlKey && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      $$('[data-tab]', main).find((b) => b.dataset.tab === 'find')?.click();
      return;
    }
    if (e.ctrlKey && e.key.toLowerCase() === 'z') {
      if (typing) return;
      e.preventDefault();
      if (e.shiftKey) redo(); else undo();
      return;
    }
    if (e.altKey && SHORTCUTS.has(e.key)) {
      e.preventDefault();
      applyOperator(SHORTCUTS.get(e.key));
      return;
    }
    if (e.key === 'Escape' && !typing) { selectedPath = []; renderTree(); }
  }
  document.addEventListener('keydown', onKeydown);

  try {
    [componentData, radicals] = await Promise.all([loadComponents(), loadRadicals(), loadSearch()]);
  } catch (err) {
    console.error(err);
    toast(t('error.data'), 'error');
  }
  renderPalette();
  renderOps();
  renderTree();
  updateButtons();
  syncFontUi();
  persist();
  ensureWebFont(fontId).then((ok) => {
    if (!ok || destroyed) return;
    renderPalette();
    refreshComponentSearch?.();
    renderTree();
  }).catch(() => {});

  return () => {
    destroyed = true;
    document.removeEventListener('keydown', onKeydown);
    persist();
  };
}
