import threading
from collections.abc import Callable
from typing import cast
from unittest.mock import MagicMock, patch

import pytest

from sqltide._native import WarehouseRuntime
from sqltide.adapter.classes.adapter_connection import AdapterConnection
from tests.unit.src.sqltide.dev_server.classes._test_types import (
    WarehouseRuntimeRecoveryTestCase,
    WarehouseSinceTestCase,
    WarehouseTransitionTestCase,
)
from tests.unit.src.sqltide.dev_server.helpers import SettableClock


@pytest.mark.parametrize(
    "test_case",
    [
        WarehouseRuntimeRecoveryTestCase(
            description="initial warehouse failure recovers in the background",
            failure_message="warehouse is starting",
            expected_attempts=2,
            expected_state="connected",
        )
    ],
    ids=lambda case: case.description,
)
def test_given_connection_failure_when_recovering_then_runtime_connects(
    test_case: WarehouseRuntimeRecoveryTestCase,
) -> None:
    connection_mock: MagicMock = MagicMock()
    observation_connection_mock: MagicMock = MagicMock()
    connection: AdapterConnection = cast(AdapterConnection, connection_mock)
    observation_connection: AdapterConnection = cast(AdapterConnection, observation_connection_mock)
    connect: MagicMock = MagicMock(
        side_effect=[RuntimeError(test_case.failure_message), connection]
    )

    with patch("datetime.datetime", SettableClock):
        SettableClock.moment = "2027-03-01T10:00:00+00:00"
        runtime: WarehouseRuntime = WarehouseRuntime(
            connection=None,
            observation_connection=observation_connection,
            connection_factory=cast(Callable[[], AdapterConnection], connect),
            observation_connection_factory=None,
            database="analytics",
        )
        SettableClock.moment = "2027-03-01T10:05:00+00:00"
        runtime.start()
        threading.Event().wait(timeout=2.0)
        status: dict[str, object] = runtime.status()
        runtime.close()

    assert connect.call_count == test_case.expected_attempts
    assert status["state"] == test_case.expected_state
    assert status["since"] == "2027-03-01T10:05:00+00:00"
    assert status["lastSuccessAt"] == "2027-03-01T10:05:00+00:00"
    assert status["connected"] is True
    assert status["error"] is None
    connection_mock.close.assert_called_once()
    observation_connection_mock.close.assert_not_called()


@pytest.mark.parametrize(
    "test_case",
    [
        WarehouseRuntimeRecoveryTestCase(
            description="established connection degrades and recovers without replacement",
            failure_message="warehouse stopped",
            expected_attempts=2,
            expected_state="connected",
        )
    ],
    ids=lambda case: case.description,
)
def test_given_established_connection_when_probe_fails_then_same_client_can_recover(
    test_case: WarehouseRuntimeRecoveryTestCase,
) -> None:
    connection_mock: MagicMock = MagicMock()
    connection_mock.capture_warehouse_timestamp.side_effect = [
        RuntimeError(test_case.failure_message),
        "2026-08-18 03:00:00.000",
    ]
    runtime: WarehouseRuntime = WarehouseRuntime(
        connection=cast(AdapterConnection, connection_mock),
        observation_connection=None,
        connection_factory=None,
        observation_connection_factory=None,
        database="analytics",
    )

    first_probe: bool = runtime.connect_now()
    degraded: dict[str, object] = runtime.status()
    recovered: bool = runtime.connect_now()
    status: dict[str, object] = runtime.status()
    runtime.close()

    assert first_probe is False
    assert degraded["connected"] is False
    assert test_case.failure_message in str(degraded["error"])
    assert recovered is True
    assert connection_mock.capture_warehouse_timestamp.call_count == test_case.expected_attempts
    assert status["state"] == test_case.expected_state
    assert status["error"] is None


