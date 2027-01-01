//! Build command support: direct build result and execution evidence rendering, post-build
//! audit selection, protected-pipeline confirmation and the committed pipeline limit. Terminal
//! I/O goes through Python's `print`, `input` and `sys.stderr` so redirection and tests see it;
//! styling comes from the Python CLI style facade.

use std::collections::BTreeSet;

use pyo3::prelude::*;
use pyo3::types::{PyDict, PyFrozenSet, PyList, PyString};

use crate::artifacts::json_dumps;
use crate::cli::style::terminal_style;
use crate::direct_build::{Value, build, class, is_a, items, none, string, text, tuple};
use sqltide_planner::cli_style::CliStyle as Style;
use sqltide_planner::cli_text::{self, Item, ResultRow};

const NATIVE: &str = "sqltide._native";
const BUILD_MODELS: &str = "sqltide.cli.build.models";
const BUILD_EXCEPTIONS: &str = "sqltide.cli.build.exceptions";
const ENTRY_CONSTANTS: &str = "sqltide.cli.entry.constants";
const DIRECT_MODELS: &str = "sqltide.executor.direct.models";
const PLANNER_TYPES: &str = "sqltide.compiler.planner.types";
const DIRECT_MODE_LABEL: &str = "direct";

fn dict<'py>(py: Python<'py>, pairs: Vec<(&str, Value<'py>)>) -> PyResult<Value<'py>> {
    let dict: Bound<'py, PyDict> = PyDict::new(py);
    for (key, value) in pairs {
        dict.set_item(key, value)?;
    }
    Ok(dict.into_any())
}

fn list<'py>(py: Python<'py>, values: Vec<Value<'py>>) -> PyResult<Value<'py>> {
    Ok(PyList::new(py, values)?.into_any())
}

fn listed<'py>(py: Python<'py>, value: &Value<'py>) -> PyResult<Value<'py>> {
    list(py, items(value)?)
}

fn str_of<'py>(value: &Value<'py>) -> PyResult<Value<'py>> {
    Ok(value.str()?.into_any())
}

fn audit_label<'py>(audit: &Value<'py>) -> PyResult<Value<'py>> {
    let name: Value<'py> = audit.getattr("name")?;
    if name.is_truthy()? {
        return Ok(name);
    }
    audit.getattr("file_path")?.getattr("name")
}

fn audit_payload<'py>(py: Python<'py>, audit_result: &Value<'py>) -> PyResult<Value<'py>> {
    let mut audits: Vec<Value<'py>> = Vec::new();
    for audit in items(&audit_result.getattr("audit_results")?)? {
        audits.push(dict(
            py,
            vec![
                ("name", audit_label(&audit)?),
                ("passed", audit.getattr("passed")?),
                ("failing_row_count", audit.getattr("failing_row_count")?),
                ("severity", str_of(&audit.getattr("severity")?)?),
            ],
        )?);
    }
    list(py, audits)
}

/// One completed direct build as deterministic JSON.
#[pyfunction]
#[pyo3(signature = (*, result, adapter_name, audit_result))]
fn render_direct_build_json<'py>(
    py: Python<'py>,
    result: &Value<'py>,
    adapter_name: &Value<'py>,
    audit_result: &Value<'py>,
) -> PyResult<String> {
    let mut boundaries: Vec<Value<'py>> = Vec::new();
    for boundary in items(&result.getattr("boundaries")?)? {
        boundaries.push(dict(
            py,
            vec![
                ("model", boundary.getattr("model_name")?),
                (
                    "driving_input_relation",
                    boundary.getattr("driving_input_relation_name")?,
                ),
                (
                    "replay_boundary_mode",
                    str_of(&boundary.getattr("replay_boundary_mode")?)?,
                ),
                ("boundary_key", boundary.getattr("boundary_key")?),
                ("cutoff_value", boundary.getattr("cutoff_value")?),
                ("cutoff_inclusive", boundary.getattr("cutoff_inclusive")?),
            ],
        )?);
    }
    let mut replays: Vec<Value<'py>> = Vec::new();
    for replay in items(&result.getattr("replay_results")?)? {
        replays.push(dict(
            py,
            vec![
                ("model", replay.getattr("model_name")?),
                ("warehouse_written_rows", replay.getattr("written_rows")?),
            ],
        )?);
    }
    let payload: Value<'py> = dict(
        py,
        vec![
            ("mode", text(py, DIRECT_MODE_LABEL)),
            ("adapter", adapter_name.clone()),
            ("database", result.getattr("database")?),
            ("start_time", result.getattr("effective_start_time")?),
            (
                "preserved_sources",
                listed(py, &result.getattr("preserved_source_relation_names")?)?,
            ),
            (
                "created_sources",
                listed(py, &result.getattr("created_source_relation_names")?)?,
            ),
            (
                "dropped",
                listed(py, &result.getattr("dropped_relation_names")?)?,
            ),
            (
                "created",
                listed(py, &result.getattr("created_relation_names")?)?,
            ),
            ("boundary_time", result.getattr("boundary_time")?),
            ("boundaries", list(py, boundaries)?),
            ("replays", list(py, replays)?),
            ("audits", audit_payload(py, audit_result)?),
        ],
    )?;
    json_dumps(&payload, Some(2), false)
}

