"""Shared assertions: a journey has NO public web link.

The trusted circle follows a journey only through app alerts, WhatsApp and
the per-person live page (/api/guardian/live/{token}). Anyone opening
/api/journey/status/{token} in a browser gets nothing: no page, no name, no
destination, no status and no location.
"""
import os

import requests

FORBIDDEN = (
    "Journey in progress", "Arrived safely", "Last known area", "Sharing turned off",
    "L.marker", "L.circle", "leaflet", "tile.openstreetmap", "maps.googleapis.com",
)


def direct_origin(base_url: str) -> str:
    """Talk to the backend directly when the runner can reach it (the public
    host can inject per-request scripts that break byte comparisons)."""
    direct = os.environ.get("BACKEND_DIRECT_URL", "http://localhost:8001")
    try:
        if requests.get(f"{direct}/api/health", timeout=3).status_code == 200:
            return direct
    except requests.RequestException:
        pass
    return base_url


def assert_no_public_link(base_url: str, token: str, *extra_forbidden: str) -> None:
    page = requests.get(f"{direct_origin(base_url)}/api/journey/status/{token}")
    assert page.status_code in (404, 405), page.status_code
    assert token not in page.text
    low = page.text.lower()
    for s in (*FORBIDDEN, *extra_forbidden):
        assert s.lower() not in low, f"journey link leaked {s!r}"
