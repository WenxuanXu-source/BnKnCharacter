#!/usr/bin/env python3
"""Build data/readings.json from Unihan_Readings.txt.

Output: { "4E00": { "p": ["yī"], "z": ["ㄧ"], "k": ["일"], "v": ["nhất"] }, ... }
Pinyin is taken from kMandarin and kHanyuPinyin; zhuyin is derived here so the
browser does no conversion. Korean/Vietnamese readings are kept as extras.
"""
import html
import json
import pathlib
import re
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
ZIP = ROOT / "scripts" / "cache" / "Unihan.zip"
OUT = ROOT / "data" / "readings.json"
MAX_READINGS = 4

TONE_MARKS = {
    "\u0304": 1, "\u0301": 2, "\u030c": 3, "\u0300": 4,
    "\u0101": ("a", 1), "\u00e1": ("a", 2), "\u01ce": ("a", 3), "\u00e0": ("a", 4),
    "\u0113": ("e", 1), "\u00e9": ("e", 2), "\u011b": ("e", 3), "\u00e8": ("e", 4),
    "\u012b": ("i", 1), "\u00ed": ("i", 2), "\u01d0": ("i", 3), "\u00ec": ("i", 4),
    "\u014d": ("o", 1), "\u00f3": ("o", 2), "\u01d2": ("o", 3), "\u00f2": ("o", 4),
    "\u016b": ("u", 1), "\u00fa": ("u", 2), "\u01d4": ("u", 3), "\u00f9": ("u", 4),
    "\u01d6": ("ü", 1), "\u01d8": ("ü", 2), "\u01da": ("ü", 3), "\u01dc": ("ü", 4),
}

INITIALS = [
    ("zh", "ㄓ"), ("ch", "ㄔ"), ("sh", "ㄕ"),
    ("b", "ㄅ"), ("p", "ㄆ"), ("m", "ㄇ"), ("f", "ㄈ"),
    ("d", "ㄉ"), ("t", "ㄊ"), ("n", "ㄋ"), ("l", "ㄌ"),
    ("g", "ㄍ"), ("k", "ㄎ"), ("h", "ㄏ"),
    ("j", "ㄐ"), ("q", "ㄑ"), ("x", "ㄒ"),
    ("r", "ㄖ"), ("z", "ㄗ"), ("c", "ㄘ"), ("s", "ㄙ"),
]

# Fully-spelled final -> bopomofo
FINALS = {
    "a": "ㄚ", "o": "ㄛ", "e": "ㄜ", "ê": "ㄝ", "er": "ㄦ",
    "ai": "ㄞ", "ei": "ㄟ", "ao": "ㄠ", "ou": "ㄡ",
    "an": "ㄢ", "en": "ㄣ", "ang": "ㄤ", "eng": "ㄥ",
    "i": "ㄧ", "ia": "ㄧㄚ", "ie": "ㄧㄝ", "iao": "ㄧㄠ", "iou": "ㄧㄡ",
    "ian": "ㄧㄢ", "in": "ㄧㄣ", "iang": "ㄧㄤ", "ing": "ㄧㄥ", "iong": "ㄩㄥ",
    "u": "ㄨ", "ua": "ㄨㄚ", "uo": "ㄨㄛ", "uai": "ㄨㄞ", "uei": "ㄨㄟ",
    "uan": "ㄨㄢ", "uen": "ㄨㄣ", "uang": "ㄨㄤ", "ueng": "ㄨㄥ", "ong": "ㄨㄥ",
    "ü": "ㄩ", "üe": "ㄩㄝ", "üan": "ㄩㄢ", "ün": "ㄩㄣ",
}
# written forms
ALIASES = {"iu": "iou", "ui": "uei", "un": "uen"}

ZERO_INITIAL = {
    "yi": "i", "ya": "ia", "ye": "ie", "yao": "iao", "you": "iou",
    "yan": "ian", "yin": "in", "yang": "iang", "ying": "ing", "yong": "iong",
    "wu": "u", "wa": "ua", "wo": "uo", "wai": "uai", "wei": "uei",
    "wan": "uan", "wen": "uen", "wang": "uang", "weng": "ueng",
    "yu": "ü", "yue": "üe", "yuan": "üan", "yun": "ün",
}
APICAL = {"zhi", "chi", "shi", "ri", "zi", "ci", "si"}


def strip_tone(s):
    tone = 0
    out = []
    for ch in s:
        if ch in TONE_MARKS:
            v = TONE_MARKS[ch]
            if isinstance(v, tuple):
                out.append(v[0])
                tone = tone or v[1]
            else:
                tone = tone or v
        else:
            out.append(ch)
    return "".join(out).lower(), tone


