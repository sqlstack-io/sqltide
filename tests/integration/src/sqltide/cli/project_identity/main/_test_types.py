from dataclasses import dataclass


@dataclass(frozen=True)
class DirectoryHistoryRekeyTestCase:
    description: str
    directory_name: str
    declared_name: str
    legacy_identities: tuple[str, ...]
    expected_moved_count: int


@dataclass(frozen=True)
class SameDirectoryProjectsTestCase:
    description: str
    directory_name: str
    project_names: tuple[str, str]
    expected_identities: tuple[str, ...]


@dataclass(frozen=True)
class RekeyConflictTestCase:
    description: str
    directory_name: str
    declared_name: str
    legacy_identities: tuple[str, ...]
    manifest_identity: str
    claimed_invocation_id: str
    expected_warning_fragment: str
