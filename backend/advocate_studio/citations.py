"""Finding case citations in text, and comparing names and quoted words.

Plain code, no AI. It proposes; an advocate confirms (advocate_router /citations).
"""
from __future__ import annotations

import difflib
import re
import unicodedata

from advocate_studio.reading import sha

# ── References ───────────────────────────────────────────────────────────────
# Each pattern gives named parts. "court" is empty when the report covers only the Supreme Court.

_Y = r"[\[(]?\b(?P<year>(?:1[89]|20)\d\d)\b[\])]?"
_SCR = r"S\.?\s?C\.?\s?R\.?"
_PATTERNS = [(kind, re.compile(p, re.I if kind != "hc" else 0)) for kind, p in [
    ("neutral", r"\b(?P<year>(?:19|20)\d\d)\s*:?\s*INSC\s*:?\s*(?P<page>\d{1,4})\b"),
    ("hc", r"\b(?P<year>20\d\d)\s*:\s*(?P<court>[A-Z]{2,7}(?:-[A-Z]{1,6})?)\s*:\s*(?P<page>\d{1,6})(?:-?(?:DB|FB))?\b"),
    ("scr", _Y + rf"\s*,?\s*(?P<supp>supp(?:l|lementary)?\.?)?\s*\(?(?P<vol>\d{{1,2}})?\)?\s*(?P<supp2>supp(?:l)?\.?)?\s*{_SCR}\s*(?P<page>\d{{1,4}})\b"),
    ("online", r"\b(?P<year>(?:19|20)\d\d)\s+SCC\s?OnLine\s+(?P<court>[A-Z][A-Za-z&]*)\s+(?P<page>\d{1,6})\b"),
    ("scc", _Y + r"\s*,?\s*(?P<supp>supp(?:l)?\.?)?\s*\(?(?P<vol>\d{1,2})?\)?\s*(?P<supp2>supp(?:l)?\.?)?\s*S\.?\s?C\.?\s?C\.?\s*(?:\([A-Z&\s]{1,8}\)\s*)?(?P<page>\d{1,4})\b"),
    ("air", r"\bA\.?\s?I\.?\s?R\.?\s*[\[(]?(?P<year>1[89]\d\d|20\d\d)[\])]?\s+(?P<court>S\.?\s?C\.?|[A-Z][A-Za-z&.]{1,12}(?:\s(?:Pra|Pradesh))?)\s+(?P<page>\d{1,5})\b"),
    ("jt", r"\bJ\.?T\.?\s*[\[(]?(?P<year>(?:19|20)\d\d)[\])]?\s*\(?(?P<vol>\d{1,2})\)?\s*(?P<court>S\.?C\.?)\s*(?P<page>\d{1,4})\b"),
    ("scale", _Y + r"\s*\(?(?P<vol>\d{1,2})\)?\s*SCALE\s*(?P<page>\d{1,4})\b"),
    ("livelaw", r"\b(?P<year>20\d\d)\s+LiveLaw\s*\((?P<court>[A-Za-z]{2,5})\)\s*(?P<page>\d{1,5})\b"),
    ("manu", r"\bMANU/(?P<court>[A-Z]{2,4})/(?P<page>\d{3,5})/(?P<year>(?:19|20)\d\d)\b"),
    ("crilj", _Y + r"\s*\(?(?P<vol>\d{1,2})?\)?\s*Cr(?:i|l)?\.?\s?L\.?\s?J\.?\s*(?P<page>\d{1,5})\b"),
]]
_JOIN = re.compile(r"[\s,:=/()\[\]&]{0,8}$")  # between two reports of one case. A semicolon starts another case.
_VERSUS = re.compile(r"(?<=[\s.)])(?:v|vs|versus|v/s)\b\.?(?=\s)", re.I)
_SMALL = {"of", "the", "and", "&", "for", "by", "through", "its", "in", "at", "on", "etc", "ors", "anr", "ltd", "de", "s/o", "re"}
_LEAD = {"in", "see", "also", "per", "held", "relied", "on", "following", "cf", "as", "reliance", "court", "case", "of", "and", "the",
         "like", "by", "for", "at", "to", "through", "judgment", "judgement", "decision", "citing", "cited", "refer", "&", "etc"}


