# DevDeck の結果 HTML の書き方

Work Item の調査結果と Pull Request のレビュー結果を、DevDeck のプレビューで読みやすい 1 枚の HTML にする手順。
読む人は一覧と並べた細いペインで、数十秒で「結論」と「どこを見ればよいか」を掴みたい。文章より図と表で伝える。

## 置き場所とファイル名

| 対象 | フォルダ | ファイル名 |
| --- | --- | --- |
| Pull Request のレビュー | 設定の Review result folder | `PR{番号}.html` (例: `PR1234.html`) |
| Work Item の調査 | 設定の Work item result folder | `WIT{番号}.html` (例: `WIT5678.html`) |

- やり直すときは同じファイルを上書きする (DevDeck は番号が合うファイルのうち更新日時が新しいものを出す)。
- 1 ファイル 5 MB まで。超えると表示されない。

## 既存の結果があるとき

書く前に結果フォルダで、同じ番号に合うファイルを探す (`PR1234.html` のほか `2024-05-12-wit5678.html` のように名前が違うものも DevDeck は拾う)。あれば先に読み、中身を引き継いで、この書式に整える。

- 分かっている事実・根拠・判定は残す。確かめ直して変わったものだけ書き換える。
- 書式 (章の並び・図・表・バッジ・`unverified` の分け方・プレビューの制約) は、既存が古い形や自由形式でも、この書式に合わせて組み直す。
- 保存先は既存と同じファイル名にして上書きする。名前が `PR{番号}.html` / `WIT{番号}.html` でない既存ファイルは、新しい名前で保存し、古いほうは消さずに残す (DevDeck は更新日時が新しい新規ファイルを出す)。
- 既存に `data-agent-note` が付いた要素があれば、その印を保つ。

## プレビューの制約 (守らないと表示が崩れる)

- **JavaScript は動かない** (サンドボックスの iframe)。Mermaid・Chart.js などは使えない。図はすべて **インライン SVG** か HTML + CSS で描く。
- **外部ファイルを読まない**。CSS は `<style>`、画像は SVG か `data:` URI で埋め込む。CDN・Web フォントは使わない。
- 幅は 360px〜900px 程度で変わる。横スクロールを出さない (表と SVG は `max-width: 100%`、SVG は `viewBox` を付けて幅を指定しない)。
- ライト / ダーク両方で読めるようにする。色は `:root` の変数にまとめ、`@media (prefers-color-scheme: dark)` で切り替える。SVG の線・文字も変数か `currentColor` を使う。
- 人が直してほしい箇所を選んでコメントするので、段落・表の行・図は要素ごとに分けて書く (1 つの巨大な `<pre>` にしない)。

## 共通の骨組み

ヘッダーには `!番号 タイトル` / `#番号 タイトル`、作成日時、対象 (リポジトリ・ブランチ / 種類・状態) を置く。
番号は対象の PR / Work Item へのリンクにする (`context_file` の `URL` を `<a href>` に使う。DevDeck はリンクを既定のブラウザで開く)。本文で触れる関連 PR / Work Item もリンクにする。
Work Item の判定は色と文字の両方で示す。各章の見出しは `<h2>`。

自動実行の Note は下の「軽量サマリー (自動実行)」で薄い HTML + インライン SVG を作る。手動で依頼された詳細調査・詳細レビュー (`investigate` / `redo` / `fix`) は「Pull Request のレビュー」「Work Item の調査」に従う。

## 軽量サマリー (自動実行)

PR と Work Item のどちらも、一覧から数秒で「結論」と「自分が確認すべき点」を掴めるように、次の構成で 1 枚の薄い HTML を作る。

