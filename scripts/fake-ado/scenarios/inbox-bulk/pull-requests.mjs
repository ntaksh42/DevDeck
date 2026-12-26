// Pull requests of the inbox-bulk scenario, written as scripts:
//   talk    [stage, who, text] in order; {name} in a text is a mention
//   on      the thread sits on the first added line of `code`
//   status  thread status (default active); resolve: stage that resolves it
//   from    stage the PR appears at (default 0); close: [stage, status]
//   code    the changed part of `file`: + added, - removed, space kept

export const REVIEWS = [
  { id: 1201, repo: "api", by: "tanaka", title: "再試行の間隔を指数バックオフにする", wi: [5001],
    file: "/src/http/retry.ts",
    code: ["export async function retry(send, request) {", "-  await sleep(1000);", "+  await sleep(2 ** attempt * BASE_DELAY_MS);", "+  if (attempt >= MAX_ATTEMPTS) throw lastError;", "   return send(request);", " }"],
    threads: [
      { on: true, talk: [[0, "tanaka", "{me} 上限 5 回で足りるか見てもらえますか。先月の障害では 7 回目で復旧していました"], [2, "tanaka", "{me} 追記です。下流のタイムアウトが 30 秒なので、5 回だと合計 31 秒になります"], [2, "suzuki", "ジッターも入れたほうが良さそうです"]] },
      { talk: [[0, "tanaka", "{me} ログの書式も確認お願いします"], [0, "me", "確認しました。問題ありません"]] },
      { status: "fixed", talk: [[0, "suzuki", "{me} 型の修正をお願いします"], [0, "tanaka", "直しました"]] },
    ] },
  { id: 1202, repo: "api", by: "suzuki", title: "認証ミドルウェアをトークン検証と権限確認に分ける", required: true,
    file: "/src/auth/middleware.ts",
    code: [" export function authenticate(req, res, next) {", "+  const token = verifyToken(req.headers.authorization);", "+  if (!token) return res.status(401).end();", "-  if (!check(req)) return res.status(403).end();", "   next();", " }"],
    threads: [
      { on: true, talk: [[0, "suzuki", "{me} 期限切れと署名不正を、どちらも 401 で返して良いですか？"], [1, "ito", "クライアント側は 401 なら再ログインに回すので、分けなくて大丈夫です"]] },
      { talk: [[0, "me", "権限確認の単体テストはどこにありますか"], [1, "suzuki", "`tests/auth/permission.test.ts` に追加しました。#5003 の監視でも 401 は数えません。確認お願いします"]] },
    ] },
  { id: 1203, repo: "api", by: "grace", title: "Cache tenant settings for 60 seconds",
    file: "/src/tenant/settings.ts",
    code: [" export async function getSettings(tenantId) {", "+  const cached = cache.get(tenantId);", "+  if (cached && cached.expiresAt > Date.now()) return cached.value;", "   const value = await load(tenantId);", "+  cache.set(tenantId, { value, expiresAt: Date.now() + 60_000 });", "   return value;", " }"],
    threads: [
      { on: true, talk: [[0, "grace", "{team} Could someone confirm that a 60 second delay is acceptable when an admin changes a setting?"], [1, "grace", "{me} You wrote the original loader. Is there anything that relies on reading settings right after a write?"]] },
      { talk: [[0, "me", "Do we need to bound the cache size?"], [0, "grace", "Good point. We have about 300 tenants, so I left it unbounded."]] },
    ] },
  { id: 1204, repo: "web", by: "ito", title: "一覧の列幅を利用者ごとに保存する",
    file: "/src/grid/columns.tsx",
    code: [" export function useColumnWidths(key: string) {", "-  const [widths, setWidths] = useState(DEFAULTS);", "+  const [widths, setWidths] = useState(() => readWidths(key) ?? DEFAULTS);", "+  useEffect(() => localStorage.setItem(key, JSON.stringify(widths)), [key, widths]);", "   return [widths, setWidths] as const;", " }"],
    threads: [
      { on: true, talk: [[0, "ito", "{me} 列を増やしたとき、保存済みの幅が足りない場合の扱いはこれで良いでしょうか"]], resolve: 2 },
      { talk: [[0, "me", "ドラッグ中に毎回書き込みませんか"], [1, "ito", "マウスを離したときだけ書き込むように直しました"], [1, "priya", "手元でも確認しました。速くなっています"]] },
    ] },
  { id: 1205, repo: "web", by: "priya", title: "Add keyboard navigation to the date picker", required: true,
    file: "/src/date-picker/keys.ts",
    code: [" export function handleKey(event: KeyboardEvent, date: Date) {", "   switch (event.key) {", "+    case \"PageUp\":", "+      return addMonths(date, event.shiftKey ? -12 : -1);", "     default:", "       return date;", "   }", " }"],
    threads: [
      { on: true, talk: [[0, "priya", "{me} {suzuki} Shift+PageUp jumps a year, following the ARIA pattern. Does that match the rest of the app?"]] },
      { talk: [[0, "priya", "{team} Screen reader output needs a second pair of ears, any volunteer?"], [2, "watanabe", "NVDA で確認しました。月の読み上げが 2 回になります"]] },
    ] },
  { id: 1206, repo: "mobile", by: "chen", title: "オフライン時に下書きを端末へ保存する",
    file: "/lib/drafts/store.dart",
    code: [" class DraftStore {", "+  Future<void> save(Draft draft) async {", "+    await box.put(draft.id, draft.toJson());", "+  }", "   Draft? find(String id) => box.get(id);", " }"],
    threads: [
      { on: true, talk: [[0, "chen", "{me} 下書きに個人情報が入り得ます。端末側で暗号化が必要か、判断をお願いします"]] },
      { talk: [[0, "me", "同期が衝突したときはどちらを残しますか"], [1, "chen", "更新時刻の新しいほうを残します。失われる側は履歴に残す予定です"], [2, "chen", "{me} 履歴は別の PR に分けました。先にこちらだけ見てもらえますか"]] },
    ], close: [3, "completed"] },
  { id: 1207, repo: "billing", by: "watanabe", title: "請求の締め日計算で月末を正しく扱う", required: true, wi: [5004],
    file: "/billing/closing.py",
    code: [" def closing_date(month: date, day: int) -> date:", "-    return month.replace(day=day)", "+    last = calendar.monthrange(month.year, month.month)[1]", "+    return month.replace(day=min(day, last))", " ", " def is_closed(today: date, closing: date) -> bool:", "     return today > closing"],
    threads: [
      { on: true, talk: [[0, "watanabe", "{me} 31 日締めの契約が 2 月に 28 日締めになる想定です。経理の理解と合っていますか"], [1, "sato", "経理に確認しました。その理解で合っています"]] },
      { talk: [[0, "watanabe", "{me} うるう年のテストは 2024 年と 2028 年で足りますか"]], delete: 2 },
    ] },
  { id: 1208, repo: "billing", by: "sato", title: "明細 CSV の文字コードを選べるようにする",
    file: "/billing/export/csv.py",
    code: [" def export(rows, stream):", "-    writer = csv.writer(stream)", "+    writer = csv.writer(codecs.getwriter(encoding)(stream, errors=\"replace\"))", "     for row in rows:", "         writer.writerow(row)"],
    threads: [
      { on: true, talk: [[0, "sato", "{me} Shift_JIS に無い文字は「?」に置き換わります。エラーにしたほうが良いですか"], [0, "tanaka", "気づかず納品するほうが怖いので、私はエラーに 1 票です"]] },
      { talk: [[0, "sato", "{team} 既定値は UTF-8 (BOM 付き) にしました。困る顧客がいれば教えてください"]] },
    ] },
  { id: 1209, repo: "web", by: "suzuki", title: "検索結果が 0 件のときの案内を追加する", vote: 5,
    file: "/src/search/Empty.tsx",
    code: [" export function Empty({ query }: Props) {", "-  return <p>No results</p>;", "+  return <p>「{query}」に一致する項目はありません。条件を減らしてみてください。</p>;", " }"],
    threads: [
      { on: true, talk: [[0, "me", "絞り込みを外すボタンも欲しいです"], [1, "suzuki", "追加しました。スクリーンショットです: https://example.com/screens/empty-state.png"]] },
    ] },
  { id: 1210, repo: "mobile", by: "priya", title: "Upgrade push notification SDK to v12", draft: true,
    file: "/lib/push/register.dart",
    code: [" Future<void> register() async {", "-  final token = await messaging.getToken();", "+  final token = await messaging.getToken(vapidKey: config.vapidKey);", "   await api.registerDevice(token);", " }"],
    threads: [
      { talk: [[0, "priya", "{me} Still a draft, but could you check the migration notes before I go further?\n\n1. The old tokens stay valid for 30 days\n2. Users on 4.x must reopen the app once\n3. The server keeps both formats until March"]] },
    ] },
  { id: 1211, repo: "api", by: "tanaka", title: "レート制限の応答に Retry-After を付ける", from: 1, wi: [5002],
    file: "/src/limits/respond.ts",
    code: [" export function tooMany(res, limit) {", "+  res.setHeader(\"Retry-After\", String(limit.resetSeconds));", "   return res.status(429).json({ message: \"rate limited\" });", " }"],
    threads: [
      { on: true, talk: [[1, "tanaka", "{me} 秒数と日時のどちらでも返せますが、秒数で統一しました。問題ありませんか"]] },
      { talk: [[1, "suzuki", "ここは別の PR にしませんか"], [1, "tanaka", "そうします"]] },
    ] },
  { id: 1212, repo: "billing", by: "watanabe", title: "【至急】消費税の端数処理が帳票と合わない問題を直す", from: 1, required: true,
    file: "/billing/tax.py",
    code: [" def tax(amount: Decimal, rate: Decimal) -> Decimal:", "-    return round(amount * rate)", "+    return (amount * rate).quantize(Decimal(1), rounding=ROUND_DOWN)", " ", " def total(amount: Decimal, rate: Decimal) -> Decimal:", "     return amount + tax(amount, rate)"],
    threads: [
      { on: true, talk: [[1, "watanabe", "{me} 本日 17 時の請求確定までに入れたいです。`round` は銀行丸めなので 0.5 円が偶数側に寄っていました"], [2, "watanabe", "{me} あと 1 時間です。難しければ佐藤さんに回します"], [2, "sato", "私も見ます。切り捨ては契約書の記載どおりです"]] },
    ] },
  { id: 1213, repo: "web", by: "chen", title: "Replace the chart library and lazy-load the dashboard so that the first page view on slow networks no longer downloads 1.8 MB of JavaScript that most users never need", from: 1,
    file: "/src/dashboard/load.ts",
    code: ["-import { Chart } from \"big-charts\";", "+const Chart = lazy(() => import(\"./Chart\"));", " ", " export function Dashboard() {", "   return <Chart data={useMetrics()} />;", " }"],
    threads: [
      { on: true, talk: [[1, "chen", "{team} Bundle drops from 1.8 MB to 420 KB. Numbers: https://example.com/perf/report?build=8812&compare=8790#bundle"], [3, "grace", "{me} Could you try it on the slow test device? It is on your desk."]] },
    ] },
  { id: 1214, repo: "api", by: "grace", title: "Remove the legacy v1 endpoints", from: 1, close: [2, "abandoned"],
    file: "/src/routes.ts",
    code: [" export function mount(app) {", "-  app.use(\"/v1\", v1);", "+  app.use(\"/v1\", gone);", "   app.use(\"/v2\", v2);", " }"],
    threads: [
      { on: true, talk: [[1, "grace", "{me} Two customers still call /v1/orders. Shall we wait until they migrate?"]] },
    ] },
  { id: 1215, repo: "mobile", by: "ito", title: "ダークモードの配色を見直す 🌙", from: 2,
    file: "/lib/theme/dark.dart",
    code: [" const dark = Palette(", "-  surface: Color(0xFF000000),", "+  surface: Color(0xFF16181D),", "   text: Color(0xFFE8EAED),", " );"],
    threads: [
      { on: true, talk: [[2, "ito", "{me} 真っ黒だと有機 EL で残像が出ると報告がありました 😢 この色でどうでしょう？"]] },
      { talk: [[2, "ito", "{team} 比較画像を貼ります\n\n![before](https://example.com/screens/dark-before.png)\n![after](https://example.com/screens/dark-after.png)"]] },
    ] },
  { id: 1216, repo: "billing", by: "sato", title: "夜間バッチを 4 並列で実行する", from: 2, required: true,
    file: "/billing/batch/run.py",
    code: [" def run(tenants):", "-    for tenant in tenants:", "-        close_month(tenant)", "+    with ThreadPoolExecutor(max_workers=4) as pool:", "+        list(pool.map(close_month, tenants))"],
    threads: [
      { on: true, talk: [[2, "sato", "{me} 同じ顧客が二重に処理されないことを確認したいです。見る観点は次の 3 つです。\n\n- `close_month` の中で行ロックを取っているか\n- 途中で落ちたとき、再実行しても結果が変わらないか\n- DB の接続数 (上限 20) を超えないか\n\n```python\nwith db.lock(tenant.id):\n    close_month(tenant)\n```"]] },
    ] },
];