def _court(kind: str, court: str | None) -> str:
    """"" for the Supreme Court, "?" when the report covers many courts, else the court's letters."""
    if kind == "crilj":
        return "?"
    letters = re.sub(r"[^A-Za-z&]", "", court or "").upper()
    return "" if letters in ("", "SC", "INSC") else letters


def _refs(text: str) -> list[dict]:
    found: list[dict] = []
    for kind, pattern in _PATTERNS:
        for m in pattern.finditer(text):
            if any(m.start() < f["end"] and f["start"] < m.end() for f in found):
                continue
            g = m.groupdict()
            supp = "S" if g.get("supp") or g.get("supp2") else ""
            vol, page = g.get("vol") or "", str(int(g["page"]))
            if kind == "scr":  # early years had one volume, and people leave its number out
                vol = vol or "?"
            court = _court(kind, g.get("court"))
            found.append({
                "start": m.start(), "end": m.end(), "kind": kind, "year": int(g["year"]), "court": court,
                "text": re.sub(r"\s+", " ", m.group()).strip(),
                "key": f"{kind}|{g['year']}|{supp}{vol}|{court}|{page}",
            })
    return sorted(found, key=lambda f: f["start"])


def scr_key(ref: str) -> str | None:
    """The key of a Supreme Court Reports number, written any way."""
    return next((r["key"] for r in _refs(ref) if r["kind"] == "scr"), None)


def key_fits(cited: str, real: str | None) -> bool:
    """The same number. A cited volume that was left out fits any volume."""
    return cited == real or "?" in cited and bool(real) and re.fullmatch(key_pattern(cited), real) is not None


def key_pattern(key: str) -> str:
    return "^" + re.escape(key).replace(re.escape("?"), r"\d+") + "$"


def neutral_key(ref: str) -> str | None:
    return next((r["key"] for r in _refs(ref) if r["kind"] == "neutral"), None)


# ── Case names ───────────────────────────────────────────────────────────────

def _is_name_word(word: str) -> bool:
    core = word.strip("(),.'’\"“”‘*_")
    return not core or core.lower() in _SMALL or core[0].isupper() or core[0].isdigit()


def _ends_sentence(word: str) -> bool:
    return bool(re.search(r"(?:^\d+|[a-z]{5,})\.[\"”']?$", word)) or word[-1:] in ":;!?।" or word[-1:] in "\"”" and "." in word[-2:]


def _left_name(text: str) -> str:
    words = text.split()
    kept: list[str] = []
    for word in reversed(words[-24:]):
        if not _is_name_word(word) or kept and _ends_sentence(word) or word in ("-", "–", "—", "•"):
            break
        kept.insert(0, word)
    while kept and (kept[0].strip("(),.").lower() in _LEAD or kept[0].endswith("]") or not re.search(r"[A-Za-z]", kept[0])):
        kept.pop(0)
    return " ".join(kept).strip(" ,.(“\"'‘*_")


def _right_name(text: str, bounded: bool) -> str:
    """bounded: the text ends where a reference starts, so all of it may be the name."""
    kept: list[str] = []
    for word in text.split()[:24]:
        if not _is_name_word(word) or word[:1] in "(–—" and not re.match(r"\((?:D|Dead|Retd|P|I)\b", word):
            break
        kept.append(word)
        if _ends_sentence(word) or not bounded and word.endswith((",", ")")):
            break
    while kept and kept[-1].strip("(),.").lower() in (_SMALL - {"ors", "anr", "etc", "ltd"}):
        kept.pop()
    return " ".join(kept).strip(" ,;:.(“\"'’”*_[")


