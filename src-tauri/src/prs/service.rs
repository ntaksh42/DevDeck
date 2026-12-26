use chrono::Utc;

use super::*;
use crate::db::{AppDatabase, Organization};
use crate::error::Result;
use crate::projects::ProjectDirectory;
use crate::secrets::SecretStore;

#[derive(Debug, Clone)]
pub struct PullRequestService {
    db: AppDatabase,
    #[allow(dead_code)]
    pub(super) secrets: SecretStore,
    pub(super) projects: ProjectDirectory,
    pub(super) palette_cache: super::palette::PalettePrCache,
}

impl PullRequestService {
    pub fn new(db: AppDatabase, secrets: SecretStore) -> Self {
        Self {
            db,
            secrets,
            projects: ProjectDirectory::new(),
            palette_cache: Default::default(),
        }
    }

    pub fn list_my_reviews(
        &self,
        input: ListMyReviewPullRequestsInput,
    ) -> Result<Vec<ReviewPullRequestSummary>> {
        let organization = self.resolve_organization(input.organization_id.as_deref())?;
        let cached = self.db.list_review_pull_requests(&organization.id)?;
        let snoozed = self.snoozed_pr_keys(&organization.id)?;
        let mut results: Vec<ReviewPullRequestSummary> = cached
            .into_iter()
            .filter(|pr| !snoozed.contains(&format!("{}:{}", pr.repository_id, pr.pull_request_id)))
            .map(|pr| ReviewPullRequestSummary {
                organization_id: pr.org_id,
                project_id: pr.project_id,
                project_name: pr.project_name,
                repository_id: pr.repository_id,
                repository_name: pr.repository_name,
                pull_request_id: pr.pull_request_id,
                title: pr.title,
                created_by: pr.created_by,
                creation_date: pr.creation_date,
                target_ref_name: pr.target_ref_name,
                web_url: pr.web_url,
                my_vote: pr.my_vote,
                my_vote_label: pr.my_vote_label,
                my_is_required: pr.my_is_required,
                is_draft: pr.is_draft,
                merge_status: pr.merge_status,
                ci_status: pr.ci_status,
                ci_context: pr.ci_context,
                ci_check_count: pr.ci_check_count,
                source_commit_id: pr.source_commit_id,
            })
            .collect();
        results.sort_by(|a, b| b.creation_date.cmp(&a.creation_date));
        Ok(results)
    }

    fn snoozed_pr_keys(&self, org_id: &str) -> Result<std::collections::HashSet<String>> {
        // Hide only items whose snooze is still in effect; an expired deadline
        // returns the PR to the list immediately instead of waiting for the
        // sync-driven reconcile to delete the row.
        let now = Utc::now();
        let snoozed: std::collections::HashSet<String> = self
            .db
            .list_snoozed_items(org_id, crate::snooze::ITEM_TYPE_PULL_REQUEST)?
            .into_iter()
            .filter(|row| crate::snooze::snooze_is_active(now, &row.snooze_until))
            .map(|row| row.item_key)
            .collect();
        Ok(snoozed)
    }

    // PRs the user authored come from the synced active-PR cache, matched by the
    // author's identity id, so the list shows at once and refreshes with each sync.
    pub async fn list_my_created_pull_requests(
        &self,
        input: ListMyCreatedPullRequestsInput,
    ) -> Result<MyCreatedPullRequestsResult> {
        let organization = self.resolve_organization(input.organization_id.as_deref())?;

        // Without an authenticated user id we cannot identify "my" PRs.
        let Some(user_id) = organization.authenticated_user_id.as_deref() else {
            return Ok(MyCreatedPullRequestsResult::default());
        };

        let snoozed = self.snoozed_pr_keys(&organization.id)?;
        let pull_requests = self
            .db
            .list_created_pull_requests(&organization.id, user_id)?
            .into_iter()
            .filter(|row| {
                !snoozed.contains(&format!(
                    "{}:{}",
                    row.pr.repository_id, row.pr.pull_request_id
                ))
            })
            .map(|row| {
                let pr = row.pr;
                let ready_to_merge = !pr.is_draft && row.ready_to_merge;
                MyCreatedPullRequestSummary {
                    organization_id: pr.org_id,
                    project_id: pr.project_id,
                    project_name: pr.project_name,
                    repository_id: pr.repository_id,
                    repository_name: pr.repository_name,
                    pull_request_id: pr.pull_request_id,
                    title: pr.title,
                    creation_date: pr.creation_date,
                    source_ref_name: pr.source_ref_name,
                    target_ref_name: pr.target_ref_name,
                    web_url: pr.web_url,
                    is_draft: pr.is_draft,
                    approvals: row.approvals,
                    reviewer_count: row.reviewer_count,
                    ready_to_merge,
                    merge_status: row.merge_status,
                    ci_status: row.ci_status,
                    ci_context: row.ci_context,
                    ci_check_count: row.ci_check_count,
                }
            })
            .collect();
        Ok(MyCreatedPullRequestsResult {
            pull_requests,
            warnings: Vec::new(),
        })
    }

    pub(super) fn resolve_organization(&self, id: Option<&str>) -> Result<Organization> {
        self.db.resolve_organization(id)
    }
}
