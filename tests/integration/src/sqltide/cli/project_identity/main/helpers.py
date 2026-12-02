"""Seed run history the way earlier releases keyed it and read it back by project identity."""

from collections.abc import Callable
from pathlib import Path

import pytest
from clickhouse_connect.driver.client import Client

from sqltide.adapter.classes.adapter_connection import AdapterConnection
from sqltide.adapter.models import AdapterInvocationRecord, AdapterMetadataState
from sqltide.adapters.clickhouse.classes.clickhouse_connection import ClickHouseConnection
from tests.integration.src.sqltide.adapters.clickhouse.helpers import (
    execute_rendered_statements,
)
from tests.integration.src.sqltide.cli.rename_project.main.helpers import (
    connection_arguments,
    write_project,
)
from tests.integration.src.sqltide.conftest import ClickHouseConnectionSettings

PRE_NAME_KEY_VERSION: str = "0.74.0"


def write_named_project(
    *,
    root: Path,
    directory_name: str,
    name: str,
    database: str,
    settings: ClickHouseConnectionSettings,
) -> tuple[Path, tuple[str, ...]]:
    """A direct-mode project named `name` in `root/directory_name`, and its CLI arguments.

    Its connection waits for mutations, so a history move has finished when a command returns.
    """
    project_dir: Path = write_project(
        root / directory_name,
        name=name,
        source=f"{name}_orders",
        consumer_group=f"{name}_group",
        database=database,
    )
    config_path: Path = project_dir / "sqltide_project.toml"
    config_path.write_text(
        config_path.read_text(encoding="utf-8")
        + '\n[targets.test.connection.settings]\nmutations_sync = "2"\n',
        encoding="utf-8",
    )
    return project_dir, connection_arguments(
        settings=settings, project_dir=project_dir, database=database
    )


def seed_invocations(
    *,
    connection: AdapterConnection,
    client: Client,
    database: str,
    identities: tuple[str, ...],
    tool_version: str = PRE_NAME_KEY_VERSION,
) -> tuple[str, ...]:
    """One terminal invocation per identity, as an earlier release recorded it."""
    return seed_named_invocations(
        connection=connection,
        client=client,
        database=database,
        invocations=tuple(
            (f"legacy-{index}", identity) for index, identity in enumerate(identities)
        ),
        tool_version=tool_version,
    )


def seed_named_invocations(
    *,
    connection: AdapterConnection,
    client: Client,
    database: str,
    invocations: tuple[tuple[str, str], ...],
    tool_version: str = PRE_NAME_KEY_VERSION,
) -> tuple[str, ...]:
    """One terminal invocation per `(invocation_id, identity)`, recorded by `tool_version`."""
    execute_rendered_statements(
        client=client, statements=connection.render_migrate_metadata_state(database)
    )
    state: AdapterMetadataState = AdapterMetadataState(
        object_states=(),
        deployments=(),
        deployment_watermarks=(),
        publish_events=(),
        invocations=tuple(
            AdapterInvocationRecord(
                invocation_id=invocation_id,
                project_identity=identity,
                target_identity=database,
                command="audit",
                mode=None,
                outcome="succeeded",
                exit_code=0,
                materialized_outcome=None,
                deployment_id=None,
                workflow_id=None,
                selected_node_count=1,
                started_at=f"2026-08-02 12:00:0{index % 10}.000",
                completed_at=f"2026-08-02 12:00:0{index % 10}.000",
                duration_ms=0,
                error_message=None,
                summary_json="{}",
                tool_version=tool_version,
            )
            for index, (invocation_id, identity) in enumerate(invocations)
        ),
        node_results=(),
    )
    execute_rendered_statements(
        client=client,
        statements=connection.render_persist_metadata_state(database=database, state=state),
    )
    return tuple(invocation_id for invocation_id, _ in invocations)


def without_database_option(arguments: tuple[str, ...]) -> tuple[str, ...]:
    """The CLI arguments without the trailing `--database NAME`, so the target's `database`
    applies, as it does for a project run without the option."""
    return arguments[:-2]


def hold_target_lock(*, client: Client, database: str, owner: str) -> None:
    """Leave the target mutation lock held by `owner`, as a run killed while holding it would."""
    client.command(
        f"CREATE TABLE {database}._sqltide_target_mutation_lock (guard UInt8) ENGINE = TinyLog "
        f"COMMENT 'sqltide-target-lock-v2:{owner}'"
    )


def release_target_lock(*, client: Client, database: str) -> None:
    client.command(f"DROP TABLE {database}._sqltide_target_mutation_lock SYNC")


