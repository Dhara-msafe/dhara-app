"""Web tracking line area name (7 Dec 2026): /api/geocode/reverse.

Isolated: the OSM call is replaced; no network."""
import os
import sys
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import api.geocode_router as g

USER = {"id": "u1"}


def test_area_label_prefers_neighbourhood_and_city():
    assert g.area_label({"suburb": "Gachibowli", "city": "Hyderabad"}) == "Gachibowli, Hyderabad"
    assert g.area_label({"neighbourhood": "Hanamkonda", "suburb": "X", "city": "Warangal"}) == "Hanamkonda, Warangal"
    assert g.area_label({"city": "Pune"}) == "Pune"
    assert g.area_label({}) == ""


def _client(json_body):
    resp = MagicMock(); resp.json.return_value = json_body; resp.raise_for_status = MagicMock()
    client = MagicMock(); client.get = AsyncMock(return_value=resp)
    cm = MagicMock(); cm.__aenter__ = AsyncMock(return_value=client); cm.__aexit__ = AsyncMock(return_value=False)
    return cm, client


@pytest.mark.asyncio
async def test_reverse_caches_on_a_small_grid():
    g._reverse_cache.clear()
    g._last_request_time = 0.0
    cm, client = _client({"address": {"suburb": "Gachibowli", "city": "Hyderabad"}})
    with patch.object(g.httpx, "AsyncClient", return_value=cm):
        a = await g.geocode_reverse(lat=17.44012, lng=78.34891, user=USER)
        b = await g.geocode_reverse(lat=17.44031, lng=78.34905, user=USER)   # ~25 m away
    assert a == b == {"area": "Gachibowli, Hyderabad"}
    assert client.get.await_count == 1


@pytest.mark.asyncio
async def test_reverse_upstream_failure_returns_empty_not_error():
    g._reverse_cache.clear()
    g._last_request_time = 0.0
    cm = MagicMock(); cm.__aenter__ = AsyncMock(side_effect=RuntimeError("down")); cm.__aexit__ = AsyncMock(return_value=False)
    with patch.object(g.httpx, "AsyncClient", return_value=cm):
        assert await g.geocode_reverse(lat=1.0, lng=2.0, user=USER) == {"area": ""}