/// `written_rows` as a count, or `None` when the warehouse did not report one.
fn written_rows(replay: &Value<'_>) -> PyResult<Option<i64>> {
    let rows: Value<'_> = replay.getattr("written_rows")?;
    if rows.is_none() {
        Ok(None)
    } else {
        rows.extract().map(Some)
    }
}

fn rows_text(rows: Option<i64>) -> String {
    match rows {
        Some(rows) => cli_text::counted(rows.max(0) as usize, "row"),
        None => "rows not reported".to_owned(),
    }
}

/// One line per audit: `✓ audit name` when it passed, `✗ audit name   N failing rows` when not.
fn audit_rows(audit_result: &Value<'_>) -> PyResult<Vec<ResultRow>> {
    let mut rows: Vec<ResultRow> = Vec::new();
    for audit in items(&audit_result.getattr("audit_results")?)? {
        let passed: bool = audit.getattr("passed")?.is_truthy()?;
        let failing: String = match audit.getattr("failing_row_count")?.extract()? {
            Some(count) => cli_text::counted(count, "failing row"),
            None => "failed".to_owned(),
        };
        let severity: String = audit.getattr("severity")?.str()?.extract()?;
        rows.push(ResultRow {
            passed,
            name: format!("audit {}", audit_label(&audit)?.str()?),
            outcome: if passed {
                String::new()
            } else if severity.ends_with("warn") || severity.ends_with("warning") {
                format!("{failing} (warning)")
            } else {
                failing
            },
            elapsed: None,
        });
    }
    Ok(rows)
}

