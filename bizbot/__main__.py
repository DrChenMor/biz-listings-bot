"""Command line:

  python -m bizbot run      businesses for sale (bsale) -> Listings tab
  python -m bizbot health   health practices by suburb (healthdirect + ABN) -> Health businesses tab
  python -m bizbot seek     your SEEK Business searches, in a visible browser window -> SEEK listings tab
  python -m bizbot seek-alerts   SEEK's alert emails in your Gmail (runs on GitHub) -> SEEK listings tab
  python -m bizbot setup    connect this computer to the Google Sheet (asks for the key file and sheet link)
  python -m bizbot tidy-sheet   colours, filters and the two search tabs in the Google Sheet (safe to run again)
  python -m bizbot reread   apply improved reading rules to the listings already in the sheet (opens no websites)
  python -m bizbot sync-db  copy the sheet's businesses into the Deal desk app's database (the sheet is only read)
  python -m bizbot names    suggest real business names from the pipeline's Drive folders (ABNs and file names)
  python -m bizbot agent-send    the broker agent sends the enquiries queued in the app, in a visible browser window
  python -m bizbot agent-inbox   the broker agent reads replies, returns plain NDAs and evaluates documents
  python -m bizbot exam          real moments from the desk, done again by each agent and marked (the questions are private)
  python -m bizbot flipbooks     FlipHTML5 reports pasted on the website -> PDFs in the businesses' Drive folders

Most take [--store sheet|local] [--limit N] [--jitter]. For seek, --limit is result pages per search.
Settings for this computer (SHEET_ID, GOOGLE_SERVICE_ACCOUNT_FILE, ...) can live in a .env file in the project folder.
"""
import argparse
import contextlib
import json
import logging
import os
import platform
import re
import shutil
import sys
from pathlib import Path

from . import config, db_sync, health, seek, seek_alerts, sheet_view
from .run import reread, run
from .sources import SOURCES
from .store import LocalStore, SheetError, SheetStore, sheet_id_from

log = logging.getLogger("bizbot")
KEY_FILE = "google-service-account.json"


