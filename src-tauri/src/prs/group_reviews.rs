//! Reviews assigned to a group/team the user belongs to.
//!
//! Azure DevOps' `searchCriteria.reviewerId` filter only matches a PR when the
//! identity is a direct reviewer, so My Reviews would silently miss PRs whose
//! review was requested from a team. Those PRs are found by matching the
//! reviewers of the already-fetched active PRs against the user's group ids.

use std::collections::{HashMap, HashSet};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use azdo_client::AdoClient;

use crate::db::{AppDatabase, CachedPr, CachedReviewPr, Organization};
use crate::shared_cache::SharedReviewer;

use super::util::vote_label;

/// Group membership rarely changes; refreshing hourly keeps the extra identity
/// lookups off the 5 minute sync path.
const GROUP_TTL: Duration = Duration::from_secs(60 * 60);

type Key = (u64, String, String, String);
type Entries = HashMap<Key, (Instant, Vec<String>)>;

fn entries() -> &'static Mutex<Entries> {
    static ENTRIES: OnceLock<Mutex<Entries>> = OnceLock::new();
    ENTRIES.get_or_init(Default::default)
}

/// Result of resolving the user's group memberships for one sync pass.
pub(crate) struct GroupLookup {
    pub(crate) ids: HashSet<String>,
    /// Sync-health warning when the live lookup failed.
    pub(crate) warning: Option<String>,
    /// False when the lookup failed and no earlier result was available, so the
    /// caller cannot tell group reviews apart and must not delete review rows.
    pub(crate) known: bool,
}

/// Ids of the groups `user_id` belongs to. A failed lookup falls back to the
/// last successful result (even past its TTL) so group reviews do not vanish
/// for a pass and then re-notify as new requests when the lookup recovers.
pub(crate) async fn member_group_ids(
    db: &AppDatabase,
    client: &AdoClient,
    org: &Organization,
    user_id: &str,
) -> GroupLookup {
    let key = (
        crate::cache_epoch::current(),
        db.cache_key(),
        org.id.clone(),
        user_id.to_string(),
    );
    let cached = {
        let entries = entries()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        entries
            .get(&key)
            .map(|(stored_at, ids)| (stored_at.elapsed() < GROUP_TTL, ids.clone()))
    };
    if let Some((true, ids)) = cached {
        return GroupLookup {
            ids: ids.into_iter().collect(),
            warning: None,
            known: true,
        };
    }
    match client.list_member_group_ids(user_id).await {
        Ok(ids) => {
            entries()
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner())
                .insert(key, (Instant::now(), ids.clone()));
            GroupLookup {
                ids: ids.into_iter().collect(),
                warning: None,
                known: true,
            }
        }
        Err(e) => {
            tracing::warn!(org = %org.name, error = %e, "sync: failed to list group memberships");
            match cached {
                Some((_, ids)) => GroupLookup {
                    ids: ids.into_iter().collect(),
                    warning: Some(format!(
                        "Group/team memberships could not be refreshed; using the previous result: {e}."
                    )),
                    known: true,
                },
                None => GroupLookup {
                    ids: HashSet::new(),
                    warning: Some(format!(
                        "Reviews requested from your groups/teams could not be resolved; existing My Reviews rows were kept: {e}."
                    )),
                    known: false,
                },
            }
        }
    }
}