/// One completed direct build as operator-facing text: a line per replayed model and audit,
/// then the summary line. `verbose` adds the relations dropped and created and the replay
/// boundaries.
#[pyfunction]
#[pyo3(signature = (*, result, adapter_name, audit_result, verbose=false, elapsed_seconds=None))]
fn render_direct_build_text<'py>(
    py: Python<'py>,
    result: &Value<'py>,
    adapter_name: &Value<'py>,
    audit_result: &Value<'py>,
    verbose: bool,
    elapsed_seconds: Option<f64>,
) -> PyResult<String> {
    let style: Style = terminal_style(py)?;
    let boundaries: Vec<Value<'py>> = items(&result.getattr("boundaries")?)?;
    let mut rows: Vec<ResultRow> = Vec::new();
    let created_sources: Vec<String> = items(&result.getattr("created_source_relation_names")?)?
        .iter()
        .map(|name| name.str()?.extract())
        .collect::<PyResult<_>>()?;
    if !created_sources.is_empty() {
        rows.push(ResultRow {
            passed: true,
            name: "sources".to_owned(),
            outcome: format!("created {}", created_sources.join(", ")),
            elapsed: None,
        });
    }
    let mut total_rows: Option<i64> = None;
    let replays: Vec<Value<'py>> = items(&result.getattr("replay_results")?)?;
    for replay in &replays {
        let model: String = replay.getattr("model_name")?.str()?.extract()?;
        let rows_written: Option<i64> = written_rows(replay)?;
        if let Some(written) = rows_written {
            total_rows = Some(total_rows.unwrap_or(0) + written);
        }
        let mut source: Option<String> = None;
        for boundary in &boundaries {
            if boundary.getattr("model_name")?.str()?.to_str()? == model {
                source = Some(
                    boundary
                        .getattr("driving_input_relation_name")?
                        .str()?
                        .extract()?,
                );
            }
        }
        rows.push(ResultRow {
            passed: true,
            name: model,
            outcome: match source {
                Some(source) => format!(
                    "rebuilt in place, {} from {source}",
                    rows_text(rows_written)
                ),
                None => format!("rebuilt in place, {}", rows_text(rows_written)),
            },
            elapsed: None,
        });
    }
    rows.extend(audit_rows(audit_result)?);
    let mut lines: Vec<String> = cli_text::result_lines(style, &rows);
    if verbose {
        let names = |field: &str| -> PyResult<String> {
            let names: Vec<String> = items(&result.getattr(field)?)?
                .iter()
                .map(|name| name.str()?.extract())
                .collect::<PyResult<_>>()?;
            Ok(if names.is_empty() {
                "none".to_owned()
            } else {
                names.join(", ")
            })
        };
        let mut details: Vec<Item> = vec![
            Item::new("dropped", names("dropped_relation_names")?),
            Item::new("created", names("created_relation_names")?),
            Item::new("kept sources", names("preserved_source_relation_names")?),
            Item::new(
                "boundary time",
                result.getattr("boundary_time")?.str()?.to_string(),
            ),
        ];
        for boundary in &boundaries {
            let edge: &str = if boundary.getattr("cutoff_inclusive")?.is_truthy()? {
                "<="
            } else {
                "<"
            };
            details.push(Item::new(
                format!("replay {}", boundary.getattr("model_name")?.str()?),
                format!(
                    "{} where {} {edge} {}",
                    boundary.getattr("driving_input_relation_name")?.str()?,
                    boundary.getattr("boundary_key")?.str()?,
                    boundary.getattr("cutoff_value")?.str()?,
                ),
            ));
        }
        if !lines.is_empty() {
            lines.push(String::new());
        }
        lines.extend(cli_text::facts(
            style,
            "Relations",
            &format!(
                "{} ({})",
                result.getattr("database")?.str()?,
                adapter_name.str()?
            ),
            &details,
        ));
    } else if !lines.is_empty() {
        lines.push(String::new());
    }
    let mut detail: Vec<String> = vec![format!(
        "{} rebuilt in place in {}",
        cli_text::counted(result.getattr("created_relation_names")?.len()?, "relation"),
        result.getattr("database")?.str()?
    )];
    if let Some(total_rows) = total_rows {
        detail.push(cli_text::counted(total_rows.max(0) as usize, "row"));
    }
    let start_time: Value<'py> = result.getattr("effective_start_time")?;
    if !start_time.is_none() {
        detail.push(format!("replayed from {}", start_time.str()?));
    }
    let failed: usize = audit_result.getattr("error_failure_count")?.extract()?;
    if failed > 0 {
        detail.push(format!("{} failed", cli_text::counted(failed, "audit")));
    }
    if let Some(elapsed) = elapsed_seconds {
        detail.push(cli_text::seconds(elapsed));
    }
    let title: &str = if failed > 0 {
        "Build failed"
    } else {
        "Build complete"
    };
    lines.push(cli_text::summary(
        style,
        failed == 0,
        title,
        &detail.join(", "),
    ));
    Ok(lines.join("\n"))
}

/// One readable graceful-cancellation message after terminal Ctrl-C output.
#[pyfunction]
fn render_interrupted_build_message(py: Python<'_>) -> PyResult<String> {
    Ok(format!(
        "\n{}",
        cli_text::summary(
            terminal_style(py)?,
            false,
            "Build cancelled",
            "interrupted; recorded as cancelled"
        )
    ))
}

