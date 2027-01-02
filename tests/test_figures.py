"""Figures the document reader gives must be in the files. Made-up businesses, no network."""
import io

import pytest

from bizbot import figures
from bizbot.documents import money
from bizbot.figures import NOT_THERE, SCAN, File, check

BOOKS = File("Accounts.pdf", """Profit and loss FY2026
Sales revenue $452,318.40
Cost of sales 110,200
Gross profit 342,118
Total operating expenses 191,018
Net profit 151,100
FY2025 sales revenue 401 250, net loss (3,515)""")


def fact(value, source="Accounts.pdf p1"):
    return {"value": str(value), "source": source}


def read(facts, files=(BOOKS,), **more):
    return check({"facts": facts, "years": [], "missing": [], "asking_price": "", "adjusted_profit": "", **more}, list(files), money)


def test_written_figures_stay_as_they_are():
    out = read({"annual_turnover": fact("$452,318"), "annual_profit": fact(151100)})
    assert out["facts"] == {"annual_turnover": fact("$452,318"), "annual_profit": fact(151100)} and out["missing"] == []


@pytest.mark.parametrize("wrong", [425318, 4523184, 497550])  # digits swapped, a place too many, 10% off
def test_a_figure_no_file_has_is_never_filled_in(wrong):
    out = read({"annual_turnover": fact(wrong), "annual_profit": fact(151100)})
    assert "annual_turnover" not in out["facts"] and "annual_profit" in out["facts"]
    assert f"${wrong:,}" in out["missing"][0] and "wasn't filled in" in out["missing"][0]


def test_the_years_expenses_may_be_worked_out_from_written_figures():
    added = read({"annual_expenses": fact(110200 + 191018)})
    assert added["facts"]["annual_expenses"]["source"].startswith("two figures added up")
    less = read({"annual_turnover": fact(452318), "annual_profit": fact(151100), "annual_expenses": fact(452318 - 151100)}, [File("A.pdf", "sales 452,318 profit 151,100")])
    assert less["facts"]["annual_expenses"]["source"].startswith("turnover less profit")
    assert "annual_expenses" not in read({"annual_expenses": fact(300000)})["facts"]


def test_a_scan_is_kept_and_marked():
    out = read({"annual_turnover": fact(900000, "Scan.pdf p4")}, [File("Scan.pdf", "", True)])
    assert out["facts"]["annual_turnover"]["source"] == f"Scan.pdf p4, {SCAN}"


def test_only_the_page_it_names_may_be_the_picture():
    mixed = File("IM.pdf", BOOKS.words, frozenset({4}))
    assert SCAN in read({"annual_profit": fact(99000, "IM.pdf p4")}, [mixed])["facts"]["annual_profit"]["source"]
    assert "annual_profit" not in read({"annual_profit": fact(99000, "IM.pdf p1")}, [mixed])["facts"]


def test_the_years_lines_say_so():
    years = [{"year": "FY2026", "turnover": "$452,318 (Accounts.pdf p1)", "profit": "$222,222 (Accounts.pdf p1)"},
             {"year": "FY2025", "turnover": "$401,250", "profit": "-$3,515"}]
    out = read({}, years=years, adjusted_profit="$188,000, worked out by adding back the owner's wage")
    assert out["years"][0]["profit"].endswith(f"({NOT_THERE})") and NOT_THERE not in out["years"][0]["turnover"]
    assert NOT_THERE not in str(out["years"][1]) + out["adjusted_profit"]


@pytest.mark.parametrize("text,amount", [("$1.5m", 1500000), ("$452K", 452000), ("1 250 000", 1250000), ("12,345.67", 12345.67), ("395944.82000000007", 395944.82)])
def test_numbers_are_read_the_way_people_write_them(text, amount):
    assert figures.Files([File("x", text)]).holds(amount)


def test_a_table_in_thousands():
    assert figures.Files([File("x", "($'000) Sales 452")]).holds(452000)
    assert not figures.Files([File("x", "Sales 452")]).holds(452000)


def test_an_odd_pdf_counts_as_a_picture_never_as_proof():
    assert figures.pdf("x.pdf", b"%PDF-1.4 not really").pictures is True


def test_a_page_without_figures_is_one_code_cannot_check():
    from pypdf import PdfWriter
    blank, out = PdfWriter(), io.BytesIO()
    blank.add_blank_page(200, 200)
    blank.write(out)
    assert figures.pdf("x.pdf", out.getvalue()).pictures
