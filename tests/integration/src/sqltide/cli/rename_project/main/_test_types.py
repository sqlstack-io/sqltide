from dataclasses import dataclass


@dataclass(frozen=True)
class ProjectRenameTestCase:
    description: str
    old_name: str
    new_name: str
    expected_config: str


@dataclass(frozen=True)
class ProjectRenameConflictTestCase:
    description: str
    new_name: str
    conflicting_manifest_id: str
    expected_error_fragment: str


@dataclass(frozen=True)
class RoleAssignmentRenameTestCase:
    description: str
    new_name: str
    role_name: str
    expected_moved_roles: tuple[str, ...]


@dataclass(frozen=True)
class RoleAssignmentConflictTestCase:
    description: str
    new_name: str
    role_name: str
    expected_error_fragment: str


@dataclass(frozen=True)
class ConsumerGroupDriftTestCase:
    description: str
    renamed_config: str
    expected_live_group_prefix: str
    expected_declared_group_prefix: str


@dataclass(frozen=True)
class MultiTargetRenameTestCase:
    description: str
    new_name: str
    role_name: str
    expected_config: str


@dataclass(frozen=True)
class ForeignHistoryTestCase:
    description: str
    new_name: str
    foreign_name: str
    expected_error_fragments: tuple[str, ...]


@dataclass(frozen=True)
class RunHistoryConflictTestCase:
    description: str
    new_name: str
    other_project: str
    expected_error_fragment: str


@dataclass(frozen=True)
class ConfigWriteFailureTestCase:
    description: str
    new_name: str
    expected_error_fragment: str
    expected_runs_after_failure: dict[str, int]
    expected_runs_after_retry: dict[str, int]


@dataclass(frozen=True)
class DirectoryHistoryCompletionTestCase:
    description: str
    directory_name: str
    old_name: str
    new_name: str
    expected_dry_run_line: str
    expected_applied_line: str
    expected_identities: dict[str, str]


@dataclass(frozen=True)
class EmptyHistoryCopyRenameTestCase:
    description: str
    new_name: str
    expected_error_fragment: str
    expected_runs: dict[str, int]
