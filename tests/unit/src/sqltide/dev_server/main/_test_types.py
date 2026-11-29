from dataclasses import dataclass


@dataclass(frozen=True)
class ScheduledBatchFailureTestCase:
    description: str
    error_message: str
    scheduled_for: str
    expected_status: str
    expected_result_count: int


@dataclass(frozen=True)
class AuthBindTestCase:
    description: str
    expected_result: object


@dataclass(frozen=True)
class StartupProbeTestCase:
    description: str
    factory_error: Exception | None
    expected_banner: tuple[bool, str | None]
    expected_probe_closes: int
