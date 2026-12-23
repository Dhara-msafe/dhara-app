"""The IPC/CrPC/Evidence Act lookup data must agree with the official Acts.

The list was once generated from memory and more than half of it pointed at the
wrong section. These checks compare every row with the section headings of the
BNS, BNSS and BSA in corpus_seed, so a wrong number cannot return unnoticed.
Offline: reads two files in the repository.
"""
import difflib
import gzip
import json
import re
from pathlib import Path

import pytest

import corpus_db

BACKEND = Path(__file__).resolve().parent.parent
ACTS = {"BNS": "Nyaya Sanhita", "BNSS": "Nagarik Suraksha", "BSA": "Sakshya Adhiniyam"}
TABLES = [
    ("ipc_complete_mapping", "BNS", "bns", "offence", "ipc_section"),
    ("crpc_to_bnss_mapping", "BNSS", "bnss", "procedure", "crpc_section"),
    ("evidence_act_to_bsa_mapping", "BSA", "bsa", "provision", "evidence_act_section"),
    ("new_bns_offences_no_ipc_equivalent", "BNS", "bns", "offence", None),
    ("new_bnss_sections", "BNSS", "bnss", "procedure", None),
    ("new_bsa_sections", "BSA", "bsa", "provision", None),
]


@pytest.fixture(scope="module")
def data():
    return json.loads((BACKEND / "ipc_bns_mapping.json").read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def official():
    acts = {act: {} for act in ACTS}
    with gzip.open(BACKEND / "corpus_seed" / "legal_sections.jsonl.gz", "rt", encoding="utf-8") as f:
        for line in f:
            row = json.loads(line)
            for act, name in ACTS.items():
                if name in row["act_name"]:
                    acts[act][str(row["section_number"])] = row
    assert {a: len(s) for a, s in acts.items()} == {"BNS": 358, "BNSS": 531, "BSA": 170}
    return acts


def test_every_section_of_the_new_acts_is_covered(data, official):
    for act, prefix in (("BNS", "bns"), ("BNSS", "bnss"), ("BSA", "bsa")):
        covered = {
            e[f"{prefix}_section"]
            for table, a, _, _, _ in TABLES if a == act for e in data[table]
        }
        assert covered == set(official[act])


def test_cited_subsections_exist_in_the_act(data, official):
    for table, act, prefix, _, _ in TABLES:
        for e in data[table]:
            text = official[act][e[f"{prefix}_section"]]["section_text"]
            for part in re.findall(r"\(\w+\)", e.get(f"{prefix}_subsection", "")):
                assert part in text, f"{act} {e[f'{prefix}_section']} has no {part}"


def _words(text):
    skip = {"of", "the", "to", "a", "in", "for", "or", "and", "by", "with", "etc",
            "be", "is", "punishment", "offence", "person"}
    return {w[:5] for w in re.findall(r"[a-z]+", text.lower()) if w not in skip}


def test_titles_belong_to_the_section_they_point_at(data, official):
    """Each row's title must share wording with its new section.

    The bar is low because one new section can absorb a dozen old ones (BNS 179
    replaced every offence of passing on a counterfeit coin)."""
    unrelated = []
    for table, act, prefix, title_key, old_key in TABLES:
        for e in data[table]:
            row = official[act][e[f"{prefix}_section"]]
            title = e[title_key]
            words = _words(title)
            shared = words & _words(row["section_heading"] + " " + row["section_text"])
            close = difflib.SequenceMatcher(None, title.lower(), row["section_heading"].lower()).ratio()
            if words and len(shared) / len(words) < 0.25 and close < 0.6:
                unrelated.append((table, e.get(old_key), e[f"{prefix}_section"], title))
    # Section 1(5) carries this rule but its heading and words differ entirely.
    allowed = ("ipc_complete_mapping", "4", "1", "Extension of Code to extra-territorial offences")
    assert [u for u in unrelated if u != allowed] == []


@pytest.mark.parametrize("old,new", [
    ("302", "103(1)"), ("304A", "106(1)"), ("304B", "80"), ("307", "109"),
    ("354", "74"), ("376", "64"), ("279", "281"), ("294", "296"), ("379", "303(2)"),
    ("406", "316(2)"), ("420", "318(4)"), ("471", "340(2)"), ("498A", "85"),
    ("509", "79"), ("388", "308(7)"), ("389", "308(6)"),
])
def test_common_sections(data, old, new):
    found = {
        e["bns_section"] + e.get("bns_subsection", "")
        for e in data["ipc_complete_mapping"] if e["ipc_section"] == old
    }
    assert new in found


# Sections repealed or left out long before the new Acts, so no table lists them.
GONE_EARLIER = {
    "IPC": {13, 15, 16, 56, 58, 59, 61, 62, 161, 162, 163, 164, 165, 226, 478, 480, 490, 492},
    "CrPC": set(),
    "Evidence Act": {2},
}


@pytest.mark.parametrize("act,last,table,deleted,key", [
    ("IPC", 511, "ipc_complete_mapping", "deleted_ipc_sections", "ipc_section"),
    ("CrPC", 484, "crpc_to_bnss_mapping", "deleted_crpc_sections", "crpc_section"),
    ("Evidence Act", 167, "evidence_act_to_bsa_mapping", "deleted_evidence_act_sections", "evidence_act_section"),
])
def test_every_old_section_is_accounted_for(data, act, last, table, deleted, key):
    listed = {e[key].split("(")[0] for e in data[table] + data[deleted]}
    assert {n for n in range(1, last + 1) if str(n) not in listed} == GONE_EARLIER[act]


@pytest.mark.parametrize("table,new,prefix,last", [
    ("ipc_complete_mapping", "new_bns_offences_no_ipc_equivalent", "bns", 358),
    ("crpc_to_bnss_mapping", "new_bnss_sections", "bnss", 531),
    ("evidence_act_to_bsa_mapping", "new_bsa_sections", "bsa", 170),
])
def test_every_new_section_is_accounted_for(data, table, new, prefix, last):
    listed = {e[f"{prefix}_section"] for e in data[table] + data[new]}
    assert listed == {str(n) for n in range(1, last + 1)}


def test_titles_are_whole(data):
    """Titles cut off at a line break in the source table end mid-phrase."""
    cut = re.compile(r"(?i)^or |\b(and|or|of|to|with|by|the|under|section|intent|grave|punishable)$|[\[\]]")
    whole = {"171", "214", "322"}  # these three really do end that way
    for table, _, _, title_key, old_key in TABLES:
        assert [(e[old_key], e[title_key]) for e in data[table]
                if cut.search(e[title_key]) and e[old_key] not in whole] == []


def test_nothing_claims_to_be_reviewed(data):
    for table, *_ in TABLES:
        assert not any(e.get("verified") or e.get("reviewed_by") for e in data[table])


def test_ask_does_not_take_a_bnss_number_for_a_bns_one():
    # BNS stops at 358; BNSS has a 376. "BNS 376" is the old IPC number.
    result = corpus_db.check_bns_family_identifier("376", "BNS")
    assert result["confirmed_existing"] is False
    assert result["ipc_origin_hypothesis"]["bns_section"] == "64"
    assert corpus_db.check_bns_family_identifier("376", "BNSS")["confirmed_existing"] is True
