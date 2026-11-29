import logging
import socket
from typing import cast

import clickhouse_connect
import pytest
from clickhouse_connect.driver.exceptions import DatabaseError, OperationalError
from urllib3.exceptions import ConnectTimeoutError, NewConnectionError, ReadTimeoutError

from sqltide._native import UnreachableHostLogFilter, translate_clickhouse_driver_error
from sqltide.adapter.exceptions import (
    AdapterAuthenticationError,
    AdapterDatabaseNotFoundError,
    AdapterRelationNotFoundError,
    AdapterTimeoutError,
    AdapterUnavailableError,
    AdapterWarehouseError,
)
from sqltide.adapter.models import AdapterConnectionConfig
from sqltide.adapters.clickhouse.classes.clickhouse_adapter import ClickHouseAdapter
from tests.unit.src.sqltide.adapters.clickhouse._test_types import (
    DriverErrorTranslationTestCase,
    DriverLogFilterTestCase,
    DriverLoggerFilterTestCase,
    UnreachableHostDetailsTestCase,
)
from tests.unit.src.sqltide.adapters.clickhouse.helpers import (
    connection_failure,
    filter_driver_record,
    proxy_failure,
)

_AUTHENTICATION_FAILED_MESSAGE: str = (
    "Code: 516. DB::Exception: Authentication failed. (AUTHENTICATION_FAILED)"
)
_UNKNOWN_DATABASE_MESSAGE: str = (
    "Code: 81. DB::Exception: Database analytics does not exist. (UNKNOWN_DATABASE)"
)
_UNKNOWN_TABLE_MESSAGE: str = (
    "Code: 60. DB::Exception: Table analytics.tbl__orders does not exist. (UNKNOWN_TABLE)"
)
_TIMEOUT_MESSAGE: str = (
    "Error ('Connection aborted.', TimeoutError('timed out')) executing HTTP request attempt 1"
)
_CONNECTION_FAILED_MESSAGE: str = (
    "Error HTTPConnectionPool(host='warehouse.example.com', port=8123): Max retries exceeded "
    "executing HTTP request attempt 1 (http://warehouse.example.com:8123)"
)
_CONNECT_TIMEOUT_MESSAGE: str = (
    "Error HTTPConnectionPool(host='warehouse.example.com', port=8123): Max retries exceeded "
    "(Caused by ConnectTimeoutError('Connection to warehouse.example.com timed out. "
    "(connect timeout=10)')) executing HTTP request attempt 1"
)
_DRIVER_FAILURE_LOG: str = "Unexpected Http Driver Exception"
_IPV6_CONNECTION_FAILED_MESSAGE: str = (
    "Error HTTPConnectionPool(host='::1', port=8123): Max retries exceeded "
    "executing HTTP request attempt 1 (http://[::1]:8123)"
)
_PROXY_CONNECTION_FAILED_MESSAGE: str = (
    "Error HTTPConnectionPool(host='proxy.example.com', port=3128): Max retries exceeded "
    "executing HTTP request attempt 1 (http://warehouse.example.com:8123)"
)
_REFUSED_WITH_TIMEOUT_SETTING_MESSAGE: str = (
    "Error HTTPConnectionPool(host='warehouse.example.com', port=8123): Max retries exceeded "
    "with url: /?receive_timeout=30&database=orders executing HTTP request attempt 1"
)


def new_connection_error(cause: BaseException) -> NewConnectionError:
    """urllib3's wrapper for a failed connection, a subclass of its ConnectTimeoutError."""
    error: NewConnectionError = NewConnectionError(None, "Failed to establish a new connection")
    error.__cause__ = cause
    return error