def _name_before(text: str) -> tuple[str, int] | None:
    """"A v. B" standing right before a reference, and where it starts."""
    last = None
    for last in _VERSUS.finditer(text):
        pass
    if not last or len(text) - last.end() > 170:
        return None
    right_text = re.sub(r"(?:,?\s*(?:reported|cited)\s+(?:in|as|at))?[\s,:(\[–—-]*$", "", text[last.end():])
    left, right = _left_name(text[:last.start()]), _right_name(right_text, True)
    if not left or not right or len(right) < len(right_text.strip(" ,.")) * 0.6:
        return None  # other words stand between the name and the number
    return f"{left} v. {right}", text.rfind(left, 0, last.start())


# ── Citations and the words quoted from them ─────────────────────────────────

_QUOTED = re.compile(r"“([^“”]{20,3000})”|\"([^\"]{20,3000})\"")


def find(text: str, bare_names: bool = False) -> list[dict]:
    """Citations in the text: [{name, refs, quotes, at}], in reading order.

    bare_names also gives "A v. B" with no number, which a memorandum should not
    leave unchecked. It is off for evidence, where that is mostly a cause title.
    """
    out: list[dict] = []
    before: dict | None = None  # the citation the line above ended with
    start = 0
    for line in text.split("\n"):
        here = _in_line(line, bare_names)
        for m in _QUOTED.finditer(line):
            quote = (m.group(1) or m.group(2)).strip()
            if len(re.findall(r"\w+", quote)) < 5 or any(c["span"][0] >= m.start() and c["span"][1] <= m.end() for c in here):
                continue
            earlier = [c for c in here if c["span"][1] <= m.start()]
            owner = earlier[-1] if earlier else here[0] if here else before if not line[:m.start()].strip(" -•") else None
            if owner:
                owner["quotes"].append(quote)
        out += [{**c, "at": start + c["span"][0]} for c in here]
        if line.strip():
            before = out[-1] if here else None
        start += len(line) + 1
    for c in out:
        del c["span"]
    return out


def _in_line(line: str, bare_names: bool) -> list[dict]:
    groups: list[list[dict]] = []
    for ref in _refs(line):
        if groups and _JOIN.fullmatch(line[groups[-1][-1]["end"]:ref["start"]]):
            groups[-1].append(ref)
        else:
            groups.append([ref])
    out, done = [], 0
    for g in groups:
        near = line[max(done, g[0]["start"] - 420):g[0]["start"]]
        named = _name_before(near)
        begin = g[0]["start"] - len(near) + named[1] if named else g[0]["start"]
        out.append({"name": named[0] if named else "", "refs": [{k: r[k] for k in ("kind", "year", "court", "text", "key")} for r in g],
                    "quotes": [], "span": (begin, g[-1]["end"])})
        done = g[-1]["end"]
    if bare_names:
        for m in _VERSUS.finditer(line):
            if any(c["span"][0] <= m.start() <= c["span"][1] for c in out):
                continue
            left, right = _left_name(line[:m.start()]), _right_name(line[m.end():], False)
            if left and right and names(left) and names(right):
                out.append({"name": f"{left} v. {right}", "refs": [], "quotes": [], "span": (m.start() - len(left) - 1, m.end() + len(right) + 1)})
        out.sort(key=lambda c: c["span"])
    return out


# ── Comparing names ──────────────────────────────────────────────────────────

_NOISE = {"the", "of", "and", "ors", "or", "anr", "another", "others", "other", "etc", "by", "through", "its", "in", "for", "at", "on", "vs",
          "ltd", "limited", "pvt", "private", "co", "company", "corpn", "ms", "mis", "shri", "smt", "sri", "dr", "mr", "mrs", "lrs", "dead", "thr",
          "retd", "with", "versus", "re", "no", "to", "secretary", "rep", "represented"}
