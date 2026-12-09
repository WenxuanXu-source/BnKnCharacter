import { storage } from './util.js';

export const FONTS = [
  { id: 'simhei', family: 'SimHei', aliases: ['SimHei', '黑体', '黑體'], zh: '黑體', en: 'SimHei', ja: 'ゴシック', web: 'BNK Hei' },
  { id: 'simsun', family: 'SimSun', aliases: ['SimSun', '宋体', '宋體', 'NSimSun'], zh: '宋體', en: 'SimSun', ja: '宋体', web: 'BNK Song' },
  { id: 'kaiti', family: 'KaiTi', aliases: ['KaiTi', '楷体', '楷體', 'KaiTi_GB2312'], zh: '楷體', en: 'KaiTi', ja: '楷書', web: 'BNK Kai' },
  { id: 'fangsong', family: 'FangSong', aliases: ['FangSong', '仿宋', 'FangSong_GB2312'], zh: '仿宋', en: 'FangSong', ja: '仿宋', web: 'BNK Fang' },
  { id: 'pmingliu', family: 'PMingLiU', aliases: ['PMingLiU', '新細明體', '新细明体', 'MingLiU', '細明體', '细明体'], zh: '細明體', en: 'PMingLiU', ja: '細明体', web: 'BNK Ming' }
];
export const FONT_BY_ID = new Map(FONTS.map((f) => [f.id, f]));

// Web subsets of the five faces, hosted by bi.wenxuanxu.uk (the bronze site
// builds its five-typeface plates from the same sources). Everyone gets the
// five styles even without the system fonts installed; the stack keeps the
// local family after the web subset so rare glyphs fall back gracefully.
const WEB_FONTS = {
  simhei: { family: 'BNK Hei', url: 'https://bi.wenxuanxu.uk/fonts/web/hei.woff2' },
  simsun: { family: 'BNK Song', url: 'https://bi.wenxuanxu.uk/fonts/web/song.woff2' },
  kaiti: { family: 'BNK Kai', url: 'https://bi.wenxuanxu.uk/fonts/web/kai.woff2' },
  fangsong: { family: 'BNK Fang', url: 'https://bi.wenxuanxu.uk/fonts/web/fang.woff2' },
  pmingliu: { family: 'BNK Ming', url: 'https://bi.wenxuanxu.uk/fonts/web/ming.woff2' }
};
const webFaces = new Map();
const webPending = new Map();

export function ensureWebFont(id) {
  const meta = WEB_FONTS[id];
  if (!meta || typeof FontFace === 'undefined' || typeof document === 'undefined') return Promise.resolve(false);
  const cached = webPending.get(id);
  if (cached) return cached;
  const promise = (async () => {
    try {
      let face = webFaces.get(id);
      if (!face) {
        face = new FontFace(meta.family, `url("${meta.url}")`, { display: 'swap' });
        document.fonts.add(face);
        webFaces.set(id, face);
      }
      if (face.status !== 'loaded') await face.load();
      webPending.delete(id);
      const st = internal.get(id);
      if (st && !st.webLoaded) {
        st.webLoaded = true;
        document.dispatchEvent(new CustomEvent('bnkc-fontload', { detail: { id } }));
      }
      return true;
    } catch {
      webPending.delete(id);
      return false;
    }
  })();
  webPending.set(id, promise);
  return promise;
}

const internal = new Map();
FONTS.forEach((f) => internal.set(f.id, {
  id: f.id,
  installed: false,
  loadedName: null,
  webLoaded: false,
  exact: null,
  coverage: new Map(),
  pending: new Map()
}));

let localFontsPromise = null;
let exactEnabled = false;
let localFontList = null;
let coverageTable = null;
let coverageTablePromise = null;

function loadCoverageTable() {
  if (coverageTablePromise) return coverageTablePromise;
  coverageTablePromise = fetch('data/font-coverage.json', { cache: 'no-cache' })
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => { coverageTable = data; return data; })
    .catch(() => null);
  return coverageTablePromise;
}

