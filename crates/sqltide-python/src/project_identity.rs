//! The project identity that keys run history, and moving run history between identities.
//!
//! A project is identified by its declared `name`. Releases before this one keyed run history by
//! the project directory name (and, earlier still, by the absolute project path). Commands that
//! already write metadata (build, destroy, reset-target, audit, test, deployment operations and
//! rename-project) and the `sqt dev` server move this project's history from those keys to the
//! declared name when they connect; read-only previews such as `sqt plan` do not.
//! `sqt rename-project` also moves the history from the old name to the new one.
//!
//! The move on connect must never fail or stall another command. It takes the target mutation
//! lock only when the lock is free, under an owner id a build recognises: a build waits up to
//! 10 seconds for such a hold, and each hold stays within a 3 second budget, copying at most one
//! delete's worth of invocations and submitting at most one background delete. The rest moves
//! on later connections. Not waiting for the delete is safe because it names only invocations
//! already copied.

use std::collections::BTreeSet;
use std::path::PathBuf;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use pyo3::prelude::*;
use sqltide_clickhouse::run_history::{
    HISTORY_BATCH_SIZE, HISTORY_DELETE_SIZE, HistoryKeys, failed_history_deletes,
    foreign_history_claims, history_candidate_count, history_candidates, history_copy,
    history_delete, history_left_count, history_lock_holder, history_row_count,
    history_tables_query, id_chunks, kill_history_deletes, pending_history_deletes,
};
use sqltide_config::project_identity::{
    declared_project_name, project_identity, unreadable_project_name_warning,
};

use crate::cli::python::print_to;
use crate::dev_server::support::attr;
use crate::py_kwargs;

type Any<'py> = Bound<'py, PyAny>;

const ADAPTER_EXCEPTIONS: &str = "sqltide.adapter.exceptions";
const INVOCATIONS_TABLE: &str = "_sqltide_invocations";
const MANIFESTS_TABLE: &str = "_sqltide_manifests";
/// The owner id prefix of the target mutation lock while run history moves on connect. A build
/// that finds the lock held by this owner waits for it briefly instead of failing.
pub(crate) const HISTORY_MOVE_LOCK_OWNER_PREFIX: &str = "run-history-move:";

/// How long one connection's history move holds the target mutation lock at most, well under
/// the time a build waits for it: the batch running when it expires finishes, then the lock is
/// released and the rest moves on a later connection.
const HISTORY_MOVE_HOLD: Duration = Duration::from_secs(3);
/// The prefix of the lock table comment before the owner id.
const LOCK_COMMENT_PREFIX: &str = "sqltide-target-lock-v2:";

static UNREADABLE_NAME_WARNED: AtomicBool = AtomicBool::new(false);
static MOVE_REPORTED: Mutex<BTreeSet<String>> = Mutex::new(BTreeSet::new());

/// Print the unreadable-`name` warning, once per process.
pub(crate) fn warn_unreadable_name(py: Python<'_>, directory_name: &str) -> PyResult<()> {
    if UNREADABLE_NAME_WARNED.swap(true, Ordering::Relaxed) {
        return Ok(());
    }
    print_to(
        py,
        "stderr",
        &unreadable_project_name_warning(directory_name),
    )
}

/// `project_dir.resolve().name`.
fn directory_name(project_dir: &Any<'_>) -> PyResult<String> {
    project_dir
        .call_method0("resolve")?
        .getattr("name")?
        .extract()
}

/// The identity of the project in `project_dir`: its declared `name`, else, when the project
/// config cannot be read back, its directory name with a warning.
pub(crate) fn project_identity_of(project_dir: &Any<'_>) -> PyResult<String> {
    let directory: String = directory_name(project_dir)?;
    let path: PathBuf = project_dir.call_method0("resolve")?.extract()?;
    let resolved = project_identity(declared_project_name(&path).as_deref(), &directory);
    if resolved.from_directory {
        warn_unreadable_name(project_dir.py(), &directory)?;
    }
    Ok(resolved.identity)
}

/// The project identity that keys run history: the declared `name`.
#[pyfunction]
#[pyo3(signature = (*, project_dir))]
fn resolve_project_identity(project_dir: &Any<'_>) -> PyResult<String> {
    project_identity_of(project_dir)
}

fn rows<'py>(connection: &Any<'py>, statement: String) -> PyResult<Vec<Any<'py>>> {
    connection
        .call_method1("query", (statement,))?
        .getattr("rows")?
        .try_iter()?
        .collect()
}

