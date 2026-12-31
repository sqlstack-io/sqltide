from pathlib import Path
from urllib.parse import urlparse

import pytest
from playwright.sync_api import Page, Response, expect

from tests.e2e.src.sqltide.dev_server._test_types import TrustedProxyBrowserE2ETestCase
from tests.e2e.src.sqltide.dev_server.helpers import browser_post_reload


@pytest.mark.e2e
@pytest.mark.browser
@pytest.mark.parametrize(
    "test_case",
    [
        TrustedProxyBrowserE2ETestCase(
            description="proxy replaces a spoofed identity before authorization",
            spoofed_username="kevin",
            expected_username="bob",
            expected_denied_reason="no_matching_assignment",
        )
    ],
    ids=lambda case: case.description,
)
def test_given_spoofed_identity_when_proxying_then_proxy_replaces_header_before_authorization(
    test_case: TrustedProxyBrowserE2ETestCase,
    running_header_replacing_proxy: tuple[str, Path],
    page: Page,
) -> None:
    base_url, _log_path = running_header_replacing_proxy
    page.set_extra_http_headers({"X-SQLTide-User": test_case.spoofed_username})

    response: Response | None = page.goto(f"{base_url}/status", wait_until="networkidle")

    assert response is not None
    assert response.status == 200
    expect(page.get_by_test_id("account")).to_contain_text(test_case.expected_username)
    reload_requests: list[str] = []
    page.on(
        "request",
        lambda request: (
            reload_requests.append(request.url)
            if urlparse(request.url).path == "/api/reload"
            else None
        ),
    )
    with page.expect_response(
        lambda response: urlparse(response.url).path == "/api/warehouse/refresh"
    ):
        page.get_by_role("button", name="Refresh", exact=True).click()
    assert reload_requests == []
    denied: dict[str, object] = browser_post_reload(page=page)
    assert denied["status"] == 403
    assert denied["reason"] == test_case.expected_denied_reason
