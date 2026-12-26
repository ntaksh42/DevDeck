//! Where a running run is: the stage it is in, out of how many.

use azdo_client::{Timeline, TimelineRecord};

use super::types::PipelineRunProgress;

/// The name Azure DevOps gives the only stage of a pipeline that declares none.
const IMPLICIT_STAGE: &str = "__default";

/// The first running stage, else the first one that has not started (it waits
/// for an approval, a check or an agent). `None` when the run has no declared
/// stages or none is left to run.
pub(super) fn run_progress(timeline: &Timeline) -> Option<PipelineRunProgress> {
    let mut stages: Vec<&TimelineRecord> = timeline
        .records
        .iter()
        .filter(|record| record.record_type.as_deref() == Some("Stage"))
        .filter(|record| record.name.as_deref() != Some(IMPLICIT_STAGE))
        .collect();
    stages.sort_by_key(|stage| stage.order.unwrap_or(i64::MAX));

    let first = |state: &str| {
        stages.iter().position(|stage| {
            stage
                .state
                .as_deref()
                .is_some_and(|value| value.eq_ignore_ascii_case(state))
        })
    };
    let running = first("inProgress");
    let index = running.or_else(|| first("pending"))?;
    Some(PipelineRunProgress {
        stage: stages[index].name.clone()?,
        position: index + 1,
        total: stages.len(),
        waiting: running.is_none(),
    })
}

#[cfg(test)]
mod tests {
    use serde_json::{json, Value};

    use super::*;

    fn progress(records: Value) -> Option<PipelineRunProgress> {
        run_progress(&serde_json::from_value(json!({ "records": records })).unwrap())
    }

    fn stage(name: &str, order: i64, state: &str) -> Value {
        json!({ "id": name, "type": "Stage", "name": name, "order": order, "state": state })
    }

    fn at(
        stage: &str,
        position: usize,
        total: usize,
        waiting: bool,
    ) -> Option<PipelineRunProgress> {
        Some(PipelineRunProgress {
            stage: stage.to_string(),
            position,
            total,
            waiting,
        })
    }

    #[test]
    fn reports_the_running_stage_in_stage_order() {
        let records = json!([
            stage("Smoke", 3, "pending"),
            stage("Deploy", 2, "inProgress"),
            stage("Build", 1, "completed"),
            { "id": "job", "type": "Job", "name": "Push", "order": 1, "state": "inProgress" },
        ]);
        assert_eq!(progress(records), at("Deploy", 2, 3, false));
    }

    #[test]
    fn waits_when_the_next_stage_has_not_started() {
        let records = json!([
            stage("Build", 1, "completed"),
            stage("Deploy", 2, "pending")
        ]);
        assert_eq!(progress(records), at("Deploy", 2, 2, true));
    }

    #[test]
    fn says_nothing_without_declared_stages_or_once_all_are_done() {
        assert_eq!(progress(json!([stage("__default", 1, "inProgress")])), None);
        assert_eq!(progress(json!([stage("Build", 1, "completed")])), None);
        assert_eq!(progress(json!([])), None);
    }
}
