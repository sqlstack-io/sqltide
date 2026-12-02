"""Seed run history the way earlier releases keyed it and read it back by project identity."""

from collections.abc import Callable
from pathlib import Path

import pytest
from clickhouse_connect.driver.client import Client

from sqltide.adapter.classes.adapter_connection import AdapterConnection
from sqltide.adapter.models import AdapterMetadataState
from sqltide.adapters.clickhouse.classes.clickhouse_connection import ClickHouseConnection
from tests.integration.src.sqltide.adapters.clickhouse.helpers import (
    build_invocation_record,
    execute_rendered_statements,
)
from tests.integration.src.sqltide.cli.rename_project.main.helpers import (
    connection_arguments,
    write_project,
)
from tests.integration.src.sqltide.conftest import ClickHouseConnectionSettings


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
) -> tuple[str, ...]:
    """One terminal invocation per identity, as an earlier release recorded it."""
    return seed_named_invocations(
        connection=connection,
        client=client,
        database=database,
        invocations=tuple(
            (f"legacy-{index}", identity) for index, identity in enumerate(identities)
        ),
    )


def seed_named_invocations(
    *,
    connection: AdapterConnection,
    client: Client,
    database: str,
    invocations: tuple[tuple[str, str], ...],
) -> tuple[str, ...]:
    """One terminal invocation per `(invocation_id, identity)`."""
    execute_rendered_statements(
        client=client, statements=connection.render_migrate_metadata_state(database)
    )
    state: AdapterMetadataState = AdapterMetadataState(
        object_states=(),
        deployments=(),
        deployment_watermarks=(),
        publish_events=(),
        invocations=tuple(
            build_invocation_record(
                invocation_id=invocation_id,
                project_identity=identity,
                target_identity=database,
                completed_at=f"2026-08-02 12:00:0{index}.000",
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
    """Record `invocation` right after each `INSERT` the connection runs, as a concurrent
    writer that does not take the target lock would between a history copy and its delete."""
    execute: Callable[[ClickHouseConnection, str], object] = (
        ClickHouseConnection.execute_workflow_sql
    )
    hooks: dict[str, Callable[[], object]] = {
        "INSERT": lambda: seed_named_invocations(
            connection=connection, client=client, database=database, invocations=(invocation,)
        )
    }

    def execute_then_write(self: ClickHouseConnection, statement: str) -> object:
        result: object = execute(self, statement)
        _ = hooks.get(statement.split(" ", 1)[0], tuple)()
        return result

    patch.setattr(ClickHouseConnection, "execute_workflow_sql", execute_then_write)


def invocation_identities(client: Client, *, database: str) -> dict[str, str]:
    """`invocation_id -> project_identities` for every recorded invocation, comma-joined when
    one invocation is recorded under several identities."""
    return {
        str(row[0]): str(row[1])
        for row in client.query(
            "SELECT invocation_id, arrayStringConcat(arraySort(groupArray(project_identity)), ',') "
            f"FROM {database}._sqltide_invocations GROUP BY invocation_id ORDER BY invocation_id"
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
