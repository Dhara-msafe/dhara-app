"""17 Dec 2026: v3 templates were never created in WhatsApp Manager, so every
alert first got a Meta "template does not exist" refusal. send_first now skips
v3 unless WHATSAPP_TRY_V3 is on, and skips any template Meta says is missing."""
import asyncio

from services import whatsapp as wa


def _run(choices, monkeypatch, results):
    tried = []

    async def fake_send_template(*, to_phone, template, params, link_id=None,
                                 alert_type=None, button_params=None):
        tried.append(template)
        return results.get(template, {"status": "sent"})

    monkeypatch.setattr(wa, "send_template", fake_send_template)
    res = asyncio.run(wa.send_first(to_phone="+919000000001", choices=choices))
    return tried, res


CHOICES = [("dhara_help_requested_v3", ["a"], ["t"]),
           ("dhara_help_requested_v2", ["a"], None),
           ("dhara_help_requested", ["a"], None)]


def test_v3_skipped_by_default(monkeypatch):
    monkeypatch.delenv("WHATSAPP_TRY_V3", raising=False)
    wa._MISSING_TEMPLATES.clear()
    tried, res = _run(CHOICES, monkeypatch, {})
    assert tried == ["dhara_help_requested_v2"]
    assert res["status"] == "sent"


def test_v3_tried_when_switched_on(monkeypatch):
    monkeypatch.setenv("WHATSAPP_TRY_V3", "true")
    wa._MISSING_TEMPLATES.clear()
    tried, _ = _run(CHOICES, monkeypatch, {})
    assert tried == ["dhara_help_requested_v3"]


def test_missing_template_remembered(monkeypatch):
    monkeypatch.setenv("WHATSAPP_TRY_V3", "true")
    wa._MISSING_TEMPLATES.clear()
    missing = {"dhara_help_requested_v3": {"status": "failed", "http": 404, "error_code": 132001}}
    tried, res = _run(CHOICES, monkeypatch, missing)
    assert tried == ["dhara_help_requested_v3", "dhara_help_requested_v2"]
    assert res["status"] == "sent"
    tried2, _ = _run(CHOICES, monkeypatch, missing)
    assert tried2 == ["dhara_help_requested_v2"]
    wa._MISSING_TEMPLATES.clear()


def test_other_failures_not_remembered(monkeypatch):
    monkeypatch.setenv("WHATSAPP_TRY_V3", "true")
    wa._MISSING_TEMPLATES.clear()
    flaky = {"dhara_help_requested_v3": {"status": "failed", "http": 500, "error_code": 131000}}
    _run(CHOICES, monkeypatch, flaky)
    assert "dhara_help_requested_v3" not in wa._MISSING_TEMPLATES