_SHORT = {"uoi": "union india", "cit": "commissioner income tax", "sbi": "state bank india", "lic": "life insurance corporation india",
          "govt": "government", "comm": "commissioner", "commr": "commissioner", "corp": "corporation", "nct": "delhi",
          "cbi": "central bureau investigation", "rbi": "reserve bank india", "sebi": "securities exchange board india"}
_STATES = [(re.compile(rf"\b{a}\.?\s?(?:&|and)?\s?{b}\b\.?"), f" {full} ") for a, b, full in (
    ("m", "p", "madhya pradesh"), ("u", "p", "uttar pradesh"), ("a", "p", "andhra pradesh"), ("h", "p", "himachal pradesh"),
    ("t", "n", "tamil nadu"), ("w", "b", "west bengal"), ("j", "k", "jammu kashmir"))]
COMMON = {"state", "union", "india", "commissioner", "income", "tax", "government", "corporation", "pradesh", "singh", "kumar", "ram", "bank",
          "central", "delhi", "maharashtra", "kerala", "karnataka", "bihar", "punjab", "haryana", "gujarat", "rajasthan", "bengal", "west",
          "tamil", "nadu", "uttar", "madhya", "andhra", "assam", "orissa", "himachal", "jammu", "kashmir", "board", "municipal", "district", "collector", "court", "high"}


def words(name: str) -> list[str]:
    """The words of a party's name that tell it apart, for looking up and comparing."""
    text = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    text = re.sub(r"['’]", "", text)
    for short, full in _STATES:
        text = short.sub(full, text)
    # "C.E.S.C." and "R. M. D." are one word. Two initials are left out: people write them in many ways.
    text = re.sub(r"\b(?:[a-z][. ]{1,2}){2,}[a-z]\b", lambda m: re.sub(r"[. ]", "", m.group()), text)
    out: list[str] = []
    for word in re.findall(r"[a-z0-9]+", text):
        out += _SHORT.get(word, word).split()
    return list(dict.fromkeys(x for x in out if len(x) > 1 and x not in _NOISE and not x.isdigit()))


names = words


def _same_word(a: str, b: str) -> bool:
    return a == b or min(len(a), len(b)) >= 5 and difflib.SequenceMatcher(None, a, b, autojunk=False).ratio() >= 0.84


def _covered(cited: list[str], real: list[str]) -> float:
    if not cited or not real:
        return 0.0
    a, b = "".join(cited), "".join(real)
    if len(a) >= 8 and difflib.SequenceMatcher(None, a, b, autojunk=False).ratio() >= 0.86:
        return 1.0  # the same letters with the spaces elsewhere
    hits = [x for x in cited if any(_same_word(x, y) for y in real)]
    # "Union" alone must not make "Union Bank" out of "Union of India".
    weight = lambda xs: sum(0.4 if x in COMMON else 1.0 for x in xs)  # noqa: E731
    return weight(hits) / weight(cited)


def _tail(cited: list[str], real: list[str]) -> list[str]:
    """Words read by mistake before the name ("Counsel cited Jacob Mathew") are dropped,
    but only when what is left is all of, or most of, the real name."""
    for n in range(1, len(cited)):
        rest = cited[n:]
        if set(rest) - COMMON and _covered(rest, real) == 1.0 and _covered(real, rest) >= 0.6:
            return rest
    return cited


def split_name(name: str) -> tuple[str, str]:
    m = _VERSUS.search(name)
    return (name[:m.start()], name[m.end():]) if m else (name, "")


def one_party(cited: str, petitioner: str, respondent: str) -> bool:
    """One side is clearly the same, by a word that tells it apart."""
    real = [words(petitioner), words(respondent)]
    return any(set(side) - COMMON and max(_covered(side, r) for r in real) >= 0.8 for side in map(words, split_name(cited)))


def same_case(cited: str, petitioner: str, respondent: str) -> float:
    """How well a cited name fits a real case, 0 to 1. Parties may be the other way round."""
    left, right = (words(x) for x in split_name(cited))
    p, r = words(petitioner), words(respondent)
    if not right:
        return max(_covered(left, p), _covered(left, r)) * 0.7
    return max(min(_covered(_tail(left, p), p), _covered(right, r)), min(_covered(left, r), _covered(right, p)) - 0.01)


