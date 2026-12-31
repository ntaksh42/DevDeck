//! Pull request operations backed by Azure Repos features GitHub support lacks.
//! They are refused by default, so a provider implements only what its platform has.

use async_trait::async_trait;

use super::{azure_devops_only, AzdoProvider, GithubProvider};
use crate::error::Result;
use crate::pr_review::callers::CallerFiles;
use crate::pr_review::{
    ApplyPullRequestSuggestionInput, CommentImageInput, FileCommit, ListFileCommitsInput,
    PrLocator, PrViewedFile, SetPullRequestFilesViewedInput,
};

#[async_trait]
pub(crate) trait PullRequestCodeProvider: Send + Sync {
    async fn list_pr_dependency_paths(
        &self,
        _input: PrLocator,
        _commit: String,
    ) -> Result<Vec<String>> {
        azure_devops_only("code dependencies are")
    }
    async fn search_pr_caller_files(
        &self,
        _input: PrLocator,
        _symbol: String,
        _definition: bool,
    ) -> Result<CallerFiles> {
        azure_devops_only("caller search is")
    }
    async fn list_file_commits(&self, _input: ListFileCommitsInput) -> Result<Vec<FileCommit>> {
        azure_devops_only("line history is")
    }
    async fn list_pull_request_viewed_files(&self, _input: PrLocator) -> Result<Vec<PrViewedFile>> {
        azure_devops_only("sharing Viewed marks is")
    }
    async fn set_pull_request_files_viewed(
        &self,
        _input: SetPullRequestFilesViewedInput,
    ) -> Result<()> {
        azure_devops_only("sharing Viewed marks is")
    }
    async fn apply_pull_request_suggestion(
        &self,
        _input: ApplyPullRequestSuggestionInput,
    ) -> Result<String> {
        azure_devops_only("applying a suggestion is")
    }
    async fn upload_comment_image(&self, _input: CommentImageInput) -> Result<String> {
        azure_devops_only("pasting an image is")
    }
}

impl PullRequestCodeProvider for GithubProvider {}

#[async_trait]
impl PullRequestCodeProvider for AzdoProvider {
    async fn list_pr_dependency_paths(
        &self,
        input: PrLocator,
        commit: String,
    ) -> Result<Vec<String>> {
        self.pr_review.dependency_paths(input, commit).await
    }
    async fn search_pr_caller_files(
        &self,
        input: PrLocator,
        symbol: String,
        definition: bool,
    ) -> Result<CallerFiles> {
        self.pr_review.caller_files(input, symbol, definition).await
    }
    async fn list_file_commits(&self, input: ListFileCommitsInput) -> Result<Vec<FileCommit>> {
        self.pr_review.list_file_commits(input).await
    }
    async fn list_pull_request_viewed_files(&self, input: PrLocator) -> Result<Vec<PrViewedFile>> {
        self.pr_review.list_viewed_files(input).await
    }
    async fn set_pull_request_files_viewed(
        &self,
        input: SetPullRequestFilesViewedInput,
    ) -> Result<()> {
        self.pr_review.set_files_viewed(input).await
    }
    async fn apply_pull_request_suggestion(
        &self,
        input: ApplyPullRequestSuggestionInput,
    ) -> Result<String> {
        self.pr_review.apply_suggestion(input).await
    }
    async fn upload_comment_image(&self, input: CommentImageInput) -> Result<String> {
        self.pr_review.upload_comment_image(input).await
    }
}
