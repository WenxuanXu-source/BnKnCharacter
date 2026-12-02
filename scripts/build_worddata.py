# -*- coding: utf-8 -*-
"""Build per-character 字源/訓詁 data (data/worddata/*.json).

Steps (run in order):
  shuowen   structured 說文解字 + 段注 + 徐鉉/徐鍇 notes (shuowenjiezi/shuowen, Apache-2.0)
  yupian   重修玉篇 (Kanripo KR1j0022, WYG)
  guangyun 重修廣韻 (Kanripo KR1j0055, WYG) -> 中古音
  guangya  廣雅 (Kanripo KR1j0008, WYG)
  kangxi   康熙字典 (殆知閣 garychowcmu/daizhigev20)
  wsfetch  fetch 爾雅/釋名/方言 punctuated texts from zh.wikisource
  erya     爾雅 白文 (wikisource) + 郭璞注 (Kanripo KR1j0002 SBCK, aligned)
  shiming  釋名 (wikisource)
  fangyan  方言 (wikisource, 郭注 inline)
  glyphs   ACC glyph index from scripts/cache/research/acc_records.jsonl
  glyphs_repo  hanzi-glyphs repo index (glyphs.csv) from scripts/cache/hanzi-glyphs
  download import repo SVG layers + fetch 說文小篆 PNGs (shuowen.org)
           + ACC 大篆/六書通 SVGs (Commons) -> assets/
  shard    assemble data/worddata/<page>.json + index.json
"""
import json, os, re, sys, io, html, time, hashlib, glob, csv, urllib.parse, urllib.request
from collections import defaultdict

sys.stdout.reconfigure(encoding='utf-8')
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, 'scripts', 'cache')
BUILD = os.path.join(CACHE, 'build')
os.makedirs(BUILD, exist_ok=True)
UA = 'BnKnCharacter-research/0.1 (contact: wenxuanxu.uk)'

STOP = set('也曰謂之爲為矣兮而其以與及若如所者皆亦又乎於于焉哉夫或')
CJK = re.compile(r'[\u3400-\u9fff\uf900-\ufaff]')

def is_cjk(ch):
    return bool(CJK.fullmatch(ch))

def load_json(p, default=None):
    try:
        with open(p, encoding='utf-8') as f:
            return json.load(f)
    except FileNotFoundError:
        return default

def save_json(p, obj, compact=True):
    with open(p, 'w', encoding='utf-8') as f:
        if compact:
            json.dump(obj, f, ensure_ascii=False, separators=(',', ':'))
        else:
            json.dump(obj, f, ensure_ascii=False, indent=1)

def kr_strip(s):
    return re.sub(r'&KR\d+;', '〓', s)

def note_clean(s):
    s = kr_strip(s)
    s = s.replace('/', '')
    s = re.sub(r'[\s\u3000]+', '', s)
    return s.strip()

def mandoku_text(path):
    t = open(path, encoding='utf-8').read()
    t = re.sub(r'^#.*$', '', t, flags=re.M)
    t = re.sub(r'<pb:[^>]*>', '', t)
    t = t.replace('¶', '')
    return t

def vol_files(prefix, n=60):
    d = os.path.join(CACHE, 'kanripo', prefix + '-master')
    fs = sorted(f for f in os.listdir(d) if f.endswith('.txt'))
    return [os.path.join(d, f) for f in fs[:n]]

def index_chars(text, stop=STOP):
    seen = []
    s = set()
    for ch in text:
        if ch in s or not is_cjk(ch) or ch in stop:
            continue
        s.add(ch)
        seen.append(ch)
    return seen

def put(mp, ch, item, cap):
    lst = mp[ch]
    lst.append(item)
    if len(lst) > cap + 40:  # hard guard
        lst.sort(key=lambda x: len(x.get('t', '')))
        del lst[cap + 40:]

# ---------------------------------------------------------------- shuowen

SW_TAG = re.compile(r'</?(?:span|p|br|b|i|em|strong)(?:\s[^>]*)?/?>')
SW_QUOTE = re.compile(r'<([\u3400-\u9fff\uf900-\ufaff\U00020000-\U0003ffff])\s*>')
SW_QUOTE_MORE = re.compile(r'<([^<>]{1,8})>')
SW_PUA = re.compile(r'[\ue000-\uf8ff]')

def sw_clean(s):
    if not isinstance(s, str):
        return s
    s = SW_TAG.sub('', s)
    s = SW_QUOTE.sub(r'「\1」', s)
    s = SW_QUOTE_MORE.sub(r'「\1」', s)
    s = s.replace('{囟-丿}', '囟-丿')
    s = s.replace('{辶+{馬+垂[左右]}}', '⿺辶⿰馬垂')
    s = SW_PUA.sub('〓', s)
    return s

def step_shuowen():
    src = os.path.join(CACHE, 'shuowen', 'shuowen-master', 'data')
    out = {}
    swv = {}
    volmap = {f'{i:02d}': f'卷{c}' for i, c in enumerate(
        '一二三四五六七八九十一二三四', 1)}
    volmap.update({f'{i:02d}': f'卷{i}' for i in range(1, 15)})
    for fn in os.listdir(src):
        if not fn.endswith('.json'):
            continue
        j = json.load(open(os.path.join(src, fn), encoding='utf-8'))
        ch = j.get('wordhead') or ''
        if len(ch) != 1:
            continue
        e = {
            'id': j.get('id'),
            'exp': sw_clean(j.get('explanation', '')),
            'vol': j.get('volume', ''),
            'rad': j.get('radical', ''),
            'fq': j.get('pronunciation', ''),
            'py': j.get('pinyin_full') or j.get('pinyin') or '',
            'seal': j.get('seal_character', ''),
            'comp': j.get('components') or [],
        }
        if j.get('xuan_note'):
            e['xuan'] = sw_clean(j['xuan_note'])
        if j.get('kai_note'):
            e['kai'] = sw_clean(j['kai_note'])
        duan = [d for d in (j.get('duan_notes') or []) if d.get('note') or d.get('explanation')]
        if duan:
            e['duan'] = [{'e': sw_clean(d.get('explanation', '')), 'n': sw_clean(d.get('note', ''))} for d in duan]
        out[ch] = e
        for v in (j.get('variants') or []):
            vc = v.get('wordhead') or ''
            if len(vc) == 1 and vc not in out and vc not in swv:
                swv[vc] = {'of': ch, 'exp': sw_clean(v.get('explanation', '')), 'seal': v.get('seal_character', '')}
    save_json(os.path.join(BUILD, 'shuowen.json'), {'main': out, 'variants': swv})
    print('shuowen main', len(out), 'variants', len(swv))

# ---------------------------------------------------------------- yupian

YP_BOUND = re.compile(r'(?:(?<=[)）　\n])|^)([\u3400-\u9fff\uf900-\ufaff])[(（]')

def parse_yupian_vol(path, vol):
    t = mandoku_text(path)
    # drop 卷首 heading list before first 部 section body: body starts at 'X部第一(凡N字)'
    m = re.search(r'([\u4e00-\u9fff])部第[一二三四五六七八九十百]+\(凡[^)]*字\)', t)
    if not m:
        return {}
    body = t[m.start():]
    entries = {}
    pos = 0
    segs = []
    while True:
        m = YP_BOUND.search(body, pos)
        if not m:
            break
        segs.append((m.start(1), m.group(1)))
        pos = m.start(1) + 1
    for i, (st, ch) in enumerate(segs):
        end = segs[i + 1][0] if i + 1 < len(segs) else len(body)
        chunk = body[st:end]
        # chunk = '字(注1)(注2)...' collect all paren groups
        groups = re.findall(r'[(（]([^()（）]*)[)）]', chunk)
        note = note_clean(''.join(groups))
        fq = ''
        mf = re.search(r'([\u4e00-\u9fff]{2,4})切', note)
        if mf:
            fq = mf.group(1) + '切'
        text = note
        if not text:
            continue
        entries.setdefault(ch, []).append({'v': vol, 't': text, 'fq': fq})
    return entries

def step_yupian():
    out = defaultdict(list)
    mk = re.compile(r'卷([一二三四五六七八九十]+)')
    for path in vol_files('KR1j0022'):
        head = open(path, encoding='utf-8').read(800)
        mm = mk.search(head)
        vol = '卷' + mm.group(1) if mm else ''
        part = parse_yupian_vol(path, vol)
        for ch, es in part.items():
            out[ch].extend(es)
        print(path.split('/')[-1], vol, len(part))
    save_json(os.path.join(BUILD, 'yupian.json'), out)
    print('yupian chars', len(out))

# ---------------------------------------------------------------- guangyun

GY_HEAD_AT = re.compile(r'([一二三四五六七八九十]{1,3})[　 ]?([\u3400-\u9fff])第?[(（]')

