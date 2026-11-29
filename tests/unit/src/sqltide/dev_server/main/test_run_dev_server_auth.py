from pathlib import Path
from unittest.mock import MagicMock

import pytest

import sqltide._native as _native
from sqltide._native import run_dev_server
from sqltide.auth.models import AuthSettings
from sqltide.auth.types import AuthenticationMode
from sqltide.dev_server.models import DevExecutionContext
from tests.unit.src.sqltide.dev_server.main._test_types import (
    AuthBindTestCase,
    StartupProbeTestCase,
)

_INSECURE_COOKIE_MESSAGE: str = "insecure password cookies may only be used on a loopback address"


@pytest.mark.parametrize(
    "test_case",
    [
        AuthBindTestCase(
            description="only loopback names and addresses",
            expected_result=(True, True, True, True, True, False, False),
        )
    ],
    ids=lambda case: case.description,
)
def test_given_bind_host_when_classifying_loopback_then_only_loopback_is_detected(
    test_case: AuthBindTestCase,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    # Without a built UI a loopback bind stops at the asset check instead of the cookie check.
    monkeypatch.setattr(_native, "static_assets_root", lambda: tmp_path)
    monkeypatch.setattr(_native, "static_assets_present", lambda *, assets_root: False)

    def is_loopback(host: str) -> bool:
        run_dev_server(
            run_compile=MagicMock(),
            connection=None,
            observation_connection=None,
            database=None,
            project_dir=tmp_path,
            host=host,
            port=8000,
            reporter=MagicMock(),
            auth_settings=AuthSettings(
                mode=AuthenticationMode.PASSWORD,
                control_store_url="unused",
                session_cookie_secure=False,
            ),
        )
        return _INSECURE_COOKIE_MESSAGE not in capsys.readouterr().err

    assert (
        is_loopback("127.0.0.1"),
        is_loopback("::1"),
        is_loopback("localhost"),
        is_loopback("::ffff:127.0.0.1"),
        is_loopback("::1%lo"),
        is_loopback("0.0.0.0"),
        is_loopback("sqltide.internal"),
    ) == test_case.expected_result


@pytest.mark.parametrize(
    "test_case",
    [
        AuthBindTestCase(
            description="disabled shared bind starts and the banner names the auth mode",
            expected_result=(0, "disabled", ""),
        )
    ],
    ids=lambda case: case.description,
)
def test_given_disabled_auth_when_starting_on_shared_bind_then_startup_proceeds_with_warning(
    test_case: AuthBindTestCase,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    application: MagicMock = MagicMock()
    monkeypatch.setattr(_native, "static_assets_root", lambda: tmp_path)
    monkeypatch.setattr(_native, "static_assets_present", lambda *, assets_root: True)
    monkeypatch.setattr(_native, "DevServerState", MagicMock())
    monkeypatch.setattr(_native, "create_dev_app", MagicMock(return_value=application))

    reporter: MagicMock = MagicMock()
    result: int = run_dev_server(
        run_compile=MagicMock(),
        connection=None,
        observation_connection=None,
        database=None,
        project_dir=tmp_path,
        host="0.0.0.0",
        port=8000,
        reporter=reporter,
        auth_settings=AuthSettings(
            mode=AuthenticationMode.DISABLED,
            control_store_url="unused",
        ),
    )

    assert (
        result,
        reporter.report_startup.call_args.kwargs["auth_mode"],
        capsys.readouterr().err,
    ) == test_case.expected_result
    application.serve.assert_called_once_with("0.0.0.0", 8000)


@pytest.mark.parametrize(
    "test_case",
    [AuthBindTestCase(description="insecure shared cookie rejected", expected_result=1)],
    ids=lambda case: case.description,
)
def test_given_insecure_password_cookie_when_starting_on_shared_bind_then_startup_is_rejected(
    test_case: AuthBindTestCase, tmp_path: Path
) -> None:
    result: int = run_dev_server(
        run_compile=MagicMock(),
        connection=None,
        observation_connection=None,
        database=None,
        project_dir=tmp_path,
        host="0.0.0.0",
        port=8000,
        reporter=MagicMock(),
        auth_settings=AuthSettings(
            mode=AuthenticationMode.PASSWORD,
            control_store_url="unused",
            session_cookie_secure=False,
        ),
    )

    assert result == test_case.expected_result


if __name__ == "__main__":
    pytest.main([__file__, "-vv"])


@pytest.mark.parametrize(
    "test_case",
    [
        StartupProbeTestCase(
            description="a reachable warehouse is probed with a throwaway connection",
            factory_error=None,
            expected_banner=(True, None),
            expected_probe_closes=1,
        ),
        StartupProbeTestCase(
            description="an unreachable warehouse puts its error in the banner",
            factory_error=RuntimeError("warehouse is starting"),
            expected_banner=(False, "warehouse is starting"),
            expected_probe_closes=0,
        ),
    ],
    ids=lambda case: case.description,
)
def test_given_connection_factory_when_starting_then_banner_probe_leaves_server_unconnected(
    test_case: StartupProbeTestCase,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # The server must start exactly as before: its own runtime connects in the background.
    application: MagicMock = MagicMock()
    create_dev_app: MagicMock = MagicMock(return_value=application)
    monkeypatch.setattr(_native, "static_assets_root", lambda: tmp_path)
    monkeypatch.setattr(_native, "static_assets_present", lambda *, assets_root: True)
    monkeypatch.setattr(_native, "DevServerState", MagicMock())
    monkeypatch.setattr(_native, "create_dev_app", create_dev_app)
    probe: MagicMock = MagicMock()
    context: DevExecutionContext = DevExecutionContext(
        database="analytics",
        connection_factory=MagicMock(side_effect=test_case.factory_error, return_value=probe),
    )
    reporter: MagicMock = MagicMock()

    run_dev_server(
        run_compile=MagicMock(),
        connection=None,
        observation_connection=None,
        database="analytics",
        project_dir=tmp_path,
        host="127.0.0.1",
        port=8000,
        reporter=reporter,
        execution_context=context,
        auth_settings=AuthSettings(mode=AuthenticationMode.DISABLED, control_store_url="unused"),
    )

    startup: dict[str, object] = reporter.report_startup.call_args.kwargs
    assert (startup["warehouse_connected"], startup["warehouse_error"]) == test_case.expected_banner
    assert probe.close.call_count == test_case.expected_probe_closes
    assert create_dev_app.call_args.kwargs["connection"] is None
