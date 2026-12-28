import assert from "node:assert/strict";
import { test } from "node:test";
import { hisWords, KEEPING, saidPass } from "../lib/said-pass.ts";

const row = (business_id: string, at: string, text: string, who = "Tom") => ({ business_id, who, text, at });

test("Tom's words come out of the desk's history lines", () => {
  assert.equal(hisWords("Said no: Can I send Sam these 5 questions about Test Glass? (i want to pass on the business)"), "i want to pass on the business");
  assert.equal(hisWords("Not needed: Decide: move it on to Deal analysis?. Why: I will pass on this business"), "I will pass on this business");
  assert.equal(hisWords("Added to the Actions box: Send an email to pass on this business"), "Send an email to pass on this business");
  assert.equal(hisWords("Said yes (with changes): Send this to let them know you're passing?"), null);
  assert.equal(hisWords("Not for us"), null);
});

test("the real cases of December are all found, with the newest words", () => {
  const found = saidPass([
    row("a1", "2026-12-17T23:50", "Said no: Can I send Sam these 5 questions about Test Glass? (I will pass on this business)"),
    row("a1", "2026-12-28T12:04", "Said no: Can I send Sam these 5 questions about Test Glass? (i want to pass on the business)"),
    row("a2", "2026-12-28T11:59", "Not needed: Send an email to pass on this business"),
    row("a2", "2026-12-28T11:59", "Added to the Actions box: Send an email to pass on this business"),
    row("a3", "2026-12-18T00:43", "Not needed: Decide: move it on to Deal analysis?. Why: I will pass on this business"),
    row("a4", "2026-12-17T02:33", "Said no: Can I tell Sam you're still interested and ask for the NDA and information memorandum? (I am not interested anymore)"),
    row("a5", "2026-12-17T03:37", "Done: Send an email to pass on this business"),
    row("a5", "2026-12-16T05:59", "Added to the Actions box: I want to pass on this business, send an email to the broker that it is not a good fit for me at this stage"),
  ]);
  assert.deepEqual(found.map((f) => f.id).sort(), ["a1", "a2", "a3", "a4", "a5"]);
  assert.equal(found.find((f) => f.id === "a1")?.words, "i want to pass on the business");
});

test("carrying on with it, or keeping it, ends the question; an agent's words never start it", () => {
  const pass = row("a", "2026-12-17T01:00", "Said no: Send this? (I will pass)");
  assert.equal(saidPass([pass]).length, 1);
  assert.equal(saidPass([pass, row("a", "2026-12-18T01:00", KEEPING)]).length, 0);
  assert.equal(saidPass([pass, row("a", "2026-12-18T01:00", "Moved to First meet")]).length, 0);
  assert.equal(saidPass([pass, row("a", "2026-12-16T01:00", "Moved to First meet")]).length, 1);
  assert.equal(saidPass([row("a", "2026-12-17T01:00", "I will pass on this business", "Agent")]).length, 0);
});
