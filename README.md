# Wenxuan Xu’s Character

**character.wenxuanxu.uk** — An online Chinese character database and glyph construction platform.

A self-contained static web application for searching Unicode CJK ideographs, composing glyphs with IDS, constructing characters stroke by stroke or by free drawing, checking local font coverage, and exporting glyphs as PNG or SVG at typesetter-friendly physical sizes.

No account, no server, no database, no tracking. Every glyph is processed in the visitor’s browser.

---

## 1. What the site does

| Area | Implementation |
| --- | --- |
| Character search | Character, code point, IDS, component (including nested components), radical, stroke count, Unicode block |
| Database | 102,999 CJK ideographs from Unicode 18.0.0 Unihan; 88,475 with IDS; 16,140 with variants |
| Character Builder | Hierarchical IDS tree editor with all 16 IDS operators, nested slots, common/special/stroke component palettes, component search, custom character input, undo/redo |
| Stroke-by-Stroke Construction | Recognises stroke type from ink; regenerates each stroke from a parametric template for one of five font styles; per-stroke move/rotate/scale/width/type/edit/delete |
| Free Drawing | Pen, line, curve, arc; mouse/stylus/touch; select, move, scale, rotate, delete; undo/redo/clear; true vector SVG |
| Fonts | SimHei, SimSun, KaiTi, FangSong, PMingLiU; Regular/Bold; each font checked independently |
| Type size | Traditional Chinese sizes and arbitrary points; automatic pt → px conversion at 96 PPI |
| Export | Transparent PNG with pHYs DPI metadata, resolution multipliers, customized pixel size; SVG with physical `width`/`height` in points |
| Handwriting | Offline recognition with HanziLookupJS (~9,500 characters), candidates linked to the database |
| Image OCR | Tesseract.js with `chi_tra` / `chi_sim`, crop box, paste/drop/upload; lazy-loaded from CDN |
| Comparison | Side-by-side cards, independent font/size/bold, separate PNG/SVG downloads |
| Library | Local IndexedDB saves; public glyph candidates via reviewed GitHub Issues; matching candidates appear on character detail pages |
| Languages | 繁體中文 (default), English, 日本語 |
| Themes | Light, dark, system default |

---

## 2. Architecture

This is a **static site with no build step and no runtime server**. It is deployed to GitHub Pages.

```
index.html                  single-page application shell
assets/css/styles.css       brand-derived design system, light/dark tokens, responsive layout
assets/js/app.js            boot, hash router, home, search, character detail, help, about
assets/js/data.js           dataset loading, search, IDS parsing, component index
assets/js/fonts.js          local font loading, cmap coverage table, exact Local Font Access
assets/js/glyph.js          IDS layout, text/vector measurement, canvas/SVG/PNG rendering
assets/js/exportPanel.js    unified output panel
assets/js/builder.js        IDS builder
assets/js/draw.js           free drawing
assets/js/stroke.js         stroke recognition and font-styled stroke templates
assets/js/handwrite.js      HanziLookupJS integration
assets/js/ocr.js            Tesseract.js integration
assets/js/compare.js        glyph comparison
assets/js/library.js        local/public glyph library
assets/js/libraryStore.js   IndexedDB + GitHub Issue submission
assets/js/i18n.js           zh-Hant / en / ja vocabulary
assets/js/helpContent.js    trilingual guide and data/licence notes
data/                       generated indices and reference coverage table
assets/vendor/              HanziLookupJS + mmah.json + GPL licence
scripts/                    data fetch/build scripts
tests/                      data-integrity test (not deployed)
```

Routing uses the URL hash (`#/search`, `#/char/4E00`, `#/build`, ...). This keeps GitHub Pages deployment simple and avoids 404 problems. `404.html` redirects unknown paths back to the application.

### Shared output pipeline

All three construction modes feed one output model:

