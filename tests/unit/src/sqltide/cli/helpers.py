import json
import socket
from collections.abc import Callable
from dataclasses import replace
from pathlib import Path
from textwrap import dedent
from typing import Any

from clickhouse_connect.driver.exceptions import OperationalError
from urllib3.exceptions import ProxyError

from sqltide._native import (
    render_clickhouse_replay_coverage_query,
    render_clickhouse_replay_from_capture,
    render_clickhouse_replay_from_deployment,
    run_audit,
    run_build,
    run_compile,
    run_deployment_audit,
    run_deployment_diff,
    run_deployment_list,
    run_deployment_promotion,
    run_deployment_rollback,
    run_deployment_show,
    run_destruction,
    run_dev,
    run_discover,
    run_doctor,
    run_janitor,
    run_plan,
    run_reconcile,
    run_repair_active_view,
    run_test,
)
from sqltide.adapter.classes.adapter_connection import AdapterConnection
from sqltide.adapter.models import (
    AdapterBindingReplacementRequest,
    AdapterCapabilities,
    AdapterCapturedReplayRequest,
    AdapterConnectionConfig,
    AdapterDeploymentInventory,
    AdapterDeploymentReplayRequest,
    AdapterDirectFingerprintSnapshot,
    AdapterIdentity,
    AdapterInvocationRecord,
    AdapterManagedSource,
    AdapterMaterializedView,
    AdapterMetadataState,
    AdapterMutationResult,
    AdapterNodeResultRecord,
    AdapterQueryResult,
    AdapterReadinessRequest,
    AdapterReadinessRootObservation,
    AdapterRelationCleanupRequest,
    AdapterReplayCoverageRequest,
    AdapterRunStatementRecord,
    AdapterStableView,
    AdapterTable,
    AdapterTargetMutationLock,
    AdapterView,
    CatalogIdentity,
    CatalogRelation,
    CatalogSnapshot,
    InspectedManagedTableState,
)
from sqltide.adapter.types import AdapterReplayBoundaryMode
from sqltide.adapters.clickhouse.classes.clickhouse_adapter import ClickHouseAdapter
from sqltide.cli.entry.models import CliEntrypointHandlers
from sqltide.compiler.compile.models import DesiredState, ObjectKey
from sqltide.compiler.planner.constants import (
    REBUILD_EXECUTION_MODE_SEEDED_BOUNDED,
    REBUILD_STRATEGY_SHADOW,
)
from sqltide.compiler.planner.models import DeploymentPlan, RebuildSubtree
from tests.integration.src.sqltide.executor.backfill.helpers import (
    build_scalar_replay_compiled_pipeline,
)
from tests.unit.src.sqltide.compiler.planner.helpers import realize_compiled_pipelines

_RUN_STATEMENTS_TABLE_MARKER: str = "_sqltide_run_statements"
_RUN_STATEMENTS_INSERT_MARKER: str = "INSERT_RUN_STATEMENTS "
_EMPTY_MANAGED_TABLE_STATE: InspectedManagedTableState = InspectedManagedTableState(
    active_bindings=(),
    physical_candidates=(),
)
_ABSENT_DIRECT_FINGERPRINTS: AdapterDirectFingerprintSnapshot = AdapterDirectFingerprintSnapshot(
    status="absent", baselines=()
)
_EMPTY_DEPLOYMENT_INVENTORY: AdapterDeploymentInventory = AdapterDeploymentInventory(
    deployments=(),
    publish_events=(),
)


def normalize_json_output(output: str) -> str:
    parsed: object = json.loads(output)
    return json.dumps(parsed, sort_keys=True)


