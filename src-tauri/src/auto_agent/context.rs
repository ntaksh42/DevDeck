//! The note text and the material handed to the agent, which has no Azure
//! DevOps access. Mirrors the frontend's `contextDocument.ts` for the parts an
//! automatic run can gather.

use std::sync::LazyLock;

use regex::Regex;

use crate::agent_notes::NoteTarget;
use crate::db::CachedReviewPr;
use crate::pr_review::{PullRequestChanges, PullRequestReview};
use crate::work_items::WorkItemPreview;

const MAX_BYTES: usize = 480_000;
/// Ends a document whose tail was cut; compare with `ends_with`, since the
/// same words may appear inside a diff.
pub(super) const TRUNCATED: &str = "[Context truncated: remaining metadata was omitted.]";

/// Whether an automatic run writes a lightweight SVG summary or a full review /
/// investigation report.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum RunMode {
    Summary,
    DeepDive,
}

/// Default model for automatic lightweight summaries when Claude is used and
/// `claude_model` is unset.
pub(super) const DEFAULT_SUMMARY_MODEL: &str = "sonnet";

pub(super) fn summary_model(
    settings: &crate::db::AppSettings,
    agent: Option<crate::agent_notes::launch::AgentKind>,
    mode: RunMode,
) -> Option<String> {
    if mode != RunMode::Summary {
        return None;
    }
    let resolved = agent.unwrap_or_else(|| {
        crate::agent_notes::launch::AgentKind::from_setting(settings.default_agent.as_deref())
    });
    if resolved != crate::agent_notes::launch::AgentKind::Claude {
        return None;
    }
    let configured = settings
        .claude_model
        .as_deref()
        .map(str::trim)
        .filter(|m| !m.is_empty());
    configured
        .is_none()
        .then(|| DEFAULT_SUMMARY_MODEL.to_string())
}

/// The review criteria and PR layout live in the user's
/// `review-guide.md` (`review_guide`, an absolute path), so they can be tuned without a build.
pub(super) fn note_body(
    target: NoteTarget,
    result_folder: &str,
    review_guide: &str,
    mode: RunMode,
) -> String {
    if mode == RunMode::Summary {
        let (what, folder) = match target {
            NoteTarget::PullRequest => ("この PR の軽量サマリー", "Review result folder"),
            _ => ("この Work Item の軽量サマリー", "Work item result folder"),
        };
        return format!(
            "DevDeck の自動実行です。{what}を薄い HTML + インライン SVG で作り、{folder} (`{result_folder}`) に保存してください。\n\
             - 書式は `{result_folder}\\AGENTS.md` の「軽量サマリー (自動実行)」に従う。\n\
             - 構成は (1) 絵での要約 (インライン SVG 1 枚) と (2) AI が気になったこと (2〜5 点の短い箇条書き) だけにする。深い調査・根拠・コード抜粋・投稿コメント案は書かない。\n\
             - 事実と推測を分け、未確認の点は `unverified` と書く。気になる点がなければ 1 行で明記する。\n\
             - 読み取り専用: コードやブランチは変更しない。\n\
             - PR / WI へのコメントの提案 (`post`) は書かない。\n\
             - 資料は `context_file` と手元のクローンから得る。\n\
             - 資料が足りずに図を作れないときは、質問を返さない。理由を 1 行で返信し、\
             front-matter に `resolved: 資料不足` を追記して Note を `_done/` へ移す。"
        );
    }
    let guide_line = format!(
        "レビューの観点・変更の種類 (機能追加 / バグ修正) に応じた図・章立ては、レビューの基準ファイル (`{review_guide}`) を最初に読んで従う。結果 HTML はガイドの「PR の見せ方」を優先し、全体判定を省いて PR の変更と重要な指摘を別々に図示する。確信が持てない指摘は `unverified` に分ける。"
    );
    let (what, folder, approach): (_, _, Vec<&str>) = match target {
        NoteTarget::PullRequest => (
            "この PR をレビュー",
            "Review result folder",
            vec![guide_line.as_str()],
        ),
        _ => (
            "この Work Item を調査",
            "Work item result folder",
            vec![
                "調査の進め方: バグは再現条件と期待・実際を整理し、関係するコードを手元のクローンで探す。要望は現状と目標を整理する。",
                "結果の冒頭は状態と判定 → 要約 → 図解 → 次の一手。原因特定なら処理の流れと正常・不具合の比較、調査中なら報告と仮説を分け、要望なら現在と変更案の比較を示す。",
                "事実 (コードやコメントで確かめたこと) と推測は分ける。推測は `unverified` にする。",
                "手元にコードが無い、または該当箇所が見つからないときは、「コード未確認」と明記し、原因を断定しない。",
            ],
        ),
    };
    let approach: String = approach.iter().map(|line| format!("- {line}\n")).collect();
    format!(
        "DevDeck の自動実行です。{what}し、結果 HTML を {folder} (`{result_folder}`) に作ってください。\n\
         - 結果 HTML は `{result_folder}\\AGENTS.md` の「DevDeck の結果 HTML の書き方」に従う。\n\
         {approach}\
         - 読み取り専用: コードやブランチは変更しない。\n\
         - PR / WI へのコメントの提案 (`post`) は書かない。\n\
         - 資料は `context_file` と手元のクローンから得る。\n\
         - 資料が足りずに結果 HTML を作れないときは、質問を返さない。理由を 1 行で返信し、\
         front-matter に `resolved: 資料不足` を追記して Note を `_done/` へ移す。"
    )
}

