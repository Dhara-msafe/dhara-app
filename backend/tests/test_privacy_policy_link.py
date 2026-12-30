"""The app opens /privacy-policy on our server, which sends people on to the
current page, so the page can move without a new app version."""
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parents[2]


def test_link_redirects_and_is_not_swallowed_by_the_web_app():
    src = (ROOT / "backend/server.py").read_text(encoding="utf-8")
    page = re.search(r'^PRIVACY_POLICY_PAGE = "(.+)"', src, re.M).group(1)
    assert page.startswith("https://") and not page.endswith(".pdf")
    route = src.index('@app.get("/privacy-policy"')
    assert route < src.index('@app.get("/{web_path:path}"')
    assert "status_code=302" in src[route:route + 400]


def test_app_uses_the_server_link():
    ts = (ROOT / "frontend/src/operatorIdentity.ts").read_text(encoding="utf-8")
    assert "privacyPolicyUrl = 'https://api.askdhara.in/privacy-policy'" in ts
