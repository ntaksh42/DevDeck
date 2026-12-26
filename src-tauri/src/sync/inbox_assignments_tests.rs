use std::sync::Arc;

use azdo_client::PatProvider;
use serde_json::json;
use tempfile::NamedTempFile;
use tokio::sync::Semaphore;
use url::Url;
use wiremock::matchers::{method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

use super::*;
use crate::db::{InboxItem, InboxListState, OrganizationDraft};

const ME: &str = "0f1e2d3c-4b5a-6978-8091-a2b3c4d5e6f7";

fn setup() -> (AppDatabase, Organization, NamedTempFile) {
    let file = NamedTempFile::new().unwrap();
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

fn client_for(server: &MockServer) -> AdoClient {
    AdoClient::new("contoso", Arc::new(PatProvider::new("test-pat")))
        .unwrap()
        .with_base_url(Url::parse(&format!("{}/", server.uri())).unwrap())
}

fn review(id: i64, my_vote: i32) -> CachedReviewPr {
    CachedReviewPr {
        org_id: "contoso".into(),
        project_id: "p1".into(),
        project_name: "Platform".into(),
        repository_id: "r1".into(),
        repository_name: "api".into(),
        pull_request_id: id,
        title: format!("PR {id}"),
        created_by: Some("Avery Author".into()),
        creation_date: "2026-12-01T00:00:00Z".into(),
        target_ref_name: "refs/heads/main".into(),
        web_url: None,
        my_vote,
        my_vote_label: String::new(),
        my_is_required: false,
        is_draft: false,
        merge_status: None,
        ci_status: None,
        ci_context: None,
        ci_check_count: 0,
        source_commit_id: None,
    }
}

fn work_item(id: i64) -> CachedWorkItem {
    CachedWorkItem {
        org_id: "contoso".into(),
        project_id: "p1".into(),
        project_name: "Platform".into(),
        id,
        title: format!("Item {id}"),
        work_item_type: Some("Task".into()),
        state: Some("New".into()),
        assigned_to: None,
        assigned_to_unique_name: None,
        changed_date: None,
        web_url: None,
        tags: None,
    }
}

fn open(db: &AppDatabase) -> Vec<InboxItem> {
    db.list_inbox_items(None, InboxListState::Open, 100)
        .unwrap()
}

fn open_ids(db: &AppDatabase) -> Vec<i64> {
    open(db).iter().map(|item| item.subject_id).collect()
}

#[test]
fn a_review_request_waits_until_the_user_votes() {
    let (db, org, _file) = setup();
    let complete = ["p1".to_string()];
    let before = [review(1, 0)];
    let after = [review(1, 0), review(2, 0), review(3, 10)];
    let update = update_review_requests(&db, &org, Some(&before), &after, &complete);
    assert_eq!((update.added, update.resolved), (1, 0));
    let rows = open(&db);
    assert_eq!(rows[0].kind, "pr_review_request");
    assert_eq!(rows[0].subject_id, 2);
    assert_eq!(rows[0].author.as_deref(), Some("Avery Author"));

    assert!(!update_review_requests(&db, &org, Some(&after), &after, &complete).changed());
    let voted = [review(1, 0), review(2, 5), review(3, 10)];
    let update = update_review_requests(&db, &org, Some(&after), &voted, &complete);
    assert_eq!((update.added, update.resolved), (0, 1));
    assert!(open_ids(&db).is_empty());
}

#[test]
fn nothing_is_added_without_a_baseline() {
    let (db, org, _file) = setup();
    assert!(!update_review_requests(&db, &org, None, &[review(1, 0)], &[]).changed());
}

#[test]
fn a_missing_pr_finishes_only_after_a_complete_fetch_and_comes_back_when_asked_again() {
    let (db, org, _file) = setup();
    let complete = ["p1".to_string()];
    let asked = [review(2, 0)];
    update_review_requests(&db, &org, Some(&[]), &asked, &complete);
    assert!(!update_review_requests(&db, &org, Some(&asked), &[], &[]).changed());
    let update = update_review_requests(&db, &org, Some(&asked), &[], &complete);
    assert_eq!(update.resolved, 1);

    let update = update_review_requests(&db, &org, Some(&[]), &asked, &complete);
    assert_eq!(update.added, 1);
    assert_eq!(open_ids(&db), [2]);
}

#[tokio::test]
async fn an_item_someone_else_assigned_waits_until_it_leaves_the_user() {
    let (db, org, _file) = setup();
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path("/_apis/wit/workitemsbatch"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "value": [
            { "id": 2, "fields": { "System.ChangedBy": { "displayName": "Frank Lee", "id": "frank" } } },
            { "id": 3, "fields": { "System.ChangedBy": { "displayName": "Me", "id": ME.to_uppercase() } } },
        ]})))
        .expect(1)
        .mount(&server)
        .await;
    let client = client_for(&server);
    let budget: SyncBudget = Arc::new(Semaphore::new(2));
    let before = [work_item(1)];
    let after = [work_item(1), work_item(2), work_item(3)];
    let update =
        update_assigned_work_items(&db, &client, &org, &budget, Some(&before), &after).await;
    assert_eq!((update.added, update.resolved), (1, 0));
    let rows = open(&db);
    assert_eq!(
        (rows[0].kind.as_str(), rows[0].subject_id),
        ("wi_assigned", 2)
    );
    assert_eq!(rows[0].author.as_deref(), Some("Frank Lee"));

    // Reassigned or completed: it is no longer in the list. No request is needed.
    let update =
        update_assigned_work_items(&db, &client, &org, &budget, Some(&after), &before).await;
    assert_eq!((update.added, update.resolved), (0, 1));
}

#[tokio::test]
async fn an_assignment_is_listed_even_when_its_author_cannot_be_read() {
    let (db, org, _file) = setup();
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .respond_with(ResponseTemplate::new(400))
        .mount(&server)
        .await;
    let client = client_for(&server);
    let budget: SyncBudget = Arc::new(Semaphore::new(2));
    let update =
        update_assigned_work_items(&db, &client, &org, &budget, Some(&[]), &[work_item(2)]).await;
    assert_eq!(update.added, 1);
    assert_eq!(open(&db)[0].author, None);
}
