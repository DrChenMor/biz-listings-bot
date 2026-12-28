import assert from "node:assert/strict";
import { test } from "node:test";
import { dayProblem, laterChoices, movedTo, planRow, readPlan, stageSpans, step, viewDays, viewTitle } from "../lib/schedule.ts";
import { waitingItems } from "../lib/waiting.ts";

const STAGES = ["Shortlist", "Approached", "NDA signed", "Documents in", "First meet", "Passed"];
const TODAY = "2026-12-28"; // a Monday
const spans = (history: [string, string][], stage: string, approachedOn: string | null = null) =>
  stageSpans({ history: history.map(([at, text]) => ({ at: `${at}T04:00:00Z`, text })), approachedOn, stage, today: TODAY, stages: STAGES });

test("the calendar's views start on a Monday and cover the whole month", () => {
  assert.deepEqual([viewDays("week", "2026-12-31")[0], viewDays("week", "2026-12-31").length], ["2026-12-28", 7]);
  assert.equal(viewDays("two", TODAY).at(-1), "2027-01-10");
  const january = viewDays("month", "2027-01-15");
  assert.deepEqual([january[0], january.at(-1), january.length % 7], ["2026-12-28", "2027-01-31", 0]);
  const february = viewDays("month", "2027-02-10"); // starts on a Monday, 28 days
  assert.deepEqual([february[0], february.length], ["2027-02-01", 28]);
});

test("Earlier and Later move by the view, over a year's end", () => {
  assert.equal(step("month", "2026-12-28", 1), "2027-01-01");
  assert.equal(step("month", "2027-01-31", -1), "2026-12-01");
  assert.equal(step("week", TODAY, 1), "2027-01-04");
  assert.equal(viewTitle("month", TODAY), "December 2026");
  assert.equal(viewTitle("week", TODAY), "28 Dec to 3 Jan");
});

test("a day must be real, not passed, and not years away", () => {
  assert.equal(dayProblem(TODAY, TODAY), null);
  assert.ok(dayProblem("2026-12-27", TODAY));
  assert.ok(dayProblem("2027-02-31", TODAY));
  assert.ok(dayProblem("tomorrow", TODAY));
  assert.ok(dayProblem("2029-01-01", TODAY));
});

test("Later never offers the same day twice", () => {
  assert.deepEqual(laterChoices(TODAY).map((c) => c.day), ["2026-12-29", "2027-01-04"]); // Monday: "In a week" is that Monday
  assert.deepEqual(laterChoices("2027-01-03").map((c) => c.label), ["Tomorrow", "In a week"]); // Sunday: tomorrow is Monday
  assert.equal(laterChoices("2026-12-30").length, 3);
});

test("a plan is read back, and a broken one is ignored", () => {
  const plan = { id: "b:1", key: "reply:m1", due: "2027-01-05", title: "Reply to Sam", by: "Tom" };
  assert.deepEqual(readPlan(JSON.stringify(plan)), plan);
  assert.equal(readPlan("{oops"), null);
  assert.equal(readPlan(JSON.stringify({ ...plan, due: "soon" })), null);
  assert.equal(planRow("b:1", "reply:m1"), "plan:b:1|reply:m1");
});

test("history lines that moved a business, and ones that didn't", () => {
  assert.equal(movedTo("Moved to NDA signed", STAGES), "NDA signed");
  assert.equal(movedTo("Moved back to Approached", STAGES), "Approached");
  assert.equal(movedTo("Moved to Shortlist (a file was added)", ["Shortlist", ...STAGES]), "Shortlist");
  assert.equal(movedTo("The tracker moved this to Documents in", STAGES), "Documents in");
  assert.equal(movedTo("Moved the Drive folder to Passed", STAGES), null);
  assert.equal(movedTo("Moved it to another business", STAGES), null);
});

test("the bars follow the recorded moves, up to today", () => {
  assert.deepEqual(spans([["2026-12-10", "Moved to NDA signed"], ["2026-12-20", "Moved to Documents in"]], "Documents in", "2026-12-01"), [
    { stage: "Approached", from: "2026-12-01", to: "2026-12-10" }, { stage: "NDA signed", from: "2026-12-10", to: "2026-12-20" }, { stage: "Documents in", from: "2026-12-20", to: TODAY }]);
});

test("moved and moved back the same day leaves one bar", () => {
  assert.deepEqual(spans([["2026-12-01", "Moved to Approached"], ["2026-12-10", "Moved to Passed"], ["2026-12-10", "Moved back to Approached"]], "Approached"), [
    { stage: "Approached", from: "2026-12-01", to: TODAY }]);
});

test("a move nobody recorded isn't invented: the last known bar fades", () => {
  assert.deepEqual(spans([], "Documents in", "2026-12-01"), [{ stage: "Approached", from: "2026-12-01", to: TODAY, fades: true }]);
  assert.deepEqual(spans([], "Shortlist"), []);
});

test("a planned task waits for its day, says so when asked, and comes back on it", () => {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Australia/Perth" });
  const next = new Date(Date.parse(`${today}T12:00:00Z`) + 3 * 864e5).toISOString().slice(0, 10);
  const mail = [{ gmail_id: "m1", business_id: "b", thread_id: null, sent_at: "2026-12-20T01:00:00Z", incoming: true, sender: "Sam <s@example.com>", subject: "Hi", attachments: null }];
  const ask = { id: 7, business_id: "b", key: null, kind: "ask", title: "Call", detail: null, proposed_by: "Tom", status: "open", created_at: "2026-12-20T01:00:00Z", payload: { due_on: next } };
  const base = { stage: "NDA signed", meetingOn: null, mail, drafts: [], actions: [ask], today, now: Date.now(), plans: new Map([["reply:m1", next]]) };
  assert.deepEqual(waitingItems(base), []);
  assert.deepEqual(waitingItems({ ...base, planned: true }).map((w) => [w.key, w.due]), [["ask:7", next], ["reply:m1", next]]);
  assert.deepEqual(waitingItems({ ...base, plans: new Map([["reply:m1", today]]) }).map((w) => [w.key, w.due]), [["reply:m1", today]]);
  // A new email is a new task: it shows now, whatever was planned for the last one.
  assert.deepEqual(waitingItems({ ...base, mail: [{ ...mail[0], gmail_id: "m2", sent_at: "2026-12-21T01:00:00Z" }, ...mail] }).map((w) => w.key), ["reply:m2"]);
});