def gy_pairs(s):
    """Paren-aware scan: [(char, ann)] ; groups separated only by whitespace append to previous ann."""
    out = []
    i = 0
    n = len(s)
    last_end = -1
    while i < n:
        c = s[i]
        if c in '(（':
            close = ')' if c == '(' else '）'
            j = s.find(close, i + 1)
            if j < 0:
                break
            g = note_clean(s[i + 1:j])
            gap = s[last_end:i] if last_end >= 0 else 'x'
            if out and not gap.strip():
                out[-1][1] += g
            i = j + 1
            last_end = i
        elif c == '〓' or is_cjk(c):
            out.append([c, ''])
            i += 1
            last_end = i
        else:
            i += 1
    return out

GY_DIGITS = set('一二三四五六七八九十')

def gy_body_headings(t):
    """Rhyme headings in the 廣韻 body: bare NUM + NAME + ( at paren depth 0.

    The mandoku edition writes each volume's table of contents as ``…第十一``
    (number *after* the name), so TOC rows never match the name-then-paren
    shape; body headings are ``一　東(獨用)`` / ``二十八山(廣雅曰…)``.
    """
    out = []
    depth = 0
    i = 0
    n = len(t)
    while i < n:
        c = t[i]
        if c in '(（':
            depth += 1
        elif c in ')）':
            depth = max(0, depth - 1)
        elif (depth == 0 and is_cjk(c) and c not in GY_DIGITS
              and i + 1 < n and t[i + 1] in '(（'):
            j = i - 1
            run = ''
            while j >= 0 and (t[j] in GY_DIGITS or t[j] in ' \u3000\t'):
                if t[j] in GY_DIGITS:
                    run = t[j] + run
                j -= 1
            if run:
                out.append((i, run, c))
        i += 1
    return out

def read_group(t, pos):
    """Read a paren group at pos; return (content, end)."""
    if pos >= len(t) or t[pos] not in '(（':
        return '', pos
    close = ')' if t[pos] == '(' else '）'
    j = t.find(close, pos + 1)
    if j < 0:
        return t[pos + 1:], len(t)
    return t[pos + 1:j], j + 1

def cn_num(s):
    d = {'一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7,
         '八': 8, '九': 9, '十': 10}
    if s == '十':
        return 10
    if s.startswith('十'):
        return 10 + d.get(s[-1], 0)
    if '十' in s:
        a, _, b = s.partition('十')
        return d.get(a, 0) * 10 + (d.get(b, 0) if b else 0)
    return d.get(s, 0)

def parse_guangyun_vol(path, tone):
    t = mandoku_text(path)
    t = re.sub(r'[\r\n]+', '', t)
    accepted = []
    next_num = 1
    for (pos, run, rch) in gy_body_headings(t):
        # a preceding TOC 第N may bleed into the run (…山第二十八　一　東);
        # pick the longest suffix that fits the expected ascending sequence
        for ln in range(len(run), 0, -1):
            num = cn_num(run[-ln:])
            if num and next_num <= num <= next_num + 3:
                break
        else:
            continue
        ann0, hend = read_group(t, pos + 1)
        accepted.append((pos, rch, ann0, hend))
        next_num = num + 1
    out = defaultdict(list)
    for i, (pos, rch, ann0, hend) in enumerate(accepted):
        end = accepted[i + 1][0] if i + 1 < len(accepted) else len(t)
        seg = t[hend:end]
        if len(seg) < 40 and '○' not in seg:
            continue
        ann0 = note_clean(ann0)
        rest_pos = 0
        while seg[rest_pos:rest_pos + 1] in '(（':
            g, rest_pos = read_group(seg, rest_pos)
            ann0 += note_clean(g)
        note_style = ann0.endswith('用')
        if not note_style and ann0:
            out[rch].append({'rh': rch, 'tone': tone, 'fq': first_fq(ann0), 'n': ann0[:160]})
        rest = seg[rest_pos:]
        for s in rest.split('○'):
            pairs = gy_pairs(s)
            if not pairs:
                continue
            fanqie = ''
            for ch, a in pairs:
                if a:
                    fanqie = first_fq(a)
                    if fanqie:
                        break
            for ch, a in pairs:
                if ch == '〓' or not a:
                    continue
                out[ch].append({'rh': rch, 'tone': tone, 'fq': fanqie,
                                'n': a[:120]})
    return out

def first_fq(s):
    m = re.search(r'([\u4e00-\u9fff]{2})切', s)
    return m.group(1) + '切' if m else ''

def step_guangyun():
    out = defaultdict(list)
    tones = ['上平聲', '下平聲', '上聲', '去聲', '入聲']
    files = vol_files('KR1j0055')
    for i, path in enumerate(files[1:6]):
        part = parse_guangyun_vol(path, tones[i] if i < 5 else '')
        for ch, es in part.items():
            out[ch].extend(es)
        print(path.split('/')[-1], len(part))
    save_json(os.path.join(BUILD, 'guangyun.json'), out)
    print('guangyun chars', len(out))

# ---------------------------------------------------------------- kangxi

def step_kangxi():
    out = {}
    path = os.path.join(CACHE, 'daizhige', 'kangxi.txt')
    n = 0
    cur = None
    with open(path, encoding='utf-8', errors='replace') as f:
        for line in f:
            cols = line.rstrip('\n').split('\t')
            if len(cols) < 4:
                if cur is not None and line.strip():
                    cur['t'] += line.strip()
                continue
            ch = cols[0].strip()
            if len(ch) != 1 or not is_cjk(ch):
                cur = None
                continue
            src = cols[1].strip()
            m = re.match(r'【(.+?)】【(.+?)】', src)
            loc = ''
            rad = ''
            if m:
                loc = m.group(1)
                rads = re.match(r'(.+?)部', m.group(2))
                rad = rads.group(1) if rads else ''
                rad = re.sub(r'字$', '', rad)
            text = cols[3].strip()
            text = re.sub(r'[\ue000-\uf8ff]', '〓', text)
            text = text.replace('\u3000', ' ')
            e = {'loc': loc, 'rad': rad, 't': text}
            prev = out.get(ch)
            if prev is None:
                out[ch] = e
                cur = e
            else:
                prev['t'] += ' ' + text
                prev['extra'] = True
                cur = prev
            # the third column carries the traditional head form
            trad = cols[2].strip()
            if len(trad) == 1 and is_cjk(trad) and trad != ch:
                te = out.get(trad)
                if te is None:
                    out[trad] = {'loc': loc, 'rad': rad, 't': text}
                elif text not in te['t']:
                    te['t'] = te['t'] + ' ' + text
                    te['extra'] = True
            n += 1
    save_json(os.path.join(BUILD, 'kangxi.json'), out)
    print('kangxi rows', n, 'chars', len(out))
    step_kangxi_yuding(out)
    s2t = s2t_map()
    for ch in list(out):
        tr = s2t.get(ch)
        if tr and tr != ch:
            e = out[ch]
            dst = out.get(tr)
            if dst is None:
                out[tr] = dict(e)
            elif e['t'] not in dst['t']:
                dst['t'] = (dst['t'] + ' ' + e['t']).strip()
                dst['yd'] = True
    save_json(os.path.join(BUILD, 'kangxi.json'), out)
    print('kangxi merged chars', len(out))

KX_YD_SPLIT = re.compile(
    r'<[^>]*御定(?:康熈|康熙)字典>'
    r'|御定(?:康熈|康熙)字典[卷巻][一二三四五六七八九十百]+(?:目[録錄])?')
KX_YD_LINE_JUNK = re.compile(
    r'^\s*(?:<[^>]*>|钦定四库全书'
    r'|御定(?:康熈|康熙)字典[卷巻][一二三四五六七八九十百]+(?:目[録錄])?\s*'
    r'|[子丑寅卯辰巳午未申酉戌亥]集\s*'
    r'|[一二三四五六七八九十]{1,3}画\s*)\s*$')
KX_YD_LINE_LOC = re.compile(
    r'^\s*([子丑寅卯辰巳午未申酉戌亥])集([上中下])(?:\s*[一二三四五六七八九十]{1,3}画)?\s*$')
KX_YD_LINE_SEC = re.compile(r'^\s*([\u3400-\u9fff])部[\s\u3000]*\S{0,4}\s*$')
KX_YD_BLOCK = re.compile(r'([^【】]*)\u3010([^】]*)\u3011')
KX_YD_PLACE = re.compile(r'^[□〓\ue000-\uf8ff]')