@pytest.mark.parametrize(
    "test_case",
    [
        WarehouseRuntimeRecoveryTestCase(
            description="explicit health check wakes the background worker",
            failure_message="",
            expected_attempts=2,
            expected_state="connected",
        )
    ],
    ids=lambda case: case.description,
)
def test_given_waiting_recovery_worker_when_requesting_health_check_then_probe_runs_immediately(
    test_case: WarehouseRuntimeRecoveryTestCase,
) -> None:
    probe_completed: threading.Event = threading.Event()
    connection_mock: MagicMock = MagicMock()
    connection_mock.capture_warehouse_timestamp.side_effect = lambda: probe_completed.set()
    runtime: WarehouseRuntime = WarehouseRuntime(
        connection=cast(AdapterConnection, connection_mock),
        observation_connection=None,
        connection_factory=None,
        observation_connection_factory=None,
        database="analytics",
    )

    runtime.start()
    first_probe_completed: bool = probe_completed.wait(timeout=1.0)
    probe_completed.clear()
    runtime.request_health_check()
    requested_probe_completed: bool = probe_completed.wait(timeout=1.0)
    runtime.close()

    assert first_probe_completed is True
    assert requested_probe_completed is True
    assert connection_mock.capture_warehouse_timestamp.call_count == test_case.expected_attempts


@pytest.mark.parametrize(
    "test_case",
    [
        WarehouseRuntimeRecoveryTestCase(
            description="read traffic receives an isolated bounded connection",
            failure_message="",
            expected_attempts=1,
            expected_state="connected",
        )
    ],
    ids=lambda case: case.description,
)
def test_given_read_connection_factory_when_reading_then_short_lived_client_is_closed(
    test_case: WarehouseRuntimeRecoveryTestCase,
) -> None:
    primary_mock: MagicMock = MagicMock()
    read_mock: MagicMock = MagicMock()
    create_read: MagicMock = MagicMock(return_value=cast(AdapterConnection, read_mock))
    runtime: WarehouseRuntime = WarehouseRuntime(
        connection=cast(AdapterConnection, primary_mock),
        observation_connection=None,
        connection_factory=cast(Callable[[], AdapterConnection], create_read),
        observation_connection_factory=None,
        database="analytics",
    )

    with runtime.read_connection() as connection:
        observed: AdapterConnection | None = connection

    assert observed is read_mock
    assert create_read.call_count == test_case.expected_attempts
    read_mock.close.assert_called_once()
    primary_mock.close.assert_not_called()


@pytest.mark.parametrize(
    "test_case",
    [
        WarehouseSinceTestCase(
            description="since moves when the state changes; last success is the last answer",
            results=(
                "2027-03-01 10:01:00.000",
                RuntimeError("warehouse stopped"),
                RuntimeError("warehouse stopped"),
                "2027-03-01 10:04:00.000",
            ),
            expected_statuses=(
                ("connected", "2027-03-01T10:00:00+00:00", None),
                ("connected", "2027-03-01T10:00:00+00:00", "2027-03-01T10:01:00+00:00"),
                ("unavailable", "2027-03-01T10:02:00+00:00", "2027-03-01T10:01:00+00:00"),
                ("unavailable", "2027-03-01T10:02:00+00:00", "2027-03-01T10:01:00+00:00"),
                ("connected", "2027-03-01T10:04:00+00:00", "2027-03-01T10:04:00+00:00"),
            ),
        )
    ],
    ids=lambda case: case.description,
)
def test_given_probes_that_fail_then_answer_when_reading_status_then_since_follows_the_state(
    test_case: WarehouseSinceTestCase,
) -> None:
    connection_mock: MagicMock = MagicMock()
    connection_mock.capture_warehouse_timestamp.side_effect = list(test_case.results)
    statuses: list[dict[str, object]] = []

    with patch("datetime.datetime", SettableClock):
        SettableClock.moment = "2027-03-01T10:00:00+00:00"
        runtime: WarehouseRuntime = WarehouseRuntime(
            connection=cast(AdapterConnection, connection_mock),
            observation_connection=None,
            connection_factory=None,
            observation_connection_factory=None,
            database="analytics",
        )
        statuses.append(runtime.status())
        for minute in range(1, len(test_case.results) + 1):
            SettableClock.moment = f"2027-03-01T10:0{minute}:00+00:00"
            runtime.connect_now()
            statuses.append(runtime.status())
        runtime.close()

    assert (
        tuple((status["state"], status["since"], status["lastSuccessAt"]) for status in statuses)
        == test_case.expected_statuses
    )


