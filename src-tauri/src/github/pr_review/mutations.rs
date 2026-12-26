use super::*;
use crate::pr_review::thread_resolved;

pub async fn post_comment(
    organization: &Organization,
    secrets: &SecretStore,
    input: PostPullRequestCommentInput,
) -> Result<PrThread> {
    let client = client(organization, secrets)?;
    post_comment_with(&client, &login_for(organization), input).await
}

pub(super) async fn post_comment_with(
    client: &GitHubClient,
    me: &str,
    input: PostPullRequestCommentInput,
) -> Result<PrThread> {
    let (owner, repo) = split_owner_repo(&input.pr.repository_id)?;
    let number = input.pr.pull_request_id;

    if let Some(thread_id) = input.thread_id {
        // Conversation comments have negative IDs, see `issue_comment_thread`.
        if thread_id <= 0 {
            return Err(AppError::InvalidInput(
                "GitHub has no replies to conversation comments".to_string(),
            ));
        }
        let mut thread = review_thread(client, &owner, &repo, number, thread_id, me).await?;
        let reply = client
            .reply_review_comment(&owner, &repo, number, thread_id, &input.content)
            .await?;
        thread.comments.push(map_review_comment(reply, me));
        return Ok(thread);
    }

    if let Some(path) = input.file_path.as_deref() {
        let detail = client.get_pull_request(&owner, &repo, number).await?;
        let mut payload =
            json!({ "body": input.content, "commit_id": detail.head.sha, "path": path });
        if let Some(line) = input.right_line.or(input.left_line) {
            let (side, end) = if input.right_line.is_some() {
                ("RIGHT", input.right_line_end)
            } else {
                ("LEFT", input.left_line_end)
            };
            payload["line"] = json!(end.unwrap_or(line));
            payload["side"] = json!(side);
            if end.is_some_and(|end| end > line) {
                payload["start_line"] = json!(line);
                payload["start_side"] = json!(side);
            }
        } else {
            payload["subject_type"] = json!("file");
        }
        let comment = client
            .create_review_comment(&owner, &repo, number, &payload)
            .await?;
        return Ok(review_comment_thread(comment, me));
    }

    // A new top-level conversation comment.
    let comment = client
        .create_issue_comment(&owner, &repo, number, &input.content)
        .await?;
    Ok(issue_comment_thread(comment, me))
}

pub(super) fn review_comment_thread(comment: ReviewComment, me: &str) -> PrThread {
    let (start, line) = line_range(
        (comment.start_line, comment.line),
        (comment.original_start_line, comment.original_line),
    );
    let (left_line, left_line_end, right_line, right_line_end) =
        if comment.side.as_deref() == Some("LEFT") {
            (start.or(line), line.filter(|_| start.is_some()), None, None)
        } else {
            (None, None, start.or(line), line.filter(|_| start.is_some()))
        };
    PrThread {
        id: comment.id as i64,
        status: Some("active".to_string()),
        is_resolved: false,
        file_path: comment.path.clone(),
        right_line,
        right_line_end,
        right_offset: None,
        right_offset_end: None,
        left_line,
        left_line_end,
        left_offset: None,
        left_offset_end: None,
        origin: None,
        comments: vec![map_review_comment(comment, me)],
    }
}

fn map_review_comment(comment: ReviewComment, me: &str) -> PrComment {
    let author = comment.user.map(|user| user.login);
    PrComment {
        id: comment.id as i64,
        parent_comment_id: comment.in_reply_to_id.map(|id| id as i64),
        content: comment.body,
        is_mine: is_me(author.as_deref(), me),
        author,
        published_date: Some(comment.created_at),
        is_system: false,
        likes_count: 0,
        is_liked_by_me: false,
    }
}

async fn review_thread(
    client: &GitHubClient,
    owner: &str,
    repo: &str,
    number: i64,
    thread_id: i64,
    me: &str,
) -> Result<PrThread> {
    fetch_review_threads(client, owner, repo, number, me)
        .await?
        .into_iter()
        .find(|thread| thread.id == thread_id)
        .ok_or_else(|| AppError::InvalidInput("GitHub review thread not found".to_string()))
}

/// GitHub threads are only open or resolved; `status` is one of the Azure DevOps
/// statuses the UI sends ("fixed" for Resolve).
pub(super) fn status_mutation(status: &str) -> &'static str {
    if thread_resolved(Some(status)) {
        "mutation($id:ID!){ resolveReviewThread(input:{threadId:$id}){ thread{ id isResolved } } }"
    } else {
        "mutation($id:ID!){ unresolveReviewThread(input:{threadId:$id}){ thread{ id isResolved } } }"
    }
}