- `text` — a single encoded character rendered with a local font.
- `ids` — a recursive layout of components rendered with a local font.
- `vector` — true filled/stroked path data from drawing or stroke construction.

`glyph.js` measures ink with `CanvasRenderingContext2D.measureText` and
`actualBoundingBoxLeft/Right/Ascent/Descent`, fits the ink into a square em face while
preserving proportions by default, and can write the same geometry to canvas or SVG.

---

## 3. Data sources and versions

Generated from the latest UCD at build time (currently **Unicode 18.0.0**, built 2026-11-30):

| Source | Used for | Licence |
| --- | --- | --- |
| [Unicode UCD: Blocks.txt, UnicodeData.txt, CJKRadicals.txt](https://www.unicode.org/Public/UCD/latest/ucd/) | dynamic block ranges, Kangxi radical names/strokes | [Unicode Terms of Use](https://www.unicode.org/terms_of_use.html) |
| [Unihan.zip](https://www.unicode.org/Public/UCD/latest/ucd/Unihan.zip) | `kRSUnicode`, `kTotalStrokes`, variant fields | Unicode Terms of Use |
| [CHISE IDS database via cjkvi-ids](https://github.com/cjkvi/cjkvi-ids) | IDS decompositions | CHISE-derived, GPL |
| [HanziLookupJS](https://github.com/gugray/HanziLookupJS) + `mmah.json` | offline handwriting recognition | GPL-3.0; mmah data under the Arphic Public Licence |
| [Tesseract.js](https://github.com/naptha/tesseract.js) + tessdata_fast | image OCR (loaded on demand) | Apache-2.0 |

The character counts, block ranges, radical lists and IDS counts in the interface are read from `data/meta.json`; ranges are **not hard-coded** in the UI.

### Regenerating the character index

```bash
bash scripts/fetch-data.sh       # Downloads UCD + Unihan + cjkvi-ids into scripts/cache
node scripts/build-data.mjs      # Writes data/search.json, variants, radicals, components, meta
```

The generated files are committed so GitHub Pages needs no build step.

### Font coverage reference table

`data/font-coverage.json` is a **cmap coverage reference table** generated from the standard
Windows versions of SimSun, SimHei, KaiTi, FangSong and PMingLiU. It contains only code-point
ranges — no glyph outlines and no font files. Regenerate it on a Windows machine with those fonts:

```bash
node scripts/build-font-coverage.mjs "C:/Windows/Fonts"
```

At runtime coverage is resolved in this order:

1. **Exact** — Chrome/Edge with Local Font Access permission (`queryLocalFonts()`), parsed from the installed font’s own `cmap`.
2. **Reference table** — the bundled ranges for the standard Windows fonts.
3. **Estimated** — a pixel comparison fallback for non-standard font versions, clearly marked “estimated”.

A missing glyph in one font is never substituted with another font. Export is blocked and explained when the selected font does not contain the glyph or is not installed.

**No font files are distributed.** The five fonts are used from the visitor’s device. macOS and Linux normally do not include them; users must install the fonts if they want those styles.

---

## 4. Type size, PNG and SVG

The conversion is exact at the standard screen resolution of 96 PPI:

```
CSS px = pt × 96 / 72
```

Examples: 初號 42 pt = 56 px, 小四 12 pt = 16 px, 五號 10.5 pt = 14 px.

- Traditional sizes: 初號 42, 小初 36, 一號 26, 小一 24, 二號 22, 小二 18, 三號 16, 小三 15, 四號 14, 小四 12, 五號 10.5, 小五 9, 六號 7.5 pt.
- Arbitrary points are accepted and synchronised with the size selector.
- Output is a square em face. Actual ink is measured with Canvas TextMetrics, centred, and padded; glyph ratio, horizontal/vertical scale, offsets, and separate left/right and top/bottom margins are adjustable.
- **PNG**: transparent by default, with a `pHYs` chunk written at 96 PPI × resolution multiplier. A ×4 export of 12 pt is 64 × 64 px at 384 PPI — still 4.23 mm physically.
- **SVG**: `width`/`height` are in points, `viewBox` matches the em pixel face, so word processors insert it at the intended physical size.

### SVG portability

Text and IDS SVGs reference a **local font by name** (`font-family="SimSun"` etc.). On a device
without that font they cannot reproduce the same outlines. This limitation is stated in the export
panel. Free-drawing and stroke-construction SVGs contain real path outlines and are portable.

---

## 5. Stroke-by-Stroke Construction

This mode is deliberately **not** handwriting recognition.

1. The user selects a font style (SimHei/SimSun/KaiTi/FangSong/PMingLiU).
2. Each ink stroke is resampled and simplified (RDP) and classified by direction, turns, length, curvature and hook geometry into one of 19 stroke types (橫、豎、撇、捺、點、提、折、鉤 and compound forms).
3. A parametric skeleton is generated. Ribbon offsets with a style-specific width profile, caps, joins and serif flares produce a filled outline, not a thickened raw line.
   - Hei: uniform, squared.
   - Sun: thin horizontals with serif ends, thick verticals.
   - Kai: modulated brush-like width and rounded ends.
   - FangSong: thin, sharp, angled.
   - MingLiU: high contrast, fine horizontal strokes.
4. Stroke order, position and proportions are never enforced. Every stroke can be moved, rotated, scaled, widened, re-typed, regenerated or deleted.

The templates are independent of the actual font files (which do not expose per-stroke data).
The output is a portable vector glyph.

---

## 6. Handwriting and OCR

- **Handwriting** runs entirely offline. `HanziLookupJS` and `mmah.json` are bundled; the engine covers about 9,500 characters. Results are matched against this site’s index, classified into base/extended blocks, and can be sent to the builder if unencoded.
- **OCR** loads Tesseract.js and the `chi_tra` or `chi_sim` model from public CDNs on first use (several MB). The image is processed locally, cropped, padded, grayscaled and (for dark backgrounds) inverted; PSM 10/7/6 are tried in order. Images are never uploaded.
  - The OCR is intended for modern print and ordinary handwriting. It is **not** a palaeographic OCR and does not claim high accuracy on rare or stylised forms.

---

## 7. Saving and public glyphs

- Local saves use IndexedDB (with a localStorage fallback) and require no account.
- A public submission opens a prefilled GitHub Issue in `assets/js/config.js` (`WenxuanXu-source/BnKnCharacter` by default). Adjust this constant if the repository is renamed.
- The issue body is JSON describing the source (`text`, `ids`, or vector paths), font, weight, options and a preview.
- Issues labelled `public-glyph` are treated as reviewed candidates. The site reads the approved label through the public GitHub API (no token), and also reads `data/public-glyphs.json`.
- Matching public candidates for a character are listed on that character’s detail page, where they can be previewed, used in the export panel, or added to a comparison.
- Public SVG previews stored in issue bodies are **not injected as HTML**. They are regenerated from the structured glyph source, so untrusted issue content cannot introduce scripts.
- To add a curated entry permanently, append its JSON record to `data/public-glyphs.json` and redeploy.
- Long vector submissions omit the body from the URL (GitHub URL limits); the interface copies the body to the clipboard so it can be pasted into the issue.

No GitHub token, credential or private key is present in the front end.

---

## 8. Deployment

1. Create the GitHub repository (`WenxuanXu-source/BnKnCharacter` by default) and push this folder.
2. Enable **Settings → Pages → Build and deployment → GitHub Actions**.
3. The included workflow (`.github/workflows/pages.yml`) assembles only `index.html`, `404.html`,
   `CNAME`, `robots.txt`, `sitemap.xml`, `assets/` and `data/` into the Pages artifact.
4. Point the DNS record for `character.wenxuanxu.uk` to GitHub Pages. `CNAME` is included.
5. If the repository name differs, update `githubRepo` in `assets/js/config.js`.

There is no npm install, bundler or server requirement. The only runtime network dependency is the
optional Tesseract.js OCR engine; all other features work offline once the page and data are cached.

---

## 9. Local development

```bash
python -m http.server 8787
# open http://127.0.0.1:8787/
```

Any static server works. Do not open `index.html` through `file://`; ES modules and fetches require HTTP.

Data scripts need Node.js 20+; the site itself does not.

```bash
node scripts/build-data.mjs
node scripts/build-font-coverage.mjs "C:/Windows/Fonts"
```

---

## 10. Testing notes

The following were verified in Chromium/Edge during development:

- Unicode 18.0 data: 102,999 characters, 13 CJK blocks, 88,475 IDS entries.
- Component search `氵木` returns 15 nested matches; radical 75 + 4 strokes returns 木 and related forms.
- SimSun/KaiTi/etc. report correct cmap coverage for `木`; an Extension B character (`U+20000`) is correctly reported missing in all five fonts.
- Export 12 pt SimSun: 16 × 16 px at 96 PPI, 4.23 mm; ×4: 64 × 64 px at 384 PPI with a valid `pHYs` chunk.
- IDS `⿰氵木` renders both components in preview and PNG; the builder supports nested `⿰亻⿱木口` construction.
- Handwriting `十` is recognised as the first candidate by HanziLookupJS.
- OCR of a rendered `永` with a crop box returns a Han candidate (OCR may misrecognise similar forms; this is a documented limitation, not a fake result).
- Language switching preserves the current builder tree; theme modes persist; mobile layout has no horizontal overflow at 390 px.

Run the data-integrity test with `node tests/data.test.mjs` (or `npm test`). The test validates counts, block ranges, every bundled IDS tree, component/radical data, font coverage, asset references and the exact plaque text. `tests/` is excluded from deployment by the workflow.

### Known limitations

- IDS layout is typographic approximation, not a font’s internal composition table. Complex surrounds may need manual adjustment in free drawing.
- Free drawing can use an IDS/character as a tracing reference, but the reference layer is not included in the export.
- The reference coverage table describes standard Windows font versions; use exact Local Font Access on Chrome/Edge for the installed file.
- Handwriting covers ~9,500 characters; others must be constructed.
- OCR accuracy varies; first use requires network access.
- Public glyphs depend on manual GitHub review.
- No font files are bundled, so results depend on the user’s installed fonts.

---

## 11. Keyboard shortcuts

- Builder: `Alt`+`1`…`9`, `0`, `-`, `=` for ⿰ ⿱ ⿲ ⿳ ⿴ ⿵ ⿶ ⿷ ⿸ ⿹ ⿺ ⿻; `Ctrl+K` component search; `Ctrl+Z` / `Ctrl+Shift+Z` undo/redo.
- Drawing / stroke construction: `Ctrl+Z`, `Ctrl+Shift+Z`, `Delete`, `Esc`.
- Dialogs: `Esc` closes.

---

## 12. Licence

The site’s code is released under the **GNU General Public License v3.0** (`LICENSE`) to remain
compatible with the GPL-licensed CHISE-derived IDS data and HanziLookupJS.

- Unicode data: Unicode Terms of Use.
- CHISE/cjkvi IDS: GPL (see upstream).
- HanziLookupJS and `orig.json`: GPL-3.0; `mmah.json`: Arphic Public Licence. Full text is in `assets/vendor/HanziLookupJS-LICENSE-GPL-3.0.txt`.
- Tesseract.js: Apache-2.0; tessdata_fast models: Apache-2.0.
- Fonts: not distributed. SimHei, SimSun, KaiTi, FangSong and PMingLiU remain the property of their licensors and are used only through the visitor’s local installation.

© 2026 Wenxuan Xu · character.wenxuanxu.uk
