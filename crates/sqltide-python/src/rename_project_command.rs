//! `sqt rename-project`: rename a project while its Kafka consumer groups, manifest history, run
//! history and project role assignments carry over to the new name.
//!
//! Every step is idempotent and the project config is edited last, so a failure leaves the old
//! name fully working and running the command again completes the rename.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

use pyo3::prelude::*;
use pyo3::types::{PyList, PyTuple};
use sqltide_clickhouse::metadata::manifest_identity_copy;
use sqltide_clickhouse::resources::database_scoped_consumer_group;
use sqltide_clickhouse::run_history::HistoryKeys;
use sqltide_config::project::PROJECT_CONFIG_FILE_NAME;
use sqltide_config::project_rename::{
    ProjectIdentityKeys, project_identity_keys, rename_project_text,
};

use crate::cli::python::{print, user_error};
use crate::control_store::{ControlStore, ProjectRenamePreview, default_control_store_url};
use crate::dev_server::support::attr;
use crate::handling::within;
use crate::project_identity::{
    HistoryPlan as HistoryCounts, copy_history, delete_copied_history, directory_keys, left_detail,
    plan_history_move, quoted_list,
};
use crate::py_kwargs;
use crate::realization::managed_source_consumer_groups;
use crate::workflow_statements::numbered;

const NATIVE: &str = "sqltide._native";
const ADAPTER_EXCEPTIONS: &str = "sqltide.adapter.exceptions";
const MUTATION_LOCK: &str = "sqltide.executor.workflow.main.target_mutation_lock";
const WAREHOUSE_WORKFLOW: &str = "sqltide.executor.workflow.main._execute_warehouse_workflow";
const CONTROL_STORE_ENV_VAR: &str = "SQLTIDE_CONTROL_STORE_URL";
const SQLITE_FILE_PREFIX: &str = "sqlite:///";
const INTERPOLATION_TOKEN_START: &str = "${";

type Any<'py> = Bound<'py, PyAny>;

/// The manifest history of one project target under the old and new identities.
struct ManifestPlan {
    from_identity: String,
    to_identity: String,
    target_name: String,
    database: String,
    /// Manifests recorded under the old identity and not yet under the new one.
    to_copy: usize,
    /// Manifests recorded under the old identity.
    recorded: usize,
    /// The pipelines the old identity's newest manifest on the target names.
    latest_pipelines: Vec<String>,
    /// Whether the new identity may already hold manifests of its own, as it does once a
    /// target being completed with `--from` has built under the new name.
    allow_existing: bool,
}

/// One run history move the rename makes: the old name's history, or (when completing with
/// `--from`) the history earlier releases recorded under the project directory name.
struct HistoryPlan {
    /// How the old keys read in the output.
    from_label: String,
    from_identity: Option<String>,
    /// Whether `from_identity` matches only rows releases before name keys recorded.
    identity_before_name_keys: bool,
    path_of_directory: Option<String>,
    to_identity: String,
    /// The identities whose manifests mark an invocation as this project's.
    owners: Vec<String>,
    counts: HistoryCounts,
    /// Invocations moved, once the rename is applied.
    moved: usize,
}

impl HistoryPlan {
    fn keys(&self) -> HistoryKeys<'_> {
        HistoryKeys {
            identity: self.from_identity.as_deref(),
            identity_before_name_keys: self.identity_before_name_keys,
            path_of_directory: self.path_of_directory.as_deref(),
            to: &self.to_identity,
        }
    }

    fn owners(&self) -> Vec<&str> {
        self.owners.iter().map(String::as_str).collect()
    }

    fn line(&self, applied: bool) -> String {
        let mut line: String = format!(
            "{}: {} invocation(s) {} from {} to '{}'",
            if self.path_of_directory.is_some() {
                "Directory run history"
            } else {
                "Run history"
            },
            if applied {
                self.moved.to_string()
            } else {
                self.counts.moving.to_string()
            },
            if applied { "moved" } else { "to move" },
            self.from_label,
            self.to_identity
        );
        if let Some(left) = left_detail(&self.counts) {
            line.push_str(&format!("; {left}"));
        }
        line
    }
}

/// The role assignments the rename moves, and where they live.
struct RolePlan<'py> {
    store: Bound<'py, ControlStore>,
    url: String,
    preview: ProjectRenamePreview,
}

