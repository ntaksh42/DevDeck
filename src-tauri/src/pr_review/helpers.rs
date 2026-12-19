use azdo_client::{AdoError, GitChangeEntry, GitFilePosition, GitThread, NewThreadIteration};

use crate::error::{AppError, Result};

use super::types::{
    PostPullRequestCommentInput, PrChangedFile, PrComment, PrLocator, PrThread, PrThreadOrigin,
};

pub(super) const MAX_DIFF_CONTENT_BYTES: usize = 256 * 1024;

/// Azure DevOps serializes `VersionControlChangeType` as comma-joined tokens
/// (e.g. "edit, rename", "undelete"). Substring matching misreads "undelete" as
/// a delete, so the tokens are parsed explicitly.
pub(super) struct ChangeFlags {
    pub(super) is_add: bool,
    pub(super) is_delete: bool,
}

impl ChangeFlags {
    pub(super) fn parse(change_type: &str) -> Self {
        let mut is_add = false;
        let mut is_delete = false;
        for token in change_type.split(',') {
            match token.trim().to_ascii_lowercase().as_str() {
                // A restored file ("undelete") exists on the target side and is
                // absent at the base, so it behaves like an add for diffing.
                "add" | "undelete" => is_add = true,
                "delete" => is_delete = true,
                _ => {}
            }
        }
        ChangeFlags { is_add, is_delete }
    }
}

/// The reply parent is the thread's root comment (parentCommentId == 0), not
/// the first visible one — deleted roots must not reparent replies.
pub(super) fn root_comment_id(thread: &GitThread) -> i64 {
    thread
        .comments
        .as_ref()
        .and_then(|comments| {
            comments
                .iter()
                .find(|comment| comment.parent_comment_id.unwrap_or(0) == 0)
                .or_else(|| comments.first())
        })
        .map(|comment| comment.id)
        .unwrap_or(1)
}

/// Maps an Azure DevOps thread status to a resolved/unresolved boolean. Only the
/// explicit closed-like statuses count as resolved; "active", "pending",
/// "unknown", and absent status are treated as open.
pub(super) fn thread_resolved(status: Option<&str>) -> bool {
    matches!(
        status,
        Some("closed") | Some("fixed") | Some("wontFix") | Some("byDesign")
    )
}

pub(super) fn validate_vote(vote: i32) -> Result<()> {
    if matches!(vote, -10 | -5 | 0 | 5 | 10) {
        Ok(())
    } else {
        Err(AppError::InvalidInput(format!(
            "invalid vote value: {vote}"
        )))
    }
}

pub(super) fn validate_thread_status(status: &str) -> Result<()> {
    if matches!(
        status,
        "active" | "fixed" | "wontFix" | "closed" | "byDesign" | "pending"
    ) {
        Ok(())
    } else {
        Err(AppError::InvalidInput(format!(
            "invalid thread status: {status}"
        )))
    }
}

pub(super) fn validate_merge_strategy(strategy: &str) -> Result<()> {
    if matches!(
        strategy,
        "noFastForward" | "squash" | "rebase" | "rebaseMerge"
    ) {
        Ok(())
    } else {
        Err(AppError::InvalidInput(format!(
            "invalid merge strategy: {strategy}"
        )))
    }
}

pub(super) async fn fetch_side(
    client: &azdo_client::AdoClient,
    pr: &PrLocator,
    path: &str,
    commit_id: &str,
) -> Result<(Option<String>, Option<String>)> {
    match client
        .get_item_content(&pr.project_id, &pr.repository_id, path, commit_id)
        .await
    {
        Ok(item) => {
            if item
                .content_metadata
                .as_ref()
                .and_then(|metadata| metadata.is_binary)
                .unwrap_or(false)
            {
                return Ok((None, Some("binary".to_string())));
            }
            match item.content {
                Some(content) if content.len() > MAX_DIFF_CONTENT_BYTES => {
                    Ok((None, Some("tooLarge".to_string())))
                }
                Some(content) => Ok((Some(content), None)),
                None => Ok((None, Some("binary".to_string()))),
            }
        }
        Err(AdoError::Api { status: 404, .. }) => Ok((None, Some("missing".to_string()))),
        Err(error) => Err(error.into()),
    }
}

/// The versions a new comment's line numbers belong to, when the caller knows them.
pub(super) fn thread_version(input: &PostPullRequestCommentInput) -> Option<NewThreadIteration> {
    Some(NewThreadIteration {
        compare_to: input.compare_to.unwrap_or(0),
        iteration_id: input.iteration_id?,
        change_tracking_id: input.change_tracking_id?,
    })
}

