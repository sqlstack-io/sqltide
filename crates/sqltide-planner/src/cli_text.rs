//! The shapes human CLI output is drawn in: section trees, result lines, the closing summary
//! line and the `Next:` block, shared by every command so their output reads alike.

use crate::cli_style::CliStyle;

/// The column a section heading's hint, the command that acts on it, starts in.
pub const HINT_COLUMN: usize = 80;

const PASS_MARK: &str = "\u{2713}";
const FAIL_MARK: &str = "\u{2717}";

/// One labelled child line of a tree item; a multi-line text continues under its first line.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Detail {
    pub label: String,
    pub text: String,
}

impl Detail {
    pub fn new(label: &str, text: impl Into<String>) -> Self {
        Self {
            label: label.to_owned(),
            text: text.into(),
        }
    }
}

/// One tree item: a name, what happens to it, and its details.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Item {
    pub name: String,
    pub action: String,
    pub details: Vec<Detail>,
}

impl Item {
    pub fn new(name: impl Into<String>, action: impl Into<String>) -> Self {
        Self {
            name: name.into(),
            action: action.into(),
            details: Vec::new(),
        }
    }

    pub fn detail(mut self, label: &str, text: impl Into<String>) -> Self {
        self.details.push(Detail::new(label, text));
        self
    }
}

/// One changed object's name and the lines of its unified diff.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RowDiff {
    pub name: String,
    pub lines: Vec<String>,
}

/// One tree item as data, for a reader that draws the plan itself: the same name, action and
/// reason the plan text prints, and each diff as lines.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Row {
    pub name: String,
    pub action: String,
    pub reason: Option<String>,
    pub warning: Option<String>,
    pub diffs: Vec<RowDiff>,
}

impl Row {
    /// `item` as a row. `named_diffs` says each `diff` detail opens with the changed object's
    /// name on a line of its own; otherwise the diff is of the item itself.
    pub fn from_item(item: Item, named_diffs: bool) -> Self {
        let mut row = Self {
            name: item.name,
            action: item.action,
            reason: None,
            warning: None,
            diffs: Vec::new(),
        };
        for detail in item.details {
            match detail.label.as_str() {
                "reason" => row.reason = Some(detail.text),
                "warning" => row.warning = Some(detail.text),
                "diff" => {
                    let mut lines = detail.text.split('\n').map(str::to_owned);
                    let name: String = if named_diffs {
                        lines.next().unwrap_or_default()
                    } else {
                        row.name.clone()
                    };
                    row.diffs.push(RowDiff {
                        name,
                        lines: lines.collect(),
                    });
                }
                _ => {}
            }
        }
        row
    }
}

/// `✓` or `✗`, coloured by whether it passed.
pub fn mark(style: CliStyle, passed: bool) -> String {
    if passed {
        style.passed(PASS_MARK)
    } else {
        style.failed(FAIL_MARK)
    }
}

fn width(text: &str) -> usize {
    text.chars().count()
}

/// `left` padded to `column`, then `right`; two spaces apart when `left` reaches the column.
fn hinted(left: &str, right: &str) -> String {
    if right.is_empty() {
        return left.to_owned();
    }
    let padding: usize = HINT_COLUMN.saturating_sub(width(left)).max(2);
    format!("{left}{}{right}", " ".repeat(padding))
}

/// The branch before a node and the indent below it; the last sibling closes the tree.
fn marks(last: bool) -> (&'static str, &'static str) {
    if last {
        ("\u{2514}\u{2500}\u{2500} ", "    ")
    } else {
        ("\u{251c}\u{2500}\u{2500} ", "\u{2502}   ")
    }
}

/// `items` as a section: `heading (count)` with an optional `note` and the right-aligned `hint`,
/// each item's action aligned two spaces after the longest name and its details below, then a
/// blank line. Nothing when there are no items, so a plan never prints an empty section.
pub fn section(
    style: CliStyle,
    heading: &str,
    note: &str,
    hint: &str,
    items: &[Item],
) -> Vec<String> {
    titled(
        style,
        &format!("{heading} ({})", items.len()),
        note,
        hint,
        items,
    )
}