/// Everything the rename would change, computed without writing anything.
struct RenamePlan<'py> {
    config_path: PathBuf,
    /// The name the warehouse and control store still record.
    current_name: String,
    new_name: String,
    /// Whether this run completes an earlier rename (`--from`) on another target.
    completing: bool,
    /// The identity to add to the project config, when existing groups need it.
    added_identity: Option<String>,
    /// `(source, database-scoped group)` for every managed source, unchanged by the rename.
    groups: Vec<(String, String)>,
    manifests: ManifestPlan,
    history: HistoryPlan,
    /// With `--from`, this project's history still under its directory name.
    directory_history: Option<HistoryPlan>,
    roles: Option<RolePlan<'py>>,
    other_targets: Vec<String>,
    /// The edited project config, or `None` when the config already carries the new name.
    edited_config: Option<String>,
}

fn fail(py: Python<'_>, message: &str) -> PyErr {
    user_error(py, message, None)
}

/// The new name, held to the rules the project config applies to `name`.
fn validated_name(py: Python<'_>, new_name: &str, current_name: &str) -> PyResult<String> {
    if new_name.trim().is_empty() {
        return Err(fail(py, "The new project name must be a non-empty string"));
    }
    if new_name.trim() != new_name {
        return Err(fail(
            py,
            "The new project name must not start or end with whitespace",
        ));
    }
    if new_name.contains(INTERPOLATION_TOKEN_START) {
        return Err(fail(
            py,
            "The new project name must be a committed literal and cannot be interpolated",
        ));
    }
    if new_name == current_name {
        return Err(fail(
            py,
            &format!("The project is already named '{current_name}'"),
        ));
    }
    Ok(new_name.to_owned())
}

/// The manifest ids one identity holds for the target, and the pipelines its newest manifest
/// names, or the reason they cannot be read.
fn manifest_history(
    client: &Any<'_>,
    database: &str,
    identity: &str,
    target_name: &str,
) -> PyResult<(BTreeSet<String>, Vec<String>)> {
    let py: Python<'_> = client.py();
    let snapshot: Any<'_> = client.call_method(
        "load_manifests",
        (),
        Some(&py_kwargs!(py;
            database = database,
            project_identity = identity,
            target_name = target_name,
            target_database = database,
        )?),
    )?;
    let unavailable: Any<'_> =
        attr(py, "sqltide.adapter.types", "AdapterOptionalStateStatus")?.getattr("UNAVAILABLE")?;
    if snapshot.getattr("status")?.eq(unavailable)? {
        let warning: Any<'_> = snapshot.getattr("warning")?;
        return Err(fail(
            py,
            &format!(
                "Manifest history is unavailable, so the rename cannot carry it over: {}",
                if warning.is_none() {
                    "no detail".to_owned()
                } else {
                    warning.str()?.to_string()
                }
            ),
        ));
    }
    let manifests: Vec<Any<'_>> = snapshot
        .getattr("manifests")?
        .try_iter()?
        .collect::<PyResult<_>>()?;
    // Newest first, as the manifest history query orders it.
    let latest_pipelines: Vec<String> = match manifests.first() {
        Some(latest) => latest.getattr("pipelines")?.extract()?,
        None => Vec::new(),
    };
    let ids: BTreeSet<String> = manifests
        .iter()
        .map(|manifest| manifest.getattr("manifest_id")?.extract())
        .collect::<PyResult<_>>()?;
    Ok((ids, latest_pipelines))
}

fn manifest_plan(
    client: &Any<'_>,
    from_identity: &str,
    to_identity: &str,
    target_name: &str,
    database: &str,
    allow_existing: bool,
) -> PyResult<ManifestPlan> {
    let py: Python<'_> = client.py();
    let (recorded, latest_pipelines) =
        manifest_history(client, database, from_identity, target_name)?;
    let (copied, _) = manifest_history(client, database, to_identity, target_name)?;
    let foreign: Vec<&String> = copied.difference(&recorded).collect();
    if !foreign.is_empty() && !allow_existing {
        return Err(fail(
            py,
            &format!(
                "Target '{target_name}' (database '{database}') already records {} manifest(s) \
                 for project '{to_identity}' that did not come from '{from_identity}'; another \
                 project already uses that name here. Choose a different name.",
                foreign.len()
            ),
        ));
    }
    Ok(ManifestPlan {
        from_identity: from_identity.to_owned(),
        to_identity: to_identity.to_owned(),
        target_name: target_name.to_owned(),
        database: database.to_owned(),
        to_copy: recorded.difference(&copied).count(),
        recorded: recorded.len(),
        latest_pipelines,
        allow_existing,
    })
}