fn count(connection: &Any<'_>, statement: String) -> PyResult<u64> {
    match rows(connection, statement)?.first() {
        Some(row) => row
            .get_item(0)?
            .str()?
            .extract::<String>()?
            .parse()
            .map_err(|error: std::num::ParseIntError| {
                pyo3::exceptions::PyValueError::new_err(error.to_string())
            }),
        None => Ok(0),
    }
}

fn texts(connection: &Any<'_>, statement: String) -> PyResult<Vec<String>> {
    rows(connection, statement)?
        .iter()
        .map(|row| row.get_item(0)?.str()?.extract())
        .collect()
}

pub(crate) fn quoted_list(values: &[String]) -> String {
    values
        .iter()
        .map(|value| format!("'{value}'"))
        .collect::<Vec<_>>()
        .join(", ")
}

/// Which history tables exist in `database`: `(invocations, manifests)`.
fn history_tables(connection: &Any<'_>, database: &str) -> PyResult<(bool, bool)> {
    let tables: Vec<String> = texts(connection, history_tables_query(database))?;
    Ok((
        tables.iter().any(|table| table == INVOCATIONS_TABLE),
        tables.iter().any(|table| table == MANIFESTS_TABLE),
    ))
}

/// Up to `limit` invocations that may move and are (`copied`) or are not yet copied.
fn candidates(
    connection: &Any<'_>,
    database: &str,
    keys: &HistoryKeys<'_>,
    owners: &[&str],
    manifests: bool,
    copied: bool,
    limit: usize,
) -> PyResult<Vec<String>> {
    texts(
        connection,
        history_candidates(database, keys, manifests.then_some(owners), copied, limit),
    )
}

/// How many invocations may move, copied or not (`None`).
fn candidate_count(
    connection: &Any<'_>,
    database: &str,
    keys: &HistoryKeys<'_>,
    owners: &[&str],
    manifests: bool,
    copied: Option<bool>,
) -> PyResult<u64> {
    count(
        connection,
        history_candidate_count(database, keys, manifests.then_some(owners), copied),
    )
}

/// The run history keys match, as a move would treat it.
#[derive(Default)]
pub(crate) struct HistoryPlan {
    /// Invocations that move.
    pub(crate) moving: u64,
    /// Invocations that stay because a manifest of another project claims them.
    pub(crate) left: u64,
    /// The projects whose manifests claim the invocations that stay.
    pub(crate) left_to: Vec<String>,
    /// The projects whose manifests claim invocations already under the new key.
    pub(crate) occupied_by: Vec<String>,
}

/// What moving the history `keys` match would do; `owners` are the identities whose manifests
/// mark an invocation as this project's.
pub(crate) fn plan_history_move(
    connection: &Any<'_>,
    database: &str,
    keys: &HistoryKeys<'_>,
    owners: &[&str],
) -> PyResult<HistoryPlan> {
    let (invocations, manifests) = history_tables(connection, database)?;
    if !invocations {
        return Ok(HistoryPlan::default());
    }
    let moving: u64 = candidate_count(connection, database, keys, owners, manifests, None)?;
    if !manifests {
        return Ok(HistoryPlan {
            moving,
            ..HistoryPlan::default()
        });
    }
    let left: u64 = count(connection, history_left_count(database, keys, owners))?;
    let left_to: Vec<String> = if left == 0 {
        Vec::new()
    } else {
        texts(
            connection,
            foreign_history_claims(database, &keys.predicate(), owners),
        )?
    };
    let existing: HistoryKeys<'_> = HistoryKeys {
        identity: Some(keys.to),
        identity_before_name_keys: false,
        path_of_directory: None,
        to: "",
    };
    let occupied_by: Vec<String> = texts(
        connection,
        foreign_history_claims(database, &existing.predicate(), owners),
    )?;
    Ok(HistoryPlan {
        moving,
        left,
        left_to,
        occupied_by,
    })
}

/// What one round of history copies did.
#[derive(Clone, Copy, Default)]
pub(crate) struct CopyRound {
    /// Invocations the copy statements named.
    pub(crate) attempted: usize,
    /// Invocations that have a copy under the new key now and did not before.
    pub(crate) copied: u64,
}

