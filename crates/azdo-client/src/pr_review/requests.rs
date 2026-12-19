use serde_json::json;

use crate::client::{AdoClient, BinaryResponse};
use crate::error::Result;
use crate::git::{GitCommitRef, GitPullRequest, GitVersionType, IdentityRefWithVote, ListResponse};

use super::types::{
    GitChangeEntry, GitItemContent, GitIteration, GitIterationChanges, GitPullRequestDetail,
    GitThread, GitThreadComment, NewThreadContext, PullRequestLabel, ResourceRef,
};

impl AdoClient {
    pub async fn get_pull_request_detail(
        &self,
        project_id: &str,
        repository_id: &str,
        pull_request_id: i64,
    ) -> Result<GitPullRequestDetail> {
        let path = format!(
            "{project_id}/_apis/git/repositories/{repository_id}/pullrequests/{pull_request_id}"
        );
        self.get_json(&path, &[("api-version", "7.1-preview")])
            .await
    }

    /// Creates a pull request from `body` (`sourceRefName`, `targetRefName`,
    /// `title`, optional `description` / `isDraft`).
    pub async fn create_pull_request(
        &self,
        project_id: &str,
        repository_id: &str,
        body: &serde_json::Value,
    ) -> Result<GitPullRequest> {
        let path = format!("{project_id}/_apis/git/repositories/{repository_id}/pullrequests");
        self.post_json(&path, &[("api-version", "7.1-preview")], body)
            .await
    }

    /// Adds a label to a pull request, creating the label definition if needed.
    pub async fn add_pull_request_label(
        &self,
        project_id: &str,
        repository_id: &str,
        pull_request_id: i64,
        name: &str,
    ) -> Result<PullRequestLabel> {
        let path = format!(
            "{project_id}/_apis/git/repositories/{repository_id}/pullRequests/{pull_request_id}/labels"
        );
        self.post_json(
            &path,
            &[("api-version", "7.1-preview")],
            &json!({ "name": name }),
        )
        .await
    }

    /// Removes a label from a pull request by its id (a GUID, safe in a path).
    pub async fn remove_pull_request_label(
        &self,
        project_id: &str,
        repository_id: &str,
        pull_request_id: i64,
        label_id: &str,
    ) -> Result<()> {
        let path = format!(
            "{project_id}/_apis/git/repositories/{repository_id}/pullRequests/{pull_request_id}/labels/{label_id}"
        );
        self.delete(&path, &[("api-version", "7.1-preview")]).await
    }

    pub async fn list_pull_request_threads(
        &self,
        project_id: &str,
        repository_id: &str,
        pull_request_id: i64,
    ) -> Result<Vec<GitThread>> {
        let path = format!(
            "{project_id}/_apis/git/repositories/{repository_id}/pullRequests/{pull_request_id}/threads"
        );
        let response: ListResponse<GitThread> = self
            .get_json(&path, &[("api-version", "7.1-preview")])
            .await?;
        Ok(response.value)
    }

    pub async fn get_pull_request_thread(
        &self,
        project_id: &str,
        repository_id: &str,
        pull_request_id: i64,
        thread_id: i64,
    ) -> Result<GitThread> {
        let path = format!(
            "{project_id}/_apis/git/repositories/{repository_id}/pullRequests/{pull_request_id}/threads/{thread_id}"
        );
        self.get_json(&path, &[("api-version", "7.1-preview")])
            .await
    }

