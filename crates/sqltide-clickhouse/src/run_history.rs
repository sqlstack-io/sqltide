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

/// The most invocation ids one copy statement names.
pub const HISTORY_BATCH_SIZE: usize = 2000;
/// The most invocation ids one delete statement names, and so one lock hold handles.
pub const HISTORY_DELETE_SIZE: usize = 5000;
/// The most bytes of invocation id literals one statement holds, well inside ClickHouse's
/// default `max_query_size` of 256 KiB.
pub const HISTORY_STATEMENT_BYTES: usize = 200_000;
/// The first release, as `(major, minor)`, that records run history under the declared project
/// name. Rows a later release records under a bare directory-name key belong to a project whose
/// declared name is that directory name, and never move.
pub const NAME_KEYED_SINCE: (u32, u32) = (0, 75);

/// The invocation rows a move matches, never including rows already under `to`.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct HistoryKeys<'a> {
    /// Rows recorded under exactly this identity.
    pub identity: Option<&'a str>,
    /// Match `identity` only on rows recorded by releases before [`NAME_KEYED_SINCE`], or whose
    /// `tool_version` does not parse.
    pub identity_before_name_keys: bool,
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
            let release: String = if self.identity_before_name_keys {
                format!(" AND NOT {}", name_keyed_release())
            } else {
                String::new()
            };
            alternatives.push(format!(
                "project_identity = {}{release}",
                text_literal(identity)
            ));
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

/// Whether the row's `tool_version` is a release at or after [`NAME_KEYED_SINCE`]: a version
/// that starts `MAJOR.MINOR.PATCH` and compares at least that high. Anything unparsable is old.
fn name_keyed_release() -> String {
    let (major, minor) = NAME_KEYED_SINCE;
    format!(
        "(match(tool_version, '^[0-9]+[.][0-9]+[.][0-9]+') AND \
         (toUInt32OrZero(splitByChar('.', tool_version)[1]), \
         toUInt32OrZero(splitByChar('.', tool_version)[2])) >= ({major}, {minor}))"
    )
}

