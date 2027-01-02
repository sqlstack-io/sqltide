import re
from pathlib import Path
from typing import cast
from urllib.parse import quote, urlparse

import pytest
from clickhouse_connect.driver.client import Client
from playwright.sync_api import (
    APIResponse,
    ConsoleMessage,
    Error,
    FloatRect,
    Locator,
    Page,
    Request,
    Response,
    Route,
    expect,
)

from tests.e2e.src.sqltide.dev_server._test_types import (
    AuditResultColumnBrowserE2ETestCase,
    DeferredAuditBrowserE2ETestCase,
    QualityBrowserE2ETestCase,
)


@pytest.mark.e2e
@pytest.mark.browser
@pytest.mark.parametrize(
    "test_case",
    [
        QualityBrowserE2ETestCase(
            description="scheduled pass warning and failure remain persisted and distinct",
            expected_passing=1,
            expected_warning=1,
            expected_failing=1,
            expected_sample_key="ord_001",
        )
    ],
    ids=lambda case: case.description,
)
def test_given_persisted_scheduled_audits_when_filtering_quality_then_outcomes_remain_exact(
    test_case: QualityBrowserE2ETestCase,
    running_quality_browser_server: tuple[str, str, tuple[str, str, str], Path],
    e2e_clickhouse_client: Client,
    browser_diagnostics: tuple[list[ConsoleMessage], list[Error], list[Request], list[Response]],
    page: Page,
) -> None:
    base_url, database, audit_names, _log_path = running_quality_browser_server
    passing_name, warning_name, failing_name = audit_names
    console_messages, page_errors, failed_requests, responses = browser_diagnostics
    persisted_rows: tuple[tuple[object, ...], ...] = tuple(
        tuple(row)
        for row in e2e_clickhouse_client.query(
            f"SELECT node_name, status, severity, failure_count, trigger, "
            f"isNotNull(scheduled_for) FROM {database}._sqltide_node_results "
            "WHERE trigger = 'scheduled' ORDER BY node_name"
        ).result_rows
    )
    assert len(persisted_rows) == 3
    status_by_name: dict[str, tuple[object, ...]] = {str(row[0]): row[1:] for row in persisted_rows}
    assert status_by_name[passing_name] == ("passed", "error", 0, "scheduled", 1)
    assert status_by_name[warning_name] == ("warning", "warning", 1, "scheduled", 1)
    assert status_by_name[failing_name] == ("failed", "error", 1, "scheduled", 1)

    with page.expect_response(
        lambda response: urlparse(response.url).path == "/api/checks/status"
    ) as checks_info:
        document_response: Response | None = page.goto(
            f"{base_url}/quality?audit={quote(warning_name)}",
            wait_until="domcontentloaded",
            timeout=30_000,
        )
    assert document_response is not None
    assert document_response.status == 200
    checks_payload: list[dict[str, object]] = checks_info.value.json()
    check_by_name: dict[str, dict[str, object]] = {
        str(check["name"]): check for check in checks_payload
    }
    assert check_by_name[passing_name]["status"] == "passed"
    assert check_by_name[warning_name]["status"] == "warning"
    assert check_by_name[failing_name]["status"] == "failed"
    expect(page.locator(".list-summary")).to_contain_text("1 of 3 passing")
    expect(page.get_by_text(f"{test_case.expected_warning} warning", exact=True)).to_be_visible()
    expect(page.get_by_text(f"{test_case.expected_failing} failing", exact=True)).to_be_visible()

    passing_row: Locator = page.locator(f'[data-quality-name="{passing_name}"]')
    warning_row: Locator = page.locator(f'[data-quality-name="{warning_name}"]')
    failing_row: Locator = page.locator(f'[data-quality-name="{failing_name}"]')
    expect(passing_row).to_contain_text("Passed")
    expect(passing_row).not_to_contain_text("Error")
    expect(warning_row).to_contain_text("Warning")
    expect(warning_row).to_contain_text("1 row")
    expect(failing_row).to_contain_text("Error")
    expect(failing_row).to_contain_text("1 row")

    # On a phone the closed row still says how an audit went and when it last ran. An error and a
    # warning with the same count differ by a word, not only by colour.
    page.set_viewport_size({"width": 390, "height": 844})
    last_run: re.Pattern[str] = re.compile(r"^(just now|\d.*ago)$")
    shown: str = "visible=true"
    expect(failing_row.get_by_text("Error", exact=True).locator(shown).first).to_be_visible()
    expect(warning_row.get_by_text("Warning", exact=True).locator(shown).first).to_be_visible()
    expect(warning_row.get_by_text("1 row", exact=True).first).to_be_visible()
    expect(failing_row.get_by_text("1 row", exact=True).first).to_be_visible()
    expect(failing_row.get_by_text(last_run).first).to_be_visible()
    expect(passing_row.get_by_text("Passed", exact=True).first).to_be_visible()
    expect(passing_row.get_by_text(last_run).first).to_be_visible()
    page.set_viewport_size({"width": 1280, "height": 720})

    warning_expand: Locator = page.get_by_role(
        "button", name=f"Expand audit {warning_name}", exact=True
    )
    expect(warning_expand).to_have_attribute("aria-expanded", "true")
    expect(warning_row).to_be_focused()
    expect(warning_row).to_contain_text("severity warning")
    expect(page.get_by_text("Violating rows — sample of 1", exact=True)).to_be_visible()
    expect(page.get_by_role("cell", name=test_case.expected_sample_key, exact=True)).to_be_visible()
    expect(page.get_by_role("cell", name="-5", exact=True)).to_be_visible()

    e2e_clickhouse_client.command(f"TRUNCATE TABLE {database}.tbl__order_items")
    e2e_clickhouse_client.insert(
        table=f"{database}.tbl__order_items",
        data=[[test_case.expected_sample_key, 5.0]],
        column_names=["order_id", "line_total"],
    )
    with page.expect_response(
        lambda response: (
            urlparse(response.url).path == "/api/checks/run" and response.request.method == "POST"
        )
    ) as manual_info:
        page.get_by_role("button", name="Run audit", exact=True).click()
    manual_payload: dict[str, object] = manual_info.value.json()
    assert manual_payload["name"] == warning_name
    assert manual_payload["passed"] is True
    expect(warning_row).to_contain_text("Passed")
    expect(page.locator(".list-summary")).to_contain_text("2 of 3 passing")
    expect(page.get_by_text("1 warning", exact=True)).to_have_count(0)

    failing_tab: Locator = page.get_by_role("tab", name=re.compile(r"^Failing\s*\d+$"))
    failing_tab.click()
    expect(failing_tab).to_have_attribute("aria-selected", "true")
    expect(passing_row).to_have_count(0)
    expect(warning_row).to_have_count(0)
    expect(failing_row).to_be_visible()
    page.get_by_role("tab", name=re.compile(r"^Passing\s*\d+$")).click()
    expect(passing_row).to_be_visible()
    expect(warning_row).to_be_visible()
    expect(failing_row).to_have_count(0)

    page.get_by_role("tab", name=re.compile(r"^All\s*\d+$")).click()
    with page.expect_response(lambda response: urlparse(response.url).path == "/api/checks/status"):
        page.get_by_role("button", name="Refresh", exact=True).click()
    for audit_name in audit_names:
        expect(page.locator(f'[data-quality-name="{audit_name}"]')).to_have_count(1)
    page.reload(wait_until="domcontentloaded")
    expect(page.locator(".list-summary")).to_contain_text("2 of 3 passing")
    for audit_name in audit_names:
        expect(page.locator(f'[data-quality-name="{audit_name}"]')).to_have_count(1)

    page.goto(f"{base_url}/quality?tab=tests", wait_until="domcontentloaded")
    expect(page.get_by_role("tab", name=re.compile(r"^Tests\s*\d+$"))).to_have_attribute(
        "aria-selected", "true"
    )

    scheduler_response: APIResponse = page.request.get(f"{base_url}/api/audit-scheduler")
    assert scheduler_response.status == 200
    scheduler_payload: dict[str, object] = scheduler_response.json()
    scheduler_health: dict[str, object] = cast(dict[str, object], scheduler_payload["health"])
    assert scheduler_health["state"] == "idle"
    runs_response: APIResponse = page.request.get(f"{base_url}/api/runs")
    assert runs_response.status == 200
    runs_payload: list[dict[str, object]] = runs_response.json()
    run_by_mode: dict[str, dict[str, object]] = {str(run["mode"]): run for run in runs_payload}
    assert run_by_mode["scheduled"]["outcome"] == "failed"
    assert run_by_mode["None"]["outcome"] == "succeeded"
    scheduled_invocation_id: str = str(run_by_mode["scheduled"]["invocationId"])
    page.goto(f"{base_url}/runs/{scheduled_invocation_id}", wait_until="domcontentloaded")
    expect(page.get_by_text("3/3 audits", exact=False)).to_be_visible()
    warning_event: Locator = page.locator(f'[data-audit-name="{warning_name}"]')
    warning_event.click()
    expect(warning_event).to_have_attribute("aria-expanded", "true")
    expect(page.get_by_text("Current audit SQL", exact=True)).to_be_visible()
    expect(page.get_by_text("severity warning", exact=True)).to_be_visible()
    expect(page.get_by_text("1 failing row", exact=True)).to_be_visible()
    scheduled_count: int = int(
        e2e_clickhouse_client.query(
            f"SELECT count() FROM {database}._sqltide_node_results WHERE trigger = 'scheduled'"
        ).result_rows[0][0]
    )
    assert scheduled_count == 3
    assert all(message.type != "error" for message in console_messages)
    assert page_errors == []
    assert {(urlparse(request.url).path, request.failure) for request in failed_requests} <= {
        ("/api/definitions", "net::ERR_ABORTED")
    }
    assert all(response.status < 400 for response in responses)


