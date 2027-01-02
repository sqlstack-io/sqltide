//! Text and JSON rendering of one virtual deployment plan for `sqt plan`.

use sqltide_json::{JsonDialect, JsonInteger, JsonValue, StdlibJsonOptions, dumps};

use crate::cli_style::CliStyle;
use crate::cli_text::{self, Item, Row};
use crate::direct_render::without_file_headers;

const TABLE: &str = "table";
const VIEW: &str = "view";
const RAW_TABLE_NAME_PREFIX: &str = "raw__";
const CREATE: &str = "create";
const REPLACE: &str = "replace";
const REBUILD: &str = "rebuild";
const NO_OP: &str = "no_op";
const FULL_REBUILD: &str = "full_rebuild";
const SEEDED_BOUNDED_REBUILD: &str = "seeded_bounded_rebuild";
const FALLBACK_FULL: &str = "full";
const FALLBACK_BOUNDED_WITHOUT_HISTORY: &str = "bounded_without_history";
const VIRTUAL_ENVIRONMENTS_MODE_LABEL: &str = "virtual environments";

/// One object identity, compared on all three parts.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Key {
    pub database: Option<String>,
    pub object_type: String,
    pub name: String,
}

pub struct Change {
    pub key: Key,
    pub change_type: String,
    pub force_full_refresh: bool,
    pub forced_start_time: Option<String>,
    pub schema_change_kind: Option<String>,
    pub seed_compatibility: Option<String>,
}

pub struct Subtree {
    pub root_key: Key,
    pub affected_keys: Vec<Key>,
    pub upstream_boundary_key: Key,
    pub strategy: String,
    pub replay_required: bool,
    pub execution_mode: String,
    pub forced_full_refresh: bool,
    pub forced_start_time: Option<String>,
    pub requested_start_time: Option<String>,
    pub configured_backfill_mode: Option<String>,
    pub execution_lookback_seconds: Option<i64>,
    pub history_preserving_bounded_supported: bool,
    pub resolved_bounded_replay_fallback: Option<String>,
}

pub struct Step {
    pub step_id: String,
    pub phase: String,
    pub action: String,
    pub root_key: Key,
    pub target_key: Option<Key>,
    pub physical_name: Option<String>,
}

pub struct ShadowObject {
    pub logical_key: Key,
    pub physical_name: String,
    pub logical_model_name: String,
}

pub struct Warning {
    pub warning_code: String,
    pub message: String,
    pub root_key: Key,
    pub target_key: Option<Key>,
}

pub struct SqlDiff {
    pub key: Key,
    pub object_type: String,
    pub name: String,
    pub diff_lines: Vec<String>,
}

pub struct Plan {
    pub deployment_id: Option<String>,
    pub object_changes: Vec<Change>,
    pub rebuild_subtrees: Vec<Subtree>,
    pub steps: Vec<Step>,
    pub prepared_shadow_objects: Vec<ShadowObject>,
    pub warnings: Vec<Warning>,
    pub sql_diffs: Vec<SqlDiff>,
}

/// The parts of a desired table, materialized view or view that plan text reads.
pub enum Desired {
    Table,
    MaterializedView { target_table_name: String },
    View,
}

/// Desired tables, materialized views and views by key, the last object winning a key.
pub struct DesiredObjects {
    objects: Vec<(Key, Desired)>,
    model_names: Vec<(String, String)>,
}

impl DesiredObjects {
    /// Each object with the name of the model it belongs to, when it has one.
    pub fn new(objects: Vec<(Key, Desired, Option<String>)>) -> Self {
        let mut unique: Vec<(Key, Desired)> = Vec::new();
        let mut model_names: Vec<(String, String)> = Vec::new();
        for (key, desired, model_name) in objects {
            if let Some(model_name) = model_name {
                model_names.push((key.name.clone(), model_name));
            }
            match unique.iter_mut().find(|(known, _)| *known == key) {
                Some(slot) => slot.1 = desired,
                None => unique.push((key, desired)),
            }
        }
        Self {
            objects: unique,
            model_names,
        }
    }

    /// The model an object belongs to, or the object's own name when it belongs to none.
    fn model_name<'a>(&'a self, object_name: &'a str) -> &'a str {
        self.model_names
            .iter()
            .rev()
            .find(|(name, _)| name == object_name)
            .map_or(object_name, |(_, model_name)| model_name.as_str())
    }