function tableCovers(fontId, cp) {
  const entry = coverageTable?.fonts?.[fontId];
  if (!entry || !Array.isArray(entry.ranges)) return null;
  const r = entry.ranges;
  let lo = 0, hi = r.length / 2 - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cp < r[mid * 2]) hi = mid - 1;
    else if (cp > r[mid * 2 + 1]) lo = mid + 1;
    else return true;
  }
  return false;
}

export function getFontState(id) { return internal.get(id); }
export function isExactEnabled() { return exactEnabled && !!localFontList; }

export function fontStack(id, fallback = 'serif') {
  const f = FONT_BY_ID.get(id);
  const st = internal.get(id);
  if (!f) return fallback;
  const web = f.web ? `, "${f.web}"` : '';
  if (st?.loadedName) return `"${st.loadedName}"${web}, "${f.family}", ${fallback}`;
  return `${f.web ? `"${f.web}", ` : ''}"${f.family}", ${fallback}`;
}
export function fontStackCss(id, fallback = 'serif') {
  const f = FONT_BY_ID.get(id);
  const st = internal.get(id);
  if (!f) return fallback;
  const web = f.web ? `, '${f.web}'` : '';
  if (st?.loadedName) return `'${st.loadedName}'${web}, '${f.family}', ${fallback}`;
  return `${f.web ? `'${f.web}', ` : ''}'${f.family}', ${fallback}`;
}
export function canvasFont(id, px, bold = false) { return `${bold ? '700' : '400'} ${px}px ${fontStack(id, 'serif')}`; }

async function loadFace(font) {
  for (const alias of font.aliases) {
    try {
      const ff = new FontFace(`BnKnLocal-${font.id}`, `local("${alias}")`);
      await ff.load();
      document.fonts.add(ff);
      return ff.family.replace(/^"|"$/g, '');
    } catch {}
  }
  return null;
}

function familyAvailable(font) {
  try {
    const target = rasterize('木', `68px "${font.family}", serif`);
    const ref = rasterize('木', '68px "BnKnSentinelMissingFamily", serif');
    if (!target.ink) return false;
    const d = signatureDiff(target, ref);
    return d.diff > 12 || d.width > 0.5;
  } catch {
    return false;
  }
}

export async function ensureLocalFonts() {
  if (localFontsPromise) return localFontsPromise;
  localFontsPromise = (async () => {
    await loadCoverageTable();
    for (const f of FONTS) {
      const st = internal.get(f.id);
      const loaded = await loadFace(f);
      // FontFace(local()) can fail while the family is still usable through
      // normal CSS font fallback (and vice versa), so probe the family too.
      // The web subset makes every face "installed" for visitors as well.
      st.installed = !!loaded || familyAvailable(f) || !!f.web;
      st.loadedName = loaded || `BnKnLocal-${f.id}`;
    }
    try { await document.fonts.ready; } catch {}
    return FONTS.map((f) => ({ id: f.id, installed: internal.get(f.id).installed }));
  })();
  return localFontsPromise;
}

/* ---------------------------------------------------------------- exact coverage */
function normalizeFamily(name) {
  return String(name || '').toLowerCase().replace(/[\s\-_]/g, '');
}

export async function enableExactFontAccess() {
  if (exactEnabled && localFontList) return localFontList;
  if (typeof window.queryLocalFonts !== 'function') {
    throw new Error('Local Font Access API is not available in this browser. Use Chrome or Edge on a secure origin.');
  }
  const list = await window.queryLocalFonts();
  localFontList = list;
  exactEnabled = true;
  return list;
}

function readTag(dv, off) {
  return String.fromCharCode(dv.getUint8(off), dv.getUint8(off + 1), dv.getUint8(off + 2), dv.getUint8(off + 3));
}

function parseCmapTable(dv, cmapOff, set) {
  try {
    const n = dv.getUint16(cmapOff + 2);
    for (let i = 0; i < n; i++) {
      const rec = cmapOff + 4 + i * 8;
      const platform = dv.getUint16(rec);
      const encoding = dv.getUint16(rec + 2);
      const subOff = cmapOff + dv.getUint32(rec + 4);
      if (!(platform === 3 && (encoding === 1 || encoding === 10)) && !(platform === 0)) continue;
      const format = dv.getUint16(subOff);
      if (format === 4) parseFormat4(dv, subOff, set);
      else if (format === 12) parseFormat12(dv, subOff, set, false);
      else if (format === 13) parseFormat12(dv, subOff, set, true);
      else if (format === 0) {
        for (let c = 0; c < 256; c++) if (dv.getUint8(subOff + 6 + c)) set.add(c);
      }
    }
  } catch {}
}