def write_cli_compilation_project(*, project_root: Path, model_sql: str) -> None:
    pipeline_root: Path = project_root / "pipelines" / "pl__orders"
    source_root: Path = project_root / "sources"
    pipeline_root.mkdir(parents=True, exist_ok=True)
    source_root.mkdir(parents=True, exist_ok=True)
    (project_root / "sqltide_project.toml").write_text(
        dedent(
            """
            name = "demo"
            default_target = "test"

            [defaults]
            pipeline_mode = \"virtual\"

            [connection]
            host = "localhost"
            port = 8123
            username = "sqltide"
            password = "sqltide"

            [targets.test]
            database = "analytics"
            """
        ).strip()
        + "\n",
        encoding="utf-8",
    )
    (source_root / "orders.yml").write_text(
        dedent(
            """
            sources:
              - name: orders
                kind: kafka
                broker_list: kafka:9092
                topic: source.orders
                replay_boundary: {mode: offsets}
            """
        ).strip()
        + "\n",
        encoding="utf-8",
    )
    (pipeline_root / "orders_enriched.sql").write_text(
        dedent(model_sql).strip() + "\n",
        encoding="utf-8",
    )


def write_cli_target_project(*, project_root: Path, local_contents: str) -> None:
    write_cli_compilation_project(
        project_root=project_root,
        model_sql="""
        MODEL (order_by ["order_id"]);
        SELECT order_id::UInt64 AS order_id FROM __source("orders")
        """,
    )
    (project_root / "sqltide_project.toml").write_text(
        dedent(
            """
            name = "target_project"
            default_target = "dev"

            [targets.dev]
            database = "${database_name}"
            [targets.dev.vars]
            database_name = "dev_database"

            [targets.private]
            database = "${database_name}"
            [targets.private.vars]
            database_name = "private_database"
            """
        ).strip()
        + "\n",
        encoding="utf-8",
    )
    (project_root / "sqltide_local.toml").write_text(
        dedent(local_contents).strip() + "\n",
        encoding="utf-8",
    )


class FakeCliClickHouseClient:
    def rename_streambuild_metadata(self, database: str) -> None:
        return None

    def move_directory_run_history(self, *, database: str, project_dir: Path) -> None:
        return None

    def close(self) -> None:
        return None


