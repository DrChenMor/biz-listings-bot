import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { moveButtons, onTheCard } from "../lib/move-buttons.ts";
import type { Move } from "../lib/next-move.ts";

const move = (state: string, keys: string[], over: Partial<Move> = {}): Move =>
  ({ state, whose: "tom", text: "A question?", answers: keys.map((key) => ({ key, label: key })), who: null, until: null, why: "", ...over }) as Move;
const say = (m: Move) => moveButtons(m).map((b) => `${b.how}:${b.value}`);

test("the big decisions go through the decision, everything else through its own step, and Pass is always there", () => {
  assert.deepEqual(say(move("review", ["meet", "ask", "pass"])), ["decide:meet", "decide:more", "decide:pass"]);
  assert.deepEqual(say(move("after_meeting", ["bundle", "ask", "pass"])), ["decide:bundle", "decide:more", "decide:pass"]);
  assert.deepEqual(say(move("documents_late", ["nudge", "called", "pass"])), ["do:nudge", "do:called", "do:pass"]);
  assert.deepEqual(say(move("start", ["interested", "pass"])), ["stage:Shortlist", "do:pass"]);
  assert.deepEqual(say(move("broker", [], { whose: "other" })), ["do:pass"]);
});

test("accept and counter are one email for now, and a missing next step opens the box to set it", () => {
  assert.deepEqual(say(move("offer_answer", ["accept", "counter", "pass"])), ["do:write", "do:pass"]);
  assert.deepEqual(say(move("own_step", ["done", "pass"], { text: "What's the next step at Term sheet?" })), ["go:stage", "do:pass"]);
  assert.deepEqual(say(move("own_step", ["done", "pass"], { text: "Call the accountant" })), ["do:done", "do:pass"]);
});

test("a follow-up that's due has its own button, with the right email", () => {
  assert.deepEqual(say(move("follow_up", ["send", "called", "pass"], { text: "Follow-up 2 is due, 13 days and no reply. Send it?" })), ["do:follow_up_2", "do:called", "do:pass"]);
});

test("no answer is dropped on the way to the page", () => {
  const rules = readFileSync(new URL("../lib/next-move.ts", import.meta.url), "utf8");
  // These four only come with a task card, which has its own buttons.
  const card = ["send", "signed", "yes", "upload"];
  const keys = [...new Set([...rules.matchAll(/key: "(\w+)"/g)].map((m) => m[1]).concat("called", "done"))].filter((k) => !card.includes(k) && k !== "pass");
  assert.ok(keys.length > 10);
  for (const key of keys) assert.equal(moveButtons(move("x", [key])).length, 2, key);
});

test("a question already on a task card isn't asked twice", () => {
  assert.equal(onTheCard(move("nda", []), 1, false), true);
  assert.equal(onTheCard(move("nda", []), 0, false), false);
  assert.equal(onTheCard(move("review", []), 1, false), false);
  assert.equal(onTheCard(move("review", []), 1, true), true);
  assert.equal(onTheCard(move("said_pass", []), 3, false), false);
});