/// Copy up to [`HISTORY_DELETE_SIZE`] movable invocations not yet copied, in batches, stopping
/// after the batch that passes `deadline` (always copying one). What was copied is counted from
/// the warehouse before and after, not from the statements sent.
fn copy_some(
    connection: &Any<'_>,
    database: &str,
    keys: &HistoryKeys<'_>,
    owners: &[&str],
    manifests: bool,
    deadline: Option<Instant>,
) -> PyResult<CopyRound> {
    let pending: Vec<String> = candidates(
        connection,
        database,
        keys,
        owners,
        manifests,
        false,
        HISTORY_DELETE_SIZE,
    )?;
    if pending.is_empty() {
        return Ok(CopyRound::default());
    }
    let before: u64 = candidate_count(connection, database, keys, owners, manifests, Some(false))?;
    let mut attempted: usize = 0;
    for batch in id_chunks(&pending, HISTORY_BATCH_SIZE) {
        // Always copy one batch, so a slow candidate scan cannot stall every move.
        if attempted > 0 && deadline.is_some_and(|deadline| Instant::now() >= deadline) {
            break;
        }
        connection.call_method1(
            "execute_workflow_sql",
            (history_copy(database, keys, batch),),
        )?;
        attempted += batch.len();
    }
    let after: u64 = candidate_count(connection, database, keys, owners, manifests, Some(false))?;
    Ok(CopyRound {
        attempted,
        copied: before.saturating_sub(after),
    })
}

/// Submit one delete for up to [`HISTORY_DELETE_SIZE`] invocations that already have a copy;
/// returns how many it names. `wait` makes it return once the delete has finished. Failed
/// earlier deletes are stopped first, so at most one delete exists at a time.
fn delete_some(
    connection: &Any<'_>,
    database: &str,
    keys: &HistoryKeys<'_>,
    owners: &[&str],
    manifests: bool,
    wait: bool,
) -> PyResult<usize> {
    let copied: Vec<String> = candidates(
        connection,
        database,
        keys,
        owners,
        manifests,
        true,
        HISTORY_DELETE_SIZE,
    )?;
    let Some(chunk) = id_chunks(&copied, HISTORY_DELETE_SIZE).into_iter().next() else {
        return Ok(0);
    };
    let failed: Vec<String> = texts(connection, failed_history_deletes(database))?;
    if !failed.is_empty() {
        connection.call_method1(
            "execute_workflow_sql",
            (kill_history_deletes(database, &failed),),
        )?;
    }
    connection.call_method1(
        "execute_workflow_sql",
        (history_delete(database, keys, chunk, wait),),
    )?;
    Ok(chunk.len())
}

/// Copy every movable invocation `keys` match under the new key; returns how many were copied.
/// A round that leaves as many invocations uncopied as before is an error rather than a retry.
pub(crate) fn copy_history(
    connection: &Any<'_>,
    database: &str,
    keys: &HistoryKeys<'_>,
    owners: &[&str],
) -> PyResult<usize> {
    let (invocations, manifests) = history_tables(connection, database)?;
    if !invocations {
        return Ok(0);
    }
    let mut copied: u64 = 0;
    loop {
        let round: CopyRound = copy_some(connection, database, keys, owners, manifests, None)?;
        if round.attempted == 0 {
            return Ok(usize::try_from(copied).unwrap_or(usize::MAX));
        }
        if round.copied == 0 {
            return Err(crate::cli::python::user_error(
                connection.py(),
                &format!(
                    "Copying {} run(s) in database '{database}' to '{}' wrote no rows, so run \
                     history cannot move; nothing under the old name was removed",
                    round.attempted, keys.to
                ),
                None,
            ));
        }
        copied += round.copied;
    }
}

/// Delete every invocation `keys` match that already has a copy, one finished delete at a time;
/// returns how many.
pub(crate) fn delete_copied_history(
    connection: &Any<'_>,
    database: &str,
    keys: &HistoryKeys<'_>,
    owners: &[&str],
) -> PyResult<usize> {
    let (invocations, manifests) = history_tables(connection, database)?;
    if !invocations {
        return Ok(0);
    }
    let mut deleted: usize = 0;
    loop {
        let before: u64 =
            candidate_count(connection, database, keys, owners, manifests, Some(true))?;
        if before == 0 {
            return Ok(deleted);
        }
        let round: usize = delete_some(connection, database, keys, owners, manifests, true)?;
        let after: u64 =
            candidate_count(connection, database, keys, owners, manifests, Some(true))?;
        if after >= before {
            return Err(pyo3::exceptions::PyRuntimeError::new_err(format!(
                "deleting {round} copied run(s) from database '{database}' removed none"
            )));
        }
        deleted += round;
    }
}

