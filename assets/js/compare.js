import { $, $$, el, esc, toast, svgIcon, storage, downloadBlob, downloadText, sanitizeFilename, cpHex } from './util.js';
import { t } from './i18n.js';
import { FONTS, FONT_BY_ID, ensureLocalFonts, ensureWebFont, checkCoverage, fontStackCss } from './fonts.js';
import { buildTextModel, buildIdsModel, buildVectorModel, modelToSvg, renderPng, measureModel } from './glyph.js';
import { lookupChar } from './data.js';

function loadCards() {
  try {
    const arr = JSON.parse(storage.get('bnkc-compare', '[]') || '[]');
    return Array.isArray(arr) ? arr.map((x) => ({ pt: 48, bold: false, fontId: 'simsun', ...x })) : [];
  } catch { return []; }
}

export async function mount(main) {
  await ensureLocalFonts();
  await Promise.all(FONTS.map((f) => ensureWebFont(f.id).catch(() => false)));
  let cards = loadCards();
  let unifiedSize = true;
  let unifiedPt = 48;

  main.innerHTML = `
    <div class="view container">
      <div class="page-heading">
        <div class="eyebrow">${esc(t('nav.compare'))} · PNG / SVG</div>
        <h1>${esc(t('compare.title'))}</h1>
        <p>${esc(t('compare.lede'))}</p>
      </div>
      <div class="page-body">
        <div class="card card-pad" style="margin-bottom:16px">
          <div class="row-between">
            <form class="row" data-add-form>
              <input class="input" name="char" maxlength="2" placeholder="${esc(t('compare.addChar'))}" style="width:140px" aria-label="${esc(t('compare.addChar'))}" />
              <select class="select" name="font" style="width:120px" aria-label="${esc(t('common.font'))}">
                ${FONTS.map((f) => `<option value="${f.id}">${esc(t('font.' + f.id))}</option>`).join('')}
              </select>
              <button class="btn small primary" type="submit">${svgIcon('plus')} ${esc(t('compare.add'))}</button>
            </form>
            <div class="row">
              <label class="check"><input type="checkbox" data-unified ${unifiedSize ? 'checked' : ''}> ${esc(t('compare.sameSize'))}</label>
              <input class="input" type="number" min="6" max="200" value="${unifiedPt}" data-unified-pt style="width:80px" aria-label="${esc(t('common.size'))}">
              <span class="badge">${esc(t('compare.sameCanvas'))}</span>
              <button class="btn small" data-clear>${esc(t('compare.clear'))}</button>
            </div>
          </div>
        </div>
        <div class="compare-grid" data-grid></div>
      </div>
    </div>
  `;

  const grid = $('[data-grid]', main);
  $('[data-add-form]', main).addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const chars = [...String(fd.get('char') || '').trim()];
    if (!chars.length) return;
    const ch = chars[0];
    cards.push({ source: { kind: 'text', text: ch }, label: ch, fontId: String(fd.get('font')), pt: unifiedPt, bold: false });
    e.currentTarget.reset();
    persist();
    render();
  });
  $('[data-clear]', main).addEventListener('click', () => { cards = []; persist(); render(); });
  $('[data-unified]', main).addEventListener('change', (e) => {
    unifiedSize = e.target.checked;
    if (unifiedSize) { unifiedPt = cards[0]?.pt || 48; cards.forEach((c) => { c.pt = unifiedPt; }); persist(); render(); }
  });
  $('[data-unified-pt]', main).addEventListener('input', (e) => {
    unifiedPt = Number(e.target.value) || 48;
    if (unifiedSize) { cards.forEach((c) => { c.pt = unifiedPt; }); persist(); render(); }
  });

  function persist() {
    try { storage.set('bnkc-compare', JSON.stringify(cards)); } catch {}
  }

  function sourceModel(card) {
    if (card.source.kind === 'text') return buildTextModel(card.source.text, { fontId: card.fontId, bold: card.bold });
    if (card.source.kind === 'ids') return buildIdsModel(card.source.ids, { fontId: card.fontId, bold: card.bold });
    if (card.source.kind === 'vector') return buildVectorModel(card.source.paths, card.source.bounds, { source: { kind: 'vector', label: card.label } });
    return null;
  }

  async function render() {
    grid.innerHTML = '';
    if (!cards.length) {
      grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1"><strong>${esc(t('compare.empty'))}</strong></div>`;
      return;
    }
    cards.forEach((card, index) => {
      const box = el('div', { class: 'compare-card' });
      const textual = card.source.kind !== 'vector';
      const head = el('div', { class: 'compare-card-head' }, [
        el('strong', { style: 'font-size:0.8rem', text: card.source.kind === 'text' ? card.source.text : card.source.kind === 'ids' ? card.source.ids : (card.label || 'vector') }),
        el('button', { class: 'icon-button', type: 'button', 'aria-label': t('common.delete'), html: svgIcon('trash') })
      ]);
      head.querySelector('button').addEventListener('click', () => { cards.splice(index, 1); persist(); render(); });
      const preview = el('div', { class: 'compare-preview' }, el('span', { class: 'hint', text: t('char.coveragePending') }));
      const controls = el('div', { class: 'compare-controls' });
      if (textual) {
        const fontSel = el('select', { class: 'select', 'aria-label': t('common.font') });
        for (const f of FONTS) {
          const opt = el('option', { value: f.id, text: `${t('font.' + f.id)} · ${f.en}` });
          if (f.id === card.fontId) opt.selected = true;
          fontSel.append(opt);
        }
        fontSel.addEventListener('change', () => { card.fontId = fontSel.value; persist(); check(card, preview, controls); });
        const sizeInput = el('input', { class: 'input', type: 'number', min: '4', max: '300', value: String(card.pt), 'aria-label': t('common.size') });
        sizeInput.disabled = unifiedSize;
        sizeInput.addEventListener('input', () => { card.pt = Number(sizeInput.value) || 48; persist(); });
        const bold = el('label', { class: 'check' }, [el('input', { type: 'checkbox' }), ' ' + t('export.bold')]);
        bold.querySelector('input').checked = !!card.bold;
        bold.querySelector('input').addEventListener('change', (e) => { card.bold = e.target.checked; persist(); check(card, preview, controls); });
        controls.append(el('div', { class: 'row' }, [fontSel, sizeInput]), bold);
      } else {
        const sizeInput = el('input', { class: 'input', type: 'number', min: '4', max: '300', value: String(card.pt), 'aria-label': t('common.size') });
        sizeInput.disabled = unifiedSize;
        sizeInput.addEventListener('input', () => { card.pt = Number(sizeInput.value) || 48; persist(); });
        controls.append(el('div', { class: 'row' }, [el('span', { class: 'badge', text: t('common.vector') }), sizeInput]));
      }
      const actions = el('div', { class: 'row' });
      const pngBtn = el('button', { class: 'btn small', type: 'button', text: 'PNG', html: svgIcon('download') + ' PNG' });
      const svgBtn = el('button', { class: 'btn small', type: 'button', html: svgIcon('download') + ' SVG' });
      if (textual) { pngBtn.disabled = true; svgBtn.disabled = true; }
      pngBtn.addEventListener('click', () => downloadCard(card, 'png'));
      svgBtn.addEventListener('click', () => downloadCard(card, 'svg'));
      actions.append(pngBtn, svgBtn);
      controls.append(actions);
      box.append(head, preview, controls);
      grid.append(box);
      check(card, preview, controls, pngBtn, svgBtn);
    });
  }

  async function check(card, preview, controls, pngBtn, svgBtn) {
    const textual = card.source.kind !== 'vector';
    try {
      if (textual) {
        const model = sourceModel(card);
        const chars = model.leaves || [...new Set(model.runs.map((r) => r.ch))];
        const results = await Promise.all(chars.map((ch) => checkCoverage(card.fontId, ch)));
        const bad = results.find((r) => r.state !== 'covered');
        if (bad) {
          preview.innerHTML = `<div class="missing" style="padding:14px;text-align:center;font-size:0.72rem;color:var(--danger)">${bad.state === 'absent' ? esc(t('char.fontAbsent')) : esc(t('char.missingGlyph'))}</div>`;
          if (pngBtn) pngBtn.disabled = true;
          if (svgBtn) svgBtn.disabled = true;
          return;
        }
        const svg = modelToSvg(model, { pt: 200, ratio: 0.94 });
        preview.innerHTML = svg;
        if (pngBtn) pngBtn.disabled = false;
        if (svgBtn) svgBtn.disabled = false;
      } else {
        const model = sourceModel(card);
        preview.innerHTML = modelToSvg(model, { pt: 200, ratio: 0.94 });
      }
    } catch (err) {
      console.error(err);
      preview.innerHTML = `<span class="error-text" style="padding:12px">${esc(t('error.export'))}</span>`;
    }
  }

  async function downloadCard(card, format) {
    try {
      const model = sourceModel(card);
      const base = sanitizeFilename(card.source.kind === 'text' ? card.source.text : card.source.kind === 'ids' ? 'ids' : 'glyph');
      if (format === 'png') {
        const { blob } = await renderPng(model, { pt: card.pt, res: 4, ratio: 0.9, transparent: true });
        downloadBlob(blob, `${base}_${card.pt}pt.png`);
      } else {
        const svg = modelToSvg(model, { pt: card.pt, ratio: 0.9 });
        downloadText(svg, `${base}_${card.pt}pt.svg`, 'image/svg+xml;charset=utf-8');
      }
      toast(t('export.downloaded'), 'success');
    } catch (err) {
      console.error(err);
      toast(format === 'png' ? t('error.png') : t('error.svg'), 'error');
    }
  }

  render();
  return () => persist();
}
