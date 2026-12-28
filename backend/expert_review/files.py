"""The signed files a client downloads: a PDF for a contract or handbook, an Excel workbook for a cash flow."""
from __future__ import annotations

import io
from datetime import date, datetime, timedelta
from html import escape

from . import logic

WORDS = {
    "en": {"legal": "Contract review", "hr": "HR handbook review", "finance": "Cash flow review", "for": "Prepared for", "by": "Prepared by",
           "changes": "Recommended changes", "now": "Now", "rec": "Recommended", "summary": "Summary", "signed": "SIGNED OFF", "years": "Practising for {n} years",
           "reg": "Registration", "doc": "Document reviewed", "none": "No changes recommended.", "page": "Page {p}",
           "conf": "CONFIDENTIAL", "privileged": "PRIVILEGED & CONFIDENTIAL", "on": "Signed off on {d}", "id": "Sign-off code",
           "foot": "This review is the work of the professional named above. {brand} supplied the tool and did not review the advice.",
           "week": "Wk", "opening": "Opening cash", "receipts": "Customer receipts", "other": "Other income", "payroll": "Payroll", "rent": "Rent and overheads",
           "suppliers": "Supplier payments", "net": "Net movement", "closing": "Closing cash", "low": "Lowest closing cash", "assume": "Assumptions", "sheet": "13-week forecast", "sheet2": "Sign-off"},
    "fr": {"legal": "Révision de contrat", "hr": "Révision du guide RH", "finance": "Révision des flux de trésorerie", "for": "Préparé pour", "by": "Préparé par",
           "changes": "Changements recommandés", "now": "Actuel", "rec": "Recommandé", "summary": "Résumé", "signed": "APPROUVÉ", "years": "En exercice depuis {n} ans",
           "reg": "Inscription", "doc": "Document révisé", "none": "Aucun changement recommandé.", "page": "Page {p}",
           "conf": "CONFIDENTIEL", "privileged": "PRIVILÉGIÉ ET CONFIDENTIEL", "on": "Approuvé le {d}", "id": "Code d’approbation",
           "foot": "Cette révision est l’œuvre de la personne nommée ci-dessus. {brand} a fourni l’outil et n’a pas révisé les conseils.",
           "week": "Sem.", "opening": "Encaisse au début", "receipts": "Encaissements clients", "other": "Autres revenus", "payroll": "Paie", "rent": "Loyer et frais généraux",
           "suppliers": "Paiements aux fournisseurs", "net": "Variation nette", "closing": "Encaisse à la fin", "low": "Encaisse la plus basse", "assume": "Hypothèses", "sheet": "Prévision 13 semaines", "sheet2": "Approbation"},
}
NAVY, RED, RED_BG, GREEN, GREEN_BG, LINE, MUTED = "#082B4F", "#B02525", "#FDECEA", "#08764B", "#E3F5EA", "#E6DFD1", "#64788A"


def words(r: dict) -> dict:
    return WORDS.get(r["lang"], WORDS["en"])


def code(r: dict) -> str:
    d = r["signoff"]["digest"][:12].upper()
    return f"{d[:4]}-{d[4:8]}-{d[8:]}"


def _day(iso: str) -> str:
    return datetime.fromisoformat(iso).date().isoformat()


