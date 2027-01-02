"""The Plan page reads commands as the terminal does: its table holds `sqt`'s own reading."""

import argparse
import json

import pytest

from sqltide._native import parse_cli_arguments
from tests.unit.src.sqltide.cli._test_types import (
    PlanPageCommandTestCase,
    PlanPageRefusedCommandTestCase,
)
from tests.unit.src.sqltide.cli.helpers import (
    plan_page_refused_commands,
    plan_page_taken_commands,
)


@pytest.mark.parametrize(
    "test_case",
    [
        PlanPageCommandTestCase(description=" ".join(argv), argv=argv, expected_reading=reading)
        for argv, reading in plan_page_taken_commands()
    ],
    ids=lambda case: case.description,
)
def test_given_plan_page_command_when_parsing_then_recorded_reading_holds(
    test_case: PlanPageCommandTestCase,
) -> None:
    # Given: A command the Plan page's table records as taken by the terminal.
    # When: `sqt` parses it.
    parsed: argparse.Namespace = parse_cli_arguments(list(test_case.argv))

    # Then: Every recorded option holds the recorded value.
    recorded: dict[str, object] = {
        name: getattr(parsed, name) for name in test_case.expected_reading
    }
    actual_reading: dict[str, object] = json.loads(json.dumps(recorded, default=str))
    assert actual_reading == test_case.expected_reading


@pytest.mark.parametrize(
    "test_case",
    [
        PlanPageRefusedCommandTestCase(description=" ".join(argv), argv=argv, expected_exit_code=2)
        for argv in plan_page_refused_commands()
    ],
    ids=lambda case: case.description,
)
def test_given_plan_page_command_when_parser_refuses_then_table_records_refusal(
    test_case: PlanPageRefusedCommandTestCase,
) -> None:
    # Given: A command the Plan page's table records as refused by the terminal.
    # When: `sqt` parses it.
    with pytest.raises(SystemExit) as raised:
        parse_cli_arguments(list(test_case.argv))

    # Then: It ends with a usage error.
    assert raised.value.code == test_case.expected_exit_code
