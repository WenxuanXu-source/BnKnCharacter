/*
 * 金文庫自動拼合初稿 — 以通用字 IDS 為 2,372 個生僻字起稿。
 * 初稿只是槽位草擬（與金文原形或有出入），在拼合工作台逐體微調後方為定稿。
 */
import { buildIdsModel } from './glyph.js';
import { BRONZE_FONT_ORDER } from './bronzePresets.js';

let DATA = null;
let LOADING = null;

export function loadDrafts() {
  if (DATA) return Promise.resolve(DATA);
  if (!LOADING) {
    LOADING = fetch('data/bronze-drafts.json').then((r) => {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then((j) => {
      const order = Array.isArray(j.order) && j.order.length ? j.order : BRONZE_FONT_ORDER;
      const byChar = new Map();
      for (const hex of Object.keys(j.chars || {})) {
        const [gl, ids, maskHex] = j.chars[hex];
        let ch;
        try { ch = String.fromCodePoint(parseInt(hex, 16)); } catch { continue; }
        byChar.set(ch, { hex, gl, ids, mask: parseInt(maskHex, 16) || 0 });
      }
      DATA = { order, byChar, stats: j.stats || {}, total: j.total || 0 };
      return DATA;
    }).catch((err) => { LOADING = null; throw err; });
  }
  return LOADING;
}

export function draftFonts(draft, order = BRONZE_FONT_ORDER) {
  return order.filter((f, i) => draft && ((draft.mask >> i) & 1));
}

export function buildDraftModel(draft, fontId) {
  return buildIdsModel(draft.ids, { fontId, bold: false });
}