@pytest.mark.e2e
@pytest.mark.browser
@pytest.mark.parametrize(
    "test_case",
    [
        QualityBrowserE2ETestCase(
            description="no count is drawn before the recorded results arrive",
            expected_passing=1,
            expected_warning=1,
            expected_failing=1,
            expected_sample_key="ord_001",
        )
    ],
    ids=lambda case: case.description,
)
def test_given_held_check_results_when_pages_load_then_counts_wait_for_them(
    test_case: QualityBrowserE2ETestCase,
    running_quality_browser_server: tuple[str, str, tuple[str, str, str], Path],
    page: Page,
) -> None:
    base_url, _database, audit_names, _log_path = running_quality_browser_server
    total: int = len(audit_names)
    held_routes: list[Route] = []
    page.route("**/api/checks/status", lambda route: held_routes.append(route))
    counted: re.Pattern[str] = re.compile(r"\d+ of \d+ passing|passing of \d+")

    def load_held(path: str) -> None:
        with page.expect_request(
            lambda request: urlparse(request.url).path == "/api/checks/status"
        ):
            page.goto(f"{base_url}{path}", wait_until="domcontentloaded", timeout=30_000)

    def release() -> None:
        while held_routes:
            held_routes.pop().continue_()

    load_held("/quality")
    expect(page.locator("[data-quality-name]")).to_have_count(total)
    summary: Locator = page.locator(".list-summary")
    expect(summary).to_be_hidden()
    expect(page.get_by_role("tab", name="Passing", exact=True)).to_be_visible()
    expect(page.get_by_role("tab", name="Failing", exact=True)).to_be_visible()
    release()
    expect(summary).to_be_visible()
    expect(summary).to_contain_text(f"{test_case.expected_passing} of {total} passing")
    expect(
        page.get_by_role("tab", name=re.compile(rf"^Passing\s*{test_case.expected_passing}$"))
    ).to_be_visible()

    for path, waiting in (
        ("/", f"{total} configured"),
        ("/pipelines", f"{total} audits"),
    ):
        load_held(path)
        expect(page.get_by_text(waiting, exact=True).first).to_be_visible()
        expect(page.get_by_text(counted)).to_have_count(0)
        release()
        expect(page.get_by_text(counted).first).to_be_visible()

    # The Catalog list has no Checks column until the results arrive; then a row reads "1 / 3".
    catalog_count: re.Pattern[str] = re.compile(r"^\d+ / \d+$")
    load_held("/catalog")
    expect(page.get_by_role("columnheader", name="Name", exact=True)).to_be_visible()
    expect(page.get_by_role("columnheader", name="Checks", exact=True)).to_have_count(0)
    expect(page.get_by_text(catalog_count)).to_have_count(0)
    release()
    expect(page.get_by_role("columnheader", name="Checks", exact=True)).to_be_visible()
    expect(page.get_by_text(catalog_count).first).to_be_visible()


