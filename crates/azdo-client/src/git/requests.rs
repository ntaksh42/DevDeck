use crate::client::AdoClient;
use crate::error::Result;

use super::*;

/// Page size for list endpoints that return at most one page by default
/// (Refs - List, Projects - List, Pull Request Commits); further pages follow the continuation token.
const LIST_PAGE_SIZE: &str = "1000";

impl AdoClient {
    /// Fetches every page of a list endpoint that signals more results with an
    /// `x-ms-continuationtoken` header, sending `$top` and `continuationToken`.
    pub(crate) async fn list_all_pages<T: serde::de::DeserializeOwned>(
        &self,
        path: &str,
        base_query: &[(&str, &str)],
    ) -> Result<Vec<T>> {
        const MAX_PAGES: u32 = 200;
        let mut items = Vec::new();
        let mut continuation: Option<String> = None;
        let mut seen_tokens = std::collections::HashSet::new();
        for _ in 0..MAX_PAGES {
            let mut query = base_query.to_vec();
            query.push(("$top", LIST_PAGE_SIZE));
            if let Some(token) = continuation.as_deref() {
                query.push(("continuationToken", token));
            }
            let (response, next): (ListResponse<T>, _) =
                self.get_json_with_continuation(path, &query).await?;
            items.extend(response.value);
            match next {
                Some(token) if seen_tokens.insert(token.clone()) => continuation = Some(token),
                _ => return Ok(items),
            }
        }
        Ok(items)
    }

    /// Lists every project of the organization, following continuation tokens so
    /// organizations with more projects than one page are not truncated.
    pub async fn list_projects(&self) -> Result<Vec<TeamProject>> {
        self.list_all_pages("_apis/projects", &[("api-version", "7.1-preview")])
            .await
    }

    pub async fn list_repositories(&self, project_id: &str) -> Result<Vec<GitRepository>> {
        let path = format!("{project_id}/_apis/git/repositories");
        let response: ListResponse<GitRepository> = self
            .get_json(&path, &[("api-version", "7.1-preview")])
            .await?;
        Ok(response.value)
    }

    /// Lists the branch refs (`refs/heads/*`) of a repository, following
    /// continuation tokens so repositories with many branches are fully listed.
    pub async fn list_branches(
        &self,
        project_id: &str,
        repository_id: &str,
    ) -> Result<Vec<GitRef>> {
        let path = format!("{project_id}/_apis/git/repositories/{repository_id}/refs");
        self.list_all_pages(
            &path,
            &[("api-version", "7.1-preview"), ("filter", "heads/")],
        )
        .await
    }

    /// Lists the tag refs (`refs/tags/*`) of a repository, following continuation
    /// tokens.
    pub async fn list_tags(&self, project_id: &str, repository_id: &str) -> Result<Vec<GitRef>> {
        let path = format!("{project_id}/_apis/git/repositories/{repository_id}/refs");
        self.list_all_pages(
            &path,
            &[("api-version", "7.1-preview"), ("filter", "tags/")],
        )
        .await
    }

    /// The changes between two revisions (`diffs/commits`). Each side is a
    /// branch, tag or commit; `top` caps the returned change list.
    pub async fn compare_revisions(
        &self,
        project_id: &str,
        repository_id: &str,
        base: (GitVersionType, &str),
        target: (GitVersionType, &str),
        top: u32,
    ) -> Result<GitCommitDiffs> {
        let path = format!("{project_id}/_apis/git/repositories/{repository_id}/diffs/commits");
        let top = top.to_string();
        self.get_json(
            &path,
            &[
                ("api-version", "7.1-preview"),
                ("baseVersion", base.1),
                ("baseVersionType", base.0.as_query_value()),
                ("targetVersion", target.1),
                ("targetVersionType", target.0.as_query_value()),
                ("$top", &top),
            ],
        )
        .await
    }

    /// Lists the children of a folder at the tip of a branch. `scope_path` is
    /// the folder to list, e.g. `/` or `/src`. `recursive` lists the whole
    /// subtree (`recursionLevel=Full`) instead of one level. When
    /// `include_latest_commit` is set, each item carries its last commit via
    /// `latestProcessedChange` (one extra server-side join, no per-item calls).
    pub async fn list_items(
        &self,
        project_id: &str,
        repository_id: &str,
        branch: &str,
        scope_path: &str,
        recursive: bool,
        include_latest_commit: bool,
    ) -> Result<Vec<GitItem>> {
        let path = format!("{project_id}/_apis/git/repositories/{repository_id}/items");
        let recursion_level = if recursive { "Full" } else { "OneLevel" };
        let mut params: Vec<(&str, &str)> = vec![
            ("api-version", "7.1-preview"),
            ("scopePath", scope_path),
            ("recursionLevel", recursion_level),
            ("versionDescriptor.versionType", "branch"),
            ("versionDescriptor.version", branch),
        ];
        if include_latest_commit {
            params.push(("latestProcessedChange", "true"));
        }
        let response: ListResponse<GitItem> = self.get_json(&path, &params).await?;
        Ok(response.value)
    }