def step_kangxi_yuding(out):
    """四庫全書 transcription of the 御定康熙字典 (殆知閣).

    Entries are inline ``字頭【注】`` blocks; radical sections are ``X部``
    lines. This transcription preserves head characters that kangxi.txt
    lost, so its rows are merged in (duplicates appended).
    """
    path = os.path.join(CACHE, 'daizhige', 'kangxi_yuding.txt')
    if not os.path.exists(path):
        print('yuding: transcript missing, skipped')
        return
    t = open(path, encoding='utf-8', errors='replace').read()
    start = t.find('御定康熙字典卷一')
    if start < 0:
        start = t.find('御定康熈字典卷一')
    if start < 0:
        print('yuding: volume one not found, skipped')
        return
    t = t[start:]
    loc = ''
    rad = ''
    cur = None
    n = 0
    for m in KX_YD_BLOCK.finditer(t):
        run, text = m.group(1), m.group(2)
        sp = list(KX_YD_SPLIT.finditer(run))
        if sp:
            # page furniture / volume headers: everything before the last
            # one belongs to the previous entry's unbracketed tail
            run = run[sp[-1].start():]
        keep = []
        for line in run.split('\n'):
            if KX_YD_LINE_JUNK.match(line):
                continue
            ml = KX_YD_LINE_LOC.match(line)
            if ml:
                loc = ml.group(1) + '集' + ml.group(2)
                continue
            ms = KX_YD_LINE_SEC.match(line)
            if ms:
                rad = ms.group(1)
                continue
            keep.append(line)
        text = re.sub(r'[\ue000-\uf8ff]', '〓', text)
        text = text.replace('\u3000', ' ').replace('韵防', '韵会')
        h = re.sub(r'[\s\u3000]+', '', ''.join(keep))
        if not h:
            if cur is not None and text.strip():
                cur['t'] = (cur['t'] + ' ' + text).strip()
            continue
        if len(h) > 12 or re.search(r'^[卷巻][一二三四五六七八九十百]|集[上中下]', h):
            cur = None
            continue
        h = re.sub(r'^[一二三四五六七八九十]{1,3}画?(?=.)', '', h) or h
        if h.startswith('增') and len(h) > 1 and KX_YD_PLACE.match(h[1]):
            h = h[1:]
        ch = h[0]
        if not is_cjk(ch) or KX_YD_PLACE.match(h) or not text.strip():
            cur = None
            continue
        e = out.get(ch)
        if e is None:
            e = out[ch] = {'loc': loc, 'rad': rad, 't': ''}
        if text not in e['t']:
            e['t'] = (e['t'] + ' ' + text).strip() if e['t'] else text
        e['yd'] = True
        cur = e
        n += 1
    print('yuding rows', n)

# ---------------------------------------------------------------- wikisource fetch/clean

def wapi(**params):
    params.setdefault('format', 'json')
    qs = urllib.parse.urlencode(params)
    req = urllib.request.Request('https://zh.wikisource.org/w/api.php?' + qs,
                                 headers={'User-Agent': UA})
    return json.load(urllib.request.urlopen(req, timeout=60))

def fetch_ws(page):
    fn = os.path.join(CACHE, 'ws', page.replace('/', '_') + '.wikitext')
    if os.path.exists(fn):
        return open(fn, encoding='utf-8').read()
    os.makedirs(os.path.dirname(fn), exist_ok=True)
    delay = 10
    for attempt in range(6):
        try:
            d = wapi(action='parse', page=page, prop='wikitext')
            break
        except urllib.error.HTTPError as e:
            if e.code == 429 and attempt < 5:
                print(f'429 {page}, sleep {delay}', flush=True)
                time.sleep(delay)
                delay = min(delay * 2, 120)
                continue
            raise
    t = d['parse']['wikitext']['*']
    with open(fn, 'w', encoding='utf-8') as f:
        f.write(t)
    time.sleep(1.6)
    return t

def wiki_clean(s):
    s = re.sub(r'<ref[^>]*>.*?</ref>', '', s, flags=re.S)
    s = re.sub(r'<ref[^>]*/>', '', s)
    s = re.sub(r'</?(?:onlyinclude|noinclude|includeonly)[^>]*>', '', s)
    s = re.sub(r'\{\{\*\|([^}]*)\}\}', r'（\1）', s)
    s = re.sub(r'\{\{WavyBookMark\|([^}]*)\}\}', r'\1', s)
    s = re.sub(r'\{\{!\|([^|{}]*)\|([^{}]*)\}\}', lambda m: m.group(1) or m.group(2), s)
    s = re.sub(r'\{\{[^{}]*\}\}', '', s)
    s = re.sub(r'-\{([^{}]*)\}-', r'\1', s)
    s = re.sub(r'\[\[([^|\]]*)\|([^\]]*)\]\]', r'\2', s)
    s = re.sub(r'\[\[([^\]]*)\]\]', r'\1', s)
    s = re.sub(r"'''?", '', s)
    s = re.sub(r'[\ue000-\uf8ff]', '〓', s)
    s = s.replace('&nbsp;', ' ')
    return s.strip()

def ws_sections(text):
    """Split wikitext into (heading, body) sections on == X == lines."""
    out = []
    cur_h = ''
    buf = []
    for line in text.split('\n'):
        m = re.match(r'^==+\s*(.*?)\s*==+\s*$', line)
        if m:
            if buf:
                out.append((cur_h, '\n'.join(buf)))
            cur_h = m.group(1)
            buf = []
        else:
            buf.append(line)
    if buf:
        out.append((cur_h, '\n'.join(buf)))
    return out

# ---------------------------------------------------------------- 爾雅

ERYA_PIAN = re.compile(r'釋(詁|言|訓|親|宮|器|樂|天|地|丘|山|水|艸|草|木|蟲|魚|鳥|獸|畜)')
ERYA_PIAN_K = re.compile(r'釋(詁|言|訓|親|宮|器|樂|天|地|丘|山|水|艸|草|木|蟲|魚|鳥|獸|畜)第[一二三四五六七八九十]+')

def step_wsfetch():
    pages = ['爾雅']
    pages += [f'方言/卷{n}' for n in '一二三四五六七八九十']
    pages += ['方言/卷十一', '方言/卷十二', '方言/卷十三']
    pages += [f'釋名/卷{n}' for n in '一二三四五六七八']
    for p in pages:
        try:
            t = fetch_ws(p)
            print('ws', p, len(t))
        except Exception as e:
            print('ws FAIL', p, e)

def step_erya():
    # wikisource punctuated 白文 (subsections like 四時/祥 belong to current 篇)
    wt = fetch_ws('爾雅')
    by_pian = {}
    order = []
    cur = None
    for head, body in ws_sections(wt):
        hp = ERYA_PIAN.search(wiki_clean(head))
        if hp:
            cur = '釋' + hp.group(1)
            if cur not in by_pian:
                by_pian[cur] = []
                order.append(cur)
        if cur is None:
            continue
        body = wiki_clean(body)
        for r in re.split(r'<br\s*/?>', body):
            r = re.sub(r'[\r\n]+', '', r).strip()
            if not r or r.startswith('__') or r.startswith('|'):
                continue
            r = r.rstrip('。')
            if r:
                by_pian[cur].append(r)
    # kanripo 白文+郭注: split notes by position, attach to preceding 條
    kan = defaultdict(list)
    for path in vol_files('KR1j0002'):
        t = mandoku_text(path)
        t = re.sub(r'[\r\n]+', '', t)
        hs = list(ERYA_PIAN_K.finditer(t))
        for i, hm in enumerate(hs):
            pian = '釋' + hm.group(1)
            e = hs[i + 1].start() if i + 1 < len(hs) else len(t)
            seg = t[hm.end():e]
            tiaos = []
            buf = []
            notebag = []
            i2 = 0
            while i2 < len(seg):
                c = seg[i2]
                if c in '(（':
                    g, i2 = read_group(seg, i2)
                    n = note_clean(g)
                    if tiaos and not buf:
                        tiaos[-1]['notes'].append(n)
                    else:
                        notebag.append(n)
                    continue
                buf.append(c)
                if c == '也':
                    txt = ''.join(buf).strip().strip('，,')
                    if txt:
                        tiaos.append({'txt': txt, 'notes': notebag})
                    notebag = []
                    buf = []
                i2 += 1
            if notebag and tiaos:
                tiaos[-1]['notes'].extend(notebag)
            kan[pian].extend(tiaos)
    # align ws 條 to kanripo 條 by first indexed char
    out = defaultdict(list)
    for pian in order:
        tiaos = by_pian[pian]
        kl = kan.get(pian, [])
        k = 0
        for txt in tiaos:
            chars = index_chars(txt)
            first = chars[0] if chars else ''
            notes = []
            for j in range(k, min(k + 8, len(kl))):
                kc = index_chars(kl[j]['txt'].replace('，', ''))
                if kc and first and kc[0] == first:
                    notes = kl[j]['notes']
                    k = j + 1
                    break
            item = {'p': pian, 't': txt}
            if notes:
                item['n'] = notes
            for ch in chars:
                put(out, ch, item, 12)
    save_json(os.path.join(BUILD, 'erya.json'), out, compact=True)
    print('erya pieces', len(order), 'tiao', sum(len(v) for v in by_pian.values()),
          'chars', len(out), 'kanripo tiao', sum(len(v) for v in kan.values()))

# ---------------------------------------------------------------- 釋名

def step_shiming():
    out = defaultdict(list)
    for n in '一二三四五六七八':
        t = fetch_ws(f'釋名/卷{n}')
        if not t:
            continue
        for head, body in ws_sections(t):
            hp = ERYA_PIAN.search(head) or re.match(r'^釋(.+?)第', head)
            pian = ('釋' + hp.group(1)) if hp else head
            pian = re.sub(r'-\{([^{}]*)\}-', r'\1', pian)
            body = wiki_clean(body)
            for line in body.split('\n'):
                line = line.strip()
                if not line.startswith('*'):
                    continue
                line = line.lstrip('*').strip()
                if not line:
                    continue
                headword = line.split('，')[0].split('。')[0].strip()
                if not headword or not is_cjk(headword[0]):
                    continue
                item = {'p': pian, 't': line}
                for ch in index_chars(headword):
                    out[ch].append(item)
    save_json(os.path.join(BUILD, 'shiming.json'), out, compact=True)
    print('shiming chars', len(out))