    pub async fn create_pull_request_thread(
        &self,
        project_id: &str,
        repository_id: &str,
        pull_request_id: i64,
        content: &str,
        thread_context: Option<NewThreadContext>,
    ) -> Result<GitThread> {
        let path = format!(
            "{project_id}/_apis/git/repositories/{repository_id}/pullRequests/{pull_request_id}/threads"
        );
        let mut body = json!({
            "comments": [{ "parentCommentId": 0, "content": content, "commentType": 1 }],
            "status": 1
        });
        if let Some(context) = thread_context {
            let mut thread_context = json!({ "filePath": context.file_path });
            if let Some(line) = context.right_line {
                let end = context.right_line_end.unwrap_or(line).max(line);
                let start_off = context.right_offset.unwrap_or(1).max(1);
                let end_off = context.right_offset_end.unwrap_or(start_off).max(1);
                thread_context["rightFileStart"] = json!({ "line": line, "offset": start_off });
                thread_context["rightFileEnd"] = json!({ "line": end, "offset": end_off });
            }
            if let Some(line) = context.left_line {
                let end = context.left_line_end.unwrap_or(line).max(line);
                let start_off = context.left_offset.unwrap_or(1).max(1);
                let end_off = context.left_offset_end.unwrap_or(start_off).max(1);
                thread_context["leftFileStart"] = json!({ "line": line, "offset": start_off });
                thread_context["leftFileEnd"] = json!({ "line": end, "offset": end_off });
            }
            body["threadContext"] = thread_context;
        }
        self.post_json(&path, &[("api-version", "7.1-preview")], &body)
            .await
    }

    pub async fn add_pull_request_comment(
        &self,
        project_id: &str,
        repository_id: &str,
        pull_request_id: i64,
        thread_id: i64,
        parent_comment_id: i64,
        content: &str,
    ) -> Result<GitThreadComment> {
        let path = format!(
            "{project_id}/_apis/git/repositories/{repository_id}/pullRequests/{pull_request_id}/threads/{thread_id}/comments"
        );
        let body = json!({
            "parentCommentId": parent_comment_id,
            "content": content,
            "commentType": 1
        });
        self.post_json(&path, &[("api-version", "7.1-preview")], &body)
            .await
    }

    pub async fn update_pull_request_comment(
        &self,
        project_id: &str,
        repository_id: &str,
        pull_request_id: i64,
        thread_id: i64,
        comment_id: i64,
        content: &str,
    ) -> Result<GitThreadComment> {
        let path = format!(
            "{project_id}/_apis/git/repositories/{repository_id}/pullRequests/{pull_request_id}/threads/{thread_id}/comments/{comment_id}"
        );
        let body = json!({ "content": content });
        self.patch_json(
            &path,
            &[("api-version", "7.1-preview")],
            "application/json",
            &body,
        )
        .await
    }

    pub async fn delete_pull_request_comment(
        &self,
        project_id: &str,
        repository_id: &str,
        pull_request_id: i64,
        thread_id: i64,
        comment_id: i64,
    ) -> Result<()> {
        let path = format!(
            "{project_id}/_apis/git/repositories/{repository_id}/pullRequests/{pull_request_id}/threads/{thread_id}/comments/{comment_id}"
        );
        self.delete(&path, &[("api-version", "7.1-preview")]).await
    }

    pub async fn update_pull_request_thread_status(
        &self,
        project_id: &str,
        repository_id: &str,
        pull_request_id: i64,
        thread_id: i64,
        status: &str,
    ) -> Result<GitThread> {
        let path = format!(
            "{project_id}/_apis/git/repositories/{repository_id}/pullRequests/{pull_request_id}/threads/{thread_id}"
        );
        let body = json!({ "status": status });
        self.patch_json(
            &path,
            &[("api-version", "7.1-preview")],
            "application/json",
            &body,
        )
        .await
    }

    pub async fn update_pull_request(
        &self,
        project_id: &str,
        repository_id: &str,
        pull_request_id: i64,
        body: &serde_json::Value,
    ) -> Result<GitPullRequestDetail> {
        let path = format!(
            "{project_id}/_apis/git/repositories/{repository_id}/pullrequests/{pull_request_id}"
        );
        self.patch_json(
            &path,
            &[("api-version", "7.1-preview")],
            "application/json",
            body,
        )
        .await
    }

