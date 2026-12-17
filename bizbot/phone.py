"""Australian phone numbers, written one way everywhere (Tom, 17 Dec: a broker's number was saved as "705 913").

Mobiles 0411 705 913, landlines (08) 9315 2700, 1300 266 922 and 1800 ..., 13 12 34. A number written +61 8 ..., or
missing its leading 0 (864789916), comes out the same. A fragment that can't be a whole number gives nothing, so a
broken number is never saved as if it were real. Several numbers are kept, each formatted, joined with "; ".
The website has the same rules in web/lib/phone.ts.
"""
import re

_SPLIT = re.compile(r"\s*(?:;|,|/|\bor\b|\|)\s*")


def one(raw: str | None) -> str | None:
    """One number in Australian format, or None when it isn't a whole number."""
    digits = re.sub(r"\D", "", raw or "")
    if digits.startswith("61") and len(digits) in (11, 12):
        digits = "0" + digits[2:].removeprefix("0")  # +61 8 ..., or +61 (0)8 ...
    if len(digits) == 9 and digits[0] in "2378" + "4":
        digits = "0" + digits  # the leading 0 went missing: 864789916
    if len(digits) == 10 and digits.startswith("04"):
        return f"{digits[:4]} {digits[4:7]} {digits[7:]}"
    if len(digits) == 10 and digits[:2] in ("02", "03", "07", "08"):
        return f"({digits[:2]}) {digits[2:6]} {digits[6:]}"
    if len(digits) == 10 and digits[:4] in ("1300", "1800"):
        return f"{digits[:4]} {digits[4:7]} {digits[7:]}"
    if len(digits) == 6 and digits.startswith("13"):
        return f"{digits[:2]} {digits[2:4]} {digits[4:]}"
    if len(digits) == 8 and digits[0] in "3456789":
        return f"{digits[:4]} {digits[4:]}"  # a local number without its area code
    return None


def tidy(raw: str | None) -> str | None:
    """Every whole number in the text, formatted, each once; None if there's none."""
    found = []
    for part in _SPLIT.split(raw or ""):
        n = one(part)
        if n and n not in found:
            found.append(n)
    return "; ".join(found) or None


def dial(number: str) -> str:
    """For a tel: link: +61 and no spaces, except 13, 1300 and 1800 numbers, which only work as they are."""
    digits = re.sub(r"\D", "", number)
    return digits if digits.startswith("1") else "+61" + digits[1:]
