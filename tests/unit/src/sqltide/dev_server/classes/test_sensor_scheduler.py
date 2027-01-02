import threading
from typing import cast
from unittest.mock import MagicMock, patch

import pytest

from sqltide._native import DevServerState, SensorScheduler, WarehouseRuntime
from tests.unit.src.sqltide.dev_server.classes._test_types import SensorSchedulerSinceTestCase
from tests.unit.src.sqltide.dev_server.helpers import SettableClock


@pytest.mark.parametrize(
    "test_case",
    [
        SensorSchedulerSinceTestCase(
            description="since moves on standby, work and failure, and holds between working ticks",
            leases_acquired=(False, True, True),
            moments=(
                "2027-03-01T12:00:00+00:00",
                "2027-03-01T12:05:00+00:00",
                "2027-03-01T12:10:00+00:00",
            ),
            failed_at="2027-03-01T12:15:00+00:00",
            expected_healths=(
                ("standby", "2027-03-01T12:00:00+00:00"),
                ("idle", "2027-03-01T12:05:00+00:00"),
                ("idle", "2027-03-01T12:05:00+00:00"),
                ("backing_off", "2027-03-01T12:15:00+00:00"),
            ),
        )
    ],
    ids=lambda case: case.description,
)
def test_given_dispatcher_ticks_when_reading_health_then_since_follows_the_health_state(
    test_case: SensorSchedulerSinceTestCase,
) -> None:
    analysis: MagicMock = MagicMock()
    analysis.discovered_inputs.loaded_project = None
    state_mock: MagicMock = MagicMock()
    state_mock.query_lock = threading.Lock()
    state_mock.current_analysis.return_value = analysis
    scheduler: SensorScheduler = SensorScheduler(
        state=cast(DevServerState, state_mock),
        warehouse=cast(WarehouseRuntime, MagicMock()),
        database="analytics",
    )
    healths: list[dict[str, object]] = []

    with (
        patch("datetime.datetime", SettableClock),
        patch("time.monotonic", MagicMock(return_value=0.0)),
        patch("sqltide._native.SensorStateRepository"),
        patch("sqltide._native.sensors_enabled", return_value=True),
        patch("sqltide._native.SensorDispatcher") as dispatcher_class,
    ):
        dispatcher_class.return_value.dispatch_once.side_effect = [
            *(MagicMock(lease_acquired=acquired) for acquired in test_case.leases_acquired),
            RuntimeError("warehouse unavailable"),
        ]
        for moment in test_case.moments:
            SettableClock.moment = moment
            scheduler.tick()
            healths.append(scheduler.health())
        SettableClock.moment = test_case.failed_at
        with pytest.raises(RuntimeError, match="warehouse unavailable"):
            scheduler.tick()
        healths.append(scheduler.health())

    assert (
        tuple((health["state"], health["since"]) for health in healths)
        == test_case.expected_healths
    )


if __name__ == "__main__":
    pytest.main([__file__, "-vv"])