# ---------------------------------------------------------------- 方言

def split_sents(para):
    out = []
    buf = []
    depth = 0
    for c in para:
        buf.append(c)
        if c in '（(':
            depth += 1
        elif c in '）)':
            depth = max(0, depth - 1)
        elif c == '。' and depth == 0:
            out.append(''.join(buf))
            buf = []
    if buf:
        out.append(''.join(buf))
    return [s.strip() for s in out if s.strip()]

def step_fangyan():
    out = defaultdict(list)
    nums = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二', '十三']
    for n in nums:
        t = fetch_ws(f'方言/卷{n}')
        if not t:
            continue
        body = wiki_clean(t)
        sents = []
        for para in body.split('\n'):
            para = para.strip()
            if not para or para.startswith('|') or para.startswith('__') or para.startswith('{{') or para.startswith('}}'):
                continue
            for s in split_sents(para):
                if len(s) >= 2:
                    sents.append(s)
        for i, s in enumerate(sents):
            item = {'p': '卷' + n, 't': s}
            for ch in index_chars(s):
                lst = out[ch]
                if len(lst) < 6:
                    lst.append(item)
    save_json(os.path.join(BUILD, 'fangyan.json'), out, compact=True)
    print('fangyan chars', len(out))

# ---------------------------------------------------------------- 廣雅

GYA_HEAD = re.compile(r'釋([詁言訓親宮器樂天地丘山水艸草木蟲魚鳥獸畜])')
GYA_BAD = re.compile(r'\([^()]*\)')

def step_guangya():
    out = defaultdict(list)
    total = 0
    for path in vol_files('KR1j0008'):
        t = mandoku_text(path)
        m = re.search(r'廣雅卷[一二三四五六七八九十]+', t)
        if not m:
            continue
        t = t[m.start():]
        hs = list(GYA_HEAD.finditer(t))
        for i, hm in enumerate(hs):
            pian = '釋' + hm.group(1)
            s = hm.end()
            # skip 第X
            mm = re.match(r'第[一二三四五六七八九十]+', t[s:])
            if mm:
                s += mm.end()
            e = hs[i + 1].start() if i + 1 < len(hs) else len(t)
            seg = t[s:e]
            seg = GYA_BAD.sub('', seg)
            seg = re.sub(r'[\s\u3000]+', '', seg)
            # split 條 on 也
            tiaos = []
            for piece in re.split(r'(?<=也)', seg):
                piece = piece.strip().strip('，,')
                if len(piece) >= 2:
                    tiaos.append(piece)
            total += len(tiaos)
            for txt in tiaos:
                item = {'p': pian, 't': txt}
                for ch in index_chars(txt):
                    put(out, ch, item, 14)
    save_json(os.path.join(BUILD, 'guangya.json'), out, compact=True)
    print('guangya tiao', total, 'chars', len(out))

# ---------------------------------------------------------------- 殆知閣 小學 texts
# 簡→繁 mapping (國標繁體 via Unihan kTraditionalVariant) so that entries in
# simplified transcriptions also land on the traditional head-char page.

_S2T = None

def s2t_map():
    global _S2T
    if _S2T is None:
        p = os.path.join(BUILD, 's2t.json')
        m = load_json(p)
        if m is None:
            import zipfile
            z = zipfile.ZipFile(os.path.join(CACHE, 'Unihan.zip'))
            name = next(n for n in z.namelist() if n.endswith('Unihan_Variants.txt'))
            m = {}
            for line in z.read(name).decode('utf-8').split('\n'):
                cols = line.split('\t')
                if len(cols) < 3 or cols[1] != 'kTraditionalVariant':
                    continue
                simp = chr(int(cols[0][2:], 16))
                for v in cols[2].split():
                    if not v.startswith('U+'):
                        continue
                    tr = chr(int(v[2:], 16))
                    if is_cjk(tr) and tr != simp and simp not in m:
                        m[simp] = tr
                        break
            save_json(p, m)
        _S2T = m
    return _S2T

def out_put(out, ch, item):
    if 't' in item:
        item['t'] = dzg_t2t(item['t'])
    if 'p' in item:
        item['p'] = dzg_t2t(item['p'])
    out[ch].append(item)
    added = [item]
    tr = s2t_map().get(ch)
    if tr and tr != ch:
        cp = dict(item)
        out[tr].append(cp)
        added.append(cp)
    return added

_OC = None
# orthodox forms OpenCC emits that differ from the GB standard traditional column
_GB_NORM = str.maketrans('爲裡啓靑敎卽旣兪尙凖', '為裏啟青教即既俞尚準')

def oc_s2t():
    """OpenCC s2t phrase trie + character map (downloaded to scripts/cache/opencc)."""
    global _OC
    if _OC is None:
        chars = {}
        with open(os.path.join(CACHE, 'opencc', 'STCharacters.txt'), encoding='utf-8') as f:
            for l in f:
                if not l.strip() or l.startswith('#'):
                    continue
                k, v = l.rstrip('\n').split('\t')[:2]
                chars[k] = v.split(' ')[0]
        trie = {}
        with open(os.path.join(CACHE, 'opencc', 'STPhrases.txt'), encoding='utf-8') as f:
            for l in f:
                if not l.strip() or l.startswith('#'):
                    continue
                k, v = l.rstrip('\n').split('\t')[:2]
                d = trie
                for c in k:
                    d = d.setdefault(c, {})
                d[''] = v.split(' ')[0]
        _OC = (trie, chars)
    return _OC

def dzg_t2t(text):
    if not text:
        return text
    trie, chars = oc_s2t()
    out = []
    i, n = 0, len(text)
    while i < n:
        d = trie
        j = i
        best = None
        while j < n and text[j] in d:
            d = d[text[j]]
            j += 1
            if '' in d:
                best = (j, d[''])
        if best and best[0] > i + 1:
            out.append(best[1])
            i = best[0]
        else:
            c = text[i]
            out.append(chars.get(c, c))
            i += 1
    return ''.join(out).translate(_GB_NORM)

DZG = os.path.join(CACHE, 'daizhige')
PUA_RE = re.compile(r'[\ue000-\uf8ff]')
BR_RE = re.compile(r'【([^】]*)】')
CJK_LINE = re.compile(r'[\u3400-\u9fff]+')
DZG_PLACE = set('防□〓')

def dzg_read(name):
    t = open(os.path.join(DZG, name + '.txt'), encoding='utf-8', errors='replace').read()
    return PUA_RE.sub('〓', t)

def dzg_body(t):
    """Skip the 四庫 提要 block; the body starts at the second 钦定四库全书."""
    i = t.find('钦定四库全书')
    if i >= 0:
        j = t.find('钦定四库全书', i + 1)
        if j > i:
            return t[j:]
    return t

DZG_FURNITURE = re.compile(
    r'^(?:钦定四库全书|总纂官|总\s*校\s*官|撰[平上去入]'
    r'|(?:类篇|集韵|龙龛手鉴|洪武正韵|古今韵会举要|五经文字|干禄字书)[卷巻]'
    r'|[^\s]{1,4}部第(?:[一二三四五六七八九十]+)?'
    r'|.{0,8}释行均.{0,8}'
    r'|卷[一二三四五六七八九十]+$)')
DZG_TONE = re.compile(r'^[平上去入]声[上下]?$')
DZG_RHYME_NUM = re.compile(r'^[一二三四五六七八九十]{1,2}$')
DZG_RHYME_LINE = re.compile(r'^[一二三四五六七八九十]{1,2}[^\s]{1,3}$')
DZG_TAG = re.compile(r'^(?:俗|通|正|古|今|或作|二俗|三俗|二正|三正|二同|三同|二古|并|误|旧藏作)$')
DZG_TAG_LEAD = re.compile(r'^(?:正|俗|通|今|古|或作|二俗|三俗)(?=[音作呼云説说曰])')
DZG_COUNT_TAIL = re.compile(r'[一二三四]$')

def dzg_note_clean(note, mode):
    n = note.strip()
    if mode in ('leipian', 'jijun'):
        n = re.sub(r'(?:文[一二三四五六七八九十]+)?(?:重音[一二三四五六七八九十]+)?$', '', n)
        if mode == 'jijun':
            n = re.sub(r'^文[一二三四五六七八九十百]+', '', n)
    elif mode == 'longkan':
        n = DZG_TAG_LEAD.sub('', n)
        if len(n) > 6:
            n = DZG_COUNT_TAIL.sub('', n)
    return n.strip()

