use super::{PrLocator, PrReviewService};
use crate::{
    auth::client_for_organization,
    error::{AppError, Result},
};
use azdo_client::CodeSearchRequest;
use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CallerFiles {
    branch: String,
    commit: String,
    paths: Vec<String>,
    partial: bool,
}

impl PrReviewService {
    pub(crate) async fn caller_files(&self, pr: PrLocator, symbol: String) -> Result<CallerFiles> {
        if symbol.is_empty()
            || symbol.len() > 256
            || !symbol
                .chars()
                .all(|c| c.is_alphanumeric() || matches!(c, '_' | '$'))
        {
            return Err(AppError::InvalidInput("Expected a function name".into()));
        }
        let org = self
            .db
            .resolve_organization(pr.organization_id.as_deref())?;
        if org.provider_kind != "azdo" {
            return Err(AppError::NotSupported("Requires Azure Repos".into()));
        }
        let client = client_for_organization(&org, &self.secrets)?;
        search(&client, pr, symbol).await
    }
}

async fn search(
    client: &azdo_client::AdoClient,
    pr: PrLocator,
    symbol: String,
) -> Result<CallerFiles> {
    let missing = || AppError::NotSupported("Cannot resolve default branch".into());
    let repo = client
        .list_repositories(&pr.project_id)
        .await?
        .into_iter()
        .find(|r| r.id.eq_ignore_ascii_case(&pr.repository_id))
        .ok_or_else(missing)?;
    let project = repo.project.ok_or_else(missing)?.name;
    let head = repo.default_branch.ok_or_else(missing)?;
    let branch = head.strip_prefix("refs/heads/").unwrap_or(&head).to_owned();
    let (refs, hits) = tokio::try_join!(
        client.list_branches(&pr.project_id, &pr.repository_id),
        client.search_code(CodeSearchRequest {
            search_text: symbol,
            top: 100,
            project: vec![project.clone()],
            repository: vec![repo.name.clone()],
            branch: Some(branch.clone()),
            ..Default::default()
        })
    )?;
    let commit = refs
        .into_iter()
        .find(|r| r.name == head)
        .and_then(|r| r.object_id)
        .ok_or_else(missing)?;
    let partial = hits.info_code.unwrap_or_default() != 0 || hits.count > hits.results.len() as i64;
    let paths = hits
        .results
        .into_iter()
        .filter(|hit| hit.project.name == project && hit.repository.name == repo.name)
        .map(|hit| hit.path)
        .collect();
    Ok(CallerFiles {
        branch,
        commit,
        paths,
        partial,
    })
}

#[tokio::test]
async fn callers_use_the_configured_default_branch_and_requested_repo() {
    use azdo_client::{AdoClient, PatProvider};
    use serde_json::json;
    use std::sync::Arc;
    use wiremock::{
        matchers::{body_partial_json, path},
        Mock, MockServer, ResponseTemplate,
    };

    let server = MockServer::start().await;
    let client = AdoClient::new("test", Arc::new(PatProvider::new("test")))
        .unwrap()
        .with_base_url(format!("{}/", server.uri()).parse().unwrap());
    Mock::given(path("/p/_apis/git/repositories"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"value":[
          {"id":"r", "name":"App", "project":{"id":"p","name":"Platform"}, "defaultBranch":"refs/heads/release/dev"}
        ]}))).mount(&server).await;
    Mock::given(path("/p/_apis/git/repositories/r/refs"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"value":[
          {"name":"refs/heads/main","objectId":"old"}, {"name":"refs/heads/release/dev","objectId":"tip"}
        ]}))).mount(&server).await;
    Mock::given(path("/_apis/search/codesearchresults"))
        .and(body_partial_json(json!({"searchText":"retry","filters":{"Project":["Platform"],"Repository":["App"],"Branch":["release/dev"]}})))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"count":3,"results":[
          {"fileName":"a.ts","path":"/a.ts","repository":{"name":"App"},"project":{"name":"Platform"}},
          {"fileName":"b.ts","path":"/b.ts","repository":{"name":"Other"},"project":{"name":"Platform"}}
        ]}))).mount(&server).await;
    let input = PrLocator {
        organization_id: None,
        project_id: "p".into(),
        repository_id: "r".into(),
        pull_request_id: 1,
    };
    let result = search(&client, input, "retry".into()).await.unwrap();
    assert_eq!(result.commit, "tip");
    assert_eq!(result.paths, ["/a.ts"]);
    assert!(result.partial);
}
