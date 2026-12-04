# Deal funnel automation: research, sprints and how we measure it

The plan page (the metro map) says *what* to build. This file says *how*: what we reuse, what each sprint ships,
how it is tested before it is built, and what we log so we can see what works and what doesn't.

## 1. Research: what already exists, and what we take from it

| Need | Looked at | Decision |
|---|---|---|
| Draft an email in Tom's Gmail, inside the broker's thread | Gmail API `users.drafts.create` (message `raw` + `threadId`; Google's rule: `In-Reply-To`/`References` set and the `Subject` matching the thread). Google's own Apps Script mail-merge sample. | **Use it from the Apps Script Tom already runs.** No new OAuth app, no Google verification, nothing for us to host. Needs one extra permission (`gmail.compose`). Google words it "manage drafts and send email"; the script only ever creates drafts. |
| Create the draft instantly vs. on a timer | Apps Script time triggers (every 1/5/10/15/30 min) and their daily quota (90 min of trigger time on a personal account) | **Every 5 minutes.** A run with nothing to do takes ~1 s, so 288 runs ≈ 5 min a day. If 5 minutes feels slow, the script can later be deployed as a web app the website calls straight away. |
| Copy email hourly instead of daily | The current copier reads up to 500 full emails every run | **Hourly runs read only email newer than the last run** (`after:`); one full 120-day sweep a day at 6am keeps late matches working. Without this, hourly runs would eat the quota. |
| Meeting booking | Google Calendar appointment schedules (free on a personal account: one booking page) vs Calendly / Cal.com | **Google's booking page.** One link, saved on the Templates page, dropped into the "let's meet" email. |
| Fill an online questionnaire | browser-use, Stagehand, Playwright MCP, Skyvern (AI drives the browser step by step) | **Not now.** Our `bizbot/broker/forms.py` already fills five sites with Playwright. For a broker's questionnaire form: Playwright lists the fields → one Claude Haiku call maps them to the buyer profile → Playwright fills → **a person reads it and presses Submit.** Revisit browser-use/Stagehand only if the logs show multi-page wizards failing. |
| Fill a questionnaire sent as a PDF or Word file | pypdf (already installed), PyPDFForm, PyMuPDF, python-docx | **pypdf** for PDFs with form fields; the overlay method in `signing.py` for flat PDFs; python-docx later if brokers send Word files. Otherwise the answers go into the reply draft. |
| Keep the Apps Script in version control | clasp (Google's CLI) | **Not needed yet.** The script already lives in the repo (`web/lib/apps-script.ts`) and the website serves it to paste in. |
| Tests for the website | Jest, Vitest, Node's built-in `node --test` | **`node --test`.** Node 24 runs TypeScript directly, so: no new packages. Pure logic lives in files with no imports, so tests need no mocks. |

## 2. Sprints

Each sprint: write the tests → build until they pass → typecheck and build → try it in the browser → ship to the
live site only when Chen says so → watch the numbers for a week → decide what to change.

### Sprint 1: buttons and drafts (no AI)

Goal: Tom presses one button and a ready email waits in his Gmail drafts, in the right thread. Follow-ups come up on
their own. Nothing is sent by the website.

- Buttons by stage: **Interested** (Shortlist → Approached), **Meet** (Documents in → First meet, with the booking
  link), **Continue** (First meet → Deal analysis, Tom's questions email), **Bundle** (Deal analysis → Deal bundle,
  no email), **Pitch** (Deal bundle → Pitch / offer).
- New stage **Deal bundle** after Deal analysis.
- Follow-ups at **5, 12 and 20 days** after the approach, unless they've replied. After the third, the card suggests
  Archive (from day 27).
- Templates page: every email editable, with the booking link and sign-off name.
- Apps Script: `makeDrafts` every 5 minutes; copier hourly (new mail only) plus a daily full sweep; morning email on
  its own 7am timer.
- **Acceptance:** all unit tests pass; `next build` passes; in the browser, pressing Meet on a test business queues a
  draft with the booking link filled in and moves the stage; the Apps Script's helpers pass their tests in Node.

### Sprint 2: read replies (Haiku, ~0.1¢ an email)

Each new broker email gets a one-line "what they want / what they sent" and a suggested button (NDA arrived, P&Ls
arrived, questions asked, wants a call). Eval set: 30 real broker emails saved as fixtures with the right answer;
ship only above 90% right.

### Sprint 3: questionnaires

PDF form fields with pypdf → online forms with the Playwright map-then-fill above. A person always presses Submit.

### Sprint 4: Deal maker

Three bundle options from the Deal Analysis worksheet (Opus, ~$1 a business), for Tom to take to Natasha.

## 3. Tests

| What | Where | How |
|---|---|---|
| Filling templates, unknown or empty placeholders, reply subjects | `web/tests/templates.test.ts` | `node --test` |
| Which button each stage gets; when a follow-up is due; time spent in each stage | `web/tests/steps.test.ts` | `node --test` |
| Was a draft sent as it was, edited, or not sent; reply rates per template | `web/tests/outcomes.test.ts` | `node --test` |
| The Apps Script's own helpers (Gmail queries, the raw email, reply subject) | `web/tests/apps-script.test.ts` | runs the exact script text the website serves inside Node's `vm` |
| Python bot | `tests/` | `pytest` (145 tests) |

Run them: `cd web && npm test` and `.venv/bin/pytest -q`.

## 4. Logs and numbers: how we'll know what works

Every draft is a row in `drafts`, with what happened to it:

- **queued** → **in Gmail** (or **failed**, with Google's error, shown on the card with Try again and on the Log page)
- then, from the copier seeing Tom's sent email in that thread: **sent as is** or **sent edited** (with how much changed)
- **not sent** if it sits in Gmail for 14 days
- **replied** if the other side writes back after it was sent.

The Log page shows, per template: how many made, sent as is, edited, not sent, and replied. And per stage: the
median days a business spends there.

How to read it:

- A template Tom edits most of the time → rewrite it from his edits.
- A template often not sent → the button comes at the wrong moment, or the email isn't wanted.
- Follow-up 2 and 3 rarely get replies → drop one.
- A stage where businesses sit longest → the next thing to automate.

Problems (Gmail refusing a draft, the script failing) go to the Log page's Problems list like every other error.

## 5. Sprint log

### Sprint 1, 4 December 2026: built, not live yet

- Tests first: 35 website tests (`cd web && npm test`) written before the code, failing, then passing. Python: 145 passing.
  `next build` passes.
- Found while writing tests: the copier's Gmail search also matched Tom's **unsent drafts**, so it would have filed a
  draft as an email Tom sent (and every deal-button draft would have counted as "sent as is" the moment it appeared).
  Fixed twice over: the searches skip drafts (`-in:drafts`) and a draft read by mistake is dropped.
- What changed: `lib/stages.ts` (Deal bundle), `lib/templates.ts`, `lib/steps.ts`, `lib/outcomes.ts` (pure, tested);
  `lib/drafts.ts`, the Next move card, Templates page, Log page numbers, Today follow-ups, `/api/drafts`,
  the migration `20261204000000_deal_buttons.sql`, and the Apps Script (hourly copy, daily sweep, drafts every 5 min).
- Still to do before it's live: apply the migration, try it in the browser against a test business, deploy, and Tom
  updates the script from the Sources page (Google will ask him to allow "manage drafts").
- Known gap: if the website is down at the moment the script reports a draft, the next run makes that draft again.
  Rare; watch the Log page for it.

### Sprint 1 test run, 4 December 2026: local test database

- `cd web && npm run testdb` builds a local copy of the database (Postgres + PostgREST from Homebrew, no Docker)
  from the migration files, with 8 made-up businesses, and writes `web/.env.development.local` so `npm run dev`
  uses it. `npm run testdb stop` stops it. Delete `.env.development.local` to point `npm run dev` back at Supabase.
- All 16 migrations, including the new one, load cleanly into plain Postgres.
- Pressed every button in the browser: Interested, Meet (blocked until the booking link was set, then a reply in
  the thread), Continue, Bundle, Pitch (greets "Dr Max Smith" as Max, flags the [ ] part), follow-up 1 from Today;
  Archive suggested after three follow-ups. Played the Apps Script with curl: wrong key refused; drafts reported
  in Gmail or refused; Tom's unchanged Meet counted "sent as is", his rewritten Interested "edited, 25% kept", and
  Sam's reply counted. The Log page numbers matched.
- Found and fixed: after a button moved the stage, the "Stage and dates" box kept showing the old stage until a
  reload, so pressing its Save would have moved the business back. And a refused follow-up still offered a second
  "Draft follow-up" next to Try again.
