from pathlib import Path
from urllib.parse import urlparse

import pytest
from playwright.sync_api import (
    APIResponse,
    ConsoleMessage,
    Error,
    Locator,
    Page,
    Request,
    Response,
    Route,
    expect,
)

from tests.e2e.src.sqltide.dev_server._test_types import DevServerBrowserE2ETestCase


@pytest.mark.e2e
@pytest.mark.browser
@pytest.mark.parametrize(
    "test_case",
    [
        DevServerBrowserE2ETestCase(
            description="warehouse outage keeps definitions and recovery controls available",
            expected_connected=False,
            expected_compile_state="ok",
        )
    ],
    ids=lambda case: case.description,
)
def test_given_unreachable_warehouse_when_using_ui_then_snapshot_and_definitions_remain_operable(
    test_case: DevServerBrowserE2ETestCase,
    running_disconnected_browser_server: tuple[str, Path, Path],
    browser_diagnostics: tuple[list[ConsoleMessage], list[Error], list[Request], list[Response]],
    page: Page,
) -> None:
    base_url, project_dir, _log_path = running_disconnected_browser_server
    _console_messages, page_errors, failed_requests, _responses = browser_diagnostics

    def clear_pending_connection_error(route: Route) -> None:
        response: APIResponse = route.fetch()
        payload: dict[str, object] = response.json()
        warehouse: object | None = payload.get("warehouse")
        assert isinstance(warehouse, dict)
        warehouse["error"] = None
        route.fulfill(response=response, json=payload)

    page.route("**/api/status", clear_pending_connection_error)

    assert page.goto(f"{base_url}/status", wait_until="networkidle") is not None
    expect(page.get_by_text("Warehouse unavailable.", exact=True)).to_be_visible()
    expect(
        page.get_by_text(
            "Planning and builds are paused because current warehouse state cannot be read.",
            exact=False,
        )
    ).to_be_visible()
    # How retries are paced is detail: the band says when the next check is, or that one is coming.
    expect(page.get_by_text("Retry delays are capped at 30 seconds", exact=False)).to_be_hidden()
    technical_details: Locator = page.get_by_text("Technical details", exact=True)
    technical_details.click()
    expect(page.get_by_text("Retry delays are capped at 30 seconds", exact=False)).to_be_visible()
    expect(page.get_by_text("Last attempt:", exact=True)).to_be_visible()
    expect(page.get_by_text("Next attempt:", exact=True)).to_be_visible()
    expect(page.get_by_role("button", name="Copy full error", exact=True)).to_be_visible()
    # The health table names every part of the server: the compile still works while the
    # warehouse cannot be reached.
    health_table: Locator = page.get_by_test_id("health-table")
    expect(health_table.locator('[data-component="compile"]')).to_contain_text("Healthy")
    expect(health_table.locator('[data-component="warehouse"]')).to_contain_text("Unavailable")
    refresh: Locator = page.get_by_role("button", name="Refresh", exact=True)
    expect(refresh).to_be_enabled()

    model_path: Path = project_dir / "pipelines" / "pl__moving_events" / "moving_orders.sql"
    model_path.write_text(model_path.read_text(encoding="utf-8") + "\n-- browser reload\n")
    with (
        page.expect_response(
            lambda response: urlparse(response.url).path == "/api/reload"
        ) as reload_info,
        page.expect_response(
            lambda response: urlparse(response.url).path == "/api/warehouse/refresh"
        ) as refresh_info,
    ):
        refresh.click()
    assert reload_info.value.status == 200
    assert reload_info.value.json()["compile"]["state"] == test_case.expected_compile_state
    assert refresh_info.value.status == 200
    assert refresh_info.value.json()["warehouse"]["connected"] is test_case.expected_connected
    expect(page.get_by_text("Warehouse unavailable.", exact=True)).to_be_visible()

    page.get_by_role("link", name="Warehouse", exact=True).click()
    expect(page).to_have_url(f"{base_url}/warehouse-health")
    expect(page.get_by_test_id("warehouse-health-page")).to_be_visible()
    expect(page.get_by_text("Diagnostics unavailable", exact=True)).to_be_visible()
    expect(page.get_by_text("Healthy", exact=True)).to_have_count(0)
    assert page_errors == []
    # Leaving the Status page stops its reads of the two schedulers, whichever was under way.
    assert {(urlparse(request.url).path, request.failure) for request in failed_requests} <= {
        ("/api/audit-scheduler", "net::ERR_ABORTED"),
        ("/api/sensors", "net::ERR_ABORTED"),
    }


if __name__ == "__main__":
    pytest.main([__file__, "-vv"])