def tone_suffix(tone):
    return {1: "", 2: "ˊ", 3: "ˇ", 4: "ˋ", 5: "˙"}.get(tone, "")


def pinyin_to_zhuyin(syllable):
    """One syllable, tone marks allowed. Returns bopomofo with tone."""
    syl = html.unescape(syllable).strip().lower()
    syl = re.sub(r"\s+", "", syl)
    if not syl:
        return ""
    plain, tone = strip_tone(syl)
    if not tone:
        tone = 5 if not re.search(r"[\u0100-\u01ff\u00e0-\u00fc]", syl) else tone
    plain = plain.replace("v", "ü").replace("u:", "ü")
    # zdic style trailing digit
    m = re.match(r"^([a-zü]+)([1-5])$", plain)
    if m:
        plain, tone = m.group(1), int(m.group(2))

    initial = ""
    final = plain
    for cand, bopo in INITIALS:
        if plain.startswith(cand):
            initial = bopo
            final = plain[len(cand):]
            break
    if not initial and plain in ZERO_INITIAL:
        final = ZERO_INITIAL[plain]
    elif not initial and plain.startswith("y"):
        final = ZERO_INITIAL.get(plain, plain[1:])
    elif not initial and plain.startswith("w"):
        final = ZERO_INITIAL.get(plain, plain[1:])
    if plain in APICAL:
        final = ""
    final = ALIASES.get(final, final)
    if plain.startswith(("j", "q", "x")) and final.startswith("u"):
        final = "ü" + final[1:]
    bopo_final = FINALS.get(final)
    if bopo_final is None and final:
        # Some Unihan entries use unusual or dialect syllabaries; keep the
        # initial only rather than emitting a wrong final.
        bopo_final = ""
    body = initial + (bopo_final or "")
    if not body:
        return ""
    if tone == 5:
        return "˙" + body
    return body + tone_suffix(tone)


def clean_pinyin(value):
    out = []
    for part in re.split(r"[\s,;]+", value):
        part = part.strip()
        if not part:
            continue
        # kHanyuPinyin carries locations: 10019.020:tián,10019.030:tiàn
        for loc in part.split(","):
            if ":" in loc:
                loc = loc.split(":", 1)[1]
            loc = loc.strip()
            if re.fullmatch(r"[a-zA-ZüÜ\u0100-\u01ff\u00e0-\u00fc'’]+", loc):
                out.append(loc.replace("'", " "))
    return out


def main():
    data = {"pinyin": {}, "korean": {}, "vietnamese": {}}
    with zipfile.ZipFile(ZIP) as z:
        text = z.read("Unihan_Readings.txt").decode("utf-8")
    for line in text.splitlines():
        if not line or line.startswith("#"):
            continue
        parts = line.split("\t")
        if len(parts) < 3:
            continue
        cp, field, value = parts[0], parts[1], parts[2]
        key = format(int(cp[2:], 16), "X")
        if field == "kMandarin":
            data["pinyin"].setdefault(key, []).extend(clean_pinyin(value))
        elif field == "kHanyuPinyin":
            data["pinyin"].setdefault(key, []).extend(clean_pinyin(value))
        elif field == "kHangul":
            data["korean"][key] = [v.split(":", 1)[0] for v in value.split() if v.split(":", 1)[0]]
        elif field == "kVietnamese":
            data["vietnamese"][key] = [v.lower() for v in value.split() if v]

    out = {}
    for key, readings in data["pinyin"].items():
        seen = []
        for r in readings:
            r = r.strip()
            if r and r not in seen:
                seen.append(r)
        if not seen:
            continue
        seen = seen[:MAX_READINGS]
        zhuyin = []
        for r in seen:
            z = pinyin_to_zhuyin(r)
            if z and z not in zhuyin:
                zhuyin.append(z)
        entry = {"p": seen, "z": zhuyin}
        if key in data["korean"]:
            entry["k"] = data["korean"][key][: MAX_READINGS]
        if key in data["vietnamese"]:
            entry["v"] = data["vietnamese"][key][: MAX_READINGS]
        out[key] = entry

    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"wrote {OUT} · {len(out)} entries · {OUT.stat().st_size/1e6:.2f} MB")
    for probe in ["4E00", "6728", "4E2D", "5973", "7565", "5C45", "770B", "6708", "513F", "4E8C", "77E5", "65E5", "601D"]:
        print(probe, chr(int(probe, 16)), out.get(probe))


if __name__ == "__main__":
    main()