# ── Comparing quoted words ───────────────────────────────────────────────────

_GAP = re.compile(r"\[?(?:\.\s?){3,}\]?|\[?…\]?|(?:\*\s?){3,}|\[\s*\]")
_HEADER = re.compile(r"SUPREME COURT REPORTS|\bv\.?\s.{0,80}\s\d{1,4}\s*$|^\W*\d{1,4}\s.{0,80}\bv\.?\s|DIGITAL SUPREME COURT|^\W*[\[(]\d{4}[\])J].{0,20}S\.?C\.?R", re.I)


def _tokens(text: str) -> list[tuple[str, str]]:
    text = unicodedata.normalize("NFKC", text).replace("\u00ad\n", "").replace("\u00ad", "").replace("’", "'")
    text = re.sub(r"(?<=[a-z])-\s*\n\s*(?=[a-z])", "", text)
    return [(re.sub(r"\W", "", m).lower(), m) for m in re.findall(r"\w+(?:'\w+)?", text)]


CUT = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]\s*")  # the sign for a word cut at the end of a line


def clean_page(text: str) -> str:
    """A page of a law report without its running title and the letters in its margin."""
    lines = [x for x in CUT.sub("", text).replace("\r", "").split("\n") if x.strip()]
    kept = [x for n, x in enumerate(lines) if not re.fullmatch(r"\W*(?:[A-Ha-h]|\d{1,4})\W*", x) and not (n < 14 and len(x) < 130 and _HEADER.search(x))]
    return "\n".join(kept)


def compare_quote(quote: str, pages: list[str]) -> dict:
    """Is the quotation in the judgment, word for word?

    result: exact | differs | not_found | too_short. "differs" gives the
    closest passage and the words that are not the same.
    """
    source: list[tuple[str, str, int]] = []
    for n, page in enumerate(pages, 1):
        source += [(norm, raw, n) for norm, raw in _tokens(clean_page(page))]
    # A capital letter alone is usually the A to H printed in the margin of the reports.
    margin = [bool(re.fullmatch(r"[A-H]", raw)) for _, raw, _ in source]
    slim = [i for i in range(len(source)) if not margin[i]]
    parts = [p for p in ([t for t, _ in _tokens(x)] for x in _GAP.split(quote)) if p]
    if sum(map(len, parts)) < 5:
        return {"result": "too_short", "page": None, "source": "", "differences": []}
    first_page, after, exact = None, 0, True
    worst: dict | None = None
    for part in parts:
        hit = _exact(part, source, list(range(len(source))), after) or _exact(part, source, slim, after)
        if hit:
            first_page = first_page or source[hit[0]][2]
            after = hit[1] + 1
            continue
        exact = False
        near = _nearest(part, source, slim)
        if not near:
            return {"result": "not_found", "page": first_page, "source": "", "differences": []}
        first_page = first_page or near["page"]
        if not worst or near["score"] < worst["score"]:
            worst = near
    if exact:
        return {"result": "exact", "page": first_page, "source": "", "differences": []}
    return {"result": "differs", "page": worst["page"], "source": worst["source"], "differences": worst["differences"]}


def _exact(part: list[str], source: list, index: list[int], after: int) -> tuple[int, int] | None:
    index = [i for i in index if i >= after]
    joined = " " + " ".join(source[i][0] for i in index) + " "
    at = joined.find(" " + " ".join(part) + " ")
    if at < 0:
        return None
    first = joined.count(" ", 0, at + 1) - 1
    return index[first], index[first + len(part) - 1]