    fn get(&self, key: &Key) -> Option<&Desired> {
        self.objects
            .iter()
            .find(|(known, _)| known == key)
            .map(|(_, desired)| desired)
    }

    /// Names of the desired model tables, raw landing tables excluded.
    fn model_table_names(&self) -> Vec<&str> {
        self.objects
            .iter()
            .filter(|(key, desired)| {
                matches!(desired, Desired::Table) && !key.name.starts_with(RAW_TABLE_NAME_PREFIX)
            })
            .map(|(key, _)| key.name.as_str())
            .collect()
    }
}

fn push_unique<T: PartialEq>(items: &mut Vec<T>, item: T) {
    if !items.contains(&item) {
        items.push(item);
    }
}

fn unique<T: PartialEq>(items: Vec<T>) -> Vec<T> {
    let mut kept: Vec<T> = Vec::new();
    for item in items {
        push_unique(&mut kept, item);
    }
    kept
}

/// `json.dumps(payload, indent=2) + "\n"` of the plan.
pub fn render_plan_json(plan: &Plan, adapter_name: &str) -> String {
    let text = |value: &str| JsonValue::String(value.to_owned());
    let optional = |value: &Option<String>| value.as_deref().map_or(JsonValue::Null, text);
    let boolean = JsonValue::Bool;
    let key = |key: &Key| {
        object(vec![
            ("database", optional(&key.database)),
            ("object_type", text(&key.object_type)),
            ("name", text(&key.name)),
        ])
    };
    let optional_key = |value: &Option<Key>| value.as_ref().map_or(JsonValue::Null, key);
    let array = |items: Vec<JsonValue>| JsonValue::Array(items);
    let payload: JsonValue = object(vec![
        ("mode", text(VIRTUAL_ENVIRONMENTS_MODE_LABEL)),
        ("adapter", text(adapter_name)),
        ("deployment_id", optional(&plan.deployment_id)),
        (
            "object_changes",
            array(
                plan.object_changes
                    .iter()
                    .map(|change| {
                        object(vec![
                            ("key", key(&change.key)),
                            ("change_type", text(&change.change_type)),
                            ("force_full_refresh", boolean(change.force_full_refresh)),
                            ("forced_start_time", optional(&change.forced_start_time)),
                            ("schema_change_kind", optional(&change.schema_change_kind)),
                            ("seed_compatibility", optional(&change.seed_compatibility)),
                        ])
                    })
                    .collect(),
            ),
        ),
        (
            "steps",
            array(
                plan.steps
                    .iter()
                    .map(|step| {
                        object(vec![
                            ("step_id", text(&step.step_id)),
                            ("phase", text(&step.phase)),
                            ("action", text(&step.action)),
                            ("root_key", key(&step.root_key)),
                            ("target_key", optional_key(&step.target_key)),
                            ("physical_name", optional(&step.physical_name)),
                        ])
                    })
                    .collect(),
            ),
        ),
        (
            "rebuild_subtrees",
            array(
                plan.rebuild_subtrees
                    .iter()
                    .map(|subtree| {
                        object(vec![
                            ("root_key", key(&subtree.root_key)),
                            ("upstream_boundary_key", key(&subtree.upstream_boundary_key)),
                            (
                                "affected_keys",
                                array(subtree.affected_keys.iter().map(key).collect()),
                            ),
                            ("strategy", text(&subtree.strategy)),
                            ("replay_required", boolean(subtree.replay_required)),
                            ("execution_mode", text(&subtree.execution_mode)),
                            ("forced_full_refresh", boolean(subtree.forced_full_refresh)),
                            ("forced_start_time", optional(&subtree.forced_start_time)),
                            (
                                "requested_start_time",
                                optional(&subtree.requested_start_time),
                            ),
                            (
                                "configured_backfill_mode",
                                optional(&subtree.configured_backfill_mode),
                            ),
                            (
                                "execution_lookback_seconds",
                                subtree
                                    .execution_lookback_seconds
                                    .map_or(JsonValue::Null, |seconds| {
                                        JsonValue::Integer(JsonInteger::from(seconds))
                                    }),
                            ),
                            (
                                "history_preserving_bounded_supported",
                                boolean(subtree.history_preserving_bounded_supported),
                            ),
                            (
                                "resolved_bounded_replay_fallback",
                                optional(&subtree.resolved_bounded_replay_fallback),
                            ),
                        ])
                    })
                    .collect(),
            ),
        ),
        (
            "prepared_shadow_objects",
            array(
                plan.prepared_shadow_objects
                    .iter()
                    .map(|prepared| {
                        object(vec![
                            ("logical_key", key(&prepared.logical_key)),
                            ("physical_name", text(&prepared.physical_name)),
                            ("logical_model_name", text(&prepared.logical_model_name)),
                        ])
                    })
                    .collect(),
            ),
        ),
        (
            "warnings",
            array(
                plan.warnings
                    .iter()
                    .map(|warning| {
                        object(vec![
                            ("warning_code", text(&warning.warning_code)),
                            ("root_key", key(&warning.root_key)),
                            ("target_key", optional_key(&warning.target_key)),
                            ("message", text(&warning.message)),
                        ])
                    })
                    .collect(),
            ),
        ),
        (
            "sql_diffs",
            array(
                plan.sql_diffs
                    .iter()
                    .map(|sql_diff| {
                        object(vec![
                            ("key", key(&sql_diff.key)),
                            ("object_type", text(&sql_diff.object_type)),
                            ("name", text(&sql_diff.name)),
                            (
                                "diff_lines",
                                array(sql_diff.diff_lines.iter().map(|line| text(line)).collect()),
                            ),
                        ])
                    })
                    .collect(),
            ),
        ),
    ]);
    let mut rendered: String = dumps(
        &payload,
        &JsonDialect::Stdlib(StdlibJsonOptions::new(Some(2))),
    )
    .expect("a plan payload holds only text, booleans, integers and null");
    rendered.push('\n');
    rendered
}

