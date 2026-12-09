import { $, $$, el, esc, toast, copyText, svgIcon, cpHex, hexCp, isSingleChar, formatNumber, storage, openModal, confirmDialog, closeModal } from './util.js';
import { t, getLocale, initI18n, onLocaleChange, applyStaticI18n, fontLabel } from './i18n.js';
import { initTheme, onThemeChange } from './theme.js';
import { loadMeta, loadRadicals, loadSearch, loadReadings, searchChars, similarChars, lookupCp, lookupChar, blockFor, blockById, detectMode, isLoaded, parseIds, nodeComplete, recordAt, loadWordIndex, wordEntryFor } from './data.js';
import { ensureLocalFonts, ensureWebFont, preferredFont, checkCoverage, FONTS, FONT_BY_ID, fontStack, fontStackCss, getFontState, enableExactFontAccess, clearCoverageCache, isExactEnabled, installedCount } from './fonts.js';
import { openOutputPanel } from './outputModal.js';
import { loadPublicGlyphs } from './libraryStore.js';
import { recordPreview } from './preview.js';
import { HELP, ABOUT_EXTRA } from './helpContent.js';

const NAV = [
  { key: 'studio', path: '', hash: '#/' },
  { key: 'search', path: 'search', hash: '#/search' },
  { key: 'bang', path: 'bang', hash: '#/bang' },
  { key: 'jinwen', path: 'jinwen', hash: '#/jinwen' },
  { key: 'image', path: 'image', hash: '#/image' },
  { key: 'compare', path: 'compare', hash: '#/compare' },
  { key: 'library', path: 'library', hash: '#/library' },
  { key: 'guide', path: 'help', hash: '#/help' }
];

let cleanup = null;
let currentPath = '';
let renderToken = 0;

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [pathPart, queryPart] = raw.split('?');
  const segments = (pathPart || '').split('/').filter(Boolean);
  const path = segments[0] || '';
  const sub = segments.slice(1).join('/');
  const params = new URLSearchParams(queryPart || '');
  return { path, sub, params, raw, segments };
}

function go(hash) {
  if (location.hash === hash) renderRoute();
  else location.hash = hash;
}

function buildNav() {
  const nav = $('[data-primary-nav]');
  if (!nav) return;
  nav.innerHTML = '';
  for (const item of NAV) {
    const a = el('a', { href: item.hash, text: t('nav.' + item.key) });
    a.dataset.nav = item.path;
    nav.append(a);
  }
  setActiveNav();
}

function setActiveNav() {
  const { path } = parseHash();
  const active = path === 'char' ? 'search' : path;
  $$('[data-primary-nav] a').forEach((a) => a.classList.toggle('is-active', a.dataset.nav === active));
}

function routeTitle(path) {
  const map = {
    '': 'studio.title', search: 'nav.search', char: 'char.title', build: 'studio.title', stroke: 'studio.title',
    draw: 'studio.title', handwrite: 'studio.title', image: 'image.title', compare: 'compare.title',
    bang: 'nav.bang',
    jinwen: 'nav.jinwen',
    library: 'library.title', help: 'help.title', about: 'about.title'
  };
  return t(map[path] || 'nav.studio');
}

/* ---------------------------------------------------------------- home */
async function renderHome(main, params) {
  const { mount } = await import('./studio.js');
  cleanup = await mount(main, params) || null;
}