def report_pdf(r: dict, brand: str, page: str = "letter", font: str = "Helvetica", bold: str = "Helvetica-Bold") -> bytes:
    from reportlab.lib import colors, pagesizes
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import cm
    from reportlab.platypus import KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    w, s = words(r), r["signoff"]

    def p(text: str, size: float = 10, color: str = "#102A45", strong: bool = False, **more) -> Paragraph:
        style = ParagraphStyle("x", fontName=bold if strong else font, fontSize=size, leading=size * 1.4, textColor=colors.HexColor(color), **more)
        return Paragraph(escape(text, quote=False).replace("\n", "<br/>"), style)

    def pill(text: str, fg: str, bg: str) -> Table:
        t = Table([[p(text, 9.5, fg)]], colWidths=[5.4 * cm])
        t.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, -1), colors.HexColor(bg)), ("ROUNDEDCORNERS", [4] * 4), ("TOPPADDING", (0, 0), (-1, -1), 3), ("BOTTOMPADDING", (0, 0), (-1, -1), 5)]))
        return t

    size = pagesizes.letter if page == "letter" else pagesizes.A4
    wide = size[0] - 4 * cm
    label = f"{w[r['kind']].upper()} · {w['privileged'] if r['kind'] == 'legal' else w['conf']}"
    story = [p(label, 8, MUTED, strong=True), Spacer(1, 6), p(r["title"], 19, NAVY, strong=True), Spacer(1, 8)]
    about = [[p(w["for"], 9, MUTED), p(r["prepared_for"])], [p(w["by"], 9, MUTED), p(f"{s['name']}, {s['title']}")]]
    if r["document"]:
        about.append([p(w["doc"], 9, MUTED), p(r["document"]["name"])])
    story += [Table(about, colWidths=[3.6 * cm, wide - 3.6 * cm], style=[("LEFTPADDING", (0, 0), (-1, -1), 0), ("VALIGN", (0, 0), (-1, -1), "TOP"), ("LINEBELOW", (0, -1), (-1, -1), 0.6, colors.HexColor(LINE))]),
              Spacer(1, 10), p(w["summary"], 13, NAVY, strong=True), Spacer(1, 3), p(r["note"]), Spacer(1, 12), p(w["changes"], 13, NAVY, strong=True), Spacer(1, 4)]
    kept = logic.kept(r)
    if not kept:
        story.append(p(w["none"]))
    for x in kept:
        more = " ".join(t for t in (x["why"], x["law"]) if t)
        block = [p(x["topic"], 10.5, strong=True), Spacer(1, 3),
                 Table([[p(w["now"], 8, MUTED), "", p(w["rec"], 8, MUTED)], [pill(x["current"], RED, RED_BG), p(">", 11, MUTED), pill(x["recommended"], GREEN, GREEN_BG)]],
                       colWidths=[6 * cm, 0.8 * cm, 6 * cm], hAlign="LEFT", style=[("LEFTPADDING", (0, 0), (-1, -1), 0), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"), ("BOTTOMPADDING", (0, 0), (-1, 0), 0)])]
        if x["quote"]:
            block.append(p(f"“{x['quote']}” ({w['page'].format(p=x['page'])})", 8.5, MUTED))
        if more:
            block.append(p(more, 9))
        story += [KeepTogether([*block, Spacer(1, 10)])]
    facts = [w["years"].format(n=s["years"])] + ([f"{w['reg']}: {s['registration']}"] if s["registration"] else [])
    box = Table([[p(w["signed"], 9, GREEN, strong=True, alignment=1)], [p(s["name"], 16, NAVY, strong=True, alignment=1)], [p(f"{s['title']} · {' · '.join(facts)}", 9.5, MUTED, alignment=1)],
                 [p(f"{w['on'].format(d=_day(s['at']))} · {w['id']} {code(r)}", 9, MUTED, alignment=1)]], colWidths=[wide])
    box.setStyle(TableStyle([("BOX", (0, 0), (-1, -1), 1, colors.HexColor(GREEN)), ("ROUNDEDCORNERS", [8] * 4), ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor(GREEN_BG)), ("BOTTOMPADDING", (0, 0), (-1, -1), 7)]))
    story += [Spacer(1, 8), KeepTogether([box, Spacer(1, 6), p(w["foot"].format(brand=brand), 8, MUTED)])]

    def foot(canvas, doc):
        canvas.setFont(font, 8)
        canvas.setFillColor(colors.HexColor(MUTED))
        canvas.drawString(2 * cm, 1.1 * cm, f"{brand} · {code(r)}")
        canvas.drawRightString(size[0] - 2 * cm, 1.1 * cm, str(doc.page))

    out = io.BytesIO()
    SimpleDocTemplate(out, pagesize=size, title=r["title"], author=s["name"], leftMargin=2 * cm, rightMargin=2 * cm, topMargin=1.8 * cm, bottomMargin=2 * cm).build(story, onFirstPage=foot, onLaterPages=foot)
    return out.getvalue()


def forecast_xlsx(r: dict, brand: str) -> bytes:
    """Live formulas, so the client can change a number and see the effect. The sign-off covers the numbers as signed."""
    from openpyxl import Workbook
    from openpyxl.formatting.rule import CellIsRule, FormulaRule
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter as col

    w, s, cash = words(r), r["signoff"], r["cash"]
    book = Workbook()
    sheet = book.active
    sheet.title = w["sheet"]

    def put(ws, ref: str, value, **style):
        cell = ws[ref]
        cell.value = value
        if isinstance(value, str) and not style.pop("formula", False):
            cell.data_type = "s"  # typed text stays text, even if it starts with "="
        style.pop("formula", None)
        for k, v in style.items():
            setattr(cell, k, v)

    head, strong = PatternFill("solid", fgColor=NAVY[1:]), Font(bold=True)
    put(sheet, "A1", r["title"], font=Font(bold=True, size=14))
    put(sheet, "A2", f"{w['for']} {r['prepared_for']} · {cash['currency']}")
    start = date.fromisoformat(cash["start"]) if cash["start"] else None
    names = ["opening", *logic.LINES, "net", "closing"]
    rows = {n: 5 + i for i, n in enumerate(names)}
    put(sheet, "A4", w["sheet"], fill=head, font=Font(bold=True, color="FFFFFF"))
    for n in names:
        put(sheet, f"A{rows[n]}", w[n], font=strong if n in ("opening", "net", "closing") else Font())
    for i in range(logic.WEEKS):
        c = col(i + 2)
        title = f"{w['week']} {i + 1}" + (f"\n{(start + timedelta(weeks=i)).isoformat()}" if start else "")
        put(sheet, f"{c}4", title, fill=head, font=Font(bold=True, color="FFFFFF"), alignment=Alignment(wrap_text=True, horizontal="right"))
        sheet[f"{c}{rows['opening']}"] = cash["opening"] if i == 0 else f"={col(i + 1)}{rows['closing']}"
        for n in logic.LINES:
            v = cash["lines"][n][i]
            sheet[f"{c}{rows[n]}"] = v if n in logic.MONEY_IN else -v
        sheet[f"{c}{rows['net']}"] = f"=SUM({c}{rows['receipts']}:{c}{rows['suppliers']})"
        sheet[f"{c}{rows['closing']}"] = f"={c}{rows['opening']}+{c}{rows['net']}"
        for n in names:
            sheet[f"{c}{rows[n]}"].number_format = "#,##0;[Red]-#,##0"
        for n in ("opening", "net", "closing"):
            sheet[f"{c}{rows[n]}"].font = strong
        sheet.column_dimensions[c].width = 12
    last = col(logic.WEEKS + 1)
    span = f"B{rows['closing']}:{last}{rows['closing']}"
    put(sheet, f"A{rows['closing'] + 2}", w["low"], font=strong)
    sheet[f"B{rows['closing'] + 2}"] = f"=MIN({span})"
    sheet[f"B{rows['closing'] + 2}"].number_format = "#,##0;[Red]-#,##0"
    sheet.conditional_formatting.add(span, CellIsRule(operator="lessThan", formula=["0"], fill=PatternFill("solid", bgColor="FDECEA")))
    sheet.conditional_formatting.add(span, FormulaRule(formula=[f"B{rows['closing']}=MIN(${span.replace(':', ':$')})"], fill=PatternFill("solid", bgColor="FCE9C5")))
    if cash["assumptions"]:
        put(sheet, f"A{rows['closing'] + 4}", f"{w['assume']}: {cash['assumptions']}")
    sheet.column_dimensions["A"].width = 30
    sheet.freeze_panes = "B5"

    page = book.create_sheet(w["sheet2"])
    lines = [(w["signed"], ""), (s["name"], s["title"]), (w["years"].format(n=s["years"]), ""), (w["reg"], s["registration"] or "-"), (w["on"].format(d=_day(s["at"])), ""), (w["id"], code(r)), ("", ""), (w["summary"], r["note"]), ("", ""), (w["changes"], "")]
    for x in logic.kept(r):
        lines.append((x["topic"], f"{w['now']}: {x['current']}\n{w['rec']}: {x['recommended']}" + (f"\n{x['why']}" if x["why"] else "")))
    lines += [("", ""), (w["foot"].format(brand=brand), "")]
    for i, (a, b) in enumerate(lines, 1):
        put(page, f"A{i}", a, font=strong if b or i == 1 else Font(), alignment=Alignment(vertical="top"))
        put(page, f"B{i}", b, alignment=Alignment(wrap_text=True, vertical="top"))
    page.column_dimensions["A"].width, page.column_dimensions["B"].width = 34, 90
    out = io.BytesIO()
    book.save(out)
    return out.getvalue()