/// Active PRs whose reviewer list names one of `group_ids` but that are not
/// already in `direct`. `my_vote` is 0 because a member who voted is added as a
/// direct reviewer and therefore already appears in `direct`.
pub(crate) fn group_review_prs(
    active: &[CachedPr],
    reviewers: &[SharedReviewer],
    group_ids: &HashSet<String>,
    direct: &[CachedReviewPr],
    user_id: &str,
) -> Vec<CachedReviewPr> {
    if group_ids.is_empty() {
        return Vec::new();
    }
    // (repository_id, pull_request_id) -> any matching group is a required reviewer
    let mut via_group: HashMap<(&str, i64), bool> = HashMap::new();
    for reviewer in reviewers {
        if group_ids.contains(&reviewer.reviewer_id) {
            let required = via_group
                .entry((reviewer.repository_id.as_str(), reviewer.pull_request_id))
                .or_insert(false);
            *required |= reviewer.is_required;
        }
    }
    let direct_keys: HashSet<(&str, i64)> = direct
        .iter()
        .map(|pr| (pr.repository_id.as_str(), pr.pull_request_id))
        .collect();

    active
        .iter()
        .filter(|pr| pr.status == "active" && pr.created_by_id.as_deref() != Some(user_id))
        .filter_map(|pr| {
            let key = (pr.repository_id.as_str(), pr.pull_request_id);
            let required = *via_group.get(&key)?;
            if direct_keys.contains(&key) {
                return None;
            }
            Some(CachedReviewPr {
                org_id: pr.org_id.clone(),
                project_id: pr.project_id.clone(),
                project_name: pr.project_name.clone(),
                repository_id: pr.repository_id.clone(),
                repository_name: pr.repository_name.clone(),
                pull_request_id: pr.pull_request_id,
                title: pr.title.clone(),
                created_by: pr.created_by.clone(),
                creation_date: pr.creation_date.clone(),
                target_ref_name: pr.target_ref_name.clone(),
                web_url: pr.web_url.clone(),
                my_vote: 0,
                my_vote_label: vote_label(0).to_string(),
                my_is_required: required,
                is_draft: pr.is_draft,
                merge_status: None,
                ci_status: None,
                ci_context: None,
                ci_check_count: 0,
                source_commit_id: pr.source_commit_id.clone(),
            })
        })
        .collect()
}

