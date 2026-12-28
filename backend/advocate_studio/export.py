"""The files an advocate downloads: the matter bundle and a handover pack."""
from __future__ import annotations

import csv
import io
import json
import re
import zipfile
from datetime import datetime, timedelta

from advocate_studio import workspace as w
from advocate_studio.case_law import CREDIT
from advocate_studio.reading import nice_date, sha

FORMAT = "DHARA matter preparation v1"


def status_line(ws: dict) -> str:
    if w.review_state(ws)["current"] and not w.blockers(ws):
        r = ws["review"]
        return f"INTERNALLY REVIEWED by {r['by_name']} on {nice_date(r['at'][:10])}, with the gaps listed. Not for filing."
    return "WORKING COPY. Not reviewed. Not for filing."


def memo_docx(title: str, status: str, text: str) -> bytes:
    from docx import Document
    from docx.shared import Cm, Pt

    doc = Document()
    section = doc.sections[0]
    section.page_width, section.page_height = Cm(21), Cm(29.7)
    section.left_margin = section.right_margin = section.top_margin = section.bottom_margin = Cm(2.2)
    doc.styles["Normal"].font.name = "Calibri"
    doc.styles["Normal"].font.size = Pt(11)
    doc.core_properties.title = title
    doc.core_properties.author = ""
    section.footer.paragraphs[0].text = status
    doc.add_heading(title, 0)
    doc.add_paragraph().add_run(status).bold = True
    for line in text.split("\n"):
        if line.startswith("## "):
            doc.add_heading(line[3:], 1)
        elif line.startswith("- "):
            doc.add_paragraph(line[2:], style="List Bullet")
        elif line.strip():
            doc.add_paragraph(line.strip())
    out = io.BytesIO()
    doc.save(out)
    return out.getvalue()


def memo_pdf(title: str, status: str, text: str) -> bytes:
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.units import cm
    from reportlab.platypus import SimpleDocTemplate, Spacer

    from fir_pdf import _paragraph, _register_fonts  # the fonts that print Hindi, Tamil and ₹

    _register_fonts()
    story = [_paragraph(title, bold=True, fontSize=17, leading=22, spaceAfter=6),
             _paragraph(status, bold=True, spaceAfter=8)]
    for line in text.split("\n"):
        # Shaping joins "ffi" into one sign that cannot be searched or copied. Only Indian scripts need it.
        plain = {} if re.search(r"[\u0900-\u0DFF]", line) else {"shaping": 0}
        if line.startswith("## "):
            story.append(_paragraph(line[3:], **plain, bold=True, fontSize=12.5, leading=17, spaceBefore=6, spaceAfter=3, keepWithNext=1))
        elif line.startswith("- "):
            story.append(_paragraph(f"•  {line[2:]}", **plain, leftIndent=14, firstLineIndent=-10))
        elif line.strip():
            story.append(_paragraph(line.strip(), **plain))
        else:
            story.append(Spacer(1, 4))

    def footer(canvas, doc) -> None:
        canvas.setFont("Hind-Regular", 8)
        canvas.drawString(2 * cm, 1.1 * cm, status[:110])
        canvas.drawRightString(A4[0] - 2 * cm, 1.1 * cm, f"Page {doc.page}")

    out = io.BytesIO()
    SimpleDocTemplate(out, pagesize=A4, title=title, leftMargin=2 * cm, rightMargin=2 * cm,
                      topMargin=1.8 * cm, bottomMargin=2 * cm).build(story, onFirstPage=footer, onLaterPages=footer)
    return out.getvalue()


def _csv(header: list[str], rows: list[list]) -> bytes:
    def safe(value) -> str:
        # A cell that starts like a formula would run when opened in Excel.
        text = "" if value is None else str(value)
        return f"'{text}" if text[:1] in ("=", "+", "-", "@", "\t", "\r") else text

    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(header)
    writer.writerows([[safe(v) for v in row] for row in rows])
    return out.getvalue().encode("utf-8-sig")


def _json(value) -> bytes:
    return json.dumps(value, ensure_ascii=False, indent=2).encode("utf-8")


