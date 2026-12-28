import assert from "node:assert/strict";
import { test } from "node:test";
import { addAsk, nextCloudRun, parseAsks, receipt, lookedLine } from "../lib/desk-asks.ts";

test("asks are kept as a short list and a bad value reads as none", () => {
  assert.deepEqual(parseAsks("oops"), []);
  const list = addAsk([], "  list the   Bonza deals ", "Tom", new Date("2026-12-16T08:00:00Z"));
  assert.equal(list[0].text, "list the Bonza deals");
  assert.equal(list[0].status, "new");
  assert.equal(addAsk(list, "   ", "Tom", new Date()).length, 1);
});

test("the receipt says when the answer comes", () => {
  // 08:10 UTC is 4:10pm in Perth: the next run is 4:37pm.
  const now = Date.parse("2026-12-16T08:10:00Z");
  assert.equal(nextCloudRun(now), "4:37pm");
  assert.equal(nextCloudRun(Date.parse("2026-12-16T08:40:00Z")), "5:07pm");
  assert.match(receipt({ id: 1, text: "x", by: "Tom", at: "", status: "new" }, now), /by 4:37pm/);
});

test("what Maia read is said only as far as it's true", () => {
  assert.equal(lookedLine(undefined), null);
  assert.equal(lookedLine({ deals: 0, emails: 0, checked: false, fixed: 0 }), "Read the whole desk");
  assert.equal(lookedLine({ deals: 1, emails: 12, checked: true, fixed: 0 }), "Read 1 deal and 12 emails. Checked by a second agent");
  assert.match(lookedLine({ deals: 3, emails: 0, checked: true, fixed: 1 })!, /1 thing fixed$/);
});
