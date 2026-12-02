"""Seed run history the way earlier releases keyed it and read it back by project identity."""

from pathlib import Path

from clickhouse_connect.driver.client import Client

from sqltide.adapter.classes.adapter_connection import AdapterConnection
from sqltide.adapter.models import AdapterMetadataState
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
    """A direct-mode project named `name` in `root/directory_name`, and its CLI arguments."""
    project_dir: Path = write_project(
        root / directory_name,
        name=name,
        source=f"{name}_orders",
        consumer_group=f"{name}_group",
        database=database,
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
    execute_rendered_statements(
        client=client, statements=connection.render_migrate_metadata_state(database)
    )
    invocation_ids: tuple[str, ...] = tuple(f"legacy-{index}" for index in range(len(identities)))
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
            for index, (invocation_id, identity) in enumerate(
                zip(invocation_ids, identities, strict=True)
            )
        ),
        node_results=(),
    )
    execute_rendered_statements(
        client=client,
        statements=connection.render_persist_metadata_state(database=database, state=state),
    )
    return invocation_ids


def seed_manifest(
    *, client: Client, database: str, identity: str, invocation_id: str, manifest_id: str
) -> None:
    """A manifest another project published from `invocation_id`."""
    client.command(
        f"INSERT INTO {database}._sqltide_manifests "
        "(manifest_id, invocation_id, project_identity, target_name, target_database, "
        "manifest_version, published_at) VALUES ({id:String}, {invocation:String}, "
        "{identity:String}, 'test', {database:String}, 1, now64(6))",
        parameters={
            "id": manifest_id,
            "invocation": invocation_id,
            "identity": identity,
            "database": database,
        },
    )


def invocation_identities(client: Client, *, database: str) -> dict[str, str]:
    """`invocation_id -> project_identity` for every recorded invocation."""
    return {
        str(row[0]): str(row[1])
        for row in client.query(
            f"SELECT invocation_id, project_identity FROM {database}._sqltide_invocations "
            "ORDER BY invocation_id"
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