    pub async fn submit_pull_request_vote(
        &self,
        project_id: &str,
        repository_id: &str,
        pull_request_id: i64,
        reviewer_id: &str,
        vote: i32,
    ) -> Result<IdentityRefWithVote> {
        let detail = self
            .get_pull_request_detail(project_id, repository_id, pull_request_id)
            .await?;
        let is_required = detail
            .reviewers
            .as_deref()
            .unwrap_or_default()
            .iter()
            .find(|reviewer| reviewer.id.as_deref() == Some(reviewer_id))
            .is_some_and(|reviewer| reviewer.is_required);
        let path = format!(
            "{project_id}/_apis/git/repositories/{repository_id}/pullRequests/{pull_request_id}/reviewers/{reviewer_id}"
        );
        let body = json!({ "vote": vote, "id": reviewer_id, "isRequired": is_required });
        self.put_json(&path, &[("api-version", "7.1-preview")], &body)
            .await
    }

    /// Marks an existing reviewer as required or optional (PUT on the same
    /// reviewers endpoint as voting). The PUT replaces the reviewer entry, so a
    /// vote the caller may set (its own) is passed in `keep_vote` to survive.
    pub async fn set_pull_request_reviewer_required(
        &self,
        project_id: &str,
        repository_id: &str,
        pull_request_id: i64,
        reviewer_id: &str,
        is_required: bool,
        keep_vote: Option<i32>,
    ) -> Result<IdentityRefWithVote> {
        let path = format!(
            "{project_id}/_apis/git/repositories/{repository_id}/pullRequests/{pull_request_id}/reviewers/{reviewer_id}"
        );
        let mut body = json!({ "id": reviewer_id, "isRequired": is_required });
        if let Some(vote) = keep_vote {
            body["vote"] = json!(vote);
        }
        self.put_json(&path, &[("api-version", "7.1-preview")], &body)
            .await
    }

    /// Removes a reviewer from a pull request.
    pub async fn remove_pull_request_reviewer(
        &self,
        project_id: &str,
        repository_id: &str,
        pull_request_id: i64,
        reviewer_id: &str,
    ) -> Result<()> {
        let path = format!(
            "{project_id}/_apis/git/repositories/{repository_id}/pullRequests/{pull_request_id}/reviewers/{reviewer_id}"
        );
        self.delete(&path, &[("api-version", "7.1-preview")]).await
    }

    pub async fn list_pull_request_iterations(
        &self,
        project_id: &str,
        repository_id: &str,
        pull_request_id: i64,
    ) -> Result<Vec<GitIteration>> {
        let path = format!(
            "{project_id}/_apis/git/repositories/{repository_id}/pullRequests/{pull_request_id}/iterations"
        );
        let response: ListResponse<GitIteration> = self
            .get_json(&path, &[("api-version", "7.1-preview")])
            .await?;
        Ok(response.value)
    }

    /// `$compareTo=0` returns the cumulative changes against the PR base.
    /// Follows `nextSkip` so PRs with more changed files than one page fit are
    /// returned in full.
    pub async fn get_pull_request_iteration_changes(
        &self,
        project_id: &str,
        repository_id: &str,
        pull_request_id: i64,
        iteration_id: i64,
    ) -> Result<Vec<GitChangeEntry>> {
        self.get_pull_request_iteration_changes_between(
            project_id,
            repository_id,
            pull_request_id,
            iteration_id,
            0,
        )
        .await
    }

    /// Returns changes for `iteration_id` compared against `compare_to`
    /// (`0` means the PR's base commit; another iteration id compares against
    /// that iteration's source commit).
    pub async fn get_pull_request_iteration_changes_between(
        &self,
        project_id: &str,
        repository_id: &str,
        pull_request_id: i64,
        iteration_id: i64,
        compare_to: i64,
    ) -> Result<Vec<GitChangeEntry>> {
        let path = format!(
            "{project_id}/_apis/git/repositories/{repository_id}/pullRequests/{pull_request_id}/iterations/{iteration_id}/changes"
        );
        let compare_to_str = compare_to.to_string();
        let mut all = Vec::new();
        let mut skip: Option<i64> = None;
        loop {
            let skip_value = skip.map(|value| value.to_string());
            let mut query = vec![
                ("api-version", "7.1-preview"),
                ("$compareTo", compare_to_str.as_str()),
                ("$top", "1000"),
            ];
            if let Some(skip_value) = skip_value.as_deref() {
                query.push(("$skip", skip_value));
            }
            let response: GitIterationChanges = self.get_json(&path, &query).await?;
            all.extend(response.change_entries);
            match response.next_skip {
                Some(next) if next > 0 && next != skip.unwrap_or(0) => skip = Some(next),
                _ => break,
            }
        }
        Ok(all)
    }

