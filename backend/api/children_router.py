"""Children: state commission numbers and state differences in the law.

data/children_states.json is the checked copy, the same file the app carries
(frontend/src/children/states.json). It lists only states that have something
of their own. When a number or a law changes, change both files and
`checked_on`: apps already installed take the newer one.
"""
import json
from pathlib import Path

from fastapi import APIRouter, Response

router = APIRouter()

DATA = json.loads((Path(__file__).resolve().parent.parent / "data" / "children_states.json").read_text(encoding="utf-8"))


@router.get("/children/states")
async def children_states(response: Response):
    response.headers["Cache-Control"] = "public, max-age=3600"
    return DATA