def main() -> int:
    load_env_file(config.ROOT / ".env")
    options = argparse.ArgumentParser(add_help=False)
    options.add_argument(
        "--store",
        choices=["sheet", "local"],
        default="sheet" if os.environ.get("SHEET_ID") else "local",
        help="sheet = Google Sheet (needs SHEET_ID), local = files in data/ (default when SHEET_ID is not set)",
    )
    options.add_argument("--limit", type=int, help="Most pages to open this run (default: config.toml)")
    options.add_argument("--jitter", action="store_true", help="Wait a random time first (for scheduled runs)")
    options.add_argument("--source", action="append", help="run: only this listing site (repeatable), e.g. --source bsale")
    options.add_argument("-v", "--verbose", action="store_true")
    parser = argparse.ArgumentParser(prog="bizbot", description="Collect businesses into a Google Sheet.")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("run", parents=[options], help="Businesses for sale (bsale) -> Listings tab")
    commands.add_parser("health", parents=[options], help="Health practices by suburb, with ABN owners -> Health businesses tab")
    commands.add_parser("seek", parents=[options], help="Your SEEK Business searches, in a visible browser window -> SEEK listings tab")
    commands.add_parser("seek-alerts", parents=[options], help="SEEK alert emails in your Gmail (runs on GitHub) -> SEEK listings tab")
    commands.add_parser("setup", help="Connect this computer to the Google Sheet")
    commands.add_parser("tidy-sheet", help="Colours, filters and the two search tabs in the Google Sheet")
    commands.add_parser("reread", parents=[options], help="Apply improved reading rules to the listings already in the sheet")
    commands.add_parser("sync-db", help="Copy the sheet's businesses into the Deal desk app's database")
    commands.add_parser("names", help="Suggest real business names from the pipeline's Drive folders (ABNs and file names)")
    commands.add_parser("agent-send", parents=[options], help="The broker agent sends the enquiries queued in the app")
    commands.add_parser("agent-inbox", help="The broker agent reads replies, returns plain NDAs and evaluates documents")
    commands.add_parser("agent-replies", help="Reads brokers' replies to the agent's enquiries and drafts Tom's answers (Gemini)")
    commands.add_parser("read-docs", help="Gemini reads the documents in pipeline deals' Drive folders and writes Tom a summary")
    exam_cmd = commands.add_parser("exam", help="Real moments from the desk, done again by each agent and marked (questions are on this computer only)")
    exam_cmd.add_argument("agent", nargs="?", help="one agent only: reader, sorter, tracker, router, writer or margaret")
    exam_cmd.add_argument("--times", type=int, default=3, help="how many times each question is asked")
    exam_cmd.add_argument("--keep", action="store_true", help="keep this result as the one to beat")
    sign_cmd = commands.add_parser("agent-sign", help="Completes the broker confidentiality forms Tom asked the agent to sign")
    sign_cmd.add_argument("--check", action="store_true", help="Only say whether any form is waiting (exit 0 if so)")
    commands.add_parser("flipbooks", help="FlipHTML5 reports pasted on the website -> PDFs in the businesses' Drive folders")
    coder_task = commands.add_parser("coder-task", help="Print a dev task for the coder agent (no deal details)")
    coder_task.add_argument("task")
    coder_done = commands.add_parser("coder-done", help="Record what the coder agent did with a dev task")
    for name in ("task", "outcome", "pr", "run_url"):
        coder_done.add_argument(name, nargs="?", default="")
    args = parser.parse_args()
    if args.command in ("coder-task", "coder-done"):
        from .broker import checkup
        from .broker.database import Database
        if args.command == "coder-task":
            print(checkup.coder_prompt(Database.connect(), args.task))
            return 0
        checkup.coder_done(Database.connect(), args.task, args.outcome, args.pr, args.run_url)
        return 0
    if args.command == "setup":
        return setup()
    if args.command == "tidy-sheet":
        return tidy_sheet()
    if args.command == "sync-db":
        return sync_db()
    if args.command == "names":
        return find_names()
    if args.command == "agent-send":
        return agent_send(args.limit)
    if args.command == "agent-inbox":
        return agent_inbox()
    if args.command == "agent-replies":
        return agent_replies()
    if args.command == "read-docs":
        return read_documents()
    if args.command == "exam":
        from . import exam
        if args.agent and args.agent not in exam.AGENTS:
            parser.error(f"unknown agent {args.agent}; choose from {', '.join(exam.AGENTS)}")
        return exam.main(args.agent, max(1, args.times), args.keep)
    if args.command == "agent-sign":
        return agent_sign(args.check)
    if args.command == "flipbooks":
        return make_flipbooks()
    job = {"run": run, "health": health.run, "seek": seek.run, "seek-alerts": seek_alerts.run, "reread": reread}[args.command]

    logging.basicConfig(
        level=logging.DEBUG if args.verbose else logging.INFO,
        format="%(asctime)s %(levelname)s %(message)s",
        datefmt="%H:%M:%S",
    )
    logging.getLogger("httpx").setLevel(logging.WARNING)

    cfg = config.load()
    if args.source:
        unknown = set(args.source) - set(SOURCES)
        if unknown:
            parser.error(f"unknown source {', '.join(sorted(unknown))}; choose from {', '.join(SOURCES)}")
        cfg.sources = args.source
    on_github = os.environ.get("GITHUB_ACTIONS") == "true"
    try:
        if args.store == "sheet":
            if not os.environ.get("SHEET_ID"):
                raise SheetError("SHEET_ID is not set. Run setup first (or use --store local to test without a Google Sheet).")
            store = SheetStore(os.environ["SHEET_ID"], _google_credentials())
            # Runs from people's computers (CRE, SEEK) take turns, so two never rewrite the same tab at once.
            turn = contextlib.nullcontext() if on_github else store.busy(computer_name(), args.command)
        else:
            store, turn = LocalStore(config.ROOT / "data"), contextlib.nullcontext()
        with turn:
            results = job(cfg, store, limit=args.limit, jitter=args.jitter)
    except SheetError as e:
        log.error("%s", e)
        if on_github:
            print(f"::error title=Google Sheet::{e}")  # shows on the run's summary page
        return 1

    for r in results:
        log.info(
            "%s: %d new, %d updated, %d removed, %d pages opened, %d left for next run, %d errors -> %s",
            r["source"], r["new"], r["updated"], r["removed"], r["fetched"], r["backlog"], r["errors"], r["result"],
        )
        # A site having a bad moment is not a failed run: it's in the Runs tab and retried next run.
        # Only setup problems (sheet, keys) fail the run, so GitHub's failure emails mean "fix something".
        if r["result"] != "ok" and on_github:
            print(f"::warning title={r['source']}::{r['result']}")
    return 0


