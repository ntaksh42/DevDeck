//! "Viewed" marks, shared with the Azure DevOps pull request page.

use azdo_client::{AdoClient, ViewedFile};
use serde::{Deserialize, Serialize};

use super::{PrLocator, PrReviewService};
use crate::auth::client_for_organization;
use crate::error::{AppError, Result};

/// One file at one version of its content, for reading and writing its mark.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrViewedFile {
    pub path: String,
    /// A blob id, or its first 8 characters. `None` for a deleted file.
    pub content_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetPullRequestFilesViewedInput {
    #[serde(flatten)]
    pub pr: PrLocator,
    pub files: Vec<PrViewedFile>,
    pub viewed: bool,
}

impl PrReviewService {
    pub async fn list_viewed_files(&self, pr: PrLocator) -> Result<Vec<PrViewedFile>> {
        let files = self
            .viewed_client(&pr)?
            .list_pull_request_viewed_files(&pr.repository_id, pr.pull_request_id)
            .await?;
        Ok(files
            .into_iter()
            .map(|file| PrViewedFile {
                path: file.path,
                content_id: file.blob_prefix,
            })
            .collect())
    }

    pub async fn set_files_viewed(&self, input: SetPullRequestFilesViewedInput) -> Result<()> {
        let files = input
            .files
            .into_iter()
            .map(|file| {
                ViewedFile::new(file.path, file.content_id.as_deref())
                    .ok_or_else(|| AppError::InvalidInput("Expected a blob ID".into()))
            })
            .collect::<Result<Vec<_>>>()?;
        self.viewed_client(&input.pr)?
            .set_pull_request_files_viewed(
                &input.pr.repository_id,
                input.pr.pull_request_id,
                &files,
                input.viewed,
            )
            .await?;
        Ok(())
    }

    fn viewed_client(&self, pr: &PrLocator) -> Result<AdoClient> {
        let organization = self
            .db
            .resolve_organization(pr.organization_id.as_deref())?;
        if organization.provider_kind != "azdo" {
            return Err(AppError::NotSupported(
                "Viewed marks are only shared with Azure DevOps".into(),
            ));
        }
        client_for_organization(&organization, &self.secrets)
    }
}
