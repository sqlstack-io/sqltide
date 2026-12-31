//! `--select` text: read with the selector parser SQLBuild and Dagnet share, with SQLTide's own kinds,
//! and resolved over a project's models. Every command and the web server read selections here.
//!
//! A selection is whitespace-separated tokens, unioned. A token is a bare name (a pipeline first, then
//! a model), `pipeline:<name>`, `model:<name>` or `kind:table` / `kind:view`, with an optional `+`
//! before (also everything upstream) and after (also everything downstream). `--exclude` takes the
//! same grammar and leaves its models out of the selection.

use dagnet_selector_syntax::selector::main::selection_tokens_with_kinds::selection_tokens_with_kinds;
use dagnet_selector_syntax::selector::models::ParsedSelector;
use std::collections::{BTreeSet, HashMap};

/// The kinds a token may name before `:`.
pub const SELECTOR_KINDS: [&str; 3] = ["pipeline", "model", "kind"];
/// The values `kind:` takes: the model kinds.
pub const MODEL_KINDS: [&str; 2] = ["table", "view"];

/// What a selection resolves over: each pipeline's models in project order, each model's kind, and
/// each model's upstream and downstream neighbours by name.
pub struct SelectionGraph<'a> {
    pub pipelines: &'a [(String, Vec<String>)],
    pub kinds: &'a HashMap<String, String>,
    pub upstream: &'a HashMap<String, Vec<String>>,
    pub downstream: &'a HashMap<String, Vec<String>>,
}

/// Which selectors a caller takes: a command's whole grammar, or only names, for scopes such as rule
/// ignores that must not widen to models nobody named.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Grammar {
    Command,
    NamesOnly,
}

/// The model names `selectors` name, each expanded by its own `+` markers, without the ones
/// `exclude` names.
///
/// # Errors
/// Returns a message naming the token when it is malformed, names nothing in the project, or uses
/// syntax SQLTide, or `grammar`, does not support; or when `exclude` is given without `selectors`
/// or leaves nothing selected.
pub fn resolve_selection(
    graph: &SelectionGraph<'_>,
    selectors: &[String],
    exclude: &[String],
    grammar: Grammar,
) -> Result<BTreeSet<String>, String> {
    let selected: BTreeSet<String> = union(graph, selectors, grammar)?;
    if exclude.is_empty() {
        return Ok(selected);
    }
    if selectors.is_empty() {
        return Err(
            "--exclude needs --select: select models, then exclude some of them".to_owned(),
        );
    }
    let excluded: BTreeSet<String> = union(graph, exclude, grammar)?;
    let remaining: BTreeSet<String> = selected.difference(&excluded).cloned().collect();
    if remaining.is_empty() {
        return Err("--exclude leaves out every selected model, so nothing is selected".to_owned());
    }
    Ok(remaining)
}

fn union(
    graph: &SelectionGraph<'_>,
    selectors: &[String],
    grammar: Grammar,
) -> Result<BTreeSet<String>, String> {
    let mut selected: BTreeSet<String> = BTreeSet::new();
    for text in selectors {
        if text.trim().is_empty() {
            return Err("Unsupported selector syntax '': a selector needs a name".to_owned());
        }
        for token in selection_tokens_with_kinds(text, &SELECTOR_KINDS) {
            let raw: &str = &text[token.start..token.end];
            let [part] = token.parts.as_slice() else {
                return Err(format!(
                    "Selector '{raw}' combines selectors with ','; SQLTide does not support that. \
                     Give each one separately, for example --select a b."
                ));
            };
            let (kind, value, upstream, downstream) = match &part.parsed {
                Ok(ParsedSelector::Kind {
                    kind,
                    value,
                    upstream,
                    downstream,
                }) => (kind.as_str(), value.as_str(), *upstream, *downstream),
                Ok(ParsedSelector::Path { .. }) => {
                    return Err(format!(
                        "Selector '{raw}' selects a path with '~'; SQLTide does not support that. \
                         Select the models by name, or use '+' for everything upstream or downstream."
                    ));
                }
                Err(error) => return Err(refusal(raw, &error.message, error.code, grammar)),
            };
            if kind == "path" {
                return Err(format!(
                    "Selector '{raw}' selects a folder with '/'; SQLTide does not support that. \
                     Select the models or pipelines by name."
                ));
            }
            if grammar == Grammar::NamesOnly && (upstream || downstream) {
                return Err(format!(
                    "Unsupported selector syntax '{raw}': '+' is not supported here; name each model"
                ));
            }
            if grammar == Grammar::NamesOnly && kind == "kind" {
                return Err(format!(
                    "Unsupported selector namespace 'kind' in '{raw}': name each model or pipeline"
                ));
            }
            let base: Vec<String> = matched(graph, kind, value, raw)?;
            for name in &base {
                if upstream {
                    selected.extend(reachable(name, graph.upstream));
                }
                if downstream {
                    selected.extend(reachable(name, graph.downstream));
                }
            }
            selected.extend(base);
        }
    }
    Ok(selected)
}

