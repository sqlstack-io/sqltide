from pathlib import Path

import pytest
from clickhouse_connect.driver.client import Client

from sqltide._native import run_cli
from sqltide.adapter.classes.adapter_connection import AdapterConnection
from tests.integration.src.sqltide.cli.helpers import build_managed_clickhouse_client
from tests.integration.src.sqltide.cli.project_identity.main._test_types import (
    BoundedHistoryMoveTestCase,
    DirectoryHistoryRekeyTestCase,
    EmptyCopyTestCase,
    HeldLockHistoryMoveTestCase,
    LateHistoryRekeyTestCase,
    NameKeyedReleaseTestCase,
    RekeyClaimTestCase,
    SameDirectoryProjectsTestCase,
)
from tests.integration.src.sqltide.cli.project_identity.main.helpers import (
    drop_history_copies,
    hold_target_lock,
    identity_row_counts,
    invocation_identities,
    invocation_mutation_count,
    release_target_lock,
    seed_bulk_invocations,
    seed_invocations,
    seed_manifest,
    seed_named_invocations,
    without_database_option,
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
def test_given_history_under_directory_name_when_writing_then_it_moves_to_the_name_once(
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

    assert run_cli(("sqt", "plan", "--all", *arguments)) == 0
    previewed: dict[str, str] = invocation_identities(
        clickhouse_client, database=clickhouse_database, invocation_ids=invocation_ids
    )
    assert run_cli(("sqt", "test", *arguments)) == 0
    moved: dict[str, str] = invocation_identities(
        clickhouse_client, database=clickhouse_database, invocation_ids=invocation_ids
    )
    mutations: int = invocation_mutation_count(clickhouse_client, database=clickhouse_database)
    assert run_cli(("sqt", "test", *arguments)) == 0

    assert previewed == dict(zip(invocation_ids, test_case.legacy_identities, strict=True))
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
    assert (
        invocation_identities(
            clickhouse_client, database=clickhouse_database, invocation_ids=invocation_ids
        )
        == moved
    )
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
        run_cli(("sqt", "build", "--all", "--auto-approve", *arguments))
        for _, arguments in projects
    ]
    rebuilt: int = run_cli(("sqt", "build", "--all", "--auto-approve", *projects[0][1]))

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
        assert run_cli(("sqt", "test", *arguments)) == 0
    first: dict[str, str] = invocation_identities(
        clickhouse_client,
        database=clickhouse_database,
        invocation_ids=tuple(test_case.expected_first_identities),
    )
    assert run_cli(("sqt", "test", *arguments)) == 0

    assert first == test_case.expected_first_identities
    assert (
        invocation_identities(
            clickhouse_client,
            database=clickhouse_database,
            invocation_ids=tuple(test_case.expected_second_identities),
        )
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

    assert run_cli(("sqt", "test", *arguments)) == 0

    assert test_case.expected_report_fragment in capsys.readouterr().err
    assert (
        invocation_identities(
            clickhouse_client,
            database=clickhouse_database,
            invocation_ids=tuple(test_case.expected_identities),
        )
        == test_case.expected_identities
    )


@pytest.mark.integration
@pytest.mark.parametrize(
    "test_case",
    [
        BoundedHistoryMoveTestCase(
            description="a large history moves in bounded parts over several connections",
            directory_name="checkout",
            declared_name="shop",
            invocation_count=12000,
            connections=6,
            expected_most_per_connection=5000,
            expected_rows={"shop": (12000, 12000)},
        )
    ],
    ids=lambda case: case.description,
)
def test_given_large_directory_history_when_connecting_then_each_connection_moves_a_part(
    test_case: BoundedHistoryMoveTestCase,
    tmp_path: Path,
    clickhouse_connection_settings: ClickHouseConnectionSettings,
    clickhouse_client: Client,
    clickhouse_database: str,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("SQLTIDE_CONTROL_STORE_URL", raising=False)
    seed_bulk_invocations(
        connection=build_managed_clickhouse_client(
            clickhouse_connection_settings, database=clickhouse_database
        ),
        client=clickhouse_client,
        database=clickhouse_database,
        identity=test_case.directory_name,
        count=test_case.invocation_count,
    )
    _, arguments = write_named_project(
        root=tmp_path,
        directory_name=test_case.directory_name,
        name=test_case.declared_name,
        database=clickhouse_database,
        settings=clickhouse_connection_settings,
    )

    assert run_cli(("sqt", "test", *arguments)) == 0
    first: dict[str, tuple[int, int]] = identity_row_counts(
        clickhouse_client, database=clickhouse_database
    )
    first_mutations: int = invocation_mutation_count(
        clickhouse_client, database=clickhouse_database
    )
    later: list[int] = [
        run_cli(("sqt", "test", *arguments)) for _ in range(test_case.connections - 1)
    ]

    assert 0 < first[test_case.declared_name][0] <= test_case.expected_most_per_connection
    assert sum(rows for rows, _ in first.values()) == test_case.invocation_count
    assert first_mutations == 1
    assert later == [0] * (test_case.connections - 1)
    assert (
        identity_row_counts(clickhouse_client, database=clickhouse_database)
        == test_case.expected_rows
    )


@pytest.mark.integration
@pytest.mark.parametrize(
    "test_case",
    [
        NameKeyedReleaseTestCase(
            description="directory-key rows of name-keyed releases stay; older ones move",
            directory_name="checkout",
            declared_name="shop",
            tool_versions=(
                ("new", "0.75.0"),
                ("old-0", "0.74.9"),
                ("old-1", "0.9.0"),
                ("old-2", "development"),
            ),
            expected_identities={
                "new": "checkout",
                "old-0": "shop",
                "old-1": "shop",
                "old-2": "shop",
            },
        )
    ],
    ids=lambda case: case.description,
)
def test_given_directory_key_rows_of_new_releases_when_connecting_then_only_old_rows_move(
    test_case: NameKeyedReleaseTestCase,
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
    seeded: list[tuple[str, ...]] = [
        seed_named_invocations(
            connection=connection,
            client=clickhouse_client,
            database=clickhouse_database,
            invocations=((invocation_id, test_case.directory_name),),
            tool_version=version,
        )
        for invocation_id, version in test_case.tool_versions
    ]
    _, arguments = write_named_project(
        root=tmp_path,
        directory_name=test_case.directory_name,
        name=test_case.declared_name,
        database=clickhouse_database,
        settings=clickhouse_connection_settings,
    )

    assert run_cli(("sqt", "test", *arguments)) == 0

    assert len(seeded) == len(test_case.tool_versions)
    assert (
        invocation_identities(
            clickhouse_client,
            database=clickhouse_database,
            invocation_ids=tuple(test_case.expected_identities),
        )
        == test_case.expected_identities
    )


@pytest.mark.integration
@pytest.mark.parametrize(
    "test_case",
    [
        HeldLockHistoryMoveTestCase(
            description="a held target lock is reported and the move runs once it is released",
            directory_name="orders_project",
            declared_name="shop",
            lock_owner="build-killed-mid-run",
            expected_report_fragments=(
                "was not moved to project 'shop' (2 run(s) waiting)",
                "held by 'build-killed-mid-run'",
                "_sqltide_target_mutation_lock after confirming that",
            ),
            expected_identities_while_locked={
                "legacy-0": "orders_project",
                "legacy-1": "orders_project",
            },
            expected_identities_after_release={"legacy-0": "shop", "legacy-1": "shop"},
        )
    ],
    ids=lambda case: case.description,
)
def test_given_held_target_lock_when_running_cli_then_move_is_reported_and_runs_after_release(
    test_case: HeldLockHistoryMoveTestCase,
    tmp_path: Path,
    clickhouse_connection_settings: ClickHouseConnectionSettings,
    clickhouse_client: Client,
    clickhouse_database: str,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    monkeypatch.delenv("SQLTIDE_CONTROL_STORE_URL", raising=False)
    invocation_ids: tuple[str, ...] = seed_invocations(
        connection=build_managed_clickhouse_client(
            clickhouse_connection_settings, database=clickhouse_database
        ),
        client=clickhouse_client,
        database=clickhouse_database,
        identities=(test_case.directory_name, test_case.directory_name),
    )
    _, arguments = write_named_project(
        root=tmp_path,
        directory_name=test_case.directory_name,
        name=test_case.declared_name,
        database=clickhouse_database,
        settings=clickhouse_connection_settings,
    )
    target_arguments: tuple[str, ...] = without_database_option(arguments)
    hold_target_lock(
        client=clickhouse_client, database=clickhouse_database, owner=test_case.lock_owner
    )
    _ = capsys.readouterr()

    assert run_cli(("sqt", "test", *target_arguments)) == 0
    report: str = capsys.readouterr().err
    while_locked: dict[str, str] = invocation_identities(
        clickhouse_client, database=clickhouse_database, invocation_ids=invocation_ids
    )
    release_target_lock(client=clickhouse_client, database=clickhouse_database)
    assert run_cli(("sqt", "test", *target_arguments)) == 0

    assert [fragment in report for fragment in test_case.expected_report_fragments] == [True] * len(
        test_case.expected_report_fragments
    )
    assert while_locked == test_case.expected_identities_while_locked
    assert (
        invocation_identities(
            clickhouse_client, database=clickhouse_database, invocation_ids=invocation_ids
        )
        == test_case.expected_identities_after_release
    )


@pytest.mark.integration
@pytest.mark.parametrize(
    "test_case",
    [
        EmptyCopyTestCase(
            description="a copy that writes no rows is a warning, not a success",
            directory_name="checkout",
            declared_name="shop",
            expected_warning=(
                "was not moved to project 'shop': copying 2 run(s) wrote no rows, so they stay "
                "under 'checkout'"
            ),
            unexpected_report="run(s) moved to project",
            expected_identities={"legacy-0": "checkout", "legacy-1": "checkout"},
        )
    ],
    ids=lambda case: case.description,
)
def test_given_copy_writing_no_rows_when_running_cli_then_a_warning_reports_it(
    test_case: EmptyCopyTestCase,
    tmp_path: Path,
    clickhouse_connection_settings: ClickHouseConnectionSettings,
    clickhouse_client: Client,
    clickhouse_database: str,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    monkeypatch.delenv("SQLTIDE_CONTROL_STORE_URL", raising=False)
    invocation_ids: tuple[str, ...] = seed_invocations(
        connection=build_managed_clickhouse_client(
            clickhouse_connection_settings, database=clickhouse_database
        ),
        client=clickhouse_client,
        database=clickhouse_database,
        identities=(test_case.directory_name, test_case.directory_name),
    )
    _, arguments = write_named_project(
        root=tmp_path,
        directory_name=test_case.directory_name,
        name=test_case.declared_name,
        database=clickhouse_database,
        settings=clickhouse_connection_settings,
    )
    _ = capsys.readouterr()

    with monkeypatch.context() as patch:
        drop_history_copies(patch=patch, database=clickhouse_database)
        assert run_cli(("sqt", "test", *arguments)) == 0
    report: str = capsys.readouterr().err

    assert test_case.expected_warning in report
    assert test_case.unexpected_report not in report
    assert (
        invocation_identities(
            clickhouse_client, database=clickhouse_database, invocation_ids=invocation_ids
        )
        == test_case.expected_identities
    )
