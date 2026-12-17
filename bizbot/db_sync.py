"""Copies the Google Sheet's businesses into the Deal desk app's database. The Sheet is only read.

Run with `python -m bizbot sync-db`. It needs SUPABASE_URL and SUPABASE_SERVICE_KEY. A business that has left the
Sheet stays in the database marked as off the Sheet, so anything tracked in the app keeps its history.
"""
import logging
import os
import re
from datetime import datetime, timezone

import httpx
from rapidfuzz import fuzz, process

from . import phone
from .config import Config
from .health import HEALTH
from .seek import SEEK
from .sheet_view import BUSINESS_TYPES, TYPE_NOISE
from .sources.commercialrealestate import TABLE as CRE
from .store import LISTINGS, SheetError

log = logging.getLogger(__name__)

BATCH = 500
_LISTING_NUMBER = re.compile(r"\b\d{5}\b")
_COMMON_WORDS = {"for", "sale", "business", "wa", "perth", "the", "a", "and", "in", "of"}
SITE_NAMES = {
    "bsale": "bsale", "business2sell": "business2sell", "anybusiness": "AnyBusiness", "businessforsale": "businessforsale.com.au",
    "noagentbusiness": "No Agent Business",
    "commercialrealestate": "commercialrealestate.com.au",
}


def sync(cfg: Config, store) -> int:
    """Copy every business across. Returns how many rows were sent."""
    url, key = os.environ.get("SUPABASE_URL"), os.environ.get("SUPABASE_SERVICE_KEY")
    if not url or not key:
        raise SheetError("Set SUPABASE_URL and SUPABASE_SERVICE_KEY first.")
    started = datetime.now(timezone.utc).isoformat()
    rows = [sale_row(cfg, r, r.get("source", "")) for r in store.load(LISTINGS).values()]
    rows += [sale_row(cfg, r, "commercialrealestate") for r in store.load(CRE).values()]
    rows += [seek_row(r) for r in store.load(SEEK).values()]
    rows += [practice_row(cfg, r) for r in store.load(HEALTH).values()]
    with httpx.Client(base_url=f"{url}/rest/v1", timeout=60, headers={"apikey": key, "Authorization": f"Bearer {key}"}) as db:
        tracked = {t["business_id"] for t in _check(db.get("/tracking", params={"select": "business_id"})).json()}
        mark_copies(rows, tracked)
        note_changes(rows, _existing(db), started)
        reviews = _all(db, "/reviews", "business_id,mark,marked_by,marked_at")
        for start in range(0, len(rows), BATCH):
            _send(db, "/businesses?on_conflict=id", [{**row, "on_sheet": True, "synced_at": started} for row in rows[start: start + BATCH]])
        _check(db.patch("/businesses", params={"synced_at": f"lt.{started}"}, json={"on_sheet": False}))
        _send(db, "/site_runs?on_conflict=site", latest_runs(store))
        carried = carry_marks(rows, reviews)
        if carried:  # never over a mark someone set on that listing
            _check(db.post("/reviews", json=carried, headers={"Prefer": "resolution=ignore-duplicates,return=minimal"}))
            log.info("Carried %d review marks to the listing shown for the same business", len(carried))
    log.info("Sent %d businesses to the database", len(rows))
    return len(rows)


_KEPT = "id,price,status,previous_price,price_dropped_at,ended_at"


def _existing(db: httpx.Client) -> dict[str, dict]:
    """What the database holds now for every business, to compare this sync against."""
    found, start = {}, 0
    while True:
        page = _check(db.get("/businesses", params={"select": _KEPT, "order": "id"}, headers={"Range": f"{start}-{start + 999}"})).json()
        found.update({r["id"]: r for r in page})
        if len(page) < 1000:
            return found
        start += 1000


def _all(db: httpx.Client, path: str, select: str) -> list[dict]:
    """Every row: the database hands out at most 1,000 at a time (Tom has marked more listings than that)."""
    found, start = [], 0
    while True:
        page = _check(db.get(path, params={"select": select, "order": "business_id"}, headers={"Range": f"{start}-{start + 999}"})).json()
        found += page
        if len(page) < 1000:
            return found
        start += 1000


def note_changes(rows: list[dict], existing: dict[str, dict], now: str) -> None:
    """Price drops and listings that just ended, kept on each row so Find and the morning email can show them.

    A drop counts when the asking price falls by more than 2% (and at least $1,000). A listing has ended when it turns
    Removed; ones that were already Removed before keep no date, so the first sync doesn't report them all as new.
    """
    for row in rows:
        old = existing.get(row["id"]) or {}
        row["previous_price"], row["price_dropped_at"] = old.get("previous_price"), old.get("price_dropped_at")
        before, now_price = old.get("price"), row.get("price")
        if before and now_price and now_price < before - max(1000, 0.02 * before):
            row["previous_price"], row["price_dropped_at"] = before, now
        if row.get("status") == "Removed":
            row["ended_at"] = old.get("ended_at") or (now if old and old.get("status") != "Removed" else None)
        else:
            row["ended_at"] = None