class RecordingAdapterConnection(AdapterConnection):
    def __init__(
        self,
        *,
        virtual_environments: bool = True,
        managed_source_kinds: frozenset[str] = frozenset({"kafka"}),
        replay_boundary_modes: frozenset[AdapterReplayBoundaryMode] = frozenset(
            AdapterReplayBoundaryMode
        ),
        history_prefix_seed: bool = True,
        stable_logical_bindings: bool = True,
        per_relation_atomic_replace: bool = True,
        graph_atomic_publish: bool = False,
        set_difference_comparison: bool = True,
        direct_rebuild: bool = True,
        relations: tuple[CatalogRelation, ...] = (),
        managed_table_state: InspectedManagedTableState = _EMPTY_MANAGED_TABLE_STATE,
        readiness_observations: tuple[AdapterReadinessRootObservation, ...] = (),
        deployment_inventory: AdapterDeploymentInventory = _EMPTY_DEPLOYMENT_INVENTORY,
        observation_statements: tuple[str, ...] = (),
        required_artifact_path: Path | None = None,
        direct_fingerprints: AdapterDirectFingerprintSnapshot = _ABSENT_DIRECT_FINGERPRINTS,
    ) -> None:
        self.statements: list[str] = []
        self.catalog_databases: list[str] = []
        self.closed: bool = False
        self.binding_requests: list[AdapterBindingReplacementRequest] = []
        self.readiness_requests: list[AdapterReadinessRequest] = []
        self.cleanup_requests: list[AdapterRelationCleanupRequest] = []
        self._capabilities: AdapterCapabilities = AdapterCapabilities(
            virtual_environments=virtual_environments,
            managed_source_kinds=managed_source_kinds,
            replay_boundary_modes=replay_boundary_modes,
            history_prefix_seed=history_prefix_seed,
            stable_logical_bindings=stable_logical_bindings,
            per_relation_atomic_replace=per_relation_atomic_replace,
            graph_atomic_publish=graph_atomic_publish,
            set_difference_comparison=set_difference_comparison,
            direct_rebuild=direct_rebuild,
        )
        self._relations: tuple[CatalogRelation, ...] = relations
        self._managed_table_state: InspectedManagedTableState = managed_table_state
        self._readiness_observations: tuple[AdapterReadinessRootObservation, ...] = (
            readiness_observations
        )
        self._deployment_inventory: AdapterDeploymentInventory = deployment_inventory
        self._observation_statements: tuple[str, ...] = observation_statements
        self._required_artifact_path: Path | None = required_artifact_path
        self._direct_fingerprints: AdapterDirectFingerprintSnapshot = direct_fingerprints
        self.artifact_seen_before_execution: bool = False
        self.workflow_mutation_statements: list[str] = []
        self.invocation_observations: list[AdapterInvocationRecord] = []
        self.node_result_observations: list[AdapterNodeResultRecord] = []
        self.run_statements: tuple[AdapterRunStatementRecord, ...] = ()
        self.target_mutation_lock_events: list[tuple[str, str, str]] = []
        self.operation_events: list[str] = []

    @property
    def adapter_identity(self) -> AdapterIdentity:
        return AdapterIdentity(name="clickhouse")

    @property
    def capabilities(self) -> AdapterCapabilities:
        return self._capabilities

    def load_catalog(self, database: str) -> CatalogSnapshot:
        self.catalog_databases.append(database)
        return CatalogSnapshot(
            identity=CatalogIdentity(adapter=self.adapter_identity, database=database),
            warehouse_timezone="UTC",
            relations=self._relations,
        )

    def metadata_columns(self, *, database: str, table: str) -> frozenset[str]:
        del database, table
        return frozenset()

    def inspect_managed_table_state(self, database: str) -> InspectedManagedTableState:
        del database
        return self._managed_table_state

    def query(self, statement: str) -> AdapterQueryResult:
        self.statements.append(statement)
        return {
            True: AdapterQueryResult(rows=self._recorded_run_statement_rows()),
            False: AdapterQueryResult(rows=()),
        }[_RUN_STATEMENTS_TABLE_MARKER in statement]

    def _recorded_run_statement_rows(self) -> tuple[tuple[object, ...], ...]:
        return tuple(
            (record.statement_sequence, record.sql_sha256, record.workflow_sha256)
            for record in self.run_statements
        )

    def execute_workflow_sql(self, statement: str) -> AdapterMutationResult:
        self.operation_events.append("mutation")
        self.artifact_seen_before_execution = bool(
            self._required_artifact_path is not None and self._required_artifact_path.exists()
        )
        self.statements.append(statement)
        self.workflow_mutation_statements.extend(
            {
                True: (),
                False: (statement,),
            }[statement.startswith(_RUN_STATEMENTS_INSERT_MARKER)]
        )
        return AdapterMutationResult()

    def render_run_statements(
        self,
        *,
        database: str,
        statements: tuple[AdapterRunStatementRecord, ...],
        include_migration: bool = False,
    ) -> tuple[str, ...]:
        del include_migration
        self.run_statements = statements
        return (f"{_RUN_STATEMENTS_INSERT_MARKER}{database} {len(statements)};",)

    def render_terminal_observations(
        self,
        *,
        database: str,
        invocation: AdapterInvocationRecord,
        node_results: tuple[AdapterNodeResultRecord, ...],
    ) -> tuple[str, ...]:
        del database
        self.invocation_observations.append(invocation)
        self.node_result_observations.extend(node_results)
        return self._observation_statements

    def capture_warehouse_timestamp(self) -> str:
        return "2026-07-31 12:00:00.000"

    def render_ensure_database(self, database: str) -> str:
        return f"CREATE DATABASE IF NOT EXISTS {database};"

    def render_resource(
        self,
        *,
        resource: AdapterManagedSource
        | AdapterTable
        | AdapterMaterializedView
        | AdapterView
        | AdapterStableView,
        database: str,
        if_not_exists: bool = False,
    ) -> str:
        return ClickHouseAdapter().render_resource(
            resource=resource,
            database=database,
            if_not_exists=if_not_exists,
        )

    def render_migrate_metadata_state(self, database: str) -> tuple[str, ...]:
        del database
        return ()

    def render_persist_metadata_state(
        self, *, database: str, state: AdapterMetadataState
    ) -> tuple[str, ...]:
        del database, state
        return ()

    def load_deployment_inventory(self, database: str) -> AdapterDeploymentInventory:
        del database
        return self._deployment_inventory

    def load_direct_fingerprints(
        self, *, database: str, logical_model_identities: tuple[str, ...]
    ) -> AdapterDirectFingerprintSnapshot:
        del database, logical_model_identities
        return self._direct_fingerprints

    def render_replay_coverage_query(self, request: AdapterReplayCoverageRequest) -> str:
        return render_clickhouse_replay_coverage_query(request)

    def render_replay_from_capture(self, request: AdapterCapturedReplayRequest) -> str:
        return render_clickhouse_replay_from_capture(request)

    def render_replay_from_deployment(
        self, request: AdapterDeploymentReplayRequest
    ) -> tuple[str, ...]:
        return render_clickhouse_replay_from_deployment(request)

    def compare_readiness(
        self, request: AdapterReadinessRequest
    ) -> tuple[AdapterReadinessRootObservation, ...]:
        self.readiness_requests.append(request)
        return self._readiness_observations

    def render_replace_stable_bindings(
        self, request: AdapterBindingReplacementRequest
    ) -> tuple[str, ...]:
        del request
        return ()

    def render_cleanup_relations(self, request: AdapterRelationCleanupRequest) -> tuple[str, ...]:
        del request
        return ()

    def acquire_target_mutation_lock(
        self, *, database: str, owner_id: str
    ) -> AdapterTargetMutationLock:
        self.target_mutation_lock_events.append(("acquire", database, owner_id))
        self.operation_events.append(f"acquire:{database}")
        return AdapterTargetMutationLock(database=database, owner_id=owner_id)

    def release_target_mutation_lock(self, lock: AdapterTargetMutationLock) -> None:
        self.target_mutation_lock_events.append(("release", lock.database, lock.owner_id))
        self.operation_events.append(f"release:{lock.database}")

    def close(self) -> None:
        self.closed = True


