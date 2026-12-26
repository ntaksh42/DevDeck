use azdo_client::{AdoError, GitVersionType};
use base64::Engine;

use crate::auth::client_for_organization;
use crate::error::{AppError, Result};

use super::helpers::{changed_file, map_threads, ChangeFlags};
use super::types::*;

const MAX_IMAGE_BYTES: u64 = 5 * 1024 * 1024;

fn image_mime_for_path(path: &str) -> Option<&'static str> {
    let ext = path.rsplit('.').next()?.to_ascii_lowercase();
    match ext.as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "gif" => Some("image/gif"),
        "webp" => Some("image/webp"),
        "svg" => Some("image/svg+xml"),
        "bmp" => Some("image/bmp"),
        "ico" => Some("image/x-icon"),
        "avif" => Some("image/avif"),
        _ => None,
    }
}

async fn fetch_image_side(
    client: &azdo_client::AdoClient,
    pr: &PrLocator,
    path: &str,
    commit_id: &str,
    mime: &str,
) -> Result<(Option<String>, Option<String>)> {
    match client
        .get_item_bytes_limited(
            &pr.project_id,
            &pr.repository_id,
            path,
            GitVersionType::Commit,
            commit_id,
            MAX_IMAGE_BYTES,
        )
        .await
    {
        Ok(binary) => {
            let encoded = base64::engine::general_purpose::STANDARD.encode(&binary.bytes);
            let content_type = binary
                .content_type
                .as_deref()
                .filter(|ct| ct.starts_with("image/"))
                .unwrap_or(mime);
            Ok((Some(format!("data:{content_type};base64,{encoded}")), None))
        }
        Err(AdoError::BodyTooLarge(_)) => Ok((None, Some("tooLarge".to_string()))),
        Err(AdoError::Api { status: 404, .. }) => Ok((None, Some("missing".to_string()))),
        Err(error) => Err(error.into()),
    }
}

impl PrReviewService {
    /// Lists all push iterations of a pull request, oldest first.
    pub async fn list_iterations(&self, pr: PrLocator) -> Result<Vec<PrIteration>> {
        let organization = self
            .db
            .resolve_organization(pr.organization_id.as_deref())?;
        let client = client_for_organization(&organization, &self.secrets)?;
        let mut iterations = self.iterations.list(&client, &pr).await?;
        iterations.sort_by_key(|it| it.id);
        Ok(iterations
            .into_iter()
            .map(|it| PrIteration {
                id: it.id,
                description: it.description,
                author: it.author.and_then(|a| a.display_name),
                created_date: it.created_date.map(|d| d.to_rfc3339()),
                base_commit_id: it.common_ref_commit.map(|c| c.commit_id),
                target_commit_id: it.source_ref_commit.map(|c| c.commit_id),
            })
            .collect())
    }

    /// Lists changed files for a specific iteration (optionally compared against
    /// an earlier iteration) or a single commit in the pull request.
    pub async fn list_changes_for_range(
        &self,
        input: ListPullRequestChangesForRangeInput,
    ) -> Result<PullRequestChanges> {
        let pr = &input.pr;
        let organization = self
            .db
            .resolve_organization(pr.organization_id.as_deref())?;
        let client = client_for_organization(&organization, &self.secrets)?;

        if let Some(commit_id) = input.commit_id.as_deref().filter(|s| !s.trim().is_empty()) {
            let (commit, entries) = tokio::try_join!(
                client.get_commit(&pr.project_id, &pr.repository_id, commit_id),
                client.get_commit_changes(&pr.project_id, &pr.repository_id, commit_id),
            )?;
            let base_commit_id = commit.parents.and_then(|mut p| p.drain(..).next());
            let files = entries.into_iter().filter_map(changed_file).collect();
            return Ok(PullRequestChanges {
                base_commit_id,
                target_commit_id: Some(commit_id.to_string()),
                iteration_id: None,
                compare_to: None,
                files,
            });
        }

        let iterations = self.iterations.list(&client, pr).await?;
        let target_iter = match input.iteration_id {
            Some(id) => iterations.iter().find(|it| it.id == id),
            None => iterations.iter().max_by_key(|it| it.id),
        };
        let Some(target_iter) = target_iter else {
            return Ok(PullRequestChanges {
                base_commit_id: None,
                target_commit_id: None,
                iteration_id: None,
                compare_to: None,
                files: vec![],
            });
        };
        let compare_to = input.compare_to.unwrap_or(0).max(0);
        let base_commit_id = if compare_to > 0 {
            iterations
                .iter()
                .find(|it| it.id == compare_to)
                .and_then(|it| it.source_ref_commit.as_ref())
                .map(|c| c.commit_id.clone())
        } else {
            target_iter
                .common_ref_commit
                .as_ref()
                .map(|c| c.commit_id.clone())
        };
        let target_commit_id = target_iter
            .source_ref_commit
            .as_ref()
            .map(|c| c.commit_id.clone());
        let entries = client
            .get_pull_request_iteration_changes_between(
                &pr.project_id,
                &pr.repository_id,
                pr.pull_request_id,
                target_iter.id,
                compare_to,
            )
            .await?;
        let files = entries.into_iter().filter_map(changed_file).collect();
        Ok(PullRequestChanges {
            base_commit_id,
            target_commit_id,
            iteration_id: Some(target_iter.id),
            compare_to: Some(compare_to),
            files,
        })
    }

