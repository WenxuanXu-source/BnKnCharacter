/*
 * 青銅金文拼合範本 — 其 U+AC08 / 尊 U+AE6E / 侯 U+AC7F / 朕 U+BC3F
 *
 * 槽位由 1152 版底本（ZKing 隸定字形）量測、逐體校正後歸一化到 em；
 * 「刈」「舟」兩部件在編輯器取輪廓時按 op 現場修正（與離線 compose3.py 同算法）。
 */
export const BRONZE_FONT_ORDER = ['kaiti', 'pmingliu', 'fangsong', 'simhei'];
export const BRONZE_FONT_LABEL = { kaiti: '楷體', pmingliu: '細明體', fangsong: '仿宋', simhei: '黑體' };

const RUNS = {
  ac08: [
    { ch: '一', rects: {
      default:   { x: 0.0972, y: 0.2760, w: 0.8003, h: 0.0156 },
      kaiti:     { x: 0.0972, y: 0.2700, w: 0.8003, h: 0.0278 },
      fangsong:  { x: 0.0972, y: 0.2700, w: 0.8003, h: 0.0278 },
      pmingliu:  { x: 0.0972, y: 0.2717, w: 0.8003, h: 0.0243 }
    } },
    { ch: '一', rects: {
      default:   { x: 0.3056, y: 0.7622, w: 0.3802, h: 0.0156 },
      kaiti:     { x: 0.3056, y: 0.7561, w: 0.3802, h: 0.0278 },
      fangsong:  { x: 0.3056, y: 0.7561, w: 0.3802, h: 0.0278 },
      pmingliu:  { x: 0.3056, y: 0.7578, w: 0.3802, h: 0.0243 }
    } },
    { ch: '丨', rects: {
      default:   { x: 0.2917, y: 0.1128, w: 0.0417, h: 0.7422 },
      kaiti:     { x: 0.2865, y: 0.1128, w: 0.0538, h: 0.7422 },
      fangsong:  { x: 0.2865, y: 0.1128, w: 0.0538, h: 0.7422 }
    } },
    { ch: '丨', rects: {
      default:   { x: 0.6528, y: 0.1128, w: 0.0556, h: 0.7422 },
      kaiti:     { x: 0.6476, y: 0.1128, w: 0.0677, h: 0.7422 },
      fangsong:  { x: 0.6476, y: 0.1128, w: 0.0677, h: 0.7422 }
    } },
    { ch: '刈', op: 'cutGapLeft', rects: {
      default:   { x: 0.3559, y: 0.3333, w: 0.2847, h: 0.3906 }
    } }
  ],
  ae6e: [
    { ch: '一', rects: {
      default:   { x: 0.1302, y: 0.0938, w: 0.7682, h: 0.0191 },
      kaiti:     { x: 0.1302, y: 0.0885, w: 0.7682, h: 0.0295 },
      fangsong:  { x: 0.1302, y: 0.0885, w: 0.7682, h: 0.0295 },
      pmingliu:  { x: 0.1302, y: 0.0903, w: 0.7682, h: 0.0260 }
    } },
    { ch: '阝', rects: {
      default:   { x: 0.1432, y: 0.1111, w: 0.2578, h: 0.7153 }
    } },
    { ch: '酉', rects: {
      default:   { x: 0.4062, y: 0.1736, w: 0.4288, h: 0.4253 }
    } },
    { ch: '廾', rects: {
      default:   { x: 0.3472, y: 0.5573, w: 0.5556, h: 0.2778 }
    } }
  ],
  ac7f: [
    { ch: '厂', rects: {
      kaiti:     { x: 0.1302, y: 0.1345, w: 0.6597, h: 0.6290 },
      pmingliu:  { x: 0.1302, y: 0.1345, w: 0.6597, h: 0.6393 },
      fangsong:  { x: 0.1302, y: 0.1345, w: 0.6597, h: 0.6986 },
      simhei:    { x: 0.1302, y: 0.1345, w: 0.6597, h: 0.6197 }
    } },
    { ch: '矢', rects: {
      kaiti:     { x: 0.2865, y: 0.2040, w: 0.5078, h: 0.4968 },
      pmingliu:  { x: 0.2865, y: 0.2040, w: 0.5078, h: 0.5085 },
      fangsong:  { x: 0.2865, y: 0.2040, w: 0.5078, h: 0.5599 },
      simhei:    { x: 0.2865, y: 0.2040, w: 0.5078, h: 0.5279 }
    } }
  ],
  bc3f: [
    { ch: '舟', op: 'trimRightPoke', rects: {
      default:   { x: 0.1780, y: 0.1215, w: 0.2387, h: 0.6641 }
    } },
    { ch: '关', rects: {
      default:   { x: 0.4340, y: 0.1172, w: 0.3950, h: 0.6597 }
    } }
  ]
};

export const BRONZE_PRESETS = [
  { key: 'ac08', cp: 0xAC08, name: '其', reading: 'qí', parts: '一 · 一 · 丨 · 丨 · 刈（左半）' },
  { key: 'ae6e', cp: 0xAE6E, name: '尊', reading: 'zūn', parts: '一 · 阝 · 酉 · 廾' },
  { key: 'ac7f', cp: 0xAC7F, name: '侯', reading: 'hóu', parts: '厂 · 矢' },
  { key: 'bc3f', cp: 0xBC3F, name: '朕', reading: 'zhèn', parts: '舟（去右出頭） · 关' }
];

export const BRONZE_BY_KEY = new Map(BRONZE_PRESETS.map((p) => [p.key, p]));
export const BRONZE_BY_CP = new Map(BRONZE_PRESETS.map((p) => [p.cp, p]));

export function bronzeGlyph(preset) {
  return String.fromCodePoint(preset.cp);
}

export function buildBronzeModel(key, fontId = 'kaiti') {
  const rows = RUNS[key];
  const preset = BRONZE_BY_KEY.get(key);
  if (!rows || !preset) throw new Error('Unknown bronze preset: ' + key);
  const runs = rows.map((r) => {
    const box = r.rects[fontId] || r.rects.default || Object.values(r.rects)[0];
    return { ch: r.ch, box: { ...box }, transform: 'none', op: r.op || null };
  });
  return {
    kind: 'ids',
    source: { kind: 'ids', ids: '' },
    fontId,
    bold: false,
    runs,
    leaves: [...new Set(runs.map((r) => r.ch))]
  };
}

/** 自由拼字底卷：單一起始部件按全格 em 出形，其餘部件由部件庫插入。 */
export function buildPartModel(ch, fontId = 'kaiti') {
  return {
    kind: 'ids',
    source: { kind: 'ids', ids: ch },
    fontId,
    bold: false,
    runs: [{ ch, box: { x: 0, y: 0, w: 1, h: 1 }, transform: 'none', op: null }],
    leaves: [ch]
  };
}
