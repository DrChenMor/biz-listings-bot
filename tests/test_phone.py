from bizbot import phone


def test_australian_numbers_come_out_one_way_and_match_the_website():
    # Tom, 17 Dec: LKBB's number was saved as "705 913". Same cases as web/tests/phone.test.ts.
    assert phone.one("0411705913") == "0411 705 913"
    assert phone.one("+61 8 6316 3090") == "(08) 6316 3090"
    assert phone.one("089 315 2700") == "(08) 9315 2700"
    assert phone.one("864789916") == "(08) 6478 9916"
    assert phone.one("+61 (0)2 9899 1999") == "(02) 9899 1999"
    assert phone.one("1300266922") == "1300 266 922"
    assert phone.one("131234") == "13 12 34"
    assert phone.one("705 913") is None
    assert phone.tidy("0447802108; 0407 388 139; 08 6370 6444") == "0447 802 108; 0407 388 139; (08) 6370 6444"
    assert phone.tidy("0419198584 / 0419 198 584") == "0419 198 584"
    assert phone.tidy("705 913") is None
    assert phone.dial("(08) 6316 3090") == "+61863163090"


def test_anybusiness_takes_the_whole_number_from_its_two_buttons():
    from bs4 import BeautifulSoup
    from bizbot.sources import anybusiness
    page = BeautifulSoup("""<div class="view-agent-mobile-btn" data-react-props='{"defaultContactNO":"705 913"}'></div>
        <div class="view-agent-mobile-btn" data-react-props='{"agentId":539,"defaultContactNO":"0411 705 913"}'></div>""", "html.parser")
    best = max(page.select(".view-agent-mobile-btn[data-react-props]"),
               key=lambda b: (phone.one(anybusiness._phone(b)) is not None, len(anybusiness._phone(b))))
    assert anybusiness._phone(best) == "0411 705 913"
    assert phone.one("125 383 628") is None, "Ray White's first button: not a phone number"
