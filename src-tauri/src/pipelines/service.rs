use azdo_client::{BuildListCriteria, Timeline};

use crate::auth::client_for_organization;
use crate::db::{AppDatabase, Organization};
use crate::error::{AppError, Result};
use crate::projects::ProjectDirectory;
use crate::secrets::SecretStore;

use super::convert::{
    approval_to_summary, build_to_summary, definition_to_detail, is_valid_stage_identifier,
    normalize_optional, resolve_requested_for, summarize_test_results, timeline_to_nodes,
};
use super::definition_update::apply_definition_update;
use super::types::*;

mod flaky_fetch;

const RUN_LIST_TOP: u32 = 50;
/// Page size of the definition list; every page is fetched.
const DEFINITION_LIST_TOP: u32 = 200;
const DEFAULT_LOG_TAIL_LINES: usize = 200;
/// Failed tests listed per build; more are reported as `truncated`.
const MAX_FAILED_TESTS: u32 = 100;

#[derive(Debug, Clone)]
pub struct PipelineService {
    db: AppDatabase,
    secrets: SecretStore,
    projects: ProjectDirectory,
}

impl PipelineService {
    pub fn new(db: AppDatabase, secrets: SecretStore) -> Self {
        Self {
            db,
            secrets,
            projects: ProjectDirectory::new(),
        }
    }

    fn resolve_organization(&self, id: Option<&str>) -> Result<Organization> {
        self.db.resolve_organization(id)
    }

    pub async fn list_runs(&self, input: ListPipelineRunsInput) -> Result<Vec<PipelineRunSummary>> {
        let organization = self.resolve_organization(input.organization_id.as_deref())?;
        let requested_for = resolve_requested_for(
            input.requested_for_me.unwrap_or(false),
            organization.authenticated_user_id.as_deref(),
        )?;
        let client = client_for_organization(&organization, &self.secrets)?;
        let project = self
            .projects
            .project(&client, &organization.id, &input.project_id)
            .await?;

        let builds = client
            .list_builds(
                &project.id,
                BuildListCriteria {
                    definition_id: input.definition_id,
                    branch: input.branch,
                    result_filter: normalize_optional(input.result),
                    status_filter: normalize_optional(input.status),
                    requested_for,
                    top: Some(RUN_LIST_TOP),
                },
            )
            .await?;

        Ok(builds
            .into_iter()
            .map(|build| build_to_summary(&organization, &project.id, &project.name, build))
            .collect())
    }

    pub async fn list_projects(
        &self,
        input: ListPipelineProjectsInput,
    ) -> Result<Vec<PipelineProjectOption>> {
        let organization = self.resolve_organization(input.organization_id.as_deref())?;
        let client = client_for_organization(&organization, &self.secrets)?;
        let projects = self.projects.list(&client, &organization.id).await?;
        let mut options: Vec<PipelineProjectOption> = projects
            .into_iter()
            .map(|p| PipelineProjectOption {
                id: p.id,
                name: p.name,
            })
            .collect();
        options.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(options)
    }

    pub async fn list_definitions(
        &self,
        input: ListPipelineDefinitionsInput,
    ) -> Result<Vec<PipelineDefinitionOption>> {
        let organization = self.resolve_organization(input.organization_id.as_deref())?;
        let client = client_for_organization(&organization, &self.secrets)?;
        let defs = client
            .list_build_definitions(
                &input.project_id,
                input.name_filter.as_deref(),
                DEFINITION_LIST_TOP,
            )
            .await?;
        let mut options: Vec<PipelineDefinitionOption> = defs
            .into_iter()
            .map(|d| PipelineDefinitionOption {
                id: d.id,
                name: d.name,
            })
            .collect();
        options.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(options)
    }

    pub async fn get_run(&self, input: GetPipelineRunInput) -> Result<PipelineRunDetail> {
        let organization = self.resolve_organization(input.organization_id.as_deref())?;
        let client = client_for_organization(&organization, &self.secrets)?;
        let project = self
            .projects
            .project(&client, &organization.id, &input.project_id)
            .await?;
        let (build, timeline) = tokio::join!(
            client.get_build(&project.id, input.build_id),
            client.get_build_timeline(&project.id, input.build_id),
        );
        let build = build?;
        let (timeline, timeline_unavailable) = match timeline {
            Ok(timeline) => (timeline, false),
            Err(error) => {
                tracing::warn!(
                    project = %project.id,
                    build_id = input.build_id,
                    %error,
                    "failed to fetch pipeline timeline"
                );
                (Timeline { records: vec![] }, true)
            }
        };
        Ok(PipelineRunDetail {
            run: build_to_summary(&organization, &project.id, &project.name, build),
            timeline: timeline_to_nodes(timeline),
            timeline_unavailable,
        })
    }

