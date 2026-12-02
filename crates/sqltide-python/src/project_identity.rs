//! The project identity that keys run history, and moving run history between identities.
//!
//! A project is identified by its declared `name`. Releases before this one keyed run history by
//! the project directory name (and, earlier still, by the absolute project path). On connect,
//! every command that opens a warehouse connection moves this project's history from those keys
//! to the declared name, once: the same policy as the StreamBuild metadata rename that runs on
//! connect, so it also runs for previews such as `sqt plan`. `sqt rename-project` moves the
//! history from the old name to the new one.

use std::collections::BTreeSet;
use std::path::PathBuf;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

use pyo3::prelude::*;
use sqltide_clickhouse::run_history::{
    HistoryKeys, foreign_history_claims, foreign_manifest_count, history_rekey, history_row_count,
    history_tables_query,
};
use sqltide_config::project_identity::{
    declared_project_name, missing_project_name_warning, project_identity,
};

use crate::cli::python::print_to;
use crate::dev_server::support::attr;
use crate::handling::within;
use crate::py_kwargs;

type Any<'py> = Bound<'py, PyAny>;

const ADAPTER_EXCEPTIONS: &str = "sqltide.adapter.exceptions";
const MUTATION_LOCK: &str = "sqltide.executor.workflow.main.target_mutation_lock";
const INVOCATIONS_TABLE: &str = "_sqltide_invocations";
const MANIFESTS_TABLE: &str = "_sqltide_manifests";

static MISSING_NAME_WARNED: AtomicBool = AtomicBool::new(false);
static REKEY_WARNED: Mutex<BTreeSet<String>> = Mutex::new(BTreeSet::new());

/// Print the missing-`name` deprecation warning, once per process.
pub(crate) fn warn_missing_name(py: Python<'_>, directory_name: &str) -> PyResult<()> {
    if MISSING_NAME_WARNED.swap(true, Ordering::Relaxed) {
        return Ok(());
    }
    print_to(py, "stderr", &missing_project_name_warning(directory_name))
}

/// `project_dir.resolve().name`.
fn directory_name(project_dir: &Any<'_>) -> PyResult<String> {
    project_dir
        .call_method0("resolve")?
        .getattr("name")?
        .extract()
}

/// The identity of the project in `project_dir`: its declared `name`, else its directory name
/// with a deprecation warning.
pub(crate) fn project_identity_of(project_dir: &Any<'_>) -> PyResult<String> {
    let directory: String = directory_name(project_dir)?;
    let path: PathBuf = project_dir.call_method0("resolve")?.extract()?;
    let resolved = project_identity(declared_project_name(&path).as_deref(), &directory);
    if resolved.from_directory {
        warn_missing_name(project_dir.py(), &directory)?;
    }
    Ok(resolved.identity)
}

/// The project identity that keys run history: the declared `name`, else the directory name.
#[pyfunction]
#[pyo3(signature = (*, project_dir))]
fn resolve_project_identity(project_dir: &Any<'_>) -> PyResult<String> {
    project_identity_of(project_dir)
}

