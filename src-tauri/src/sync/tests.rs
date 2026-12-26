use super::*;
#[test]
fn backoff_grows_exponentially_and_caps() {
    assert_eq!(backoff_secs(0), BASE_INTERVAL_SECS);
    assert_eq!(backoff_secs(1), 300);
    assert_eq!(backoff_secs(2), 600);
    assert_eq!(backoff_secs(3), 1200);
    // 4th failure would be 2400s, clamped to the 1800s ceiling.
    assert_eq!(backoff_secs(4), MAX_BACKOFF_SECS);
    assert_eq!(backoff_secs(50), MAX_BACKOFF_SECS);
}

#[test]
fn pass_is_failure_only_when_no_success() {
    let mut all_failed = SyncPassOutcome::default();
    all_failed.record_failure();
    assert!(all_failed.is_failure());

    let mut mixed = SyncPassOutcome::default();
    mixed.record_failure();
    mixed.record_success();
    assert!(
        !mixed.is_failure(),
        "a partial success should not trip backoff"
    );

    // A pass that attempted nothing is not a failure.
    assert!(!SyncPassOutcome::default().is_failure());
}

#[test]
fn a_full_pass_ends_by_announcing_only_what_it_has_not_announced() {
    let outcome = |announced_prs, announced_work_items| SyncPassOutcome {
        announced_prs,
        announced_work_items,
        ..SyncPassOutcome::default()
    };
    // Nothing was synced, e.g. a GitHub connection: live screens still refresh.
    assert_eq!(outcome(false, false).unannounced_scopes(), [SyncScope::All]);
    assert_eq!(
        outcome(true, false).unannounced_scopes(),
        [SyncScope::MyWorkItems]
    );
    let mut merged = outcome(true, false);
    merged.merge(outcome(false, true));
    assert_eq!(merged.unannounced_scopes(), []);
}