def setup() -> int:
    """Connect this computer to the Google Sheet: copy in the key file, save the sheet ID, test the connection."""
    print("Connect this computer to the Google Sheet.\n")
    answer = input("1. Drag your Google key file (the .json) into this window, then press Enter:\n> ")
    path = Path(clean_dropped_path(answer)).expanduser()
    try:
        credentials = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        print(f"\nCouldn't read {path} as a Google key file. Check the file and try again.")
        return 1
    if not credentials.get("client_email") or not credentials.get("private_key"):
        print("\nThat file isn't a Google service account key (it has no client_email or private_key).")
        return 1
    key_path = config.ROOT / KEY_FILE
    if path.resolve() != key_path.resolve():
        shutil.copyfile(path, key_path)

    link = input("\n2. Paste the Google Sheet's link (or its ID), then press Enter:\n> ")
    try:
        sheet_id = sheet_id_from(link)
        book = SheetStore(sheet_id, credentials).book
    except SheetError as e:
        print(f"\n{e}")
        return 1
    (config.ROOT / ".env").write_text(
        "# Settings for this computer only. Made by setup; not shared.\n"
        f"SHEET_ID={sheet_id}\nGOOGLE_SERVICE_ACCOUNT_FILE={key_path}\n",
        encoding="utf-8",
    )
    print(f"\nDone: this computer is connected to the sheet '{book.title}'.")
    return 0


def tidy_sheet() -> int:
    """Style the Google Sheet and build its search tabs."""
    try:
        if not os.environ.get("SHEET_ID"):
            raise SheetError("SHEET_ID is not set. Run setup first.")
        SheetStore(os.environ["SHEET_ID"], _google_credentials()).apply(sheet_view.tidy)
    except SheetError as e:
        print(e)
        return 1
    print("Done: the sheet is tidied.")
    return 0


def sync_db() -> int:
    """Copy the Google Sheet into the Deal desk app's database."""
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", datefmt="%H:%M:%S")
    try:
        if not os.environ.get("SHEET_ID"):
            raise SheetError("SHEET_ID is not set. Run setup first.")
        store = SheetStore(os.environ["SHEET_ID"], _google_credentials())
        print(f"Sent {db_sync.sync(config.load(), store)} businesses to the database.")
    except SheetError as e:
        print(e)
        return 1
    return 0


def find_names() -> int:
    """Suggest real business names from the pipeline's Drive folders: ABNs in documents and file names. Free, no AI."""
    from . import names
    from .broker import AgentError

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", datefmt="%H:%M:%S")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    logging.getLogger("pypdf").setLevel(logging.ERROR)  # font warnings on brochure PDFs, harmless for finding an ABN
    try:
        made = names.run(config.load(), _google_credentials(), os.environ.get("ABN_GUID"))
        print(f"Made {made} new name suggestions.")
    except (SheetError, AgentError) as e:
        print(e)
        return 1
    return 0


def agent_send(limit: int | None) -> int:
    """Send the enquiries queued in the app. Test mode unless AGENT_LIVE=yes. With AGENT_SEND_WATCH=<minutes> (the Mac's
    scheduled runs) it stays on the queue that long, so a new enquiry goes within seconds."""
    from .broker import AgentError, agent, is_live
    from .broker.database import Database

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", datefmt="%H:%M:%S")
    try:
        db = Database.connect()
        logging.getLogger("httpx").setLevel(logging.WARNING)  # a line for every look at the queue would bury the rest
        broke, rounds, run = [], [], agent.Run()

        def step() -> str | None:
            sent = agent.send_queued(db, is_live(), limit, run)
            rounds.append(sent)
            return f"worked through {sent} enquiries on the Mac." if sent or len(rounds) == 1 else None  # a quiet look isn't news

        def one_round() -> None:
            broke.extend(run_steps(db, [("Sender", step)]))
        if watch := float(os.environ.get("AGENT_SEND_WATCH") or 0):
            agent.watch_queue(db, watch, one_round)
        else:
            one_round()
        if broke:
            return 1
    except AgentError as e:
        print(e)
        return 1
    return 0


def agent_inbox() -> int:
    """Read broker replies. Test mode unless AGENT_LIVE=yes."""
    import anthropic

    from .broker import AgentError, agent, is_live
    from .broker.database import Database
    from .broker.mailbox import Gmail

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", datefmt="%H:%M:%S")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    if not os.environ.get("ANTHROPIC_API_KEY"):
        print("Set ANTHROPIC_API_KEY first.")
        return 1
    try:
        print(f"Handled {agent.read_inbox(Database.connect(), is_live(), Gmail.connect(), anthropic.Anthropic())} replies.")
    except AgentError as e:
        print(e)
        return 1
    return 0


