import assert from "node:assert/strict";
import { test } from "node:test";
import { asksOutcome, comingTitle, digits, noteLine, numberIn, outcomeOf, OUTCOMES, personIn, readDead, saysDeadNumber, usualDay, workdays } from "../lib/happened.ts";

test("it knows who a call is about", () => {
  assert.equal(personIn("Call Sam Lee (BR) at (08) 5550 3090: ask if it's still available"), "Sam Lee");
  assert.equal(personIn("Call broker (Alex) on 0400 111 222 about the lease"), "Alex");
  assert.equal(personIn("Call Sam about the lease"), "Sam");
  assert.equal(personIn("Call Sam Lee: schedule first meet"), "Sam Lee");
  assert.equal(personIn("Sign the NDA"), null);
});

test("nobody reached means it comes back on a working day; a talk comes back only if he asks", () => {
  assert.equal(usualDay("no_answer", "2026-12-31"), "2027-01-04"); // over New Year's Day and the weekend
  assert.equal(usualDay("message", "2026-12-31"), "2027-01-05");
  assert.equal(usualDay("no_answer", "2027-01-05"), "2027-01-06");
  assert.equal(workdays("2027-01-01", 1), "2027-01-04");
  assert.equal(usualDay("spoke", "2026-12-31"), null);
  assert.deepEqual(OUTCOMES.map((o) => o.label), ["No answer", "Left a message", "Spoke to them", "Wrong number", "Something else"]);
  assert.equal(outcomeOf("rubbish"), null);
});

test("the note says what happened in his words, and when it comes back", () => {
  const p = { who: "Sam Lee", number: null, words: "", day: "2027-01-04" };
  assert.equal(noteLine({ ...p, outcome: "message" }), "Called Sam Lee, left a message. Trying again 4 Jan");
  assert.equal(noteLine({ ...p, outcome: "message", words: "asked for a call back" }), "Called Sam Lee, left a message. Asked for a call back. Trying again 4 Jan");
  assert.equal(noteLine({ ...p, outcome: "spoke", words: "lease docs coming Friday", day: null }), "Spoke to Sam Lee: lease docs coming Friday");
  assert.equal(noteLine({ ...p, outcome: "wrong_number", number: "(08) 5550 3090" }), "(08) 5550 3090 doesn't work for Sam Lee. Back to it 4 Jan");
  assert.equal(noteLine({ ...p, outcome: "note", words: "Filled in the form on their site", day: null }), "Filled in the form on their site");
  const long = noteLine({ ...p, outcome: "spoke", words: "x".repeat(300) });
  assert.ok(long.length <= 200 && long.endsWith("Following up 4 Jan"));
});

test("what comes back is the same call, never a number that doesn't work", () => {
  const title = "Call Sam Lee (BR) at (08) 5550 3090: ask about the lease";
  assert.equal(comingTitle({ outcome: "no_answer", title, who: "Sam Lee", number: null }), title);
  assert.equal(comingTitle({ outcome: "message", title: "No documents from Sam yet. Chase them?", who: "Sam Lee", number: null }), "Call Sam Lee again");
  assert.equal(comingTitle({ outcome: "wrong_number", title, who: "Sam Lee", number: "(08) 5550 3090" }), "Reach Sam Lee another way: (08) 5550 3090 doesn't work");
  assert.equal(comingTitle({ outcome: "spoke", title, who: "Sam Lee", number: null }), "Follow up with Sam Lee");
});

test("numbers are found and matched however they're written", () => {
  assert.equal(numberIn("Call Sam at +61 8 5550 3090: ask"), "(08) 5550 3090");
  assert.equal(numberIn("Call Sam on 4 January"), null);
  assert.equal(digits("+61 8 5550 3090"), digits("(08) 5550 3090"));
  assert.ok(saysDeadNumber("the phone number is not working") && saysDeadNumber("wrong number") && saysDeadNumber("this number doesn't work"));
  assert.ok(!saysDeadNumber("already called them") && !saysDeadNumber("the number of staff is wrong for us, not a phone"));
  assert.deepEqual(readDead("broken"), {});
});

test("calls and chases ask how it went; other tasks keep their tick", () => {
  for (const t of ["Call Sam", "Contact broker (Alex)", "Follow up with Sam Lee", "Check on Test Cafe", "Reach Sam another way"]) assert.ok(asksOutcome(t), t);
  for (const t of ["Sign the NDA", "Read the lease", "Send the questions"]) assert.ok(!asksOutcome(t), t);
});
