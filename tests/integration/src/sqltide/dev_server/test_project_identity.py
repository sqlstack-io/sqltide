from pathlib import Path
from typing import cast

import pytest
from clickhouse_connect.driver.client import Client

import sqltide._native as _native
from sqltide._native import (
    AuditScheduler,
    BuildProcessManager,
    DevServerState,
    SilentDevServerReporter,
    build_checks_status_payload,
    read_runs,
)
from sqltide.adapter.classes.adapter_connection import AdapterConnection
from sqltide.compiler.discovery.models import LoadedProject
from sqltide.compiler.pipeline.models import CompileAnalysis
from sqltide.dev_server.models import DevExecutionContext
from tests.integration.src.sqltide.adapters.clickhouse.helpers import (
    execute_rendered_statements,
)
from tests.integration.src.sqltide.cli.helpers import (
    KEYED_ORDER_ITEMS_COLUMNS,
    KEYED_ORDER_ITEMS_ORDER_BY,
    build_managed_clickhouse_client,
    build_order_items_ddl,
)
from tests.integration.src.sqltide.conftest import ClickHouseConnectionSettings
from tests.integration.src.sqltide.dev_server._test_types import RenamedProjectDirectoryTestCase
from tests.integration.src.sqltide.dev_server.helpers import (
    analyze_project_at,
    write_scheduled_audit_project,
)


@pytest.mark.integration
@pytest.mark.parametrize(
    "test_case",
    [
        RenamedProjectDirectoryTestCase(
            description="runs and audit status survive renaming the project directory",
            directory_name="checkout_v1",
            renamed_directory_name="checkout_v2",
            expected_project_identity="scheduled_audit_integration",
            expected_audit_status="warning",
        )
    ],
    ids=lambda case: case.description,
)
def test_given_recorded_audit_when_project_directory_is_renamed_then_history_stays_visible(
    test_case: RenamedProjectDirectoryTestCase,
    clickhouse_connection_settings: ClickHouseConnectionSettings,
    clickhouse_client: Client,
    clickhouse_database: str,
    tmp_path: Path,
) -> None:
    project_dir: Path = tmp_path / test_case.directory_name
    analysis: CompileAnalysis = analyze_project_at(
        project_dir,
        write_scheduled_audit_project(project_dir=project_dir, database=clickhouse_database),
    )
    clickhouse_client.command(
        build_order_items_ddl(
            database=clickhouse_database,
            columns=KEYED_ORDER_ITEMS_COLUMNS,
            order_by=KEYED_ORDER_ITEMS_ORDER_BY,
        )
    )
    clickhouse_client.insert(
        table=f"{clickhouse_database}.tbl__order_items",
        data=[["ord_001", -5.0]],
        column_names=["order_id", "line_total"],
    )
    connection: AdapterConnection = build_managed_clickhouse_client(
        clickhouse_connection_settings, database=clickhouse_database
    )
    execute_rendered_statements(
        client=clickhouse_client,
        statements=connection.render_migrate_metadata_state(clickhouse_database),
    )
    builds: BuildProcessManager = BuildProcessManager(
        reporter=SilentDevServerReporter(),
        execution_context=DevExecutionContext(database=clickhouse_database),
    )
    scheduler: AuditScheduler = AuditScheduler(
        state=DevServerState(run_compile=lambda: analysis),
        connection=connection,
        observation_connection=connection,
        database=clickhouse_database,
        project_dir=project_dir,
        builds=builds,
    )
    try:
        assert scheduler.tick() == 1
    finally:
        scheduler.close()
        builds.close()
    renamed_dir: Path = project_dir.rename(tmp_path / test_case.renamed_directory_name)
    renamed_analysis: CompileAnalysis = analyze_project_at(
        renamed_dir,
        cast(LoadedProject, _native.load_project_input_for_path(path=renamed_dir)),
    )

    statuses: list[dict[str, object]] = build_checks_status_payload(
        analysis=renamed_analysis,
        connection=connection,
        database=clickhouse_database,
        project_dir=renamed_dir,
    )
    runs: list[dict[str, object]] = read_runs(connection=connection, database=clickhouse_database)
    connection.close()

    assert [(status["kind"], status["status"]) for status in statuses] == [
        ("audit", test_case.expected_audit_status)
    ]
    assert [run["projectIdentity"] for run in runs] == [test_case.expected_project_identity]