/// Bounded direct runtime evidence as JSON, without creating recovery state.
#[pyfunction]
#[pyo3(signature = (*, request, status, captures, execution, failed_step_id, error_message, audit_result=None))]
#[allow(clippy::too_many_arguments)]
fn render_direct_execution_json<'py>(
    py: Python<'py>,
    request: &Value<'py>,
    status: &Value<'py>,
    captures: &Value<'py>,
    execution: &Value<'py>,
    failed_step_id: &Value<'py>,
    error_message: &Value<'py>,
    audit_result: Option<&Value<'py>>,
) -> PyResult<String> {
    let mut captured: Vec<Value<'py>> = Vec::new();
    for capture in items(captures)? {
        let mut ranges: Vec<Value<'py>> = Vec::new();
        for range in items(&capture.getattr("ranges")?)? {
            ranges.push(dict(
                py,
                vec![
                    ("partition", range.getattr("partition_value")?),
                    ("lower", range.getattr("lower_value")?),
                    ("upper", range.getattr("upper_value")?),
                    ("cutoff", range.getattr("replay_cutoff_value")?),
                    ("cutoff_inclusive", range.getattr("cutoff_inclusive")?),
                ],
            )?);
        }
        captured.push(dict(
            py,
            vec![
                ("capture_id", capture.getattr("capture_id")?),
                ("model", capture.getattr("logical_model_name")?),
                (
                    "driving_input",
                    capture.getattr("driving_input_relation_name")?,
                ),
                ("boundary_mode", str_of(&capture.getattr("boundary_mode")?)?),
                ("captured_at", capture.getattr("captured_at")?),
                ("ranges", list(py, ranges)?),
            ],
        )?);
    }
    let results: Vec<Value<'py>> = items(&execution.getattr("statement_results")?)?;
    let mut completed: Vec<Value<'py>> = Vec::new();
    let mut outcomes: Vec<Value<'py>> = Vec::new();
    for result in &results {
        completed.push(result.getattr("step_id")?);
    }
    for result in &results {
        let mutation: Value<'py> = result.getattr("mutation_result")?;
        let query: Value<'py> = result.getattr("query_result")?;
        outcomes.push(dict(
            py,
            vec![
                ("step_id", result.getattr("step_id")?),
                ("error_message", result.getattr("error_message")?),
                (
                    "written_rows",
                    if mutation.is_none() {
                        none(py)
                    } else {
                        mutation.getattr("written_rows")?
                    },
                ),
                (
                    "returned_rows",
                    if query.is_none() {
                        none(py)
                    } else {
                        query.getattr("rows")?.len()?.into_pyobject(py)?.into_any()
                    },
                ),
            ],
        )?);
    }
    let audit_count = |name: &str| -> PyResult<Value<'py>> {
        match audit_result {
            Some(audit_result) if !audit_result.is_none() => audit_result.getattr(name),
            _ => Ok(none(py)),
        }
    };
    let payload: Value<'py> = dict(
        py,
        vec![
            ("status", status.clone()),
            ("workflow_id", request.getattr("workflow_id")?),
            ("database", request.getattr("database")?),
            ("captured_roots", list(py, captured)?),
            ("completed_steps", list(py, completed)?),
            ("failed_step", failed_step_id.clone()),
            ("error_message", error_message.clone()),
            (
                "audit_error_failure_count",
                audit_count("error_failure_count")?,
            ),
            (
                "audit_warning_failure_count",
                audit_count("warning_failure_count")?,
            ),
            ("statement_outcomes", list(py, outcomes)?),
        ],
    )?;
    Ok(json_dumps(&payload, Some(2), false)? + "\n")
}

/// Audits whose complete managed-model reference set was rebuilt, or every audit on a full
/// build.
#[pyfunction]
#[pyo3(signature = (*, audits, execution_model_names, full_build))]
fn select_direct_build_audits<'py>(
    py: Python<'py>,
    audits: &Value<'py>,
    execution_model_names: &Value<'py>,
    full_build: bool,
) -> PyResult<Value<'py>> {
    if full_build {
        return Ok(audits.clone());
    }
    let mut selected: Vec<Value<'py>> = Vec::new();
    for audit in items(audits)? {
        let referenced: Bound<'py, PyFrozenSet> =
            PyFrozenSet::new(py, items(&audit.getattr("referenced_model_names")?)?)?;
        if referenced.le(execution_model_names)? {
            selected.push(audit);
        }
    }
    tuple(py, selected)
}

