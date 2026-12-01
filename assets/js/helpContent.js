export const HELP = {
  'zh-Hant': `
    <h2>造字工作台（首頁）</h2>
    <p>首頁即造字工作台。中央是一個米字格：先點選區塊，再於上方選擇該區塊的形態特徵（整體、左右、上下、三欄、包圍、重疊、翻轉、旋轉等），格子會依所選形態分割。各子區塊的寬窄／高矮會依部件的字形比例自動分配，並讓部件墨跡填滿格子，因此拼出的字中間不留空隙。直接在下方輸入框打入漢字或部件，或從「難輸入部件」中選取，右側即時生成緊湊的方塊字（預設宋體、不加粗），其下並列出至少五十個形近字。</p>
    <p>四種造字方式共用同一個大格子：<strong>組字／輸入</strong>（直接打出目標字、IDS 拆解、部件拼合）、<strong>逐筆造字</strong>（手寫一筆即轉為所選字體的印刷體筆畫，或從筆畫庫拖放）、<strong>手寫輸入</strong>（連續書寫後離線識別，候選並擴展為五十個以上形近字）與<strong>成果編輯</strong>。切換字體或加粗時，已放置的筆畫會同步重繪。</p>
    <p>「編輯字形」以矢量輪廓顯示所選字體，並依字形骨架切成單筆：點選畫面上任一筆畫即可選中整筆，再伸縮、旋轉、移動、加粗或刪除；內腔（口、日等圍起來的部分）保持空白，不會被塗黑。分筆骨架取自 hanzi-writer-data（Arphic 授權），第一次編輯某字時需連網取得該字的小檔並在本機快取；離線或無資料時，整個字形作為一個整體編輯。矢量輪廓在 Chrome／Edge 允許本機字體權限時最精確；否則以高解析描摹近似（仍為矢量）。筆畫庫另依目前字體與粗細，為十九種筆畫提供短、中、長、特長變體（共七十六個），也可手繪新增。</p>

    <h2>一、漢字檢索</h2>
    <p>首頁檢索框支援自動判斷：單一漢字、Unicode 編碼（<code>U+4E00</code> 或 <code>4E00</code>）、IDS（如 <code>⿰亻木</code>）、部件組合（如 <code>氵木</code>）與筆畫數。進階檢索可再以部首、筆畫數及字庫範圍篩選。</p>
    <ul>
      <li><strong>部件檢索</strong>：多個部件連寫，結果須同時包含全部部件。勾選「遞歸檢索」時，也會匹配嵌套結構中的部件。</li>
      <li><strong>部首檢索</strong>：依 Unihan <code>kRSUnicode</code> 的部首編號分組。介面顯示其統一漢字等價字形，以確保五種輸出字體可正常使用。</li>
      <li><strong>筆畫數</strong>：依 Unihan <code>kTotalStrokes</code>；同一字若有多種筆畫數，取第一值。</li>
      <li><strong>字庫</strong>：所有 CJK 統一字庫與兼容字庫，範圍與收字數依目前 Unicode 版本動態生成。</li>
    </ul>
    <p>檢索結果以系統字體預覽。進入字形詳情後，五種本機字體會<strong>逐一</strong>檢查收錄情況；某字體缺字不會影響其他字體，也不會被其他字體悄悄替代。</p>

    <h2>二、動態組字（IDS）</h2>
    <p>組字器以結構樹編輯。點選插槽後，可：</p>
    <ul>
      <li>從「常用部件」「特殊部件」「基本筆畫」或「部件搜尋」中選取部件填入；</li>
      <li>選擇 IDS 操作符，把插槽拆分為二至三個子插槽；選中已填節點後套用操作符，會以它為第一子節點；</li>
      <li>以「自訂字符」直接輸入任意漢字或部件；</li>
      <li>復原、重做、刪除節點或清空。</li>
    </ul>
    <p>快捷鍵：<kbd>Alt</kbd>+<kbd>1</kbd>…<kbd>9</kbd>、<kbd>0</kbd>、<kbd>-</kbd>、<kbd>=</kbd> 依序套用 ⿰ ⿱ ⿲ ⿳ ⿴ ⿵ ⿶ ⿷ ⿸ ⿹ ⿺ ⿻；<kbd>Ctrl</kbd>+<kbd>K</kbd> 聚焦部件搜尋；<kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> 復原與重做。</p>
    <p>結構預覽只顯示佈局，不套用輸出字體。字體、字號與佔比在「字形輸出」面板設定。若所選字體缺少任一部件，輸出會明確阻止並提示，不會以替代字體矇混。</p>

    <h2>三、逐筆手寫造字</h2>
    <p>這不是手寫識別。您從零開始書寫，系統：</p>
    <ol>
      <li>依軌跡方向、長度、曲率與轉折辨識筆畫類型（橫、豎、撇、捺、點、提、折、鉤及複合筆畫）；</li>
      <li>以所選字體（黑體、宋體、楷體、仿宋、細明體）的參數化模板生成該筆畫，而非把原始線條加粗；</li>
      <li>允許任意筆順、任意位置與非標準結構。</li>
    </ol>
    <p>每筆可選中後移動、旋轉、縮放、改變粗細、指定類型或刪除。若辨識不準，請直接修改類型。五種字體的筆畫模板各自獨立；未完成或辨識信心不足時，系統不會假裝成功。</p>

    <h2>四、自由繪製</h2>
    <p>提供筆、直線、曲線、圓弧工具，支援滑鼠、觸控板、觸控筆與觸控螢幕。選取工具可移動、縮放、旋轉或刪除筆畫。輸出 SVG 為真實向量輪廓，可跨裝置重現。亦可先以 IDS 組字，再進入自由繪製修補局部。</p>

    <h2>五、字號、尺寸與輸出</h2>
    <p>字號只用於輸出，不出現在檢索或造字輸入階段。傳統字號依標準磅值換算：初號 42 pt、小初 36、一號 26、小一 24、二號 22、小二 18、三號 16、小三 15、四號 14、小四 12、五號 10.5、小五 9、六號 7.5。</p>
    <p>依 96 PPI：<code>像素 = pt × 96 / 72</code>。輸出的正方形即<strong>字身框</strong>（em）；字形以字身框定位，不再按墨跡縮放，因此小四（12 pt）輸出的字與 12 pt 正文同大。預設字形佔比 100%，可另調佔比、水平／垂直比例、位置與留白。輸出面板附「尺寸核對」，把成果字與五號正文同屏對照。</p>
    <ul>
      <li><strong>PNG</strong>：透明背景；寫入 pHYs 解析度中繼資料（96 PPI 參考）。提高倍率（×2、×4、×8）會增加像素，但透過相應 PPI 保持預期物理尺寸。例如小四 12 pt = 16 px @96 PPI，亦為 4.23 mm。</li>
      <li><strong>SVG</strong>：設定 <code>width</code>/<code>height</code> 為 pt，<code>viewBox</code> 與像素字面一致，插入論文排版軟體時可得到預期尺寸。</li>
    </ul>
    <p><strong>重要限制</strong>：由本機字體繪製的 SVG 只以字體名稱引用字形，其他裝置若無相同字體便無法重現。這是瀏覽器本機字體介面的限制；本站會明確標示。自由繪製與逐筆造字的 SVG 是輪廓路徑，不受此限。</p>

    <h2>六、字體與缺字</h2>
    <p>五種字體使用您裝置上已安裝的字體，網站不提供字體檔案。每種字體獨立檢查：已安裝且收錄、已安裝但缺字、未安裝。安裝偵測同時使用字體族探測與 <code>FontFace(local())</code>，因此即使瀏覽器封鎖 <code>local()</code>，只要系統裝有該字體，仍會被偵測並使用。</p>
    <p>收錄判定先查 Chrome／Edge 的本機字體精確 cmap（需授權），再查隨站附帶的 Windows 標準字體 cmap 參照表；若碼位不在表中或表判定為缺字，則以實際字形墨跡比對確認。這樣，只要系統安裝了該字體且字形收錄，就能顯示並輸出，不會因參照表較舊而被誤擋。</p>
    <p>若字體未安裝或字形確認缺失，輸出面板會阻止生成並說明原因，不會默默改用其他字體。</p>

    <h2>七、手寫與圖片識別</h2>
    <p>手寫識別使用 HanziLookupJS 在瀏覽器本機執行，資料涵蓋約九千五百字。辨識結果會對照本站字庫，區分基本字庫、擴展字庫與未收錄，並可送往造字；候選會再擴展為至少五十個形近字。逐筆造字與組字成果同樣提供五十個以上的形近字聯想。</p>
    <p>圖片識別使用 Tesseract.js，首次使用需連網載入引擎與繁體中文資料（約數 MB），圖片不上傳。可裁剪單字區域。目前針對現代印刷體與一般手寫，<strong>不支援專業古文字 OCR</strong>。</p>

    <h2>八、保存與公共字形</h2>
    <p>字形保存在瀏覽器 IndexedDB（或 localStorage 備援），無需帳號。公共字形透過 GitHub Issue 提交，管理者審核後加入索引；前端不包含任何存取權杖。提交與本機保存互不影響。</p>

    <h2>九、鍵盤與無障礙</h2>
    <p>所有主要按鈕皆可用鍵盤操作。<kbd>Esc</kbd> 關閉對話框。淺色、深色與跟隨系統三種主題會記錄於本機。</p>

    <h2>十、字源與訓詁</h2>
    <p>每字詳情頁最上方設「字源與訓詁」：以《說文解字》原文、反切與說文小篆為核心，附段玉裁注、徐鉉注；字形演變收錄甲骨文、金文、大篆、楚簡帛、秦簡、古文與小篆等字形（Wikimedia Commons「漢字古文字計畫」，公有領域）；歷代字書與韻書彙集《玉篇》《廣韻》《廣雅》《爾雅》（含郭璞注）《釋名》《方言》與《康熙字典》的相關條目。資料按每 256 個碼位分片載入，該字無條目時不顯示此節。</p>
    <p>《說文釋例》《說文通訓定聲》《廣雅疏證》等書因暫無合適授權的數位本未收錄；亦不收錄現代論文觀點。所有原文均節錄自公有領域古籍的校勘轉錄，完整內容請參看原書。</p>
  `,
  en: `
    <h2>The studio (home page)</h2>
    <p>The home page is the composition studio. One rice grid sits in the centre: click a region, choose its shape in the toolbar above (whole, left-right, top-bottom, three columns, surrounds, overlay, mirror, rotation, and so on), and the grid splits accordingly. Sub-regions are proportioned by each component's natural ink size and the components fill their cells, so the composed glyph has no central gap. Type a character or component into the input below, or pick one from the difficult-component palette; a compact square glyph appears on the right (Song, regular, by default) with at least fifty structurally similar characters beneath it.</p>
    <p>Four construction methods share the same big grid: <strong>compose/input</strong> (type the target directly, decompose by IDS, assemble components), <strong>stroke by stroke</strong> (each ink stroke becomes a printed stroke in the selected font, or drag strokes from the library), <strong>handwriting</strong> (write the character, recognise offline, then expand the candidates to fifty or more similar forms) and <strong>result editing</strong>. Changing font or weight redraws the strokes already placed.</p>
    <p><strong>Edit glyph</strong> displays the selected font as vector outlines and splits it into individual strokes using that character’s skeletons: click any stroke to select the whole stroke, then scale, rotate, move, thicken or delete. Counters (enclosed parts such as in 口 or 日) stay open instead of being painted black. The skeletons come from hanzi-writer-data (Arphic licence); the first edit of a character downloads a small skeleton file and caches it locally. Offline, or when no skeleton exists, the whole glyph is edited as one object. Exact outlines are used when Local Font Access is granted; otherwise a high-resolution vector trace is used. The stroke library separately offers four length variants for each of the nineteen printed stroke types (76 variants) in the current font and weight, plus freehand strokes.</p>

    <h2>1. Character Search</h2>
    <p>The home search box auto-detects a single character, a code point (<code>U+4E00</code> or <code>4E00</code>), an IDS (<code>⿰亻木</code>), a component string (<code>氵木</code>) or a stroke count. Advanced search adds radical, stroke count and block filters.</p>
    <ul>
      <li><strong>Components</strong>: concatenate components; results must contain all of them. With “recursive” enabled, components nested inside sub-structures also match.</li>
      <li><strong>Radicals</strong>: grouped by Unihan <code>kRSUnicode</code>; the interface shows the unified ideograph equivalent so the five output fonts can render it.</li>
      <li><strong>Strokes</strong>: from Unihan <code>kTotalStrokes</code>; where several counts exist, the first is used.</li>
      <li><strong>Blocks</strong>: all CJK unified and compatibility blocks; ranges and counts are generated from the current Unicode version.</li>
    </ul>
    <p>Lists preview with a system font. In the detail view, the five local fonts are checked <strong>independently</strong>; a missing glyph in one font never affects another and is never silently substituted.</p>

    <h2>2. Character Builder (IDS)</h2>
    <p>The builder is a structural tree editor. Select a slot and then:</p>
    <ul>
      <li>insert a component from Common, Special, Strokes or component search;</li>
      <li>choose an IDS operator to split the slot into two or three child slots; applying an operator to a filled node wraps it as the first child;</li>
      <li>type any character or component in “Custom character”;</li>
      <li>undo, redo, delete a node or clear.</li>
    </ul>
    <p>Shortcuts: <kbd>Alt</kbd>+<kbd>1</kbd>…<kbd>9</kbd>, <kbd>0</kbd>, <kbd>-</kbd>, <kbd>=</kbd> apply ⿰ ⿱ ⿲ ⿳ ⿴ ⿵ ⿶ ⿷ ⿸ ⿹ ⿺ ⿻; <kbd>Ctrl</kbd>+<kbd>K</kbd> focuses component search; <kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> undo and redo.</p>
    <p>The structural preview shows layout only. Fonts, type size and ratio are set in the export panel. If the chosen font lacks any component, export is blocked with an explicit message.</p>

    <h2>3. Stroke-by-Stroke Construction</h2>
    <p>This is not handwriting recognition. You write from zero and the system:</p>
    <ol>
      <li>recognises stroke type from direction, length, curvature and turns (horizontal, vertical, left- and right-falling, dot, rising, turn, hook and compounds);</li>
      <li>generates the stroke from a parametric template for the chosen font, rather than thickening the raw line;</li>
      <li>imposes no stroke order, position or standard structure.</li>
    </ol>
    <p>Select any stroke to move, rotate, scale, change width, override its type or delete it. If recognition is wrong, override the type. Each font has its own templates; incomplete templates are never disguised as another font.</p>

    <h2>4. Free Drawing</h2>
    <p>Pen, line, curve and arc tools support mouse, trackpad, stylus and touch. The select tool moves, scales, rotates and deletes strokes. SVG output contains true vector outlines and reproduces across devices. You can also compose with IDS and then retouch locally in free drawing.</p>

    <h2>5. Type Size, Dimensions and Export</h2>
    <p>Type size belongs to the output stage only. Traditional Chinese sizes follow the standard point values: 初號 42 pt, 小初 36, 一號 26, 小一 24, 二號 22, 小二 18, 三號 16, 小三 15, 四號 14, 小四 12, 五號 10.5, 小五 9, 六號 7.5.</p>
    <p>At 96 PPI: <code>pixels = pt × 96 / 72</code>. The square output is the <strong>em box</strong>; glyphs are positioned by the em box rather than fitted to their ink, so a 12 pt (Small Four) image is the same size as 12 pt body text. The glyph ratio defaults to 100%; ratio, horizontal/vertical scale, offset and margin remain adjustable. The panel includes a size check that shows the result beside No. 5 body text.</p>
    <ul>
      <li><strong>PNG</strong>: transparent; a pHYs chunk records 96 PPI as reference. Higher multiples (×2, ×4, ×8) increase pixels while the corresponding PPI preserves the intended physical size. For example, 小四 12 pt = 16 px at 96 PPI = 4.23 mm.</li>
      <li><strong>SVG</strong>: <code>width</code>/<code>height</code> are in pt and <code>viewBox</code> matches the pixel em face, so word processors insert it at the intended size.</li>
    </ul>
    <p><strong>Important limit</strong>: SVG drawn from a local font references the font by name; a device without that font cannot reproduce it. This is a browser local-font limitation and is stated in the interface. SVG from free drawing and stroke construction contains outline paths and is portable.</p>

    <h2>6. Fonts and Missing Glyphs</h2>
    <p>The five fonts use fonts already installed on your device; no font files are distributed. Each font is checked separately: installed with coverage, installed without coverage, or not installed. Installation is detected with both a rendered family probe and <code>FontFace(local())</code>, so a font remains usable when the operating system provides it even if <code>local()</code> is blocked.</p>
    <p>Coverage first uses exact cmap access in Chrome/Edge (with permission), then the bundled cmap reference table for the standard Windows fonts, and finally an ink probe of the installed family for code points outside the table or marked absent. This keeps an installed font usable for characters newer than the reference table.</p>
    <p>If a font is absent or its glyph is confirmed missing, export is blocked with an explanation. No silent substitution occurs.</p>

    <h2>7. Handwriting and Image Recognition</h2>
    <p>Handwriting uses HanziLookupJS locally in the browser with data for about 9,500 characters. Results are matched against this site’s database, sorted into base block, extension block or unencoded, and sent to the studio; the candidates are expanded to at least fifty structurally similar characters. Stroke construction and composition offer the same fifty-plus suggestions.</p>
    <p>Image recognition uses Tesseract.js; the first use downloads the engine and Traditional Chinese data (several MB). Images are never uploaded. Crop a single character. It targets modern print and ordinary handwriting and <strong>does not provide specialist palaeographic OCR</strong>.</p>

    <h2>8. Saving and Public Glyphs</h2>
    <p>Glyphs are saved in browser IndexedDB (with a localStorage fallback); no account is required. Public glyphs are submitted through GitHub Issues and indexed after review. No access token is present in the front end. Submission and local saving are independent.</p>

    <h2>9. Keyboard and Accessibility</h2>
    <p>All main actions are keyboard accessible. <kbd>Esc</kbd> closes dialogs. Light, dark and system themes are remembered locally.</p>

    <h2>10. Origins &amp; Exegesis</h2>
    <p>Every character page opens with “Origins &amp; Exegesis”: the Shuowen Jiezi definition, fanqie reading and seal glyph form the core, with Duan Yucai’s and Xu Xuan’s commentaries attached. The evolution strip collects oracle-bone, bronze, large-seal, Chu silk/bamboo, Qin slip, ancient-script and small-seal forms (Wikimedia Commons “Ancient Chinese characters” project, public domain). Historical dictionaries add entries from Yupian, Guangyun, Guangya, Erya (with Guo Pu’s commentary), Shiming, Fangyan and the Kangxi Dictionary. Data loads per 256-code-point shard; characters without entries omit the section.</p>
    <p>Shuowen Shili, Shuowen Tongxun Dingsheng and Guangya Shuzheng are not included for lack of a suitably licensed digital edition; modern scholarship is out of scope. All texts are excerpted from scholarly transcriptions of public-domain works.</p>
  `,
  ja: `
    <h2>造字スタジオ（ホーム）</h2>
    <p>ホームは造字スタジオです。中央の米字格で領域を選び、上のツールバーでその領域の形態（全体・左右・上下・三列・囲み・重ね・反転・回転など）を選ぶと、格子が分割されます。子領域の幅・高さは部品の字形比率に応じて配分され、部品が升目を埋めるため、中央に隙間のない紧凑な方形字になります。下の入力欄に漢字や部品を打つか、「入力困難な部品」から選ぶと、右側に方形字（既定は宋体・太字なし）が生成され、その下に 50 字以上の類形字が並びます。</p>
    <p>四つの造字方法は同じ大格子を使います：<strong>組字・入力</strong>（目標字の直接入力、IDS 分解、部品の組み合わせ）、<strong>一画ずつ</strong>（書いた一画を選択書体の印刷体筆画に変換、または筆画ライブラリから配置）、<strong>手書き入力</strong>（連続して書いてオフライン認識し、候補を 50 字以上の類形字に展開）、<strong>成果編集</strong>。書体や太さを変えると配置済みの筆画も再描画されます。</p>
    <p>「字形を編集」は選択書体をベクター輪郭で表示し、その字の骨格で筆画ごとに分割します。任意の筆画をクリックするとその筆画全体が選択され、拡大縮小・回転・移動・太さ・削除ができます。口や日のような内側は空白のまま保持され、黒く塗りつぶされません。骨格は hanzi-writer-data（Arphic ライセンス）を使用し、初回編集時にその字の小さなデータを取得してローカルにキャッシュします。オフラインやデータがない場合は字形全体を一つの対象として編集します。Chrome/Edge でローカル書体権限を許可すると正確な輪郭、許可しない場合は高解像度のベクタートレースになります。筆画ライブラリは現在の書体と太さで 19 種それぞれに短・中・長・超長の 4 変種（計 76）を提供し、手描きも可能です。</p>

    <h2>1. 漢字検索</h2>
    <p>ホームの検索欄は、単一漢字、コードポイント（<code>U+4E00</code> または <code>4E00</code>）、IDS（<code>⿰亻木</code>）、部品列（<code>氵木</code>）、画数を自動判定します。詳細検索では部首・画数・ブロックで絞り込めます。</p>
    <ul>
      <li><strong>部品検索</strong>：部品を続けて入力すると、すべてを含む字を返します。「再帰検索」では入れ子構造内の部品も対象になります。</li>
      <li><strong>部首</strong>：Unihan <code>kRSUnicode</code> の部首番号で分類し、5 書体で表示できる統一漢字の等価字形を示します。</li>
      <li><strong>画数</strong>：Unihan <code>kTotalStrokes</code> に基づき、複数ある場合は最初の値を使用します。</li>
      <li><strong>ブロック</strong>：すべての CJK 統合漢字・互換漢字ブロック。範囲と字数は現在の Unicode 版から動的に生成されます。</li>
    </ul>
    <p>一覧はシステム書体でプレビューします。詳細画面では 5 種類のローカル書体を<strong>個別に</strong>検査し、一つの書体の欠字が他へ影響したり、黙って代替されたりすることはありません。</p>

    <h2>2. 動的組字（IDS）</h2>
    <p>組字画面は構造ツリーのエディターです。スロットを選び、次の操作を行います。</p>
    <ul>
      <li>常用・特殊・筆画・部品検索から部品を挿入；</li>
      <li>IDS 演算子でスロットを 2〜3 の子スロットに分割。入力済みノードに適用すると最初の子になります；</li>
      <li>「任意の文字」で任意の漢字・部品を入力；</li>
      <li>元に戻す・やり直す・ノード削除・クリア。</li>
    </ul>
    <p>ショートカット：<kbd>Alt</kbd>+<kbd>1</kbd>…<kbd>9</kbd>、<kbd>0</kbd>、<kbd>-</kbd>、<kbd>=</kbd> で ⿰ ⿱ ⿲ ⿳ ⿴ ⿵ ⿶ ⿷ ⿸ ⿹ ⿺ ⿻；<kbd>Ctrl</kbd>+<kbd>K</kbd> で部品検索へ；<kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> で元に戻す・やり直す。</p>
    <p>構造プレビューはレイアウトのみです。書体・サイズ・比率は出力パネルで設定します。選択書体に部品の欠字がある場合、出力は明示的に停止されます。</p>

    <h2>3. 一画ずつ造字</h2>
    <p>これは手書き認識ではありません。ゼロから書き、システムが：</p>
    <ol>
      <li>方向・長さ・曲率・折れから筆画の種類（横・縦・左払い・右払い・点・跳ね上げ・折れ・鉤・複合）を認識し；</li>
      <li>選択した書体のパラメータ化テンプレートから筆画を生成します（元線の太線化ではありません）；</li>
      <li>筆順・位置・標準構造を強制しません。</li>
    </ol>
    <p>各筆画は選択して移動・回転・拡大縮小・太さ変更・種類の上書き・削除ができます。認識が不正確な場合は種類を直接変更してください。書体ごとにテンプレートが独立しており、未完成のテンプレートを他書体と偽ることはありません。</p>

    <h2>4. 自由描画</h2>
    <p>ペン・直線・曲線・円弧に対応し、マウス・トラックパッド・ペン・タッチで描画できます。選択ツールで移動・拡大縮小・回転・削除が可能です。SVG は実際のベクター輪郭で、他の端末でも再現できます。IDS で組んだ後に自由描画で補修することもできます。</p>

    <h2>5. 文字サイズ・寸法・出力</h2>
    <p>文字サイズは出力段階でのみ使用します。伝統的サイズは標準ポイント値に従います：初号 42 pt、小初 36、一号 26、小一 24、二号 22、小二 18、三号 16、小三 15、四号 14、小四 12、五号 10.5、小五 9、六号 7.5。</p>
    <p>96 PPI では <code>ピクセル = pt × 96 / 72</code>。正方形の出力は<strong>字面（em）</strong>で、字形は墨跡ではなく字面で位置決めするため、小四（12 pt）の画像は 12 pt の本文と同じ大きさになります。字形比率は既定 100% で、比率・水平／垂直倍率・位置・余白を調整できます。出力パネルには五号本文と並べるサイズ確認があります。</p>
    <ul>
      <li><strong>PNG</strong>：透明背景。pHYs チャンクに 96 PPI の参考値を記録。×2・×4・×8 はピクセルを増やし、対応する PPI で意図した物理サイズを保ちます。例：小四 12 pt = 96 PPI で 16 px = 4.23 mm。</li>
      <li><strong>SVG</strong>：<code>width</code>/<code>height</code> を pt、<code>viewBox</code> をピクセル字面と一致させ、文書処理ソフトで意図したサイズになります。</li>
    </ul>
    <p><strong>重要な制約</strong>：ローカル書体による SVG は書体名を参照するため、同じ書体のない端末では再現できません。これはブラウザのローカル書体 API の制約であり、画面に明示します。自由描画と一画ずつ造字の SVG は輪郭パスなので影響を受けません。</p>

    <h2>6. 書体と欠字</h2>
    <p>5 書体は端末にインストール済みのものを使用し、書体ファイルは配布しません。各書体を個別に「収録あり」「収録なし」「未インストール」で判定します。インストール検出は字形の族プローブと <code>FontFace(local())</code> の両方を使うため、<code>local()</code> が制限されても OS に書体があれば検出・使用できます。</p>
    <p>収録判定は Chrome/Edge の正確な cmap（権限が必要）、同梱の Windows 標準書体 cmap 参照表、表にない／欠字とされた場合は実書体の墨跡比較、の順で行います。参照表より新しい文字でも、実書体に収録されていれば表示・出力できます。</p>
    <p>書体がない、または欠字が確認された場合は理由を示して出力を停止し、他の書体で黙って代替することはありません。</p>

    <h2>7. 手書き・画像認識</h2>
    <p>手書き認識は HanziLookupJS をブラウザ内で実行し、約 9,500 字を対象とします。結果は本データベースと照合し、基本ブロック・拡張ブロック・未収録に分類して造字へ送れます。</p>
    <p>画像認識は Tesseract.js を使用し、初回のみエンジンと繁体字データ（数 MB）をネットワークから読み込みます。画像はアップロードされません。一字を切り抜いてください。現代の印刷体と通常の手書きを対象とし、<strong>専門的な古文字 OCR は提供しません</strong>。</p>

    <h2>8. 保存と公開字形</h2>
    <p>字形はブラウザの IndexedDB（localStorage 代替あり）に保存され、アカウントは不要です。公開字形は GitHub Issue で提出し、管理者の審査後に索引へ追加されます。フロントエンドにアクセストークンは含まれません。提出とローカル保存は独立しています。</p>

    <h2>9. キーボードとアクセシビリティ</h2>
    <p>主要操作はキーボードで実行できます。<kbd>Esc</kbd> でダイアログを閉じます。ライト・ダーク・システムテーマはローカルに記憶されます。</p>

    <h2>10. 字源と訓詁</h2>
    <p>各字の詳細頁の冒頭に「字源と訓詁」を表示します。『説文解字』の原文・反切・説文小篆を核に、段玉裁注と徐鉉注を付し、甲骨文・金文・大篆・楚簡帛・秦簡・古文・小篆などの字形（Wikimedia Commons「漢字古文字計画」、パブリックドメイン）を並べます。歴代の字書・韻書として『玉篇』『広韻』『広雅』『爾雅』（郭璞注を含む）『釈名』『方言』『康熙字典』の関連項目を集成します。データは 256 碼位ごとの断片で読み込み、収録のない字では本節を表示しません。</p>
    <p>『説文釈例』『説文通訓定声』『広雅疏証』は適切なライセンスの電子版がないため未収録です。現代の研究論文は対象外です。原文はすべてパブリックドメイン古籍の校勘転録からの抜粋です。完全な内容は原書を参照してください。</p>
  `
};