pub(crate) fn object(fields: Vec<(&str, JsonValue)>) -> JsonValue {
    JsonValue::Object(
        fields
            .into_iter()
            .map(|(name, value)| (name.to_owned().into(), value))
            .collect(),
    )
}

/// The human plan: what a virtual build creates and rebuilds, why, how it replays, any
/// warnings, then one summary line. `verbose` adds the staged objects, what is left to do after
/// the build and the SQL diffs under each item.
pub fn render_plan_text(
    plan: &Plan,
    desired: &DesiredObjects,
    database: &str,
    verbose: bool,
    style: CliStyle,
) -> String {
    let renderer = Renderer {
        plan,
        desired,
        style,
        verbose,
    };
    let (created, rebuilt) = renderer.target_items();
    let note: String = format!("as a new deployment in {database}");
    let mut lines: Vec<String> = Vec::new();
    lines.extend(cli_text::section(style, "Create", &note, "", &created));
    let (shared, rebuilt) = reasons_on_rows(rebuilt);
    let rebuild_note: String = match (created.is_empty(), shared) {
        (true, Some(action)) => format!("{note}, {action}"),
        (true, None) => note,
        (false, Some(action)) => action,
        (false, None) => String::new(),
    };
    lines.extend(cli_text::section(
        style,
        "Rebuild",
        &rebuild_note,
        "",
        &rebuilt,
    ));
    let others: Vec<Item> = renderer.other_change_items();
    lines.extend(cli_text::section(
        style,
        "Supporting objects",
        "sources and objects no rebuild covers",
        "",
        &others,
    ));
    let warnings: Vec<Item> = plan
        .warnings
        .iter()
        .map(|warning| {
            Item::new(
                desired.model_name(&warning.root_key.name),
                style.warning(&warning.message),
            )
        })
        .collect();
    lines.extend(cli_text::section(style, "Warnings", "", "", &warnings));
    let mut counts: Vec<String> = Vec::new();
    if !created.is_empty() {
        counts.push(format!("{} to create", created.len()));
    }
    if !rebuilt.is_empty() {
        counts.push(format!("{} to rebuild", rebuilt.len()));
    }
    if !others.is_empty() {
        counts.push(cli_text::counted(others.len(), "supporting object"));
    }
    if counts.is_empty() {
        lines.push(cli_text::summary(
            style,
            true,
            "Plan complete",
            &format!("nothing to change in {database}"),
        ));
        return lines.join("\n");
    }
    lines.push(cli_text::summary(
        style,
        true,
        "Plan complete",
        &format!(
            "{}; consumers see it only after sqt deployment promote",
            counts.join(", ")
        ),
    ));
    if !verbose && !plan.sql_diffs.is_empty() {
        lines.push(style.muted("  (-v shows the SQL diff)"));
    }
    lines.join("\n")
}