def mark_copies(rows: list[dict], keep: set[str]) -> None:
    """A business is shown once: each copy gets same_as, the shown one gets also_on (with where each copy is)."""
    shown = same_business(rows, keep)
    by_id = {row["id"]: row for row in rows}
    for row in rows:
        row["same_as"], row["also_on"] = shown.get(row["id"]), []
    for copy, main in shown.items():
        c = by_id[copy]
        by_id[main]["also_on"].append({"site": c["site"], "url": c["url"], "id": copy, "where": c.get("suburb") or ""})
    for row in rows:
        others = sorted({copy["site"] for copy in row["also_on"] if copy["site"] != row["site"]})
        row["tags"] = row["tags"] + [f"Also on {site}" for site in others]
        if any(copy["site"] == row["site"] for copy in row["also_on"]):
            row["tags"] = row["tags"] + ["Posted more than once"]


def same_business(rows: list[dict], keep: set[str]) -> dict[str, str]:
    """Listings that are the same business as another one: copy's id -> the id of the listing to show.

    On one site, the same title at the same price is one business posted several times (sellers repost, and franchises
    post one ad per town). Across sites, the same listing number means the same business and different numbers mean
    different ones; otherwise the title must match closely and the price too, when both have one. A group never holds
    two different businesses from one site. A business in the pipeline is always the one shown.
    """
    sale = [r for r in rows if r["kind"] == "sale" and r["status"] != "Removed"]
    titles = [_plain_title(r["name"]) for r in sale]
    numbers = [(_LISTING_NUMBER.findall(r["name"]) or [None])[0] for r in sale]
    parent = list(range(len(sale)))
    sites = [{r["site"]} for r in sale]

    def root(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    def join(i: int, j: int) -> None:
        a, b = root(i), root(j)
        if a != b:
            parent[b] = a
            sites[a] |= sites[b]

    # The same ad posted more than once on one site.
    reposts: dict[tuple, int] = {}
    for i, r in enumerate(sale):
        if len(titles[i].split()) < 2:
            continue
        sameness = r["price"] if r["price"] else (r.get("description") or "").strip() or None
        if sameness is None:
            continue
        key = (r["site"], titles[i], numbers[i], sameness)
        if key in reposts:
            join(reposts[key], i)
        else:
            reposts[key] = i

    def same(i: int, j: int) -> bool:
        a, b = sale[i], sale[j]
        if a["site"] == b["site"] or not titles[i]:
            return False
        if numbers[i] and numbers[j]:
            return numbers[i] == numbers[j]
        if a["price"] and b["price"] and abs(a["price"] - b["price"]) > max(1000, 0.02 * max(a["price"], b["price"])):
            return False
        return True

    # The same business on different sites.
    for i, title in enumerate(titles):
        for _, _, j in process.extract(title, titles, scorer=fuzz.token_set_ratio, score_cutoff=90, limit=None):
            a, b = root(i), root(j)
            if j > i and a != b and not sites[a] & sites[b] and same(i, j):
                join(i, j)
    groups: dict[int, list[dict]] = {}
    for i, row in enumerate(sale):
        groups.setdefault(root(i), []).append(row)
    copies = {}
    for group in (g for g in groups.values() if len(g) > 1):
        main = min(group, key=lambda r: (r["id"] not in keep, r["first_seen"] or "9999", r["id"]))
        copies.update({r["id"]: main["id"] for r in group if r is not main})
    return copies


def carry_marks(rows: list[dict], reviews: list[dict]) -> list[dict]:
    """Tom's mark on one listing of a business is his mark on the business.

    Find shows one listing per business, and which one can change between runs (a new site lists it, or the one shown
    ends), so a "Not for us" or "Interested" on another copy came back as Not reviewed (Tom's note, 15 Dec). Here the
    listing shown gets the newest mark from its copies. A listing that ended passes its mark to the live listing with
    the same title and price on another site. Returns the review rows to add; a listing that has its own mark keeps it.
    """
    marks = {r["business_id"]: r for r in reviews if r.get("mark")}
    if not marks:
        return []
    by_id = {r["id"]: r for r in rows}
    group: dict[str, list[str]] = {}
    for r in rows:
        main = r.get("same_as") or r["id"]
        group.setdefault(main, []).append(r["id"])
    live = [r for r in rows if r.get("kind") == "sale" and r.get("status") != "Removed" and not r.get("same_as")]
    by_title: dict[str, list[dict]] = {}
    for r in live:
        by_title.setdefault(_plain_title(r["name"]), []).append(r)
    for business_id in marks:
        ended = by_id.get(business_id)
        if not ended or ended.get("status") != "Removed" or ended.get("kind") != "sale" or len(_plain_title(ended["name"]).split()) < 3:
            continue
        for r in by_title.get(_plain_title(ended["name"]), []):
            close = not (ended.get("price") and r.get("price")) or abs(ended["price"] - r["price"]) <= max(1000, 0.02 * r["price"])
            if r["site"] != ended["site"] and close:
                group.setdefault(r["id"], []).append(business_id)
    carried = []
    for main, members in group.items():
        if main in marks or main not in by_id:
            continue
        found = [marks[m] for m in members if m in marks]
        if found:
            newest = max(found, key=lambda m: m.get("marked_at") or "")
            carried.append({"business_id": main, "mark": newest["mark"], "marked_by": newest.get("marked_by"),
                            "marked_at": newest.get("marked_at")})
    return carried


def _plain_title(title: str) -> str:
    """A title without listing numbers, punctuation and words every listing uses, for comparing."""
    text = re.sub(r"[^a-z0-9 ]+", " ", _LISTING_NUMBER.sub(" ", title.lower()))
    return " ".join(w for w in text.split() if w not in _COMMON_WORDS)


def latest_runs(store) -> list[dict]:
    """The newest result for each site, from the Runs tab."""
    latest = {}
    for row in store.book.worksheet("Runs").get_all_values()[1:]:
        latest[row[1]] = {"site": row[1], "started": row[0], "result": row[-1]}
    return list(latest.values())


def sale_row(cfg: Config, r: dict, source: str) -> dict:
    site = SITE_NAMES.get(source, source)
    seller = r.get("broker") or ""
    where = r.get("suburb") or r.get("region") or ""
    region = r.get("region") or ""
    return {
        **_common(r),
        "kind": "sale",
        "site": site,
        "name": r.get("title") or "Untitled listing",
        "summary": r.get("notes"),
        "types": listing_types(f"{r.get('industry', '')} {r.get('category', '')}"),
        "category": r.get("category"),
        "suburb": where,
        "postcode": r.get("postcode"),
        "region": region,
        "perth": r.get("perth_metro") == "Yes" or (not r.get("perth_metro") and "perth" in region.lower()),
        "price_text": r.get("price_text"),
        "price": _money(r.get("price_aud")),
        "turnover": r.get("turnover_aud"),
        "profit": _believable_profit(r),
        "route": seller_route(seller),
        "tags": _some([f"On {site}", r.get("established") and f"Est. {r['established']}", r.get("sale_reason")]),
        "seller": seller,
        "phone": phone.tidy(r.get("broker_phone")),
        "url": r.get("url"),
        "description": r.get("description"),
        "facts": _facts(r, site, [
            ("Asking price", r.get("price_text"), site), ("Turnover", _dollars(r.get("turnover_aud")), "Read from the listing text"),
            ("Profit", _dollars(_believable_profit(r)), "Read from the listing text"), ("Where", where, site), ("Seller", seller, site),
            ("Phone", phone.tidy(r.get("broker_phone")), site), ("Established", r.get("established"), "Read from the listing text"),
            ("Reason for sale", r.get("sale_reason"), "Read from the listing text"),
        ]),
    }


def seek_row(r: dict) -> dict:
    seller = r.get("advertiser") or ""
    return {
        **_common(r),
        "kind": "sale",
        "site": "SEEK Business",
        "name": r.get("title") or "Untitled listing",
        "summary": r.get("summary"),
        "types": listing_types(f"{r.get('industry', '')} {r.get('opportunity_type', '')}"),
        "category": r.get("industry"),
        "suburb": r.get("location"),
        "postcode": "",
        "region": "Perth",
        "perth": True,  # the SEEK search only covers 50 km around Perth
        "price_text": r.get("price_text"),
        "price": _money(r.get("price_aud")),
        "turnover": r.get("turnover_aud"),
        "profit": _believable_profit(r),
        "route": {"PrivateSeller": "Private seller", "Franchisor": "Franchisor"}.get(r.get("advertiser_type"), "Via broker"),
        "tags": _some(["On SEEK Business", r.get("advertiser_type")]),
        "seller": seller,
        "phone": phone.tidy(r.get("phones")),
        "url": r.get("url"),
        "description": r.get("description") or r.get("summary"),
        "facts": _facts(r, "SEEK Business", [
            ("Asking price", r.get("price_text"), "SEEK Business"), ("Turnover", _dollars(r.get("turnover_aud")), "Read from the listing text"),
            ("Profit", _dollars(_believable_profit(r)), "Read from the listing text"), ("Where", r.get("location"), "SEEK Business"),
            ("Advertiser", seller, "SEEK Business"), ("Phone", r.get("phones"), "SEEK Business"),
        ]),
    }


def practice_row(cfg: Config, r: dict) -> dict:
    postcode = str(r.get("postcode") or "")
    sector = r.get("sector") or "Other"
    people = r.get("practitioner_count")
    return {
        **_common(r),
        "kind": "practice",
        "site": "healthdirect",
        "name": r.get("name") or "Unnamed practice",
        "summary": r.get("main_service"),
        "types": [sector],
        "category": r.get("main_service"),
        "suburb": r.get("suburb"),
        "postcode": postcode,
        "region": "",
        "perth": postcode.isdigit() and any(low <= int(postcode) <= high for low, high in cfg.perth_postcodes),
        "price_text": "",
        "route": "Needs a pharmacist" if sector == "Pharmacy" else "Not scored yet",
        "tags": _some([r.get("main_service"), people and f"{people} practitioners", r.get("email") and "Email listed"]),
        "seller": r.get("owner"),
        "phone": phone.tidy(r.get("phone")),
        "email": r.get("email"),
        "website": r.get("website"),
        "address": r.get("address"),
        "url": r.get("healthdirect_url"),
        "map_url": r.get("map"),
        "description": r.get("services"),
        "facts": _facts(r, "healthdirect", [
            ("Address", r.get("address"), "healthdirect"), ("Phone", r.get("phone"), "healthdirect"), ("Email", r.get("email"), "healthdirect"),
            ("Website", r.get("website"), "healthdirect"), ("Main service", r.get("main_service"), "healthdirect"),
            ("All services", r.get("services"), "healthdirect"), ("Practitioners", r.get("practitioners"), "healthdirect"),
            ("Owner", r.get("owner"), "ABN Lookup"), ("ABN", r.get("abn"), "ABN Lookup"),
        ]),
    }


def listing_types(text: str) -> list[str]:
    """The Find tab's business types a listing belongs to."""
    cleaned = re.sub(TYPE_NOISE, "", text.lower())
    return [name for name, pattern in BUSINESS_TYPES[1:] if re.search(pattern, cleaned)]


def seller_route(seller: str) -> str:
    if not seller:
        return "Site enquiry"
    return "Private seller" if "private" in seller.lower() else "Via broker"


def _common(r: dict) -> dict:
    row = {"id": r["key"], "status": r.get("status"), "first_seen": _when(r.get("first_seen"))}
    for field in ("summary", "types", "category", "suburb", "postcode", "region", "perth", "price_text", "price", "turnover", "profit", "route",
                  "tags", "seller", "phone", "email", "website", "address", "url", "map_url", "description", "facts", "search_text", "same_as", "also_on"):
        row[field] = None
    return row


def _facts(r: dict, site: str, items: list[tuple]) -> list[dict]:
    """What we know, each with where it came from and when. Empty facts are left out."""
    date = str(r.get("last_seen") or r.get("first_seen") or "")[:10]
    return [{"label": label, "value": str(value), "source": source, "date": date} for label, value, source in items if value not in (None, "")]


def _believable_profit(r: dict):
    """A profit as high as the turnover means one of them was misread."""
    turnover, profit = r.get("turnover_aud"), r.get("profit_aud")
    return None if turnover and profit and profit >= turnover else profit


def _money(value):
    """SEEK uses a price of $1 for "price on application"."""
    return value if value and value > 1 else None


def _dollars(value) -> str:
    return f"${value:,.0f}" if value else ""


def _some(values: list) -> list[str]:
    return [str(v) for v in values if v]


def _when(stamp) -> str | None:
    """A "YYYY-MM-DD HH:MM" Perth time as a moment the database understands."""
    return f"{str(stamp)[:16].replace(' ', 'T')}:00+08:00" if re.match(r"\d{4}-\d\d-\d\d \d\d:\d\d", str(stamp or "")) else None


def _send(db: httpx.Client, path: str, rows: list[dict]) -> None:
    if rows:
        for row in rows:
            if "name" in row:
                row["search_text"] = " ".join(str(row.get(f) or "") for f in ("name", "suburb", "seller", "category", "summary", "phone")).lower()
        _check(db.post(path, json=rows, headers={"Prefer": "resolution=merge-duplicates,return=minimal"}))


def _check(response: httpx.Response) -> httpx.Response:
    if response.status_code >= 300:
        raise SheetError(f"The database refused the data (HTTP {response.status_code}): {response.text[:300]}")
    return response
