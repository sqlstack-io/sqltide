//! Moving a project's run history to another project identity.
//!
//! Run history is keyed by `_sqltide_invocations.project_identity`; node results, run events and
//! run statements join to it by `invocation_id`, so re-keying the invocation rows moves all of
//! it. `project_identity` leads the invocation table's `ORDER BY`, and ClickHouse cannot
//! `ALTER UPDATE` a sorting key column, so a move copies rows under the new key with
//! `INSERT ... SELECT` and then deletes the originals with `ALTER TABLE ... DELETE`.
//!
//! Both statements name the invocations they move explicitly. The delete only names
//! invocations that already have a copy under the new key, so a row written under the old key
//! after the copy is never deleted; the next move copies it. Explicit ids also keep the delete
//! deterministic, which replicated tables require of a mutation.
//!
//! Manifests name the project that published them and the invocation that did. An invocation a
//! manifest of another project claims stays where it is; every other invocation under the old
//! keys moves.

use crate::metadata::{INVOCATIONS_TABLE, MANIFESTS_TABLE, text_literal};

/// The most invocation ids one copy or delete statement names, well inside ClickHouse's default
/// `max_query_size`.
pub const HISTORY_BATCH_SIZE: usize = 2000;

/// The invocation rows a move matches, never including rows already under `to`.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct HistoryKeys<'a> {
    /// Rows recorded under exactly this identity.
    pub identity: Option<&'a str>,
    /// Rows recorded under an absolute project path ending in `/<this directory name>`, as
    /// releases before directory-name identities recorded them.
    pub path_of_directory: Option<&'a str>,
    /// The identity the rows move to.
    pub to: &'a str,
}

impl HistoryKeys<'_> {
    /// The rows' predicate on the unqualified `project_identity` column.
    #[must_use]
    pub fn predicate(&self) -> String {
        let mut alternatives: Vec<String> = Vec::new();
        if let Some(identity) = self.identity {
            alternatives.push(format!("project_identity = {}", text_literal(identity)));
        }
        if let Some(directory) = self.path_of_directory {
            alternatives.push(format!(
                "(startsWith(project_identity, '/') AND endsWith(project_identity, {}))",
                text_literal(&format!("/{directory}"))
            ));
        }
        if alternatives.is_empty() {
            return "0".to_owned();
        }
        format!(
            "({}) AND project_identity != {}",
            alternatives.join(" OR "),
            text_literal(self.to)
        )
    }
}

fn identity_list(identities: &[&str]) -> String {
    identities
        .iter()
        .map(|identity| text_literal(identity))
        .collect::<Vec<_>>()
        .join(", ")
}

fn id_list(ids: &[String]) -> String {
    ids.iter()
        .map(|id| text_literal(id))
        .collect::<Vec<_>>()
        .join(", ")
}

/// The invocations a manifest of a project outside `owners` claims, unless a manifest of one of
/// `owners` also claims them.
fn claimed_elsewhere(database: &str, owners: &[&str]) -> String {
    let manifests: &str = MANIFESTS_TABLE.0;
    let owners: String = identity_list(owners);
    format!(
        "SELECT manifest.invocation_id FROM {database}.{manifests} AS manifest WHERE \
         manifest.project_identity NOT IN ({owners}) AND manifest.invocation_id NOT IN (SELECT \
         owned.invocation_id FROM {database}.{manifests} AS owned WHERE owned.project_identity \
         IN ({owners}))"
    )
}

/// Which of the invocation and manifest tables exist: `SELECT name FROM system.tables`.
#[must_use]
pub fn history_tables_query(database: &str) -> String {
    format!(
        "SELECT name FROM system.tables WHERE database = {} AND name IN ({}, {})",
        text_literal(database),
        text_literal(INVOCATIONS_TABLE.0),
        text_literal(MANIFESTS_TABLE.0)
    )
}

/// The number of invocation rows the keys match: one `count()` cell.
#[must_use]
pub fn history_row_count(database: &str, keys: &HistoryKeys<'_>) -> String {
    format!(
        "SELECT count() FROM {database}.{} WHERE {}",
        INVOCATIONS_TABLE.0,
        keys.predicate()
    )
}