fn count(connection: &Any<'_>, statement: String) -> PyResult<u64> {
    let rows: Any<'_> = connection
        .call_method1("query", (statement,))?
        .getattr("rows")?;
    match rows.try_iter()?.next() {
        Some(row) => row?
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

fn identities(connection: &Any<'_>, statement: String) -> PyResult<Vec<String>> {
    connection
        .call_method1("query", (statement,))?
        .getattr("rows")?
        .try_iter()?
        .map(|row| row?.get_item(0)?.str()?.extract())
        .collect()
}

fn quoted_list(values: &[String]) -> String {
    values
        .iter()
        .map(|value| format!("'{value}'"))
        .collect::<Vec<_>>()
        .join(", ")
}

/// The run history `keys` would move, and why it must not move.
pub(crate) struct HistoryMove {
    /// Invocations recorded under the old keys.
    pub(crate) rows: u64,
    /// Why moving them could take another project's history, if it could.
    pub(crate) refusal: Option<String>,
}

/// What moving the history matched by `keys` would do. `owners` are the identities whose
/// manifests mark history as this project's; `foreign_name` is an old key that must not be
/// another project's declared name.
pub(crate) fn plan_history_move(
    connection: &Any<'_>,
    database: &str,
    keys: &HistoryKeys<'_>,
    owners: &[&str],
    foreign_name: Option<&str>,
) -> PyResult<HistoryMove> {
    let tables: Vec<String> = identities(connection, history_tables_query(database))?;
    if !tables.iter().any(|table| table == INVOCATIONS_TABLE) {
        return Ok(HistoryMove {
            rows: 0,
            refusal: None,
        });
    }
    let rows: u64 = count(connection, history_row_count(database, keys))?;
    if rows == 0 || !tables.iter().any(|table| table == MANIFESTS_TABLE) {
        return Ok(HistoryMove {
            rows,
            refusal: None,
        });
    }
    let to: &str = keys.to;
    if let Some(name) = foreign_name
        && count(connection, foreign_manifest_count(database, name, to))? > 0
    {
        return Ok(HistoryMove {
            rows,
            refusal: Some(format!(
                "'{name}' is also the declared name of another project with manifests in this \
                 database"
            )),
        });
    }
    let claimed: Vec<String> = identities(
        connection,
        foreign_history_claims(database, &keys.predicate(), owners),
    )?;
    if !claimed.is_empty() {
        return Ok(HistoryMove {
            rows,
            refusal: Some(format!(
                "part of it was recorded by builds of project {}",
                quoted_list(&claimed)
            )),
        });
    }
    let existing: HistoryKeys<'_> = HistoryKeys {
        identity: Some(to),
        path_of_directory: None,
        to: "",
    };
    let occupied: Vec<String> = identities(
        connection,
        foreign_history_claims(database, &existing.predicate(), owners),
    )?;
    if !occupied.is_empty() {
        return Ok(HistoryMove {
            rows,
            refusal: Some(format!(
                "history already recorded under '{to}' was recorded by builds of project {}",
                quoted_list(&occupied)
            )),
        });
    }
    Ok(HistoryMove {
        rows,
        refusal: None,
    })
}

/// Move the history `keys` match; the caller holds the target mutation lock.
pub(crate) fn apply_history_move(
    connection: &Any<'_>,
    database: &str,
    keys: &HistoryKeys<'_>,
) -> PyResult<()> {
    for statement in history_rekey(database, keys) {
        connection.call_method1("execute_workflow_sql", (statement,))?;
    }
    Ok(())
}

fn warn_once(py: Python<'_>, database: &str, message: &str) -> PyResult<()> {
    let first: bool = REKEY_WARNED
        .lock()
        .map(|mut warned| warned.insert(database.to_owned()))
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

/// Move this project's run history from its directory name, and from the absolute project
/// paths earlier releases recorded, to its declared name in `database`. A no-op once moved.
/// Another run holding the target lock defers the move to a later connection; history that
/// looks like another project's, or a warehouse error, leaves the rows untouched and warns.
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
    let keys: HistoryKeys<'_> = HistoryKeys {
        identity: (directory != name).then_some(directory.as_str()),
        path_of_directory: Some(directory.as_str()),
        to: name.as_str(),
    };
    let foreign_name: Option<&str> = keys.identity;
    let plan = || plan_history_move(connection, database, &keys, &[name.as_str()], foreign_name);
    let refused = |reason: &str| {
        warn_once(
            py,
            database,
            &format!(
                "Warning: run history recorded under the project directory name '{directory}' in \
                 database '{database}' was left in place instead of moving to project '{name}': \
                 {reason}. Run `sqt rename-project {name} --from <previous name>` if this \
                 project had another name here."
            ),
        )
    };
    let attempt = || -> PyResult<()> {
        let first: HistoryMove = plan()?;
        if first.rows == 0 {
            return Ok(());
        }
        if let Some(reason) = &first.refusal {
            return refused(reason);
        }
        let lock: Any<'_> = attr(py, MUTATION_LOCK, "target_mutation_lock")?.call(
            (),
            Some(&py_kwargs!(py; connection = connection, database = database)?),
        )?;
        within(&lock, || {
            let fresh: HistoryMove = plan()?;
            if fresh.rows == 0 {
                return Ok(());
            }
            if let Some(reason) = &fresh.refusal {
                return refused(reason);
            }
            apply_history_move(connection, database, &keys)
        })
    };
    match attempt() {
        Ok(()) => Ok(()),
        Err(error) if is_instance(py, &error, "AdapterTargetMutationLockError")? => Ok(()),
        Err(error) if is_instance(py, &error, "AdapterError")? => warn_once(
            py,
            database,
            &format!(
                "Warning: run history recorded under the project directory name '{directory}' in \
                 database '{database}' could not be moved to project '{name}' and stays hidden \
                 until it is: {}",
                error.value(py)
            ),
        ),
        Err(error) => Err(error),
    }
}

pub(crate) fn register(module: &Bound<'_, PyModule>) -> PyResult<()> {
    module.add_function(wrap_pyfunction!(resolve_project_identity, module)?)
}