/// Selected direct audits with model references rewritten to their live relations, resolved
/// before authoritative workflow construction.
#[pyfunction]
#[pyo3(signature = (*, preview, adapter_profile))]
fn prepare_direct_build_audits<'py>(
    py: Python<'py>,
    preview: &Value<'py>,
    adapter_profile: &Value<'py>,
) -> PyResult<Value<'py>> {
    let plan: Value<'py> = preview.getattr("plan")?;
    let modes: Value<'py> = class(py, PLANNER_TYPES, "DirectSelectionMode")?;
    let selection_mode: Value<'py> = plan.getattr("selection_mode")?;
    if selection_mode.eq(modes.getattr("CHANGED")?)?
        && !plan.getattr("execution_scope")?.is_truthy()?
    {
        return tuple(py, Vec::new());
    }
    let analysis: Value<'py> = preview.getattr("analysis")?;
    let compiled_project: Value<'py> = analysis.getattr("compiled_project")?;
    let mut names: Vec<Value<'py>> = Vec::new();
    for key in items(&plan.getattr("execution_scope")?)? {
        names.push(key.getattr("name")?);
    }
    let selected: Value<'py> = select_direct_build_audits(
        py,
        &compiled_project.getattr("audits")?,
        &PyFrozenSet::new(py, names)?.into_any(),
        selection_mode.eq(modes.getattr("ALL_MODELS")?)?,
    )?;
    let mut audits: Vec<Value<'py>> = Vec::new();
    for audit in items(&selected)? {
        if audit.getattr("warmup_seconds")?.eq(0)? {
            audits.push(audit);
        }
    }
    let database: Value<'py> = preview.getattr("database")?;
    let relation_names: Value<'py> = analysis
        .getattr("realized_project")?
        .getattr("relation_name_by_logical_key")?;
    let resolver: Bound<'py, PyDict> = PyDict::new(py);
    for model in items(&compiled_project.getattr("models")?)? {
        let key: Value<'py> = model.getattr("key")?;
        let relation: Value<'py> = relation_names.get_item(&key)?;
        resolver.set_item(
            key.getattr("name")?,
            PyString::new(py, &format!("{}.{}", database.str()?, relation.str()?)),
        )?;
    }
    let native: Bound<'py, PyModule> = py.import(NATIVE)?;
    let rewriter: Value<'py> = native.getattr("SqlReferenceRewriter")?.call(
        (),
        Some(&{
            let arguments: Bound<'py, PyDict> = PyDict::new(py);
            arguments.set_item("dialect", adapter_profile.getattr("sql_analysis_dialect")?)?;
            arguments
        }),
    )?;
    let replace_refs: Value<'py> = native.getattr("replace_refs")?;
    let mut prepared: Vec<Value<'py>> = Vec::new();
    for audit in audits {
        let arguments: Bound<'py, PyDict> = PyDict::new(py);
        arguments.set_item("sql", audit.getattr("query")?)?;
        arguments.set_item("resolver", &resolver)?;
        arguments.set_item("rewriter", &rewriter)?;
        let query: Value<'py> = replace_refs.call((), Some(&arguments))?;
        prepared.push(build(
            py,
            DIRECT_MODELS,
            "DirectBuildAudit",
            &[
                ("name", audit_label(&audit)?),
                ("query", query),
                ("severity", audit.getattr("severity")?),
                ("description", audit.getattr("description")?),
            ],
        )?);
    }
    tuple(py, prepared)
}

/// Protected pipelines containing at least one executing model.
#[pyfunction]
#[pyo3(signature = (*, compiled_project, execution_model_keys))]
pub(crate) fn build_protection_requirements<'py>(
    py: Python<'py>,
    compiled_project: &Value<'py>,
    execution_model_keys: &Value<'py>,
) -> PyResult<Value<'py>> {
    let mut requirements: Vec<Value<'py>> = Vec::new();
    for compiled_pipeline in items(&compiled_project.getattr("pipelines")?)? {
        let pipeline: Value<'py> = compiled_pipeline.getattr("pipeline")?;
        let protection: Value<'py> = pipeline.getattr("protection")?;
        if protection.is_none() {
            continue;
        }
        let mut executing: bool = false;
        for model in items(&compiled_pipeline.getattr("models")?)? {
            if execution_model_keys.contains(model.getattr("key")?)? {
                executing = true;
                break;
            }
        }
        if !executing {
            continue;
        }
        requirements.push(build(
            py,
            BUILD_MODELS,
            "BuildProtectionRequirement",
            &[
                ("pipeline_name", pipeline.getattr("name")?),
                ("warning", protection.getattr("warning")?),
                ("confirmation", protection.getattr("confirmation")?),
            ],
        )?);
    }
    tuple(py, requirements)
}

/// `print(message, file=sys.stderr)`, reading `sys.stderr` when called.
fn print_error(py: Python<'_>, message: &str) -> PyResult<()> {
    let arguments: Bound<'_, PyDict> = PyDict::new(py);
    arguments.set_item("file", py.import("sys")?.getattr("stderr")?)?;
    py.import("builtins")?
        .getattr("print")?
        .call((message,), Some(&arguments))?;
    Ok(())
}

/// `input(prompt).strip()`; without a terminal, an error whose help is `help`.
fn answer<'py>(py: Python<'py>, prompt: &str, help: &str) -> PyResult<Value<'py>> {
    crate::cli::output::answered(py, prompt, "build", help)
}