/// The run history the old name records on the target, refused when builds of another
/// project are already recorded under the new name. Invocations another project's manifests
/// claim stay under the old name.
fn history_plan(
    client: &Any<'_>,
    from_identity: &str,
    to_identity: &str,
    database: &str,
) -> PyResult<HistoryPlan> {
    let py: Python<'_> = client.py();
    let mut plan: HistoryPlan = HistoryPlan {
        from_label: format!("'{from_identity}'"),
        from_identity: Some(from_identity.to_owned()),
        identity_before_name_keys: false,
        path_of_directory: None,
        to_identity: to_identity.to_owned(),
        owners: vec![from_identity.to_owned(), to_identity.to_owned()],
        counts: HistoryCounts::default(),
        moved: 0,
    };
    plan.counts = plan_history_move(client, database, &plan.keys(), &plan.owners())?;
    if !plan.counts.occupied_by.is_empty() {
        return Err(fail(
            py,
            &format!(
                "Run history of '{from_identity}' in database '{database}' cannot move to \
                 '{to_identity}': history already recorded under '{to_identity}' was recorded \
                 by builds of project {}. Choose a different name.",
                quoted_list(&plan.counts.occupied_by)
            ),
        ));
    }
    Ok(plan)
}

/// This project's run history still under its directory name, which a completing rename moves
/// to the new name once the old name's manifests are copied there.
fn directory_history_plan(
    client: &Any<'_>,
    project_dir: &Any<'_>,
    from_identity: &str,
    to_identity: &str,
    database: &str,
) -> PyResult<HistoryPlan> {
    let directory: String = project_dir
        .call_method0("resolve")?
        .getattr("name")?
        .extract()?;
    let keys: HistoryKeys<'_> = directory_keys(&directory, to_identity, Some(from_identity));
    let mut plan: HistoryPlan = HistoryPlan {
        from_label: format!("directory name '{directory}'"),
        from_identity: keys.identity.map(str::to_owned),
        identity_before_name_keys: keys.identity_before_name_keys,
        path_of_directory: Some(directory.clone()),
        to_identity: to_identity.to_owned(),
        owners: vec![to_identity.to_owned(), from_identity.to_owned()],
        counts: HistoryCounts::default(),
        moved: 0,
    };
    plan.counts = plan_history_move(client, database, &plan.keys(), &plan.owners())?;
    Ok(plan)
}

/// The control store the project uses: `--control-store-url`, then `SQLTIDE_CONTROL_STORE_URL`
/// in the invocation's environment, then the project-local store when it exists.
fn control_store_url(
    project_dir: &Any<'_>,
    option: &Any<'_>,
    environment: &Any<'_>,
) -> PyResult<Option<String>> {
    if option.is_truthy()? {
        return Ok(Some(option.extract()?));
    }
    let configured: Any<'_> = environment.call_method1("get", (CONTROL_STORE_ENV_VAR,))?;
    if configured.is_truthy()? {
        return Ok(Some(configured.extract()?));
    }
    let local: String = default_control_store_url(project_dir)?;
    let path: &str = local.strip_prefix(SQLITE_FILE_PREFIX).unwrap_or(&local);
    Ok(Path::new(path).exists().then_some(local))
}

fn role_plan<'py>(
    py: Python<'py>,
    url: Option<String>,
    from_project: &str,
    to_project: &str,
) -> PyResult<Option<RolePlan<'py>>> {
    let Some(url) = url else {
        return Ok(None);
    };
    let store: Bound<'py, ControlStore> = attr(py, NATIVE, "ControlStore")?
        .call((), Some(&py_kwargs!(py; url = &url)?))?
        .cast_into()?;
    let preview: ProjectRenamePreview =
        store
            .get()
            .preview_project_rename(py, from_project, to_project)?;
    if !preview.conflicts.is_empty() {
        return Err(fail(
            py,
            &format!(
                "Project '{to_project}' already holds role assignments that '{from_project}' \
                 also holds: {}. Revoke one of each pair, then run the rename again.",
                preview.conflicts.join(", ")
            ),
        ));
    }
    Ok(Some(RolePlan {
        store,
        url,
        preview,
    }))
}

fn other_targets(loaded_project: &Any<'_>, target_name: &str) -> PyResult<Vec<String>> {
    let configuration: Any<'_> = loaded_project.getattr("configuration")?;
    if configuration.is_none() {
        return Ok(Vec::new());
    }
    let mut names: Vec<String> = Vec::new();
    for entry in configuration
        .getattr("project")?
        .getattr("targets")?
        .try_iter()?
    {
        let name: String = entry?.get_item(0)?.extract()?;
        if name != target_name {
            names.push(name);
        }
    }
    Ok(names)
}

