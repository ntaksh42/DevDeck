use serde::Deserialize;

use crate::{AdoClient, GitPullRequest, PrCiState, Result};

/// Type id of the branch policy "Build" (build validation).
const BUILD_POLICY_TYPE: &str = "0609b952-1397-4640-95ec-e00a01b2c241";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Evaluation {
    status: String,
    configuration: Configuration,
    /// Depends on the policy type; a build policy names its run here.
    #[serde(default)]
    context: serde_json::Value,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EvaluationType {
    id: String,
    #[serde(default)]
    display_name: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Configuration {
    is_enabled: bool,
    is_blocking: bool,
    #[serde(default)]
    is_deleted: bool,
    #[serde(default, rename = "type")]
    policy_type: Option<EvaluationType>,
    #[serde(default)]
    settings: serde_json::Value,
}

/// One branch policy as evaluated for a pull request.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PullRequestPolicy {
    /// The name given in the branch settings, else the policy type's name.
    pub name: String,
    /// `approved` | `rejected` | `running` | `queued` | `broken`.
    pub status: String,
    pub is_blocking: bool,
    pub minimum_approver_count: Option<i64>,
    /// The run of a build validation policy; `None` until one was queued.
    pub build_id: Option<i64>,
    pub build_definition_id: Option<i64>,
}

fn applicable_policies(policies: Vec<Evaluation>) -> Vec<PullRequestPolicy> {
    policies
        .into_iter()
        .filter(|p| {
            p.configuration.is_enabled && !p.configuration.is_deleted && p.status != "notApplicable"
        })
        .map(|p| {
            let settings = &p.configuration.settings;
            let setting = |key: &str| {
                settings
                    .get(key)
                    .and_then(|value| value.as_str())
                    .map(str::trim)
                    .filter(|value| !value.is_empty())
                    .map(str::to_string)
            };
            PullRequestPolicy {
                name: setting("displayName")
                    .or_else(|| setting("defaultDisplayName"))
                    .or_else(|| setting("statusName"))
                    .or_else(|| {
                        p.configuration
                            .policy_type
                            .as_ref()
                            .and_then(|t| t.display_name.clone())
                    })
                    .unwrap_or_else(|| "Branch policy".to_string()),
                minimum_approver_count: settings
                    .get("minimumApproverCount")
                    .and_then(|value| value.as_i64()),
                is_blocking: p.configuration.is_blocking,
                build_id: p
                    .context
                    .get("buildId")
                    .and_then(|value| value.as_i64())
                    .filter(|id| *id > 0),
                build_definition_id: settings
                    .get("buildDefinitionId")
                    .and_then(|value| value.as_i64()),
                status: p.status,
            }
        })
        .collect()
}

#[derive(Deserialize)]
struct Evaluations {
    value: Vec<Evaluation>,
}

fn ready(pr: &GitPullRequest, policies: &[Evaluation]) -> bool {
    pr.status == "active"
        && !pr.is_draft.unwrap_or(false)
        && pr.merge_status.as_deref() == Some("succeeded")
        && pr.reviewers.as_ref().is_some_and(|reviewers| {
            reviewers
                .iter()
                .filter(|r| r.is_required)
                .all(|r| matches!(r.vote, 5 | 10))
        })
        && policies.iter().all(|p| {
            !p.configuration.is_enabled
                || !p.configuration.is_blocking
                || p.configuration.is_deleted
                || matches!(p.status.as_str(), "approved" | "notApplicable")
        })
}

/// Worst verdict of the build validation policies. Other policies (reviewers,
/// comments, linked work items) are not CI and do not count.
fn build_state(policies: &[Evaluation]) -> PrCiState {
    policies
        .iter()
        .filter(|p| {
            p.configuration.is_enabled
                && !p.configuration.is_deleted
                && p.configuration
                    .policy_type
                    .as_ref()
                    .is_some_and(|t| t.id.eq_ignore_ascii_case(BUILD_POLICY_TYPE))
        })
        .fold(PrCiState::None, |worst, p| {
            worst.worst(match p.status.as_str() {
                "rejected" | "broken" => PrCiState::Failed,
                "queued" | "running" => PrCiState::InProgress,
                "approved" => PrCiState::Succeeded,
                _ => PrCiState::None,
            })
        })
}

impl AdoClient {
    /// Verdict of the build validation policies on a pull request. These builds
    /// are policy evaluations, so they are missing from the PR's status checks.
    pub async fn get_pull_request_build_state(
        &self,
        project_id: &str,
        pull_request_id: i64,
    ) -> Result<PrCiState> {
        Ok(build_state(
            &self
                .list_policy_evaluations(project_id, pull_request_id)
                .await?,
        ))
    }

    /// Fresh PR state plus all applicable policy evaluations, including CI.
    /// Unknown/missing merge state never counts as mergeable.
    pub async fn is_pull_request_ready_to_merge(
        &self,
        project_id: &str,
        repository_id: &str,
        pull_request_id: i64,
    ) -> Result<bool> {
        let pr: GitPullRequest = self.get_json(
            &format!("{project_id}/_apis/git/repositories/{repository_id}/pullrequests/{pull_request_id}"),
            &[("api-version", "7.1")],
        ).await?;
        let policies = self
            .list_policy_evaluations(project_id, pull_request_id)
            .await?;
        Ok(ready(&pr, &policies))
    }

    /// Branch policies that apply to a pull request, with their current verdict.
    pub async fn list_pull_request_policies(
        &self,
        project_id: &str,
        pull_request_id: i64,
    ) -> Result<Vec<PullRequestPolicy>> {
        Ok(applicable_policies(
            self.list_policy_evaluations(project_id, pull_request_id)
                .await?,
        ))
    }

    async fn list_policy_evaluations(
        &self,
        project_id: &str,
        pull_request_id: i64,
    ) -> Result<Vec<Evaluation>> {
        let artifact = format!("vstfs:///CodeReview/CodeReviewId/{project_id}/{pull_request_id}");
        let mut policies = Vec::new();
        loop {
            let skip = policies.len().to_string();
            let page: Evaluations = self
                .get_json(
                    &format!("{project_id}/_apis/policy/evaluations"),
                    &[
                        ("artifactId", &artifact),
                        ("$top", "100"),
                        ("$skip", &skip),
                        ("api-version", "7.1-preview.1"),
                    ],
                )
                .await?;
            let done = page.value.len() < 100;
            policies.extend(page.value);
            if done {
                break;
            }
        }
        Ok(policies)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};
    use std::sync::Arc;
    use wiremock::{
        matchers::{method, path, query_param},
        Mock, MockServer, ResponseTemplate,
    };

    fn pr() -> Value {
        json!({"pullRequestId": 42, "title": "Ready", "status": "active",
            "creationDate": "2026-01-01T00:00:00Z", "sourceRefName": "refs/heads/topic",
            "targetRefName": "refs/heads/main", "isDraft": false,
            "mergeStatus": "succeeded", "reviewers": [{"id": "required", "vote": 10, "isRequired": true}]})
    }

    fn policy(status: &str, blocking: bool) -> Value {
        json!({"status": status, "configuration": {"isEnabled": true, "isBlocking": blocking}})
    }

    #[test]
    fn readiness_requires_every_gate_and_ignores_optional_policies() {
        let approved: Vec<Evaluation> =
            serde_json::from_value(json!([policy("approved", true), policy("rejected", false)]))
                .unwrap();
        let base = pr();
        assert!(ready(
            &serde_json::from_value(base.clone()).unwrap(),
            &approved
        ));
        for (field, value) in [
            ("isDraft", json!(true)),
            ("status", json!("completed")),
            ("mergeStatus", json!("conflicts")),
            ("mergeStatus", json!("queued")),
            ("mergeStatus", Value::Null),
            ("reviewers", Value::Null),
            ("reviewers", json!([{"vote": 0, "isRequired": true}])),
        ] {
            let mut blocked = base.clone();
            blocked[field] = value;
            assert!(
                !ready(&serde_json::from_value(blocked).unwrap(), &approved),
                "{field}"
            );
        }
        let pr: GitPullRequest = serde_json::from_value(base).unwrap();
        let mut suggestions = self::pr();
        suggestions["reviewers"][0]["vote"] = json!(5);
        assert!(ready(
            &serde_json::from_value(suggestions).unwrap(),
            &approved
        ));
        for status in ["queued", "running", "rejected", "broken", "unknown"] {
            let policies: Vec<Evaluation> =
                serde_json::from_value(json!([policy(status, true)])).unwrap();
            assert!(!ready(&pr, &policies));
        }
        assert!(ready(&pr, &[]));
    }

    #[test]
    fn build_state_takes_the_worst_build_policy_and_ignores_the_rest() {
        let state = |entries: &[(&str, &str)]| {
            let policies: Vec<Evaluation> = entries
                .iter()
                .map(|(type_id, status)| {
                    let mut value = policy(status, true);
                    value["configuration"]["type"] = json!({"id": type_id});
                    serde_json::from_value(value).unwrap()
                })
                .collect();
            build_state(&policies)
        };
        assert_eq!(state(&[]), PrCiState::None);
        assert_eq!(state(&[("reviewers", "rejected")]), PrCiState::None);
        assert_eq!(
            state(&[(BUILD_POLICY_TYPE, "approved")]),
            PrCiState::Succeeded
        );
        assert_eq!(
            state(&[
                (BUILD_POLICY_TYPE, "approved"),
                (BUILD_POLICY_TYPE, "running")
            ]),
            PrCiState::InProgress
        );
        assert_eq!(
            state(&[
                (BUILD_POLICY_TYPE, "rejected"),
                (BUILD_POLICY_TYPE, "running")
            ]),
            PrCiState::Failed
        );
    }

    #[tokio::test]
    async fn fetches_all_policy_pages_before_deciding() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/p/_apis/git/repositories/r/pullrequests/42"))
            .respond_with(ResponseTemplate::new(200).set_body_json(pr()))
            .mount(&server)
            .await;
        for (skip, values) in [
            ("0", vec![policy("approved", true); 100]),
            ("100", vec![policy("running", true)]),
        ] {
            Mock::given(method("GET"))
                .and(path("/p/_apis/policy/evaluations"))
                .and(query_param(
                    "artifactId",
                    "vstfs:///CodeReview/CodeReviewId/p/42",
                ))
                .and(query_param("api-version", "7.1-preview.1"))
                .and(query_param("$skip", skip))
                .respond_with(ResponseTemplate::new(200).set_body_json(json!({"value": values})))
                .expect(1)
                .mount(&server)
                .await;
        }
        let client = AdoClient::new("org", Arc::new(crate::PatProvider::new("test")))
            .unwrap()
            .with_base_url(url::Url::parse(&format!("{}/", server.uri())).unwrap());
        assert!(!client
            .is_pull_request_ready_to_merge("p", "r", 42)
            .await
            .unwrap());
    }

    #[tokio::test]
    async fn lists_applicable_policies_with_names_and_required_approvals() {
        let server = MockServer::start().await;
        let evaluation = |status: &str, enabled: bool, settings: Value| {
            json!({"status": status, "configuration": {
                "isEnabled": enabled, "isBlocking": true, "settings": settings,
                "type": {"id": "t", "displayName": "Minimum number of reviewers"}}})
        };
        Mock::given(path("/p/_apis/policy/evaluations"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({"value": [
                evaluation("rejected", true, json!({"minimumApproverCount": 2})),
                evaluation("running", true, json!({"displayName": "PR build"})),
                evaluation("notApplicable", true, json!({})),
                evaluation("rejected", false, json!({})),
            ]})))
            .mount(&server)
            .await;
        let client = AdoClient::new("org", Arc::new(crate::PatProvider::new("test")))
            .unwrap()
            .with_base_url(url::Url::parse(&format!("{}/", server.uri())).unwrap());
        let policies = client.list_pull_request_policies("p", 42).await.unwrap();
        assert_eq!(policies.len(), 2);
        assert_eq!(policies[0].name, "Minimum number of reviewers");
        assert_eq!(policies[0].minimum_approver_count, Some(2));
        assert_eq!(policies[1].name, "PR build");
        assert_eq!(policies[1].status, "running");
    }

    #[test]
    fn a_build_policy_names_its_run() {
        let build = |context: Value| {
            let mut value = policy("rejected", true);
            value["configuration"]["settings"] = json!({"buildDefinitionId": 7});
            value["context"] = context;
            let policies = vec![serde_json::from_value(value).unwrap()];
            let policy = applicable_policies(policies).remove(0);
            (policy.build_id, policy.build_definition_id)
        };
        assert_eq!(build(json!({"buildId": 123})), (Some(123), Some(7)));
        assert_eq!(build(json!({"buildId": 0})), (None, Some(7)));
        assert_eq!(build(Value::Null), (None, Some(7)));
    }

    #[tokio::test]
    async fn policy_permission_failure_is_not_treated_as_no_policies() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/p/_apis/git/repositories/r/pullrequests/42"))
            .respond_with(ResponseTemplate::new(200).set_body_json(pr()))
            .mount(&server)
            .await;
        Mock::given(path("/p/_apis/policy/evaluations"))
            .respond_with(ResponseTemplate::new(403))
            .mount(&server)
            .await;
        let client = AdoClient::new("org", Arc::new(crate::PatProvider::new("test")))
            .unwrap()
            .with_base_url(url::Url::parse(&format!("{}/", server.uri())).unwrap());
        assert!(client
            .is_pull_request_ready_to_merge("p", "r", 42)
            .await
            .is_err());
    }
}