/// Like [`section`], for a tree of facts about one thing, whose heading counts nothing.
pub fn facts(style: CliStyle, heading: &str, note: &str, items: &[Item]) -> Vec<String> {
    titled(style, heading, note, "", items)
}

fn titled(style: CliStyle, heading: &str, note: &str, hint: &str, items: &[Item]) -> Vec<String> {
    if items.is_empty() {
        return Vec::new();
    }
    let mut title: String = heading.to_owned();
    if !note.is_empty() {
        title = format!("{title}  {note}");
    }
    let plain_title: String = title.clone();
    let heading_line: String = hinted(&plain_title, hint);
    let mut lines: Vec<String> = vec![format!(
        "{}{}",
        style.subsection(&plain_title),
        &heading_line[plain_title.len()..]
    )];
    lines.extend(tree(style, items));
    lines.push(String::new());
    lines
}

/// `items` as tree branches without a heading, for a tree under a result or summary line.
pub fn tree(style: CliStyle, items: &[Item]) -> Vec<String> {
    let mut lines: Vec<String> = Vec::new();
    let name_width: usize = items
        .iter()
        .map(|item| width(&item.name))
        .max()
        .unwrap_or(0)
        + 2;
    for (index, item) in items.iter().enumerate() {
        let (branch, below) = marks(index + 1 == items.len());
        let name: String = style.object_name(&item.name);
        lines.push(if item.action.is_empty() {
            format!("{branch}{name}")
        } else {
            let padding: String = " ".repeat(name_width - width(&item.name));
            format!("{branch}{name}{padding}{}", item.action)
        });
        lines.extend(detail_lines(style, &item.details, below));
    }
    lines
}

/// An item's details as branches, their labels padded to the longest so the texts align.
fn detail_lines(style: CliStyle, details: &[Detail], indent: &str) -> Vec<String> {
    let label_width: usize = details
        .iter()
        .map(|detail| width(&detail.label))
        .max()
        .unwrap_or(0);
    let mut lines: Vec<String> = Vec::new();
    for (index, detail) in details.iter().enumerate() {
        let (branch, continued) = marks(index + 1 == details.len());
        let padding: String = " ".repeat(label_width - width(&detail.label) + 2);
        let label: String = if label_width == 0 {
            String::new()
        } else {
            format!("{}{padding}", detail.label)
        };
        let styled_label: String = if label_width == 0 {
            String::new()
        } else {
            format!("{}{padding}", style.label(&detail.label))
        };
        for (line_index, text) in detail.text.split('\n').enumerate() {
            lines.push(if line_index == 0 {
                format!("{indent}{branch}{styled_label}{text}")
            } else {
                format!("{indent}{continued}{}{text}", " ".repeat(width(&label)))
            });
        }
    }
    lines
}

/// One result row: whether it passed, its name, what happened and how long it took.
pub struct ResultRow {
    pub passed: bool,
    pub name: String,
    pub outcome: String,
    pub elapsed: Option<String>,
}

/// `✓ name   outcome   time` per row, names and outcomes aligned across the rows.
pub fn result_lines(style: CliStyle, rows: &[ResultRow]) -> Vec<String> {
    let name_width: usize = rows.iter().map(|row| width(&row.name)).max().unwrap_or(0);
    let outcome_width: usize = rows
        .iter()
        .filter(|row| row.elapsed.is_some())
        .map(|row| width(&row.outcome))
        .max()
        .unwrap_or(0);
    rows.iter()
        .map(|row| {
            let mut line: String = format!(
                "{} {}{}",
                mark(style, row.passed),
                style.object_name(&row.name),
                " ".repeat(name_width - width(&row.name))
            );
            if !row.outcome.is_empty() || row.elapsed.is_some() {
                line.push_str("   ");
                line.push_str(&row.outcome);
            }
            if let Some(elapsed) = &row.elapsed {
                let padding: usize = outcome_width - width(&row.outcome);
                line.push_str(&" ".repeat(padding + 3));
                line.push_str(&style.muted(elapsed));
            }
            line
        })
        .collect()
}