1. **上端の状態帯と札**: 開いた瞬間に「自分が動く必要があるか」が分かるように、ページ上端の 5px の帯と札の色をそろえる。琥珀 (`ask`) は要確認・判断あり、赤 (`act`) は問題・退行の懸念あり、灰 (`info`) は気になる点なし。色だけでなく文字も書く (`要確認 3 件`、`要注意 1 件`、`気になる点なし` など)。札の件数は下の「AI が気になったこと」の行数を正確に数えて一致させる。
2. **結論 1 文のタイトル**: 元の題名をそのまま写さず、資料から分かった要点を 1 文 (40 字以内) で書く。上に小さな等幅の 1 行 (`!番号` / `#番号` のリンク、種類・状態またはリポジトリ・ブランチ、作成日時、`自動サマリー`) を置く。
3. **絵での要約 (インライン SVG 1 枚)**: `viewBox="0 0 640 ..."` の図を 1 つ、淡い地 (`.lead`) の中に置く。**四角い箱に文を割って入れるだけの図は作らない。** 文字を消しても形だけで分かる絵にするため、内容に合わせて次の型を選ぶ。
   - **画面やデータに現れる WI / バグ・要望**: 画面やデータ (入力欄・ボタン・一覧行・履歴・JSON など) の略図を描き、壊れる流れ (赤 `!`) と期待する結果 (緑 `■` または `✓`) を並べる。
   - **分岐・ガード・ロジック変更の PR**: 入口 (角丸) → 分岐 (ひし形など、追加・変更箇所を緑で強調) → 結果のフローを描き、下段に **具体値の 3 列ミニ表** (通常 / 今回変更 / 境界値・要確認) を置く。
   - **複数部品・非同期・競合**: 部品の縦線と矢印 (シーケンス / タイムライン) で、逆転や上書きが起きる位置を赤 `!` で示す。
   - 図の下に `<figcaption>` を 1 行置く。
4. **AI が気になったこと (2〜5 点)**: 左線付きのカードで並べる。各行は札 (`要注意` / `要確認` / `unverified`)、結論 1 文 (80 字以内)、確認先のリンク (分かるなら PR の Files タブ) に絞る。特に無ければ「与えられた資料の範囲で、特に気になる点はありません。」と 1 行で書く。
5. **確認した範囲**: 切り詰め・コード未確認・PR の対象コミット範囲などがあるときだけ、末尾に等幅フォントで 1 行だけ薄く添える。

- 色は意味で固定する: 灰は中立・変更前、琥珀は要確認・境界値・判断、赤は問題・要対応 (`.key`)、緑は改善・解決・追加箇所 (`.changed`)。色だけで状態を示さず、`!` / `✓` / `■` の記号や文字を必ず添える。
- 深い調査レポート・原因の断定・コード抜粋・網羅的な対応案・PR 投稿用のコメント提案 (`data-ado-comment`) は書かない。
- 事実と推測を分け、推測には `unverified` を付ける。
- 既存の `PR{番号}.html` / `WIT{番号}.html` を上書きするとき、`data-agent-note` が付いた要素があれば残す。

以下は分岐フロー + 具体値 3 列ミニ表の例 (実際の変更に合わせて、画面略図やシーケンス図に描き替える)。

