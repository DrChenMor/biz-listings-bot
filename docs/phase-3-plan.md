# Phase 3: what Tom asked for on 8 December, and the controlled agents

This follows `funnel-sprints.md` (Sprint 1, the deal buttons, is built and not live yet). Everything in section 1
is a must: Tom asked for it. Sections 2 to 7 are how the agents get built so we stay in control of what they do,
what they connect to, what they remember and what they cost.

## 1. Tom's notes, 8 December: must happen (no AI, no cost)

| # | What Tom said | What we build | Done when |
|---|---|---|---|
| 1 | The cards are too big; scrolling takes time | **Quick view** on Pipeline: one line per business (name, product, stage, the latest note), stage chips filter it, click opens the business. Cards stay one click away. | All 38 active businesses fit in about two screens; a stage chip shows only that stage. |
| 2 | Inside a stage there's more going on ("meeting Fri 11 Dec with the broker about the offer", "emailed broker to arrange a meeting"); with 12 in Approached he can't remember who got what | **Status note** on every business: one line, typed on the card or the business page, shown in the quick view and the card, dated, kept in the history. | Tom writes a note on the card and sees it in the quick view without reloading. |
| 3 | Communication doesn't show many emails (the seller's answers to his Deal Analysis questions were missing) | Only 10 of 38 active businesses have contacts, so the copier can't file their emails. Add: a "No contact yet" nudge on cards past Approached; contact **suggestions** from emails that name the business (name, real name or listing number) for one-click Add; a weekly "emails about your businesses that weren't filed" check. Then section 4. | Every business past Approached has a contact or a suggestion; Tom's example reply shows on its page. |
| 4 | Start a Google Sheet (or Doc) straight from the business | **New Sheet / New Doc** buttons in the Drive box: made in the business's folder through Tom's connection, opened in a new tab. | Pressing New Sheet opens a blank sheet inside that business's folder. |
| 5 | Deal Analysis: "A/R (outstanding to pay)" should be **Accounts payable**; some rows are confusing | Fix the label (keep the stored key so saved answers stay) and add a short ⓘ note to each confusing row. | The row reads "A/P – accounts payable (what's owed)"; notes show on hover and on phones. |
| 6 | Pressing Save: no sign it worked, so he waits | Every Save shows **Saving… → Saved ✓** (or the error) and the Overview saves without a full page reload. Check the slow save in the Log timings. | Save shows Saved ✓ within a second on the live site. |
| 7 | Brokers' flipbook / HTML links | Already on the `flipbook` branch: a pasted link becomes a PDF in the folder. | Ship with this phase. |

## 2. Actions on every deal: the control centre

One small **Actions** box on each card and business page. It's where Tom stays in control of everything automated:

- **Waiting for Tom:** things the system or an agent wants to do for this deal, each with **Approve / Edit / Skip**:
  "Draft follow-up #2 to the broker", "Shalee answered the Deal Analysis questions: fill them in?", "Book the first
  meeting Thu 10am?", "Move to Documents in: the IM arrived".