def parse_brackets(name, rhyme=None, tags=False, group=False, maxhead=4, lead_gloss=False):
    """Generic 字頭【注】 dictionary parser (殆知閣 transcription).

    rhyme: None | 'line' (一東 style lines) | 'bracket' (【東獨用】 style)
    tags:  龍龕 variant-tag brackets like 【俗】【正】
    group: note covers the whole run of variant glyphs (干祿/五經 style);
           note text is stored as "組字｜注"
    lead_gloss: 類篇 radical-head entries carry an inline Shuowen gloss
           before the 【反切】 bracket (水準也…从水【式軌切文一】)
    """
    t = dzg_body(dzg_read(name))
    out = defaultdict(list)
    cur_tone = ''
    cur_rh = ''
    last = 0
    n = 0
    pend = []
    for m in BR_RE.finditer(t):
        run = t[last:m.start()]
        note = m.group(1).strip()
        last = m.end()
        if re.fullmatch(r'[一二三四五六七八九十百千]+字', note):
            continue
        cand = []
        skip_entry = False
        prev_buti = False
        for s in run.split('\n'):
            s = re.sub(r'^[○·\u3000\s]+', '', s).strip('\u3000 ')
            if not s:
                continue
            if prev_buti and re.fullmatch(r'[一二三四五六七八九十]+', s):
                prev_buti = False
                continue
            prev_buti = bool(re.search(r'部第$', s))
            if DZG_FURNITURE.match(s):
                continue
            if DZG_TONE.match(s):
                cur_tone = s
                cur_rh = ''
                continue
            if rhyme == 'line' and DZG_RHYME_LINE.match(s) and len(s) <= 4:
                cur_rh = s
                continue
            if group and (re.fullmatch(r'[一二三四五六七八九十百千卅廿卌卄]+[^\s]{0,3}部', s)
                          or s.startswith('凡')):
                continue
            cand.append(s)
        if rhyme == 'bracket' and cand and DZG_RHYME_NUM.match(cand[-1]) \
                and re.search(r'独用|与|通', note):
            cur_rh = cand[-1] + '·' + note[0]
            continue
        if tags and DZG_TAG.match(note):
            if cand:
                tail = cand[-1]
                mm = re.search(r'([\u3400-\u9fff]{1,%d})$' % maxhead, tail)
                if mm and len(tail) <= maxhead + 2:
                    pend = [(c, note) for c in mm.group(1)]
            continue
        if note and len(note) <= 6 and re.fullmatch(r'[俗通正古今并误或作作藏旧]+', note):
            continue
        lead = None
        heads_s = ''
        if cand:
            tail = cand[-1]
            if len(tail) > maxhead + 2:
                if lead_gloss and CJK_LINE.fullmatch(tail) and len(tail) >= 4:
                    lead = (tail[0], tail[1:])
                else:
                    skip_entry = True
            else:
                mm = re.search(r'([\u3400-\u9fff]{1,%d})$' % maxhead, tail)
                if mm:
                    heads_s = mm.group(1)
        if skip_entry or not (heads_s or pend or lead):
            pend = []
            continue
        clean = dzg_note_clean(note, name)
        p = '·'.join(x for x in (cur_tone, cur_rh) if x)
        if lead:
            ch, gloss = lead
            if clean and ch not in DZG_PLACE:
                item = {'t': (gloss + ' ' + clean).strip()}
                if p:
                    item['p'] = p
                out_put(out, ch, item)
                n += 1
            pend = []
            continue
        bad = '防' in heads_s and name in ('leipian', 'jijun')
        if group and heads_s == '部':
            bad = True
        if group and clean.startswith('凡') and len(cand[-1]) > len(heads_s) \
                and cand[-1][-len(heads_s) - 1] in '□〓':
            bad = True
        if clean and not bad:
            chars = heads_s
            if group and len(chars) > 1 and chars.endswith('部'):
                chars = chars[:-1]
            for ch, tg in pend + [(c, '') for c in chars]:
                if ch in DZG_PLACE:
                    continue
                txt = clean
                if group and heads_s:
                    txt = heads_s + '｜' + clean
                if tg:
                    txt = f'（{tg}）{txt}'
                item = {'t': txt}
                if p:
                    item['p'] = p
                out_put(out, ch, item)
                n += 1
        pend = []
    save_json(os.path.join(BUILD, name + '.json'), out, compact=True)
    print(name, 'entries', n, 'chars', len(out))

def parse_prose(name):
    """Entry = short term line followed by prose paragraph (埤雅/爾雅翼)."""
    t = dzg_body(dzg_read(name))
    lines = []
    for l in t.split('\n'):
        s = re.sub(r'^[○·\u3000\s]+', '', l.strip('\u3000 \t'))
        if s:
            lines.append(s)
    out = defaultdict(list)
    cat = ''
    yishi = False
    head = None
    buf = []
    n = 0
    CAT_RE = re.compile(r'^释[草木鸟兽虫鱼马天丘宫器乐亲]$')
    def flush():
        nonlocal head, buf, n
        if head and buf:
            txt = ''.join(buf)
            for ch in head:
                if is_cjk(ch) and ch not in DZG_PLACE:
                    item = {'t': txt}
                    if cat:
                        item['p'] = cat
                    out_put(out, ch, item)
                    n += 1
        head = None
        buf = []
    for i, s in enumerate(lines):
        if s.startswith('钦定四库全书') or re.match(r'^(?:尔雅翼|埤雅)[卷巻]', s) \
                or re.match(r'^卷[一二三四五六七八九十]+$', s):
            flush()
            yishi = False
            mm = re.search(r'释[草木鸟兽虫鱼马天]$', s)
            if mm:
                cat = mm.group(0)
            continue
        if CAT_RE.match(s):
            cat = s
            continue
        if s == '音释':
            flush()
            yishi = True
            continue
        if yishi:
            continue
        is_head = (len(s) <= 6 and CJK_LINE.fullmatch(s)
                   and i + 1 < len(lines) and len(lines[i + 1]) >= 30
                   and '【' not in lines[i + 1])
        if is_head:
            flush()
            head = s
            continue
        if head is not None:
            buf.append(s)
    flush()
    save_json(os.path.join(BUILD, name + '.json'), out, compact=True)
    print(name, 'entries', n, 'chars', len(out))

XC_HDR = re.compile(
    r'^(?:说文解字通释|系传[一二三四五六七八九十]+(?:（[^）]*）)?|文林郎|朝散大夫'
    r'|卷[第一二三四五六七八九十]+|[一二三四五六七八九十百千]+部.*|.{1,4}部'
    r'|[一二三四五六七八九十百千]+文.*|(?:今|古|籀|奇|或)?文[一二三四五六七八九十百千].*)$')
XC_DESC = re.compile(r'^(?:[上下左右][^，。]{0,7}[上下左右]|[上下左右]为)')

def step_xichuan():
    """說文解字繫傳 徐鍇 (殆知閣), per-entry lines."""
    t = dzg_read('shuowen_xichuan')
    lines = [l.strip('\u3000 \t') for l in t.split('\n')]
    lines = [s for s in lines if s]
    i0 = next((i for i, s in enumerate(lines) if s == '一部'), None)
    if i0 is None:
        i0 = 0
    out = defaultdict(list)
    cur = None
    n = 0
    for s in lines[i0:]:
        if XC_HDR.match(s):
            cur = None
            continue
        c0 = s[0]
        if not is_cjk(c0):
            if cur and c0 in '□(' and len(s) < 90:
                for it in cur:
                    it['t'] = (it['t'] + ' ' + dzg_t2t(s)).strip()
            continue
        if XC_DESC.match(s[:10]):
            cur = None
            continue
        text = re.sub(r'^(?:[（(]小篆不出[）)])', '', s[1:]).strip()
        if len(text) < 2:
            continue
        item = {'t': text}
        cur = out_put(out, c0, item)
        n += 1
    save_json(os.path.join(BUILD, 'shuowen_xichuan.json'), out, compact=True)
    print('xichuan entries', n, 'chars', len(out))

def step_leipian():
    parse_brackets('leipian', lead_gloss=True)

def step_jijun():
    parse_brackets('jijun')

def step_longkan():
    parse_brackets('longkan', tags=True)

def step_hongwu():
    parse_brackets('hongwu', rhyme='line')

def step_yunhui():
    parse_brackets('yunhui', rhyme='bracket')

def step_wujing():
    parse_brackets('wujing', group=True)

def step_ganlu():
    parse_brackets('ganlu', group=True)

def step_piya():
    parse_prose('piya')

def step_eryayi():
    parse_prose('erya_yi')

# ---------------------------------------------------------------- download assets

SEAL_DIR = os.path.join(ROOT, 'assets', 'seal')
GLYPH_DIR = os.path.join(ROOT, 'assets', 'glyphs')

def http_get(url, timeout=40, tries=4, pace=0.0, status=None):
    import urllib.error
    if status is None:
        status = {}
    delay = 5
    a = 0
    n429 = 0
    while a < tries:
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                status['code'] = 200
                return r.read()
        except urllib.error.HTTPError as e:
            status['code'] = e.code
            if e.code in (404, 403):
                return None
            if e.code == 429 and n429 < 20:
                # rate limited: honour Retry-After, don't burn a try
                n429 += 1
                ra = e.headers.get('Retry-After') if e.headers else None
                try:
                    wait = min(max(int(ra), 2), 40)
                except (TypeError, ValueError):
                    wait = delay
                time.sleep(wait)
                delay = min(delay * 2, 40)
                continue
            if a == tries - 1:
                return None
            time.sleep(delay)
            delay = min(delay * 2, 60)
        except Exception:
            status['code'] = 0
            if a == tries - 1:
                return None
            time.sleep(delay)
            delay = min(delay * 2, 60)
        finally:
            if pace:
                time.sleep(pace)
        a += 1
    return None

