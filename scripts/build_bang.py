#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Build data/bang-components.json — the 漢字部件庫 behind the 大爆炸 board.

Scans data/search.json (one IDS record per character, kIDS/CHISE lineage) and
expands every character recursively through its components' own records, then
tallies each distinct component's document frequency (how many characters'
full decompositions contain it).

Circled digits U+2460–U+2473 (②③⑦ …) are kIDS placeholders for unencoded
components and are kept in decomposition trees but excluded from the library.
"""
import json
import os
import sys
import unicodedata

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'data', 'search.json')
OUT = os.path.join(ROOT, 'data', 'bang-components.json')
TRAD = os.path.join(ROOT, 'scripts', 'component-trad.json')


def load_trad():
    # Curated simplified→Traditional map shared with build-data.mjs; the
    # component library is presented in Traditional, decomposition keys are not.
    try:
        with open(TRAD, encoding='utf-8') as f:
            m = json.load(f)
    except FileNotFoundError:
        return {}
    return {k: v for k, v in m.items() if len(k) == 1 and len(v) == 1}


def merge_trad(comps):
    trad = load_trad()
    merged = {}
    for ch, meta in comps.items():
        t = trad.get(ch, ch)
        if t in merged:
            merged[t][0] += meta[0]
        else:
            merged[t] = list(meta)
    return merged
OPS = set('⿰⿱⿲⿳⿴⿵⿶⿷⿸⿹⿺⿻⿼⿽⿾⿿')
ARITY = {op: (3 if op in '⿲⿳' else 1 if op in '⿾⿿' else 2) for op in OPS}
SEP = '\x1f'


def norm(ch):
    # Compatibility ideographs (U+2F800..) and Kangxi radicals decompose to
    # their unified forms under NFD; keep one node per canonical character.
    s = unicodedata.normalize('NFD', ch)
    return s if len(s) == 1 else ch


def parse(s):
    pos = 0

    def rd():
        nonlocal pos
        if pos >= len(s):
            raise ValueError('eof')
        ch = s[pos]
        pos += 1
        if ch in OPS:
            return [rd() for _ in range(ARITY[ch])]
        return ch

    t = rd()
    if pos != len(s):
        raise ValueError('trailing')
    return t


def leaves(t, out):
    if isinstance(t, str):
        out.append(t)
    else:
        for c in t:
            leaves(c, out)
    return out


def is_placeholder(ch):
    return '\u2460' <= ch <= '\u2473'


def main():
    raw = json.load(open(SRC, encoding='utf-8'))
    cps = raw['cps']
    ids = raw['ids'].split(SEP) if raw.get('ids') else []
    byc = {chr(cp): s for cp, s in zip(cps, ids)}

    memo = {}        # ch -> frozenset of self + all descendant components
    nodes_memo = {}  # ch -> node count of fully expanded tree (incl. self)
    depth_memo = {}  # ch -> max depth of fully expanded tree

    def stats(ch, stack):
        if ch in nodes_memo:
            return nodes_memo[ch], depth_memo[ch]
        if is_placeholder(ch) or ch in stack:
            return 1, 0
        s = byc.get(ch, '')
        try:
            t = parse(s) if s else None
        except ValueError:
            t = None
        if t is None or isinstance(t, str):
            nodes_memo[ch] = 1
            depth_memo[ch] = 0
            return 1, 0
        n, d = 1, 0
        for lf in leaves(t, []):
            cn, cd = stats(norm(lf), stack | {ch})
            n += cn
            d = max(d, cd + 1)
        nodes_memo[ch] = n
        depth_memo[ch] = d
        return n, d

    def expand(ch, stack):
        if ch in memo:
            return memo[ch]
        if is_placeholder(ch) or ch in stack:
            return frozenset()
        s = byc.get(ch, '')
        try:
            t = parse(s) if s else None
        except ValueError:
            t = None
        if t is None or isinstance(t, str):
            memo[ch] = frozenset([ch])
            return memo[ch]
        acc = {ch}
        for lf in leaves(t, []):
            if is_placeholder(lf):
                continue
            acc |= expand(norm(lf), stack | {ch})
        memo[ch] = frozenset(acc)
        return memo[ch]

    freq = {}
    roots = 0
    for cp, s in zip(cps, ids):
        ch = norm(chr(cp))
        if not s or is_placeholder(ch):
            continue
        try:
            t = parse(s)
        except ValueError:
            continue
        if isinstance(t, str):
            continue
        roots += 1
        stats(ch, frozenset())
        for c in expand(ch, frozenset()):
            if c != ch:
                freq[c] = freq.get(c, 0) + 1

    comps = {}
    for ch, n in sorted(freq.items(), key=lambda kv: -kv[1]):
        s = byc.get(ch, '')
        try:
            t = parse(s) if s else None
        except ValueError:
            t = None
        dec = 1 if (t is not None and not isinstance(t, str)) else 0
        comps[ch] = [n, dec]
    comps = merge_trad(comps)

    out = {'schema': 1, 'roots': roots, 'total': len(comps), 'components': comps}
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
    print('roots', roots, 'components', len(comps), 'bytes', os.path.getsize(OUT))

    top = list(comps.items())[:25]
    print('top25:', ''.join(c for c, _ in top))
    print('counts:', [n for _, (n, _) in top])

    big = sorted(nodes_memo.items(), key=lambda kv: -kv[1])[:8]
    print('largest full expansions:', [(c, n, depth_memo[c]) for c, n in big])
    print('max depth:', max(depth_memo.values()) if depth_memo else 0)
    for ch in '木一丶亅乙羲龘':
        print(repr(ch), '->', repr(byc.get(ch)), 'nodes', nodes_memo.get(ch), 'depth', depth_memo.get(ch))


if __name__ == '__main__':
    sys.exit(main())
