use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use url::Url;

use crate::auth::AdoCredentialProvider;
use crate::error::{AdoError, Result};

mod helpers;
pub use helpers::encode_path_segment;
mod requests;
mod throttle;

#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_auth_refresh;
#[cfg(test)]
mod tests_read_post;
#[cfg(test)]
mod tests_request_count;

#[derive(Debug, Clone, Copy)]
pub struct RetryPolicy {
    pub max_attempts: usize,
    pub base_delay: Duration,
    pub max_delay: Duration,
    pub retry_after_cap: Duration,
}

impl RetryPolicy {
    pub fn no_retries() -> Self {
        Self {
            max_attempts: 1,
            base_delay: Duration::ZERO,
            max_delay: Duration::ZERO,
            retry_after_cap: Duration::ZERO,
        }
    }

    pub(crate) fn attempts(self) -> usize {
        self.max_attempts.max(1)
    }

    pub(crate) fn backoff_delay(self, attempt: usize) -> Duration {
        let multiplier = 1_u32
            .checked_shl(attempt.saturating_sub(1) as u32)
            .unwrap_or(u32::MAX);
        self.base_delay
            .saturating_mul(multiplier)
            .min(self.max_delay)
    }

    pub(crate) fn capped_retry_after(self, retry_after: Duration) -> Duration {
        retry_after.min(self.retry_after_cap)
    }
}

impl Default for RetryPolicy {
    fn default() -> Self {
        Self {
            max_attempts: 3,
            base_delay: Duration::from_millis(250),
            max_delay: Duration::from_secs(2),
            retry_after_cap: Duration::from_secs(5),
        }
    }
}

#[derive(Clone)]
pub struct AdoClient {
    pub(crate) http: reqwest::Client,
    pub(crate) base_url: Url,
    pub(crate) auth: Arc<dyn AdoCredentialProvider>,
    pub(crate) retry_policy: RetryPolicy,
    sent: Arc<AtomicUsize>,
}

#[derive(Debug, Clone)]
pub struct BinaryResponse {
    pub bytes: Vec<u8>,
    pub content_type: Option<String>,
}

impl AdoClient {
    pub fn new(organization: &str, auth: Arc<dyn AdoCredentialProvider>) -> Result<Self> {
        let organization = organization.trim();
        if organization.is_empty()
            || matches!(organization, "." | "..")
            || organization.chars().any(|ch| {
                ch.is_whitespace()
                    || ch.is_control()
                    || matches!(ch, '/' | '\\' | '?' | '#' | '%' | ':')
            })
        {
            return Err(AdoError::Auth(format!(
                "invalid organization name: {organization}"
            )));
        }
        static SHARED_HTTP: OnceLock<reqwest::Client> = OnceLock::new();
        let http = match SHARED_HTTP.get() {
            Some(client) => client.clone(),
            None => {
                let built = reqwest::Client::builder()
                    .connect_timeout(Duration::from_secs(10))
                    .timeout(Duration::from_secs(30))
                    .user_agent(format!("DevDeck/{}", env!("CARGO_PKG_VERSION")))
                    .build()?;
                SHARED_HTTP.set(built.clone()).ok();
                built
            }
        };
        let base_url = Url::parse(&format!("https://dev.azure.com/{organization}/"))
            .map_err(|e| AdoError::Auth(format!("invalid organization: {e}")))?;
        Ok(Self {
            http,
            base_url,
            auth,
            retry_policy: RetryPolicy::default(),
            sent: Arc::default(),
        })
    }

    /// HTTP requests sent so far, retries included. Clones share the count.
    pub fn request_count(&self) -> usize {
        self.sent.load(Ordering::Relaxed)
    }

    /// Sends one attempt with its `Authorization` header, and counts it.
    pub(crate) async fn send_once(
        &self,
        request: reqwest::RequestBuilder,
        auth: &str,
    ) -> reqwest::Result<reqwest::Response> {
        self.sent.fetch_add(1, Ordering::Relaxed);
        request.header("Authorization", auth).send().await
    }

    pub fn with_base_url(mut self, url: Url) -> Self {
        self.base_url = url;
        self
    }

    pub fn with_retry_policy(mut self, retry_policy: RetryPolicy) -> Self {
        self.retry_policy = retry_policy;
        self
    }
}
