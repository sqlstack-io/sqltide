from pathlib import Path
from typing import cast

import pytest
from clickhouse_connect.driver.client import Client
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

from tests.e2e.src.sqltide.dev_server._test_types import (
    KafkaNotBuiltBrowserE2ETestCase,
    WarehouseHealthBrowserE2ETestCase,
    WarehouseReadingBrowserE2ETestCase,
)
from tests.e2e.src.sqltide.dev_server.helpers import white_space_when_one_line_rule_loads_last


@pytest.mark.e2e
@pytest.mark.browser
@pytest.mark.parametrize(
    "test_case",
    [
        WarehouseHealthBrowserE2ETestCase(
            description="overview and drill-down show one truthful warehouse snapshot",
            expected_adapter="clickhouse",
            expected_capacity_heading="Capacity",
            expected_table_heading="Largest tables",
            expected_freshness_state="Not configured",
            expected_test_state="Not run on test",
            expected_header_font_size="12px",
            expected_header_font_weight="500",
            expected_body_font_size="12.5px",
            expected_body_font_weight="400",
        )
    ],
    ids=lambda case: case.description,
)
def test_given_available_warehouse_health_when_navigating_ui_then_summary_and_detail_render(
    test_case: WarehouseHealthBrowserE2ETestCase,
    running_lineage_server: tuple[str, dict[str, object], Path, Client, str],
    browser_diagnostics: tuple[list[ConsoleMessage], list[Error], list[Request], list[Response]],
    page: Page,
) -> None:
    base_url, initial_state, _log_path, _clickhouse_client, database = running_lineage_server
    _console_messages, page_errors, failed_requests, _responses = browser_diagnostics
    health: dict[str, object] = cast(dict[str, object], initial_state["warehouseHealth"])

    assert health["adapter"] == test_case.expected_adapter
    assert health["availability"] in {"available", "partial"}
    assert health["status"] in {"healthy", "warning", "critical"}
    assert cast(list[object], health["disks"])
    assert cast(list[object], health["tables"])

    assert page.goto(base_url, wait_until="networkidle") is not None
    expect(page.get_by_test_id("warehouse-health-summary")).to_be_visible()
    expect(page.get_by_text(test_case.expected_freshness_state, exact=True)).to_be_visible()
    expect(page.get_by_test_id("quality-tests-summary")).to_contain_text(
        test_case.expected_test_state
    )
    expect(page.get_by_text("unknown", exact=True)).to_have_count(0)
    expect(page.get_by_text("Current bounded warehouse snapshot.", exact=True)).to_have_count(0)
    page.get_by_role("link", name="Warehouse", exact=True).click()

    expect(page).to_have_url(f"{base_url}/warehouse-health")
    expect(page.get_by_test_id("warehouse-health-page")).to_be_visible()
    expect(page.get_by_text(test_case.expected_capacity_heading, exact=True)).to_be_visible()
    expect(page.get_by_text(test_case.expected_table_heading, exact=False).first).to_be_visible()
    expect(page.get_by_text(database, exact=True).first).to_be_visible()
    largest: Locator = page.get_by_label("Largest tables", exact=True)
    expect(largest.get_by_role("columnheader", name="On disk", exact=True)).to_be_visible()
    expect(largest.get_by_text("_sqltide_", exact=False)).to_have_count(0)
    expect(
        page.get_by_label("SQLTide's own tables", exact=True).get_by_text("_sqltide_").first
    ).to_be_visible()
    expect(page.get_by_test_id("warehouse-capacity-row").first.get_by_role("meter")).to_be_visible()
    second_lines: list[str] = white_space_when_one_line_rule_loads_last(
        page=page, lines=page.locator("td:first-child .cell-desc")
    )
    assert set(second_lines) == {"normal"}
    header_style: dict[str, str] = cast(
        dict[str, str],
        largest.get_by_role("columnheader", name="Table", exact=True).evaluate(
            "element => ({ fontSize: getComputedStyle(element).fontSize, "
            "fontWeight: getComputedStyle(element).fontWeight })"
        ),
    )
    body_style: dict[str, str] = cast(
        dict[str, str],
        page.locator("table.sb-list tbody td").first.evaluate(
            "element => ({ fontSize: getComputedStyle(element).fontSize, "
            "fontWeight: getComputedStyle(element).fontWeight })"
        ),
    )
    assert header_style == {
        "fontSize": test_case.expected_header_font_size,
        "fontWeight": test_case.expected_header_font_weight,
    }
    assert body_style == {
        "fontSize": test_case.expected_body_font_size,
        "fontWeight": test_case.expected_body_font_weight,
    }
    assert page_errors == []
    assert failed_requests == []