@pytest.mark.parametrize(
    "test_case",
    [
        DriverErrorTranslationTestCase(
            description="translates a missing relation error",
            driver_error=DatabaseError(_UNKNOWN_TABLE_MESSAGE),
            expected_error_type=AdapterRelationNotFoundError,
            expected_message=_UNKNOWN_TABLE_MESSAGE,
        ),
        DriverErrorTranslationTestCase(
            description="translates a missing database error",
            driver_error=DatabaseError(_UNKNOWN_DATABASE_MESSAGE),
            expected_error_type=AdapterDatabaseNotFoundError,
            expected_message=_UNKNOWN_DATABASE_MESSAGE,
        ),
        DriverErrorTranslationTestCase(
            description="translates an authentication failure error",
            driver_error=OperationalError(_AUTHENTICATION_FAILED_MESSAGE),
            expected_error_type=AdapterAuthenticationError,
            expected_message=_AUTHENTICATION_FAILED_MESSAGE,
        ),
        DriverErrorTranslationTestCase(
            description="translates a request timeout into a neutral timeout error",
            driver_error=OperationalError(_TIMEOUT_MESSAGE),
            expected_error_type=AdapterTimeoutError,
            expected_message=_TIMEOUT_MESSAGE,
        ),
        DriverErrorTranslationTestCase(
            description="translates a refused connection into an unavailable warehouse error",
            driver_error=connection_failure(
                _CONNECTION_FAILED_MESSAGE,
                cause=ConnectionRefusedError(111, "Connection refused"),
                link="__cause__",
            ),
            expected_error_type=AdapterUnavailableError,
            expected_message=_CONNECTION_FAILED_MESSAGE,
        ),
        DriverErrorTranslationTestCase(
            description="translates an unresolvable host found through the exception context",
            driver_error=connection_failure(
                _CONNECTION_FAILED_MESSAGE,
                cause=socket.gaierror(-2, "Name or service not known"),
                link="__context__",
            ),
            expected_error_type=AdapterUnavailableError,
            expected_message=_CONNECTION_FAILED_MESSAGE,
        ),
        DriverErrorTranslationTestCase(
            description="treats a refusal as unavailable even when its URL names a timeout setting",
            driver_error=connection_failure(
                _REFUSED_WITH_TIMEOUT_SETTING_MESSAGE,
                cause=ConnectionRefusedError(111, "Connection refused"),
                link="__cause__",
            ),
            expected_error_type=AdapterUnavailableError,
            expected_message=_REFUSED_WITH_TIMEOUT_SETTING_MESSAGE,
        ),
        DriverErrorTranslationTestCase(
            description="ignores a refusal in a context suppressed with raise from None",
            driver_error=connection_failure(
                _CONNECTION_FAILED_MESSAGE,
                cause=ConnectionRefusedError(111, "Connection refused"),
                link="__context__",
                suppress_context=True,
            ),
            expected_error_type=AdapterWarehouseError,
            expected_message=_CONNECTION_FAILED_MESSAGE,
        ),
        DriverErrorTranslationTestCase(
            description="treats a connect timeout as an unavailable warehouse",
            driver_error=connection_failure(
                _CONNECT_TIMEOUT_MESSAGE,
                cause=ConnectTimeoutError(None, "Connection to warehouse.example.com timed out."),
                link="__cause__",
            ),
            expected_error_type=AdapterUnavailableError,
            expected_message=_CONNECT_TIMEOUT_MESSAGE,
        ),
        DriverErrorTranslationTestCase(
            description="keeps a read timeout as a timeout error",
            driver_error=connection_failure(
                _CONNECT_TIMEOUT_MESSAGE,
                cause=ReadTimeoutError(None, "/", "Read timed out. (read timeout=30)"),
                link="__cause__",
            ),
            expected_error_type=AdapterTimeoutError,
            expected_message=_CONNECT_TIMEOUT_MESSAGE,
        ),
        DriverErrorTranslationTestCase(
            description="keeps other transport failures as generic warehouse errors",
            driver_error=connection_failure(
                _CONNECTION_FAILED_MESSAGE,
                cause=ConnectionResetError(104, "Connection reset by peer"),
                link="__cause__",
            ),
            expected_error_type=AdapterWarehouseError,
            expected_message=_CONNECTION_FAILED_MESSAGE,
        ),
    ],
    ids=lambda case: case.description,
)
def test_given_driver_error_when_translating_then_it_returns_the_neutral_equivalent(
    test_case: DriverErrorTranslationTestCase,
) -> None:
    translated: AdapterWarehouseError = translate_clickhouse_driver_error(test_case.driver_error)

    assert type(translated) is test_case.expected_error_type
    assert str(translated) == test_case.expected_message


