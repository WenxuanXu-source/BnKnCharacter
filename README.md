# Wenxuan Xu’s Character

**character.wenxuanxu.uk** — An online Chinese character database and glyph construction platform.

A self-contained static web application for searching Unicode CJK ideographs and building glyphs in a single studio: one rice grid with region shapes, direct composition, stroke-by-stroke construction, handwriting, pinyin/zhuyin readings, structurally similar characters (50+), outline-level editing, and PNG/SVG export at typesetter-friendly physical sizes.

No account, no server, no database, no tracking. Glyphs are processed in the visitor’s browser; entering the per-stroke editor may fetch a small skeleton file for that character from a public CDN (never the glyph image).

---

## 1. What the site does

| Area | Implementation |
| --- | --- |
| Studio (home) | One rice grid: select a region, apply a shape (whole, ⿰, ⿱, ⿲, ⿳, surrounds, overlay, mirror, rotation), type components, with a difficult-component palette. Regions split by each component's natural ink proportions and components fill their cells, so the result is a compact square with no central gap |
| Composition result | Compact square glyph (Song regular by default), live font/weight switch, exact IDS lookup, pinyin/zhuyin/Korean/Vietnamese readings, 50+ structurally similar characters |
| Glyph editing | The selected font’s vector outlines are displayed directly and clipped by per-stroke cells derived from hanzi-writer skeletons (y-axis corrected); click any stroke to select that whole stroke, marquee-select, move/scale/rotate/thicken/delete, freehand strokes, and a 19-type stroke library with four lengths per type (76 printed variants) in the current font and weight; counters stay open. Without skeleton data the whole glyph is edited as one object; undo/redo |
| Character search | Character, code point, IDS, component (including nested components), radical, stroke count, Unicode block; similar-form suggestions |
| Database | 102,999 CJK ideographs from Unicode 18.0.0 Unihan; 88,475 with IDS; 16,140 with variants |
| Composition methods | Type a whole character, decompose it by IDS, or assemble regions; nested structures, all 16 IDS operators, a difficult-component palette and undo/redo |
| Big Bang (大爆炸) | A chalkboard decomposition board: type a character and explode it radially into its IDS components; click any component to explode further down to the smallest parts, accumulating a persistent 漢字部件庫 (9,631 components). Hover, focus or long-press a glyph to copy it or jump to its entry page when the character is in the index |
| Stroke mode | Recognises stroke type from ink; regenerates parametric strokes in the selected font; place printed strokes from a 19-type library; per-stroke move/rotate/scale/width/type/delete; changing font or weight redraws existing strokes |
| Freehand mode | Ribbon strokes drawn in the same grid, editable together with printed strokes; true vector output |
| Fonts | SimHei, SimSun, KaiTi, FangSong, PMingLiU; Regular/Bold; installed detection by family probe (works even if `local()` is blocked); coverage uses exact cmap, the reference table, or an ink probe |
| Type size | Traditional Chinese sizes and arbitrary points; em-box sizing at 96 PPI; built-in size check against No. 5 body text |
| Export | Transparent PNG with pHYs DPI metadata, resolution multipliers, customized pixel size; SVG with physical `width`/`height` in points |
| Handwriting | Offline recognition with HanziLookupJS (~9,500 characters); candidates expanded to 50+ similar forms and linked to the database |
| Readings | Pinyin, zhuyin, Hangul and Vietnamese readings from Unihan (44,354 characters) |
| Origins & exegesis | Character pages open with the Shuowen Jiezi definition, fanqie and seal glyph, Duan Yucai / Xu Xuan / Xu Kai commentaries, a glyph-evolution strip (oracle bone → bronze → large seal → Chu silk → Qin slips → ancient script → small seal) and entries from Yupian, Guangyun, Guangya, Erya (with Guo Pu), Shiming, Fangyan and the Kangxi Dictionary; data is sharded per 256 code points and loaded on demand |
| Image OCR | Tesseract.js with `chi_tra` / `chi_sim`, crop box, paste/drop/upload; lazy-loaded from CDN |
| Comparison | Side-by-side cards, independent font/size/bold, separate PNG/SVG downloads |
| Library | Local IndexedDB saves; public glyph candidates via reviewed GitHub Issues; matching candidates appear on character detail pages |
| Languages | 繁體中文 (default), English, 日本語, 한국어, Tiếng Việt |
| Themes | Light, dark, system default |

---

## 2. Architecture

