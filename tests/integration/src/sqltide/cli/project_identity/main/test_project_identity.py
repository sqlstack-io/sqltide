from pathlib import Path

import pytest
from clickhouse_connect.driver.client import Client

from sqltide._native import run_cli
from sqltide.adapter.classes.adapter_connection import AdapterConnection
from tests.integration.src.sqltide.cli.helpers import build_managed_clickhouse_client
from tests.integration.src.sqltide.cli.project_identity.main._test_types import (
    DirectoryHistoryRekeyTestCase,
    LateHistoryRekeyTestCase,
    RekeyClaimTestCase,
    SameDirectoryProjectsTestCase,
)
from tests.integration.src.sqltide.cli.project_identity.main.helpers import (
    invocation_identities,
    invocation_mutation_count,
    seed_invocations,
    seed_manifest,
    write_during_history_copy,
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
        LateHistoryRekeyTestCase(
            description="a row recorded between the copy and the delete survives and moves next",
            directory_name="checkout",
            declared_name="shop",
            late_invocation_id="late",
            expected_first_identities={"late": "checkout", "legacy-0": "shop"},
            expected_second_identities={"late": "shop", "legacy-0": "shop"},
        )
    ],
    ids=lambda case: case.description,
)
def test_given_row_recorded_during_move_when_connecting_then_it_is_kept_and_moved_later(
    test_case: LateHistoryRekeyTestCase,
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
    _ = seed_invocations(
        connection=connection,
        client=clickhouse_client,
        database=clickhouse_database,
        identities=(test_case.directory_name,),
    )
    _, arguments = write_named_project(
        root=tmp_path,
        directory_name=test_case.directory_name,
        name=test_case.declared_name,
        database=clickhouse_database,
        settings=clickhouse_connection_settings,
    )

    with monkeypatch.context() as patch:
        write_during_history_copy(
            patch=patch,
            connection=connection,
            client=clickhouse_client,
            database=clickhouse_database,
            invocation=(test_case.late_invocation_id, test_case.directory_name),
        )
        assert run_cli(("sqt", "plan", *arguments)) == 0
    first: dict[str, str] = invocation_identities(clickhouse_client, database=clickhouse_database)
    assert run_cli(("sqt", "plan", *arguments)) == 0

    assert first == test_case.expected_first_identities
    assert (
        invocation_identities(clickhouse_client, database=clickhouse_database)
        == test_case.expected_second_identities
    )


@pytest.mark.integration
@pytest.mark.parametrize(
    "test_case",
    [
        RekeyClaimTestCase(
            description="invocations another project's builds claim stay; the rest move",
            directory_name="app",
            declared_name="shop",
            legacy_identities=("app", "app"),
            manifest_identity="catalog",
            claimed_invocation_id="legacy-0",
            expected_identities={"legacy-0": "app", "legacy-1": "shop"},
            expected_report_fragment=(
                "1 run(s) moved to project 'shop'; 1 left in place because builds of project "
                "'catalog' recorded them"
            ),
        ),
        RekeyClaimTestCase(
            description="a directory name that is another project's name does not block a move",
            directory_name="app",
            declared_name="shop",
            legacy_identities=("app",),
            manifest_identity="app",
            claimed_invocation_id="another-invocation",
            expected_identities={"legacy-0": "shop"},
            expected_report_fragment="1 run(s) moved to project 'shop'.",
        ),
        RekeyClaimTestCase(
            description="another project's builds under the declared name do not block a move",
            directory_name="app",
            declared_name="shop",
            legacy_identities=("app", "shop"),
            manifest_identity="catalog",
            claimed_invocation_id="legacy-1",
            expected_identities={"legacy-0": "shop", "legacy-1": "shop"},
            expected_report_fragment="1 run(s) moved to project 'shop'.",
        ),
    ],
    ids=lambda case: case.description,
)
def test_given_history_claimed_by_manifests_when_connecting_then_only_unclaimed_rows_move(
    test_case: RekeyClaimTestCase,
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
    _, arguments = write_named_project(
        root=tmp_path,
        directory_name=test_case.directory_name,
        name=test_case.declared_name,
        database=clickhouse_database,
        settings=clickhouse_connection_settings,
    )
    _ = capsys.readouterr()

    assert run_cli(("sqt", "plan", *arguments)) == 0

    assert test_case.expected_report_fragment in capsys.readouterr().err
    assert (
        invocation_identities(clickhouse_client, database=clickhouse_database)
        == test_case.expected_identities
    )