export const ABOUT_EXTRA = {
  'zh-Hant': `
    <h2>技術方案</h2>
    <p>本站為純靜態網站，部署於 GitHub Pages。無伺服器、無資料庫、無帳號。字庫索引於建置時由 Unicode UCD 與 CHISE/cjkvi IDS 生成；檢索、IDS 佈局、字體檢測、PNG/SVG 生成、手寫與 OCR 全部在瀏覽器執行。</p>
    <h2>已知限制</h2>
    <ul>
      <li>字體檢測：以內建的五種 Windows 標準字體 cmap 參照表判定；Chrome/Edge 可精確讀取實際字型 cmap。非標準字體版本以像素比對估算，介面會標示。</li>
      <li>SVG：本機字體引用型 SVG 不具可攜性；向量造字 SVG 可攜。已於輸出面板明確提示。</li>
      <li>手寫識別涵蓋約 9,500 字，非全部 10 萬字；未涵蓋者仍可造字。</li>
      <li>OCR 僅針對現代字形，首次需要網路連線；不支援甲骨文、金文等專業古文字識別。</li>
      <li>公開字形依賴 GitHub Issue 人工審核，非即時。</li>
    </ul>
    <h2>字源資料</h2>
    <p>《說文解字》原文與段玉裁注取自 shuowenjiezi/shuowen（Apache-2.0）；說文小篆圖取自 shuowen.org（Apache-2.0）；《玉篇》《廣韻》《廣雅》以 Kanripo 所收宋元刊本為底本（CC BY-SA）；《爾雅》（含郭璞注）《釋名》《方言》取自維基文庫（CC BY-SA）；《康熙字典》取自殆知閣轉錄；出土字形與傳抄字形圖取自 Wikimedia Commons「漢字古文字計畫」（公有領域）。各字詳情頁的「資料來源與授權」列出全部出處。</p>
    <h2>授權</h2>
    <p>本站程式碼以 GNU GPL v3.0 發布，以相容 CHISE 衍生 IDS 資料與 HanziLookupJS。字型檔案不隨站分發。</p>
  `,
  en: `
    <h2>Technology</h2>
    <p>A static site deployed on GitHub Pages: no server, database or accounts. The character index is generated at build time from Unicode UCD and CHISE/cjkvi IDS. Search, IDS layout, font inspection, PNG/SVG generation, handwriting and OCR all run in the browser.</p>
    <h2>Known limitations</h2>
    <ul>
      <li>Font coverage: determined from a bundled cmap reference table for the five standard Windows fonts; Chrome/Edge can read the installed font’s cmap exactly. Non-standard font versions fall back to pixel comparison, marked in the interface.</li>
      <li>SVG: local-font reference SVGs are not portable; vector-constructed SVGs are. This is stated in the export panel.</li>
      <li>Handwriting covers about 9,500 characters, not all 100,000; uncovered characters can still be constructed.</li>
      <li>OCR targets modern forms and needs a network connection on first use; it does not recognise oracle-bone or bronze inscriptions.</li>
      <li>Public glyphs depend on manual GitHub Issue review and are not instant.</li>
    </ul>
    <h2>Lexical data</h2>
    <p>Shuowen Jiezi text and Duan Yucai’s commentary come from shuowenjiezi/shuowen (Apache-2.0); seal glyph images from shuowen.org (Apache-2.0); Yupian, Guangyun and Guangya follow the Song–Yuan editions collected by Kanripo (CC BY-SA); Erya (with Guo Pu’s commentary), Shiming and Fangyan come from Wikisource (CC BY-SA); the Kangxi Dictionary from the Daizhige transcription; excavated and transmitted glyph images from the Wikimedia Commons “Ancient Chinese characters” project (public domain). Each character page lists all attributions under “Sources &amp; licenses”.</p>
    <h2>Licence</h2>
    <p>The site’s code is released under GNU GPL v3.0 to remain compatible with CHISE-derived IDS data and HanziLookupJS. No font files are distributed.</p>
  `,
  ja: `
    <h2>技術構成</h2>
    <p>GitHub Pages 上の静的サイトです。サーバー・データベース・アカウントはありません。字形索引はビルド時に Unicode UCD と CHISE/cjkvi IDS から生成されます。検索、IDS レイアウト、書体検査、PNG/SVG 生成、手書き・OCR はすべてブラウザ内で実行されます。</p>
    <h2>既知の制約</h2>
    <ul>
      <li>書体検査：同梱の Windows 標準書体 5 種の cmap 参照表で判定します。Chrome/Edge では実際の書体 cmap を正確に読めます。標準外の版はピクセル比較の推定となり、画面に表示されます。</li>
      <li>SVG：ローカル書体参照の SVG は可搬性がありません。ベクター造字の SVG は可搬です。出力パネルに明示します。</li>
      <li>手書き認識は約 9,500 字が対象で、全 10 万字ではありません。未収録字も造字できます。</li>
      <li>OCR は現代字形向けで、初回はネットワークが必要です。甲骨文・金文などの専門認識には対応しません。</li>
      <li>公開字形は GitHub Issue の手動審査に依存し、即時ではありません。</li>
    </ul>
    <h2>字源データ</h2>
    <p>『説文解字』原文と段玉裁注は shuowenjiezi/shuowen（Apache-2.0）、説文小篆図は shuowen.org（Apache-2.0）より。『玉篇』『広韻』『広雅』は Kanripo 所収の宋元刊本（CC BY-SA）に拠り、『爾雅』（郭璞注を含む）『釈名』『方言』はウィキソース（CC BY-SA）、『康熙字典』は殆知閣の転録、出土・伝抄字形図は Wikimedia Commons「漢字古文字計画」（パブリックドメイン）より取得しています。各字の詳細頁「出典とライセンス」にすべての出処を記載します。</p>
    <h2>ライセンス</h2>
    <p>本サイトのコードは GNU GPL v3.0 で公開します。CHISE 由来 IDS データと HanziLookupJS との互換性のためです。書体ファイルは配布しません。</p>
  `
};
