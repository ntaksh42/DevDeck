//! Fetches the test results of a pipeline's recent runs for flaky detection.
//! A completed build's results do not change until it is retried (which moves
//! its finish time), so observations are cached per build and finish time.

use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::{Arc, Mutex, OnceLock};

use azdo_client::{AdoClient, Build, BuildListCriteria};
use tokio::sync::Semaphore;
use tokio::task::JoinSet;

use crate::auth::client_for_organization;
use crate::error::{AppError, Result};

use super::super::convert::failed_test_name;
use super::super::flaky::{
    classify_flaky_tests, BuildObservation, FlakyTestReport, ListFlakyTestsInput,
    TestRunObservation, DEFAULT_FLAKY_RUNS, MAX_FLAKY_RUNS,
};
use super::PipelineService;

/// Failed results fetched per test run; a run with more is marked incomplete.
const FAILED_RESULTS_PER_RUN: u32 = 300;
/// Requests in flight at the same time.
const PARALLEL_REQUESTS: usize = 4;
/// Cached build observations; past this the oldest ones are dropped.
const CACHE_LIMIT: usize = 500;

#[derive(Default)]
struct ObservationCache {
    builds: HashMap<String, BuildObservation>,
    /// Keys of `builds`, oldest first.
    order: VecDeque<String>,
}

impl ObservationCache {
    fn insert(&mut self, key: String, observation: BuildObservation) {
        if self.builds.insert(key.clone(), observation).is_some() {
            return;
        }
        self.order.push_back(key);
        while self.order.len() > CACHE_LIMIT {
            if let Some(oldest) = self.order.pop_front() {
                self.builds.remove(&oldest);
            }
        }
    }
}

fn cache() -> &'static Mutex<ObservationCache> {
    static CACHE: OnceLock<Mutex<ObservationCache>> = OnceLock::new();
    CACHE.get_or_init(Mutex::default)
}

fn cache_key(organization_id: &str, project_id: &str, build: &Build) -> String {
    let finished = build
        .finish_time
        .map(|time| time.to_rfc3339())
        .unwrap_or_default();
    format!("{organization_id}/{project_id}/{}/{finished}", build.id)
}

impl PipelineService {
    /// Compares the failed tests of the definition's recent completed runs.
    /// Runs whose results cannot be fetched are skipped and counted; the call
    /// fails only when every run failed.
    pub async fn list_flaky_tests(&self, input: ListFlakyTestsInput) -> Result<FlakyTestReport> {
        let organization = self.resolve_organization(input.organization_id.as_deref())?;
        let client = client_for_organization(&organization, &self.secrets)?;
        let project = self
            .projects
            .project(&client, &organization.id, &input.project_id)
            .await?;
        let top = input
            .runs
            .unwrap_or(DEFAULT_FLAKY_RUNS)
            .clamp(2, MAX_FLAKY_RUNS);
        let mut builds = client
            .list_builds(
                &project.id,
                BuildListCriteria {
                    definition_id: Some(input.definition_id),
                    branch: input.branch,
                    result_filter: None,
                    status_filter: Some("completed".to_string()),
                    requested_for: None,
                    top: Some(top),
                },
            )
            .await?;
        builds.sort_by_key(|build| (build.finish_time, build.id));

        let mut observations: Vec<Option<BuildObservation>> = vec![None; builds.len()];
        let mut pending = Vec::new();
        {
            let cached = cache().lock().unwrap_or_else(|e| e.into_inner());
            for (index, build) in builds.iter().enumerate() {
                match cached
                    .builds
                    .get(&cache_key(&organization.id, &project.id, build))
                {
                    Some(observation) => observations[index] = Some(observation.clone()),
                    None => pending.push(index),
                }
            }
        }

        let limit = Arc::new(Semaphore::new(PARALLEL_REQUESTS));
        let mut tasks = JoinSet::new();
        for index in pending {
            let build = builds[index].clone();
            let client = client.clone();
            let project_id = project.id.clone();
            let limit = Arc::clone(&limit);
            tasks.spawn(async move {
                let observed = observe_build(&client, &project_id, &build, &limit).await;
                (index, observed)
            });
        }
        let mut skipped = 0i64;
        let mut first_error: Option<AppError> = None;
        while let Some(joined) = tasks.join_next().await {
            match joined {
                Ok((index, Ok(observation))) => {
                    let mut cached = cache().lock().unwrap_or_else(|e| e.into_inner());
                    cached.insert(
                        cache_key(&organization.id, &project.id, &builds[index]),
                        observation.clone(),
                    );
                    observations[index] = Some(observation);
                }
                Ok((index, Err(error))) => {
                    tracing::warn!(build_id = builds[index].id, %error, "flaky tests: failed to fetch test results");
                    skipped += 1;
                    first_error.get_or_insert(error);
                }
                Err(error) => {
                    tracing::warn!(%error, "flaky tests: fetch task failed");
                    skipped += 1;
                }
            }
        }

        let observations: Vec<BuildObservation> = observations.into_iter().flatten().collect();
        if observations.is_empty() {
            if let Some(error) = first_error {
                return Err(error);
            }
        }
        Ok(FlakyTestReport {
            compared_runs: observations
                .iter()
                .filter(|observation| observation.runs.iter().any(|run| run.total > 0))
                .count() as i64,
            skipped_runs: skipped,
            tests: classify_flaky_tests(&observations),
        })
    }
}

