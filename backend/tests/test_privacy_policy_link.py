"""The app opens /privacy-policy on our server. The server shows the policy
itself, or sends people on when the page moves to the website."""
import asyncio
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parents[2]
SRC = (ROOT / "backend/server.py").read_text(encoding="utf-8")


def _open(page):
    """Run the real route function without starting the whole server."""
    route = SRC[SRC.index("async def _privacy_policy"):SRC.index('@app.get("/.well-known/assetlinks.json"')]
    env = {"Path": pathlib.Path, "__file__": str(ROOT / "backend/server.py"), "PRIVACY_POLICY_PAGE": page}
    exec(route, env)
    return asyncio.run(env["_privacy_policy"]())


def test_shows_our_own_page():
    r = _open("")
    assert r.status_code == 200 and r.media_type == "text/html" and pathlib.Path(r.path).is_file()


def test_sends_people_on_when_the_page_moves():
    r = _open("https://example.org/privacy.html")
    assert r.status_code == 302 and r.headers["location"] == "https://example.org/privacy.html"


def test_not_swallowed_by_the_web_app():
    assert re.search(r"^PRIVACY_POLICY_PAGE = ", SRC, re.M) and re.search(r"^from pathlib import .*Path", SRC, re.M)
    assert SRC.index('@app.get("/privacy-policy"') < SRC.index('@app.get("/{web_path:path}"')


def test_page_is_finished():
    page = (ROOT / "backend/privacy_policy.html").read_text(encoding="utf-8")
    assert "<h1>DHARA Privacy Policy</h1>" in page
    assert "Calviltech Digital Solutions Private Limited" in page and "MSafe" not in page
    assert not re.search(r"<mark|draft preview|to confirm|\[[a-z0-9]", re.sub(r"<(style|script)>.*?</\1>", "", page, flags=re.S), re.I)


def test_page_pictures_are_really_served():
    """The server answers unknown addresses with the web app's own page, so a
    wrong picture address still gives 200. Check the files themselves."""
    page = (ROOT / "backend/privacy_policy.html").read_text(encoding="utf-8")
    listed = SRC[SRC.index("_WEBAPP_FILES"):SRC.index("def _webapp_file")]
    pictures = set(re.findall(r'(?:src|href)="(/[^"]+\.png)"', page))
    assert pictures
    for url in pictures:
        name = url.removeprefix("/webapp/")
        assert url.startswith("/webapp/") and f'"{name}"' in listed
        assert (ROOT / "backend/webapp" / name).is_file()


def test_app_uses_the_server_link():
    ts = (ROOT / "frontend/src/operatorIdentity.ts").read_text(encoding="utf-8")
    assert "privacyPolicyUrl = 'https://api.askdhara.in/privacy-policy'" in ts