/// Render the connected plan and apply the common build confirmation policy.
#[pyfunction]
#[pyo3(signature = (*, options, plan_text, protection_requirements=None, question="Proceed with build?"))]
fn confirm_build<'py>(
    py: Python<'py>,
    options: &Value<'py>,
    plan_text: &Value<'py>,
    protection_requirements: Option<&Value<'py>>,
    question: &str,
) -> PyResult<bool> {
    let json_output: bool = options.getattr("json_output")?.is_truthy()?;
    let events_output: bool = options.getattr("events_output")?.is_truthy()?;
    let human: bool = !json_output && !events_output;
    if human {
        py.import("builtins")?
            .getattr("print")?
            .call1((plan_text,))?;
    }
    let requirements: Vec<Value<'py>> = match protection_requirements {
        Some(requirements) => items(requirements)?,
        None => Vec::new(),
    };
    let auto_approve = || -> PyResult<bool> { options.getattr("auto_approve")?.is_truthy() };
    if !requirements.is_empty() {
        let provided: Bound<'py, PyFrozenSet> =
            PyFrozenSet::new(py, items(&options.getattr("confirmations")?)?)?;
        for requirement in requirements {
            let pipeline_name: String = string(&requirement, "pipeline_name")?;
            let confirmation: Value<'py> = requirement.getattr("confirmation")?;
            print_error(
                py,
                &format!(
                    "PROTECTED PIPELINE: {pipeline_name}\n{}",
                    requirement.getattr("warning")?.str()?
                ),
            )?;
            if provided.contains(&confirmation)? {
                continue;
            }
            if auto_approve()? || json_output || events_output {
                print_error(
                    py,
                    &format!(
                        "Confirmation required: rerun with --confirm {}",
                        confirmation.str()?
                    ),
                )?;
                return Ok(false);
            }
            let entered: Value<'py> = answer(
                py,
                &format!(
                    "Type {} to build protected pipeline '{pipeline_name}': ",
                    confirmation.str()?
                ),
                &format!("rerun with --confirm {}", confirmation.str()?),
            )?;
            if entered.ne(&confirmation)? {
                print_error(py, "Protected pipeline confirmation did not match.")?;
                return Ok(false);
            }
        }
        crate::cli::output::mark_command_started();
        return Ok(true);
    }
    if !auto_approve()? {
        let response: Value<'py> = answer(
            py,
            &format!("\n{question} [y/N] "),
            "rerun with --auto-approve",
        )?
        .call_method0("lower")?;
        if !py
            .import(ENTRY_CONSTANTS)?
            .getattr("AFFIRMATIVE_RESPONSES")?
            .contains(response)?
        {
            return Ok(false);
        }
    }
    if human {
        py.import("builtins")?.getattr("print")?.call0()?;
    }
    // The summary line times the build itself, not the planning and the wait for an answer.
    crate::cli::output::mark_command_started();
    Ok(true)
}

/// The logical model keys a prepared build executes.
fn prepared_execution_keys<'py>(
    py: Python<'py>,
    preparation: &Value<'py>,
) -> PyResult<Bound<'py, PyFrozenSet>> {
    let mut keys: Vec<Value<'py>> = Vec::new();
    if is_a(preparation, BUILD_MODELS, "MixedWorkflowPreparation")? {
        keys.extend(items(
            &preparation
                .getattr("virtual")?
                .getattr("preview")?
                .getattr("run_execution_scope")?,
        )?);
        keys.extend(items(
            &preparation
                .getattr("direct")?
                .getattr("preview")?
                .getattr("plan")?
                .getattr("execution_scope")?,
        )?);
    } else if is_a(preparation, BUILD_MODELS, "VirtualWorkflowPreparation")? {
        keys.extend(items(
            &preparation
                .getattr("preview")?
                .getattr("run_execution_scope")?,
        )?);
    } else {
        keys.extend(items(
            &preparation
                .getattr("preview")?
                .getattr("plan")?
                .getattr("execution_scope")?,
        )?);
    }
    PyFrozenSet::new(py, keys)
}