    pub async fn list_artifacts(
        &self,
        input: ListPipelineArtifactsInput,
    ) -> Result<Vec<PipelineArtifact>> {
        let organization = self.resolve_organization(input.organization_id.as_deref())?;
        let client = client_for_organization(&organization, &self.secrets)?;
        let project = self
            .projects
            .project(&client, &organization.id, &input.project_id)
            .await?;
        let artifacts = client
            .list_build_artifacts(&project.id, input.build_id)
            .await?;
        Ok(artifacts
            .into_iter()
            .map(|artifact| PipelineArtifact {
                name: artifact.name,
                download_url: artifact.resource.and_then(|resource| resource.download_url),
            })
            .collect())
    }

    /// Test totals and the failed tests of a build (at most `MAX_FAILED_TESTS`
    /// listed, fetched run by run). A build with no published test runs yields
    /// zero totals.
    pub async fn list_test_results(
        &self,
        input: ListPipelineTestResultsInput,
    ) -> Result<PipelineTestResults> {
        let organization = self.resolve_organization(input.organization_id.as_deref())?;
        let client = client_for_organization(&organization, &self.secrets)?;
        let project = self
            .projects
            .project(&client, &organization.id, &input.project_id)
            .await?;
        let runs = client
            .list_build_test_runs(&project.id, input.build_id)
            .await?;
        let mut remaining = MAX_FAILED_TESTS;
        let mut failed_by_run = Vec::with_capacity(runs.len());
        for run in &runs {
            if remaining == 0 || run.failed_tests() == 0 {
                failed_by_run.push(Vec::new());
                continue;
            }
            let results = client
                .list_failed_test_results(&project.id, run.id, remaining)
                .await?;
            remaining = remaining.saturating_sub(results.len() as u32);
            failed_by_run.push(results);
        }
        Ok(summarize_test_results(&runs, failed_by_run))
    }

    pub async fn get_definition(
        &self,
        input: GetPipelineDefinitionInput,
    ) -> Result<PipelineDefinitionDetail> {
        let organization = self.resolve_organization(input.organization_id.as_deref())?;
        let client = client_for_organization(&organization, &self.secrets)?;
        let project = self
            .projects
            .project(&client, &organization.id, &input.project_id)
            .await?;
        let definition = client
            .get_build_definition(&project.id, input.definition_id)
            .await?;
        Ok(definition_to_detail(definition))
    }

    /// Updates a pipeline definition's non-secret variables and, when
    /// provided, its CI trigger. Fetches the raw definition, applies the
    /// requested changes in place (preserving secret variables and
    /// unaffected triggers), and PUTs the full document back.
    pub async fn update_definition(
        &self,
        input: UpdatePipelineDefinitionInput,
    ) -> Result<PipelineDefinitionDetail> {
        let organization = self.resolve_organization(input.organization_id.as_deref())?;
        let client = client_for_organization(&organization, &self.secrets)?;
        let project = self
            .projects
            .project(&client, &organization.id, &input.project_id)
            .await?;
        let mut raw = client
            .get_build_definition_raw(&project.id, input.definition_id)
            .await?;
        apply_definition_update(&mut raw, &input.variables, input.ci_trigger.as_ref())?;
        let updated = client
            .update_build_definition(&project.id, input.definition_id, &raw)
            .await?;
        Ok(definition_to_detail(updated))
    }

    pub async fn get_run_log_tail(
        &self,
        input: GetPipelineRunLogTailInput,
    ) -> Result<PipelineLogTail> {
        let organization = self.resolve_organization(input.organization_id.as_deref())?;
        let client = client_for_organization(&organization, &self.secrets)?;
        let max_lines = input
            .max_lines
            .unwrap_or(DEFAULT_LOG_TAIL_LINES)
            .clamp(1, 2000);
        let tail = client
            .get_build_log_tail(&input.project_id, input.build_id, input.log_id, max_lines)
            .await?;
        Ok(PipelineLogTail {
            lines: tail.lines,
            truncated: tail.truncated,
        })
    }

    pub async fn rerun_run(&self, input: RerunPipelineRunInput) -> Result<PipelineRunSummary> {
        let organization = self.resolve_organization(input.organization_id.as_deref())?;
        let client = client_for_organization(&organization, &self.secrets)?;
        let project = self
            .projects
            .project(&client, &organization.id, &input.project_id)
            .await?;
        let build = client
            .queue_build(&project.id, input.definition_id, &input.source_branch, None)
            .await?;
        Ok(build_to_summary(
            &organization,
            &project.id,
            &project.name,
            build,
        ))
    }

    /// Queues a new run of a pipeline definition on a branch, optionally passing
    /// runtime parameter values (issue #397).
    pub async fn queue_run(&self, input: QueuePipelineRunInput) -> Result<PipelineRunSummary> {
        let branch = input.source_branch.trim();
        if branch.is_empty() {
            return Err(AppError::InvalidInput("a branch is required".to_string()));
        }
        let organization = self.resolve_organization(input.organization_id.as_deref())?;
        let client = client_for_organization(&organization, &self.secrets)?;
        let project = self
            .projects
            .project(&client, &organization.id, &input.project_id)
            .await?;
        let parameters = input
            .parameters
            .filter(|map| !map.is_empty())
            .map(serde_json::to_value)
            .transpose()
            .map_err(|error| AppError::InvalidInput(format!("invalid parameters: {error}")))?;
        let build = client
            .queue_build(
                &project.id,
                input.definition_id,
                branch,
                parameters.as_ref(),
            )
            .await?;
        Ok(build_to_summary(
            &organization,
            &project.id,
            &project.name,
            build,
        ))
    }

