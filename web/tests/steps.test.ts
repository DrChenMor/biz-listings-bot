import assert from "node:assert/strict";
import { test } from "node:test";
import { buttonFor, followUpDue, stageTimes } from "../lib/steps.ts";
import { STAGES } from "../lib/stages.ts";

test("each stage's button moves the business on and names its email", () => {
  assert.deepEqual(buttonFor("Shortlist"), { label: "Interested", template: "interested", to: "Approached" });
  assert.deepEqual(buttonFor("Documents in"), { label: "Meet", template: "meet", to: "First meet" });
  assert.deepEqual(buttonFor("First meet"), { label: "Continue", template: "continue", to: "Deal analysis" });
  assert.deepEqual(buttonFor("Deal analysis"), { label: "Bundle", template: null, to: "Deal bundle" });
  assert.deepEqual(buttonFor("Deal bundle"), { label: "Pitch", template: "pitch", to: "Pitch / offer" });
  assert.equal(buttonFor("Approached"), null);
  assert.equal(buttonFor("Passed"), null);
});

test("Deal bundle sits between Deal analysis and Pitch / offer", () => {
  assert.equal(STAGES[STAGES.indexOf("Deal analysis") + 1], "Deal bundle");
  assert.equal(STAGES[STAGES.indexOf("Deal bundle") + 1], "Pitch / offer");
});

const today = "2026-12-04";
const base = { approachedOn: "2026-11-29", lastFollowUpOn: null, followUpsSent: 0, lastReplyOn: null, draftWaiting: false, today };

test("no follow-up before day 5, the first on day 5", () => {
  assert.equal(followUpDue({ ...base, approachedOn: "2026-11-30" }), null);
  assert.deepEqual(followUpDue(base), { kind: "follow_up", number: 1, template: "follow_up_1", days: 5 });
});

test("the second follow-up on day 12, the third on day 20", () => {
  assert.deepEqual(followUpDue({ ...base, approachedOn: "2026-11-22", lastFollowUpOn: "2026-11-27", followUpsSent: 1 }),
    { kind: "follow_up", number: 2, template: "follow_up_2", days: 12 });
  assert.deepEqual(followUpDue({ ...base, approachedOn: "2026-11-14", lastFollowUpOn: "2026-11-26", followUpsSent: 2 }),
    { kind: "follow_up", number: 3, template: "follow_up_3", days: 20 });
});

test("never two follow-ups within 4 days, even when the first was late", () => {
  assert.equal(followUpDue({ ...base, approachedOn: "2026-11-22", lastFollowUpOn: "2026-12-02", followUpsSent: 1 }), null);
});

test("a reply since the last email Tom sent means no follow-up", () => {
  assert.equal(followUpDue({ ...base, approachedOn: "2026-11-14", lastReplyOn: "2026-11-20" }), null);
  // An old reply, before Tom's latest follow-up, doesn't stop the next one.
  assert.equal(followUpDue({ ...base, approachedOn: "2026-11-22", lastReplyOn: "2026-11-23", lastFollowUpOn: "2026-11-27", followUpsSent: 1 })?.kind, "follow_up");
});

test("a draft already waiting in Gmail means no second one", () => {
  assert.equal(followUpDue({ ...base, draftWaiting: true }), null);
});

test("after three follow-ups, archive is suggested from day 27, a week after the last", () => {
  const three = { ...base, followUpsSent: 3, lastFollowUpOn: "2026-11-27" };
  assert.equal(followUpDue({ ...three, approachedOn: "2026-11-12" }), null);
  assert.deepEqual(followUpDue({ ...three, approachedOn: "2026-11-07" }), { kind: "archive", days: 27 });
});

test("a follow-up made by hand before drafts existed counts as one", () => {
  const r = followUpDue({ ...base, approachedOn: "2026-11-22", lastFollowUpOn: "2026-11-27" });
  assert.equal(r?.kind === "follow_up" && r.template, "follow_up_2");
});

test("no approach date, no follow-up", () => {
  assert.equal(followUpDue({ ...base, approachedOn: null }), null);
});

test("stageTimes gives the median days spent in each stage, from the Moved to notes", () => {
  const at = (day: number) => new Date(Date.UTC(2026, 10, 1 + day)).toISOString();
  const times = stageTimes([
    { business_id: "a", at: at(0), text: "Moved to Shortlist" },
    { business_id: "a", at: at(2), text: "Moved to Approached" },
    { business_id: "a", at: at(10), text: "Moved to NDA signed" },
    { business_id: "b", at: at(1), text: "Moved to Approached" },
    { business_id: "b", at: at(3), text: "Tom emailed Sam" },
    { business_id: "b", at: at(4), text: "Moved to Passed" },
  ]);
  assert.deepEqual(times.Approached, { median: 5.5, count: 2 });
  assert.deepEqual(times.Shortlist, { median: 2, count: 1 });
  assert.equal(times["NDA signed"], undefined, "a stay that hasn't ended isn't counted");
});

test("Tom's own note on the deal holds the follow-up off for 5 days", () => {
  const base = { approachedOn: "2026-12-01", lastFollowUpOn: null, followUpsSent: 0, lastReplyOn: null, draftWaiting: false, today: "2026-12-08" };
  assert.ok(followUpDue(base));
  assert.equal(followUpDue({ ...base, noteOn: "2026-12-06" }), null);
  assert.ok(followUpDue({ ...base, noteOn: "2026-12-02" }));
});