```html
<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<style>
:root{
  color-scheme:light dark;
  --ink:#212529;--sub:#64707c;--line:#dee2e6;--bg:#fff;--dim:#f6f8fa;--link:#2563eb;
  --red:#dc2626;--red-bg:rgba(220,38,38,.10);
  --amber:#b45309;--amber-dot:#d97706;--amber-bg:rgba(217,119,6,.10);
  --green:#15803d;--green-bg:rgba(22,163,74,.10);
}
@media(prefers-color-scheme:dark){
 :root{
  --ink:#e6e8eb;--sub:#9aa4ae;--line:#343a40;--bg:#16181b;--dim:#22262a;--link:#6ea0ff;
  --red:#f87171;--red-bg:rgba(248,113,113,.14);
  --amber:#fbbf24;--amber-bg:rgba(251,191,36,.12);
  --green:#4ade80;--green-bg:rgba(74,222,128,.12);
 }
}
*{box-sizing:border-box}
body{--st:var(--line);margin:0;padding:16px 18px 20px;border-top:5px solid var(--st);background:var(--bg);color:var(--ink);font:14.5px/1.7 'Segoe UI','Hiragino Kaku Gothic ProN','Yu Gothic UI','Meiryo',sans-serif;overflow-wrap:anywhere}
body.ask{--st:var(--amber-dot)}body.act{--st:var(--red)}
.state{display:inline-flex;align-items:center;gap:6px;margin:0 0 8px;padding:4px 10px 4px 8px;border-radius:4px;font-size:12px;font-weight:700;line-height:1;background:var(--dim);color:var(--sub)}
.state::before{content:"";width:7px;height:7px;border-radius:2px;background:currentColor}
body.ask .state{background:var(--amber-bg);color:var(--amber)}
body.act .state{background:var(--red-bg);color:var(--red)}
.meta{font:11.5px/1.5 Consolas,Menlo,monospace;color:var(--sub);display:flex;gap:4px 8px;flex-wrap:wrap}
h1{font-size:20px;line-height:1.4;font-weight:700;margin:6px 0 12px;text-wrap:balance;word-break:auto-phrase}
h2{font-size:13.5px;font-weight:700;margin:18px 0 8px}
a{color:var(--link)}figure{margin:0}
.lead{background:var(--dim);border-radius:10px;padding:12px 10px 10px}
svg{display:block;width:100%;max-width:100%;height:auto}
svg text{fill:var(--ink);font-size:12.5px}
svg .mono{font-family:Consolas,Menlo,monospace}
svg .muted{fill:var(--sub);font-size:11px}
svg .pill rect{fill:var(--bg);stroke:var(--sub);stroke-width:1.5}
svg .key rect,svg .key polygon{fill:var(--red-bg);stroke:var(--red);stroke-width:2.5}
svg .key text{fill:var(--red);font-weight:700}
svg .changed rect,svg .changed polygon{fill:var(--green-bg);stroke:var(--green);stroke-width:2.5}
svg .changed text{fill:var(--green);font-weight:700}
svg .tbl rect{fill:var(--bg);stroke:var(--line);stroke-width:1}
svg .tbl line{stroke:var(--line);stroke-width:1}
svg .badge circle{fill:var(--red)}
svg .changed .badge circle{fill:var(--green)}
svg .badge text{fill:var(--bg);font-size:11px;font-weight:800}
figcaption{margin:6px 2px 0;font-size:12px;color:var(--sub)}
ul.concerns{margin:0;padding:0;list-style:none;display:grid;gap:6px}
ul.concerns li{padding:8px 12px;border-left:3px solid var(--line);border-radius:0 6px 6px 0;background:var(--dim);font-size:13px;line-height:1.55}
ul.concerns li.warn{border-left-color:var(--red)}
ul.concerns li.ask{border-left-color:var(--amber-dot)}
.tag{display:inline-block;margin-right:6px;font-size:11px;font-weight:700;color:var(--sub)}
li.warn .tag{color:var(--red)}li.ask .tag{color:var(--amber)}
.scope{margin:14px 0 0;font:11.5px/1.5 Consolas,Menlo,monospace;color:var(--sub)}
</style>
</head>
<body class="ask">
<div class="state">要確認 2 件</div>
<div class="meta"><a href="{PR または WI の URL}">{!番号 または #番号}</a><span>{対象情報}</span><span>{作成日時}</span><span>自動サマリー</span></div>
<h1>{開いた瞬間に分かる結論 1 文}</h1>
<figure>
  <div class="lead">
    <svg viewBox="0 0 640 218" role="img" aria-label="{図の要点}">
      <g class="pill"><rect x="18" y="42" width="116" height="44" rx="22"/><text class="mono" x="76" y="68" text-anchor="middle">{入口}</text></g>
      <line x1="134" y1="64" x2="174" y2="64" stroke="var(--sub)" stroke-width="2"/>
      <polygon points="172,59 182,64 172,69" fill="var(--sub)"/>
      <g class="changed">
        <polygon points="242,20 302,64 242,108 182,64"/>
        <text class="mono" x="242" y="62" text-anchor="middle">{条件?}</text>
        <text class="muted" x="242" y="78" text-anchor="middle">追加</text>
      </g>
      <line x1="302" y1="54" x2="368" y2="40" stroke="var(--green)" stroke-width="2"/>
      <polygon points="364,36 376,38 367,46" fill="var(--green)"/>
      <g class="key"><rect x="378" y="16" width="242" height="44" rx="8"/><text class="mono" x="394" y="37">{例外・新しい分岐}</text><text class="muted" x="394" y="52">{旧挙動}</text></g>
      <line x1="302" y1="74" x2="368" y2="88" stroke="var(--sub)" stroke-width="2"/>
      <polygon points="367,82 376,90 364,92" fill="var(--sub)"/>
      <g class="pill"><rect x="378" y="70" width="242" height="40" rx="8"/><text class="mono" x="394" y="94">{既存パス (変更なし)}</text></g>
      <g class="tbl">
        <rect x="18" y="128" width="602" height="74" rx="8"/>
        <line x1="18" y1="152" x2="620" y2="152"/>
        <line x1="218" y1="128" x2="218" y2="202"/><line x1="418" y1="128" x2="418" y2="202"/>
        <text class="muted" x="118" y="144" text-anchor="middle">通常ケース</text>
        <text class="muted" x="318" y="144" text-anchor="middle">今回変更</text>
        <text x="518" y="144" text-anchor="middle" fill="var(--amber)" font-size="11" font-weight="700">境界値 (要確認)</text>
        <text class="mono" x="118" y="177" text-anchor="middle">{例1: 旧 → 新}</text>
        <text class="mono" x="318" y="177" text-anchor="middle" fill="var(--green)" font-weight="700">{例2: 旧 → 新}</text>
        <text class="mono" x="518" y="177" text-anchor="middle" fill="var(--amber)" font-weight="700">{例3: 旧 → 新}</text>
        <text class="muted" x="118" y="193" text-anchor="middle">{補足}</text>
        <text class="muted" x="318" y="193" text-anchor="middle">{補足}</text>
        <text class="muted" x="518" y="193" text-anchor="middle">{補足}</text>
      </g>
    </svg>
  </div>
  <figcaption>{この図で見ること (1 行)}</figcaption>
</figure>
<h2>AI が気になったこと</h2>
<ul class="concerns">
  <li class="warn"><span class="tag">要注意</span>{気になった点} <a href="{参照 URL}">{場所}</a></li>
  <li class="ask"><span class="tag">unverified</span>{仮説や確認したい点}</li>
</ul>
<p class="scope">{確認範囲・未確認範囲 (1 行)}</p>
</body>
</html>
```