/// The old and new names when completing an earlier rename on another target: the config
/// must already carry `new_name`, and `from_name` must be the name it replaced.
fn completed_names(
    py: Python<'_>,
    from_name: &str,
    new_name: &str,
    config_name: &str,
) -> PyResult<(String, String)> {
    if from_name.trim().is_empty() || from_name.trim() != from_name {
        return Err(fail(
            py,
            "--from must be the previous project name, a non-empty string without surrounding \
             whitespace",
        ));
    }
    if from_name == new_name {
        return Err(fail(
            py,
            &format!(
                "--from names the previous project name and cannot be the new name '{new_name}'"
            ),
        ));
    }
    if from_name == config_name {
        return Err(fail(
            py,
            &format!(
                "sqltide_project.toml is still named '{config_name}'. Run `sqt rename-project \
                 {new_name}` without --from first; use --from only on the remaining targets \
                 after the config is renamed"
            ),
        ));
    }
    if new_name != config_name {
        return Err(fail(
            py,
            &format!(
                "With --from, the new name must be the name sqltide_project.toml already \
                 carries ('{config_name}'), not '{new_name}'"
            ),
        ));
    }
    Ok((from_name.to_owned(), new_name.to_owned()))
}

#[allow(clippy::too_many_arguments)]
fn plan_rename<'py>(
    py: Python<'py>,
    project_dir: &Any<'py>,
    new_name: &str,
    from_name: Option<&str>,
    database: &str,
    control_store_option: &Any<'py>,
    environment: &Any<'py>,
    client: &Any<'py>,
    loaded_project: &Any<'py>,
    analysis: &Any<'py>,
    adapter_profile: &Any<'py>,
) -> PyResult<RenamePlan<'py>> {
    let config_path: PathBuf = project_dir
        .call_method1("__truediv__", (PROJECT_CONFIG_FILE_NAME,))?
        .extract()?;
    let config_text: String = std::fs::read_to_string(&config_path).map_err(|error| {
        fail(
            py,
            &format!("Could not read {}: {error}", config_path.display()),
        )
    })?;
    let keys: ProjectIdentityKeys =
        project_identity_keys(&config_text).map_err(|message| fail(py, &message))?;
    let compiled: Any<'py> = analysis.getattr("compiled_project")?;
    let config_name: String = compiled.getattr("project_name")?.extract()?;
    let (current_name, new_name): (String, String) = match from_name {
        Some(from_name) => completed_names(py, from_name, new_name, &config_name)?,
        None => (
            config_name.clone(),
            validated_name(py, new_name, &config_name)?,
        ),
    };
    let completing: bool = from_name.is_some();
    let identity: Option<String> = compiled.getattr("consumer_group_identity")?.extract()?;
    if identity
        != keys
            .consumer_group_identity
            .map(|value| value.trim().to_owned())
    {
        return Err(fail(
            py,
            &format!(
                "The consumer group identity in {} does not match the loaded project; check \
                 the file and run the rename again",
                config_path.display()
            ),
        ));
    }
    refuse_live_group_drift(py, client, analysis, database)?;
    let before: Vec<(String, String)> = managed_source_consumer_groups(
        &compiled,
        adapter_profile,
        &current_name,
        identity.as_deref(),
    )?;
    let renamed = |identity: Option<&str>| {
        managed_source_consumer_groups(&compiled, adapter_profile, &new_name, identity)
    };
    // Keep the old name in the groups only when some group would otherwise change. A completing
    // run never edits the config, so its identity must already keep the groups.
    let added_identity: Option<String> =
        if !completing && identity.is_none() && renamed(None)? != before {
            Some(current_name.clone())
        } else {
            None
        };
    let after: Vec<(String, String)> = renamed(identity.as_deref().or(added_identity.as_deref()))?;
    let changed: Vec<String> = before
        .iter()
        .zip(&after)
        .filter(|(old, new)| old != new)
        .map(|((source, old), (_, new))| format!("{source}: '{old}' -> '{new}'"))
        .collect();
    if !changed.is_empty() || before.len() != after.len() {
        return Err(fail(
            py,
            &format!(
                "Renaming would change Kafka consumer groups, so sources would not resume from \
                 their committed offsets: {}{}",
                changed.join("; "),
                if completing {
                    format!(
                        ". Set consumer_group_identity = {} in sqltide_project.toml first",
                        quoted(&current_name)
                    )
                } else {
                    String::new()
                }
            ),
        ));
    }
    let groups: Vec<(String, String)> = before
        .into_iter()
        .map(|(source, group)| (source, database_scoped_consumer_group(&group, database)))
        .collect();
    let target_name: String = compiled.getattr("target_name")?.extract()?;
    let from_identity: String = if completing {
        current_name.clone()
    } else {
        attr(py, NATIVE, "resolve_manifest_project_identity")?
            .call((), Some(&py_kwargs!(py; analysis = analysis)?))?
            .extract()?
    };
    let manifests: ManifestPlan = manifest_plan(
        client,
        &from_identity,
        &new_name,
        &target_name,
        database,
        completing,
    )?;
    let history: HistoryPlan = history_plan(client, &current_name, &new_name, database)?;
    let roles: Option<RolePlan<'py>> = role_plan(
        py,
        control_store_url(project_dir, control_store_option, environment)?,
        &current_name,
        &new_name,
    )?;
    let moving_roles: usize = roles.as_ref().map_or(0, |roles| roles.preview.moving);
    let directory_history: Option<HistoryPlan> = if completing {
        Some(directory_history_plan(
            client,
            project_dir,
            &current_name,
            &new_name,
            database,
        )?)
    } else {
        None
    };
    if completing && manifests.recorded == 0 && history.counts.moving == 0 && moving_roles == 0 {
        return Err(fail(
            py,
            &format!(
                "Nothing on target '{target_name}' records project '{current_name}': it has no \
                 manifests or run history in database '{database}' and no role assignments in the control \
                 store. Either '{current_name}' is mistyped, or this target was never built \
                 under it and this control store holds no grants for it, in which case there \
                 is nothing to complete here."
            ),
        ));
    }
    if completing {
        refuse_foreign_history(
            py,
            &compiled,
            identity.as_deref(),
            &current_name,
            &manifests,
        )?;
    }
    let edited_config: Option<String> = if completing {
        None
    } else {
        Some(
            rename_project_text(&config_text, &new_name, added_identity.as_deref())
                .map_err(|message| fail(py, &message))?,
        )
    };
    Ok(RenamePlan {
        config_path,
        current_name,
        new_name,
        completing,
        added_identity,
        groups,
        manifests,
        history,
        directory_history,
        roles,
        other_targets: other_targets(loaded_project, &target_name)?,
        edited_config,
    })
}