function parseFormat4(dv, off, set) {
  const segX2 = dv.getUint16(off + 6);
  const seg = segX2 / 2;
  const endOff = off + 14;
  const startOff = endOff + segX2 + 2;
  const deltaOff = startOff + segX2;
  const rangeOff = deltaOff + segX2;
  for (let i = 0; i < seg; i++) {
    const end = dv.getUint16(endOff + i * 2);
    const start = dv.getUint16(startOff + i * 2);
    const delta = dv.getInt16(deltaOff + i * 2);
    const ro = dv.getUint16(rangeOff + i * 2);
    if (start === 0xffff) continue;
    for (let c = start; c <= end; c++) {
      let gid;
      if (ro === 0) gid = (c + delta) & 0xffff;
      else {
        const gi = rangeOff + i * 2 + ro + (c - start) * 2;
        if (gi + 2 > dv.byteLength) continue;
        gid = dv.getUint16(gi);
        if (gid !== 0) gid = (gid + delta) & 0xffff;
      }
      if (gid !== 0) set.add(c);
    }
  }
}

function parseFormat12(dv, off, set, is13) {
  const n = dv.getUint32(off + 12);
  for (let i = 0; i < n; i++) {
    const g = off + 16 + i * 12;
    const start = dv.getUint32(g);
    const end = dv.getUint32(g + 4);
    const gid = dv.getUint32(g + 8);
    if (end - start > 0x110000) continue;
    if (is13) { if (gid !== 0) set.add(start); }
    else for (let c = start; c <= end; c++) if (gid + (c - start) !== 0) set.add(c);
  }
}

function parseFontBuffer(buffer) {
  const set = new Set();
  const dv = new DataView(buffer);
  if (dv.byteLength < 12) return set;
  const tag = readTag(dv, 0);
  const offsets = [];
  if (tag === 'ttcf') {
    const num = dv.getUint32(8);
    for (let i = 0; i < Math.min(num, 64); i++) offsets.push(dv.getUint32(12 + i * 4));
  } else offsets.push(0);
  for (const base of offsets) {
    try {
      const numTables = dv.getUint16(base + 4);
      for (let i = 0; i < numTables; i++) {
        const rec = base + 12 + i * 16;
        const t = readTag(dv, rec);
        if (t === 'cmap') {
          const off = dv.getUint32(rec + 8);
          const len = dv.getUint32(rec + 12);
          if (off + len <= dv.byteLength) parseCmapTable(dv, off, set);
        }
      }
    } catch {}
  }
  return set;
}

function findFontData(list, font) {
  const names = new Set(font.aliases.map(normalizeFamily));
  const candidates = list.filter((fd) => names.has(normalizeFamily(fd.family)) || names.has(normalizeFamily(fd.fullName)) || names.has(normalizeFamily(fd.postscriptName)));
  if (!candidates.length) return null;
  candidates.sort((a, b) => {
    const ar = /regular|normal/i.test(a.style) ? 0 : 1;
    const br = /regular|normal/i.test(b.style) ? 0 : 1;
    return ar - br;
  });
  return candidates[0];
}

async function exactCoverage(fontId, cp) {
  if (!exactEnabled || !localFontList) return null;
  const font = FONT_BY_ID.get(fontId);
  const st = internal.get(fontId);
  if (!st.exact) {
    const fd = findFontData(localFontList, font);
    if (!fd) { st.exact = new Set(); return st.exact; }
    try {
      const blob = await fd.blob();
      const buf = await blob.arrayBuffer();
      st.exact = parseFontBuffer(buf);
    } catch {
      st.exact = null;
      return null;
    }
  }
  return st.exact.has(cp);
}

