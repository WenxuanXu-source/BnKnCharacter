# -*- coding: utf-8 -*-
"""Build data/bronze-drafts.json: auto four-font composition drafts for the
ZKing golden-text glyphs, seeded from the CHISE IDS of each glyph's primary
standard-character gloss.

Only the primary gloss (first entry of jinwen.json row[3]) is used: falling
back to a secondary gloss would compose a different standard character.
A draft is emitted when that gloss has a complete IDS whose leaves are all
present in at least one of the four composition faces.

Inputs (paths are local to the owner's machine):
  ../.scratch/ids.txt                          CHISE IDS database
  C:/Windows/Fonts/{simkai,simfang,simhei,mingliu}
Output:
  data/bronze-drafts.json
    chars: {hex: [gloss, ids, maskHex]}  mask bits follow order[]
    stats: per-class counts over the whole 6,536 glyph library
"""
import json
import os
import sys
import collections
from fontTools.ttLib import TTFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
IDS_PATH = os.environ.get('BNK_IDS', os.path.join(os.path.dirname(ROOT), '.scratch', 'ids.txt'))
OUT = os.path.join(ROOT, 'data', 'bronze-drafts.json')

ORDER = ['kaiti', 'pmingliu', 'fangsong', 'simhei']
FONTS = {
    'kaiti': ('C:/Windows/Fonts/simkai.ttf', None),
    'pmingliu': ('C:/Windows/Fonts/mingliu.ttc', 1),
    'fangsong': ('C:/Windows/Fonts/simfang.ttf', None),
    'simhei': ('C:/Windows/Fonts/simhei.ttf', None),
}
PRESETS = {0xAC08, 0xAE6E, 0xAC7F, 0xBC3F}
OPS = set(chr(c) for c in range(0x2FF0, 0x3000))


def is_placeholder(ch):
    cp = ord(ch)
    return 0x2460 <= cp <= 0x2473 or ch in '?？'


def parse_leaves(s):
    """Split an IDS string into leaves; None when anything is unencodable."""
    i = 0
    n = len(s)
    leaves = []

    def parse():
        nonlocal i
        if i >= n:
            return False
        ch = s[i]
        if ch in OPS:
            arity = 3 if ch in '⿲⿳' else (1 if ch in '⿾⿿' else 2)
            i += 1
            for _ in range(arity):
                if not parse():
                    return False
            return True
        i += 1
        if is_placeholder(ch):
            return False
        leaves.append(ch)
        return True

    if not n or not parse() or i != n:
        return None
    return leaves


def load_ids():
    ids = {}
    with open(IDS_PATH, encoding='utf-8') as fh:
        for line in fh:
            if line.startswith('#') or not line.strip():
                continue
            parts = line.rstrip('\n').split('\t')
            if len(parts) < 3:
                continue
            try:
                cp = int(parts[0][2:], 16)
            except ValueError:
                continue
            ids.setdefault(cp, parts[2])
    return ids


def main():
    cmaps = {}
    for fid, (path, idx) in FONTS.items():
        f = TTFont(path, fontNumber=idx) if idx is not None else TTFont(path)
        cmaps[fid] = set(f.getBestCmap().keys())
        print(fid, 'cmap', len(cmaps[fid]), file=sys.stderr)

    ids = load_ids()
    rows = json.load(open(os.path.join(ROOT, 'data', 'jinwen.json'), encoding='utf-8'))['chars']

    stats = collections.Counter()
    chars = {}
    for r in rows:
        ch = r[0]
        cp = ord(ch)
        glosses = [g for g in (r[3] or '').split(',') if g]
        if not glosses:
            stats['nogloss'] += 1
            continue
        g = glosses[0]
        if len(g) != 1:
            stats['multi'] += 1
            continue
        s = ids.get(ord(g))
        if not s or s == g:
            stats['noids'] += 1
            continue
        leaves = parse_leaves(s)
        if leaves is None:
            stats['ph'] += 1
            continue
        mask = 0
        for bi, fid in enumerate(ORDER):
            if all(ord(l) in cmaps[fid] for l in leaves):
                mask |= 1 << bi
        if mask == 0:
            stats['nofont'] += 1
            continue
        stats['full' if mask == 0xF else 'part'] += 1
        chars[format(cp, 'x')] = [g, s, format(mask, 'x')]

    out = {
        'schema': 1,
        'order': ORDER,
        'total': len(rows),
        'stats': dict(stats),
        'chars': chars,
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w', encoding='utf-8') as fh:
        json.dump(out, fh, ensure_ascii=False, separators=(',', ':'))
    print('drafts', len(chars), 'stats', dict(stats), 'bytes', os.path.getsize(OUT))


if __name__ == '__main__':
    main()