/// Refuse to complete a rename from a name whose history on the target belongs to another
/// project: merging it would make destroy planning treat that project's pipelines as this
/// project's retired ones. A `consumer_group_identity` must equal OLD_NAME; without one, the
/// newest OLD_NAME manifest must share a pipeline with the compiled project.
fn refuse_foreign_history(
    py: Python<'_>,
    compiled: &Any<'_>,
    identity: Option<&str>,
    from_name: &str,
    manifests: &ManifestPlan,
) -> PyResult<()> {
    let foreign = |detail: String| -> PyErr {
        fail(
            py,
            &format!(
                "The history of '{from_name}' on target '{}' does not look like this project's: \
                 {detail}. Pass the name this project had before the rename to --from.",
                manifests.target_name
            ),
        )
    };
    if let Some(identity) = identity {
        if identity != from_name {
            return Err(foreign(format!(
                "sqltide_project.toml keeps consumer_group_identity = {}, not {}",
                quoted(identity),
                quoted(from_name)
            )));
        }
        return Ok(());
    }
    if manifests.recorded == 0 {
        return Ok(());
    }
    let current: Vec<String> = compiled
        .getattr("pipelines")?
        .try_iter()?
        .map(|pipeline| pipeline?.getattr("pipeline")?.getattr("name")?.extract())
        .collect::<PyResult<_>>()?;
    if manifests
        .latest_pipelines
        .iter()
        .any(|name| current.contains(name))
    {
        return Ok(());
    }
    Err(foreign(format!(
        "its latest manifest names pipelines {} and none of them is in this project",
        manifests.latest_pipelines.join(", ")
    )))
}