    /// Likes or unlikes a pull request thread comment and returns the refreshed thread.
    pub async fn toggle_comment_like(
        &self,
        input: TogglePullRequestCommentLikeInput,
    ) -> Result<PrThread> {
        let organization = self
            .db
            .resolve_organization(input.pr.organization_id.as_deref())?;
        let client = client_for_organization(&organization, &self.secrets)?;
        if input.liked {
            client
                .like_pull_request_comment(
                    &input.pr.project_id,
                    &input.pr.repository_id,
                    input.pr.pull_request_id,
                    input.thread_id,
                    input.comment_id,
                )
                .await?;
        } else {
            client
                .unlike_pull_request_comment(
                    &input.pr.project_id,
                    &input.pr.repository_id,
                    input.pr.pull_request_id,
                    input.thread_id,
                    input.comment_id,
                )
                .await?;
        }
        let thread = client
            .get_pull_request_thread(
                &input.pr.project_id,
                &input.pr.repository_id,
                input.pr.pull_request_id,
                input.thread_id,
            )
            .await?;
        map_threads(vec![thread], organization.authenticated_user_id.as_deref())
            .into_iter()
            .next()
            .ok_or_else(|| {
                AppError::InvalidInput("updated thread has no visible comments".to_string())
            })
    }

    /// Fetches base and target image data URLs for an image file in a PR diff.
    pub async fn get_file_images(
        &self,
        input: GetPullRequestFileDiffInput,
    ) -> Result<PrFileImages> {
        let Some(mime) = image_mime_for_path(&input.file_path) else {
            return Ok(PrFileImages {
                file_path: input.file_path,
                base_data_url: None,
                target_data_url: None,
                base_unavailable_reason: Some("unsupported".to_string()),
                target_unavailable_reason: Some("unsupported".to_string()),
            });
        };
        let organization = self
            .db
            .resolve_organization(input.pr.organization_id.as_deref())?;
        let client = client_for_organization(&organization, &self.secrets)?;
        let flags = ChangeFlags::parse(&input.change_type);
        let base_path = input
            .original_path
            .clone()
            .unwrap_or_else(|| input.file_path.clone());

        let base_future = async {
            if flags.is_add {
                Ok((None, None))
            } else if let Some(commit) = input.base_commit_id.as_deref() {
                match image_mime_for_path(&base_path) {
                    Some(base_mime) => {
                        fetch_image_side(&client, &input.pr, &base_path, commit, base_mime).await
                    }
                    None => Ok((None, Some("unsupported".to_string()))),
                }
            } else {
                Ok((None, Some("missing".to_string())))
            }
        };
        let target_future = async {
            if flags.is_delete {
                Ok((None, None))
            } else if let Some(commit) = input.target_commit_id.as_deref() {
                fetch_image_side(&client, &input.pr, &input.file_path, commit, mime).await
            } else {
                Ok((None, Some("missing".to_string())))
            }
        };
        let (
            (base_data_url, base_unavailable_reason),
            (target_data_url, target_unavailable_reason),
        ) = tokio::try_join!(base_future, target_future)?;
        Ok(PrFileImages {
            file_path: input.file_path,
            base_data_url,
            target_data_url,
            base_unavailable_reason,
            target_unavailable_reason,
        })
    }
}
