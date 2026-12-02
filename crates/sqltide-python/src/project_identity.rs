//! The project identity that keys run history, and moving run history between identities.
//!
//! A project is identified by its declared `name`. Releases before this one keyed run history by
//! the project directory name (and, earlier still, by the absolute project path). On connect,
//! every command that opens a warehouse connection moves this project's history from those keys
//! to the declared name: the same policy as the StreamBuild metadata rename that runs on
//! connect, so it also runs for previews such as `sqt plan`. `sqt rename-project` moves the
//! history from the old name to the new one.
//!
//! The move on connect must never fail or stall another command. It takes the target mutation
//! lock only when the lock is free, under an owner id that a build waiting for the lock
//! recognises and waits out briefly; it holds the lock only to copy rows and submit the delete,
//! and does not wait for the delete. That is safe because the delete names only invocations
//! already copied.

use std::collections::BTreeSet;
use std::path::PathBuf;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

use pyo3::prelude::*;
use sqltide_clickhouse::run_history::{
    HISTORY_BATCH_SIZE, HistoryKeys, foreign_history_claims, history_candidates, history_copy,
    history_delete, history_left_count, history_row_count, history_tables_query,
    pending_history_deletes,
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

/// The invocations that may move, with whether each already has a copy under the new key.
fn candidates(
    connection: &Any<'_>,
    database: &str,
    keys: &HistoryKeys<'_>,
    owners: &[&str],
    manifests: bool,
) -> PyResult<Vec<(String, bool)>> {
    rows(
        connection,
        history_candidates(database, keys, manifests.then_some(owners)),
    )?
    .iter()
    .map(|row| {
        let id: String = row.get_item(0)?.str()?.extract()?;
        let copied: String = row.get_item(1)?.str()?.extract()?;
        Ok((id, copied != "0"))
    })
    .collect()
}

/// The run history keys match, as a move would treat it.
#[derive(Default)]
pub(crate) struct HistoryPlan {
    /// Invocations that move.
    pub(crate) moving: usize,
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
    let moving: usize = candidates(connection, database, keys, owners, manifests)?.len();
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

/// Copy the movable invocations `keys` match under the new key; returns how many were copied.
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
    let pending: Vec<String> = candidates(connection, database, keys, owners, manifests)?
        .into_iter()
        .filter(|(_, copied)| !copied)
        .map(|(id, _)| id)
        .collect();
    for batch in pending.chunks(HISTORY_BATCH_SIZE) {
        connection.call_method1(
            "execute_workflow_sql",
            (history_copy(database, keys, batch),),
        )?;
    }
    Ok(pending.len())
}

/// Delete the invocations `keys` match that already have a copy under the new key; returns how
/// many. Without `wait` the delete runs in the background, and is not submitted again while an
/// earlier one is still running.
pub(crate) fn delete_copied_history(
    connection: &Any<'_>,
    database: &str,
    keys: &HistoryKeys<'_>,
    owners: &[&str],
    wait: bool,
) -> PyResult<usize> {
    let (invocations, manifests) = history_tables(connection, database)?;
    if !invocations {
        return Ok(0);
    }
    let copied: Vec<String> = candidates(connection, database, keys, owners, manifests)?
        .into_iter()
        .filter(|(_, copied)| *copied)
        .map(|(id, _)| id)
        .collect();
    if copied.is_empty() || (!wait && count(connection, pending_history_deletes(database))? > 0) {
        return Ok(0);
    }
    for batch in copied.chunks(HISTORY_BATCH_SIZE) {
        connection.call_method1(
            "execute_workflow_sql",
            (history_delete(database, keys, batch, wait),),
        )?;
    }
    Ok(copied.len())
}

/// The keys of this project's directory-keyed history: the directory name unless it is
/// `name` itself or `also_skip`, and absolute project paths ending in the directory name.
pub(crate) fn directory_keys<'a>(
    directory: &'a str,
    name: &'a str,
    also_skip: Option<&str>,
) -> HistoryKeys<'a> {
    HistoryKeys {
        identity: (directory != name && Some(directory) != also_skip).then_some(directory),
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

/// Whether there is directory-keyed history to copy, or copied history to delete.
fn work_waiting(
    connection: &Any<'_>,
    database: &str,
    keys: &HistoryKeys<'_>,
    owners: &[&str],
    manifests: bool,
) -> PyResult<bool> {
    let found: Vec<(String, bool)> = candidates(connection, database, keys, owners, manifests)?;
    if found.iter().any(|(_, copied)| !copied) {
        return Ok(true);
    }
    Ok(!found.is_empty() && count(connection, pending_history_deletes(database))? == 0)
}

/// Copy, then submit the delete, under the target mutation lock taken only if it is free.
/// Returns the invocations copied, or `None` when another run holds the lock.
fn move_while_unlocked(
    connection: &Any<'_>,
    database: &str,
    keys: &HistoryKeys<'_>,
    owners: &[&str],
) -> PyResult<Option<usize>> {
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
            return Ok(None);
        }
        Err(error) => return Err(error),
    };
    let moved: PyResult<usize> =
        copy_history(connection, database, keys, owners).and_then(|copied| {
            delete_copied_history(connection, database, keys, owners, false).map(|_| copied)
        });
    let released: PyResult<Any<'_>> =
        connection.call_method1("release_target_mutation_lock", (&lock,));
    match (moved, released) {
        (Ok(copied), Ok(_)) => Ok(Some(copied)),
        (Err(error), _) | (Ok(_), Err(error)) => Err(error),
    }
}

/// Move this project's run history from its directory name, and from the absolute project
/// paths earlier releases recorded, to its declared name in `database`. Invocations a manifest
/// of another project claims stay. Another run holding the target lock defers the move to a
/// later connection; a warehouse error leaves the rows untouched and warns.
pub(crate) fn rekey_directory_history(
    connection: &Any<'_>,
    database: &str,
    loaded_project: &Any<'_>,
) -> PyResult<()> {
    let py: Python<'_> = connection.py();
    if loaded_project.is_none() {
        return Ok(());
    }
    let configuration: Any<'_> = loaded_project.getattr("configuration")?;
    if configuration.is_none() {
        return Ok(());
    }
    let project_dir: Any<'_> = configuration
        .getattr("project_source")?
        .getattr("file_path")?
        .getattr("parent")?;
    let directory: String = directory_name(&project_dir)?;
    let name: String = project_identity_of(&project_dir)?;
    let keys: HistoryKeys<'_> = directory_keys(&directory, &name, None);
    let owners: [&str; 1] = [name.as_str()];
    let attempt = || -> PyResult<()> {
        let (invocations, manifests) = history_tables(connection, database)?;
        if !invocations || count(connection, history_row_count(database, &keys))? == 0 {
            return Ok(());
        }
        let copied: usize = if work_waiting(connection, database, &keys, &owners, manifests)? {
            match move_while_unlocked(connection, database, &keys, &owners)? {
                Some(copied) => copied,
                None => return Ok(()),
            }
        } else {
            0
        };
        if copied == 0 && reported(database) {
            return Ok(());
        }
        let left: Option<String> =
            left_detail(&plan_history_move(connection, database, &keys, &owners)?);
        if copied == 0 && left.is_none() {
            return Ok(());
        }
        report_once(
            py,
            database,
            &format!(
                "Run history recorded under the project directory name '{directory}' in database \
                 '{database}': {copied} run(s) moved to project '{name}'{}.",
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