def save_seal_png(data, hexcp):
    from PIL import Image
    try:
        im = Image.open(io.BytesIO(data))
    except Exception:
        return False
    if im.mode in ('RGBA', 'LA', 'P'):
        im = im.convert('RGBA')
        bg = Image.new('RGBA', im.size, (255, 255, 255, 255))
        bg.alpha_composite(im)
        im = bg
    im = im.convert('L')
    if max(im.size) > 256:
        im.thumbnail((256, 256))
    fn = os.path.join(SEAL_DIR, hexcp + '.png')
    im.save(fn, 'PNG', optimize=True)
    return True

def step_download():
    from concurrent.futures import ThreadPoolExecutor
    os.makedirs(SEAL_DIR, exist_ok=True)
    os.makedirs(GLYPH_DIR, exist_ok=True)
    # 1) 說文小篆 PNGs
    sw = load_json(os.path.join(BUILD, 'shuowen.json')) or {}
    cps = set()
    for ch, e in (sw.get('main') or {}).items():
        s = e.get('seal') or ''
        if len(s) == 1:
            cps.add(f'{ord(s):x}')
    for ch, e in (sw.get('variants') or {}).items():
        s = e.get('seal') or ''
        if len(s) == 1:
            cps.add(f'{ord(s):x}')
    todo = [h for h in sorted(cps) if not os.path.exists(os.path.join(SEAL_DIR, h + '.png'))]
    print('seal pngs: total', len(cps), 'todo', len(todo), flush=True)

    def dl_seal(h):
        d = http_get(f'https://www.shuowen.org/image/{h[:2]}/{h}.png', tries=3)
        if d:
            save_seal_png(d, h)
            return 1
        return 0
    done = 0
    with ThreadPoolExecutor(max_workers=4) as ex:
        for r in ex.map(dl_seal, todo):
            done += r
            if done % 500 == 0:
                print('seal done', done, flush=True)
    print('seal downloaded', done, flush=True)

    # 2) glyph SVGs: hanzi-glyphs repo (CC0 layers) + ACC bigseal/liushutong (Commons)
    local_index = defaultdict(lambda: defaultdict(list))

    # 2a) repo layers
    repo = load_json(os.path.join(BUILD, 'glyphs_repo.json')) or {}
    root = repo_root()
    imported = failed = 0
    if repo and root:
        for ch in sorted(repo):
            cp = f'{ord(ch):x}'
            for script in GLYPH_ORDER:
                recs = repo[ch].get(script) or []
                if not recs:
                    continue
                cap = GLYPH_CAPS.get(script, 2)
                for i, rec in enumerate(recs[:cap], 1):
                    lname = f'{cp}-{script}-{i}.svg'
                    dst = os.path.join(GLYPH_DIR, lname)
                    if os.path.exists(dst):
                        local_index[ch][script].append({'f': lname, 'p': ''})
                        imported += 1
                        continue
                    srcfn = os.path.join(root, 'glyphs', *rec['f'].split('/'))
                    try:
                        data = open(srcfn, 'rb').read()
                    except OSError:
                        failed += 1
                        continue
                    try:
                        data = slim_svg(data)
                    except Exception:
                        pass
                    with open(dst, 'wb') as f:
                        f.write(data)
                    local_index[ch][script].append({'f': lname, 'p': ''})
                    imported += 1
    print('repo imported', imported, 'failed', failed, flush=True)

    def finalize(clean=False):
        if clean:
            refs = {rec['f'] for ch in local_index
                    for s in local_index[ch] for rec in local_index[ch][s]}
            for fn in os.listdir(GLYPH_DIR):
                if fn.endswith('.svg') and fn not in refs:
                    os.remove(os.path.join(GLYPH_DIR, fn))
        save_json(os.path.join(BUILD, 'glyphs_local.json'),
                  {k: dict(v) for k, v in local_index.items()})

    finalize()

    # 2b) ACC files for scripts the repo lacks (大篆/六書通), via polite crawler
    gl = load_json(os.path.join(BUILD, 'glyphs.json')) or {}
    tasks = []
    for ch in sorted(gl):
        cp = f'{ord(ch):x}'
        for script in ('bigseal', 'liushutong'):
            recs = gl[ch].get(script) or []
            cap = GLYPH_CAPS.get(script, 2)
            i = 0
            for rec in recs:
                src = rec.get('f', '')
                if not src.lower().endswith('.svg'):
                    continue
                i += 1
                if i > cap:
                    break
                lname = f'{cp}-{script}-{i}.svg'
                local_index[ch][script].append({'f': lname, 'p': rec.get('p', '')})
                tasks.append((src, lname))
    need = [(src, ln) for src, ln in tasks if not os.path.exists(os.path.join(GLYPH_DIR, ln))]
    print('acc svgs: total', len(tasks), 'todo', len(need), flush=True)

    # single polite crawler: upload.wikimedia.org throttles per-IP bursts hard,
    # so pace adaptively instead of using a thread pool; BD_PROXY optionally
    # routes requests through a different egress to dodge the throttle bucket
    import urllib.error
    _proxy = os.environ.get('BD_PROXY')
    _opener = urllib.request.build_opener(
        urllib.request.ProxyHandler({'http': _proxy, 'https': _proxy})) if _proxy \
        else urllib.request.build_opener()
    st = {'pace': 0.5, 'ok': 0, 'done': 0, 'fails': []}

    def fetch(src):
        fn = urllib.parse.quote(src.replace(' ', '_'))
        h = hashlib.md5(src.replace(' ', '_').encode('utf-8')).hexdigest()
        orig = f'https://upload.wikimedia.org/wikipedia/commons/{h[0]}/{h[:2]}/{fn}'
        wb = 'https://web.archive.org/web/2024id_/' + orig
        # 1) Wayback first via the proxy egress: upload.wikimedia.org hands out
        # 10-minute IP bans (Retry-After 600) after bursts of only a few
        # requests, while the archive responds in 1-3 seconds through the proxy
        for _ in range(2):
            try:
                req = urllib.request.Request(wb, headers={'User-Agent': UA})
                with _opener.open(req, timeout=25) as r:
                    data = r.read()
                head = data[:2000]
                if b'<svg' in head or b'<?xml' in data[:200]:
                    st['ok'] += 1
                    if st['ok'] >= 30 and st['pace'] > 0.5:
                        st['pace'] = max(0.5, st['pace'] - 0.1)
                        st['ok'] = 0
                    time.sleep(st['pace'])
                    return data, 200
                break
            except urllib.error.HTTPError as e:
                if e.code in (404, 403):
                    break
                time.sleep(2)
            except Exception:
                time.sleep(2)
        # 2) direct fallback for files the archive lacks
        for _ in range(2):
            try:
                req = urllib.request.Request(orig, headers={'User-Agent': UA})
                with _opener.open(req, timeout=15) as r:
                    data = r.read()
                time.sleep(st['pace'])
                return data, 200
            except urllib.error.HTTPError as e:
                if e.code in (404, 403):
                    time.sleep(st['pace'])
                    return None, e.code
                if e.code == 429:
                    ra = e.headers.get('Retry-After') if e.headers else None
                    try:
                        wait = int(ra or 30)
                    except (TypeError, ValueError):
                        wait = 30
                    # long bans: give up on this file instead of hammering
                    if wait >= 120:
                        return None, 429
                    time.sleep(max(wait, 2))
                    continue
                time.sleep(2)
            except Exception:
                time.sleep(2)
        return None, 0

    processed = 0
    t0 = time.time()
    for src, lname in need:
        d, code = fetch(src)
        processed += 1
        if d:
            try:
                s = minify_svg(d)
            except Exception:
                s = d
            with open(os.path.join(GLYPH_DIR, lname), 'wb') as f:
                f.write(s)
            st['done'] += 1
        elif code not in (404, 403):
            st['fails'].append((src, lname))
        if processed % 50 == 0:
            rate = processed / max(1e-9, time.time() - t0)
            print('svg', processed, 'of', len(need), 'ok', st['done'],
                  'pace', round(st['pace'], 2), 'rate', round(rate, 2), '/s', flush=True)
    if st['fails']:
        print('svg retry pass', len(st['fails']), flush=True)
        for src, lname in st['fails']:
            d, _ = fetch(src)
            if d:
                try:
                    s = minify_svg(d)
                except Exception:
                    s = d
                with open(os.path.join(GLYPH_DIR, lname), 'wb') as f:
                    f.write(s)
                st['done'] += 1
    print('svg downloaded', st['done'], flush=True)
    finalize(clean=True)