/// The closing line: `✓ Plan complete  1 to rebuild` or `✗ Build failed  …`.
pub fn summary(style: CliStyle, passed: bool, title: &str, detail: &str) -> String {
    let title: String = style.subsection(title);
    if detail.is_empty() {
        return format!("{} {title}", mark(style, passed));
    }
    format!("{} {title}  {detail}", mark(style, passed))
}

/// `Next:` and each command with its note aligned after the longest command; nothing without
/// commands.
pub fn next_block(heading: &str, commands: &[(String, String)]) -> Vec<String> {
    if commands.is_empty() {
        return Vec::new();
    }
    let command_width: usize = commands
        .iter()
        .map(|(command, _)| width(command))
        .max()
        .unwrap_or(0);
    let mut lines: Vec<String> = vec![format!("{heading}:")];
    for (command, note) in commands {
        lines.push(if note.is_empty() {
            format!("  {command}")
        } else {
            let padding: String = " ".repeat(command_width - width(command) + 4);
            format!("  {command}{padding}{note}")
        });
    }
    lines
}

/// Seconds as `0.42s` below ten seconds, `12.3s` below a minute, then `2m 05s`.
pub fn seconds(elapsed: f64) -> String {
    if elapsed < 10.0 {
        return format!("{elapsed:.2}s");
    }
    if elapsed < 60.0 {
        return format!("{elapsed:.1}s");
    }
    let whole: u64 = elapsed.round() as u64;
    format!("{}m {:02}s", whole / 60, whole % 60)
}

/// `count noun`, with `noun` made plural by `s` unless `count` is one.
pub fn counted(count: usize, noun: &str) -> String {
    if count == 1 {
        format!("1 {noun}")
    } else {
        format!("{count} {noun}s")
    }
}

/// `text` without ANSI escape sequences.
pub fn plain(text: &str) -> String {
    let mut plain: String = String::with_capacity(text.len());
    let mut characters = text.chars();
    while let Some(character) = characters.next() {
        if character != '\x1b' {
            plain.push(character);
            continue;
        }
        for following in characters.by_ref() {
            if following.is_ascii_alphabetic() {
                break;
            }
        }
    }
    plain
}

/// Whether `line` is a closing summary line drawn by [`summary`].
pub fn is_summary_line(line: &str) -> bool {
    let plain: String = plain(line);
    plain.starts_with(&format!("{PASS_MARK} ")) || plain.starts_with(&format!("{FAIL_MARK} "))
}

/// `text` split before its last summary line: the body, then the summary and what follows it.
pub fn split_summary(text: &str) -> (String, String) {
    let lines: Vec<&str> = text.split('\n').collect();
    match lines.iter().rposition(|line| is_summary_line(line)) {
        Some(index) => (lines[..index].join("\n"), lines[index..].join("\n")),
        None => (text.to_owned(), String::new()),
    }
}

