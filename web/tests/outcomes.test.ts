import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanBody, draftOutcome, draftStats, similarity } from "../lib/outcomes.ts";

const draft = "Hi Sam,\n\nJust following up on my enquiry about Acme. Is it still available?\n\nThanks,\nTom";

test("cleanBody drops quoted earlier emails, case and spacing", () => {
  assert.equal(cleanBody("Hi  Sam,\r\n\r\nThanks\n\nOn Mon, 1 Dec 2026 at 10:00, Sam <s@x.com> wrote:\n> old stuff"), "hi sam, thanks");
  assert.equal(cleanBody("Hi\n> quoted line\nBye"), "hi bye");
});

test("similarity is 1 for the same words and lower the more that changed", () => {
  assert.equal(similarity("a b c d", "a b c d"), 1);
  assert.equal(similarity("", ""), 1);
  assert.ok(similarity("a b c d", "a b x d") < 1);
  assert.ok(similarity("a b c d", "a b x d") > similarity("a b c d", "w x y z"));
});

test("a draft sent unchanged counts as sent as is, even with the quoted thread below it", () => {
  assert.deepEqual(draftOutcome(draft, `${draft}\n\nOn Tue, 2 Dec 2026, Sam wrote:\n> Hello`), { outcome: "as_is", similarity: 1 });
  assert.equal(draftOutcome(draft, draft.replace("Hi Sam,", "Hi  Sam,")).outcome, "as_is");
});

test("Tom's edits count as edited, with how much of the draft stayed", () => {
  const r = draftOutcome(draft, "Hi Sam,\n\nAny news on Acme? I can meet next week.\n\nThanks,\nTom");
  assert.equal(r.outcome, "edited");
  assert.ok(r.similarity > 0 && r.similarity < 0.9);
});

test("draftStats counts each template's drafts by what happened to them", () => {
  const now = "2026-12-04T00:00:00Z";
  const stats = draftStats([
    { template: "meet", status: "sent", outcome: "as_is", similarity: 1, in_gmail_at: "2026-11-01T00:00:00Z", replied_at: "2026-11-03T00:00:00Z" },
    { template: "meet", status: "sent", outcome: "edited", similarity: 0.6, in_gmail_at: "2026-11-01T00:00:00Z", replied_at: null },
    { template: "meet", status: "in_gmail", outcome: null, similarity: null, in_gmail_at: "2026-11-01T00:00:00Z", replied_at: null },
    { template: "meet", status: "in_gmail", outcome: null, similarity: null, in_gmail_at: "2026-12-01T00:00:00Z", replied_at: null },
    { template: "meet", status: "failed", outcome: null, similarity: null, in_gmail_at: null, replied_at: null },
    { template: "follow_up_1", status: "queued", outcome: null, similarity: null, in_gmail_at: null, replied_at: null },
  ], now);
  assert.deepEqual(stats.find((s) => s.template === "meet"), {
    template: "meet", made: 5, waiting: 1, as_is: 1, edited: 1, not_sent: 1, failed: 1, replied: 1, kept: 0.8,
  });
  assert.equal(stats.find((s) => s.template === "follow_up_1")?.waiting, 1);
});
