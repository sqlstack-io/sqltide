//! Text and JSON rendering of one direct-mode plan for `sqt plan` and `sqt build`.

use sqltide_json::{JsonDialect, JsonInteger, JsonValue, StdlibJsonOptions, dumps};

use crate::cli_style::CliStyle;
use crate::cli_text::{self, Item, Row};
use crate::direct::split_lines;
use crate::plan_render::{Key, Warning, object};

const DIRECT_MODE_LABEL: &str = "direct";
const DEFAULT_DIFF_LINE_LIMIT: usize = 12;

/// One logical resource identity, compared on its type and name.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct LogicalKey {
    pub resource_type: String,
    pub name: String,
}

pub struct Prerequisite {
    pub key: LogicalKey,
    pub relation_names: Vec<String>,
    pub present: bool,
    pub framework_managed: bool,
}

pub struct SqlChange {
    pub status: String,
    pub current_sql: String,
    pub current_hash: String,
    pub previous_sql: Option<String>,
    pub previous_hash: Option<String>,
    pub unified_diff: Option<String>,
    pub warning: Option<String>,
}

pub struct Entry {
    pub model_key: LogicalKey,
    pub reason: String,
    pub relation_names: Vec<String>,
    pub resource_kinds: Vec<String>,
    pub driving_input_key: Option<LogicalKey>,
    pub is_replay_root: bool,
    pub sql_change: Option<SqlChange>,
}

pub struct ReplayColumns {
    pub partition: String,
    pub offset: String,
    pub timestamp: String,
    pub landed_at: String,
    pub cursor: String,
}

pub struct ReplayRoot {
    pub model_key: LogicalKey,
    pub driving_input_key: LogicalKey,
    pub driving_input_relation_name: String,
    pub driving_input_replay_columns: ReplayColumns,
    pub replay_boundary_mode: String,
    pub propagated_model_keys: Vec<LogicalKey>,
    pub has_aggregate_semantics: bool,
    pub replay_settings: Vec<(String, String)>,
}

pub struct RelationOperation {
    pub relation_name: String,
    pub action: String,
    pub model_key: LogicalKey,
    pub resource_kind: String,
}

pub struct SourceDriftSelection {
    pub source_key: LogicalKey,
    pub pipeline_name: String,
    pub reader_pipeline_names: Vec<String>,
    pub drifted_setting_names: Vec<String>,
    pub model_keys: Vec<LogicalKey>,
}

/// One drifted managed source recreated with its landing table kept.
pub struct SourceRecreation {
    pub relation_name: String,
    pub landing_view_name: String,
    pub landing_relation_name: String,
    pub consumer_group: String,
    pub drifted_setting_names: Vec<String>,
}

pub struct RowErrorPolicyChange {
    pub model_key: LogicalKey,
    pub view_name: String,
    pub dead_letter_view_name: String,
    pub desired_policy: String,
    pub landing_view_names: Vec<String>,
    pub landing_repair_only: bool,
}

pub struct DirectPlan {
    pub database: String,
    pub user_scope: Vec<LogicalKey>,
    pub execution_scope: Vec<LogicalKey>,
    pub prerequisite_scope: Vec<Prerequisite>,
    pub entries: Vec<Entry>,
    pub replay_roots: Vec<ReplayRoot>,
    pub teardown_operations: Vec<RelationOperation>,
    pub creation_operations: Vec<RelationOperation>,
    pub selection_mode: String,
    pub prerequisite_execution_scope: Vec<LogicalKey>,
    pub warnings: Vec<Warning>,
    pub effective_start_time: Option<String>,
    pub source_drift_selections: Vec<SourceDriftSelection>,
}

/// The plan line for one in-place row-error policy change, landing-view repairs apart.
pub fn render_row_error_policy_line(change: &RowErrorPolicyChange) -> String {
    if change.landing_repair_only {
        return format!(
            "repair landing view  {}: recreate {}, no replay",
            change.model_key.name,
            change.landing_view_names.join(", ")
        );
    }
    format!(
        "view-only  {}: on_row_error -> {}, recreate {}, no replay",
        change.model_key.name, change.desired_policy, change.view_name
    )
}

