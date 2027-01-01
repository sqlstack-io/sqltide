//! The `sqltide._native` extension module: the only crate that knows about Python.

#![forbid(unsafe_code)]

mod access;
mod actual_state;
mod adopted_sources;
mod analysis;
mod artifacts;
mod audit_command;
mod audit_discovery;
mod audit_execution;
mod authorization;
mod backfill;
mod build_cli;
mod build_command;
mod build_entry;
mod build_preview;
mod build_workflow;
pub(crate) mod cli;
mod clickhouse;
mod clickhouse_adapter;
mod clickhouse_catalog;
mod clickhouse_connection;
mod clickhouse_health;
mod clickhouse_lifecycle;
mod clickhouse_metadata;
mod clickhouse_readiness;
mod clickhouse_runtime;
mod compilation;
mod compile;
mod compile_artifacts;
mod compile_command;
mod config;
mod control_store;
mod deployment_command;
mod deployment_resolution;
mod destruction;
mod destruction_command;
mod destruction_execution;
mod destruction_planning;
mod destruction_store;
mod dev_server;
mod direct_build;
mod direct_plan;
mod discovery;
mod events;
mod execution_results;
mod executor;
mod graph;
mod handling;
mod janitor_command;
mod kafka_offsets;
mod macros;
mod maintenance_command;
mod model_analysis;
mod model_sql;
mod observation;
mod pipeline_load;
mod plan_render;
mod plan_warnings;
mod planner;
mod planner_support;
mod polyglot;
mod population;
mod population_planning;
mod project_analysis;
mod project_discovery;
mod project_identity;
mod promotion_command;
mod realization;
mod reconcile_command;
mod recovery;
mod rename_project_command;
mod row_error_policy;
mod rules;
mod run_events;
mod selection;
mod selection_names;
mod sensors;
mod shapes;
mod sources;
mod sql_scan;
mod sql_tests_command;
mod test_command;
mod test_discovery;
mod testing;
mod timestamps;
mod toml;
mod workflow;
mod workflow_statements;

use pyo3::exceptions::PyValueError;
use pyo3::prelude::*;
use pyo3::types::{PyDict, PyFloat, PyList};
use sqltide_sqltext::model_header::{HeaderValue, parse_model_header as parse_header};

/// Parse MODEL header text into a dict, raising `ValueError` with the syntax error message.
#[pyfunction]
fn parse_model_header<'py>(py: Python<'py>, header: &str) -> PyResult<Bound<'py, PyAny>> {
    let entries = parse_header(header).map_err(PyValueError::new_err)?;
    map_object(py, &entries)
}

fn map_object<'py>(
    py: Python<'py>,
    entries: &[(String, HeaderValue)],
) -> PyResult<Bound<'py, PyAny>> {
    let mapping = PyDict::new(py);
    for (key, value) in entries {
        mapping.set_item(key, value_object(py, value)?)?;
    }
    Ok(mapping.into_any())
}

fn value_object<'py>(py: Python<'py>, value: &HeaderValue) -> PyResult<Bound<'py, PyAny>> {
    Ok(match value {
        HeaderValue::Null => py.None().into_bound(py),
        HeaderValue::Bool(flag) => flag.into_pyobject(py)?.to_owned().into_any(),
        HeaderValue::Integer(digits) => py
            .import("builtins")?
            .getattr("int")?
            .call1((digits.as_str(),))?,
        HeaderValue::Float(number) => PyFloat::new(py, *number).into_any(),
        HeaderValue::Text(text) | HeaderValue::Word(text) => text.into_pyobject(py)?.into_any(),
        HeaderValue::List(items) | HeaderValue::Set(items) => {
            let list = PyList::empty(py);
            for item in items {
                list.append(value_object(py, item)?)?;
            }
            list.into_any()
        }
        HeaderValue::Map(entries) => map_object(py, entries)?,
    })
}

#[pymodule]
fn _native(module: &Bound<'_, PyModule>) -> PyResult<()> {
    module.add_function(wrap_pyfunction!(parse_model_header, module)?)?;
    access::register(module)?;
    actual_state::register(module)?;
    adopted_sources::register(module)?;
    analysis::register(module)?;
    artifacts::register(module)?;
    audit_discovery::register(module)?;
    backfill::register(module)?;
    build_cli::register(module)?;
    build_command::register(module)?;
    build_entry::register(module)?;
    build_preview::register(module)?;
    build_workflow::register(module)?;
    cli::register(module)?;
    clickhouse::register(module)?;
    clickhouse_adapter::register(module)?;
    clickhouse_catalog::register(module)?;
    clickhouse_health::register(module)?;
    clickhouse_lifecycle::register(module)?;
    clickhouse_metadata::register(module)?;
    clickhouse_readiness::register(module)?;
    clickhouse_runtime::register(module)?;
    compilation::register(module)?;
    compile::register(module)?;
    compile_artifacts::register(module)?;
    compile_command::register(module)?;
    test_command::register(module)?;
    audit_command::register(module)?;
    destruction_command::register(module)?;
    graph::register(module)?;
    macros::register(module)?;
    model_analysis::register(module)?;
    model_sql::register(module)?;
    observation::register(module)?;
    run_events::register(module)?;
    janitor_command::register(module)?;
    deployment_command::register(module)?;
    promotion_command::register(module)?;
    reconcile_command::register(module)?;
    project_identity::register(module)?;
    rename_project_command::register(module)?;
    maintenance_command::register(module)?;
    sql_tests_command::register(module)?;
    audit_execution::register(module)?;
    recovery::register(module)?;
    pipeline_load::register(module)?;
    discovery::register(module)?;
    config::register(module)?;
    deployment_resolution::register(module)?;
    destruction::register(module)?;
    destruction_execution::register(module)?;
    destruction_planning::register(module)?;
    authorization::register(module)?;
    control_store::register(module)?;
    destruction_store::register(module)?;
    clickhouse_connection::register(module)?;
    kafka_offsets::register(module)?;
    dev_server::register(module)?;
    events::register(module)?;
    direct_build::register(module)?;
    direct_plan::register(module)?;
    execution_results::register(module)?;
    executor::register(module)?;
    plan_render::register(module)?;
    planner::register(module)?;
    planner_support::register(module)?;
    polyglot::register(module)?;
    project_analysis::register(module)?;
    project_discovery::register(module)?;
    realization::register(module)?;
    population_planning::register(module)?;
    row_error_policy::register(module)?;
    plan_warnings::register(module)?;
    rules::register(module)?;
    selection::register(module)?;
    sensors::register(module)?;
    sources::register(module)?;
    sql_scan::register(module)?;
    test_discovery::register(module)?;
    testing::register(module)?;
    timestamps::register(module)?;
    toml::register(module)?;
    shapes::register(module)
}
