use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use azdo_client::{AdoClient, GitIteration};
use tokio::sync::OnceCell;

use super::PrLocator;

type Key = (Option<String>, String, i64);
type Request = Arc<OnceCell<Vec<GitIteration>>>;

/// Opening a pull request reads its threads, changed files and pushes at the
/// same time, and each needs the list of iterations. Whoever asks while the
/// list is on its way waits for the same answer. Nothing is kept afterwards, so
/// a later read always sees a new push.
#[derive(Debug, Clone, Default)]
pub(super) struct IterationRequests(Arc<Mutex<HashMap<Key, Request>>>);

impl IterationRequests {
    pub(super) async fn list(
        &self,
        client: &AdoClient,
        pr: &PrLocator,
    ) -> azdo_client::Result<Vec<GitIteration>> {
        let key = (
            pr.organization_id.clone(),
            pr.repository_id.clone(),
            pr.pull_request_id,
        );
        let request = self.lock().entry(key.clone()).or_default().clone();
        // After a failure the next one waiting sends its own request.
        let result = request
            .get_or_try_init(|| {
                client.list_pull_request_iterations(
                    &pr.project_id,
                    &pr.repository_id,
                    pr.pull_request_id,
                )
            })
            .await
            .cloned();
        let mut requests = self.lock();
        if requests
            .get(&key)
            .is_some_and(|current| Arc::ptr_eq(current, &request))
        {
            requests.remove(&key);
        }
        result
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<Key, Request>> {
        self.0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use azdo_client::PatProvider;
    use url::Url;
    use wiremock::matchers::{method, path};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;

    fn test_client(server: &MockServer) -> AdoClient {
        AdoClient::new("testorg", Arc::new(PatProvider::new("test-pat")))
            .unwrap()
            .with_base_url(Url::parse(&format!("{}/", server.uri())).unwrap())
    }

    fn locator(id: i64) -> PrLocator {
        PrLocator {
            organization_id: Some("org".into()),
            project_id: "project-1".into(),
            repository_id: "repo-1".into(),
            pull_request_id: id,
        }
    }

    fn iterations_of(id: i64) -> wiremock::MockBuilder {
        Mock::given(method("GET")).and(path(format!(
            "/project-1/_apis/git/repositories/repo-1/pullRequests/{id}/iterations"
        )))
    }

    fn pushes(count: i64) -> ResponseTemplate {
        let value: Vec<_> = (1..=count)
            .map(|id| serde_json::json!({ "id": id }))
            .collect();
        ResponseTemplate::new(200).set_body_json(serde_json::json!({ "value": value }))
    }

    #[tokio::test]
    async fn readers_at_the_same_time_share_one_request_and_later_ones_send_their_own() {
        let server = MockServer::start().await;
        iterations_of(42)
            .respond_with(pushes(1).set_delay(Duration::from_millis(200)))
            .up_to_n_times(1)
            .mount(&server)
            .await;
        iterations_of(42)
            .respond_with(pushes(2))
            .mount(&server)
            .await;
        iterations_of(7)
            .respond_with(pushes(3))
            .mount(&server)
            .await;
        let client = test_client(&server);
        let requests = IterationRequests::default();
        let (pr, other) = (locator(42), locator(7));

        let (first, second, third) = tokio::join!(
            requests.list(&client, &pr),
            requests.list(&client, &pr),
            requests.list(&client, &other),
        );
        assert_eq!(first.unwrap().len(), 1);
        assert_eq!(second.unwrap().len(), 1);
        assert_eq!(third.unwrap().len(), 3);
        assert_eq!(server.received_requests().await.unwrap().len(), 2);

        // A push made since then is seen.
        assert_eq!(requests.list(&client, &pr).await.unwrap().len(), 2);
        assert!(requests.lock().is_empty());
    }

    #[tokio::test]
    async fn a_failed_request_is_not_handed_to_the_next_reader() {
        let server = MockServer::start().await;
        iterations_of(42)
            .respond_with(ResponseTemplate::new(404).set_delay(Duration::from_millis(100)))
            .up_to_n_times(1)
            .mount(&server)
            .await;
        iterations_of(42)
            .respond_with(pushes(1))
            .mount(&server)
            .await;
        let client = test_client(&server);
        let requests = IterationRequests::default();
        let pr = locator(42);
        let (first, second) =
            tokio::join!(requests.list(&client, &pr), requests.list(&client, &pr));
        assert_eq!(u8::from(first.is_ok()) + u8::from(second.is_ok()), 1);
        assert_eq!(requests.list(&client, &pr).await.unwrap().len(), 1);
        assert!(requests.lock().is_empty());
    }
}
