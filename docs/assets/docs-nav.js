// docs/ の文書一覧。文書を追加・改名・削除したら、ここも同じ変更で直す。
window.DOCS_NAV = [
  {
    group: "現状の仕様",
    docs: [
      ["spec-overview.html", "全体仕様"],
      ["spec-inbox.html", "Inbox"],
    ],
  },
  {
    group: "個別の仕様と提案",
    docs: [
      ["spec-daily-flow.html", "日常フロー改善"],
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
    ],
  },
];
