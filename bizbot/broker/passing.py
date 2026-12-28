"""Tom said he's passing: understood by rule, never by AI, so it can't be missed or guessed (28 Dec 2026: he wrote "I want
to pass on this business" when he said no to an email, and the deal stayed where it was).

The words are in passing.json, shared with the website (web/lib/passing.ts reads them the same way). A question, an "if",
someone else passing, or passing something on to a person doesn't count: then nothing moves by itself."""
import json
import re
from pathlib import Path

WORDS = json.loads(Path(__file__).with_name("passing.json").read_text(encoding="utf-8"))
_skip, _split, _not, _other, _not_he = (re.compile(WORDS[k]) for k in
                                        ("skip_sentence", "split", "not_passing", "someone_else", "not_passing_hebrew"))
_passing = [re.compile(p) for p in WORDS["passing"]]


def says_pass(text: str | None) -> bool:
    """Tom's own words say he's passing on the business."""
    plain = re.sub(r"\s+", " ", (text or "").lower().replace("\u2019", "'")).strip()
    for sentence in re.findall(r"[^.!?\n]+[.!?]*", plain):
        if "?" in sentence or _skip.search(sentence):
            continue
        for part in _split.split(sentence):
            part = part.strip(" .!\"'")
            if not part or _not.search(part) or _other.search(part) or _not_he.search(part):
                continue
            if any(p.search(part) for p in _passing):
                return True
    return False