@pytest.mark.parametrize(
    "test_case",
    [
        UnreachableHostDetailsTestCase(
            description="names the endpoint and a refused connection",
            driver_error=connection_failure(
                _CONNECTION_FAILED_MESSAGE,
                cause=ConnectionRefusedError(111, "Connection refused"),
                link="__cause__",
            ),
            expected_endpoint="warehouse.example.com:8123",
            expected_reason="connection refused",
            expected_through_proxy=False,
        ),
        UnreachableHostDetailsTestCase(
            description="names the endpoint and an unresolvable host",
            driver_error=connection_failure(
                _CONNECTION_FAILED_MESSAGE,
                cause=socket.gaierror(-2, "Name or service not known"),
                link="__context__",
            ),
            expected_endpoint="warehouse.example.com:8123",
            expected_reason="host not found",
            expected_through_proxy=False,
        ),
        UnreachableHostDetailsTestCase(
            description="leaves the endpoint unknown when the message names no pool",
            driver_error=connection_failure(
                "Error executing HTTP request attempt 1",
                cause=ConnectionRefusedError(111, "Connection refused"),
                link="__cause__",
            ),
            expected_endpoint=None,
            expected_reason="connection refused",
            expected_through_proxy=False,
        ),
        UnreachableHostDetailsTestCase(
            description="brackets an IPv6 endpoint",
            driver_error=connection_failure(
                _IPV6_CONNECTION_FAILED_MESSAGE,
                cause=ConnectionRefusedError(111, "Connection refused"),
                link="__cause__",
            ),
            expected_endpoint="[::1]:8123",
            expected_reason="connection refused",
            expected_through_proxy=False,
        ),
        UnreachableHostDetailsTestCase(
            description="marks a refused configured proxy",
            driver_error=proxy_failure(
                _PROXY_CONNECTION_FAILED_MESSAGE,
                cause=ConnectionRefusedError(111, "Connection refused"),
            ),
            expected_endpoint="proxy.example.com:3128",
            expected_reason="connection refused",
            expected_through_proxy=True,
        ),
        UnreachableHostDetailsTestCase(
            description="names the endpoint and a connect timeout",
            driver_error=connection_failure(
                _CONNECT_TIMEOUT_MESSAGE,
                cause=ConnectTimeoutError(None, "Connection to warehouse.example.com timed out."),
                link="__cause__",
            ),
            expected_endpoint="warehouse.example.com:8123",
            expected_reason="connection timed out",
            expected_through_proxy=False,
        ),
        UnreachableHostDetailsTestCase(
            description="reports a refusal under urllib3's NewConnectionError as refused",
            driver_error=connection_failure(
                _CONNECTION_FAILED_MESSAGE,
                cause=new_connection_error(ConnectionRefusedError(111, "Connection refused")),
                link="__cause__",
            ),
            expected_endpoint="warehouse.example.com:8123",
            expected_reason="connection refused",
            expected_through_proxy=False,
        ),
        UnreachableHostDetailsTestCase(
            description="reports EAI_AGAIN as a temporary DNS failure",
            driver_error=connection_failure(
                _CONNECTION_FAILED_MESSAGE,
                cause=socket.gaierror(socket.EAI_AGAIN, "Name or service not known"),
                link="__cause__",
            ),
            expected_endpoint="warehouse.example.com:8123",
            expected_reason="temporary DNS failure",
            expected_through_proxy=False,
        ),
        UnreachableHostDetailsTestCase(
            description="reports EAI_NONAME as host not found whatever the message says",
            driver_error=connection_failure(
                _CONNECTION_FAILED_MESSAGE,
                cause=socket.gaierror(socket.EAI_NONAME, "Temporary failure in name resolution"),
                link="__cause__",
            ),
            expected_endpoint="warehouse.example.com:8123",
            expected_reason="host not found",
            expected_through_proxy=False,
        ),
    ],
    ids=lambda case: case.description,
)
def test_given_unreachable_host_when_translating_then_endpoint_and_reason_are_attached(
    test_case: UnreachableHostDetailsTestCase,
) -> None:
    translated: AdapterUnavailableError = cast(
        AdapterUnavailableError, translate_clickhouse_driver_error(test_case.driver_error)
    )

    assert (
        type(translated),
        translated.endpoint,
        translated.reason,
        translated.through_proxy,
    ) == (
        AdapterUnavailableError,
        test_case.expected_endpoint,
        test_case.expected_reason,
        test_case.expected_through_proxy,
    )