export const MINE = [
  { id: 1301, repo: "api", title: "ヘルスチェックのエンドポイントを追加する", wi: [5003],
    file: "/src/health.ts",
    code: [" export function mountHealth(app) {", "+  app.get(\"/healthz\", (_req, res) => res.json({ ok: true }));", " }"],
    threads: [
      { on: true, talk: [[0, "suzuki", "名前は health より healthz に揃えませんか"], [0, "me", "揃えました"], [1, "suzuki", "ありがとうございます。良さそうです"]] },
      { talk: [[1, "tanaka", "このエンドポイントは認証なしで良いですか"], [1, "suzuki", "社内向けなので良いと思います"], [1, "tanaka", "了解です"]] },
    ] },
  { id: 1302, repo: "web", title: "通知の一覧を仮想スクロールにする",
    file: "/src/notifications/List.tsx",
    code: [" export function List({ items }: Props) {", "-  return items.map((item) => <Row key={item.id} item={item} />);", "+  const rows = useVirtualizer({ count: items.length, estimateSize: () => 28 });", "+  return rows.getVirtualItems().map((row) => <Row key={row.key} item={items[row.index]} />);", " }"],
    threads: [
      { on: true, talk: [[1, "priya", "`row.key` is the index by default, so rows will remount after a sort. Can you pass `getItemKey`?"], [2, "priya", "{me} Ping, this one blocks my approval."]] },
      { talk: [[1, "ito", "検索 (Ctrl+F) で画面外の行が見つからなくなりませんか"]] },
      { talk: [[2, "grace", "Nice improvement! Scrolling 5,000 rows is smooth on my laptop."]] },
    ] },
  { id: 1303, repo: "billing", title: "請求書 PDF に登録番号を載せる", vote: 10, close: [2, "completed"],
    file: "/billing/pdf/header.py",
    code: [" def header(company):", "     lines = [company.name, company.address]", "+    lines.append(f\"登録番号: {company.registration_number}\")", "     return lines"],
    threads: [
      { on: true, talk: [[1, "watanabe", "番号が未登録の会社では None と印字されます"]] },
      { talk: [[1, "sato", "桁区切りは不要です。このままで大丈夫です"]] },
    ] },
  { id: 1304, repo: "mobile", title: "起動時の読み込みを 2 回から 1 回に減らす",
    file: "/lib/main.dart",
    code: [" Future<void> main() async {", "-  await loadProfile();", "-  await loadSettings();", "+  await Future.wait([loadProfile(), loadSettings()]);", "   runApp(const App());", " }"],
    threads: [
      { on: true, talk: [[0, "me", "設定がプロフィールに依存していないことは確認済みです"], [1, "chen", "片方が失敗すると、もう片方の結果も捨てられます。意図どおりですか？"], [2, "chen", "{me} 機内モードで起動すると白い画面のままになりました"]] },
    ] },
  { id: 1305, repo: "api", title: "ログに利用者の ID を出さない", changesRequested: true,
    file: "/src/log.ts",
    code: [" export function log(event, context) {", "-  console.log(event, context);", "+  const { userId: _userId, ...safe } = context;", "+  console.log(event, safe);", " }"],
    threads: [
      { on: true, talk: [[1, "tanaka", "入れ子の `context.request.userId` が残っています"], [2, "tanaka", "`email` も対象に含めてください"], [2, "suzuki", "既存のマスク処理 `redact()` が使えそうです"], [3, "tanaka", "{me} 監査が金曜なので、それまでに直せますか"]] },
    ] },
  { id: 1306, repo: "web", title: "設定画面をタブに分ける", from: 1,
    file: "/src/settings/Tabs.tsx",
    code: ["+export const TABS = [\"General\", \"Notifications\", \"Security\"] as const;", " ", " export function Settings() {", "   return <Layout />;", " }"],
    threads: [
      { talk: [[2, "ito", "未保存のままタブを切り替えると、入力が消えます"]] },
      { on: true, status: "closed", talk: [[1, "priya", "nit: typo in a comment"]] },
    ] },
];

