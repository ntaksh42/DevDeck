//! What a PR sync does with rows its own snapshot says nothing reliable about:
//! edits made in the app while it was fetching, projects that are gone, and the
//! user's own PRs behind many newer ones.

use std::sync::Arc;
use std::time::Duration;

use azdo_client::{AdoClient, PatProvider};
use serde_json::json;
use tokio::sync::Semaphore;
use url::Url;
use wiremock::matchers::{method, path, path_regex, query_param, query_param_is_missing};
use wiremock::{Mock, MockServer, ResponseTemplate};

use super::sync::do_sync_prs;
use super::{fetch_pr_threads, vote_label};
use crate::db::{AppDatabase, CachedPr, Organization, OrganizationDraft};
use crate::sync::{PrSyncMode, SyncBudget};

fn setup() -> (AppDatabase, Organization, tempfile::NamedTempFile) {
    let file = tempfile::NamedTempFile::new().unwrap();
    let db = AppDatabase::new(file.path().to_path_buf());
    db.initialize().unwrap();
    let org = db
        .upsert_organization(OrganizationDraft {
            id: "contoso".into(),
            name: "contoso".into(),
            display_name: None,
            base_url: "https://dev.azure.com/contoso".into(),
            auth_provider: "pat".into(),
            credential_key: "azdodeck:org:contoso:pat".into(),
            authenticated_user_id: Some("me".into()),
            authenticated_user_display_name: None,
            authenticated_user_unique_name: None,
            provider_kind: "azdo".into(),
        })
        .unwrap();
    (db, org, file)
}

fn client(server: &MockServer) -> AdoClient {
    AdoClient::new("contoso", Arc::new(PatProvider::new("test-pat")))
        .unwrap()
        .with_base_url(Url::parse(&format!("{}/", server.uri())).unwrap())
}

fn budget() -> SyncBudget {
    Arc::new(Semaphore::new(8))
}

fn pr_json(id: i64) -> serde_json::Value {
    json!({
        "pullRequestId": id,
        "title": format!("PR {id}"),
        "status": "active",
        "creationDate": "2026-06-09T00:00:00Z",
        "repository": {
            "id": "repo-1",
            "name": "Repo",
            "project": { "id": "project-1", "name": "Platform" }
        },
        "reviewers": [{ "id": "me", "vote": 0 }],
        "sourceRefName": "refs/heads/feature",
        "targetRefName": "refs/heads/main"
    })
}

fn cached_pr(id: i64, project_id: &str, author: &str, creation_date: String) -> CachedPr {
    CachedPr {
        org_id: "contoso".into(),
        project_id: project_id.into(),
        project_name: project_id.into(),
        repository_id: "repo-1".into(),
        repository_name: "Repo".into(),
        pull_request_id: id,
        title: format!("PR {id}"),
        status: "active".into(),
        created_by: None,
        created_by_id: Some(author.into()),
        creation_date,
        source_ref_name: "feature".into(),
        target_ref_name: "main".into(),
        web_url: None,
        is_draft: false,
        source_commit_id: None,
    }
}

async fn mount_active_prs(server: &MockServer, delay: Duration) {
    Mock::given(method("GET"))
        .and(path("/_apis/projects"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "value": [{ "id": "project-1", "name": "Platform" }]
        })))
        .mount(server)
        .await;
    Mock::given(method("GET"))
        .and(path("/project-1/_apis/git/pullrequests"))
        .and(query_param("searchCriteria.status", "active"))
        .and(query_param_is_missing("searchCriteria.reviewerId"))
        .respond_with(
            ResponseTemplate::new(200)
                .set_body_json(json!({ "value": [pr_json(1), pr_json(2)] }))
                .set_delay(delay),
        )
        .mount(server)
        .await;
    Mock::given(method("GET"))
        .and(path("/project-1/_apis/git/pullrequests"))
        .and(query_param("searchCriteria.reviewerId", "me"))
        .and(query_param("$skip", "0"))
        .respond_with(
            ResponseTemplate::new(200)
                .set_body_json(json!({ "value": [pr_json(1), pr_json(2)] }))
                .set_delay(delay),
        )
        .mount(server)
        .await;
    // An empty page ends the paging of the reviewer query.
    Mock::given(method("GET"))
        .and(path("/project-1/_apis/git/pullrequests"))
        .and(query_param("searchCriteria.reviewerId", "me"))
        .and(query_param("$skip", "2"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "value": [] })))
        .mount(server)
        .await;
}

#[tokio::test]
async fn a_sync_in_flight_does_not_undo_a_vote_or_bring_back_a_closed_pr() {
    let server = MockServer::start().await;
    mount_active_prs(&server, Duration::from_millis(600)).await;
    let (db, org, _file) = setup();
    let client = client(&server);
    let projects = client.list_projects().await.unwrap();
    let sync = || async {
        do_sync_prs(
            &db,
            &client,
            &org,
            &projects,
            &budget(),
            PrSyncMode::Refresh,
        )
        .await
        .unwrap()
    };
    sync().await;
    let reviews = || db.list_review_pull_requests(&org.id).unwrap();
    assert_eq!(reviews().len(), 2);

    let edit = async {
        tokio::time::sleep(Duration::from_millis(200)).await;
        db.update_review_pr_vote(&org.id, "repo-1", 1, 10, vote_label(10))
            .unwrap();
        db.forget_if_closed(&org.id, "repo-1", 2, "completed")
            .unwrap();
    };
    tokio::join!(sync(), edit);

    let rows = reviews();
    let votes: Vec<_> = rows
        .iter()
        .map(|r| (r.pull_request_id, r.my_vote))
        .collect();
    assert_eq!(votes, [(1, 10)]);
    let active = db
        .search_pull_requests(&org.id, None, None, Some("active"))
        .unwrap();
    let ids: Vec<_> = active.iter().map(|pr| pr.pull_request_id).collect();
    assert_eq!(ids, [1]);
}

#[tokio::test]
async fn prs_of_a_project_that_is_gone_leave_the_cache() {
    let server = MockServer::start().await;
    mount_active_prs(&server, Duration::ZERO).await;
    let (db, org, _file) = setup();
    db.replace_pull_requests_for_projects(
        &org.id,
        &[],
        &[cached_pr(9, "project-gone", "me", "2026-01-01".into())],
    )
    .unwrap();
    let client = client(&server);
    let projects = client.list_projects().await.unwrap();
    do_sync_prs(
        &db,
        &client,
        &org,
        &projects,
        &budget(),
        PrSyncMode::Refresh,
    )
    .await
    .unwrap();
    let mut ids: Vec<_> = db
        .search_pull_requests(&org.id, None, None, None)
        .unwrap()
        .iter()
        .map(|pr| pr.pull_request_id)
        .collect();
    ids.sort_unstable();
    assert_eq!(ids, [1, 2]);
}

#[tokio::test]
async fn own_pr_comments_are_read_even_behind_500_newer_prs() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path_regex("/threads$"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "value": [] })))
        .mount(&server)
        .await;
    let (db, org, _file) = setup();
    let mut prs = vec![cached_pr(1, "project-1", "ME", "2025-01-01".into())];
    prs.extend(
        (2..=501).map(|id| cached_pr(id, "project-1", "someone", format!("2026-01-01T{id:05}"))),
    );
    db.replace_pull_requests_for_projects(&org.id, &["project-1"], &prs)
        .unwrap();
    let scan = fetch_pr_threads(&db, &client(&server), &org, &budget()).await;
    let ids: Vec<_> = scan.prs.iter().map(|pr| pr.pr.pull_request_id).collect();
    assert_eq!(ids, [1]);
}
