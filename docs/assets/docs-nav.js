// docs/ の文書一覧。文書を追加・改名・削除したら、ここも同じ変更で直す。
window.DOCS_NAV = [
  {
    group: "現状の仕様",
    docs: [
      ["spec-overview.html", "全体仕様"],
      ["spec-home-bot.html", "Home"],
      ["spec-inbox.html", "Inbox"],
    ],
  },
  {
    group: "個別の仕様と提案",
    docs: [
      ["spec-daily-flow.html", "日常フロー改善"],
      ["spec-pr-review.html", "アプリ内 PR レビュー (試作)"],
      ["spec-keyboard-ux.html", "キーボード UX"],
      ["spec-cross-cutting-efficiency.html", "横断的な効率化"],
      ["spec-reliability-foundation.html", "信頼性の基盤"],
      ["spec-ideas-market-research.html", "市場調査とアイデア"],
      ["product-improvement-ideas.html", "製品改善のアイデア"],
    ],
  },
  {
    group: "設計解説 (初心者向け)",
    docs: [
      ["design/index.html", "設計解説の入口"],
      ["design/01-tech-stack.html", "01 技術スタック"],
      ["design/02-architecture.html", "02 アーキテクチャ"],
      ["design/03-data-flow.html", "03 データの流れ"],
      ["design/04-data-and-sync.html", "04 データと同期"],
      ["design/05-provider-abstraction-and-github-mode.html", "05 プロバイダー抽象化と GitHub"],
    ],
  },
  {
    group: "開発と検証",
    docs: [
      ["auto-update.html", "自動アップデート"],
      ["demo-harness.html", "デモハーネス"],
      ["desktop-e2e.html", "デスクトップ E2E"],
      ["e2e-agent-ui-checks.html", "エージェントの UI 確認"],
      ["investigations/grid-scroll-2026-11-03.html", "調査: Grid の高速スクロール"],
    ],
  },
  {
    group: "過去の設計書",
    docs: [
      ["superpowers/specs/2026-06-13-pipelines-monitoring-design.html", "2026-06-13 Pipelines 監視"],
      ["superpowers/specs/2026-06-13-pr-notifications-design.html", "2026-06-13 PR 通知"],
      ["superpowers/specs/2026-06-14-code-search-design.html", "2026-06-14 コード検索"],
      ["superpowers/specs/2026-06-14-pr-lifecycle-design.html", "2026-06-14 PR ライフサイクル"],
      ["superpowers/specs/2026-06-14-repos-commit-diff-design.html", "2026-06-14 コミット差分"],
      ["superpowers/specs/2026-08-29-shared-azure-cache-design.html", "2026-08-29 共有キャッシュ"],
      ["superpowers/specs/2026-10-13-inbox-in-place-context-design.html", "2026-10-13 Inbox の文脈表示"],
    ],
  },
  {
    group: "過去の実装計画",
    docs: [
      ["superpowers/plans/2026-06-13-pipelines-monitoring.html", "2026-06-13 Pipelines 監視"],
      ["superpowers/plans/2026-06-13-pr-notifications.html", "2026-06-13 PR 通知"],
      ["superpowers/plans/2026-06-13-pr-review.html", "2026-06-13 PR レビュー"],
      ["superpowers/plans/2026-06-13-pr-review-phase2.html", "2026-06-13 PR レビュー 第 2 弾"],
    ],
  },
];