/// How many targets the human plan creates or rebuilds, and how many supporting objects it
/// changes, as its sections count them, so a question about the plan uses the same numbers.
pub fn plan_change_counts(plan: &Plan, desired: &DesiredObjects) -> (usize, usize) {
    let renderer = Renderer {
        plan,
        desired,
        style: CliStyle { use_color: false },
        verbose: false,
    };
    let (created, rebuilt) = renderer.target_items();
    (
        created.len() + rebuilt.len(),
        renderer.other_change_items().len(),
    )
}

/// The rows of the plan text's Create, Rebuild and Supporting objects sections as data.
pub struct PlanRows {
    pub create: Vec<Row>,
    pub rebuild: Vec<Row>,
    pub supporting: Vec<Row>,
}

/// The rows the human plan lists, uncoloured and with whole diffs, so a reader that draws the
/// plan itself shows the names, actions and reasons `sqt plan` prints.
pub fn plan_rows(plan: &Plan, desired: &DesiredObjects) -> PlanRows {
    let renderer = Renderer {
        plan,
        desired,
        style: CliStyle { use_color: false },
        verbose: true,
    };
    let (created, rebuilt) = renderer.target_items();
    let rows = |items: Vec<Item>, named_diffs: bool| -> Vec<Row> {
        items
            .into_iter()
            .map(|item| Row::from_item(item, named_diffs))
            .collect()
    };
    PlanRows {
        create: rows(created, true),
        rebuild: rows(rebuilt, true),
        supporting: rows(renderer.other_change_items(), false),
    }
}

/// When every rebuilt item does the same, such as replaying one source over the same history, that
/// action once for the heading, and each item's reason on its own row instead of a line below it.
/// Items that do different things keep their action, with the reason below.
fn reasons_on_rows(items: Vec<Item>) -> (Option<String>, Vec<Item>) {
    let Some(shared) = items.first().map(|first| first.action.clone()) else {
        return (None, items);
    };
    if items.iter().any(|item| item.action != shared) {
        return (None, items);
    }
    let rows: Vec<Item> = items
        .into_iter()
        .map(|mut item| {
            item.action = match item
                .details
                .iter()
                .position(|detail| detail.label == "reason")
            {
                Some(index) => item.details.remove(index).text,
                None => String::new(),
            };
            item
        })
        .collect();
    (Some(shared), rows)
}

const NEXT_AFTER_BUILD: &str = "sqt deployment audit, then sqt deployment promote to publish";

struct Renderer<'a> {
    plan: &'a Plan,
    desired: &'a DesiredObjects,
    style: CliStyle,
    verbose: bool,
}

fn is_live_type(key: &Key) -> bool {
    key.object_type == TABLE || key.object_type == VIEW
}

fn is_new_change(change: &Change) -> bool {
    (change.change_type == CREATE || change.change_type == REPLACE)
        && change.schema_change_kind.is_none()
}

