use super::{PrLocator, PrReviewService};
use crate::{
    auth::client_for_organization,
    error::{AppError, Result},
};

impl PrReviewService {
    pub(crate) async fn dependency_paths(
        &self,
        pr: PrLocator,
        commit: String,
    ) -> Result<Vec<String>> {
        if commit.len() != 40 || !commit.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err(AppError::InvalidInput("Expected a commit ID".into()));
        }
        let org = self
            .db
            .resolve_organization(pr.organization_id.as_deref())?;
        if org.provider_kind != "azdo" {
            return Err(AppError::NotSupported("Requires Azure Repos".into()));
        }
        let client = client_for_organization(&org, &self.secrets)?;
        let mut paths = client
            .list_commit_files(&pr.project_id, &pr.repository_id, &commit)
            .await?;
        paths.retain(|path| {
            let lower = path.to_ascii_lowercase();
            !lower.split('/').any(|s| {
                matches!(
                    s,
                    "obj" | "bin" | "node_modules" | "vcpkg_installed" | ".git"
                )
            }) && [
                ".cs",
                ".csproj",
                ".vcxproj",
                ".cpp",
                ".cc",
                ".cxx",
                ".h",
                ".hh",
                ".hpp",
                ".hxx",
                ".inl",
                ".ipp",
                ".tpp",
                ".ixx",
                ".cppm",
                "/packages.config",
                "/directory.packages.props",
            ]
            .iter()
            .any(|suffix| lower.ends_with(suffix))
        });
        Ok(paths)
    }
}