/// The invocations the keys match that may move, each with whether a copy under `keys.to`
/// already exists: `(invocation_id, copied)` rows. With `owners`, invocations a manifest of
/// another project claims are left out; without, no manifest table exists to consult.
#[must_use]
pub fn history_candidates(
    database: &str,
    keys: &HistoryKeys<'_>,
    owners: Option<&[&str]>,
) -> String {
    let table: &str = INVOCATIONS_TABLE.0;
    let claims: String = owners.map_or_else(String::new, |owners| {
        format!(
            " AND invocation_id NOT IN ({})",
            claimed_elsewhere(database, owners)
        )
    });
    format!(
        "SELECT invocation_id, toUInt8(invocation_id IN (SELECT moved.invocation_id FROM \
         {database}.{table} AS moved WHERE moved.project_identity = {})) AS copied FROM \
         {database}.{table} WHERE {}{claims} ORDER BY invocation_id",
        text_literal(keys.to),
        keys.predicate()
    )
}

/// The number of invocation rows the keys match that a manifest of another project claims, and
/// which therefore stay: one `count()` cell.
#[must_use]
pub fn history_left_count(database: &str, keys: &HistoryKeys<'_>, owners: &[&str]) -> String {
    format!(
        "SELECT count() FROM {database}.{} WHERE {} AND invocation_id IN ({})",
        INVOCATIONS_TABLE.0,
        keys.predicate(),
        claimed_elsewhere(database, owners)
    )
}

/// The other projects whose manifests claim invocations matching `rows`, for invocations no
/// manifest of `owners` also claims. One identity per row, sorted.
#[must_use]
pub fn foreign_history_claims(database: &str, rows: &str, owners: &[&str]) -> String {
    let manifests: &str = MANIFESTS_TABLE.0;
    let owners: String = identity_list(owners);
    format!(
        "SELECT DISTINCT manifest.project_identity FROM {database}.{manifests} AS manifest \
         WHERE manifest.project_identity NOT IN ({owners}) AND manifest.invocation_id IN \
         (SELECT invocation_id FROM {database}.{} WHERE {rows}) AND manifest.invocation_id NOT \
         IN (SELECT owned.invocation_id FROM {database}.{manifests} AS owned WHERE \
         owned.project_identity IN ({owners})) ORDER BY manifest.project_identity",
        INVOCATIONS_TABLE.0
    )
}

/// Copy the named invocations the keys match under `keys.to`, skipping invocations it already
/// holds.
#[must_use]
pub fn history_copy(database: &str, keys: &HistoryKeys<'_>, ids: &[String]) -> String {
    let table: &str = INVOCATIONS_TABLE.0;
    let to: String = text_literal(keys.to);
    format!(
        "INSERT INTO {database}.{table} SELECT * REPLACE ({to} AS project_identity) FROM \
         {database}.{table} WHERE {} AND invocation_id IN ({}) AND invocation_id NOT IN (SELECT \
         moved.invocation_id FROM {database}.{table} AS moved WHERE moved.project_identity = \
         {to});",
        keys.predicate(),
        id_list(ids)
    )
}

/// Delete the named invocations under the keys; the caller names only invocations already
/// copied. `wait` makes the statement return once the delete has finished on every part.
#[must_use]
pub fn history_delete(
    database: &str,
    keys: &HistoryKeys<'_>,
    ids: &[String],
    wait: bool,
) -> String {
    format!(
        "ALTER TABLE {database}.{} DELETE WHERE {} AND invocation_id IN ({}){};",
        INVOCATIONS_TABLE.0,
        keys.predicate(),
        id_list(ids),
        if wait {
            " SETTINGS mutations_sync = 2"
        } else {
            ""
        }
    )
}

/// The number of unfinished mutations on the invocation table: one `count()` cell.
#[must_use]
pub fn pending_history_deletes(database: &str) -> String {
    format!(
        "SELECT count() FROM system.mutations WHERE database = {} AND table = {} AND NOT is_done",
        text_literal(database),
        text_literal(INVOCATIONS_TABLE.0)
    )
}

#[cfg(test)]
mod tests {
    use super::{
        HistoryKeys, foreign_history_claims, history_candidates, history_copy, history_delete,
        history_left_count, history_row_count, pending_history_deletes,
    };