/* ---------------------------------------------------------------- approximate coverage */
const probe = { canvas: null, ctx: null };
function probeCtx() {
  if (!probe.ctx) {
    probe.canvas = document.createElement('canvas');
    probe.canvas.width = 88;
    probe.canvas.height = 88;
    probe.ctx = probe.canvas.getContext('2d', { willReadFrequently: true });
  }
  return probe.ctx;
}

function rasterize(char, font, size = 68) {
  const ctx = probeCtx();
  const { width, height } = probe.canvas;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#000';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = font;
  ctx.fillText(char, width / 2, height / 2 + 2);
  const data = ctx.getImageData(0, 0, width, height).data;
  const sig = new Uint8Array((width * height));
  let ink = 0;
  for (let i = 0; i < sig.length; i++) {
    const a = data[i * 4 + 3];
    sig[i] = a;
    if (a > 32) ink++;
  }
  const m = ctx.measureText(char);
  return { sig, ink, width: m.width };
}

function signatureDiff(a, b) {
  let diff = 0;
  for (let i = 0; i < a.sig.length; i++) {
    if (Math.abs(a.sig[i] - b.sig[i]) > 40) diff++;
  }
  return { diff, width: Math.abs(a.width - b.width) };
}

async function approxCoverage(fontId, ch) {
  const st = internal.get(fontId);
  if (!st.installed) return false;
  await ensureWebFont(fontId);
  if (st.inkProbe === undefined) st.inkProbe = new Map();
  if (st.inkProbe.has(ch)) return st.inkProbe.get(ch);
  const targetFont = canvasFont(fontId, 68, false);
  const target = rasterize(ch, targetFont);
  if (target.ink === 0) { st.inkProbe.set(ch, false); return false; }
  // A deliberately absent family forces the same system fallback that the
  // tested font would use if it lacked the glyph. If the bitmaps are identical,
  // the tested font did not contribute a glyph.
  const ref = rasterize(ch, '68px "BnKnSentinelMissingFamily", serif');
  const d = signatureDiff(target, ref);
  const covered = target.ink > 0 && (d.diff > 12 || d.width > 0.5);
  st.inkProbe.set(ch, covered);
  return covered;
}

export async function checkCoverage(fontId, ch) {
  const cp = ch.codePointAt(0);
  const st = internal.get(fontId);
  if (!st.installed) return { state: 'absent', fontId, ch, exact: false };
  if (st.coverage.has(ch)) return st.coverage.get(ch);
  if (st.pending.has(ch)) return st.pending.get(ch);
  const promise = (async () => {
    const exact = await exactCoverage(fontId, cp);
    let covered;
    let source;
    if (exact != null) { covered = exact; source = 'exact'; }
    else {
      // Probe before trusting the reference table: the table describes the
      // full system fonts, but the webfont subsets shipped to visitors are
      // smaller, so only the rendered result is authoritative.
      let probed = null;
      try { probed = await approxCoverage(fontId, ch); } catch { probed = null; }
      if (probed != null) { covered = probed; source = 'estimated'; }
      else {
        const table = tableCovers(fontId, cp);
        covered = table === true;
        source = 'reference';
      }
    }
    const result = { state: covered ? 'covered' : 'missing', fontId, ch, exact: source === 'exact', source };
    st.coverage.set(ch, result);
    st.pending.delete(ch);
    return result;
  })();
  st.pending.set(ch, promise);
  return promise;
}

export async function checkAllFonts(ch) {
  return Promise.all(FONTS.map((f) => checkCoverage(f.id, ch)));
}

export function clearCoverageCache() {
  for (const st of internal.values()) {
    st.coverage.clear();
    st.pending.clear();
    st.inkProbe = undefined;
    st.exact = null;
  }
}

export function installedCount() {
  return FONTS.filter((f) => internal.get(f.id).installed).length;
}

/* ---------------------------------------------------------------- font choice persistence */
export function rememberFontChoice(id) {
  if (FONT_BY_ID.has(id)) storage.set('bnkc-font', id);
}
export function preferredFont() {
  const saved = storage.get('bnkc-font', 'simsun');
  return FONT_BY_ID.has(saved) ? saved : 'simsun';
}
