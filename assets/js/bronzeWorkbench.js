/*
 * 青銅金文拼合微調工作台 — 金文庫四字範本（其・尊・侯・朕）以部件整字拼合成稿，
 * 或由大爆炸任一部件起卷自由拼字；部件庫抽屜可檢索 9,631 部件一鍵插入。
 * 載入造字工作台的筆畫編輯器逐體微調；每卷×每體分開保存於本機，
 * 可重設回範本，導出走 PNG／SVG 面板。
 */
import { confirmDialog, toast } from './util.js';
import { getFontState } from './fonts.js';
import { mountResultEditor } from './glyphEditor.js';
import { openOutputPanel } from './outputModal.js';
import { BRONZE_BY_KEY, BRONZE_BY_CP, BRONZE_FONT_ORDER, BRONZE_FONT_LABEL, bronzeGlyph, buildBronzeModel, buildPartModel } from './bronzePresets.js';
import { loadDrafts, draftFonts, buildDraftModel } from './bronzeDrafts.js';

const EDIT_KEY = 'bnkc-bronze-edits-v1';
const PARTS_URL = 'data/bronze-parts.json';
const CHUNK = 180;

function readEdits() {
  try { return JSON.parse(localStorage.getItem(EDIT_KEY) || '{}') || {}; } catch { return {}; }
}

const charKey = (ch) => 'char-' + ch.codePointAt(0).toString(16);