/// One operator-facing line describing a drifted managed source recreation.
pub fn render_source_recreation_notice(recreation: &SourceRecreation) -> String {
    format!(
        "{} and {} are recreated with the declared settings ({}); {} and its rows are kept. \
         Consumption resumes from the committed offsets of consumer group '{}', or follows the \
         Kafka engine's offset reset policy on a topic where the group has none.",
        recreation.relation_name,
        recreation.landing_view_name,
        recreation.drifted_setting_names.join(", "),
        recreation.landing_relation_name,
        recreation.consumer_group
    )
}

/// Which owning pipeline a changed selection rebuilds for one drifted source.
fn render_source_drift_selection(selection: &SourceDriftSelection) -> String {
    let other_readers: Vec<&str> = selection
        .reader_pipeline_names
        .iter()
        .filter(|name| **name != selection.pipeline_name)
        .map(String::as_str)
        .collect();
    let kept_note: String = if other_readers.is_empty() {
        String::new()
    } else {
        format!(
            "; {} keep reading the preserved landing table",
            other_readers.join(", ")
        )
    };
    format!(
        "{} settings drifted ({}); --changed rebuilds pipeline:{} to recreate it{kept_note}",
        selection.source_key.name,
        selection.drifted_setting_names.join(", "),
        selection.pipeline_name
    )
}

/// The operator-facing text of one direct plan, without a trailing newline: the models rebuilt
/// in place with why and from where, source and view-only changes, warnings, then one summary
/// line. `verbose` adds each replay root's boundary mode and the complete SQL diffs.
pub fn render_direct_plan_text(
    plan: &DirectPlan,
    adapter_name: &str,
    verbose: bool,
    source_recreations: &[SourceRecreation],
    row_error_policy_changes: &[RowErrorPolicyChange],
    style: CliStyle,
) -> String {
    let mut note: String = format!("in place in {}", plan.database);
    if verbose {
        note = format!("{note} ({adapter_name})");
    }
    if let Some(start_time) = &plan.effective_start_time {
        note = format!("{note}, from {start_time}");
    }
    note.push_str(": live as soon as each model finishes");
    let models: Vec<Item> = plan
        .entries
        .iter()
        .map(|entry| entry_item(plan, entry, verbose, style))
        .collect();
    let mut lines: Vec<String> = cli_text::section(style, "Rebuild", &note, "sqt build", &models);
    let mut sources: Vec<Item> = plan
        .source_drift_selections
        .iter()
        .map(|selection| {
            Item::new(
                &selection.source_key.name,
                render_source_drift_selection(selection),
            )
        })
        .collect();
    sources.extend(source_recreations.iter().map(|recreation| {
        Item::new(
            &recreation.relation_name,
            render_source_recreation_notice(recreation),
        )
    }));
    lines.extend(cli_text::section(style, "Sources", "", "", &sources));
    let view_only: Vec<Item> = row_error_policy_changes
        .iter()
        .map(|change| {
            let action: String = if change.landing_repair_only {
                format!(
                    "recreate landing view {}, no replay",
                    change.landing_view_names.join(", ")
                )
            } else {
                format!(
                    "on_row_error -> {}, recreate {}, no replay",
                    change.desired_policy, change.view_name
                )
            };
            Item::new(&change.model_key.name, action)
        })
        .collect();
    lines.extend(cli_text::section(style, "View only", "", "", &view_only));
    let warnings: Vec<Item> = plan
        .warnings
        .iter()
        .map(|warning| Item::new(&warning.root_key.name, style.warning(&warning.message)))
        .collect();
    lines.extend(cli_text::section(style, "Warnings", "", "", &warnings));
    let model_count: usize = plan.execution_scope.len();
    let mut counts: Vec<String> = Vec::new();
    if model_count > 0 {
        counts.push(format!(
            "{} to rebuild in place",
            cli_text::counted(model_count, "model")
        ));
        if !plan.creation_operations.is_empty() {
            counts.push(cli_text::counted(
                plan.creation_operations.len(),
                "relation",
            ));
        }
        counts.push(cli_text::counted(plan.replay_roots.len(), "replay root"));
    }
    if !view_only.is_empty() {
        counts.push(format!(
            "{} (no replay)",
            cli_text::counted(view_only.len(), "view-only change")
        ));
    }
    let detail: String = if counts.is_empty() {
        format!("nothing to rebuild in {}", plan.database)
    } else {
        counts.join(", ")
    };
    lines.push(cli_text::summary(style, true, "Plan complete", &detail));
    lines.join("\n")
}

