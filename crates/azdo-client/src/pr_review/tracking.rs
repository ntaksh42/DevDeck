//! Threads and the pull request version their line numbers belong to.

use serde_json::{json, Value};

use crate::client::AdoClient;
use crate::error::Result;
use crate::git::ListResponse;

use super::types::{GitThread, NewThreadContext};

/// The `threadContext` of a new thread and, when the compared versions are
/// known, its `pullRequestThreadContext`.
pub(super) fn thread_context_json(context: &NewThreadContext) -> (Value, Option<Value>) {
    let mut anchor = json!({ "filePath": context.file_path });
    let mut side = |name: &str, line: Option<i64>, end: Option<i64>, offsets: [Option<i64>; 2]| {
        let Some(line) = line else { return };
        let start_offset = offsets[0].unwrap_or(1).max(1);
        let end_offset = offsets[1].unwrap_or(start_offset).max(1);
        anchor[format!("{name}FileStart")] = json!({ "line": line, "offset": start_offset });
        anchor[format!("{name}FileEnd")] =
            json!({ "line": end.unwrap_or(line).max(line), "offset": end_offset });
    };
    side(
        "right",
        context.right_line,
        context.right_line_end,
        [context.right_offset, context.right_offset_end],
    );
    side(
        "left",
        context.left_line,
        context.left_line_end,
        [context.left_offset, context.left_offset_end],
    );
    let version = context.iteration.map(|version| {
        // Equal iterations mean "against the pull request's base".
        let first = if version.compare_to > 0 {
            version.compare_to
        } else {
            version.iteration_id
        };
        json!({
            "changeTrackingId": version.change_tracking_id,
            "iterationContext": {
                "firstComparingIteration": first,
                "secondComparingIteration": version.iteration_id,
            }
        })
    });
    (anchor, version)
}

impl AdoClient {
    /// Threads with their lines moved to where they are in `iteration_id`
    /// (compared against the pull request's base).
    pub async fn list_pull_request_threads_at(
        &self,
        project_id: &str,
        repository_id: &str,
        pull_request_id: i64,
        iteration_id: i64,
    ) -> Result<Vec<GitThread>> {
        let path = format!(
            "{project_id}/_apis/git/repositories/{repository_id}/pullRequests/{pull_request_id}/threads"
        );
        let iteration = iteration_id.to_string();
        let response: ListResponse<GitThread> = self
            .get_json(
                &path,
                &[
                    ("api-version", "7.1-preview"),
                    ("$iteration", &iteration),
                    ("$baseIteration", &iteration),
                ],
            )
            .await?;
        Ok(response.value)
    }
}