/* 大爆炸部件 × 四體可用性表（全站一份，首次開抽屜或起卷時取） */
let PARTS = null;
let PARTS_LOADING = null;
function loadParts() {
  if (PARTS) return Promise.resolve(PARTS);
  if (!PARTS_LOADING) {
    PARTS_LOADING = fetch(PARTS_URL, { cache: 'no-cache' }).then((r) => {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then((j) => {
      PARTS = {
        order: Array.isArray(j.order) ? j.order : BRONZE_FONT_ORDER,
        chars: [...String(j.chars || '')],
        freq: j.freq || [],
        masks: [...String(j.masks || '')].map((c) => parseInt(c, 16) || 0)
      };
      return PARTS;
    }).catch((err) => { PARTS_LOADING = null; throw err; });
  }
  return PARTS_LOADING;
}

export function createBronzeWorkbench() {
  let edits = readEdits();
  let doc = null;
  let currentFont = 'kaiti';
  let editor = null;
  let mountedKey = null;
  let mountSeq = 0;
  let inserting = false;

  const layer = document.createElement('div');
  layer.className = 'bw-overlay';
  layer.hidden = true;
  layer.innerHTML = `
    <div class="bw-shell" role="dialog" aria-modal="true" aria-label="金文拼合微調">
      <header class="bw-head">
        <span class="bw-head-face zg" data-bw-face></span>
        <div class="bw-head-copy">
          <strong data-bw-title></strong>
          <span data-bw-code></span>
          <small data-bw-parts></small>
        </div>
        <div class="bw-head-fonts" data-bw-fonts></div>
        <div class="bw-head-actions">
          <button class="btn small" type="button" data-bw-lib-toggle>部件庫</button>
          <button class="btn small" type="button" data-bw-reset>重設範本</button>
          <button class="btn small" type="button" data-bw-export>導出</button>
          <button class="btn small primary" type="button" data-bw-close>完成</button>
        </div>
      </header>
      <div class="bw-stage">
        <div class="bw-host" data-bw-host></div>
        <aside class="bw-side">
          <span class="bw-side-face zg" data-bw-side-face></span>
          <div>左側為部件拼合稿，與造字工作台同一編輯器。底本為 ZKing 隸定字形或大爆炸部件。</div>
          <ul>
            <li>點選或框選筆畫拖動移動；四角手柄縮放，上方手柄旋轉。</li>
            <li>「部件庫」檢索大爆炸 9,631 部件：點格子插入，點下方圓點指定字體。</li>
            <li>工具欄另有加筆畫、自由筆、切割、合併與加粗。</li>
            <li>方向鍵微移 1，Shift＋方向鍵 10；Ctrl+Z 撤銷。</li>
            <li>四體分別保存於本機；「重設範本」恢復預置槽位。</li>
            <li>首次使用請在提示中允許「本機字型存取」，以取真實字廓。</li>
          </ul>
        </aside>
        <aside class="bw-lib" data-bw-lib hidden>
          <div class="bw-lib-head">
            <h3>部件庫</h3>
            <span class="bw-lib-meta" data-bw-lib-meta>大爆炸 · 9,631 部件</span>
            <button class="bw-lib-close" type="button" data-bw-lib-close aria-label="關閉部件庫">×</button>
          </div>
          <div class="bw-lib-q-wrap">
            <input class="bw-lib-q" type="search" data-bw-lib-q placeholder="搜部件：字或碼位，如 酉、4e00" autocomplete="off" />
          </div>
          <div class="bw-lib-opts">
            <label><input type="checkbox" data-bw-lib-missing /> 含四體皆缺</label>
            <span data-bw-lib-found></span>
          </div>
          <div class="bw-lib-grid" data-bw-lib-grid></div>
          <div class="bw-lib-foot">點格子以當前字體插入（缺則自動換用可得字體）；點圓點指定楷／明／仿／黑。插後拖曳微調。</div>
        </aside>
      </div>
    </div>`;
  document.body.append(layer);

  const host = layer.querySelector('[data-bw-host]');
  const libEl = layer.querySelector('[data-bw-lib]');
  const libToggle = layer.querySelector('[data-bw-lib-toggle]');
  const libGrid = layer.querySelector('[data-bw-lib-grid]');
  const libMeta = layer.querySelector('[data-bw-lib-meta]');
  const libFound = layer.querySelector('[data-bw-lib-found]');
  const libQ = layer.querySelector('[data-bw-lib-q]');
  const libMissing = layer.querySelector('[data-bw-lib-missing]');

  /* ---------------------------------------------------------------- 本機保存 */
  function persistEdits() {
    try { localStorage.setItem(EDIT_KEY, JSON.stringify(edits)); } catch {}
  }

  function saveCurrent() {
    if (!editor || !mountedKey) return;
    try {
      const s = editor.getStrokes();
      if (!s) return;
      edits[mountedKey] = edits[mountedKey] || {};
      edits[mountedKey][currentFont] = s;
      persistEdits();
    } catch {}
  }

  /* ---------------------------------------------------------------- 標頭 */
  function renderFonts() {
    const box = layer.querySelector('[data-bw-fonts]');
    box.innerHTML = '';
    BRONZE_FONT_ORDER.forEach((id, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = BRONZE_FONT_LABEL[id];
      const uncovered = doc?.kind === 'draft' && !((doc.mask >> i) & 1);
      const st = getFontState(id);
      if (uncovered) b.title = `${BRONZE_FONT_LABEL[id]}缺此字構件，初稿不可用`;
      else if (st && st.installed === false) b.title = '本機未偵測到此字體，將以備援字形預覽';
      b.disabled = uncovered;
      b.classList.toggle('is-active', id === currentFont);
      b.addEventListener('click', () => switchFont(id));
      box.append(b);
    });
  }

  function faceOf() {
    if (!doc) return '';
    return doc.kind === 'preset' ? bronzeGlyph(BRONZE_BY_KEY.get(doc.key)) : doc.ch;
  }

  function paintHead() {
    if (!doc) return;
    const face = faceOf();
    layer.querySelector('[data-bw-face]').textContent = face;
    layer.querySelector('[data-bw-side-face]').textContent = face;
    const title = layer.querySelector('[data-bw-title]');
    const code = layer.querySelector('[data-bw-code]');
    const parts = layer.querySelector('[data-bw-parts]');
    const resetBtn = layer.querySelector('[data-bw-reset]');
    if (doc.kind === 'preset') {
      const preset = BRONZE_BY_KEY.get(doc.key);
      title.textContent = `${preset.name}　${preset.reading}`;
      code.textContent = `U+${preset.cp.toString(16).toUpperCase()} · ${BRONZE_FONT_LABEL[currentFont]}`;
      parts.textContent = `部件：${preset.parts}`;
      resetBtn.textContent = '重設範本';
    } else if (doc.kind === 'draft') {
      const cp = doc.ch.codePointAt(0).toString(16).toUpperCase();
      title.textContent = `${doc.gl}　拼合初稿`;
      code.textContent = `U+${cp} · ${BRONZE_FONT_LABEL[currentFont]} · 自動初稿`;
      parts.textContent = `通用字「${doc.gl}」推擬 ${doc.ids} · 可逐體微調`;
      resetBtn.textContent = '重設初稿';
    } else {
      const cp = doc.ch.codePointAt(0).toString(16).toUpperCase();
      title.textContent = `${doc.ch}　自由拼字`;
      code.textContent = `U+${cp} · ${BRONZE_FONT_LABEL[currentFont]} · 無自動初稿`;
      parts.textContent = '此字無通用字推擬，請以部件庫起拼';
      resetBtn.textContent = '清空重來';
    }
    renderFonts();
  }

  /* ---------------------------------------------------------------- 編輯器 */
  function destroyEditor() {
    try { editor?.destroy?.(); } catch {}
    editor = null;
    mountedKey = null;
  }

  async function mountEditor() {
    if (!doc) return;
    const seq = ++mountSeq;
    destroyEditor();
    host.innerHTML = '<div class="bw-loading"><span class="spin-inline"></span>字廓分解中…</div>';
    paintHead();
    const key = doc.key;
    let model;
    try {
      if (doc.kind === 'preset') model = buildBronzeModel(doc.key, currentFont);
      else if (doc.kind === 'draft') model = buildDraftModel(doc, currentFont);
      else if (doc.blank) model = { kind: 'ids', source: { kind: 'ids', ids: '' }, fontId: currentFont, bold: false, runs: [], leaves: [] };
      else model = buildPartModel(doc.ch, currentFont);
    } catch (err) {
      console.error(err);
      host.innerHTML = '<div class="bw-loading">範本載入失敗。</div>';
      return;
    }
    let inst = null;
    try {
      inst = await mountResultEditor({
        host,
        model,
        fontId: currentFont,
        bold: false,
        initialState: edits[key]?.[currentFont] || null,
        onExit: () => close(),
        onExport: (v) => openOutputPanel(
          { kind: 'vector', paths: v.paths, bounds: v.bounds, styleBaked: true },
          doc.kind === 'preset'
            ? `金文拼合 · ${faceOf()}（${BRONZE_FONT_LABEL[currentFont]}）`
            : doc.kind === 'draft'
              ? `金文拼合初稿 · ${doc.ch}（${BRONZE_FONT_LABEL[currentFont]}）`
              : `拼字 · ${doc.ch}（${BRONZE_FONT_LABEL[currentFont]}）`
        )
      });
    } catch (err) {
      console.error(err);
      host.innerHTML = '<div class="bw-loading">編輯器起動失敗：請使用 Chrome／Edge 並允許「本機字型存取」。</div>';
      return;
    }
    if (seq !== mountSeq || key !== doc?.key) { try { inst.destroy(); } catch {} return; }
    editor = inst;
    mountedKey = key;
  }

  function switchFont(id) {
    if (!doc || id === currentFont) return;
    if (!BRONZE_FONT_ORDER.includes(id)) return;
    if (doc.kind === 'draft') {
      const i = BRONZE_FONT_ORDER.indexOf(id);
      if (!((doc.mask >> i) & 1)) {
        toast(`${BRONZE_FONT_LABEL[id]}缺此字構件，初稿不可用`, 'error');
        return;
      }
    }
    saveCurrent();
    currentFont = id;
    mountEditor();
  }

  /* ---------------------------------------------------------------- 部件庫 */
  let partsView = [];
  let painted = 0;

  function maskIndex(fid) {
    return PARTS ? PARTS.order.indexOf(fid) : -1;
  }

  function maskOf(ch) {
    if (!PARTS) return -1;
    const i = PARTS.chars.indexOf(ch);
    return i < 0 ? -1 : PARTS.masks[i];
  }

  function hasBit(mask, fid) {
    const i = maskIndex(fid);
    return i >= 0 && (mask >> i) & 1;
  }

  function pickFont(ch) {
    if (!PARTS) return currentFont;
    const m = maskOf(ch);
    if (m <= 0) return null;
    if (hasBit(m, currentFont)) return currentFont;
    return BRONZE_FONT_ORDER.find((f) => hasBit(m, f)) || null;
  }

  async function insertPart(ch, fontId) {
    if (!editor || inserting || !doc) return;
    const fid = fontId || pickFont(ch);
    if (!fid) { toast(`四體皆無「${ch}」字形，未能插入`, 'error'); return; }
    inserting = true;
    try {
      const r = await editor.insertGlyph(ch, fid);
      if (!r) toast('取形失敗：請允許「本機字型存取」後重試', 'error');
      else toast(`已插入「${ch}」· ${BRONZE_FONT_LABEL[fid]}，可直接拖曳微調`);
    } catch (err) {
      console.error(err);
      toast('插入失敗', 'error');
    } finally {
      inserting = false;
    }
  }

  function rebuildParts() {
    if (!PARTS) return;
    const q = libQ.value.trim().toLowerCase();
    const showMissing = libMissing.checked;
    const hexQ = q.replace(/^u\+?/, '');
    const lookHex = /^[0-9a-f]{2,6}$/.test(hexQ);
    const idxs = [];
    for (let i = 0; i < PARTS.chars.length; i++) {
      const ch = PARTS.chars[i];
      const m = PARTS.masks[i];
      if (!showMissing && !m) continue;
      if (q) {
        const hit = ch === q || (lookHex && ch.codePointAt(0).toString(16).includes(hexQ));
        if (!hit) continue;
      }
      idxs.push(i);
    }
    idxs.sort((a, b) => (PARTS.freq[b] || 0) - (PARTS.freq[a] || 0));
    partsView = idxs;
    painted = 0;
    libGrid.innerHTML = '';
    libGrid.scrollTop = 0;
    libFound.textContent = `命中 ${idxs.length.toLocaleString()} 目`;
    paintChunk();
  }

  function tileOf(i) {
    const ch = PARTS.chars[i];
    const m = PARTS.masks[i];
    const cp = ch.codePointAt(0).toString(16).toUpperCase();
    const tile = document.createElement('div');
    tile.className = 'bw-lib-tile' + (m ? '' : ' is-nofont');
    tile.tabIndex = 0;
    tile.setAttribute('role', 'button');
    const names = BRONZE_FONT_ORDER.filter((f) => hasBit(m, f)).map((f) => BRONZE_FONT_LABEL[f]).join('／');
    tile.title = `${ch} · U+${cp}${names ? ' · ' + names : ' · 四體皆無'}`;
    const g = document.createElement('span');
    g.className = 'g';
    g.textContent = ch;
    const dots = document.createElement('span');
    dots.className = 'dots';
    for (const fid of BRONZE_FONT_ORDER) {
      const d = document.createElement('button');
      d.type = 'button';
      d.className = 'dot' + (hasBit(m, fid) ? ' on' : ' off');
      d.title = hasBit(m, fid) ? `以${BRONZE_FONT_LABEL[fid]}插入` : `${BRONZE_FONT_LABEL[fid]}無此形`;
      if (hasBit(m, fid)) {
        d.addEventListener('click', (e) => {
          e.stopPropagation();
          insertPart(ch, fid);
        });
      }
      dots.append(d);
    }
    tile.append(g, dots);
    if (m) {
      tile.addEventListener('click', () => insertPart(ch, null));
      tile.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); insertPart(ch, null); }
      });
    }
    return tile;
  }

  function paintChunk() {
    if (painted >= partsView.length) return;
    const end = Math.min(painted + CHUNK, partsView.length);
    const frag = document.createDocumentFragment();
    for (let k = painted; k < end; k++) frag.append(tileOf(partsView[k]));
    libGrid.append(frag);
    painted = end;
    if (!partsView.length) {
      libGrid.innerHTML = '<div class="bw-lib-empty">無相符部件。</div>';
    }
  }

  async function openLib() {
    libEl.hidden = false;
    libToggle.classList.add('is-on');
    libGrid.innerHTML = '<div class="bw-lib-empty">部件庫載入中…</div>';
    try {
      await loadParts();
    } catch (err) {
      console.error(err);
      libGrid.innerHTML = '<div class="bw-lib-empty">部件庫裝載失敗，請重試。</div>';
      return;
    }
    libMeta.textContent = `大爆炸 · ${PARTS.chars.length.toLocaleString()} 部件`;
    rebuildParts();
  }

  function closeLib() {
    libEl.hidden = true;
    libToggle.classList.remove('is-on');
  }

  libToggle.addEventListener('click', () => { if (libEl.hidden) openLib(); else closeLib(); });
  layer.querySelector('[data-bw-lib-close]').addEventListener('click', () => closeLib());
  libQ.addEventListener('input', rebuildParts);
  libMissing.addEventListener('change', rebuildParts);
  libGrid.addEventListener('scroll', () => {
    if (libGrid.scrollTop + libGrid.clientHeight > libGrid.scrollHeight - 320) paintChunk();
  });

  /* ---------------------------------------------------------------- 開合 */
  async function show(fontId) {
    saveCurrent();
    currentFont = BRONZE_FONT_ORDER.includes(fontId) ? fontId : 'kaiti';
    closeLib();
    layer.hidden = false;
    document.body.classList.add('bw-lock');
    await mountEditor();
  }

  async function open(key, fontId) {
    if (!BRONZE_BY_KEY.has(key)) return false;
    doc = { kind: 'preset', key };
    await show(fontId);
    return true;
  }

  async function openChar(ch, fontId) {
    if (!ch) return false;
    const preset = BRONZE_BY_CP.get(ch.codePointAt(0));
    if (preset) return open(preset.key, fontId);
    const cp = ch.codePointAt(0);
    const rare = (cp >= 0xAC00 && cp <= 0xD7AF) || (cp >= 0xA960 && cp <= 0xA97F) || (cp >= 0xE000 && cp <= 0xF8FF);
    let drafts = null;
    if (rare) {
      try { drafts = await loadDrafts(); } catch (err) { console.error(err); }
    }
    const draft = drafts?.byChar.get(ch) || null;
    if (draft) {
      const covered = draftFonts(draft, drafts.order);
      const fid = covered.includes(fontId) ? fontId : (covered[0] || 'kaiti');
      doc = { kind: 'draft', key: charKey(ch), ch, gl: draft.gl, ids: draft.ids, mask: draft.mask, order: drafts.order };
      await show(fid);
    } else if (rare) {
      doc = { kind: 'char', key: charKey(ch), ch, blank: true };
      await show(fontId);
    } else {
      doc = { kind: 'char', key: charKey(ch), ch };
      let fid = fontId;
      if (!BRONZE_FONT_ORDER.includes(fid)) {
        try { await loadParts(); } catch {}
        fid = pickFont(ch) || 'kaiti';
      }
      await show(fid);
    }
    return true;
  }

  function close() {
    if (layer.hidden) return;
    saveCurrent();
    destroyEditor();
    mountSeq++;
    host.innerHTML = '';
    closeLib();
    layer.hidden = true;
    document.body.classList.remove('bw-lock');
  }

  async function reset() {
    if (!doc) return;
    const text = doc.kind === 'preset'
      ? '重設為預置範本？本機對此字此體的微調（含部件庫插入）將被清除。'
      : doc.kind === 'draft'
        ? `重設為「${doc.gl}」自動初稿？本機對此字此體的微調與插入將被清除。`
        : doc.blank
          ? `清空「${doc.ch}」的拼字稿？本機已插入的部件將被清除。`
          : `重設為起始部件「${doc.ch}」？本機對此字此體的微調與插入將被清除。`;
    const ok = await confirmDialog(text, { okText: '重設', cancelText: '取消' });
    if (!ok) return;
    destroyEditor();
    mountSeq++;
    if (edits[doc.key]) {
      delete edits[doc.key][currentFont];
      if (!Object.keys(edits[doc.key]).length) delete edits[doc.key];
      persistEdits();
    }
    await mountEditor();
  }

  layer.querySelector('[data-bw-close]').addEventListener('click', close);
  layer.querySelector('[data-bw-reset]').addEventListener('click', reset);
  layer.querySelector('[data-bw-export]').addEventListener('click', () => {
    if (!editor) return;
    try { editor.exportNow(); } catch (err) { console.error(err); }
  });
  layer.addEventListener('pointerdown', (e) => {
    if (e.target === layer) close();
  });

  function destroy() {
    close();
    destroyEditor();
    layer.remove();
  }

  return { open, openChar, close, destroy, hasFontEdits: (key, fontId) => !!(edits[key] && edits[key][fontId]) };
}