def _extract(doc: dict, passages: list[dict]) -> bytes:
    head = [f"Extracted text of: {doc['title']} (version {doc['version']})",
            "This is text read from the document. It is not the original.", ""]
    return "\n".join(head + [f"[page {p['page']}, paragraph {p['n']}] {p['text']}" for p in passages]).encode("utf-8")


# ── Citation record ──────────────────────────────────────────────────────────

_LOOKED_UP = {
    "match": "Found. The number and the names belong to the same reported case.",
    "number_only": "Found by its number. No case name was written beside it.",
    "chosen": "An advocate chose the reported case below.",
    "name_only": "Found by its names and year. The number is from a private law report, which DHARA cannot check.",
    "names_differ": "The number is real, but one of the party names is different.",
    "wrong_case": "WARNING: this number belongs to a different case.",
    "wrong_number": "WARNING: the case is real, but its official number is different.",
    "wrong_year": "WARNING: a case with these names is from another year.",
    "several": "More than one reported case fits. None was chosen.",
    "not_found": "NOT FOUND in the list of reported Supreme Court judgments. It may be unreported, or it may not exist.",
    "other_court": "Not checked by DHARA. The list holds Supreme Court judgments only.",
    "no_name": "Not checked by DHARA. It needs both names, or an official number, to look a case up.",
}
_QUOTE = {"exact": "word for word the same", "differs": "NOT the same as the judgment", "not_found": "NOT FOUND in the judgment",
          "too_short": "too short to compare", None: "not compared by DHARA"}
_HOW = {"court_site": "the court's own website", "certified_copy": "a certified copy", "law_report": "a printed law report",
        "paid_service": "a paid legal research service"}
_STATE = {"verified": "VERIFIED", "rejected": "NOT TO BE RELIED ON", "recheck": "NOT VERIFIED. It changed after it was checked.", "open": "NOT VERIFIED"}


def _result(c: dict) -> str:
    text = _LOOKED_UP[c["status"]]
    return text if c["status"] != "chosen" else f"{text} As written, the citation gave this result: {_LOOKED_UP[c['was']]}"


def _india_time(iso: str) -> str:
    at = datetime.fromisoformat(iso) + timedelta(hours=5, minutes=30)
    return f"{nice_date(at.date().isoformat())}, {at:%H:%M} India time"


def _used_in(ws: dict, c: dict) -> str:
    label = w.exhibit_labels(ws)
    names = {"memorandum": "the memorandum", "authority": "the research record"}
    return ", ".join(dict.fromkeys(names.get(p["where"]) or f"{label.get(p['id'], 'a removed document')} page {p['page']}" for p in c["places"]))


def _checked_by(check: dict) -> str:
    return check["by_name"] + (f" (Bar Council number {check['bar_number']})" if check.get("bar_number") else "")


def citation_record(ws: dict) -> str:
    items, held = w.citation_items(ws), ws["citations"]
    mine = [c for c in items if w.must_verify(c)]
    lines = [
        f"{sum(w.citation_state(c) == 'verified' for c in mine)} of {len(mine)} cases cited in this matter's own work are verified by an advocate.",
        *(["The citations changed after this check. It has to be run again."] if w.citations_summary(ws)["run_needed"] else []),
        f"DHARA looked for each case in a list of {held['list']['count']:,} reported Supreme Court judgments, from 1950 to "
        f"{nice_date(held['list']['last_decided'])}, on {_india_time(held['at'])}.",
        "It compared case names, numbers and quoted words by plain matching. No AI was used for this check.",
        "The list has no High Court or tribunal judgments and no unreported ones, and does not show if a case was later overruled.",
    ]
    for heading, group in (("Cited by the advocate", mine), ("Cited only in the documents", [c for c in items if not w.must_verify(c)])):
        if not group:
            continue
        lines += ["", f"## {heading}"]
        for n, c in enumerate(group, 1):
            state, case, check = w.citation_state(c), c["case"], c.get("check")
            lines += ["", f"{n}. {w.citation_title(c)}", f"- Status: {_STATE[state]}", f"- Used in: {_used_in(ws, c)}",
                      f"- DHARA's check: {_result(c)}"]
            if case:
                lines.append(f"- Reported case: {case['name']}, {case['neutral'] or 'no neutral citation'}, {case['scr']}, decided {nice_date(case['date'])}")
            for q in c["quotes"]:
                where = f", page {q['page']} of {q['against_name']}" if q["page"] else ""
                lines.append(f"- Quoted words: “{q['text']}” Result: {_QUOTE[q['result']]}{where}.")
                if q["differences"]:
                    lines.append("- Differences: " + "; ".join(
                        f"quoted “{d['quoted'] or 'nothing'}”, judgment has “{d['judgment'] or 'nothing'}”" for d in q["differences"]))
            if check and state in ("verified", "rejected"):
                if state == "verified":
                    lines += [f"- Verified by: {_checked_by(check)}, {_india_time(check['at'])}",
                              f"- Judgment opened in: {_HOW[check['how']]}",
                              "- Confirmed: the judgment exists" + ("; the quoted words are exact" if check["quote"] else "")
                              + "; it supports the point" + ("; later treatment was checked" if check["treatment"] else "; later treatment was NOT checked")]
                else:
                    lines.append(f"- Rejected by: {_checked_by(check)}, {_india_time(check['at'])}")
                if check["note"]:
                    lines.append(f"- Note: {check['note']}")
    return "\n".join(lines + ["", "## Source of the case list", CREDIT])


