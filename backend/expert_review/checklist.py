"""The first look: a fixed checklist, no AI. It finds wording and gaps; it does not decide anything.

Each market has its own rules file. A rule either finds wording that is worth
changing, or notices that a topic is missing. "Missing" is only said when every
page of the document could be read.
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Callable

from . import logic

NUMBER = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "un": 1, "deux": 2, "trois": 3, "quatre": 4, "cinq": 5}


@dataclass
class Hit:
    page: int
    quote: str
    values: dict


@dataclass
class Rule:
    """`topic`, `current`, `recommended` and `why` are {language: text}; `law` names what the expert should check.
    find: gives a Hit when the wording needs a change. absent: a pattern; the rule fires when nothing matches it."""
    topic: dict
    current: dict
    recommended: dict
    why: dict
    law: dict | None = None
    find: Callable[[list[dict]], Hit | None] | None = None
    absent: str | None = None
    party: str | None = None


def _sentence(text: str, start: int, end: int) -> str:
    left = max(text.rfind(". ", 0, start) + 1, text.rfind("\n\n", 0, start) + 1, 0)
    stop = [i for i in (text.find(". ", end), text.find("\n\n", end)) if i != -1]
    return " ".join(text[left:(min(stop) + 1 if stop else len(text))].split())[:300]


def matches(pages: list[dict], pattern: str):
    for p in pages:
        for m in re.finditer(pattern, p["text"], re.I):
            yield p, m, _sentence(p["text"], m.start(), m.end())


def wording(pattern: str, unless: str | None = None) -> Callable[[list[dict]], Hit | None]:
    def find(pages):
        for p, m, quote in matches(pages, pattern):
            if not (unless and re.search(unless, quote, re.I)):
                return Hit(p["page"], quote, {})
        return None
    return find


def look(rules: list[Rule], pages: list[dict], all_read: bool, party: str | None, lang: str) -> list[dict]:
    pages = [{"page": p["page"], "text": re.sub(r"[ \t]*\n(?!\s*\n)[ \t]*", " ", p["text"] or "")} for p in pages]
    say = lambda d: (d or {}).get(lang) or (d or {}).get("en", "")
    out = []
    for r in rules:
        if r.party and r.party != party:
            continue
        hit = None
        if r.absent is not None:
            if not all_read or any(True for _ in matches(pages, r.absent)):
                continue
        else:
            hit = r.find(pages)
            if not hit:
                continue
        values = {k: (v.get(lang) or v["en"]) if isinstance(v, dict) else v for k, v in (hit.values if hit else {}).items()}
        out.append(logic.row(say(r.topic).format(**values), say(r.current).format(**values), say(r.recommended).format(**values),
                             say(r.why), say(r.law), hit.quote if hit else "", hit.page if hit else None))
    return out


# ── Finders the markets share ────────────────────────────────────────────────

_DAYS = (r"\bnet[\s-]*(\d{1,3})\b"
         r"|\b(?:pay(?:s|able|ment|ments)?|paid|invoices?|pa(?:yer|iement|iements)|factures?)\b[^.]{0,140}?\(?\b(\d{1,3})\)?\s*(?:calendar\s+|business\s+|working\s+)?(?:days|jours)\b")


def payment_days(wrong: Callable[[int], bool]) -> Callable:
    def find(pages):
        for p, m, quote in matches(pages, _DAYS):
            days = int(m.group(1) or m.group(2))
            if wrong(days):
                return Hit(p["page"], quote, {"days": days})
        return None
    return find


CAP = (r"\b(?:limit(?:ation)?|cap(?:ped)?|aggregate|maximum|total)\b[^.]{0,80}\bliabilit(?:y|ies)\b"
       r"|\bliabilit(?:y|ies)\b[^.]{0,120}\b(?:not\s+exceed|limited\s+to|capped)\b"
       r"|\bresponsabilit[ée][^.]{0,120}\b(?:limit[ée]e?|plafonn[ée]e?|n['’]exc[èe]de)")
UNLIMITED = (r"\bunlimited\b[^.]{0,60}\bliab|\bliab\w*\b[^.]{0,80}\b(?:unlimited|uncapped|without\s+(?:any\s+)?limit|not\s+be\s+limited)"
             r"|\bresponsabilit[ée][^.]{0,80}\b(?:illimit[ée]e?|sans\s+limite)")


def no_cap(pages: list[dict]) -> Hit | None:
    for p, _, quote in matches(pages, UNLIMITED):
        return Hit(p["page"], quote, {})
    return None


def auto_renewal(pages: list[dict]) -> Hit | None:
    pattern = r"\bauto(?:matic(?:ally)?)?[\s-]*renew\w*|\brenew\w*\s+automatically|\brenouvel\w*\s+automatique\w*|\bautomatiquement\s+renouvel\w*"
    for p, _, quote in matches(pages, pattern):
        notice = re.search(r"(\d{1,3})\)?\s*(?:days|jours)", quote, re.I)
        if notice and int(notice.group(1)) <= 60:
            continue
        term = re.search(r"\b(\d{1,2}|one|two|three|four|five|un|deux|trois|quatre|cinq)\)?[\s-]*(?:\(\d+\)\s*)?(year|month|an|mois)s?\b", quote, re.I)
        if not term:
            return Hit(p["page"], quote, {"term": {"en": "Automatic renewal", "fr": "Renouvellement automatique"}})
        n = int(NUMBER.get(term.group(1).lower(), term.group(1)))
        month = term.group(2).lower() in ("month", "mois")
        fr = f"{n} mois" if month else f"{n} an{'s' if n > 1 else ''}"
        return Hit(p["page"], quote, {"term": {"en": f"{n}-{'month' if month else 'year'} automatic renewal", "fr": f"Renouvellement automatique de {fr}"}})
    return None


def one_way_indemnity(pages: list[dict]) -> Hit | None:
    both = r"\b(?:each|either|both|mutual\w*|chaque|chacune?|mutuel\w*)\b[^.]{0,80}\b(?:indemnif|indemnis)"
    if any(True for _ in matches(pages, both)):
        return None
    found = list(matches(pages, r"\b(?:shall|will|agrees\s+to|must|devra|doit|s['’]engage\s+à)\b[^.]{0,30}\b(?:indemnif\w*|indemnis\w*|hold\s+harmless)"))
    who = {re.split(r"\b(?:shall|will|agrees|must|devra|doit|s['’]engage)\b", q, flags=re.I)[0].lower().split()[-1:][0] if q.split() else "" for _, _, q in found}
    if found and len(who) == 1:
        return Hit(found[0][0]["page"], found[0][2], {})
    return None


def stale_review(topic: str, year: int) -> Callable:
    """A policy that says it was last reviewed more than a year ago."""
    def find(pages):
        pattern = rf"(?:{topic})[^\n]{{0,400}}?\b(?:(?:last\s+)?(?:review|updat|revis)\w*|r[ée]vis\w*|mise?\s+[àa]\s+jour)\b[^\n.]{{0,40}}?\b((?:19|20)\d\d)\b"
        for p, m, quote in matches(pages, pattern):
            if int(m.group(1)) < year - 1:
                return Hit(p["page"], quote, {"year": m.group(1)})
        return None
    return find


# ── Cash flow ────────────────────────────────────────────────────────────────

_CASH = {
    "en": {"short": ("Running out of cash", "Cash falls to {low} in week {week}", "Bring receipts forward, move payments, or arrange credit before week {week}", "The table shows less than zero at the end of {n} week(s)."),
           "thin": ("Lowest point", "Low point of {low} in week {week}", "Keep at least one payroll run ({pay}) in the bank", "At the lowest point there is less cash than your largest weekly payroll."),
           "one": ("Relying on one receipt", "{share}% of all receipts arrive in week {week}", "Plan for that payment arriving two weeks late", "If one large payment is late, the rest of the plan changes."),
           "assume": ("Assumptions", "No assumptions written down", "State when customers are expected to pay", "A forecast can only be checked against what it assumes.")},
    "fr": {"short": ("Manque de liquidités", "L’encaisse tombe à {low} à la semaine {week}", "Devancer des encaissements, reporter des paiements ou prévoir du crédit avant la semaine {week}", "Le tableau passe sous zéro à la fin de {n} semaine(s)."),
           "thin": ("Point le plus bas", "Creux de {low} à la semaine {week}", "Garder au moins une paie ({pay}) en banque", "Au point le plus bas, l’encaisse est inférieure à votre plus grosse paie hebdomadaire."),
           "one": ("Dépendance à un seul paiement", "{share} % des encaissements arrivent à la semaine {week}", "Prévoir que ce paiement arrive deux semaines en retard", "Si un gros paiement tarde, tout le reste du plan change."),
           "assume": ("Hypothèses", "Aucune hypothèse écrite", "Indiquer quand les clients devraient payer", "Une prévision ne se vérifie que par rapport à ses hypothèses.")},
}


def cash_look(cash: dict, lang: str, money: Callable[[float], str]) -> list[dict]:
    f, words, out = logic.forecast(cash), _CASH.get(lang, _CASH["en"]), []
    receipts, pay = cash["lines"]["receipts"], max(cash["lines"]["payroll"])
    values = {"low": money(f["low"]), "week": f["low_week"], "pay": money(pay), "n": len(f["short_weeks"])}
    if f["short_weeks"]:
        out.append("short")
    elif f["low"] < pay:
        out.append("thin")
    rows = [logic.row(*(t.format(**values) for t in words[k])) for k in out]
    if sum(receipts) and max(receipts) / sum(receipts) > 0.4:
        values |= {"share": round(100 * max(receipts) / sum(receipts)), "week": receipts.index(max(receipts)) + 1}
        rows.append(logic.row(*(t.format(**values) for t in words["one"])))
    if not cash["assumptions"]:
        rows.append(logic.row(*words["assume"]))
    return rows