fn fields(rows: &[(&str, Option<String>)]) -> String {
    rows.iter()
        .filter_map(|(name, value)| {
            value
                .as_deref()
                .filter(|v| !v.is_empty())
                .map(|v| format!("- {name}: {v}"))
        })
        .collect::<Vec<_>>()
        .join("\n")
}

fn or_none(text: String) -> String {
    if text.trim().is_empty() {
        "(none)".to_string()
    } else {
        text
    }
}

fn finish(sections: Vec<String>) -> String {
    let text = sections
        .into_iter()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join("\n\n");
    if text.len() <= MAX_BYTES {
        return text;
    }
    let mut end = MAX_BYTES - 100;
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}\n\n{TRUNCATED}", &text[..end])
}

pub(super) fn pull_request(
    pr: &CachedReviewPr,
    review: &PullRequestReview,
    changes: Option<&PullRequestChanges>,
    diffs: &str,
) -> String {
    let threads = review
        .threads
        .iter()
        .filter_map(|thread| {
            let comments: Vec<String> = thread
                .comments
                .iter()
                .filter(|c| !c.is_system)
                .filter_map(|c| {
                    let content = c.content.as_deref().filter(|t| !t.is_empty())?;
                    Some(format!(
                        "  - {}: {content}",
                        c.author.as_deref().unwrap_or("?")
                    ))
                })
                .collect();
            if comments.is_empty() {
                return None;
            }
            let place = match (&thread.file_path, thread.right_line) {
                (Some(path), Some(line)) => format!(" ({path}:{line})"),
                (Some(path), None) => format!(" ({path})"),
                _ => String::new(),
            };
            let status = if thread.is_resolved {
                "resolved"
            } else {
                thread.status.as_deref().unwrap_or("active")
            };
            Some(format!(
                "- Thread {} [{status}]{place}\n{}",
                thread.id,
                comments.join("\n")
            ))
        })
        .collect::<Vec<_>>()
        .join("\n");
    let reviewers = review
        .reviewers
        .iter()
        .map(|r| format!("{} ({})", r.display_name, r.vote_label))
        .collect::<Vec<_>>()
        .join(", ");
    let files = match changes {
        Some(changes) => or_none(
            changes
                .files
                .iter()
                .map(|f| format!("- {} {}", f.change_type, f.path))
                .collect::<Vec<_>>()
                .join("\n"),
        ),
        None => "(unavailable)".to_string(),
    };
    finish(vec![
        format!(
            "# Pull request !{}: {}",
            review.pull_request_id, review.title
        ),
        // Code takes priority over potentially unbounded descriptions/threads.
        diffs.to_string(),
        fields(&[
            ("Repository", Some(pr.repository_name.clone())),
            ("Source", Some(review.source_ref_name.clone())),
            ("Target", Some(review.target_ref_name.clone())),
            ("Author", review.created_by.clone()),
            ("Created", review.creation_date.clone()),
            ("Reviewers", Some(reviewers)),
            ("URL", pr.web_url.clone()),
        ]),
        "## Description".to_string(),
        or_none(review.description.clone().unwrap_or_default()),
        "## Changed files".to_string(),
        files,
        "## Comment threads".to_string(),
        or_none(threads),
    ])
}