    /// File paths at the exact PR revision, independent of later branch updates.
    pub async fn list_commit_files(
        &self,
        project_id: &str,
        repository_id: &str,
        commit: &str,
    ) -> Result<Vec<String>> {
        let path = format!("{project_id}/_apis/git/repositories/{repository_id}/items");
        let response: ListResponse<GitItem> = self
            .get_json(
                &path,
                &[
                    ("api-version", "7.1"),
                    ("scopePath", "/"),
                    ("recursionLevel", "Full"),
                    ("versionDescriptor.versionType", "commit"),
                    ("versionDescriptor.version", commit),
                ],
            )
            .await?;
        Ok(response
            .value
            .into_iter()
            .filter(|item| !item.is_folder)
            .map(|item| item.path)
            .collect())
    }

    pub async fn list_pull_requests(
        &self,
        project_id: &str,
        repository_id: &str,
        status: PullRequestStatus,
    ) -> Result<Vec<GitPullRequest>> {
        let path = format!("{project_id}/_apis/git/repositories/{repository_id}/pullrequests");
        let response: ListResponse<GitPullRequest> = self
            .get_json(
                &path,
                &[
                    ("api-version", "7.1-preview"),
                    ("searchCriteria.status", status.as_query_value()),
                    // Without $top the server applies a small default page size,
                    // silently truncating busy repositories.
                    ("$top", "1000"),
                ],
            )
            .await?;
        Ok(response.value)
    }

    /// Lists pull requests across every repository of a project in one call.
    pub async fn list_project_pull_requests(
        &self,
        project_id: &str,
        status: PullRequestStatus,
        top: u32,
    ) -> Result<Vec<GitPullRequest>> {
        let path = format!("{project_id}/_apis/git/pullrequests");
        let top_str = top.to_string();
        let response: ListResponse<GitPullRequest> = self
            .get_json(
                &path,
                &[
                    ("api-version", "7.1-preview"),
                    ("searchCriteria.status", status.as_query_value()),
                    ("$top", &top_str),
                ],
            )
            .await?;
        Ok(response.value)
    }

    /// Lists pull requests across a project with optional server-side filtering
    /// by target branch and a creation/close date window. `time_range_type`
    /// selects which date `min_time`/`max_time` bound (`"created"` or
    /// `"closed"`). Used by on-demand PR search; sync keeps using the simpler
    /// [`list_project_pull_requests`].
    #[allow(clippy::too_many_arguments)]
    pub async fn search_project_pull_requests(
        &self,
        project_id: &str,
        status: PullRequestStatus,
        target_ref_name: Option<&str>,
        min_time: Option<&str>,
        max_time: Option<&str>,
        time_range_type: Option<&str>,
        top: u32,
    ) -> Result<Vec<GitPullRequest>> {
        let path = format!("{project_id}/_apis/git/pullrequests");
        let top_str = top.to_string();
        let mut params: Vec<(&str, &str)> = vec![
            ("api-version", "7.1-preview"),
            ("searchCriteria.status", status.as_query_value()),
            ("$top", top_str.as_str()),
        ];
        if let Some(target) = target_ref_name {
            params.push(("searchCriteria.targetRefName", target));
        }
        // queryTimeRangeType must accompany a bound for the window to apply.
        if min_time.is_some() || max_time.is_some() {
            params.push((
                "searchCriteria.queryTimeRangeType",
                time_range_type.unwrap_or("created"),
            ));
        }
        if let Some(min) = min_time {
            params.push(("searchCriteria.minTime", min));
        }
        if let Some(max) = max_time {
            params.push(("searchCriteria.maxTime", max));
        }
        let response: ListResponse<GitPullRequest> = self.get_json(&path, &params).await?;
        Ok(response.value)
    }

