---
name: bug-hunt
description: DevDeck のコードを読んで不具合の候補を探し、ブラウザの画面で再現を確かめ、赤枠を付けたスクリーンショット入りの GitHub Issue を起票する。「/bug-hunt」「バグを探して」「不具合を洗い出して起票して」「Inbox のバグを探して」「この画面におかしい所がないか調べて Issue にして」のように、まだ分かっていない不具合を探すときは、起票まで明言されていなくても使う。ユーザーが現象を示した不具合の修正、PR や差分のレビュー (/code-review)、改善案や機能の提案には使わない。
---

# bug-hunt

コードを解析して候補を出し、画面で再現し、再現できたものだけを起票する。コードを読んだだけの推測は
外れることがあり、画像のない Issue は現象を読み手が想像することになるので、再現と撮影を省かない。

再現でき、重複がない不具合は、確認を取らずに起票する (ユーザーの指示)。コードは直さない。

## 1. 準備と範囲

最新の `origin/main` を専用の worktree で調べる。`main` のチェックアウトは変えない。

```bash
git fetch origin
dir=../DevDeck-bughunt-$(date +%Y%m%d-%H%M%S)   # 前回の残りや別のセッションと重ならない名前
git worktree add --detach "$dir" origin/main && cd "$dir" && pnpm install --frozen-lockfile --prefer-offline
pnpm exec playwright install chromium
gh issue create --help | grep -- --attach   # 出なければ gh を更新してもらうまで起票できない
gh issue list --state all --limit 100 --json number,title,state,stateReason,labels
```

範囲は、指定があればその画面や機能にする。指定がなければ、最近マージされた変更
(`git log origin/main --merges -30`) が触った画面と機能から調べる。

起票が 3〜5 件になったら止める。範囲を調べ終えても足りなければ、見つかった件数で終える。
件数をそろえるために、体裁の好みや設計への意見を不具合にしない。

## 2. コードを解析する

候補は「この入力でこの操作をすると、こう表示される (本来はこう)」まで書けるものにする。書けないものは
候補にしない。期待値の根拠は `docs/spec-overview.html`、`AGENTS.md` の Design Principles、画面自身の
表示 (キーの案内、ラベル)、Azure DevOps の Web の挙動に求める。仕様どおりの動きは不具合ではない。

このリポジトリで不具合が出やすい所:

- 本文の解析と変換: リンク、メンション、HTML と Markdown、日本語や括弧を含む文字列。
- 選択を切り替えた後に残る状態: 入力中の下書き、開いたポップアップ、前の項目の読み込み結果。
- キーボード: Esc や確定の後のフォーカスの戻り先、ポップアップの中のキーが一覧にも届く、IME の変換中の Enter。
- 更新の後の表示: 無効化していないクエリキー、同期の後に消えた行への選択。
- 端の条件: 0 件、大量の件数、長いタイトル、失敗や遅い応答、狭いウィンドウ。

## 3. 画面で再現する

worktree ごとに空いているポートで、自分の dev サーバーをバックグラウンドで起動する。ポート 1420 の
既存サーバーは別のコードかもしれないので使わない。

```bash
pnpm dev --host 127.0.0.1 --port <空きポート>
```

再現は `review/bug-hunt/<短い名前>.mjs` の Playwright スクリプトで行う。`scripts/shot.mjs` に、画面を開く
`withApp`、赤枠と説明を付ける `mark`、撮影する `shoot` がある。画面の開き方と要素の指定は
`tests/e2e/` の spec を手本にする。

```js
import { mark, shoot, withApp } from "../../.claude/skills/bug-hunt/scripts/shot.mjs";

await withApp("http://127.0.0.1:<空きポート>/?scenario=rich-text", async (page, errors) => {
  await page.getByRole("complementary").first().getByRole("button", { name: /^Inbox/ }).click();
  const row = page.getByRole("listbox", { name: "Inbox items" }).getByRole("option").first();
  await row.click();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await mark(row, "Esc の後、この行にフォーカスが戻らない");
  await shoot(page, "review/bug-hunt/focus-after-esc.png");
  console.log(errors);
});
```