SVG_ATTR = re.compile(r'\s(?:inkscape|sodipodi|xmlns:dc|xmlns:cc|xmlns:rdf|xmlns:svg|xmlns:inkscape|xmlns:sodipodi|xmlns:i|dc|cc|rdf):[\w.-]*="[^"]*"')
SVG_PATH_D = re.compile(r'\sd="([^"]*)"')
SVG_NUM = re.compile(r'(?<![\w.])-?\d+\.\d+')

def slim_svg(data):
    s = minify_svg(data)
    t = s.decode('utf-8', 'replace')
    t = t.replace(' enable-background="new 0 0 400 400"', '')
    t = SVG_PATH_D.sub(
        lambda m: ' d="' + SVG_NUM.sub(lambda x: '%.0f' % float(x.group(0)), m.group(1)) + '"', t)
    return t.encode('utf-8')

def minify_svg(data):
    s = data.decode('utf-8', 'replace')
    s = re.sub(r'<\?xml[^>]*\?>', '', s)
    s = re.sub(r'<!DOCTYPE[^>]*>', '', s, flags=re.S)
    s = re.sub(r'<!--.*?-->', '', s, flags=re.S)
    s = re.sub(r'<metadata[\s\S]*?</metadata>', '', s)
    s = re.sub(r'<sodipodi:namedview[\s\S]*?(?:/>|</sodipodi:namedview>)', '', s)
    s = re.sub(r'<(title|desc)>.*?</\1>', '', s)
    s = SVG_ATTR.sub('', s)
    s = re.sub(r'>\s+<', '><', s)
    s = re.sub(r'\s{2,}', ' ', s).strip()
    return s.encode('utf-8')

GLYPH_SCRIPTS = {'oracle', 'bronze', 'bigseal', 'silk', 'slip', 'seal',
                 'clerical', 'liushutong', 'kaishu', 'ancient'}
GLYPH_CAPS = {'oracle': 2, 'bronze': 2, 'seal': 2, 'bigseal': 2, 'silk': 1,
              'slip': 1, 'clerical': 1, 'liushutong': 2, 'kaishu': 1, 'ancient': 1}
GLYPH_ORDER = ['oracle', 'bronze', 'bigseal', 'silk', 'slip', 'seal',
               'clerical', 'liushutong', 'kaishu', 'ancient']
REPO_SCRIPTS = {'oracle-bone': 'oracle', 'bronze': 'bronze', 'seal': 'seal',
                'clerical': 'clerical', 'chu': 'silk', 'qin': 'slip',
                'guwen': 'ancient', 'regular': 'kaishu'}

def repo_root():
    for pat in ('hanzi-glyphs/*/glyphs.csv', 'hanzi-glyphs/glyphs.csv'):
        hits = glob.glob(os.path.join(CACHE, pat))
        if hits:
            return os.path.dirname(hits[0])
    return None

def step_glyphs_repo():
    root = repo_root()
    if not root:
        print('hanzi-glyphs repo not extracted')
        return
    out = defaultdict(lambda: defaultdict(list))
    n = 0
    with open(os.path.join(root, 'glyphs.csv'), encoding='utf-8', newline='') as f:
        for row in csv.DictReader(f):
            script = REPO_SCRIPTS.get(row.get('layer') or '')
            if not script:
                continue
            path = row.get('path') or ''
            u = (row.get('unicode') or '').strip()
            if not path.lower().endswith('.svg') or not u:
                continue
            try:
                cp = int(u, 16)
            except ValueError:
                continue
            if not (0x3400 <= cp <= 0x9fff or 0xf900 <= cp <= 0xfaff
                    or 0x20000 <= cp <= 0x3ffff):
                continue
            out[chr(cp)][script].append({'f': row['layer'] + '/' + path})
            n += 1
    res = {ch: dict(d) for ch, d in out.items()}
    save_json(os.path.join(BUILD, 'glyphs_repo.json'), res)
    print('repo glyph recs', n, 'chars', len(res))

def step_glyphs():
    merged = os.path.join(CACHE, 'research', 'acc_records.json')
    recs_f = os.path.join(CACHE, 'research', 'acc_records.jsonl')
    by_char = defaultdict(lambda: defaultdict(list))
    n = 0

    def take(r):
        nonlocal n
        ch = r.get('char', '')
        script = (r.get('script') or '').lower()
        if len(ch) != 1 or not is_cjk(ch) or script not in GLYPH_SCRIPTS:
            return
        title = r.get('title', '')
        fn = title.replace('File:', '')
        by_char[ch][script].append({'f': fn, 'p': r.get('period', '')})
        n += 1

    if os.path.exists(merged):
        for r in json.load(open(merged, encoding='utf-8')):
            take(r)
    elif os.path.exists(recs_f):
        with open(recs_f, encoding='utf-8') as f:
            for line in f:
                try:
                    take(json.loads(line))
                except Exception:
                    pass
    out = {ch: dict(sorted(scripts.items())) for ch, scripts in by_char.items()}
    save_json(os.path.join(BUILD, 'glyphs.json'), out)
    print('acc recs used', n, 'chars', len(out))

# ---------------------------------------------------------------- shard assembly

SOURCES = [
    {'id': 'shuowen', 'zh': '《說文解字》許慎撰', 'en': 'Shuowen Jiezi (Xu Shen)',
     'license': 'Apache-2.0 (data)', 'url': 'https://github.com/shuowenjiezi/shuowen'},
    {'id': 'duan', 'zh': '《說文解字注》段玉裁', 'en': 'Shuowen Jiezi Zhu (Duan Yucai)',
     'license': 'Apache-2.0 (data)', 'url': 'https://github.com/shuowenjiezi/shuowen'},
    {'id': 'seal', 'zh': '說文小篆字形', 'en': 'Shuowen seal glyphs',
     'license': 'Apache-2.0 (data)', 'url': 'https://www.shuowen.org/'},
    {'id': 'yupian', 'zh': '《重修玉篇》顧野王、陳彭年等', 'en': 'Yupian (Song edition)',
     'license': 'SBCK/WYG via Kanripo, CC BY-SA', 'url': 'https://www.kanripo.org/'},
    {'id': 'guangyun', 'zh': '《重修廣韻》陳彭年等', 'en': 'Guangyun (Song edition)',
     'license': 'WYG via Kanripo, CC BY-SA', 'url': 'https://www.kanripo.org/'},
    {'id': 'guangya', 'zh': '《廣雅》張揖', 'en': 'Guangya (Zhang Yi)',
     'license': 'WYG via Kanripo, CC BY-SA', 'url': 'https://www.kanripo.org/'},
    {'id': 'erya', 'zh': '《爾雅》及郭璞注', 'en': 'Erya with Guo Pu commentary',
     'license': 'PD original; zh.wikisource CC BY-SA / SBCK', 'url': 'https://zh.wikisource.org/wiki/爾雅'},
    {'id': 'shiming', 'zh': '《釋名》劉熙', 'en': 'Shiming (Liu Xi)',
     'license': 'PD original; zh.wikisource CC BY-SA', 'url': 'https://zh.wikisource.org/wiki/釋名'},
    {'id': 'fangyan', 'zh': '《方言》揚雄、郭璞注', 'en': 'Fangyan (Yang Xiong)',
     'license': 'PD original; zh.wikisource CC BY-SA', 'url': 'https://zh.wikisource.org/wiki/方言'},
    {'id': 'kangxi', 'zh': '《康熙字典》', 'en': 'Kangxi Dictionary',
     'license': 'PD original; 殆知閣 transcription', 'url': 'https://github.com/garychowcmu/daizhigev20'},
    {'id': 'xichuan', 'zh': '《說文解字繫傳》徐鍇', 'en': 'Shuowen Jiezi Xichuan (Xu Kai)',
     'license': 'PD original; 殆知閣 transcription', 'url': 'https://github.com/garychowcmu/daizhigev20'},
    {'id': 'leipian', 'zh': '《類篇》司馬光等', 'en': 'Leipian (Sima Guang et al.)',
     'license': 'PD original; 殆知閣 transcription', 'url': 'https://github.com/garychowcmu/daizhigev20'},
    {'id': 'jijun', 'zh': '《集韻》丁度等', 'en': 'Jiyun (Ding Du et al.)',
     'license': 'PD original; 殆知閣 transcription', 'url': 'https://github.com/garychowcmu/daizhigev20'},
    {'id': 'longkan', 'zh': '《龍龕手鑑》行均', 'en': 'Longkan Shoujian (Xingjun)',
     'license': 'PD original; 殆知閣 transcription', 'url': 'https://github.com/garychowcmu/daizhigev20'},
    {'id': 'hongwu', 'zh': '《洪武正韻》樂韶鳳等', 'en': 'Hongwu Zhengyun',
     'license': 'PD original; 殆知閣 transcription', 'url': 'https://github.com/garychowcmu/daizhigev20'},
    {'id': 'yunhui', 'zh': '《古今韻會舉要》熊忠', 'en': 'Gujin Yunhui Juyao (Xiong Zhong)',
     'license': 'PD original; 殆知閣 transcription', 'url': 'https://github.com/garychowcmu/daizhigev20'},
    {'id': 'wujing', 'zh': '《五經文字》張參', 'en': 'Wujing Wenzi (Zhang Can)',
     'license': 'PD original; 殆知閣 transcription', 'url': 'https://github.com/garychowcmu/daizhigev20'},
    {'id': 'ganlu', 'zh': '《干祿字書》顏元孫', 'en': 'Ganlu Zishu (Yan Yuansun)',
     'license': 'PD original; 殆知閣 transcription', 'url': 'https://github.com/garychowcmu/daizhigev20'},
    {'id': 'piya', 'zh': '《埤雅》陸佃', 'en': 'Piya (Lu Dian)',
     'license': 'PD original; 殆知閣 transcription', 'url': 'https://github.com/garychowcmu/daizhigev20'},
    {'id': 'eryayi', 'zh': '《爾雅翼》羅願', 'en': 'Erya Yi (Luo Yuan)',
     'license': 'PD original; 殆知閣 transcription', 'url': 'https://github.com/garychowcmu/daizhigev20'},
    {'id': 'acc', 'zh': '漢字字形演變圖（大篆／六書通）', 'en': 'Glyph evolution (ACC, Wikimedia Commons)',
     'license': 'Public domain', 'url': 'https://commons.wikimedia.org/wiki/Commons:Ancient_Chinese_characters_project'},
    {'id': 'hanziglyphs', 'zh': '歷代字形庫（甲骨／金文／楚簡／秦簡／篆／隸／楷）', 'en': 'Historical glyph layers (hanzi-glyphs)',
     'license': 'CC0 1.0 / CC BY 4.0', 'url': 'https://github.com/zhouyongh/hanzi-glyphs'},
]

