use std::sync::Arc;

use azdo_client::{AdoClient, AzureCliProvider, PatProvider};
use github_client::GitHubClient;
use serde::Deserialize;
use url::Url;

use crate::db::{AppDatabase, Organization, OrganizationDraft};
use crate::error::{AppError, Result};
use crate::secrets::SecretStore;
use crate::{cache_epoch, shared_cache};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddPatOrganizationInput {
    pub organization: String,
    pub pat: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddAzureCliOrganizationInput {
    pub organization: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddGitHubOrganizationInput {
    pub pat: String,
}

#[derive(Debug, Clone)]
pub struct OrganizationService {
    db: AppDatabase,
    secrets: SecretStore,
}

impl OrganizationService {
    pub fn new(db: AppDatabase, secrets: SecretStore) -> Self {
        Self { db, secrets }
    }

    pub fn list(&self) -> Result<Vec<Organization>> {
        self.db.list_organizations()
    }

    pub async fn add_pat_organization(
        &self,
        input: AddPatOrganizationInput,
    ) -> Result<Organization> {
        let organization = normalize_organization(&input.organization)?;
        let pat = input.pat.trim();
        if pat.is_empty() {
            return Err(AppError::InvalidInput("PAT is required".to_string()));
        }

        tracing::info!(
            organization = %organization,
            auth_provider = "pat",
            "validating Azure DevOps organization"
        );
        let client = crate::dev_overrides::apply(
            AdoClient::new(&organization, Arc::new(PatProvider::new(pat)))?,
            &organization,
        );
        let connection_data = client.connection_data().await?;
        let credential_key = credential_key(&organization);
        let existed = self.db.get_organization(&organization)?.is_some();
        self.secrets.set_pat(&credential_key, pat)?;

        let authenticated_user_unique_name =
            authenticated_user_unique_name(&connection_data.authenticated_user);
        let organization_row = match self.db.upsert_organization(OrganizationDraft {
            id: organization.clone(),
            name: organization.clone(),
            display_name: Some(organization.clone()),
            base_url: crate::dev_overrides::organization_base_url(&organization),
            auth_provider: "pat".to_string(),
            credential_key: credential_key.clone(),
            authenticated_user_id: Some(connection_data.authenticated_user.id),
            authenticated_user_display_name: connection_data
                .authenticated_user
                .provider_display_name,
            authenticated_user_unique_name,
            provider_kind: "azdo".to_string(),
        }) {
            Ok(row) => row,
            Err(error) => {
                if !existed {
                    let _ = self.secrets.delete_credential(&credential_key);
                }
                return Err(error);
            }
        };
        let _ = self.purge_stale_credential(&organization, &credential_key);
        cache_epoch::bump();
        Ok(organization_row)
    }

    pub fn delete(&self, id: &str) -> Result<()> {
        // Deleting is idempotent: a missing organization (e.g. a double delete or
        // a race with another action) is treated as already deleted, not an error.
        let Some(org) = self.db.get_organization(id)? else {
            return Ok(());
        };
        // Delete the DB row first. If it fails (e.g. SQLITE_BUSY), the secret
        // is still intact and the organization stays usable, rather than
        // becoming an un-authenticatable zombie. delete_credential treats a
        // missing entry as success, so a retried delete remains idempotent.
        self.db.delete_organization(id)?;
        cache_epoch::bump();
        // Best-effort: the shared cache is also readable by other apps, so drop
        // this organization's mirrored rows too, but never fail the delete.
        if let Err(e) = shared_cache::open()
            .and_then(|conn| shared_cache::delete_organization(&conn, &org.name))
        {
            tracing::warn!(
                org = %org.name,
                error = %e,
                "failed to clear the organization from the shared cache"
            );
        }
        self.secrets.delete_credential(&org.credential_key)
    }

    /// Remove any credential stored for `organization` that does not match the
    /// credential key about to be written. When an organization is re-added with
    /// a different auth provider the previous provider's secret (for example a
    /// PAT replaced by Azure CLI) would otherwise stay in the OS credential
    /// store, so it is deleted here before the new credential is stored.
    fn purge_stale_credential(&self, organization: &str, new_key: &str) -> Result<()> {
        for stale_key in stale_credential_keys(organization, new_key) {
            self.secrets.delete_credential(&stale_key)?;
        }
        Ok(())
    }

    pub async fn add_azure_cli_organization(
        &self,
        input: AddAzureCliOrganizationInput,
    ) -> Result<Organization> {
        let organization = normalize_organization(&input.organization)?;
        tracing::info!(
            organization = %organization,
            auth_provider = "azure_cli",
            "validating Azure DevOps organization"
        );
        let client = crate::dev_overrides::apply(
            AdoClient::new(&organization, Arc::new(AzureCliProvider::new()))?,
            &organization,
        );
        let connection_data = client.connection_data().await?;
        let credential_key = azure_cli_credential_key(&organization);

        let authenticated_user_unique_name =
            authenticated_user_unique_name(&connection_data.authenticated_user);
        let organization_row = self.db.upsert_organization(OrganizationDraft {
            id: organization.clone(),
            name: organization.clone(),
            display_name: Some(organization.clone()),
            base_url: crate::dev_overrides::organization_base_url(&organization),
            auth_provider: "azure_cli".to_string(),
            credential_key: credential_key.clone(),
            authenticated_user_id: Some(connection_data.authenticated_user.id),
            authenticated_user_display_name: connection_data
                .authenticated_user
                .provider_display_name,
            authenticated_user_unique_name,
            provider_kind: "azdo".to_string(),
        })?;
        let _ = self.purge_stale_credential(&organization, &credential_key);
        // The shared provider may still hold a token for the previous `az`
        // account; validation above used a fresh one.
        crate::auth::invalidate_azure_cli_token();
        cache_epoch::bump();
        Ok(organization_row)
    }

    /// Validates a GitHub personal access token and stores it as a new
    /// connection. The connection identity is derived from the authenticated
    /// user (`GET /user`) rather than from user-typed input, so the owner login
    /// is always canonical. The connection id is namespaced with a `github:`
    /// prefix to avoid colliding with an Azure DevOps organization of the same
    /// name.
    pub async fn add_github_organization(
        &self,
        input: AddGitHubOrganizationInput,
    ) -> Result<Organization> {
        let pat = input.pat.trim();
        if pat.is_empty() {
            return Err(AppError::InvalidInput("PAT is required".to_string()));
        }

        tracing::info!(auth_provider = "github_pat", "validating GitHub token");
        let client = GitHubClient::new(pat)?;
        let user = client.current_user().await?;
        let login = user.login;
        let login_key = login.to_ascii_lowercase();

        let org_id = format!("github:{login_key}");
        let existed = self.db.get_organization(&org_id)?.is_some();
        let credential_key = github_credential_key(&login_key);
        self.secrets.set_pat(&credential_key, pat)?;

        let organization = match self.db.upsert_organization(OrganizationDraft {
            id: org_id.clone(),
            name: org_id,
            display_name: Some(login.clone()),
            base_url: "https://api.github.com".to_string(),
            auth_provider: "github_pat".to_string(),
            credential_key: credential_key.clone(),
            authenticated_user_id: Some(user.id.to_string()),
            authenticated_user_display_name: user.name.or(Some(login)),
            authenticated_user_unique_name: user.email,
            provider_kind: "github".to_string(),
        }) {
            Ok(row) => row,
            Err(error) => {
                if !existed {
                    let _ = self.secrets.delete_credential(&credential_key);
                }
                return Err(error);
            }
        };
        cache_epoch::bump();
        Ok(organization)
    }
}

fn authenticated_user_unique_name(user: &azdo_client::AuthenticatedUser) -> Option<String> {
    user.property_value("Account")
        .or_else(|| user.property_value("Mail"))
        .map(ToString::to_string)
}

const ORGANIZATION_HINT: &str =
    "enter the organization name or its URL (e.g. contoso or https://dev.azure.com/contoso)";

/// Extracts the organization from a pasted Azure DevOps URL
/// (`https://dev.azure.com/{org}/...` or `https://{org}.visualstudio.com/...`).
/// Returns `None` when the input is not URL-shaped, so a bare name falls through
/// to the normal validation.
fn organization_from_url(input: &str) -> Result<Option<String>> {
    let lower = input.to_ascii_lowercase();
    let looks_like_url = lower.contains("://")
        || lower.starts_with("dev.azure.com/")
        || lower.contains(".visualstudio.com");
    if !looks_like_url {
        return Ok(None);
    }
    let with_scheme = if lower.contains("://") {
        input.to_string()
    } else {
        format!("https://{input}")
    };
    let invalid =
        || AppError::InvalidInput(format!("not an Azure DevOps URL; {ORGANIZATION_HINT}"));
    let url = Url::parse(&with_scheme).map_err(|_| invalid())?;
    let host = url.host_str().unwrap_or_default().to_ascii_lowercase();
    let organization = if host == "dev.azure.com" {
        url.path_segments()
            .and_then(|mut segments| segments.find(|segment| !segment.is_empty()))
            .map(str::to_string)
    } else {
        host.strip_suffix(".visualstudio.com")
            .filter(|name| !name.is_empty() && !name.contains('.'))
            .map(str::to_string)
    };
    organization.map(Some).ok_or_else(invalid)
}

fn normalize_organization(value: &str) -> Result<String> {
    let trimmed = value.trim();
    let organization = match organization_from_url(trimmed)? {
        Some(from_url) => from_url,
        None => trimmed.trim_end_matches('/').to_string(),
    }
    .to_ascii_lowercase();
    if organization.is_empty() {
        return Err(AppError::InvalidInput(
            "organization is required".to_string(),
        ));
    }
    if organization.len() > 100 {
        return Err(AppError::InvalidInput(
            "organization must be 100 characters or fewer".to_string(),
        ));
    }
    if organization.starts_with('-') || organization.ends_with('-') {
        return Err(AppError::InvalidInput(
            "organization cannot start or end with '-'".to_string(),
        ));
    }
    if !organization
        .bytes()
        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
    {
        return Err(AppError::InvalidInput(format!(
            "organization can contain only letters, numbers, and '-'; {ORGANIZATION_HINT}"
        )));
    }
    Ok(organization)
}

fn credential_key(organization: &str) -> String {
    format!("azdodeck:org:{organization}:pat")
}

fn azure_cli_credential_key(organization: &str) -> String {
    format!("azdodeck:org:{organization}:azure-cli")
}

fn github_credential_key(login: &str) -> String {
    format!("azdodeck:github:{login}:pat")
}

/// The credential keys for `organization` that should be removed when the
/// credential `new_key` is about to be stored. Returns every provider key for
/// the organization except `new_key`, so re-adding an organization under a
/// different auth provider does not leave the previous provider's secret behind.
fn stale_credential_keys(organization: &str, new_key: &str) -> Vec<String> {
    [
        credential_key(organization),
        azure_cli_credential_key(organization),
    ]
    .into_iter()
    .filter(|key| key != new_key)
    .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_accepts_valid_slug() {
        assert_eq!(
            normalize_organization(" Contoso-Dev42 ").unwrap(),
            "contoso-dev42"
        );
    }

    #[test]
    fn normalize_extracts_the_organization_from_a_pasted_url() {
        for input in [
            "https://dev.azure.com/Contoso",
            "https://dev.azure.com/contoso/",
            "https://dev.azure.com/contoso/Project/_git/repo?path=%2Fa",
            "https://contoso@dev.azure.com/contoso",
            "dev.azure.com/contoso",
            "https://contoso.visualstudio.com/Project/_workitems",
            "contoso.visualstudio.com",
            "  contoso/  ",
        ] {
            assert_eq!(normalize_organization(input).unwrap(), "contoso", "{input}");
        }
    }

    #[test]
    fn normalize_rejects_urls_without_an_organization() {
        for input in [
            "https://example.com/contoso",
            "https://dev.azure.com/",
            "https://a.b.visualstudio.com",
            "https://",
        ] {
            let error = normalize_organization(input).unwrap_err().to_string();
            assert!(
                error.contains("https://dev.azure.com/contoso"),
                "{input}: {error}"
            );
        }
    }

    #[test]
    fn normalize_rejects_invalid_slug() {
        assert!(normalize_organization("").is_err());
        assert!(normalize_organization("-contoso").is_err());
        assert!(normalize_organization("contoso_ado").is_err());
    }

    #[test]
    fn credential_key_is_deterministic() {
        assert_eq!(
            credential_key("contoso"),
            "azdodeck:org:contoso:pat".to_string()
        );
        assert_eq!(
            azure_cli_credential_key("contoso"),
            "azdodeck:org:contoso:azure-cli".to_string()
        );
    }

    #[test]
    fn switching_provider_purges_the_other_credential_key() {
        // Re-adding an org with PAT auth must target the azure-cli key for
        // removal (and vice versa), while never deleting the key being written.
        assert_eq!(
            stale_credential_keys("contoso", &credential_key("contoso")),
            vec!["azdodeck:org:contoso:azure-cli".to_string()]
        );
        assert_eq!(
            stale_credential_keys("contoso", &azure_cli_credential_key("contoso")),
            vec!["azdodeck:org:contoso:pat".to_string()]
        );
    }

    #[test]
    fn delete_is_idempotent_for_missing_organization() {
        let db_file = tempfile::NamedTempFile::new().unwrap();
        let db = AppDatabase::new(db_file.path().to_path_buf());
        db.initialize().unwrap();
        let service = OrganizationService::new(db, SecretStore);

        // Deleting an organization that was never added must succeed, and a
        // repeated delete must stay successful rather than erroring.
        assert!(service.delete("never-existed").is_ok());
        assert!(service.delete("never-existed").is_ok());
    }
}
