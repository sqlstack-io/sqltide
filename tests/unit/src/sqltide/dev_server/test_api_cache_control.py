from pathlib import Path

import pytest

from tests.unit.src.sqltide.dev_server._helpers.server.helpers import (
    NativeResponse,
    NativeTestClient,
)
from tests.unit.src.sqltide.dev_server._test_types import ApiCacheControlTestCase
from tests.unit.src.sqltide.dev_server.helpers import (
    build_static_test_client,
    build_test_client,
    write_dev_server_project,
    write_static_assets_build,
)


@pytest.mark.parametrize(
    "test_case",
    [
        ApiCacheControlTestCase(
            description="a JSON read is never stored",
            method="GET",
            request_path="/api/status",
            expected_status=200,
            expected_cache_control="no-store",
        ),
        ApiCacheControlTestCase(
            description="a mutation is never stored",
            method="POST",
            request_path="/api/reload",
            expected_status=200,
            expected_cache_control="no-store",
        ),
        ApiCacheControlTestCase(
            description="an unknown API route error is never stored",
            method="GET",
            request_path="/api/does-not-exist",
            expected_status=404,
            expected_cache_control="no-store",
        ),
        ApiCacheControlTestCase(
            description="a method the route does not allow is never stored",
            method="DELETE",
            request_path="/api/status",
            expected_status=405,
            expected_cache_control="no-store",
        ),
    ],
    ids=lambda case: case.description,
)
def test_given_api_request_when_answering_then_response_is_not_stored(
    test_case: ApiCacheControlTestCase,
    tmp_path: Path,
) -> None:
    write_dev_server_project(project_dir=tmp_path)
    client: NativeTestClient = build_test_client(project_dir=tmp_path)

    response: NativeResponse = client.request(test_case.method, test_case.request_path)

    assert response.status_code == test_case.expected_status
    assert response.headers.get_all("cache-control") == [test_case.expected_cache_control]


@pytest.mark.parametrize(
    "test_case",
    [
        ApiCacheControlTestCase(
            description="an API path the UI shell answers is still not stored",
            method="GET",
            request_path="/api/does-not-exist",
            expected_status=200,
            expected_cache_control="no-store",
        ),
        ApiCacheControlTestCase(
            description="the UI shell keeps its revalidation policy",
            method="GET",
            request_path="/",
            expected_status=200,
            expected_cache_control="no-cache, must-revalidate",
        ),
        ApiCacheControlTestCase(
            description="a path that only starts with the API prefix keeps the shell policy",
            method="GET",
            request_path="/apiary",
            expected_status=200,
            expected_cache_control="no-cache, must-revalidate",
        ),
        ApiCacheControlTestCase(
            description="a content-hashed asset keeps its immutable policy",
            method="GET",
            request_path="/_app/immutable/app.example.js",
            expected_status=200,
            expected_cache_control="public, max-age=31536000, immutable",
        ),
    ],
    ids=lambda case: case.description,
)
def test_given_mounted_ui_when_answering_then_only_api_responses_are_not_stored(
    test_case: ApiCacheControlTestCase,
    tmp_path: Path,
) -> None:
    write_static_assets_build(assets_root=tmp_path)
    client: NativeTestClient = build_static_test_client(assets_root=tmp_path)

    response: NativeResponse = client.request(test_case.method, test_case.request_path)

    assert response.status_code == test_case.expected_status
    assert response.headers.get_all("cache-control") == [test_case.expected_cache_control]