@pytest.mark.parametrize(
    "test_case",
    [
        DriverLogFilterTestCase(
            description="hides the driver line for a refused connection without debug logging",
            message=_DRIVER_FAILURE_LOG,
            handled_errors=(
                connection_failure(
                    _CONNECTION_FAILED_MESSAGE,
                    cause=ConnectionRefusedError(111, "Connection refused"),
                    link="__cause__",
                ),
            ),
            logger_level=logging.WARNING,
            expected_kept=False,
            expected_level="WARNING",
        ),
        DriverLogFilterTestCase(
            description="demotes the driver line for an unresolvable host to debug",
            message=_DRIVER_FAILURE_LOG,
            handled_errors=(
                connection_failure(
                    _CONNECTION_FAILED_MESSAGE,
                    cause=socket.gaierror(-2, "Name or service not known"),
                    link="__cause__",
                ),
            ),
            logger_level=logging.DEBUG,
            expected_kept=True,
            expected_level="DEBUG",
        ),
        DriverLogFilterTestCase(
            description="hides the driver line for a connect timeout without debug logging",
            message=_DRIVER_FAILURE_LOG,
            handled_errors=(
                connection_failure(
                    _CONNECT_TIMEOUT_MESSAGE,
                    cause=ConnectTimeoutError(None, "Connection to warehouse.example.com timed out."),
                    link="__cause__",
                ),
            ),
            logger_level=logging.WARNING,
            expected_kept=False,
            expected_level="WARNING",
        ),
        DriverLogFilterTestCase(
            description="keeps the driver line for other transport failures",
            message=_DRIVER_FAILURE_LOG,
            handled_errors=(
                connection_failure(
                    _CONNECTION_FAILED_MESSAGE,
                    cause=ConnectionResetError(104, "Connection reset by peer"),
                    link="__cause__",
                ),
            ),
            logger_level=logging.WARNING,
            expected_kept=True,
            expected_level="WARNING",
        ),
        DriverLogFilterTestCase(
            description="keeps the driver line when no failure is being handled",
            message=_DRIVER_FAILURE_LOG,
            handled_errors=(),
            logger_level=logging.WARNING,
            expected_kept=True,
            expected_level="WARNING",
        ),
        DriverLogFilterTestCase(
            description="keeps other driver warnings during a refused connection",
            message="Unrecognized setting",
            handled_errors=(
                connection_failure(
                    _CONNECTION_FAILED_MESSAGE,
                    cause=ConnectionRefusedError(111, "Connection refused"),
                    link="__cause__",
                ),
            ),
            logger_level=logging.WARNING,
            expected_kept=True,
            expected_level="WARNING",
        ),
    ],
    ids=lambda case: case.description,
)
def test_given_driver_record_when_filtering_then_only_unreachable_failures_are_demoted(
    test_case: DriverLogFilterTestCase,
) -> None:
    kept, level = filter_driver_record(
        message=test_case.message,
        handled_errors=test_case.handled_errors,
        logger_level=test_case.logger_level,
    )

    assert (kept, level) == (test_case.expected_kept, test_case.expected_level)


@pytest.mark.parametrize(
    "test_case",
    [
        # clickhouse_connect logs its transport failure on a different logger in 1.x, and a
        # logger's filters do not apply to records from other loggers.
        DriverLoggerFilterTestCase(
            description="the logger before clickhouse_connect 1.0",
            logger_name="clickhouse_connect.driver.httpclient",
            expected_filtered=True,
        ),
        DriverLoggerFilterTestCase(
            description="the clickhouse_connect 1.x HTTP backend logger",
            logger_name="clickhouse_connect.driver._backend.http_sync",
            expected_filtered=True,
        ),
    ],
    ids=lambda case: case.description,
)
def test_given_a_connection_when_opening_then_the_driver_http_logger_is_filtered(
    test_case: DriverLoggerFilterTestCase,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(clickhouse_connect, "get_client", lambda **_: object())

    ClickHouseAdapter().connect(
        AdapterConnectionConfig(host="localhost", port=8123, username="sqltide", password="secret")
    )

    filters: list[object] = list(logging.getLogger(test_case.logger_name).filters)
    filtered: bool = any(isinstance(installed, UnreachableHostLogFilter) for installed in filters)
    assert filtered is test_case.expected_filtered
