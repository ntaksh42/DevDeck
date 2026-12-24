//! What a work item sync does with rows its own snapshot says nothing reliable
//! about: edits made in the app while it was fetching, and projects that are
//! gone. Also covers PR marks in organizations with many active PRs.

use std::sync::Arc;
use std::time::Duration;

use serde_json::json;
use wiremock::matchers::{method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

use super::super::*;
use super::test_client;
use crate::db::{CachedPr, OrganizationDraft};

const CHANGED: &str = "2026-05-24T00:00:00Z";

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
            authenticated_user_unique_name: Some("me@example.com".into()),
            provider_kind: "azdo".into(),
        })
        .unwrap();
    (db, org, file)
}

fn item(id: i64, project_id: &str, state: &str, changed: &str, assignee: &str) -> CachedWorkItem {
    CachedWorkItem {
        org_id: "contoso".into(),
        project_id: project_id.into(),
        project_name: project_id.into(),
        id,
        title: format!("Item {id}"),
        work_item_type: Some("Task".into()),
        state: Some(state.into()),
        assigned_to: Some(assignee.into()),
        assigned_to_unique_name: Some(assignee.into()),
        changed_date: Some(changed.into()),
        web_url: None,
        tags: None,
    }
}

async fn mount_items(server: &MockServer, ids: &[i64], delay: Duration) {
    Mock::given(method("GET"))
        .and(path("/_apis/projects"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "value": [{ "id": "project-1", "name": "project-1" }]
        })))
        .mount(server)
        .await;
    let refs: Vec<_> = ids.iter().map(|id| json!({ "id": id })).collect();
    Mock::given(method("POST"))
        .and(path("/project-1/_apis/wit/wiql"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "workItems": refs })))
        .mount(server)
        .await;
    let rows: Vec<_> = ids
        .iter()
        .map(|id| {
            json!({ "id": id, "fields": {
                "System.Title": format!("Item {id}"),
                "System.WorkItemType": "Task",
                "System.State": "Active",
                "System.AssignedTo": { "displayName": "Me", "uniqueName": "me@example.com" },
                "System.ChangedDate": CHANGED,
            }})
        })
        .collect();
    Mock::given(method("POST"))
        .and(path("/project-1/_apis/wit/workitemsbatch"))
        .respond_with(
            ResponseTemplate::new(200)
                .set_body_json(json!({ "value": rows }))
                .set_delay(delay),
        )
        .mount(server)
        .await;
}

async fn sync(db: &AppDatabase, org: &Organization, server: &MockServer) {
    let client = test_client(server).await;
    let projects = client.list_projects().await.unwrap();
    let budget: crate::sync::SyncBudget = Arc::new(tokio::sync::Semaphore::new(8));
    sync_work_items_for_org(db, &client, org, &projects, &budget)
        .await
        .unwrap();
}

