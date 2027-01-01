"""The version printed at the top of the Terms is the version we record."""
from legal import TERMS_AND_CONDITIONS, TERMS_VERSION


def test_printed_version_matches_recorded_version():
    assert f"\nVersion {TERMS_VERSION} · Effective: " in TERMS_AND_CONDITIONS