This is a **static site with no build step and no runtime server**. It is deployed to GitHub Pages.

```
index.html                  single-page application shell
assets/css/styles.css       brand-derived design system, light/dark tokens, responsive layout
assets/js/app.js            boot, hash router, search, character detail, help, about
assets/js/studio.js         home studio: region grid, shapes, palette, result, similar forms
assets/js/strokeStudio.js   stroke-by-stroke and handwriting pads inside the studio
assets/js/bang.js           Big Bang decomposition board: radial explosion, node tools, component library
assets/css/bang.css         blackboard/wood theme, chalk nodes, node tools overlay
assets/css/bang-fonts.css   generated @font-face blocks for the four supplement shards
assets/fonts/bang-*.woff2   subset webfonts (Plangothic + Noto Serif SC) covering every board glyph
data/bang-components.json   aggregated component library: frequency and decomposability per component
assets/js/glyphEditor.js    outline-level editor for the composed result
assets/js/outline.js        alpha-mask tracing, contour orientation, bitmap utilities
assets/css/studio.css       studio, editor and size-check styles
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
data/readings.json          Unihan pinyin, zhuyin, Hangul and Vietnamese readings
data/worddata/              per-character lexical data shards (說文, 玉篇, 廣韻, 康熙 等),
                            one JSON per 256 code points + index.json with sources
assets/seal/                說文小篆 images (shuowen.org, one PNG per character)
assets/glyphs/              historical glyph SVGs (hanzi-glyphs layers + ACC 大篆/六書通)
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
| [Unihan.zip](https://www.unicode.org/Public/UCD/latest/ucd/Unihan.zip) | `kRSUnicode`, `kTotalStrokes`, variant fields, `kMandarin`/`kHanyuPinyin`/`kHangul`/`kVietnamese` readings | Unicode Terms of Use |
| [CHISE IDS database via cjkvi-ids](https://github.com/cjkvi/cjkvi-ids) | IDS decompositions | CHISE-derived, GPL |
| [HanziLookupJS](https://github.com/gugray/HanziLookupJS) + `mmah.json` | offline handwriting recognition | GPL-3.0; mmah data under the Arphic Public Licence |
| [Tesseract.js](https://github.com/naptha/tesseract.js) + tessdata_fast | image OCR (loaded on demand) | Apache-2.0 |
| [hanzi-writer-data](https://github.com/chanind/hanzi-writer-data) (Make Me a Hanzi) | per-stroke skeletons used when editing a composed glyph (loaded per character on demand) | Arphic Public Licence |
| [shuowenjiezi/shuowen](https://github.com/shuowenjiezi/shuowen) | Shuowen Jiezi text, Duan Yucai commentary, Xu Xuan / Xu Kai notes | Apache-2.0 (data) |
| [shuowen.org](https://www.shuowen.org/) | 說文小篆 seal glyph images | Apache-2.0 (data) |
| [Kanripo](https://www.kanripo.org/) KR1j0022 / KR1j0055 / KR1j0008 | 重修玉篇, 重修廣韻, 廣雅 (Song–Yuan editions) | CC BY-SA |
| [Wikisource](https://zh.wikisource.org/) 爾雅 / 釋名 / 方言 | punctuated base text + Guo Pu commentary | CC BY-SA (PD originals) |
| [Daizhige 殆知閣](https://github.com/garychowcmu/daizhigev20) | 康熙字典, 說文解字繫傳, 類篇, 集韻, 龍龕手鑑, 洪武正韻, 古今韻會舉要, 五經文字, 干祿字書, 埤雅, 爾雅翼 transcriptions | PD originals, transcription as published |
| [hanzi-glyphs](https://github.com/zhouyongh/hanzi-glyphs) | oracle-bone, bronze, seal, clerical, Chu, Qin-slip, transmitted-ancient, regular glyph SVG layers | CC0-1.0 / CC BY 4.0 / OFL (per layer) |
| [Wikimedia Commons: Ancient Chinese characters project](https://commons.wikimedia.org/wiki/Commons:Ancient_Chinese_characters_project) | 大篆 (large seal) and 六書通 supplemental glyph SVG drawings | Public domain |
| [Plangothic](https://github.com/Fitzgerald-Porthmouth-Koenigsegg/Plangothic_Project) | glyph supplement for the Big Bang board’s Ext B–H webfont shards | MIT |
| [Noto Serif SC](https://github.com/notofonts/noto-cjk) | base glyphs for the board’s URO/radical/kana/stroke shards | OFL-1.1 |

The character counts, block ranges, radical lists and IDS counts in the interface are read from `data/meta.json`; ranges are **not hard-coded** in the UI.

### Regenerating the character index

```bash
bash scripts/fetch-data.sh       # Downloads UCD + Unihan + cjkvi-ids into scripts/cache
node scripts/build-data.mjs      # Writes data/search.json, variants, radicals, components, meta
python scripts/build-readings.py # Writes data/readings.json (pinyin, zhuyin, Hangul, Vietnamese)
```

### Regenerating the Big Bang component library and webfonts

```bash
python scripts/build_bang.py        # data/bang-components.json (reads data/search.json)
python scripts/build_bang_fonts.py  # assets/fonts/bang-*.woff2 + assets/css/bang-fonts.css
```

### Regenerating the lexical data (字源與訓詁)

```bash
python scripts/build_worddata.py shuowen   # shuowenjiezi/shuowen JSON → build/shuowen.json
python scripts/build_worddata.py yupian    # Kanripo 重修玉篇 → build/yupian.json
python scripts/build_worddata.py guangyun  # Kanripo 重修廣韻 → build/guangyun.json
python scripts/build_worddata.py kangxi    # 殆知閣 康熙字典 → build/kangxi.json
python scripts/build_worddata.py xichuan   # 殆知閣 說文解字繫傳
python scripts/build_worddata.py leipian   # 殆知閣 類篇
python scripts/build_worddata.py jijun     # 殆知閣 集韻
python scripts/build_worddata.py longkan   # 殆知閣 龍龕手鑑
python scripts/build_worddata.py hongwu    # 殆知閣 洪武正韻
python scripts/build_worddata.py yunhui    # 殆知閣 古今韻會舉要
python scripts/build_worddata.py wujing    # 殆知閣 五經文字
python scripts/build_worddata.py ganlu     # 殆知閣 干祿字書
python scripts/build_worddata.py piya      # 殆知閣 埤雅
python scripts/build_worddata.py eryayi    # 殆知閣 爾雅翼
python scripts/build_worddata.py wsfetch   # fetch 爾雅/釋名/方言 wikitext → scripts/cache/ws
python scripts/build_worddata.py erya      # align Wikisource body with Kanripo 郭注
python scripts/build_worddata.py shiming
python scripts/build_worddata.py fangyan
python scripts/build_worddata.py guangya   # Kanripo 廣雅
python scripts/build_worddata.py glyphs    # ACC title records → build/glyphs.json
python scripts/build_worddata.py glyphs_repo # hanzi-glyphs glyphs.csv → build/glyphs_repo.json
python scripts/build_worddata.py download  # assets/seal/*.png + assets/glyphs/*.svg (resumable)
python scripts/build_worddata.py shard     # → data/worddata/*.json + index.json
```

The 殆知閣 transcriptions are simplified-character texts; the build converts them to
standard (GB) traditional with the [OpenCC](https://github.com/BYVoid/OpenCC) s2t
dictionaries (fetched once into `scripts/cache/opencc/`: `STCharacters.txt`,
`STPhrases.txt`), followed by normalisation of a few orthodox variants (爲→為, 裏, 敎→教 …).

`scripts/cache/research/commons_enum_acc.py` enumerates the Wikimedia Commons ACC
files (search partitions + template scraping, resumable under API rate limits).
Shuowen Shili, Shuowen Tongxun Dingsheng and Guangya Shuzheng are intentionally
absent: no suitably licensed digital edition exists.

The generated files are committed so GitHub Pages needs no build step.

### Font coverage reference table

`data/font-coverage.json` is a **cmap coverage reference table** generated from the standard
Windows versions of SimSun, SimHei, KaiTi, FangSong and PMingLiU. It contains only code-point
ranges — no glyph outlines and no font files. Regenerate it on a Windows machine with those fonts:

```bash
node scripts/build-font-coverage.mjs "C:/Windows/Fonts"
```

Installation is detected by a rendered family probe as well as `FontFace(local())`, so a font is usable whenever the operating system provides it, even if `local()` is blocked.

At runtime coverage is resolved in this order:

1. **Exact** — Chrome/Edge with Local Font Access permission (`queryLocalFonts()`), parsed from the installed font’s own `cmap`.
2. **Reference table** — the bundled ranges for the standard Windows fonts.
3. **Probe** — when a code point is outside the table or the table reports it absent, the installed family is rendered and compared with a missing-family sentinel. If the family actually contains the glyph it is accepted and marked “estimated”.

A missing glyph in one font is never substituted with another font. Export is blocked only when the selected font is not installed or its glyph is confirmed absent.

**No font files are distributed.** The five fonts are used from the visitor’s device. macOS and Linux normally do not include them; users must install the fonts if they want those styles.

---

## 4. Type size, PNG and SVG

The conversion is exact at the standard screen resolution of 96 PPI:

```
CSS px = pt × 96 / 72
```

Examples: 初號 42 pt = 56 px, 小四 12 pt = 16 px, 五號 10.5 pt = 14 px.

The square output is the **em box**. Glyphs are placed in the em box rather than
fitted to their ink, so a 12 pt image has the same size as 12 pt body text. The
glyph-ratio control defaults to 100%; the export panel also shows a size check
against No. 5 body text at 96 DPI.

- Traditional sizes: 初號 42, 小初 36, 一號 26, 小一 24, 二號 22, 小二 18, 三號 16, 小三 15, 四號 14, 小四 12, 五號 10.5, 小五 9, 六號 7.5 pt.
- Arbitrary points are accepted and synchronised with the size selector.
- Output is a square em face. Actual ink is measured with Canvas TextMetrics, centred, and padded; glyph ratio, horizontal/vertical scale, offsets, and separate left/right and top/bottom margins are adjustable.
- **PNG**: transparent by default, with a `pHYs` chunk written at 96 PPI × resolution multiplier. A ×4 export of 12 pt is 64 × 64 px at 384 PPI — still 4.23 mm physically. Word reads pixel dimensions at 96 DPI if it ignores the metadata, which is why ×1 is the default for paste-into-document work.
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

- **Handwriting** runs entirely offline. `HanziLookupJS` and `mmah.json` are bundled; the engine covers about 9,500 characters. Results are matched against this site’s index, classified into base/extended blocks, expanded with structurally similar candidates (50+), and can be loaded into the studio if unencoded.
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
python scripts/build-readings.py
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

Run the data-integrity test with `node tests/data.test.mjs` (or `npm test`). Rebuild readings with `python scripts/build-readings.py` after downloading `Unihan.zip` into `scripts/cache/`. The test validates counts, block ranges, every bundled IDS tree, component/radical data, font coverage, asset references and the exact plaque text. `tests/` is excluded from deployment by the workflow.

### Known limitations

- IDS layout is typographic approximation: regions follow component proportions and components fill their cells (no central gap), which can still look different from a hand-drawn typeface; complex surrounds may need manual adjustment in the editor.
- Per-stroke editing displays the selected font’s outlines as vectors and cuts them with vector clip cells derived from hanzi-writer-data skeletons (the skeleton y-axis is flipped to match the font). The first edit of a character fetches a small skeleton file from a CDN and caches it locally; without network or skeleton data, the whole glyph is edited as one object. Exact outlines require Local Font Access permission; otherwise the outlines are a high-resolution trace (still vector, but approximated).
- The composed (unedited) result and normal export use the font directly, so they remain exact.
- Region proportions are derived from each component's ink size in the current font (clamped for extreme cases). They are typographic heuristics, not a font's internal composition table.
- Similar-form ranking is a heuristic over IDS components, structure and stroke count; it is not a palaeographic similarity metric.
- Readings come from Unihan; polyphonic characters list up to four readings in Unihan order.
- Free drawing can use an IDS/character as a tracing reference, but the reference layer is not included in the export.
- The reference coverage table describes standard Windows font versions; use exact Local Font Access on Chrome/Edge for the installed file.
- Handwriting covers ~9,500 characters; others must be constructed.
- OCR accuracy varies; first use requires network access.
- Public glyphs depend on manual GitHub review.
- No system font files are bundled, so studio results depend on the user’s installed fonts.
- The Big Bang board does bundle small subset webfonts (`assets/fonts/bang-*.woff2`, Plangothic MIT + Noto Serif SC OFL, see `assets/fonts/NOTICE.txt`) so decomposed parts render everywhere; a few newest-block code points (e.g. Unicode 17 Ext J) have no published glyph yet and may still show tofu.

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
- Big Bang webfonts: subset of Plangothic (MIT) and Noto Serif SC (SIL OFL 1.1); full licence texts in `assets/fonts/NOTICE.txt`.

© 2026 Wenxuan Xu · character.wenxuanxu.uk
