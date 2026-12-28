import assert from "node:assert/strict";
import { test } from "node:test";
import { feedbackKey, newestSaid, tidyWords } from "../lib/feedback-key.ts";

const row = (over: object) => ({ id: 1, business_id: "b", kind: "Deal tracker", question: "The stage: Approached", answer: "yes", note: null, ...over });

test("a thumb is found again for the same thing, whatever the spacing or dashes", () => {
  const item = "The note:  call   Jo — then the lease";
  const said = newestSaid([row({ question: tidyWords(item), answer: "no", note: "wrong number" })]);
  assert.deepEqual(said[feedbackKey("b", "Deal tracker", item)], { id: 1, good: false, why: "wrong number" });
});

test("the newest answer counts, and another stage starts without one", () => {
  const said = newestSaid([row({ id: 2, answer: "no" }), row({ id: 1 })]);
  assert.equal(said[feedbackKey("b", "Deal tracker", "The stage: Approached")].id, 2);
  assert.equal(said[feedbackKey("b", "Deal tracker", "The stage: Documents in")], undefined);
  assert.equal(said[feedbackKey("other", "Deal tracker", "The stage: Approached")], undefined);
});
