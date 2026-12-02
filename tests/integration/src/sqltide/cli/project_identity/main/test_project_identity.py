from pathlib import Path

import pytest
from clickhouse_connect.driver.client import Client

from sqltide._native import run_cli
from sqltide.adapter.classes.adapter_connection import AdapterConnection
from tests.integration.src.sqltide.cli.helpers import build_managed_clickhouse_client
from tests.integration.src.sqltide.cli.project_identity.main._test_types import (
    DirectoryHistoryRekeyTestCase,
    RekeyConflictTestCase,
    SameDirectoryProjectsTestCase,
)
from tests.integration.src.sqltide.cli.project_identity.main.helpers import (
    invocation_identities,
    invocation_mutation_count,
    seed_invocations,
    seed_manifest,
    write_named_project,
)
from tests.integration.src.sqltide.conftest import ClickHouseConnectionSettings


@pytest.mark.integration
@pytest.mark.parametrize(
    "test_case",
    [
        DirectoryHistoryRekeyTestCase(
            description="directory-name and absolute-path history moves once to the name",
            directory_name="checkout",
            declared_name="shop",
            legacy_identities=("checkout", "/srv/releases/7/checkout", "/srv/releases/7/other"),
            expected_moved_count=2,
        )
    ],
    ids=lambda case: case.description,
)
def test_given_history_under_directory_name_when_connecting_then_it_moves_to_the_name_once(
    test_case: DirectoryHistoryRekeyTestCase,
    tmp_path: Path,
    clickhouse_connection_settings: ClickHouseConnectionSettings,
    clickhouse_client: Client,
    clickhouse_database: str,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("SQLTIDE_CONTROL_STORE_URL", raising=False)
    connection: AdapterConnection = build_managed_clickhouse_client(
        clickhouse_connection_settings, database=clickhouse_database
    )
    invocation_ids: tuple[str, ...] = seed_invocations(
        connection=connection,
        client=clickhouse_client,
        database=clickhouse_database,
        identities=test_case.legacy_identities,
    )
    _, arguments = write_named_project(
        root=tmp_path,
        directory_name=test_case.directory_name,
        name=test_case.declared_name,
        database=clickhouse_database,
        settings=clickhouse_connection_settings,
    )

    assert run_cli(("sqt", "plan", *arguments)) == 0
    moved: dict[str, str] = invocation_identities(clickhouse_client, database=clickhouse_database)
    mutations: int = invocation_mutation_count(clickhouse_client, database=clickhouse_database)
    assert run_cli(("sqt", "plan", *arguments)) == 0

    assert moved == {
        **{
            invocation_id: test_case.declared_name
            for invocation_id in invocation_ids[: test_case.expected_moved_count]
        },
        **{
            invocation_id: identity
            for invocation_id, identity in zip(
                invocation_ids[test_case.expected_moved_count :],
                test_case.legacy_identities[test_case.expected_moved_count :],
                strict=True,
            )
        },
    }
    assert invocation_identities(clickhouse_client, database=clickhouse_database) == moved
    assert invocation_mutation_count(clickhouse_client, database=clickhouse_database) == (mutations)


@pytest.mark.integration
@pytest.mark.parametrize(
    "test_case",
    [
        SameDirectoryProjectsTestCase(
            description="two projects in folders with the same name keep separate history",
            directory_name="app",
            project_names=("shop", "catalog"),
            expected_identities=("catalog", "shop", "shop"),
        )
    ],
    ids=lambda case: case.description,
)
def test_given_same_directory_name_when_both_projects_build_then_histories_stay_separate(
    test_case: SameDirectoryProjectsTestCase,
    tmp_path: Path,
    clickhouse_connection_settings: ClickHouseConnectionSettings,
    clickhouse_client: Client,
    clickhouse_database: str,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("SQLTIDE_CONTROL_STORE_URL", raising=False)
    projects: list[tuple[str, tuple[str, ...]]] = [
        (
            name,
            write_named_project(
                root=tmp_path / name,
                directory_name=test_case.directory_name,
                name=name,
                database=clickhouse_database,
                settings=clickhouse_connection_settings,
            )[1],
        )
        for name in test_case.project_names
    ]

    built: list[int] = [
        run_cli(("sqt", "build", "--auto-approve", *arguments)) for _, arguments in projects
    ]
    rebuilt: int = run_cli(("sqt", "build", "--auto-approve", *projects[0][1]))

    assert built == [0, 0]
    assert rebuilt == 0
    assert (
        tuple(
            sorted(invocation_identities(clickhouse_client, database=clickhouse_database).values())
        )
        == test_case.expected_identities
    )


@pytest.mark.integration
@pytest.mark.parametrize(
    "test_case",
    [
        RekeyConflictTestCase(
            description="another project's builds claim part of the directory history",
            directory_name="app",
            declared_name="shop",
            legacy_identities=("app",),
            manifest_identity="catalog",
            claimed_invocation_id="legacy-0",
            expected_warning_fragment="part of it was recorded by builds of project 'catalog'",
        ),
        RekeyConflictTestCase(
            description="the directory name is another project's declared name",
            directory_name="app",
            declared_name="shop",
            legacy_identities=("app",),
            manifest_identity="app",
            claimed_invocation_id="another-invocation",
            expected_warning_fragment="'app' is also the declared name of another project",
        ),
        RekeyConflictTestCase(
            description="history under the declared name belongs to another project",
            directory_name="app",
            declared_name="shop",
            legacy_identities=("app", "shop"),
            manifest_identity="catalog",
            claimed_invocation_id="legacy-1",
            expected_warning_fragment=(
                "history already recorded under 'shop' was recorded by builds of project 'catalog'"
            ),
        ),
    ],
    ids=lambda case: case.description,
)
def test_given_history_of_another_project_when_connecting_then_it_is_left_in_place(
    test_case: RekeyConflictTestCase,
    tmp_path: Path,
    clickhouse_connection_settings: ClickHouseConnectionSettings,
    clickhouse_client: Client,
    clickhouse_database: str,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    monkeypatch.delenv("SQLTIDE_CONTROL_STORE_URL", raising=False)
    connection: AdapterConnection = build_managed_clickhouse_client(
        clickhouse_connection_settings, database=clickhouse_database
    )
    _ = seed_invocations(
        connection=connection,
        client=clickhouse_client,
        database=clickhouse_database,
        identities=test_case.legacy_identities,
    )
    seed_manifest(
        client=clickhouse_client,
        database=clickhouse_database,
        identity=test_case.manifest_identity,
        invocation_id=test_case.claimed_invocation_id,
        manifest_id="manifest-of-another-project",
    )
    before: dict[str, str] = invocation_identities(clickhouse_client, database=clickhouse_database)
    _, arguments = write_named_project(
        root=tmp_path,
        directory_name=test_case.directory_name,
        name=test_case.declared_name,
        database=clickhouse_database,
        settings=clickhouse_connection_settings,
    )
    _ = capsys.readouterr()

    assert run_cli(("sqt", "plan", *arguments)) == 0

    error: str = capsys.readouterr().err
    assert "was left in place instead of moving to project 'shop'" in error
    assert test_case.expected_warning_fragment in error
    assert invocation_identities(clickhouse_client, database=clickhouse_database) == before