/// A thread's own version; the tracked position falls back to the current one,
/// which is the same when nothing moved it.
fn thread_origin(thread: &GitThread) -> Option<PrThreadOrigin> {
    let version = thread.pull_request_thread_context.as_ref()?;
    let tracked = version.tracking_criteria.as_ref();
    let shown = thread.thread_context.as_ref();
    let moved = |line: Option<&GitFilePosition>, now: Option<&GitFilePosition>| {
        line.or(now).map(|position| position.line)
    };
    Some(PrThreadOrigin {
        iteration_id: version.iteration_context?.second_comparing_iteration,
        file_path: tracked
            .and_then(|t| t.orig_file_path.clone())
            .or_else(|| shown.and_then(|s| s.file_path.clone())),
        right_line: moved(
            tracked.and_then(|t| t.orig_right_file_start.as_ref()),
            shown.and_then(|s| s.right_file_start.as_ref()),
        ),
        left_line: moved(
            tracked.and_then(|t| t.orig_left_file_start.as_ref()),
            shown.and_then(|s| s.left_file_start.as_ref()),
        ),
    })
}

pub(super) fn map_threads(threads: Vec<GitThread>, me: Option<&str>) -> Vec<PrThread> {
    threads
        .into_iter()
        .filter(|thread| !thread.is_deleted)
        .map(|thread| {
            let origin = thread_origin(&thread);
            let context = thread.thread_context;
            PrThread {
                id: thread.id,
                is_resolved: thread_resolved(thread.status.as_deref()),
                status: thread.status,
                file_path: context.as_ref().and_then(|ctx| ctx.file_path.clone()),
                right_line: context
                    .as_ref()
                    .and_then(|ctx| ctx.right_file_start.as_ref())
                    .map(|position| position.line),
                right_line_end: context
                    .as_ref()
                    .and_then(|ctx| ctx.right_file_end.as_ref())
                    .map(|position| position.line),
                right_offset: context
                    .as_ref()
                    .and_then(|ctx| ctx.right_file_start.as_ref())
                    .and_then(|position| position.offset),
                right_offset_end: context
                    .as_ref()
                    .and_then(|ctx| ctx.right_file_end.as_ref())
                    .and_then(|position| position.offset),
                left_line: context
                    .as_ref()
                    .and_then(|ctx| ctx.left_file_start.as_ref())
                    .map(|position| position.line),
                left_line_end: context
                    .as_ref()
                    .and_then(|ctx| ctx.left_file_end.as_ref())
                    .map(|position| position.line),
                left_offset: context
                    .as_ref()
                    .and_then(|ctx| ctx.left_file_start.as_ref())
                    .and_then(|position| position.offset),
                left_offset_end: context
                    .as_ref()
                    .and_then(|ctx| ctx.left_file_end.as_ref())
                    .and_then(|position| position.offset),
                origin,
                comments: thread
                    .comments
                    .unwrap_or_default()
                    .into_iter()
                    .filter(|comment| !comment.is_deleted)
                    .map(|comment| {
                        let author = comment.author;
                        let is_mine =
                            me.is_some() && author.as_ref().and_then(|a| a.id.as_deref()) == me;
                        let likes_count = comment.users_liked.len();
                        let is_liked_by_me = me.is_some_and(|me_id| {
                            comment.users_liked.iter().any(|u| {
                                u.id.as_deref()
                                    .is_some_and(|id| id.eq_ignore_ascii_case(me_id))
                            })
                        });
                        PrComment {
                            id: comment.id,
                            parent_comment_id: comment.parent_comment_id,
                            content: comment.content,
                            author: author.and_then(|author| author.display_name),
                            published_date: comment.published_date.map(|date| date.to_rfc3339()),
                            is_system: comment.comment_type.as_deref() == Some("system"),
                            is_mine,
                            likes_count,
                            is_liked_by_me,
                        }
                    })
                    .collect(),
            }
        })
        // Threads whose comments were all deleted carry no useful content.
        .filter(|thread| !thread.comments.is_empty())
        .collect()
}

/// One changed file from a change entry, or `None` for folders. Iteration
/// changes give a delete's path only as `originalPath` and a rename's old
/// path there too; commit diffs use `sourceServerItem` for the old path.
pub(super) fn changed_file(entry: GitChangeEntry) -> Option<PrChangedFile> {
    let non_empty = |value: Option<String>| value.filter(|text| !text.is_empty());
    let item = entry.item;
    if item
        .as_ref()
        .and_then(|item| item.is_folder)
        .unwrap_or(false)
    {
        return None;
    }
    // A delete has only the original blob.
    let content_id = item
        .as_ref()
        .and_then(|item| item.object_id.clone().or(item.original_object_id.clone()));
    let change_tracking_id = entry.change_tracking_id;
    let item_path = non_empty(item.and_then(|item| item.path));
    let previous = non_empty(entry.source_server_item).or(non_empty(entry.original_path));
    let path = item_path.or_else(|| previous.clone())?;
    let original_path = previous.filter(|old| *old != path);
    Some(PrChangedFile {
        path,
        change_type: entry.change_type.unwrap_or_else(|| "edit".to_string()),
        original_path,
        content_id,
        change_tracking_id,
    })
}