- `?scenario=` は `default`、`empty`、`large-data`、`rich-text`、`api-errors`、`slow-network`。
- 必要なデータがデモにないときは、この worktree の `src/lib/demo/` などを一時的に書き換えてよい。
  コミットせず、足したデータを Issue の再現条件に書く。
- キーボードの不具合は、再現する操作をキーだけで行う。クリックを混ぜるとフォーカスの位置が変わる。
- フォーカスが `body` に落ちると `:focus` に一致する要素がない。戻るべき要素を `mark` で囲む。
- 撮った画像は Read で開き、赤枠の中を見れば現象が分かることを確かめる。分からなければ撮り直す。
  スクリプトの成功は再現の証拠にならない。
- 操作の前後で差が出る不具合は、前と後の 2 枚を撮る。画像は 1 件につき 1〜3 枚にする。

次の候補は起票せず、理由を付けて報告に残す。

- 画面で再現できなかったもの。
- デスクトップ版の Rust や Azure DevOps の実環境でしか起きないもの。ブラウザのデモは Rust を通らない。
- デモのデータや `demoInvoke` だけの誤りで、デスクトップ版では起きないもの。画面の不具合に見えても、
  原因がデモの側にないかをコードで確かめる。

## 4. 起票する

起票の直前に `gh issue list --state all --search "<語句>" --json number,title,state,stateReason` で重複を確かめる。
開いている Issue と同じなら
起票しない。閉じた Issue と同じ現象が再発していれば、番号を本文に書いて起票する。`not planned` で
閉じたものは起票しない。

リポジトリは公開で、添付した画像も公開される。撮るのはブラウザのデモの画面だけにする。デスクトップ版、
実データ、認証情報、手元のパスを画像や本文に入れない。

画像は `gh issue create --attach` で添付する。本文の `![説明](./画像名.png)` は、アップロード先の
URL に置き換わる。パスは本文ファイルのあるディレクトリから解決されるので、本文も `review/bug-hunt/` に置く。

```bash
gh issue create --title "<現象を 1 文で>" \
  --label bug --label "priority: medium" \
  --body-file review/bug-hunt/<短い名前>.md \
  --attach "review/bug-hunt/<短い名前>.png#<画像の説明>"
```

添付の一部が失敗すると、Issue は作られたうえで終了コードが 0 以外になり、URL が出力される。作り直すと
重複するので、`gh issue comment <番号> --attach` で足りない画像を追加する。

タイトルは、画面名と起きる現象を日本語で書く (例: `Inbox の関連リンクで丸括弧を含む URL が途中で切れる`)。
優先度は、データが失われる・誤った相手や対象に送られる → `high`、機能が使えない・誤った内容を表示する
→ `medium`、回避が簡単で影響が小さい → `low`。

本文の型 (日本語。`japanese` スキルがあれば書く前に読む):

```markdown
<画面>で<操作>をすると、<現象>。

![赤枠の中で起きていること](./<短い名前>.png)

### 再現手順
1. `?scenario=…` で起動し、<画面>を開く。
2. …

### 実際の結果と期待値
- 実際: …
- 期待値: … (根拠)

### 原因と修正案
…

[該当コード](https://github.com/ntaksh42/DevDeck/blob/<調べたコミットの SHA>/<パス>#L<行>)

### 確認した範囲
main の <短い SHA>、ブラウザのデモで再現。デスクトップ版と Azure DevOps の実環境では未確認。
```

原因を確かめきれていないときは「推定」と書く。

## 5. 片付けと報告

dev サーバーを止め、`main` のチェックアウトに移ってから、手順 1 で作った worktree を
`git worktree remove --force <そのパス>` で消す。中にいるままでは Windows で削除できない。
`--force` を使うのは、ここで作った worktree だけにする。

報告には、起票した Issue の URL と 1 行の現象、起票しなかった候補と理由を書く。