fn refusal(raw: &str, message: &str, code: &str, grammar: Grammar) -> String {
    if code == "S005" {
        let namespace: &str = raw.trim_matches('+').split(':').next().unwrap_or_default();
        let kinds: &str = match grammar {
            Grammar::Command => ", kind:table or kind:view",
            Grammar::NamesOnly => "",
        };
        return format!(
            "Unsupported selector namespace '{namespace}' in '{raw}'. Use a bare name, \
             pipeline:<name> or model:<name>{kinds}"
        );
    }
    format!("Unsupported selector syntax '{raw}': {message}")
}

fn matched(
    graph: &SelectionGraph<'_>,
    kind: &str,
    value: &str,
    raw: &str,
) -> Result<Vec<String>, String> {
    let pipeline = |name: &str| {
        graph
            .pipelines
            .iter()
            .find(|(pipeline, _)| pipeline == name)
    };
    let pipeline_models = |name: &str| match pipeline(name) {
        None => Err(format!("Unknown selected pipeline '{name}'")),
        Some((_, models)) if models.is_empty() => Err(format!(
            "Selected pipeline '{name}' does not define any models"
        )),
        Some((_, models)) => Ok(models.clone()),
    };
    match kind {
        "pipeline" => pipeline_models(value),
        "model" if graph.kinds.contains_key(value) => Ok(vec![value.to_owned()]),
        "model" => Err(format!("Unknown selected model '{value}'")),
        "kind" if !MODEL_KINDS.contains(&value) => Err(format!(
            "Unknown model kind '{value}' in '{raw}'. Use kind:table or kind:view"
        )),
        "kind" => {
            let models: Vec<String> = graph
                .pipelines
                .iter()
                .flat_map(|(_, models)| models)
                .filter(|model| graph.kinds.get(*model).map(String::as_str) == Some(value))
                .cloned()
                .collect();
            if models.is_empty() {
                return Err(format!(
                    "No model in the project is a {value}, so '{raw}' selects nothing"
                ));
            }
            Ok(models)
        }
        _ if pipeline(value).is_some() => pipeline_models(value),
        _ if graph.kinds.contains_key(value) => Ok(vec![value.to_owned()]),
        _ => Err(format!("Unknown selected model or pipeline '{value}'")),
    }
}

/// Every model reachable from `start` along `neighbours`, without `start` unless a cycle returns to it.
fn reachable(start: &str, neighbours: &HashMap<String, Vec<String>>) -> BTreeSet<String> {
    let mut visited: BTreeSet<String> = BTreeSet::new();
    let mut stack: Vec<&str> = vec![start];
    while let Some(current) = stack.pop() {
        for next in neighbours.get(current).into_iter().flatten() {
            if visited.insert(next.clone()) {
                stack.push(next);
            }
        }
    }
    visited
}

#[cfg(test)]
mod tests {
    use super::{Grammar, SelectionGraph, resolve_selection};
    use std::collections::{BTreeSet, HashMap};

    /// `orders`: raw -> events -> facts -> kpis (a view), and events -> audit_log; `billing`: invoices,
    /// and a pipeline `empty` with no models.
    fn resolve(selectors: &[&str]) -> Result<Vec<String>, String> {
        resolve_with(selectors, &[], Grammar::Command)
    }

    fn resolve_with(
        selectors: &[&str],
        exclude: &[&str],
        grammar: Grammar,
    ) -> Result<Vec<String>, String> {
        let pipelines: Vec<(String, Vec<String>)> = vec![
            (
                "orders".to_owned(),
                ["raw", "events", "facts", "kpis", "audit_log"]
                    .map(str::to_owned)
                    .to_vec(),
            ),
            ("billing".to_owned(), vec!["invoices".to_owned()]),
            ("empty".to_owned(), Vec::new()),
        ];
        let kinds: HashMap<String, String> = ["raw", "events", "facts", "audit_log", "invoices"]
            .map(|name| (name.to_owned(), "table".to_owned()))
            .into_iter()
            .chain([("kpis".to_owned(), "view".to_owned())])
            .collect();
        let edges: [(&str, &str); 4] = [
            ("raw", "events"),
            ("events", "facts"),
            ("facts", "kpis"),
            ("events", "audit_log"),
        ];
        let mut upstream: HashMap<String, Vec<String>> = HashMap::new();
        let mut downstream: HashMap<String, Vec<String>> = HashMap::new();
        for (from, to) in edges {
            upstream
                .entry(to.to_owned())
                .or_default()
                .push(from.to_owned());
            downstream
                .entry(from.to_owned())
                .or_default()
                .push(to.to_owned());
        }
        let graph = SelectionGraph {
            pipelines: &pipelines,
            kinds: &kinds,
            upstream: &upstream,
            downstream: &downstream,
        };
        let owned = |texts: &[&str]| -> Vec<String> {
            texts.iter().map(|text| (*text).to_owned()).collect()
        };
        resolve_selection(&graph, &owned(selectors), &owned(exclude), grammar)
            .map(|names| names.into_iter().collect())
    }