## Pull Request のレビュー

最初にレビューの基準ファイル (`{pr_review_guide}`) を読む。レビューの観点、重要度、指摘のリンク、投稿コメントは基準ファイルに従う。旧版が判定を求めても、結果 HTML の構成は次の指示を優先する。

### PR の見せ方

PR 全体の承認・却下・回答待ちの判定やバッジは出さない。**この PR の変更 → 重要な指摘 → 根拠・未確認事項** の順に書く。冒頭の 2 図で、差分にある修正とレビューで提案する修正を明確に分ける。

- PR 番号・種類・リポジトリ・ブランチ・日時は小さくまとめる。題名の直下に「何をするとどんなバグが起きるため、この PR ではどう直しているか」を 1 文で書く。
- **この PR の変更**。バグ修正は同じ操作を起点に「修正前の原因と症状 → PR で変えた処理と結果」を 1 枚の図にする。画面の値や処理順など、差が分かる例を使う。差分から確認できる範囲に絞り、未検証の動作を成功と断定しない。
- 機能追加は入口 → 新しい処理 → 利用者が得る結果をつなぎ、追加箇所だけ強調。その他は変更箇所と影響先を結ぶ。複合 PR は同じ図の中に区切って収める。
- **重要な指摘**。Must / Should があれば、もう 1 枚の図で「この差分でも問題が起きる条件と影響 → 修正案と期待する結果」を対にする。重要度順に 1 件 1 段。提案は「修正案・未実装」と明示し、PR で対応済みの内容と混ぜない。直し方が決まらなければ確認すべき点を書く。
- 図の各段を指摘一覧の行として扱い、重要度と場所を添える。投稿を伴うリンクは「コメントを投稿して開く」と明示する。根拠と閲覧用リンクは各段の下の `<details>` に置く。Nit と unverified は図にせず 1 行ずつ。そのほかの未確認事項は末尾にまとめる。
- 重要な指摘がなければ 2 枚目を省く。指摘がなければ確認した範囲と根拠を 1 文で添える。指摘や修正案を捏造しない。

以下はバグ修正と Must 1 件の配置例。実際の差分・指摘・言語に合わせて置き換える。比較の赤と緑は下の「強調は 1 色」の例外。文字と記号も添える。