pub(super) fn work_item(item: &WorkItemPreview) -> String {
    let mut rows = vec![
        ("Type", item.work_item_type.clone()),
        ("State", item.state.clone()),
        ("Reason", item.reason.clone()),
        ("Assigned to", item.assigned_to.clone()),
        ("Created by", item.created_by.clone()),
        ("Created", item.created_date.clone()),
        ("Changed", item.changed_date.clone()),
        ("Area", item.area_path.clone()),
        ("Iteration", item.iteration_path.clone()),
        ("Priority", item.priority.clone()),
        ("Severity", item.severity.clone()),
        ("Tags", item.tags.clone()),
    ];
    rows.extend(
        item.custom_fields
            .iter()
            .map(|f| (f.reference_name.as_str(), f.value.clone())),
    );
    rows.push(("URL", item.web_url.clone()));
    let pull_requests = item
        .pull_requests
        .iter()
        .map(|pr| {
            format!(
                "- !{} {} [{}] {}",
                pr.pull_request_id,
                pr.title.as_deref().unwrap_or_default(),
                pr.status.as_deref().unwrap_or_default(),
                pr.web_url.as_deref().unwrap_or_default()
            )
        })
        .collect::<Vec<_>>()
        .join("\n");
    let comments = item
        .comments
        .iter()
        .map(|c| {
            let text = c
                .rendered_text
                .as_deref()
                .or(c.text.as_deref())
                .unwrap_or_default();
            format!(
                "- {} ({}):\n\n{}",
                c.created_by.as_deref().unwrap_or("?"),
                c.created_date.as_deref().unwrap_or_default(),
                html_to_text(text)
            )
        })
        .collect::<Vec<_>>()
        .join("\n\n");
    let section = |title: &str, html: &Option<String>| {
        html.as_deref()
            .map(html_to_text)
            .filter(|t| !t.is_empty())
            .map(|t| format!("## {title}\n\n{t}"))
            .unwrap_or_default()
    };
    finish(vec![
        format!("# Work item #{}: {}", item.id, item.title),
        fields(&rows),
        "## Description".to_string(),
        or_none(html_to_text(
            item.description_html.as_deref().unwrap_or_default(),
        )),
        section("Repro steps", &item.repro_steps_html),
        section("System info", &item.system_info_html),
        section("Acceptance criteria", &item.acceptance_criteria_html),
        "## Linked pull requests".to_string(),
        or_none(pull_requests),
        "## Comments (newest first)".to_string(),
        or_none(comments),
    ])
}

/// Plain text of Azure DevOps rich text: block tags become line breaks, other
/// tags are dropped and the common entities decoded.
pub(super) fn html_to_text(html: &str) -> String {
    static BREAK: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"(?i)<br\s*/?>|</(p|div|li|tr|h[1-6])>").unwrap());
    static TAG: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"<[^>]*>").unwrap());
    static BLANK: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\n\s*\n(\s*\n)+").unwrap());
    let text = BREAK.replace_all(html, "\n");
    let text = TAG.replace_all(&text, "");
    let text = text
        .replace("&nbsp;", " ")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&amp;", "&");
    BLANK.replace_all(&text, "\n\n").trim().to_string()
}