def agent_replies() -> int:
    """Read the brokers' replies the email copier filed. Counts only in the log: the repository is public."""
    from . import gemini
    from .broker import AgentError, agent, analyst, away, brain, checkup, followups, manager, morning, replies, router, secretary, sentcheck, sorter, starter, tracker
    from .broker.database import Database

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", datefmt="%H:%M:%S")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    if not gemini.available():
        print("Set GEMINI_API_KEY first.")
        return 1
    try:
        db = Database.connect()
        try:
            from .names import Drive
            drive = Drive(_google_credentials())
        except (SheetError, ValueError) as e:  # without Drive the sorter still reads the email and its links
            print(f"The sorter can't read attachments in Drive: {type(e).__name__}")
            drive = None
        def routed_words(routed: dict) -> str:
            return ("Tom's own tasks: " + ", ".join(f"{n} {kind}" for kind, n in routed.items() if n)) if any(routed.values()) else "No new tasks from Tom."

        # Each agent runs on its own: one that breaks is named in the log, and the others still do their job.
        # Each agent runs on its own, under its name on the Agents tab.
        held = away.holding(db)  # Tom away: nothing new starts in his name until he's back

        steps = [
            ("Maia", lambda: manager.answer_first(db)),  # Tom is waiting for an answer; the rest of the round isn't
            ("Mail sorter", lambda: f"checked {sorter.run(db, drive=drive)} emails."),
            ("Reply reader", lambda: f"read {replies.run(db)} new replies."),
            ("Sent check", lambda: f"read {sentcheck.run(db)} copies of sent enquiries."),
            # Its own name in the run log: as "Sender" its half-hourly success hid that the Mac's sends had stopped (28 Dec).
            ("Sender (cloud)", lambda: "put {} stuck enquiries on Tom's list; recorded {} he sent himself.".format(*agent.stuck_tasks(db))),
            ("Deal tracker", lambda: f"looked again at {tracker.run(db)} deals that changed."),
            ("Margaret", lambda: f"planned {secretary.run(db)} new emails."),
            ("Deal analyst", lambda: f"wrote the questions for {analyst.catch_up(db)} brokers who want them before a meeting."),
            ("Reply writer", lambda: f"proposed {replies.after_done(db)} next steps after Tom's done tasks."),
            ("Maia", lambda: "replaced {replaced} repeated tasks, asked for {passes} pass emails, put {next_steps} next steps on Tom's list, added {contacts} brokers from the ads to the contacts, asked him {wording} questions about his wording and answered {answered} of his questions.".format(**manager.run(db))),
            ("Task router", lambda: routed_words(router.run(db))),
            ("Follow-ups", lambda: f"held: {held}." if held else "queued {} follow-up enquiries; {} deals with no reply after all the follow-ups went to Tom.".format(*followups.run(db))),
            ("Starter", lambda: f"held: {held}." if held else "started {} Interested businesses with an enquiry; asked Tom to enquire on {} the agent can't.".format(*starter.run(db))),
            ("Coach", lambda: f"suggested {brain.coach(db)} rules for Tom to look at."),
            ("Maia", lambda: checkup.words(checkup.check(db))),
            ("Maia", lambda: f"{morning.run(db)}."),
        ]
        broke = run_steps(db, steps)
        if broke:
            print("These agents broke this run: " + ", ".join(broke))
            return 1
    except AgentError as e:
        print(e)
        return 1
    return 0


def read_documents() -> int:
    """Read the documents of the deals that are due. Counts only in the log: the repository is public."""
    from . import documents, gemini
    from .broker import AgentError
    from .broker.database import Database
    from .names import Drive

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", datefmt="%H:%M:%S")
    for noisy in ("httpx", "pypdf", "google", "urllib3"):
        logging.getLogger(noisy).setLevel(logging.ERROR)
    if not gemini.available():
        print("Set GEMINI_API_KEY first.")
        return 1
    try:
        db, drive = Database.connect(), Drive(_google_credentials())
        from .broker import debrief
        if run_steps(db, [("Document reader", lambda: f"read the documents of {documents.run(db, drive)} deals."),
                          ("After-meeting agent", lambda: f"wrote {debrief.run(db, drive)} debriefs.")]):
            return 1
    except (SheetError, AgentError) as e:
        print(e)
        return 1
    return 0


