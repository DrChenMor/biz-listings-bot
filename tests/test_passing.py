"""What counts as Tom passing on a business: one list of words and one list of cases, for the agents and the website."""
import json
from pathlib import Path

import pytest

from bizbot.broker.passing import says_pass

HERE = Path(__file__).parent
CASES = json.loads((HERE / "passing_cases.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("text", CASES["yes"])
def test_tom_is_passing(text):
    assert says_pass(text)


@pytest.mark.parametrize("text", CASES["no"])
def test_tom_is_not_passing(text):
    assert not says_pass(text)


def test_the_website_reads_the_same_words():
    root = HERE.parent
    assert (root / "bizbot/broker/passing.json").read_text() == (root / "web/lib/passing.json").read_text()
