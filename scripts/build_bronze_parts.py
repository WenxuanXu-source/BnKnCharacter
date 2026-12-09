# -*- coding: utf-8 -*-
"""Build data/bronze-parts.json — 大爆炸部件 × 四體可用性表。

Reads data/bang-components.json (9,631 parts mined from IDS),
checks each part against the four Windows fonts the bronze workbench
composes with, and writes a compact table:

  { schema, order: ['kaiti','pmingliu','fangsong','simhei'],
    total, chars: '…', freq: [...], masks: '…' }   # one hex digit per char

Font sources (Windows):
  simkai.ttf              KaiTi
  mingliu.ttc  index 1    PMingLiU
  simfang.ttf             FangSong
  simhei.ttf              SimHei
"""
import json
import os
import sys
from fontTools.ttLib import TTFont, TTCollection

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONTS = os.path.join(os.environ.get('WINDIR', 'C:/Windows'), 'Fonts')
TRAD = os.path.join(ROOT, 'scripts', 'component-trad.json')

ORDER = ('kaiti', 'pmingliu', 'fangsong', 'simhei')


def load_trad():
    try:
        with open(TRAD, encoding='utf-8') as f:
            m = json.load(f)
    except FileNotFoundError:
        return {}
    return {k: v for k, v in m.items() if len(k) == 1 and len(v) == 1}


def cmap_of(name, ttc=None):
    path = os.path.join(FONTS, name)
    if ttc is None:
        return set(TTFont(path).getBestCmap())
    return set(TTCollection(path).fonts[ttc].getBestCmap())


def main():
    comp = json.load(open(os.path.join(ROOT, 'data', 'bang-components.json'), encoding='utf-8'))
    trad = load_trad()
    parts = {}
    for ch, meta in comp['components'].items():
        t = trad.get(ch, ch)
        if t in parts:
            parts[t][0] += meta[0]
        else:
            parts[t] = list(meta)

    cmaps = {
        'kaiti': cmap_of('simkai.ttf'),
        'pmingliu': cmap_of('mingliu.ttc', 1),
        'fangsong': cmap_of('simfang.ttf'),
        'simhei': cmap_of('simhei.ttf'),
    }

    chars = ''.join(parts)                # insertion order = frequency desc
    freq = [parts[c][0] for c in chars]
    masks = []
    for c in chars:
        o = ord(c)
        m = 0
        for i, fid in enumerate(ORDER):
            if o in cmaps[fid]:
                m |= 1 << i
        masks.append('%x' % m)

    out = {
        'schema': 1,
        'order': list(ORDER),
        'total': len(chars),
        'chars': chars,
        'freq': freq,
        'masks': ''.join(masks),
    }
    dst = os.path.join(ROOT, 'data', 'bronze-parts.json')
    with open(dst, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
        f.write('\n')

    n = len(chars)
    full = sum(1 for m in masks if m == 'f')
    some = sum(1 for m in masks if m != '0')
    none = n - some
    print('total %d  bytes %d' % (n, os.path.getsize(dst)))
    print('all four %d | at least one %d | none %d' % (full, some, none))
    for i, fid in enumerate(ORDER):
        print('  %-9s %d' % (fid, sum(1 for m in masks if int(m, 16) >> i & 1)))


if __name__ == '__main__':
    sys.exit(main())
