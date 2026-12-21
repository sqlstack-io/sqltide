import os
import re
import subprocess
import sys
from pathlib import Path

import pytest
from clickhouse_connect.driver.client import Client

from tests.integration.src.sqltide.cli._test_types import BuildScopeTestCase
from tests.integration.src.sqltide.cli.helpers import (
    METADATA_TABLES,
    assert_ddl_scope,
    insert_landing_rows,
    scope_catalog,
    write_direct_selected_graph_project,
)
from tests.integration.src.sqltide.conftest import ClickHouseConnectionSettings


@pytest.mark.integration
@pytest.mark.parametrize(
    "test_case",
    [
        BuildScopeTestCase(
            description="mixed project with populated direct tables",
            deployment_id="20260811T120000Z_plan",
            expected_shadow="tbl__staged_orders__20260811T120000Z_plan",
        )
    ],
    ids=lambda case: case.description,
)
def test_given_mixed_project_when_building_then_only_declared_objects_change(
    test_case: BuildScopeTestCase,
    tmp_path: Path,
    clickhouse_connection_settings: ClickHouseConnectionSettings,
    clickhouse_client: Client,
    clickhouse_database: str,
) -> None:
    client, database = clickhouse_client, clickhouse_database
    settings: ClickHouseConnectionSettings = clickhouse_connection_settings
    write_direct_selected_graph_project(project_root=tmp_path)
    virtual: Path = tmp_path / "pipelines/pl__staged"
    virtual.mkdir()
    (virtual / "pipeline.toml").write_text('mode = "virtual"\n', encoding="utf-8")
    (virtual / "staged_orders.sql").write_bytes(
        (tmp_path / "pipelines/pl__orders/alpha.sql").read_bytes()
    )
    deployment: str = test_case.deployment_id
    home: Path = tmp_path / "home"
    home.mkdir()
    env: dict[str, str] = {
        **os.environ,
        **{
            key: str(home)
            for key in (
                "HOME",
                "USERPROFILE",
                "XDG_CONFIG_HOME",
                "XDG_CACHE_HOME",
                "XDG_DATA_HOME",
                "XDG_STATE_HOME",
            )
        },
    }

    def build(
        *flags: str, allowed: set[str], expected_error: str = "", mixed: bool = False
    ) -> None:
        before: dict[str, tuple[str, str, int | None]] = scope_catalog(client, database)
        since: int = int(client.query("SELECT toUnixTimestamp64Micro(now64(6))").result_rows[0][0])
        result: subprocess.CompletedProcess[str] = subprocess.run(
            [
                str(Path(sys.executable).with_name("sqt")),
                "build",
                "--target",
                "test",
                "--host",
                settings.host,
                "--port",
                str(settings.port),
                "--username",
                settings.username,
                "--password",
                settings.password,
                "--database",
                database,
                *flags,
                "--auto-approve",
                "--events",
            ],
            cwd=tmp_path,
            env=env,
            text=True,
            capture_output=True,
            timeout=120,
            check=False,
        )
        after: dict[str, tuple[str, str, int | None]] = scope_catalog(client, database)
        assert result.returncode == int(bool(expected_error)), result.stderr
        assert expected_error in result.stderr
        names: set[str] = before.keys() | after.keys()
        shadows: set[str] = set(
            filter(
                lambda name: bool(re.fullmatch(r"(?:tbl|mv)__staged_orders__[A-Za-z0-9_]+", name)),
                after.keys() - before.keys(),
            )
        )
        allowed = allowed | {True: shadows, False: set()}[mixed]
        changed: set[str] = set(filter(lambda name: before.get(name) != after.get(name), names))
        assert changed <= allowed
        assert_ddl_scope(client, database, since, allowed)

    metadata: set[str] = set(METADATA_TABLES)
    direct: set[str] = metadata | {"kafka__orders", "mv__orders", "raw__orders"}
    for model in ("alpha", "beta", "gamma", "delta"):
        direct.update({f"tbl__{model}", f"mv__{model}", f"view__{model}"})
    build("--select", "pipeline:pl__orders", allowed=direct)
    insert_landing_rows(clickhouse_client=client, database=database, rows=(("sentinel", 0, 1),))
    assert (
        client.command(f"SELECT count() FROM {database}.tbl__alpha WHERE order_id = 'sentinel'")
        == 1
    )
    build("--deployment-id", deployment, allowed=set(), expected_error="--all")
    build("--all", allowed=set(), expected_error="--mixed")
    build(
        "--all",
        "--mixed",
        "--deployment-id",
        deployment,
        allowed=set(),
        expected_error="--deployment-id",
    )
    staged: set[str] = {f"tbl__staged_orders__{deployment}", f"mv__staged_orders__{deployment}"}
    build("--select", "staged_orders", "--deployment-id", deployment, allowed=metadata | staged)
    assert test_case.expected_shadow in scope_catalog(client, database)
    build("--all", "--mixed", allowed=direct, mixed=True)