/// Refuse when a managed Kafka table on the target already consumes as a different consumer
/// group than the project declares: pinning `consumer_group_identity` to the current name would
/// then keep a group the live tables do not use.
fn refuse_live_group_drift(
    py: Python<'_>,
    client: &Any<'_>,
    analysis: &Any<'_>,
    database: &str,
) -> PyResult<()> {
    if !client
        .call_method1("database_exists", (database,))?
        .is_truthy()?
    {
        return Ok(());
    }
    let catalog: Any<'_> = client.call_method1("load_catalog", (database,))?;
    let drifts = crate::plan_warnings::consumer_group_drifts(analysis, &catalog, database)?;
    if drifts.is_empty() {
        return Ok(());
    }
    let tables: Vec<String> = drifts
        .iter()
        .map(|(_, drift)| {
            format!(
                "{} consumes as '{}' but the project declares '{}'",
                drift.table_name, drift.live_group, drift.declared_group
            )
        })
        .collect();
    Err(fail(
        py,
        &format!(
            "Kafka consumer groups on database '{database}' already differ from the project \
             declaration: {}. `sqt plan` shows this as a consumer group drift warning. Resolve \
             the drift before renaming, for example by restoring the name or \
             consumer_group_identity the live tables were created with.",
            tables.join("; ")
        ),
    ))
}

fn quoted(value: &str) -> String {
    sqltide_config::project_rename::toml_basic_string(value)
}

fn render_plan(plan: &RenamePlan<'_>, applied: bool) -> String {
    let manifests: &ManifestPlan = &plan.manifests;
    let mut lines: Vec<String> = vec![
        if applied {
            "Project Renamed".to_owned()
        } else {
            "Rename Project Preview".to_owned()
        },
        format!("Project: {} -> {}", plan.current_name, plan.new_name),
        format!(
            "Target: {} (database {})",
            manifests.target_name, manifests.database
        ),
    ];
    if plan.completing {
        lines.push(format!(
            "Config: {} already named {}; unchanged",
            plan.config_path.display(),
            quoted(&plan.new_name)
        ));
    } else {
        lines.push(format!("Config: {}", plan.config_path.display()));
        lines.push(format!("  name = {}", quoted(&plan.new_name)));
    }
    if let Some(identity) = &plan.added_identity {
        lines.push(format!(
            "  consumer_group_identity = {} (added so existing Kafka consumer groups stay the same)",
            quoted(identity)
        ));
    }
    lines.push(format!(
        "Kafka consumer groups: {} unchanged",
        plan.groups.len()
    ));
    lines.extend(
        plan.groups
            .iter()
            .map(|(source, group)| format!("  - {source}: {group}")),
    );
    lines.push(format!(
        "Manifest history: {} of {} manifest(s) {} from '{}' to '{}'",
        manifests.to_copy,
        manifests.recorded,
        if applied { "copied" } else { "to copy" },
        manifests.from_identity,
        manifests.to_identity
    ));
    lines.push(plan.history.line(applied));
    if let Some(directory) = &plan.directory_history {
        lines.push(directory.line(applied));
    }
    match &plan.roles {
        None => lines.push("Role assignments: no control store in use".to_owned()),
        Some(roles) => lines.push(format!(
            "Role assignments: {} {} from '{}' to '{}'{} (control store {})",
            roles.preview.moving,
            if applied { "moved" } else { "to move" },
            plan.current_name,
            plan.new_name,
            if roles.preview.existing > 0 {
                format!(
                    "; {} already recorded under '{}'",
                    roles.preview.existing, plan.new_name
                )
            } else {
                String::new()
            },
            redacted_url(&roles.url)
        )),
    }
    if !plan.other_targets.is_empty() && !plan.completing {
        lines.push(format!(
            "Other targets keep manifest and run history under '{}' until you run \
             `sqt rename-project {} --from {} --target <target>` there: {}",
            plan.current_name,
            plan.new_name,
            plan.current_name,
            plan.other_targets.join(", ")
        ));
        if plan.roles.is_some() {
            lines.push(
                "Role grants move for this whole control store. If other targets share it, \
                 their UI users lose those grants until those targets run the renamed config."
                    .to_owned(),
            );
        }
    }
    lines.push(if applied {
        "Restart any running `sqt dev` server to pick up the new name.".to_owned()
    } else {
        "Dry run: nothing was changed. Run again with --apply to rename.".to_owned()
    });
    lines.join("\n")
}

/// A control store URL without its password.
fn redacted_url(url: &str) -> String {
    let Some((scheme, rest)) = url.split_once("://") else {
        return url.to_owned();
    };
    let Some((credentials, host)) = rest.rsplit_once('@') else {
        return url.to_owned();
    };
    match credentials.split_once(':') {
        Some((user, _)) => format!("{scheme}://{user}:***@{host}"),
        None => url.to_owned(),
    }
}