/// Why a model is rebuilt, in the operator's words.
fn selection_reason(reason: &str) -> Option<&'static str> {
    match reason {
        "selected" => Some("selected"),
        "changed" => Some("changed since the last build"),
        "downstream_of_selected" => Some("downstream of a selected model"),
        "missing_upstream" => Some("missing upstream of the selection"),
        "source_drift" => Some("its source's settings changed"),
        _ => None,
    }
}

fn sql_status(status: &str) -> &str {
    match status {
        "first_baseline" => "first build of this model",
        "query_changed" => "query changed",
        "no_query_change" => "no query change",
        "baseline_unavailable" => "no record of the last build's SQL",
        other => other,
    }
}

/// One model: what is rebuilt and from where, why, and its SQL diff.
fn entry_item(plan: &DirectPlan, entry: &Entry, verbose: bool, style: CliStyle) -> Item {
    let relations: String = entry.relation_names.join(", ");
    let root: Option<&ReplayRoot> = plan
        .replay_roots
        .iter()
        .find(|root| root.model_key == entry.model_key);
    let fed_by: Option<&ReplayRoot> = plan.replay_roots.iter().find(|root| {
        root.model_key != entry.model_key && root.propagated_model_keys.contains(&entry.model_key)
    });
    let action: String = match (root, fed_by) {
        (Some(root), _) => format!(
            "rebuild {relations}, replaying {}",
            root.driving_input_relation_name
        ),
        (None, Some(root)) => format!("rebuild {relations}, fed by {}", root.model_key.name),
        (None, None) => format!("recreate {relations}, no replay"),
    };
    let mut reasons: Vec<&str> = Vec::new();
    if let Some(sql_change) = &entry.sql_change {
        reasons.push(sql_status(&sql_change.status));
    }
    reasons.extend(selection_reason(&entry.reason));
    if reasons.is_empty() {
        reasons.push("full build");
    }
    let mut item: Item =
        Item::new(&entry.model_key.name, action).detail("reason", reasons.join("; "));
    if let (true, Some(root)) = (verbose, root) {
        item = item.detail(
            "replay",
            format!(
                "{} boundary on {}",
                root.replay_boundary_mode, root.driving_input_relation_name
            ),
        );
    }
    let Some(sql_change) = &entry.sql_change else {
        return item;
    };
    if let Some(warning) = &sql_change.warning {
        item = item.detail("warning", style.warning(warning));
    }
    if let Some(unified_diff) = &sql_change.unified_diff {
        let diff_lines: Vec<&str> = without_file_headers(split_lines(unified_diff, false));
        let visible: usize = if verbose {
            diff_lines.len()
        } else {
            diff_lines.len().min(DEFAULT_DIFF_LINE_LIMIT)
        };
        let mut text: Vec<String> = diff_lines[..visible]
            .iter()
            .map(|line| style.diff_line(line))
            .collect();
        if visible < diff_lines.len() {
            text.push(style.muted("... sqt plan -v shows the whole diff"));
        }
        if !text.is_empty() {
            item = item.detail("diff", text.join("\n"));
        }
    }
    item
}

/// The rows of the plan text's Rebuild section as data, uncoloured and with whole diffs, so a
/// reader that draws the plan itself shows the names, actions and reasons `sqt plan` prints.
pub fn direct_plan_rows(plan: &DirectPlan) -> Vec<Row> {
    let style = CliStyle { use_color: false };
    plan.entries
        .iter()
        .map(|entry| Row::from_item(entry_item(plan, entry, true, style), false))
        .collect()
}

/// A unified diff's lines without its leading `---`/`+++` file headers.
pub(crate) fn without_file_headers<T: AsRef<str>>(lines: impl IntoIterator<Item = T>) -> Vec<T> {
    lines
        .into_iter()
        .enumerate()
        .filter(|(index, line)| {
            let line: &str = line.as_ref();
            !(*index < 2 && (line.starts_with("--- ") || line.starts_with("+++ ")))
        })
        .map(|(_, line)| line)
        .collect()
}