/** Review requests that have no comments yet: [id, stage, repo, author, title, required]. */
export const REQUESTS = [
  [1401, 0, "api", "ito", "依存パッケージを更新する", false],
  [1402, 0, "web", "grace", "Fix flaky login test", false],
  [1403, 1, "api", "chen", "注文 API の応答に通貨を追加する", true],
  [1404, 1, "web", "ito", "表の行を Shift で範囲選択できるようにする", false],
  [1405, 1, "web", "suzuki", "ボタンの文言を「保存」に統一する", false],
  [1406, 1, "mobile", "priya", "Fix crash when the camera permission is denied", true],
  [1407, 1, "billing", "sato", "請求先の住所に建物名を追加する", false],
  [1408, 1, "billing", "watanabe", "古い帳票テンプレートを削除する", false, "team"],
  [1409, 1, "api", "grace", "Bump Node.js to 22", false, "team"],
  [1410, 1, "mobile", "chen", "画像の読み込みに失敗したら再試行する", false],
  [1411, 2, "api", "suzuki", "webhook の署名を検証する", true],
  [1412, 2, "web", "priya", "Reduce layout shift on the order page", false],
  [1413, 2, "mobile", "ito", "文字サイズの設定に追従する", false, "team"],
  [1414, 2, "billing", "sato", "締め処理の進み具合を画面に出す", true],
  [1415, 3, "api", "tanaka", "[Hotfix] 接続プールの上限を 50 に上げる", true],
  [1416, 3, "api", "tanaka", "[Hotfix] 遅いクエリに索引を追加する", true],
];
