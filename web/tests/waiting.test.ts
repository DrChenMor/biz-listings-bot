import assert from "node:assert/strict";
import { test } from "node:test";
import { type ActionRow, automatic, documents, type DraftRow, headline, type MailRow, senderName, waitingItems } from "../lib/waiting.ts";

const NOW = Date.parse("2026-12-10T02:00:00Z");
const mail = (over: Partial<MailRow>): MailRow => ({
  gmail_id: "m1", business_id: "b", thread_id: "t1", sent_at: "2026-12-09T01:00:00Z", incoming: true,
  sender: "Jo Broker <jo@brokers.com.au>", subject: "Re: Pilates studio", attachments: [], ...over,
});
const base = { stage: "Approached", meetingOn: null, mail: [] as MailRow[], drafts: [] as DraftRow[], actions: [] as ActionRow[], today: "2026-12-10", now: NOW };
const kinds = (items: { kind: string }[]) => items.map((i) => i.kind);

test("a reply after Tom last wrote is waiting; once Tom answers, it goes by itself", () => {
  const reply = mail({});
  assert.deepEqual(kinds(waitingItems({ ...base, mail: [reply, mail({ gmail_id: "m0", incoming: false, sent_at: "2026-12-08T01:00:00Z" })] })), ["reply"]);
  assert.deepEqual(kinds(waitingItems({ ...base, mail: [reply, mail({ gmail_id: "m2", incoming: false, sent_at: "2026-12-09T05:00:00Z" })] })), []);
});

test("documents before Documents in suggest the move; signature pictures don't count", () => {
  const sent = mail({ attachments: ["IM Pilates.pdf", "image001.png"] });
  const items = waitingItems({ ...base, mail: [sent] });
  assert.deepEqual(kinds(items), ["docs"]);
  assert.match(headline(items[0]), /Jo Broker sent IM Pilates.pdf: move to Documents in\?/);
  assert.deepEqual(kinds(waitingItems({ ...base, mail: [mail({ attachments: ["image001.png"] })] })), ["reply"]);
  assert.deepEqual(kinds(waitingItems({ ...base, stage: "Documents in", mail: [sent] })), ["reply"]);
});

test("a draft left in Gmail two days, or refused, is waiting", () => {
  const drafts: DraftRow[] = [
    { id: 1, business_id: "b", template: "interested", status: "in_gmail", in_gmail_at: "2026-12-07T01:00:00Z", gmail_message_id: "g", error: null },
    { id: 2, business_id: "b", template: "meet", status: "in_gmail", in_gmail_at: "2026-12-09T20:00:00Z", gmail_message_id: "h", error: null },
    { id: 3, business_id: "b", template: "pitch", status: "failed", in_gmail_at: null, gmail_message_id: null, error: "No recipient" },
  ];
  const items = waitingItems({ ...base, drafts });
  assert.deepEqual(items.map((i) => i.key), ["draft:3", "draft:1"]);
  assert.equal(headline(items[0]), "Gmail refused a draft: No recipient");
});

test("a meeting that has happened and a follow-up due are waiting", () => {
  assert.deepEqual(kinds(waitingItems({ ...base, stage: "First meet", meetingOn: "2026-12-08" })), ["meeting"]);
  assert.deepEqual(kinds(waitingItems({ ...base, stage: "First meet", meetingOn: "2026-12-10" })), []);
  const items = waitingItems({ ...base, followUp: { kind: "follow_up", number: 2, template: "follow_up_2", days: 12 } });
  assert.equal(items[0].key, "follow:follow_up_2");
});

test("Done and Skip are remembered by key; asks stay until closed; the order puts the agent's questions and asks first", () => {
  const actions: ActionRow[] = [
    { id: 7, business_id: "b", key: "reply:m1", kind: "reply", title: "", detail: null, proposed_by: "Deal desk", status: "done", created_at: "2026-12-09T02:00:00Z" },
    { id: 8, business_id: "b", key: null, kind: "ask", title: "Ask for the lease", detail: null, proposed_by: "Tom", status: "open", created_at: "2026-12-09T03:00:00Z" },
    { id: 9, business_id: "b", key: null, kind: "ask", title: "Old one", detail: null, proposed_by: "Tom", status: "done", created_at: "2026-12-01T03:00:00Z" },
  ];
  const items = waitingItems({ ...base, mail: [mail({}), mail({ gmail_id: "m3", sent_at: "2026-12-05T01:00:00Z", attachments: ["P&L.xlsx"] })], actions });
  assert.deepEqual(items.map((i) => i.key), ["ask:8", "docs:m3"]);
});

test("sender names and document files read cleanly", () => {
  assert.equal(senderName('"Jo Broker" <jo@x.com>'), "Jo Broker");
  assert.equal(senderName("<jo@x.com>"), "jo@x.com");
  assert.equal(senderName(null), "Someone");
  assert.deepEqual(documents(["a.PDF", "logo.JPG", "invite.ics", "b.docx"]), ["a.PDF", "b.docx"]);
});

test("emails no person wrote don't wait for an answer", () => {
  assert.ok(automatic({ sender: "Business2sell <enquiries@business2sell.com.au>", subject: "Copy of Enquiry Send from Business2Sell.com.au" }));
  assert.ok(automatic({ sender: "Liz <liz@brokers.com.au>", subject: "Declined: Business Information Meeting" }));
  assert.ok(automatic({ sender: "noreply@bsale.com.au", subject: "Your enquiry" }));
  assert.ok(!automatic({ sender: "Shalee Bird <shalee@x.com>", subject: "Re: [Bsale ID: 690959] Enquiry via Bsale" }));
  assert.deepEqual(waitingItems({ ...base, mail: [mail({ subject: "Declined: Meeting" })] }), []);
});

test("the agent's items show in the Waiting box with their links; done ones go", () => {
  const row = (over: Partial<ActionRow>): ActionRow => ({
    id: 9, business_id: "b", key: "agent:m1", kind: "ask", title: "Complete the broker's confidentiality form", detail: "Cam sent a link",
    proposed_by: "Agent", status: "open", created_at: "2026-12-10T03:20:00Z",
    payload: { nda_url: "https://forms.example/ca", links: [{ url: "https://forms.example/ca", purpose: "nda", label: "Form" }] }, ...over,
  });
  const items = waitingItems({ ...base, actions: [row({})] });
  assert.equal(items.length, 1);
  assert.equal(items[0].kind === "ask" && items[0].payload?.nda_url, "https://forms.example/ca");
  assert.deepEqual(waitingItems({ ...base, actions: [row({ status: "done" })] }), []);
  // A key Tom's own Done wrote (not the agent's) still only hides, never shows.
  assert.deepEqual(waitingItems({ ...base, actions: [row({ proposed_by: "Deal desk", key: "reply:m1" })] }), []);
});


test("the agent's proposed email waits first, with its question, and the reply it answers doesn't wait twice", () => {
  const reply = mail({ gmail_id: "r1", sent_at: "2026-12-09T05:00:00Z" });
  const proposal: DraftRow = { id: 4, business_id: "b", template: "Agent reply", status: "proposed", in_gmail_at: null, gmail_message_id: null, error: null,
    question: "Can I tell Jo you're interested and ask for a meeting?", body: "Hi Jo,\n\nCheers,", recipients: ["jo@x.com"], made_at: "2026-12-09T06:00:00Z" };
  const items = waitingItems({ ...base, mail: [reply], drafts: [proposal] });
  assert.deepEqual(kinds(items), ["proposal"]);
  assert.equal(headline(items[0]), "Can I tell Jo you're interested and ask for a meeting?");
});