/// `json.dumps(payload, indent=2) + "\n"` of one direct plan.
pub fn render_direct_plan_json(
    plan: &DirectPlan,
    adapter_name: &str,
    source_recreations: &[SourceRecreation],
    row_error_policy_changes: &[RowErrorPolicyChange],
) -> String {
    let text = |value: &str| JsonValue::String(value.to_owned());
    let optional = |value: &Option<String>| value.as_deref().map_or(JsonValue::Null, text);
    let texts =
        |values: &[String]| JsonValue::Array(values.iter().map(|value| text(value)).collect());
    let logical = |key: &LogicalKey| {
        object(vec![
            ("resource_type", text(&key.resource_type)),
            ("name", text(&key.name)),
        ])
    };
    let logicals = |keys: &[LogicalKey]| JsonValue::Array(keys.iter().map(logical).collect());
    let object_key = |key: &Key| {
        object(vec![
            ("database", optional(&key.database)),
            ("object_type", text(&key.object_type)),
            ("name", text(&key.name)),
        ])
    };
    let operations = |operations: &[RelationOperation]| {
        JsonValue::Array(
            operations
                .iter()
                .map(|operation| {
                    object(vec![
                        ("relation_name", text(&operation.relation_name)),
                        ("action", text(&operation.action)),
                        ("model_key", logical(&operation.model_key)),
                        ("resource_kind", text(&operation.resource_kind)),
                    ])
                })
                .collect(),
        )
    };
    let mut payload: Vec<(&str, JsonValue)> = vec![
        ("mode", text(DIRECT_MODE_LABEL)),
        ("adapter", text(adapter_name)),
        ("database", text(&plan.database)),
        ("start_time", optional(&plan.effective_start_time)),
        ("selection_mode", text(&plan.selection_mode)),
        ("user_scope", logicals(&plan.user_scope)),
        ("execution_scope", logicals(&plan.execution_scope)),
        (
            "prerequisite_execution_scope",
            logicals(&plan.prerequisite_execution_scope),
        ),
        (
            "prerequisite_scope",
            JsonValue::Array(
                plan.prerequisite_scope
                    .iter()
                    .map(|prerequisite| {
                        object(vec![
                            ("key", logical(&prerequisite.key)),
                            ("relation_names", texts(&prerequisite.relation_names)),
                            ("present", JsonValue::Bool(prerequisite.present)),
                            (
                                "framework_managed",
                                JsonValue::Bool(prerequisite.framework_managed),
                            ),
                        ])
                    })
                    .collect(),
            ),
        ),
        (
            "entries",
            JsonValue::Array(
                plan.entries
                    .iter()
                    .map(|entry| {
                        object(vec![
                            ("model_key", logical(&entry.model_key)),
                            ("reason", text(&entry.reason)),
                            ("relation_names", texts(&entry.relation_names)),
                            ("resource_kinds", texts(&entry.resource_kinds)),
                            (
                                "driving_input_key",
                                entry
                                    .driving_input_key
                                    .as_ref()
                                    .map_or(JsonValue::Null, logical),
                            ),
                            ("is_replay_root", JsonValue::Bool(entry.is_replay_root)),
                            (
                                "sql_change",
                                entry.sql_change.as_ref().map_or(JsonValue::Null, |change| {
                                    object(vec![
                                        ("status", text(&change.status)),
                                        ("current_sql", text(&change.current_sql)),
                                        ("current_hash", text(&change.current_hash)),
                                        ("previous_sql", optional(&change.previous_sql)),
                                        ("previous_hash", optional(&change.previous_hash)),
                                        ("unified_diff", optional(&change.unified_diff)),
                                        ("warning", optional(&change.warning)),
                                    ])
                                }),
                            ),
                        ])
                    })
                    .collect(),
            ),
        ),
        (
            "replay_roots",
            JsonValue::Array(
                plan.replay_roots
                    .iter()
                    .map(|root| {
                        let columns: &ReplayColumns = &root.driving_input_replay_columns;
                        object(vec![
                            ("model_key", logical(&root.model_key)),
                            ("driving_input_key", logical(&root.driving_input_key)),
                            (
                                "driving_input_relation_name",
                                text(&root.driving_input_relation_name),
                            ),
                            (
                                "driving_input_replay_columns",
                                object(vec![
                                    ("partition", text(&columns.partition)),
                                    ("offset", text(&columns.offset)),
                                    ("timestamp", text(&columns.timestamp)),
                                    ("landed_at", text(&columns.landed_at)),
                                    ("cursor", text(&columns.cursor)),
                                ]),
                            ),
                            ("replay_boundary_mode", text(&root.replay_boundary_mode)),
                            (
                                "propagated_model_keys",
                                logicals(&root.propagated_model_keys),
                            ),
                            (
                                "has_aggregate_semantics",
                                JsonValue::Bool(root.has_aggregate_semantics),
                            ),
                            ("settings", settings_object(&root.replay_settings)),
                        ])
                    })
                    .collect(),
            ),
        ),
        ("teardown", operations(&plan.teardown_operations)),
        ("creation", operations(&plan.creation_operations)),
        (
            "source_drift_selections",
            JsonValue::Array(
                plan.source_drift_selections
                    .iter()
                    .map(|selection| {
                        object(vec![
                            ("source_name", text(&selection.source_key.name)),
                            ("pipeline_name", text(&selection.pipeline_name)),
                            (
                                "reader_pipeline_names",
                                texts(&selection.reader_pipeline_names),
                            ),
                            ("drifted_settings", texts(&selection.drifted_setting_names)),
                            ("model_keys", logicals(&selection.model_keys)),
                            ("message", text(&render_source_drift_selection(selection))),
                        ])
                    })
                    .collect(),
            ),
        ),
        (
            "source_recreations",
            JsonValue::Array(
                source_recreations
                    .iter()
                    .map(|recreation| {
                        object(vec![
                            ("relation_name", text(&recreation.relation_name)),
                            ("landing_view_name", text(&recreation.landing_view_name)),
                            (
                                "landing_relation_name",
                                text(&recreation.landing_relation_name),
                            ),
                            ("consumer_group", text(&recreation.consumer_group)),
                            ("drifted_settings", texts(&recreation.drifted_setting_names)),
                            (
                                "message",
                                text(&render_source_recreation_notice(recreation)),
                            ),
                        ])
                    })
                    .collect(),
            ),
        ),
        (
            "warnings",
            JsonValue::Array(
                plan.warnings
                    .iter()
                    .map(|warning| {
                        object(vec![
                            ("warning_code", text(&warning.warning_code)),
                            ("message", text(&warning.message)),
                            ("root_key", object_key(&warning.root_key)),
                            (
                                "target_key",
                                warning
                                    .target_key
                                    .as_ref()
                                    .map_or(JsonValue::Null, object_key),
                            ),
                        ])
                    })
                    .collect(),
            ),
        ),
    ];
    if !row_error_policy_changes.is_empty() {
        payload.push((
            "row_error_policy_changes",
            JsonValue::Array(
                row_error_policy_changes
                    .iter()
                    .map(|change| {
                        object(vec![
                            ("model_key", logical(&change.model_key)),
                            ("desired_policy", text(&change.desired_policy)),
                            ("view", text(&change.view_name)),
                            ("dead_letter_view", text(&change.dead_letter_view_name)),
                            (
                                "operation",
                                text(if change.landing_repair_only {
                                    "repair_landing_view"
                                } else {
                                    "view_only"
                                }),
                            ),
                            ("replay_roots", JsonValue::Integer(JsonInteger::from(0_i64))),
                        ])
                    })
                    .collect(),
            ),
        ));
    }
    let mut rendered: String = dumps(
        &object(payload),
        &JsonDialect::Stdlib(StdlibJsonOptions::new(Some(2))),
    )
    .expect("a direct plan payload holds only text, booleans, integers and null");
    rendered.push('\n');
    rendered
}

/// `dict(pairs)`: each name keeps its first position and takes its last value.
fn settings_object(pairs: &[(String, String)]) -> JsonValue {
    let mut settings: Vec<(&str, &str)> = Vec::new();
    for (name, value) in pairs {
        match settings.iter_mut().find(|(known, _)| *known == name) {
            Some(slot) => slot.1 = value,
            None => settings.push((name, value)),
        }
    }
    object(
        settings
            .into_iter()
            .map(|(name, value)| (name, JsonValue::String(value.to_owned())))
            .collect(),
    )
}
