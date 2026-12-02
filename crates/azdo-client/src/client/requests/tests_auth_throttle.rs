use std::cell::Cell;
use std::future::Future;
use std::sync::Arc;
use std::task::{Context, Waker};

use tokio::sync::Notify;

use crate::auth::AdoCredentialProvider;

use super::*;

#[derive(Default)]
struct WaitingCredential {
    ready: Notify,
}

#[async_trait::async_trait]
impl AdoCredentialProvider for WaitingCredential {
    async fn auth_header_value(&self) -> Result<String> {
        self.ready.notified().await;
        Ok("Bearer test-token".into())
    }
}

#[tokio::test]
async fn cooldown_can_start_while_a_request_is_waiting_for_credentials() {
    let auth = Arc::new(WaitingCredential::default());
    let client = AdoClient::new("audit", auth.clone())
        .unwrap()
        .with_base_url(Url::parse("https://audit-auth-wait.invalid/").unwrap());
    let gate = Gate::for_url(&client.base_url);
    let prepared = Cell::new(false);
    let mut request = std::pin::pin!(client.send_with_retry(
        "GET",
        "test",
        true,
        || {
            prepared.set(true);
            client.http.get("relative-url")
        },
        |_| async { Ok(()) },
    ));
    let mut context = Context::from_waker(Waker::noop());
    assert!(request.as_mut().poll(&mut context).is_pending());

    gate.pause_for(Duration::from_secs(10));
    auth.ready.notify_one();
    let _ = request.as_mut().poll(&mut context);
    assert!(!prepared.get());
}
