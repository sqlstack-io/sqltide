from dataclasses import dataclass


@dataclass(frozen=True)
class DirectoryHistoryRekeyTestCase:
    description: str
    directory_name: str
    declared_name: str
    legacy_identities: tuple[str, ...]
    expected_moved_count: int


@dataclass(frozen=True)
class LateHistoryRekeyTestCase:
    description: str
    directory_name: str
    declared_name: str
    late_invocation_id: str
    expected_first_identities: dict[str, str]
    expected_second_identities: dict[str, str]


@dataclass(frozen=True)
class SameDirectoryProjectsTestCase:
    description: str
    directory_name: str
    project_names: tuple[str, str]
    expected_identities: tuple[str, ...]


@dataclass(frozen=True)
class RekeyClaimTestCase:
    description: str
    directory_name: str
    declared_name: str
    legacy_identities: tuple[str, ...]
    manifest_identity: str
    claimed_invocation_id: str
    expected_identities: dict[str, str]
    expected_report_fragment: str


@dataclass(frozen=True)
class BoundedHistoryMoveTestCase:
    description: str
    directory_name: str
    declared_name: str
    invocation_count: int
    connections: int
    expected_most_per_connection: int
    expected_rows: dict[str, tuple[int, int]]


@dataclass(frozen=True)
class NameKeyedReleaseTestCase:
    description: str
    directory_name: str
    declared_name: str
    tool_versions: tuple[tuple[str, str], ...]
    expected_identities: dict[str, str]


@dataclass(frozen=True)
class HeldLockHistoryMoveTestCase:
    description: str
    directory_name: str
    declared_name: str
    lock_owner: str
    expected_report_fragments: tuple[str, ...]
    expected_identities_while_locked: dict[str, str]
    expected_identities_after_release: dict[str, str]


@dataclass(frozen=True)
class EmptyCopyTestCase:
    description: str
    directory_name: str
    declared_name: str
    expected_warning: str
    unexpected_report: str
    expected_identities: dict[str, str]
