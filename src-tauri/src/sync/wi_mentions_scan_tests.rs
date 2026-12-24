use std::sync::Arc;

use azdo_client::{AdoClient, PatProvider, TeamProject};
use serde_json::json;
use tokio::sync::Semaphore;
use url::Url;
use wiremock::matchers::{body_partial_json, method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

use super::wi_mentions::update_work_item_mentions;
use crate::db::{
    AppDatabase, CachedFollowedWorkItem, InboxListState, Organization, OrganizationDraft,
};

const ME: &str = "0f1e2d3c-4b5a-6978-8091-a2b3c4d5e6f7";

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
            authenticated_user_id: Some(ME.into()),
            authenticated_user_display_name: None,
            authenticated_user_unique_name: None,
            provider_kind: "azdo".into(),
        })
        .unwrap();
    (db, org, file)
}

/// A service with work item 42, mentioned to the user in comment 5. Asking for
/// any other id fails the whole batch unless the request omits missing items.
async fn mount(server: &MockServer, ids: &[i64], commented_at: String) -> AdoClient {
    Mock::given(method("POST"))
        .and(path("/_apis/wit/wiql"))
        .respond_with(
            ResponseTemplate::new(200).set_body_json(json!({ "workItems": [{ "id": 42 }] })),
        )
        .mount(server)
        .await;
    let row = json!({ "value": [{ "id": 42, "fields": {
        "System.Title": "Login fails",
        "System.TeamProject": "Platform",
        "System.ChangedDate": "2026-12-01T00:00:00Z",
    }}]});
    if ids == [42] {
        Mock::given(method("POST"))
            .and(path("/_apis/wit/workitemsbatch"))
            .respond_with(ResponseTemplate::new(200).set_body_json(row))
            .mount(server)
            .await;
    } else {
        Mock::given(method("POST"))
            .and(path("/_apis/wit/workitemsbatch"))
            .and(body_partial_json(json!({ "errorPolicy": "omit" })))
            .respond_with(ResponseTemplate::new(200).set_body_json(row))
            .mount(server)
            .await;
        Mock::given(method("POST"))
            .and(path("/_apis/wit/workitemsbatch"))
            .respond_with(ResponseTemplate::new(404))
            .mount(server)
            .await;
    }
    Mock::given(method("GET"))
        .and(path("/project-1/_apis/wit/workItems/42/comments"))
        .respond_with(
            ResponseTemplate::new(200).set_body_json(json!({ "comments": [{
                "id": 5,
                "text": format!("@<{ME}> please check"),
                "createdBy": { "id": "tanaka", "displayName": "Tanaka" },
                "createdDate": commented_at,
            }]})),
        )
        .mount(server)
        .await;
    AdoClient::new("contoso", Arc::new(PatProvider::new("test-pat")))
        .unwrap()
        .with_base_url(Url::parse(&format!("{}/", server.uri())).unwrap())
}

async fn scan(db: &AppDatabase, org: &Organization, client: &AdoClient) -> Vec<(i64, String)> {
    let projects: Vec<TeamProject> =
        serde_json::from_value(json!([{ "id": "project-1", "name": "Platform" }])).unwrap();
    let budget = Arc::new(Semaphore::new(4));
    let _ = update_work_item_mentions(db, client, org, &projects, &budget).await;
    db.list_inbox_items(Some(&org.id), InboxListState::Open, 10)
        .unwrap()
        .into_iter()
        .map(|item| (item.subject_id, item.kind))
        .collect()
}

fn hours_ago(hours: i64) -> String {
    (chrono::Utc::now() - chrono::Duration::hours(hours)).to_rfc3339()
}

fn record_earlier_scan(db: &AppDatabase, org: &Organization) {
    db.update_sync_state(
        &format!("inbox_wi:{}", org.id),
        &org.id,
        Some(&hours_ago(1)),
        0,
        None,
        None,
    )
    .unwrap();
}

#[tokio::test]
async fn the_first_mention_on_a_work_item_reaches_the_inbox() {
    let server = MockServer::start().await;
    let client = mount(&server, &[42], hours_ago(0)).await;
    let (db, org, _file) = setup();
    record_earlier_scan(&db, &org);
    assert_eq!(
        scan(&db, &org, &client).await,
        [(42, "wi_mention".to_string())]
    );
}

#[tokio::test]
async fn old_mentions_and_the_first_scan_stay_silent() {
    let server = MockServer::start().await;
    let client = mount(&server, &[42], hours_ago(0)).await;
    let (db, org, _file) = setup();
    assert!(scan(&db, &org, &client).await.is_empty());

    let server = MockServer::start().await;
    let client = mount(&server, &[42], hours_ago(24 * 10)).await;
    let (db, org, _file) = setup();
    record_earlier_scan(&db, &org);
    assert!(scan(&db, &org, &client).await.is_empty());
}

#[tokio::test]
async fn a_deleted_followed_item_does_not_stop_the_mention_scan() {
    let server = MockServer::start().await;
    let client = mount(&server, &[42, 7], hours_ago(0)).await;
    let (db, org, _file) = setup();
    db.upsert_followed_work_item(
        &org.id,
        &CachedFollowedWorkItem {
            work_item_id: 7,
            project_id: "project-1".into(),
            project_name: "Platform".into(),
            title: "Deleted".into(),
            work_item_type: None,
            state: None,
            assigned_to: None,
            web_url: None,
            followed_at: hours_ago(48),
        },
    )
    .unwrap();
    db.set_inbox_cursor(&org.id, "work-item", 42, 4, None)
        .unwrap();
    assert_eq!(
        scan(&db, &org, &client).await,
        [(42, "wi_mention".to_string())]
    );
}
