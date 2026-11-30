import { $, $$, el, esc, toast, copyText, svgIcon, cpHex, hexCp, isSingleChar, formatNumber, storage, openModal, confirmDialog, closeModal } from './util.js';
import { t, getLocale, initI18n, onLocaleChange, applyStaticI18n, fontLabel } from './i18n.js';
import { initTheme, onThemeChange } from './theme.js';
import { loadMeta, loadRadicals, loadSearch, searchChars, lookupCp, lookupChar, blockFor, blockById, detectMode, isLoaded, parseIds, nodeComplete, recordAt } from './data.js';
import { ensureLocalFonts, checkCoverage, FONTS, FONT_BY_ID, fontStack, fontStackCss, getFontState, enableExactFontAccess, clearCoverageCache, isExactEnabled, installedCount } from './fonts.js';
import { openOutputPanel } from './outputModal.js';
import { loadPublicGlyphs } from './libraryStore.js';
import { recordPreview } from './preview.js';
import { HELP, ABOUT_EXTRA } from './helpContent.js';

const NAV = [
  { key: 'search', path: 'search', hash: '#/search' },
  { key: 'build', path: 'build', hash: '#/build' },
  { key: 'stroke', path: 'stroke', hash: '#/stroke' },
  { key: 'draw', path: 'draw', hash: '#/draw' },
  { key: 'handwrite', path: 'handwrite', hash: '#/handwrite' },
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
  const active = path === 'char' ? 'search' : path === '' ? 'home' : path;
  $$('[data-primary-nav] a').forEach((a) => a.classList.toggle('is-active', a.dataset.nav === active));
}

function routeTitle(path) {
  const map = {
    '': 'home.tagline', search: 'nav.search', char: 'char.title', build: 'builder.title', stroke: 'stroke.title',
    draw: 'draw.title', handwrite: 'handwrite.title', image: 'image.title', compare: 'compare.title',
    library: 'library.title', help: 'help.title', about: 'about.title'
  };
  return t(map[path] || 'nav.home');
}