    const DIRECTORY: HistoryKeys<'static> = HistoryKeys {
        identity: Some("checkout"),
        path_of_directory: Some("checkout"),
        to: "shop",
    };
    const CLAIMED: &str = "SELECT manifest.invocation_id FROM db._sqltide_manifests AS manifest \
                           WHERE manifest.project_identity NOT IN ('shop') AND \
                           manifest.invocation_id NOT IN (SELECT owned.invocation_id FROM \
                           db._sqltide_manifests AS owned WHERE owned.project_identity IN \
                           ('shop'))";

    #[test]
    fn matches_the_old_key_and_absolute_paths_but_never_the_new_key() {
        assert_eq!(
            DIRECTORY.predicate(),
            "(project_identity = 'checkout' OR (startsWith(project_identity, '/') AND \
             endsWith(project_identity, '/checkout'))) AND project_identity != 'shop'"
        );
    }

    #[test]
    fn matches_nothing_without_keys() {
        let keys = HistoryKeys {
            identity: None,
            path_of_directory: None,
            to: "shop",
        };
        assert_eq!(keys.predicate(), "0");
    }

    #[test]
    fn quotes_identities_as_literals() {
        let keys = HistoryKeys {
            identity: Some("it's"),
            path_of_directory: None,
            to: "back\\slash",
        };
        assert_eq!(
            keys.predicate(),
            "(project_identity = 'it\\'s') AND project_identity != 'back\\\\slash'"
        );
    }

    #[test]
    fn counts_the_matching_invocations() {
        assert_eq!(
            history_row_count("shop_dev", &DIRECTORY),
            format!(
                "SELECT count() FROM shop_dev._sqltide_invocations WHERE {}",
                DIRECTORY.predicate()
            )
        );
    }

    #[test]
    fn candidates_leave_out_invocations_another_project_claims() {
        let predicate: String = DIRECTORY.predicate();
        let copied: &str = "toUInt8(invocation_id IN (SELECT moved.invocation_id FROM \
                            db._sqltide_invocations AS moved WHERE moved.project_identity = \
                            'shop')) AS copied";
        assert_eq!(
            history_candidates("db", &DIRECTORY, Some(&["shop"])),
            format!(
                "SELECT invocation_id, {copied} FROM db._sqltide_invocations WHERE {predicate} \
                 AND invocation_id NOT IN ({CLAIMED}) ORDER BY invocation_id"
            )
        );
        assert_eq!(
            history_candidates("db", &DIRECTORY, None),
            format!(
                "SELECT invocation_id, {copied} FROM db._sqltide_invocations WHERE {predicate} \
                 ORDER BY invocation_id"
            )
        );
    }

    #[test]
    fn counts_the_invocations_another_project_claims() {
        assert_eq!(
            history_left_count("db", &DIRECTORY, &["shop"]),
            format!(
                "SELECT count() FROM db._sqltide_invocations WHERE {} AND invocation_id IN \
                 ({CLAIMED})",
                DIRECTORY.predicate()
            )
        );
    }

    #[test]
    fn claims_ignore_invocations_an_owner_also_published() {
        let sql: String = foreign_history_claims("db", "project_identity = 'shop'", &["shop"]);
        assert_eq!(
            sql,
            "SELECT DISTINCT manifest.project_identity FROM db._sqltide_manifests AS manifest \
             WHERE manifest.project_identity NOT IN ('shop') AND manifest.invocation_id IN \
             (SELECT invocation_id FROM db._sqltide_invocations WHERE project_identity = \
             'shop') AND manifest.invocation_id NOT IN (SELECT owned.invocation_id FROM \
             db._sqltide_manifests AS owned WHERE owned.project_identity IN ('shop')) ORDER BY \
             manifest.project_identity"
        );
    }

    #[test]
    fn copies_only_the_named_invocations_not_yet_copied() {
        let ids: Vec<String> = vec!["a".to_owned(), "b".to_owned()];
        assert_eq!(
            history_copy("db", &DIRECTORY, &ids),
            format!(
                "INSERT INTO db._sqltide_invocations SELECT * REPLACE ('shop' AS \
                 project_identity) FROM db._sqltide_invocations WHERE {} AND invocation_id IN \
                 ('a', 'b') AND invocation_id NOT IN (SELECT moved.invocation_id FROM \
                 db._sqltide_invocations AS moved WHERE moved.project_identity = 'shop');",
                DIRECTORY.predicate()
            )
        );
    }

    #[test]
    fn deletes_only_the_named_invocations_and_waits_when_asked() {
        let ids: Vec<String> = vec!["a".to_owned()];
        let predicate: String = DIRECTORY.predicate();
        assert_eq!(
            history_delete("db", &DIRECTORY, &ids, false),
            format!(
                "ALTER TABLE db._sqltide_invocations DELETE WHERE {predicate} AND invocation_id \
                 IN ('a');"
            )
        );
        assert_eq!(
            history_delete("db", &DIRECTORY, &ids, true),
            format!(
                "ALTER TABLE db._sqltide_invocations DELETE WHERE {predicate} AND invocation_id \
                 IN ('a') SETTINGS mutations_sync = 2;"
            )
        );
    }

    #[test]
    fn counts_unfinished_invocation_mutations() {
        assert_eq!(
            pending_history_deletes("db"),
            "SELECT count() FROM system.mutations WHERE database = 'db' AND table = \
             '_sqltide_invocations' AND NOT is_done"
        );
    }
}