class AdapterConnectionProvider:
    def __init__(self, connection: RecordingAdapterConnection) -> None:
        self.connection: RecordingAdapterConnection = connection
        self.config: AdapterConnectionConfig | None = None

    def __call__(self, config: AdapterConnectionConfig) -> RecordingAdapterConnection:
        self.config = config
        return self.connection


def handlers_with_overrides(**overrides: object) -> CliEntrypointHandlers:
    return replace(
        CliEntrypointHandlers(
            run_discover=run_discover,
            run_compile=run_compile,
            run_test=run_test,
            run_audit=run_audit,
            run_plan=run_plan,
            run_build=run_build,
            run_destruction=run_destruction,
            run_deployment_diff=run_deployment_diff,
            run_deployment_list=run_deployment_list,
            run_deployment_show=run_deployment_show,
            run_deployment_audit=run_deployment_audit,
            run_deployment_promote=run_deployment_promotion,
            run_deployment_rollback=run_deployment_rollback,
            run_reconcile=run_reconcile,
            run_janitor=run_janitor,
            run_doctor=run_doctor,
            run_repair_active_view=run_repair_active_view,
            run_dev=run_dev,
        ),
        **overrides,
    )


CLI_COMMAND_HANDLER_NAMES: dict[str, str] = {
    "deployment audit": "run_deployment_audit",
    "deployment diff": "run_deployment_diff",
    "deployment promote": "run_deployment_promote",
    "deployment rollback": "run_deployment_rollback",
    "doctor": "run_doctor",
}

CLI_COMMAND_ARGV: dict[str, tuple[str, ...]] = {
    "deployment audit": ("sqt", "deployment", "audit", "deployment-id"),
    "deployment diff": ("sqt", "deployment", "diff", "deployment-id"),
    "deployment promote": ("sqt", "deployment", "promote", "deployment-id"),
    "deployment rollback": (
        "sqt",
        "deployment",
        "rollback",
        "deployment-id",
        "--auto-approve",
    ),
    "doctor": ("sqt", "doctor"),
}