/// `limit` bounds the requests in flight across every build of one comparison,
/// so a single build with many failing test runs uses the whole allowance.
async fn observe_build(
    client: &AdoClient,
    project_id: &str,
    build: &Build,
    limit: &Arc<Semaphore>,
) -> Result<BuildObservation> {
    let test_runs = {
        let _permit = limit.acquire().await;
        client.list_build_test_runs(project_id, build.id).await?
    };
    let mut runs: Vec<TestRunObservation> = test_runs
        .iter()
        .map(|run| TestRunObservation {
            name: run.name.clone(),
            total: run.total_tests,
            failed: HashSet::new(),
            complete: true,
        })
        .collect();
    let mut tasks = JoinSet::new();
    for (index, run) in test_runs.iter().enumerate() {
        if run.failed_tests() == 0 {
            continue;
        }
        let client = client.clone();
        let project_id = project_id.to_string();
        let run_id = run.id;
        let limit = Arc::clone(limit);
        tasks.spawn(async move {
            let _permit = limit.acquire_owned().await;
            let results = client
                .list_failed_test_results(&project_id, run_id, FAILED_RESULTS_PER_RUN)
                .await;
            (index, results)
        });
    }
    while let Some(joined) = tasks.join_next().await {
        // A panicked task is a bug; carry it into this build's task, which the
        // caller counts as skipped.
        let (index, results) = joined.unwrap_or_else(|e| std::panic::resume_unwind(e.into_panic()));
        let results = results?;
        runs[index].complete = results.len() as i64 >= test_runs[index].failed_tests();
        runs[index].failed = results.iter().map(failed_test_name).collect();
    }
    Ok(BuildObservation {
        build_id: build.id,
        build_number: build.build_number.clone(),
        source_version: build.source_version.clone(),
        runs,
    })
}

#[cfg(test)]
mod tests {
    use std::time::{Duration, Instant};

    use azdo_client::PatProvider;
    use serde_json::json;
    use wiremock::matchers::{path, path_regex};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;

    fn observation(build_id: i64) -> BuildObservation {
        BuildObservation {
            build_id,
            build_number: None,
            source_version: None,
            runs: Vec::new(),
        }
    }

    #[test]
    fn a_full_cache_drops_only_the_oldest_builds() {
        let mut cache = ObservationCache::default();
        for id in 0..=CACHE_LIMIT as i64 {
            cache.insert(id.to_string(), observation(id));
        }
        // The same build again replaces its entry instead of evicting another.
        cache.insert("1".to_string(), observation(1));

        assert_eq!(cache.builds.len(), CACHE_LIMIT);
        assert!(!cache.builds.contains_key("0"));
        for id in 1..=CACHE_LIMIT {
            assert!(cache.builds.contains_key(&id.to_string()), "{id}");
        }
    }

    #[tokio::test]
    async fn the_test_runs_of_one_build_are_read_in_parallel() {
        let server = MockServer::start().await;
        let runs: Vec<_> = (0..8)
            .map(|id| json!({ "id": id, "name": format!("run {id}"), "totalTests": 5, "unanalyzedTests": 1 }))
            .collect();
        Mock::given(path("/proj/_apis/test/runs"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "value": runs })))
            .expect(1)
            .mount(&server)
            .await;
        let delay = Duration::from_millis(250);
        Mock::given(path_regex("/proj/_apis/test/runs/[0-9]+/results"))
            .respond_with(
                ResponseTemplate::new(200)
                    .set_body_json(json!({ "value": [{ "testCaseTitle": "fails" }] }))
                    .set_delay(delay),
            )
            .expect(8)
            .mount(&server)
            .await;
        let client = AdoClient::new("contoso", Arc::new(PatProvider::new("pat")))
            .unwrap()
            .with_base_url(format!("{}/", server.uri()).parse().unwrap());
        let build: Build = serde_json::from_value(json!({ "id": 7 })).unwrap();

        let started = Instant::now();
        let limit = Arc::new(Semaphore::new(PARALLEL_REQUESTS));
        let observed = observe_build(&client, "proj", &build, &limit)
            .await
            .unwrap();
        let elapsed = started.elapsed();

        // Two rounds of four: neither one by one nor above the allowance.
        assert!(elapsed >= delay * 2 && elapsed < delay * 8, "{elapsed:?}");
        println!("8 failing test runs read in {elapsed:?}");
        let names: Vec<_> = observed
            .runs
            .iter()
            .filter_map(|run| run.name.clone())
            .collect();
        assert_eq!(
            names,
            (0..8).map(|id| format!("run {id}")).collect::<Vec<_>>()
        );
        assert!(observed
            .runs
            .iter()
            .all(|run| run.complete && run.failed.contains("fails")));
    }
}