/// Run `body` under the target mutation lock; refuse while a run holds it. Nothing runs when
/// the database does not exist: nothing was ever built there.
fn locked<T: Default>(
    client: &Any<'_>,
    database: &str,
    body: impl FnOnce() -> PyResult<T>,
) -> PyResult<T> {
    let py: Python<'_> = client.py();
    if !client
        .call_method1("database_exists", (database,))?
        .is_truthy()?
    {
        return Ok(T::default());
    }
    let lock: Any<'_> = attr(py, MUTATION_LOCK, "target_mutation_lock")?.call(
        (),
        Some(&py_kwargs!(py; connection = client, database = database)?),
    )?;
    within(&lock, body).map_err(|error| {
        let locked: bool = attr(py, ADAPTER_EXCEPTIONS, "AdapterTargetMutationLockError")
            .and_then(|class| error.value(py).is_instance(&class))
            .unwrap_or(false);
        if !locked {
            return error;
        }
        let refused: PyErr = fail(
            py,
            &format!(
                "A run is active on target database '{database}' ({}). Wait for it to finish, \
                 then run the rename again.",
                error.value(py)
            ),
        );
        refused.set_cause(py, Some(error));
        refused
    })
}

/// Copy the manifest history and the run history under the target mutation lock. The run
/// history keeps its rows under the old name until the rename has finished.
fn copy_manifests(
    client: &Any<'_>,
    plan: &ManifestPlan,
    histories: &[&HistoryPlan],
) -> PyResult<usize> {
    locked(client, &plan.database, || {
        let fresh: ManifestPlan = manifest_plan(
            client,
            &plan.from_identity,
            &plan.to_identity,
            &plan.target_name,
            &plan.database,
            plan.allow_existing,
        )?;
        // The directory history moves only once the old name's manifests are copied, because
        // they are what mark it as this project's.
        let (old_name, directory) = histories.split_at(1);
        for history in old_name {
            copy_history(client, &plan.database, &history.keys(), &history.owners())?;
        }
        if fresh.to_copy > 0 {
            copy_manifest_rows(client, plan)?;
        }
        for history in directory {
            copy_history(client, &plan.database, &history.keys(), &history.owners())?;
        }
        Ok(fresh.to_copy)
    })
}

/// Copy the manifest history to the new name, checked by reading it back.
fn copy_manifest_rows(client: &Any<'_>, plan: &ManifestPlan) -> PyResult<()> {
    let py: Python<'_> = client.py();
    let statement: String = manifest_identity_copy(
        &plan.database,
        &plan.from_identity,
        &plan.to_identity,
        &plan.target_name,
        &plan.database,
    );
    let rendered: Any<'_> = PyTuple::new(py, [statement])?.into_any();
    let statements: Vec<Any<'_>> = numbered(&rendered, 1, "copy_manifest_history", "FINALIZATION")?;
    attr(py, WAREHOUSE_WORKFLOW, "execute_warehouse_workflow")?.call(
        (),
        Some(&py_kwargs!(py; statements = PyTuple::new(py, statements)?, connection = client)?),
    )?;
    let after: ManifestPlan = manifest_plan(
        client,
        &plan.from_identity,
        &plan.to_identity,
        &plan.target_name,
        &plan.database,
        plan.allow_existing,
    )?;
    if after.to_copy != 0 {
        return Err(fail(
            py,
            &format!(
                "{} manifest(s) were not copied to '{}'; run the rename again",
                after.to_copy, plan.to_identity
            ),
        ));
    }
    Ok(())
}

/// Finish the run history moves once the rename has succeeded: copy anything recorded since,
/// then delete the rows under the old keys that have a copy. Returns the invocations moved.
fn finish_history(
    client: &Any<'_>,
    database: &str,
    histories: &[&HistoryPlan],
) -> PyResult<Vec<usize>> {
    let py: Python<'_> = client.py();
    let moved: Vec<usize> = locked(client, database, || {
        histories
            .iter()
            .map(|history| {
                let keys: HistoryKeys<'_> = history.keys();
                let owners: Vec<&str> = history.owners();
                copy_history(client, database, &keys, &owners)?;
                delete_copied_history(client, database, &keys, &owners)
            })
            .collect()
    })?;
    for history in histories {
        let left: u64 =
            plan_history_move(client, database, &history.keys(), &history.owners())?.moving;
        if left != 0 {
            return Err(fail(
                py,
                &format!(
                    "{left} run(s) under {} were not moved to '{}'",
                    history.from_label, history.to_identity
                ),
            ));
        }
    }
    Ok(moved)
}