@pytest.mark.e2e
@pytest.mark.browser
@pytest.mark.parametrize(
    "test_case",
    [
        WarehouseReadingBrowserE2ETestCase(
            description="an unknown disk size draws no bar and a huge total is shown whole",
            served_table_rows=123_456_789_012,
            expected_table_rows="123,456,789,012",
            expected_unknown_reading="— used of —",
            served_version="25.8.33.6 with a long build label",
            viewport_widths=(2560, 2000, 1690, 1440, 1372, 1280, 390),
        )
    ],
    ids=lambda case: case.description,
)
def test_given_unknown_disk_size_and_a_huge_table_when_viewing_then_nothing_is_invented_or_cut(
    test_case: WarehouseReadingBrowserE2ETestCase,
    running_lineage_server: tuple[str, dict[str, object], Path, Client, str],
    browser_diagnostics: tuple[list[ConsoleMessage], list[Error], list[Request], list[Response]],
    page: Page,
) -> None:
    base_url, _initial_state, _log_path, _clickhouse_client, _database = running_lineage_server
    _console_messages, page_errors, _failed_requests, _responses = browser_diagnostics

    def withhold_disk_sizes(route: Route) -> None:
        response: APIResponse = route.fetch()
        payload: dict[str, object] = response.json()
        health: dict[str, object] = cast(dict[str, object], payload["warehouseHealth"])
        disk: dict[str, object] = cast(list[dict[str, object]], health["disks"])[0]
        disk.update({"totalBytes": None, "freeBytes": None, "unreservedBytes": None})
        for table in cast(list[dict[str, object]], health["tables"]):
            table["rows"] = test_case.served_table_rows
        health["version"] = test_case.served_version
        route.fulfill(response=response, json=payload)

    page.route("**/api/state", withhold_disk_sizes)

    assert page.goto(f"{base_url}/warehouse-health", wait_until="networkidle") is not None
    rows: Locator = page.get_by_test_id("warehouse-capacity-row")
    expect(rows.first).to_contain_text(test_case.expected_unknown_reading)
    expect(rows.first.get_by_role("meter")).to_have_count(0)
    expect(rows.filter(has_text="File entries").get_by_role("meter")).to_have_count(1)
    for width in test_case.viewport_widths:
        page.set_viewport_size({"width": width, "height": 900})
        totals: Locator = page.get_by_role("cell", name=test_case.expected_table_rows, exact=True)
        expect(totals.first).to_be_visible()
        cut: list[bool] = cast(
            list[bool],
            totals.evaluate_all(
                "cells => cells.map((cell) => cell.scrollWidth > cell.clientWidth)"
            ),
        )
        assert cut and not any(cut), f"a row total is cut at {width}px"
        expect(page.get_by_text(test_case.served_version, exact=False)).to_be_visible()
        facts_cut: list[bool] = cast(
            list[bool],
            page.locator("dl.key-values dd").evaluate_all(
                "values => values.map((value) => value.scrollWidth > value.clientWidth)"
            ),
        )
        assert facts_cut and not any(facts_cut), f"a server fact is cut at {width}px"
    assert page_errors == []


@pytest.mark.e2e
@pytest.mark.browser
@pytest.mark.parametrize(
    "test_case",
    [
        KafkaNotBuiltBrowserE2ETestCase(
            description="authored Kafka source added after build remains neutral",
            expected_not_built_text="1 not built",
            expected_live_polling_text="1/1 live polling",
            excluded_error_text="Error",
        )
    ],
    ids=lambda case: case.description,
)
def test_given_unbuilt_kafka_source_when_viewing_overview_then_ingest_is_not_an_error(
    test_case: KafkaNotBuiltBrowserE2ETestCase,
    running_partially_built_kafka_server: tuple[str, dict[str, object]],
    browser_diagnostics: tuple[list[ConsoleMessage], list[Error], list[Request], list[Response]],
    page: Page,
) -> None:
    base_url, initial_state = running_partially_built_kafka_server
    _console_messages, page_errors, failed_requests, _responses = browser_diagnostics
    health: dict[str, object] = cast(dict[str, object], initial_state["warehouseHealth"])
    consumers: dict[str, object] = cast(dict[str, object], health["kafkaConsumers"])

    assert consumers == {
        "configuredTables": 2,
        "materializedTables": 1,
        "materializedTableNames": ["kafka__built_events"],
        "pollingTables": 1,
        "exceptionTables": 0,
        "stuckConsumers": [],
    }
    assert page.goto(base_url, wait_until="networkidle") is not None
    expect(page.get_by_text(test_case.expected_not_built_text, exact=True)).to_be_visible()
    expect(page.get_by_text(test_case.expected_live_polling_text, exact=True)).to_be_visible()
    expect(page.get_by_text(test_case.excluded_error_text, exact=True)).to_have_count(0)
    assert page_errors == []
    assert failed_requests == []


if __name__ == "__main__":
    pytest.main([__file__, "-vv"])
