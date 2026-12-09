/* 金文庫 — 隸定金文生僻字檢索（ZKing 字庫），字形碼 zw- 與 bi.wenxuanxu.uk 互通 */
import { $, el, esc, toast, copyText, formatNumber } from './util.js';
import { t } from './i18n.js';
import { BRONZE_PRESETS, BRONZE_BY_KEY, BRONZE_BY_CP, BRONZE_FONT_ORDER, BRONZE_FONT_LABEL, bronzeGlyph } from './bronzePresets.js';
import { loadDrafts, draftFonts, buildDraftModel } from './bronzeDrafts.js';
import { renderModelToCanvas } from './glyph.js';
import { ensureWebFont } from './fonts.js';

const BI = 'https://bi.wenxuanxu.uk';
let DATA = null;
let LOADING = null;
let injected = false;

function ensureCss() {
  if (injected) return;
  injected = true;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = 'assets/css/jinwen.css?v=20261209c';
  document.head.append(link);
}

function load() {
  if (DATA) return Promise.resolve(DATA);
  if (LOADING) return LOADING;
  LOADING = fetch('data/jinwen.json').then((r) => r.json()).then((j) => {
    DATA = j;
    return j;
  }).catch((e) => { LOADING = null; throw e; });
  return LOADING;
}

const codeOf = (ch) => 'zw-' + ch.codePointAt(0).toString(16).toLowerCase();
const isRare = (ch) => {
  const cp = ch.codePointAt(0);
  return (cp >= 0xAC00 && cp <= 0xD7AF) || (cp >= 0xA960 && cp <= 0xA97F) || (cp >= 0xE000 && cp <= 0xF8FF);
};