/// Reject a build whose final execution closure spans more pipelines than its target allows.
#[pyfunction]
#[pyo3(signature = (*, analysis, selectors=None, preparation=None, exclude=None))]
fn validate_build_pipeline_limit<'py>(
    py: Python<'py>,
    analysis: &Value<'py>,
    selectors: Option<&Value<'py>>,
    preparation: Option<&Value<'py>>,
    exclude: Option<&Value<'py>>,
) -> PyResult<()> {
    let execution_keys: Value<'py> = match preparation.filter(|value| !value.is_none()) {
        Some(preparation) => prepared_execution_keys(py, preparation)?.into_any(),
        None => {
            let arguments: Bound<'py, PyDict> = PyDict::new(py);
            arguments.set_item("realized_project", analysis.getattr("realized_project")?)?;
            arguments.set_item("graph", analysis.getattr("graph")?)?;
            match selectors {
                Some(selectors) => arguments.set_item("selectors", selectors)?,
                None => arguments.set_item("selectors", tuple(py, Vec::new())?)?,
            }
            if let Some(exclude) = exclude {
                arguments.set_item("exclude", exclude)?;
            }
            py.import(NATIVE)?
                .getattr("resolve_selection")?
                .call((), Some(&arguments))?
                .getattr("execution_logical_model_keys")?
        }
    };
    let loaded_project: Value<'py> = analysis
        .getattr("discovered_inputs")?
        .getattr("loaded_project")?;
    if loaded_project.is_none() {
        return Ok(());
    }
    let effective: Value<'py> = loaded_project.getattr("effective_configuration")?;
    if effective.is_none() {
        return Ok(());
    }
    let max_pipelines: Value<'py> = effective.getattr("build")?.getattr("max_pipelines")?;
    if max_pipelines.is_none() {
        return Ok(());
    }
    let mut pipeline_names: BTreeSet<String> = BTreeSet::new();
    for model in items(&analysis.getattr("compiled_project")?.getattr("models")?)? {
        if execution_keys.contains(model.getattr("key")?)? {
            pipeline_names.insert(string(&model, "pipeline_name")?);
        }
    }
    if max_pipelines.ge(pipeline_names.len())? {
        return Ok(());
    }
    let names: Vec<String> = pipeline_names.into_iter().collect();
    let message: String = format!(
        "Build affects {} pipelines, exceeding max_pipelines={} for target '{}': {}",
        names.len(),
        max_pipelines.str()?,
        effective.getattr("target_name")?.str()?,
        names.join(", ")
    );
    Err(PyErr::from_value(
        class(py, BUILD_EXCEPTIONS, "BuildPipelineLimitError")?.call1((message,))?,
    ))
}

/// A virtual-environment build result for CLI output.
#[pyfunction]
#[pyo3(signature = (*, result, database, json_output, verbose=false, elapsed_seconds=None))]
fn render_virtual_build_result<'py>(
    py: Python<'py>,
    result: &Value<'py>,
    database: &Value<'py>,
    json_output: bool,
    verbose: bool,
    elapsed_seconds: Option<f64>,
) -> PyResult<String> {
    let bootstrap: Value<'py> = result.getattr("bootstrap")?;
    let deployment_id: Value<'py> = bootstrap.getattr("deployment_id")?;
    let replay_results: Value<'py> = result.getattr("replay_results")?;
    let root_reports: Value<'py> = bootstrap.getattr("root_reports")?;
    if json_output {
        let mut replays: Vec<Value<'py>> = Vec::new();
        for replay in items(&replay_results)? {
            replays.push(dict(
                py,
                vec![
                    ("root", replay.getattr("root_key")?.getattr("name")?),
                    ("warehouse_written_rows", replay.getattr("written_rows")?),
                ],
            )?);
        }
        let mut reports: Vec<Value<'py>> = Vec::new();
        for report in items(&root_reports)? {
            reports.push(dict(
                py,
                vec![
                    ("name", report.getattr("root_key")?.getattr("name")?),
                    ("state_kind", report.getattr("state_kind")?),
                    ("replay_strategy", report.getattr("replay_strategy")?),
                    (
                        "active_deployment_id",
                        report.getattr("active_deployment_id")?,
                    ),
                ],
            )?);
        }
        let payload: Value<'py> = dict(
            py,
            vec![
                ("deployment_id", deployment_id),
                ("boundary_time", result.getattr("boundary_time")?),
                ("replays", list(py, replays)?),
                ("root_reports", list(py, reports)?),
            ],
        )?;
        return json_dumps(&payload, Some(2), false);
    }
    let style: Style = terminal_style(py)?;
    let deployment: String = formatted(&deployment_id)?;
    let mut rows: Vec<ResultRow> = Vec::new();
    let mut total_rows: Option<i64> = None;
    let reports: Vec<Value<'py>> = items(&root_reports)?;
    for replay in items(&replay_results)? {
        let root_key: Value<'py> = replay.getattr("root_key")?;
        let rows_written: Option<i64> = written_rows(&replay)?;
        if let Some(written) = rows_written {
            total_rows = Some(total_rows.unwrap_or(0) + written);
        }
        let mut active: Option<String> = None;
        for report in &reports {
            if report.getattr("root_key")?.eq(&root_key)? {
                let id: Value<'py> = report.getattr("active_deployment_id")?;
                if !id.is_none() {
                    active = Some(formatted(&id)?);
                }
            }
        }
        rows.push(ResultRow {
            passed: true,
            name: formatted(&root_key.getattr("name")?)?,
            outcome: match active {
                Some(active) => format!(
                    "{}, staged beside published {active}",
                    rows_text(rows_written)
                ),
                None => format!("{}, staged", rows_text(rows_written)),
            },
            elapsed: None,
        });
    }
    let mut lines: Vec<String> = cli_text::result_lines(style, &rows);
    if verbose {
        let mut details: Vec<Item> = vec![Item::new(
            "boundary time",
            formatted(&result.getattr("boundary_time")?)?,
        )];
        for report in &reports {
            details.push(
                Item::new(
                    formatted(&report.getattr("root_key")?.getattr("name")?)?,
                    formatted(&report.getattr("replay_strategy")?)?.replace('_', " "),
                )
                .detail(
                    "state",
                    formatted(&report.getattr("state_kind")?)?.replace('_', " "),
                ),
            );
        }
        if !lines.is_empty() {
            lines.push(String::new());
        }
        lines.extend(cli_text::facts(style, "Deployment", &deployment, &details));
    } else if !lines.is_empty() {
        lines.push(String::new());
    }
    let mut detail: Vec<String> = vec![format!(
        "deployment {deployment} staged in {}",
        database.str()?
    )];
    if let Some(total_rows) = total_rows {
        detail.push(cli_text::counted(total_rows.max(0) as usize, "row"));
    }
    if let Some(elapsed) = elapsed_seconds {
        detail.push(cli_text::seconds(elapsed));
    }
    lines.push(cli_text::summary(
        style,
        true,
        "Build complete",
        &detail.join(", "),
    ));
    lines.extend(cli_text::next_block(
        "Next",
        &[
            (
                format!("sqt deployment audit {deployment}"),
                "check it".to_owned(),
            ),
            (
                format!("sqt deployment promote {deployment}"),
                "publish it to consumers".to_owned(),
            ),
        ],
    ));
    Ok(lines.join("\n"))
}

