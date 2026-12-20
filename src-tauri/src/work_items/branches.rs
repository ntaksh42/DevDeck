//! Creating a branch for a work item and linking the two, like the web UI's
//! "Create a branch".

use azdo_client::ZERO_OBJECT_ID;
use serde::{Deserialize, Serialize};

use crate::auth::client_for_organization;
use crate::error::{AppError, Result};

use super::WorkItemService;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateWorkItemBranchInput {
    pub organization_id: Option<String>,
    /// Project of the work item.
    pub project_id: String,
    pub work_item_id: i64,
    /// Project and id (GUIDs) of the repository the branch goes in.
    pub repository_project_id: String,
    pub repository_id: String,
    /// Short name of the branch to start from, e.g. `main`.
    pub base_branch: String,
    pub branch_name: String,
    /// Only adds the link: the branch was created by an earlier attempt.
    #[serde(default)]
    pub link_only: bool,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorkItemBranchResult {
    pub branch_name: String,
    /// Set when the branch exists but could not be linked to the work item.
    pub link_error: Option<String>,
}

impl WorkItemService {
    pub async fn create_branch(
        &self,
        input: CreateWorkItemBranchInput,
    ) -> Result<WorkItemBranchResult> {
        let branch_name = input.branch_name.trim().to_string();
        validate_branch_name(&branch_name)?;
        let organization = self.resolve_organization(input.organization_id.as_deref())?;
        let client = client_for_organization(&organization, &self.secrets)?;

        if !input.link_only {
            let base_ref = format!("refs/heads/{}", input.base_branch.trim());
            let base = client
                .list_branches(&input.repository_project_id, &input.repository_id)
                .await?
                .into_iter()
                .find(|branch| branch.name == base_ref)
                .and_then(|branch| branch.object_id)
                .ok_or_else(|| {
                    AppError::InvalidInput(format!("branch not found: {}", input.base_branch))
                })?;
            let update = client
                .update_ref(
                    &input.repository_project_id,
                    &input.repository_id,
                    &format!("refs/heads/{branch_name}"),
                    ZERO_OBJECT_ID,
                    &base,
                )
                .await?;
            if !update.success {
                let reason = update
                    .custom_message
                    .or(update.update_status)
                    .unwrap_or_else(|| "the update was refused".to_string());
                return Err(AppError::InvalidInput(format!(
                    "could not create {branch_name}: {reason}"
                )));
            }
        }

        let link = client
            .add_work_item_artifact_link(
                &input.project_id,
                input.work_item_id,
                &branch_artifact_url(
                    &input.repository_project_id,
                    &input.repository_id,
                    &branch_name,
                ),
                "Branch",
            )
            .await;
        // The branch exists either way; the dialog offers to link it again.
        Ok(WorkItemBranchResult {
            branch_name,
            link_error: link.err().map(|error| error.to_string()),
        })
    }
}

/// `vstfs:///Git/Ref/{project}%2F{repository}%2FGB{branch}`, with the slashes
/// inside the branch name encoded as well.
fn branch_artifact_url(project_id: &str, repository_id: &str, branch: &str) -> String {
    format!(
        "vstfs:///Git/Ref/{project_id}%2F{repository_id}%2FGB{}",
        crate::repos::encode_path_segment(branch)
    )
}

/// The `git check-ref-format` rules a typed name can realistically break.
fn validate_branch_name(name: &str) -> Result<()> {
    let bad_character = |c: char| c.is_whitespace() || c.is_control() || "~^:?*[\\".contains(c);
    let invalid = name.is_empty()
        || name == "@"
        || name.contains("..")
        || name.contains("@{")
        || name.ends_with('.')
        || name.chars().any(bad_character)
        || name
            .split('/')
            .any(|part| part.is_empty() || part.starts_with('.') || part.ends_with(".lock"));
    if invalid {
        return Err(AppError::InvalidInput(format!(
            "not a valid branch name: {name}"
        )));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn branch_artifact_url_encodes_the_branch_path() {
        assert_eq!(
            branch_artifact_url("p", "r", "bug/123-crash"),
            "vstfs:///Git/Ref/p%2Fr%2FGBbug%2F123-crash"
        );
    }

    #[test]
    fn branch_names_follow_the_git_rules() {
        for name in ["bug/123-crash", "feature/作業", "a"] {
            assert!(validate_branch_name(name).is_ok(), "{name}");
        }
        for name in [
            "", "a b", "a..b", "/a", "a/", "a//b", ".a", "a/.b", "a.lock", "a.", "a~1", "a\\b", "@",
        ] {
            assert!(validate_branch_name(name).is_err(), "{name}");
        }
    }
}