def passthrough_output(output: str) -> str:
    """Return CLI output unchanged, for commands that print text rather than JSON."""

    return output


OUTPUT_NORMALIZERS: dict[bool, Callable[[str], str]] = {
    True: normalize_json_output,
    False: passthrough_output,
}


def refused_driver_error() -> OperationalError:
    """The driver error for a refused connection, chained as the HTTP client raises it."""
    error: OperationalError = OperationalError(
        "Error HTTPConnectionPool(host='localhost', port=8123): Max retries exceeded "
        "executing HTTP request attempt 1 (http://localhost:8123)"
    )
    error.__cause__ = ConnectionRefusedError(111, "Connection refused")
    return error


def proxy_refused_driver_error() -> OperationalError:
    """The driver error for a configured proxy that refused the connection, chained as urllib3
    wraps it in a `ProxyError`."""
    proxy_error: ProxyError = ProxyError(
        "Unable to connect to proxy", ConnectionRefusedError(111, "Connection refused")
    )
    proxy_error.__cause__ = ConnectionRefusedError(111, "Connection refused")
    error: OperationalError = OperationalError(
        "Error HTTPConnectionPool(host='proxy.example.com', port=3128): Max retries exceeded "
        "executing HTTP request attempt 1 (http://warehouse.example.com:8123)"
    )
    error.__cause__ = proxy_error
    return error


def closed_local_port() -> int:
    """A loopback TCP port nothing listens on: bound once by the OS, then released."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.bind(("127.0.0.1", 0))
        port: int = probe.getsockname()[1]
    return port


def default_clickhouse_port() -> int:
    """ClickHouse's default HTTP port, for hosts that never resolve."""
    return 8123


def two_target_plan() -> DeploymentPlan:
    """One replay from raw__orders that rebuilds two live tables."""

    return DeploymentPlan(
        deployment_id=None,
        object_changes=(),
        rebuild_subtrees=(
            RebuildSubtree(
                root_key=ObjectKey(None, "table", "raw__orders"),
                affected_keys=(
                    ObjectKey(None, "table", "tbl__orders_enriched"),
                    ObjectKey(None, "table", "tbl__orders_rollup"),
                ),
                upstream_boundary_key=ObjectKey(None, "table", "raw__orders"),
                strategy=REBUILD_STRATEGY_SHADOW,
                execution_mode=REBUILD_EXECUTION_MODE_SEEDED_BOUNDED,
            ),
        ),
        steps=(),
        prepared_shadow_objects=(),
        warnings=(),
    )


def two_target_desired_state() -> DesiredState:
    """The desired state [`two_target_plan`] is rendered against."""

    return realize_compiled_pipelines(
        (build_scalar_replay_compiled_pipeline("timestamp"),)
    ).desired_state


_PLAN_PAGE_COMMAND_TABLE: Path = (
    Path(__file__).resolve().parents[5] / "ui/tests/lib/plan-command/main/plan-command-cases.json"
)


def plan_page_taken_commands() -> list[tuple[tuple[str, ...], dict[str, object]]]:
    """The Plan page's command table: each command `sqt`'s parser takes, with its recorded reading.

    The table is the web UI's test data, so the page and the terminal are checked on the same
    commands.
    """

    table: dict[str, list[dict[str, Any]]] = json.loads(_PLAN_PAGE_COMMAND_TABLE.read_text())
    rows: list[dict[str, Any]] = table["takenByBoth"] + table["refusedByPageOnly"]
    return [(tuple(row["command"]), row["cli"]) for row in rows]


def plan_page_refused_commands() -> list[tuple[str, ...]]:
    """The Plan page's command table: each command `sqt`'s parser refuses."""

    table: dict[str, list[dict[str, Any]]] = json.loads(_PLAN_PAGE_COMMAND_TABLE.read_text())
    return [tuple(row["command"]) for row in table["refusedByBoth"]]
