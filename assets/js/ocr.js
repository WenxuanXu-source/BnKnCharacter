import { $, el, esc, toast, svgIcon, readImageFile, cpHex } from './util.js';
import { t } from './i18n.js';
import { loadMeta, loadSearch, lookupChar, similarChars } from './data.js';

let tesseractPromise = null;
let worker = null;
let workerLang = '';

function loadTesseract() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (tesseractPromise) return tesseractPromise;
  tesseractPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
    script.onload = () => window.Tesseract ? resolve(window.Tesseract) : reject(new Error('Tesseract.js unavailable'));
    script.onerror = () => reject(new Error('Failed to load Tesseract.js from the network'));
    document.head.append(script);
  });
  return tesseractPromise;
}

export async function mount(main) {
  main.innerHTML = `
    <div class="view container">
      <div class="page-heading">
        <div class="eyebrow">${esc(t('nav.image'))} · OCR</div>
        <h1>${esc(t('image.title'))}</h1>
        <p>${esc(t('image.lede'))}</p>
      </div>
      <div class="page-body input-methods">
        <div>
          <div class="pad-wrap" data-ocr-wrap>
            <canvas data-ocr-canvas hidden></canvas>
            <div class="dropzone" data-dropzone>
              <div style="margin-bottom:10px">${svgIcon('image', { style: 'width:30px;height:30px;stroke:var(--accent);fill:none;stroke-width:1.4' })}</div>
              ${esc(t('image.drop'))}
              <div style="margin-top:12px"><label class="btn small btn-file">${esc(t('common.open'))}<input type="file" accept="image/png,image/jpeg,image/webp" data-file></label></div>
            </div>
          </div>
          <div class="pad-toolbar" data-toolbar hidden>
            <div class="row">
              <label class="btn small btn-file">${svgIcon('image')} ${esc(t('common.open'))}<input type="file" accept="image/png,image/jpeg,image/webp" data-file2></label>
              <label class="check"><span>${esc(t('nav.language'))}</span><select class="select" data-lang style="min-height:30px;padding:2px 26px 2px 7px;font-size:0.72rem"><option value="chi_tra">繁體中文</option><option value="chi_sim">简体中文</option></select></label>
            </div>
            <div class="row">
              <span class="hint" data-crop-hint>${esc(t('image.crop'))}</span>
              <button class="btn small primary" data-ocr>${svgIcon('search')} ${esc(t('image.recognize'))}</button>
            </div>
          </div>
          <div class="hint" style="margin-top:8px">${esc(t('image.engine'))} · ${esc(t('image.privacy'))}</div>
          <div class="recognition-log" data-log style="margin-top:10px"></div>
        </div>
        <aside class="panel">
          <div class="panel-head"><h3>${esc(t('image.result'))}</h3><span class="badge" data-status>OCR</span></div>
          <div class="panel-body stack-sm" data-result>
            <div class="hint">${esc(t('image.needCrop'))}</div>
          </div>
        </aside>
      </div>
    </div>
  `;
  await Promise.all([loadMeta(), loadSearch()]).catch(() => {});
  const wrap = $('[data-ocr-wrap]', main);
  const canvas = $('[data-ocr-canvas]', main);
  const ctx = canvas.getContext('2d');
  const dropzone = $('[data-dropzone]', main);
  const toolbar = $('[data-toolbar]', main);
  const log = $('[data-log]', main);
  const result = $('[data-result]', main);
  const status = $('[data-status]', main);
  const ocrBtn = $('[data-ocr]', main);
  const langSel = $('[data-lang]', main);

  let image = null;
  let crop = { x: 0.12, y: 0.12, w: 0.76, h: 0.76 };
  let box = null;
  let drag = null;

  function logLine(text, cls = '') {
    const d = el('div', { class: cls, text });
    log.prepend(d);
    while (log.children.length > 8) log.lastChild.remove();
  }

  function autoCrop() {
    try {
      const s = document.createElement('canvas');
      const max = 500;
      const k = Math.min(1, max / Math.max(image.naturalWidth, image.naturalHeight));
      s.width = Math.max(1, Math.round(image.naturalWidth * k));
      s.height = Math.max(1, Math.round(image.naturalHeight * k));
      const sc = s.getContext('2d', { willReadFrequently: true });
      sc.drawImage(image, 0, 0, s.width, s.height);
      const d = sc.getImageData(0, 0, s.width, s.height).data;
      let corners = 0;
      for (const [x, y] of [[0, 0], [s.width - 1, 0], [0, s.height - 1], [s.width - 1, s.height - 1]]) {
        const i = (y * s.width + x) * 4;
        corners += (d[i] + d[i + 1] + d[i + 2]) / 3;
      }
      const bg = corners / 4;
      let x0 = s.width, y0 = s.height, x1 = 0, y1 = 0, ink = 0;
      for (let y = 0; y < s.height; y++) {
        for (let x = 0; x < s.width; x++) {
          const i = (y * s.width + x) * 4;
          const g = (d[i] + d[i + 1] + d[i + 2]) / 3;
          if (Math.abs(g - bg) > 46) { ink++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        }
      }
      if (ink > 20 && x1 > x0 && y1 > y0) {
        const pad = 0.08;
        const bw = (x1 - x0 + 1) / s.width;
        const bh = (y1 - y0 + 1) / s.height;
        crop.x = Math.max(0, x0 / s.width - pad * bw);
        crop.y = Math.max(0, y0 / s.height - pad * bh);
        crop.w = Math.min(1 - crop.x, bw * (1 + pad * 2));
        crop.h = Math.min(1 - crop.y, bh * (1 + pad * 2));
      }
    } catch {}
  }

  function drawImage() {
    if (!image) return;
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    ctx.drawImage(image, 0, 0);
    canvas.hidden = false;
    dropzone.hidden = true;
    toolbar.hidden = false;
    autoCrop();
    if (!box) {
      box = el('div', { class: 'crop-box' }, [el('div', { class: 'crop-handle', style: 'position:absolute;right:-2px;bottom:-2px;width:18px;height:18px;border:2px solid var(--accent);background:var(--surface);cursor:nwse-resize' })]);
      wrap.append(box);
      bindBox();
    }
    syncBox();
  }
  function syncBox() {
    if (!box) return;
    box.style.left = crop.x * 100 + '%';
    box.style.top = crop.y * 100 + '%';
    box.style.width = crop.w * 100 + '%';
    box.style.height = crop.h * 100 + '%';
  }
  function bindBox() {
    box.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try { box.setPointerCapture(e.pointerId); } catch {}
      const rect = canvas.getBoundingClientRect();
      const handle = e.target.closest('.crop-handle');
      drag = { mode: handle ? 'resize' : 'move', sx: e.clientX, sy: e.clientY, start: { ...crop }, rect };
    });
    box.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = (e.clientX - drag.sx) / drag.rect.width;
      const dy = (e.clientY - drag.sy) / drag.rect.height;
      if (drag.mode === 'move') {
        crop.x = Math.min(1 - crop.w, Math.max(0, drag.start.x + dx));
        crop.y = Math.min(1 - crop.h, Math.max(0, drag.start.y + dy));
      } else {
        crop.w = Math.min(1 - crop.x, Math.max(0.08, drag.start.w + dx));
        crop.h = Math.min(1 - crop.y, Math.max(0.08, drag.start.h + dy));
      }
      syncBox();
    });
    const stop = () => { drag = null; };
    box.addEventListener('pointerup', stop);
    box.addEventListener('pointercancel', stop);
  }

  async function handleFile(file) {
    if (!file) return;
    try {
      const { img, url } = await readImageFile(file);
      image = img;
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      drawImage();
      result.innerHTML = `<div class="hint">${esc(t('image.crop'))}</div>`;
      status.textContent = 'OCR';
    } catch (err) {
      toast(String(err.message || err), 'error');
    }
  }
  $('[data-file]', main).addEventListener('change', (e) => handleFile(e.target.files?.[0]));
  $('[data-file2]', main).addEventListener('change', (e) => handleFile(e.target.files?.[0]));

  dropzone.addEventListener('click', (e) => {
    if (e.target.tagName !== 'INPUT') $('[data-file]', main).click();
  });
  wrap.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('is-drag'); });
  wrap.addEventListener('dragleave', () => dropzone.classList.remove('is-drag'));
  wrap.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('is-drag');
    const file = [...(e.dataTransfer?.files || [])].find((f) => /^image\//.test(f.type));
    if (file) handleFile(file);
  });
  const onPaste = (e) => {
    const file = [...(e.clipboardData?.items || [])].map((i) => i.getAsFile?.()).find((f) => f && /^image\//.test(f.type));
    if (file) { e.preventDefault(); handleFile(file); }
  };
  document.addEventListener('paste', onPaste);

  function preprocess() {
    const sx = Math.round(crop.x * image.naturalWidth);
    const sy = Math.round(crop.y * image.naturalHeight);
    const sw = Math.max(4, Math.round(crop.w * image.naturalWidth));
    const sh = Math.max(4, Math.round(crop.h * image.naturalHeight));
    const side = 480;
    const out = document.createElement('canvas');
    out.width = side; out.height = side;
    const octx = out.getContext('2d');
    octx.fillStyle = '#ffffff'; octx.fillRect(0, 0, side, side);
    const pad = 0.16 * side;
    const scale = Math.min((side - pad * 2) / sw, (side - pad * 2) / sh);
    const dw = sw * scale, dh = sh * scale;
    octx.imageSmoothingEnabled = true;
    octx.imageSmoothingQuality = 'high';
    octx.drawImage(image, sx, sy, sw, sh, (side - dw) / 2, (side - dh) / 2, dw, dh);
    // grayscale + invert dark backgrounds + gentle contrast
    const data = octx.getImageData(0, 0, side, side);
    const px = data.data;
    let sum = 0;
    for (let i = 0; i < px.length; i += 4) sum += px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114;
    const mean = sum / (px.length / 4);
    const invert = mean < 120;
    for (let i = 0; i < px.length; i += 4) {
      let g = px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114;
      if (invert) g = 255 - g;
      g = Math.max(0, Math.min(255, (g - 128) * 1.35 + 128));
      px[i] = px[i + 1] = px[i + 2] = g;
      px[i + 3] = 255;
    }
    octx.putImageData(data, 0, 0);
    return out;
  }

  ocrBtn.addEventListener('click', async () => {
    if (!image) { toast(t('image.needCrop'), 'warn'); return; }
    ocrBtn.disabled = true;
    status.textContent = t('image.loading');
    result.innerHTML = `<div class="hint">${esc(t('image.loading'))}</div>`;
    try {
      const T = await loadTesseract();
      const lang = langSel.value;
      if (!worker || workerLang !== lang) {
        if (worker) { try { await worker.terminate(); } catch {} }
        worker = await T.createWorker(lang, 1, {
          logger: (m) => {
            if (m.progress != null) status.textContent = `${t('image.processing')} ${Math.round(m.progress * 100)}%`;
          }
        });
        workerLang = lang;
        await worker.setParameters({ tessedit_pageseg_mode: '10', preserve_interword_spaces: '1' });
      }
      status.textContent = t('image.processing');
      logLine(t('image.processing'));
      const prepared = preprocess();
      let text = '';
      let han = [];
      for (const psm of ['10', '7', '6']) {
        await worker.setParameters({ tessedit_pageseg_mode: psm });
        const { data } = await worker.recognize(prepared);
        text = (data.text || '').replace(/\s+/g, '');
        han = [...text].filter((c) => /\p{Script=Han}/u.test(c));
        if (han.length) break;
      }
      if (!han.length) {
        result.innerHTML = `<div class="empty-state"><strong>${esc(t('image.failed'))}</strong><p class="hint">${esc(t('char.notFoundHint'))}</p><button class="btn" data-builder>${esc(t('search.buildForQuery'))}</button></div>`;
        result.querySelector('[data-builder]')?.addEventListener('click', () => { location.hash = '#/'; });
        logLine(`${t('image.failed')} · "${text.slice(0, 24)}"`, 'err');
      } else {
        const unique = [...new Set(han)].slice(0, 8);
        result.innerHTML = '';
        for (const ch of unique) {
          const rec = lookupChar(ch);
          const card = el('div', { class: 'card card-pad stack-sm' });
          const head = el('div', { class: 'row-between' }, [
            el('div', { style: 'font-family:var(--font-cjk);font-size:3rem;line-height:1', text: ch }),
            el('div', { class: 'stack-sm' }, [
              el('span', { class: 'mono', text: rec ? rec.cpText : '—' }),
              el('span', { class: 'badge', text: rec?.block?.name || t('char.notFound') })
            ])
          ]);
          const actions = el('div', { class: 'row' });
          if (rec) {
            const detail = el('button', { class: 'btn small primary', type: 'button', text: t('common.open') });
            detail.addEventListener('click', () => { location.hash = `#/char/${rec.cp.toString(16).toUpperCase()}`; });
            actions.append(detail);
          }
          const build = el('button', { class: 'btn small', type: 'button', text: t('search.buildThis') });
          build.addEventListener('click', () => { location.hash = `#/?seed=${encodeURIComponent(ch)}`; });
          actions.append(build);
          card.append(head, actions);
          result.append(card);
        }
        logLine(`${t('image.result')}: ${unique.join(' ')} · ${text.slice(0, 24)}`, 'ok');
        const seed = unique.find((ch) => lookupChar(ch)?.ids) || unique[0];
        if (seed) {
          const sim = el('section', { class: 'similar-panel' });
          sim.innerHTML = `<div class="section-head" style="margin-bottom:10px"><div><h2 style="font-size:1.2rem">${esc(t('similar.title'))}</h2><p class="hint">${esc(t('similar.lede'))}</p></div><span class="badge" data-count></span></div><div class="similar-grid" data-grid><span class="hint">${esc(t('similar.analyzing'))}</span></div>`;
          result.append(sim);
          setTimeout(() => {
            let items = [];
            try { items = similarChars(seed, { limit: 60 }); } catch (err) { console.error(err); }
            const grid = sim.querySelector('[data-grid]');
            sim.querySelector('[data-count]').textContent = t('similar.count', { n: items.length });
            grid.innerHTML = '';
            for (const rec of items) {
              const a = el('a', { class: 'similar-chip', href: `#/char/${rec.cp.toString(16).toUpperCase()}`, title: rec.char + ' ' + rec.cpText }, [
                el('span', { class: 'g', text: rec.char }),
                el('span', { class: 'c', text: rec.cpText.replace(/^U\+/, '') })
              ]);
              grid.append(a);
            }
          }, 30);
        }
      }
      status.textContent = 'OCR';
    } catch (err) {
      console.error(err);
      status.textContent = 'OCR';
      result.innerHTML = `<div class="empty-state"><strong>${esc(t('image.failed'))}</strong><p class="hint">${esc(String(err?.message || err))}</p><button class="btn" data-builder>${esc(t('search.buildForQuery'))}</button></div>`;
      result.querySelector('[data-builder]')?.addEventListener('click', () => { location.hash = '#/'; });
      logLine(String(err?.message || err), 'err');
    } finally {
      ocrBtn.disabled = false;
    }
  });

  return async () => {
    document.removeEventListener('paste', onPaste);
    if (worker) { try { await worker.terminate(); } catch {} worker = null; workerLang = ''; }
  };
}
