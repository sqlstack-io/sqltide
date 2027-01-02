from pathlib import Path

import pytest
from playwright.sync_api import (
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
    PlanSourceRecreationBrowserE2ETestCase,
)
from tests.e2e.src.sqltide.dev_server.helpers import (
    SOURCE_RECREATION,
    SOURCE_RECREATION_MESSAGE,
    build_source_recreation_plan_payload,
)


@pytest.mark.e2e
@pytest.mark.browser
@pytest.mark.parametrize(
    "test_case",
    [
        PlanSourceRecreationBrowserE2ETestCase(
            description="a structured recreation is a change, not a planner warning",
            source_recreations=(SOURCE_RECREATION,),
            expected_section_count=1,
            expected_section_fragments=(
                "Sources recreated",
                "recreates kafka__orders and mv__orders",
                "keeps raw__orders and its rows",
                "Kafka settings changed: kafka_topic_list, kafka_max_block_size",
                "rebuilds pipeline:pl__moving_events; pl__order_audit keep reading raw__orders",
            ),
            expected_warning_count=0,
        ),
        PlanSourceRecreationBrowserE2ETestCase(
            description="an older server's recreation warning stays visible",
            source_recreations=(),
            expected_section_count=0,
            expected_section_fragments=(),
            expected_warning_count=1,
        ),
    ],
    ids=lambda case: case.description,
)
def test_given_planned_source_recreation_when_viewing_plan_then_it_is_listed_as_a_change(
    test_case: PlanSourceRecreationBrowserE2ETestCase,
    running_disconnected_browser_server: tuple[str, Path, Path],
    browser_diagnostics: tuple[list[ConsoleMessage], list[Error], list[Request], list[Response]],
    page: Page,
) -> None:
    base_url, _project_dir, _log_path = running_disconnected_browser_server
    _console_messages, page_errors, _failed_requests, _responses = browser_diagnostics
    payload: dict[str, object] = build_source_recreation_plan_payload(
        source_recreations=list(test_case.source_recreations)
    )

    def fulfill_plan(route: Route) -> None:
        route.fulfill(json=payload)

    page.route("**/api/plan?*", fulfill_plan)
    page.route("**/api/plan", fulfill_plan)

    # The address names the group to open; a plan without that group opens its first one.
    assert (
        page.goto(
            f"{base_url}/plan?cmd=sqt%20build%20--changed&section=sources",
            wait_until="domcontentloaded",
        )
        is not None
    )
    expect(page.get_by_test_id("plan-build-mode")).to_have_text("Direct", timeout=30_000)
    index: Locator = page.get_by_role("navigation", name="Plan sections")
    section: Locator = page.locator('section.pane[data-section="sources"]')
    expect(section).to_have_count(test_case.expected_section_count)
    for fragment in test_case.expected_section_fragments:
        expect(section).to_contain_text(fragment)

    index.locator('[data-section="changes"]').click()
    changes: Locator = page.locator('section.pane[data-section="changes"]')
    expect(changes.get_by_role("link", name="moving_orders", exact=True)).to_be_visible()
    expect(changes).to_contain_text(
        "query changed; its source's settings changed · recreate tbl__moving_orders, no replay"
    )
    changes.get_by_role("button", name="diff", exact=True).click()
    expect(changes.locator("pre.diff span.add")).to_have_text("+FROM orders WHERE order_id > 0")
    expect(changes.locator("pre.diff span.del")).to_have_text("-FROM orders")

    warnings: Locator = index.locator('[data-section="warnings"]')
    expect(warnings).to_have_count(test_case.expected_warning_count)
    for entry in warnings.all():
        entry.click()
    for opener in page.get_by_role("button", name="show", exact=True).all():
        opener.click()
    listed: Locator = page.locator('section.pane[data-section="warnings"] li')
    expect(listed.filter(has_text=SOURCE_RECREATION_MESSAGE)).to_have_count(
        test_case.expected_warning_count
    )
    assert page_errors == []
