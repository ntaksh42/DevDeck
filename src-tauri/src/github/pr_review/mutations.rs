use super::*;
use crate::pr_review::thread_resolved;

pub async fn post_comment(
    organization: &Organization,
    secrets: &SecretStore,
    input: PostPullRequestCommentInput,
) -> Result<PrThread> {
    let (owner, repo) = split_owner_repo(&input.pr.repository_id)?;
    let client = client(organization, secrets)?;
    let me = login_for(organization);
    let number = input.pr.pull_request_id;

    // Reply to an existing inline thread when the thread id matches a review
    // comment; otherwise fall back to a flat conversation comment.
    if let Some(thread_id) = input.thread_id {
        let review_comments = client.list_review_comments(&owner, &repo, number).await?;
        if review_comments.iter().any(|c| c.id as i64 == thread_id) {
            let reply = client
                .reply_review_comment(&owner, &repo, number, thread_id, &input.content)
                .await?;
            return Ok(review_comment_thread(vec![reply], &me));
        }
        let comment = client
            .create_issue_comment(&owner, &repo, number, &input.content)
            .await?;
        return Ok(issue_comment_thread(comment, &me));
    }

    // A new inline thread anchored to a file/line.
    if let (Some(path), Some(line)) = (
        input.file_path.as_deref(),
        input.right_line.or(input.left_line),
    ) {
        let detail = client.get_pull_request(&owner, &repo, number).await?;
        let side = if input.left_line.is_some() && input.right_line.is_none() {
            "LEFT"
        } else {
            "RIGHT"
        };
        let comment = client
            .create_review_comment(
                &owner,
                &repo,
                number,
                &input.content,
                &detail.head.sha,
                path,
                line,
                side,
            )
            .await?;
        return Ok(review_comment_thread(vec![comment], &me));
    }

    // A new top-level conversation comment.
    let comment = client
        .create_issue_comment(&owner, &repo, number, &input.content)
        .await?;
    Ok(issue_comment_thread(comment, &me))
}

fn review_comment_thread(comments: Vec<ReviewComment>, me: &str) -> PrThread {
    let first = comments.first();
    let id = first.map(|c| c.id as i64).unwrap_or(0);
    let file_path = first.and_then(|c| c.path.clone());
    let line = first.and_then(|c| c.line);
    // A comment on a deleted line sits on the base (left) side.
    let (left_line, right_line) = match first.and_then(|c| c.side.as_deref()) {
        Some("LEFT") => (line, None),
        _ => (None, line),
    };
    PrThread {
        id,
        status: Some("active".to_string()),
        is_resolved: false,
        file_path,
        right_line,
        right_line_end: None,
        right_offset: None,
        right_offset_end: None,
        left_line,
        left_line_end: None,
        left_offset: None,
        left_offset_end: None,
        origin: None,
        comments: comments
            .into_iter()
            .map(|c| {
                let author = c.user.map(|u| u.login);
                let is_mine = is_me(author.as_deref(), me);
                PrComment {
                    id: c.id as i64,
                    parent_comment_id: c.in_reply_to_id.map(|v| v as i64),
                    content: c.body,
                    author,
                    published_date: Some(c.created_at),
                    is_system: false,
                    is_mine,
                    likes_count: 0,
                    is_liked_by_me: false,
                }
            })
            .collect(),
    }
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
        "publish" => {
            // GitHub marks a PR ready for review via GraphQL; approximate by
            // reporting current state (REST cannot clear draft on classic PATs).
            let pr = client.get_pull_request(&owner, &repo, number).await?;
            Ok(PrStatusResult {
                status: Some(github_status(&pr)),
                is_draft: pr.draft,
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
    // A thread whose id equals the comment id is a flat conversation comment,
    // or the first comment of an inline thread (whose id is that comment's):
    // a 404 from the conversation endpoint means the latter.
    if input.thread_id == input.comment_id {
        match client
            .update_issue_comment(&owner, &repo, input.comment_id, &input.content)
            .await
        {
            Ok(comment) => return Ok(issue_comment_thread(comment, &me)),
            Err(GitHubError::Api { status: 404, .. }) => {}
            Err(error) => return Err(error.into()),
        }
    }
    let comment = client
        .update_review_comment(&owner, &repo, input.comment_id, &input.content)
        .await?;
    Ok(review_comment_thread(vec![comment], &me))
}

pub async fn delete_comment(
    organization: &Organization,
    secrets: &SecretStore,
    input: DeletePullRequestCommentInput,
) -> Result<()> {
    let (owner, repo) = split_owner_repo(&input.pr.repository_id)?;
    let client = client(organization, secrets)?;
    // See `edit_comment`: the first comment of an inline thread shares its id.
    if input.thread_id == input.comment_id {
        match client
            .delete_issue_comment(&owner, &repo, input.comment_id)
            .await
        {
            Ok(()) => return Ok(()),
            Err(GitHubError::Api { status: 404, .. }) => {}
            Err(error) => return Err(error.into()),
        }
    }
    client
        .delete_review_comment(&owner, &repo, input.comment_id)
        .await?;
    Ok(())
}

pub async fn set_reviewer_required(
    organization: &Organization,
    secrets: &SecretStore,
    input: SetPullRequestReviewerRequiredInput,
) -> Result<()> {
    let (owner, repo) = split_owner_repo(&input.pr.repository_id)?;
    let client = client(organization, secrets)?;
    let reviewers = vec![input.reviewer_id.clone()];
    // GitHub has no per-PR "required" flag (branch protection governs that), so
    // map required -> request the reviewer, not-required -> remove the request.
    if input.is_required {
        client
            .request_reviewers(&owner, &repo, input.pr.pull_request_id, &reviewers)
            .await?;
    } else {
        client
            .remove_requested_reviewers(&owner, &repo, input.pr.pull_request_id, &reviewers)
            .await?;
    }
    Ok(())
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
