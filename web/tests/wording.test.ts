import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_TEMPLATES } from "../lib/templates.ts";
import { question, without } from "../lib/wording.ts";

const cut = " and the last few years of financials";
const ask = (more = {}) => JSON.stringify({ status: "open", words: "the last few years of financials", times: 3, emails: [{ key: "nda_signed", cut }, { key: "nda_done", cut }], ...more });

test("the pop-up shows the sentence as it is, the one that goes by itself first", () => {
  const q = question("wording:x", ask(), DEFAULT_TEMPLATES)!;
  assert.deepEqual(q.emails.map((e) => [e.name, e.alone]), [["NDA form done", true], ["Signed NDA", false]]);
  assert.equal(q.emails[0].before + q.emails[0].after, "Could you please send through the Information Memorandum?");
});

test("yes takes only those words out", () => {
  const body = DEFAULT_TEMPLATES.nda_done.body;
  assert.equal(without(body, cut).length, body.length - cut.length);
  assert.ok(without(body, cut).includes("send through the Information Memorandum?"));
  assert.equal(without("Nothing here", cut), "Nothing here");
});

test("nothing to ask once it's answered, or no email has the words any more", () => {
  for (const status of ["yes", "no", "settled"]) assert.equal(question("k", ask({ status }), DEFAULT_TEMPLATES), null);
  const fixed = Object.fromEntries(Object.entries(DEFAULT_TEMPLATES).map(([k, t]) => [k, { ...t, body: without(t.body, cut) }]));
  assert.equal(question("k", ask(), fixed), null);
  assert.equal(question("k", "not json", DEFAULT_TEMPLATES), null);
});
