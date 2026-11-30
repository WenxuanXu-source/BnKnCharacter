export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value == null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'html') node.innerHTML = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value);
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of [].concat(children)) {
    if (child == null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
export function escAttr(value) { return esc(value); }
export function escapeXml(value) { return esc(value); }

export function debounce(fn, delay = 160) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

export function throttle(fn, delay = 60) {
  let last = 0;
  let timer;
  return (...args) => {
    const now = Date.now();
    if (now - last >= delay) { last = now; fn(...args); }
    else { clearTimeout(timer); timer = setTimeout(() => { last = Date.now(); fn(...args); }, delay - (now - last)); }
  };
}

export const storage = {
  get(key, fallback = null) {
    try { const v = localStorage.getItem(key); return v == null ? fallback : v; } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, value); } catch {}
  },
  remove(key) { try { localStorage.removeItem(key); } catch {} }
};

export function cpHex(cp) { return 'U+' + cp.toString(16).toUpperCase().padStart(4, '0'); }
export function cpFromChar(ch) { return ch.codePointAt(0); }
export function charFromCp(cp) { return String.fromCodePoint(cp); }
export function hexCp(hex) {
  const clean = String(hex).trim().replace(/^U\+/i, '').replace(/^0x/i, '');
  if (!/^[0-9a-fA-F]{1,6}$/.test(clean)) return null;
  const cp = parseInt(clean, 16);
  return cp >= 0 && cp <= 0x10FFFF ? cp : null;
}
export function isSingleChar(text) {
  return [...text].length === 1;
}
export function uid(prefix = 'g') {
  return prefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}
export function clamp(n, min, max) { return Math.min(max, Math.max(min, n)); }
export function round(n, digits = 2) { const p = 10 ** digits; return Math.round(n * p) / p; }
export function sanitizeFilename(name, fallback = 'glyph') {
  const cleaned = String(name || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim().slice(0, 60);
  return cleaned || fallback;
}
export function bytesLabel(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}
export function formatNumber(n) {
  return new Intl.NumberFormat().format(n);
}
export function pct(v) { return `${Math.round(v * 100)}%`; }

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = el('textarea', { style: 'position:fixed;left:-9999px;top:0' });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch {}
    ta.remove();
    return ok;
  }
}

export function toast(message, type = 'info', timeout = 3400) {
  const stack = $('#toastStack');
  if (!stack) return;
  const item = el('div', { class: `toast ${type}`, role: 'status' }, message);
  stack.append(item);
  setTimeout(() => {
    item.style.opacity = '0';
    item.style.transform = 'translateY(5px)';
    item.style.transition = 'opacity 180ms, transform 180ms';
    setTimeout(() => item.remove(), 200);
  }, timeout);
}

let activeModalClose = null;

export function closeModal() {
  if (activeModalClose) {
    try { activeModalClose(); } catch {}
    activeModalClose = null;
  }
}

export function openModal({ title, body, footer, wide = false, onClose }) {
  closeModal();
  const root = $('#modalRoot');
  root.innerHTML = '';
  root.classList.add('is-open');
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    root.classList.remove('is-open');
    root.innerHTML = '';
    document.removeEventListener('keydown', onKey);
    if (activeModalClose === close) activeModalClose = null;
    onClose?.();
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  const modal = el('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title, style: wide ? 'width:min(900px,calc(100vw - 32px))' : null }, [
    el('div', { class: 'modal-head' }, [
      el('h3', { text: title }),
      el('button', { class: 'icon-button', type: 'button', 'aria-label': 'Close', html: svgIcon('x'), onclick: close })
    ]),
    el('div', { class: 'modal-body' }, body),
    footer ? el('div', { class: 'modal-foot' }, footer) : null
  ]);
  const backdrop = el('div', { class: 'modal-backdrop', onclick: close });
  root.append(backdrop, modal);
  activeModalClose = close;
  setTimeout(() => modal.querySelector('button, input, select, textarea')?.focus(), 30);
  return { close, modal };
}

