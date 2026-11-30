import { cpHex, hexCp, isSingleChar } from './util.js';

export const IDC = [
  { op: '⿰', arity: 2, layout: 'lr' },
  { op: '⿱', arity: 2, layout: 'tb' },
  { op: '⿲', arity: 3, layout: 'lr3' },
  { op: '⿳', arity: 3, layout: 'tb3' },
  { op: '⿴', arity: 2, layout: 'surround', pos: 'center' },
  { op: '⿵', arity: 2, layout: 'surround', pos: 'bottom' },
  { op: '⿶', arity: 2, layout: 'surround', pos: 'top' },
  { op: '⿷', arity: 2, layout: 'surround', pos: 'right' },
  { op: '⿸', arity: 2, layout: 'surround', pos: 'bottom-right' },
  { op: '⿹', arity: 2, layout: 'surround', pos: 'bottom-left' },
  { op: '⿺', arity: 2, layout: 'surround', pos: 'top-right' },
  { op: '⿻', arity: 2, layout: 'overlay' },
  { op: '⿼', arity: 2, layout: 'surround', pos: 'left' },
  { op: '⿽', arity: 2, layout: 'surround', pos: 'top-left' },
  { op: '⿾', arity: 1, layout: 'mirror' },
  { op: '⿿', arity: 1, layout: 'rotate' }
];
export const IDC_BY_OP = new Map(IDC.map((x) => [x.op, x]));
export const IDC_RE = /[\u2FF0-\u2FFF]/;

const DS = '\u001f';

const state = {
  meta: null,
  search: null,
  searchPromise: null,
  radicalList: null,
  componentList: null,
  variants: null,
  cpToIndex: null,
  componentIndex: null,
  blocks: null
};

