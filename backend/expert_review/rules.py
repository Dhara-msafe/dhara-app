"""What to look for in India. A STARTER list: no Indian advocate or HR professional has approved it.

The four labour codes replaced the older Acts from 21 November 2025, and States
are still making their own rules under them, so the expert must confirm each
point for the State concerned. This is not advice to the client.
"""
from datetime import date

from .checklist import CAP, Rule, auto_renewal, no_cap, one_way_indemnity, payment_days, stale_review

VERSION, APPROVED_BY = "in-starter-1", None
COUNTRY, CURRENCY, PAGE = "IN", "INR", "a4"
# Advocates are NOT listed. The Bar Council of India's rule 36 bars soliciting work, and in July 2024 it
# told State councils to act against advocates seeking work through online portals. A client enters the
# code of an advocate they already chose.
LISTED = ("hr", "finance")
REGIONS = ()


def money(v: float) -> str:
    whole = f"{abs(v):.0f}"
    head, tail = whole[:-3], whole[-3:]
    groups = []
    while head:
        groups.insert(0, head[-2:])
        head = head[:-2]
    return f"{'-' if v < 0 else ''}₹{','.join([*groups, tail])}"


def _t(text: str) -> dict:
    return {"en": text}


_NOTHING = _t("Nothing about this")

LEGAL = [
    Rule(_t("Payment"), _t("Net {days}"), _t("Net 30"), _t("You wait a long time to be paid. Small businesses have extra protection for late payment."),
         _t("Check: MSMED Act 2006, sections 15 and 16"), find=payment_days(lambda d: d > 30), party="supplier"),
    Rule(_t("Payment"), _t("Net {days}"), _t("Net 30"), _t("You have little time to check an invoice before paying."), find=payment_days(lambda d: d < 30), party="buyer"),
    Rule(_t("Liability"), _t("Uncapped liability"), _t("Capped at 12 months of fees"), _t("One claim could cost more than the whole contract is worth."), find=no_cap, party="supplier"),
    Rule(_t("Liability"), _t("No limit on liability found"), _t("Capped at 12 months of fees"), _t("Without a limit, one claim could cost more than the contract is worth."),
         absent=CAP + r"|unlimited|uncapped|without\s+(?:any\s+)?limit|not\s+be\s+limited", party="supplier"),
    Rule(_t("Renewal"), _t("{term}"), _t("Right to leave on 60 days' notice"), _t("The contract continues by itself, with no clear way out."), find=auto_renewal),
    Rule(_t("Indemnity"), _t("Only one side covers losses"), _t("Each side covers the losses it causes"), _t("Check which side is promising, and for what."), find=one_way_indemnity),
    Rule(_t("Ending the contract"), _NOTHING, _t("30 days' notice, with time to fix a breach"), _t("Neither side can tell how to end it."), absent=r"\bterminat"),
    Rule(_t("Confidentiality"), _NOTHING, _t("Both sides keep information confidential"), _t("Business information shared under the contract is not protected by it."), absent=r"\bconfiden|\bnon-disclosure"),
    Rule(_t("Personal data"), _NOTHING, _t("Data clause: use, security and breach notice"), _t("Needed if either side handles customer or employee data."),
         _t("Check: Digital Personal Data Protection Act 2023"), absent=r"\bpersonal\s+(?:information|data)|\bprivacy\b|\bdata\s+protection"),
    Rule(_t("Settling disputes"), _NOTHING, _t("Name the court, or the seat of arbitration"), _t("A dispute could start with an argument about where to go."), absent=r"\barbitrat|\bjurisdiction|\bmediation"),
    Rule(_t("Governing law"), _NOTHING, _t("Say that the laws of India apply"), _t("Most useful when one side is outside India."), absent=r"\bgovern(?:ed|ing)\b[^.]{0,30}\blaws?\b|\bgoverned\s+by\b|\blaws\s+of\s+india"),
]

HR = [
    Rule(_t("Overtime"), _t("No overtime rules or records"), _t("Record hours and pay overtime at twice the normal rate"), _t("Overtime must be paid at not less than twice the normal rate, and registers must be kept."),
         _t("Check: Code on Wages 2019, sections 14 and 50"), absent=r"\bovertime"),
    Rule(_t("Sexual harassment"), _t("No sexual harassment policy"), _t("Policy that names the Internal Committee and how to complain"), _t("Workplaces with ten or more workers need an Internal Committee."),
         _t("Check: Sexual Harassment of Women at Workplace Act 2013, sections 4 and 19"), absent=r"\bsexual\s+harassment|\bposh\b|\binternal\s+(?:complaints?\s+)?committee"),
    Rule(_t("Sexual harassment"), _t("Harassment policy last reviewed in {year}"), _t("Review it, and check who sits on the Internal Committee"), _t("Committee members serve for three years at most, so an old policy may name people whose term has ended."),
         _t("Check: Sexual Harassment of Women at Workplace Act 2013, sections 4 and 19"), find=stale_review(r"\bharassment|\bposh\b", date.today().year)),
    Rule(_t("Health and safety"), _t("No safety program"), _t("Safety section: hazards, training and who is responsible"), _t("Every employer must keep the workplace free from known hazards."),
         _t("Check: Occupational Safety, Health and Working Conditions Code 2020, section 6"), absent=r"\bhealth\s+and\s+safety|\bsafety\s+(?:policy|program|training|committee)|\boccupational\s+safety"),
    Rule(_t("Appointment letters"), _NOTHING, _t("Every employee gets an appointment letter"), _t("Employers must give one to each employee."),
         _t("Check: Occupational Safety, Health and Working Conditions Code 2020, section 6"), absent=r"\bappointment\s+letter|\bletter\s+of\s+appointment|\boffer\s+letter"),
    Rule(_t("Pay day"), _NOTHING, _t("Monthly wages paid before the 7th of the next month"), _t("The handbook should say when wages are paid."),
         _t("Check: Code on Wages 2019, section 17"), absent=r"\bpay\s*day|\b(?:wages|salary|salaries)\b[^.]{0,80}\b(?:paid|credited|day)\b"),
    Rule(_t("Maternity leave"), _NOTHING, _t("Maternity leave and return to work"), _t("Paid maternity leave is a legal right for many employees."),
         _t("Check: Code on Social Security 2020, Chapter VI"), absent=r"\bmaternity"),
    Rule(_t("Leave"), _NOTHING, _t("State yearly leave, sick leave and holidays"), _t("State rules on leave differ."), absent=r"\b(?:annual|earned|privilege|sick|casual)\s+leave"),
    Rule(_t("Grievances"), _NOTHING, _t("How to raise a grievance, and who decides"), _t("Workplaces with 20 or more workers need a Grievance Redressal Committee."),
         _t("Check: Industrial Relations Code 2020, section 4"), absent=r"\bgrievance"),
    Rule(_t("Ending employment"), _NOTHING, _t("State notice and final pay on leaving"), _t("Final wages are due within two working days of leaving."),
         _t("Check: Code on Wages 2019, section 17"), absent=r"\bterminat|\bresign|\bnotice\s+period"),
]