```html
<style>
:root{color-scheme:light dark;--bg:#fff;--ink:#192538;--sub:#526276;--line:#dce2e9;--soft:#f5f7fa;--red:#ad2d42;--green:#087457;--link:#245ac5}
@media(prefers-color-scheme:dark){
 :root{--bg:#16191f;--ink:#eef2f8;--sub:#acb8ca;--line:#38404d;--soft:#202630;--red:#ff98a6;--green:#6de2ba;--link:#91bbff}
}
body{margin:0;padding:14px;background:var(--bg);color:var(--ink);font:14px/1.55 system-ui,sans-serif;overflow-wrap:anywhere}
h1{font-size:19px;line-height:1.4;margin:9px 0 4px}h2{font-size:14px;margin:16px 0 6px}
p,figure{margin:6px 0}a,summary{color:var(--link);cursor:pointer}
.meta,.finding{display:flex;gap:5px 10px;align-items:baseline;flex-wrap:wrap}
.meta,small,figcaption{font-size:12px;color:var(--sub)}
.before,.must{color:var(--red)}.after{color:var(--green)}.proposal{color:var(--link)}
.pair{display:grid;grid-template-columns:minmax(0,1fr) 20px minmax(0,1fr);row-gap:7px;margin:6px 0}
.pair::before{content:"→";grid-area:1/2/4/3;place-self:center;color:var(--sub);font-size:18px}
.pair>div{display:grid;grid-row:span 3;grid-template-rows:subgrid;padding:10px;border:1px solid var(--line);border-radius:8px;background:var(--soft);font-size:13px}
.issue .pair>div:last-child{border:1px dashed var(--link)}
.pair strong{border-top:1px solid var(--line);padding-top:7px}
.finding{border-top:1px solid var(--line);padding:8px 10px;font-size:13px}
.urgent{border-left:3px solid var(--red);background:color-mix(in srgb,var(--red) 5%,transparent)}
details{padding:8px 0;font-size:13px}pre{white-space:pre-wrap;overflow-wrap:anywhere}
@media(max-width:339px){.pair{grid-template-columns:1fr}.pair::before{grid-area:4/1/5/2;content:"↓";line-height:1}}
</style>
<header>
  <div class="meta"><a href="{PR の URL}">!{番号}</a> バグ修正 · {リポジトリ} · {ブランチ} · {作成日時}</div>
  <h1>{題名}</h1>
  <p>{バグとこの PR の直し方}</p>
</header>
<figure>
  <h2>この PR の変更</h2>
  <figcaption>{共通の操作・条件}</figcaption>
  <div class="pair">
    <div><b class="before">修正前</b><span>{原因}</span><strong>↓ {症状}</strong></div>
    <div><b class="after">この PR</b><span>{変更点}</span><strong>↓ {結果}</strong></div>
  </div>
</figure>
<figure class="issue">
  <h2>重要な指摘</h2>
  <div class="finding urgent"><b class="must">Must</b><strong>{残る問題}</strong></div>
  <div class="pair">
    <div><b class="before">発生条件</b><span>{条件と原因}</span><strong>↓ {影響}</strong></div>
    <div><b class="proposal">修正案・未実装</b><span>{提案}</span><strong>↓ {期待する結果}</strong></div>
  </div>
  <figcaption>{場所と投稿リンク}</figcaption>
  <details><summary>{修正箇所}</summary><p>{根拠と閲覧用リンク}</p></details>
</figure>
```

## Work Item の調査

新規・再調査とも、Result の最初の画面に次の 4 点をこの順で収める。該当する型だけを出力し、例を切り替えるボタンやタブは作らない。

1. **状態と判定** — ヘッダーの左に番号・種類・WI の状態、右に調査の判定バッジ。次の行に題名。原因特定と修正済みを混同しない。
2. **要約** — 何をすると何が起こるか、どこまで分かったかを 1〜2 文で。原因が確定していれば理由まで書く。要望なら誰が何に困っているかを書く。
3. **図解** — 下の型に合わせ、操作・処理と利用者に見える結果を結びつける。文章だけで済ませない。
4. **次の一手** — 図の直下に「修正案」「次の確認」「要相談」などの短い見出しと、誰が何をするかを 1 行で書く。