#[tokio::test]
async fn a_sync_in_flight_does_not_undo_work_item_edits() {
    let server = MockServer::start().await;
    mount_items(&server, &[1, 2, 3], Duration::from_millis(600)).await;
    let (db, org, _file) = setup();
    let later = "2026-05-25T00:00:00Z";
    let me = "me@example.com";
    let edit = async {
        tokio::time::sleep(Duration::from_millis(200)).await;
        // 1 is resolved, 2 is handed to someone else and 4 is created.
        db.apply_work_item_updates(
            &[
                item(1, "project-1", "Resolved", later, me),
                item(2, "project-1", "Active", later, "other@example.com"),
            ],
            Some(me),
        )
        .unwrap();
        db.cache_created_work_item(&item(4, "project-1", "New", later, me), Some(me))
            .unwrap();
    };
    let seed: Vec<_> = (1..=3)
        .map(|id| item(id, "project-1", "Active", CHANGED, me))
        .collect();
    db.replace_work_items(&org.id, &["project-1"], &seed, &seed)
        .unwrap();
    tokio::join!(sync(&db, &org, &server), edit);

    let states = |rows: Vec<CachedWorkItem>| {
        let mut rows: Vec<_> = rows
            .into_iter()
            .map(|row| (row.id, row.state.unwrap()))
            .collect();
        rows.sort();
        rows
    };
    let mine = states(db.list_my_work_items(&org.id).unwrap());
    let expected = |rows: &[(i64, &str)]| -> Vec<(i64, String)> {
        rows.iter().map(|(id, s)| (*id, s.to_string())).collect()
    };
    assert_eq!(
        mine,
        expected(&[(1, "Resolved"), (3, "Active"), (4, "New")])
    );
    let all = db
        .search_work_items(&org.id, None, None, None, None)
        .unwrap();
    assert_eq!(
        all.iter()
            .find(|row| row.id == 2)
            .unwrap()
            .assigned_to_unique_name
            .as_deref(),
        Some("other@example.com")
    );
    assert_eq!(
        states(all),
        expected(&[(1, "Resolved"), (2, "Active"), (3, "Active"), (4, "New")])
    );
}

#[tokio::test]
async fn work_items_of_a_project_that_is_gone_leave_the_cache() {
    let server = MockServer::start().await;
    mount_items(&server, &[1], Duration::ZERO).await;
    let (db, org, _file) = setup();
    let gone = [item(9, "project-gone", "Active", CHANGED, "me@example.com")];
    db.replace_work_items(&org.id, &["project-gone"], &gone, &gone)
        .unwrap();
    sync(&db, &org, &server).await;
    let ids = |rows: Vec<CachedWorkItem>| rows.iter().map(|row| row.id).collect::<Vec<_>>();
    assert_eq!(ids(db.list_my_work_items(&org.id).unwrap()), [1]);
    let all = db
        .search_work_items(&org.id, None, None, None, None)
        .unwrap();
    assert_eq!(ids(all), [1]);
}

#[test]
fn an_active_pr_behind_500_newer_ones_still_marks_its_work_item() {
    let (db, org, _file) = setup();
    let prs: Vec<CachedPr> = (1..=502)
        .map(|id| CachedPr {
            org_id: org.id.clone(),
            project_id: "project-1".into(),
            project_name: "project-1".into(),
            repository_id: "repo-1".into(),
            repository_name: "Repo".into(),
            pull_request_id: id,
            title: format!("PR {id}"),
            status: "active".into(),
            created_by: None,
            created_by_id: None,
            creation_date: format!("2026-01-01T{id:05}"),
            source_ref_name: "feature".into(),
            target_ref_name: "main".into(),
            web_url: None,
            is_draft: id == 2,
            source_commit_id: None,
        })
        .collect();
    db.replace_pull_requests_for_projects(&org.id, &["project-1"], &prs)
        .unwrap();
    let mine = [item(7, "project-1", "Active", CHANGED, "me@example.com")];
    db.replace_work_items(&org.id, &["project-1"], &mine, &mine)
        .unwrap();
    db.save_work_item_pull_requests(&org.id, &[(7, Some(CHANGED.into()), vec![1, 2])])
        .unwrap();
    let service = WorkItemService::new(db, SecretStore);
    let rows = service
        .list_my(ListMyWorkItemsInput {
            organization_id: Some(org.id.clone()),
        })
        .unwrap();
    assert!(rows[0].has_active_pull_request);
    assert!(rows[0].has_draft_pull_request);

    let relation = WorkItemRelation {
        rel: "ArtifactLink".into(),
        url: "vstfs:///Git/PullRequestId/project-1%2Frepo-1%2F1".into(),
        attributes: Some(azdo_client::WorkItemRelationAttributes {
            name: Some("Pull Request".into()),
        }),
    };
    let links = service.resolve_pull_request_links(&org, &[relation]);
    assert_eq!(links[0].title.as_deref(), Some("PR 1"));
}