def _citation_files(ws: dict, title: str) -> list[tuple[str, bytes]]:
    if not w.citation_items(ws):
        return []
    heading, status, text = f"Citation record: {title}", "Internal record of who checked each citation. Not for filing.", citation_record(ws)
    rows = []
    for c in w.citation_items(ws):
        state, check = w.citation_state(c), c.get("check") or {}
        case = c["case"] or {}
        if state not in ("verified", "rejected"):
            check = {}
        rows.append([w.citation_title(c), _used_in(ws, c), _result(c), case.get("name"), case.get("neutral"), case.get("scr"), case.get("date"),
                     " | ".join(_QUOTE[q["result"]] for q in c["quotes"]), _STATE[state], check.get("by_name"), check.get("bar_number"),
                     check.get("at"), _HOW.get(check.get("how")), check.get("note")])
    return [
        ("08_Citation_Record.docx", memo_docx(heading, status, text)),
        ("08_Citation_Record.pdf", memo_pdf(heading, status, text)),
        ("08_Citation_Record.csv", _csv(["Citation", "Used in", "DHARA's check", "Reported case", "Neutral citation", "Supreme Court Reports", "Decided",
                                         "Quoted words", "Status", "Checked by", "Bar Council number", "Checked at (UTC)", "Judgment opened in", "Note"], rows)),
    ]


def _originals(ws: dict, ids: list[str], originals: dict[str, bytes], label: dict[str, str]) -> tuple[list[tuple[str, bytes]], list[str]]:
    """The attached files as they were added, and the exhibits whose file is not in this download."""
    files, missing = [], []
    for doc_id in ids:
        doc = w.find(ws["documents"], doc_id)
        if doc_id in originals:
            safe = re.sub(r'[^\w.()\- ]+', "_", doc["file"]["name"]).strip(". ") or "file"
            files.append((f"originals/{label[doc_id]}_{safe}", originals[doc_id]))
        elif doc.get("file_sha"):
            missing.append(label[doc_id])
    return files, missing


def _zip(files: list[tuple[str, bytes]], manifest: dict) -> bytes:
    manifest["files"] = [{"name": n, "bytes": len(b), "sha256": sha(b)} for n, b in files]
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for name, data in files:
            z.writestr(name, data)
        z.writestr("manifest.json", _json(manifest))
    return out.getvalue()