    /// Pages through the active PRs matching one `searchCriteria.*` filter.
    ///
    /// The server may return fewer than `$top` items per page (it applies its own
    /// cap), so a short page does not mean the end: paging continues, advancing
    /// `$skip` by what was actually returned, until an empty page. Duplicates from
    /// a shifting result set are dropped.
    async fn list_active_pull_requests_paged(
        &self,
        filter_key: &str,
        filter_value: &str,
        project_id: &str,
        page_size: u32,
    ) -> Result<Vec<GitPullRequest>> {
        // Safety net against a server that never returns an empty page.
        const MAX_PAGES: u32 = 200;
        let path = format!("{project_id}/_apis/git/pullrequests");
        let top_str = page_size.max(1).to_string();
        let mut all: Vec<GitPullRequest> = Vec::new();
        let mut seen = std::collections::HashSet::new();
        let mut skip: u32 = 0;
        for _ in 0..MAX_PAGES {
            let skip_str = skip.to_string();
            let response: ListResponse<GitPullRequest> = self
                .get_json(
                    &path,
                    &[
                        ("api-version", "7.1-preview"),
                        (filter_key, filter_value),
                        ("searchCriteria.status", "active"),
                        ("$top", &top_str),
                        ("$skip", &skip_str),
                    ],
                )
                .await?;
            if response.value.is_empty() {
                break;
            }
            skip += response.value.len() as u32;
            for pr in response.value {
                let key = (
                    pr.pull_request_id,
                    pr.repository.as_ref().map(|r| r.id.clone()),
                );
                if seen.insert(key) {
                    all.push(pr);
                }
            }
        }
        Ok(all)
    }

    /// Lists every active PR where `reviewer_id` is a reviewer, paging through
    /// the result set with `$skip`/`$top` so projects with more reviewer PRs
    /// than a single page (`page_size`) are returned in full rather than being
    /// silently truncated.
    pub async fn list_pull_requests_by_reviewer(
        &self,
        project_id: &str,
        reviewer_id: &str,
        page_size: u32,
    ) -> Result<Vec<GitPullRequest>> {
        self.list_active_pull_requests_paged(
            "searchCriteria.reviewerId",
            reviewer_id,
            project_id,
            page_size,
        )
        .await
    }

    /// Lists every active PR where `creator_id` is the author, paging through the
    /// result set with `$skip`/`$top` so projects with more authored PRs than a
    /// single page (`page_size`) are returned in full rather than being silently
    /// truncated. Mirrors [`list_pull_requests_by_reviewer`] but filters on
    /// `searchCriteria.creatorId` instead of the reviewer id.
    pub async fn list_pull_requests_by_creator(
        &self,
        project_id: &str,
        creator_id: &str,
        page_size: u32,
    ) -> Result<Vec<GitPullRequest>> {
        self.list_active_pull_requests_paged(
            "searchCriteria.creatorId",
            creator_id,
            project_id,
            page_size,
        )
        .await
    }

    /// Lists pull requests across a project filtered server-side by their CLOSED
    /// date within the optional `[min_time, max_time]` window (RFC3339), paging
    /// through all results with `$skip`/`$top`. Unlike [`list_project_pull_requests`]
    /// this returns the set in full rather than a single `$top` page, so callers
    /// such as release notes do not silently drop PRs once a project has more
    /// completed PRs than one page. The time window uses `queryTimeRangeType=closed`
    /// so the bound is the merge/close date, not creation.
    pub async fn list_pull_requests_closed_in_range(
        &self,
        project_id: &str,
        status: PullRequestStatus,
        min_time: Option<&str>,
        max_time: Option<&str>,
        page_size: u32,
    ) -> Result<Vec<GitPullRequest>> {
        const MAX_PAGES: u32 = 200;
        let path = format!("{project_id}/_apis/git/pullrequests");
        let top_str = page_size.max(1).to_string();
        let mut all = Vec::new();
        let mut seen = std::collections::HashSet::new();
        let mut skip: u32 = 0;
        for _ in 0..MAX_PAGES {
            let skip_str = skip.to_string();
            let mut params: Vec<(&str, &str)> = vec![
                ("api-version", "7.1-preview"),
                ("searchCriteria.status", status.as_query_value()),
                ("searchCriteria.queryTimeRangeType", "closed"),
                ("$top", &top_str),
                ("$skip", &skip_str),
            ];
            if let Some(min) = min_time {
                params.push(("searchCriteria.minTime", min));
            }
            if let Some(max) = max_time {
                params.push(("searchCriteria.maxTime", max));
            }
            let response: ListResponse<GitPullRequest> = self.get_json(&path, &params).await?;
            if response.value.is_empty() {
                break;
            }
            skip += response.value.len() as u32;
            for pr in response.value {
                let key = (
                    pr.pull_request_id,
                    pr.repository.as_ref().map(|r| r.id.clone()),
                );
                if seen.insert(key) {
                    all.push(pr);
                }
            }
        }
        Ok(all)
    }
}
