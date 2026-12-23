"""Android Chrome keyboard on the web app (23 Dec 2026): the page must shrink
above the keyboard (interactive-widget=resizes-content), so the Ask header stays
on screen and the typing bar sits on the keyboard."""
import pathlib
import re

SERVER = pathlib.Path(__file__).resolve().parents[1] / "server.py"


def test_viewport_resizes_content_with_keyboard():
    src = SERVER.read_text(encoding="utf-8")
    m = re.search(r"_WEBAPP_VIEWPORT_NEW = '(.+)'", src)
    assert m, "viewport constant missing"
    vp = m.group(1)
    assert "interactive-widget=resizes-content" in vp
    # Earlier rules kept: no zoom on tap, draw under the status bar.
    assert "maximum-scale=1" in vp and "viewport-fit=cover" in vp