/* ---------------------------------------------------------------- home */
async function renderHome(main) {
  const toolList = [
    ['build', 'build', 'builder.title'], ['stroke', 'stroke', 'stroke.title'], ['draw', 'draw', 'draw.title'],
    ['handwrite', 'handwrite', 'handwrite.title'], ['image', 'image', 'image.title'], ['compare', 'compare', 'compare.title'],
    ['library', 'library', 'library.title'], ['help', 'help', 'guide']
  ];
  main.innerHTML = `
    <div class="view">
      <section class="home-hero">
        <div class="home-hero-inner">
          <div>
            <div class="plaque">
              <p class="plaque-name">Wenxuan Xu’s Character</p>
              <p class="plaque-domain">character.wenxuanxu.uk</p>
            </div>
            <h1 class="lede" style="margin-top:26px;color:var(--muted);font-family:var(--font-body)">${esc(t('home.tagline'))}</h1>
            <p class="lede">${esc(t('home.lede'))}</p>
            <form class="hero-search" data-hero-search>
              <div class="hero-search-bar">
                <input type="text" name="q" aria-label="${esc(t('search.query'))}" placeholder="${esc(t('home.searchPlaceholder'))}" autocomplete="off" spellcheck="false" />
                <select name="mode" aria-label="${esc(t('search.mode'))}">
                  <option value="auto">${esc(t('search.modeAuto'))}</option>
                  <option value="char">${esc(t('search.modeChar'))}</option>
                  <option value="cp">${esc(t('search.modeCp'))}</option>
                  <option value="ids">${esc(t('search.modeIds'))}</option>
                  <option value="component">${esc(t('search.modeComponent'))}</option>
                </select>
                <button type="submit">${esc(t('common.search'))}</button>
              </div>
              <div class="hero-links">
                <a href="#/search">${esc(t('home.advanced'))}</a>
                <a href="#/stroke">${esc(t('nav.stroke'))}</a>
                <a href="#/handwrite">${esc(t('nav.handwrite'))}</a>
                <a href="#/image">${esc(t('nav.image'))}</a>
                <a href="#/help">${esc(t('nav.guide'))}</a>
              </div>
            </form>
            <div class="stats-strip">
              <div class="stat-cell"><strong data-stat="chars">—</strong><span>${esc(t('home.statsCharacters'))}</span></div>
              <div class="stat-cell"><strong data-stat="ids">—</strong><span>${esc(t('home.statsIds'))}</span></div>
              <div class="stat-cell"><strong data-stat="blocks">—</strong><span>${esc(t('home.statsBlocks'))}</span></div>
              <div class="stat-cell"><strong data-stat="unicode">—</strong><span>Unicode</span></div>
            </div>
          </div>
          <aside class="frontispiece" aria-hidden="true">
            <div class="frontispiece-grid"></div>
            <div class="frontispiece-glyph">字</div>
            <div class="frontispiece-caption"><span>U+5B57 · ⿱宀子</span><span class="gold">character.wenxuanxu.uk</span></div>
          </aside>
        </div>
      </section>
      <div class="container">
        <section class="home-section">
          <div class="section-head">
            <div><div class="eyebrow">${esc(t('home.toolsTitle'))}</div><h2>${esc(t('home.toolsTitle'))}</h2><p>${esc(t('home.toolsLede'))}</p></div>
          </div>
          <div class="tool-grid">
            ${toolList.map(([icon, path, titleKey], i) => `
              <a class="tool-card" href="#/${path}">
                <span class="tc-index">${String(i + 1).padStart(2, '0')}</span>
                <svg class="tc-icon" viewBox="0 0 24 24" aria-hidden="true">${svgIcon(icon).replace(/^<svg[^>]*>|<\/svg>$/g, '')}</svg>
                <h3>${esc(t(titleKey))}</h3>
                <p>${esc(t('card.' + (path === 'help' ? 'guide' : path)))}</p>
                <span class="tc-go">${esc(t('common.open'))} →</span>
              </a>`).join('')}
          </div>
        </section>
        <div class="home-lower">
          <section>
            <div class="section-head"><div><div class="eyebrow">Unicode</div><h2>${esc(t('home.blocksTitle'))}</h2><p>${esc(t('home.blocksLede'))}</p></div></div>
            <div class="block-list" data-block-list><div class="hint">${esc(t('common.loading'))}</div></div>
          </section>
          <aside class="stack">
            <div class="notice"><strong>${esc(t('home.aboutTitle'))}</strong><br>${esc(t('home.aboutBody'))}</div>
            <div class="card card-pad stack-sm">
              <div class="eyebrow" style="margin-bottom:2px">${esc(t('home.workflowTitle'))}</div>
              <div class="hint">${esc(t('home.workflowBody'))}</div>
              <a class="btn small" href="#/help">${esc(t('home.readGuide'))}</a>
            </div>
          </aside>
        </div>
      </div>
    </div>
  `;
  main.querySelector('[data-hero-search]').addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const q = String(fd.get('q') || '').trim();
    const mode = String(fd.get('mode') || 'auto');
    go(`#/search?q=${encodeURIComponent(q)}&mode=${mode}`);
  });
  try {
    const meta = await loadMeta();
    const stat = (key) => main.querySelector(`[data-stat="${key}"]`);
    if (stat('chars')) stat('chars').textContent = formatNumber(meta.counts.characters);
    if (stat('ids')) stat('ids').textContent = formatNumber(meta.counts.withIds);
    if (stat('blocks')) stat('blocks').textContent = formatNumber(meta.counts.blocks);
    if (stat('unicode')) stat('unicode').textContent = meta.unicodeVersion;
    const list = main.querySelector('[data-block-list]');
    if (list) {
      list.innerHTML = '';
      for (const b of meta.blocks) {
        const a = el('a', { class: 'block-link', href: `#/search?block=${encodeURIComponent(b.id)}` }, [
          el('span', { text: b.name }),
          el('span', { text: formatNumber(b.count) })
        ]);
        list.append(a);
      }
    }
  } catch (err) {
    console.error(err);
    main.querySelector('[data-block-list]').innerHTML = `<div class="error-text">${esc(t('error.data'))}</div>`;
  }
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
      <div class="page-body prose">${HELP[getLocale()] || HELP['zh-Hant']}</div>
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
            <li><strong>HanziLookupJS</strong> (handwriting recognition) — ${esc(t('about.hanzi'))} <a href="assets/vendor/HanziLookupJS-LICENSE-GPL-3.0.txt" target="_blank" rel="noopener">${esc(t('about.license'))}</a></li>
            <li><strong>Tesseract.js</strong> — ${esc(t('about.tesseract'))}</li>
            <li><strong>Fonts</strong> — ${esc(t('about.fonts'))}</li>
            <li><strong>Font coverage reference</strong> — ${esc(t('about.fontCoverage'))}</li>
          </ul>
          ${ABOUT_EXTRA[getLocale()] || ABOUT_EXTRA['zh-Hant']}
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
  build: () => import('./builder.js').then((m) => m.mount),
  stroke: () => import('./stroke.js').then((m) => m.mount),
  draw: () => import('./draw.js').then((m) => m.mount),
  handwrite: () => import('./handwrite.js').then((m) => m.mount),
  image: () => import('./ocr.js').then((m) => m.mount),
  compare: () => import('./compare.js').then((m) => m.mount),
  library: () => import('./library.js').then((m) => m.mount)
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
    if (path === '' || path === 'home') await renderHome(main);
    else if (path === 'search') await renderSearch(main, params);
    else if (path === 'char') await renderChar(main, sub || params.get('cp'));
    else if (path === 'help') await renderHelp(main);
    else if (path === 'about') await renderAbout(main);
    else if (LAZY[path]) {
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