    fn names(expected: &[&str]) -> Result<Vec<String>, String> {
        Ok(expected
            .iter()
            .map(|name| (*name).to_owned())
            .collect::<BTreeSet<String>>()
            .into_iter()
            .collect())
    }

    #[test]
    fn names_and_prefixes_select_the_same_models() {
        assert_eq!(resolve(&["facts"]), names(&["facts"]));
        assert_eq!(resolve(&["model:facts"]), names(&["facts"]));
        assert_eq!(resolve(&["billing"]), names(&["invoices"]));
        assert_eq!(resolve(&["pipeline:billing"]), names(&["invoices"]));
        assert_eq!(
            resolve(&["facts invoices", "kpis"]),
            names(&["facts", "invoices", "kpis"])
        );
    }

    #[test]
    fn plus_expands_only_its_own_side() {
        assert_eq!(resolve(&["+facts"]), names(&["raw", "events", "facts"]));
        assert_eq!(
            resolve(&["events+"]),
            names(&["events", "facts", "kpis", "audit_log"])
        );
        assert_eq!(
            resolve(&["+facts+"]),
            names(&["raw", "events", "facts", "kpis"])
        );
        assert_eq!(resolve(&["+invoices+"]), names(&["invoices"]));
    }

    #[test]
    fn exclude_removes_what_it_names_after_expansion() {
        assert_eq!(
            resolve_with(&["events+"], &["facts"], Grammar::Command),
            names(&["events", "kpis", "audit_log"])
        );
        assert_eq!(
            resolve_with(&["orders"], &["kind:view", "+events"], Grammar::Command),
            names(&["facts", "audit_log"])
        );
        let refused = |selectors: &[&str], exclude: &[&str], expected: &str| {
            let error: String =
                resolve_with(selectors, exclude, Grammar::Command).expect_err(expected);
            assert!(error.contains(expected), "{error}");
        };
        refused(&[], &["facts"], "--exclude needs --select");
        refused(&["facts"], &["+kpis"], "leaves out every selected model");
        refused(
            &["facts"],
            &["nope"],
            "Unknown selected model or pipeline 'nope'",
        );
    }

    #[test]
    fn kind_selects_models_of_that_kind() {
        assert_eq!(resolve(&["kind:view"]), names(&["kpis"]));
        assert_eq!(
            resolve(&["+kind:view"]),
            names(&["raw", "events", "facts", "kpis"])
        );
        assert_eq!(resolve(&["kind:table"]).map(|found| found.len()), Ok(5));
    }

    #[test]
    fn refuses_what_names_nothing_or_is_not_supported() {
        let refused = |selector: &str, expected: &str| {
            let error: String = resolve(&[selector]).expect_err(selector);
            assert!(error.contains(expected), "{selector}: {error}");
        };
        refused("nope", "Unknown selected model or pipeline 'nope'");
        refused("model:billing", "Unknown selected model 'billing'");
        refused("pipeline:facts", "Unknown selected pipeline 'facts'");
        refused(
            "empty",
            "Selected pipeline 'empty' does not define any models",
        );
        refused("kind:seed", "Unknown model kind 'seed'");
        refused(
            "tag:finance",
            "Unsupported selector namespace 'tag' in 'tag:finance'",
        );
        refused("facts,kpis", "combines selectors with ','");
        refused("raw~kpis", "selects a path with '~'");
        refused("fa+cts", "unsupported position");
        refused("orders/", "selects a folder with '/'");
        refused("  ", "a selector needs a name");
    }

    #[test]
    fn names_only_scopes_refuse_what_would_widen_them() {
        assert_eq!(
            resolve_with(&["pipeline:billing facts"], &[], Grammar::NamesOnly),
            names(&["facts", "invoices"])
        );
        for selector in ["facts+", "+facts", "kind:view"] {
            let error: String =
                resolve_with(&[selector], &[], Grammar::NamesOnly).expect_err(selector);
            assert!(
                error.contains("is not supported") || error.contains("namespace 'kind'"),
                "{selector}: {error}"
            );
        }
    }
}