pub async fn set_thread_status(
    organization: &Organization,
    secrets: &SecretStore,
    input: SetPullRequestThreadStatusInput,
) -> Result<PrThread> {
    let (owner, repo) = split_owner_repo(&input.pr.repository_id)?;
    let client = client(organization, secrets)?;

    // Find the GraphQL node id of the thread whose root comment matches.
    let nodes = review_thread_nodes(
        &client,
        &owner,
        &repo,
        input.pr.pull_request_id,
        "id isResolved comments(first:1){ nodes{ databaseId } }",
    )
    .await?;
    let node_id = nodes
        .iter()
        .find(|n| {
            n.pointer("/comments/nodes/0/databaseId")
                .and_then(|v| v.as_i64())
                == Some(input.thread_id)
        })
        .and_then(|n| n.get("id").and_then(|v| v.as_str()))
        .map(str::to_string)
        .ok_or_else(|| {
            AppError::InvalidInput(
                "review thread not found (conversation comments cannot be resolved)".to_string(),
            )
        })?;

    client
        .graphql(status_mutation(&input.status), json!({ "id": node_id }))
        .await?;

    // Return the refreshed thread.
    let me = login_for(organization);
    let threads =
        fetch_review_threads(&client, &owner, &repo, input.pr.pull_request_id, &me).await?;
    threads
        .into_iter()
        .find(|t| t.id == input.thread_id)
        .ok_or_else(|| AppError::InvalidInput("thread not found after update".to_string()))
}

pub async fn submit_vote(
    organization: &Organization,
    secrets: &SecretStore,
    input: SubmitPullRequestVoteInput,
) -> Result<PrReviewer> {
    let (owner, repo) = split_owner_repo(&input.pr.repository_id)?;
    let client = client(organization, secrets)?;
    let me = login_for(organization);
    // GitHub reviews only have APPROVE / REQUEST_CHANGES / COMMENT, and COMMENT
    // requires a non-empty body. Sending an empty-body COMMENT (which the old
    // mapping did for the intermediate Azure DevOps votes and for "no vote")
    // is rejected with 422. Map any positive vote to APPROVE and any negative
    // vote to REQUEST_CHANGES (both accept an empty body); GitHub has no way to
    // clear a submitted vote through the review-submission API.
    let event = match input.vote {
        v if v > 0 => "APPROVE",
        v if v < 0 => "REQUEST_CHANGES",
        _ => {
            return Err(AppError::InvalidInput(
                "GitHub does not support clearing a review vote; dismiss the review on GitHub instead."
                    .to_string(),
            ));
        }
    };
    let review = client
        .submit_review(&owner, &repo, input.pr.pull_request_id, event, "")
        .await?;
    let (vote, label) = vote_for(&review.state);
    Ok(PrReviewer {
        id: Some(me.clone()),
        display_name: me,
        vote,
        vote_label: label.to_string(),
        is_required: false,
        is_me: true,
    })
}

pub async fn update_pull_request(
    organization: &Organization,
    secrets: &SecretStore,
    input: UpdatePullRequestInput,
) -> Result<PrStatusResult> {
    let (owner, repo) = split_owner_repo(&input.pr.repository_id)?;
    let client = client(organization, secrets)?;
    let number = input.pr.pull_request_id;

    match input.action.as_str() {
        "abandon" => {
            let pr = client
                .update_pull_request(&owner, &repo, number, json!({ "state": "closed" }))
                .await?;
            Ok(PrStatusResult {
                status: Some(github_status(&pr)),
                is_draft: pr.draft,
            })
        }
        "reactivate" => {
            let pr = client
                .update_pull_request(&owner, &repo, number, json!({ "state": "open" }))
                .await?;
            Ok(PrStatusResult {
                status: Some(github_status(&pr)),
                is_draft: pr.draft,
            })
        }
        "complete" => {
            if input.delete_source_branch == Some(true) || input.transition_work_items == Some(true)
            {
                return Err(AppError::InvalidInput(
                    "GitHub merge does not support these completion options".to_string(),
                ));
            }
            let method = match input.merge_strategy.as_deref() {
                Some("squash") => "squash",
                Some("rebase") | Some("rebaseMerge") => "rebase",
                _ => "merge",
            };
            client
                .merge_pull_request(&owner, &repo, number, method)
                .await?;
            Ok(PrStatusResult {
                status: Some("completed".to_string()),
                is_draft: false,
            })
        }
        other => Err(AppError::InvalidInput(format!(
            "unsupported pull request action: {other}"
        ))),
    }
}

