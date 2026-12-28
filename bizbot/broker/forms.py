"""Fills a listing site's enquiry form in a visible browser window.

A plain form is sent here. On a form with a CAPTCHA or a sum, a person does the check in the same window and the agent
presses send once it's done: the agent never answers one. A security check on the page stops the enquiry. In test mode
forms are filled and nothing is sent. Marketing and "similar businesses" boxes are left unticked.
"""
import logging
import os
import platform
import subprocess
import re
from datetime import datetime
from pathlib import Path
import time
from dataclasses import dataclass

log = logging.getLogger(__name__)

SITES = {"bsale", "business2sell", "AnyBusiness", "businessforsale.com.au", "No Agent Business", "commercialrealestate.com.au"}
PERSON_WAIT_SECONDS = 600

_OPEN_FORM = re.compile(r"^(send (an )?enquiry|enquire( now)?|contact (the )?(owner|seller|broker|agent))$", re.I)
_CAPTCHA = ("iframe[src*='recaptcha'], iframe[src*='turnstile'], iframe[src*='hcaptcha'], iframe[src*='challenges.cloudflare'], "
            ".g-recaptcha, [data-sitekey]")
_ANSWER = re.compile(r"\b(answer|captcha|security.?code|verification)\b|\d\s*[-+x]\s*\d", re.I)
_CHECK = re.compile(r"verify you are human|are you a robot|checking your browser|unusual traffic|access denied", re.I)
_SENT = re.compile(r"thank you for your enquiry|your (enquiry|message) (has been|was) (sent|received)|enquiry sent|message sent|"
                   r"successfully sent|we have received your|thank you for enquiring|enquiry (has been )?(submitted|received)", re.I)
# Boxes worth ticking on forms that ask what the buyer wants, as commercialrealestate.com.au's does. Nothing else is ticked
# (no accounts, no marketing emails).
_WANT = re.compile(r"financ|turnover|information memorandum|private discussion|inspection", re.I)
# Boxes some sites tick for the buyer (bsale's eMagazine and "similar businesses"): marketing, so the agent unticks them.
_UNWANTED = re.compile(r"magazine|newsletter|similar|marketing|special offers|promotion|create an account", re.I)
_SKIP = re.compile(r"best.?time|search|subject|company", re.I)
_FIELDS = [
    (re.compile(r"first.?name|fname", re.I), "first_name"),
    (re.compile(r"last.?name|surname|lname", re.I), "last_name"),
    (re.compile(r"e-?mail", re.I), "email"),
    (re.compile(r"phone|mobile|contact|\btel\b", re.I), "phone"),
    (re.compile(r"postcode|locality", re.I), "postcode"),
    (re.compile(r"name", re.I), "name"),
]


@dataclass(frozen=True)
class Outcome:
    status: str
    detail: str


SECURITY_STOP = "The site showed a security check, so the agent stopped."
ONLY_A_PERSON = "The form was filled but not sent. It has a check only a person can do."


def asked_for_a_person(status: str | None, detail: str | None) -> bool:
    """The site wants a person: it won't let the next enquiry through either, so the Sender leaves that site alone for now."""
    return status in ("Stopped", "Needs you") and detail in (SECURITY_STOP, ONLY_A_PERSON)


def approach(page, url: str, fields: dict, live: bool, person_wait: int = PERSON_WAIT_SECONDS, judge=None) -> Outcome:
    page.goto(url, wait_until="domcontentloaded", timeout=60000)
    page.wait_for_timeout(2500)
    return complete(page, fields, live, person_wait, judge)


def complete(page, fields: dict, live: bool, person_wait: int = PERSON_WAIT_SECONDS, judge=None) -> Outcome:
    """Fill the open page's enquiry form, then send it or hand it to a person.

    judge(picture, words) -> (verdict, evidence) reads the page after send when it shows no thank-you the rules know:
    verdict is "sent", "not_sent" or "unclear", evidence the page's own words."""
    if _CHECK.search(f"{page.title()} {_text(page)[:3000]}"):
        return Outcome("Stopped", SECURITY_STOP)
    form = _open_form(page)
    if form is None:
        return Outcome("Needs you", "Couldn't find the enquiry form on the listing.")
    _fill(form, fields)
    # Some sites put back what was typed before (bsale did: six enquiries went out with an earlier listing's message).
    # So the form is read back after a moment, filled again once if it changed, and never sent while it's wrong.
    page.wait_for_timeout(1500)
    if _changed(form, fields):
        _fill(form, fields)
        page.wait_for_timeout(1500)
        if wrong := _changed(form, fields):
            return Outcome("Needs you", f"The site changed the {wrong} the agent typed, so it didn't send. Check the form on the listing.")
    gated = _gated(page, form)
    if not live:
        return Outcome("Test only", "Form filled, nothing sent." + (" A person would finish this one." if gated else ""))
    if gated:
        return _wait_for_person(page, form, person_wait, fields=fields)
    if wrong := _changed(form, fields):
        return Outcome("Needs you", f"The site changed the {wrong} the agent typed, so it didn't send. Check the form on the listing.")
    start = page.url
    _submit_button(form).click()
    return _after_send(page, form, start, person_wait, judge)