impl Renderer<'_> {
    /// One item per live target, new targets first, the rest rebuilt; a target several
    /// subtrees reach is listed once with the reasons of each.
    fn target_items(&self) -> (Vec<Item>, Vec<Item>) {
        let mut created: Vec<Item> = Vec::new();
        let mut rebuilt: Vec<Item> = Vec::new();
        for subtree in &self.plan.rebuild_subtrees {
            let live: Vec<&str> = self.live_target_names(subtree);
            let names: Vec<&str> = if live.is_empty() {
                vec![subtree.root_key.name.as_str()]
            } else {
                live
            };
            for name in names {
                let is_new: bool = self.target_is_new(name, subtree);
                let item: Item = self.target_item(name, subtree, is_new);
                let list: &mut Vec<Item> = if is_new { &mut created } else { &mut rebuilt };
                match list.iter_mut().find(|known| known.name == name) {
                    Some(known) => merge_details(known, item),
                    None => list.push(item),
                }
            }
        }
        rebuilt.retain(|item| !created.iter().any(|known| known.name == item.name));
        for item in created.iter_mut().chain(rebuilt.iter_mut()) {
            item.name = self.desired.model_name(&item.name).to_owned();
        }
        (created, rebuilt)
    }

    fn target_item(&self, name: &str, subtree: &Subtree, is_new: bool) -> Item {
        let boundary: &str = self.desired.model_name(&subtree.upstream_boundary_key.name);
        let action: String = match (is_new, subtree.replay_required) {
            (true, true) => format!("new, filled from {boundary}"),
            (true, false) => "new".to_owned(),
            (false, true) => format!("replay {boundary}, {}", replay_extent(subtree)),
            (false, false) => "redeploy, no replay".to_owned(),
        };
        let mut item: Item = Item::new(name, action);
        let reasons: Vec<String> = self.changed_target_details(name, subtree);
        if !is_new && !reasons.is_empty() {
            item = item.detail("reason", reasons.join("; "));
        }
        if !self.verbose {
            return item;
        }
        let staged: Vec<&str> = self.staged_names(subtree);
        if !staged.is_empty() {
            item = item.detail(
                "creates",
                format!("{} under deployment names", staged.join(", ")),
            );
        }
        item = item.detail("then", NEXT_AFTER_BUILD);
        for sql_diff in &self.plan.sql_diffs {
            if self
                .subtree_for_key(&sql_diff.key)
                .map(|found| &found.root_key)
                != Some(&subtree.root_key)
            {
                continue;
            }
            let mut text: Vec<String> = vec![sql_diff.name.clone()];
            text.extend(
                without_file_headers(&sql_diff.diff_lines)
                    .into_iter()
                    .map(|line| self.style.diff_line(line)),
            );
            item = item.detail("diff", text.join("\n"));
        }
        item
    }

    /// The logical names of the objects a subtree stages, tables first.
    fn staged_names<'s>(&'s self, subtree: &'s Subtree) -> Vec<&'s str> {
        let mut names: Vec<&str> = Vec::new();
        for object_type in [TABLE, "materialized_view", VIEW] {
            for key in &subtree.affected_keys {
                if key.object_type == object_type && !key.name.starts_with(RAW_TABLE_NAME_PREFIX) {
                    push_unique(&mut names, key.name.as_str());
                }
            }
        }
        names
    }

    /// Changed objects no rebuild subtree covers, such as a source's landing tables.
    fn other_change_items(&self) -> Vec<Item> {
        let mut items: Vec<Item> = Vec::new();
        for change in &self.plan.object_changes {
            if change.change_type == NO_OP || self.subtree_for_key(&change.key).is_some() {
                continue;
            }
            let item: Item = Item::new(
                &change.key.name,
                format!(
                    "{} {}",
                    if change.change_type == CREATE {
                        "new".to_owned()
                    } else {
                        change.change_type.replace('_', " ")
                    },
                    humanize_object_type(&change.key.object_type)
                ),
            );
            if !items.contains(&item) {
                items.push(item);
            }
        }
        for sql_diff in &self.plan.sql_diffs {
            if self.subtree_for_key(&sql_diff.key).is_some() {
                continue;
            }
            let text: String = without_file_headers(&sql_diff.diff_lines)
                .into_iter()
                .map(|line| self.style.diff_line(line))
                .collect::<Vec<String>>()
                .join("\n");
            let index: usize = match items.iter().position(|item| item.name == sql_diff.name) {
                Some(index) => index,
                None => {
                    items.push(Item::new(
                        &sql_diff.name,
                        format!("{} changed", humanize_object_type(&sql_diff.object_type)),
                    ));
                    items.len() - 1
                }
            };
            if self.verbose && !text.is_empty() {
                items[index]
                    .details
                    .push(cli_text::Detail::new("diff", text));
            }
        }
        items
    }

    /// The live tables and views a subtree publishes, by name.
    fn live_target_names<'s>(&'s self, subtree: &'s Subtree) -> Vec<&'s str> {
        let mut live: Vec<&str> = subtree
            .affected_keys
            .iter()
            .filter(|key| is_live_type(key) && !key.name.starts_with(RAW_TABLE_NAME_PREFIX))
            .map(|key| key.name.as_str())
            .collect();
        if !live.is_empty() {
            live.sort_unstable();
            live.dedup();
            return live;
        }
        match self.desired.get(&subtree.root_key) {
            Some(Desired::MaterializedView { target_table_name })
                if self
                    .desired
                    .model_table_names()
                    .contains(&target_table_name.as_str()) =>
            {
                vec![target_table_name.as_str()]
            }
            Some(Desired::Table | Desired::View)
                if !subtree.root_key.name.starts_with(RAW_TABLE_NAME_PREFIX) =>
            {
                vec![subtree.root_key.name.as_str()]
            }
            _ => Vec::new(),
        }
    }

    fn subtree_for_key(&self, key: &Key) -> Option<&Subtree> {
        self.plan
            .rebuild_subtrees
            .iter()
            .find(|subtree| *key == subtree.root_key || subtree.affected_keys.contains(key))
    }

    /// Whether the subtree creates `target_name` rather than changing an existing one.
    fn target_is_new(&self, target_name: &str, subtree: &Subtree) -> bool {
        self.plan.object_changes.iter().any(|change| {
            subtree.affected_keys.contains(&change.key)
                && is_live_type(&change.key)
                && change.key.name == target_name
                && is_new_change(change)
        })
    }

    /// `what` for a changed query, naming the query's model when it is not the target's own.
    fn query_changed(&self, what: &str, target_name: &str, query_key: &Key) -> String {
        let model: &str = self.desired.model_name(&query_key.name);
        if model == self.desired.model_name(target_name) {
            what.to_owned()
        } else {
            format!("{what} ({model})")
        }
    }

    /// Why an existing target is rebuilt, in the operator's words.
    fn changed_target_details(&self, target_name: &str, subtree: &Subtree) -> Vec<String> {
        let mut details: Vec<String> = Vec::new();
        for change in &self.plan.object_changes {
            if !subtree.affected_keys.contains(&change.key) || change.change_type == NO_OP {
                continue;
            }
            match self.desired.get(&change.key) {
                Some(Desired::MaterializedView { target_table_name })
                    if target_table_name == target_name && change.schema_change_kind.is_none() =>
                {
                    details.push(self.query_changed("query changed", target_name, &change.key));
                    continue;
                }
                Some(Desired::View) => {
                    details.push(self.query_changed(
                        "view query changed",
                        target_name,
                        &change.key,
                    ));
                    continue;
                }
                _ => {}
            }
            if change.key.object_type != TABLE || change.key.name != target_name {
                continue;
            }
            if change.force_full_refresh {
                details.push("full refresh requested".to_owned());
                continue;
            }
            let requested: Option<&String> = subtree
                .requested_start_time
                .as_ref()
                .filter(|requested| !requested.is_empty())
                .or(change.forced_start_time.as_ref());
            if let Some(requested) = requested {
                details.push(
                    if subtree.replay_required
                        && replay_extent(subtree) == format!("from {requested}")
                    {
                        "start time requested".to_owned()
                    } else {
                        format!("start time requested: {requested}")
                    },
                );
                details.extend(unsupported_replay_details(subtree));
                continue;
            }
            if change.schema_change_kind.is_some() {
                details.push("table schema changed".to_owned());
                if subtree.configured_backfill_mode.is_some() {
                    details.push(format!(
                        "replay on change is {}",
                        format_backfill_policy(subtree)
                    ));
                }
                details.extend(unsupported_replay_details(subtree));
                continue;
            }
            if change.change_type == REPLACE || change.change_type == REBUILD {
                details.push("table definition changed".to_owned());
            }
        }
        if details.is_empty() && subtree.replay_required {
            details.push("an upstream model changed".to_owned());
        }
        unique(details)
    }
}

