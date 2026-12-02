from threading import Timer
from time import monotonic

import pytest

from sqltide.adapter.classes.adapter_connection import AdapterConnection
from sqltide.adapter.exceptions import AdapterTargetMutationLockError
from sqltide.adapter.models import AdapterTargetMutationLock
from sqltide.executor.workflow.main.target_mutation_lock import target_mutation_lock
from tests.integration.src.sqltide.adapters.clickhouse._test_types import (
    HistoryMoveLockIntegrationTestCase,
    MissingTargetMutationLockIntegrationTestCase,
    TargetMutationLockIntegrationTestCase,
)
from tests.integration.src.sqltide.cli.helpers import build_managed_clickhouse_client
from tests.integration.src.sqltide.conftest import ClickHouseConnectionSettings


@pytest.mark.integration
@pytest.mark.parametrize(
    "test_case",
    [
        TargetMutationLockIntegrationTestCase(
            description="competing owner waits for lock release",
            initial_owner_id="first-run",
            competing_owner_id="second-run",
            expected_initial_owner_id="first-run",
            expected_reacquired_owner_id="second-run",
            expected_error_message="already mutation-locked by 'first-run'",
        ),
    ],
    ids=lambda case: case.description,
)
def test_given_real_clickhouse_when_locking_target_then_only_one_owner_can_mutate(
    test_case: TargetMutationLockIntegrationTestCase,
    managed_clickhouse_client: AdapterConnection,
    clickhouse_database: str,
) -> None:
    first: AdapterTargetMutationLock = managed_clickhouse_client.acquire_target_mutation_lock(
        database=clickhouse_database,
        owner_id=test_case.initial_owner_id,
    )
    try:
        assert first.owner_id == test_case.expected_initial_owner_id
        with pytest.raises(
            AdapterTargetMutationLockError,
            match=test_case.expected_error_message,
        ):
            managed_clickhouse_client.acquire_target_mutation_lock(
                database=clickhouse_database,
                owner_id=test_case.competing_owner_id,
            )
    finally:
        managed_clickhouse_client.release_target_mutation_lock(first)
    second: AdapterTargetMutationLock = managed_clickhouse_client.acquire_target_mutation_lock(
        database=clickhouse_database,
        owner_id=test_case.competing_owner_id,
    )
    try:
        assert second.owner_id == test_case.expected_reacquired_owner_id
    finally:
        managed_clickhouse_client.release_target_mutation_lock(second)


@pytest.mark.integration
@pytest.mark.parametrize(
    "test_case",
    [
        MissingTargetMutationLockIntegrationTestCase(
            description="first build creates its target before acquiring the lock",
            expected_table_count_while_locked=1,
            expected_table_count_after_release=0,
        )
    ],
    ids=lambda case: case.description,
)
def test_given_missing_target_when_build_locking_then_database_is_created_before_lock(
    test_case: MissingTargetMutationLockIntegrationTestCase,
    managed_clickhouse_client: AdapterConnection,
    clickhouse_database: str,
) -> None:
    missing_database: str = f"{clickhouse_database}_first_build"
    try:
        with target_mutation_lock(
            connection=managed_clickhouse_client,
            database=missing_database,
            ensure_database=True,
        ):
            locked_count: int = int(
                str(
                    managed_clickhouse_client.query(
                        "SELECT count() FROM system.tables "
                        f"WHERE database = '{missing_database}' "
                        "AND name = '_sqltide_target_mutation_lock'"
                    ).rows[0][0]
                )
            )
        released_count: int = int(
            str(
                managed_clickhouse_client.query(
                    "SELECT count() FROM system.tables "
                    f"WHERE database = '{missing_database}' "
                    "AND name = '_sqltide_target_mutation_lock'"
                ).rows[0][0]
            )
        )

        assert locked_count == test_case.expected_table_count_while_locked
        assert released_count == test_case.expected_table_count_after_release
    finally:
        managed_clickhouse_client.execute_workflow_sql(
            f"DROP DATABASE IF EXISTS {missing_database} SYNC;"
        )


@pytest.mark.integration
@pytest.mark.parametrize(
    "test_case",
    [
        HistoryMoveLockIntegrationTestCase(
            description="a build waits out a run history move; a history move never waits",
            history_move_owner_id="run-history-move:connect",
            competing_owner_id="build-run",
            release_after_seconds=0.5,
            expected_acquired_owner_id="build-run",
            expected_minimum_wait_seconds=0.4,
            expected_error_message="already mutation-locked by 'run-history-move:connect'",
        ),
    ],
    ids=lambda case: case.description,
)
def test_given_lock_held_by_history_move_when_locking_then_build_waits_and_move_does_not(
    test_case: HistoryMoveLockIntegrationTestCase,
    managed_clickhouse_client: AdapterConnection,
    clickhouse_connection_settings: ClickHouseConnectionSettings,
    clickhouse_database: str,
) -> None:
    holder: AdapterConnection = build_managed_clickhouse_client(
        clickhouse_connection_settings, database=clickhouse_database
    )
    held: AdapterTargetMutationLock = holder.acquire_target_mutation_lock(
        database=clickhouse_database, owner_id=test_case.history_move_owner_id
    )
    with pytest.raises(AdapterTargetMutationLockError, match=test_case.expected_error_message):
        managed_clickhouse_client.acquire_target_mutation_lock(
            database=clickhouse_database, owner_id=f"{test_case.history_move_owner_id}-other"
        )
    release: Timer = Timer(
        test_case.release_after_seconds, lambda: holder.release_target_mutation_lock(held)
    )
    started: float = monotonic()
    release.start()
    acquired: AdapterTargetMutationLock = managed_clickhouse_client.acquire_target_mutation_lock(
        database=clickhouse_database, owner_id=test_case.competing_owner_id
    )
    waited: float = monotonic() - started
    release.join()
    managed_clickhouse_client.release_target_mutation_lock(acquired)
    holder.close()

    assert acquired.owner_id == test_case.expected_acquired_owner_id
    assert waited >= test_case.expected_minimum_wait_seconds
