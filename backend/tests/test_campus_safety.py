"""Campus safety: every state has an answer, and only the asked state is sent."""
import json
from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient

from api import campus_router as C
from states import STATE_BY_CODE

app = FastAPI()
app.include_router(C.router, prefix="/api")
api = TestClient(app)


def test_the_app_and_the_server_carry_the_same_file():
    app_copy = Path(__file__).resolve().parents[2] / "frontend" / "src" / "campus" / "states.json"
    assert json.loads(app_copy.read_text(encoding="utf-8")) == C.DATA


def test_every_state_and_only_that_state():
    assert set(C.DATA["states"]) == set(STATE_BY_CODE)
    for code in STATE_BY_CODE:
        r = api.get(f"/api/campus/states/{code.lower()}")
        assert r.status_code == 200 and r.json() == {
            "state": code, "checked_on": C.DATA["checked_on"], "info": C.DATA["states"][code]}
    assert api.get("/api/campus/states/XX").status_code == 404