/* ---------------------------------------------------------------- search */
async function renderSearch(main, params) {
  const q = params.get('q') || '';
  const mode = params.get('mode') || 'auto';
  const radical = params.get('radical') || '';
  const strokes = params.get('strokes') || '';
  const block = params.get('block') || '';
  const recursive = params.get('recursive') !== '0';
  main.innerHTML = `
    <div class="view container">
      <div class="page-heading">
        <div class="eyebrow">Unicode <span data-unicode-version>—</span></div>
        <h1>${esc(t('search.title'))}</h1>
        <p>${esc(t('search.lede'))}</p>
      </div>
      <div class="page-body">
        <form class="card search-panel" data-search-form>
          <div class="search-main">
            <input class="input input-lg" name="q" value="${esc(q)}" placeholder="${esc(t('search.placeholder'))}" autocomplete="off" spellcheck="false" aria-label="${esc(t('search.query'))}" />
            <select class="select" name="mode" aria-label="${esc(t('search.mode'))}">
              ${[['auto', t('search.modeAuto')], ['char', t('search.modeChar')], ['cp', t('search.modeCp')], ['ids', t('search.modeIds')], ['component', t('search.modeComponent')], ['radical', t('search.modeRadical')], ['strokes', t('search.modeStrokes')]].map(([v, l]) => `<option value="${v}" ${mode === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}
            </select>
            <button class="btn primary" type="submit">${svgIcon('search')} ${esc(t('common.search'))}</button>
          </div>
          <div class="search-filters">
            <div class="field"><label>${esc(t('search.radical'))}</label><select class="select" name="radical" data-radical-select><option value="">${esc(t('search.anyRadical'))}</option></select></div>
            <div class="field"><label>${esc(t('search.strokes'))}</label><input class="input" type="number" name="strokes" min="1" max="120" value="${esc(strokes)}" placeholder="${esc(t('search.anyStrokes'))}" /></div>
            <div class="field"><label>${esc(t('search.block'))}</label><select class="select" name="block" data-block-select><option value="">${esc(t('search.anyBlock'))}</option></select></div>
            <div class="field"><label>&nbsp;</label><label class="check"><input type="checkbox" name="recursive" value="1" ${recursive ? 'checked' : ''}> ${esc(t('search.recursive'))}</label></div>
          </div>
          <div class="hint" style="margin-top:8px">${esc(t('search.componentHint'))}</div>
        </form>
        <div class="search-summary" data-summary></div>
        <div class="results" data-results><div class="boot">${esc(t('common.loading'))}</div></div>
      </div>
    </div>
  `;

  const form = main.querySelector('[data-search-form]');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const next = new URLSearchParams();
    const values = {
      q: String(fd.get('q') || '').trim(),
      mode: String(fd.get('mode') || 'auto'),
      radical: String(fd.get('radical') || ''),
      strokes: String(fd.get('strokes') || ''),
      block: String(fd.get('block') || ''),
      recursive: fd.get('recursive') ? '1' : '0'
    };
    for (const [k, v] of Object.entries(values)) if (v && v !== 'auto') next.set(k, v);
    go('#/search' + (next.toString() ? '?' + next.toString() : ''));
  });

  let meta, radicals;
  try {
    [meta, radicals] = await Promise.all([loadMeta(), loadRadicals(), loadSearch()]);
  } catch (err) {
    console.error(err);
    main.querySelector('[data-results]').innerHTML = `<div class="empty-state"><strong>${esc(t('error.data'))}</strong><button class="btn" data-retry>${esc(t('common.retry'))}</button></div>`;
    main.querySelector('[data-retry]')?.addEventListener('click', renderRoute);
    return;
  }
  const radSel = form.querySelector('[data-radical-select]');
  const uv = main.querySelector('[data-unicode-version]');
  if (uv) uv.textContent = meta.unicodeVersion;
  const byRadical = new Map();
  for (const r of radicals) {
    const prev = byRadical.get(r.n);
    if (!prev || (!prev.name && r.name)) byRadical.set(r.n, r);
  }
  for (const r of [...byRadical.values()].sort((a, b) => a.n - b.n)) {
    const opt = el('option', { value: String(r.n), text: `${r.n}. ${r.unified || r.glyph}${r.strokes ? ' (' + r.strokes + ')' : ''}` });
    if (String(r.n) === String(radical)) opt.selected = true;
    radSel.append(opt);
  }
  const blockSel = form.querySelector('[data-block-select]');
  for (const b of meta.blocks) {
    const opt = el('option', { value: b.id, text: `${b.name} (${formatNumber(b.count)})` });
    if (b.id === block) opt.selected = true;
    blockSel.append(opt);
  }

  const resultsBox = main.querySelector('[data-results]');
  const summary = main.querySelector('[data-summary]');
  let visible = 80;
  let result;
  const effectiveMode = mode === 'auto' ? detectMode(q) : mode;
  if (effectiveMode === 'ids' && q) {
    const node = parseIds(q);
    if (!node || !nodeComplete(node)) {
      resultsBox.innerHTML = `<div class="empty-state"><strong>${esc(t('error.ids'))}</strong><p>${esc(t('builder.idsInvalid'))}</p><button class="btn primary" data-to-builder>${esc(t('search.buildForQuery'))}</button></div>`;
      resultsBox.querySelector('[data-to-builder]')?.addEventListener('click', () => go(`#/build?ids=${encodeURIComponent(q)}`));
      summary.innerHTML = `<span class="badge err">${esc(t('error.ids'))}</span>`;
      return;
    }
  }
  try {
    result = searchChars({ query: q, mode, radical, strokes, block, recursive });
  } catch (err) {
    console.error(err);
    resultsBox.innerHTML = `<div class="empty-state">${esc(t('error.generic'))}</div>`;
    return;
  }
  const radMap = new Map(radicals.map((r) => [r.n, r]));
  const renderRows = () => {
    resultsBox.innerHTML = '';
    if (!result.total) {
      const hasQuery = q || radical || strokes || block;
      resultsBox.innerHTML = `
        <div class="empty-state">
          <strong>${esc(t('search.noResults'))}</strong>
          <p>${esc(t('search.noResultsHint'))}</p>
          ${hasQuery ? `<button class="btn primary" data-to-builder>${svgIcon('build')} ${esc(t('search.buildForQuery'))}</button>` : ''}
        </div>`;
      const btn = resultsBox.querySelector('[data-to-builder]');
      if (btn) btn.addEventListener('click', () => {
        const seed = isSingleChar(q) ? `?seed=${encodeURIComponent(q)}` : parseIds(q) ? `?ids=${encodeURIComponent(q)}` : '';
        go('#/build' + seed);
      });
      return;
    }
    const slice = result.indices.slice(0, visible);
    for (const i of slice) {
      const rec = recordAt(i);
      if (!rec) continue;
      const rad = rec.radical ? radMap.get(rec.radical) : null;
      const row = el('a', { class: 'result-row', href: `#/char/${rec.cpText.slice(2)}` }, [
        el('div', { class: 'result-glyph', text: rec.char }),
        el('div', {}, [
          el('div', { class: 'result-cp', text: rec.cpText }),
          el('div', { class: 'result-sub', text: rec.block?.name || t('common.notAvailable') })
        ]),
        el('div', { class: 'result-ids', text: rec.ids || '—', title: rec.ids || '' }),
        el('div', { class: 'result-badges' }, [
          el('span', { class: 'badge', text: rad ? `${t('common.radical')} ${rad.n} ${rad.unified || rad.glyph}` : `${t('common.radical')} —` }),
          el('span', { class: 'badge', text: `${t('common.strokes')} ${rec.strokes || '—'}` })
        ]),
        el('div', { class: 'go', html: '→' })
      ]);
      resultsBox.append(row);
    }
    if (result.total > visible) {
      const more = el('div', { class: 'load-more' }, [
        el('button', { class: 'btn small', type: 'button', text: `${t('search.loadMore')} (${formatNumber(result.total - visible)})` })
      ]);
      more.querySelector('button').addEventListener('click', () => { visible += 80; renderRows(); });
      resultsBox.append(more);
    }
  };
  const renderSummary = () => {
    summary.innerHTML = '';
    summary.append(el('span', { class: 'badge accent', text: `${formatNumber(result.total)} ${t('search.results')}` }));
    if (q) summary.append(el('span', { class: 'mono', text: q }));
    if (radical) summary.append(el('span', { class: 'badge', text: `${t('common.radical')} ${radical}` }));
    if (strokes) summary.append(el('span', { class: 'badge', text: `${t('common.strokes')} ${strokes}` }));
    if (block) summary.append(el('span', { class: 'badge', text: blockById(block)?.name || block }));
  };
  renderSummary();
  renderRows();
  if (q && (effectiveMode === 'char' || effectiveMode === 'ids')) {
    resultsBox.insertAdjacentElement('afterend', similarPanel(q));
  }
}