export function confirmDialog(message, { okText = 'OK', cancelText = 'Cancel' } = {}) {
  return new Promise((resolve) => {
    const ok = el('button', { class: 'btn primary', type: 'button', text: okText });
    const cancel = el('button', { class: 'btn', type: 'button', text: cancelText });
    const { close } = openModal({
      title: '',
      body: el('p', { style: 'margin:0;font-size:0.9rem', text: message }),
      footer: [cancel, ok],
      onClose: () => resolve(false)
    });
    ok.addEventListener('click', () => { resolve(true); close(); });
    cancel.addEventListener('click', () => { resolve(false); close(); });
  });
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
export function downloadText(text, filename, mime = 'text/plain;charset=utf-8') {
  downloadBlob(new Blob([text], { type: mime }), filename);
}
export function downloadDataUrl(dataUrl, filename) {
  const a = el('a', { href: dataUrl, download: filename });
  document.body.append(a); a.click(); a.remove();
}
export function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}
export function readImageFile(file) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\/(png|jpeg|jpg|webp)$/i.test(file.type)) {
      reject(new Error('Unsupported image type'));
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Image failed to load')); };
    img.src = url;
  });
}
export async function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
export function canvasToBlob(canvas, type = 'image/png', quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('Canvas export failed')), type, quality);
  });
}

export const ICONS = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/>',
  build: '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><path d="M10 6.5h4M6.5 10v4"/>',
  stroke: '<path d="M4 19c2-6 6-10 12-13M6 6l-2 1M15 17l3-3"/><path d="M4 4h3M17 20h3"/>',
  draw: '<path d="M4 20l4-1 10-10-3-3L5 16l-1 4Z"/><path d="M13 7l3 3"/>',
  handwrite: '<path d="M4 19c3-1 4-4 6-8s4-6 6-6 3 2 2 5-4 6-6 8"/><path d="M15 4l1-1M20 8l1-1"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="1"/><circle cx="8.5" cy="9" r="1.5"/><path d="m4 18 5-5 4 4 3-3 4 4"/>',
  compare: '<rect x="3" y="4" width="7" height="16"/><rect x="14" y="4" width="7" height="16"/>',
  library: '<path d="M4 4h5v16H4zM11 4h4v16h-4zM17 5l3 1-3 14-3-1"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.6 2.6 0 1 1 3.8 2.3c-.8.5-1.3 1-1.3 2.1"/><path d="M12 17h.01"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="1"/><path d="M5 15H4V4h11v1"/>',
  download: '<path d="M12 4v11m0 0 4-4m-4 4-4-4M5 20h14"/>',
  upload: '<path d="M12 20V9m0 0 4 4m-4-4-4 4M5 4h14"/>',
  undo: '<path d="M9 7 4 12l5 5"/><path d="M4 12h9a6 6 0 0 1 6 6"/>',
  redo: '<path d="m15 7 5 5-5 5"/><path d="M20 12h-9a6 6 0 0 0-6 6"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v6H4V6h6"/>',
  save: '<path d="M5 4h12l2 2v14H5z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  font: '<path d="M4 20 10 5l6 15M6.5 15h7"/><path d="M17 20h3"/>',
  export: '<path d="M12 4v11m0 0 4-4m-4 4-4-4"/><path d="M5 20h14"/>',
  reset: '<path d="M4 4v6h6"/><path d="M4 10a8 8 0 1 1 2 8"/>',
  edit: '<path d="M4 20l4-1L19 8l-3-3L5 16l-1 4Z"/><path d="m14 7 3 3"/>',
  move: '<path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/>',
  rotate: '<path d="M20 11a8 8 0 1 0-2.3 6"/><path d="M20 4v7h-7"/>',
  scale: '<path d="M4 20 20 4M4 10V4h6M20 14v6h-6"/>',
  pen: '<path d="m4 20 4-1L20 7l-3-3L5 16l-1 4Z"/>',
  line: '<path d="M4 20 20 4"/>',
  curve: '<path d="M4 18c4-12 12-12 16 0"/>',
  arc: '<path d="M4 16A10 10 0 0 1 20 6"/>',
  eraser: '<path d="m4 16 8-12 8 6-6 10H6l-2-4Z"/><path d="M10 20l4-6"/>',
  grid: '<rect x="4" y="4" width="16" height="16"/><path d="M4 10h16M4 15h16M10 4v16M15 4v16"/>'
};

export function svgIcon(name, attrs = {}) {
  const body = ICONS[name] || ICONS.info;
  return `<svg viewBox="0 0 24 24" aria-hidden="true" ${Object.entries(attrs).map(([k, v]) => `${k}="${esc(v)}"`).join(' ')}>${body}</svg>`;
}

export function iconButton(name, label, onClick, cls = 'icon-button') {
  const b = el('button', { class: cls, type: 'button', 'aria-label': label, title: label, html: svgIcon(name) });
  if (onClick) b.addEventListener('click', onClick);
  return b;
}

/* CRC32 for PNG chunk injection */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();
export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