@pytest.mark.e2e
@pytest.mark.browser
@pytest.mark.parametrize(
    "test_case",
    [
        AuditResultColumnBrowserE2ETestCase(
            description="a failing count in the millions on a changed audit clears Last run",
            served_failing_rows=1_234_567,
            expected_count="1,234,567 rows",
            served_short_model="sku",
            viewport_widths=(1160, 1280, 2000),
            stacked_width=1024,
            table_width=1160,
        )
    ],
    ids=lambda case: case.description,
)
def test_given_huge_failing_count_on_changed_audit_when_viewing_then_result_clears_last_run(
    test_case: AuditResultColumnBrowserE2ETestCase,
    running_quality_browser_server: tuple[str, str, tuple[str, str, str], Path],
    page: Page,
) -> None:
    base_url, _database, audit_names, _log_path = running_quality_browser_server
    failing_name: str = audit_names[2]

    def serve_huge_count(route: Route) -> None:
        # A conditional request is answered with an empty 304, so ask for the whole answer.
        headers: dict[str, str] = dict(route.request.headers)
        headers.pop("if-none-match", None)
        headers.pop("if-modified-since", None)
        response: APIResponse = route.fetch(headers=headers)
        records: list[dict[str, object]] = response.json()
        by_name: dict[str, dict[str, object]] = {str(record["name"]): record for record in records}
        by_name[failing_name].update(
            failureCount=test_case.served_failing_rows, driftReasons=["definition_changed"]
        )
        route.fulfill(response=response, json=records)

    page.route("**/api/checks/status", serve_huge_count)
    page.set_viewport_size({"width": test_case.viewport_widths[0], "height": 900})
    page.goto(f"{base_url}/quality", wait_until="domcontentloaded", timeout=30_000)

    failing_row: Locator = page.locator(f'[data-quality-name="{failing_name}"]')
    count: Locator = failing_row.get_by_text(test_case.expected_count, exact=True)
    changed: Locator = failing_row.get_by_text("· changed", exact=True)
    last_run: Locator = failing_row.get_by_text(re.compile(r"^(just now|\d.*ago)$"))
    expect(count).to_be_visible()
    for width in test_case.viewport_widths:
        page.set_viewport_size({"width": width, "height": 900})
        count_box: FloatRect | None = count.bounding_box()
        changed_box: FloatRect | None = changed.bounding_box()
        last_run_box: FloatRect | None = last_run.bounding_box()
        assert count_box is not None
        assert changed_box is not None
        assert last_run_box is not None
        # The count and its unit share one line with the mark, which ends before Last run starts.
        assert count_box["height"] == changed_box["height"], width
        assert abs(count_box["y"] - changed_box["y"]) < 1, width
        assert changed_box["x"] + changed_box["width"] <= last_run_box["x"], width

    # Both tabs stack until the list has room for a long name beside a long result, and the table
    # returns for both at the same width.
    for tab in ("audits", "tests"):
        page.goto(f"{base_url}/quality?tab={tab}", wait_until="domcontentloaded", timeout=30_000)
        column_header: Locator = page.get_by_text("Last run", exact=True)
        page.set_viewport_size({"width": test_case.table_width, "height": 900})
        expect(column_header).to_be_visible()
        page.set_viewport_size({"width": test_case.stacked_width, "height": 900})
        expect(column_header).to_be_hidden()

    # A model name shorter than the header's word leaves the header and the cells the same width,
    # so every column still starts under its header.
    def serve_short_model(route: Route) -> None:
        headers: dict[str, str] = dict(route.request.headers)
        headers.pop("if-none-match", None)
        headers.pop("if-modified-since", None)
        response: APIResponse = route.fetch(headers=headers)
        definitions: dict[str, list[dict[str, object]]] = response.json()
        for audit in definitions["audits"]:
            audit["referencedModels"] = [test_case.served_short_model]
        route.fulfill(response=response, json=definitions)

    page.route("**/api/definitions", serve_short_model)
    page.set_viewport_size({"width": test_case.viewport_widths[1], "height": 900})
    page.goto(f"{base_url}/quality", wait_until="domcontentloaded", timeout=30_000)
    expect(failing_row.get_by_role("link", name=test_case.served_short_model)).to_be_visible()
    model_header_box: FloatRect | None = page.locator("[data-widest]").first.bounding_box()
    model_cell_box: FloatRect | None = failing_row.locator("[data-widest]").bounding_box()
    assert model_header_box is not None
    assert model_cell_box is not None
    assert abs(model_header_box["x"] - model_cell_box["x"]) < 0.5
    assert abs(model_header_box["width"] - model_cell_box["width"]) < 0.5


