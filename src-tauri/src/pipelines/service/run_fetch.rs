//! Fetches one run and its timeline together, so opening a run waits for the
//! slower of the two requests instead of their sum.

use azdo_client::{AdoClient, Build, Timeline};

use crate::error::Result;

/// The run, its timeline, and whether the timeline could not be fetched.
pub(super) async fn fetch_run(
    client: &AdoClient,
    project_id: &str,
    build_id: i64,
) -> Result<(Build, Timeline, bool)> {
    let (build, mut timeline) = tokio::join!(
        client.get_build(project_id, build_id),
        client.get_build_timeline(project_id, build_id)
    );
    let build = build?;
    // The run finished between the two answers: the screen stops polling a
    // finished run, so it must not keep a timeline from before the end.
    if is_completed(build.status.as_deref()) && timeline.as_ref().is_ok_and(has_running_step) {
        timeline = client.get_build_timeline(project_id, build_id).await;
    }
    Ok(match timeline {
        Ok(timeline) => (build, timeline, false),
        Err(error) => {
            tracing::warn!(
                project = %project_id,
                build_id,
                %error,
                "failed to fetch pipeline timeline"
            );
            (build, Timeline { records: vec![] }, true)
        }
    })
}

fn is_completed(state: Option<&str>) -> bool {
    state.is_some_and(|state| state.eq_ignore_ascii_case("completed"))
}

fn has_running_step(timeline: &Timeline) -> bool {
    timeline.records.iter().any(|record| {
        record
            .state
            .as_deref()
            .is_some_and(|state| state.eq_ignore_ascii_case("inProgress"))
    })
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;
    use std::time::{Duration, Instant};

    use azdo_client::PatProvider;
    use serde_json::json;
    use wiremock::matchers::path;
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;

    const BUILD: &str = "/proj/_apis/build/builds/7";
    const TIMELINE: &str = "/proj/_apis/build/builds/7/Timeline";

    fn client(server: &MockServer) -> AdoClient {
        AdoClient::new("contoso", Arc::new(PatProvider::new("pat")))
            .unwrap()
            .with_base_url(format!("{}/", server.uri()).parse().unwrap())
    }

    fn timeline(state: &str) -> ResponseTemplate {
        ResponseTemplate::new(200).set_body_json(json!({
            "records": [{ "id": "a", "state": state }]
        }))
    }

    fn build(status: &str) -> ResponseTemplate {
        ResponseTemplate::new(200).set_body_json(json!({ "id": 7, "status": status }))
    }

    #[tokio::test]
    async fn run_and_timeline_are_requested_together() {
        let server = MockServer::start().await;
        let delay = Duration::from_millis(400);
        Mock::given(path(BUILD))
            .respond_with(build("inProgress").set_delay(delay))
            .expect(1)
            .mount(&server)
            .await;
        Mock::given(path(TIMELINE))
            .respond_with(timeline("inProgress").set_delay(delay))
            .expect(1)
            .mount(&server)
            .await;

        let started = Instant::now();
        let (_, timeline, unavailable) = fetch_run(&client(&server), "proj", 7).await.unwrap();

        assert!(started.elapsed() < delay * 2, "{:?}", started.elapsed());
        assert_eq!(timeline.records.len(), 1);
        assert!(!unavailable);
    }

    #[tokio::test]
    async fn timeline_from_before_the_run_finished_is_fetched_again() {
        let server = MockServer::start().await;
        Mock::given(path(BUILD))
            .respond_with(build("completed"))
            .mount(&server)
            .await;
        Mock::given(path(TIMELINE))
            .respond_with(timeline("inProgress"))
            .up_to_n_times(1)
            .mount(&server)
            .await;
        Mock::given(path(TIMELINE))
            .respond_with(timeline("completed"))
            .mount(&server)
            .await;

        let (_, timeline, _) = fetch_run(&client(&server), "proj", 7).await.unwrap();

        assert_eq!(timeline.records[0].state.as_deref(), Some("completed"));
    }

    #[tokio::test]
    async fn a_missing_timeline_still_shows_the_run() {
        let server = MockServer::start().await;
        Mock::given(path(BUILD))
            .respond_with(build("completed"))
            .mount(&server)
            .await;
        Mock::given(path(TIMELINE))
            .respond_with(ResponseTemplate::new(404))
            .mount(&server)
            .await;

        let (build, timeline, unavailable) = fetch_run(&client(&server), "proj", 7).await.unwrap();

        assert_eq!(build.id, 7);
        assert!(timeline.records.is_empty() && unavailable);
    }
}