/// Write the edited config next to the original and move it into place.
fn write_config(path: &Path, text: &str) -> std::io::Result<()> {
    let staged: PathBuf = path.with_file_name(format!(
        ".{}.rename-project",
        path.file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("project")
    ));
    std::fs::write(&staged, text)?;
    if let Ok(metadata) = std::fs::metadata(path) {
        std::fs::set_permissions(&staged, metadata.permissions())?;
    }
    std::fs::rename(&staged, path).inspect_err(|_| {
        let _ = std::fs::remove_file(&staged);
    })
}

fn apply_rename(py: Python<'_>, client: &Any<'_>, plan: &mut RenamePlan<'_>) -> PyResult<()> {
    let histories: Vec<&HistoryPlan> = std::iter::once(&plan.history)
        .chain(plan.directory_history.as_ref())
        .collect();
    copy_manifests(client, &plan.manifests, &histories)?;
    let moved: Vec<String> = match &plan.roles {
        Some(roles) => roles
            .store
            .get()
            .rename_project(py, &plan.current_name, &plan.new_name)?,
        None => Vec::new(),
    };
    if let Some(edited_config) = &plan.edited_config
        && let Err(error) = write_config(&plan.config_path, edited_config)
    {
        let mut message: String = format!(
            "Could not write {}: {error}. The project keeps its old name",
            plan.config_path.display()
        );
        if let Some(roles) = &plan.roles
            && !moved.is_empty()
            && let Err(restore) = roles.store.get().restore_project_rename(
                py,
                &moved,
                &plan.current_name,
                &plan.new_name,
            )
        {
            message.push_str(&format!(
                "; its role assignments stayed under '{}' ({restore}), so run the rename \
                 again to finish",
                plan.new_name
            ));
        }
        return Err(fail(py, &message));
    }
    let moved: Vec<usize> =
        finish_history(client, &plan.manifests.database, &histories).map_err(|error| {
            let finished: PyErr = fail(
                py,
                &format!(
                    "The project is renamed, but its run history did not finish moving ({}). \
                     Run `sqt rename-project {} --from {}` with --apply to finish.",
                    error.value(py),
                    plan.new_name,
                    plan.current_name
                ),
            );
            finished.set_cause(py, Some(error));
            finished
        })?;
    plan.history.moved = moved.first().copied().unwrap_or(0);
    if let Some(directory) = &mut plan.directory_history {
        directory.moved = moved.get(1).copied().unwrap_or(0);
    }
    Ok(())
}

/// Preview the rename of the project, or apply it with `apply`.
#[pyfunction]
#[pyo3(signature = (
    *, pipelines_root, project_dir, new_name, database, control_store_url, apply, client,
    loaded_project, adapter_profile, from_name = None, environment = None,
))]
#[allow(clippy::too_many_arguments)]
fn run_rename_project<'py>(
    py: Python<'py>,
    pipelines_root: Any<'py>,
    project_dir: Any<'py>,
    new_name: String,
    database: Any<'py>,
    control_store_url: Any<'py>,
    apply: bool,
    client: Any<'py>,
    loaded_project: Any<'py>,
    adapter_profile: Any<'py>,
    from_name: Option<String>,
    environment: Option<Any<'py>>,
) -> PyResult<i64> {
    let environment: Any<'py> = match environment {
        Some(environment) if environment.is_truthy()? => environment,
        _ => pyo3::types::PyDict::new(py).into_any(),
    };
    let analysis: Any<'py> = attr(py, NATIVE, "analyze_project")?.call(
        (),
        Some(&py_kwargs!(py;
            pipelines_root = pipelines_root,
            loaded_project = &loaded_project,
            adapter_profile = &adapter_profile,
        )?),
    )?;
    let pipelines: Any<'py> = PyList::new(
        py,
        analysis
            .getattr("compile_inputs")?
            .getattr("pipelines")?
            .try_iter()?
            .collect::<PyResult<Vec<_>>>()?,
    )?
    .into_any();
    let database: String =
        crate::cli::invocation::resolve_default_database(py, &pipelines, database)?.extract()?;
    let mut plan: RenamePlan<'py> = plan_rename(
        py,
        &project_dir,
        &new_name,
        from_name.as_deref(),
        &database,
        &control_store_url,
        &environment,
        &client,
        &loaded_project,
        &analysis,
        &adapter_profile,
    )?;
    if !apply {
        print(py, &render_plan(&plan, false))?;
        return Ok(0);
    }
    apply_rename(py, &client, &mut plan)?;
    print(py, &render_plan(&plan, true))?;
    Ok(0)
}

pub(crate) fn register(module: &Bound<'_, PyModule>) -> PyResult<()> {
    module.add_function(wrap_pyfunction!(run_rename_project, module)?)
}
