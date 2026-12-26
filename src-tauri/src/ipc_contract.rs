use std::path::Path;

use serde_json::{json, Value};

use crate::db::AppDatabase;
use crate::pipelines::PipelineRunSummary;
use crate::prs::{MyCreatedPullRequestSummary, MyCreatedPullRequestsResult};
use crate::work_items::{CachedWorkItemQueryResult, WorkItemCustomField, WorkItemSummary};

const ORG: &str = "fixture-org";
const PROJECT: &str = "fixture-project";
const PROJECT_NAME: &str = "Platform";
const TIMESTAMP: &str = "2026-10-01T12:00:00Z";

#[test]
fn ipc_response_contract() {
    let directory = tempfile::tempdir().unwrap();
    let db = AppDatabase::new(directory.path().join("test.sqlite3"));
    db.initialize().unwrap();
    let settings = db.get_app_settings().unwrap();

    let pull_requests = MyCreatedPullRequestsResult {
        pull_requests: vec![MyCreatedPullRequestSummary {
            organization_id: ORG.into(),
            project_id: PROJECT.into(),
            project_name: PROJECT_NAME.into(),
            repository_id: "fixture-repo".into(),
            repository_name: "Service".into(),
            pull_request_id: 101,
            title: "Add a release check".into(),
            creation_date: TIMESTAMP.into(),
            source_ref_name: "feature".into(),
            target_ref_name: "main".into(),
            web_url: None,
            is_draft: false,
            approvals: 1,
            reviewer_count: 2,
            ready_to_merge: false,
            merge_status: None,
            ci_status: None,
            ci_context: None,
            ci_check_count: 0,
        }],
        warnings: Vec::new(),
    };

    let work_item = WorkItemSummary {
        organization_id: ORG.into(),
        project_id: PROJECT.into(),
        project_name: PROJECT_NAME.into(),
        id: 121,
        title: "Update the release process".into(),
        work_item_type: Some("Task".into()),
        state: Some("Active".into()),
        assigned_to: None,
        assigned_to_unique_name: None,
        changed_date: Some(TIMESTAMP.into()),
        web_url: None,
        tags: Some("release; docs".into()),
        extra_fields: vec![WorkItemCustomField {
            reference_name: "Custom.Risk".into(),
            value: Some("Low".into()),
        }],
        depth: Some(1),
        has_active_pull_request: true,
        has_draft_pull_request: false,
        pull_request_ids: vec![101],
    };

    let pipeline = PipelineRunSummary {
        organization_id: ORG.into(),
        project_id: PROJECT.into(),
        project_name: PROJECT_NAME.into(),
        build_id: 42,
        build_number: Some("20261001.1".into()),
        definition_id: Some(4),
        definition_name: Some("CI".into()),
        status: Some("completed".into()),
        result: Some("failed".into()),
        source_branch: Some("refs/heads/main".into()),
        reason: None,
        requested_for: None,
        queue_time: None,
        start_time: Some(TIMESTAMP.into()),
        finish_time: Some(TIMESTAMP.into()),
        web_url: "https://dev.azure.com/fixture-org/Platform/_build/results?buildId=42".into(),
    };

    let cached_view = CachedWorkItemQueryResult {
        items: serde_json::to_value([&work_item]).unwrap(),
        fetched_at: TIMESTAMP.into(),
    };

    let actual = json!({
        "get_app_settings": settings,
        "list_my_created_pull_requests": pull_requests,
        "get_cached_work_item_query": cached_view,
        "run_work_item_query": [work_item],
        "list_pipeline_runs": [pipeline],
    });
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../tests/fixtures/ipc-responses.json");
    // Use this only after reviewing an intentional IPC response change.
    if std::env::var("DEVDECK_UPDATE_IPC_FIXTURE").as_deref() == Ok("1") {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        let formatted = serde_json::to_string_pretty(&actual).unwrap();
        std::fs::write(&path, formatted + "\n").unwrap();
    }
    let expected: Value = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    assert_eq!(
        actual, expected,
        "IPC response changed. Review the frontend schema, then regenerate with DEVDECK_UPDATE_IPC_FIXTURE=1."
    );
}