/* ---------------------------------------------------------------- similar forms */
function similarPanel(query, { title = t('similar.title'), lede = t('similar.lede') } = {}) {
  const panel = el('section', { class: 'similar-panel' });
  panel.innerHTML = `
    <div class="section-head" style="margin-bottom:12px">
      <div><div class="eyebrow">${esc(t('similar.eyebrow'))}</div><h2 style="font-size:1.3rem">${esc(title)}</h2><p>${esc(lede)}</p></div>
      <span class="badge" data-sim-count></span>
    </div>
    <div class="similar-grid" data-sim-grid><span class="hint">${esc(t('similar.analyzing'))}</span></div>`;
  const grid = panel.querySelector('[data-sim-grid]');
  const count = panel.querySelector('[data-sim-count]');
  const fill = (items) => {
    if (!panel.isConnected) return;
    grid.innerHTML = '';
    if (!items.length) {
      grid.innerHTML = `<span class="hint">${esc(t('similar.empty'))}</span>`;
      return;
    }
    count.textContent = t('similar.count', { n: items.length });
    for (const rec of items) {
      const a = el('a', { class: 'similar-chip', href: `#/char/${rec.cp.toString(16).toUpperCase()}`, title: `${rec.text || rec.char} ${rec.cpText}${rec.ids ? ' · ' + rec.ids : ''}` }, [
        el('span', { class: 'g', text: rec.char }),
        el('span', { class: 'c', text: rec.cpText.replace(/^U\+/, '') })
      ]);
      grid.append(a);
    }
  };
  const run = () => {
    let items = [];
    try { items = similarChars(query, { limit: 60 }); } catch (err) { console.error(err); }
    fill(items);
  };
  if (window.requestIdleCallback) requestIdleCallback(run, { timeout: 900 });
  else setTimeout(run, 40);
  return panel;
}

function lookupIndex(i) {
  return recordAt(i);
}

