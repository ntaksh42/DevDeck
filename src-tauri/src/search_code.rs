use azdo_client::CodeSearchRequest;
use serde::{Deserialize, Serialize};

use crate::auth::client_for_organization;
use crate::db::{AppDatabase, Organization};
use crate::error::{AppError, Result};
use crate::repos::encode_path_segment;
use crate::secrets::SecretStore;

const CODE_SEARCH_TOP: u32 = 50;
const CODE_SEARCH_MAX_TOP: u32 = 100;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchCodeInput {
    pub organization_id: Option<String>,
    pub query: String,
    #[serde(default)]
    pub top: Option<u32>,
    #[serde(default)]
    pub skip: Option<u32>,
    #[serde(default)]
    pub project: Option<Vec<String>>,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CodeSearchHit {
    pub file_name: String,
    pub path: String,
    pub project_name: String,
    pub repository_name: String,
    pub branch_name: Option<String>,
    pub web_url: String,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CodeSearchResults {
    pub count: i64,
    pub results: Vec<CodeSearchHit>,
    pub notice: Option<String>,
}

pub async fn search_code(
    db: &AppDatabase,
    secrets: &SecretStore,
    input: SearchCodeInput,
) -> Result<CodeSearchResults> {
    let query = input.query.trim();
    if query.is_empty() {
        return Ok(CodeSearchResults {
            count: 0,
            results: Vec::new(),
            notice: None,
        });
    }
    if query.chars().count() > 200 {
        return Err(AppError::InvalidInput(
            "Search text must be 200 characters or fewer".into(),
        ));
    }
    let organization = db.resolve_organization(input.organization_id.as_deref())?;
    let client = client_for_organization(&organization, secrets)?;
    let project = input
        .project
        .unwrap_or_default()
        .into_iter()
        .map(|name| name.trim().to_string())
        .filter(|name| !name.is_empty())
        .collect();
    let response = client
        .search_code(CodeSearchRequest {
            search_text: query.to_string(),
            top: resolve_top(input.top),
            skip: input.skip.unwrap_or(0),
            project,
            ..Default::default()
        })
        .await
        .map_err(|error| match error {
            azdo_client::AdoError::Api { status: 404, .. } => AppError::InvalidInput(
                "Code Search is not enabled for this organization. Install the Search \
                 extension in Azure DevOps to use it."
                    .to_string(),
            ),
            other => other.into(),
        })?;
    let results = response
        .results
        .into_iter()
        .map(|hit| {
            let branch_name = hit
                .versions
                .into_iter()
                .find_map(|version| version.branch_name);
            let web_url = code_web_url(
                &organization,
                &hit.project.name,
                &hit.repository.name,
                &hit.path,
                branch_name.as_deref(),
            );
            CodeSearchHit {
                file_name: hit.file_name,
                path: hit.path,
                project_name: hit.project.name,
                repository_name: hit.repository.name,
                branch_name,
                web_url,
            }
        })
        .collect();
    Ok(CodeSearchResults {
        count: response.count,
        results,
        notice: index_notice(response.info_code),
    })
}

fn resolve_top(requested: Option<u32>) -> u32 {
    match requested {
        Some(value) if value > 0 => value.min(CODE_SEARCH_MAX_TOP),
        _ => CODE_SEARCH_TOP,
    }
}

fn index_notice(info_code: Option<i64>) -> Option<String> {
    match info_code {
        None | Some(0) => None,
        Some(_) => Some(
            "Azure DevOps could not return full code results — your organization may still be \
             indexing. Try again shortly."
                .to_string(),
        ),
    }
}

fn code_web_url(
    organization: &Organization,
    project_name: &str,
    repo_name: &str,
    path: &str,
    branch_name: Option<&str>,
) -> String {
    let base = format!(
        "{}/{}/_git/{}?path={}",
        organization.base_url.trim_end_matches('/'),
        encode_path_segment(project_name),
        encode_path_segment(repo_name),
        encode_path_segment(path),
    );
    match branch_name.filter(|name| !name.is_empty()) {
        Some(branch) => format!("{base}&version=GB{}", encode_path_segment(branch)),
        None => base,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn sample_org() -> Organization {
        Organization {
            id: "contoso".into(),
            name: "contoso".into(),
            display_name: None,
            base_url: "https://dev.azure.com/contoso".into(),
            auth_provider: "pat".into(),
            credential_key: "test".into(),
            authenticated_user_id: None,
            authenticated_user_display_name: None,
            authenticated_user_unique_name: None,
            created_at: "2026-01-01T00:00:00Z".into(),
            updated_at: "2026-01-01T00:00:00Z".into(),
            provider_kind: "azdo".into(),
        }
    }

    #[test]
    fn code_web_url_encodes_segments_and_branch() {
        let url = code_web_url(
            &sample_org(),
            "My Project",
            "web app",
            "/src/auth helper.ts",
            Some("feature/login"),
        );
        assert_eq!(
            url,
            "https://dev.azure.com/contoso/My%20Project/_git/web%20app?path=%2Fsrc%2Fauth%20helper.ts&version=GBfeature%2Flogin"
        );
    }

    #[test]
    fn code_web_url_omits_empty_branch() {
        let url = code_web_url(&sample_org(), "Platform", "api", "/README.md", None);
        assert_eq!(
            url,
            "https://dev.azure.com/contoso/Platform/_git/api?path=%2FREADME.md"
        );
    }
}
