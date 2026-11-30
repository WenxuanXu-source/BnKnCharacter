import { buildTextModel, buildIdsModel, buildVectorModel, modelToSvg } from './glyph.js';

export function modelFromSource(source, fontId = 'simsun', bold = false) {
  if (!source) return null;
  if (source.kind === 'text') return buildTextModel(source.text, { fontId, bold });
  if (source.kind === 'ids') return buildIdsModel(source.ids, { fontId, bold });
  if (source.kind === 'vector') return buildVectorModel(source.paths, source.bounds, { source: { kind: 'vector' } });
  return null;
}

/**
 * Public issue bodies are untrusted. Never inject their stored preview SVG;
 * regenerate from the structured source instead. Repository/local previews are trusted.
 */
export function recordPreview(record, { allowStoredPreview = true, pt = 160 } = {}) {
  if (allowStoredPreview && record.preview) return record.preview;
  try {
    const model = modelFromSource(record.source, record.font || 'simsun', !!record.bold);
    return model ? modelToSvg(model, { pt, ratio: 0.92, title: record.label || '' }) : '';
  } catch {
    return '';
  }
}
