import assert from "node:assert/strict";
import { test } from "node:test";
import { type CardFacts, cardFace } from "../lib/deal-cards.ts";

const NOW = Date.parse("2026-12-29T02:00:00Z");
const facts = (over: Partial<CardFacts> = {}): CardFacts => ({ tasks: [], move: null, enquiry: null, working: null, waitingOn: null, where: null, note: null, stage: "Approached", ...over });
const move = (over: object) => ({ text: "Meet the owner?", whose: "tom", until: null, late: false, ...over }) as CardFacts["move"];

test("a task on his list puts the card with him", () => {
  assert.deepEqual(cardFace(facts({ tasks: ["Sign the NDA", "Call"], enquiry: { status: "Queued", follow_ups: 0 } }), NOW), { group: "you", who: "You", live: false, line: "Sign the NDA" });
});

test("someone is shown working only while a step is really open", () => {
  const working = { agent: "Document reader", text: "Reading 3 files", at: "2026-12-29T01:50:00Z" };
  assert.deepEqual(cardFace(facts({ working }), NOW), { group: "agents", who: "Document reader", live: true, line: "Reading 3 files" });
  assert.equal(cardFace(facts({ working: { ...working, at: "2026-12-28T20:00:00Z" } }), NOW).live, false);
});

test("the Sender: in the queue isn't the same as sending", () => {
  assert.equal(cardFace(facts({ enquiry: { status: "Queued", follow_ups: 2 } }), NOW).live, false);
  assert.match(cardFace(facts({ enquiry: { status: "Queued", follow_ups: 2 } }), NOW).line, /Follow-up 2/);
  assert.equal(cardFace(facts({ enquiry: { status: "Sending", follow_ups: 0 } }), NOW).live, true);
});

test("the next move decides when there is one, the tracker when there isn't", () => {
  assert.equal(cardFace(facts({ move: move({}) }), NOW).group, "you");
  assert.equal(cardFace(facts({ move: move({ until: "2027-01-05" }) }), NOW).group, "waiting");
  assert.equal(cardFace(facts({ move: move({ whose: "agent" }) }), NOW).group, "agents");
  assert.equal(cardFace(facts({ move: move({ whose: "other" }) }), NOW).who, "The broker");
  assert.deepEqual(cardFace(facts({ waitingOn: "seller", where: "The seller is finding the lease. It may take a week. Tom next: wait." }), NOW),
    { group: "waiting", who: "The seller", live: false, line: "The seller is finding the lease." });
  assert.equal(cardFace(facts(), NOW).line, "At Approached");
});
