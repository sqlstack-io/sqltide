//! Selection routes for the shared selection bar: what a `--select` text names in the compiled
//! project, read with the grammar every command uses, and the values its selector kinds take.

use std::collections::BTreeMap;

use pyo3::prelude::*;

use super::app::Call;
use super::http::{HttpReply, Outcome, integer, object, text};
use super::routes::{servable, state};
use crate::direct_build::items;
use crate::selection_names::selected_model_names;
use sqltide_json::JsonValue;
use sqltide_planner::selection::Grammar;

/// The compiled project's version, which the bar keys its cached answers by.
fn snapshot_id(call: &Call<'_, '_>) -> PyResult<JsonValue> {
    let outcome = state(call).call_method0("current_servable_outcome")?;
    Ok(text(outcome.getattr("version_key")?.str()?.to_string()))
}

fn problem(message: String) -> JsonValue {
    object(vec![
        ("code", JsonValue::Null),
        ("message", text(message)),
        ("help", JsonValue::Null),
        ("location", JsonValue::Null),
        ("suggestions", JsonValue::Array(Vec::new())),
        ("refused", JsonValue::Null),
    ])
}

/// `GET /api/selection`: one page of the model names `select` names, their count, or why the
/// selection is refused.
pub(crate) fn evaluate_selection(call: &Call<'_, '_>) -> Outcome<HttpReply> {
    let py: Python<'_> = call.py;
    let analysis = servable(call)?;
    let select: String = call.query_text(0).unwrap_or_default();
    let exclude: String = call.query_text(1).unwrap_or_default();
    let offset: usize = usize::try_from(call.query_int(2, 0)).unwrap_or(0);
    let limit: usize = usize::try_from(call.query_int(3, 200)).unwrap_or(200);
    let pipelines = analysis
        .getattr("realized_project")?
        .getattr("project")?
        .getattr("pipelines")?;
    let texts = |text: &str| {
        let text: Vec<&str> = [text.trim()]
            .into_iter()
            .filter(|t| !t.is_empty())
            .collect();
        pyo3::types::PyList::new(py, text).map(pyo3::Bound::into_any)
    };
    let resolved: Result<Vec<String>, String> =
        if select.trim().is_empty() && exclude.trim().is_empty() {
            Ok(Vec::new())
        } else {
            selected_model_names(
                &pipelines,
                &texts(&select)?,
                Some(&texts(&exclude)?),
                Grammar::Command,
            )?
            .map(|names| names.into_iter().collect())
        };
    let (names, error): (Vec<String>, JsonValue) = match resolved {
        Ok(names) => (names, JsonValue::Null),
        Err(message) => (Vec::new(), problem(message)),
    };
    let end: usize = names.len().min(offset.saturating_add(limit));
    let keys: Vec<JsonValue> = names
        .get(offset.min(end)..end)
        .unwrap_or_default()
        .iter()
        .map(|name| text(name.clone()))
        .collect();
    let next_offset: JsonValue = if end < names.len() {
        integer(i128::try_from(end).unwrap_or(0))
    } else {
        JsonValue::Null
    };
    call.payload_json(&object(vec![
        ("snapshot_id", snapshot_id(call)?),
        ("count", integer(i128::try_from(names.len()).unwrap_or(0))),
        ("audits", integer(0)),
        ("keys", JsonValue::Array(keys)),
        ("next_offset", next_offset),
        ("error", error),
    ]))
}

fn entries(counts: BTreeMap<String, usize>) -> JsonValue {
    JsonValue::Array(
        counts
            .into_iter()
            .map(|(value, count)| {
                object(vec![
                    ("value", text(value)),
                    ("count", integer(i128::try_from(count).unwrap_or(0))),
                ])
            })
            .collect(),
    )
}

/// `GET /api/selection/vocabulary`: each pipeline and model kind with how many models it selects.
pub(crate) fn read_selection_vocabulary(call: &Call<'_, '_>) -> Outcome<HttpReply> {
    let analysis = servable(call)?;
    let mut pipelines: BTreeMap<String, usize> = BTreeMap::new();
    let mut kinds: BTreeMap<String, usize> = BTreeMap::new();
    for pipeline in items(
        &analysis
            .getattr("realized_project")?
            .getattr("project")?
            .getattr("pipelines")?,
    )? {
        let models = items(&pipeline.getattr("models")?)?;
        let name: String = pipeline.getattr("pipeline")?.getattr("name")?.extract()?;
        pipelines.insert(name, models.len());
        for model in models {
            let kind: String = model.getattr("kind")?.str()?.extract()?;
            *kinds.entry(kind).or_default() += 1;
        }
    }
    call.payload_json(&object(vec![
        ("snapshot_id", snapshot_id(call)?),
        ("tags", JsonValue::Array(Vec::new())),
        ("pipelines", entries(pipelines)),
        ("kinds", entries(kinds)),
    ]))
}
