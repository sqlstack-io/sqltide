from pathlib import Path

import pytest

from sqltide._native import render_sql_test_results
from sqltide.executor.testing.models import SqlTestExecutionResult
from tests.unit.src.sqltide.cli.test._helpers._test_types import (
    RenderSqlTestResultsTestCase,
)
from tests.unit.src.sqltide.cli.test._helpers.helpers import build_render_sql_test_results


@pytest.mark.parametrize(
    "test_case",
    [
        RenderSqlTestResultsTestCase(
            description="renders side by side diff for keyed row changes",
            verbose=False,
            expected_fragments=(
                "✗ order_items   line total computes correctly\n"
                "  --> tests/order_events/test_line_total.sql",
                "diff (1 row differs):",
                "columns: order_id, line_total",
                "row  state     order_id  line_total",
                "1    expected  ord_001   25.0",
                "1    actual    ord_001   20.0",
                "✗ Tests failed  0 passed, 1 failed",
                "Rerun the failure:\n  sqt test tests/order_events/test_line_total.sql",
            ),
        ),
        RenderSqlTestResultsTestCase(
            description=(
                "renders aligned missing and unexpected tables when rows do not share a key"
            ),
            verbose=False,
            expected_fragments=(
                "missing rows (1):",
                "columns: order_id, line_total, region",
                "order_id  line_total  region",
                "ord_001   25.0        us-east",
                "unexpected rows (1):",
                "ord_004   99.0        ap-south",
            ),
        ),
        RenderSqlTestResultsTestCase(
            description="truncates long sections when not verbose",
            verbose=False,
            expected_fragments=(
                "unexpected rows (12, showing first 10):",
                "(2 more rows not shown, run with --verbose to see all)",
            ),
        ),
        RenderSqlTestResultsTestCase(
            description="renders all rows when verbose",
            verbose=True,
            expected_fragments=(
                "unexpected rows (12):",
                "ord_011",
                "ord_012",
            ),
        ),
        RenderSqlTestResultsTestCase(
            description="renders blank lines between failed multi target sections",
            verbose=False,
            expected_fragments=(
                "target: order_items\n  diff (1 row differs):",
                "\n\n  target: daily_revenue\n  diff (1 row differs):",
            ),
        ),
        RenderSqlTestResultsTestCase(
            description="says failures when one file has two failing tests",
            verbose=False,
            expected_fragments=(
                "✗ Tests failed  0 passed, 2 failed",
                "Rerun the failures:\n  sqt test tests/order_events/test_line_total.sql",
            ),
        ),
        RenderSqlTestResultsTestCase(
            description="renders a warehouse execution error without target diffs",
            verbose=False,
            expected_fragments=(
                (
                    "✗ execution   tests/order_events/test_broken.sql\n"
                    "  error: warehouse rejected test SQL"
                ),
                "error: warehouse rejected test SQL",
                "✗ Tests failed  0 passed, 1 error",
            ),
        ),
    ],
    ids=lambda case: case.description,
)
def test_given_sql_test_results_when_rendering_then_it_returns_expected_sections(
    test_case: RenderSqlTestResultsTestCase,
) -> None:
    results: tuple[SqlTestExecutionResult, ...] = build_render_sql_test_results(
        test_case.description
    )

    rendered: str = render_sql_test_results(
        results=results,
        project_dir=Path("/project"),
        verbose=test_case.verbose,
    )

    expected_fragment: str
    for expected_fragment in test_case.expected_fragments:
        assert expected_fragment in rendered