    /// Retries one stage of a finished run (its failed jobs, or all of them).
    pub async fn retry_stage(&self, input: RetryPipelineStageInput) -> Result<()> {
        let stage = input.stage_identifier.trim();
        // Used as a URL path segment; real stage identifiers are plain names.
        if !is_valid_stage_identifier(stage) {
            return Err(AppError::InvalidInput(format!(
                "invalid stage identifier: {}",
                input.stage_identifier
            )));
        }
        let organization = self.resolve_organization(input.organization_id.as_deref())?;
        let client = client_for_organization(&organization, &self.secrets)?;
        let project = self
            .projects
            .project(&client, &organization.id, &input.project_id)
            .await?;
        client
            .retry_build_stage(
                &project.id,
                input.build_id,
                stage,
                input.force_retry_all_jobs,
            )
            .await?;
        Ok(())
    }

    pub async fn cancel_run(&self, input: CancelPipelineRunInput) -> Result<PipelineRunSummary> {
        let organization = self.resolve_organization(input.organization_id.as_deref())?;
        let client = client_for_organization(&organization, &self.secrets)?;
        let project = self
            .projects
            .project(&client, &organization.id, &input.project_id)
            .await?;
        let build = client.cancel_build(&project.id, input.build_id).await?;
        Ok(build_to_summary(
            &organization,
            &project.id,
            &project.name,
            build,
        ))
    }

    /// Lists the pending pipeline approvals assigned to the authenticated user
    /// in a project.
    pub async fn list_approvals(
        &self,
        input: ListPipelineApprovalsInput,
    ) -> Result<Vec<PipelineApprovalSummary>> {
        let organization = self.resolve_organization(input.organization_id.as_deref())?;
        // Without a user id the API would return every pending approval in the
        // project, including ones assigned to other people.
        let user_id = organization.authenticated_user_id.clone().ok_or_else(|| {
            AppError::InvalidInput(
                "organization has no authenticated user id; re-add the organization".to_string(),
            )
        })?;
        let client = client_for_organization(&organization, &self.secrets)?;
        let project = self
            .projects
            .project(&client, &organization.id, &input.project_id)
            .await?;
        let approvals = client
            .list_pipeline_approvals(&project.id, &[user_id], "pending")
            .await?;
        Ok(approvals.into_iter().map(approval_to_summary).collect())
    }

    /// Approves or rejects a single pipeline approval.
    pub async fn update_approval(
        &self,
        input: UpdatePipelineApprovalInput,
    ) -> Result<Vec<PipelineApprovalSummary>> {
        let status = match input.status.trim().to_ascii_lowercase().as_str() {
            "approved" | "approve" => "approved",
            "rejected" | "reject" => "rejected",
            other => {
                return Err(AppError::InvalidInput(format!(
                    "invalid approval status: {other}"
                )))
            }
        };
        let organization = self.resolve_organization(input.organization_id.as_deref())?;
        let client = client_for_organization(&organization, &self.secrets)?;
        let project = self
            .projects
            .project(&client, &organization.id, &input.project_id)
            .await?;
        let comment = input.comment.unwrap_or_default();
        let updated = client
            .update_pipeline_approval(&project.id, &input.approval_id, status, &comment)
            .await?;
        Ok(updated.into_iter().map(approval_to_summary).collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::OrganizationDraft;

    #[tokio::test]
    async fn list_approvals_requires_an_authenticated_user_id() {
        let db_file = tempfile::NamedTempFile::new().unwrap();
        let db = AppDatabase::new(db_file.path().to_path_buf());
        db.initialize().unwrap();
        let org = db
            .upsert_organization(OrganizationDraft {
                id: "contoso".to_string(),
                name: "contoso".to_string(),
                display_name: None,
                base_url: "https://dev.azure.com/contoso".to_string(),
                auth_provider: "pat".to_string(),
                credential_key: "azdodeck:org:contoso:pat".to_string(),
                authenticated_user_id: None,
                authenticated_user_display_name: None,
                authenticated_user_unique_name: None,
                provider_kind: "azdo".to_string(),
            })
            .unwrap();
        let service = PipelineService::new(db, SecretStore);

        let error = service
            .list_approvals(ListPipelineApprovalsInput {
                organization_id: Some(org.id),
                project_id: "project-1".to_string(),
            })
            .await
            .unwrap_err();

        assert!(
            matches!(&error, AppError::InvalidInput(message) if message.contains("re-add")),
            "unexpected error: {error:?}"
        );
    }
}
