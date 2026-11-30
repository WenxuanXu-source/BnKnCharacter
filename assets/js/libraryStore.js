import { uid } from './util.js';
import { CONFIG } from './config.js';

const DB_NAME = 'bnkc-character';
const DB_VERSION = 1;
const STORE = 'glyphs';
const LS_KEY = 'bnkc-local-glyphs';
let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) { reject(new Error('IndexedDB unavailable')); return; }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
  return dbPromise;
}

function tx(mode) {
  return openDb().then((db) => db.transaction(STORE, mode).objectStore(STORE));
}

function lsAll() {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || '[]'); } catch { return []; }
}
function lsSave(list) {
  try { localStorage.setItem(LS_KEY, JSON.stringify(list)); } catch {}
}

export async function addGlyph(record) {
  const item = { ...record, id: record.id || uid('glyph'), createdAt: record.createdAt || new Date().toISOString() };
  try {
    const store = await tx('readwrite');
    await new Promise((resolve, reject) => {
      const req = store.put(item);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
    return item;
  } catch {
    const list = lsAll();
    list.unshift(item);
    lsSave(list.slice(0, 80));
    return item;
  }
}

export async function listGlyphs() {
  try {
    const store = await tx('readonly');
    return await new Promise((resolve, reject) => {
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')));
      req.onerror = () => reject(req.error);
    });
  } catch {
    return lsAll();
  }
}

export async function removeGlyph(id) {
  try {
    const store = await tx('readwrite');
    await new Promise((resolve, reject) => {
      const req = store.delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
    return;
  } catch {
    lsSave(lsAll().filter((g) => g.id !== id));
  }
}

export async function clearGlyphs() {
  try {
    const store = await tx('readwrite');
    await new Promise((resolve, reject) => {
      const req = store.clear();
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    lsSave([]);
  }
}

let publicCache = null;
let publicCacheAt = 0;

export async function loadPublicGlyphs({ force = false } = {}) {
  if (!force && publicCache && Date.now() - publicCacheAt < 10 * 60 * 1000) return publicCache;
  const out = [];
  try {
    const res = await fetch('data/public-glyphs.json', { cache: 'no-cache' });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) out.push(...data.map((x) => ({ ...x, origin: 'index' })));
    }
  } catch {}
  try {
    const approved = await loadApprovedIssues();
    for (const item of approved) {
      if (!out.some((x) => x.id === item.id)) out.push({ ...item, origin: 'issue' });
    }
  } catch {}
  publicCache = out;
  publicCacheAt = Date.now();
  return out;
}

async function loadApprovedIssues() {
  const repo = CONFIG.githubRepo;
  const url = `https://api.github.com/repos/${repo}/issues?state=all&labels=${encodeURIComponent(CONFIG.issueLabel)}&per_page=50`;
  const res = await fetch(url, { headers: { Accept: 'application/vnd.github+json' } });
  if (!res.ok) return [];
  const issues = await res.json();
  const out = [];
  for (const issue of issues) {
    if (issue.pull_request) continue;
    const body = issue.body || '';
    const m = body.match(/```json\s*([\s\S]*?)```/i);
    if (!m) continue;
    try {
      const data = JSON.parse(m[1]);
      if (!data || !data.source) continue;
      out.push({
        id: `issue-${issue.number}`,
        label: data.label || issue.title,
        source: data.source,
        options: data.options || {},
        preview: data.preview || '',
        unicode: data.unicode || '',
        ids: data.ids || '',
        font: data.font || '',
        bold: !!data.bold,
        createdAt: issue.created_at,
        submitter: issue.user?.login,
        origin: 'issue'
      });
    } catch {}
  }
  return out;
}

export function issueData(record) {
  const data = {
    label: record.label,
    source: record.source,
    options: record.options,
    unicode: record.unicode,
    ids: record.ids,
    font: record.font,
    bold: record.bold,
    preview: record.preview,
    submittedBy: 'anonymous'
  };
  const title = `[Glyph] ${record.label || record.unicode || 'Constructed glyph'}`;
  const body = [
    'This issue submits a glyph to the public candidate index of Wenxuan Xu’s Character.',
    '',
    '```json',
    JSON.stringify(data, null, 2),
    '```',
    '',
    'A maintainer will review the glyph and add it to `data/public-glyphs.json` with the `' + CONFIG.issueLabel + '` label.'
  ].join('\n');
  return { title, body, data, labels: CONFIG.issueLabel };
}

export function issueUrl(record, { includeBody = true } = {}) {
  const { title, body, labels } = issueData(record);
  const params = new URLSearchParams({ title, labels });
  if (includeBody && body.length < 6000) params.set('body', body);
  return `https://github.com/${CONFIG.githubRepo}/issues/new?${params.toString()}`;
}