/// `item`'s details added to `known`'s: reasons joined into one line, others once each.
fn merge_details(known: &mut Item, item: Item) {
    for detail in item.details {
        let reason: Option<usize> = known
            .details
            .iter()
            .position(|seen| seen.label == "reason" && detail.label == "reason");
        if let Some(index) = reason {
            let seen: &mut cli_text::Detail = &mut known.details[index];
            for reason in detail.text.split("; ") {
                if !seen
                    .text
                    .split("; ")
                    .any(|known_reason| known_reason == reason)
                {
                    seen.text = format!("{}; {reason}", seen.text);
                }
            }
        } else if !known.details.contains(&detail) {
            known.details.push(detail);
        }
    }
}

/// How much history a rebuild replays, in a few words for the plan line.
fn replay_extent(subtree: &Subtree) -> String {
    let fallback: Option<&str> = subtree.resolved_bounded_replay_fallback.as_deref();
    if subtree.execution_mode == FULL_REBUILD {
        return if fallback == Some(FALLBACK_FULL) {
            "all retained history (bounded replay not possible)".to_owned()
        } else {
            "all retained history".to_owned()
        };
    }
    if let Some(start_time) = &subtree.forced_start_time {
        return format!("from {start_time}");
    }
    let lookback: String = subtree.execution_lookback_seconds.map_or_else(
        || "the recent tail".to_owned(),
        |seconds| format!("the last {}", format_duration_seconds(seconds)),
    );
    if fallback == Some(FALLBACK_BOUNDED_WITHOUT_HISTORY)
        || subtree.execution_mode != SEEDED_BOUNDED_REBUILD
    {
        return format!("{lookback} only; older rows are not kept");
    }
    format!("{lookback}, keeping older rows")
}

