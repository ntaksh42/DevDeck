use std::sync::Arc;

use azdo_client::{AdoClient, AdoError, IdentityRefWithVote, PatProvider};
use serde_json::json;
use url::Url;
use wiremock::matchers::{method, path, query_param};
use wiremock::{Mock, MockServer, ResponseTemplate};

use super::*;
use crate::db::{AppDatabase, CachedPr, OrganizationDraft};
use crate::sync::{PrSyncMode, SyncBudget};

#[tokio::test]
async fn pr_sync_skips_failing_project_and_preserves_its_cache() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/_apis/projects"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "count": 2,
            "value": [
                { "id": "project-ok", "name": "Platform" },
                { "id": "project-bad", "name": "Broken" }
            ]
        })))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/project-ok/_apis/git/pullrequests"))
        .and(query_param("searchCriteria.status", "active"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "count": 1,
            "value": [{
                "pullRequestId": 1,
                "title": "Fresh PR",
                "status": "active",
                "creationDate": "2026-06-09T00:00:00Z",
                "repository": {
                    "id": "repo-ok",
                    "name": "Good Repo",
                    "project": { "id": "project-ok", "name": "Platform" }
                },
                "sourceRefName": "refs/heads/feature",
                "targetRefName": "refs/heads/main"
            }]
        })))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/project-bad/_apis/git/pullrequests"))
        .respond_with(ResponseTemplate::new(403))
        .mount(&server)
        .await;

    let db_file = tempfile::NamedTempFile::new().unwrap();
    let db = AppDatabase::new(db_file.path().to_path_buf());
    db.initialize().unwrap();
    let org = db
        .upsert_organization(OrganizationDraft {
            id: "contoso".to_string(),
            name: "contoso".to_string(),
            display_name: None,
            base_url: "https://dev.azure.com/contoso".to_string(),
            auth_provider: "pat".to_string(),
            credential_key: "azdodeck:org:contoso:pat".to_string(),
            authenticated_user_id: None,
            authenticated_user_display_name: None,
            authenticated_user_unique_name: None,
            provider_kind: "azdo".to_string(),
        })
        .unwrap();
    // Pre-existing cached PRs: one in the project that is about to fail
    // (must survive) and one in the healthy project (must be replaced).
    db.replace_pull_requests_for_projects(
        &org.id,
        &["project-bad", "project-ok"],
        &[
            CachedPr {
                org_id: org.id.clone(),
                project_id: "project-bad".to_string(),
                project_name: "Broken".to_string(),
                repository_id: "repo-bad".to_string(),
                repository_name: "Bad Repo".to_string(),
                pull_request_id: 99,
                title: "Stale but preserved".to_string(),
                status: "active".to_string(),
                created_by: None,
                created_by_id: None,
                creation_date: "2026-06-01T00:00:00Z".to_string(),
                source_ref_name: "feature".to_string(),
                target_ref_name: "main".to_string(),
                web_url: None,
                is_draft: false,
                source_commit_id: None,
            },
            CachedPr {
                org_id: org.id.clone(),
                project_id: "project-ok".to_string(),
                project_name: "Platform".to_string(),
                repository_id: "repo-ok".to_string(),
                repository_name: "Good Repo".to_string(),
                pull_request_id: 98,
                title: "Closed since last sync".to_string(),
                status: "active".to_string(),
                created_by: None,
                created_by_id: None,
                creation_date: "2026-06-01T00:00:00Z".to_string(),
                source_ref_name: "feature".to_string(),
                target_ref_name: "main".to_string(),
                web_url: None,
                is_draft: false,
                source_commit_id: None,
            },
        ],
    )
    .unwrap();

    let base_url = Url::parse(&format!("{}/", server.uri())).unwrap();
    let client = AdoClient::new("contoso", Arc::new(PatProvider::new("test-pat")))
        .unwrap()
        .with_base_url(base_url);

    let projects = client.list_projects().await.unwrap();
    let budget: SyncBudget = std::sync::Arc::new(tokio::sync::Semaphore::new(8));
    let result = do_sync_prs(&db, &client, &org, &projects, &budget, PrSyncMode::Normal)
        .await
        .unwrap();

    let cached = db.search_pull_requests(&org.id, None, None, None).unwrap();
    let titles: Vec<&str> = cached.iter().map(|pr| pr.title.as_str()).collect();
    assert!(titles.contains(&"Fresh PR"));
    assert!(titles.contains(&"Stale but preserved"));
    // The healthy project was fully replaced, so its stale row is gone.
    assert!(!titles.contains(&"Closed since last sync"));
    assert!(result
        .warning
        .as_deref()
        .is_some_and(|warning| warning.contains("Broken")));
}

