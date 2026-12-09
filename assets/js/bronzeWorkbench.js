/*
 * 青銅金文拼合微調工作台 — 金文庫的四字範本（其・尊・侯・朕）以部件整字
 * 拼合成稿，載入造字工作台的筆畫編輯器（mountResultEditor）逐體微調；
 * 每字×每體分開保存於本機，可重設回範本，導出走 PNG／SVG 面板。
 */
import { confirmDialog } from './util.js';
import { getFontState } from './fonts.js';
import { mountResultEditor } from './glyphEditor.js';
import { openOutputPanel } from './outputModal.js';
import { BRONZE_BY_KEY, BRONZE_FONT_ORDER, BRONZE_FONT_LABEL, bronzeGlyph, buildBronzeModel } from './bronzePresets.js';

const EDIT_KEY = 'bnkc-bronze-edits-v1';

function readEdits() {
  try { return JSON.parse(localStorage.getItem(EDIT_KEY) || '{}') || {}; } catch { return {}; }
}

export function createBronzeWorkbench() {
  let edits = readEdits();
  let current = null;
  let currentFont = 'kaiti';
  let editor = null;
  let mountSeq = 0;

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
          <button class="btn small" type="button" data-bw-reset>重設範本</button>
          <button class="btn small" type="button" data-bw-export>導出</button>
          <button class="btn small primary" type="button" data-bw-close>完成</button>
        </div>
      </header>
      <div class="bw-stage">
        <div class="bw-host" data-bw-host></div>
        <aside class="bw-side">
          <span class="bw-side-face zg" data-bw-side-face></span>
          <div>左側為四體部件拼合稿，與造字工作台同一編輯器。底本為 ZKing 隸定字形。</div>
          <ul>
            <li>點選或框選筆畫拖動移動；四角手柄縮放，上方手柄旋轉。</li>
            <li>工具欄另有加筆畫、自由筆、切割、合併與加粗。</li>
            <li>方向鍵微移 1，Shift＋方向鍵 10；Ctrl+Z 撤銷。</li>
            <li>四體分別保存於本機；「重設範本」恢復預置槽位。</li>
            <li>首次使用請在提示中允許「本機字型存取」，以取真實字廓。</li>
          </ul>
        </aside>
      </div>
    </div>`;
  document.body.append(layer);

  const host = layer.querySelector('[data-bw-host]');

  function persistEdits() {
    try { localStorage.setItem(EDIT_KEY, JSON.stringify(edits)); } catch {}
  }

  function renderFonts() {
    const box = layer.querySelector('[data-bw-fonts]');
    box.innerHTML = '';
    for (const id of BRONZE_FONT_ORDER) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = BRONZE_FONT_LABEL[id];
      const st = getFontState(id);
      if (st && st.installed === false) b.title = '本機未偵測到此字體，將以備援字形預覽';
      b.classList.toggle('is-active', id === currentFont);
      b.addEventListener('click', () => switchFont(id));
      box.append(b);
    }
  }

  function paintHead() {
    const preset = BRONZE_BY_KEY.get(current);
    if (!preset) return;
    const face = bronzeGlyph(preset);
    layer.querySelector('[data-bw-face]').textContent = face;
    layer.querySelector('[data-bw-side-face]').textContent = face;
    layer.querySelector('[data-bw-title]').textContent = `${preset.name}　${preset.reading}`;
    layer.querySelector('[data-bw-code]').textContent = `U+${preset.cp.toString(16).toUpperCase()} · ${BRONZE_FONT_LABEL[currentFont]}`;
    layer.querySelector('[data-bw-parts]').textContent = `部件：${preset.parts}`;
    renderFonts();
  }

  function saveCurrent() {
    if (!editor || !current) return;
    try {
      const s = editor.getStrokes();
      if (!s) return;
      edits[current] = edits[current] || {};
      edits[current][currentFont] = s;
      persistEdits();
    } catch {}
  }

  function destroyEditor() {
    try { editor?.destroy?.(); } catch {}
    editor = null;
  }

  async function mountEditor() {
    const seq = ++mountSeq;
    destroyEditor();
    host.innerHTML = '<div class="bw-loading"><span class="spin-inline"></span>字廓分解中…</div>';
    const preset = BRONZE_BY_KEY.get(current);
    paintHead();
    let model;
    try { model = buildBronzeModel(current, currentFont); } catch (err) { console.error(err); return; }
    let inst = null;
    try {
      inst = await mountResultEditor({
        host,
        model,
        fontId: currentFont,
        bold: false,
        initialState: edits[current]?.[currentFont] || null,
        onExit: () => close(),
        onExport: (v) => openOutputPanel(
          { kind: 'vector', paths: v.paths, bounds: v.bounds, styleBaked: true },
          `金文拼合 · ${bronzeGlyph(preset)}（${BRONZE_FONT_LABEL[currentFont]}）`
        )
      });
    } catch (err) {
      console.error(err);
      host.innerHTML = '<div class="bw-loading">編輯器起動失敗：請使用 Chrome／Edge 並允許「本機字型存取」。</div>';
      return;
    }
    if (seq !== mountSeq) { try { inst.destroy(); } catch {} return; }
    editor = inst;
  }

  async function switchFont(id) {
    if (!current || id === currentFont) return;
    if (!BRONZE_FONT_ORDER.includes(id)) return;
    saveCurrent();
    currentFont = id;
    await mountEditor();
  }

  async function open(key, fontId) {
    const preset = BRONZE_BY_KEY.get(key);
    if (!preset) return false;
    current = key;
    currentFont = BRONZE_FONT_ORDER.includes(fontId) ? fontId : 'kaiti';
    layer.hidden = false;
    document.body.classList.add('bw-lock');
    await mountEditor();
    return true;
  }

  function close() {
    if (layer.hidden) return;
    saveCurrent();
    destroyEditor();
    mountSeq++;
    host.innerHTML = '';
    layer.hidden = true;
    document.body.classList.remove('bw-lock');
  }

  async function reset() {
    if (!current) return;
    const ok = await confirmDialog('重設為預置範本？本機對此字此體的微調將被清除。', { okText: '重設', cancelText: '取消' });
    if (!ok) return;
    if (edits[current]) {
      delete edits[current][currentFont];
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

  return { open, close, destroy, hasFontEdits: (key, fontId) => !!(edits[key] && edits[key][fontId]) };
}