def _after_send(page, form, start: str, person_wait: int, judge) -> Outcome:
    """Watch the page for 20 seconds after send. A security check that pops up then (commercialrealestate.com.au's
    invisible reCAPTCHA can) is left to a person, and send is never pressed twice. With no thank-you the rules know,
    the judge reads a screenshot and the page's words."""
    deadline = time.monotonic() + 20
    while time.monotonic() < deadline and not page.is_closed():
        if _sent_now(page, form, start):
            return Outcome("Sent", "Sent through the listing's form.")
        if _gated(page, form):
            waited = _wait_for_person(page, form, person_wait, press=False)
            if waited.status == "Sent":
                return waited
            break
        page.wait_for_timeout(1000)
    return _judge_page(page, judge)


def _judge_page(page, judge) -> Outcome:
    unsure = Outcome("Needs you", "Pressed send, but the site didn't confirm it. Check the listing before trying again.")
    if page.is_closed():
        return unsure
    picture = _keep_picture(page)
    if judge is None or picture is None:
        return unsure
    try:
        verdict, evidence = judge(picture, _text(page)[:3000])
    except Exception as e:  # the AI is a second opinion; without it the outcome is simply unsure
        log.info("Couldn't read the page after send: %s", e)
        return unsure
    if verdict == "sent":
        return Outcome("Sent", f"Sent through the listing's form. The page said: \"{evidence}\"")
    if verdict == "not_sent":
        return Outcome("Needs you", f"Pressed send, but it didn't go. The page said: \"{evidence}\"")
    return unsure


def _keep_picture(page) -> bytes | None:
    """A screenshot of what the site showed after send, also kept in logs/ on this computer to learn the site's reply."""
    try:
        picture = page.screenshot()
        if "PYTEST_CURRENT_TEST" in os.environ:
            return picture
        folder = Path(__file__).resolve().parents[2] / "logs" / "agent-pages"
        folder.mkdir(parents=True, exist_ok=True)
        (folder / f"{datetime.now():%Y%m%d-%H%M%S}.png").write_bytes(picture)
        return picture
    except Exception as e:  # a picture is a nice-to-have; never let it hide the outcome
        log.info("Couldn't keep a picture of the page: %s", e)
        return None


def _open_form(page):
    form = _enquiry_form(page)
    if form is not None:
        return form
    for control in page.locator("a:visible, button:visible").all():
        if _OPEN_FORM.match((control.text_content() or "").strip()):
            control.click()
            page.wait_for_timeout(1500)
            return _enquiry_form(page)
    return None


def _enquiry_form(page):
    for form in page.locator("form:has(textarea)").all():
        if form.is_visible() and form.locator("input[type=email], input[name*=email]").count():
            return form
    # Some sites (commercialrealestate.com.au) build the form from plain boxes with no <form>: take the smallest
    # block around a visible message box that also holds an email box and a button.
    for box in page.locator("textarea").all():
        if box.is_visible() and box.evaluate(_MARK_BLOCK):
            return page.locator("[data-agent-form]").first
    return None


_MARK_BLOCK = """box => {
  for (let n = box.parentElement; n && n !== document.body; n = n.parentElement) {
    if (n.querySelector("input[type=email], input[name*=email i]") && n.querySelector("button")) {
      document.querySelectorAll("[data-agent-form]").forEach(e => e.removeAttribute("data-agent-form"));
      n.setAttribute("data-agent-form", "");
      return true;
    }
  }
  return false;
}"""


def _fill(form, fields: dict) -> None:
    for control in _controls(form):
        kind = control.evaluate("e => e.tagName === 'TEXTAREA' ? 'textarea' : e.type")
        hint = _hint(control)
        if kind == "textarea":
            control.fill(fields["message"])
        elif kind in ("text", "email", "tel", "number") and not _ANSWER.search(hint) and not _SKIP.search(hint):
            field = "email" if kind == "email" else "phone" if kind == "tel" else next((f for p, f in _FIELDS if p.search(hint)), "")
            if field:
                control.fill(re.sub(r"\D", "", fields[field]) if kind == "number" else fields[field])
        elif kind == "checkbox":
            label = _label(control)
            if _UNWANTED.search(label):
                control.set_checked(False)
            elif _WANT.search(label):
                control.set_checked(True)