fn format_backfill_policy(subtree: &Subtree) -> String {
    if subtree.configured_backfill_mode.as_deref() == Some("full") {
        return "full".to_owned();
    }
    match subtree.execution_lookback_seconds {
        None => "bounded".to_owned(),
        Some(seconds) => format!("bounded-{}", format_duration_seconds(seconds)),
    }
}

fn unsupported_replay_details(subtree: &Subtree) -> Vec<String> {
    if subtree.history_preserving_bounded_supported {
        return Vec::new();
    }
    let fallback: &str = match subtree.resolved_bounded_replay_fallback.as_deref() {
        Some(fallback @ (FALLBACK_FULL | FALLBACK_BOUNDED_WITHOUT_HISTORY)) => fallback,
        _ => return Vec::new(),
    };
    vec![
        "bounded replay cannot preserve prior history for this target".to_owned(),
        format!("bounded replay fallback: {fallback}"),
    ]
}

/// Whole days, hours or minutes when `seconds` divides evenly, otherwise seconds.
pub fn format_duration_seconds(seconds: i64) -> String {
    for (unit, suffix) in [(24 * 60 * 60, "d"), (60 * 60, "h"), (60, "m")] {
        if seconds.rem_euclid(unit) == 0 {
            return format!("{}{suffix}", seconds.div_euclid(unit));
        }
    }
    format!("{seconds}s")
}

fn humanize_object_type(value: &str) -> String {
    match value {
        "table" => "table".to_owned(),
        "materialized_view" => "materialized view".to_owned(),
        "kafka_table" => "kafka table".to_owned(),
        "view" => "view".to_owned(),
        other => other.replace('_', " "),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_shared_replay_moves_to_the_heading_and_a_mixed_one_stays_on_each_row() {
        let rebuilt = |action: &str, reason: &str| {
            Item::new(format!("tbl__{reason}"), action).detail("reason", reason)
        };
        let (shared, rows) = reasons_on_rows(vec![
            rebuilt("replay raw__orders, all retained history", "a"),
            rebuilt("replay raw__orders, all retained history", "b"),
        ]);
        assert_eq!(
            shared.as_deref(),
            Some("replay raw__orders, all retained history")
        );
        assert_eq!(
            rows.iter()
                .map(|row| (row.action.as_str(), row.details.len()))
                .collect::<Vec<_>>(),
            [("a", 0), ("b", 0)]
        );

        let (shared, rows) = reasons_on_rows(vec![
            rebuilt("replay raw__orders, the last 1h", "a"),
            rebuilt("replay raw__customers, all retained history", "b"),
        ]);
        assert_eq!(shared, None);
        assert_eq!(
            rows[1].action,
            "replay raw__customers, all retained history"
        );
        assert_eq!(rows[1].details, [cli_text::Detail::new("reason", "b")]);
    }

    #[test]
    fn durations_use_the_largest_even_unit() {
        let cases = [
            (0, "0d"),
            (86_400, "1d"),
            (7_200, "2h"),
            (5_400, "90m"),
            (61, "61s"),
        ];
        for (seconds, expected) in cases {
            assert_eq!(format_duration_seconds(seconds), expected);
        }
    }
}