def seed_bulk_invocations(
    *, connection: AdapterConnection, client: Client, database: str, identity: str, count: int
) -> None:
    """`count` invocations `bulk-00000`... under `identity`, as an earlier release recorded them."""
    execute_rendered_statements(
        client=client, statements=connection.render_migrate_metadata_state(database)
    )
    client.command(
        f"INSERT INTO {database}._sqltide_invocations (invocation_id, project_identity, "
        "target_identity, command, outcome, exit_code, selected_node_count, started_at, "
        "completed_at, duration_ms, summary_json, tool_version) SELECT "
        "concat('bulk-', leftPad(toString(number), 5, '0')), {identity:String}, "
        "{database:String}, 'audit', 'succeeded', 0, 1, now64(3), now64(3), 0, char(123, 125), "
        "{version:String} FROM numbers({count:UInt64})",
        parameters={
            "identity": identity,
            "database": database,
            "version": PRE_NAME_KEY_VERSION,
            "count": count,
        },
    )


def identity_row_counts(client: Client, *, database: str) -> dict[str, tuple[int, int]]:
    """`project_identity -> (rows, distinct invocations)` over the bulk-seeded invocations."""
    return {
        str(row[0]): (int(str(row[1])), int(str(row[2])))
        for row in client.query(
            "SELECT project_identity, count(), uniqExact(invocation_id) "
            f"FROM {database}._sqltide_invocations WHERE startsWith(invocation_id, 'bulk-') "
            "GROUP BY project_identity"
        ).result_rows
    }


def seed_manifest(
    *,
    client: Client,
    database: str,
    identity: str,
    invocation_id: str,
    manifest_id: str,
    pipelines: tuple[str, ...] = (),
) -> None:
    """A manifest a project published from `invocation_id` on target `test`."""
    client.command(
        f"INSERT INTO {database}._sqltide_manifests "
        "(manifest_id, invocation_id, project_identity, target_name, target_database, "
        "manifest_version, pipelines, published_at) VALUES ({id:String}, {invocation:String}, "
        "{identity:String}, 'test', {database:String}, 1, {pipelines:Array(String)}, now64(6))",
        parameters={
            "id": manifest_id,
            "invocation": invocation_id,
            "identity": identity,
            "database": database,
            "pipelines": list(pipelines),
        },
    )


def write_during_history_copy(
    *,
    patch: pytest.MonkeyPatch,
    connection: AdapterConnection,
    client: Client,
    database: str,
    invocation: tuple[str, str],
) -> None:
    """Record `invocation` right after each history copy the connection runs, as a concurrent
    writer that does not take the target lock would between a history copy and its delete."""
    execute: Callable[[ClickHouseConnection, str], object] = (
        ClickHouseConnection.execute_workflow_sql
    )
    hooks: dict[str, Callable[[], object]] = {
        f"INSERT INTO {database}._sqltide_invocations SETTINGS": lambda: seed_named_invocations(
            connection=connection, client=client, database=database, invocations=(invocation,)
        )
    }

    def execute_then_write(self: ClickHouseConnection, statement: str) -> object:
        result: object = execute(self, statement)
        _ = hooks.get(" ".join(statement.split(" ", 4)[:4]), tuple)()
        return result

    patch.setattr(ClickHouseConnection, "execute_workflow_sql", execute_then_write)


def drop_history_copies(*, patch: pytest.MonkeyPatch, database: str) -> None:
    """Make the connection run every statement except history copies, which then write no rows,
    as a copy whose filter matches nothing would."""
    execute: Callable[[ClickHouseConnection, str], object] = (
        ClickHouseConnection.execute_workflow_sql
    )
    skipped: dict[str, Callable[[ClickHouseConnection, str], object]] = {
        f"INSERT INTO {database}._sqltide_invocations SETTINGS": lambda _self, _statement: None
    }

    def execute_except_copies(self: ClickHouseConnection, statement: str) -> object:
        return skipped.get(" ".join(statement.split(" ", 4)[:4]), execute)(self, statement)

    patch.setattr(ClickHouseConnection, "execute_workflow_sql", execute_except_copies)


def invocation_identities(
    client: Client, *, database: str, invocation_ids: tuple[str, ...] = ()
) -> dict[str, str]:
    """`invocation_id -> project_identities` for the named invocations, or every one when none
    are named, comma-joined when one invocation is recorded under several identities."""
    return {
        str(row[0]): str(row[1])
        for row in client.query(
            "SELECT invocation_id, arrayStringConcat(arraySort(groupArray(project_identity)), ',') "
            f"FROM {database}._sqltide_invocations WHERE empty({{ids:Array(String)}}) "
            "OR has({ids:Array(String)}, invocation_id) GROUP BY invocation_id "
            "ORDER BY invocation_id",
            parameters={"ids": list(invocation_ids)},
        ).result_rows
    }


def invocation_mutation_count(client: Client, *, database: str) -> int:
    """How many mutations ClickHouse has recorded on the invocation table."""
    return int(
        str(
            client.query(
                "SELECT count() FROM system.mutations WHERE database = {database:String} "
                "AND table = '_sqltide_invocations'",
                parameters={"database": database},
            ).result_rows[0][0]
        )
    )