def trim(lst, cap):
    lst = sorted(lst, key=lambda x: len(x.get('t') or x.get('n') or ''))
    more = max(0, len(lst) - cap)
    return lst[:cap], more

KR_REF = re.compile(r'&KR\d+;')
KX_PAIR = re.compile(r'<([\u3400-\u9fff])([\u3400-\u9fff])>')

def wnorm(t):
    if not isinstance(t, str):
        return t
    t = KR_REF.sub('〓', t)
    if '&lt;' in t or '&gt;' in t or '&amp;' in t:
        t = t.replace('&lt;', '<').replace('&gt;', '>').replace('&amp;', '&')
    t = KX_PAIR.sub(r'⿰\1\2', t)
    return t.translate(_GB_NORM)

def fix_dict_entry(r):
    if 't' in r:
        r['t'] = wnorm(r['t'])
    if 'n' in r:
        r['n'] = [wnorm(x) for x in r['n']] if isinstance(r['n'], list) else wnorm(r['n'])
    if 'fq' in r:
        r['fq'] = wnorm(r['fq'])

def norm_deep(o):
    if isinstance(o, str):
        return o.translate(_GB_NORM)
    if isinstance(o, list):
        return [norm_deep(x) for x in o]
    if isinstance(o, dict):
        return {k: norm_deep(v) for k, v in o.items()}
    return o

def step_shard():
    import datetime
    sw = load_json(os.path.join(BUILD, 'shuowen.json')) or {'main': {}, 'variants': {}}
    swm = sw.get('main') or {}
    swv = sw.get('variants') or {}
    yp = load_json(os.path.join(BUILD, 'yupian.json')) or {}
    gy = load_json(os.path.join(BUILD, 'guangyun.json')) or {}
    kx = load_json(os.path.join(BUILD, 'kangxi.json')) or {}
    ey = load_json(os.path.join(BUILD, 'erya.json')) or {}
    sm = load_json(os.path.join(BUILD, 'shiming.json')) or {}
    fy = load_json(os.path.join(BUILD, 'fangyan.json')) or {}
    gya = load_json(os.path.join(BUILD, 'guangya.json')) or {}
    gl = load_json(os.path.join(BUILD, 'glyphs_local.json')) or {}
    dz = {}
    for key, fname, cap in (('xichuan', 'shuowen_xichuan', 2), ('leipian', 'leipian', 4),
                            ('jijun', 'jijun', 4), ('longkan', 'longkan', 3),
                            ('hongwu', 'hongwu', 3), ('yunhui', 'yunhui', 3),
                            ('wujing', 'wujing', 3), ('ganlu', 'ganlu', 3),
                            ('piya', 'piya', 3), ('eryayi', 'erya_yi', 3)):
        dz[key] = (load_json(os.path.join(BUILD, fname + '.json')) or {}, cap)

    chars = set(swm) | set(swv) | set(yp) | set(gy) | set(kx) | set(ey) | set(sm) | set(fy) | set(gya) | set(gl)
    for src, _cap in dz.values():
        chars |= set(src)
    stats = defaultdict(int)
    pages = defaultdict(dict)
    for ch in chars:
        e = {}
        if ch in swm:
            e['sw'] = norm_deep(swm[ch])
            stats['sw'] += 1
            seal = e['sw'].get('seal') or ''
            if len(seal) == 1:
                hx = f'{ord(seal):x}'
                if os.path.exists(os.path.join(SEAL_DIR, hx + '.png')):
                    e['sw']['sealimg'] = hx
        elif ch in swv:
            e['swv'] = norm_deep(dict(swv[ch]))
            stats['swv'] += 1
            seal = e['swv'].get('seal') or ''
            if len(seal) == 1:
                hx = f'{ord(seal):x}'
                if os.path.exists(os.path.join(SEAL_DIR, hx + '.png')):
                    e['swv']['sealimg'] = hx
        if ch in gl:
            g2 = {}
            for script, arr in gl[ch].items():
                cap = GLYPH_CAPS.get(script, 2)
                lst = []
                for rec in arr[:cap]:
                    fn = os.path.join(GLYPH_DIR, rec['f'])
                    if os.path.exists(fn):
                        lst.append({'f': rec['f'], 'p': rec.get('p', '')})
                if lst:
                    g2[script] = lst
            if g2:
                e['gl'] = g2
                stats['gl'] += 1
        d = {}
        if ch in yp:
            lst = []
            for r in yp[ch]:
                r = dict(r)
                fix_dict_entry(r)
                t = r.get('t') or ''
                fq = r.get('fq') or ''
                if fq and t.startswith(fq):
                    r['t'] = t[len(fq):].lstrip('，。 ')
                lst.append(r)
            lst, more = trim(lst, 3)
            d['yupian'] = lst
            stats['yupian'] += 1
        if ch in gy:
            seen = set()
            lst = []
            for r0 in gy[ch]:
                r = dict(r0)
                fix_dict_entry(r)
                k = (r.get('rh'), r.get('tone'), r.get('fq'), (r.get('n') or '')[:8])
                if k in seen:
                    continue
                seen.add(k)
                lst.append(r)
            d['guangyun'], gm = trim(lst, 6)
            stats['guangyun'] += 1
        if ch in kx:
            k = dict(kx[ch])
            k['t'] = wnorm(k.get('t'))
            d['kangxi'] = k
            stats['kangxi'] += 1
        for key, src, cap in (('guangya', gya, 10), ('erya', ey, 10),
                              ('shiming', sm, 8), ('fangyan', fy, 6)):
            if ch in src:
                lst = []
                for r in src[ch]:
                    r = dict(r)
                    fix_dict_entry(r)
                    lst.append(r)
                lst, more = trim(lst, cap)
                d[key] = {'l': lst, 'more': more}
                stats[key] += 1
        for key, (src, cap) in dz.items():
            if ch in src:
                seen = set()
                lst = []
                for r in src[ch]:
                    r = dict(r)
                    fix_dict_entry(r)
                    t = r.get('t') or ''
                    if t in seen:
                        continue
                    seen.add(t)
                    lst.append(r)
                lst, more = trim(lst, cap)
                d[key] = {'l': lst, 'more': more}
                stats[key] += 1
        if d:
            e['dicts'] = d
        if e:
            page = f'{ord(ch) & ~0xFF:04x}'
            pages[page][ch] = e

    wd = os.path.join(ROOT, 'data', 'worddata')
    os.makedirs(wd, exist_ok=True)
    for old in os.listdir(wd):
        if old.endswith('.json'):
            os.remove(os.path.join(wd, old))
    page_meta = {}
    total_bytes = 0
    for page, data in pages.items():
        fn = os.path.join(wd, page + '.json')
        save_json(fn, data)
        b = os.path.getsize(fn)
        total_bytes += b
        page_meta[page] = {'n': len(data), 'b': b}
    index = {
        'generated': datetime.datetime.now(datetime.timezone.utc).isoformat(),
        'schema': 1,
        'counts': {'chars': len(chars), 'shards': len(pages), 'bytes': total_bytes, **stats},
        'sources': SOURCES,
        'scriptOrder': ['oracle', 'bronze', 'bigseal', 'silk', 'slip', 'seal',
                        'clerical', 'liushutong', 'kaishu', 'ancient'],
    }
    save_json(os.path.join(wd, 'index.json'), index)
    print('shards', len(pages), 'chars', len(chars), 'bytes', total_bytes)
    print('stats', dict(stats))

if __name__ == '__main__':
    cmd = sys.argv[1] if len(sys.argv) > 1 else 'help'
    fn = globals().get('step_' + cmd)
    if not fn:
        print(__doc__)
        sys.exit(1)
    fn()