/// `ids` split into statements of at most `max_ids` ids and [`HISTORY_STATEMENT_BYTES`] bytes.
#[must_use]
pub fn id_chunks(ids: &[String], max_ids: usize) -> Vec<&[String]> {
    let mut chunks: Vec<&[String]> = Vec::new();
    let mut start: usize = 0;
    let mut bytes: usize = 0;
    for (index, id) in ids.iter().enumerate() {
        let size: usize = id.len() + 4;
        if index > start && (index - start >= max_ids || bytes + size > HISTORY_STATEMENT_BYTES) {
            chunks.push(&ids[start..index]);
            start = index;
            bytes = 0;
        }
        bytes += size;
    }
    if start < ids.len() {
        chunks.push(&ids[start..]);
    }
    chunks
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

/// The invocations the keys match that may move and whose copy under `keys.to` exists
/// (`copied`) or not yet, at most `limit` of them: one `invocation_id` per row, sorted. With
/// `owners`, invocations a manifest of another project claims are left out; without, no
/// manifest table exists to consult.
#[must_use]
pub fn history_candidates(
    database: &str,
    keys: &HistoryKeys<'_>,
    owners: Option<&[&str]>,
    copied: bool,
    limit: usize,
) -> String {
    format!(
        "SELECT invocation_id FROM ({}) WHERE copied = {} ORDER BY invocation_id LIMIT {limit}",
        candidate_rows(database, keys, owners),
        u8::from(copied)
    )
}

/// The number of invocations [`history_candidates`] would return without a limit, copied or
/// not when `copied` is `None`: one `count()` cell.
#[must_use]
pub fn history_candidate_count(
    database: &str,
    keys: &HistoryKeys<'_>,
    owners: Option<&[&str]>,
    copied: Option<bool>,
) -> String {
    let filter: String = copied.map_or_else(String::new, |copied| {
        format!(" WHERE copied = {}", u8::from(copied))
    });
    format!(
        "SELECT count() FROM ({}){filter}",
        candidate_rows(database, keys, owners)
    )
}

fn candidate_rows(database: &str, keys: &HistoryKeys<'_>, owners: Option<&[&str]>) -> String {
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
         {database}.{table} WHERE {}{claims}",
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
/// holds. Insert deduplication is off: on a replicated table it would silently drop a copy whose
/// rows match an earlier insert block.
///
/// The rows are filtered in an inner query and `REPLACE` applies outside it. In one query level,
/// newer ClickHouse releases bind an unqualified `project_identity` in `WHERE` to the `REPLACE`
/// alias, the new identity, so the filter would match nothing.
#[must_use]
pub fn history_copy(database: &str, keys: &HistoryKeys<'_>, ids: &[String]) -> String {
    let table: &str = INVOCATIONS_TABLE.0;
    let to: String = text_literal(keys.to);
    format!(
        "INSERT INTO {database}.{table} SETTINGS insert_deduplicate = 0 SELECT * REPLACE ({to} AS \
         project_identity) FROM (SELECT * FROM {database}.{table} WHERE {} AND invocation_id IN \
         ({}) AND invocation_id NOT IN (SELECT moved.invocation_id FROM {database}.{table} AS \
         moved WHERE moved.project_identity = {to}));",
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

/// The table whose existence is the target mutation lock.
const TARGET_LOCK_TABLE: &str = "_sqltide_target_mutation_lock";

/// Who holds the target mutation lock and for how long: one `(comment, seconds)` row while it
/// is held, none otherwise. The comment carries the holder's owner id.
#[must_use]
pub fn history_lock_holder(database: &str) -> String {
    format!(
        "SELECT comment, toUInt64(greatest(0, dateDiff('second', metadata_modification_time, \
         now()))) FROM system.tables WHERE database = {} AND name = {}",
        text_literal(database),
        text_literal(TARGET_LOCK_TABLE)
    )
}

/// The number of unfinished mutations on the invocation table that have not failed: one
/// `count()` cell. A failed delete does not count, so the next move submits it again.
#[must_use]
pub fn pending_history_deletes(database: &str) -> String {
    format!(
        "SELECT count() FROM system.mutations WHERE database = {} AND table = {} AND NOT is_done \
         AND latest_fail_reason = ''",
        text_literal(database),
        text_literal(INVOCATIONS_TABLE.0)
    )
}

/// The ids of unfinished mutations on the invocation table that have failed: one
/// `mutation_id` per row.
#[must_use]
pub fn failed_history_deletes(database: &str) -> String {
    format!(
        "SELECT mutation_id FROM system.mutations WHERE database = {} AND table = {} AND NOT \
         is_done AND latest_fail_reason != ''",
        text_literal(database),
        text_literal(INVOCATIONS_TABLE.0)
    )
}

/// Stop the named mutations on the invocation table, waiting until they are stopped.
#[must_use]
pub fn kill_history_deletes(database: &str, mutation_ids: &[String]) -> String {
    format!(
        "KILL MUTATION WHERE database = {} AND table = {} AND mutation_id IN ({}) SYNC",
        text_literal(database),
        text_literal(INVOCATIONS_TABLE.0),
        id_list(mutation_ids)
    )
}

#[cfg(test)]
mod tests {
    use super::{
        HistoryKeys, failed_history_deletes, foreign_history_claims, history_candidate_count,
        history_candidates, history_copy, history_delete, history_left_count, history_lock_holder,
        history_row_count, id_chunks, kill_history_deletes, pending_history_deletes,
    };

    const DIRECTORY: HistoryKeys<'static> = HistoryKeys {
        identity: Some("checkout"),
        identity_before_name_keys: false,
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
            identity_before_name_keys: false,
            path_of_directory: None,
            to: "shop",
        };
        assert_eq!(keys.predicate(), "0");
    }

    #[test]
    fn quotes_identities_as_literals() {
        let keys = HistoryKeys {
            identity: Some("it's"),
            identity_before_name_keys: false,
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
    fn a_bare_directory_key_matches_only_rows_of_releases_before_name_keys() {
        let keys = HistoryKeys {
            identity_before_name_keys: true,
            ..DIRECTORY
        };
        assert_eq!(
            keys.predicate(),
            "(project_identity = 'checkout' AND NOT (match(tool_version, \
             '^[0-9]+[.][0-9]+[.][0-9]+') AND (toUInt32OrZero(splitByChar('.', \
             tool_version)[1]), toUInt32OrZero(splitByChar('.', tool_version)[2])) >= (0, 75)) \
             OR (startsWith(project_identity, '/') AND endsWith(project_identity, \
             '/checkout'))) AND project_identity != 'shop'"
        );
    }

    #[test]
    fn candidates_leave_out_invocations_another_project_claims() {
        let predicate: String = DIRECTORY.predicate();
        let rows: String = format!(
            "SELECT invocation_id, toUInt8(invocation_id IN (SELECT moved.invocation_id FROM \
             db._sqltide_invocations AS moved WHERE moved.project_identity = 'shop')) AS copied \
             FROM db._sqltide_invocations WHERE {predicate} AND invocation_id NOT IN \
             ({CLAIMED})"
        );
        assert_eq!(
            history_candidates("db", &DIRECTORY, Some(&["shop"]), false, 10),
            format!(
                "SELECT invocation_id FROM ({rows}) WHERE copied = 0 ORDER BY invocation_id LIMIT 10"
            )
        );
        assert_eq!(
            history_candidate_count("db", &DIRECTORY, Some(&["shop"]), Some(true)),
            format!("SELECT count() FROM ({rows}) WHERE copied = 1")
        );
        assert!(
            !history_candidate_count("db", &DIRECTORY, None, None).contains(
                "NOT IN (SELECT \
             manifest"
            )
        );
    }

    #[test]
    fn splits_ids_by_count_and_statement_size() {
        let ids: Vec<String> = (0..7).map(|index| format!("id-{index}")).collect();
        let sizes: Vec<usize> = id_chunks(&ids, 3).iter().map(|chunk| chunk.len()).collect();
        assert_eq!(sizes, [3, 3, 1]);
        let long: Vec<String> = (0..3).map(|_| "x".repeat(90_000)).collect();
        let sizes: Vec<usize> = id_chunks(&long, 5000)
            .iter()
            .map(|chunk| chunk.len())
            .collect();
        assert_eq!(sizes, [2, 1]);
        assert!(id_chunks(&[], 3).is_empty());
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
                "INSERT INTO db._sqltide_invocations SETTINGS insert_deduplicate = 0 SELECT * \
                 REPLACE ('shop' AS project_identity) FROM (SELECT * FROM db._sqltide_invocations \
                 WHERE {} AND invocation_id IN ('a', 'b') AND invocation_id NOT IN (SELECT \
                 moved.invocation_id FROM db._sqltide_invocations AS moved WHERE \
                 moved.project_identity = 'shop'));",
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
             '_sqltide_invocations' AND NOT is_done AND latest_fail_reason = ''"
        );
    }

    #[test]
    fn finds_and_kills_failed_invocation_mutations() {
        assert_eq!(
            failed_history_deletes("db"),
            "SELECT mutation_id FROM system.mutations WHERE database = 'db' AND table = \
             '_sqltide_invocations' AND NOT is_done AND latest_fail_reason != ''"
        );
        assert_eq!(
            kill_history_deletes("db", &["mutation_7.txt".to_owned()]),
            "KILL MUTATION WHERE database = 'db' AND table = '_sqltide_invocations' AND \
             mutation_id IN ('mutation_7.txt') SYNC"
        );
    }

    #[test]
    fn reads_the_lock_holder_and_its_age() {
        assert_eq!(
            history_lock_holder("db"),
            "SELECT comment, toUInt64(greatest(0, dateDiff('second', metadata_modification_time, \
             now()))) FROM system.tables WHERE database = 'db' AND name = \
             '_sqltide_target_mutation_lock'"
        );
    }
}
