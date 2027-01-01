"""Children: the app and the server carry the same facts, and the server sends them."""
import json
from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient

from api import children_router as C
from states import STATE_BY_CODE

app = FastAPI()
app.include_router(C.router, prefix="/api")


def test_the_app_and_the_server_carry_the_same_file():
    app_copy = Path(__file__).resolve().parents[2] / "frontend" / "src" / "children" / "states.json"
    assert json.loads(app_copy.read_text(encoding="utf-8")) == C.DATA


def test_the_server_sends_it():
    r = TestClient(app).get("/api/children/states")
    assert r.status_code == 200 and r.json() == C.DATA
    assert set(C.DATA["states"]) <= set(STATE_BY_CODE)