    pub async fn list_pull_request_commits(
        &self,
        project_id: &str,
        repository_id: &str,
        pull_request_id: i64,
    ) -> Result<Vec<GitCommitRef>> {
        let path = format!(
            "{project_id}/_apis/git/repositories/{repository_id}/pullRequests/{pull_request_id}/commits"
        );
        // One response holds at most one page (100 commits by default); the
        // rest follow the continuation token.
        self.list_all_pages(&path, &[("api-version", "7.1-preview")])
            .await
    }

    /// Ids of the work items linked to a pull request (the Development-section
    /// links). Azure DevOps returns each id as a string.
    pub async fn list_pull_request_work_item_ids(
        &self,
        project_id: &str,
        repository_id: &str,
        pull_request_id: i64,
    ) -> Result<Vec<i64>> {
        let path = format!(
            "{project_id}/_apis/git/repositories/{repository_id}/pullRequests/{pull_request_id}/workitems"
        );
        let response: ListResponse<ResourceRef> = self
            .get_json(&path, &[("api-version", "7.1-preview")])
            .await?;
        Ok(response
            .value
            .into_iter()
            .filter_map(|item| item.id.parse().ok())
            .collect())
    }

    /// Fetches the (text) content of a file at a specific commit.
    pub async fn get_item_content(
        &self,
        project_id: &str,
        repository_id: &str,
        item_path: &str,
        commit_id: &str,
    ) -> Result<GitItemContent> {
        self.get_item_content_at_version(
            project_id,
            repository_id,
            item_path,
            GitVersionType::Commit,
            commit_id,
        )
        .await
    }

    /// Fetches the (text) content of a file at the tip of a branch.
    pub async fn get_item_content_at_branch(
        &self,
        project_id: &str,
        repository_id: &str,
        item_path: &str,
        branch: &str,
    ) -> Result<GitItemContent> {
        self.get_item_content_at_version(
            project_id,
            repository_id,
            item_path,
            GitVersionType::Branch,
            branch,
        )
        .await
    }

    /// Fetches the (text) content of a file at an arbitrary ref (branch,
    /// commit, or tag).
    pub async fn get_item_content_at_version(
        &self,
        project_id: &str,
        repository_id: &str,
        item_path: &str,
        version_type: GitVersionType,
        version: &str,
    ) -> Result<GitItemContent> {
        let path = format!("{project_id}/_apis/git/repositories/{repository_id}/items");
        self.get_json(
            &path,
            &[
                ("api-version", "7.1-preview"),
                ("path", item_path),
                (
                    "versionDescriptor.versionType",
                    version_type.as_query_value(),
                ),
                ("versionDescriptor.version", version),
                ("includeContent", "true"),
                ("$format", "json"),
            ],
        )
        .await
    }

    /// Downloads a file's raw bytes at an arbitrary ref (branch, commit, or
    /// tag), e.g. for image previews of binary blobs.
    pub async fn get_item_bytes(
        &self,
        project_id: &str,
        repository_id: &str,
        item_path: &str,
        version_type: GitVersionType,
        version: &str,
    ) -> Result<BinaryResponse> {
        let path = format!("{project_id}/_apis/git/repositories/{repository_id}/items");
        self.get_bytes(
            &path,
            &[
                ("api-version", "7.1-preview"),
                ("path", item_path),
                (
                    "versionDescriptor.versionType",
                    version_type.as_query_value(),
                ),
                ("versionDescriptor.version", version),
                ("$format", "octetStream"),
            ],
        )
        .await
    }
}
