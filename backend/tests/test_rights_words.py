"""The Rights cards in the languages the whole app is in."""
import os
import re
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from rights_topics_data import TOPICS, localize_topic  # noqa: E402
from services.lang_text import LANGUAGES  # noqa: E402

# The same places as HELD_POINTS in frontend/src/rightsTopics.ts.
HELD = {("arrest", 3), ("fir", 1), ("fir", 2)}
BY_WORDS = [code for code in LANGUAGES if code != "mr"]


@pytest.mark.parametrize("lang", LANGUAGES)
def test_every_card_is_in_the_language_with_the_same_points_in_order(lang):
    for topic in TOPICS:
        card = localize_topic(topic, lang)
        assert card["localized"] is True and card["fallback_notice"] is None
        assert card["title"] != topic["title"] and card["summary"] != topic["summary"]
        assert len(card["points"]) == len(topic["points"])
        assert card["citations"] == topic["citations"]


@pytest.mark.parametrize("lang", BY_WORDS)
def test_numbers_stay_the_same_and_only_the_held_points_are_english(lang):
    for topic in TOPICS:
        for i, (en, out) in enumerate(zip(topic["points"], localize_topic(topic, lang)["points"])):
            held = (topic["id"], i) in HELD
            assert (en == out) is held, f"{lang} {topic['id']} {i}: {out}"
            assert sorted(re.findall(r"\d+", en)) == sorted(re.findall(r"\d+", out)), f"{lang}: {out}"


def test_a_language_we_do_not_have_still_says_so():
    card = localize_topic(TOPICS[0], "pa")
    assert card["localized"] is False and card["fallback_notice"]
    assert card["points"] == TOPICS[0]["points"]