def _nearest(part: list[str], source: list, index: list[int]) -> dict | None:
    """The passage most like the quotation, if one is at all close."""
    norm = [source[i][0] for i in index]
    size = 3 if len(part) >= 12 else 2
    wanted: dict[tuple, list[int]] = {}
    for i in range(len(part) - size + 1):
        wanted.setdefault(tuple(part[i:i + size]), []).append(i)
    votes: dict[int, int] = {}
    for j in range(len(norm) - size + 1):
        for i in wanted.get(tuple(norm[j:j + size]), ()):
            votes[(j - i) // 8] = votes.get((j - i) // 8, 0) + 1
    best = None
    for bucket in sorted(votes, key=lambda b: -votes[b] - votes.get(b + 1, 0))[:4]:
        lo = max(0, bucket * 8 - 8)
        window = norm[lo:lo + len(part) + 32]
        blocks = [b for b in difflib.SequenceMatcher(None, part, window, autojunk=False).get_matching_blocks() if b.size]
        score = sum(b.size for b in blocks) / len(part)
        if blocks and (not best or score > best[0]):
            best = (score, lo, blocks)
    if not best or best[0] < 0.6:
        return None
    score, lo, blocks = best
    begin = max(0, lo + blocks[0].b - blocks[0].a)
    end = min(len(norm), lo + blocks[-1].b + blocks[-1].size + len(part) - blocks[-1].a - blocks[-1].size)
    raw = [source[i][1] for i in index[begin:end]]
    differences = []
    for tag, a1, a2, b1, b2 in difflib.SequenceMatcher(None, part, norm[begin:end], autojunk=False).get_opcodes():
        if tag != "equal":
            differences.append({"quoted": " ".join(part[a1:a2]), "judgment": " ".join(raw[b1:b2])})
    return {"score": score, "page": source[index[begin]][2], "source": " ".join(raw), "differences": differences[:12]}


# ── Citations of one matter ──────────────────────────────────────────────────

def key_of(c: dict) -> str:
    return c["refs"][0]["key"] if c["refs"] else "name|" + "|".join(sorted(words(c["name"])))


def gather(places: list[tuple[dict, str, bool]], own_names: list[str], limit: int = 200) -> tuple[list[dict], bool]:
    """One entry for each cited case, with every place it is cited.

    places: (where, text, bare_names). own_names: the parties of this matter,
    whose own cause title is not a citation.
    Gives the entries, and whether some were left out because of the limit.
    """
    out: dict[str, dict] = {}
    by_ref: dict[str, str] = {}
    own = [set(words(n)) for n in own_names if words(n)]
    more = False
    for where, text, bare in places:
        found = find(text, bare)
        if not found and where["where"] == "authority":
            found = [{"name": text.strip(), "refs": [], "quotes": []}]  # not written like a citation, but somebody has to look at it
        for c in found:
            if not c["refs"]:
                sides = [set(words(x)) for x in split_name(c["name"])]
                if sum(any(s <= o or o <= s for o in own) for s in sides) >= 2 or any(set(words(c["name"])) <= o for o in own):
                    continue
            key = next((by_ref[r["key"]] for r in c["refs"] if r["key"] in by_ref), key_of(c))
            if not c["refs"]:
                key = next((k for k, e in out.items() if e["name"] and same_case(c["name"], *split_name(e["name"])) >= 0.9), key)
            entry = out.get(key)
            if not entry:
                if len(out) >= limit:
                    more = True
                    continue
                entry = out[key] = {"id": sha(key)[:16], "name": "", "refs": [], "quotes": [], "places": []}
            entry["name"] = entry["name"] or c["name"]
            for r in c["refs"]:
                if by_ref.setdefault(r["key"], key) == key and r not in entry["refs"]:
                    entry["refs"].append(r)
            for q in c["quotes"] + ([where["quote"]] if where.get("quote") else []):
                if q not in entry["quotes"] and len(entry["quotes"]) < 6:
                    entry["quotes"].append(q)
            place = {k: v for k, v in where.items() if k != "quote"}
            if place not in entry["places"] and len(entry["places"]) < 20:
                entry["places"].append(place)
    return list(out.values()), more