@pytest.mark.e2e
@pytest.mark.browser
@pytest.mark.parametrize(
    "test_case",
    [
        DeferredAuditBrowserE2ETestCase(
            description="an error audit that is warming up has not failed",
            served_eligible_at="2099-01-01 00:00:00.000",
            expected_result="Warming up",
            expected_severity_words=0,
            viewport_widths=(1280, 1024, 390),
        )
    ],
    ids=lambda case: case.description,
)
def test_given_audit_warming_up_when_viewing_then_row_names_no_severity(
    test_case: DeferredAuditBrowserE2ETestCase,
    running_quality_browser_server: tuple[str, str, tuple[str, str, str], Path],
    page: Page,
) -> None:
    base_url, _database, audit_names, _log_path = running_quality_browser_server
    deferred_name: str = audit_names[2]

    def serve_deferred(route: Route) -> None:
        # A conditional request is answered with an empty 304, so ask for the whole answer.
        headers: dict[str, str] = dict(route.request.headers)
        headers.pop("if-none-match", None)
        headers.pop("if-modified-since", None)
        response: APIResponse = route.fetch(headers=headers)
        records: list[dict[str, object]] = response.json()
        by_name: dict[str, dict[str, object]] = {str(record["name"]): record for record in records}
        by_name[deferred_name].update(
            status="deferred",
            failureCount=0,
            payload={"eligible_at": test_case.served_eligible_at},
        )
        route.fulfill(response=response, json=records)

    page.route("**/api/checks/status", serve_deferred)
    page.set_viewport_size({"width": test_case.viewport_widths[0], "height": 900})
    page.goto(f"{base_url}/quality", wait_until="domcontentloaded", timeout=30_000)

    # Waiting for its first window is not a failure, so the row carries no severity word in the
    # table or stacked.
    deferred_row: Locator = page.locator(f'[data-quality-name="{deferred_name}"]')
    for width in test_case.viewport_widths:
        page.set_viewport_size({"width": width, "height": 900})
        expect(
            deferred_row.get_by_text(test_case.expected_result, exact=True).first
        ).to_be_visible()
        expect(deferred_row.get_by_text("Error", exact=True)).to_have_count(
            test_case.expected_severity_words
        )
