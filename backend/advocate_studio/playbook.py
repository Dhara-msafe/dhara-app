"""Contract review: what to look for, clause by clause, for each side.

These are negotiating preferences and questions, not statements of what the
law requires. No India-qualified reviewer has approved them yet, so the app
labels the playbook "starter" and every result needs the advocate's decision.
"""
from __future__ import annotations

import re

VERSION = "starter-1"
APPROVED_BY = None  # name of the India-qualified advocate, once there is one

# id, name, severity, words that show the clause, why it matters, wording for each side
_RULES = [
    ("payment", "Payment terms", "high", r"\bpay(?:ment|able|s)?\b.{0,120}\b(?:days?|invoice|due)\b|\binvoice\b.{0,80}\bdays?\b",
     "Is there one clear due date, and what happens if payment is late?",
     {"supplier": "The Buyer shall pay each undisputed invoice within 30 days of receiving it. Late amounts carry simple interest at [rate]% a year from the due date.",
      "buyer": "The Buyer shall pay each undisputed invoice within 60 days of receiving it and accepting the goods or services. The Buyer may withhold any amount it disputes in good faith."}),
    ("liability", "Limit of liability", "high", r"\b(?:limit(?:ation)?|cap|aggregate|maximum)\b.{0,60}\bliabilit(?:y|ies)\b|\bliabilit(?:y|ies)\b.{0,80}\b(?:shall\s+not\s+exceed|limited\s+to|capped)\b",
     "Is there a cap, does it cover both sides, and what is outside it?",
     {"supplier": "Each party's total liability under this Agreement shall not exceed the fees paid in the 12 months before the claim. This does not limit liability that cannot be limited by law.",
      "buyer": "The Supplier's total liability shall not exceed [multiple] times the annual fees. The limit does not apply to breach of confidentiality, infringement, fraud or wilful default."}),
    ("indemnity", "Indemnity", "high", r"\bindemnif(?:y|ies|ied|ication)\b|\bindemnity\b|\bhold\s+harmless\b",
     "Who covers whose losses, for what, and is it one-sided?",
     {"supplier": "The Supplier shall indemnify the Buyer only for third-party claims that the services infringe that party's intellectual property, if told promptly and given control of the defence.",
      "buyer": "The Supplier shall indemnify the Buyer against losses from third-party claims caused by the Supplier's breach, negligence or infringement."}),
    ("termination", "Ending the agreement", "medium", r"\bterminat(?:e|ion|ed)\b",
     "Can your client leave, on how much notice, and is there time to put a breach right?",
     {"supplier": "Either party may end this Agreement on 30 days' written notice if the other commits a material breach and does not put it right in that time. The Buyer shall pay for all work done up to the end date.",
      "buyer": "The Buyer may end this Agreement at any time on 30 days' written notice, and at once if the Supplier's material breach is not put right within 15 days of notice."}),
    ("confidentiality", "Confidentiality", "medium", r"\bconfidential(?:ity)?\b|\bnon-disclosure\b",
     "Does it bind both sides, and how long does it last?",
     {"supplier": "Each party shall keep the other's confidential information secret for 3 years after this Agreement ends.",
      "buyer": "The Supplier shall keep the Buyer's confidential information secret during this Agreement and for 5 years after it ends, and shall return or delete it on request."}),
    ("ip", "Intellectual property", "medium", r"\bintellectual\s+property\b|\bcopyright\b|\bownership\s+of\s+(?:the\s+)?(?:work|deliverables)\b",
     "Who owns what is made under the agreement, and from when?",
     {"supplier": "The Supplier keeps its existing materials. Rights in the deliverables pass to the Buyer only when all fees for them are paid.",
      "buyer": "All rights in the deliverables pass to the Buyer when they are created. The Buyer has a permanent licence to any existing material in them."}),
    ("disputes", "Settling disputes", "high", r"\barbitrat(?:ion|or|ors|ed)\b|\bmediation\b|\bexclusive\s+jurisdiction\b|\bdispute\s+resolution\b",
     "Court or arbitration, where, and how is an arbitrator chosen?",
     {"supplier": "Disputes shall be settled by a sole arbitrator appointed by both parties. The seat is [city], India, and the language is English.",
      "buyer": "Disputes shall be settled by a sole arbitrator appointed by both parties. The seat is [city], India, and the language is English."}),
    ("law", "Governing law", "medium", r"\bgoverned\s+by\b|\bgoverning\s+law\b|\blaws\s+of\s+india\b",
     "Which country's law applies, and does it fit the dispute clause?",
     {"supplier": "This Agreement is governed by the laws of India.", "buyer": "This Agreement is governed by the laws of India."}),
    ("renewal", "Renewal", "low", r"\b(?:auto(?:matic(?:ally)?)?[\s-]*)?renew(?:al|ed|s)?\b",
     "Does it renew by itself, and how is that stopped?",
     {"supplier": "This Agreement renews for 12 months at a time unless either party gives 30 days' written notice before it ends.",
      "buyer": "This Agreement renews only if both parties agree in writing."}),
    ("force", "Events outside control", "low", r"\bforce\s+majeure\b|\bact\s+of\s+god\b|\bbeyond\s+(?:its|the|their)\s+(?:reasonable\s+)?control\b",
     "What counts, does it excuse payment, and when can a party leave?",
     {"supplier": "A party is not liable for delay caused by events outside its reasonable control. Payment for work already done stays due.",
      "buyer": "A party is not liable for delay caused by events outside its reasonable control. The Buyer may end this Agreement if the delay lasts more than 60 days."}),
]
PARTIES = ("supplier", "buyer")


def run(passages: list[dict], party: str, whole_document_read: bool) -> list[dict]:
    """One finding for each rule. "missing" is only said when all pages and
    schedules were read; otherwise the honest answer is "cannot_say"."""
    findings = []
    for rule_id, name, severity, pattern, question, wording in _RULES:
        hits = [p for p in passages if re.search(pattern, p["text"], re.I | re.S)][:6]
        findings.append({
            "id": rule_id, "name": name, "severity": severity, "kind": "preference",
            "result": "found" if hits else "missing" if whole_document_read else "cannot_say",
            "passages": [{"n": p["n"], "page": p["page"], "text": p["text"]} for p in hits],
            "question": question, "proposal": wording[party], "decision": None, "history": [],
        })
    return findings