/// Previous review rows to keep for projects whose review list was refreshed
/// but whose group reviews could not be fully recomputed. `incomplete` maps a
/// project id to the creation date of the oldest PR its (capped) active list
/// covered, or `None` when nothing is known (fetch failed, groups unknown).
///
/// A previous row is kept only when it is not in `current` and could still be
/// an active group review: with a known window, rows newer than its oldest PR
/// that the window did not return are no longer active and are dropped.
pub(crate) fn carry_forward_reviews(
    previous: Vec<CachedReviewPr>,
    current: &[CachedReviewPr],
    synced_project_ids: &[String],
    incomplete: &HashMap<String, Option<String>>,
) -> Vec<CachedReviewPr> {
    let current_keys: HashSet<(&str, i64)> = current
        .iter()
        .map(|pr| (pr.repository_id.as_str(), pr.pull_request_id))
        .collect();
    let keep: Vec<bool> = previous
        .iter()
        .map(|pr| {
            if !synced_project_ids.contains(&pr.project_id)
                || current_keys.contains(&(pr.repository_id.as_str(), pr.pull_request_id))
            {
                return false;
            }
            match incomplete.get(&pr.project_id) {
                Some(None) => true,
                Some(Some(oldest)) => pr.creation_date.as_str() < oldest.as_str(),
                None => false,
            }
        })
        .collect();
    previous
        .into_iter()
        .zip(keep)
        .filter_map(|(pr, keep)| keep.then_some(pr))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn active_pr(repo: &str, id: i64, created_by_id: &str) -> CachedPr {
        CachedPr {
            org_id: "org".into(),
            project_id: "proj".into(),
            project_name: "Proj".into(),
            repository_id: repo.into(),
            repository_name: repo.into(),
            pull_request_id: id,
            title: format!("PR {id}"),
            status: "active".into(),
            created_by: Some("Author".into()),
            created_by_id: Some(created_by_id.into()),
            creation_date: "2026-01-01T00:00:00Z".into(),
            source_ref_name: "feature".into(),
            target_ref_name: "main".into(),
            web_url: None,
            is_draft: false,
            source_commit_id: None,
        }
    }

    fn reviewer(repo: &str, id: i64, reviewer_id: &str, required: bool) -> SharedReviewer {
        SharedReviewer {
            repository_id: repo.into(),
            pull_request_id: id,
            reviewer_id: reviewer_id.into(),
            vote: 0,
            is_required: required,
        }
    }

    fn groups(ids: &[&str]) -> HashSet<String> {
        ids.iter().map(|id| id.to_string()).collect()
    }

    #[test]
    fn picks_up_prs_assigned_to_my_group() {
        let active = vec![active_pr("r", 1, "a"), active_pr("r", 2, "a")];
        let reviewers = vec![
            reviewer("r", 1, "team", true),
            reviewer("r", 2, "other", false),
        ];
        let found = group_review_prs(&active, &reviewers, &groups(&["team"]), &[], "me");
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].pull_request_id, 1);
        assert!(found[0].my_is_required);
        assert_eq!(found[0].my_vote, 0);
    }

    #[test]
    fn skips_own_prs_and_prs_already_listed_directly() {
        let active = vec![active_pr("r", 1, "me"), active_pr("r", 2, "a")];
        let reviewers = vec![
            reviewer("r", 1, "team", false),
            reviewer("r", 2, "team", false),
        ];
        let direct = vec![CachedReviewPr {
            repository_id: "r".into(),
            pull_request_id: 2,
            ..group_review_prs(
                &[active_pr("r", 2, "a")],
                &[reviewer("r", 2, "team", false)],
                &groups(&["team"]),
                &[],
                "me",
            )
            .remove(0)
        }];
        let found = group_review_prs(&active, &reviewers, &groups(&["team"]), &direct, "me");
        assert!(found.is_empty());
    }

    #[test]
    fn no_groups_means_no_extra_reviews() {
        let active = vec![active_pr("r", 1, "a")];
        let reviewers = vec![reviewer("r", 1, "team", true)];
        assert!(group_review_prs(&active, &reviewers, &groups(&[]), &[], "me").is_empty());
    }

    #[tokio::test]
    async fn a_failed_lookup_keeps_the_last_known_groups() {
        use std::sync::Arc;

        use azdo_client::PatProvider;
        use wiremock::matchers::{method, path};
        use wiremock::{Mock, MockServer, ResponseTemplate};

        use crate::db::OrganizationDraft;

        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/_apis/identities"))
            .respond_with(ResponseTemplate::new(400))
            .mount(&server)
            .await;
        let client = AdoClient::new("contoso", Arc::new(PatProvider::new("test-pat")))
            .unwrap()
            .with_base_url(url::Url::parse(&format!("{}/", server.uri())).unwrap());
        let tf = tempfile::NamedTempFile::new().unwrap();
        let db = AppDatabase::new(tf.path().to_path_buf());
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
                authenticated_user_unique_name: None,
                provider_kind: "azdo".into(),
            })
            .unwrap();

        // Nothing known yet: group reviews cannot be resolved.
        let lookup = member_group_ids(&db, &client, &org, "me").await;
        assert!(lookup.ids.is_empty());
        assert!(!lookup.known);
        assert!(lookup.warning.unwrap().contains("could not be resolved"));

        // Groups read an hour ago and now expired.
        let expired = Instant::now()
            .checked_sub(GROUP_TTL * 2)
            .unwrap_or_else(Instant::now);
        entries().lock().unwrap().insert(
            (
                crate::cache_epoch::current(),
                db.cache_key(),
                org.id.clone(),
                "me".into(),
            ),
            (expired, vec!["team".into()]),
        );
        let lookup = member_group_ids(&db, &client, &org, "me").await;
        assert_eq!(lookup.ids, groups(&["team"]));
        assert!(lookup.known);
        assert!(lookup.warning.unwrap().contains("previous result"));
    }

    fn review_row(project: &str, id: i64, created: &str) -> CachedReviewPr {
        CachedReviewPr {
            project_id: project.into(),
            creation_date: created.into(),
            ..group_review_prs(
                &[active_pr("r", id, "a")],
                &[reviewer("r", id, "team", false)],
                &groups(&["team"]),
                &[],
                "me",
            )
            .remove(0)
        }
    }

    #[test]
    fn carry_forward_keeps_rows_only_where_group_reviews_are_unknown() {
        let previous = vec![
            review_row("unknown", 1, "2026-01-01T00:00:00Z"),
            review_row("capped", 2, "2025-01-01T00:00:00Z"),
            review_row("capped", 3, "2026-06-01T00:00:00Z"),
            review_row("complete", 4, "2026-01-01T00:00:00Z"),
            review_row("unknown", 5, "2026-01-01T00:00:00Z"),
        ];
        let current = vec![review_row("unknown", 5, "2026-01-01T00:00:00Z")];
        let synced: Vec<String> = ["unknown", "capped", "complete"]
            .iter()
            .map(|id| id.to_string())
            .collect();
        let incomplete = HashMap::from([
            ("unknown".to_string(), None),
            (
                "capped".to_string(),
                Some("2026-01-01T00:00:00Z".to_string()),
            ),
        ]);
        let kept: Vec<i64> = carry_forward_reviews(previous, &current, &synced, &incomplete)
            .iter()
            .map(|pr| pr.pull_request_id)
            .collect();
        // 1: unknown project; 2: older than the capped window. 3 is inside the
        // window but was not returned (so no longer active), 4 is in a complete
        // project, and 5 is already in the current list.
        assert_eq!(kept, vec![1, 2]);
    }
}