/// `text` with `section_lines` inserted before its closing summary line.
pub fn insert_before_summary(text: &str, section_lines: &[String]) -> String {
    if section_lines.is_empty() {
        return text.to_owned();
    }
    let (body, summary) = split_summary(text);
    let mut lines: Vec<String> = Vec::new();
    if !body.is_empty() {
        lines.push(body);
    }
    lines.extend(section_lines.iter().cloned());
    if !summary.is_empty() {
        lines.push(summary);
    }
    lines.join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    const PLAIN: CliStyle = CliStyle { use_color: false };

    #[test]
    fn a_row_keeps_what_the_item_says_and_splits_each_diff_into_lines() {
        let named: Item = Item::new("orders", "replay raw_orders")
            .detail("reason", "query changed")
            .detail("creates", "tbl__orders under deployment names")
            .detail("diff", "mv__orders\n@@ -1 +1 @@\n-a\n+b")
            .detail("diff", "tbl__orders\n@@ -2 +2 @@");
        let row: Row = Row::from_item(named, true);
        assert_eq!(
            (
                row.name.as_str(),
                row.action.as_str(),
                row.reason.as_deref()
            ),
            ("orders", "replay raw_orders", Some("query changed"))
        );
        assert_eq!(
            row.diffs,
            [
                RowDiff {
                    name: "mv__orders".to_owned(),
                    lines: vec!["@@ -1 +1 @@".to_owned(), "-a".to_owned(), "+b".to_owned()],
                },
                RowDiff {
                    name: "tbl__orders".to_owned(),
                    lines: vec!["@@ -2 +2 @@".to_owned()],
                },
            ]
        );

        let own: Item = Item::new("customers", "rebuild tbl__customers")
            .detail("warning", "the last build's SQL is not recorded")
            .detail("diff", "@@ -1 +1 @@\n+c");
        let row: Row = Row::from_item(own, false);
        assert_eq!(row.reason, None);
        assert_eq!(
            row.warning.as_deref(),
            Some("the last build's SQL is not recorded")
        );
        assert_eq!(
            row.diffs,
            [RowDiff {
                name: "customers".to_owned(),
                lines: vec!["@@ -1 +1 @@".to_owned(), "+c".to_owned()],
            }]
        );
    }

    #[test]
    fn a_section_aligns_actions_and_draws_details_as_branches() {
        let items: Vec<Item> = vec![
            Item::new("tbl__orders", "replay raw_orders").detail("reason", "query changed"),
            Item::new("tbl__order_report_daily", "new")
                .detail("creates", "tbl__order_report_daily")
                .detail("diff", "@@ -1 +1 @@\n-a\n+b"),
        ];
        let lines: Vec<String> = section(PLAIN, "Rebuild", "as a new deployment", "", &items);
        assert_eq!(
            lines,
            [
                "Rebuild (2)  as a new deployment",
                "├── tbl__orders              replay raw_orders",
                "│   └── reason  query changed",
                "└── tbl__order_report_daily  new",
                "    ├── creates  tbl__order_report_daily",
                "    └── diff     @@ -1 +1 @@",
                "                 -a",
                "                 +b",
                "",
            ]
        );
    }

    #[test]
    fn a_hint_starts_in_its_column_and_an_empty_section_prints_nothing() {
        let lines: Vec<String> = section(PLAIN, "Create", "", "sqt build", &[Item::new("t", "")]);
        assert_eq!(lines[0].find("sqt build"), Some(HINT_COLUMN));
        assert!(section(PLAIN, "Create", "", "sqt build", &[]).is_empty());
    }

    #[test]
    fn result_rows_align_names_and_times() {
        let rows: Vec<ResultRow> = vec![
            ResultRow {
                passed: true,
                name: "orders".to_owned(),
                outcome: "2 rows".to_owned(),
                elapsed: Some("0.30s".to_owned()),
            },
            ResultRow {
                passed: false,
                name: "order_report".to_owned(),
                outcome: "audit failed".to_owned(),
                elapsed: Some("1.20s".to_owned()),
            },
        ];
        assert_eq!(
            result_lines(PLAIN, &rows),
            [
                "✓ orders         2 rows         0.30s",
                "✗ order_report   audit failed   1.20s",
            ]
        );
    }

    #[test]
    fn sections_go_before_a_coloured_summary_line() {
        let style: CliStyle = CliStyle { use_color: true };
        let text: String = format!(
            "body\n\n{}\nhint",
            summary(style, true, "Plan complete", "1")
        );
        let inserted: String = insert_before_summary(&text, &["Warnings (1)".to_owned()]);
        let plain_lines: Vec<String> = inserted.split('\n').map(plain).collect();
        assert_eq!(
            plain_lines,
            ["body", "", "Warnings (1)", "✓ Plan complete  1", "hint"]
        );
    }

    #[test]
    fn durations_keep_two_figures_below_ten_seconds() {
        assert_eq!(seconds(0.034), "0.03s");
        assert_eq!(seconds(12.34), "12.3s");
        assert_eq!(seconds(125.0), "2m 05s");
    }
}