/// The keys of this project's directory-keyed history: the directory name unless it is
/// `name` itself or `also_skip`, on rows releases before name keys recorded, and absolute
/// project paths ending in the directory name.
pub(crate) fn directory_keys<'a>(
    directory: &'a str,
    name: &'a str,
    also_skip: Option<&str>,
) -> HistoryKeys<'a> {
    HistoryKeys {
        identity: (directory != name && Some(directory) != also_skip).then_some(directory),
        identity_before_name_keys: true,
        path_of_directory: Some(directory),
        to: name,
    }
}

/// The left-in-place part of a move report, or `None` when nothing stays.
pub(crate) fn left_detail(plan: &HistoryPlan) -> Option<String> {
    (plan.left > 0).then(|| {
        format!(
            "{} left in place because builds of project {} recorded them",
            plan.left,
            quoted_list(&plan.left_to)
        )
    })
}

fn reported(database: &str) -> bool {
    MOVE_REPORTED
        .lock()
        .map(|reported| reported.contains(database))
        .unwrap_or(false)
}

fn report_once(py: Python<'_>, database: &str, message: &str) -> PyResult<()> {
    let first: bool = MOVE_REPORTED
        .lock()
        .map(|mut reported| reported.insert(database.to_owned()))
        .unwrap_or(true);
    if first {
        print_to(py, "stderr", message)?;
    }
    Ok(())
}

fn is_instance(py: Python<'_>, error: &PyErr, class: &str) -> PyResult<bool> {
    error
        .value(py)
        .is_instance(&attr(py, ADAPTER_EXCEPTIONS, class)?)
}

/// Who holds the target mutation lock and for how long, as one phrase.
fn lock_holder(connection: &Any<'_>, database: &str) -> PyResult<String> {
    let found: Vec<Any<'_>> = rows(connection, history_lock_holder(database))?;
    let Some(row) = found.first() else {
        return Ok("the target mutation lock was held".to_owned());
    };
    let comment: String = row.get_item(0)?.str()?.extract()?;
    let seconds: u64 = row
        .get_item(1)?
        .str()?
        .extract::<String>()?
        .parse()
        .unwrap_or(0);
    let owner: &str = comment
        .strip_prefix(LOCK_COMMENT_PREFIX)
        .unwrap_or(&comment);
    Ok(format!(
        "the target mutation lock is held by '{owner}', taken {seconds} second(s) ago"
    ))
}

fn no_delete_running(connection: &Any<'_>, database: &str) -> PyResult<bool> {
    Ok(count(connection, pending_history_deletes(database))? == 0)
}

/// Whether there is directory-keyed history to copy, or copied history to delete.
fn work_waiting(
    connection: &Any<'_>,
    database: &str,
    keys: &HistoryKeys<'_>,
    owners: &[&str],
    manifests: bool,
) -> PyResult<bool> {
    let any = |copied: bool| -> PyResult<bool> {
        Ok(!candidates(connection, database, keys, owners, manifests, copied, 1)?.is_empty())
    };
    Ok(any(false)? || (any(true)? && no_delete_running(connection, database)?))
}

/// The outcome of one connection's attempt to move run history.
enum MoveAttempt {
    /// The lock was taken; this round of copies ran.
    Moved(CopyRound),
    /// Another owner holds the target mutation lock.
    Locked,
}

/// One short hold of the target mutation lock, taken only if it is free: copy what fits in
/// [`HISTORY_MOVE_HOLD`] (at least one batch), then submit one background delete for copied
/// invocations unless an earlier one is still running. Whatever is left continues on the next
/// connection.
fn move_while_unlocked(
    connection: &Any<'_>,
    database: &str,
    keys: &HistoryKeys<'_>,
    owners: &[&str],
    manifests: bool,
) -> PyResult<MoveAttempt> {
    let py: Python<'_> = connection.py();
    let owner_id: String = format!(
        "{HISTORY_MOVE_LOCK_OWNER_PREFIX}{}",
        attr(py, "uuid", "uuid4")?.call0()?.str()?
    );
    let lock: Any<'_> = match connection.call_method(
        "acquire_target_mutation_lock",
        (),
        Some(&py_kwargs!(py; database = database, owner_id = &owner_id)?),
    ) {
        Ok(lock) => lock,
        Err(error) if is_instance(py, &error, "AdapterTargetMutationLockError")? => {
            return Ok(MoveAttempt::Locked);
        }
        Err(error) => return Err(error),
    };
    let deadline: Instant = Instant::now() + HISTORY_MOVE_HOLD;
    let moved: PyResult<CopyRound> = (|| {
        let copied: CopyRound = copy_some(
            connection,
            database,
            keys,
            owners,
            manifests,
            Some(deadline),
        )?;
        if no_delete_running(connection, database)? {
            delete_some(connection, database, keys, owners, manifests, false)?;
        }
        Ok(copied)
    })();
    let released: PyResult<Any<'_>> =
        connection.call_method1("release_target_mutation_lock", (&lock,));
    match (moved, released) {
        (Ok(copied), Ok(_)) => Ok(MoveAttempt::Moved(copied)),
        (Err(error), _) | (Ok(_), Err(error)) => Err(error),
    }
}

