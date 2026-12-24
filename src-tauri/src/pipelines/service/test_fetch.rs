use azdo_client::{AdoClient, TestCaseResult, TestRun};
use futures_util::{stream, StreamExt};

use crate::error::Result;

/// Failed tests listed per build; more are reported as `truncated`.
const MAX_FAILED_TESTS: u32 = 100;
/// Test runs read at a time. A build that tests in many jobs has a run for each.
const PARALLEL_RUNS: usize = 4;

/// The failed tests of each run, in the order of the runs, until there are
/// `MAX_FAILED_TESTS`. Runs without failures and those past the limit get an
/// empty list.
pub(super) async fn failed_by_run(
    client: &AdoClient,
    project_id: &str,
    runs: &[TestRun],
) -> Result<Vec<Vec<TestCaseResult>>> {
    let mut failed: Vec<Vec<TestCaseResult>> = runs.iter().map(|_| Vec::new()).collect();
    let with_failures: Vec<(usize, i64)> = runs
        .iter()
        .enumerate()
        .filter(|(_, run)| run.failed_tests() != 0)
        .map(|(index, run)| (index, run.id))
        .collect();
    let mut answers = stream::iter(with_failures)
        .map(|(index, run_id)| async move {
            let results = client
                .list_failed_test_results(project_id, run_id, MAX_FAILED_TESTS)
                .await;
            (index, results)
        })
        .buffered(PARALLEL_RUNS);
    let mut remaining = MAX_FAILED_TESTS as usize;
    while remaining > 0 {
        let Some((index, results)) = answers.next().await else {
            break;
        };
        let mut results = results?;
        results.truncate(remaining);
        remaining -= results.len();
        failed[index] = results;
    }
    Ok(failed)
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;
    use std::time::{Duration, Instant};

    use azdo_client::PatProvider;
    use serde_json::json;
    use url::Url;
    use wiremock::matchers::{method, path};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;

    /// Test runs numbered from 1 with these many failures; each answers after 100 ms.
    async fn build(failures: &[usize]) -> (MockServer, AdoClient, Vec<TestRun>) {
        let server = MockServer::start().await;
        let mut runs = Vec::new();
        for (index, count) in failures.iter().enumerate() {
            let id = index + 1;
            let run = json!({
                "id": id, "name": format!("Run {id}"), "totalTests": 200,
                "runStatistics": [{"outcome": "Failed", "count": count}]
            });
            runs.push(serde_json::from_value(run).unwrap());
            let tests: Vec<_> = (0..*count)
                .map(|n| json!({ "testCaseTitle": format!("{id}.{n}") }))
                .collect();
            Mock::given(method("GET"))
                .and(path(format!("/p/_apis/test/runs/{id}/results")))
                .respond_with(
                    ResponseTemplate::new(200)
                        .set_body_json(json!({ "value": tests }))
                        .set_delay(Duration::from_millis(100)),
                )
                .mount(&server)
                .await;
        }
        let client = AdoClient::new("org", Arc::new(PatProvider::new("test")))
            .unwrap()
            .with_base_url(Url::parse(&format!("{}/", server.uri())).unwrap());
        (server, client, runs)
    }

    // Only this path: servers are reused, and another test may have left a request behind.
    async fn reads(server: &MockServer) -> usize {
        let requests = server.received_requests().await.unwrap();
        requests
            .iter()
            .filter(|r| r.url.path().starts_with("/p/_apis/test/runs/"))
            .count()
    }

    #[tokio::test]
    async fn reads_several_runs_at_once_and_skips_those_without_failures() {
        let (server, client, runs) = build(&[2, 0, 1, 3, 1]).await;
        let started = Instant::now();
        let failed = failed_by_run(&client, "p", &runs).await.unwrap();
        assert!(started.elapsed() < Duration::from_millis(300));
        assert_eq!(
            failed.iter().map(Vec::len).collect::<Vec<_>>(),
            [2, 0, 1, 3, 1]
        );
        assert_eq!(failed[3][0].test_case_title.as_deref(), Some("4.0"));
        assert_eq!(reads(&server).await, 4);
    }

    #[tokio::test]
    async fn lists_the_first_hundred_failures_and_reads_no_further() {
        let (server, client, runs) = build(&[60, 60, 5, 5, 5, 5, 5, 5]).await;
        let failed = failed_by_run(&client, "p", &runs).await.unwrap();
        assert_eq!(
            failed.iter().map(Vec::len).collect::<Vec<_>>(),
            [60, 40, 0, 0, 0, 0, 0, 0]
        );
        assert!(reads(&server).await <= 5);
    }
}
