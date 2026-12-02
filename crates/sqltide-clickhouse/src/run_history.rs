//! Moving a project's run history to another project identity.
//!
//! Run history is keyed by `_sqltide_invocations.project_identity`; node results, run events and
//! run statements join to it by `invocation_id`, so re-keying the invocation rows moves all of
//! it. `project_identity` leads the invocation table's `ORDER BY`, and ClickHouse cannot
//! `ALTER UPDATE` a sorting key column, so a re-key copies the rows under the new key with
//! `INSERT ... SELECT` and then deletes the old ones with a synchronous `ALTER TABLE ... DELETE`.
//! The copy skips invocations the new key already holds, so a re-key interrupted between the two
//! statements is completed, without duplicates, by running it again.
//!
//! Manifests name the project that published them and the invocation that did, which is how a
//! re-key tells this project's history from another project's under the same key.

use crate::metadata::{INVOCATIONS_TABLE, MANIFESTS_TABLE, text_literal};

/// The invocation rows a re-key moves, never including rows already under `to`.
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

/// Whether the invocation and manifest tables exist: `SELECT name FROM system.tables`.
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

/// The other projects whose manifests claim invocations matching `rows`: the distinct
/// identities of manifests published by those invocations, for invocations no manifest of
/// `owners` also claims. One identity per row, sorted.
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

/// The number of manifests published under `identity` that `owner` does not also hold, which
/// makes `identity` another project's declared name: one `count()` cell.
#[must_use]
pub fn foreign_manifest_count(database: &str, identity: &str, owner: &str) -> String {
    let manifests: &str = MANIFESTS_TABLE.0;
    format!(
        "SELECT count() FROM {database}.{manifests} AS manifest WHERE manifest.project_identity \
         = {} AND manifest.manifest_id NOT IN (SELECT owned.manifest_id FROM \
         {database}.{manifests} AS owned WHERE owned.project_identity = {})",
        text_literal(identity),
        text_literal(owner)
    )
}

/// Copy the matching invocation rows under `keys.to`, skipping invocations it already holds,
/// then delete the originals once the delete has finished on every part.
#[must_use]
pub fn history_rekey(database: &str, keys: &HistoryKeys<'_>) -> [String; 2] {
    let table: &str = INVOCATIONS_TABLE.0;
    let to: String = text_literal(keys.to);
    let predicate: String = keys.predicate();
    [
        format!(
            "INSERT INTO {database}.{table} SELECT * REPLACE ({to} AS project_identity) FROM \
             {database}.{table} WHERE {predicate} AND invocation_id NOT IN (SELECT \
             moved.invocation_id FROM {database}.{table} AS moved WHERE moved.project_identity \
             = {to});"
        ),
        format!(
            "ALTER TABLE {database}.{table} DELETE WHERE {predicate} SETTINGS mutations_sync = 2;"
        ),
    ]
}

#[cfg(test)]
mod tests {
    use super::{
        HistoryKeys, foreign_history_claims, foreign_manifest_count, history_rekey,
        history_row_count,
    };

    const DIRECTORY: HistoryKeys<'static> = HistoryKeys {
        identity: Some("checkout"),
        path_of_directory: Some("checkout"),
        to: "shop",
    };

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
    fn foreign_manifests_exclude_copies_the_owner_holds() {
        assert_eq!(
            foreign_manifest_count("db", "checkout", "shop"),
            "SELECT count() FROM db._sqltide_manifests AS manifest WHERE \
             manifest.project_identity = 'checkout' AND manifest.manifest_id NOT IN (SELECT \
             owned.manifest_id FROM db._sqltide_manifests AS owned WHERE owned.project_identity \
             = 'shop')"
        );
    }

    #[test]
    fn copies_missing_rows_then_deletes_the_old_keys_synchronously() {
        let [copy, delete] = history_rekey("db", &DIRECTORY);
        let predicate: String = DIRECTORY.predicate();
        assert_eq!(
            copy,
            format!(
                "INSERT INTO db._sqltide_invocations SELECT * REPLACE ('shop' AS \
                 project_identity) FROM db._sqltide_invocations WHERE {predicate} AND \
                 invocation_id NOT IN (SELECT moved.invocation_id FROM db._sqltide_invocations \
                 AS moved WHERE moved.project_identity = 'shop');"
            )
        );
        assert_eq!(
            delete,
            format!(
                "ALTER TABLE db._sqltide_invocations DELETE WHERE {predicate} SETTINGS \
                 mutations_sync = 2;"
            )
        );
    }
}