export async function mount(main, params, sub) {
  ensureCss();
  main.innerHTML = `
    <div class="view container">
      <div class="page-heading">
        <div class="eyebrow">${esc(t('nav.jinwen'))} · ZKing</div>
        <h1>金文庫</h1>
        <p>商周金文隸定字 ${formatNumber(6536)} 目。可按拼音、通用字、筆畫碼、碼位檢索；每字可生字形碼 <code style="font-family:var(--font-mono);font-size:.9em">zw-</code>，貼入 <a href="${BI}" target="_blank" rel="noopener">Wenxuan Xu&#8217;s Bronze Inscriptions</a> 即可顯示與檢索。</p>
      </div>
      <div class="page-body">
        <div class="jw-bar">
          <label class="jw-field">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/></svg>
            <input id="jwq" type="search" placeholder="拼音 xie／通用字 侯／筆畫碼 ajmk／碼位 b0fb／或直接貼字形" autocomplete="off" spellcheck="false">
          </label>
          <div class="jw-code-box"><span>CODE</span><input id="jwcode" placeholder="zw-b0fb" spellcheck="false"></div>
        </div>
        <p class="jw-hint">貼入 <b>zw-＋十六進制碼位</b> 即定位該字；在銘文網站所見鎏金色生僻字，其碼亦可在此查得。組字、近形檢索請用 <a href="#/search">漢字檢索</a> 與 <a href="#/">動態組字</a>。</p>
        <section class="bw-hero" aria-label="四體拼合微調">
          <div class="bw-hero-head">
            <div class="eyebrow">四體拼合 · ZKing 隸定</div>
            <h2>生僻字四體拼合稿</h2>
            <p>以四體字庫的部件整字拼合成稿（楷體・細明體・仿宋・黑體），與造字工作台同一編輯器，可就地微調筆畫並導出 PNG／SVG。四範本為逐字校訂；全庫其餘生僻字依通用字結構自動起稿，可逐字微調。</p>
            <p class="jw-draft-note" id="jwDraftNote" hidden></p>
          </div>
          <div class="bw-cards" id="jwCompose"></div>
        </section>
        <div id="jwDetail"></div>
        <div class="jw-toolbar">
          <button class="jw-chip" id="jwDraftChip" type="button" hidden>拼合初稿 <b id="jwDraftChipN"></b></button>
          <span class="jw-toolbar-note" id="jwToolbarNote" hidden>初稿以通用字 IDS 推擬，與金文原形或有出入</span>
        </div>
        <div class="jw-count" id="jwCount"></div>
        <div class="jw-grid" id="jwGrid"></div>
        <button class="btn jw-more" id="jwMore" hidden type="button">載入更多</button>
      </div>
    </div>
  `;
  const qEl = $('#jwq', main), codeEl = $('#jwcode', main);
  const grid = $('#jwGrid', main), more = $('#jwMore', main), countEl = $('#jwCount', main), detailEl = $('#jwDetail', main);
  const chipEl = $('#jwDraftChip', main), chipN = $('#jwDraftChipN', main), noteEl = $('#jwDraftNote', main), toolbarNote = $('#jwToolbarNote', main);
  let rows = [];
  let limit = 240;
  let filtered = [];
  let byChar = new Map();
  let workbench = null;
  let DRAFTS = null;
  let draftsOnly = false;
  let detailSeq = 0;

  async function ensureWorkbench() {
    if (!workbench) {
      const { createBronzeWorkbench } = await import('./bronzeWorkbench.js');
      workbench = createBronzeWorkbench();
    }
    return workbench;
  }

  async function openCompose(key, fontId) {
    if (!BRONZE_BY_KEY.has(key)) return;
    try {
      await (await ensureWorkbench()).open(key, fontId || 'kaiti');
    } catch (err) {
      console.error('compose workbench failed', err);
      toast('拼合工作台未能啟動', 'error');
    }
  }

  async function openCharCompose(ch) {
    try {
      await (await ensureWorkbench()).openChar(ch);
    } catch (err) {
      console.error('compose workbench failed', err);
      toast('拼合工作台未能啟動', 'error');
    }
  }

  const composeEl = $('#jwCompose', main);
  if (composeEl) {
    const frag = document.createDocumentFragment();
    for (const p of BRONZE_PRESETS) {
      const b = el('button', { class: 'bw-card', type: 'button', title: `拼合微調 ${p.name}` });
      b.innerHTML = `
        <span class="zg">${esc(bronzeGlyph(p))}</span>
        <span class="bw-card-copy">
          <strong>${esc(p.name)}</strong><em>${esc(p.reading)}</em>
          <small>zw-${p.key} · U+${p.cp.toString(16).toUpperCase()} · 楷明仿黑</small>
        </span>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 20h4L20 8l-4-4L4 16v4Z"/></svg>`;
      b.addEventListener('click', () => openCompose(p.key));
      frag.append(b);
    }
    composeEl.append(frag);
  }

  try {
    const j = await load();
    rows = j.chars || [];
    byChar = new Map(rows.map((r) => [r[0], r]));
  } catch {
    grid.innerHTML = '<div class="jw-empty">字庫裝載失敗，請重試。</div>';
    return;
  }

  try {
    DRAFTS = await loadDrafts();
  } catch (err) {
    console.warn('bronze drafts unavailable', err);
  }
  if (DRAFTS) {
    const n = DRAFTS.byChar.size;
    chipN.textContent = formatNumber(n);
    chipEl.hidden = false;
    toolbarNote.hidden = false;
    noteEl.hidden = false;
    noteEl.textContent = `全庫自動初稿 ${formatNumber(n)} 字；其餘 ${formatNumber(Math.max(0, DRAFTS.total - n))} 字無通用字推擬（或構件缺於四體），可在工作台自由拼字。`;
  }

  function rowMeta(r) {
    if (r[3]) return { cls: 'm gl', txt: r[3].split(',').slice(0, 2).join('／') };
    if (r[1]) return { cls: 'm', txt: r[1].split(',')[0] };
    return { cls: 'm', txt: r[0].codePointAt(0).toString(16) };
  }
  function cell(r) {
    const meta = rowMeta(r);
    const hasDraft = !!(DRAFTS && DRAFTS.byChar.has(r[0]));
    const b = el('button', { class: 'jw-cell' + (hasDraft ? ' has-draft' : ''), type: 'button', title: codeOf(r[0]) + (hasDraft ? ' · 有拼合初稿' : '') });
    b.innerHTML = `<span class="g">${esc(r[0])}</span><span class="${meta.cls}">${esc(meta.txt)}</span>${hasDraft ? '<span class="jw-dot" aria-hidden="true"></span>' : ''}`;
    b.addEventListener('click', () => showDetail(r[0], true));
    return b;
  }
  function draftFilter(list) {
    if (!draftsOnly || !DRAFTS) return list;
    return list.filter((r) => DRAFTS.byChar.has(r[0]));
  }
  function paint(append) {
    const n = Math.min(limit, filtered.length);
    const start = append ? grid.childElementCount : 0;
    if (!append) grid.innerHTML = '';
    const frag = document.createDocumentFragment();
    for (let i = start; i < n; i++) frag.append(cell(filtered[i]));
    grid.append(frag);
    more.hidden = n >= filtered.length;
    more.textContent = `載入更多（${formatNumber(n)} / ${formatNumber(filtered.length)}）`;
    countEl.textContent = filtered.length ? `共 ${formatNumber(filtered.length)} 目` : '';
  }
  function apply(q) {
    q = (q || '').trim();
    limit = 240;
    if (!q) { filtered = draftFilter(rows); paint(false); return; }
    const lq = q.toLowerCase();
    const m = /^zw-([0-9a-f]{2,6})$/i.exec(q);
    if (m) {
      const ch = String.fromCodePoint(parseInt(m[1], 16));
      showDetail(ch, false);
      filtered = draftFilter(rows.filter((r) => r[0] === ch));
      paint(false);
      return;
    }
    if (q.length === 1 && isRare(q)) {
      showDetail(q, false);
      filtered = draftFilter(rows.filter((r) => r[0] === q));
      paint(false);
      return;
    }
    if (/^[0-9a-f]{4,5}$/i.test(lq)) {
      filtered = draftFilter(rows.filter((r) => r[0].codePointAt(0).toString(16) === lq));
      if (filtered.length) { showDetail(filtered[0][0], false); paint(false); return; }
    }
    filtered = draftFilter(rows.filter((r) => {
      const py = (r[1] || '').toLowerCase(), st = (r[2] || '').toLowerCase(), gl = r[3] || '';
      if (/^[a-z]{1,6}\+?$/.test(lq)) {
        return py.split(',').some((x) => x.startsWith(lq)) || st.split(',').some((x) => x.startsWith(lq));
      }
      if (gl && gl.indexOf(q) !== -1) return true;
      return py.split(',').some((x) => x.startsWith(lq)) || st.split(',').some((x) => x.startsWith(lq));
    }));
    paint(false);
  }
  function showDetail(ch, scroll) {
    const seq = ++detailSeq;
    const r = byChar.get(ch);
    if (!r) {
      detailEl.innerHTML = `<div class="jw-detail"><div class="jw-detail-glyph zg">${esc(ch)}</div><div><h2>字庫未收</h2><p class="jw-gl">此碼位不在 6,536 目金文隸定字內。若字形出自組字工作台，可先於 <a href="#/">動態組字</a> 檢視。」</p></div></div>`;
      return;
    }
    const py = r[1] ? r[1].split(',').filter(Boolean) : [];
    const gl = r[3] ? r[3].split(',').filter(Boolean) : [];
    const st = r[2] ? r[2].split(',').filter((x) => x && x !== 'zzzz') : [];
    const code = codeOf(r[0]);
    const hex = r[0].codePointAt(0).toString(16);
    const preset = BRONZE_BY_CP.get(r[0].codePointAt(0));
    const draft = !preset && DRAFTS ? DRAFTS.byChar.get(r[0]) || null : null;
    let draftHtml = '';
    if (!preset && DRAFTS) {
      draftHtml = draft
        ? `<div class="jw-draft" data-draft="${esc(draft.hex)}">
            <div class="jw-draft-head">
              <strong>四體拼合初稿</strong>
              <span>通用字「${esc(draft.gl)}」推擬 <code>${esc(draft.ids)}</code></span>
              <button class="btn tiny primary" type="button" data-compose-char>拼合微調…</button>
            </div>
            <div class="jw-draft-grid" data-draft-grid>
              ${BRONZE_FONT_ORDER.map((f) => `<div class="jw-draft-cell" data-f="${f}"><div class="jw-draft-face"><span class="jw-draft-miss">…</span></div><span class="jw-draft-label">${BRONZE_FONT_LABEL[f]}</span></div>`).join('')}
            </div>
            <p class="jw-draft-note">初稿只擬槽位，與金文原形或有出入；可在工作台逐體微調後導出 PNG／SVG。</p>
          </div>`
        : `<div class="jw-draft is-none">
            <div class="jw-draft-head">
              <strong>拼合稿</strong>
              <span>此字無通用字推擬（或構件缺於四體），暫無自動初稿。</span>
              <button class="btn tiny" type="button" data-compose-char>自由拼字…</button>
            </div>
          </div>`;
    }
    detailEl.innerHTML = `
      <div class="jw-detail">
        <div class="jw-detail-glyph zg">${esc(r[0])}</div>
        <div>
          <h2>${gl.length ? esc(gl.join('、')) : '隸定字'}</h2>
          ${py.length ? `<div class="jw-py">${py.map(esc).join(' · ')}</div>` : ''}
          ${gl.length ? `<div class="jw-gl">通作 <b>${gl.map(esc).join('、')}</b></div>` : ''}
          <div class="jw-meta">碼位 U+${hex.toUpperCase()} · 銘文網站出現 ${formatNumber(r[4] || 0)} 次${st.length ? ' · 筆畫碼 ' + esc(st.join('／')) : ''}</div>
          <div class="jw-actions">
            ${preset ? `<button class="btn tiny primary" type="button" data-compose-detail="${preset.key}">拼合微調…</button>` : ''}
            <button class="jw-codechip" type="button" data-copy-code>${code}<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="11" height="11" rx="1"/><path d="M5 15V4h11"/></svg></button>
            <a class="btn tiny" href="${BI}/#/browse?q=${encodeURIComponent(code)}&mode=glyph" target="_blank" rel="noopener">檢索銘文</a>
            <a class="btn tiny" href="${BI}/#/browse?q=${encodeURIComponent(hex)}&mode=all" target="_blank" rel="noopener" title="不限字形碼">全文檢索…</a>
          </div>
        </div>
        ${draftHtml}
      </div>`;
    const copyBtn = detailEl.querySelector('[data-copy-code]');
    copyBtn?.addEventListener('click', async () => {
      const ok = await copyText(code);
      toast(ok ? `已複製 ${code}` : '複製失敗', ok ? 'success' : 'error');
    });
    detailEl.querySelector('[data-compose-detail]')?.addEventListener('click', (e) => {
      openCompose(e.currentTarget.dataset.composeDetail);
    });
    detailEl.querySelector('[data-compose-char]')?.addEventListener('click', () => {
      openCharCompose(r[0]);
    });
    if (draft) paintDraftBlock(draft, seq);
    if (scroll) detailEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function paintDraftBlock(draft, seq) {
    const grid = detailEl.querySelector('[data-draft-grid]');
    if (!grid) return;
    const covered = new Set(draftFonts(draft, DRAFTS.order));
    for (const fid of BRONZE_FONT_ORDER) {
      const face = grid.querySelector(`[data-f="${fid}"] .jw-draft-face`);
      if (!face) continue;
      if (!covered.has(fid)) {
        face.innerHTML = '<span class="jw-draft-miss">缺構件</span>';
        face.closest('.jw-draft-cell')?.classList.add('is-miss');
        continue;
      }
      try {
        await ensureWebFont(fid).catch(() => false);
        if (seq !== detailSeq) return;
        const model = buildDraftModel(draft, fid);
        const { canvas } = renderModelToCanvas(model, {
          sidePx: 296, transparent: false, background: '#ffffff', fill: '#171310', fitMode: 'em'
        });
        canvas.className = 'jw-draft-canvas';
        if (seq !== detailSeq) return;
        face.replaceChildren(canvas);
      } catch (err) {
        console.warn('draft render failed', fid, err);
        face.innerHTML = '<span class="jw-draft-miss">成形失敗</span>';
      }
    }
  }
  more.addEventListener('click', () => { limit += 480; paint(true); });
  chipEl.addEventListener('click', () => {
    draftsOnly = !draftsOnly;
    chipEl.classList.toggle('is-on', draftsOnly);
    apply(qEl.value);
  });
  let deb;
  qEl.addEventListener('input', () => {
    clearTimeout(deb);
    deb = setTimeout(() => apply(qEl.value), 200);
  });
  codeEl.addEventListener('input', () => {
    const v = codeEl.value.trim();
    if (/^zw-[0-9a-f]{2,6}$/i.test(v)) {
      apply(v);
    }
  });
  apply('');
  const deep = sub || params.get('glyph');
  if (deep) {
    let ch = null;
    if (/^[0-9a-f]{2,6}$/i.test(deep)) {
      try { ch = String.fromCodePoint(parseInt(deep, 16)); } catch {}
    } else if (deep.startsWith('zw-')) {
      ch = String.fromCodePoint(parseInt(deep.slice(3), 16));
    } else if ([...deep].length === 1) {
      ch = deep;
    }
    if (ch) { qEl.value = codeOf(ch); apply(codeOf(ch)); showDetail(ch, false); }
  }
  const compose = params.get('compose');
  if (compose && BRONZE_BY_KEY.has(compose)) openCompose(compose, params.get('font'));

  return () => {
    try { workbench?.destroy(); } catch {}
    workbench = null;
  };
}