@pytest.mark.parametrize(
    "test_case",
    [
        WarehouseSinceTestCase(
            description="a connection that opens on the second try is connected since then",
            results=(RuntimeError("warehouse is starting"), MagicMock()),
            expected_statuses=(
                ("retrying", "2027-03-01T10:00:00+00:00", None),
                ("retrying", "2027-03-01T10:00:00+00:00", None),
                ("connected", "2027-03-01T10:02:00+00:00", "2027-03-01T10:02:00+00:00"),
            ),
        )
    ],
    ids=lambda case: case.description,
)
def test_given_connection_that_opens_late_when_reading_status_then_since_is_when_it_opened(
    test_case: WarehouseSinceTestCase,
) -> None:
    connect: MagicMock = MagicMock(side_effect=list(test_case.results))
    statuses: list[dict[str, object]] = []

    with patch("datetime.datetime", SettableClock):
        SettableClock.moment = "2027-03-01T10:00:00+00:00"
        runtime: WarehouseRuntime = WarehouseRuntime(
            connection=None,
            observation_connection=None,
            connection_factory=cast(Callable[[], AdapterConnection], connect),
            observation_connection_factory=None,
            database="analytics",
        )
        statuses.append(runtime.status())
        for minute in range(1, len(test_case.results) + 1):
            SettableClock.moment = f"2027-03-01T10:0{minute}:00+00:00"
            runtime.connect_now()
            statuses.append(runtime.status())
        runtime.close()

    assert (
        tuple((status["state"], status["since"], status["lastSuccessAt"]) for status in statuses)
        == test_case.expected_statuses
    )


if __name__ == "__main__":
    pytest.main([__file__, "-vv"])


class _UnreachableError(RuntimeError):
    """An adapter error that names the unreachable endpoint, as the ClickHouse adapter does."""

    endpoint: str = "127.0.0.1:8123"
    reason: str = "connection refused"


@pytest.mark.parametrize(
    "test_case",
    [
        WarehouseTransitionTestCase(
            description="the first state is the banner's; later changes print one line each",
            expected_activity=(
                ("warehouse", "connected", "analytics"),
                (
                    "warehouse",
                    "failing",
                    "cannot reach ClickHouse at 127.0.0.1:8123: connection refused; retrying",
                ),
                ("warehouse", "connected", "analytics"),
            ),
        )
    ],
    ids=lambda case: case.description,
)
def test_given_reporter_when_connection_changes_then_one_activity_line_per_transition(
    test_case: WarehouseTransitionTestCase,
) -> None:
    connection_mock: MagicMock = MagicMock()
    connection_mock.capture_warehouse_timestamp.side_effect = [
        _UnreachableError("driver text"),
        "2026-08-18 03:00:00.000",
    ]
    connect: MagicMock = MagicMock(side_effect=[RuntimeError("starting"), connection_mock])
    reporter: MagicMock = MagicMock()
    runtime: WarehouseRuntime = WarehouseRuntime(
        connection=None,
        observation_connection=None,
        connection_factory=cast(Callable[[], AdapterConnection], connect),
        observation_connection_factory=None,
        database="analytics",
        reporter=reporter,
    )

    for _ in range(4):
        runtime.connect_now()
    runtime.close()

    assert (
        tuple(
            (call.kwargs["category"], call.kwargs["status"], call.kwargs["detail"])
            for call in reporter.report_activity.call_args_list
        )
        == test_case.expected_activity
    )