/* ---------------------------------------------------------------- char detail */
async function renderChar(main, cpText) {
  let cp = hexCp(cpText);
  if (cp == null && cpText) cp = [...decodeURIComponent(cpText)][0]?.codePointAt(0);
  main.innerHTML = `<div class="view container"><div class="boot"><span class="spinner"></span>${esc(t('common.loading'))}</div></div>`;
  try {
    await Promise.all([loadMeta(), loadSearch(), loadRadicals(), ensureLocalFonts()]);
  } catch (err) {
    console.error(err);
    main.innerHTML = `<div class="view container"><div class="empty-state"><strong>${esc(t('error.data'))}</strong><button class="btn" data-retry>${esc(t('common.retry'))}</button></div></div>`;
    main.querySelector('[data-retry]')?.addEventListener('click', renderRoute);
    return;
  }
  const rec = cp != null ? lookupCp(cp) : null;
  if (!rec) {
    const ch = cp != null ? String.fromCodePoint(cp) : '';
    main.innerHTML = `
      <div class="view container">
        <div class="page-heading"><div class="eyebrow">U+${cp != null ? cp.toString(16).toUpperCase() : '????'}</div><h1>${esc(t('char.notFound'))}</h1><p>${esc(t('char.notFoundHint'))}</p></div>
        <div class="page-body">
          <div class="not-found stack">
            <div style="font-family:var(--font-cjk);font-size:5rem;line-height:1">${esc(ch || '？')}</div>
            <div class="mono">${cp != null ? cpHex(cp) : ''}</div>
            <div class="row" style="justify-content:center">
              <button class="btn primary" data-build>${svgIcon('build')} ${esc(t('search.buildThis'))}</button>
              <a class="btn" href="#/stroke">${svgIcon('stroke')} ${esc(t('nav.stroke'))}</a>
              <a class="btn" href="#/draw">${svgIcon('draw')} ${esc(t('nav.draw'))}</a>
            </div>
          </div>
        </div>
      </div>`;
    main.querySelector('[data-build]')?.addEventListener('click', () => go(`#/build?seed=${encodeURIComponent(ch)}`));
    return;
  }
  const meta = await loadMeta();
  const radicals = await loadRadicals();
  const rad = rec.radical ? (radicals.find((r) => r.n === rec.radical && r.name) || radicals.find((r) => r.n === rec.radical)) : null;
  let variants = [];
  try {
    const all = await (await import('./data.js')).loadVariants();
    variants = (all[rec.cpText.slice(2)] || []).map((hex) => ({ cp: parseInt(hex, 16), char: String.fromCodePoint(parseInt(hex, 16)) }));
  } catch {}
  const specificSources = [
    `Unicode ${meta.unicodeVersion} · Unihan kRSUnicode / kTotalStrokes`,
    rec.ids ? 'CHISE / cjkvi-ids (IDS decomposition)' : null,
    variants.length ? 'Unihan kSimplifiedVariant / kTraditionalVariant / kSemanticVariant' : null
  ].filter(Boolean);

  main.innerHTML = `
    <div class="view container">
      <div class="page-heading" style="padding-bottom:0;border-bottom:0">
        <div class="eyebrow">${esc(t('char.title'))}</div>
      </div>
      <div class="char-hero">
        <div class="char-plate"><div class="glyph">${esc(rec.char)}</div></div>
        <div>
          <div class="char-title"><h1>${esc(rec.char)}</h1><span class="mono" style="color:var(--gold)">${esc(rec.cpText)}</span><span class="badge accent">${esc(rec.block?.name || '')}</span></div>
          <div class="ids-block">
            <div><div class="label">${esc(t('common.ids'))}</div><div class="ids">${esc(rec.ids || t('char.noIds'))}</div></div>
            <div class="row">
              ${rec.ids ? `<button class="btn tiny" data-copy-ids>${esc(t('common.copyIds'))}</button>` : ''}
              <button class="btn tiny" data-copy-char>${esc(t('common.copyUnicode'))}</button>
            </div>
          </div>
          <div class="char-meta">
            <dl class="meta-grid">
              <div class="meta-cell"><dt>${esc(t('common.codepoint'))}</dt><dd class="mono">${esc(rec.cpText)}</dd></div>
              <div class="meta-cell"><dt>${esc(t('common.block'))}</dt><dd>${esc(rec.block?.name || '—')}</dd></div>
              <div class="meta-cell"><dt>${esc(t('common.radical'))}</dt><dd>${rad ? `${rad.n} ${rad.unified || rad.glyph} <span class="hint">(${esc(rad.name || '')})</span>` : '—'}</dd></div>
              <div class="meta-cell"><dt>${esc(t('common.strokes'))}</dt><dd>${rec.strokes ?? '—'}</dd></div>
            </dl>
          </div>
          <div class="readings" data-readings>
            <span class="reading-loading hint">${esc(t('common.loading'))}</span>
          </div>
          <div class="char-actions">
            <button class="btn primary" data-use-font>${svgIcon('font')} ${esc(t('char.useInOutput'))}</button>
            <button class="btn" data-build-ids>${svgIcon('build')} ${esc(t('char.buildFromIds'))}</button>
            <button class="btn" data-draw>${svgIcon('draw')} ${esc(t('nav.draw'))}</button>
            <button class="btn" data-compare>${svgIcon('compare')} ${esc(t('char.addCompare'))}</button>
            <button class="btn" data-save>${svgIcon('save')} ${esc(t('common.save'))}</button>
          </div>
        </div>
      </div>
      <div class="page-body stack" style="gap:24px">
        <section class="wd" data-wd hidden></section>
        <section>
          <div class="section-head" style="margin-bottom:12px">
            <div><h2 style="font-size:1.3rem">${esc(t('char.fontSupport'))}</h2><p>${esc(t('char.fontSupportHint'))}</p></div>
            <button class="btn small" data-exact>${esc(t('char.exactCoverage'))}</button>
          </div>
          <div class="font-grid" data-font-grid>
            ${FONTS.map((f) => `<div class="font-card" data-font-card="${f.id}"><div class="font-card-head"><div><strong>${esc(t('font.' + f.id))}</strong><span class="en">${f.en}</span></div><span class="badge" data-badge>…</span></div><div class="font-preview" data-preview><span class="pending">${esc(t('char.coveragePending'))}</span></div><div class="font-card-foot"><span data-foot>${esc(t('common.loading'))}</span><button class="btn tiny" data-use="${f.id}" disabled>${esc(t('common.use'))}</button></div></div>`).join('')}
          </div>
          <p class="hint" style="margin-top:8px">${esc(t('char.fontNote'))}${isExactEnabled() ? '' : ' ' + esc(t('char.coverageEstimated'))}</p>
        </section>
        <div class="grid-2">
          <section class="card">
            <div class="card-head"><h3>${esc(t('char.source'))}</h3></div>
            <div class="card-body source-list">
              ${specificSources.map((s) => `<div>· ${esc(s)}</div>`).join('')}
              <div>· <a href="#/about">${esc(t('nav.about'))}</a></div>
            </div>
          </section>
          <section class="card">
            <div class="card-head"><h3>${esc(t('common.variants'))}</h3></div>
            <div class="card-body">
              ${variants.length ? `<div class="variant-list">${variants.slice(0, 24).map((v) => `<a class="variant-chip" href="#/char/${v.cp.toString(16).toUpperCase()}"><span class="g">${esc(v.char)}</span><span class="c">${cpHex(v.cp)}</span></a>`).join('')}</div>` : `<div class="hint">—</div>`}
            </div>
          </section>
        </div>
        <section data-public-wrap hidden>
          <div class="section-head" style="margin-bottom:12px">
            <div><h2 style="font-size:1.3rem">${esc(t('char.publicCandidates'))}</h2><p>${esc(t('char.publicCandidatesHint'))}</p></div>
          </div>
          <div class="glyph-grid" data-public-grid></div>
        </section>
      </div>
    </div>
  `;
  fillReadings(main, rec);
  renderWordData(main, rec);
  async function fillReadings(root, record) {
    const box = root.querySelector('[data-readings]');
    if (!box) return;
    let data = null;
    try { data = await loadReadings(); } catch {}
    if (!root.isConnected) return;
    const r = data?.[record.cpText.replace(/^U\+/i, '').toUpperCase()];
    const rows = [];
    if (r?.p?.length) rows.push(['char.pinyin', r.p.join(' · ')]);
    if (r?.z?.length) rows.push(['char.zhuyin', r.z.join(' · ')]);
    if (r?.k?.length) rows.push(['char.korean', r.k.join(' · ')]);
    if (r?.v?.length) rows.push(['char.vietnamese', r.v.join(' · ')]);
    if (!rows.length) {
      box.innerHTML = `<span class="hint">${esc(t('char.noReading'))}</span>`;
      return;
    }
    box.innerHTML = rows.map(([key, value]) => `<div class="reading-row"><span class="reading-label">${esc(t(key))}</span><span class="reading-values">${esc(value)}</span></div>`).join('');
  }
  async function renderWordData(root, record) {
    const wrap = root.querySelector('[data-wd]');
    if (!wrap) return;
    let entry = null;
    try { entry = await wordEntryFor(record.cp, record.char); } catch {}
    if (!root.isConnected || !wrap.isConnected) return;
    if (!entry) { wrap.remove(); return; }
    const sw = entry.sw || null;
    const swv = entry.swv || null;
    const gl = entry.gl || null;
    const dicts = entry.dicts || {};
    const tagHtml = (txt) => `<span class="tag">${esc(txt)}</span>`;
    const linkChar = (ch) => `<a href="#/char/${ch.codePointAt(0).toString(16).toUpperCase()}">${esc(ch)}</a>`;
    const fold = (summary, body) => `<details class="wd-fold"><summary>${summary}</summary><div class="wd-fold-body">${body}</div></details>`;
    const entryLine = (tag, text, opts = {}) => {
      const textS = String(text || '');
      const head = (tag ? tagHtml(tag) : '') + (opts.fq ? `<span class="wd-fq">${esc(opts.fq)}</span>` : '');
      const notes = opts.notes && opts.notes.length ? `<span class="wd-notes">${esc('（' + opts.notes.join('；') + '）')}</span>` : '';
      if (textS.length > 280) {
        return fold(`${head}<span class="wd-sum">${esc(textS.slice(0, 84))}…</span>`, `<p class="wd-entry">${esc(textS)}${notes}</p>`);
      }
      return `<p class="wd-entry">${head}${esc(textS)}${notes}</p>`;
    };
    const wdCard = (title, body, headExtra = '') => `<section class="card wd-card"><div class="card-head"><h3>${esc(title)}</h3>${headExtra}</div><div class="card-body wd-card-body">${body}</div></section>`;
    const out = [];

    if (sw || swv) {
      const bodies = [];
      if (sw) {
        const tags = [];
        if (sw.vol) tags.push(`${t('wd.vol')}${sw.vol}`);
        if (sw.rad) tags.push(`${sw.rad}${t('wd.rad')}`);
        const kvs = [];
        if (sw.fq) kvs.push(`<span class="k">${esc(t('wd.fanqie'))}</span><span>${esc(sw.fq)}</span>`);
        if (sw.py) kvs.push(`<span class="k">${esc(t('wd.modern'))}</span><span>${esc(sw.py)}</span>`);
        if (sw.comp && sw.comp.length) kvs.push(`<span class="k">${esc(t('wd.components'))}</span><span>${sw.comp.map(linkChar).join(' · ')}</span>`);
        const folds = [];
        if (sw.xuan) folds.push(fold(esc(t('wd.xuan')), `<p>${esc(sw.xuan)}</p>`));
        if (sw.kai) folds.push(fold(esc(t('wd.kai')), `<p>${esc(sw.kai)}</p>`));
        if (sw.duan && sw.duan.length) {
          const items = sw.duan.map((d) => `<div class="wd-duan-item">${d.e ? `<p class="e">${esc(d.e)}</p>` : ''}${d.n ? `<p class="n">${esc(d.n)}</p>` : ''}</div>`).join('');
          folds.push(fold(`${esc(t('wd.duan'))} <span class="wd-count">${sw.duan.length}</span>`, `<div class="wd-duan">${items}</div>`));
        }
        bodies.push(`
          <div class="wd-sw-body">
            ${sw.sealimg ? `<figure class="wd-seal"><img src="assets/seal/${esc(sw.sealimg)}.png" alt="${esc(t('wd.sealCap'))}" loading="lazy"><figcaption>${esc(t('wd.sealCap'))}</figcaption></figure>` : ''}
            <div class="wd-sw-copy">
              <div class="wd-sw-line"><strong>${esc(t('wd.shuowen'))}</strong>${tags.map(tagHtml).join('')}</div>
              <div class="wd-exp">${esc(sw.exp || '')}</div>
              ${kvs.length ? `<div class="wd-kv">${kvs.join('')}</div>` : ''}
              ${folds.join('')}
            </div>
          </div>`);
      }
      if (swv) {
        const of = swv.of || '';
        bodies.push(`
          <div class="wd-swv">
            ${swv.sealimg ? `<img class="wd-swv-seal" src="assets/seal/${esc(swv.sealimg)}.png" alt="" loading="lazy">` : ''}
            <div class="wd-swv-copy">
              <div class="wd-sw-line"><strong>${esc(t('wd.swv'))}</strong>${tagHtml(t('wd.shuowen'))}${of ? `<span class="wd-of">${esc(t('wd.swvOf'))} <a href="#/char/${of.codePointAt(0).toString(16).toUpperCase()}">${esc(of)}</a></span>` : ''}</div>
              <p class="wd-entry">${esc(swv.exp || '')}</p>
            </div>
          </div>`);
      }
      out.push(`<section class="card wd-sw">${bodies.join('')}</section>`);
    }

    if (gl) {
      const scripts = ['oracle', 'bronze', 'bigseal', 'silk', 'slip', 'ancient', 'seal', 'liushutong', 'clerical', 'kaishu'];
      const eras = scripts.filter((s) => Array.isArray(gl[s]) && gl[s].length).map((s) => {
        const tiles = gl[s].map((r) => `<a class="wd-glyph" href="assets/glyphs/${esc(r.f)}" target="_blank" rel="noopener"${r.p ? ` title="${esc(r.p)}"` : ''}><img src="assets/glyphs/${esc(r.f)}" alt="${esc(t('era.' + s))}" loading="lazy"></a>`).join('');
        return `<div class="wd-era"><div class="wd-era-head">${esc(t('era.' + s))}<span class="wd-count">${gl[s].length}</span></div><div class="wd-era-body">${tiles}</div></div>`;
      });
      if (!(Array.isArray(gl.kaishu) && gl.kaishu.length)) {
        eras.push(`<div class="wd-era"><div class="wd-era-head">${esc(t('era.kaishu'))}</div><div class="wd-era-body"><span class="wd-glyph wd-glyph-modern">${esc(record.char)}</span></div></div>`);
      }
      out.push(`
        <section class="wd-evol">
          <div class="section-head" style="margin-bottom:12px"><div><h2 style="font-size:1.3rem">${esc(t('wd.evol'))}</h2><p>${esc(t('wd.accNote'))}</p></div></div>
          <div class="wd-evol-track">${eras.join('')}</div>
        </section>`);
    }

    const cards = [];
    if (dicts.yupian && dicts.yupian.length) {
      cards.push(wdCard(t('wd.yupian'), dicts.yupian.map((r) => entryLine(r.v || '', r.t, { fq: r.fq || '' })).join('')));
    }
    if (dicts.guangyun && dicts.guangyun.length) {
      const rows = dicts.guangyun.map((r) => entryLine([r.tone, r.rh].filter(Boolean).join(' · '), r.n, { fq: r.fq || '' })).join('');
      cards.push(wdCard(t('wd.guangyun'), rows));
    }
    for (const [key, title] of [['xichuan', 'wd.xichuan'], ['leipian', 'wd.leipian'], ['wujing', 'wd.wujing'], ['ganlu', 'wd.ganlu'], ['longkan', 'wd.longkan'], ['jijun', 'wd.jijun'], ['hongwu', 'wd.hongwu'], ['yunhui', 'wd.yunhui'], ['guangya', 'wd.guangya'], ['erya', 'wd.erya'], ['piya', 'wd.piya'], ['eryayi', 'wd.eryayi'], ['fangyan', 'wd.fangyan'], ['shiming', 'wd.shiming']]) {
      const d = dicts[key];
      if (!d || !d.l || !d.l.length) continue;
      const rows = d.l.map((r) => entryLine(r.p || '', r.t, { notes: r.n || null })).join('');
      const more = d.more ? `<p class="hint">${esc(t('wd.more', { n: d.more }))}</p>` : '';
      cards.push(wdCard(t(title), rows + more));
    }
    if (dicts.kangxi && dicts.kangxi.t) {
      const k = dicts.kangxi;
      cards.push(wdCard(t('wd.kangxi'), entryLine('', k.t), [k.loc, k.rad].filter(Boolean).map(tagHtml).join('')));
    }
    if (cards.length) {
      out.push(`
        <section class="wd-dicts-wrap">
          <div class="section-head" style="margin-bottom:12px"><div><h2 style="font-size:1.3rem">${esc(t('wd.dicts'))}</h2></div></div>
          <div class="wd-dicts">${cards.join('')}</div>
        </section>`);
    }

    out.push(`
      <details class="wd-src" data-wd-src>
        <summary>${esc(t('wd.src'))}</summary>
        <div class="wd-src-body"><p class="hint">${esc(t('wd.srcNote'))}</p><ul><li>${esc(t('common.loading'))}</li></ul></div>
      </details>`);

    wrap.innerHTML = `<div class="section-head" style="margin-bottom:12px"><div><h2 style="font-size:1.3rem">${esc(t('wd.title'))}</h2><p>${esc(t('wd.hint'))}</p></div></div>` + out.join('');
    wrap.hidden = false;

    loadWordIndex().then((idx) => {
      const ul = wrap.querySelector('[data-wd-src] ul');
      if (!ul || !idx || !Array.isArray(idx.sources)) return;
      ul.innerHTML = idx.sources.map((s) => `<li><strong>${esc(s.zh)}</strong> <span class="hint">${esc(s.en)}</span><br><span class="hint">${esc(s.license)}</span> · <a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(t('wd.src'))}</a></li>`).join('');
    }).catch(() => {});
  }

  main.querySelector('[data-copy-ids]')?.addEventListener('click', async () => {
    (await copyText(rec.ids)) ? toast(t('common.copied'), 'success') : toast(t('export.copyFailed'), 'error');
  });
  main.querySelector('[data-copy-char]')?.addEventListener('click', async () => {
    (await copyText(rec.char)) ? toast(t('common.copied'), 'success') : toast(t('export.copyFailed'), 'error');
  });
  main.querySelector('[data-use-font]')?.addEventListener('click', () => openOutputPanel({ kind: 'text', text: rec.char }, `${rec.char} ${rec.cpText}`));
  main.querySelector('[data-save]')?.addEventListener('click', () => openOutputPanel({ kind: 'text', text: rec.char }, `${rec.char} ${rec.cpText}`));
  main.querySelector('[data-build-ids]')?.addEventListener('click', () => go(rec.ids ? `#/build?ids=${encodeURIComponent(rec.ids)}` : `#/build?seed=${encodeURIComponent(rec.char)}`));
  main.querySelector('[data-draw]')?.addEventListener('click', () => go(`#/draw?base=${encodeURIComponent(rec.char)}`));
  main.querySelector('[data-compare]')?.addEventListener('click', () => {
    const list = JSON.parse(storage.get('bnkc-compare', '[]') || '[]');
    if (!list.some((x) => x.source?.text === rec.char)) {
      list.push({ source: { kind: 'text', text: rec.char }, label: rec.char, fontId: 'simsun' });
      storage.set('bnkc-compare', JSON.stringify(list.slice(-8)));
    }
    go('#/compare');
  });
  main.querySelector('[data-exact]')?.addEventListener('click', async () => {
    try {
      await enableExactFontAccess();
      clearCoverageCache();
      await refreshFontCards(main, rec);
      toast(t('char.exactCoverage'), 'success');
    } catch (err) {
      console.warn(err);
      toast(String(err.message || err), 'error');
    }
  });

  async function refreshFontCards(root, record) {
    for (const f of FONTS) {
      const card = root.querySelector(`[data-font-card="${f.id}"]`);
      if (!card) continue;
      const preview = card.querySelector('[data-preview]');
      const foot = card.querySelector('[data-foot]');
      const badge = card.querySelector('[data-badge]');
      const use = card.querySelector('[data-use]');
      const st = getFontState(f.id);
      if (!st?.installed) {
        card.classList.add('is-absent');
        preview.innerHTML = `<div class="missing">${esc(t('char.fontAbsent'))}</div>`;
        foot.textContent = t('common.notInstalled');
        badge.textContent = t('common.notInstalled');
        badge.className = 'badge err';
        continue;
      }
      const res = await checkCoverage(f.id, record.char);
      if (res.state === 'covered') {
        card.classList.add('is-supported');
        preview.innerHTML = `<div class="glyph" style="font-family:${fontStackCss(f.id)}">${esc(record.char)}</div>`;
        foot.textContent = `✓ ${t('coverage.' + res.source)} · ${t('common.contained')}`;
        badge.textContent = t('common.contained');
        badge.className = 'badge ok';
        use.disabled = false;
        use.onclick = () => openOutputPanel({ kind: 'text', text: record.char }, `${record.char} · ${f.en}`, { initialFont: f.id });
      } else {
        card.classList.add('is-missing');
        preview.innerHTML = `<div class="missing">${esc(t('char.missingGlyph'))}</div>`;
        foot.textContent = `${t('coverage.' + res.source)} · ${t('common.notContained')}`;
        badge.textContent = t('common.notContained');
        badge.className = 'badge err';
      }
    }
  }
  await refreshFontCards(main, rec);
  renderPublicCandidates(main, rec);
  const detailBody = main.querySelector('.page-body');
  if (detailBody && rec.ids) detailBody.append(similarPanel(rec.char));
  const exactNote = isExactEnabled() ? '' : '';
  if (exactNote) toast(exactNote);

  async function renderPublicCandidates(root, record) {
    try {
      const all = await loadPublicGlyphs();
      if (!root.isConnected) return;
      const matches = all.filter((item) => {
        if (!item?.source) return false;
        if (item.unicode === record.cpText) return true;
        if (record.ids && item.ids === record.ids) return true;
        if (item.source.kind === 'text' && item.source.text === record.char) return true;
        return false;
      });
      if (!matches.length) return;
      const wrap = root.querySelector('[data-public-wrap]');
      const grid = root.querySelector('[data-public-grid]');
      if (!wrap || !grid) return;
      wrap.hidden = false;
      for (const item of matches.slice(0, 12)) {
        let svg = '';
        try { svg = recordPreview(item, { allowStoredPreview: false, pt: 200 }); } catch {}
        const prev = el('div', { class: 'glyph-card-preview' });
        if (svg) prev.innerHTML = svg; else prev.textContent = item.label || '—';
        const meta = el('div', { class: 'glyph-card-meta' }, [
          el('strong', { text: item.label || item.unicode || t('char.publicCandidates') }),
          el('span', { text: item.submitter ? '@' + item.submitter : '' })
        ]);
        const actions = el('div', { class: 'glyph-card-actions' });
        const use = el('button', { class: 'btn tiny', type: 'button', text: t('common.use') });
        use.addEventListener('click', () => openOutputPanel(item.source, item.label || record.char, { initialFont: item.font }));
        const cmp = el('button', { class: 'btn tiny', type: 'button', text: t('char.addCompare') });
        cmp.addEventListener('click', () => {
          const list = JSON.parse(storage.get('bnkc-compare', '[]') || '[]');
          list.push({ source: item.source, label: item.label || record.char, fontId: item.font || 'simsun', bold: !!item.bold });
          storage.set('bnkc-compare', JSON.stringify(list.slice(-8)));
          go('#/compare');
        });
        actions.append(use, cmp);
        grid.append(el('div', { class: 'glyph-card' }, [prev, meta, actions]));
      }
    } catch (err) {
      console.debug('public glyphs unavailable', err);
    }
  }
}