/// Move this project's run history from its directory name, and from the absolute project
/// paths earlier releases recorded, to its declared name in `database`, a bounded part per
/// connection. Invocations a manifest of another project claims stay. Another run holding the
/// target lock defers the move to a later connection; a warehouse error leaves the rows
/// untouched and warns.
pub(crate) fn rekey_directory_history(
    connection: &Any<'_>,
    database: &str,
    project_dir: &Any<'_>,
) -> PyResult<()> {
    let py: Python<'_> = connection.py();
    let directory: String = directory_name(project_dir)?;
    let name: String = project_identity_of(project_dir)?;
    let keys: HistoryKeys<'_> = directory_keys(&directory, &name, None);
    let owners: [&str; 1] = [name.as_str()];
    let attempt = || -> PyResult<()> {
        let (invocations, manifests) = history_tables(connection, database)?;
        if !invocations || count(connection, history_row_count(database, &keys))? == 0 {
            return Ok(());
        }
        let round: CopyRound = if work_waiting(connection, database, &keys, &owners, manifests)? {
            match move_while_unlocked(connection, database, &keys, &owners, manifests)? {
                MoveAttempt::Moved(round) => round,
                MoveAttempt::Locked => {
                    let waiting: u64 =
                        candidate_count(connection, database, &keys, &owners, manifests, None)?;
                    return report_once(
                        py,
                        database,
                        &format!(
                            "Run history recorded under the project directory name \
                             '{directory}' in database '{database}' was not moved to project \
                             '{name}' ({waiting} run(s) waiting): {}. It moves on the first \
                             connection after the lock is released. If no run is active, the \
                             lock is stale: drop {database}._sqltide_target_mutation_lock after \
                             confirming that.",
                            lock_holder(connection, database)?
                        ),
                    );
                }
            }
        } else {
            CopyRound::default()
        };
        if round.attempted > 0 && round.copied == 0 {
            return report_once(
                py,
                database,
                &format!(
                    "Warning: run history recorded under the project directory name \
                     '{directory}' in database '{database}' was not moved to project '{name}': \
                     copying {} run(s) wrote no rows, so they stay under '{directory}'.",
                    round.attempted
                ),
            );
        }
        let copied: u64 = round.copied;
        if copied == 0 || reported(database) {
            return Ok(());
        }
        let remaining: u64 =
            candidate_count(connection, database, &keys, &owners, manifests, Some(false))?;
        let left: Option<String> =
            left_detail(&plan_history_move(connection, database, &keys, &owners)?);
        let still: String = if remaining > 0 {
            format!("; {remaining} more move on later connections")
        } else {
            String::new()
        };
        report_once(
            py,
            database,
            &format!(
                "Run history recorded under the project directory name '{directory}' in database \
                 '{database}': {copied} run(s) moved to project '{name}'{still}{}.",
                left.map_or_else(String::new, |left| format!("; {left}"))
            ),
        )
    };
    match attempt() {
        Ok(()) => Ok(()),
        Err(error) if is_instance(py, &error, "AdapterError")? => report_once(
            py,
            database,
            &format!(
                "Warning: run history recorded under the project directory name '{directory}' in \
                 database '{database}' could not be moved to project '{name}' and stays hidden \
                 until a later connection moves it: {}",
                error.value(py)
            ),
        ),
        Err(error) => Err(error),
    }
}

pub(crate) fn register(module: &Bound<'_, PyModule>) -> PyResult<()> {
    module.add_function(wrap_pyfunction!(resolve_project_identity, module)?)
}
