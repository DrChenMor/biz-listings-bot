"""Figures the document reader gives must really be written in the files. Code checks it, no AI.

Gemini reads the files whole, pictures too, and now and then a figure comes out that no file holds. Before a figure goes
on the deal, it's looked up in the files' own words:

  written     the number is there ("$452,000", "452,318.40", "$1.5m", or 452 in a table headed $'000)
  worked out  the year's expenses, when they are two written figures added up (cost of goods and running costs), or its
              turnover less its profit
  a picture   the page it came from is a scan or holds a picture, so code can't look it up: kept, and marked to check
  not there   never filled in; Tom sees which figure it was and that no file has it
"""
from __future__ import annotations

import io
import re
from dataclasses import dataclass

NAMES = {"annual_turnover": "turnover", "annual_expenses": "expenses", "annual_profit": "profit", "asking_price": "asking price"}
SCAN = "from a picture in the file, so check it"
NOT_THERE = "not in the files, so check it"
# The reader may add up figures the files give, as long as it says so.
WORKED_OUT = re.compile(r"\b(?:sum|total of|adds? up|added|plus|minus|less|worked out|calculated|combined|difference|average|implied|approx\w*|about|around|roughly|half)\b", re.I)
NUMBER = re.compile(r"(?<![\w.])(\d{1,3}(?:[,\u2019' \u00a0\u202f]\d{3})+|\d+)(\.\d+)?(?:\s?(k|thousand|m|mil|mill|million)\b)?", re.I)
IN_THOUSANDS = re.compile(r"\$\s?['\u2019]?000\b(?!,)|\(000s?\)|['\u2019]000s?\b|in thousands", re.I)
TIMES = {"k": 1e3, "thousand": 1e3, "m": 1e6, "mil": 1e6, "mill": 1e6, "million": 1e6}


GOODS = re.compile(r"cost\s?of\s?(?:sales|goods(?:\s?sold)?)|\bcogs\b", re.I)
COSTS = re.compile(r"expenses", re.I)
BIG_PICTURE = 60_000  # dots: a table or a page saved as a picture, not a logo
PAGE = re.compile(r"\bp(?:ages?|p)?\.?\s?(\d+)(?:\s?[-\u2013]\s?(\d+))?", re.I)


@dataclass
class File:
    name: str
    words: str = ""
    pictures: frozenset[int] | bool = False  # the pages with a picture that may hold words code can't read; True: all of it


def pdf(name: str, data: bytes) -> File:
    """A PDF's own words, and which of its pages code can't look figures up on."""
    try:
        from pypdf import PdfReader

        words, pictures = [], set()
        for n, page in enumerate(PdfReader(io.BytesIO(data)).pages, 1):
            text = (page.extract_text() or "").strip()
            words.append(text)
            # A table drawn as shapes has no words either: then the page a figure is said to come from shows hardly any amounts.
            if sum(x >= 1000 for x in numbers(text)) < 3 or _has_picture(page):
                pictures.add(n)
        return File(name, "\n".join(words), frozenset(pictures) if any(words) else True)
    except Exception:  # a locked or odd PDF: Gemini may have read it all the same
        return File(name, "", True)


def _has_picture(page) -> bool:
    try:
        found = page["/Resources"]["/XObject"].values()
    except KeyError:
        return False
    return any(x.get("/Subtype") == "/Image" and x.get("/Width", 0) * x.get("/Height", 0) >= BIG_PICTURE for x in (f.get_object() for f in found))


def numbers(text: str) -> set[float]:
    """Every number in some text, as plain amounts: "1,250.50", "1 250", "$452K", "1.5 million"."""
    out = set()
    for m in NUMBER.finditer(text or ""):
        whole, part, size = m.groups()
        digits = re.sub(r"\D", "", whole)
        value = float(digits + (part or ""))
        out.add(round(value * TIMES[size.lower()], 2) if size else value)
        if re.search(r"[ \u00a0\u202f]", whole):  # two columns side by side look like one number with a space in it
            out.update(float(re.sub(r"\D", "", x)) for x in re.split(r"[ \u00a0\u202f]", whole))
    return out