/* ---------------------------------------------------------------- help / about */
async function renderHelp(main) {
  main.innerHTML = `
    <div class="view container narrow">
      <div class="page-heading"><div class="eyebrow">${esc(t('nav.guide'))}</div><h1>${esc(t('help.title'))}</h1><p>${esc(t('help.lede'))}</p></div>
      <div class="page-body prose">${HELP[getLocale()] || HELP.en || HELP['zh-Hant']}</div>
    </div>`;
}

async function renderAbout(main) {
  let meta = null;
  try { meta = await loadMeta(); } catch {}
  const sources = meta?.sources || [];
  main.innerHTML = `
    <div class="view container narrow">
      <div class="page-heading"><div class="eyebrow">${esc(t('nav.about'))}</div><h1>${esc(t('about.title'))}</h1><p>${esc(t('about.lede'))}</p></div>
      <div class="page-body">
        <div class="prose">
          <h2>${esc(t('about.sources'))}</h2>
          <ul>
            ${sources.map((s) => `<li><strong>${esc(s.name)}</strong> — version ${esc(s.version)}. <a href="${esc(s.licenseUrl)}" target="_blank" rel="noopener">${esc(s.license)}</a> · <a href="${esc(s.url)}" target="_blank" rel="noopener">source</a></li>`).join('') || '<li>Unicode UCD · Unihan · CHISE/cjkvi IDS</li>'}
            <li><strong>hanzi-writer-data</strong> — ${esc(t('about.hanziData'))} <a href="https://github.com/chanind/hanzi-writer-data" target="_blank" rel="noopener">source</a></li>
            <li><strong>HanziLookupJS</strong> (handwriting recognition) — ${esc(t('about.hanzi'))} <a href="assets/vendor/HanziLookupJS-LICENSE-GPL-3.0.txt" target="_blank" rel="noopener">${esc(t('about.license'))}</a></li>
            <li><strong>Tesseract.js</strong> — ${esc(t('about.tesseract'))}</li>
            <li><strong>${esc(t('about.readings'))}</strong> — Unihan <code>kMandarin</code>, <code>kHanyuPinyin</code>, <code>kHangul</code>, <code>kVietnamese</code>; zhuyin derived locally at build time.</li>
            <li><strong>Fonts</strong> — ${esc(t('about.fonts'))}</li>
            <li><strong>Font coverage reference</strong> — ${esc(t('about.fontCoverage'))}</li>
          </ul>
          ${ABOUT_EXTRA[getLocale()] || ABOUT_EXTRA.en || ABOUT_EXTRA['zh-Hant']}
          <h2>${esc(t('about.indexStats'))}</h2>
          <div class="meta-grid">
            <div class="meta-cell"><dt>Unicode</dt><dd>${esc(meta?.unicodeVersion || '—')}</dd></div>
            <div class="meta-cell"><dt>${esc(t('about.characters'))}</dt><dd>${meta ? formatNumber(meta.counts.characters) : '—'}</dd></div>
            <div class="meta-cell"><dt>${esc(t('about.idsCount'))}</dt><dd>${meta ? formatNumber(meta.counts.withIds) : '—'}</dd></div>
            <div class="meta-cell"><dt>${esc(t('about.variantsCount'))}</dt><dd>${meta ? formatNumber(meta.counts.withVariants) : '—'}</dd></div>
            <div class="meta-cell"><dt>${esc(t('about.built'))}</dt><dd>${esc(meta?.generated?.slice(0, 10) || '—')}</dd></div>
          </div>
          <p class="hint" style="margin-top:18px">© ${new Date().getFullYear()} Wenxuan Xu · character.wenxuanxu.uk</p>
        </div>
      </div>
    </div>`;
}

