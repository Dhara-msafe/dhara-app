"""Keeps the person's own details out of what the AI reads for a complaint.

Their name, address and phone, and every phone number, account number, email
and UPI ID in the text, are replaced by a code such as PRIVATE_PHONE_1 before
the request, and put back in the answer on our own server.

Not covered, because no fixed rule can find it: names of OTHER people, and
places, inside the story the person tells.
"""
import re
from typing import Any, Optional

_SEP = r"[ \-]"
_NUMBER = re.compile(
    rf"(?<![\w.])\+?(?:\d{{9,19}}"                                   # one unbroken run
    rf"|(?:91{_SEP}?)?\d{{5}}{_SEP}\d{{5}}|91{_SEP}\d{{10}}|(?:91{_SEP}?)?\d{{3}}{_SEP}\d{{3}}{_SEP}\d{{4}}"
    rf"|(?:91{_SEP}?)?\d{{4}}{_SEP}\d{{3}}{_SEP}\d{{3}}|0\d{{2,4}}{_SEP}\d{{6,8}}"
    rf"|\d{{4}}(?:{_SEP}\d{{4}}){{2,3}}|\d{{2}}{_SEP}\d{{6}}{_SEP}\d{{6}}{_SEP}\d)(?!\d)"
)
_CONTACT = re.compile(r"[\w.+\-]+@[\w\-]+(?:\.[\w\-]+)*")
_CODE = re.compile(r"PRIVATE_[A-Z]+_\d+")

# "My name is ..." and "I live at ..." in the person's own sentence.
_STOP = r"(?=\s*(?:[,;\n।!]|\.(?:\s|$)|$)|\s+(?:and|not|instead|but|aur|और|आणि|மற்றும்|नहीं)\s)"
_STOP_ADDRESS = r"(?=\s*(?:[;\n।]|\.(?:\s|$)|$)|\s+(?:and|not|instead|but|when|where|aur|और|आणि|மற்றும்)\s)"
_OWN_NAME = [
    r"\bmy (?:correct |full |real |own )?name (?:is|should be|as|to|:)\s*(?:mr\.? |mrs\.? |ms\.? )?(.{2,60}?)" + _STOP,
    r"मेरा (?:सही |पूरा )?नाम (.{2,60}?)(?= है| हैं|[,;।\n]|$)",
    r"माझे (?:खरे |पूर्ण )?नाव (.{2,60}?)(?= आहे|[,;।.\n]|$)",
    r"என் (?:சரியான |முழு )?பெயர் (.{2,60}?)" + _STOP,
    r"\bmera (?:sahi |pura )?na+m (.{2,60}?)(?= hai\b|[,;.\n]|$)",
]
_OWN_ADDRESS = [
    r"\bmy (?:correct |full |home |own |house )?address (?:is|should be|as|to|:)\s*(.{4,200}?)" + _STOP_ADDRESS,
    r"\bi (?:live|stay|reside) (?:at|in)\s+(.{4,200}?)" + _STOP_ADDRESS,
    r"मेरा (?:सही |पूरा )?पता (.{4,200}?)(?= है| हैं|[;।\n]|$)",
    r"माझा (?:खरा |पूर्ण )?पत्ता (.{4,200}?)(?= आहे|[;।\n]|$)",
    r"என் (?:சரியான |முழு )?முகவரி (.{4,200}?)" + _STOP_ADDRESS,
]

AI_NOTE = (
    "Codes such as PRIVATE_NAME_1, PRIVATE_ADDRESS_1 or PRIVATE_PHONE_1 stand for details kept private. "
    "Copy a code exactly as it is, in capital English letters, in every language. "
    "Never translate, change, explain or leave out a code, and never make up a new one."
)


class PrivateDetails:
    def __init__(self, name: Optional[str] = None, address: Optional[str] = None, phone: Optional[str] = None):
        self._real: dict[str, str] = {}
        self.name = self.hide("NAME", name)
        self.address = self.hide("ADDRESS", address)
        self.phone = self.hide("PHONE", phone)

    def hide(self, kind: str, value: Any) -> Optional[str]:
        """The code for a value. The same value always gets the same code."""
        value = str(value or "").strip()
        if not value:
            return None
        for code, real in self._real.items():
            if real == value:
                return code
        code = f"PRIVATE_{kind}_{1 + sum(c.startswith(f'PRIVATE_{kind}_') for c in self._real)}"
        self._real[code] = value
        return code

    def __bool__(self) -> bool:
        return bool(self._real)

    def _hide_known(self, text: str) -> str:
        for code, real in sorted(self._real.items(), key=lambda kv: -len(kv[1])):
            if len(real) >= 3:
                text = re.sub(rf"(?<![\w\u0900-\u0dff]){re.escape(real)}(?![\w\u0900-\u0dff])", code, text, flags=re.I)
        return text

    def scrub(self, text: Any) -> str:
        """The text with every private detail we can recognise as a code."""
        text = self._hide_known(str(text or ""))
        for kind, patterns in (("NAME", _OWN_NAME), ("ADDRESS", _OWN_ADDRESS)):
            for p in patterns:
                text = re.sub(p, lambda m: self._swap(m, kind), text, flags=re.I)
        if self.name:   # "change <old name> to <new name>"
            text = re.sub(rf"({self.name} (?:to|with|by) )(.{{2,60}}?){_STOP}",
                          lambda m: m[1] + self._swap_value("NAME", m[2]), text)
        text = _CONTACT.sub(lambda m: self.hide("CONTACT", m[0]), text)
        return _NUMBER.sub(lambda m: self.hide(self._number_kind(m[0]), m[0]), text)

    def _swap(self, m: re.Match, kind: str) -> str:
        start, end = m.start(1) - m.start(), m.end(1) - m.start()
        return m[0][:start] + self._swap_value(kind, m[1]) + m[0][end:]

    def _swap_value(self, kind: str, value: str) -> str:
        return value if _CODE.search(value) else self.hide(kind, value)

    @staticmethod
    def _number_kind(number: str) -> str:
        digits = sum(ch.isdigit() for ch in number)
        return "IMEI" if digits == 15 else "PHONE" if 10 <= digits <= 13 else "NUMBER"

    def restore(self, value: Any) -> Any:
        """Codes back to the real details, in a text or in a whole answer.
        A code we never gave is left as it is: see unknown()."""
        if isinstance(value, str):
            text = value.replace("\\_", "_")
            return _CODE.sub(lambda m: self._real.get(m[0], m[0]), text)
        if isinstance(value, dict):
            return {k: self.restore(v) for k, v in value.items()}
        if isinstance(value, list):
            return [self.restore(v) for v in value]
        return value


def unknown_code(value: Any) -> bool:
    """True when a restored value still shows a code: the AI made one up."""
    return bool(_CODE.search(str(value or "")) or "PRIVATE_" in str(value or ""))
