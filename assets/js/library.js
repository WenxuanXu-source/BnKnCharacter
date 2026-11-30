import { $, $$, el, esc, toast, svgIcon, confirmDialog, copyText, downloadBlob, downloadText, sanitizeFilename } from './util.js';
import { t, getLocale } from './i18n.js';
import { listGlyphs, removeGlyph, addGlyph, loadPublicGlyphs, issueUrl, issueData } from './libraryStore.js';
import { openOutputPanel } from './outputModal.js';
import { recordPreview } from './preview.js';

export async function mount(main) {
  let tab = 'local';
  let local = [];
  let pub = [];
  let pubLoaded = false;

  main.innerHTML = `
    <div class="view container">
      <div class="page-heading">
        <div class="eyebrow">${esc(t('nav.library'))} · IndexedDB</div>
        <h1>${esc(t('library.title'))}</h1>
        <p>${esc(t('library.lede'))}</p>
      </div>
      <div class="page-body">
        <div class="library-tabs">
          <button type="button" data-tab="local" class="is-active">${esc(t('library.local'))}</button>
          <button type="button" data-tab="public">${esc(t('library.public'))}</button>
        </div>
        <div data-panel></div>
      </div>
    </div>
  `;
  const panel = $('[data-panel]', main);
  $$('[data-tab]', main).forEach((b) => b.addEventListener('click', () => {
    tab = b.dataset.tab;
    $$('[data-tab]', main).forEach((x) => x.classList.toggle('is-active', x === b));
    render();
  }));

  function previewSvg(record) {
    return recordPreview(record, { allowStoredPreview: !record.origin });
  }

  async function render() {
    if (tab === 'local') {
      local = await listGlyphs();
      panel.innerHTML = '';
      if (!local.length) {
        panel.innerHTML = `<div class="empty-state"><strong>${esc(t('library.empty'))}</strong><p>${esc(t('library.submitHint'))}</p><a class="btn primary" href="#/build">${esc(t('builder.title'))}</a></div>`;
        return;
      }
      const grid = el('div', { class: 'glyph-grid' });
      for (const record of local) grid.append(localCard(record));
      panel.append(grid);
      return;
    }
    if (!pubLoaded) {
      panel.innerHTML = `<div class="boot"><span class="spinner"></span>${esc(t('common.loading'))}</div>`;
      try { pub = await loadPublicGlyphs(); pubLoaded = true; } catch { pub = []; }
    }
    panel.innerHTML = '';
    if (!pub.length) {
      panel.innerHTML = `<div class="empty-state"><strong>${esc(t('library.publicEmpty'))}</strong><p>${esc(t('library.publicHint'))}</p><button class="btn" data-issue-instructions>${esc(t('library.submitHint'))}</button></div>`;
      panel.querySelector('[data-issue-instructions]')?.addEventListener('click', () => {
        toast(t('library.submitHint'), 'info', 6000);
      });
      return;
    }
    const grid = el('div', { class: 'glyph-grid' });
    for (const record of pub) grid.append(publicCard(record));
    panel.append(grid);
  }

  function localCard(record) {
    const card = el('div', { class: 'glyph-card' });
    const prev = el('div', { class: 'glyph-card-preview' });
    prev.innerHTML = previewSvg(record);
    const meta = el('div', { class: 'glyph-card-meta' }, [
      el('strong', { text: record.label || record.unicode || 'glyph' }),
      el('span', { text: `${record.unicode || ''} ${record.ids || ''}`.trim() }),
      el('span', { text: `${t('library.savedAt')} ${new Date(record.createdAt).toLocaleString(getLocale())}` })
    ]);
    const actions = el('div', { class: 'glyph-card-actions' });
    const open = el('button', { class: 'btn tiny', type: 'button', text: t('common.open') });
    open.addEventListener('click', () => openOutputPanel(record.source, record.label || '', { initialFont: record.font }));
    const submit = el('button', { class: 'btn tiny', type: 'button', text: t('library.submit') });
    submit.addEventListener('click', () => submitRecord(record));
    const cmp = el('button', { class: 'btn tiny', type: 'button', text: t('char.addCompare') });
    cmp.addEventListener('click', () => addToCompare(record));
    const del = el('button', { class: 'btn tiny danger', type: 'button', text: t('common.delete') });
    del.addEventListener('click', async () => {
      if (await confirmDialog(`${t('common.delete')} “${record.label}”?`, { okText: t('common.delete'), cancelText: t('common.cancel') })) {
        await removeGlyph(record.id);
        toast(t('common.delete'), 'success');
        render();
      }
    });
    actions.append(open, submit, cmp, del);
    card.append(prev, meta, actions);
    return card;
  }

  function publicCard(record) {
    const card = el('div', { class: 'glyph-card' });
    const prev = el('div', { class: 'glyph-card-preview' });
    try { prev.innerHTML = previewSvg(record) || `<span class="hint">${esc(record.label || '')}</span>`; } catch { prev.textContent = record.label || ''; }
    const meta = el('div', { class: 'glyph-card-meta' }, [
      el('strong', { text: record.label || record.unicode || 'glyph' }),
      el('span', { text: `${record.unicode || ''} ${record.ids || ''}`.trim() }),
      el('span', { text: `${record.submitter || t('library.public')} · ${record.createdAt ? new Date(record.createdAt).toLocaleDateString(getLocale()) : ''}` })
    ]);
    const actions = el('div', { class: 'glyph-card-actions' });
    const open = el('button', { class: 'btn tiny', type: 'button', text: t('common.use') });
    open.addEventListener('click', () => openOutputPanel(record.source, record.label || '', { initialFont: record.font }));
    const save = el('button', { class: 'btn tiny', type: 'button', text: t('common.save') });
    save.addEventListener('click', async () => {
      try {
        await addGlyph({ label: record.label, source: record.source, options: record.options || {}, preview: previewSvg(record), unicode: record.unicode, ids: record.ids, font: record.font, bold: record.bold });
        toast(t('common.save'), 'success');
      } catch (err) { toast(String(err.message || err), 'error'); }
    });
    const cmp = el('button', { class: 'btn tiny', type: 'button', text: t('char.addCompare') });
    cmp.addEventListener('click', () => addToCompare(record));
    actions.append(open, save, cmp);
    card.append(prev, meta, actions);
    return card;
  }

  function addToCompare(record) {
    try {
      const arr = JSON.parse(localStorage.getItem('bnkc-compare') || '[]');
      arr.push({ source: record.source, label: record.label || '', fontId: record.font || 'simsun', bold: !!record.bold, pt: 48 });
      localStorage.setItem('bnkc-compare', JSON.stringify(arr.slice(-8)));
      location.hash = '#/compare';
    } catch (err) { toast(String(err.message || err), 'error'); }
  }

  async function submitRecord(record) {
    try {
      const payload = issueData({
        label: record.label,
        source: record.source,
        options: record.options,
        unicode: record.unicode,
        ids: record.ids,
        font: record.font,
        bold: record.bold,
        preview: previewSvg(record)
      });
      const tooLong = payload.body.length >= 6000;
      const url = issueUrl({
        label: record.label,
        source: record.source,
        options: record.options,
        unicode: record.unicode,
        ids: record.ids,
        font: record.font,
        bold: record.bold,
        preview: previewSvg(record)
      }, { includeBody: !tooLong });
      const body = el('div', { class: 'stack-sm' }, [
        el('p', { class: 'hint', text: t('library.submitHint') }),
        el('p', { class: 'hint', text: tooLong ? t('export.textSvgPortability') : '' }),
        el('pre', { class: 'mono', style: 'max-height:180px;overflow:auto;font-size:0.62rem;padding:8px;border:1px solid var(--line);background:var(--surface-soft);white-space:pre-wrap', text: payload.body.slice(0, 4000) + (payload.body.length > 4000 ? '\n…' : '') }),
        el('div', { class: 'mono', style: 'font-size:0.66rem;word-break:break-all', text: url })
      ]);
      const copy = el('button', { class: 'btn small', type: 'button', text: t('library.copyData') });
      copy.addEventListener('click', async () => {
        const ok = await copyText(tooLong ? payload.body : url);
        toast(ok ? t('common.copied') : t('export.copyFailed'), ok ? 'success' : 'error');
      });
      const go = el('button', { class: 'btn small primary', type: 'button', text: t('library.openIssue') });
      go.addEventListener('click', () => window.open(url, '_blank', 'noopener'));
      const { openModal } = await import('./util.js');
      openModal({ title: t('library.submit'), body, footer: [copy, go], wide: true });
      if (tooLong) {
        const ok = await copyText(payload.body).catch(() => false);
        if (ok) toast(t('common.copied'), 'success');
      }
    } catch (err) {
      toast(String(err.message || err), 'error');
    }
  }

  await render();
  return () => {};
}