async function fetchJson(rel) {
  const res = await fetch(rel, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${rel}`);
  return res.json();
}

export async function loadMeta() {
  if (!state.meta) state.meta = await fetchJson('data/meta.json');
  return state.meta;
}
export async function loadRadicals() {
  if (!state.radicalList) state.radicalList = await fetchJson('data/radicals.json');
  return state.radicalList;
}
export async function loadComponents() {
  if (!state.componentList) state.componentList = await fetchJson('data/components.json');
  return state.componentList;
}
export async function loadVariants() {
  if (!state.variants) state.variants = await fetchJson('data/variants.json');
  return state.variants;
}

export function loadSearch() {
  if (state.search) return Promise.resolve(state.search);
  if (state.searchPromise) return state.searchPromise;
  state.searchPromise = (async () => {
    const raw = await fetchJson('data/search.json');
    const ids = raw.ids ? raw.ids.split(DS) : [];
    const cpToIndex = new Map();
    for (let i = 0; i < raw.cps.length; i++) cpToIndex.set(raw.cps[i], i);
    state.search = {
      cps: raw.cps,
      rad: raw.rad,
      strokes: raw.strokes,
      ids,
      cpToIndex
    };
    state.blocks = null;
    state.componentIndex = null;
    return state.search;
  })().catch((err) => {
    state.searchPromise = null;
    throw err;
  });
  return state.searchPromise;
}

export function isLoaded() { return !!state.search; }
export function metaLoaded() { return state.meta; }

export function blockFor(cp) {
  const blocks = state.meta?.blocks || [];
  for (const b of blocks) if (cp >= b.start && cp <= b.end) return b;
  return null;
}
export function blockById(id) {
  return (state.meta?.blocks || []).find((b) => b.id === id) || null;
}

export function recordAt(i) {
  const s = state.search;
  if (!s || i == null || i < 0 || i >= s.cps.length) return null;
  return {
    index: i,
    cp: s.cps[i],
    char: String.fromCodePoint(s.cps[i]),
    cpText: cpHex(s.cps[i]),
    radical: s.rad[i] || null,
    strokes: s.strokes[i] || null,
    ids: s.ids[i] || '',
    block: blockFor(s.cps[i])
  };
}

export function lookupChar(ch) {
  if ([...ch].length !== 1) return null;
  const cp = ch.codePointAt(0);
  if (!state.search) return null;
  const idx = state.search.cpToIndex.get(cp);
  return idx == null ? null : recordAt(idx);
}
export function lookupCp(cp) {
  if (!state.search) return null;
  const idx = state.search.cpToIndex.get(cp);
  return idx == null ? null : recordAt(idx);
}

/* ---------------------------------------------------------------- IDS tree */
export function makeLeaf(ch) { return { type: 'leaf', ch }; }
export function makeOp(op, children) { return { type: 'op', op, children }; }
export function emptyNode(info) { return { type: 'op', op: info.op, children: Array.from({ length: info.arity }, () => null) }; }

export function parseIds(text) {
  const chars = [...String(text || '').replace(/\s+/g, '')];
  let pos = 0;
  function parse() {
    if (pos >= chars.length) return null;
    const ch = chars[pos++];
    const info = IDC_BY_OP.get(ch);
    if (!info) return makeLeaf(ch);
    const children = [];
    for (let i = 0; i < info.arity; i++) {
      const child = parse();
      if (!child) return null;
      children.push(child);
    }
    return makeOp(ch, children);
  }
  const node = parse();
  if (!node || pos !== chars.length) return null;
  return node;
}

export function serializeIds(node) {
  if (!node) return '';
  if (node.type === 'leaf') return node.ch || '';
  return node.op + node.children.map(serializeIds).join('');
}

export function nodeComplete(node) {
  if (!node) return false;
  if (node.type === 'leaf') return !!node.ch;
  const info = IDC_BY_OP.get(node.op);
  if (!info || node.children.length !== info.arity) return false;
  return node.children.every(nodeComplete);
}

export function countFilled(node) {
  if (!node) return 0;
  if (node.type === 'leaf') return node.ch ? 1 : 0;
  return node.children.reduce((n, c) => n + countFilled(c), 0);
}

export function leafChars(node, out = []) {
  if (!node) return out;
  if (node.type === 'leaf') { if (node.ch) out.push(node.ch); return out; }
  node.children.forEach((c) => leafChars(c, out));
  return out;
}

export function topLeafChars(node) {
  if (!node) return [];
  if (node.type === 'leaf') return node.ch ? [node.ch] : [];
  return node.children.flatMap((c) => c?.type === 'leaf' && c.ch ? [c.ch] : []);
}

export function nodeAt(root, path) {
  let node = root;
  for (const i of path) {
    if (!node || node.type !== 'op') return null;
    node = node.children[i];
  }
  return node;
}

export function setNodeAt(root, path, value) {
  if (!path.length) return value;
  const clone = structuredClone(root);
  let node = clone;
  for (let i = 0; i < path.length - 1; i++) {
    node = node.children[path[i]];
    if (!node) return clone;
  }
  node.children[path[path.length - 1]] = value;
  return clone;
}

export function findFirstEmpty(node, path = []) {
  if (!node) return path;
  if (node.type === 'leaf') return node.ch ? null : path;
  const info = IDC_BY_OP.get(node.op);
  for (let i = 0; i < info.arity; i++) {
    const child = node.children[i];
    if (!child) return [...path, i];
    const found = findFirstEmpty(child, [...path, i]);
    if (found) return found;
  }
  return null;
}

export function analyzeIds(text) {
  const node = parseIds(text);
  if (!node) return { valid: false, node: null, leaves: [], ops: [] };
  const leaves = [...new Set(leafChars(node))];
  const ops = [];
  (function walk(n) {
    if (n.type === 'op') { ops.push(n.op); n.children.forEach(walk); }
  })(node);
  return { valid: true, complete: nodeComplete(node), node, leaves, ops };
}

/* ---------------------------------------------------------------- component index */
function ensureComponentIndex() {
  if (state.componentIndex || !state.search) return state.componentIndex;
  const all = new Map();
  const top = new Map();
  const s = state.search;
  for (let i = 0; i < s.ids.length; i++) {
    const ids = s.ids[i];
    if (!ids) continue;
    const node = parseIds(ids);
    if (!node) continue;
    const allSet = new Set(leafChars(node));
    const topSet = new Set(topLeafChars(node));
    for (const c of allSet) {
      let arr = all.get(c);
      if (!arr) { arr = []; all.set(c, arr); }
      arr.push(i);
    }
    for (const c of topSet) {
      let arr = top.get(c);
      if (!arr) { arr = []; top.set(c, arr); }
      arr.push(i);
    }
  }
  state.componentIndex = { all, top };
  return state.componentIndex;
}

/* ---------------------------------------------------------------- search */
export function detectMode(query) {
  const q = String(query || '').trim();
  if (!q) return 'char';
  if (/^(U\+|0x)?[0-9a-f]{4,6}$/i.test(q) && (/[a-f]/i.test(q) || /^(U\+|0x)/i.test(q))) return 'cp';
  if (IDC_RE.test(q)) return 'ids';
  if (/^\d{1,3}$/.test(q)) return 'strokes';
  if (isSingleChar(q)) return 'char';
  return 'component';
}

export function searchChars(opts) {
  const s = state.search;
  if (!s) return { total: 0, indices: [], mode: opts.mode };
  const mode = opts.mode && opts.mode !== 'auto' ? opts.mode : detectMode(opts.query);
  const q = String(opts.query || '').trim();
  const rad = opts.radical ? Number(opts.radical) : 0;
  const strokes = opts.strokes ? Number(opts.strokes) : 0;
  const block = opts.block || '';
  let indices = null;

  if (mode === 'char' && q) {
    indices = [];
    for (const ch of q.replace(/\s+/g, '')) {
      const rec = lookupChar(ch);
      if (rec) indices.push(rec.index);
    }
  } else if (mode === 'cp' && q) {
    indices = [];
    for (const part of q.split(/[\s,;]+/)) {
      const cp = /^U\+/i.test(part) ? hexCp(part) : (/^0x/i.test(part) ? hexCp(part) : (isSingleChar(part) ? part.codePointAt(0) : hexCp(part)));
      if (cp != null) { const rec = lookupCp(cp); if (rec) indices.push(rec.index); }
    }
  } else if (mode === 'ids' && q) {
    indices = [];
    const norm = q.replace(/\s+/g, '');
    const parsed = parseIds(norm);
    const canon = parsed ? serializeIds(parsed) : '';
    for (let i = 0; i < s.ids.length; i++) {
      const ids = s.ids[i];
      if (!ids) continue;
      if (ids === norm || (canon && ids === canon) || ids.includes(norm)) indices.push(i);
    }
  } else if (mode === 'component' && q) {
    const components = [...new Set([...q.replace(/\s+/g, '')])].filter((c) => c && !IDC_RE.test(c));
    const idx = ensureComponentIndex();
    const map = opts.recursive ? idx.all : idx.top;
    if (components.length) {
      let lists = components.map((c) => map.get(c)).filter(Boolean);
      if (lists.length !== components.length) indices = [];
      else {
        lists = lists.sort((a, b) => a.length - b.length);
        indices = lists[0].filter((i) => lists.every((l) => l.includes(i)));
      }
    } else indices = [];
  } else if (mode === 'radical' && rad) {
    indices = [];
    for (let i = 0; i < s.rad.length; i++) if (s.rad[i] === rad) indices.push(i);
  } else if (mode === 'strokes' && strokes) {
    indices = [];
    for (let i = 0; i < s.strokes.length; i++) if (s.strokes[i] === strokes) indices.push(i);
  }

  if (indices == null) {
    indices = [];
    for (let i = 0; i < s.cps.length; i++) {
      if (mode === 'radical' && rad && s.rad[i] !== rad) continue;
      if (mode === 'strokes' && strokes && s.strokes[i] !== strokes) continue;
      indices.push(i);
    }
  }

  if (rad && mode !== 'radical') indices = indices.filter((i) => s.rad[i] === rad);
  if (strokes && mode !== 'strokes') indices = indices.filter((i) => s.strokes[i] === strokes);
  if (block) {
    const b = blockById(block);
    if (b) indices = indices.filter((i) => s.cps[i] >= b.start && s.cps[i] <= b.end);
  }
  indices.sort((a, b) => s.cps[a] - s.cps[b]);
  return { total: indices.length, indices, mode };
}

export function randomChar() {
  const sample = ['永','龍','鬱','龘','𪚥','字','文','學','書','形','聲','鼎','龜','一','龠'];
  return sample[Math.floor(Math.random() * sample.length)];
}

export function componentCandidates(query, limit = 120) {
  const q = String(query || '').trim();
  if (!q) return [];
  const ql = q.toLowerCase();
  const out = [];
  const seen = new Set();
  const matches = (ch, text) => {
    if (!ch) return false;
    const cp = cpHex(ch.codePointAt(0)).toLowerCase();
    return ch.includes(q) || cp === ql || cp.includes(ql) || (text && text.toLowerCase().includes(ql));
  };
  const add = (ch, meta = '', text = '') => {
    if (!ch || seen.has(ch) || out.length >= limit) return;
    if (!matches(ch, `${meta} ${text}`)) return;
    seen.add(ch);
    out.push({ ch, meta });
  };
  const comps = state.componentList;
  if (comps) {
    for (const ch of [...comps.common, ...comps.rare]) add(ch, '', '');
    for (const s of comps.strokes || []) add(s.c, s.name, s.name);
  }
  const rads = state.radicalList || [];
  for (const r of rads) add(r.glyph, 'R' + r.n, r.name);
  if (state.search) {
    const cp = ql.startsWith('u+') || ql.startsWith('0x') ? hexCp(q) : null;
    if (cp != null) { const rec = lookupCp(cp); if (rec) add(rec.char, rec.cpText, ''); }
    if (isSingleChar(q)) {
      add(q, cpHex(q.codePointAt(0)), '');
      const rec = lookupChar(q);
      if (rec?.ids) {
        const node = parseIds(rec.ids);
        if (node) leafChars(node).slice(0, 16).forEach((c) => add(c, '', ''));
      }
    }
  }
  return out;
}
