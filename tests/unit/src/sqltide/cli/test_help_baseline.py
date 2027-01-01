import hashlib

import pytest
from _pytest.capture import CaptureFixture

from sqltide._native import parse_cli_arguments
from tests.unit.src.sqltide.cli._test_types import CliHelpBaselineTestCase


@pytest.mark.parametrize(
    "test_case",
    [
        CliHelpBaselineTestCase(
            description="captures root help",
            argv=("--help",),
            expected_sha256="0f958a0704f3fcd2e684d9ac738c547d0785cc4be3aefe90d8291306b78de0ae",
        ),
        CliHelpBaselineTestCase(
            description="captures admin help",
            argv=("admin", "--help"),
            expected_sha256="8a71117b230ad9c2a0920d0c264609cd1d5267da2945f3421206b73e00ebb46d",
        ),
        CliHelpBaselineTestCase(
            description="captures dev help",
            argv=("dev", "--help"),
            expected_sha256="1fbb6dcf6d60feb07172716a967c5b76af3eb337ac5d119bada0417272e2a465",
        ),
        CliHelpBaselineTestCase(
            description="captures discover help",
            argv=("discover", "--help"),
            expected_sha256="fc62285870658e3c07929e18a8661a97167273d634fe3b78a5ce1d19ea2ea764",
        ),
        CliHelpBaselineTestCase(
            description="captures compile help",
            argv=("compile", "--help"),
            expected_sha256="9c5cd8fabbce21a79a995a229e9733582a9b0d1670413d0d8bcfb06984c34051",
        ),
        CliHelpBaselineTestCase(
            description="captures test help",
            argv=("test", "--help"),
            expected_sha256="e4afc96528cddadbbc771225caf6eff62678c8f36edd33d68696739c606d5538",
        ),
        CliHelpBaselineTestCase(
            description="captures plan help",
            argv=("plan", "--help"),
            expected_sha256="834fcb0306946791098081a2fc88fb2ee2108b9eb23d1ef291388348c000fb23",
        ),
        CliHelpBaselineTestCase(
            description="captures build help",
            argv=("build", "--help"),
            expected_sha256="384ed27a640271d626939f6c0dca69046758bed9e9e6f56f32639cca2e35876c",
        ),
        CliHelpBaselineTestCase(
            description="captures destroy help",
            argv=("destroy", "--help"),
            expected_sha256="fe2be29e7b30d73cc3e228e73b834dd4c60bdef6d9187cdf497299754a880003",
        ),
        CliHelpBaselineTestCase(
            description="captures reset target help",
            argv=("reset-target", "--help"),
            expected_sha256="8f34601d874163d6a4ea86aab6ba7243af063c2e89d92d461ffe6189b0ba7b7f",
        ),
        CliHelpBaselineTestCase(
            description="captures audit help",
            argv=("audit", "--help"),
            expected_sha256="b029b637f36ad07a3aa9854798387d36143d66ce3e94d0483fec16eda42b4e46",
        ),
        CliHelpBaselineTestCase(
            description="captures deployment help",
            argv=("deployment", "--help"),
            expected_sha256="0fd919a9d6e2daaacea62602777b3467673b0b76ca8dde40416b85ed1dc58b4f",
        ),
        CliHelpBaselineTestCase(
            description="captures deployment list help",
            argv=("deployment", "list", "--help"),
            expected_sha256="57c2b724a171c0e7a75cb9c1a0ac0a23784fba5998b003a5a6381c9ee80d864c",
        ),
        CliHelpBaselineTestCase(
            description="captures deployment show help",
            argv=("deployment", "show", "--help"),
            expected_sha256="d89034d83ae58eaf099a627cb57714593bccc71afa56ea153ff2d96150150b6d",
        ),
        CliHelpBaselineTestCase(
            description="captures deployment audit help",
            argv=("deployment", "audit", "--help"),
            expected_sha256="c983dc5b8a6518a07e9a6c39f88c9ea8ff45170992d4a518aadf750c3a023559",
        ),
        CliHelpBaselineTestCase(
            description="captures deployment promote help",
            argv=("deployment", "promote", "--help"),
            expected_sha256="67b1a4f34878eb64992cb1bf9f9c9802bccd5244ec7ce8b862ee94e7b9c4d1e2",
        ),
        CliHelpBaselineTestCase(
            description="captures deployment diff help",
            argv=("deployment", "diff", "--help"),
            expected_sha256="a55cb97fcdc0c0bff5d3ef9580cc699877bb5aee8bc8f485070c3de7173ea576",
        ),
        CliHelpBaselineTestCase(
            description="captures deployment rollback help",
            argv=("deployment", "rollback", "--help"),
            expected_sha256="cda5976ebc45f2711b82c04a906960c70607e4d88a509650b38e24d7d7461f1b",
        ),
        CliHelpBaselineTestCase(
            description="captures reconcile help",
            argv=("reconcile", "--help"),
            expected_sha256="6c80170f2543f054606c02f2f1b9ea28f92fe953f818ff03020d786e4fb60aaa",
        ),
        CliHelpBaselineTestCase(
            description="captures rename-project help",
            argv=("rename-project", "--help"),
            expected_sha256="e5ed515f1e543aa5a750757a63811df4e532d6bc90c21d6ea7e50da214d80d84",
        ),
        CliHelpBaselineTestCase(
            description="captures janitor help",
            argv=("janitor", "--help"),
            expected_sha256="04e582aeabaca4a8f954c7aa2411d1c173fb6216cb7498a26bf44209731f3fb6",
        ),
        CliHelpBaselineTestCase(
            description="captures doctor help",
            argv=("doctor", "--help"),
            expected_sha256="a1c647313e2d4c134a4c965612d99351aaf87855ea2051cf3680325449d6e82b",
        ),
        CliHelpBaselineTestCase(
            description="captures repair help",
            argv=("repair", "--help"),
            expected_sha256="bb206d55a81b9b52be02307f16b233c74fe2c88650cff7f3394f1c7f92ee6192",
        ),
        CliHelpBaselineTestCase(
            description="captures repair active-view help",
            argv=("repair", "active-view", "--help"),
            expected_sha256="025985f98996c955b07caa9106890ae17310dc4a3c59370d69bb8c481b2bbd2f",
        ),
        CliHelpBaselineTestCase(
            description="captures lint help",
            argv=("lint", "--help"),
            expected_sha256="e81f91cc51cd29af010e245fc0a72aaad46ddbc4943a2d2e3b8049524a55a967",
        ),
        CliHelpBaselineTestCase(
            description="captures format help",
            argv=("format", "--help"),
            expected_sha256="76b213bb0b69bc73038610e0bf50682cf706c7283d8bf292476bf198881c7edc",
        ),
    ],
    ids=lambda case: case.description,
)
def test_given_slice_zero_command_when_rendering_help_then_matches_baseline(
    test_case: CliHelpBaselineTestCase,
    capsys: CaptureFixture[str],
) -> None:
    with pytest.raises(SystemExit):
        parse_cli_arguments(list(test_case.argv))
    captured_output: str = capsys.readouterr().out
    actual_sha256: str = hashlib.sha256(captured_output.encode("utf-8")).hexdigest()

    assert actual_sha256 == test_case.expected_sha256
