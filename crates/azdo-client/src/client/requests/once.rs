use serde::de::DeserializeOwned;
use serde::Serialize;

use super::{join_api_path, AdoClient, Result};
use crate::client::helpers::read_bounded_bytes;

impl AdoClient {
    /// PATCH whose body is not safe to apply twice (a JSON Patch that appends
    /// to or removes from a list by index), so an ambiguous 5xx or timeout is
    /// not retried: the first attempt may already have been applied.
    pub(crate) async fn patch_json_once<B: Serialize + ?Sized, T: DeserializeOwned>(
        &self,
        path: &str,
        query: &[(&str, &str)],
        content_type: &str,
        body: &B,
    ) -> Result<T> {
        self.patch_json_with(path, query, content_type, body, false)
            .await
    }

    /// Non-idempotent POST whose response body is not needed: nothing (204 No
    /// Content) or any JSON. Something else, such as an HTML error page, means
    /// that the request did not reach the API.
    pub(crate) async fn post_json_ignoring_body<B: Serialize + ?Sized>(
        &self,
        path: &str,
        query: &[(&str, &str)],
        body: &B,
    ) -> Result<()> {
        let url = join_api_path(&self.base_url, path)?;
        self.send_with_retry(
            "POST",
            path,
            false,
            || self.http.post(url.clone()).query(query).json(body),
            |resp| async move {
                let bytes = read_bounded_bytes(resp, 32 * 1024 * 1024).await?;
                if !bytes.is_empty() {
                    serde_json::from_slice::<serde::de::IgnoredAny>(&bytes)?;
                }
                Ok(())
            },
        )
        .await
    }
}
