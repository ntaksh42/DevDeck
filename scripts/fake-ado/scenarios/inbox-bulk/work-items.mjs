// Work items of the inbox-bulk scenario. `talk` is written as in
// pull-requests.mjs. `to` is the assignee; `assign: [stage, who]` hands the
// item to you, `close: [stage, state]` finishes it, `unassign` takes it away.
// `about` is the description, a paragraph each; `#5002` in a text is a link.

export const ITEMS = [
  { id: 5001, project: "platform", type: "Bug", title: "ゲートウェイがときどき 504 を返す", to: "me", priority: 1, relates: [5002],
    about: ["本番のゲートウェイが 1 日に数回、10 秒ほど 504 を返す。", "発生は 9 時台と 13 時台に多い。決済と注文検索の両方で起きている。", "接続プールの上限は 50。下流の平均応答は 120 ミリ秒。", "再起動すると数時間は起きない。", "顧客 2 社から問い合わせが来ている。"],
    talk: [[0, "me", "再現手順をまとめました"], [1, "tanaka", "再現しました。原因は接続プールの枯渇でした"], [2, "grace", "{me} It happened again at 13:40 in production. Can you share the dashboard link?"], [3, "tanaka", "{me} 障害対応の部屋を作りました。すぐ入れますか"]] },
  { id: 5002, project: "platform", type: "User Story", title: "レート制限を顧客ごとに変えられるようにする", to: "tanaka", priority: 2,
    about: ["顧客ごとに 1 分あたりの上限を変えられるようにする。", "上限は管理画面から設定し、1 分以内に反映する。", "設定が無い顧客には全体の初期値を使う。"],
    talk: [[0, "me", "README に追記する方針で良いですか"], [1, "suzuki", "README で良いと思います"], [1, "tanaka", "上限の初期値は 1 分 600 回にしました"]] },
  { id: 5003, project: "platform", type: "Task", title: "監視にヘルスチェックを登録する", to: "me", priority: 2, parent: 5002, close: [2, "Closed"],
    talk: [[1, "sato", "{me} 登録先は本番だけで良いですか。#5001 の原因が分かるまで検証環境も要りますか"]] },
  { id: 5004, project: "data", type: "Bug", title: "2 月の締め日が 3 月 3 日になる", to: "watanabe", priority: 1,
    about: ["締め日を月末にしている契約で、2 月分の締め日が 3 月 3 日と表示される。", "31 日に固定して日付を作っているため、短い月は翌月へずれる。", "請求書の発行日も同じ計算を使っている。", "3 月 1 日の発行までに直す必要がある。", "対象は月末締めの契約だけ。"],
    talk: [[0, "watanabe", "影響する契約は 42 件です"], [1, "watanabe", "{me} 昨年も同じ問題がありましたか。#5010 と #5005 の集計にも影響しそうです"]] },
  { id: 5005, project: "data", type: "Task", title: "インボイス制度の対応漏れを確認する", to: "me", priority: 2,
    talk: [[0, "me", "帳票 8 種類のうち 5 種類を確認しました"], [1, "sato", "残り 3 種類の見本を共有フォルダに置きました"], [2, "sato", "{me} 今週中に終わりそうですか"]] },
  { id: 5006, project: "mobile", type: "Bug", title: "Android 15 で戻る操作をするとアプリが終了する", to: "chen", priority: 1,
    talk: [[1, "chen", "{me} 端末をお持ちなら確認をお願いします。手順は次のとおりです。<ol><li>注文の詳細を開く</li><li>画面の端から戻る操作をする</li><li>アプリが終了する</li></ol>"]] },
  { id: 5007, project: "mobile", type: "User Story", title: "Let users sign in with a passkey", to: "priya", priority: 2,
    talk: [[0, "me", "I can help with the server side."], [1, "priya", "Great! Could you expose the challenge endpoint by next sprint?"], [2, "priya", "The design is final now: <a href=\"https://example.com/design/passkey\">passkey screens</a>"]] },
  { id: 5008, project: "platform", type: "Task", title: "リリース手順書を更新する", to: "grace", priority: 3,
    talk: [[0, "grace", "チェックリストの初版です"], [1, "grace", "{me} リリース前に項目を確認してください"], [3, "grace", "{me} {tanaka} 切り戻しの手順も足しました。明日のリリースで使います"]] },
  { id: 5009, project: "platform", type: "Bug", title: "検索で「㈱」を含む社名が見つからない", to: "suzuki", priority: 2,
    talk: [[2, "suzuki", "{me} 正規化は NFKC で良いでしょうか。「①」が「1」になる副作用があります"]] },
  { id: 5010, project: "data", type: "Task", title: "売上集計のクエリを見直す", to: "me", priority: 3, unassign: 3,
    talk: [[0, "me", "実行計画を取りました。全件走査が 2 か所あります"], [2, "watanabe", "索引を追加したら 40 秒から 3 秒になりました"]] },
  { id: 5011, project: "platform", type: "User Story", title: "監査ログを 1 年間保存する", to: "ito", priority: 2,
    talk: [[2, "ito", "{me} 保存先の費用を試算しました。月 3 万円ほどです。承認をもらう相手はどなたですか"]] },
  { id: 5012, project: "mobile", type: "Task", title: "ストア掲載用の画像を差し替える", to: "ito", priority: 3,
    talk: [[2, "ito", "{me} 6.9 インチ用の画像がまだありません。どこかにありますか？"], [3, "ito", "見つけました。解決済みです"]] },
  // A long conversation: the preview folds everything between the newest ones.
  { id: 5013, project: "platform", type: "Bug", title: "注文が二重に登録されることがある", to: "me", priority: 1,
    talk: [
      ...Array.from({ length: 24 }, (_, i) => [0, ["tanaka", "suzuki", "me", "grace"][i % 4], [
        `調査メモ ${i + 1}: 二重登録は ${i + 3} 件目を確認しました`, `ログを見ると ${i + 1} 回目の送信で応答が切れています`,
        "再送の条件を確認しています", "The idempotency key is missing on retries.",
      ][i % 4]]),
      [1, "tanaka", "再送時に同じキーを使うようにすれば防げそうです"], [2, "grace", "{me} Can you review the plan before we start?"], [3, "suzuki", "{me} 顧客への説明文も確認してください"],
    ] },
  // You have never been on this one: replies here must not reach the Inbox.
  { id: 5014, project: "platform", type: "Task", title: "社内勉強会の資料を作る (自分とは無関係)", to: "suzuki", priority: 4,
    talk: [[0, "suzuki", "目次の案です"], [1, "tanaka", "良いと思います"], [2, "suzuki", "{tanaka} 会場を予約しました"]] },
  // Assigned to you while the app is running.
  { id: 5021, project: "platform", type: "Bug", title: "パスワード再設定のメールが届かない", to: "tanaka", priority: 1, assign: [1, "tanaka"] },
  { id: 5022, project: "data", type: "Task", title: "4 月分の集計を手動で再実行する", to: "watanabe", priority: 2, assign: [1, "watanabe"], talk: [[2, "watanabe", "{me} 手順はこちらです。分からない所があれば聞いてください"]] },
  { id: 5023, project: "mobile", type: "Bug", title: "iPad で横向きにすると表が切れる", to: "chen", priority: 2, assign: [1, "chen"] },
  { id: 5024, project: "platform", type: "User Story", title: "CSV を 10 万行まで取り込めるようにする", to: "suzuki", priority: 2, assign: [1, "sato"], unassign: 2 },
  { id: 5025, project: "platform", type: "Task", title: "証明書を更新する (期限 1 月 15 日)", to: "grace", priority: 1, assign: [2, "grace"] },
  { id: 5026, project: "data", type: "Bug", title: "返金の明細が翌月に載る", to: "sato", priority: 2, assign: [2, "sato"], talk: [[3, "sato", "{me} 顧客から 2 件目の問い合わせが来ました"]] },
  { id: 5027, project: "platform", type: "Task", title: "自分で担当にした項目 (Inbox には出ない)", to: "tanaka", priority: 3, assign: [2, "me"] },
  { id: 5028, project: "platform", type: "Bug", title: "[障害] 注文 API の応答が 10 秒を超える", to: "tanaka", priority: 1, from: 3, assign: [3, "tanaka"], talk: [[3, "tanaka", "{me} 影響範囲の確認をお願いします"]] },
  { id: 5029, project: "platform", type: "Bug", title: "[障害] 管理画面にログインできない", to: "suzuki", priority: 1, from: 3, assign: [3, "suzuki"] },
];