- **Ask:** Tom types a request for this deal ("ask the broker for the lease") and it joins the queue.
- **Status note** (Tom's #2) sits at the top of the same box.

Built first with no AI, from what we already know: follow-ups due, documents arrived, a reply came in, a draft not
sent. Agents then use the same box: **agents propose, Tom approves.** Nothing leaves the desk (an email sent, a
meeting booked, a stage changed by an agent) without an Approve, until we decide an action is safe to automate.
Table `actions` (business, kind, proposed_by, payload, status, decided_by, decided_at).

## 3. Connectors: as many as useful, each one controlled

| Connector | Today | Phase 3 | Control |
|---|---|---|---|
| Gmail | Apps Script reads (read-only) and makes drafts | Same; replies read by an agent (section 6) | Drafts only; Tom presses Send |
| Drive | Robot reads; Tom's connection writes | New Sheet/Doc; agent files attachments and link downloads | Writes only inside the business's folder |
| Calendar | — | Booking link in the Meet email (Sprint 1); later the agent proposes times | Proposed in Actions, Tom approves |
| Links in emails | Flipbooks (branch) | Google Drive, Dropbox, OneDrive, WeTransfer, Docsend-style links downloaded to the folder | Known hosts only; anything else becomes an Action |
| Deal desk itself | — | **Deal desk MCP server** (section 5) | Read tools free; write tools create Actions |

Each connector has an on/off switch and its own spending cap on the Sources page, and every call is logged.

## 4. "It can't read the emails properly": what's actually wrong and the fix

Checked on 8 December: the copier reads emails fine once it knows the business. What fails:

1. **No contact on most businesses** (section 1 #3).
2. **Documents behind links**, not attachments: the copier saves attachments only. Fix: the link downloader in
   section 3, so an IM on Dropbox or a flipbook ends up in the folder like an attachment.
3. **What the email means** (NDA arrived, P&L attached, questions asked, wants a call): that needs reading, which is
   the Haiku step in `funnel-sprints.md` Sprint 2, now an Action ("NDA arrived: send it to Tom to sign?").

The Google Workspace CLI (`gws`) wouldn't fix these: it's another way to call the same Gmail and Drive APIs we already
use. Where it helps is as **ready-made tools for an agent** (Gmail, Drive, Sheets, Calendar). Its page says it is a
community project, not supported by Google, and points to Google's official **gwscli**, which we'd use instead. Free
(Apache-2.0); the Google APIs it calls are free at our size.

## 5. A chat about one deal (MCP)

A **Deal desk MCP server**: tools scoped to one business at a time: read the overview, worksheets, documents in its
folder, its emails and history; add a note; propose an Action. Two ways to use it:

- **In Claude** (desktop or claude.ai) as a connector: "What's still missing for Pilates Fit?", "Draft my questions
  for the second meeting." Costs nothing extra; it uses your Claude plan.
- **Later, a chat panel on each business page**, using the same tools through the API (needs the API key and the
  budget in section 7).

Writes from chat never act directly: they become Actions. Not the first step: it comes after Actions exist.

## 6. The agents, and the "mind" that learns

Following Tom's flow: approach → first meeting → deal analysis → bundle.

| Agent | Does | Model | Waits for Tom at |
|---|---|---|---|
| Inbox (first-meeting) agent | Reads each new broker email: files documents (attachments and links), recognises NDA / IM / P&L / questions / meeting requests, drafts the reply or follow-up, fills the Overview, emails Tom a short summary | Haiku 5.5 | Sending anything; booking the meeting; signing |
| Analysis agent | After the meeting (transcript + Tom's questions email + the seller's answers): fills Deal Review and Deal Analysis with sources, writes the Analysis Summary (risks, pros and cons, what to ask next) | Sonnet or Haiku, measured | Before anything is filled: shown as suggestions |
| Deal maker | Top 3 bundle options from our strategies, "no money from our pockets upfront", term-sheet draft | Opus 5.5 with thinking | Always: advice only |

**The mind (corrections that stick):**
- Every time Tom edits or rejects what an agent made, the change is saved as a **lesson** (table `lessons`: where it
  applies, everything / one agent / one deal, what was wrong, what's right, from which edit).
- Draft outcomes already measure this for emails ("sent as is / edited / not sent", Sprint 1).
- Each agent run includes the lessons that apply to it. Once a week a short "what I learned" Action asks Tom to
  approve merging repeated lessons into the agent's instructions or templates.
- Nothing is retrained: the learning is the lessons and examples, visible and editable on a Lessons page.

**How we start:** two businesses we don't necessarily want, run end to end, fix, then turn on for the rest.

## 7. Budget control

- **Ledger:** every AI call is a row in `ai_runs` (agent, business, model, tokens in/out, cost, result).
- **Caps:** a monthly cap per agent and one overall (start: $20/month total), checked **before** each run; over the
  cap the agent stops and an Action says so. A kill switch per agent on Sources.
- **Provider limits as a backstop:** a spending limit in the Anthropic Console, and a budget alert in Google Cloud
  (Tom mentioned Google's $300 credit for 90 days: good for trying Gemini, but documents under NDA only go to paid,
  no-training tiers).
- **Budget page:** spend this month per agent and per deal, and the morning email adds one line ("AI this month:
  $3.40 of $20").
- Rough cost at today's volume: inbox agent on Haiku about 1–5 cents a day; analysis about 10–30 cents a business;
  deal maker about $1 a business.

## 8. Where the agents run: what we looked at

| Option | What it is | Fit |
|---|---|---|
| **Claude Managed Agents** | Anthropic runs the agent loop and a sandbox; MCP connectors, stored credentials (vaults), memory stores, scheduled runs, hard dollar budgets per session | **First choice:** least for us to host; budgets and memory built in |
| Claude Agent SDK on the Mac (NanoClaw is a ready example: agents in containers, Claude Agent SDK) | Self-hosted agents | Backup if we want everything on our machine; Mac must be on |
| OpenClaw | Very popular personal agent with thousands of community skills, chat apps, Gmail via a skill | Too broad for this; community skills are a security risk with NDA documents. Borrow ideas only |
| nanobot (HKU) | Small (~4,000 lines) personal agent, reads email by IMAP | Good reference for a small inbox loop; not needed as a base |
| OpenManus | General "do anything" agent framework (browser, code) | Not a fit for a controlled deal flow |
| Google ADK / Vertex with the $300 credit | Google's agent stack, Gemini models | Worth one trial on the credit; same Actions/budget rules apply |
| **Inbox Zero** (elie222/inbox-zero) | Open-source AI email assistant: sorts the inbox by rules, pre-drafts replies, tracks follow-ups; TypeScript/Next.js like the desk; AGPL-3.0; self-host or hosted | **Best reference for the inbox agent:** read how its rules, reply drafts and follow-up tracking work and borrow the approach. Running it whole would be a second app beside the desk |
| Hermes Agent (Nous Research) | Self-hosted agent whose memory is Markdown files it reviews and turns into reusable "skills" after hard tasks | **Pattern for the mind** (section 6): review corrections, keep them as readable lessons/skills |
| OpenMausBot | Desktop chat app where each contact is an AI agent with its own memory and apps; 500+ connectors through Composio | Idea for the per-deal chat (one "contact" per deal). Composio/Pipedream connectors send our data through another company: not for NDA documents |
| Muse (Meta) and its open alternatives (Khoj, Leon, Rakazo, OpenHuman…) | Hosted or self-hosted general personal assistants | General assistants, not deal flows; nothing to adopt |

## 9. Order

1. **Section 1** (Tom's must-dos) and ship the deal buttons from Sprint 1. About a week.
2. **Actions box**, no AI. Then the link downloader and contact suggestions (section 4).
3. **Budget ledger and caps**, then the **inbox agent** on two test businesses.
4. **Lessons** (the mind), then the **analysis agent**.
5. **Deal desk MCP** for chat in Claude; then the **deal maker** once the strategy document arrives.

Each step: tests first, build, try it in the browser on a test business, ship when Chen says so, watch the Log for a
week (as in `funnel-sprints.md`).

## 10. Log

### Step 1, 8 December 2026: Tom's must-dos built, not live yet

- Built: quick view (default on Pipeline, "Cards" switches back), status note (card, quick view, business page; each
  change in the history), contact nudges ("Add contact" past Shortlist, a warning in Contacts) and suggestions (unfiled
  emails naming the business or its listing number: preselected on Pipeline, one-click Add on the business page),
  New Sheet / New Doc in the Drive box, Deal Analysis "A/P – accounts payable" plus ⓘ notes on all 25 rows, Saving… /
  Saved ✓ on every Save, and the slow Drive and email boxes load after the rest of the business page.
- Tests: 39 website tests (4 new for the contact suggestions); `next build` passes. Tried in the browser on a throwaway
  business against the live database: status note saved and shown; Overview save showed Saving… then Saved ✓; New
  Sheet made a sheet in a test folder (binned after); the A/P label and notes show; phone width has no sideways scroll.
- Migration `20261208000000_status_note.sql` is applied (adds three empty columns).
- Not in this branch: #7 flipbooks, still on `flipbook` with uncommitted work.
- Shipping this branch also ships Sprint 1's deal buttons (they're on it); Tom then updates the Apps Script.
