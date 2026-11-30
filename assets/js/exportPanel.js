import { el, $, $$, toast, copyText, downloadBlob, downloadText, sanitizeFilename, svgIcon, pct, round } from './util.js';
import { t, fontLabel } from './i18n.js';
import { FONTS, FONT_BY_ID, ensureLocalFonts, checkCoverage, isExactEnabled, preferredFont, rememberFontChoice, getFontState } from './fonts.js';
import { TRADITIONAL_SIZES, ptToPx, nearestTraditional, buildTextModel, buildIdsModel, buildVectorModel, renderPng, modelToSvg, measureModel, fitTransform, physicalMm } from './glyph.js';
import { addGlyph } from './libraryStore.js';

function defaultState() {
  return {
    fontId: preferredFont(),
    bold: false,
    pt: 12,
    sizeId: 'xiaosi',
    ratio: 100,
    scaleX: 100,
    scaleY: 100,
    offsetX: 0,
    offsetY: 0,
    marginX: 0,
    marginY: 0,
    res: '1',
    customPx: 256,
    transparent: true,
    ink: '#000000'
  };
}

export function createExportPanel(container, opts = {}) {
  const state = defaultState();
  if (opts.initialFont && FONT_BY_ID.has(opts.initialFont)) state.fontId = opts.initialFont;
  let source = opts.source || null;
  let label = opts.label || '';
  let generation = 0;
  let coverage = { state: 'idle', results: [], exact: false };
  const statusByFont = new Map();
  let lastPreviewSvg = '';
  let destroyed = false;

  container.classList.add('export-panel');
  container.innerHTML = `
    <div class="export-preview"><div class="preview-inner" data-preview><span class="hint">${t('export.preview')}</span></div></div>
    <div class="export-body" data-body></div>
  `;
  const preview = $('[data-preview]', container);
  const body = $('[data-body]', container);

  function isTextual() { return source?.kind === 'text' || source?.kind === 'ids'; }
  function leaves() {
    if (!isTextual()) return [];
    if (source.kind === 'text') return [...source.text];
    const model = buildIdsModel(source.ids, { fontId: state.fontId, bold: state.bold });
    return model.leaves;
  }
  function currentModel() {
    if (!source) return null;
    if (source.kind === 'text') return buildTextModel(source.text, { fontId: state.fontId, bold: state.bold });
    if (source.kind === 'ids') return buildIdsModel(source.ids, { fontId: state.fontId, bold: state.bold });
    if (source.kind === 'vector') return buildVectorModel(source.paths, source.bounds, { source: { kind: 'vector', label }, fill: state.ink });
    return null;
  }
  function renderOptions() {
    const side = ptToPx(state.pt);
    let res;
    if (state.res === 'custom') res = Math.max(0.1, state.customPx / side);
    else res = Number(state.res);
    return {
      pt: state.pt, res,
      ratio: state.ratio / 100,
      scaleX: state.scaleX / 100,
      scaleY: state.scaleY / 100,
      offsetX: state.offsetX / 100,
      offsetY: state.offsetY / 100,
      marginX: state.marginX,
      marginY: state.marginY,
      transparent: state.transparent,
      background: '#ffffff',
      fill: state.ink
    };
  }
  function outputPx() {
    const side = ptToPx(state.pt);
    if (state.res === 'custom') return Math.max(1, Math.round(state.customPx));
    return Math.max(1, Math.round(side * Number(state.res)));
  }
  function outputRes() {
    const side = ptToPx(state.pt);
    return outputPx() / side;
  }

  function buildUi() {
    body.innerHTML = `
      ${isTextual() ? `
      <div class="export-section">
        <h4>${t('export.font')}</h4>
        <div class="font-tabs" data-font-tabs>
          ${FONTS.map((f) => `<button type="button" class="font-tab" data-font="${f.id}">${t('font.' + f.id)}<small>${f.en}</small></button>`).join('')}
        </div>
        <label class="check"><input type="checkbox" data-bold ${state.bold ? 'checked' : ''}> ${t('export.bold')}</label>
      </div>` : `
      <div class="export-section">
        <h4>${t('export.format')}</h4>
        <div class="hint">${source?.kind === 'vector' ? t('draw.vectorNote') : ''}</div>
      </div>`}
      <div class="export-section">
        <h4>${t('export.size')}</h4>
        <div class="size-row">
          <select class="select" data-size>
            ${TRADITIONAL_SIZES.map((s) => `<option value="${s.id}" ${state.sizeId === s.id ? 'selected' : ''}>${t('sizes.' + s.id)} — ${s.pt} pt</option>`).join('')}
            <option value="custom" ${state.sizeId === 'custom' ? 'selected' : ''}>${t('export.customSize')}</option>
          </select>
          <div class="input-group"><input class="input" type="number" min="4" max="400" step="0.5" value="${state.pt}" data-pt><span class="badge">pt</span></div>
        </div>
        <div class="hint" data-face-hint></div>
        <div class="size-check" data-size-check></div>
      </div>
      <div class="export-section">
        <h4>${t('export.glyphRatio')}</h4>
        <div class="range-row"><input type="range" min="50" max="110" step="1" value="${state.ratio}" data-ratio><span class="mono" data-ratio-out>${state.ratio}%</span></div>
        <div class="grid-2">
          <div class="field"><label>${t('export.offsetX')}</label><input class="input" type="number" min="-40" max="40" value="${state.offsetX}" data-offx></div>
          <div class="field"><label>${t('export.offsetY')}</label><input class="input" type="number" min="-40" max="40" value="${state.offsetY}" data-offy></div>
          <div class="field"><label>${t('export.scaleX')}</label><input class="input" type="number" min="60" max="140" value="${state.scaleX}" data-scalex></div>
          <div class="field"><label>${t('export.scaleY')}</label><input class="input" type="number" min="60" max="140" value="${state.scaleY}" data-scaley></div>
          <div class="field"><label>${t('export.marginX')} %</label><input class="input" type="number" min="0" max="20" value="${state.marginX}" data-marginx></div>
          <div class="field"><label>${t('export.marginY')} %</label><input class="input" type="number" min="0" max="20" value="${state.marginY}" data-marginy></div>
          <div class="field"><label>${t('common.color')}</label><input class="input" type="color" value="${state.ink}" data-ink style="padding:2px;min-height:34px"></div>
        </div>
      </div>
      <div class="export-section">
        <h4>${t('export.resolution')}</h4>
        <div class="size-row">
          <select class="select" data-res>
            <option value="1" ${state.res === '1' ? 'selected' : ''}>96 PPI (×1)</option>
            <option value="2" ${state.res === '2' ? 'selected' : ''}>192 PPI (×2)</option>
            <option value="4" ${state.res === '4' ? 'selected' : ''}>384 PPI (×4)</option>
            <option value="8" ${state.res === '8' ? 'selected' : ''}>768 PPI (×8)</option>
            <option value="custom" ${state.res === 'custom' ? 'selected' : ''}>${t('export.customPx')}</option>
          </select>
          <input class="input" type="number" min="16" max="8192" step="1" value="${state.customPx}" data-custompx ${state.res === 'custom' ? '' : 'disabled'}>
        </div>
        <label class="check"><input type="checkbox" data-transparent ${state.transparent ? 'checked' : ''}> ${t('export.background')}</label>
        <div class="export-info" data-info></div>
        <div class="output-stats" data-stats></div>
      </div>
      <div class="export-section">
        <div data-warning></div>
        <div class="export-actions">
          <button type="button" class="btn primary" data-dl-png>${svgIcon('download')} PNG</button>
          <button type="button" class="btn" data-dl-svg>${svgIcon('download')} SVG</button>
          <button type="button" class="btn" data-copy-png>${svgIcon('copy')} ${t('export.copyPng')}</button>
          <button type="button" class="btn" data-copy-svg>${svgIcon('copy')} ${t('export.copySvg')}</button>
          ${source?.kind === 'text' ? `<button type="button" class="btn" data-copy-char>${svgIcon('copy')} ${t('export.copyChar')}</button>` : ''}
          ${source?.kind === 'ids' ? `<button type="button" class="btn" data-copy-ids>${svgIcon('copy')} ${t('export.copyIds')}</button>` : ''}
          <button type="button" class="btn" data-save-glyph>${svgIcon('save')} ${t('export.saveGlyph')}</button>
        </div>
      </div>
    `;
    syncFontTabs();
    bind();
    scheduleUpdate();
    if (isTextual()) runCoverage();
  }

  function syncFontTabs() {
    $$('[data-font]', body).forEach((btn) => {
      const id = btn.dataset.font;
      btn.classList.toggle('is-active', id === state.fontId);
      const st = statusByFont.get(id);
      btn.classList.toggle('is-missing', st === 'missing' || st === 'absent');
    });
  }

  let updateTimer = 0;
  function scheduleUpdate() {
    if (destroyed) return;
    clearTimeout(updateTimer);
    updateTimer = setTimeout(() => updatePreview(), 24);
  }

  async function runCoverage() {
    const gen = ++generation;
    const chars = leaves();
    coverage = { state: 'pending', results: [], exact: isExactEnabled() };
    renderWarning();
    statusByFont.clear();
    for (const f of FONTS) statusByFont.set(f.id, 'checking');
    syncFontTabs();
    const results = await Promise.all(chars.map((ch) => checkCoverage(state.fontId, ch)));
    if (gen !== generation || destroyed) return;
    coverage = { state: 'done', results, exact: results.every((r) => r.exact), chars };
    const bad = results.find((r) => r.state !== 'covered');
    statusByFont.set(state.fontId, bad ? bad.state : 'covered');
    syncFontTabs();
    renderWarning();
    updatePreview();
    // background status for the other font tabs (helps the researcher choose)
    for (const f of FONTS) {
      if (f.id === state.fontId) continue;
      checkCoverageForFont(f.id, chars).then((st) => {
        if (gen !== generation) return;
        statusByFont.set(f.id, st);
        syncFontTabs();
      });
    }
  }

  async function checkCoverageForFont(fontId, chars) {
    if (!getFontState(fontId)?.installed) return 'absent';
    const res = await Promise.all(chars.map((ch) => checkCoverage(fontId, ch)));
    const bad = res.find((r) => r.state !== 'covered');
    return bad ? bad.state : 'covered';
  }

  function coverageBlocked() {
    if (!isTextual()) return false;
    if (coverage.state !== 'done') return true;
    return coverage.results.some((r) => r.state !== 'covered');
  }

  function renderWarning() {
    const box = $('[data-warning]', body);
    if (!box) return;
    box.innerHTML = '';
    if (!isTextual()) {
      if (source?.kind === 'vector') {
        box.append(el('div', { class: 'hint', text: t('draw.vectorNote') }));
      }
      return;
    }
    const st = getFontState(state.fontId);
    if (!st?.installed) {
      box.append(el('div', { class: 'export-warning error', text: t('export.fontAbsent') }));
      return;
    }
    if (coverage.state === 'pending') {
      box.append(el('div', { class: 'hint', text: t('char.coveragePending') }));
      return;
    }
    if (coverage.state === 'done') {
      const bad = coverage.results.find((r) => r.state !== 'covered');
      if (bad) {
        box.append(el('div', { class: 'export-warning error', text: bad.state === 'absent' ? t('export.fontAbsent') : t('export.fontMissing') }));
      }
      if (!coverage.exact) {
        const usedReference = coverage.results.some((r) => r.source === 'reference');
        box.append(el('div', { class: 'hint', style: 'margin-top:6px', text: t(usedReference ? 'export.coverageReference' : 'export.coverageEstimated') }));
      }
      box.append(el('div', { class: 'hint', style: 'margin-top:6px', text: t('export.svgFontWarning') }));
    }
  }

  function updateInfoAndStats(model) {
    const info = $('[data-info]', body);
    const stats = $('[data-stats]', body);
    const faceHint = $('[data-face-hint]', body);
    if (!info) return;
    const side = ptToPx(state.pt);
    const px = outputPx();
    const mm = physicalMm(px, outputRes() / 1) ;
    const dpi = round(outputPx() / (state.pt / 72), 1);
    info.innerHTML = `
      <div>${t('export.face')}<b>${round(side, 1)} px · ${state.pt} pt</b></div>
      <div>${t('export.pixels')}<b>${px} × ${px} px</b></div>
      <div>${t('export.expected')}<b>${round(state.pt / 72 * 25.4, 2)} mm</b></div>
      <div>${t('export.dpi')}<b>${dpi} PPI</b></div>
    `;
    if (faceHint) faceHint.textContent = `${t('export.autoPx')} · 1 pt = 96/72 px · ${state.pt} pt ≈ ${round(side, 1)} px`;
    let inkText = '';
    try {
      if (model) {
        const m = measureModel(model, side);
        const fit = fitTransform(m.ink, side, renderOptions());
        inkText = `${t('export.inkLabel')} ${round(m.ink.w * fit.sx, 1)} × ${round(m.ink.h * fit.sy, 1)} px`;
      }
    } catch {}
    stats.textContent = `${state.transparent ? t('export.alpha') : t('export.whiteBg')} · 96 PPI ref · ${state.pt} pt = ${round(state.pt / 72 * 25.4, 2)} mm ${inkText ? '· ' + inkText : ''}`;
    updateSizeCheck(model);
  }

  function updateSizeCheck(model) {
    const box = $('[data-size-check]', body);
    if (!box) return;
    if (!model) { box.innerHTML = ''; return; }
    const px = ptToPx(state.pt);
    let svg = '';
    try {
      svg = modelToSvg(model, { ...renderOptions(), pt: state.pt, title: label || 'glyph' });
    } catch {}
    box.innerHTML = `
      <div class="size-check-label">${t('export.sizeCheck')}</div>
      <div class="size-check-row">
        <div class="size-check-glyph" style="width:${round(px, 1)}px;height:${round(px, 1)}px">${svg}</div>
        <div class="size-check-text"><span style="font-size:10.5pt">五號：漢字字身</span><br><span style="font-size:${round(state.pt, 2)}pt">${escText(state.pt)}pt：漢字字身</span></div>
      </div>
      <div class="hint">${t('export.sizeCheckHint')}</div>`;
  }

  function escText(v) { return String(v ?? ''); }

  function updatePreview() {
    if (destroyed) return;
    const blocked = coverageBlocked();
    const dlButtons = $$('[data-dl-png],[data-copy-png],[data-save-glyph]', body);
    $$('[data-dl-png],[data-dl-svg],[data-copy-png],[data-copy-svg],[data-save-glyph]', body).forEach((b) => { b.disabled = blocked || !source; });
    if (blocked || !source) {
      preview.innerHTML = `<span class="hint" style="padding:16px;text-align:center">${coverage.state === 'pending' ? t('char.coveragePending') : t('export.fontMissing')}</span>`;
      updateInfoAndStats(null);
      lastPreviewSvg = '';
      return;
    }
    try {
      const model = currentModel();
      if (!model) return;
      const svg = modelToSvg(model, { ...renderOptions(), pt: 120, title: label || t('export.preview') });
      preview.innerHTML = svg;
      lastPreviewSvg = svg;
      updateInfoAndStats(model);
    } catch (err) {
      console.error(err);
      preview.innerHTML = `<span class="error-text" style="padding:16px;text-align:center">${t('error.export')}</span>`;
      toast(t('error.export'), 'error');
    }
  }

  function bind() {
    $$('[data-font]', body).forEach((btn) => btn.addEventListener('click', () => {
      state.fontId = btn.dataset.font;
      rememberFontChoice(state.fontId);
      syncFontTabs();
      runCoverage();
    }));
    $('[data-bold]', body)?.addEventListener('change', (e) => { state.bold = e.target.checked; runCoverage(); });
    $('[data-size]', body)?.addEventListener('change', (e) => {
      const v = e.target.value;
      if (v === 'custom') { state.sizeId = 'custom'; return; }
      const s = TRADITIONAL_SIZES.find((x) => x.id === v);
      if (s) { state.sizeId = s.id; state.pt = s.pt; $('[data-pt]', body).value = s.pt; scheduleUpdate(); }
    });
    $('[data-pt]', body)?.addEventListener('input', (e) => {
      const v = Number(e.target.value);
      if (!Number.isFinite(v) || v <= 0) return;
      state.pt = v;
      const near = nearestTraditional(v);
      state.sizeId = Math.abs(near.pt - v) < 0.01 ? near.id : 'custom';
      const sel = $('[data-size]', body);
      if (sel) sel.value = state.sizeId;
      scheduleUpdate();
    });
    const bindRange = (sel, key, out) => {
      const input = $(sel, body);
      input?.addEventListener('input', (e) => {
        state[key] = Number(e.target.value);
        const outEl = out ? $(out, body) : null;
        if (outEl) outEl.textContent = `${state[key]}%`;
        scheduleUpdate();
      });
    };
    bindRange('[data-ratio]', 'ratio', '[data-ratio-out]');
    [['[data-offx]', 'offsetX'], ['[data-offy]', 'offsetY'], ['[data-scalex]', 'scaleX'], ['[data-scaley]', 'scaleY'], ['[data-marginx]', 'marginX'], ['[data-marginy]', 'marginY']].forEach(([sel, key]) => {
      $(sel, body)?.addEventListener('input', (e) => { state[key] = Number(e.target.value); scheduleUpdate(); });
    });
    $('[data-res]', body)?.addEventListener('change', (e) => {
      state.res = e.target.value;
      const cp = $('[data-custompx]', body);
      if (cp) cp.disabled = state.res !== 'custom';
      scheduleUpdate();
    });
    $('[data-custompx]', body)?.addEventListener('input', (e) => { state.customPx = Number(e.target.value) || 256; scheduleUpdate(); });
    $('[data-transparent]', body)?.addEventListener('change', (e) => { state.transparent = e.target.checked; scheduleUpdate(); });
    $('[data-ink]', body)?.addEventListener('input', (e) => { state.ink = e.target.value; scheduleUpdate(); });

    $('[data-dl-png]', body)?.addEventListener('click', () => downloadPng());
    $('[data-dl-svg]', body)?.addEventListener('click', () => downloadSvg());
    $('[data-copy-png]', body)?.addEventListener('click', () => copyPng());
    $('[data-copy-svg]', body)?.addEventListener('click', () => copySvg());
    $('[data-copy-char]', body)?.addEventListener('click', async () => {
      if (source?.kind !== 'text') return;
      (await copyText(source.text)) ? toast(t('export.downloaded'), 'success') : toast(t('export.copyFailed'), 'error');
    });
    $('[data-copy-ids]', body)?.addEventListener('click', async () => {
      if (source?.kind !== 'ids') return;
      (await copyText(source.ids)) ? toast(t('export.downloaded'), 'success') : toast(t('export.copyFailed'), 'error');
    });
    $('[data-save-glyph]', body)?.addEventListener('click', () => saveGlyph());
  }

  function filename(ext) {
    const base = sanitizeFilename(label || (source?.kind === 'text' ? source.text : source?.kind === 'ids' ? 'ids-glyph' : 'drawn-glyph'));
    return `${base}_${state.pt}pt_${outputPx()}px.${ext}`;
  }

  async function downloadPng() {
    try {
      const model = currentModel();
      const { blob } = await renderPng(model, renderOptions());
      downloadBlob(blob, filename('png'));
      toast(t('export.downloaded'), 'success');
    } catch (err) {
      console.error(err);
      toast(t('error.png'), 'error');
    }
  }

  function downloadSvg() {
    try {
      const model = currentModel();
      const svg = modelToSvg(model, { ...renderOptions(), title: label });
      downloadText(svg, filename('svg'), 'image/svg+xml;charset=utf-8');
      toast(t('export.downloaded'), 'success');
    } catch (err) {
      console.error(err);
      toast(t('error.svg'), 'error');
    }
  }

  async function copyPng() {
    try {
      const model = currentModel();
      const { blob } = await renderPng(model, renderOptions());
      if (navigator.clipboard?.write && window.ClipboardItem) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        toast(t('export.copyPng'), 'success');
        return;
      }
      downloadBlob(blob, filename('png'));
      toast(t('export.copyFailed'), 'warn');
    } catch (err) {
      console.error(err);
      toast(t('export.copyFailed'), 'error');
    }
  }

  async function copySvg() {
    try {
      const model = currentModel();
      const svg = modelToSvg(model, { ...renderOptions(), title: label });
      const ok = await copyText(svg);
      toast(ok ? t('export.copySvg') : t('export.copyFailed'), ok ? 'success' : 'error');
    } catch (err) {
      console.error(err);
      toast(t('error.svg'), 'error');
    }
  }

  async function saveGlyph() {
    try {
      const model = currentModel();
      const svg = modelToSvg(model, { ...renderOptions(), pt: 200, title: label });
      const record = {
        label: label || (source.kind === 'text' ? source.text : source.kind === 'ids' ? source.ids : 'drawn glyph'),
        source: structuredClone(source),
        options: { ...state },
        preview: svg,
        unicode: source.kind === 'text' ? 'U+' + source.text.codePointAt(0).toString(16).toUpperCase().padStart(4, '0') : '',
        ids: source.kind === 'ids' ? source.ids : '',
        font: isTextual() ? state.fontId : (source.fontId || ''),
        bold: state.bold
      };
      await addGlyph(record);
      toast(t('library.local') + ' · ' + t('common.save'), 'success');
      opts.onSave?.(record);
    } catch (err) {
      console.error(err);
      toast(t('error.generic'), 'error');
    }
  }

  const api = {
    get state() { return { ...state }; },
    get source() { return source; },
    setSource(next, nextLabel = '') {
      source = next;
      label = nextLabel || '';
      buildUi();
    },
    setLabel(next) { label = next; },
    refresh() { buildUi(); },
    destroy() { destroyed = true; }
  };
  buildUi();
  return api;
}
