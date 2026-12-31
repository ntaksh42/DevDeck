use serde_json::json;

use super::{GithubProvider, Provider};
use crate::db::Organization;
use crate::error::{AppError, Result};
use crate::secrets::SecretStore;

fn github() -> Box<dyn Provider> {
    Box::new(GithubProvider::new(
        Organization {
            id: "github:demo".into(),
            name: "demo".into(),
            display_name: None,
            base_url: "https://github.com".into(),
            auth_provider: "github_pat".into(),
            credential_key: "test:github".into(),
            authenticated_user_id: None,
            authenticated_user_display_name: None,
            authenticated_user_unique_name: None,
            provider_kind: "github".into(),
            created_at: String::new(),
            updated_at: String::new(),
        },
        SecretStore,
    ))
}

fn assert_refused<T>(result: Result<T>) {
    match result {
        Err(AppError::NotSupported(message)) => assert!(message.contains("Azure DevOps")),
        Err(other) => panic!("expected NotSupported, got {other}"),
        Ok(_) => panic!("expected NotSupported, got a result"),
    }
}

#[tokio::test]
async fn github_refuses_azure_devops_operations_by_name() {
    let provider = github();
    let query = json!({ "projectId": "p", "wiql": "SELECT [System.Id] FROM WorkItems" });
    let query = || serde_json::from_value(query.clone()).unwrap();
    assert_refused(provider.run_work_item_query(query()).await);
    assert_refused(provider.count_work_item_query(query()).await);
    assert!(provider
        .get_cached_work_item_query(query())
        .await
        .unwrap()
        .is_none());

    let pr = json!({ "projectId": "p", "repositoryId": "r", "pullRequestId": 1 });
    assert_refused(
        provider
            .list_pull_request_viewed_files(serde_json::from_value(pr).unwrap())
            .await,
    );
}