#[test]
fn short_ref_removes_heads_prefix() {
    assert_eq!(short_ref("refs/heads/feature/prs"), "feature/prs");
    assert_eq!(short_ref("refs/tags/v1"), "refs/tags/v1");
}

fn reviewer(id: &str, vote: i32, is_required: bool) -> IdentityRefWithVote {
    IdentityRefWithVote {
        id: Some(id.to_string()),
        display_name: None,
        unique_name: None,
        vote,
        is_required,
        voted_for: None,
    }
}

#[test]
fn resolve_reviewer_vote_prefers_direct_reviewer() {
    let reviewers = vec![reviewer("me", 10, true), reviewer("other", -10, false)];
    assert_eq!(resolve_reviewer_vote(&reviewers, "me"), (10, true));
}

#[test]
fn resolve_reviewer_vote_uses_group_rollup_when_not_direct() {
    // The user is not a direct reviewer; they voted via a required group whose
    // votedFor rolls up the member vote.
    let mut group = reviewer("team-guid", 0, true);
    group.voted_for = Some(vec![reviewer("me", 5, false)]);
    let reviewers = vec![reviewer("other", -10, false), group];
    // Member's vote, but the group's required flag.
    assert_eq!(resolve_reviewer_vote(&reviewers, "me"), (5, true));
}

#[test]
fn resolve_reviewer_vote_defaults_when_absent() {
    let reviewers = vec![reviewer("other", -10, true)];
    assert_eq!(resolve_reviewer_vote(&reviewers, "me"), (0, false));
}

#[test]
fn is_ado_not_found_only_matches_404_api_errors() {
    assert!(is_ado_not_found(&AdoError::api(
        404,
        "not found".to_string()
    )));
    assert!(!is_ado_not_found(&AdoError::api(
        500,
        "server error".to_string()
    )));
    assert!(!is_ado_not_found(&AdoError::Unauthorized));
}

#[test]
fn reviewer_counts_tally_approvals_per_pr() {
    use crate::shared_cache::SharedReviewer;
    let reviewer = |pull_request_id, id: &str, vote| SharedReviewer {
        repository_id: "repo".to_string(),
        pull_request_id,
        reviewer_id: id.to_string(),
        vote,
        is_required: false,
    };
    let pr = |pull_request_id| CachedPr {
        org_id: "org".to_string(),
        project_id: "proj".to_string(),
        project_name: "Project".to_string(),
        repository_id: "repo".to_string(),
        repository_name: "Repo".to_string(),
        pull_request_id,
        title: String::new(),
        status: "active".to_string(),
        created_by: None,
        created_by_id: None,
        creation_date: "2024-01-01T00:00:00Z".to_string(),
        source_ref_name: "feature".to_string(),
        target_ref_name: "main".to_string(),
        web_url: None,
        is_draft: false,
        source_commit_id: None,
    };
    let counts = reviewer_counts(
        &[pr(1), pr(2)],
        &[
            reviewer(1, "a", 10),
            reviewer(1, "b", 5),
            reviewer(1, "c", -10),
        ],
    );
    assert_eq!((counts[0].approvals, counts[0].reviewer_count), (1, 3));
    // A PR without reviewers is still tallied, as 0 of 0.
    assert_eq!((counts[1].approvals, counts[1].reviewer_count), (0, 0));
}