/* ---------------------------------------------------------------- router */
const LAZY = {
  bang: () => import('./bang.js').then((m) => m.mount),
  image: () => import('./ocr.js').then((m) => m.mount),
  compare: () => import('./compare.js').then((m) => m.mount),
  library: () => import('./library.js').then((m) => m.mount)
};

const STUDIO_ALIASES = {
  build: 'compose',
  stroke: 'stroke',
  draw: 'stroke',
  handwrite: 'handwrite'
};

async function renderRoute() {
  const token = ++renderToken;
  const main = $('#main');
  const { path, sub, params } = parseHash();
  closeModal();
  currentPath = path;
  setActiveNav();
  document.querySelectorAll('details.language-menu[open]').forEach((d) => d.removeAttribute('open'));
  const mobile = document.querySelector('.nav-row');
  mobile?.classList.remove('is-open');
  document.querySelector('[data-menu-toggle]')?.setAttribute('aria-expanded', 'false');
  if (cleanup) { try { cleanup(); } catch {} cleanup = null; }
  window.scrollTo({ top: 0, behavior: 'instant' });
  document.title = `${routeTitle(path)} — Wenxuan Xu’s Character`;
  try {
    if (path === '' || path === 'home') await renderHome(main, params);
    else if (path === 'search') await renderSearch(main, params);
    else if (path === 'char') await renderChar(main, sub || params.get('cp'));
    else if (path === 'help') await renderHelp(main);
    else if (path === 'about') await renderAbout(main);
    else if (path === 'jinwen') {
      const mount = await import('./jinwen.js').then((m) => m.mount);
      if (token !== renderToken) return;
      cleanup = await mount(main, params, sub) || null;
    }
    else if (STUDIO_ALIASES[path]) {
      const q = new URLSearchParams(params);
      q.set('mode', STUDIO_ALIASES[path]);
      if (path === 'build') {
        if (sub) q.set('ids', decodeURIComponent(sub));
        if (params.get('seed')) q.set('seed', params.get('seed'));
      }
      history.replaceState(null, '', '#/?' + q.toString());
      await renderHome(main, q);
    } else if (LAZY[path]) {
      const loader = LAZY[path];
      const mount = await loader();
      if (token !== renderToken) return;
      cleanup = await mount(main, params) || null;
    } else {
      main.innerHTML = `<div class="view container"><div class="empty-state"><strong>404</strong>${esc(t('nav.home'))} · <a href="#/">${esc(t('common.back'))}</a></div></div>`;
    }
  } catch (err) {
    console.error(err);
    main.innerHTML = `<div class="view container"><div class="empty-state"><strong>${esc(t('error.generic'))}</strong><button class="btn" data-retry>${esc(t('common.retry'))}</button></div></div>`;
    main.querySelector('[data-retry]')?.addEventListener('click', renderRoute);
  }
}

async function boot() {
  initTheme();
  initI18n();
  buildNav();
  initMobileMenu();
  onLocaleChange(() => { buildNav(); applyStaticI18n(); renderRoute(); });
  onThemeChange(() => {});
  await ensureLocalFonts();
  ensureWebFont(preferredFont()).catch(() => {});
  if (location.hash === '') {
    history.replaceState(null, '', '#/');
  }
  await renderRoute();
  window.addEventListener('hashchange', renderRoute);
  if (!navigator.connection?.saveData) {
    const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 1200));
    idle(() => loadSearch().catch(() => {}));
  }
}

function initMobileMenu() {
  const btn = document.querySelector('[data-menu-toggle]');
  const row = document.querySelector('.nav-row');
  btn?.addEventListener('click', () => {
    const open = row.classList.toggle('is-open');
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
}

boot();