def agent_sign(check: bool) -> int:
    """Sign the forms Tom asked for, in a browser with no window (GitHub). Counts only in the log."""
    from . import gemini
    from .broker import AgentError, sign
    from .broker.database import Database

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", datefmt="%H:%M:%S")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    try:
        db = Database.connect()
        waiting = len(sign.queued(db))
        if check:
            print(f"{waiting} forms waiting to be signed.")
            return 0 if waiting else 1
        if not waiting:
            print("No forms waiting.")
            return 0
        if not gemini.available():
            print("Set GEMINI_API_KEY first.")
            return 1
        from playwright.sync_api import sync_playwright

        with sync_playwright() as p:
            browser = p.chromium.launch()
            try:
                if run_steps(db, [("NDA checker", lambda: f"signed {sign.run(db, browser)} of {waiting} forms.")]):
                    return 1
            finally:
                browser.close()
        from .broker import replies

        print(f"Proposed {replies.after_done(db)} next steps.")
    except AgentError as e:
        print(e)
        return 1
    return 0


def make_flipbooks() -> int:
    """Make the FlipHTML5 PDFs waiting in the website's queue and send them to the businesses' Drive folders."""
    from . import flipbook
    from .broker import AgentError
    from .broker.database import Database

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", datefmt="%H:%M:%S")
    logging.getLogger("httpx").setLevel(logging.WARNING)  # its lines name the book, and the run logs are public
    try:
        print(f"Saved {flipbook.run(Database.connect())} PDFs to Drive.")
    except AgentError as e:
        print(e)
        return 1
    return 0


def where_it_broke(e: BaseException) -> str:
    """The error's type and the code lines it passed through: no message, which could hold a deal's details. Safe
    for a public pull request."""
    import traceback
    frames = [f"{Path(f.filename).name}:{f.lineno} in {f.name}" for f in traceback.extract_tb(e.__traceback__)
              if "bizbot" in f.filename][-6:]
    return type(e).__name__ + (": " + " > ".join(frames) if frames else "")


def run_steps(db, steps: list) -> list[str]:
    """Each agent on its own: one that breaks is named in the log, and the others still do their job. Every run is
    written to the desk's run log, under the agent's name on the Agents tab."""
    from .broker import AgentError
    broke = []
    for agent_name, step in steps:
        try:
            said = step()
            if said is None:
                continue
            print(said)
            db.run_log(agent_name, said)
        except AgentError as e:
            # Its words can hold a deal's details (the database repeats what it refused) and the cloud log is public, so
            # only the type, the code and the lines. It used to end the whole run with nothing written down: nine hours of
            # failed sends on 28 Dec left no trace, and one agent's bad query stopped every agent after it.
            code = re.search(r"\(HTTP \d+\)", str(e))
            logging.error("The %s broke: %s %s", agent_name, where_it_broke(e), code.group(0) if code else "")
            db.run_log(agent_name, "broke this run", ok=False, detail=where_it_broke(e))
            broke.append(f"{agent_name} ({type(e).__name__})")
        except Exception as e:  # noqa: BLE001
            logging.exception("The %s broke", agent_name)
            db.run_log(agent_name, "broke this run", ok=False, detail=where_it_broke(e))
            broke.append(f"{agent_name} ({type(e).__name__})")
    return broke


def load_env_file(path: Path) -> None:
    """KEY=value lines from a .env file into the environment, without overriding what's already set."""
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            key, value = line.split("=", 1)
            os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


def clean_dropped_path(text: str) -> str:
    """A path dragged into a terminal: Windows wraps it in quotes, macOS escapes spaces with backslashes."""
    text = text.strip().strip('"').strip("'")
    return text.replace("\\ ", " ") if os.sep == "/" else text


def computer_name() -> str:
    return os.environ.get("BIZBOT_COMPUTER") or platform.node().split(".")[0] or "a computer"


def _google_credentials() -> dict:
    raw, path = os.environ.get("GOOGLE_SERVICE_ACCOUNT_JSON"), os.environ.get("GOOGLE_SERVICE_ACCOUNT_FILE")
    if not raw and path:
        try:
            raw = Path(path).expanduser().read_text(encoding="utf-8")
        except OSError as e:
            raise SheetError(f"Can't read the key file in GOOGLE_SERVICE_ACCOUNT_FILE: {e}") from None
    if not raw:
        raise SheetError("Set GOOGLE_SERVICE_ACCOUNT_JSON (the key's JSON text) or GOOGLE_SERVICE_ACCOUNT_FILE (its path).")
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        raise SheetError(
            "GOOGLE_SERVICE_ACCOUNT_JSON isn't valid JSON. Set it straight from the key file: "
            "gh secret set GOOGLE_SERVICE_ACCOUNT_JSON < path/to/key.json"
        ) from None


if __name__ == "__main__":
    sys.exit(main())
