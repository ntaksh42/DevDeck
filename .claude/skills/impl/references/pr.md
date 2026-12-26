# PR を作る

読み手が PR を開いて数秒で「何が、なぜ変わったか」を理解できるようにする。
そのため、最初に見えるものを 3 行と図 1 枚に絞り、検証の記録は折りたたむ。

## 1. 差分を読む

```bash
git fetch origin
git status --short
gh pr view --json number,state,url,body   # OPEN の PR だけを「既にある」と扱う
git log --oneline origin/main..HEAD
git diff origin/main...HEAD         # コミット済みの変更だけが出る
```

本文と図は、会話の記憶ではなく差分を根拠に書く。UI の文言やキーは実際のコードから写す。
PR に入れるべき未コミットの変更があれば、先にコミットしてから差分を読む。関係の無い変更が混ざっているときや、
`main` にいるときは、そのまま進めずにユーザーへ確認する。

## 2. 種類を 1 つ選ぶ

| 種類 | 3 行に書くこと | 図に描くこと | 例 |
| --- | --- | --- | --- |
| バグ修正 | 症状 / 根本原因 / 直し方 | 上段に原因の流れ、下段に修正後の流れ | `../examples/bug.svg` |
| 仕様・UI の変更 | 何が変わるか / なぜ / 使い方や影響 | 変更前と変更後の UI を左右に並べる | `../examples/ui.svg` |
| 画面に出ない変更 | 何が変わるか / なぜ / 影響 | 変更前と変更後の構成や流れ | `../examples/internal.svg` |

複数にまたがる PR は、読み手への影響が最も大きいものを選ぶ。残りは折りたたみに書く。
見た目に出るバグは、原因の流れの終わりに崩れた UI と直った UI を小さく描く。
根本原因を差分とコードから説明できないときは、推測で描かず、先に原因を調べる。

## 3. SVG を描く

選んだ種類の例を読み、`review/pr/overview.svg` に描く (`review/` は Git の管理対象外)。
例は構図と色の見本なので、箱の数や UI の形は変更に合わせて変える。

- **伝えることは 1 つにする。** 変わった所だけを強調色にし、変わらない所は灰色にする。変更前後で
  同じものを同じ位置に置くと、違いが目に入る。
- **UI は変わった部分の周りだけを描く。** 画面全体を縮小すると文字が読めない。実際の配置と英語の
  ラベルを保ち、説明は日本語で添える。
- **文字は 12px 以上、1 つの箱に 2〜3 行まで。** 幅は 820 にする。PR 本文の表示幅とほぼ同じで、
  縮小されずに読める。SVG の文字は自動で折り返さないので、`tspan` か別の `text` で改行する。
  全角 1 文字の幅は `font-size` と同じ。OS でフォントが変わるため、箱の幅に 1 割の余裕を残す。
- **白い背景の矩形を敷く。** GitHub のダークテーマでも文字が読める。
- **色だけに頼らない。** 「原因」「修正」「変更前」「変更後」の文字を必ず入れる。
- **架空のデータを使う。** リポジトリは公開なので、実在の組織名、人名、PR の内容を描かない。
- 外部の画像、Web フォント、スクリプトは GitHub 上で読み込まれないので使わない。

描いたら、はみ出しや重なりを調べ、画像に変換する。新しい worktree では先に `pnpm install` を実行し、
Chromium が無いと言われたら `pnpm exec playwright install chromium` を実行する。

```bash
node .claude/skills/impl/scripts/check-svg.mjs review/pr/overview.svg
```

出力された PNG を Read で開き、自分の目で確かめる。本文を読まずに図だけで変更の内容が分かるかを
基準にし、分からなければ描き直す。

## 4. 本文を書く

`review/pr/body.md` に次の形で書く。タイトルと本文は日本語にする。

```markdown
<1 行目>
<2 行目>
<3 行目>

![<図の内容を 1 文で>](./overview.svg)

<details>
<summary>検証と未確認の点</summary>

- <実行したコマンドと結果>
- 未確認: <確かめていないこと。無ければこの行を省く>

</details>

Closes #<番号>

🤖 Generated with [Claude Code](https://claude.com/claude-code)
```

- 3 行は、1 行に 1 文、全角 50 字以内を目安にする。見出しや箇条書きの記号は付けない。
  ファイル名や関数名より、利用者や開発者に起きることを書く。
- 検証には、この作業で実際に実行したものだけを書く。失敗や省いた検証も書く。
- `Closes` は対応する Issue があるときだけ書く。
- 末尾の署名は、セッションの指示に別の形があればそれに従う。

例:

```markdown
完了・破棄した PR が、一覧に残り続ける不具合を直します。
原因は、操作した後も一覧用のキャッシュを更新していなかったことです。
操作が成功した時点で、その PR をキャッシュから消します。
```

## 5. PR を作る

```bash
git push -u origin HEAD
gh pr create --base main --title "<タイトル>" --body-file review/pr/body.md --attach review/pr/overview.svg
```

`--attach` は SVG を GitHub にアップロードし、本文の `./overview.svg` をその URL に置き換える。
GitHub は本文に直接書いた `<svg>` と data URI を消すので、この方法を使う。SVG はコミットしない。

`OPEN` の PR が既にあるときは `gh pr edit <番号> --body-file review/pr/body.md --attach review/pr/overview.svg`
で更新する。図を変えないなら、今の本文にある画像の URL を残し、`--attach` を付けない。

`--attach` が無いと言われたら gh が古いので、ユーザーに更新を頼む。アップロードだけが失敗した
場合も PR は作られるので、作り直さずに `gh pr edit` で添付し直す。

## 6. 表示を確かめる

```bash
gh pr view --json url,body --jq '.url, .body'
```

画像の参照が `https://github.com/user-attachments/` で始まる URL になっていれば添付できている。
`./overview.svg` のままなら添付し直す。最後に PR の URL をユーザーに伝える。