/// The result of a virtual build whose plan changes nothing: no deployment, no replays.
pub(crate) fn render_empty_virtual_build(
    py: Python<'_>,
    json_output: bool,
    elapsed_seconds: Option<f64>,
) -> PyResult<String> {
    if json_output {
        let payload: Value<'_> = dict(
            py,
            vec![
                ("deployment_id", py.None().into_bound(py)),
                ("boundary_time", py.None().into_bound(py)),
                ("replays", list(py, Vec::new())?),
                ("root_reports", list(py, Vec::new())?),
            ],
        )?;
        return json_dumps(&payload, Some(2), false);
    }
    let mut detail: Vec<String> = vec!["nothing to stage".to_owned()];
    if let Some(elapsed) = elapsed_seconds {
        detail.push(cli_text::seconds(elapsed));
    }
    Ok(format!(
        "\n{}",
        cli_text::summary(
            terminal_style(py)?,
            true,
            "Build complete",
            &detail.join(", ")
        )
    ))
}

/// `f"{value}"`.
pub(crate) fn formatted(value: &Value<'_>) -> PyResult<String> {
    value.call_method1("__format__", ("",))?.extract()
}

pub(crate) fn register(module: &Bound<'_, PyModule>) -> PyResult<()> {
    module.add_function(wrap_pyfunction!(render_direct_build_json, module)?)?;
    module.add_function(wrap_pyfunction!(render_direct_build_text, module)?)?;
    module.add_function(wrap_pyfunction!(render_interrupted_build_message, module)?)?;
    module.add_function(wrap_pyfunction!(render_direct_execution_json, module)?)?;
    module.add_function(wrap_pyfunction!(select_direct_build_audits, module)?)?;
    module.add_function(wrap_pyfunction!(prepare_direct_build_audits, module)?)?;
    module.add_function(wrap_pyfunction!(build_protection_requirements, module)?)?;
    module.add_function(wrap_pyfunction!(confirm_build, module)?)?;
    module.add_function(wrap_pyfunction!(render_virtual_build_result, module)?)?;
    module.add_function(wrap_pyfunction!(validate_build_pipeline_limit, module)?)
}