### バグ・原因特定

- 入力 → 処理 → 症状の因果関係をフロー図か時系列図で描く。どの処理で期待から外れるかを赤と短いラベルで示す。
- 直下に同じ操作の「✓ 正常」と「× 不具合」を左右に並べる。正常側は期待する結果、不具合側は実際の結果。問題のある処理と値を赤で強調する。画面の問題なら入力欄や一覧を小さく再現し、内部処理なら具体的な入出力を並べる。
- 例 (架空。実際の調査内容に置き換える) 「開」→「開発」と検索。後の検索が先に完了し、遅れて届いた「開」の応答で上書き。検索欄は両方「開発」、正常なら古い応答を破棄して「開発環境」、不具合では「開始日」と表示。修正案は最新の検索に対する応答だけを反映すること。

### バグ・調査中

- 判定は `原因候補あり` または `要追加情報`。報告と再現済みの事実を分け、未再現なら明記。報告された画面の変化や確認できた範囲を図にし、原因は図の外の破線枠に「仮説・未検証 (`unverified`)」と書く。仮説がなければ作らない。
- 次の確認には仮説を判別できる観測や必要な資料を挙げる。コード未確認ならそう明記し、原因を断定しない。
- `要追加情報` かつコード未確認なら短い型にする。症状も不明なら調査が止まった箇所を図にする。図は 1 枚だけ。次の確認の下に、足りない情報・提供者・判明すること、候補と確認方法、未確認事項だけを表で補う。確認した事実には WI の記載など出どころを添える。

### 機能要望

判定は `実装方針あり` または `要相談`。同じ作業の「現在」と「変更案」を左右に並べ、操作と結果の違いを画面例や手順図で示す。未実装の案と現在の動作を区別し、次に決めることか実装方針を添える。

### 補足と根拠

`仕様どおり` の場合は期待と仕様上の動作を並べ、根拠と必要な案内を示す。不具合として描かない。
比較は幅 360px でも短いラベルで左右に並べ、読めない場合は上下に積む。図と比較を合わせて 1 つの `<figure>` にする。

短い型を除き、次の一手の下に `<details><summary>再現条件と根拠</summary>…</details>` など内容が分かる折りたたみを置く。
再現条件、根拠 (`file:line` とコード抜粋、確認結果)、影響範囲 (影響マップ)、対応案 (複数なら工数・リスク・影響範囲と推奨を比較)、未確認・前提を必要に応じて図や表で補う。推測には `unverified` を付ける。要約や図を繰り返さない。

## 図の選び方

| 伝えたいこと | 図 |
| --- | --- |
| 処理の順番・分岐・どこで失敗するか | フロー図 (箱と矢印、失敗箇所を強調色) |
| 複数の部品のやり取り・タイミング | シーケンス図 (縦の線 = 部品、横の矢印 = 呼び出し) |
| 変更前と変更後の違い | Before / After を左右 (狭い幅では上下) に並べる |
| 構成・依存・影響の広がり | 箱と矢印のマップ |
| 優先度・リスクの比較 | 2×2 マトリクス |
| 時系列 (発生・変更・デプロイ) | タイムライン |
| 数の比較 | 横棒 (SVG の `rect`) |

図の描き方:

- 1 枚に言いたいことは 1 つ。図の下に「この図で見ること」を 1 行で書く (`<figcaption>`)。
- 強調は 1 色 (問題・変更箇所) だけ。他は中立色。飾りの影・グラデーションは使わない。
- 文字は 12px 相当以上。箱の中の文字は短く (ファイル名・関数名・3〜5 語)。
- 図の中の名前 (関数・ファイル) は本文と同じ表記にし、本文の `file:line` と対応が取れるようにする。
- 実際に確かめた事実だけを図にする。推測の矢印は点線にして `unverified` と書く。

## 文章

- Note の言語で書く (日本語の Note には日本語)。結論を先に、1 文を短く。
- 経過 (何を調べたか) は書かない。分かったことと根拠だけ。
- 秘密情報 (PAT・トークン・接続文字列) を書かない。
- Note の `fix` で直した要素には `data-agent-note="{Note のファイル名}"` を付ける (DevDeck が直した箇所として示す)。
