import assert from "node:assert/strict";
import { test } from "node:test";
import { addAsk, nextCloudRun, parseAsks, receipt, herWork, starters } from "../lib/desk-asks.ts";

test("asks are kept as a short list and a bad value reads as none", () => {
  assert.deepEqual(parseAsks("oops"), []);
  const list = addAsk([], "  list the   Bonza deals ", "Tom", new Date("2026-12-16T08:00:00Z"));
  assert.equal(list[0].text, "list the Bonza deals");
  assert.equal(list[0].status, "new");
  assert.equal(addAsk(list, "   ", "Tom", new Date()).length, 1);
  assert.equal("here" in list[0], false);
  assert.deepEqual(addAsk(list, "what's next here?", "Tom", new Date(), { page: "Pipeline", business: "cre:2" })[1].here, { page: "Pipeline", business: "cre:2" });
});

test("the receipt says when the answer comes", () => {
  // 08:10 UTC is 4:10pm in Perth: the next run is 4:37pm.
  const now = Date.parse("2026-12-16T08:10:00Z");
  assert.equal(nextCloudRun(now), "4:37pm");
  assert.equal(nextCloudRun(Date.parse("2026-12-16T08:40:00Z")), "5:07pm");
  assert.match(receipt({ id: 1, text: "x", by: "Tom", at: "", status: "new" }, now), /by 4:37pm/);
});

test("her work shows only the steps that happened", () => {
  assert.equal(herWork(undefined), null);
  assert.deepEqual(herWork({ deals: 0, emails: 0, checked: false, fixed: 0 }), { line: "Read the whole desk", steps: ["Read the whole desk"] });
  assert.deepEqual(herWork({ deals: 1, emails: 12, checked: true, fixed: 0 }), { line: "Read 1 deal and 12 emails", steps: ["Read 1 deal in full", "Read 12 emails", "A second agent checked the answer"] });
  assert.deepEqual(herWork({ deals: 3, emails: 0, checked: true, fixed: 1 })!.steps, ["Read 3 deals in full", "A second agent checked the answer", "Fixed 1 thing it found"]);
});

test("starters come only from the cards on the desk", () => {
  const card = (name: string, group: string, who: string, stage: string | null = "Approached") => ({ name, group, who, stage });
  assert.deepEqual(starters([]), []);
  assert.deepEqual(starters([card("5 new businesses to look at", "you", "You", null), card("Test Gym", "you", "You", "Passed")]), []);
  assert.deepEqual(starters([card("Test Cafe, Perth", "you", "You"), card("Test Laundry", "you", "Sorter"), card("Test Signs", "waiting", "The broker"), card("Test Shop", "waiting", "No one yet")]).map((s) => s.label),
    ["2 need me. Which first?", "Waiting on 1. Who to chase?", "What's next for Test Cafe?"]);
  assert.deepEqual(starters([card("Test Cafe, Perth", "you", "You")]).map((s) => s.label), ["What's next for Test Cafe?"]);
});