fn github_status(pr: &PullRequestDetail) -> String {
    if pr.state.eq_ignore_ascii_case("open") {
        "active".to_string()
    } else if pr.merged {
        "completed".to_string()
    } else {
        "abandoned".to_string()
    }
}

pub async fn update_pull_request_details(
    organization: &Organization,
    secrets: &SecretStore,
    input: UpdatePullRequestDetailsInput,
) -> Result<PrDetailsResult> {
    let (owner, repo) = split_owner_repo(&input.pr.repository_id)?;
    let client = client(organization, secrets)?;
    // Only send `body` when a new description was provided. Sending `body: ""`
    // for `description: None` (a title-only edit) would wipe the existing PR
    // description on GitHub.
    let mut patch = json!({ "title": input.title });
    if let Some(description) = &input.description {
        patch["body"] = json!(description);
    }
    let pr = client
        .update_pull_request(&owner, &repo, input.pr.pull_request_id, patch)
        .await?;
    Ok(PrDetailsResult {
        title: pr.title,
        description: pr.body,
    })
}

pub async fn edit_comment(
    organization: &Organization,
    secrets: &SecretStore,
    input: EditPullRequestCommentInput,
) -> Result<PrThread> {
    let (owner, repo) = split_owner_repo(&input.pr.repository_id)?;
    let client = client(organization, secrets)?;
    let me = login_for(organization);
    if input.thread_id < 0 && input.thread_id == input.comment_id {
        let comment = client
            .update_issue_comment(&owner, &repo, -input.comment_id, &input.content)
            .await?;
        return Ok(issue_comment_thread(comment, &me));
    }
    validate_review_comment_ids(input.thread_id, input.comment_id)?;
    let mut thread = review_thread(
        &client,
        &owner,
        &repo,
        input.pr.pull_request_id,
        input.thread_id,
        &me,
    )
    .await?;
    let entry = thread
        .comments
        .iter_mut()
        .find(|comment| comment.id == input.comment_id)
        .ok_or_else(|| {
            AppError::InvalidInput("GitHub review comment not found in thread".to_string())
        })?;
    let comment = client
        .update_review_comment(&owner, &repo, input.comment_id, &input.content)
        .await?;
    *entry = map_review_comment(comment, &me);
    Ok(thread)
}

fn validate_review_comment_ids(thread_id: i64, comment_id: i64) -> Result<()> {
    if thread_id <= 0 || comment_id <= 0 {
        return Err(AppError::InvalidInput(
            "invalid GitHub review comment ID".to_string(),
        ));
    }
    Ok(())
}

pub async fn delete_comment(
    organization: &Organization,
    secrets: &SecretStore,
    input: DeletePullRequestCommentInput,
) -> Result<()> {
    let (owner, repo) = split_owner_repo(&input.pr.repository_id)?;
    let client = client(organization, secrets)?;
    if input.thread_id < 0 && input.thread_id == input.comment_id {
        client
            .delete_issue_comment(&owner, &repo, -input.comment_id)
            .await?;
        return Ok(());
    }
    validate_review_comment_ids(input.thread_id, input.comment_id)?;
    client
        .delete_review_comment(&owner, &repo, input.comment_id)
        .await?;
    Ok(())
}

pub async fn set_reviewer_required(
    _organization: &Organization,
    _secrets: &SecretStore,
    _input: SetPullRequestReviewerRequiredInput,
) -> Result<()> {
    Err(AppError::InvalidInput(
        "GitHub does not support per-PR required reviewers".to_string(),
    ))
}

/// Requests a review from `reviewer_id` (a GitHub login), or from the signed-in
/// user when none is given. GitHub has no required flag, so `is_required` is
/// ignored.
pub async fn add_reviewer(
    organization: &Organization,
    secrets: &SecretStore,
    input: AddPullRequestReviewerInput,
) -> Result<()> {
    let (owner, repo) = split_owner_repo(&input.pr.repository_id)?;
    let client = client(organization, secrets)?;
    let reviewer = input
        .reviewer_id
        .filter(|id| !id.trim().is_empty())
        .unwrap_or_else(|| login_for(organization));
    client
        .request_reviewers(&owner, &repo, input.pr.pull_request_id, &[reviewer])
        .await?;
    Ok(())
}

pub async fn remove_reviewer(
    organization: &Organization,
    secrets: &SecretStore,
    input: RemovePullRequestReviewerInput,
) -> Result<()> {
    let (owner, repo) = split_owner_repo(&input.pr.repository_id)?;
    let client = client(organization, secrets)?;
    client
        .remove_requested_reviewers(
            &owner,
            &repo,
            input.pr.pull_request_id,
            &[input.reviewer_id],
        )
        .await?;
    Ok(())
}