def _changed(form, fields: dict) -> str:
    """What in the form no longer says what the agent typed ("message", "email"...), or "" when it all does."""
    for control in _controls(form):
        kind = control.evaluate("e => e.tagName === 'TEXTAREA' ? 'textarea' : e.type")
        hint = _hint(control)
        if kind == "textarea":
            field = "message"
        elif kind in ("text", "email", "tel") and not _ANSWER.search(hint) and not _SKIP.search(hint):
            field = "email" if kind == "email" else "phone" if kind == "tel" else next((f for p, f in _FIELDS if p.search(hint)), "")
        else:
            continue
        if field and fields.get(field) and _plain(control.input_value()) != _plain(fields[field]):
            return field
    return ""


def _plain(text: str) -> str:
    return re.sub(r"\s+", " ", text or "").strip()


def _gated(page, form) -> bool:
    return any(_needs_person(c) for c in page.locator(_CAPTCHA).all()) or any(_ANSWER.search(_hint(c)) for c in _controls(form))


def _needs_person(check) -> bool:
    """An invisible reCAPTCHA (commercialrealestate.com.au) asks nothing unless Google shows a challenge, and a challenge
    shows as a visible frame. So a hidden frame doesn't count, nor does a box marked invisible."""
    if check.evaluate("e => e.tagName") == "IFRAME":
        return check.is_visible() and "size=invisible" not in (check.get_attribute("src") or "")
    return check.get_attribute("data-size") != "invisible" and "grecaptcha-badge" not in (check.get_attribute("class") or "")


def _controls(form) -> list:
    return [c for c in form.locator("input, textarea").all() if c.is_visible()] if form.count() else []


def _label(control) -> str:
    """The words next to a box: its own label, or the label around it."""
    return control.evaluate("e => (e.labels && e.labels[0] ? e.labels[0].innerText : (e.closest('label') || {}).innerText || '')") or ""


def _hint(control) -> str:
    return " ".join(filter(None, (control.get_attribute(a) for a in ("name", "id", "placeholder", "aria-label"))))


def _wait_for_person(page, form, seconds: int, press: bool = True, fields: dict | None = None) -> Outcome:
    """Wait for a person to do the check, then press send. They can also press send themselves. With press=False
    (the check came up after send) the agent only watches: the site sends once the check is done."""
    _alert(page, "The enquiry agent needs you: do the security check in its browser window.")
    log.info("Form filled at %s. Do the check in the browser window; the agent presses send once it's done.", page.url)
    start = page.url
    deadline = time.monotonic() + seconds
    last, steady = "", 0
    while time.monotonic() < deadline and not page.is_closed():
        if _sent_now(page, form, start):
            return Outcome("Sent", "A person did the check and pressed send.")
        done = _check_done(page, form)
        # A typed answer counts once it has stopped changing, so a half-typed "1" of "12" isn't sent.
        steady = steady + 1 if done and done == last else 0
        last = done
        if steady >= 2 and press:
            if fields and (wrong := _changed(form, fields)):
                return Outcome("Needs you", f"The site changed the {wrong} the agent typed, so it didn't send.")
            _submit_button(form).click()
            if _confirmed(page, form, start, 20):
                return Outcome("Sent", "A person did the check; the agent pressed send.")
            last, steady = "", 0
        page.wait_for_timeout(1000)
    return Outcome("Needs you", ONLY_A_PERSON)


def _alert(page, message: str) -> None:
    """Bring the agent's window to the front and show a Mac notification with a sound, so a person sees it in time."""
    try:
        page.bring_to_front()
    except Exception:
        pass
    if platform.system() == "Darwin" and "PYTEST_CURRENT_TEST" not in os.environ:
        subprocess.run(["osascript", "-e", f'display notification "{message}" with title "Deal desk" sound name "Glass"'], check=False)


def _check_done(page, form) -> str:
    """The check's answers once every part is done, or "" while any part is still empty."""
    tokens = [t.input_value() for t in page.locator("[name=g-recaptcha-response], [name=cf-turnstile-response], [name=h-captcha-response]").all()]
    answers = [c.input_value().strip() for c in _controls(form) if _ANSWER.search(_hint(c))]
    parts = tokens + answers
    return "|".join(parts) if parts and all(parts) else ""


def _submit_button(form):
    buttons = form.locator("button[type=submit], input[type=submit]")
    if buttons.count():
        return buttons.first
    named = form.locator("button:visible").filter(has_text=re.compile(r"^\s*(submit|send|enquire)", re.I))
    return named.first if named.count() else form.locator("button").last


def _confirmed(page, form, start: str, seconds: int) -> bool:
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if page.is_closed():
            return False
        if _sent_now(page, form, start):
            return True
        page.wait_for_timeout(1000)
    return False


def _sent_now(page, form, start: str) -> bool:
    return page.url != start or bool(_SENT.search(_text(page))) or not form.count() or not form.is_visible()


def _text(page) -> str:
    return page.locator("body").inner_text()