def matter_bundle(ws: dict, title: str, passages: dict[str, list[dict]], originals: dict[str, bytes]) -> bytes:
    """passages and originals: the text and the file of each included document, by document id."""
    status, label = status_line(ws), w.exhibit_labels(ws)
    text, heading = ws["draft"]["text"], f"Matter memorandum: {title}"
    included = [d for d in ws["documents"] if d["included"]]
    files = [
        ("01_Matter_Memorandum.docx", memo_docx(heading, status, text)),
        ("02_Matter_Memorandum.pdf", memo_pdf(heading, status, text)),
        ("03_Chronology.csv", _csv(["Date", "Event", "Source", "Page", "Paragraph", "Check", "Disputed"], [
            [r["date"], r["text"], r["source"], r["page"], r["passage"], r["state"], "yes" if r["disputed"] else ""]
            for r in w.chronology(ws)])),
        ("04_Evidence_Index.csv", _csv(
            ["Exhibit", "Title", "Type", "Version", "Pages read", "Pages", "Included", "Reason left out", "SHA-256 of original"],
            [[label[d["id"]], d["title"], d["kind"], d["version"], d["pages_read"], d["pages_total"],
              "yes" if d["included"] else "no", d["exclude_reason"], d["file_sha"]] for d in ws["documents"]])),
        ("05_Facts.json", _json([
            {"text": f["text"], "exhibit": label.get(f["doc_id"]), "page": f["page"], "paragraph": f["passage"],
             "source_text": f["quote"], "topic": f["topic"], "state": w.fact_state(ws, f),
             "checked_by": f["check"]["by_name"] if w.fact_state(ws, f) == "checked" else None}
            for f in ws["facts"] if w.fact_state(ws, f) != "excluded"])),
        ("06_Research_and_Gaps.json", _json({**ws["research"], "gaps": w.gaps(ws)})),
        ("07_Instructions.json", _json(ws["instructions"])),
        *_citation_files(ws, title),
    ] + [(f"extracts/{label[d['id']]}_EXTRACT.txt", _extract(d, passages.get(d["id"], []))) for d in included]
    attached, missing = _originals(ws, [d["id"] for d in included], originals, label)
    files += attached
    reviewed = status.startswith("INTERNALLY")
    files.insert(0, ("README.txt", "\n".join([
        heading, status, "",
        "This is an internal working file. It is not a legal opinion and is not ready to file.",
        "The originals folder holds the files as they were attached. The extracts hold only the text that could be read.",
        *(["File 08 shows who verified each case citation, and which ones nobody has verified."] if w.citation_items(ws) else []),
        *([f"Too large or not stored, so not in this download: {', '.join(missing)}."] if missing else []),
        "The digests in manifest.json show whether a file was changed after download. They do not prove that",
        "a document is genuine or can be used as evidence.",
    ]).encode("utf-8")))
    return _zip(files, {
        "format": FORMAT, "matter": title, "revision": ws["rev"], "exported_at": w.now(),
        "internal_review": "reviewed_with_disclosed_gaps" if reviewed else "not_reviewed",
        "reviewer": ws["review"]["by_name"] if reviewed else None,
        "reviewed_at": ws["review"]["at"] if reviewed else None,
        "ready_for_filing": False, "sent": False, "originals_included": bool(attached), "originals_missing": missing,
        "citations": {"found": len(w.citation_items(ws)), "verified": sum(w.citation_state(c) == "verified" for c in w.citation_items(ws)),
                      "check_is_current": not w.citations_summary(ws)["run_needed"]},
        "blockers": [b["text"] for b in w.blockers(ws)], "gaps": w.gaps(ws),
    })


def handover_pack(ws: dict, title: str, handover: dict, passages: dict[str, list[dict]], originals: dict[str, bytes]) -> bytes:
    label = w.exhibit_labels(ws)
    files: list[tuple[str, bytes]] = []
    for doc_id in handover["doc_ids"]:
        doc = w.find(ws["documents"], doc_id)
        files.append((f"{label[doc_id]}_EXTRACT.txt", _extract(doc, passages.get(doc_id, []))))
    attached, missing = _originals(ws, handover["doc_ids"], originals, label)
    files += attached
    if handover["include_memo"]:
        heading, status = f"Matter memorandum: {title}", status_line(ws)
        files.append(("Matter_Memorandum.docx", memo_docx(heading, status, ws["draft"]["text"])))
    return _zip(files, {
        "format": "DHARA evidence handover v1", **w.manifest(ws, handover), "exported_at": w.now(),
        "consent": {k: handover["consent"][k] for k in ("by_name", "how", "at")},
        "originals_included": bool(attached), "originals_missing": missing,
        "note": "Prepared for this recipient and purpose only. A downloaded copy cannot be called back.",
    })
