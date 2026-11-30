import { $, $$, el, esc, toast, svgIcon, clamp, cpHex } from './util.js';
import { t } from './i18n.js';
import { loadMeta, loadSearch, lookupChar } from './data.js';

const SIZE = 360;
let libPromise = null;

function loadRecognizer() {
  if (libPromise) return libPromise;
  libPromise = new Promise((resolve, reject) => {
    if (window.HanziLookup) { resolve(window.HanziLookup); return; }
    const script = document.createElement('script');
    script.src = 'assets/vendor/hanzilookup.min.js';
    script.onload = () => {
      if (!window.HanziLookup) { reject(new Error('HanziLookup unavailable')); return; }
      window.HanziLookup.init('mmah', 'assets/vendor/mmah.json', (ok) => {
        if (ok) resolve(window.HanziLookup);
        else reject(new Error('Handwriting data failed to load'));
      });
    };
    script.onerror = () => reject(new Error('Handwriting library failed to load'));
    document.head.append(script);
  });
  return libPromise;
}

export async function mount(main) {
  main.innerHTML = `
    <div class="view container">
      <div class="page-heading">
        <div class="eyebrow">${esc(t('nav.handwrite'))} · HanziLookupJS</div>
        <h1>${esc(t('handwrite.title'))}</h1>
        <p>${esc(t('handwrite.lede'))}</p>
      </div>
      <div class="page-body input-methods">
        <div>
          <div class="pad-wrap">
            <canvas data-pad aria-label="${esc(t('handwrite.pad'))}"></canvas>
            <div class="pad-toolbar">
              <div class="row">
                <button class="btn small" data-undo>${svgIcon('undo')} ${esc(t('common.undo'))}</button>
                <button class="btn small" data-clear>${svgIcon('trash')} ${esc(t('common.clear'))}</button>
                <label class="hint" style="display:flex;align-items:center;gap:5px">${esc(t('common.width'))}<input type="range" min="2" max="18" value="7" data-width style="width:84px"></label>
              </div>
              <div class="row">
                <span class="hint" data-count>0</span>
                <button class="btn small primary" data-recognize>${svgIcon('search')} ${esc(t('handwrite.recognize'))}</button>
              </div>
            </div>
          </div>
          <div class="hint" style="margin-top:8px">${esc(t('handwrite.hint'))} · ${esc(t('handwrite.engine'))}</div>
          <div class="recognition-log" data-log style="margin-top:10px"></div>
        </div>
        <aside class="panel">
          <div class="panel-head"><h3>${esc(t('handwrite.candidates'))}</h3><span class="badge" data-engine>HanziLookupJS</span></div>
          <div class="panel-body stack-sm">
            <div class="candidate-grid" data-candidates><span class="hint">${esc(t('handwrite.empty'))}</span></div>
            <div data-empty-actions></div>
          </div>
        </aside>
      </div>
    </div>
  `;
  await Promise.all([loadMeta(), loadSearch()]).catch(() => {});
  const canvas = $('[data-pad]', main);
  const ctx = canvas.getContext('2d');
  const log = $('[data-log]', main);
  const candidatesBox = $('[data-candidates]', main);
  const countEl = $('[data-count]', main);
  const undoBtn = $('[data-undo]', main);
  const clearBtn = $('[data-clear]', main);
  const recBtn = $('[data-recognize]', main);
  let strokes = [];
  let current = null;
  let ready = null;
  let inkWidth = 7;
  let dpr = window.devicePixelRatio || 1;

  function resize() {
    dpr = window.devicePixelRatio || 1;
    const rect = canvas.parentElement.getBoundingClientRect();
    const size = Math.max(260, Math.min(rect.width, window.innerHeight * 0.68));
    canvas.style.width = size + 'px'; canvas.style.height = size + 'px';
    canvas.width = Math.round(size * dpr); canvas.height = Math.round(size * dpr);
    render();
  }
  function render() {
    const px = canvas.width;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, px, px);
    const s = px / SIZE;
    ctx.setTransform(s, 0, 0, s, 0, 0);
    ctx.fillStyle = '#fbf7ee'; ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.strokeStyle = 'rgba(150,120,70,0.22)'; ctx.lineWidth = 1;
    ctx.strokeRect(8, 8, SIZE - 16, SIZE - 16);
    ctx.beginPath(); ctx.moveTo(SIZE / 2, 8); ctx.lineTo(SIZE / 2, SIZE - 8); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(8, SIZE / 2); ctx.lineTo(SIZE - 8, SIZE / 2); ctx.stroke();
    ctx.setLineDash([5, 5]);
    ctx.beginPath(); ctx.moveTo(8, 8); ctx.lineTo(SIZE - 8, SIZE - 8); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(SIZE - 8, 8); ctx.lineTo(8, SIZE - 8); ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = '#111'; ctx.lineWidth = inkWidth; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const st of strokes) {
      if (!st.length) continue;
      ctx.beginPath(); ctx.moveTo(st[0][0], st[0][1]);
      for (const p of st.slice(1)) ctx.lineTo(p[0], p[1]);
      ctx.stroke();
    }
    if (current?.length) {
      ctx.beginPath(); ctx.moveTo(current[0][0], current[0][1]);
      for (const p of current.slice(1)) ctx.lineTo(p[0], p[1]);
      ctx.stroke();
    }
    countEl.textContent = `${strokes.length} ${t('common.strokes')}`;
    undoBtn.disabled = !strokes.length;
    clearBtn.disabled = !strokes.length;
  }
  function pt(e) {
    const r = canvas.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * SIZE, ((e.clientY - r.top) / r.height) * SIZE];
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    try { canvas.setPointerCapture(e.pointerId); } catch {}
    current = [pt(e)];
    render();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!current) return;
    current.push(pt(e));
    render();
  });
  function end() {
    if (!current) return;
    if (current.length > 1) strokes.push(current);
    current = null;
    render();
  }
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', () => { current = null; render(); });
  undoBtn.addEventListener('click', () => { strokes.pop(); render(); });
  clearBtn.addEventListener('click', () => { strokes = []; render(); candidatesBox.innerHTML = `<span class="hint">${esc(t('handwrite.empty'))}</span>`; $('[data-empty-actions]', main).innerHTML = ''; });
  $('[data-width]', main).addEventListener('input', (e) => { inkWidth = Number(e.target.value); render(); });

  function logLine(text, cls = '') {
    const d = el('div', { class: cls, text });
    log.prepend(d);
    while (log.children.length > 8) log.lastChild.remove();
  }

  function setBusy(busy, text) {
    recBtn.disabled = busy;
    if (text) logLine(text);
  }

  recBtn.addEventListener('click', async () => {
    if (!strokes.length) { toast(t('handwrite.empty'), 'warn'); return; }
    candidatesBox.innerHTML = `<span class="hint">${esc(t('handwrite.loading'))}</span>`;
    $('[data-empty-actions]', main).innerHTML = '';
    setBusy(true, t('handwrite.loading'));
    try {
      if (!ready) ready = await loadRecognizer();
      const analyzed = new window.HanziLookup.AnalyzedCharacter(strokes.map((s) => s.map(([x, y]) => [x, y])));
      new Promise((resolve) => {
        const matcher = new window.HanziLookup.Matcher('mmah');
        matcher.match(analyzed, 16, resolve);
      }).then((matches) => {
        renderCandidates(matches);
        logLine(`${t('handwrite.candidates')}: ${matches.length}`, 'ok');
      }).catch((err) => {
        console.error(err);
        fail(err);
      }).finally(() => setBusy(false));
    } catch (err) {
      console.error(err);
      fail(err);
    }
  });

  function fail(err) {
    setBusy(false);
    candidatesBox.innerHTML = `<div class="empty-state"><strong>${esc(t('handwrite.notFound'))}</strong><p class="hint">${esc(String(err?.message || err))}</p></div>`;
    logLine(String(err?.message || err), 'err');
  }

  function renderCandidates(matches) {
    candidatesBox.innerHTML = '';
    if (!matches.length) {
      candidatesBox.innerHTML = `<div class="empty-state"><strong>${esc(t('handwrite.notFound'))}</strong></div>`;
      return;
    }
    for (const m of matches) {
      const ch = m.character;
      if (!ch || [...ch].length !== 1) continue;
      const rec = lookupChar(ch);
      const btn = el('button', { class: 'candidate', type: 'button', title: rec ? rec.cpText + ' · ' + (rec.block?.name || '') : ch }, [
        el('span', { class: 'g', text: ch }),
        el('span', { class: 'c', text: rec ? rec.cpText : '—' })
      ]);
      btn.addEventListener('click', () => {
        if (rec) location.hash = `#/char/${rec.cp.toString(16).toUpperCase()}`;
        else location.hash = `#/build?seed=${encodeURIComponent(ch)}`;
      });
      candidatesBox.append(btn);
    }
    candidatesBox.querySelectorAll('.candidate').forEach((b) => {
      const ch = b.querySelector('.g').textContent;
      const rec = lookupChar(ch);
      b.title = rec ? `${rec.cpText} · ${rec.block?.name || ''}` : ch;
    });
  }

  const ro = new ResizeObserver(() => resize());
  ro.observe(canvas.parentElement);
  resize();

  return () => ro.disconnect();
}
