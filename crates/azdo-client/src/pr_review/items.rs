use crate::client::{AdoClient, BinaryResponse};
use crate::error::Result;
use crate::git::GitVersionType;

use super::types::GitItemContent;

impl AdoClient {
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
                ("includeContentMetadata", "true"),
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
        self.get_item_bytes_limited(
            project_id,
            repository_id,
            item_path,
            version_type,
            version,
            32 * 1024 * 1024,
        )
        .await
    }

    pub async fn get_item_bytes_limited(
        &self,
        project_id: &str,
        repository_id: &str,
        item_path: &str,
        version_type: GitVersionType,
        version: &str,
        max_bytes: u64,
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
            max_bytes,
        )
        .await
    }
}
