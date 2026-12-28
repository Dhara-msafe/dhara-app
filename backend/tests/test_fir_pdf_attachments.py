"""The complaint PDF carries the person's photos and bills, not just their names."""
import io
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))

import fir_pdf  # noqa: E402

Image = pytest.importorskip("PIL.Image")
pypdf = pytest.importorskip("pypdf")
from reportlab.pdfgen import canvas  # noqa: E402

LETTER = "To,\nThe Station House Officer\n\nMy phone was stolen.\n\nYours faithfully,\nAsha Rao"


def photo(size=(4000, 3000), fmt="JPEG", mode="RGB"):
    buf = io.BytesIO()
    Image.effect_noise(size, 60).convert(mode).save(buf, fmt)
    return buf.getvalue()


def bill(pages=2):
    buf = io.BytesIO()
    c = canvas.Canvas(buf)
    for n in range(pages):
        c.drawString(72, 720, f"Phone bill page {n + 1}")
        c.showPage()
    c.save()
    return buf.getvalue()


def ev(file_id, name, kind, caption=""):
    return {"file_id": file_id, "filename": name, "content_type": kind, "file_type": kind.split("/")[0], "caption": caption}


def read(pdf):
    reader = pypdf.PdfReader(io.BytesIO(pdf))
    return reader, [page.extract_text() for page in reader.pages]


def test_photos_and_bill_pages_are_inside_the_pdf():
    files = [ev("a", "bus-stop.jpg", "image/jpeg", "Where it happened"), ev("b", "bill.pdf", "application/pdf"),
             ev("c", "chat.png", "image/png")]
    pdf = fir_pdf.build_fir_pdf(LETTER, files, {"a": photo(), "b": bill(2), "c": photo((1080, 2400), "PNG", "RGBA")})
    reader, text = read(pdf)
    assert len(reader.pages) == 5  # letter, two photos, two bill pages
    assert "Exhibit 1: bus-stop.jpg — Where it happened" in text[1]
    assert "Exhibit 3: chat.png" in text[2]
    assert "Phone bill page 1" in text[3] and "Phone bill page 2" in text[4]
    assert "Printed on a page after this letter" in text[0]
    assert "Its pages are at the end of this document" in text[0]


def test_big_photos_are_shrunk_so_the_file_stays_easy_to_share():
    files = [ev(str(i), f"photo{i}.jpg", "image/jpeg") for i in range(10)]
    big = photo()
    pdf = fir_pdf.build_fir_pdf(LETTER, files, {str(i): big for i in range(10)})
    assert len(big) > 3_000_000  # each original is several MB of camera noise
    assert len(pdf) < 10 * 1_600_000 and len(read(pdf)[0].pages) == 11


def test_video_and_unreadable_files_stay_in_the_list():
    files = [ev("v", "clip.mp4", "video/mp4"), ev("x", "broken.jpg", "image/jpeg"), ev("p", "locked.pdf", "application/pdf"),
             ev("m", "missing.jpg", "image/jpeg")]
    pdf = fir_pdf.build_fir_pdf(LETTER, files, {"v": b"\x00" * 50, "x": b"not a picture", "p": b"%PDF-1.4 broken"})
    reader, text = read(pdf)
    assert len(reader.pages) == 1
    assert text[0].count("Not printed here") == 4


def test_no_files_gives_the_letter_alone():
    assert len(read(fir_pdf.build_fir_pdf(LETTER, []))[0].pages) == 1


def _pdf_of(width, height, rotate=0):
    from pypdf import PdfWriter

    out = PdfWriter()
    page = out.add_blank_page(width=width, height=height)
    if rotate:
        page.rotate(rotate)
    buf = io.BytesIO()
    out.write(buf)
    return buf.getvalue()


def test_every_page_is_an_a4_sheet():
    """Bills come in any size: US Letter, a shop receipt, a big scan, a wide statement."""
    sizes = [(612, 792), (226, 600), (1700, 2200), (842, 595), (792, 612)]
    files = [{"file_id": str(i), "filename": f"{i}.pdf", "content_type": "application/pdf"} for i in range(len(sizes))]
    contents = {str(i): _pdf_of(*size) for i, size in enumerate(sizes)}
    pages = pypdf.PdfReader(io.BytesIO(fir_pdf.build_fir_pdf("To,\nA letter\nSignature: ____", files, contents))).pages
    got = [(round(float(p.mediabox.width)), round(float(p.mediabox.height))) for p in pages]
    assert got == [(595, 842)] * 4 + [(842, 595)] * 2


def test_a_long_letter_is_numbered_and_the_signature_stays_with_its_closing():
    for lines in range(20, 60, 3):
        draft = "\n".join(["A line of the story."] * lines + ["", "Yours faithfully,", "", "Signature: ____________", "Test Person"])
        texts = [p.extract_text() for p in pypdf.PdfReader(io.BytesIO(fir_pdf.build_fir_pdf(draft, []))).pages]
        closing = [t for t in texts if "Yours faithfully," in t]
        assert len(closing) == 1 and "Signature:" in closing[0] and "Test Person" in closing[0], lines
        assert ("Page 1 of 2" in texts[0]) == (len(texts) > 1)
