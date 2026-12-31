import assert from "node:assert/strict";
import { test } from "node:test";
import { freeSlots, holidays, slotWords, staleTimes, timesText } from "../lib/meeting-times.ts";

const free = { today: "2027-01-04", busy: [], away: [] }; // a Monday
const say = (p: Parameters<typeof freeSlots>[0]) => freeSlots(p).map(slotWords);

test("three free times on three days, from two days ahead", () => {
  assert.deepEqual(say(free), ["Wednesday 6 January at 10am", "Thursday 7 January at 2pm", "Friday 8 January at 10am"]);
});

test("his meetings, whole days, days away, weekends and holidays are left out", () => {
  assert.deepEqual(say({ ...free, busy: [{ day: "2027-01-06", start: "09:30", end: "10:15" }, { day: "2027-01-07" }] }), ["Wednesday 6 January at 2pm", "Friday 8 January at 2pm", "Monday 11 January at 10am"]);
  assert.deepEqual(say({ ...free, away: [{ from: "2027-01-05", until: "2027-01-08" }] })[0], "Monday 11 January at 10am");
  assert.deepEqual(say({ ...free, busy: [{ day: "2027-01-06", start: "11:15" }] })[0], "Wednesday 6 January at 2pm"); // no gap left before it
  assert.equal(say({ ...free, today: "2027-01-21" })[0], "Monday 25 January at 10am"); // the 23rd is a Saturday
  assert.ok(!say({ ...free, today: "2027-01-21" }).some((s) => s.includes("26 January")));
});

test("the same hour isn't offered to two brokers", () => {
  assert.equal(say({ ...free, offered: ["- Wednesday 6 January at 10am"] })[0], "Wednesday 6 January at 2pm");
});

test("Western Australia's holidays, with the day off after a weekend one", () => {
  const h = holidays(2027);
  for (const d of ["2027-01-01", "2027-01-26", "2027-03-01", "2027-03-26", "2027-03-29", "2027-04-26", "2027-06-07", "2027-09-27", "2027-12-27", "2027-12-28"]) assert.ok(h.has(d), d);
  assert.ok(!h.has("2027-01-04"));
});

test("a full or unread calendar asks for their times, and old times never go", () => {
  assert.match(timesText([]), /^Could you let me know/);
  const text = timesText(freeSlots(free));
  assert.match(text, /^Would one of these suit them\?\n- Wednesday 6 January at 10am\n/);
  assert.ok(!staleTimes(text, "2027-01-05") && staleTimes(text, "2027-01-06"));
  assert.ok(!staleTimes("- Monday 4 January at 10am", "2026-12-30") && !staleTimes("Hi Sam", "2027-01-05"));
});
