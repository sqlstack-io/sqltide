//! The model names a command's `--select` values name, read over the compiled pipelines with the one
//! selection grammar every command and the web server share (`sqltide_planner::selection`).

use std::collections::{BTreeSet, HashMap, HashSet};

use pyo3::prelude::*;

use crate::direct_build::{Value, items};
use sqltide_planner::selection::{Grammar, SelectionGraph, resolve_selection};

/// Model names grouped by name: `(upstream, downstream)` neighbours of every compiled model.
type ModelGraph = (HashMap<String, Vec<String>>, HashMap<String, Vec<String>>);

/// The selected model names without the excluded ones, or the message a command reports for a
/// selection it refuses.
pub(crate) fn selected_model_names<'py>(
    compiled_pipelines: &Value<'py>,
    selectors: &Value<'py>,
    exclude: Option<&Value<'py>>,
    grammar: Grammar,
) -> PyResult<Result<BTreeSet<String>, String>> {
    let pipelines: Vec<Value<'py>> = items(compiled_pipelines)?;
    let mut pipeline_models: Vec<(String, Vec<String>)> = Vec::new();
    let mut kinds: HashMap<String, String> = HashMap::new();
    for pipeline in &pipelines {
        let mut names: Vec<String> = Vec::new();
        for model in items(&pipeline.getattr("models")?)? {
            let name: String = model.getattr("key")?.getattr("name")?.extract()?;
            kinds.insert(name.clone(), model.getattr("kind")?.str()?.extract()?);
            names.push(name);
        }
        pipeline_models.push((
            pipeline.getattr("pipeline")?.getattr("name")?.extract()?,
            names,
        ));
    }
    let (upstream, downstream): ModelGraph = model_graph(&pipelines, &kinds)?;
    let texts = |values: &Value<'py>| -> PyResult<Vec<String>> {
        items(values)?.iter().map(|value| value.extract()).collect()
    };
    let selectors: Vec<String> = texts(selectors)?;
    let exclude: Vec<String> = match exclude {
        Some(exclude) if !exclude.is_none() => texts(exclude)?,
        _ => Vec::new(),
    };
    Ok(resolve_selection(
        &SelectionGraph {
            pipelines: &pipeline_models,
            kinds: &kinds,
            upstream: &upstream,
            downstream: &downstream,
        },
        &selectors,
        &exclude,
        grammar,
    ))
}

fn model_graph(
    compiled_pipelines: &[Value<'_>],
    known: &HashMap<String, String>,
) -> PyResult<ModelGraph> {
    let mut upstream: HashMap<String, Vec<String>> = HashMap::new();
    let mut downstream: HashMap<String, Vec<String>> = HashMap::new();
    for pipeline in compiled_pipelines {
        for model in items(&pipeline.getattr("models")?)? {
            let name: String = model.getattr("key")?.getattr("name")?.extract()?;
            let mut seen: HashSet<String> = HashSet::new();
            for parsed_ref in items(&model.getattr("parsed_refs")?)? {
                let reference: String = parsed_ref.getattr("name")?.extract()?;
                if !known.contains_key(&reference) || !seen.insert(reference.clone()) {
                    continue;
                }
                upstream
                    .entry(name.clone())
                    .or_default()
                    .push(reference.clone());
                downstream.entry(reference).or_default().push(name.clone());
            }
        }
    }
    Ok((upstream, downstream))
}