class Files:
    """The files one reading used, and what numbers are written in them."""

    def __init__(self, files: list[File]):
        self.files = files
        self.written: set[float] = set()
        for f in files:
            found = numbers(f.words)
            self.written |= found | ({n * 1000 for n in found} if IN_THOUSANDS.search(f.words) else set())

    def holds(self, amount: float) -> bool:
        """The amount is written in a file, give or take its cents, or the reader's rounding to the nearest thousand."""
        room = 500 if amount >= 100_000 and amount % 1000 == 0 else 1
        return any(abs(n - amount) <= room for n in self.written)

    def adds_up(self, amount: float) -> bool:
        """A cost of goods and the running costs, each written after its name, add up to it."""
        for f in self.files:
            goods, costs = ({n for m in label.finditer(f.words) for n in numbers(f.words[m.end():m.end() + 90])} for label in (GOODS, COSTS))
            if any(abs(one + two - amount) <= 2 for one in goods for two in costs):
                return True
        return False

    def may_be_picture(self, source: str) -> bool:
        """The page it names holds a picture code can't read. Without a page, any page of the file; without a file, any of them."""
        plain = (source or "").lower()
        named = [f for f in self.files if f.name.lower() in plain or re.sub(r"\.\w+$", "", f.name.lower()) in plain]
        for f in named:
            plain = plain.replace(f.name.lower(), " ")
        pages = {n for a, b in PAGE.findall(plain) for n in range(int(a), min(int(b or a), int(a) + 50) + 1)}
        return any(f.pictures is True or (f.pictures and (not pages or not named or f.pictures & pages)) for f in named or self.files)


def check(summary: dict, files: list[File], money) -> dict:
    """Hold the reading's figures against the files. Changes the summary it's given. money() reads a plain amount."""
    found = Files(files)
    facts, refused = summary.get("facts") or {}, []
    amounts = {k: money((facts.get(k) or {}).get("value")) for k in NAMES}
    for key, name in NAMES.items():
        amount, fact = amounts[key], facts.get(key)
        if not amount or found.holds(amount):
            continue
        turnover, profit = amounts["annual_turnover"], amounts["annual_profit"]
        if key == "annual_expenses" and turnover and profit and abs(turnover - profit - amount) <= 2 and found.holds(turnover) and found.holds(profit):
            fact["source"] = f"turnover less profit; {fact['source']}"[:160]
        elif key == "annual_expenses" and found.adds_up(amount):
            fact["source"] = f"two figures added up; {fact['source']}"[:160]
        elif found.may_be_picture(fact["source"]):
            fact["source"] = f"{fact['source']}, {SCAN}".lstrip(", ")[:160]
        else:
            del facts[key]
            refused.append(f"The {name}: the reader wrote ${amount:,.0f}, but no file has that number, so it wasn't filled in")
    places = [(summary, k) for k in ("asking_price", "adjusted_profit")] + [(y, k) for y in summary.get("years") or [] for k in ("turnover", "profit")]
    pictured = False
    for where, key in places:
        text = str(where.get(key) or "")
        if all(found.holds(n) for n in stated(text)):
            continue
        if found.may_be_picture(text):
            pictured = True
        else:
            where[key] = f"{text} ({NOT_THERE})"
    notes = refused + (["Some figures come from pictures or scanned pages, so they couldn't be looked up: check them in the file"] if pictured else [])
    if notes:
        summary["missing"] = notes + list(summary.get("missing") or [])
    return summary


AMOUNT = re.compile(r"\$\s?[\d,]+(?:\.\d+)?(?:\s?(?:k|m|mil|mill|million|thousand)\b)?|\b\d{1,3}(?:,\d{3})+(?:\.\d+)?\b", re.I)


def stated(text: str) -> set[float]:
    """The amounts a line gives as the files' own: none when it says it worked them out."""
    said = re.sub(r"\([^()]*\.(?:pdf|xlsx?|docx?|csv|png|jpe?g|txt)[^()]*\)", " ", text, flags=re.I)  # "(P&L FY25.pdf p4)" is a source
    if WORKED_OUT.search(said):
        return set()
    return {n for m in AMOUNT.finditer(said) for n in numbers(m.group(0).replace("$", " ")) if n >= 1000}