/** Stage 3: short messages that arrive together, one new thread each: [PR, who, text]. */
export const BURST = [
  [1201, "grace", "{me} Can we ship this today? It would help with the current incident."],
  [1201, "ito", "{team} 障害対応で急いでいます。手の空いている方、確認をお願いします"],
  [1202, "tanaka", "{me} 障害の原因がここかもしれません。401 が急に増えています"],
  [1203, "tanaka", "{me} キャッシュを一時的に切れますか"],
  [1204, "priya", "{me} Column widths reset after today's deploy. Related?"],
  [1205, "suzuki", "{me} 承認だけお願いします 🙏"],
  [1207, "sato", "{me} 経理から催促が来ています"],
  [1208, "watanabe", "{me} 顧客 3 社から Shift_JIS の要望がありました"],
  [1209, "grace", "{team} LGTM, one more approval needed"],
  [1211, "ito", "{me} Retry-After が 0 になる場合があります。`resetSeconds` を切り上げてください"],
  [1212, "tanaka", "{me} main に取り込みました。確認だけお願いします"],
  [1213, "priya", "{team} The chart colors changed. Was that on purpose?"],
  [1215, "chen", "{me} 影の色も合わせて変えますか"],
  [1216, "watanabe", "{me} 並列数は設定で変えられますか"],
  [1301, "grace", "The load balancer needs `/healthz` to answer in under 1 second."],
  [1301, "ito", "{me} 503 を返す条件も決めておきたいです"],
  [1302, "chen", "行の高さが変わる場合はどうなりますか"],
  [1304, "priya", "Startup time went from 2.1 s to 1.3 s on a Pixel 6. 🎉"],
  [1305, "grace", "{me} Security asked whether old logs will be deleted too."],
  [1306, "suzuki", "{me} タブの順番は、よく使うものを先にしませんか"],
];
